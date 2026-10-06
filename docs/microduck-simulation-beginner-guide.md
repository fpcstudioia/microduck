# Commanding a virtual Microduck: a beginner's learning path

A step-by-step approach for someone new to programming who wants to make the Microduck move in simulation, before (or without) owning the real robot.

**Status of this guide.** It was written on 2 October 2026 from the official repositories (`pollen-robotics/microduck`, `pollen-robotics/microduck_rl`) and their documentation. The commands are taken from the project's own docs and source code, but I have not run them on a machine. The points I had to infer are marked *(to verify)*. The project moves fast, so when this guide and `docs/robot/simulation.md` disagree, trust the repo.

**Shortcut: the Duck Lab.** This folder also contains the Duck Lab ([README](../README.md)): the same robot model and the official v5 policies, running in the browser, with a Python editor, nine lessons and the robot's own intents (`robot.move`, `robot.do`, `robot.look`...). It needs only Node.js, works on Windows without WSL, and starts with a double-click on `start.bat`. Stages 2 to 5 below can all be practised there first: lessons 1 to 8 cover commands and first programs, lesson 9 covers the `robot.*` messages and the 500 ms rule. Come back to this guide to run Pollen's real software stack (`duck-sim`, `robotd`, `robotctl`). The [cheat sheet](duck-lab-cheatsheet.md) lists the lab's commands.

---

## 1. The idea in five sentences

1. The Microduck does not replay recorded animations. Its legs are driven by small neural networks, called **policies**, that keep it balanced 50 times per second.
2. You never tell a motor what to do. You send an **intent** ("walk forward at this speed", "look there", "do a kick") and the robot works out the joint movements.
3. The simulated duck runs the same software as the real robot. Only the body is replaced by a physics simulation (MuJoCo).
4. So a command that works on the virtual duck is the same command you will send to the real one.
5. Learning to "program the duck" as a beginner therefore means learning to send intents, first by keyboard, then by typed commands, then from a short Python script.

### Vocabulary

| Word | Plain meaning |
|---|---|
| Policy | A trained neural network that turns "what I want" plus "what my sensors feel" into joint movements. |
| Intent | A high-level wish you send to the robot: move, look, do a skill, stop. |
| Skill | A named one-shot move such as `roulade` (forward roll) or `kick_left`. |
| Daemon | A program that runs in the background. `robotd` is the one that controls the robot. |
| Socket | The "mailbox" file where `robotd` receives your messages. |
| JSON-RPC | The message format: one line of JSON text per command. |

---

## 2. The learning path at a glance

| Stage | You learn | Tool | Programming needed | Rough time |
|---|---|---|---|---|
| 0 | What the duck can do | Browser sandbox | None | 15 min |
| 0b | To program the duck, from zero | Duck Lab in this folder (`start.bat`) | From zero to loops, functions and sensors | 2–6 h |
| 1 | To install and start the simulated duck | Terminal, `scripts/duck-sim` | None, but terminal comfort | 1–3 h |
| 2 | To give commands by typing them | `scripts/duck-sim ...` | None | 30 min |
| 3 | To write a first program that moves the duck | Python, about 15 lines | First steps | 1 h |
| 4 | To chain moves into a routine | Python, a small helper file | Beginner | 1–2 h |
| 5 | To read what the duck reports back | `monitor --json` | Beginner | 30 min |

Each stage ends with a "you are done when" check. Do not skip stage 0: it builds the intuition that makes the rest make sense.

---

## 3. Stage 0: drive it in the browser

**Goal:** see the robot's repertoire with zero installation.

Open the official simulator: <https://huggingface.co/spaces/pollen-robotics/microduck-simulator>

It runs the real trained policies entirely in your browser.

- Arrow keys or WASD steer the duck.
- `M` switches between legs and roller skates.
- `Space` resets.
- The other actions (sit, ground pick, kicks, forward roll) have their keys shown on screen. A gamepad also works.

**Things to notice**

- When you release the keys, the duck stops and keeps balancing. Nothing "plays to the end".
- A kick or a roll takes over for a few seconds, then walking resumes.
- Push it or reset it and watch it recover. Balance is the policy's job, not yours.

