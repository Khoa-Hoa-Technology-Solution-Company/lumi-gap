#!/usr/bin/env node
/**
 * LumiGlass CSS codemod for feature/page stylesheets (phase 6).
 *
 *  - Softer container corners: 8px → 12px, 10px → 14px, 12px → 18px,
 *    14px → 20px, 16px → 22px. Radii of 7px and below (chips, badges, inline
 *    code) and pills are left alone.
 *  - Raw white / slate-900 surfaces → the glass content token.
 *
 * Usage: node scripts/codemods/lumiglass-css.mjs [--write] [dir...]
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const write = process.argv.includes("--write");
const roots = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const dirs = roots.length ? roots : ["src/features", "src/pages"];

const RADIUS = { 8: 12, 10: 14, 12: 18, 14: 20, 16: 22 };

function rewrite(css) {
  let count = 0;
  let next = css.replace(/border-radius:(\s*)(\d+)px(\s*[;}!])/g, (match, space, px, end) => {
    const to = RADIUS[Number(px)];
    if (!to) return match;
    count += 1;
    return `border-radius:${space}${to}px${end}`;
  });
  next = next.replace(/(background(?:-color)?:\s*)(#fff(?:fff)?|white|#0f172a)(\s*[;}!])/gi, (match, prop, _colour, end) => {
    count += 1;
    return `${prop}hsl(var(--content-bg))${end}`;
  });
  return { next, count };
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (full.endsWith(".css")) yield full;
  }
}

let total = 0;
let files = 0;
for (const dir of dirs) {
  for (const file of walk(dir)) {
    const { next, count } = rewrite(readFileSync(file, "utf8"));
    if (!count) continue;
    files += 1;
    total += count;
    if (write) writeFileSync(file, next);
    else console.log(`${String(count).padStart(4)}  ${path.relative(process.cwd(), file)}`);
  }
}
console.log(`${write ? "Rewrote" : "Would rewrite"} ${total} declarations in ${files} files.`);
