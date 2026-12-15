// Calm pass, lists slice: the VP tab (long source lists fold, one small Ask link per row), the Bills tab (a pay app line
// shows amount, state and one bar; the claim, reasons and Override open on a tap), Settings Contractors (rates fold per
// contractor), Agent activity (action and who and when; the rest on a tap), and the thread in words, not log codes.
// Each screen: counts at first sight within budget at 390 and 1440 px, every new fold reached by the keyboard and
// showing what it holds, no layout shift.
import { ok, count, text } from '../lib.js';
import { WIDTHS, openScreen, withinBudget, foldOpens, noShift } from './kit.js';

// [controls, text blocks] at first sight. BEFORE: 9dbd012 (production 5.16.0), whole page, measured with
// e2e/k6/calm/measure.js. BUDGET: the most this pass allows; the whole page is counted, so the dashboard's sidebar is in
// both numbers.
const BEFORE = {
  vp: { 390: [33, 23], 1440: [60, 76] },
  bills: { 390: [30, 58], 1440: [57, 106] },
  agent: { 390: [17, 27], 1440: [44, 75] },
  'settings-contractors': { 390: [56, 82], 1440: [83, 130] },
};
const BUDGET = {
  // Wave 2B: the numbers each screen shows now. The unit list beside every list is gone at 1440 (a search box, results
  // on demand), and the lens row (Items, Money, Rework, List) replaced Dashboard, Tower and two of the five tabs.
  // VP (the Rework lens): the controls stay at 35 with the five unit tags on the rework tower (each opens its item).
  // Texts at 390 go from 18 to 21: the headline the VP asked for is one sentence with its two numbers large (three
  // blocks), and nothing else was added (the tower's key is said in the headline, the lens name is the pressed button).
  vp: { 390: [35, 21], 1440: [36, 28] },
  bills: { 390: [22, 25], 1440: [26, 29] },
  agent: { 390: [15, 6], 1440: [20, 10] },
  'settings-contractors': { 390: [58, 55], 1440: [63, 59] },
};

// innerText leaves out what a closed fold hides, so this is the text a person sees.
const drawnText = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height > 1).map((e) => e.innerText).join(' '), sel);

