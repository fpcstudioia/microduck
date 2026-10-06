// The physics side: loads the official Microduck MJCF into MuJoCo (compiled to
// WebAssembly) and adds a floor, an arena and a ball.
//
// The model is edited to match how the policies were trained (mjlab 1.3 with
// FULL_COLLISION from microduck_rl/robot/microduck_constants.py): only the two
// foot soles and the 15 servo housings collide, the feet with friction and a
// higher priority, the housings frictionless. The solver settings are mjlab's
// for the velocity task: implicitfast integrator, 10 iterations.
//
// Geoms that never collide are removed from the physics model: every body
// declares its own mass and inertia, so they change nothing for MuJoCo, and
// compiling ~40 detailed meshes in WebAssembly takes minutes. The renderer
// draws them instead, from the list `visuals` returned here.

import { ARENA_HALF, BALL_PARK, BALL_RADIUS, DEFAULT_POSE, HOME_Z, JOINT_NAMES, TIMESTEP } from "./constants.js";

export const ROBOT_DIR = "./robot";

export async function loadPhysics(mujoco) {
  const xmlText = await fetch(`${ROBOT_DIR}/robot_allcollisions.xml`).then(okText);
  const { xml, visuals, physicsMeshes } = prepareXml(xmlText);

  const vfs = new mujoco.MjVFS();
  await Promise.all(physicsMeshes.map(async (file) => {
    const buf = await fetch(`${ROBOT_DIR}/assets/${file}`).then(okBuffer);
    vfs.addBuffer(`assets/${file}`, new Uint8Array(buf));
  }));
  const model = mujoco.MjModel.from_xml_string(xml, vfs);
  const data = new mujoco.MjData(model);
  vfs.delete();

  const id = (type, name) => mujoco.mj_name2id(model, mujoco.mjtObj[type].value, name);
  const ball = model.jnt("ball_freejoint");
  for (const v of visuals) v.bodyId = id("mjOBJ_BODY", v.body);
  return {
    mujoco,
    model,
    data,
    visuals,
    qposAdr: JOINT_NAMES.map((n) => model.jnt(n).qposadr),
    dofAdr: JOINT_NAMES.map((n) => model.jnt(n).dofadr),
    gyroAdr: model.sensor("imu_ang_vel").adr,
    trunkId: id("mjOBJ_BODY", "trunk_base"),
    headBodyId: id("mjOBJ_BODY", "jaw_soft"), // the export calls the whole head "jaw_soft"
    ballQposAdr: ball.qposadr,
    ballDofAdr: ball.dofadr,
  };
}

const numbers = (s, fallback) => (s ? s.trim().split(/\s+/).map(Number) : fallback);

