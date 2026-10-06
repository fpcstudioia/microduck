# Third-party components

Duck Lab's own code (everything in `lab/` and the launch scripts) is written for this folder. It builds on the following work.

## Downloaded at first start

`scripts/setup-assets.mjs` downloads these. They are not stored in this folder.

| What | From | License |
|---|---|---|
| Microduck model: `robot_allcollisions.xml` and the STL meshes it uses | [pollen-robotics/microduck_rl](https://github.com/pollen-robotics/microduck_rl), commit `8d0db749` | Apache-2.0. A copy of the license lands in `public/robot/LICENSE` |
| Trained policies: `velstand`, `alpha_sitstand`, `alpha_ground_pick`, `ball_kick_left`, `ball_kick_right`, `roulade`, and `manifest.json` | [pollen-robotics/microduck-policies](https://huggingface.co/pollen-robotics/microduck-policies), tag `v5` (commit `1b56c396`) | Apache-2.0 |

## Installed by npm

| Package | Use | License |
|---|---|---|
| [`@mujoco/mujoco`](https://github.com/google-deepmind/mujoco) | Physics engine (MuJoCo compiled to WebAssembly) | Apache-2.0 |
| [`onnxruntime-web`](https://github.com/microsoft/onnxruntime) | Runs the policies | MIT |
| [`pyodide`](https://github.com/pyodide/pyodide) | Python in the browser | MPL-2.0 |
| [`three`](https://github.com/mrdoob/three.js) | 3D rendering | MIT |
| [`codemirror`](https://codemirror.net) and `@codemirror/*` | Code editor | MIT |
| [`vite`](https://vite.dev) | Development server and build | MIT |

## Reproduced behaviour

The control loop (61-number observation, 50 Hz, 4 physics steps per policy step), the skill timings and command encodings, the collision setup and the solver options follow these sources. No code is copied from them:

- `scripts/infer_policy.py`, `robot/microduck_constants.py` and the task configs in [pollen-robotics/microduck_rl](https://github.com/pollen-robotics/microduck_rl) (Apache-2.0);
- `manifest.json` of the v5 policy set;
- the `robotd` intent API (`duck-ipc-proto`) and defaults (`robotd-params`) in [pollen-robotics/microduck](https://github.com/pollen-robotics/microduck) (Apache-2.0).

Microduck is a robot by [Pollen Robotics](https://www.pollen-robotics.com). Duck Lab is not an official Pollen Robotics product.
