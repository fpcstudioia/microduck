// The page side of the Python bridge: starts the worker, answers the calls
// Python makes to the duck, and stops programs.

const REPLY_BYTES = 256 * 1024;

export class PythonRunner {
  constructor(duck, { onOutput, onLine, onStatus }) {
    this.duck = duck;
    this.onOutput = onOutput;
    this.onLine = onLine;
    this.onStatus = onStatus;
    this.running = null; // { id, resolve }
    this.nextId = 1;
    this.encoder = new TextEncoder();
    this.ready = this.start();
  }

  start() {
    this.shared = new SharedArrayBuffer(8 + REPLY_BYTES);
    this.ctl = new Int32Array(this.shared, 0, 2);
    this.reply = new Uint8Array(this.shared, 8);
    this.interrupt = new SharedArrayBuffer(4);
    this.interruptView = new Uint8Array(this.interrupt);
    this.worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    this.worker.onmessage = (e) => this.onMessage(e.data);
    const base = new URL("./pyodide/", document.baseURI).href;
    this.onStatus?.("loading");
    return new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
      this.worker.postMessage({
        type: "init", shared: this.shared, interrupt: this.interrupt,
        pyodideUrl: `${base}pyodide.mjs`, indexURL: base,
      });
    });
  }

  async onMessage(msg) {
    switch (msg.type) {
      case "ready":
        this.api = msg.api;
        this.onStatus?.("ready");
        this.readyResolve(msg.version);
        break;
      case "fatal":
        this.onStatus?.("failed");
        this.readyReject(new Error(msg.text));
        break;
      case "out":
        this.onOutput?.(msg.text, "out");
        break;
      case "err":
        this.onOutput?.(msg.text, "err");
        break;
      case "line":
        this.onLine?.(msg.line);
        break;
      case "call":
        await this.answer(msg.method, msg.params);
        break;
      case "done":
        this.finish(msg.id, msg);
        break;
    }
  }

  async answer(method, paramsJson) {
    let reply;
    this.sleeping = method === "lab.sleep";
    try {
      const result = await this.duck.handle(method, JSON.parse(paramsJson || "{}"));
      reply = { result: result ?? null };
    } catch (err) {
      reply = { error: err.message || String(err) };
    } finally {
      this.sleeping = false;
    }
    if (Atomics.load(this.ctl, 0) === 2) return; // stopped meanwhile: the worker is not waiting
    let bytes = this.encoder.encode(JSON.stringify(reply));
    if (bytes.length > REPLY_BYTES) bytes = this.encoder.encode(JSON.stringify({ error: "reply too large" }));
    this.reply.set(bytes);
    Atomics.store(this.ctl, 1, bytes.length);
    Atomics.store(this.ctl, 0, 1);
    Atomics.notify(this.ctl, 0);
  }

  get busy() {
    return this.running !== null;
  }

  // kind: "program" (the editor) or "line" (the console). Resolves with
  // { ok, message, line, stopped } when the code has finished.
  async run(code, kind = "program") {
    if (this.running) return { ok: false, busy: true, message: "Python is already running something." };
    const id = this.nextId++;
    const done = new Promise((resolve) => { this.running = { id, resolve, posted: false }; });
    this.onStatus?.("running", kind);
    try {
      await this.ready;
    } catch (err) {
      this.finish(id, { ok: false, message: `Python could not start: ${err.message || err}` });
      return done;
    }
    if (this.running?.id !== id) return done; // stopped while Python was starting
    Atomics.store(this.ctl, 0, 0);
    this.interruptView[0] = 0;
    this.running.posted = true;
    this.worker.postMessage({ type: "run", id, kind, code });
    return done;
  }

  finish(id, result) {
    if (this.running?.id !== id) return;
    const { resolve } = this.running;
    this.running = null;
    this.onStatus?.("ready");
    resolve(result);
  }

  // Ask Python to stop. If it does not within a moment (a tight loop that
  // never talks to the duck), the worker is replaced.
  async stop() {
    if (!this.running) return;
    const { id, posted } = this.running;
    if (!posted) {
      // Python was still starting: the code never ran.
      this.finish(id, { ok: false, stopped: true, message: "Stopped." });
      return;
    }
    this.interruptView[0] = 2; // SIGINT: Python raises KeyboardInterrupt
    Atomics.store(this.ctl, 0, 2);
    Atomics.notify(this.ctl, 0);
    this.duck.cancelWaiters();
    await new Promise((r) => setTimeout(r, 1200));
    if (this.running?.id === id) {
      this.worker.terminate();
      this.finish(id, { ok: false, stopped: true, message: "Stopped." });
      this.ready = this.start();
    }
  }
}
