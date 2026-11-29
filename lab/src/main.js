// Duck Lab: boots the physics, the duck's brain, the 3D view and Python, then
// wires the lessons, the editor, the console and the buttons together.

import "./style.css";
import loadMujoco from "@mujoco/mujoco";
import mujocoWasmUrl from "@mujoco/mujoco/mujoco.wasm?url";
import * as ort from "onnxruntime-web/wasm";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

import { loadPhysics } from "./sim/physics.js";
import { VirtualDuck } from "./sim/robot.js";
import { CTRL_DT, POLICY_FILES } from "./sim/constants.js";
import { createView } from "./render/view.js";
import { PythonRunner } from "./python/runner.js";
import { createEditor } from "./ui/editor.js";
import { createConsole } from "./ui/console.js";
import * as sound from "./ui/sound.js";
import { renderReference } from "./ui/reference.js";
import { LESSONS, EXAMPLES, STARTER } from "./lessons.js";
import { makeReport } from "./missions.js";

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback = null) {
    try { return localStorage.getItem(`duck-lab:${key}`) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`duck-lab:${key}`, value); } catch { /* private mode: no saving */ }
  },
};

// ── Loading screen ───────────────────────────────────────────────────────
const STEPS = ["Physics engine", "The duck's brain (6 neural networks)", "Robot 3D model", "Python"];
const stepEls = STEPS.map((label) => {
  const li = document.createElement("li");
  li.textContent = label;
  $("loading-steps").appendChild(li);
  return li;
});
const step = (i, state, extra = "") => {
  stepEls[i].className = state;
  stepEls[i].textContent = STEPS[i] + extra;
};

function fail(message) {
  $("loading-error").hidden = false;
  $("loading-error").textContent = message;
  setStatus("failed", "Error");
}

function setStatus(state, text) {
  $("status").dataset.state = state;
  $("status").textContent = text;
}

// ── Editor and console (usable while the duck loads) ─────────────────────
const consoleUi = createConsole({
  log: $("console-log"),
  input: $("console-input"),
  onSubmit: (code) => runLine(code),
});

const editor = createEditor($("editor"), {
  doc: store.get("code") ?? LESSONS[0].code,
  onRun: () => runProgram(),
  onStop: () => stopProgram(),
  onChange: (text) => store.set("code", text),
});

let duck = null;
let view = null;
let pendingLine = null;
let printed = null; // the program's output while it runs, for the missions

const runner = new PythonRunner(
  {
    handle: (method, params) => duck.handle(method, params),
    cancelWaiters: () => duck?.cancelWaiters(),
  },
  {
    onOutput: (text, kind) => {
      consoleUi.print(text, kind === "err" ? "err" : "out");
      printed?.push(text);
    },
    onLine: (n) => { pendingLine = n; },
    onStatus: (state) => updateRunState(state),
  },
);

function updateRunState(state) {
  const running = state === "running";
  $("btn-run").disabled = running || !duck || state === "loading";
  $("btn-stop").disabled = !running;
  for (const b of document.querySelectorAll("#quickbar button")) b.disabled = running || !duck;
  if (state === "loading") setStatus("loading", "Python is loading…");
  else if (state === "failed") setStatus("failed", "Python failed to load");
  else if (running) setStatus("running", "Running…");
  else if (duck) setStatus("ready", "Ready");
}