**You are done when** you can name five things the duck does and you have seen that movement is continuous (walking) or one-shot (skills). Those are exactly the two kinds of command you will send later.

The browser sandbox is for driving by hand. To send your own commands, move on to the installed simulator.

---

## 4. Stage 1: install the simulated duck

**Goal:** a MuJoCo window with a duck that stands up on your own computer.

### What you need

- Linux or macOS. The launcher is a Unix shell script, so on Windows you will most likely need WSL2 *(to verify)*.
- `git`, Python 3, the Rust toolchain (`cargo`, installed with [rustup](https://rustup.rs)) and [`uv`](https://docs.astral.sh/uv/).
- A few gigabytes of disk space and some patience for the first build.

No NVIDIA GPU is needed for this. A GPU is only required to *train* new policies, which this guide does not cover.

### Steps

```sh
mkdir -p ~/Pollen && cd ~/Pollen
git clone https://github.com/pollen-robotics/microduck
git clone https://github.com/pollen-robotics/microduck_rl

# Prepare the simulator's Python environment (to verify: the docs only say
# "a checkout of microduck_rl with its venv")
cd ~/Pollen/microduck_rl && uv sync

# Start the duck
cd ~/Pollen/microduck
scripts/duck-sim
```

Putting both repos under `~/Pollen` matters: the launcher looks for `microduck_rl` at `~/Pollen/microduck_rl` by default. If you put it elsewhere, set `DUCK_SIM_RL=/path/to/microduck_rl` first.

On the first run the script builds the robot software, downloads the official policies, opens a MuJoCo window, and makes the duck stand up from a sitting position. It then prints the next commands you can try.

**You are done when** the window shows a standing duck and this command reports a healthy robot:

```sh
scripts/duck-sim status
```

To stop everything: `scripts/duck-sim down`.

---

## 5. Stage 2: first commands, typed in the terminal

**Goal:** make the duck move without writing a program.

Keep the simulator running and open a second terminal in `~/Pollen/microduck`.

### Walk

```sh
scripts/duck-sim drive              # walk forward for 8 seconds
scripts/duck-sim drive 0.3 0        # same, faster: forward speed 0.3 m/s
scripts/duck-sim drive 0.2 0.5      # forward while turning left
scripts/duck-sim drive 0 0.8        # turn on the spot
```

The two numbers are `vx` (forward speed, metres per second) and `vyaw` (turning speed, radians per second, positive is left).

If the duck seems to stand still with the default, pass a larger first number. A community contribution reported that the default speed of 0.15 barely moves the simulated duck.

### Do a skill

```sh
scripts/duck-sim ctl robot do roulade
scripts/duck-sim ctl robot do kick_left
scripts/duck-sim ctl robot do ground_pick
scripts/duck-sim ctl robot do sit_toggle     # sit down; run again to stand up
```

`ctl` is `robotctl`, the real robot's command-line tool, pointed at your simulated duck. To see which skills your duck has:

```sh
scripts/duck-sim ctl policy list
```

### Look somewhere

```sh
scripts/duck-sim ctl robot look 1 0 0        # straight ahead
scripts/duck-sim ctl robot look 1 0.5 -0.1   # ahead-left and slightly down
```

The three numbers are a point in metres relative to the duck's body: X forward, Y left, Z up.

### Watch what is happening

```sh
scripts/duck-sim monitor
```

This opens a live dashboard: joints, balance, what was asked versus what was applied. Press `q` to quit.

### Exercises

1. Make the duck walk a quarter circle to the right.
2. Make it sit, look up, then stand again.
3. Send `robot do banana`. Read the refusal: it lists the skills that do exist.

**You are done when** you can predict what the duck will do before pressing Enter.

---

## 6. Stage 3: your first program

**Goal:** move the duck from a Python file you wrote.

### The one rule to understand first

A "move" intent expires 500 ms after the last one arrives. This is a safety feature: if your program crashes, the duck stops instead of walking into a wall. The consequence is that walking for 3 seconds means *repeating* the message about 10 times per second for 3 seconds.

### `first_walk.py`

```python
import json, os, socket, time

# The simulated duck's mailbox
SOCK = os.path.expanduser("~/.cache/duck-sim/duck-a.sock")

s = socket.socket(socket.AF_UNIX)
s.connect(SOCK)
f = s.makefile("w")

# Walk forward for 3 seconds: one message every 0.1 s
for _ in range(30):
    message = {
        "jsonrpc": "2.0",
        "method": "robot.move",
        "params": {"vx": 0.3, "vy": 0.0, "vyaw": 0.0},
    }
    f.write(json.dumps(message) + "\n")
    f.flush()
    time.sleep(0.1)

print("Done. The duck stops by itself when the messages stop.")
```

Run it with the simulator up:

```sh
python3 first_walk.py
```

### What each part does

- `SOCK` is the file where `robotd` listens. On a real robot it is `/run/robotd.sock`.
- Each message is one line of JSON naming a **method** (`robot.move`) and its **params**.
- `vx` is forward speed, `vy` is sideways speed (positive is left), `vyaw` is turning speed.
- The loop is the heartbeat. Stop sending and the duck stops.

### Exercises

1. Change the numbers so the duck walks backwards.
2. Make it walk sideways (use `vy`).
3. Add a second loop after the first so it walks forward, then turns left.

**You are done when** you can change the script and correctly predict the result.

---

## 7. Stage 4: a routine

**Goal:** chain several moves, using a small helper so the routine reads like plain English.

### `duck.py` (the helper, written once)

```python
import json, os, socket, time

class Duck:
    def __init__(self, path="~/.cache/duck-sim/duck-a.sock"):
        self.s = socket.socket(socket.AF_UNIX)
        self.s.settimeout(5)
        self.s.connect(os.path.expanduser(path))
        self.f = self.s.makefile("rw")
        self.next_id = 1

    def _send(self, method, params=None, wait_answer=False):
        msg = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            msg["params"] = params
        if wait_answer:                 # a "request": the duck replies
            msg["id"] = self.next_id
            self.next_id += 1
        self.f.write(json.dumps(msg) + "\n")
        self.f.flush()
        if wait_answer:
            return json.loads(self.f.readline())

    def move(self, vx=0.0, vy=0.0, vyaw=0.0, seconds=2.0):
        """Walk for a while. Resent 10 times per second (see the 500 ms rule)."""
        for _ in range(int(seconds * 10)):
            self._send("robot.move", {"vx": vx, "vy": vy, "vyaw": vyaw})
            time.sleep(0.1)

    def stop(self):
        return self._send("robot.stop", wait_answer=True)

    def do(self, skill, wait=5.0):
        """Run a one-shot skill, then give it time to finish."""
        answer = self._send("robot.do", {"skill": skill}, wait_answer=True)
        print(skill, "->", answer.get("result", answer.get("error")))
        time.sleep(wait)

    def look(self, x, y, z):
        return self._send("robot.look",
                          {"x": x, "y": y, "z": z, "neck_pitch": 0.0},
                          wait_answer=True)

    def mouth(self, opening):
        """0 is closed, 1 is open."""
        self._send("robot.mouth", {"open": opening})
```

### `routine.py`

```python
from duck import Duck

duck = Duck()

duck.move(vx=0.3, seconds=3)        # walk forward
duck.move(vyaw=0.8, seconds=2)      # turn left on the spot
duck.look(1, 0.5, -0.1)             # glance ahead-left, slightly down
duck.do("kick_left")                # kick
duck.move(vx=0.3, seconds=2)        # walk on
duck.do("sit_toggle")               # sit down
duck.do("sit_toggle")               # stand back up
duck.stop()
```

Two kinds of message are at work here, and the difference is worth learning:

| Kind | Examples | Behaviour |
|---|---|---|
| Continuous | `robot.move`, `robot.head`, `robot.mouth` | No reply. Must be repeated. The newest one wins. |
| Discrete | `robot.do`, `robot.look`, `robot.stop`, `robot.enable` | Sent once. The duck replies with accepted or refused, and why. |

### Exercises

1. Make the duck walk a square: four sides, four left turns.
2. Write a "greeting": look up, open and close the mouth three times, sit.
3. Tune the `wait` after each skill so the routine is as tight as possible without a refusal.
4. Ask a friend to describe a routine in words, then translate it into code.

**You are done when** you can write a new routine from a spoken description without looking at the helper.

---

## 8. Stage 5: read what the duck reports

**Goal:** understand that a robot program also listens.

```sh
scripts/duck-sim monitor --json --hz 10 > run.jsonl
```

Run a routine in another terminal, then stop the monitor with `Ctrl-C`. Each line of `run.jsonl` is one snapshot of the robot's state. Open it in a text editor and look for:

- what speed was requested and what was actually applied (safety limits things constantly);
- which policy was driving at that moment;
- whether the duck considered itself fallen.

**Exercise:** ask for an unreasonable speed (`vx=2.0`) and find in the file where the robot limited it.

---

## 9. Command reference

| Intent (JSON-RPC method) | Parameters | Typed equivalent |
|---|---|---|
| `robot.move` | `vx`, `vy` (m/s), `vyaw` (rad/s) | `scripts/duck-sim drive <vx> <vyaw>` |
| `robot.do` | `skill`: `roulade`, `kick_left`, `kick_right`, `ground_pick`, `sit_toggle`, or any installed skill | `ctl robot do <skill>` |
| `robot.look` | `x`, `y`, `z` (metres, X forward, Y left, Z up), `neck_pitch` | `ctl robot look <x> <y> <z>` |
| `robot.head` | `neck_pitch`, `head_pitch`, `head_yaw`, `head_roll` (radians) | none |
| `robot.pose` | `z`, `roll`, `pitch`, `active` (body lean and crouch while standing) | none |
| `robot.mouth` | `open`: 0 to 1 | none |
| `robot.stop` | none | none |
| `robot.enable` | `on`: true or false (hand the robot to its policy) | `ctl robot enable` / `ctl robot enable --off` |

Angles are always radians (a quarter turn is about 1.57). Distances are metres.

---

## 10. Troubleshooting

| What you see | Likely cause | What to do |
|---|---|---|
| `no duck. scripts/duck-sim first.` | The simulator is not running. | Start it with `scripts/duck-sim`. |
| The duck does not stand, or "would not enable". | A daemon or policy did not start. | `scripts/duck-sim status`, then `scripts/duck-sim log`. |
| The duck wobbles, falls, or reports unhealthy. | The simulation is running slower than real time. | `scripts/duck-sim realtime`. Below 1.0, close other heavy programs. |
| `drive` runs but the duck barely moves. | Speed too low for the walking policy. | Use a larger value, for example `drive 0.3`. |
| A skill is refused. | Unknown name, or another move is still running. | `scripts/duck-sim ctl policy list`; wait longer between skills. |
| My script ended and the duck stopped. | Expected: intents expire after 500 ms. | Nothing. This is the safety rule working. |
| I closed the MuJoCo window and everything reports unhealthy. | The body is gone; the robot software is still running. | `scripts/duck-sim down`, then start again. |
| On the simulated duck, `robot init` makes it fall. | `init` ramps to a pose with nothing balancing. | Use `scripts/duck-sim stand` (or `ctl robot enable`) instead. |

---

## 11. From the virtual duck to the real one

What stays the same:

- the intents, their names and their parameters;
- `robotctl`, minus the `scripts/duck-sim ctl` prefix;
- your Python scripts, once the socket path is changed to `/run/robotd.sock` and they run on the robot.

What changes:

- commands that change the robot need `sudo` on the real one;
- a real duck can fall off a table: test new routines on the floor;
- motors, radio, camera and battery are not simulated, so problems in those only appear on hardware.

## 12. Where to go next

- **More worlds:** `DUCK_SIM_SCENE=apartment scripts/duck-sim` gives the duck rooms to walk through.
- **New skills made by others:** `ctl policy add <name> <huggingface-repo>` installs a published move, then `ctl robot do <name>` runs it.
- **Your own moves:** training a policy in `microduck_rl`. This is a real step up (reward design, GPU or cloud training) and is a topic for a separate guide.

## Sources

- `pollen-robotics/microduck`: `README.md`, `docs/robot/simulation.md`, `docs/robot/cheatsheet.md`, `docs/design/robotd-design.md`, `scripts/duck-sim`, `robotctl` and `duck-ipc-proto` sources
- `pollen-robotics/microduck_rl`: `README.md`
- Microduck Sandbox on Hugging Face Spaces: `pollen-robotics/microduck-simulator`
