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
  flush(); // the page shows the right line and the latest output before the duck acts
  Atomics.store(ctl, 0, 0);
  postMessage({ type: "call", method, params: paramsJson });
  return waitForReply();
}

// Messages to the page are rationed. A tight loop such as `while True: pass`
// runs millions of lines a second: one message per line (or per printed line)
// would flood the page until it froze. So the running line and the printed
// text are sent at most every POST_EVERY ms, plus right before each duck call
// and at the end of the program.
const POST_EVERY = 50; // ms
const MAX_LINES = 500; // printed lines kept per batch (the console keeps 600 in all)
let currentLine = 0, shownLine = 0, lastLinePost = 0;
let outKind = "out", outLines = [], skipped = 0, lastOutPost = 0;

// Called from Python on every line of the learner's program.
function line(n) {
  currentLine = n;
  if (performance.now() - lastLinePost > POST_EVERY) flushLine();
}

function flushLine() {
  lastLinePost = performance.now();
  if (currentLine === shownLine) return;
  shownLine = currentLine;
  postMessage({ type: "line", line: currentLine });
}

function output(kind, text) {
  if (kind !== outKind) flushOut();
  outKind = kind;
  outLines.push(text);
  if (outLines.length > MAX_LINES) {
    outLines.shift();
    skipped++;
  }
  if (performance.now() - lastOutPost > POST_EVERY) flushOut();
}

function flushOut() {
  lastOutPost = performance.now();
  if (!outLines.length) return;
  const note = skipped ? [`(${skipped} more lines were printed: only the last ${MAX_LINES} are shown)`] : [];
  postMessage({ type: outKind, text: [...note, ...outLines].join("\n") });
  outLines = [];
  skipped = 0;
}

function flush() {
  flushOut();
  flushLine();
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
      pyodide.setStdout({ batched: (text) => output("out", text) });
      pyodide.setStderr({ batched: (text) => output("err", text) });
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
    currentLine = shownLine = 0;
    try {
      const fn = msg.kind === "line" ? runner.run_line : runner.run_program;
      result = fn(msg.code).toJs({ dict_converter: Object.fromEntries });
    } catch (err) {
      result = { ok: false, message: String(err?.message || err), line: null };
    } finally {
      runner.destroy?.();
    }
    flushOut();
    postMessage({ type: "done", id: msg.id, ...result });
  }
};