// ── Boot ─────────────────────────────────────────────────────────────────
async function boot() {
  if (!window.crossOriginIsolated) {
    fail("This page must be opened through the Duck Lab server (start.bat, or `npm run dev` in the lab folder). Opening index.html directly does not work.");
    return;
  }
  const pythonStep = runner.ready.then(
    () => step(3, "ok"),
    (err) => { step(3, "fail"); throw err; },
  );
  step(3, "active");

  try {
    step(0, "active");
    const mujoco = await loadMujoco({ locateFile: (p) => (p.endsWith(".wasm") ? mujocoWasmUrl : p) });
    const physics = await loadPhysics(mujoco);
    step(0, "ok");

    step(1, "active");
    ort.env.wasm.wasmPaths = { wasm: ortWasmUrl };
    ort.env.wasm.numThreads = 1;
    const sessions = {};
    let n = 0;
    const names = Object.entries(POLICY_FILES);
    await Promise.all(names.map(async ([slot, file]) => {
      sessions[slot] = await ort.InferenceSession.create(`./policies/${file}.onnx`, { executionProviders: ["wasm"] });
      step(1, "active", ` ${++n}/${names.length}`);
    }));
    step(1, "ok");

    step(2, "active");
    duck = new VirtualDuck(physics, sessions, ort);
    view = await createView($("view"), physics, duck, (f) => step(2, "active", ` ${Math.round(f * 100)}%`));
    step(2, "ok");
    if (import.meta.env.DEV) {
      // Debug handle. advance(s) steps the simulation without the render
      // loop, which browsers pause while the tab is hidden.
      window.__lab = {
        duck, view, runner, physics, mujoco, editor, lessons: LESSONS, examples: EXAMPLES,
        get report() { return lastReport; },
        async advance(seconds) {
          const channel = new MessageChannel();
          const yieldTask = () => new Promise((r) => { channel.port1.onmessage = r; channel.port2.postMessage(0); });
          for (let i = 0; i < Math.round(seconds / CTRL_DT); i++) {
            driveWithKeys();
            await duck.step();
            // Let Python run until it waits for the duck again, like the idle
            // time between animation frames does normally.
            for (let k = 0; k < 400 && runner.busy && !runner.sleeping; k++) await yieldTask();
          }
          view.render();
          updateHud();
          return duck.state();
        },
      };
    }
    wireDuckEvents();
    startLoop();
  } catch (err) {
    console.error(err);
    stepEls.find((li) => li.className === "active")?.classList.replace("active", "fail");
    fail(`Something went wrong while loading:\n${err.message || err}`);
    return;
  }

  try {
    await pythonStep;
    editor.setApi(runner.api);
    renderReference($("reference"), $("ref-filter"), runner.api, (code) => editor.insert(code));
  } catch (err) {
    fail(`Python could not start:\n${err.message || err}`);
    return;
  }
  $("loading").classList.add("done");
  updateRunState("ready");
  consoleUi.print("The duck is ready. Press Run, click a button, or type a command here.", "info");
}

// ── The simulation loop ──────────────────────────────────────────────────
const keys = new Set();
const DRIVE_KEYS = {
  ArrowUp: "fwd", KeyW: "fwd", KeyZ: "fwd",
  ArrowDown: "back", KeyS: "back",
  ArrowLeft: "left", KeyA: "left", KeyQ: "left",
  ArrowRight: "right", KeyD: "right",
};

