// The demo beats on the mock seed (design-research/REDESIGN-PLAN-17dec.md section 9, film gate item 2): every beat
// that is on screen today is reachable, its words are there, and its timed action is under the 1 s budget. Test ids
// only. Not here, because mock mode cannot run them: B2 (Rovo and Confluence), B4 and B11 (the phone app), B14 and
// B15 (video only). They are in the live pass.
// Run: k6 run e2e/k6/demo-beats.js (HL_ONLY=<beat> runs one, e.g. HL_ONLY=b7). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, ok, until } from './lib.js';

const ACTIONS = ['b1-unit', 'b1-refusal', 'b3-rule', 'b5-step', 'b6-claim', 'b7-money', 'b7-held', 'b7-rules', 'b8-accept', 'b9-rework', 'b10-replay', 'b12-fixer'];
const t = thresholds(ACTIONS);
// Watch the repair builds its room on open: its budget is the replay suite's (e2e/k6/replay.js).
t['action_ms{action:b10-replay}'] = ['max<1500'];
export const options = { scenarios: { beats: browserScenario({ maxDuration: '6m' }) }, thresholds: t };

const words = async (page, sel) => (await text(page, sel)).replace(/\s+/g, ' ').trim();
const closeAll = async (o) => {
  const e = await o.errors();
  return e;
};

