"""duck: program the virtual Microduck in Python.

Three objects are ready to use in every program, no import needed:

    duck    simple commands:  duck.forward(0.5), duck.turn_left(90), duck.kick()
    world   things in the playground: the ball, stars to collect, the pen
    robot   the real robot's own messages: robot.move(...), robot.do("roulade")

Distances are in metres (0.3 = 30 cm), angles in degrees, time in seconds.
Type help(duck) in the console to list every command.

How it works: the duck is never told how to move its legs. Every command
below becomes an *intent* sent to the robot (walk at this speed, turn, do a
skill) and the duck's trained neural networks work out the leg movements,
50 times per second. That is exactly how the real Microduck works.
"""

import functools
import inspect
import json
import math

from duck_bridge import call as _js_call

TICK = 0.1  # seconds between two messages while the duck is moving


class DuckError(Exception):
    """Something the duck cannot do right now. The message says why."""


# ── Talking to the duck ──────────────────────────────────────────────────

_clock = 0.0  # simulated time in the duck's latest answer


def _send(method, params=None):
    global _clock
    try:
        payload = json.dumps(params or {}, allow_nan=False)
    except ValueError:
        raise DuckError("Use normal numbers: nan and infinity do not work here.") from None
    reply = json.loads(_js_call(method, payload))
    if "error" in reply:
        raise DuckError(reply["error"])
    result = reply.get("result")
    if method == "lab.sleep":
        _clock = result["t"]
    elif method == "robot.state":
        _clock = result["time"]
    return result


def sleep(seconds):
    """Wait, in simulated time. time.sleep() does the same thing in the lab."""
    _send("lab.sleep", {"seconds": float(seconds)})


def _number(value, what):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise DuckError(f"{what} must be a number, like 0.5 or 90, not {value!r}.")
    if math.isnan(value) or math.isinf(value):
        raise DuckError(f"{what} must be a normal number.")
    return float(value)


def _wrap(angle):
    """An angle in radians, brought back between -pi and pi."""
    return math.atan2(math.sin(angle), math.cos(angle))


def _clamp(value, low, high):
    return max(low, min(high, value))


class _Progress:
    """Watches a move: has it really started, and is it still advancing?"""

    def __init__(self, t, started_after, step):
        self.started_after = started_after  # progress that means "the gait is going"
        self.step = step  # smallest progress that counts
        self.best = 0.0
        self.best_time = t

    def update(self, t, progress):
        if progress > self.best + self.step:
            self.best, self.best_time = progress, t

    def started(self):
        return self.best >= self.started_after

    def stalled(self, t, seconds=0.4):
        return t - self.best_time > seconds


# ── What the program asked for (the lab's missions read it) ──────────────

# Commands given by the program: [name, arguments, start time, end time], e.g.
# ["duck.forward", {"meters": 0.3}, 1.2, 3.9]. Times are simulated seconds.
_history = []
_depth = 0  # > 0 while a command runs: the commands it uses itself are not recorded
HISTORY_MAX = 5000


def _plain(value):
    """A value JSON can carry."""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    return repr(value)[:80]


def _record(name, fn):
    sig = inspect.signature(fn)

    @functools.wraps(fn)
    def command(*args, **kwargs):
        global _depth
        entry = None
        if _depth == 0 and len(_history) < HISTORY_MAX:
            try:
                bound = sig.bind(*args, **kwargs)
                bound.apply_defaults()
                params = {k: _plain(v) for k, v in list(bound.arguments.items())[1:]}
            except TypeError:
                params = {}  # wrong arguments: the call itself will explain
            entry = [name, params, _clock, _clock]
            _history.append(entry)
        _depth += 1
        try:
            return fn(*args, **kwargs)
        finally:
            _depth -= 1
            if entry:
                entry[3] = _clock

    return command


def _recorded(owner):
    """Class decorator: remember every public command, with its arguments."""
    def decorate(cls):
        for attr, fn in list(vars(cls).items()):
            if not attr.startswith("_") and inspect.isfunction(fn):
                setattr(cls, attr, _record(f"{owner}.{attr}", fn))
        return cls
    return decorate


