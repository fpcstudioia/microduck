// Fetches everything the lab needs that is not code: the robot model, its
// meshes, the trained policies and the Python runtime. Runs before `npm run
// dev` and does nothing when the files are already there, so it is cheap.
//
// Every download is pinned to an exact commit, so the duck you get today is
// the duck you get next month. To move to newer official files, change the
// two SHAs below and delete public/robot and public/policies.

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = join(LAB, "public");

// pollen-robotics/microduck_rl (Apache-2.0): the MJCF the policies were trained on.
const RL_SHA = "8d0db74916a4f833d1d9b95d6a1d7f4d13b9d5ec";
const RL_BASE = `https://raw.githubusercontent.com/pollen-robotics/microduck_rl/${RL_SHA}`;
const RL_ROBOT_DIR = "src/mjlab_microduck/robot/microduck";

// pollen-robotics/microduck-policies (Apache-2.0), tag v5: the set a real duck ships with.
const POLICY_SHA = "1b56c396825c052a4e26e95cf2b8d8298af9e9b4";
const POLICY_BASE = `https://huggingface.co/pollen-robotics/microduck-policies/resolve/${POLICY_SHA}`;
const POLICY_FILES = [
  "manifest.json",
  "velstand.onnx", // walk + stand still + get back up after a fall
  "alpha_sitstand.onnx",
  "alpha_ground_pick.onnx",
  "ball_kick_left.onnx",
  "ball_kick_right.onnx",
  "roulade.onnx",
];

// Pyodide (MPL-2.0): Python compiled to WebAssembly, served from our own origin.
const PYODIDE_FILES = [
  "pyodide.mjs",
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
];

const exists = async (p) => stat(p).then(() => true, () => false);

async function download(url, dest) {
  if (await exists(dest)) return false;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  return true;
}

async function pool(items, size, fn) {
  const queue = [...items];
  const workers = Array.from({ length: size }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(workers);
}

async function robot() {
  const dir = join(PUBLIC, "robot");
  const xmlPath = join(dir, "robot_allcollisions.xml");
  let fetched = 0;
  if (await download(`${RL_BASE}/${RL_ROBOT_DIR}/robot_allcollisions.xml`, xmlPath)) fetched++;
  if (await download(`${RL_BASE}/LICENSE`, join(dir, "LICENSE"))) fetched++;
  const xml = await readFile(xmlPath, "utf8");
  const meshes = [...new Set([...xml.matchAll(/<mesh[^>]*file="([^"]+)"/g)].map((m) => m[1]))];
  let done = 0;
  await pool(meshes, 6, async (file) => {
    if (await download(`${RL_BASE}/${RL_ROBOT_DIR}/assets/${file}`, join(dir, "assets", file))) fetched++;
    done++;
    if (fetched && process.stdout.isTTY) process.stdout.write(`\r  robot meshes ${done}/${meshes.length}`);
  });
  if (fetched) console.log(process.stdout.isTTY ? "" : `  robot meshes ${meshes.length}/${meshes.length}`);
  return fetched;
}

async function policies() {
  const dir = join(PUBLIC, "policies");
  let fetched = 0;
  for (const file of POLICY_FILES) {
    if (await download(`${POLICY_BASE}/${file}`, join(dir, file))) {
      fetched++;
      console.log(`  policy ${file}`);
    }
  }
  return fetched;
}

async function pyodide() {
  const src = join(LAB, "node_modules", "pyodide");
  const dir = join(PUBLIC, "pyodide");
  await mkdir(dir, { recursive: true });
  let copied = 0;
  for (const file of PYODIDE_FILES) {
    const from = join(src, file);
    const to = join(dir, file);
    const same = (await exists(to)) &&
      createHash("sha1").update(await readFile(from)).digest("hex") ===
      createHash("sha1").update(await readFile(to)).digest("hex");
    if (!same) {
      await copyFile(from, to);
      copied++;
    }
  }
  return copied;
}

try {
  if (!(await exists(join(LAB, "node_modules", "pyodide")))) {
    throw new Error("node_modules is missing. Run `npm install` first.");
  }
  const counts = [await robot(), await policies(), await pyodide()];
  if (counts.some(Boolean)) console.log("Duck Lab assets ready.");
} catch (err) {
  console.error(`\nCould not prepare the Duck Lab files: ${err.message}`);
  console.error("The first start needs an internet connection (GitHub and Hugging Face).");
  process.exit(1);
}
