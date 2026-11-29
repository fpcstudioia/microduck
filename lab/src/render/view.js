// The 3D view. Everything the duck is made of is drawn from MuJoCo's own copy
// of the meshes, placed every frame where the physics says they are.
//
// MuJoCo is Z-up and three.js is Y-up: the whole world lives in a group
// rotated by -90 degrees around X, so inside it we use MuJoCo coordinates
// (x forward from the start, y to the left, z up) without converting.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { ARENA_HALF, BALL_RADIUS } from "../sim/constants.js";
import { ROBOT_DIR } from "../sim/physics.js";

const ORANGE = [1, 0.403922, 0.121569]; // the duck's paintable parts
// The lower beak. In the head body's frame x is up, y is left and -z is
// forward; the beak hinges at the back edge of the "jaw" part. Cosmetic only:
// no policy moves the mouth, on the real robot either.
const MOUTH_MESHES = new Set(["jaw", "jaw_soft"]);
const MOUTH_MAX = 0.35; // rad the beak opens at mouth = 1
const MOUTH_PIVOT = new THREE.Vector3(0.006, 0, -0.012);
const MOUTH_AXIS = new THREE.Vector3(0, 1, 0);

export async function createView(container, physics, duck, onProgress = () => {}) {
  const { data } = physics;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfeaf3);
  scene.fog = new THREE.Fog(0xdfeaf3, 6, 14);

  // Start behind the duck and a little to its right, so "left" for the duck
  // is left on the screen too.
  const CAMERA_OFFSET = new THREE.Vector3(-1.0, 0.6, 0.4);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 50);
  camera.position.copy(CAMERA_OFFSET).add(new THREE.Vector3(0.2, 0.1, 0));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0.2, 0.1, 0);
  controls.enableDamping = true;
  controls.minDistance = 0.25;
  controls.maxDistance = 6;
  controls.maxPolarAngle = Math.PI * 0.49;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c4cf, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-1.5, 3, 1.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -0.6;
  sun.shadow.camera.right = 0.6;
  sun.shadow.camera.top = 0.6;
  sun.shadow.camera.bottom = -0.6;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 8;
  sun.shadow.bias = -0.0004;
  scene.add(sun, sun.target);

  const world = new THREE.Group();
  world.rotation.x = -Math.PI / 2;
  scene.add(world);

  buildFloor(world);
  const duckParts = await buildDuck(world, physics.visuals, onProgress);
  const ballMesh = buildBall(world);
  const heading = buildHeadingArrow(world);
  const trail = buildTrail(world);
  const stars = new StarField(world);

  // Speech bubble: an HTML element that follows the duck's head on screen.
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.hidden = true;
  container.appendChild(bubble);

  const tmpM = new THREE.Matrix4();
  const tmpM2 = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();
  const headWorld = new THREE.Vector3();
  let follow = true;
  let lastDuck = null;

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  // Beak hinge: translate to the pivot, rotate, translate back (head frame).
  const hinge = (angle) => tmpM2
    .makeTranslation(MOUTH_PIVOT.x, MOUTH_PIVOT.y, MOUTH_PIVOT.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(MOUTH_AXIS, angle))
    .multiply(new THREE.Matrix4().makeTranslation(-MOUTH_PIVOT.x, -MOUTH_PIVOT.y, -MOUTH_PIVOT.z));

  function syncDuck() {
    const bx = data.xpos, bm = data.xmat;
    const mouthAngle = duck.mouth() * MOUTH_MAX;
    const mouthHinge = mouthAngle > 0.001 ? hinge(mouthAngle) : null;
    for (const part of duckParts) {
      const b = part.bodyId, r = b * 9, p = b * 3;
      // World pose of the body (from MuJoCo), then the part's place on it.
      tmpM.set(
        bm[r], bm[r + 1], bm[r + 2], bx[p],
        bm[r + 3], bm[r + 4], bm[r + 5], bx[p + 1],
        bm[r + 6], bm[r + 7], bm[r + 8], bx[p + 2],
        0, 0, 0, 1,
      );
      if (part.mouth && mouthHinge) tmpM.multiply(mouthHinge);
      part.mesh.matrix.multiplyMatrices(tmpM, part.local);
    }
  }

  function syncBall() {
    const q = data.qpos, b = physics.ballQposAdr;
    ballMesh.visible = duck.world.ballInPlay;
    if (!ballMesh.visible) return;
    ballMesh.position.set(q[b], q[b + 1], q[b + 2]);
    ballMesh.quaternion.set(q[b + 4], q[b + 5], q[b + 6], q[b + 3]);
  }

  function render() {
    const q = data.qpos;
    syncDuck();
    syncBall();
    heading.position.set(q[0], q[1], 0.002);
    heading.rotation.z = duck.heading();
    heading.visible = !duck.isFallen();
    trail.update(duck.pen);
    stars.update(duck.world.stars, duck.t);

    // Follow camera: keep the same offset to the duck while it moves.
    const here = new THREE.Vector3(q[0], 0.1, -q[1]); // three.js coordinates
    if (follow && lastDuck) {
      const d = here.clone().sub(lastDuck);
      if (d.lengthSq() < 0.25) {
        camera.position.add(d);
        controls.target.add(d);
      }
    }
    lastDuck = here;
    sun.position.set(here.x - 1.5, 3, here.z + 1.5);
    sun.target.position.copy(here);
    controls.update();
    renderer.render(scene, camera);

    // Speech bubble above the head.
    const b = duck.bubble;
    if (b && duck.t < b.until) {
      const hb = physics.headBodyId;
      headWorld.set(data.xpos[hb * 3], data.xpos[hb * 3 + 2] + 0.09, -data.xpos[hb * 3 + 1]);
      tmpV.copy(headWorld).project(camera);
      bubble.hidden = tmpV.z > 1;
      bubble.textContent = b.text;
      bubble.style.left = `${(tmpV.x * 0.5 + 0.5) * container.clientWidth}px`;
      bubble.style.top = `${(-tmpV.y * 0.5 + 0.5) * container.clientHeight}px`;
    } else {
      bubble.hidden = true;
    }
  }

  function setPaint(color) {
    for (const m of paintable) {
      m.color.copy(color ? new THREE.Color(color) : m.userData.original);
    }
  }

  // Behind the duck again, whichever way it faces.
  function resetCamera() {
    const q = data.qpos;
    const here = new THREE.Vector3(q[0], 0.1, -q[1]);
    const behind = CAMERA_OFFSET.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), duck.heading());
    const ahead = new THREE.Vector3(0.2, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), duck.heading());
    controls.target.copy(here).add(ahead);
    camera.position.copy(here).add(ahead).add(behind);
    lastDuck = here;
  }

  return {
    render,
    setPaint,
    resetCamera,
    setFollow(v) { follow = v; },
    get follow() { return follow; },
    pop: (x, y) => stars.pop(x, y),
    renderer,
    camera,
    controls,
  };
}