def _start_history():
    global _depth
    _history.clear()
    _depth = 0
    _send("robot.state")  # so the first command's start time is today's, not the last program's


def _print(*args, sep=" ", end="\n", file=None, flush=False):
    """print(), remembered for the missions (what was printed, and when)."""
    if _depth == 0 and file is None and len(_history) < HISTORY_MAX:
        text = (" " if sep is None else sep).join(str(a) for a in args)
        _history.append(["print", {"text": text[:300]}, _clock, _clock])
    print(*args, sep=sep, end=end, file=file, flush=flush)


# ── robot: the real Microduck's messages ─────────────────────────────────

@_recorded("robot")
class Robot:
    """The messages a real Microduck understands (robotd's JSON-RPC API).

    A program for the real robot sends exactly these, as one line of JSON
    each. Two kinds of message:

    * continuous: move, head, mouth. No answer. They only last 0.5 s, so a
      program must keep sending them (10 times per second is plenty). If the
      program stops or crashes, the duck stops by itself: a safety rule.
    * requests: do, look, stop, state. The duck answers, for example
      {'accepted': False, 'reason': 'the duck is sitting...'}.
    """

    def __init__(self):
        self.echo = False

    def _show(self, method, params, request):
        if self.echo:
            msg = {"jsonrpc": "2.0", "method": method}
            if params:
                msg["params"] = params
            if request:
                msg["id"] = 1
            print("->", json.dumps(msg))

    def show_messages(self, on=True):
        """Print every JSON message sent to the robot (try it!).

        Example: robot.show_messages(True)
        """
        self.echo = bool(on)

    def send(self, method, params=None):
        """Send a continuous message (no answer), e.g. send("robot.move", {"vx": 0.3}).

        Example: robot.send("robot.mouth", {"open": 1})
        """
        self._show(method, params, False)
        _send(method, params)

    def ask(self, method, params=None):
        """Send a request and return the duck's answer, e.g. ask("robot.do", {"skill": "roulade"}).

        Example: robot.ask("robot.do", {"skill": "roulade"})
        """
        self._show(method, params, True)
        answer = _send(method, params)
        if self.echo:
            print("<-", json.dumps(answer))
        return answer

    def move(self, vx=0.0, vy=0.0, vyaw=0.0):
        """Walk: vx forward and vy left in m/s, vyaw turning left in rad/s. Lasts 0.5 s.

        Example: robot.move(vx=0.35)
        """
        self.send("robot.move", {"vx": vx, "vy": vy, "vyaw": vyaw})

    def head(self, neck_pitch=0.0, head_pitch=0.0, head_yaw=0.0, head_roll=0.0):
        """Head joint offsets in radians (head_yaw > 0 turns left). Lasts 0.5 s.

        Example: robot.head(head_yaw=0.5)
        """
        self.send("robot.head", {"neck_pitch": neck_pitch, "head_pitch": head_pitch,
                                 "head_yaw": head_yaw, "head_roll": head_roll})

    def mouth(self, open=0.0):
        """Mouth opening, 0 closed to 1 open. Lasts 0.5 s.

        Example: robot.mouth(1)
        """
        self.send("robot.mouth", {"open": open})

    def look(self, x, y, z, neck_pitch=0.0):
        """Point the head at (x forward, y left, z up) metres from the body. Answers the head joints.

        Example: robot.look(0.5, 0.2, 0)
        """
        return self.ask("robot.look", {"x": x, "y": y, "z": z, "neck_pitch": neck_pitch})

    def do(self, skill):
        """Run a skill: "kick_left", "kick_right", "roulade", "ground_pick" or "sit_toggle".

        Example: print(robot.do("kick_left"))
        """
        return self.ask("robot.do", {"skill": skill})

    def stop(self):
        """Stop walking now.

        Example: robot.stop()
        """
        return self.ask("robot.stop")

    def state(self):
        """Everything the duck reports: position, heading, speed, what it is doing...

        Example: print(robot.state())
        """
        return _send("robot.state")

    def skills(self):
        """The names robot.do() accepts.

        Example: print(robot.skills())
        """
        return _send("robot.skills")["skills"]


