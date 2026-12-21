// Copy rules on the words a person sees (design-research BUILD-BRIEF): no en or em dash, no middle dot, never "real"
// as an intensifier, no sentence of exactly two words ending in a period, and no India site terms. Only the rendered
// text of the page is read (innerText, without screen reader only text), so "snag" and "flat" in code, class names and testids do not count.
// A button's own words may not start or end with an arrow glyph. Text next to a canvas (a model's label) is often not
// on screen when the page opens, so --src also reads the UI's source for a middle dot or a button arrow.
//   node e2e/copy-lint.mjs <url> [<url> ...]     exits 1 when any page breaks a rule
//   node e2e/copy-lint.mjs --src <dir>           exits 1 when a .ts, .tsx or .css file under <dir> holds either glyph
//   node e2e/copy-lint.mjs --self-test           checks the rules on fixed strings
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const RULES = [
  ['en or em dash', /[\u2013\u2014]/],
  ['middle dot', /\u00B7/],
  // shortcut: any "real" outside "real estate" counts; widen the exception when a legitimate use turns up.
  ['"real" as an intensifier', /\breal\b(?! estate)/i],
  // The owner's list (21 Dec): demo things are called demo or example, never sample.
  ['the word sample', /\bsamples?\b/i],
  // Owner, 21 Dec: no demo, no fictional, no AI generated; the property's own name only (Skyline, never DemoDev).
  ['the word demo', /\bdemo(s|dev)?\b/i],
  ['fictional or illustration', /fictional|illustrat/i],
  ['AI generated', /\bAI[- ]generated\b|\bAI data\b/i],
  ['India site term', /\b(snag lists?|flats?|lakhs?|crores?|RERA)\b/i],
];
const ARROW = '\u2039\u203A\u00AB\u00BB\u2192\u2190';
const BUTTON_ARROW = new RegExp(`^\\s*[${ARROW}]|[${ARROW}]\\s*$`);
/** The rule a button's own words break: an arrow glyph at its start or end. */
export const lintButton = (label) => (BUTTON_ARROW.test(label) ? [`arrow on a button: "${label.trim().slice(0, 60)}"`] : []);
/** Source lines with a middle dot, or a JSX text node that starts or ends with an arrow glyph. */
export function lintSource(src) {
  return src.split('\n').flatMap((l, i) =>
    /\u00B7|\\u00[Bb]7|\\00[Bb]7/.test(l) ? [`middle dot in source, line ${i + 1}`] : new RegExp(`>\\s*[${ARROW}]|[${ARROW}]\\s*<`).test(l) ? [`arrow glyph in button text, line ${i + 1}`] : []);
}
const SENTENCE_END = /(?<=[.!?])\s+/;

/** The rule broken by each line of visible text, with the line. */
export function lint(text) {
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    for (const [name, re] of RULES) if (re.test(line)) out.push(`${name}: "${line.slice(0, 120)}"`);
    for (const s of line.split(SENTENCE_END)) {
      const words = s.trim().split(/\s+/);
      if (words.length === 2 && /[A-Za-z]/.test(s) && /\.$/.test(s) && !/\.\.\.$/.test(s)) out.push(`two word sentence: "${s.trim()}" in "${line.slice(0, 120)}"`);
    }
  }
  return out;
}

if (process.argv[2] === '--self-test') {
  assert.deepEqual(lint('Proven and signed, so nothing is left to do.'), []);
  assert.equal(lint('Payment due \u2014 now').length, 1);
  assert.equal(lint('A \u00B7 B').length, 1);
  assert.equal(lint('This is real proof.').length, 1);
  assert.deepEqual(lint('A real estate firm owns it.'), []);
  assert.equal(lint('All done. The crew left at noon.').length, 1);
  assert.deepEqual(lint('Try again'), []);
  assert.equal(lint('Open the flat plan').length, 1);
  assert.equal(lint('Snag list for RERA').length, 1);
  assert.deepEqual(lint('Unit 1204 has 3 open punch items.'), []);
  assert.equal(lint('Download a sample file').length, 1);
  assert.equal(lint('Try the demo').length, 1);
  assert.equal(lint('DemoDev Skyline').length, 1);
  assert.equal(lint('These fixers are fictional, for now').length, 1);
  assert.equal(lint('Plan (illustration)').length, 1);
  assert.equal(lint('An AI-generated photo of the wall').length, 1);
  assert.deepEqual(lint('Acting as Site engineer'), []);
  assert.equal(lintButton('\u2039 Queue').length, 1);
  assert.equal(lintButton('Next \u2192').length, 1);
  assert.deepEqual(lintButton('Back to queue'), []);
  assert.equal(lintSource('<button>\u2039 Queue</button>').length, 1);
  assert.equal(lintSource("{[room, size].join(' \u00B7 ')}").length, 1);
  assert.deepEqual(lintSource("{[room, size].join(', ')}"), []);
  assert.equal(lintSource("span + span::before { content: '\\00B7'; }").length, 1);
  console.log('copy-lint self-test passed');
  process.exit(0);
}

if (process.argv[2] === '--src') {
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.(tsx?|css)$/.test(f) ? [join(d, f)] : []));
  const found = walk(process.argv[3] ?? 'static/building/src').flatMap((f) => lintSource(readFileSync(f, 'utf8')).map((m) => `${f}: ${m}`));
  console.log(found.length ? found.join('\n') : 'no glyph problems in source');
  process.exit(found.length ? 1 : 0);
}

const urls = process.argv.slice(2);
if (!urls.length) {
  console.error('usage: node e2e/copy-lint.mjs <url> [<url> ...]');
  process.exit(2);
}
const require = createRequire(process.cwd() + '/');
const { chromium } = require('@playwright/test');
const browser = await chromium.launch();
let bad = 0;
for (const url of urls) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  await page.waitForTimeout(4000);
  // Screen reader only text (.hl-sr, data-sr) is not on the screen: it is hidden before the read.
  const text = await page.evaluate(() => {
    for (const e of document.querySelectorAll('.hl-sr, [data-sr]')) e.style.display = 'none';
    return { body: document.body.innerText, buttons: [...document.querySelectorAll('button, [role="button"]')].map((b) => b.innerText).filter(Boolean) };
  });
  const found = [...new Set([...lint(text.body), ...text.buttons.flatMap(lintButton)])];
  bad += found.length;
  console.log(`${found.length ? 'FAIL' : 'pass'} ${url}${found.map((f) => `\n  ${f}`).join('')}`);
  await page.close();
}
await browser.close();
console.log(bad ? `${bad} copy problems` : 'no copy problems');
process.exit(bad ? 1 : 0);