function prepareXml(text) {
  const doc = new DOMParser().parseFromString(text, "text/xml");
  const root = doc.documentElement;
  const worldbody = doc.querySelector("worldbody");
  const el = (tag, attrs, parent) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    parent?.appendChild(e);
    return e;
  };

  const materials = new Map(
    [...doc.querySelectorAll("asset > material")].map((m) => [m.getAttribute("name"), numbers(m.getAttribute("rgba"), [0.7, 0.7, 0.7, 1])]),
  );

  // What the renderer will draw: every visual geom, posed relative to its body.
  const visuals = [];
  const servoCount = new Map();
  for (const g of [...worldbody.querySelectorAll("geom")]) {
    const cls = g.getAttribute("class");
    const body = g.parentElement.getAttribute("name");
    if (cls === "visual") {
      const mesh = g.getAttribute("mesh");
      visuals.push({
        body,
        mesh,
        file: `${mesh}.stl`,
        pos: numbers(g.getAttribute("pos"), [0, 0, 0]),
        quat: numbers(g.getAttribute("quat"), [1, 0, 0, 0]),
        rgba: materials.get(g.getAttribute("material")) ?? [0.7, 0.7, 0.7, 1],
      });
      g.remove();
      continue;
    }
    // Training collisions. The export leaves collision geoms unnamed except
    // the soles; mjlab names the servo housings "<body>_<k>_servo_collision"
    // and switches every other robot geom off (here: removes it).
    if (cls === "collision" && g.getAttribute("mesh") === "xl330" && !g.getAttribute("name")) {
      const k = servoCount.get(body) ?? 0;
      servoCount.set(body, k + 1);
      g.setAttribute("name", `${body}_${k}_servo_collision`);
    }
    const name = g.getAttribute("name") ?? "";
    if (!/_collision$/.test(name)) {
      g.remove();
      continue;
    }
    const foot = /^(left|right)_foot_collision$/.test(name);
    g.setAttribute("contype", "1");
    g.setAttribute("conaffinity", "1");
    g.setAttribute("condim", foot ? "3" : "1");
    g.setAttribute("priority", foot ? "1" : "0");
    if (foot) g.setAttribute("friction", "1 0.005 0.0001");
  }

  // Keep only the mesh assets the physics still uses.
  const used = new Set([...worldbody.querySelectorAll("geom[mesh]")].map((g) => g.getAttribute("mesh")));
  const physicsMeshes = [];
  for (const m of [...doc.querySelectorAll("asset > mesh")]) {
    const file = m.getAttribute("file");
    const name = m.getAttribute("name") ?? file.replace(/\.stl$/i, "");
    if (used.has(name)) physicsMeshes.push(file);
    else m.remove();
  }

  el("option", {
    timestep: TIMESTEP, integrator: "implicitfast", iterations: 10, ls_iterations: 20,
  }, root);

  // Floor and arena walls.
  el("geom", { name: "floor", type: "plane", size: "0 0 0.05", condim: 3 }, worldbody);
  const t = 0.025, h = 0.06, span = ARENA_HALF + 2 * t;
  for (const [name, pos, size] of [
    ["wall_px", [ARENA_HALF + t, 0, h], [t, span, h]],
    ["wall_nx", [-ARENA_HALF - t, 0, h], [t, span, h]],
    ["wall_py", [0, ARENA_HALF + t, h], [span, t, h]],
    ["wall_ny", [0, -ARENA_HALF - t, h], [span, t, h]],
  ]) {
    el("geom", { name, type: "box", pos: pos.join(" "), size: size.join(" "), condim: 3 }, worldbody);
  }

  // The 70 mm, 15 g ball the kick policies were trained with. Added after the
  // duck so the trunk freejoint stays first in qpos.
  const ball = el("body", { name: "ball", pos: BALL_PARK.join(" ") }, worldbody);
  el("freejoint", { name: "ball_freejoint" }, ball);
  el("geom", {
    name: "ball_geom", type: "sphere", size: BALL_RADIUS, mass: 0.015,
    friction: "0.6 0.01 0.002", condim: 6, solref: "0.02 0.6",
  }, ball);

  // A HOME keyframe: trunk at HOME_Z, joints at the home pose, ball parked.
  const poseByName = new Map(JOINT_NAMES.map((n, i) => [n, DEFAULT_POSE[i]]));
  const joints = [...worldbody.querySelectorAll("joint")]
    .map((j) => poseByName.get(j.getAttribute("name")) ?? 0);
  const keyframe = el("keyframe", {}, root);
  el("key", {
    name: "HOME",
    qpos: [0, 0, HOME_Z, 1, 0, 0, 0, ...joints, ...BALL_PARK, 1, 0, 0, 0].join(" "),
    ctrl: Array.from(DEFAULT_POSE).join(" "),
  }, keyframe);

  return { xml: new XMLSerializer().serializeToString(doc), visuals, physicsMeshes };
}

async function okText(r) {
  if (!r.ok) throw new Error(`${r.url}: ${r.status}`);
  return r.text();
}

async function okBuffer(r) {
  if (!r.ok) throw new Error(`${r.url}: ${r.status}`);
  return r.arrayBuffer();
}
