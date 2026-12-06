// node r17_merge.cjs <out.json> <coverage-final.json>...  -> merged totals + per-module summary
const fs = require('fs'), path = require('path');
const lib = require('istanbul-lib-coverage');
const [out, ...ins] = process.argv.slice(2);
const map = lib.createCoverageMap({});
for (const f of ins) if (fs.existsSync(f)) map.merge(JSON.parse(fs.readFileSync(f, 'utf8'))); else console.error('missing', f);
const pct = s => `${s.pct}% (${s.covered}/${s.total})`;
const t = map.getCoverageSummary();
console.log('TOTAL lines', pct(t.lines), '| branches', pct(t.branches), '| functions', pct(t.functions), '| statements', pct(t.statements));
const mods = {};
for (const f of map.files()) {
  const m = f.split(String.fromCharCode(92)).join('/').match(/src\/modules\/([^/]+)\//);
  const k = m ? m[1] : '(other)';
  mods[k] ??= lib.createCoverageSummary();
  mods[k].merge(map.fileCoverageFor(f).toSummary());
}
const rows = Object.entries(mods).map(([k, s]) => ({ module: k, lines: s.lines.pct, branches: s.branches.pct, brTotal: s.branches.total, functions: s.functions.pct }));
fs.writeFileSync(out, JSON.stringify({ total: t.toJSON(), modules: rows }, null, 1));
for (const r of rows.sort((a, b) => a.module.localeCompare(b.module))) console.log(r.module.padEnd(24), 'L', String(r.lines).padStart(6), 'B', String(r.branches).padStart(6), `(${r.brTotal})`, 'F', String(r.functions).padStart(6));
