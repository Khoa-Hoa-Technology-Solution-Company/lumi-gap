#!/usr/bin/env python3
"""LumiGlass CSS button codemod (idempotent).

Feature stylesheets (projects, manuscripts, reviews...) styled their own buttons with
hard-coded blue/indigo/violet hex colours and gradients, so they looked different from
the shadcn <Button>. This rewrites colour declarations inside rules whose selector is a
button-like control (button, btn, action, submit, cta, toggle, tab, chip, pill, link-button)
onto the theme tokens:

  brand hex / gradient background -> hsl(var(--primary))      (hover: / 0.9)
  pale brand tint background       -> hsl(var(--primary) / 0.1)
  brand text / border               -> hsl(var(--primary))
  white text on a primary fill      -> hsl(var(--primary-foreground))
  rgba(brand, a)                    -> hsl(var(--primary) / a)

Decorative selectors (icon, progress, fill, bar, badge, dot, avatar, illustration) are skipped.

Usage: python scripts/codemods/lumiglass-css-buttons.py [--dry] [files...]
"""
import os
import re
import sys

DRY = "--dry" in sys.argv
FILES = [a for a in sys.argv[1:] if not a.startswith("--")]

SOLID = {
    "#2563eb", "#1d4ed8", "#1e40af", "#1e3a8a", "#3b82f6", "#4f46e5", "#4338ca", "#3730a3", "#6366f1",
    "#7c3aed", "#6d28d9", "#8b5cf6", "#9333ea", "#0284c7", "#0ea5e9", "#0891b2", "#06b6d4", "#0369a1",
}
LIGHT_TEXT = {"#60a5fa", "#93c5fd", "#818cf8", "#a5b4fc", "#a78bfa", "#c4b5fd", "#38bdf8", "#7dd3fc", "#67e8f9"}
TINT = {
    "#eff6ff", "#dbeafe", "#bfdbfe", "#eef2ff", "#e0e7ff", "#c7d2fe", "#f5f3ff", "#ede9fe", "#ecfeff",
    "#e0f2fe", "#f0f9ff", "#f8faff",
}
BRAND_RGB = {"37, 99, 235", "29, 78, 216", "59, 130, 246", "79, 70, 229", "99, 102, 241", "67, 56, 202",
             "124, 58, 237", "139, 92, 246", "14, 165, 233", "8, 145, 178", "6, 182, 212", "96, 165, 250",
             "147, 197, 253", "129, 140, 248"}

BUTTONISH = re.compile(r"(button|btn|action|submit|cta|toggle|\btab\b|-tab|chip|pill|segment)", re.I)
DECORATIVE = re.compile(r"(icon|progress|fill|-bar\b|badge|dot\b|avatar|illustration|logo|ring\b|meter|spinner)", re.I)
HEX = r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b"
RULE = re.compile(r"([^{}]+)\{([^{}]*)\}")
DECL = re.compile(r"(^|;)(\s*)([a-z-]+)(\s*:\s*)([^;]+)", re.S)


def has_brand(value):
    low = value.lower()
    return any(h in low for h in SOLID | LIGHT_TEXT | TINT) or any(f"rgba({c}" in low.replace("rgb(", "rgba(") for c in BRAND_RGB)


def rgba_to_token(value):
    def repl(m):
        rgb = ", ".join(p.strip() for p in m.group(2).split(","))
        if rgb not in BRAND_RGB:
            return m.group(0)
        alpha = (m.group(3) or "1").strip()
        return f"hsl(var(--primary) / {alpha})"
    return re.sub(r"rgba?\((\s*)((?:\d+\s*,\s*){2}\d+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)", repl, value)


def rewrite_body(selector, body):
    hover = re.search(r":(hover|active|focus-visible)", selector) is not None
    dark = ".dark" in selector
    state = {"filled": False}

    def decl(m):
        lead, ws, prop, sep, value = m.groups()
        important = " !important" if "!important" in value else ""
        bare = value.replace("!important", "").strip()
        low = bare.lower()
        new = None
        if prop in ("background", "background-color", "background-image"):
            if "gradient" in low and any(h in low for h in SOLID):
                new = "hsl(var(--primary) / 0.9)" if hover else "hsl(var(--primary))"
                state["filled"] = True
            elif low in SOLID or (dark and low in LIGHT_TEXT):
                new = "hsl(var(--primary) / 0.9)" if hover else "hsl(var(--primary))"
                state["filled"] = True
            elif low in TINT:
                new = f"hsl(var(--primary) / {'0.15' if hover else '0.1'})"
            elif any(f"({c}" in low.replace("rgb(", "(").replace("rgba(", "(") for c in BRAND_RGB):
                new = rgba_to_token(bare)
            if new and prop == "background-image" and not new.startswith("linear"):
                prop_out = "background"
                return f"{lead}{ws}{prop_out}{sep}{new}{important}"
        elif prop in ("color", "border-color", "outline-color", "fill", "stroke", "text-decoration-color"):
            if low in SOLID or low in LIGHT_TEXT:
                new = "hsl(var(--primary))"
            elif "rgb" in low:
                new = rgba_to_token(bare) if has_brand(bare) else None
        elif prop in ("border", "border-top", "border-bottom", "border-left", "border-right", "outline", "box-shadow"):
            if has_brand(bare):
                new = rgba_to_token(bare)
                new = re.sub(HEX, lambda h: "hsl(var(--primary))" if h.group(0).lower() in SOLID | LIGHT_TEXT else ("hsl(var(--primary) / 0.3)" if h.group(0).lower() in TINT else h.group(0)), new)
        if new is None or new == bare:
            return m.group(0)
        return f"{lead}{ws}{prop}{sep}{new}{important}"

    out = DECL.sub(decl, body)
    if state["filled"]:
        # Text on a primary fill uses the paired foreground token.
        out = re.sub(r"(^|;)(\s*)color(\s*:\s*)(#fff(?:fff)?|white|#f8fafc|hsl\(var\(--primary\)\))(\s*!important)?",
                     lambda m: f"{m.group(1)}{m.group(2)}color{m.group(3)}hsl(var(--primary-foreground)){m.group(5) or ''}", out, flags=re.I)
    return out


def transform(css):
    def rule(m):
        selector, body = m.group(1), m.group(2)
        sel = selector.strip()
        if sel.startswith("@") or not BUTTONISH.search(sel) or DECORATIVE.search(sel.split(",")[-1]):
            return m.group(0)
        if not has_brand(body) and not re.search(r"gradient", body):
            return m.group(0)
        new_body = rewrite_body(sel, body)
        return m.group(0) if new_body == body else f"{selector}{{{new_body}}}"
    return RULE.sub(rule, css)


def walk():
    for root, _, names in os.walk("src"):
        for name in names:
            if name.endswith(".css") and name != "globals.css":
                yield os.path.join(root, name)


changed = 0
for path in FILES or list(walk()):
    with open(path, encoding="utf-8") as fh:
        before = fh.read()
    after = transform(before)
    if after != before:
        changed += 1
        if not DRY:
            with open(path, "w", encoding="utf-8", newline="") as fh:
                fh.write(after)
        print(("would update " if DRY else "updated ") + path)
print(f"{changed} file(s) {'would change' if DRY else 'changed'}")
