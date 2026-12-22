// Calm pass, lists slice: the VP tab (long source lists fold, one small Ask link per row), the Bills tab (a pay app line
// shows amount, state and one bar; the claim, reasons and Override open on a tap), Settings Contractors (rates fold per
// contractor), Agent activity (one line in plain words per call: item, what it did, outcome, seconds, cost; the rest on a tap), and the thread in words, not log codes.
// Each screen: counts at first sight within budget at 390 and 1440 px, every new fold reached by the keyboard and
// showing what it holds, no layout shift.
import { ok, count, text, call, until } from '../lib.js';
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
  // 18 Dec, slice 3: the pay app lines are a drawer over the Money lens and are counted inside it (calm/measure.js
  // root); the lens under it is not on show. Same first sight at both widths.
  bills: { 390: [18, 33], 1440: [18, 33] },
  // 16 Dec: +1 control, the sixth row (the seeded phone capture's photo read is listed with the agent's calls).
  agent: { 390: [16, 6], 1440: [21, 10] },
  // 22 Dec: +16 and +11 controls, every work order now has a schedule of values (WO-113's editor shows its four lines)
  // and the defect allowance setting sits after the pay apps.
  'settings-contractors': { 390: [74, 55], 1440: [74, 59] },
};

// innerText leaves out what a closed fold hides, so this is the text a person sees.
const drawnText = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height > 1).map((e) => e.innerText).join(' '), sel);