robot = Robot()


# ── duck: simple commands ────────────────────────────────────────────────

@_recorded("duck")
class Duck:
    """The virtual Microduck, with simple commands.

    Moving:   forward, backward, turn_left, turn_right, turn_to, go_to, walk, wait
    Skills:   kick, kick_left, kick_right, roll, peck, sit, stand
    Head:     look_left, look_right, look_up, look_down, look_ahead, look_at, head
    Mouth:    open_mouth, close_mouth, quack
    Fun:      say, paint, pen_down, pen_up
    Sensors:  position, heading, distance_to, is_fallen, is_sitting, time, state
    """

    # The speeds the beginner commands ask for (measured in the lab). The
    # simulated duck needs a firm request to *start* walking or turning, but
    # once it is stepping it keeps going at gentler requests, and the slower
    # it goes the less it overshoots when told to stop. So every move starts
    # fast and finishes slow.
    WALK_SPEED, WALK_SLOW = 0.35, 0.2  # m/s asked: walks at ~0.18, then ~0.11
    BACK_SPEED, BACK_SLOW = 0.4, 0.25  # m/s asked: ~0.25, then ~0.14
    TURN_SPEED, TURN_SLOW = 1.5, 0.7  # rad/s asked: ~1.0, then ~0.4
    SLOW_ZONE_WALK = 0.08  # m before the target where the duck slows down
    SLOW_ZONE_TURN = math.radians(25)
    STOP_EARLY_WALK, STOP_EARLY_BACK = 0.015, 0.05  # m it still moves after stopping
    STOP_EARLY_TURN = math.radians(8)
    # A turn only really gets going after this many seconds of stepping; the
    # first steps are mostly a sway that the duck undoes when it stops. This
    # is why small turns (under about 30 degrees) are not precise.
    TURN_ESTABLISHED = 0.8  # s
    TURN_MIN_BURST = 0.5  # s, the shortest turn that does anything
    TURN_COAST_START = math.radians(12)  # how far a short turn keeps going

    def __init__(self):
        self._reset_session()

    # -- bookkeeping (not for programs) --
    def _reset_session(self):
        self._head = None  # [neck_pitch, head_pitch, head_yaw, head_roll] in radians
        self._mouth = 0.0

    def _finish(self):
        """Called when a program ends."""

    def _tick(self, vx=None, vy=0.0, vyaw=0.0):
        """One heartbeat: repeat the intents that must stay alive, then wait TICK."""
        if vx is not None:
            robot.move(vx, vy, vyaw)
        if self._head is not None:
            robot.head(*self._head)
        if self._mouth > 0:
            robot.mouth(self._mouth)
        sleep(TICK)

    def _pause(self, seconds):
        steps = max(1, round(seconds / TICK))
        for _ in range(steps):
            self._tick()

    def _ready(self, what, allow_sitting=False):
        """Wait until the duck can take a new command."""
        s = robot.state()
        if s["fallen"]:
            print("The duck fell over! Waiting for it to get back up...")
        waited = 0.0
        while s["fallen"] or s["busy"]:
            if waited > 12:
                raise DuckError("The duck is stuck. Press Reset, or call duck.reset().")
            self._tick()
            waited += TICK
            s = robot.state()
        if s["sitting"] and not allow_sitting:
            raise DuckError(f"The duck is sitting, so it cannot {what}. Use duck.stand() first.")
        return s

    def _stop_and_settle(self):
        robot.stop()
        self._pause(0.5)

    # -- moving --
    def forward(self, meters=0.3):
        """Walk forward this many metres (0.3 = 30 cm), then stop.

        Example: duck.forward(0.5)
        """
        meters = _number(meters, "The distance")
        if meters < 0:
            return self.backward(-meters)
        self._straight(meters, +1)

    def backward(self, meters=0.2):
        """Walk backward this many metres, then stop.

        Example: duck.backward(0.2)
        """
        meters = _number(meters, "The distance")
        if meters < 0:
            return self.forward(-meters)
        self._straight(meters, -1)

    def _straight(self, meters, direction):
        s = self._ready("walk")
        x0, y0 = s["x"], s["y"]
        h0 = math.radians(s["heading"])
        fast, slow = (self.WALK_SPEED, self.WALK_SLOW) if direction > 0 else (self.BACK_SPEED, self.BACK_SLOW)
        stop_early = self.STOP_EARLY_WALK if direction > 0 else self.STOP_EARLY_BACK
        progress = _Progress(s["time"], started_after=0.03, step=0.005)
        boost_until = 0.0
        while True:
            s = robot.state()
            if s["fallen"]:
                self._ready("walk")
                continue
            done = direction * ((s["x"] - x0) * math.cos(h0) + (s["y"] - y0) * math.sin(h0))
            remaining = meters - done
            if remaining <= min(stop_early, meters / 2):
                break
            progress.update(s["time"], done)
            if progress.stalled(s["time"], 3):
                print(f"The duck is stuck after {done:.2f} m. Is there a wall in the way?")
                break
            # Fast until close, then slow. If the duck stops stepping, a short
            # fast burst gets it going again.
            near = remaining <= self.SLOW_ZONE_WALK and progress.started()
            if near and progress.stalled(s["time"]):
                boost_until = s["time"] + 0.6
            speed = slow if near and s["time"] >= boost_until else fast
            # Keep the starting direction: steer back if the duck drifts.
            vyaw = _clamp(2.0 * _wrap(h0 - math.radians(s["heading"])), -0.6, 0.6)
            if progress.stalled(s["time"], 0.8) and not near:
                vyaw = 0.8  # not stepping at all: a little turn gets it going
            self._tick(direction * speed, 0.0, vyaw)
        self._stop_and_settle()

    def turn_left(self, degrees=90):
        """Turn on the spot to the left (counter-clockwise) by this many degrees.

        The duck turns by stepping, so it lands within a few degrees, and small
        turns (under about 30 degrees) are rough.

        Example: duck.turn_left(90)
        """
        self._turn(_number(degrees, "The angle"))

    def turn_right(self, degrees=90):
        """Turn on the spot to the right (clockwise) by this many degrees.

        The duck turns by stepping, so it lands within a few degrees, and small
        turns (under about 30 degrees) are rough.

        Example: duck.turn_right(90)
        """
        self._turn(-_number(degrees, "The angle"))

    def turn_to(self, degrees):
        """Turn to face a direction: 0 is along +x, 90 along +y, -90 along -y.

        Example: duck.turn_to(180)
        """
        s = self._ready("turn")
        delta = math.degrees(_wrap(math.radians(_number(degrees, "The direction") - s["heading"])))
        self._turn(delta)

    def _turn(self, degrees):
        s = self._ready("turn")
        target = math.radians(degrees)
        turned = 0.0
        last = math.radians(s["heading"])
        start_time = s["time"]
        fast_time = 0.0
        boost_until = 0.0
        progress = _Progress(s["time"], started_after=0.0, step=math.radians(1))
        while True:
            h = math.radians(s["heading"])
            turned += _wrap(h - last)
            last = h
            remaining = target - turned
            if abs(remaining) <= self.STOP_EARLY_TURN or remaining * target < 0:
                break
            if s["time"] - start_time > 6 + abs(degrees) / 20:
                print("The duck could not finish turning.")
                break
            progress.update(s["time"], turned if target > 0 else -turned)
            established = fast_time >= self.TURN_ESTABLISHED
            # A short turn: stop early and let the duck finish its step.
            if not established and fast_time >= self.TURN_MIN_BURST and abs(remaining) <= self.TURN_COAST_START:
                break
            # Fast until close, then slow. If the duck stops stepping, a short
            # fast burst gets it going again.
            near = established and abs(remaining) <= self.SLOW_ZONE_TURN
            if near and progress.stalled(s["time"]):
                boost_until = s["time"] + 0.6
            slow = near and s["time"] >= boost_until
            if not near:
                fast_time += TICK
            # From some standing poses the walking network will not step for a
            # pure turn. A small sideways shuffle gets it going.
            shuffle = 0.0 if slow or not progress.stalled(s["time"], 0.8) else -math.copysign(0.2, remaining)
            self._tick(0.0, shuffle, math.copysign(self.TURN_SLOW if slow else self.TURN_SPEED, remaining))
            s = robot.state()
        self._stop_and_settle()

    def go_to(self, x, y):
        """Walk to the point (x, y) on the floor, in metres. The start is (0, 0).

        Example: duck.go_to(0.5, 0.5)
        """
        x, y = _number(x, "x"), _number(y, "y")
        s = self._ready("walk")
        best, best_time = 1e9, s["time"]
        moving = False
        while True:
            s = robot.state()
            if s["fallen"]:
                self._ready("walk")
                moving = False
                continue
            dx, dy = x - s["x"], y - s["y"]
            dist = math.hypot(dx, dy)
            if dist <= 0.02:
                break
            if dist < best - 0.01:
                best, best_time = dist, s["time"]
            elif s["time"] - best_time > 4:
                print(f"The duck is stuck {dist:.2f} m away from ({x}, {y}).")
                break
            error = _wrap(math.atan2(dy, dx) - math.radians(s["heading"]))
            if abs(error) > math.radians(45):
                # Far off course: face the target first, on the spot.
                if moving:
                    self._stop_and_settle()
                    moving = False
                self._turn(math.degrees(error))
                best, best_time = 1e9, robot.state()["time"]
                continue
            speed = self.WALK_SPEED if dist > self.SLOW_ZONE_WALK or not moving else self.WALK_SLOW
            self._tick(speed, 0.0, _clamp(2.5 * error, -1.0, 1.0))
            moving = moving or s["speed"] > 0.05
        self._stop_and_settle()

    def walk(self, seconds=2.0, speed=None, turn=0):
        """Walk for a number of seconds. turn = degrees per second (positive curves left).

        Example: duck.walk(3, turn=30)
        """
        seconds = _number(seconds, "The time")
        speed = self.WALK_SPEED if speed is None else _number(speed, "The speed")
        turn = math.radians(_number(turn, "The turn"))
        s = self._ready("walk")
        end = s["time"] + seconds
        while robot.state()["time"] < end:
            self._tick(speed, 0.0, turn)
        self._stop_and_settle()

    def wait(self, seconds=1.0):
        """Stand still for a number of seconds.

        Example: duck.wait(1)
        """
        self._pause(_number(seconds, "The time"))

    # -- skills --
    def _skill(self, name, what, allow_sitting=False):
        self._ready(what, allow_sitting)
        answer = robot.do(name)
        if not answer["accepted"]:
            raise DuckError(f"The duck said no: {answer['reason']}")
        self._tick()
        s = robot.state()
        waited = 0.0
        while s["busy"] and waited < 15:
            self._tick()
            waited += TICK
            s = robot.state()

    def kick(self, foot="left"):
        """Kick with the left or right foot: duck.kick("right").

        Example: duck.kick("right")
        """
        if foot not in ("left", "right"):
            raise DuckError('The foot must be "left" or "right".')
        self._skill(f"kick_{foot}", "kick")

    def kick_left(self):
        """Kick with the left foot.

        Example: duck.kick_left()
        """
        self.kick("left")

    def kick_right(self):
        """Kick with the right foot.

        Example: duck.kick_right()
        """
        self.kick("right")

    def roll(self):
        """A forward roll over the head (the robot calls it "roulade").

        Example: duck.roll()
        """
        self._skill("roulade", "roll")

    def peck(self):
        """Bend down and touch the ground with the beak (the "ground_pick" skill).

        Example: duck.peck()
        """
        self._skill("ground_pick", "peck")

    def sit(self):
        """Sit down. Use duck.stand() to get up again.

        Example: duck.sit()
        """
        if robot.state()["sitting"]:
            return
        self._skill("sit_toggle", "sit")

    def stand(self):
        """Stand up after sitting.

        Example: duck.stand()
        """
        if not robot.state()["sitting"]:
            return
        self._skill("sit_toggle", "stand", allow_sitting=True)

    # -- head --
    def head(self, yaw=0, pitch=0, tilt=0):
        """Move the head, in degrees: yaw > 0 looks left, pitch > 0 looks up, tilt > 0 tilts left.

        The head stays there while the program runs. duck.look_ahead() brings it back.

        Example: duck.head(yaw=30, pitch=10)
        """
        yaw = math.radians(_number(yaw, "yaw"))
        pitch = math.radians(_number(pitch, "pitch"))
        tilt = math.radians(_number(tilt, "tilt"))
        self._head = [0.0, -pitch, yaw, tilt]
        self._pause(0.6)

    def look_left(self, degrees=45):
        """Turn the head to the left.

        Example: duck.look_left(45)
        """
        self.head(yaw=degrees)

    def look_right(self, degrees=45):
        """Turn the head to the right.

        Example: duck.look_right(45)
        """
        self.head(yaw=-_number(degrees, "The angle"))

    def look_up(self, degrees=30):
        """Raise the head.

        Example: duck.look_up(30)
        """
        self.head(pitch=degrees)

    def look_down(self, degrees=30):
        """Lower the head.

        Example: duck.look_down(30)
        """
        self.head(pitch=-_number(degrees, "The angle"))

    def look_ahead(self):
        """Head straight again.

        Example: duck.look_ahead()
        """
        self.head(0, 0, 0)

    def look_at(self, x, y, z=0.0):
        """Point the head at a spot in the playground (x, y on the floor, z = height).

        Example: duck.look_at(1, 0)
        """
        x, y, z = _number(x, "x"), _number(y, "y"), _number(z, "z")
        s = robot.state()
        dx, dy = x - s["x"], y - s["y"]
        h = math.radians(s["heading"])
        # The real robot wants the point relative to its own body.
        fx = math.cos(h) * dx + math.sin(h) * dy
        fy = -math.sin(h) * dx + math.cos(h) * dy
        answer = robot.look(fx, fy, z - s["z"])
        j = answer["head"]
        self._head = [j["neck_pitch"], j["head_pitch"], j["head_yaw"], j["head_roll"]]
        self._pause(0.6)
        return not answer["clamped"]

    # -- mouth --
    def open_mouth(self, amount=1.0):
        """Open the mouth: 1 is wide open, 0.5 half open.

        Example: duck.open_mouth()
        """
        self._mouth = _clamp(_number(amount, "The amount"), 0.0, 1.0)
        self._pause(0.2)

    def close_mouth(self):
        """Close the mouth.

        Example: duck.close_mouth()
        """
        self._mouth = 0.0
        self._pause(0.2)

    def quack(self, times=1):
        """Quack!

        Example: duck.quack(2)
        """
        for _ in range(int(_number(times, "times"))):
            _send("lab.quack")
            self._mouth = 0.9
            self._pause(0.2)
            self._mouth = 0.0
            self._pause(0.2)

    # -- fun (lab only) --
    def say(self, text, seconds=2.5):
        """Show a speech bubble above the duck (it does not wait).

        Example: duck.say("Hello!")
        """
        text = str(text)
        print(f"duck says: {text}")
        _send("lab.say", {"text": text, "seconds": _number(seconds, "The time")})

    def paint(self, color=None):
        """Change the duck's colour: duck.paint("blue"), duck.paint("#ff00aa"). duck.paint() undoes it.

        Example: duck.paint("blue")
        """
        _send("lab.paint", {"color": color})

    def pen_down(self, color=None):
        """Start drawing a line on the floor where the duck walks.

        Example: duck.pen_down("red")
        """
        _send("lab.pen", {"down": True, "color": color} if color else {"down": True})

    def pen_up(self):
        """Stop drawing.

        Example: duck.pen_up()
        """
        _send("lab.pen", {"down": False})

    def pen_color(self, color):
        """Change the pen colour: duck.pen_color("red").

        Example: duck.pen_color("green")
        """
        _send("lab.pen", {"color": str(color)})

    def reset(self):
        """Put the duck back at the start, standing, facing +x. The ball is taken away too.

        Example: duck.reset()
        """
        self._reset_session()
        _send("lab.reset")
        self._pause(0.3)

    # -- sensors --
    def state(self):
        """Everything the duck reports, as a dictionary.

        Example: print(duck.state())
        """
        return robot.state()

    def position(self):
        """Where the duck is: (x, y) in metres. The start is (0, 0).

        Example: x, y = duck.position()
        """
        s = robot.state()
        return (s["x"], s["y"])

    def heading(self):
        """Which way the duck faces, in degrees: 0 is +x, 90 is +y, -90 is -y.

        Example: print(duck.heading())
        """
        return robot.state()["heading"]

    def distance_to(self, x, y):
        """Distance in metres from the duck to the point (x, y).

        Example: d = duck.distance_to(1, 0)
        """
        s = robot.state()
        return math.hypot(_number(x, "x") - s["x"], _number(y, "y") - s["y"])

    def is_fallen(self):
        """True if the duck is lying on the floor.

        Example: print(duck.is_fallen())
        """
        return robot.state()["fallen"]

    def is_sitting(self):
        """True if the duck is sitting.

        Example: print(duck.is_sitting())
        """
        return robot.state()["sitting"]

    def time(self):
        """Seconds since the lab started, in simulated time. Good for measuring durations.

        Example: start = duck.time()
        """
        return robot.state()["time"]