function startLoop() {
  let last = performance.now();
  let backlog = 0;
  let stepping = false;
  let hudAt = 0;

  const pump = async () => {
    stepping = true;
    try {
      let n = 0;
      while (backlog >= CTRL_DT && n < 4) {
        await duck.step();
        backlog -= CTRL_DT;
        n++;
      }
      if (backlog > 0.2) backlog = 0; // a slow machine runs slower, it does not try to catch up
    } catch (err) {
      console.error(err);
    } finally {
      stepping = false;
    }
  };

  const frame = (now) => {
    backlog += Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!stepping) pump();
    driveWithKeys();
    view.render();
    if (pendingLine !== null && runner.busy) {
      editor.mark(pendingLine, "running");
      pendingLine = null;
    }
    if (now - hudAt > 120) {
      hudAt = now;
      updateHud();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Arrow keys act like a gamepad: a robot.move while held, and one zero move
// when released so the duck stops at once instead of when the intent expires.
let driving = false;
function driveWithKeys() {
  const held = new Set([...keys].map((k) => DRIVE_KEYS[k]));
  if (!held.size) {
    if (driving) duck.handle("robot.move", { vx: 0, vy: 0, vyaw: 0 });
    driving = false;
    return;
  }
  driving = true;
  const vx = (held.has("fwd") ? 0.35 : 0) + (held.has("back") ? -0.4 : 0);
  const vyaw = (held.has("left") ? 1.5 : 0) + (held.has("right") ? -1.5 : 0);
  duck.handle("robot.move", { vx, vy: 0, vyaw });
}

const viewEl = $("view");
viewEl.addEventListener("keydown", (e) => {
  if (DRIVE_KEYS[e.code]) {
    keys.add(e.code);
    e.preventDefault();
  }
});
viewEl.addEventListener("keyup", (e) => keys.delete(e.code));
viewEl.addEventListener("blur", () => keys.clear());
viewEl.addEventListener("pointerdown", () => viewEl.focus());

function updateHud() {
  const s = duck.state();
  const fmt = (v) => (v >= 0 ? " " : "") + v.toFixed(2);
  $("hud").innerHTML =
    `x ${fmt(s.x)} m   y ${fmt(s.y)} m\n` +
    `heading ${Math.round(s.heading)}°   <b>${s.activity}</b>` +
    (s.stars_total ? `\nstars ${s.stars_total - s.stars_left}/${s.stars_total}` : "");
  const sit = $("btn-sit");
  const label = s.sitting ? "Stand" : "Sit";
  if (sit.textContent !== label) {
    sit.textContent = label;
    sit.dataset.code = s.sitting ? "duck.stand()" : "duck.sit()";
    sit.title = sit.dataset.code;
  }
}

// ── Duck events → sounds, toasts, paint ──────────────────────────────────
let toastTimer = null;
function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function wireDuckEvents() {
  duck.on((type, p) => {
    switch (type) {
      case "quack": sound.quack(); break;
      case "paint": view.setPaint(p.color); break;
      case "fell": toast("The duck fell! It will get back up by itself."); sound.oops(); break;
      case "star":
        view.pop(p.x, p.y);
        if (p.left === 0) { toast("All the stars are caught!"); sound.success(); }
        else { toast(`Star caught! ${p.left} left`); sound.star(); }
        break;
      case "message": toast(p.text); consoleUi.print(p.text, "info"); break;
      case "reset": view?.resetCamera(); break;
    }
  });
}

// ── Running code ─────────────────────────────────────────────────────────
let lastReport = null;
let settling = false; // after a program: waiting for a rolling ball before checking the missions

async function runProgram() {
  if (!duck || runner.busy || settling) return;
  const lesson = LESSONS[lessonIndex]; // the missions are those of the lesson shown when Run was pressed
  editor.mark(null);
  consoleUi.print("Running your program…", "info");
  const source = editor.code;
  const start = duck.state();
  const track = duck.startTrack();
  printed = [];
  const res = await runner.run(source, "program");
  if (res.busy) return;
  const output = printed.join("\n");
  printed = null;
  pendingLine = null;
  editor.mark(null);
  if (res.ok) {
    consoleUi.print("Done.", "ok");
    // A kicked ball may still be rolling: let it arrive before the missions look.
    settling = true;
    updateRunState("running");
    try {
      await duck.ballSettled();
    } finally {
      settling = false;
      updateRunState("ready");
    }
    duck.track = null;
    lastReport = makeReport({ raw: JSON.parse(res.report), source, start, end: duck.state(), track, printed: output });
    checkMissions(lastReport, lesson);
    return;
  }
  duck.track = null;
  if (res.stopped) {
    consoleUi.print("Stopped.", "info");
  } else {
    consoleUi.print(res.message, "err");
    if (res.line) editor.mark(res.line, "error");
    sound.oops();
    missionFeedback("Your program stopped on an error. Fix it, then run it again.");
  }
}

async function runLine(code) {
  consoleUi.print(code, "code");
  if (!duck) {
    consoleUi.print("Wait a moment, the duck is still waking up.", "info");
    return;
  }
  if (runner.busy || settling) {
    consoleUi.print("A program is running. Wait for it, or press Stop.", "info");
    return;
  }
  const res = await runner.run(code, "line");
  if (!res.ok && !res.stopped && !res.busy) consoleUi.print(res.message, "err");
}

async function stopProgram() {
  if (!runner.busy) return;
  await runner.stop();
  duck?.handle("robot.stop");
}

$("btn-run").addEventListener("click", runProgram);
$("btn-stop").addEventListener("click", stopProgram);
$("btn-clear").addEventListener("click", () => consoleUi.clear());
for (const b of document.querySelectorAll("#quickbar button")) {
  b.addEventListener("click", () => runLine(b.dataset.code));
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && runner.busy) stopProgram();
});