/** VP: the 5 numbers and one sentence per row stay; a long source list folds behind "n sources"; Ask is a text link. */
async function calmVp() {
  for (const w of WIDTHS) {
    const { context, page, errors, counts } = await openScreen('vp', w);
    try {
      withinBudget('vp', w, counts, BUDGET.vp, BEFORE.vp);
      ok((await count(page, '[data-testid="vp-strip"] [data-testid^="vp-num-"]')) === 5, `${w}px vp: the five numbers are on screen`);
      ok((await count(page, '[data-testid="vp-discrepancies"] li .text')) === (await count(page, '[data-testid^="vp-disc-"]')), `${w}px vp: one sentence per out of line row`);
      const asks = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="vp-ask-"]')].map((b) => b.className));
      ok(asks.length >= 3 && asks.every((c) => /hl-link/.test(c) && !/hl-btn/.test(c)), `${w}px vp: one small text link per row to ask the agent, not a button (${asks.join(' | ')})`);
      ok(!/Pay app #1 line 3/.test(await drawnText(page, '[data-testid="vp-disc-held_grew"]')), `${w}px vp: held money's pay app lines are folded at first sight`);
      ok(/^5 sources$/.test((await text(page, '[data-testid="vp-src-held_grew"] > summary')).trim()), `${w}px vp: the fold says how many sources (${await text(page, '[data-testid="vp-src-held_grew"] > summary')})`);
      await foldOpens(page, `${w}px vp sources`, '[data-testid="vp-src-held_grew"] > summary', '[data-testid="vp-src-held_grew"] .src');
      ok(/WO-113 Pay app #1 line 3/.test(await drawnText(page, '[data-testid="vp-src-held_grew"]')), `${w}px vp: the open fold lists the pay app lines`);
      await noShift(page, `${w}px vp`);
      const e = await errors();
      ok(e.length === 0, `${w}px vp: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** Bills: each held line shows its amount, state and bar; a tap on the line opens the claim, reasons and Override. */
async function calmBills() {
  for (const w of WIDTHS) {
    const { context, page, errors, counts } = await openScreen('bills', w);
    try {
      await page.locator('[data-testid="ra-line-1"]').waitFor();
      withinBudget('bills', w, counts, BUDGET.bills, BEFORE.bills);
      const line = await drawnText(page, '[data-testid="ra-line-1"]');
      ok(/\$640/.test(line) && /certifiable/.test(line) && /withheld/.test(line) && (await count(page, '[data-testid="ra-line-1"] .hl-ra-line-bar')) === 1, `${w}px bills: line 1 shows its amount, state and one bar (${line.replace(/\s+/g, ' ').slice(0, 120)})`);
      ok(!/not seen|Override|Accept/.test(line), `${w}px bills: reasons, Override and the claim are folded at first sight`);
      await foldOpens(page, `${w}px bills line 1`, '[data-testid="ra-fold-1"] > summary', '[data-testid="ra-ov-open-1"]');
      const open = await drawnText(page, '[data-testid="ra-line-1"]');
      ok(/not seen/.test(open) && (await count(page, '[data-testid="ra-line-1"] [data-testid^="claim-accept-"]')) === 1, `${w}px bills: the open line shows its reason chips and the claim's Accept`);
      await noShift(page, `${w}px bills`);
      const e = await errors();
      ok(e.length === 0, `${w}px bills: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** Settings, Contractors: one fold per contractor's rates, closed; Edit rates inside. */
async function calmRates() {
  for (const w of WIDTHS) {
    const { context, page, errors, counts } = await openScreen('settings-contractors', w);
    try {
      await page.locator('[data-testid="rates"]').waitFor();
      withinBudget('settings-contractors', w, counts, BUDGET['settings-contractors'], BEFORE['settings-contractors']);
      const folds = await count(page, '[data-testid^="rates-fold-"]');
      ok(folds >= 5 && (await count(page, '[data-testid^="rates-fold-"][open]')) === 0, `${w}px settings: ${folds} contractors' rates, each folded`);
      ok(!/Labor \$/.test(await drawnText(page, '[data-testid="rates"]')), `${w}px settings: no rate lines at first sight`);
      await foldOpens(page, `${w}px settings rates`, '[data-testid="rates-fold-WO-113"] > summary', '[data-testid="rates-fold-WO-113"] .hl-rate-sum');
      ok(/Labor/.test(await drawnText(page, '[data-testid="rates-fold-WO-113"] .hl-rate-sum')) && (await count(page, '[data-testid="rates-edit-WO-113"]')) === 1, `${w}px settings: the open fold shows the rates and Edit rates`);
      await noShift(page, `${w}px settings`);
      const e = await errors();
      ok(e.length === 0, `${w}px settings: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** Agent activity: a row shows the action and who and when; a tap opens what came back, the item, page and checkpoint. */
async function calmActivity() {
  for (const w of WIDTHS) {
    const { context, page, errors, counts } = await openScreen('agent', w);
    try {
      await page.locator('[data-testid="activity-row"]').first().waitFor();
      withinBudget('agent', w, counts, BUDGET.agent, BEFORE.agent);
      const first = await drawnText(page, '[data-testid="activity-row"]:first-of-type');
      ok(/[a-z]+-[a-z]+/.test(first) && /\d{1,2}:\d{2}/.test(first), `${w}px agent: the first row shows the action and who and when (${first.replace(/\s+/g, ' ').slice(0, 100)})`);
      ok((await count(page, '[data-testid="activity-row"] details[open]')) === 0 && (await count(page, '[data-testid="activity-row"] .hl-activity-body')) > 0, `${w}px agent: summaries and tags are folded at first sight`);
      const withCheck = await page.evaluate(() => [...document.querySelectorAll('[data-testid="activity-row"]')].findIndex((r) => r.querySelector('[data-testid="activity-checkpoint"]')));
      const sel = `[data-testid="activity-row"]:nth-of-type(${withCheck + 1})`;
      await foldOpens(page, `${w}px agent row`, `${sel} summary`, `${sel} [data-testid="activity-checkpoint"]`);
      ok(/^Confirmed by/.test(await text(page, `${sel} [data-testid="activity-checkpoint"]`)) && (await count(page, `${sel} .what`)) === 1, `${w}px agent: the open row shows what came back and its checkpoint`);
      await noShift(page, `${w}px agent`);
      const e = await errors();
      ok(e.length === 0, `${w}px agent: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** G14: the decision thread reads as sentences, never a log code ("rca recorded", "stage_witness_pending"). */
async function calmThreadWords() {
  const { context, page, errors } = await openScreen('vp', 1440);
  try {
    await page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-key-HL-19"]').click();
    await page.locator('.hl-drawer [data-testid="thread"] > li').first().waitFor();
    const rows = await page.evaluate(() => [...document.querySelectorAll('.hl-drawer [data-testid="thread"] > li')].map((l) => ({ action: l.dataset.action, words: l.querySelector('.what')?.textContent ?? '' })));
    const codes = rows.filter((r) => /_/.test(r.words) || r.words.trim().toLowerCase() === r.action.replace(/_/g, ' '));
    ok(rows.length > 3 && codes.length === 0, `G14: ${rows.length} thread rows, each a sentence (log codes: ${codes.map((r) => r.words).join(' | ') || 'none'})`);
    const e = await errors();
    ok(e.length === 0, `G14: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

export const groups = { calmVp, calmBills, calmRates, calmActivity, calmThreadWords };
