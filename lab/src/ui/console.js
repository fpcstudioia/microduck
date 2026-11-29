// The console under the editor: program output, errors, and a prompt where
// one line of Python runs as soon as you press Enter.

const MAX_LINES = 600; // older lines are dropped, so a program printing forever stays fast

export function createConsole({ log, input, onSubmit }) {
  const history = [];
  let cursor = 0;
  let lines = 0;

  // text may hold several lines: Python's output arrives in batches.
  function print(text, kind = "out") {
    if (text === undefined || text === null) return;
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const parts = String(text).split("\n");
    const kept = parts.slice(-MAX_LINES);
    const line = document.createElement("div");
    line.className = `log-line log-${kind}`;
    line.textContent = kept.join("\n");
    line.dataset.lines = String(kept.length);
    log.appendChild(line);
    lines += kept.length;
    // Drop the oldest lines: whole blocks first, then the start of a big one.
    while (lines > MAX_LINES && log.childElementCount > 1) {
      const first = log.firstElementChild;
      const n = Number(first.dataset.lines || 1);
      const extra = lines - MAX_LINES;
      if (n > extra) {
        const rest = first.textContent.split("\n").slice(extra);
        first.textContent = rest.join("\n");
        first.dataset.lines = String(rest.length);
        lines -= extra;
      } else {
        first.remove();
        lines -= n;
      }
    }
    if (atBottom || kind !== "out") log.scrollTop = log.scrollHeight;
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const code = input.value;
      if (!code.trim()) return;
      history.push(code);
      cursor = history.length;
      input.value = "";
      onSubmit(code);
    } else if (e.key === "ArrowUp") {
      if (cursor > 0) input.value = history[--cursor];
      e.preventDefault();
    } else if (e.key === "ArrowDown") {
      cursor = Math.min(history.length, cursor + 1);
      input.value = history[cursor] ?? "";
      e.preventDefault();
    }
  });

  return {
    print,
    clear() {
      log.textContent = "";
      lines = 0;
    },
  };
}