// ── Lessons ──────────────────────────────────────────────────────────────
let lessonIndex = Math.max(0, Math.min(LESSONS.length, Math.trunc(Number(store.get("lesson", 0))) || 0));
const savedMissions = readJson(store.get("missions"), []);
const missionsDone = new Set(Array.isArray(savedMissions) ? savedMissions : []);
const missionId = (lesson, i) => `${lesson.id}:${i + 1}`;
const focus = {}; // lesson id -> index of the mission the learner is working on
const hintsShown = {}; // mission id -> how many hints are visible
const feedback = {}; // mission id -> the last "not yet" sentence

function readJson(text, fallback) {
  try { return JSON.parse(text) ?? fallback; } catch { return fallback; }
}

const lessonComplete = (l) => l.missions.every((_, i) => missionsDone.has(missionId(l, i)));
const allMissionIds = LESSONS.flatMap((l) => l.missions.map((_, i) => missionId(l, i)));

function focusedMission(lesson) {
  if (focus[lesson.id] === undefined) {
    const next = lesson.missions.findIndex((_, i) => !missionsDone.has(missionId(lesson, i)));
    focus[lesson.id] = Math.max(0, next);
  }
  return focus[lesson.id];
}

function updateStars() {
  const n = allMissionIds.filter((id) => missionsDone.has(id)).length;
  $("stars").textContent = `★ ${n} / ${allMissionIds.length}`;
  $("stars").classList.toggle("all", n === allMissionIds.length);
}

// After each Run that ends without an error: check every mission of the lesson.
function checkMissions(report, lesson) {
  if (!lesson) return;
  const fresh = [];
  lesson.missions.forEach((m, i) => {
    const id = missionId(lesson, i);
    let verdict;
    try {
      verdict = m.check(report);
    } catch (err) {
      console.error(err);
      verdict = false;
    }
    if (verdict === true) {
      delete feedback[id];
      if (!missionsDone.has(id)) {
        missionsDone.add(id);
        fresh.push(i);
      }
    } else {
      feedback[id] = typeof verdict === "string" ? verdict : "Read the mission again, or open a hint.";
    }
  });
  const current = focusedMission(lesson);
  if (fresh.length) {
    store.set("missions", JSON.stringify([...missionsDone]));
    for (const i of fresh) consoleUi.print(`★ Mission complete: ${plainText(lesson.missions[i].goal)}`, "ok");
    sound.success();
    if (allMissionIds.every((id) => missionsDone.has(id))) {
      // The very last mission: a victory roll, and a pointer to free play.
      toast(`All ${allMissionIds.length} missions done! You are a Duck Lab master.`);
      consoleUi.print("You finished every mission. Now invent your own: open the + page for examples to remix.", "ok");
      duck.handle("lab.say", { text: "I am a Duck Lab master!", seconds: 4 });
      duck.handle("robot.do", { skill: "roulade" });
    } else {
      toast(lessonComplete(lesson) ? "Lesson complete! Every mission done." : "Mission complete!");
      duck.handle("lab.say", { text: "Mission complete!", seconds: 2.5 });
    }
    if (fresh.includes(current)) {
      const next = lesson.missions.findIndex((_, i) => !missionsDone.has(missionId(lesson, i)));
      if (next >= 0) focus[lesson.id] = next;
    }
  } else if (!missionsDone.has(missionId(lesson, current))) {
    consoleUi.print(`Mission ${current + 1}, not yet: ${plainText(feedback[missionId(lesson, current)])}`, "info");
  }
  updateStars();
  renderLessons({ celebrate: fresh });
}