duck = Duck()


# ── world: the playground (lab only) ─────────────────────────────────────

@_recorded("world")
class World:
    """Things in the playground. The real robot has no idea about these!"""

    def ball(self, x=None, y=None):
        """Put the ball at (x, y). With no position, it lands just in front of the duck.

        Example: world.ball(0.5, 0)
        """
        params = {} if x is None else {"x": _number(x, "x"), "y": _number(y if y is not None else 0, "y")}
        answer = _send("lab.ball", params)
        return (round(answer["x"], 3), round(answer["y"], 3))

    def ball_position(self):
        """Where the ball is, as (x, y), or None if there is no ball.

        Example: print(world.ball_position())
        """
        b = robot.state()["ball"]
        return None if b is None else (b["x"], b["y"])

    def star(self, x, y):
        """Add a star to collect at (x, y). Walk the duck over it to pick it up.

        Example: world.star(0.5, 0.5)
        """
        _send("lab.star", {"x": _number(x, "x"), "y": _number(y, "y")})

    def stars_left(self):
        """How many stars are still waiting to be collected.

        Example: print(world.stars_left())
        """
        return robot.state()["stars_left"]

    def clear_drawing(self):
        """Erase what the pen drew.

        Example: world.clear_drawing()
        """
        _send("lab.pen", {"clear": True})

    def clear(self):
        """Remove the ball, the stars and the drawing.

        Example: world.clear()
        """
        _send("lab.clear")


world = World()


def help(thing=None):
    """Show what the duck, the world or the robot can do: help(duck)."""
    import builtins
    import inspect

    targets = {id(duck): "duck", id(world): "world", id(robot): "robot"}
    if thing is None:
        print("Try help(duck), help(world) or help(robot).")
        return
    name = targets.get(id(thing))
    if name is None:
        return builtins.help(thing)
    print((type(thing).__doc__ or "").strip().split("\n")[0])
    for attr in dir(thing):
        if attr.startswith("_"):
            continue
        member = getattr(thing, attr)
        if not callable(member):
            continue
        sig = str(inspect.signature(member))
        doc = (inspect.getdoc(member) or "").split("\n")[0]
        print(f"  {name}.{attr}{sig}\n      {doc}")