// ── The duck ─────────────────────────────────────────────────────────────
// Each visual part is an STL file placed on a body of the MuJoCo model, with
// the position and rotation written in the MJCF.
const paintable = [];

async function buildDuck(world, visuals, onProgress) {
  const loader = new STLLoader();
  const files = [...new Set(visuals.map((v) => v.file))];
  const geometries = new Map();
  let loaded = 0;
  await Promise.all(files.map(async (file) => {
    const res = await fetch(`${ROBOT_DIR}/assets/${file}`);
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    geometries.set(file, loader.parse(await res.arrayBuffer()));
    onProgress(++loaded / files.length);
  }));

  const materials = new Map();
  const parts = [];
  for (const v of visuals) {
    const key = v.rgba.join(",");
    let mat = materials.get(key);
    if (!mat) {
      const color = new THREE.Color().setRGB(v.rgba[0], v.rgba[1], v.rgba[2], THREE.SRGBColorSpace);
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 });
      mat.userData.original = color.clone();
      if (ORANGE.every((c, i) => Math.abs(v.rgba[i] - c) < 0.01)) paintable.push(mat);
      materials.set(key, mat);
    }
    const mesh = new THREE.Mesh(geometries.get(v.file), mat);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    world.add(mesh);
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(...v.pos),
      new THREE.Quaternion(v.quat[1], v.quat[2], v.quat[3], v.quat[0]),
      new THREE.Vector3(1, 1, 1),
    );
    parts.push({ bodyId: v.bodyId, mesh, local, mouth: MOUTH_MESHES.has(v.mesh) });
  }
  return parts;
}

// ── Floor with a coordinate grid ─────────────────────────────────────────
function buildFloor(world) {
  const size = 2 * ARENA_HALF + 0.2; // m covered by the grid texture
  const px = 2048;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  const c = canvas.getContext("2d");
  const toPx = (m) => ((m + size / 2) / size) * px;
  c.fillStyle = "#f6f3ec";
  c.fillRect(0, 0, px, px);
  for (let m = -ARENA_HALF; m <= ARENA_HALF + 1e-6; m += 0.1) {
    const major = Math.abs(m * 2 - Math.round(m * 2)) < 1e-6;
    c.strokeStyle = major ? "#c9c2b3" : "#e6e0d4";
    c.lineWidth = major ? 3 : 1.5;
    const p = toPx(m);
    c.beginPath(); c.moveTo(p, toPx(-ARENA_HALF)); c.lineTo(p, toPx(ARENA_HALF)); c.stroke();
    c.beginPath(); c.moveTo(toPx(-ARENA_HALF), p); c.lineTo(toPx(ARENA_HALF), p); c.stroke();
  }
  // Axes through the start point. Canvas y grows downward = MuJoCo -y.
  c.lineWidth = 5;
  c.strokeStyle = "#e0584f"; // x
  c.beginPath(); c.moveTo(toPx(0), toPx(0)); c.lineTo(toPx(ARENA_HALF), toPx(0)); c.stroke();
  c.strokeStyle = "#3d9a5f"; // y
  c.beginPath(); c.moveTo(toPx(0), toPx(0)); c.lineTo(toPx(0), toPx(-ARENA_HALF)); c.stroke();
  c.font = "bold 34px system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (const m of [-1, -0.5, 0.5, 1]) {
    c.fillStyle = "#e0584f";
    c.fillText(`x ${m}`, toPx(m), toPx(0) + 34);
    c.fillStyle = "#3d9a5f";
    c.fillText(`y ${m}`, toPx(0) + 52, toPx(-m));
  }
  c.fillStyle = "#8a8172";
  c.fillText("start", toPx(0) - 50, toPx(0) + 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }),
  );
  floor.receiveShadow = true;
  world.add(floor);

  const outside = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: 0xd3dde6, roughness: 1 }),
  );
  outside.position.z = -0.001;
  outside.receiveShadow = true;
  world.add(outside);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x7fa7c9, roughness: 0.7 });
  const t = 0.025, h = 0.06, span = ARENA_HALF + 2 * t;
  for (const [x, y, sx, sy] of [
    [ARENA_HALF + t, 0, t, span], [-ARENA_HALF - t, 0, t, span],
    [0, ARENA_HALF + t, span, t], [0, -ARENA_HALF - t, span, t],
  ]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2 * sx, 2 * sy, 2 * h), wallMat);
    wall.position.set(x, y, h);
    wall.castShadow = true;
    wall.receiveShadow = true;
    world.add(wall);
  }
}