function missionFeedback(text) {
  const lesson = LESSONS[lessonIndex];
  if (!lesson) return;
  const id = missionId(lesson, focusedMission(lesson));
  if (missionsDone.has(id)) return;
  feedback[id] = text;
  renderLessons();
}

function plainText(html) {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div.textContent;
}

function renderMissions(el, lesson, celebrate) {
  const current = focusedMission(lesson);
  const doneCount = lesson.missions.filter((_, i) => missionsDone.has(missionId(lesson, i))).length;
  const head = document.createElement("h3");
  head.className = "missions-head";
  head.innerHTML = `Missions <span class="missions-count">★ ${doneCount} / ${lesson.missions.length}</span>`;
  el.appendChild(head);
  const list = document.createElement("ol");
  list.className = "missions";
  lesson.missions.forEach((m, i) => {
    const id = missionId(lesson, i);
    const isDone = missionsDone.has(id);
    const li = document.createElement("li");
    li.className = "mission";
    li.classList.toggle("done", isDone);
    li.classList.toggle("current", i === current);
    li.classList.toggle("pop", celebrate.includes(i));
    li.innerHTML = `
      <button class="mission-head" aria-expanded="${i === current}">
        <span class="mission-mark" aria-label="${isDone ? "done" : "to do"}">${isDone ? "★" : i + 1}</span>
        <span class="mission-goal">${m.goal}</span>
      </button>`;
    if (i === current) {
      const body = document.createElement("div");
      body.className = "mission-body";
      const shown = hintsShown[id] ?? 0;
      let html = "";
      if (shown) html += `<ol class="hints">${m.hints.slice(0, shown).map((h) => `<li>${h}</li>`).join("")}</ol>`;
      if (isDone) html += '<p class="mission-feedback ok">Done! Try the next one, or invent your own version.</p>';
      else if (feedback[id]) html += `<p class="mission-feedback">Not yet: ${feedback[id]}</p>`;
      else html += '<p class="mission-tip">Write your code and press Run: the mission checks itself.</p>';
      body.innerHTML = html;
      if (shown < m.hints.length) {
        const hint = document.createElement("button");
        hint.className = "hint-btn";
        hint.textContent = shown ? `Another hint (${shown + 1} of ${m.hints.length})` : `Need a hint? (1 of ${m.hints.length})`;
        hint.addEventListener("click", () => {
          hintsShown[id] = shown + 1;
          renderLessons();
        });
        body.appendChild(hint);
      }
      li.appendChild(body);
    }
    li.querySelector(".mission-head").addEventListener("click", () => {
      focus[lesson.id] = i;
      renderLessons();
    });
    list.appendChild(li);
  });
  el.appendChild(list);
}

function replaceCode(code) {
  const current = editor.code.trim();
  const known = [...LESSONS, ...EXAMPLES].some((l) => l.code.trim() === current);
  if (current && !known && current !== STARTER.trim() &&
      !window.confirm("Replace the program in the editor? (Use Save first to keep it.)")) {
    return false;
  }
  editor.code = code;
  store.set("code", code);
  return true;
}

