"""Runs the learner's code and turns Python errors into friendly messages.

Used by worker.js. Not part of the duck API: you never need to import it.
"""

import ast
import difflib
import json
import math
import random
import sys
import time
import traceback

import duck as duck_module
from duck_bridge import line as _report_line

PROGRAM = "<program>"
CONSOLE = "<console>"

# Everything a program can use without importing it.
_namespace = {}


def _fresh_namespace():
    duck_module.duck._reset_session()
    duck_module.robot.echo = False
    return {
        "__name__": "__main__",
        "duck": duck_module.duck,
        "robot": duck_module.robot,
        "world": duck_module.world,
        "DuckError": duck_module.DuckError,
        "time": time,
        "math": math,
        "random": random,
        "help": duck_module.help,
        "print": duck_module._print,
    }


# time.sleep waits for simulated time, so programs behave the same on a slow
# computer and the duck keeps balancing while Python sleeps.
time.sleep = duck_module.sleep


def _input(prompt=""):
    raise duck_module.DuckError("input() does not work in the Duck Lab. Put the value in your code instead.")


_namespace = _fresh_namespace()


def _tracer(frame, event, arg):
    # Report each line of the learner's program as it runs, so the editor can
    # highlight it. Other files (duck.py, the standard library) are skipped.
    if frame.f_code.co_filename != PROGRAM:
        return None
    if event == "line":
        _report_line(frame.f_lineno)
    return _tracer


def run_program(source):
    global _namespace
    _namespace = _fresh_namespace()
    _namespace["input"] = _input
    try:
        code = compile(source, PROGRAM, "exec")
    except SyntaxError as err:
        return _syntax_error(err, source)
    try:
        duck_module._start_history()
        sys.settrace(_tracer)
        exec(code, _namespace)
        sys.settrace(None)
        return {"ok": True, "report": _report(source)}
    except BaseException as err:  # noqa: BLE001 - the learner sees every error
        return _runtime_error(err, source, PROGRAM)
    finally:
        sys.settrace(None)
        duck_module.duck._finish()


def run_line(source):
    """One line typed in the console. Expressions show their value."""
    _namespace["input"] = _input
    try:
        try:
            code = compile(source, CONSOLE, "eval")
            is_expr = True
        except SyntaxError:
            code = compile(source, CONSOLE, "exec")
            is_expr = False
    except SyntaxError as err:
        return _syntax_error(err, source)
    try:
        value = eval(code, _namespace) if is_expr else exec(code, _namespace)
        if is_expr and value is not None:
            print(repr(value))
        return {"ok": True}
    except BaseException as err:  # noqa: BLE001
        return _runtime_error(err, source, CONSOLE)
    finally:
        duck_module.duck._finish()


def _report(source):
    """What the program did and how it is written, for the missions (as JSON)."""
    return json.dumps({"calls": duck_module._history, "code": _code_summary(source)})


def _code_summary(source):
    """Counts of for/while/if/def/list, the functions defined, and the calls written."""
    kinds, calls, defs = {}, {}, []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, (ast.For, ast.While, ast.If, ast.List)):
            key = type(node).__name__.lower()
            kinds[key] = kinds.get(key, 0) + 1
        elif isinstance(node, ast.FunctionDef):
            kinds["def"] = kinds.get("def", 0) + 1
            defs.append({"name": node.name, "params": [a.arg for a in node.args.args]})
        elif isinstance(node, ast.Call):
            name = _dotted(node.func)
            if name:
                calls[name] = calls.get(name, 0) + 1
    return {"kinds": kinds, "defs": defs, "calls": calls}


