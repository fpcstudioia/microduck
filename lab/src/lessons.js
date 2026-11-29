// The lessons shown in the side panel. Each has a short explanation, starter
// code that "Load" puts in the editor, and missions. A mission is checked
// automatically after each Run (see missions.js): check(r) returns true when
// the goal is reached, or a sentence that helps without giving the answer.
// Hints are shown one at a time, from a nudge to an almost-answer.

import { near, plural, shape, sum } from "./missions.js";

export const LESSONS = [
  {
    id: "hello",
    title: "Hello, duck!",
    intro: `
      <p>A <b>program</b> is a list of orders. The duck follows them one after
      the other, from top to bottom.</p>
      <p>Press <span class="kbd">▶ Run</span> (or <span class="kbd">Ctrl</span>+<span class="kbd">Enter</span>)
      and watch the duck. The line it is doing lights up in the editor.</p>
      <p>Lines starting with <code>#</code> are notes for humans: Python skips them.</p>`,
    code: `# My first program
duck.say("Hello! I am a Microduck.")
duck.forward(0.3)    # walk 0.3 metres, that is 30 cm
duck.quack()
`,
    missions: [
      {
        goal: "Make the duck walk <b>60 cm</b> with one <code>duck.forward</code>.",
        hints: [
          "Find the line with <code>duck.forward</code>. The number in the brackets is how far the duck walks.",
          "Distances are in metres. 1 metre is 100 cm, so 30 cm is written <code>0.3</code>.",
          "60 cm is twice as far as 30 cm: <code>duck.forward(___)</code>",
        ],
        check(r) {
          const walks = r.all("duck.forward").map((a) => a.meters);
          if (walks.some((m) => near(m, 0.6))) return true;
          if (!walks.length) return "The duck did not walk. Keep a <code>duck.forward(...)</code> line.";
          if (walks.some((m) => m >= 10)) return "Careful: the number is in <b>metres</b>, not centimetres. That is a very long walk!";
          if (near(sum(walks), 0.6)) return "60 cm in total, but in several walks. Can you do it with a single <code>duck.forward</code>?";
          return `The duck walked ${walks.join(" m, then ")} m. How do you write 60 cm in metres?`;
        },
      },
      {
        goal: "Make the duck say something new: your name, or a joke.",
        hints: [
          "<code>duck.say(...)</code> shows a speech bubble. The words go between the quote marks.",
          "Change only the words inside the quotes, and keep the quotes: <code>duck.say(\"...\")</code>",
        ],
        check(r) {
          if (!r.has("duck.say")) return "Use <code>duck.say(...)</code> to make the duck talk.";
          const fresh = r.said().filter((t) => t.trim() && t !== "Hello! I am a Microduck.");
          return fresh.length > 0 || "The duck said the lesson's sentence. Change the words between the quotes.";
        },
      },
      {
        goal: "Make the duck quack <b>3 times</b> with a single <code>duck.quack</code> command.",
        hints: [
          "Some commands take a number in their brackets to change what they do.",
          "Open the <b>Commands</b> tab (top of this panel) and look for <code>quack</code>.",
          "<code>duck.quack(___)</code>",
        ],
        check(r) {
          const quacks = r.all("duck.quack").map((a) => a.times);
          if (quacks.some((n) => n === 3)) return true;
          if (sum(quacks) >= 3) return `${plural(sum(quacks), "quack")}, nice! Now do it with one single command: the number goes inside the brackets.`;
          return `The duck quacked ${plural(sum(quacks), "time")}.`;
        },
      },
    ],
  },
  {
    id: "moves",
    title: "Turns and tricks",
    intro: `
      <p>The duck turns on the spot with <code>duck.turn_left(90)</code> and
      <code>duck.turn_right(90)</code>. The number is in degrees: 90 is a quarter
      turn, 180 a half turn.</p>
      <p>It also knows tricks: <code>duck.kick()</code>, <code>duck.roll()</code>,
      <code>duck.peck()</code>, <code>duck.sit()</code> and <code>duck.stand()</code>.</p>
      <p>Order matters: a sitting duck cannot walk. Try adding
      <code>duck.forward(0.3)</code> right after <code>duck.sit()</code>: Python will explain the problem.</p>`,
    code: `duck.forward(0.3)
duck.turn_left(90)
duck.forward(0.3)
duck.kick()
duck.roll()
duck.sit()
duck.wait(2)
duck.stand()
`,
    missions: [
      {
        goal: "Kick with the <b>right</b> foot.",
        hints: [
          "The duck has two feet. <code>duck.kick()</code> uses the left one.",
          "Open the <b>Commands</b> tab and look in <b>Tricks</b>.",
        ],
        check(r) {
          if (r.kicks("right")) return true;
          return r.kicks("left") ? "That was the left foot. Find how to choose the foot." : "The duck did not kick.";
        },
      },
      {
        goal: "Walk away, turn around, and walk back to where the duck started.",
        hints: [
          "A full turn is 360 degrees. Turning around is half of that.",
          "Walk, turn around, then walk the same distance again.",
          "<code>duck.forward(0.3)</code>, then <code>duck.turn_left(___)</code>, then <code>duck.forward(___)</code>",
        ],
        check(r) {
          const away = Math.max(r.track.maxX - r.start.x, r.start.x - r.track.minX, r.track.maxY - r.start.y, r.start.y - r.track.minY);
          if (away < 0.15) return "First the duck must walk away from its start.";
          if (r.has("duck.backward") || r.count("duck.forward", (a) => a.meters < 0)) return "Walking backward is cheating a little: this time, turn around!";
          if (Math.abs(r.track.turned) < 135) return "The duck never turned all the way around.";
          const d = r.distance(r.end, r.start);
          // The simulated duck turns within a few degrees, so a long walk lands further off.
          return d < Math.max(0.12, 0.2 * away) || `The duck stopped ${Math.round(d * 100)} cm away from its start. Did it turn all the way around, and walk back the same distance?`;
        },
      },
      {
        goal: "Sit down, quack <b>twice while sitting</b>, then stand up.",
        hints: [
          "The order of the lines is the order of the moves.",
          "The quacks go between <code>duck.sit()</code> and <code>duck.stand()</code>.",
        ],
        check(r) {
          let sitting = false, quacks = 0, best = 0, stood = false;
          for (const c of r.calls) {
            if (c.name === "duck.sit") { sitting = true; quacks = 0; }
            else if (c.name === "duck.quack" && sitting) quacks += c.args.times;
            else if (c.name === "duck.stand" && sitting) { sitting = false; best = Math.max(best, quacks); stood = stood || quacks >= 2; }
          }
          if (stood) return true;
          if (!r.has("duck.sit")) return "The duck never sat down.";
          if (sitting && quacks >= 2) return "Good quacking! Now make the duck stand up at the end.";
          return `The duck quacked ${plural(Math.max(best, quacks), "time")} while sitting.`;
        },
      },
    ],
  },
  {
    id: "loops",
    title: "Loops: draw a square",
    intro: `
      <p>Writing the same lines four times is boring. A <b>for loop</b> repeats
      them for you.</p>
      <p>The lines that belong to the loop start with <b>4 spaces</b>. That is how
      Python knows where the loop ends.</p>
      <p><code>duck.pen_down()</code> makes the duck draw a line on the floor where it walks.</p>
      <p>The duck turns by taking little steps, so its corners are never perfect and a
      shape may not close exactly. That is the robot, not your code: the missions check your program.</p>`,
    code: `duck.pen_down("orange")
for side in range(4):
    duck.forward(0.4)
    duck.turn_left(90)
duck.pen_up()
duck.say("A square!")
`,
    missions: [
      {
        goal: "Draw a <b>triangle</b> (3 sides) with a <code>for</code> loop.",
        hints: [
          "Start from the square program: only two numbers need to change.",
          "A triangle has 3 sides, so the loop runs 3 times.",
          "Back at its start, the duck has turned one full turn: 360°. Share it between the 3 corners.",
        ],
        check: (r) => shape(r, 3, "triangle"),
      },
      {
        goal: "Draw a <b>hexagon</b> (6 sides). Use <code>duck.forward(0.3)</code> for each side so it fits.",
        hints: [
          "Same idea as the triangle, with 6 sides.",
          "360° shared between 6 corners: how many degrees at each corner?",
        ],
        check: (r) => shape(r, 6, "hexagon"),
      },
    ],
  },
  {
    id: "variables",
    title: "Variables: a spiral",
    intro: `
      <p>A <b>variable</b> is a name that holds a value. Here <code>length</code>
      starts at 0.1 and grows a bit after each side, so the duck walks a spiral.</p>
      <p>A <b>list</b> holds several values: <code>colors[0]</code> is the first one.
      <code>i % 4</code> is the remainder of i divided by 4, so it goes 0, 1, 2, 3, 0, 1...</p>`,
    code: `colors = ["red", "orange", "gold", "green"]
length = 0.1
duck.pen_down()
for i in range(8):
    duck.pen_color(colors[i % 4])
    duck.forward(length)
    duck.turn_left(90)
    length = length + 0.05
duck.pen_up()
`,
    missions: [
      {
        goal: "Make a spiral where each side is <b>10 cm longer</b> than the one before.",
        hints: [
          "Find the line that makes <code>length</code> grow.",
          "10 cm is how many metres?",
        ],
        check(r) {
          const sides = r.all("duck.forward").map((a) => a.meters);
          if (sides.length < 4) return "Draw at least 4 sides.";
          const steps = sides.slice(1).map((m, i) => m - sides[i]);
          if (steps.every((s) => near(s, 0.1))) return true;
          if (steps.every((s) => near(s, steps[0]))) return `Each side is ${Math.round(steps[0] * 100)} cm longer than the one before.`;
          return "The sides do not grow by the same amount each time.";
        },
      },
      {
        goal: "Add <b>2 colours of your own</b> to the list, and draw with them.",
        hints: [
          "A list is written between square brackets, with commas between the items.",
          "Add new colours at the end, in quotes: <code>\"deepskyblue\"</code>, <code>\"violet\"</code>, or codes like <code>\"#ff00aa\"</code>.",
          "The loop picks a colour with <code>colors[i % 4]</code>, so it only ever uses the first 4. <code>len(colors)</code> tells how many colours the list has.",
        ],
        check(r) {
          const used = [...r.all("duck.pen_color"), ...r.all("duck.pen_down")].map((a) => a.color).filter(Boolean);
          const fresh = new Set(used.filter((c) => !["red", "orange", "gold", "green"].includes(c)));
          if (fresh.size >= 2) return true;
          if (fresh.size === 1) return "One new colour on the floor. Add another one!";
          return r.uses("list") ? "The duck only drew with the lesson's colours. Are the new ones in the list, and does the loop reach them?" : "Keep the list of colours.";
        },
      },
    ],
  },
  {
    id: "functions",
    title: "Your own commands",
    intro: `
      <p>With <code>def</code> you give a name to a group of orders. That new
      command is called a <b>function</b>. Once it exists, you can use it as often as you like.</p>
      <p>The code inside the function only runs when you <em>call</em> it, like <code>dance()</code>.</p>
      <p>After running, your functions also work in the console below: type <code>dance()</code>.</p>`,
    code: `def dance():
    duck.look_left()
    duck.look_right()
    duck.look_ahead()
    duck.quack(2)

def hop(distance):
    duck.forward(distance)
    duck.peck()

dance()
hop(0.2)
dance()
`,
    missions: [
      {
        goal: "Write a function <code>nod()</code> that looks up and down <b>3 times</b>, and call it.",
        hints: [
          "Start with <code>def nod():</code> and indent the lines inside it with 4 spaces.",
          "Inside, a <code>for</code> loop can repeat <code>duck.look_up()</code> and <code>duck.look_down()</code>.",
          "Writing a function does not run it. Add a line <code>nod()</code>, with no spaces in front.",
        ],
        check(r) {
          if (!r.def("nod")) return "There is no function called <code>nod</code> yet.";
          if (!r.written("nod")) return "Your function exists, but nothing calls it, so it never runs.";
          const up = r.count("duck.look_up"), down = r.count("duck.look_down");
          return (up >= 3 && down >= 3) || `The duck looked up ${plural(up, "time")} and down ${plural(down, "time")}.`;
        },
      },
      {
        goal: "Write <code>square(size)</code>, then draw <b>3 squares</b> of different sizes with it.",
        hints: [
          "<code>size</code> is a parameter: a variable that gets its value when you call the function, like <code>square(0.2)</code>.",
          "Inside the function, put the square loop from lesson 3, with <code>size</code> instead of the number.",
          "Then call it three times, with three different sizes. Keep them under 0.5 so the squares fit.",
        ],
        check(r) {
          const f = r.def("square");
          if (!f) return "There is no function called <code>square</code> yet.";
          if (!f.params.length) return "Give your function a parameter between its brackets, for the size.";
          const sides = r.all("duck.forward").map((a) => Number(a.meters));
          if (sides.length < 12) return `The duck walked ${plural(sides.length, "side")}. Three squares have 12.`;
          const perSize = {};
          for (const m of sides) perSize[m.toFixed(3)] = (perSize[m.toFixed(3)] ?? 0) + 1;
          const squares = Object.keys(perSize).filter((k) => perSize[k] >= 4);
          return squares.length >= 3 || `The squares are not all different: the duck drew squares with sides of ${squares.map(Number).join(", ")} m.`;
        },
      },
    ],
  },
  {
    id: "sensors",
    title: "The duck can feel",
    intro: `
      <p>A robot program also <b>listens</b>. The duck knows where it is
      (<code>duck.position()</code>), which way it faces (<code>duck.heading()</code>),
      and if it fell (<code>duck.is_fallen()</code>).</p>
      <p><code>while</code> repeats <em>as long as</em> something is true.
      <code>if</code> does something only when it is true.</p>
      <p>Look at the floor: the red line is the x axis, the green one the y axis.</p>`,
    code: `duck.reset()
x, y = duck.position()
print("I start at", x, y, "facing", duck.heading(), "degrees")

while duck.position()[0] < 1.0:
    duck.forward(0.2)
    print("x is now", round(duck.position()[0], 2))

if duck.position()[0] >= 1.0:
    duck.say("A wall! Turning back.")
    duck.turn_left(180)
`,
    missions: [
      {
        goal: "After the turn, make the duck walk back until x is <b>smaller than 0</b>, with a second <code>while</code> loop.",
        hints: [
          "Copy the first <code>while</code> loop and change its test.",
          "<code>&lt;</code> means smaller than, <code>&gt;</code> means bigger than.",
          "After the turn the duck already faces back, so it walks <em>forward</em> again.",
        ],
        check(r) {
          if (r.track.maxX < 0.9) return "First the duck must reach x = 1, like in the lesson.";
          if (r.uses("while") < 2) return "Use a second <code>while</code> loop for the way back.";
          return r.end.x < 0 || `The duck stopped at x = ${r.end.x.toFixed(2)}. It must get past 0.`;
        },
      },
      {
        goal: "Measure how many seconds a roll takes, and print it.",
        hints: [
          "<code>duck.time()</code> tells the time. Read it before the roll and again after.",
          "Keep the first time in a variable, like <code>start = duck.time()</code>.",
          "The roll's duration is the time after, minus the time before.",
        ],
        check(r) {
          const rolls = r.calls.filter((c) => c.name === "duck.roll");
          if (!rolls.length) return "Make the duck roll.";
          if (r.written("duck.time") < 2) return "Read <code>duck.time()</code> twice: before the roll and after it.";
          const measured = rolls.some((roll) => r.numbers().some((n) => Math.abs(Math.abs(n) - (roll.end - roll.start)) < 0.5));
          return measured || "Print the difference between the two times.";
        },
      },
    ],
  },
  {
    id: "stars",
    title: "Challenge: catch the stars",
    intro: `
      <p><code>world.star(x, y)</code> puts a star on the floor. Walk the duck
      over it to catch it.</p>
      <p><code>duck.go_to(x, y)</code> walks straight to a point. The start is (0, 0),
      and the floor is marked every half metre.</p>`,
    code: `world.clear()
world.star(0.6, 0)
world.star(0.6, 0.6)
world.star(0, 0.6)

duck.go_to(0.6, 0)
# Your turn: catch the two other stars!

print("Stars left:", world.stars_left())
`,
    missions: [
      {
        goal: "Catch all 3 stars, then come back to the start (0, 0).",
        hints: [
          "Look at the three <code>world.star</code> lines: they tell where each star is.",
          "One <code>duck.go_to(x, y)</code> per star, then one more to go home.",
        ],
        check(r) {
          if (r.end.stars_total < 3) return "Keep the three <code>world.star</code> lines.";
          if (r.end.stars_left) return `${plural(r.end.stars_left, "star")} still waiting.`;
          const d = Math.hypot(r.end.x, r.end.y);
          return d < 0.1 || `All stars caught! Now bring the duck home: it is ${Math.round(d * 100)} cm away from (0, 0).`;
        },
      },
      {
        goal: "With a <code>for</code> loop and a single <code>world.star</code> line, put <b>4 stars in a row</b>. Then catch them all.",
        hints: [
          "Inside the loop, compute each star's position from the loop variable, like <code>x = i * 0.3</code>.",
          "<code>world.star(x, 0)</code> puts a star at (x, 0): all on the x axis, so in a row.",
          "To catch them, one <code>duck.go_to</code> to the last star is enough if they are in a row.",
        ],
        check(r) {
          if (!r.uses("for")) return "Use a <code>for</code> loop to put the stars down.";
          if (r.written("world.star") !== 1) return "Use only one <code>world.star</code> line, inside the loop.";
          const stars = r.all("world.star");
          if (stars.length < 4) return `Only ${plural(stars.length, "star")} put down.`;
          const spots = new Set(stars.map((s) => `${Math.round(s.x * 20)},${Math.round(s.y * 20)}`));
          if (spots.size < stars.length) return "Some stars are on top of each other. Use the loop variable to move each star a bit further.";
          const [a, b] = stars;
          const inRow = stars.every((s) => Math.abs((b.x - a.x) * (s.y - a.y) - (b.y - a.y) * (s.x - a.x)) < 0.01);
          if (!inRow) return "The stars are not in a straight line.";
          return !r.end.stars_left || `${plural(r.end.stars_left, "star")} still waiting.`;
        },
      },
    ],
  },
  {
    id: "goal",
    title: "Challenge: score a goal",
    intro: `
      <p><code>world.ball()</code> puts the ball just in front of the duck's left
      foot, ready to kick. <code>world.ball(x, y)</code> puts it anywhere.</p>
      <p>The kick is <em>blind</em>: like on the real robot, the duck does not see
      the ball. To aim, turn the duck first, then put the ball, then kick.</p>
      <p>Run the code: the ball flies into the right wall, at x = 1.5. That is a goal!</p>`,
    code: `world.clear()
duck.reset()
world.ball()          # right in front of the left foot
duck.kick()
duck.wait(1)
print("The ball is at", world.ball_position())
`,
    missions: [
      {
        goal: "Score in the <b>top wall</b>: kick the ball so that it hits the wall at y = 1.5.",
        hints: [
          "The kick sends the ball straight ahead of the duck. Which way is +y? Look for the green line on the floor.",
          "Turn the duck to face the top wall first: <code>duck.turn_to(...)</code> or <code>duck.turn_left(...)</code>.",
          "<code>world.ball()</code> puts the ball in front of the foot, wherever the duck faces. So: turn first, then the ball, then the kick.",
        ],
        check(r) {
          if (!r.has("world.ball")) return "Put a ball in front of the duck with <code>world.ball()</code>.";
          if (!r.kicks("left") && !r.kicks("right")) return "Kick the ball!";
          const balls = r.track.balls;
          if (!balls.length) return "The ball was not in play when the duck kicked.";
          if (balls.some((b) => b.maxY > 1.35 && b.maxY - b.y0 > 0.5)) return true;
          const best = Math.max(...balls.map((b) => b.maxY));
          return `The ball went up to y = ${best.toFixed(2)}. Aim at the wall: it is at y = 1.5.`;
        },
      },
      {
        goal: "Score in <b>both side walls</b>: the right one (x = 1.5) and the left one (x = -1.5), in one program.",
        hints: [
          "The lesson's code already scores in the right wall. Keep it, and add the second goal after it.",
          "For the left wall the duck must face the other way: turn it all the way around.",
          "Every kick needs a ball in front of the foot: call <code>world.ball()</code> again after turning.",
        ],
        check(r) {
          const balls = r.track.balls;
          if (!balls.length || !(r.kicks("left") + r.kicks("right"))) return "Put a ball with <code>world.ball()</code> and kick it.";
          const right = balls.some((b) => b.maxX > 1.35 && b.maxX - b.x0 > 0.5);
          const left = balls.some((b) => b.minX < -1.35 && b.x0 - b.minX > 0.5);
          if (right && left) return true;
          if (right) return "Right wall: goal! Now turn around and score in the left wall too.";
          if (left) return "Left wall: goal! Now score in the right wall too.";
          return "No goal yet. Face a side wall, put the ball, kick.";
        },
      },
    ],
  },
  {
    id: "robot",
    title: "Talk like the real robot",
    intro: `
      <p><code>duck.forward()</code> is a helper written in Python. Underneath,
      it sends the <b>same messages as a real Microduck</b> understands:
      <code>robot.move</code>, <code>robot.do</code>, <code>robot.look</code>...</p>
      <p><code>robot.move(vx=0.35)</code> asks to walk forward at 0.35 metres per second.
      <code>vyaw</code> is the turning speed: positive turns left, negative turns right.</p>
      <p>A <code>robot.move</code> only lasts 0.5 seconds. To keep walking you
      repeat it about 10 times per second. If your program stops, the duck stops:
      a safety rule from the real robot.</p>
      <p><code>robot.do</code> answers whether it accepted, and why not.</p>`,
    code: `robot.show_messages(True)   # print each message sent to the robot

# Walk for 3 seconds: one robot.move every 0.1 s
for i in range(30):
    robot.move(vx=0.35)
    time.sleep(0.1)

print(robot.do("roulade"))
time.sleep(3)
print(robot.do("banana"))
`,
    missions: [
      {
        goal: "Turn on the spot for about 3 seconds, using only <code>robot.move</code>.",
        hints: [
          "<code>vyaw</code> is the turning speed: try <code>robot.move(vyaw=1.5)</code>.",
          "One message lasts only 0.5 s. Send it again and again in a loop, with <code>time.sleep(0.1)</code> in between.",
          "3 seconds, at 10 messages per second: how many times must the loop run?",
        ],
        check(r) {
          const helpers = ["forward", "backward", "turn_left", "turn_right", "turn_to", "go_to", "walk"];
          if (helpers.some((h) => r.has(`duck.${h}`))) return "Only <code>robot.move</code> this time: no <code>duck.</code> moves.";
          const turning = r.count("robot.move", (a) => Math.abs(a.vyaw) > 0.3 && Math.abs(a.vx) < 0.1);
          if (turning < 20) return `${plural(turning, "turning message")} sent. For 3 seconds you need about 30.`;
          return Math.abs(r.track.turned) > 90 || "The duck barely turned. Is <code>vyaw</code> big enough?";
        },
      },
      {
        goal: "Ask for a <b>kick with the right foot</b> with <code>robot.do</code>, and print the robot's answer.",
        hints: [
          "<code>print(robot.skills())</code> lists the skill names the robot knows.",
          "<code>robot.do(...)</code> answers with a dictionary. Put the whole call inside <code>print(...)</code>.",
        ],
        check(r) {
          const asked = r.all("robot.do").map((a) => a.skill);
          if (!asked.includes("kick_right")) {
            return asked.length ? `You asked for ${asked.map((s) => `"${s}"`).join(", ")}. Which name is the right kick?` : "Use <code>robot.do(...)</code>.";
          }
          const kick = r.calls.findIndex((c) => c.name === "robot.do" && c.args.skill === "kick_right");
          const printedAnswer = r.calls.slice(kick + 1).some((c) => c.name === "print" && String(c.args.text).includes("accepted"));
          return printedAnswer || "Print the robot's answer: put the whole <code>robot.do(...)</code> inside <code>print(...)</code>.";
        },
      },
      {
        goal: "Walk in a <b>curve</b> for 3 seconds: forward and turning at the same time, with <code>robot.move</code>.",
        hints: [
          "<code>robot.move</code> takes <code>vx</code> (forward) and <code>vyaw</code> (turning) at the same time.",
          "Keep the walking loop from the lesson and add a <code>vyaw</code>.",
        ],
        check(r) {
          const curving = r.count("robot.move", (a) => a.vx >= 0.15 && Math.abs(a.vyaw) >= 0.2);
          if (curving < 20) return `${plural(curving, "curving message")} sent (forward and turning together). For 3 seconds you need about 30.`;
          return Math.abs(r.track.turned) > 45 || "The duck went almost straight. Turn a bit more!";
        },
      },
    ],
  },
];