function renderLessons({ celebrate = [] } = {}) {
  const nav = $("lesson-nav");
  nav.textContent = "";
  LESSONS.forEach((l, i) => {
    const b = document.createElement("button");
    b.textContent = String(i + 1);
    b.title = l.title;
    b.setAttribute("aria-current", String(i === lessonIndex));
    if (lessonComplete(l)) b.classList.add("done");
    b.addEventListener("click", () => showLesson(i));
    nav.appendChild(b);
  });
  const extra = document.createElement("button");
  extra.textContent = "+";
  extra.title = "Free play and examples";
  extra.setAttribute("aria-current", String(lessonIndex === LESSONS.length));
  extra.addEventListener("click", () => showLesson(LESSONS.length));
  nav.appendChild(extra);

  const el = $("lesson");
  if (lessonIndex === LESSONS.length) {
    el.innerHTML = `
      <p class="eyebrow">Free play</p>
      <h2>Examples to remix</h2>
      <p>Load one, run it, then change it. Nothing can break: <b>Reset</b> puts the duck back.</p>
      <div class="examples-list"></div>
      <h3>Good to know</h3>
      <ul>
        <li>Type <code>help(duck)</code> in the console for every command.</li>
        <li>Type <code>duck.</code> in the editor to get suggestions.</li>
        <li>Click the 3D view and drive with the arrow keys.</li>
        <li>Distances are in metres, angles in degrees.</li>
      </ul>`;
    const list = el.querySelector(".examples-list");
    for (const ex of EXAMPLES) {
      const b = document.createElement("button");
      b.textContent = ex.title;
      b.addEventListener("click", () => replaceCode(ex.code));
      list.appendChild(b);
    }
    return;
  }
  const l = LESSONS[lessonIndex];
  el.innerHTML = `
    <p class="eyebrow">Lesson ${lessonIndex + 1} of ${LESSONS.length}</p>
    <h2>${l.title}</h2>
    ${l.intro}
    <button class="load">Put this code in the editor</button>
    <div class="missions-slot"></div>
    <div class="pager">
      <button class="prev" ${lessonIndex === 0 ? "disabled" : ""}>Previous</button>
      <button class="next">${lessonIndex === LESSONS.length - 1 ? "Free play" : "Next lesson"}</button>
    </div>`;
  renderMissions(el.querySelector(".missions-slot"), l, celebrate);
  el.querySelector(".load").addEventListener("click", () => replaceCode(l.code));
  el.querySelector(".prev").addEventListener("click", () => showLesson(lessonIndex - 1));
  el.querySelector(".next").addEventListener("click", () => showLesson(lessonIndex + 1));
}

function showLesson(i) {
  lessonIndex = Math.max(0, Math.min(LESSONS.length, i));
  store.set("lesson", String(lessonIndex));
  renderLessons();
  $("lesson").scrollTop = 0;
}


function showTab(name) {
  for (const t of ["lessons", "commands"]) {
    $(`tab-${t}`).setAttribute("aria-selected", String(t === name));
    $(`pane-${t}`).hidden = t !== name;
  }
  store.set("tab", name);
}
$("tab-lessons").addEventListener("click", () => showTab("lessons"));
$("tab-commands").addEventListener("click", () => showTab("commands"));
showTab(store.get("tab") === "commands" ? "commands" : "lessons");

$("toggle-lessons").addEventListener("click", () => {
  const layout = $("layout");
  if (window.matchMedia("(max-width: 1180px)").matches) layout.classList.toggle("show-lessons");
  else layout.classList.toggle("no-lessons");
});

// ── Examples menu, files, sound, camera ──────────────────────────────────
for (const [i, ex] of [...LESSONS.map((l, k) => ({ title: `Lesson ${k + 1}: ${l.title}`, code: l.code })), ...EXAMPLES].entries()) {
  const opt = document.createElement("option");
  opt.value = String(i);
  opt.textContent = ex.title;
  $("examples").appendChild(opt);
}
$("examples").addEventListener("change", (e) => {
  const all = [...LESSONS, ...EXAMPLES];
  const pick = all[Number(e.target.value)];
  if (pick) replaceCode(pick.code);
  e.target.value = "";
});

$("btn-save").addEventListener("click", () => {
  const blob = new Blob([editor.code], { type: "text/x-python" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "my_duck_program.py";
  a.click();
  URL.revokeObjectURL(a.href);
});
$("btn-open").addEventListener("click", () => $("file-input").click());
$("file-input").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (file) replaceCode(await file.text());
  e.target.value = "";
});

const applySound = (muted) => {
  sound.setMuted(muted);
  $("btn-sound").textContent = muted ? "Sound off" : "Sound on";
};
applySound(store.get("muted") === "1");
$("btn-sound").addEventListener("click", () => {
  applySound(!sound.isMuted());
  store.set("muted", sound.isMuted() ? "1" : "0");
});

$("btn-follow").addEventListener("click", () => {
  if (!view) return;
  view.setFollow(!view.follow);
  $("btn-follow").setAttribute("aria-pressed", String(view.follow));
});
$("btn-recenter").addEventListener("click", () => view?.resetCamera());

updateStars();
renderLessons();
boot();
