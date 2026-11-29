// Missions: small goals in each lesson, checked automatically after each Run.
//
// A mission's check(r) receives a report of the program that just ran and
// returns true when the goal is reached, or a sentence that helps the learner
// get there without giving the answer away.

// What a report holds:
//   r.calls     every command the program gave, in order:
//               { name: "duck.forward", args: { meters: 0.3 }, start: 1.2, end: 3.9 }
//               (default values filled in; start and end in simulated seconds, roughly;
//               commands used inside duck commands are not listed). print() calls are
//               listed too: { name: "print", args: { text: "..." } }
//   r.code      how the program is written: kinds { for, while, if, def, list }, defs [{ name, params }],
//               calls { "duck.forward": 2, "nod": 1 } (the calls written in the code)
//   r.start     duck.state() when the program started, r.end when it finished
//   r.track     where the duck went meanwhile: minX, maxX, minY, maxY, turned (degrees, left > 0),
//               and balls: [{ x0, y0, minX, maxX, minY, maxY }], one per world.ball() call
//               of the program: where each ball started and went (ball: the last one, or null)
//   r.printed   everything the program printed
export function makeReport({ raw, source, start, end, track, printed }) {
  const calls = raw.calls.map(([name, args, start, end]) => ({ name, args, start, end }));
  const code = raw.code;
  const r = {
    calls, code, source, start, end, track, printed,
    all: (name) => calls.filter((c) => c.name === name).map((c) => c.args),
    count: (name, test) => calls.filter((c) => c.name === name && (!test || test(c.args))).length,
    has: (name) => calls.some((c) => c.name === name),
    uses: (kind) => code.kinds[kind] ?? 0, // how many for / while / if / def / list are written
    def: (name) => code.defs.find((d) => d.name === name),
    written: (name) => code.calls[name] ?? 0, // e.g. written("duck.time"): times it appears in the code
    said: () => r.all("duck.say").map((a) => String(a.text)),
    // Degrees the program asked to turn: left counts up, right counts down.
    turned: () => sum(r.all("duck.turn_left").map((a) => a.degrees)) - sum(r.all("duck.turn_right").map((a) => a.degrees)),
    kicks: (foot) => r.count("duck.kick", (a) => a.foot === foot) + r.count(`duck.kick_${foot}`) +
      r.count("robot.do", (a) => a.skill === `kick_${foot}`),
    // The numbers that appear in the printed text.
    numbers: () => (printed.match(/-?\d+(\.\d+)?/g) ?? []).map(Number),
    distance: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  };
  return r;
}

export const sum = (values) => values.reduce((a, b) => a + (Number(b) || 0), 0);
export const near = (a, b, tolerance = 0.001) => Math.abs(a - b) <= tolerance;
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// A closed shape drawn with the pen: `sides` forward moves, turns adding up to
// one full turn, and a for loop.
export function shape(r, sides, name) {
  if (!r.has("duck.pen_down")) return "Put the pen down first, so the shape shows on the floor.";
  if (!r.uses("for")) return "Use a <code>for</code> loop, like the square in the lesson.";
  const walked = r.count("duck.forward");
  if (walked !== sides) return `The duck walked ${plural(walked, "side")}. A ${name} has ${sides}.`;
  const turns = r.count("duck.turn_left") + r.count("duck.turn_right");
  const total = Math.round(Math.abs(r.turned()));
  if (turns !== sides) return `The duck turned ${plural(turns, "time")}: once at each corner makes ${sides}.`;
  if (total !== 360) {
    return `The turns add up to ${total}°, so the ${name} does not close. ` +
      "Going once around any closed shape, the turns add up to exactly one full turn.";
  }
  return true;
}
