#!/usr/bin/env node
/**
 * LumiGlass button codemod (idempotent).
 *
 * Buttons across the app hard-coded their own colours (bg-blue-600, bg-indigo-600,
 * cyan gradients, rose tints...), so they drifted away from the theme. This rewrites
 * colour utilities INSIDE <Button>/<button> opening tags only, onto theme tokens:
 *   - brand hues (blue, indigo, violet, purple, sky, cyan): solid -> primary,
 *     tints -> primary/10, text -> text-primary, borders -> border-primary/30
 *   - danger hues (rose, red): solid -> destructive, tints -> destructive/10
 *   - opaque dark neutral fills (slate/gray/zinc-800/900, black) -> primary
 *   - gradients (bg-gradient-to-*, from-/via-/to-) -> plain primary
 * Semantic success/warning colours (emerald, green, amber) are left alone.
 *
 * Usage: node scripts/codemods/lumiglass-buttons.mjs [--dry] [files...]
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const dry = process.argv.includes("--dry");
const explicit = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));

const BRAND = String.raw`(?:blue|indigo|violet|purple|sky|cyan)`;
const DANGER = String.raw`(?:rose|red)`;
const NEUTRAL_DARK = String.raw`(?:(?:slate|gray|zinc|neutral)-(?:800|900|950)|black)`;
// Variant prefixes: dark:, hover:, dark:hover:, group-hover:, data-[state=open]:, ...
const PREFIX = String.raw`((?:[a-z-]+(?:-\[[^\]\s]+\])?:)*)`;
const START = String.raw`(?<![\w\-:/\[])`;
const END = String.raw`(?=$|[\s"'${"`"}}])`;
const ALPHA = String.raw`(\/\[?[\d.]+\]?)?`;

const COLOR_RE = new RegExp(String.raw`${START}${PREFIX}(bg|text|border|ring|shadow)-(${BRAND}|${DANGER})-(\d{2,3})${ALPHA}${END}`, "g");
const NEUTRAL_RE = new RegExp(String.raw`${START}${PREFIX}bg-${NEUTRAL_DARK}${ALPHA}${END}`, "g");
const GRADIENT_RE = new RegExp(String.raw`( ?)${START}${PREFIX}(?:bg-gradient-to-[a-z]+|(?:from|via|to)-(?:${BRAND}|${DANGER}|slate|white)(?:-\d{2,3})?(?:\/\d+)?)${END}`, "g");
const DANGER_HUE = new RegExp(`^${DANGER}$`);
const WHITE_TEXT = new RegExp(String.raw`${START}text-white${END}`, "g");

const isInteractive = (prefix) => /(?:^|:)(?:hover|active|focus|focus-visible|group-hover):$/.test(prefix);

function mapClass(prefix, kind, hue, n, alpha) {
  const isDark = prefix.includes("dark:");
  const interactive = isInteractive(prefix);
  const token = DANGER_HUE.test(hue) ? "destructive" : "primary";
  const shade = Number(n);
  switch (kind) {
    case "bg": {
      // Dark-mode tints are written as deep shades with alpha (dark:bg-blue-950/30).
      const tint = shade <= 200 || (isDark && shade >= 800 && Boolean(alpha)) || (alpha && shade <= 600);
      if (prefix.includes("disabled:")) return `${prefix}bg-${token}/50`;
      if (tint) return `${prefix}bg-${token}/${interactive ? "15" : isDark ? "20" : "10"}`;
      return `${prefix}bg-${token}${interactive ? "/90" : ""}`;
    }
    case "text":
      return `${prefix}text-${token}`;
    case "border":
      return `${prefix}border-${token}${shade <= 300 || alpha || isDark ? "/30" : ""}`;
    case "ring":
      return `${prefix}ring-ring`;
    case "shadow":
      return `${prefix}shadow-${token}/20`;
    default:
      return null;
  }
}

function rewriteClassString(classes) {
  let solid = null; // "primary" | "destructive"
  let out = classes;
  if (/bg-gradient-to-/.test(out)) solid = "primary";
  out = out.replace(GRADIENT_RE, (match, space, prefix) =>
    !isInteractive(prefix) && match.includes("bg-gradient") ? `${space}${prefix}bg-primary` : "",
  );
  out = out.replace(COLOR_RE, (match, prefix, kind, hue, n, alpha = "") => {
    if (kind === "bg" && !prefix && Number(n) >= 400 && !alpha) solid = solid ?? (DANGER_HUE.test(hue) ? "destructive" : "primary");
    return mapClass(prefix, kind, hue, n, alpha) ?? match;
  });
  // Opaque dark neutral fills are "primary-looking" buttons only when the base (unprefixed) fill is one;
  // dark:/hover: neutral shades elsewhere are ordinary dark-mode surfaces and stay.
  const neutralSolid = [...out.matchAll(NEUTRAL_RE)].some(([, prefix, alpha]) => !prefix && !alpha);
  if (neutralSolid) {
    solid = solid ?? "primary";
    out = out.replace(NEUTRAL_RE, (match, prefix, alpha) => {
      if (alpha || (prefix && !isInteractive(prefix))) return match;
      return `${prefix}bg-primary${isInteractive(prefix) ? "/90" : ""}`;
    });
  }
  if (solid) {
    const fg = `text-${solid}-foreground`;
    out = out.replace(WHITE_TEXT, fg);
    // Inverted dark-mode fills (dark:bg-white dark:text-slate-900) follow the theme too.
    out = out.replace(new RegExp(String.raw`${START}dark:bg-(?:white|(?:slate|gray|zinc)-(?:50|100|200|700|800|900))${END}`, "g"), `dark:bg-${solid}`);
    out = out.replace(new RegExp(String.raw`${START}dark:hover:bg-(?:white|slate|gray|zinc)(?:-\d{2,3})?(?:\/\d+)?${END}`, "g"), `dark:hover:bg-${solid}/90`);
    out = out.replace(new RegExp(String.raw`${START}dark:text-(?:slate|gray|zinc|neutral)-(?:800|900|950)${END}`, "g"), `dark:${fg}`);
    // A solid fill with text-primary on top would be invisible: unprefixed text colour becomes the foreground.
    out = out.replace(new RegExp(String.raw`${START}text-(?:primary|destructive)${END}`, "g"), fg);
  }
  return out;
}

// Class lists live in "...", '...' and `...` literals; each literal is one state (a cn()/ternary branch).
const STRING_RE = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g;

function rewriteAttributes(attrs) {
  return attrs.replace(STRING_RE, (literal) => {
    const quote = literal[0];
    const body = literal.slice(1, -1);
    if (!/(?:bg|text|border|ring|shadow|from|to|via)-/.test(body)) return literal;
    return `${quote}${rewriteClassString(body)}${quote}`;
  });
}

const TAG_RE = /<(Button|button)\b((?:[^>{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/gs;

export function transform(source) {
  return source.replace(TAG_RE, (whole, name, attrs) => {
    if (!/className=/.test(attrs)) return whole;
    const next = rewriteAttributes(attrs);
    return next === attrs ? whole : `<${name}${next}>`;
  });
}

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (entry === "__tests__" || entry === "node_modules") continue;
      walk(path, acc);
    } else if (path.endsWith(".tsx") && !path.endsWith(".test.tsx") && !/components[\\/]ui[\\/]/.test(path)) {
      acc.push(path);
    }
  }
  return acc;
}

if (process.argv[1]?.endsWith("lumiglass-buttons.mjs")) {
  const files = explicit.length ? explicit : walk("src");
  let changed = 0;
  for (const file of files) {
    const before = readFileSync(file, "utf8");
    const after = transform(before);
    if (after !== before) {
      changed += 1;
      if (!dry) writeFileSync(file, after);
      console.log(`${dry ? "would update" : "updated"} ${file}`);
    }
  }
  console.log(`${changed} file(s) ${dry ? "would change" : "changed"}`);
}