// Ready-made programs for free play.
export const EXAMPLES = [
  {
    title: "Draw a star",
    code: `duck.pen_down("gold")
for i in range(5):
    duck.forward(0.5)
    duck.turn_right(144)
duck.pen_up()
`,
  },
  {
    title: "Disco duck",
    code: `colors = ["red", "orange", "gold", "lime", "deepskyblue", "violet"]
for c in colors:
    duck.paint(c)
    duck.look_left(30)
    duck.quack()
    duck.look_right(30)
duck.paint()
duck.look_ahead()
duck.roll()
`,
  },
  {
    title: "Random walk",
    code: `duck.pen_down("teal")
for step in range(12):
    duck.turn_left(random.randint(-120, 120))
    duck.forward(random.uniform(0.1, 0.3))
    x, y = duck.position()
    if abs(x) > 1.1 or abs(y) > 1.1:
        duck.say("Too close to the wall!")
        duck.go_to(0, 0)
duck.pen_up()
`,
  },
  {
    title: "Dribble the ball",
    code: `world.clear()
world.ball(0.4, 0.1)
for i in range(6):
    bx, by = world.ball_position()
    duck.go_to(bx, by)    # walking into the ball pushes it
print("The ball ended at", world.ball_position())
`,
  },
  {
    title: "Star hunter",
    code: `world.clear()
stars = []
for i in range(5):
    x = round(random.uniform(-1, 1), 2)
    y = round(random.uniform(-1, 1), 2)
    world.star(x, y)
    stars.append((x, y))

# Nearest star first
while stars:
    stars.sort(key=lambda s: duck.distance_to(s[0], s[1]))
    x, y = stars.pop(0)
    duck.go_to(x, y)
    duck.quack()

duck.say("All stars caught!")
`,
  },
];

export const STARTER = `# Write your program here, then press Run.
# duck, world and robot are ready to use. Type help(duck) in the console.
duck.say("Ready!")
`;
