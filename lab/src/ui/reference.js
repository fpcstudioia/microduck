// The "Commands" tab: every command of duck, world and robot, with an example
// that one click adds to the program. Built from duck.py itself (signatures
// and docstrings, sent by Python when it starts), so it never goes stale.

const GROUPS = [
  { owner: "duck", title: "Moving", names: ["forward", "backward", "turn_left", "turn_right", "turn_to", "go_to", "walk", "wait"] },
  { owner: "duck", title: "Tricks", names: ["kick", "kick_left", "kick_right", "roll", "peck", "sit", "stand"] },
  { owner: "duck", title: "Head and mouth", names: ["look_left", "look_right", "look_up", "look_down", "look_ahead", "look_at", "head", "open_mouth", "close_mouth", "quack"] },
  { owner: "duck", title: "Fun", names: ["say", "paint", "pen_down", "pen_up", "pen_color", "reset"] },
  { owner: "duck", title: "What the duck knows", names: ["position", "heading", "distance_to", "is_fallen", "is_sitting", "time", "state"] },
  {
    owner: "world", title: "World: ball, stars, drawing", note: "Things in the playground. The real robot has no idea about these!",
    names: ["ball", "ball_position", "star", "stars_left", "clear_drawing", "clear"],
  },
  {
    owner: "robot", title: "Robot: the real Microduck's messages", note: "For lesson 9: what a program for the real robot sends.",
    names: ["move", "head", "mouth", "look", "do", "stop", "state", "skills", "show_messages", "send", "ask"],
  },
];

const PYTHON = [
  { example: 'print("x is", 0.5)', doc: "Show text and values in the console." },
  { example: "speed = 0.3", doc: "A variable: a name that keeps a value. Use it later: duck.forward(speed)." },
  { example: "for i in range(4):\n    duck.forward(0.2)", doc: "Repeat the indented lines 4 times. i counts 0, 1, 2, 3." },
  { example: "while duck.position()[0] < 1:\n    duck.forward(0.2)", doc: "Repeat as long as the test is true." },
  { example: 'if duck.is_fallen():\n    duck.say("Ouch")\nelse:\n    duck.quack()', doc: "Do something only when the test is true. else: is for the other case." },
  { example: "def hop(distance):\n    duck.forward(distance)\n    duck.peck()", doc: "Make your own command. Use it with hop(0.2)." },
  { example: 'colors = ["red", "gold", "blue"]', doc: "A list. colors[0] is the first item, len(colors) how many there are." },
  { example: "n = random.randint(1, 6)", doc: "A random whole number from 1 to 6. random.uniform(-1, 1) gives any number in between." },
  { example: "time.sleep(0.5)", doc: "Wait half a second." },
  { example: "x = round(3.14159, 2)", doc: "Round a number: here 3.14." },
  { example: "a == b    a != b    a < b    a >= b", doc: "Compare: equal, different, smaller, bigger or equal. Gives True or False.", noInsert: true },
];

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// "Walk forward...\n\nExample: duck.forward(0.5)" → { text, example }
function splitDoc(doc) {
  const m = doc.match(/\n?\s*Example:\s*(.+)\s*$/);
  return { text: (m ? doc.slice(0, m.index) : doc).trim(), example: m ? m[1].trim() : null };
}

export function renderReference(el, filterInput, api, onInsert) {
  const items = [];
  // Commands added to duck.py later, and not sorted into a group yet.
  const extra = ["duck", "world", "robot"].map((owner) => ({
    owner, title: `More ${owner} commands`,
    names: (api[owner] ?? []).map((f) => f.name)
      .filter((n) => !GROUPS.some((g) => g.owner === owner && g.names.includes(n))),
  }));
  for (const g of [...GROUPS, ...extra]) {
    const members = (api[g.owner] ?? []).filter((f) => g.names.includes(f.name));
    members.sort((a, b) => g.names.indexOf(a.name) - g.names.indexOf(b.name));
    if (!members.length) continue;
    items.push({ heading: g.title, note: g.note });
    for (const f of members) {
      const { text, example } = splitDoc(f.doc);
      items.push({ example: example ?? `${g.owner}.${f.name}()`, signature: `${g.owner}.${f.name}${f.signature}`, doc: text });
    }
  }
  items.push({ heading: "Python basics", note: "The building blocks of every program." });
  items.push(...PYTHON);

  el.textContent = "";
  let section = null;
  for (const item of items) {
    if (item.heading) {
      section = document.createElement("section");
      section.className = "ref-group";
      section.innerHTML = `<h3>${escape(item.heading)}</h3>${item.note ? `<p class="ref-note">${escape(item.note)}</p>` : ""}`;
      el.appendChild(section);
      continue;
    }
    const div = document.createElement("div");
    div.className = "ref-item";
    div.dataset.search = `${item.signature ?? ""} ${item.example} ${item.doc}`.toLowerCase();
    div.innerHTML = `
      <div class="ref-top">
        <pre class="ref-example">${escape(item.example)}</pre>
        ${item.noInsert ? "" : '<button class="ref-add" title="Add this to your program, where the cursor is">Add</button>'}
      </div>
      <p class="ref-doc">${escape(item.doc)}</p>
      ${item.signature ? `<p class="ref-sig">${escape(item.signature)}</p>` : ""}`;
    div.querySelector(".ref-add")?.addEventListener("click", () => onInsert(item.example));
    section.appendChild(div);
  }

  const empty = document.createElement("p");
  empty.className = "ref-empty";
  empty.textContent = "No command matches. Try another word, like walk, turn or ball.";
  empty.hidden = true;
  el.appendChild(empty);

  filterInput.oninput = () => {
    const q = filterInput.value.trim().toLowerCase();
    let shown = 0;
    for (const g of el.querySelectorAll(".ref-group")) {
      let any = false;
      for (const it of g.querySelectorAll(".ref-item")) {
        it.hidden = Boolean(q) && !it.dataset.search.includes(q);
        any ||= !it.hidden;
      }
      g.hidden = !any;
      shown += any ? 1 : 0;
    }
    empty.hidden = shown > 0;
  };
}
