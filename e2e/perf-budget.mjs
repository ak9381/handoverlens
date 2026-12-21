// The UI build's size budget (design-research BUILD-BRIEF), rebaselined 17 Dec to the shipped c4ee8c7 build:
// entry + PersonaApp + CSS at most 712.5 KB raw together, the Chain chunk at most 124.3 KB. Prints each chunk raw and gzip beside its baseline; exits 1 over a budget.
// node e2e/perf-budget.mjs <dist dir>   (the folder holding index.html and assets/)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = process.argv[2];
if (!dist) {
  console.error('usage: node e2e/perf-budget.mjs <dist dir>');
  process.exit(2);
}
const KB = 1000; // as Vite reports kB
const BASE = { entry: 252.1, PersonaApp: 183.9, CSS: 268.5, Chain: 120.3, three: 892.0 };
// 21 Dec: +8 KB shell for the Contractors lens and the rest strip, +4 KB Chain for the money row (visual pass).
// 21 Dec, merge of lanes A to C: +6 KB more for the three lanes together (about 2 KB gzip).
const BUDGET = { shell: 718.5, Chain: 124.3 };

const assets = join(dist, 'assets');
const files = readdirSync(assets);
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const linked = (re) => files.filter((f) => re.test(f) && html.includes(`assets/${f}`));
const pick = (re) => files.filter((f) => re.test(f));
const sizes = (fs) => fs.reduce((a, f) => { const b = readFileSync(join(assets, f)); return { raw: a.raw + b.length, gz: a.gz + gzipSync(b).length }; }, { raw: 0, gz: 0 });
// three.js is whichever chunk holds the renderer (Vite names it after a module inside it).
const three = pick(/\.js$/).filter((f) => readFileSync(join(assets, f), 'utf8').includes('WebGLRenderer') && !/^(index|PersonaApp|Chain)-/.test(f));
const rows = {
  entry: sizes(linked(/^index-.*\.js$/)),
  PersonaApp: sizes(pick(/^PersonaApp-.*\.js$/)),
  CSS: sizes(linked(/\.css$/)),
  Chain: sizes(pick(/^Chain-.*\.js$/)),
  three: sizes(three),
};
const k = (n) => (n / KB).toFixed(1);
for (const [name, s] of Object.entries(rows)) {
  const d = s.raw / KB - BASE[name];
  console.log(`${name.padEnd(11)} ${k(s.raw).padStart(7)} KB raw  ${k(s.gz).padStart(6)} KB gzip  (baseline ${BASE[name]} KB, ${d >= 0 ? '+' : ''}${d.toFixed(1)})`);
}
const shell = (rows.entry.raw + rows.PersonaApp.raw + rows.CSS.raw) / KB;
const fails = [];
if (!rows.entry.raw || !rows.PersonaApp.raw || !rows.CSS.raw || !rows.Chain.raw) fails.push('a chunk was not found; is this a UI build folder?');
if (shell > BUDGET.shell) fails.push(`entry + PersonaApp + CSS is ${shell.toFixed(1)} KB, over ${BUDGET.shell} KB`);
if (rows.Chain.raw / KB > BUDGET.Chain) fails.push(`Chain is ${k(rows.Chain.raw)} KB, over ${BUDGET.Chain} KB`);
console.log(`entry + PersonaApp + CSS ${shell.toFixed(1)} KB of ${BUDGET.shell} KB`);
console.log(fails.length ? `OVER BUDGET:\n${fails.join('\n')}` : 'within budget');
process.exit(fails.length ? 1 : 0);