/** VP: the 5 numbers and one sentence per row stay; a long source list folds behind "n sources"; Ask is a text link. */
async function calmVp() {
  for (const w of WIDTHS) {
    const { context, page, errors, counts } = await openScreen('vp', w);
    try {
      withinBudget('vp', w, counts, BUDGET.vp, BEFORE.vp);
      // 16 Dec (beats the Buildots and Procore dashboards): the lens is one sentence and the tower with the rework
      // dollars. The stat cells, the rules list and the contractor table wait behind Rework list.
      await page.locator('[data-testid="vp-tower"]').waitFor({ timeout: 15000 });
      ok((await count(page, '[data-testid="vp-strip"], [data-testid="vp-discrepancies"], [data-testid^="vp-row-"], [data-testid="vp-write-report"]')) === 0, `${w}px vp: no stat cells, rules list or table on the lens`);
      // The 3D tower draws its dollar tags a moment after its frame.
      await until(page, () => /\$8,000/.test(document.querySelector('[data-testid="vp-tower"]')?.textContent ?? ''), null, 15000);
      const lens = await page.evaluate(() => {
        const r = (s) => document.querySelector(s)?.getBoundingClientRect();
        const [h, t, l] = [r('[data-testid="vp-headline"]'), r('[data-testid="vp-tower"]'), r('[data-testid="vp-list"]')];
        const scroller = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight);
        // The sheet (slice 1): the tower on the stage, the sentence and Rework list in the title block beside it (wide) or under it (narrow).
        // On a phone the stage keeps the other lenses' height (round 4): the sentence is on the first screen, Rework list after See all.
        return { order: !!h && !!t && !!l && h.bottom <= l.top + 1 && (t.right <= h.left + 1 || t.bottom <= h.top + 1), bottom: Math.round((innerWidth < 1100 ? h : l)?.bottom ?? 9999), vh: innerHeight, extra: Math.max(0, document.scrollingElement.scrollHeight - innerHeight, ...scroller), money: /\$8,000/.test(document.querySelector('[data-testid="vp-tower"]')?.textContent ?? '') };
      });
      ok(lens.order && lens.money, `${w}px vp: the tower with the rework dollars, the sentence beside or under it, then Rework list`);
      ok(lens.bottom <= lens.vh && (w < 1100 || lens.extra <= lens.vh * 0.1), `${w}px vp: ${w < 1100 ? 'the sentence is on the first screen' : 'the lens fits about one screen'} (ends at ${lens.bottom} of ${lens.vh} px, ${lens.extra} px to scroll)`);
      ok((await page.getByTestId('vp-list').getAttribute('aria-pressed')) === 'false', `${w}px vp: Rework list is a toggle, off at first`);
      await page.getByTestId('vp-list').click();
      await page.getByTestId('vp-strip').waitFor();
      ok(/[?&]list\b/.test(await page.evaluate(() => location.search)), `${w}px vp: the open list is kept in the address`);
      ok((await count(page, '[data-testid="vp-strip"] [data-testid^="vp-num-"]:not([data-testid="vp-num-retainage"])')) === 5, `${w}px vp: the five numbers are on screen`);
      // 17 Dec: the demo's retainage (VoltLine's certified Pay app #1) sits beside them, read only.
      const kept = (await text(page, '[data-testid="vp-num-retainage"]')).replace(/\s+/g, ' ').trim();
      ok(kept === '$130 retainage, $78 can be released', `${w}px vp: retainage held and what can be released (${kept})`);
      ok((await count(page, '[data-testid="vp-discrepancies"] li .text')) === (await count(page, '[data-testid^="vp-disc-"]')), `${w}px vp: one sentence per out of line row`);
      const asks = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="vp-ask-"]')].map((b) => b.className));
      ok(asks.length >= 3 && asks.every((c) => /hl-link/.test(c) && !/hl-btn/.test(c)), `${w}px vp: one small text link per row to ask the agent, not a button (${asks.join(' | ')})`);
      ok(!/Pay app #1 line 3/.test(await drawnText(page, '[data-testid="vp-disc-held_grew"]')), `${w}px vp: held money's pay app lines are folded at first sight`);
      ok(/^6 sources$/.test((await text(page, '[data-testid="vp-src-held_grew"] > summary')).trim()), `${w}px vp: the fold says how many sources (${await text(page, '[data-testid="vp-src-held_grew"] > summary')})`);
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
      ok(/\$1,440/.test(line) && /ready to certify/.test(line) && /held/.test(line) && (await count(page, '[data-testid="ra-line-1"] [data-testid="ra-linebar-1"]')) === 1, `${w}px bills: line 1 shows its amount, state and one bar (${line.replace(/\s+/g, ' ').slice(0, 120)})`);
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
      await foldOpens(page, `${w}px settings rates`, '[data-testid="rates-fold-WO-113"] > summary', '[data-testid="rates-fold-WO-113"] [data-testid="rate-sum"]');
      ok(/Labor/.test(await drawnText(page, '[data-testid="rates-fold-WO-113"] [data-testid="rate-sum"]')) && (await count(page, '[data-testid="rates-edit-WO-113"]')) === 1, `${w}px settings: the open fold shows the rates and Edit rates`);
      await noShift(page, `${w}px settings`);
      const e = await errors();
      ok(e.length === 0, `${w}px settings: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/**
 * Agent activity (16 Dec, beats PunchWalk's "How this walk was processed"): each row is one line in plain words, the
 * item, what the agent did, what came of it, the seconds and the cost (Workers AI neurons, or "no cost" when rules
 * answered); newest first; no action names, no JSON. A tap opens who asked, the item, the page and the checkpoint.
 */
async function calmActivity() {
  for (const w of WIDTHS) {
    const { context, page, errors, counts } = await openScreen('agent', w);
    try {
      await page.locator('[data-testid="activity-row"]').first().waitFor();
      withinBudget('agent', w, counts, BUDGET.agent, BEFORE.agent);
      const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="activity-row"]')].map((r) => {
        const sum = r.querySelector('summary');
        const tops = [...sum.children].map((c) => Math.round(c.getBoundingClientRect().top));
        return { key: sum.querySelector('.key').textContent, did: sum.querySelector('.did').textContent, out: sum.querySelector('[data-testid="activity-outcome"]').textContent, cost: sum.querySelector('[data-testid="activity-cost"]').textContent, words: sum.innerText.replace(/\s+/g, ' ').trim(), h: Math.round(sum.getBoundingClientRect().height), oneLine: Math.max(...tops) - Math.min(...tops) < 12, at: r.querySelector('.who')?.textContent ?? '' };
      }));
      const said = rows.map((r) => r.words).join(' ; ');
      ok(rows.length >= 6 && rows.every((r) => /^(HL-\d+|Site)$/.test(r.key) && /^[A-Z][a-z' ]+\.$/.test(r.did) && r.out.trim().length > 8), `${w}px agent: every row says the item, what the agent did and what came of it (${said.slice(0, 260)})`);
      ok(rows.every((r) => /^(\d+ times (today|since [A-Z][a-z]{2} \d+), )?(under 0\.1|\d+\.\d) s( \(sample\))?, (no cost|about \d+ neurons)$/.test(r.cost)), `${w}px agent: every row ends with its seconds and its cost, "no cost" for rules (${rows.map((r) => r.cost).join(' ; ')})`);
      ok(rows.every((r) => !/[-_{}\[\]"]|undefined|null/.test(`${r.did} ${r.cost}`)), `${w}px agent: no action names and no JSON in a row (${rows.map((r) => r.did).join(' ; ')})`);
      ok(rows.some((r) => r.key === 'HL-21' && r.did === 'Read the photo.' && /stain|grout/.test(r.out)) && rows.some((r) => r.did === 'Proposed a fix plan.' && /^Refused: /.test(r.out)), `${w}px agent: a photo read says what the reader saw, and a refusal says why`);
      ok(w < 1000 ? rows.every((r) => r.h <= 96) : rows.every((r) => r.oneLine && r.h <= 44), `${w}px agent: ${w < 1000 ? 'a row is at most three short lines on a phone' : 'each row is one line'} (${rows.map((r) => r.h).join(', ')} px)`);
      const api = await call(page, 'agentActivity');
      // Compete review B 17 Dec (beats PunchWalk's per-call cost and accuracy): one top line with the period's totals and
      // how often QA kept the photo reader's trade, counted by the service.
      const total = (await text(page, '[data-testid="activity-total"]')).trim();
      const t = api.ok ? api.data.totals : null;
      ok(!!t && t.calls === api.data.rows.reduce((n, r) => n + (r.times ?? 1), 0) && new RegExp(`^${t.calls} calls since [A-Z][a-z]{2} \\d{1,2}, \\d+\\.\\d s in all, (no cost|about \\d+ neurons)( \\((all written when Skyline was set up|\\d+ of them written when Skyline was set up)\\))?\\.( The site engineer kept the suggested trade \\d+ of \\d+\\.)?$`).test(total) && /The site engineer kept the suggested trade 1 of 1\./.test(total), `${w}px agent: the top line has the calls, seconds and cost for the period and the site engineer's kept trades (${total})`);
      const ats = api.ok ? api.data.rows.map((r) => r.at) : [];
      ok(api.ok && ats.every((t, i) => !i || t <= ats[i - 1]) && api.data.rows.map((r) => r.issueKey ?? 'Site').join() === rows.map((r) => r.key).join(), `${w}px agent: newest first, in the service's own order (${rows.map((r) => r.key).join(', ')})`);
      ok((await count(page, '[data-testid="activity-row"] details[open]')) === 0 && (await count(page, '[data-testid="activity-row"] .hl-activity-body')) > 0, `${w}px agent: summaries and tags are folded at first sight`);
      const withCheck = await page.evaluate(() => [...document.querySelectorAll('[data-testid="activity-row"]')].findIndex((r) => r.querySelector('[data-testid="activity-checkpoint"]')));
      const sel = `[data-testid="activity-row"]:nth-of-type(${withCheck + 1})`;
      await foldOpens(page, `${w}px agent row`, `${sel} summary`, `${sel} [data-testid="activity-checkpoint"]`);
      ok(/^Confirmed by/.test(await text(page, `${sel} [data-testid="activity-checkpoint"]`)) && /^.+, [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}/.test(await text(page, `${sel} .hl-activity-body .who`)), `${w}px agent: the open row shows who asked and when, and its checkpoint`);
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
    await page.getByTestId('vp-list').click();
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