function buildBall(world) {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 128;
  const c = canvas.getContext("2d");
  c.fillStyle = "#ffffff"; c.fillRect(0, 0, 256, 128);
  c.fillStyle = "#2f80ed";
  for (let i = 0; i < 4; i++) c.fillRect(i * 64, 0, 32, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS, 32, 16),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 }),
  );
  ball.castShadow = true;
  ball.visible = false;
  world.add(ball);
  return ball;
}

// A flat arrow on the floor under the duck: which way is "forward".
function buildHeadingArrow(world) {
  const shape = new THREE.Shape();
  shape.moveTo(0.16, 0);
  shape.lineTo(0.11, 0.03);
  shape.lineTo(0.11, 0.012);
  shape.lineTo(0.07, 0.012);
  shape.lineTo(0.07, -0.012);
  shape.lineTo(0.11, -0.012);
  shape.lineTo(0.11, -0.03);
  shape.closePath();
  const arrow = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  world.add(arrow);
  return arrow;
}

// The pen: flat ribbons on the floor following the duck.
function buildTrail(world) {
  const geom = new THREE.BufferGeometry();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.z = 0.001;
  mesh.frustumCulled = false;
  world.add(mesh);
  let version = -1;
  let builtAt = 0, buildMs = 0;
  const W = 0.008; // half width, m
  const color = new THREE.Color();
  return {
    update(pen) {
      if (pen.version === version) return;
      // A very long drawing takes a while to rebuild: then rebuild less often,
      // so that drawing never takes more than a fifth of the time.
      const now = performance.now();
      if (pen.points.length && now - builtAt < 5 * buildMs) return;
      version = pen.version;
      builtAt = now;
      const pts = pen.points;
      const pos = [], col = [];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (b.gap) continue;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * W, ny = (dx / len) * W;
        const quad = [
          a.x + nx, a.y + ny, a.x - nx, a.y - ny, b.x + nx, b.y + ny,
          b.x + nx, b.y + ny, a.x - nx, a.y - ny, b.x - nx, b.y - ny,
        ];
        for (let k = 0; k < 12; k += 2) pos.push(quad[k], quad[k + 1], 0);
        color.set(b.color);
        for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
      }
      geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geom.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geom.computeBoundingSphere();
      buildMs = performance.now() - now;
    },
  };
}

// Gold stars to collect, with a little burst when one is picked up.
class StarField {
  constructor(world) {
    this.world = world;
    this.meshes = [];
    this.bursts = [];
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.022 : 0.05;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    this.geom = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    this.geom.center();
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0x6b4a00, roughness: 0.35, metalness: 0.3 });
  }

  update(stars, t) {
    while (this.meshes.length < stars.length) {
      const m = new THREE.Mesh(this.geom, this.mat);
      m.castShadow = true;
      this.world.add(m);
      this.meshes.push(m);
    }
    this.meshes.forEach((m, i) => {
      const s = stars[i];
      m.visible = Boolean(s) && !s.collected;
      if (!m.visible) return;
      m.position.set(s.x, s.y, 0.07 + Math.sin(t * 2 + i) * 0.01);
      m.rotation.set(Math.PI / 2, t * 1.5 + i, 0);
    });
    for (const b of this.bursts) {
      b.life -= 1 / 60;
      b.mesh.scale.setScalar(1 + (1 - b.life) * 3);
      b.mesh.material.opacity = Math.max(0, b.life);
      if (b.life <= 0) this.world.remove(b.mesh);
    }
    this.bursts = this.bursts.filter((b) => b.life > 0);
  }

  pop(x, y) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.03, 0.045, 24),
      new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.position.set(x, y, 0.07);
    ring.rotation.x = Math.PI / 2;
    this.world.add(ring);
    this.bursts.push({ mesh: ring, life: 1 });
  }
}