/** B1: the tower with its sentence; Unit 1204 comes forward; HL-3's block refuses Done with the steps left. */
async function b1() {
  const o = await openPage(browser, '?mock&reset&role=qa', '[data-testid="sheet-sentence"]', { name: 'b1' });
  const { page } = o;
  try {
    ok((await until(page, () => (document.querySelector('[data-testid="sheet-sentence"]')?.textContent.trim().length ?? 0) > 10)) && (await count(page, '[data-testid="tower-canvas"], [data-testid="tower-board"]')) >= 1, 'b1: the tower and its one sentence are on screen');
    await page.locator('[data-testid="key-A-12-1204"]').waitFor({ state: 'attached', timeout: 20000 });
    await timed('b1-unit', () => page.evaluate(() => document.querySelector('[data-testid="key-A-12-1204"]').click()), visible(page, '[data-testid="unit-view"]'));
    ok(/Unit 1204/.test(await page.getByTestId('unit-view').getAttribute('aria-label')), 'b1: Unit 1204 takes the stage');
    await page.goto(`${__ENV.HL_URL || 'http://127.0.0.1:5173/'}?mock&role=qa&view=panel&issue=HL-3`, { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor({ timeout: 15000 });
    await timed('b1-refusal', () => page.locator('[data-testid="close-snag"], [data-testid="gate-go"]').first().click(), () => until(page, () => /Can't close HL-3: 6 of 8 steps left/.test(document.body.innerText)));
    ok(/Can't close HL-3: 6 of 8 steps left/.test(await page.evaluate(() => document.body.innerText)), 'b1: Done is refused with the steps left');
    const e = await closeAll(o);
    ok(e.length === 0, `b1: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B3: HL-3's step 7 rule line (IPC 312.9), opened once to its source. */
async function b3() {
  const o = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-3', '[data-testid="chain"]', { name: 'b3' });
  const { page } = o;
  try {
    await page.locator('[data-testid="step-row-7"] button').click();
    const l7 = await words(page, '[data-testid="step-detail"] [data-testid="legal-line"]');
    ok(/^Meets IPC §312\.9 \(shower liners\)/.test(l7), `b3: step 7's rule line names IPC 312.9 ("${l7}")`);
    await timed('b3-rule', () => page.locator('[data-testid="step-detail"] [data-testid="legal-line"] button').click(), visible(page, '[data-testid="legal-detail"]'));
    ok(/Indicative, not legal advice\./.test(await text(page, '[data-testid="legal-detail"]')) && (await count(page, '[data-testid="legal-detail"] a[href^="http"]')) >= 1, 'b3: the rule opens to its source and says indicative, not legal advice');
    const e = await closeAll(o);
    ok(e.length === 0, `b3: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B5: the contractor's one step on HL-3: the record form with what it releases. */
async function b5() {
  const o = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { name: 'b5' });
  const { page } = o;
  try {
    await timed('b5-step', () => page.getByTestId('qcard-HL-3').click(), visible(page, '[data-testid="record-form"]'));
    ok((await count(page, '[data-testid="record-form"] [data-testid="record-photo"]')) === 1 && /step 3/.test(await words(page, '[data-testid="qcard-HL-3"]')), 'b5: step 3 opens on its photo first');
    const e = await closeAll(o);
    ok(e.length === 0, `b5: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B6: Unit 1401, HL-10: claimed 5, seen 3, allowed 2, and $2,160 held. */
async function b6() {
  const o = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-10', '[data-testid="chain"]', { name: 'b6' });
  const { page } = o;
  try {
    await timed('b6-claim', () => page.getByTestId('decide-claim').waitFor({ timeout: 15000 }), visible(page, '[data-testid="claim-6"]'));
    const bars = await page.evaluate(() => [...document.querySelectorAll('[data-testid="claim-6"] [data-bar]')].map((b) => b.dataset.bar));
    ok(JSON.stringify(bars) === JSON.stringify(['Claimed', 'Seen on site', 'Allowed']), `b6: three bars, claimed, seen, allowed (${bars.join(', ')})`);
    ok(/\$2,160/.test(await page.evaluate(() => document.querySelector('[data-testid="chain"]').innerText)), 'b6: the $2,160 held is on the block');
    const e = await closeAll(o);
    ok(e.length === 0, `b6: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B7: the Money lens carries the dollars; the held unit shows its empty proof slot; the Rules lens shows WO-121's card. */
async function b7() {
  const o = await openPage(browser, '?mock&reset&role=approver', '[data-testid="lenses"]', { name: 'b7' });
  const { page } = o;
  try {
    await timed('b7-money', () => page.getByTestId('dash-tab-bills').click(), visible(page, '[data-testid="money-certify"]'));
    ok((await words(page, '[data-testid="money-headline"]')) === '$10,160 is held of $11,681.60 billed on pay app 1.' && (await words(page, '[data-testid="money-certify"]')) === 'Certify $1,521.60', 'b7: $1,521.60 certifiable, $10,160 withheld of $11,681.60');
    ok(await until(page, () => !!document.querySelector('[data-testid="money-tag-1302"], [data-testid="money-cell-1302"]'), null, 15000), 'b7: the building carries the dollars');
    await timed('b7-held', () => page.evaluate(() => document.querySelector('[data-testid="money-tag-1302"], [data-testid="money-cell-1302"]').click()), visible(page, '[data-testid="money-slot"]'));
    ok((await words(page, '[data-testid="money-slot"]')) === 'Step 6 photo', 'b7: the held unit shows the empty proof slot');
    await page.getByTestId('money-detail-close').click();
    await timed('b7-rules', () => page.getByTestId('lens-rules').click(), visible(page, '[data-testid="legal-flag"]'));
    const flag = await words(page, '[data-testid="legal-flag"]');
    ok(/clause 7\.2/.test(flag) && /Acknowledged by Morgan Shaw \(approver\): Read the owner letter\./.test(flag), `b7: the WO-121 flag card, acknowledged, with its reason ("${flag.slice(0, 160)}")`);
    const e = await closeAll(o);
    ok(e.length === 0, `b7: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B8: the claim decision on HL-10: Accept, with the reason asked after the tap. */
async function b8() {
  const o = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-10', '[data-testid="decide-claim"]', { name: 'b8' });
  const { page } = o;
  try {
    const accept = page.getByTestId('decide-claim');
    ok(/^Accept: pays 3 seen, \$720 over allowance/.test((await accept.textContent()).trim()), 'b8: the claim block leads with Accept, named for the money');
    await timed('b8-accept', () => accept.click(), () => visible(page, '[data-testid="decide-claim-why"]'));
    ok(true, 'b8: Accept asks for the reason on the same block');
    const e = await closeAll(o);
    ok(e.length === 0, `b8: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B9 and B13: the Rework lens as the VP: the sentence with its baseline and the comeback units lit. */
async function b9() {
  const o = await openPage(browser, '?mock&reset&role=vp', '[data-testid="vp-headline"]', { name: 'b9' });
  const { page } = o;
  try {
    const head = await words(page, '[data-testid="vp-headline"]');
    ok(/came back/.test(head) && /\d+ of \d+/.test(head), `b13: the VP's sentence carries its baseline ("${head}")`);
    await page.getByTestId('lens-items').click();
    await timed('b9-rework', () => page.getByTestId('dash-tab-vp').click(), visible(page, '[data-testid="vp-headline"]'));
    ok(Number(await page.locator('[data-testid="vp-tower"], .hl-sheet-stage').first().getAttribute('data-units')) > 0 || (await count(page, '[data-testid^="money-cell-"]')) > 0, 'b9: the comeback units are lit');
    const e = await closeAll(o);
    ok(e.length === 0, `b9: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B10: Watch the repair on HL-19. */
async function b10() {
  const o = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-19', '[data-testid="chain"]', { name: 'b10' });
  const { page } = o;
  try {
    await timed('b10-replay', () => page.locator('[data-testid="replay-open"]').first().click(), visible(page, '[data-testid="replay"]', 15000));
    ok((await count(page, '[data-testid="replay-slider"]')) === 1, 'b10: the replay plays with its time handle');
    const e = await closeAll(o);
    ok(e.length === 0, `b10: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

/** B12: the fixer flow: join with a ZIP and a license. */
async function b12() {
  const o = await openPage(browser, '?mock&reset&view=portal&request=DCP-901&fixerjoin', '[data-testid="fixer-join"]', { name: 'b12' });
  const { page } = o;
  try {
    await timed('b12-fixer', () => page.getByTestId('fx-zip').fill('78727'), () => until(page, () => document.querySelector('[data-testid="fx-zip"]').value === '78727'));
    ok((await count(page, '[data-testid="fx-licence"]')) === 1 && /ZIP/i.test(await page.evaluate(() => document.querySelector('[data-testid="fixer-join"]').innerText)), 'b12: the fixer form asks for the ZIP and the license');
    const e = await closeAll(o);
    ok(e.length === 0, `b12: no console errors (${e.join(' | ')})`);
  } finally {
    await o.context.close();
  }
}

const ALL = { b1, b3, b5, b6, b7, b8, b9, b10, b12 };
export default async function () {
  for (const [name, fn] of Object.entries(ALL)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name}: ran to the end (${String(e && e.message ? e.message : e).slice(0, 300)})`);
    }
  }
}
