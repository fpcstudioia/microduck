// The virtual Microduck: the trained policies driving the simulated body, and a
// small stand-in for `robotd`, the daemon that runs on the real robot.
//
// You never move a joint yourself. You send *intents*, exactly like on the real
// duck, and the policies turn them into joint targets 50 times a second:
//
//   robot.move   {vx, vy, vyaw}         continuous: expires 0.5 s after the last one
//   robot.head   {neck_pitch, head_pitch, head_yaw, head_roll}   continuous
//   robot.mouth  {open}                 continuous (the mouth is not part of any policy)
//   robot.look   {x, y, z}              answered: the head joints it will use
//   robot.do     {skill}                answered: {accepted, reason}
//   robot.stop                          answered
//   robot.state                         answered: a snapshot of the duck
//
// Methods starting with "lab." only exist in this playground (speech bubbles,
// paint, pen, ball, stars, reset). A real duck will not know them.

import {
  CMD_SIZE, CTRL_DT, DECIMATION, DEFAULT_POSE, HEAD_MAX, INTENT_TTL, NUM_JOINTS, OBS_SIZE,
  SKILLS, VX_MAX, VY_MAX, VYAW_MAX, BALL_PARK, BALL_RADIUS, ARENA_HALF,
} from "./constants.js";

const CMD_ALPHA = 0.2; // robotd [control] cmd_alpha: twist smoothing per 50 Hz tick
const HEAD_ALPHA = 0.2; // robotd [control] head_alpha
const FALLEN_GZ = -0.5; // trunk tilted more than ~60 degrees
const RESPAWN_AFTER = 8; // s fallen before the lab puts the duck back on its feet
const STAR_RADIUS = 0.12; // m, how close the trunk must pass to collect a star
const SKILL_NAMES = Object.keys(SKILLS);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export class VirtualDuck {
  constructor(physics, sessions, ort) {
    this.p = physics;
    this.sessions = sessions;
    this.ort = ort;
    this.listeners = new Set();
    this.obs = new Float32Array(OBS_SIZE);
    this.cmd = new Float32Array(CMD_SIZE);
    this.lastAction = new Float32Array(NUM_JOINTS);
    this.pendingTargets = new Float32Array(DEFAULT_POSE);
    this.twist = [0, 0, 0];
    this.headCmd = [0, 0, 0, 0];
    this.waiters = [];
    this.world = { stars: [], starsCollected: 0, ballInPlay: false };
    this.pen = { down: false, color: "#ff7a1a", points: [], version: 0 };
    this.paint = null;
    this.bubble = null;
    // Simulated seconds since the lab started. Never goes back, not even on a
    // reset: a Python program may be sleeping until a given time.
    this.t = 0;
    this.reset();
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(type, payload = {}) {
    for (const fn of this.listeners) fn(type, payload);
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────
  reset({ keepWorld = true } = {}) {
    const { mujoco, model, data } = this.p;
    mujoco.mj_resetDataKeyframe(model, data, 0);
    mujoco.mj_forward(model, data);
    this.mode = { name: "walk" };
    this.intents = {
      move: { value: [0, 0, 0], at: -Infinity },
      head: { value: [0, 0, 0, 0], at: -Infinity },
      mouth: { value: 0, at: -Infinity },
    };
    this.twist = [0, 0, 0];
    this.headCmd = [0, 0, 0, 0];
    this.lastAction.fill(0);
    this.pendingTargets.set(DEFAULT_POSE);
    this.fallenSince = null;
    this.odometer = 0;
    this.lastXY = [0, 0];
    this.penXY = null;
    this.pen.points = [];
    this.pen.version++;
    if (!keepWorld) {
      this.world.stars = [];
      this.world.starsCollected = 0;
      this.paint = null;
    }
    this.parkBall();
    for (const s of this.world.stars) s.collected = false;
    this.world.starsCollected = 0;
    if (this.track) this.track.lastHeading = this.heading();
    this.emit("reset");
  }

  // Start recording where the duck goes (the box it stays in, how much it
  // turned). The lab's missions read it when a program ends.
  startTrack() {
    const x = this.qpos[0], y = this.qpos[1];
    this.track = { minX: x, maxX: x, minY: y, maxY: y, turned: 0, lastHeading: this.heading(), ball: null, balls: [] };
    return this.track;
  }

  // ── Small readers ──────────────────────────────────────────────────────
  get qpos() { return this.p.data.qpos; }

  heading() {
    const q = this.qpos;
    return Math.atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] * q[5] + q[6] * q[6]));
  }

  gravity() {
    // World "down" (0, 0, -1) expressed in the trunk frame, which is what the
    // IMU reports. Same arithmetic as quat_rotate_inverse in infer_policy.py:
    // t = 2 (q_xyz x v);  v' = v - w t + q_xyz x t
    const a = this.p.trunkId * 4, xq = this.p.data.xquat;
    const w = xq[a], x = xq[a + 1], y = xq[a + 2], z = xq[a + 3];
    const tx = 2 * -y, ty = 2 * x, tz = 0; // q_xyz x (0, 0, -1), doubled
    return [
      0 - w * tx + (y * tz - z * ty),
      0 - w * ty + (z * tx - x * tz),
      -1 - w * tz + (x * ty - y * tx),
    ];
  }

  isFallen() {
    return this.gravity()[2] > FALLEN_GZ || this.qpos[2] < 0.03;
  }

  // ── The 50 Hz control step ─────────────────────────────────────────────
  async step() {
    const { mujoco, model, data, qposAdr, dofAdr, gyroAdr } = this.p;
    const session = this.activeSession();
    this.updateCommand();

    const obs = this.obs;
    const sens = data.sensordata, qpos = data.qpos, qvel = data.qvel;
    let i = 0;
    for (let a = 0; a < 3; a++) obs[i++] = sens[gyroAdr + a];
    for (const g of this.gravity()) obs[i++] = g;
    for (let j = 0; j < NUM_JOINTS; j++) obs[i++] = qpos[qposAdr[j]] - DEFAULT_POSE[j];
    for (let j = 0; j < NUM_JOINTS; j++) obs[i++] = qvel[dofAdr[j]];
    for (let j = 0; j < NUM_JOINTS; j++) obs[i++] = this.lastAction[j];
    for (let c = 0; c < CMD_SIZE; c++) obs[i++] = this.cmd[c];

    const feeds = { [session.inputNames[0]]: new this.ort.Tensor("float32", obs, [1, OBS_SIZE]) };
    const out = await session.run(feeds);
    const act = out[session.outputNames[0]].data;

    // The servos receive the previous step's targets: the policies were
    // trained with 15-30 ms of actuator delay, and one 20 ms step of lag
    // makes this simulated duck walk noticeably better.
    const ctrl = data.ctrl;
    for (let j = 0; j < NUM_JOINTS; j++) ctrl[j] = this.pendingTargets[j];
    if (act.every(Number.isFinite)) {
      this.lastAction.set(act);
      for (let j = 0; j < NUM_JOINTS; j++) this.pendingTargets[j] = DEFAULT_POSE[j] + act[j];
    }
    for (let s = 0; s < DECIMATION; s++) mujoco.mj_step(model, data);
    this.t += CTRL_DT;

    if (!Number.isFinite(qpos[0]) || !Number.isFinite(qpos[2])) {
      this.reset();
      this.emit("message", { text: "The simulation blew up, so the duck was put back at the start." });
      return;
    }
    this.advanceMode();
    this.watchFalls();
    this.trackWorld();
    this.resolveWaiters();
  }

  activeSession() {
    const m = this.mode;
    if (m.name === "skill") return this.sessions[SKILLS[m.skill].policy];
    if (m.name === "sit") return this.sessions.alpha_sitstand;
    return this.sessions.walk;
  }

  live(intent) {
    return this.t - intent.at <= INTENT_TTL;
  }

  updateCommand() {
    const cmd = this.cmd;
    cmd.fill(0);
    const m = this.mode;
    const free = m.name === "walk" && !this.fallenSince;

    // Twist: smoothed toward the latest move intent while it is fresh.
    const target = free && this.live(this.intents.move) ? this.intents.move.value : [0, 0, 0];
    for (let k = 0; k < 3; k++) this.twist[k] += CMD_ALPHA * (target[k] - this.twist[k]);
    if (!free) this.twist = [0, 0, 0];

    const headTarget = this.live(this.intents.head) ? this.intents.head.value : [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) this.headCmd[k] += HEAD_ALPHA * (headTarget[k] - this.headCmd[k]);

    if (m.name === "walk") {
      cmd.set(this.twist, 0);
      cmd.set(this.headCmd, 3);
    } else if (m.name === "sit") {
      cmd[0] = m.phase === "rising" ? 0 : 1; // posture flag: 1 sit, 0 stand
      cmd.set(this.headCmd, 3);
    } else if (m.name === "skill" && SKILLS[m.skill].phasePeriod) {
      // Ground pick: the phase of the gesture, encoded as [cos, sin, 0].
      const phase = (this.t - m.start) / SKILLS[m.skill].phasePeriod;
      cmd[0] = Math.cos(2 * Math.PI * phase);
      cmd[1] = Math.sin(2 * Math.PI * phase);
    }
    // Kicks and the roulade were trained with an all-zero command.
  }

  advanceMode() {
    const m = this.mode;
    if (m.name === "skill" && this.t >= m.until) {
      this.mode = { name: "walk", settleUntil: this.t + SKILLS[m.skill].settle };
      this.emit("skill-end", { skill: m.skill });
    } else if (m.name === "sit" && this.t >= m.until) {
      if (m.phase === "sitting") this.mode = { name: "sit", phase: "seated", until: Infinity };
      else if (m.phase === "rising") {
        this.mode = { name: "walk", settleUntil: this.t + 0.3 };
        this.emit("skill-end", { skill: "sit_toggle" });
      }
    }
  }

  watchFalls() {
    // A roll goes upside down on purpose, and lands during the settling time
    // after the skill: judge falls only once both are over.
    const m = this.mode;
    if (m.name === "skill" || (m.settleUntil && this.t < m.settleUntil)) return;
    if (this.isFallen()) {
      if (this.fallenSince === null) {
        this.fallenSince = this.t;
        this.emit("fell");
      } else if (this.t - this.fallenSince > RESPAWN_AFTER) {
        this.reset();
        this.emit("message", { text: "The duck could not get up, so the lab put it back on its feet." });
      }
    } else if (this.fallenSince !== null && this.gravity()[2] < -0.85) {
      this.fallenSince = null;
      this.mode = { name: "walk", settleUntil: this.t + 0.5 };
      this.emit("got-up");
    }
  }

  trackWorld() {
    const x = this.qpos[0], y = this.qpos[1];
    this.odometer += Math.hypot(x - this.lastXY[0], y - this.lastXY[1]);
    this.lastXY = [x, y];
    // The pen follows a smoothed position: the trunk sways from foot to foot
    // at every step, which would draw a zigzag.
    if (!this.penXY) this.penXY = [x, y];
    this.penXY[0] += 0.05 * (x - this.penXY[0]);
    this.penXY[1] += 0.05 * (y - this.penXY[1]);
    if (this.pen.down) {
      const [px, py] = this.penXY;
      const last = this.pen.points[this.pen.points.length - 1];
      if (!last || last.up || Math.hypot(px - last.x, py - last.y) > 0.01 || last.color !== this.pen.color) {
        this.pen.points.push({ x: px, y: py, color: this.pen.color, gap: !last || last.up === true });
        this.pen.version++;
      }
    }
    if (this.track) {
      const t = this.track, h = this.heading();
      t.minX = Math.min(t.minX, x); t.maxX = Math.max(t.maxX, x);
      t.minY = Math.min(t.minY, y); t.maxY = Math.max(t.maxY, y);
      // Only count turns made on the feet: in a roll or a fall the trunk
      // tips over and its heading jumps by up to 180 degrees.
      if (this.gravity()[2] < -0.7) {
        t.turned += Math.atan2(Math.sin(h - t.lastHeading), Math.cos(h - t.lastHeading)) * 180 / Math.PI;
      }
      t.lastHeading = h;
      // Only balls placed by this program are followed: one left at a wall by
      // an earlier program must not count as a goal.
      if (this.world.ballInPlay && t.ball) {
        const bx = this.qpos[this.p.ballQposAdr], by = this.qpos[this.p.ballQposAdr + 1];
        const b = t.ball;
        b.minX = Math.min(b.minX, bx); b.maxX = Math.max(b.maxX, bx);
        b.minY = Math.min(b.minY, by); b.maxY = Math.max(b.maxY, by);
      }
    }
    for (const s of this.world.stars) {
      if (!s.collected && Math.hypot(x - s.x, y - s.y) < STAR_RADIUS) {
        s.collected = true;
        this.world.starsCollected++;
        const left = this.world.stars.filter((st) => !st.collected).length;
        this.emit("star", { x: s.x, y: s.y, left });
      }
    }
    if (this.world.ballInPlay) {
      const b = this.p.ballQposAdr, q = this.qpos;
      if (Math.abs(q[b]) > ARENA_HALF + 0.3 || Math.abs(q[b + 1]) > ARENA_HALF + 0.3 || q[b + 2] < -0.5) {
        this.parkBall();
      }
    }
  }

  // ── Waiting on simulated time (used by the Python bridge) ──────────────
  sleep(seconds) {
    const until = this.t + Math.max(0, num(seconds));
    return new Promise((resolve) => this.waiters.push({ until, resolve }));
  }

  resolveWaiters() {
    if (!this.waiters.length) return;
    const due = this.waiters.filter((w) => this.t >= w.until - 1e-9);
    this.waiters = this.waiters.filter((w) => this.t < w.until - 1e-9);
    for (const w of due) w.resolve();
  }

  // Resolves once the ball has stopped rolling, or after `limit` simulated
  // seconds. A program can end while a kicked ball is still on its way.
  async ballSettled(limit = 4) {
    const end = this.t + limit;
    const v = this.p.data.qvel, d = this.p.ballDofAdr;
    while (this.world.ballInPlay && this.t < end && Math.hypot(v[d], v[d + 1]) > 0.05) {
      await this.sleep(0.1);
    }
  }

  cancelWaiters() {
    for (const w of this.waiters) w.resolve();
    this.waiters = [];
  }

  // ── Intents (the robotd-style API) ─────────────────────────────────────
  // Returns the JSON-RPC result for requests, undefined for notifications.
  async handle(method, params = {}) {
    params = params ?? {};
    switch (method) {
      case "robot.move": {
        const value = [
          clamp(num(params.vx), -VX_MAX, VX_MAX),
          clamp(num(params.vy), -VY_MAX, VY_MAX),
          clamp(num(params.vyaw), -VYAW_MAX, VYAW_MAX),
        ];
        this.intents.move = { value, at: this.t, asked: [num(params.vx), num(params.vy), num(params.vyaw)] };
        return undefined;
      }
      case "robot.head": {
        const raw = [params.neck_pitch, params.head_pitch, params.head_yaw, params.head_roll].map((v) => num(v));
        this.intents.head = { value: raw.map((v, k) => clamp(v, -HEAD_MAX[k], HEAD_MAX[k])), at: this.t };
        return undefined;
      }
      case "robot.mouth":
        this.intents.mouth = { value: clamp(num(params.open), 0, 1), at: this.t };
        return undefined;
      case "robot.stop":
        this.intents.move = { value: [0, 0, 0], at: this.t };
        return { accepted: true };
      case "robot.look":
        return this.look(num(params.x, 1), num(params.y), num(params.z), num(params.neck_pitch));
      case "robot.do":
        return this.doSkill(String(params.skill ?? ""));
      case "robot.state":
        return this.state();
      case "robot.skills":
        return { skills: SKILL_NAMES };

      case "lab.sleep":
        await this.sleep(params.seconds);
        return { t: this.t };
      case "lab.say":
        this.bubble = { text: String(params.text ?? "").slice(0, 140), until: this.t + clamp(num(params.seconds, 2.5), 0.5, 10) };
        this.emit("say", { text: this.bubble.text });
        return { accepted: true };
      case "lab.quack":
        this.emit("quack");
        return { accepted: true };
      case "lab.paint":
        this.paint = params.color ? cssColor(params.color) : null;
        this.emit("paint", { color: this.paint });
        return { accepted: true };
      case "lab.pen":
        if (params.color) this.pen.color = cssColor(params.color);
        if (params.down !== undefined) {
          this.pen.down = Boolean(params.down);
          if (!this.pen.down && this.pen.points.length) this.pen.points[this.pen.points.length - 1].up = true;
        }
        if (params.clear) {
          this.pen.points = [];
          this.pen.version++;
        }
        return { accepted: true };
      case "lab.ball":
        return this.placeBall(params);
      case "lab.star":
        return this.addStar(num(params.x), num(params.y));
      case "lab.clear":
        this.world.stars = [];
        this.world.starsCollected = 0;
        this.parkBall();
        this.pen.points = [];
        this.pen.version++;
        this.emit("world");
        return { accepted: true };
      case "lab.reset":
        this.reset({ keepWorld: params.keep_world !== false });
        return { accepted: true };
      default: {
        const err = new Error(`unknown method "${method}"`);
        err.code = -32601;
        throw err;
      }
    }
  }

  doSkill(skill) {
    const refuse = (reason) => {
      this.emit("refused", { skill, reason });
      return { accepted: false, reason };
    };
    if (!SKILLS[skill]) {
      return refuse(`this robot has no skill called "${skill}" (it knows: ${SKILL_NAMES.join(", ")})`);
    }
    if (this.fallenSince !== null) return refuse("the duck has fallen and is getting back up");
    const m = this.mode;
    if (m.name === "skill") return refuse(`${m.skill} is still running`);
    if (m.name === "sit") {
      if (skill !== "sit_toggle") return refuse("the duck is sitting: send sit_toggle to stand up first");
      if (m.phase !== "seated") return refuse(m.phase === "sitting" ? "the duck is still sitting down" : "the duck is still standing up");
      this.mode = { name: "sit", phase: "rising", until: this.t + SKILLS.sit_toggle.riseSeconds };
      this.emit("skill-start", { skill });
      return { accepted: true };
    }
    if (m.settleUntil && this.t < m.settleUntil) return refuse("the duck is still finishing its last move");
    if (skill === "sit_toggle") {
      this.mode = { name: "sit", phase: "sitting", until: this.t + SKILLS.sit_toggle.sitSeconds };
    } else {
      this.mode = { name: "skill", skill, start: this.t, until: this.t + SKILLS[skill].duration };
    }
    this.intents.move = { value: [0, 0, 0], at: -Infinity };
    this.emit("skill-start", { skill });
    return { accepted: true };
  }

  // Aim the head at a point given in the trunk frame (metres: x forward, y
  // left, z up), like robotd's gaze IK but simplified: yaw toward the point,
  // then pitch the head up or down to it. Returns the joints it will send.
  look(x, y, z, neckPitch = 0) {
    const HEAD_HEIGHT = 0.07; // the camera sits roughly this far above the trunk origin
    let yaw = Math.atan2(y, x);
    let up = Math.atan2(z - HEAD_HEIGHT, Math.hypot(x, y));
    const head = { neck_pitch: neckPitch, head_pitch: -up, head_yaw: yaw, head_roll: 0 };
    const caps = { neck_pitch: HEAD_MAX[0], head_pitch: HEAD_MAX[1], head_yaw: HEAD_MAX[2] };
    let clamped = false;
    for (const k of Object.keys(caps)) {
      const c = clamp(head[k], -caps[k], caps[k]);
      if (c !== head[k]) clamped = true;
      head[k] = c;
    }
    this.intents.head = {
      value: [head.neck_pitch, head.head_pitch, head.head_yaw, head.head_roll], at: this.t,
    };
    return { head, clamped };
  }

  // ── Lab-only world objects ─────────────────────────────────────────────
  placeBall(params) {
    const { mujoco, model, data, ballQposAdr: b, ballDofAdr: d } = this.p;
    let x, y;
    if (params.x === undefined || params.x === null) {
      // In front of the left foot, where the kick policy was trained to find
      // it (ball_kick_env_cfg: 9 cm ahead, 4.2 cm to the side).
      const yaw = this.heading(), fwd = 0.09, left = 0.042;
      x = this.qpos[0] + Math.cos(yaw) * fwd - Math.sin(yaw) * left;
      y = this.qpos[1] + Math.sin(yaw) * fwd + Math.cos(yaw) * left;
    } else {
      x = num(params.x);
      y = num(params.y);
    }
    const lim = ARENA_HALF - BALL_RADIUS - 0.01;
    x = clamp(x, -lim, lim);
    y = clamp(y, -lim, lim);
    const q = data.qpos, v = data.qvel;
    q.set([x, y, BALL_RADIUS + 0.005, 1, 0, 0, 0], b);
    for (let k = 0; k < 6; k++) v[d + k] = 0;
    mujoco.mj_forward(model, data);
    this.world.ballInPlay = true;
    if (this.track) {
      // Each ball placed during a program gets its own record of where it went.
      this.track.ball = { x0: x, y0: y, minX: x, maxX: x, minY: y, maxY: y };
      this.track.balls.push(this.track.ball);
    }
    this.emit("world");
    return { accepted: true, x, y };
  }

  parkBall() {
    const { mujoco, model, data, ballQposAdr: b, ballDofAdr: d } = this.p;
    data.qpos.set([...BALL_PARK, 1, 0, 0, 0], b);
    for (let k = 0; k < 6; k++) data.qvel[d + k] = 0;
    mujoco.mj_forward(model, data);
    this.world.ballInPlay = false;
  }

  addStar(x, y) {
    const lim = ARENA_HALF - 0.1;
    const star = { x: clamp(x, -lim, lim), y: clamp(y, -lim, lim), collected: false };
    this.world.stars.push(star);
    this.emit("world");
    return { accepted: true, x: star.x, y: star.y };
  }

  // ── What the duck reports back ─────────────────────────────────────────
  state() {
    const q = this.qpos, v = this.p.data.qvel, m = this.mode;
    const ball = this.world.ballInPlay ? { x: round(q[this.p.ballQposAdr]), y: round(q[this.p.ballQposAdr + 1]) } : null;
    const moveLive = this.live(this.intents.move);
    let activity = "standing";
    if (this.fallenSince !== null) activity = "fallen";
    else if (m.name === "skill") activity = m.skill;
    else if (m.name === "sit") activity = { sitting: "sitting down", seated: "sitting", rising: "standing up" }[m.phase];
    else if (Math.hypot(this.twist[0], this.twist[1]) > 0.05 || Math.abs(this.twist[2]) > 0.1) activity = "walking";
    const settling = m.name === "walk" && m.settleUntil && this.t < m.settleUntil;
    return {
      time: round(this.t, 2),
      x: round(q[0]), y: round(q[1]), z: round(q[2]),
      heading: round(this.heading() * 180 / Math.PI, 1),
      speed: round(Math.hypot(v[0], v[1])),
      activity,
      // Busy: a skill is running or finishing, the duck is sitting down or
      // standing up, or getting up after a fall. Sitting still is not busy.
      busy: m.name === "skill" || (m.name === "sit" && m.phase !== "seated") ||
        this.fallenSince !== null || Boolean(settling),
      sitting: m.name === "sit" && m.phase !== "rising",
      fallen: this.fallenSince !== null,
      move_asked: moveLive ? (this.intents.move.asked ?? this.intents.move.value).map((n) => round(n)) : [0, 0, 0],
      move_applied: this.twist.map((n) => round(n)),
      head: this.headCmd.map((n) => round(n)),
      mouth: round(this.mouth()),
      odometer: round(this.odometer, 2),
      ball,
      stars_left: this.world.stars.filter((s) => !s.collected).length,
      stars_total: this.world.stars.length,
    };
  }

  mouth() {
    return this.live(this.intents.mouth) ? this.intents.mouth.value : 0;
  }
}

// A colour name or code the browser knows ("red", "deepskyblue", "#ff00aa",
// "rgb(0, 128, 255)"), returned as "#rrggbb". Anything else is refused with a
// message for the learner: an unknown colour would otherwise draw in black.
let colorCanvas = null;
function cssColor(value) {
  const c = String(value).trim();
  const known = c && CSS.supports("color", c) && !/^(transparent|currentcolor|inherit|initial|unset|revert)/i.test(c);
  if (!known) throw new Error(`"${c}" is not a colour the duck knows. Try "red", "deepskyblue" or a code like "#ff00aa".`);
  const ctx = (colorCanvas ??= document.createElement("canvas").getContext("2d"));
  ctx.fillStyle = "#000";
  ctx.fillStyle = c;
  return ctx.fillStyle;
}

function round(v, digits = 3) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