def _dotted(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = _dotted(node.value)
        return f"{base}.{node.attr}" if base else None
    return None


def api_json():
    """The duck's commands, for the editor's completion list."""
    import inspect

    out = {}
    for name, obj in (("duck", duck_module.duck), ("world", duck_module.world), ("robot", duck_module.robot)):
        items = []
        for attr in dir(obj):
            member = getattr(obj, attr)
            if attr.startswith("_") or not callable(member):
                continue
            items.append({
                "name": attr,
                "signature": str(inspect.signature(member)),
                "doc": inspect.getdoc(member) or "",
            })
        out[name] = items
    return json.dumps(out)


# ── Friendly errors ──────────────────────────────────────────────────────

def _syntax_error(err, source):
    lines = source.splitlines()
    n = err.lineno or 1
    text = (lines[n - 1] if 0 < n <= len(lines) else (err.text or "")).rstrip()
    stripped = text.strip()
    hint = ""
    if isinstance(err, IndentationError):
        hint = ("Python uses spaces at the start of a line to group code. Lines inside a "
                "for, if, while or def must all start with the same number of spaces (usually 4).")
    elif stripped.split(" ")[0] in {"for", "if", "elif", "else", "while", "def"} and not stripped.endswith(":"):
        hint = "Lines starting with for, if, else, while or def must end with a colon ':'."
    elif stripped.count("(") != stripped.count(")"):
        hint = "Check the brackets: every '(' needs a matching ')'."
    elif stripped.count('"') % 2 or stripped.count("'") % 2:
        hint = "A piece of text is missing its closing quote mark."
    message = f"Line {n}: Python could not read this line.\n    {stripped}\n{err.msg}."
    if hint:
        message += f"\nHint: {hint}"
    return {"ok": False, "message": message, "line": n}


def _runtime_error(err, source, filename):
    if isinstance(err, KeyboardInterrupt):
        return {"ok": False, "stopped": True, "message": "Stopped.", "line": None}
    tb = traceback.extract_tb(err.__traceback__)
    frames = [f for f in tb if f.filename == filename]
    n = frames[-1].lineno if frames else None
    lines = source.splitlines()
    where = f"Line {n}: " if n and filename == PROGRAM else ""
    code_line = f"\n    {lines[n - 1].strip()}" if n and 0 < n <= len(lines) and filename == PROGRAM else ""
    # A DuckError already speaks plain English; other errors keep Python's name.
    kind = "" if isinstance(err, duck_module.DuckError) else f"{type(err).__name__}: "
    message = f"{where}{kind}{err}{code_line}"
    hint = _hint(err)
    if hint:
        message += f"\nHint: {hint}"
    return {"ok": False, "message": message, "line": n if filename == PROGRAM else None}


def _hint(err):
    if isinstance(err, duck_module.DuckError):
        return ""
    if isinstance(err, NameError):
        name = getattr(err, "name", None)
        if not name:
            parts = str(err).split("'")
            name = parts[1] if len(parts) > 1 else ""
        for obj_name, obj in (("duck", duck_module.duck), ("world", duck_module.world), ("robot", duck_module.robot)):
            if name and hasattr(obj, name) and not name.startswith("_"):
                return f"Write {obj_name}.{name}(...) - the command belongs to the {obj_name}."
        close = difflib.get_close_matches(name, list(_namespace.keys()), n=1)
        if close:
            return f"Did you mean '{close[0]}'?"
        return "Python does not know this word. Check the spelling, or create the variable first."
    if isinstance(err, AttributeError):
        name = getattr(err, "name", "") or ""
        target = getattr(err, "obj", None)
        for obj_name, obj in (("duck", duck_module.duck), ("world", duck_module.world), ("robot", duck_module.robot)):
            if target is obj:
                options = [m for m in dir(obj) if not m.startswith("_")]
                close = difflib.get_close_matches(name, options, n=3)
                if close:
                    return f"The {obj_name} does not know '{name}'. Did you mean: {', '.join(close)}?"
                return f"The {obj_name} does not know '{name}'. Type help({obj_name}) in the console to see what it can do."
        return ""
    if isinstance(err, TypeError) and ("argument" in str(err) or "positional" in str(err)):
        return "Check what is inside the brackets: how many values, and in which order."
    if isinstance(err, ZeroDivisionError):
        return "You cannot divide by zero."
    return ""
