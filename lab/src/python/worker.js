// Runs the learner's Python in Pyodide, inside a Web Worker so the 3D view
// never freezes. When Python talks to the duck it really waits for the answer:
// the worker posts the request to the page, then sleeps on a SharedArrayBuffer
// (Atomics.wait) until the page writes the reply. That is what lets beginners
// write `duck.forward(0.5)` with no `await` and no callbacks.

import duckPy from "./duck.py?raw";
import runnerPy from "./runner.py?raw";

// Shared control block, laid out by runner.js:
//   ctl[0] state: 0 waiting, 1 reply ready, 2 stop requested
//   ctl[1] reply length in bytes
let ctl, replyBytes, pyodide;
const decoder = new TextDecoder();

function waitForReply() {
  // Wake up regularly even without a reply, so a Stop is never missed.
  while (Atomics.load(ctl, 0) === 0) Atomics.wait(ctl, 0, 0, 250);
  if (Atomics.load(ctl, 0) === 2) {
    pyodide.checkInterrupt(); // raises KeyboardInterrupt inside Python
    return '{"stopped": true}';
  }
  return decoder.decode(replyBytes.slice(0, Atomics.load(ctl, 1)));
}

// Called from Python (duck.py). Request: posts and blocks until answered.
function call(method, paramsJson) {
  if (Atomics.load(ctl, 0) === 2) {
    pyodide.checkInterrupt();
  }
  Atomics.store(ctl, 0, 0);
  postMessage({ type: "call", method, params: paramsJson });
  return waitForReply();
}

// Called from Python: tells the page which line is running (no reply).
function line(n) {
  postMessage({ type: "line", line: n });
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (msg.type === "init") {
    ctl = new Int32Array(msg.shared, 0, 2);
    replyBytes = new Uint8Array(msg.shared, 8);
    try {
      const { loadPyodide } = await import(/* @vite-ignore */ msg.pyodideUrl);
      pyodide = await loadPyodide({ indexURL: msg.indexURL });
      pyodide.setInterruptBuffer(new Uint8Array(msg.interrupt));
      pyodide.setStdout({ batched: (text) => postMessage({ type: "out", text }) });
      pyodide.setStderr({ batched: (text) => postMessage({ type: "err", text }) });
      pyodide.registerJsModule("duck_bridge", { call, line });
      pyodide.FS.writeFile("/home/pyodide/duck.py", duckPy);
      pyodide.FS.writeFile("/home/pyodide/runner.py", runnerPy);
      pyodide.runPython("import runner");
      const api = pyodide.runPython("runner.api_json()");
      postMessage({ type: "ready", version: pyodide.version, api: JSON.parse(api) });
    } catch (err) {
      postMessage({ type: "fatal", text: String(err?.stack || err) });
    }
    return;
  }
  if (msg.type === "run") {
    const runner = pyodide.globals.get("runner");
    let result;
    try {
      const fn = msg.kind === "line" ? runner.run_line : runner.run_program;
      result = fn(msg.code).toJs({ dict_converter: Object.fromEntries });
    } catch (err) {
      result = { ok: false, message: String(err?.message || err), line: null };
    } finally {
      runner.destroy?.();
    }
    postMessage({ type: "done", id: msg.id, ...result });
  }
};
