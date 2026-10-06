// The console under the editor: program output, errors, and a prompt where
// one line of Python runs as soon as you press Enter.

export function createConsole({ log, input, onSubmit }) {
  const history = [];
  let cursor = 0;

  function print(text, kind = "out") {
    if (text === undefined || text === null) return;
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const line = document.createElement("div");
    line.className = `log-line log-${kind}`;
    line.textContent = String(text);
    log.appendChild(line);
    while (log.childElementCount > 600) log.firstElementChild.remove();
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
    },
  };
}
