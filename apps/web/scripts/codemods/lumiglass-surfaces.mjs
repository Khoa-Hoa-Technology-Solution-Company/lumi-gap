#!/usr/bin/env node
/**
 * LumiGlass codemod (docs/design/liquid-glass-plan.md, phases 5–6).
 *
 * Rewrites hard-coded Tailwind surface colours in .tsx class strings so cards
 * and page canvases follow the glass tokens:
 *
 *  - Card-like strings (a `rounded-*` class + a `border` class + `bg-white` or
 *    `bg-card`): background → `--content-bg`, slate/zinc borders → glass
 *    border, hard-coded dark backgrounds dropped (the token already adapts),
 *    and `shadow-glass` added to larger cards that have no shadow.
 *  - Form controls (strings with `focus:` / `focus-visible:` / `placeholder:`)
 *    keep a visible `border-input` and a translucent field background
 *    instead, because a glass border disappears inside a white card.
 *  - Page canvases (`min-h-*` + `bg-slate-50`/`bg-gray-50`): background
 *    removed so the ambient wallpaper shows through.
 *
 * Usage: node scripts/codemods/lumiglass-surfaces.mjs [--write] [dir]
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const write = process.argv.includes("--write");
const root = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "src";

const CONTENT_BG = "bg-[hsl(var(--content-bg))]";
const GLASS_BORDER = "border-[hsl(var(--glass-border))]";

const isRounded = (t) => /^rounded(-(sm|md|lg|xl|2xl|3xl|pill))?$/.test(t);
const isBorder = (t) => /^border(-[0-9])?$/.test(t);
const isLightSurface = (t) => t === "bg-white" || t === "bg-card";
const isDarkSurface = (t) => /^dark:bg-(slate|zinc|gray|neutral)-(800|900|950)(\/\d+)?$/.test(t)
  || /^dark:bg-\[#[0-9a-fA-F]{3,8}\]$/.test(t) || t === "dark:bg-card" || t === "dark:bg-background";
const isLightBorder = (t) => /^border-(slate|gray|zinc)-(100|200|300)(\/\d+)?$/.test(t) || t === "border-border";
const isDarkBorder = (t) => /^dark:border-(slate|zinc|gray|neutral)-(700|800|900)(\/\d+)?$/.test(t) || /^dark:border-\[#[0-9a-fA-F]{3,8}\]$/.test(t);
const isShadow = (t) => /^shadow(-|$)/.test(t);
const isLargeRadius = (t) => /^rounded-(xl|2xl|3xl)$/.test(t);
const isCanvasBg = (t) => /^bg-(slate|gray)-50(\/\d+)?$/.test(t);
const isMinHeight = (t) => /^min-h-(screen|dvh|\[)/.test(t);

const isControl = (tokens) => tokens.some((t) => /^(focus|focus-visible|placeholder):/.test(t));
const FIELD_BG = "bg-background/60";

function rewriteClassList(value) {
  const tokens = value.split(/\s+/).filter(Boolean);
  if (tokens.length < 3) return value;
  let out = tokens;
  let changed = false;

  if (isControl(tokens) && tokens.some(isBorder) && tokens.some((t) => isLightSurface(t) || t === CONTENT_BG)) {
    out = [];
    for (const token of tokens) {
      if (isLightSurface(token) || token === CONTENT_BG) { if (!out.includes(FIELD_BG)) out.push(FIELD_BG); continue; }
      if (isDarkSurface(token)) continue;
      if (isLightBorder(token) || token === GLASS_BORDER) { if (!out.includes("border-input")) out.push("border-input"); continue; }
      if (isDarkBorder(token) || token === "dark:border-white/10") continue;
      out.push(token);
    }
    changed = out.join(" ") !== tokens.join(" ");
  } else if (tokens.some(isRounded) && tokens.some(isBorder) && tokens.some(isLightSurface)) {
    const hadShadow = tokens.some(isShadow);
    const large = tokens.some(isLargeRadius);
    out = [];
    for (const token of tokens) {
      if (isLightSurface(token)) { if (!out.includes(CONTENT_BG)) out.push(CONTENT_BG); continue; }
      if (isDarkSurface(token)) continue;
      if (isLightBorder(token)) { if (!out.includes(GLASS_BORDER)) out.push(GLASS_BORDER); continue; }
      if (isDarkBorder(token)) { if (!out.includes("dark:border-white/10")) out.push("dark:border-white/10"); continue; }
      out.push(token);
    }
    if (!hadShadow && large) out.push("shadow-glass");
    changed = true;
  } else if (tokens.some(isMinHeight) && tokens.some(isCanvasBg)) {
    out = tokens.filter((t) => !isCanvasBg(t) && !/^dark:bg-(slate|zinc|gray|neutral)-(900|950)(\/\d+)?$/.test(t) && !/^dark:bg-\[#[0-9a-fA-F]{3,8}\]$/.test(t));
    changed = true;
  }
  if (!changed || out.join(" ") === tokens.join(" ")) return value;
  const leading = value.match(/^\s*/)[0];
  const trailing = value.match(/\s*$/)[0];
  return leading + out.join(" ") + trailing;
}

// Only string literals that look like class lists (contain at least one Tailwind-ish token).
const STRING = /"([^"\n]*)"|`([^`$\n]*)`/g;
function rewriteSource(source) {
  let count = 0;
  const next = source.replace(STRING, (match, dq, bt) => {
    const value = dq ?? bt;
    if (!/(^|\s)(rounded|bg-|min-h-|border)/.test(value)) return match;
    const rewritten = rewriteClassList(value);
    if (rewritten === value) return match;
    count += 1;
    return dq !== undefined ? `"${rewritten}"` : `\`${rewritten}\``;
  });
  return { next, count };
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "__tests__") continue;
      yield* walk(full);
    } else if (full.endsWith(".tsx") && !full.endsWith(".test.tsx")) {
      yield full;
    }
  }
}

let files = 0;
let strings = 0;
for (const file of walk(root)) {
  const source = readFileSync(file, "utf8");
  const { next, count } = rewriteSource(source);
  if (!count) continue;
  files += 1;
  strings += count;
  if (write) writeFileSync(file, next);
  else console.log(`${String(count).padStart(4)}  ${path.relative(process.cwd(), file)}`);
}
console.log(`${write ? "Rewrote" : "Would rewrite"} ${strings} class strings in ${files} files.`);
