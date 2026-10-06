// The code editor (CodeMirror 6), with Python colours, completion for the
// duck's commands, and highlights for the running line and the error line.

import { EditorView, basicSetup } from "codemirror";
import { python } from "@codemirror/lang-python";
import { keymap, Decoration } from "@codemirror/view";
import { EditorState, StateEffect, StateField, Prec } from "@codemirror/state";
import { indentWithTab } from "@codemirror/commands";

const setMark = StateEffect.define(); // { line, kind } or null

const markField = StateField.define({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMark)) continue;
      if (!e.value) return Decoration.none;
      const { line, kind } = e.value;
      if (line < 1 || line > tr.state.doc.lines) return Decoration.none;
      const pos = tr.state.doc.line(line).from;
      marks = Decoration.set([Decoration.line({ class: `cm-mark-${kind}` }).range(pos)]);
    }
    // Editing removes the error mark.
    if (tr.docChanged) marks = Decoration.none;
    return marks;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "15px", backgroundColor: "#fffdf8" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.55" },
  ".cm-gutters": { backgroundColor: "#fbf6ec", border: "none", color: "#b3a990" },
  ".cm-activeLineGutter": { backgroundColor: "#f4ead6" },
  ".cm-activeLine": { backgroundColor: "#fff6e3" },
  ".cm-mark-running": { backgroundColor: "#ffe2c4", boxShadow: "inset 4px 0 0 #ff7a1a" },
  ".cm-mark-error": { backgroundColor: "#ffe0de", boxShadow: "inset 4px 0 0 #e0473e" },
  ".cm-tooltip-autocomplete": { fontFamily: "var(--mono)" },
  ".cm-completionInfo": { fontFamily: "var(--sans)", maxWidth: "320px", whiteSpace: "pre-wrap" },
});

export function createEditor(parent, { doc, onRun, onStop, onChange }) {
  let api = { duck: [], world: [], robot: [] };

  // "duck." → the duck's commands, with their help text.
  const duckCompletions = (context) => {
    const m = context.matchBefore(/\b(duck|world|robot)\.\w*$/);
    if (!m) return null;
    const dot = m.text.indexOf(".");
    const owner = m.text.slice(0, dot);
    return {
      from: m.from + dot + 1,
      options: (api[owner] ?? []).map((f) => ({
        label: f.name,
        type: "function",
        detail: f.signature,
        info: f.doc,
        // Insert "name()" with the cursor between the brackets.
        apply: (v, _c, from, to) => v.dispatch({
          changes: { from, to, insert: `${f.name}()` },
          selection: { anchor: from + f.name.length + 1 },
        }),
      })),
      validFor: /^\w*$/,
    };
  };

  const lang = python();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        basicSetup,
        lang,
        lang.language.data.of({ autocomplete: duckCompletions }),
        markField,
        theme,
        EditorState.tabSize.of(4),
        Prec.highest(keymap.of([
          { key: "Mod-Enter", run: () => { onRun(); return true; } },
          { key: "Mod-s", run: () => true, preventDefault: true },
          { key: "Escape", run: () => { onStop(); return false; } },
        ])),
        keymap.of([indentWithTab]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange?.(u.state.doc.toString());
        }),
      ],
    }),
  });

  return {
    view,
    get code() {
      return view.state.doc.toString();
    },
    set code(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, effects: setMark.of(null) });
    },
    mark(line, kind) {
      view.dispatch({ effects: setMark.of(line ? { line, kind } : null) });
      if (line && line <= view.state.doc.lines) {
        const pos = view.state.doc.line(line).from;
        view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "nearest" }) });
      }
    },
    // Add code on its own line below the cursor's line (or on it, if it is
    // empty), with the same indentation.
    insert(text) {
      const { state } = view;
      const line = state.doc.lineAt(state.selection.main.head);
      const indent = /^\s*/.exec(line.text)[0];
      const body = text.split("\n").map((l, i) => (i ? indent + l : l)).join("\n");
      const blank = !line.text.trim();
      const from = blank ? line.from + indent.length : line.to;
      const insert = blank ? body : `\n${indent}${body}`;
      view.dispatch({
        changes: { from, to: line.to, insert },
        selection: { anchor: from + insert.length },
        scrollIntoView: true,
      });
      view.focus();
    },
    setApi(next) {
      api = next;
    },
    focus() {
      view.focus();
    },
  };
}
