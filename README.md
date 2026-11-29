# Duck Lab: program a virtual Microduck

A playground for someone who has never programmed, to make a [Microduck](https://github.com/pollen-robotics/microduck) robot move by writing Python. It runs in your browser on your own computer: no robot, no Linux, no GPU.

The duck in the lab is not an animation. It is the robot's real model, in the MuJoCo physics engine, driven by Pollen Robotics' own trained neural networks, the same ones that walk the real robot. You never move a leg yourself. You tell the duck what you want ("walk 30 cm", "kick") and its networks keep it balanced, like on the real robot.

## Start

**Windows**

1. Install [Node.js](https://nodejs.org) (the "LTS" version). You only do this once.
2. Double-click **`start.bat`**.

**Ubuntu** (and other Linux), in a terminal:

```bash
sudo snap install node --classic     # Ubuntu's "apt install nodejs" is too old for the lab
sudo apt install git
git clone https://github.com/fpcstudioia/microduck.git
cd microduck
./start.sh
```

Next time, only `cd microduck` and `./start.sh`. To get the latest version first: `git pull`. Press <kbd>Ctrl</kbd>+<kbd>C</kbd> in the terminal to stop the lab.

**macOS**: install Node.js (the "LTS" version) from [nodejs.org](https://nodejs.org), then run `./start.sh` in a terminal.

The first start downloads the duck and installs the lab (roughly 120 MB to download, 300 MB on disk, a minute or two). After that, starting takes a few seconds and needs no internet. Your browser opens on the lab. Keep the black window (or the terminal) open while you play; closing it stops the lab.

## What you can do

- **Follow the lessons** on the left: nine short steps from "Hello, duck!" to talking to the real robot's API, each with code to load.
- **Complete the missions**: each lesson ends with 2 or 3 small goals ("draw a triangle with a loop"). Press Run and the lab checks the mission by itself: a star if it is done, or a clue about what is missing. Stuck? Hints come one at a time, from a nudge to an almost-answer, never the full solution. The stars in the top bar count your progress (kept in the browser).
- **Look up a command** in the **Commands** tab next to the lessons: every `duck`, `world` and `robot` command and the Python basics, each with an example. **Add** puts the example in your program.
- **Write a program** in the editor and press **Run** (or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>). The line the duck is doing lights up. **Stop** (or <kbd>Esc</kbd>) stops it at any time.
- **Type one command** in the console under the editor, e.g. `duck.quack()`, and press <kbd>Enter</kbd>.
- **Click the buttons** over the 3D view. Each one prints the Python line it ran, so you can copy it into a program.
- **Drive with the arrow keys** after clicking the 3D view.

A first program:

```python
duck.say("Hello!")
duck.pen_down("orange")
for side in range(4):
    duck.forward(0.4)      # metres
    duck.turn_left(90)     # degrees
duck.kick()
```

Every command is in the lab's **Commands** tab and on the one-page [cheat sheet](docs/duck-lab-cheatsheet.md). `help(duck)` in the console lists them too.

## Is it really like the real robot?

The parts that matter for learning to program the robot are the same. The parts that would only get in the way are simplified.

**The same as the real Microduck**

- the robot's model, joints and home pose, from `pollen-robotics/microduck_rl`;
- the official v5 policies (walk, sit and stand, ground pick, kicks, roulade), run 50 times per second on the same 61 inputs as the real `robotd`;
- the intents and their rules: `robot.move` lasts 0.5 s unless repeated, `robot.do` answers `{"accepted": ..., "reason": ...}` with the real refusal reasons, and so on. A program written with `robot.move` / `robot.do` / `robot.look` uses the real robot's method names and parameters.

**Different, and worth knowing**

- **The simulated duck needs a firm push to start walking.** Below about 0.3 m/s it stays put; once walking it reaches about 0.18 m/s. Pollen's own simulator has the same habit. The `duck.forward()` style commands handle this for you; with raw `robot.move` it is visible.
- **It turns by stepping**, so turns land within a few degrees, and small turns (under about 30°) are rough.
- **Not simulated**: camera, depth sensor, sounds of the real robot (the lab's quack is a stand-in), battery, motor heat. The mouth only moves in the picture.
- `robot.look` uses a simple head-aiming calculation, and `robot.state()` returns a short summary rather than the real robot's full state.
- Everything starting with `world.` and the `lab.` messages (speech bubbles, paint, pen, ball, stars) exists only in the lab.

When you are ready for the real software stack, [docs/microduck-simulation-beginner-guide.md](docs/microduck-simulation-beginner-guide.md) explains how to run Pollen's own simulator (`duck-sim`) and talk to it from Python.

## What is in this folder

```
start.bat, start.sh      double-click (Windows) or run (macOS/Linux) to start the lab
docs/                    the beginner's guide to the real simulator, and the lab's cheat sheet
lab/                     the Duck Lab web app
  index.html             the page
  src/main.js            starts everything and connects the pieces
  src/sim/physics.js     loads the MuJoCo model, floor, walls and ball
  src/sim/robot.js       the duck's brain: policies, skills, and a small stand-in for robotd
  src/render/view.js     the 3D view (three.js)
  src/python/duck.py     the Python commands: duck, world, robot (worth reading!)
  src/python/runner.py   runs your code, turns errors into friendly messages
  src/python/worker.js   runs Python (Pyodide) beside the page
  src/lessons.js         the lessons, their missions and hints, and the examples
  src/missions.js        what a mission check can look at after a Run
  src/ui/reference.js    the Commands tab
  scripts/setup-assets.mjs  downloads the model and policies, pinned to exact versions
  THIRD_PARTY.md         where everything comes from, and the licenses
```

## For the grown-up in charge

- **Add or change a lesson**: edit `lab/src/lessons.js`. The page reloads by itself while the lab runs.
- **Add a mission**: in a lesson's `missions` list, give a `goal`, some `hints` (vaguest first) and a `check(r)` that returns `true` when the goal is met, or a sentence that says what is missing without giving the answer. `r` tells which commands the program gave and with which values, how it is written (loops, functions...), where the duck and the ball went, and what was printed: see the top of `lab/src/missions.js`. Prefer checking what the program *asked* (`r.all("duck.turn_left")`) over where the duck ended up: the simulated duck lands a few centimetres and degrees off.
- **Add a duck command**: add a method to the `Duck` class in `lab/src/python/duck.py`, with a docstring ending in `Example: ...`. It shows up in the Commands tab, in `help(duck)` and in the editor's suggestions.
- **Update the robot or the policies**: change the commit hashes at the top of `lab/scripts/setup-assets.mjs`, delete `lab/public/robot` and `lab/public/policies`, and start again.
- **Developer commands**, in `lab/`: `npm run dev` (what `start.bat` runs), `npm run build` (a static copy in `lab/dist/`; whatever serves it must send the `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers, which `npm run preview` does).
- In the browser console of a development build, `window.__lab` gives access to the simulation for debugging.

Credits: Microduck, its model and its policies are by [Pollen Robotics](https://www.pollen-robotics.com) (Apache-2.0). Duck Lab is not an official Pollen Robotics product. Details in [lab/THIRD_PARTY.md](lab/THIRD_PARTY.md).
