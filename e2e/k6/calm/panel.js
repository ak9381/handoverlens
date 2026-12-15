// Calm pass, panel slice: the issue panel shows each decision once, More is a set of folds, the band under a card is
// the state only, and the journey-map gaps on the panel (G1, G2, G4, G5, G6, G10, G11).
import { browser } from 'k6/browser';
import { BASE, openPage, ok, text, count, call, until } from '../lib.js';
import { WIDTHS, openScreen, withinBudget, foldOpens, noShift, onePrimary } from './kit.js';

// [controls, texts] at first sight. Before: 9dbd012 (production 5.16.0), measured with calm/measure.js.
// HL-10 as QA: the claim was on the card and again in the step below (a second photo, bars, chips, Accept, Send back).
const HL10_BEFORE = { 390: [24, 27], 1440: [24, 27] };
// Budgets after the merge with main (7592fc6): +1 control on every panel for Watch the repair (replay-open), and +1 more
// on HL-25 for Wrong unit or room? (move-open, QA's field fix before any step is recorded).
// Wave 2B: 21 and 28. The budget of 20 and 22 was set before the before-and-after slider existed (cb34bbd, 15 Dec
// 20:14); with it the panel showed 31 and 33. The slider is now one picture and one fold: +1 control (All 9 photos,
// which holds the 9 stops and Raise and final) and +6 texts (the AI label, its sentence and verdict, the two photo
// tags, the sample note). The rest went: Ask waits while a claim is on the card, the small Before pair no longer
// repeats the slider, the heading and the AI source line are behind the fold.
const HL10_BUDGET = { 390: [21, 28], 1440: [21, 28] }; // after: 21 and 28
// HL-10's More, opened: cause, an 8-row plan table with its tags, 18 history rows, trail, materials, room in 3D.
const MORE_BEFORE = { 390: [28, 116], 1440: [28, 116] };
// +1 control in More for QA: Something else got damaged? (damage-open, R4) on an item with repair work recorded.
// Wave 2B: 28 and 30, the same +1 control and +6 texts of the slider above More (it showed 38 and 35).
const MORE_BUDGET = { 390: [28, 30], 1440: [28, 30] }; // after: 28 and 30
// HL-17 as the approver: the card, then the band repeating Review the fix plan and Ask, then More open with the plan.
const PLAN_BEFORE = { 390: [21, 73], 1440: [21, 73] };
const PLAN_BUDGET = { 390: [12, 18], 1440: [12, 18] }; // after: 12 and 18
// HL-25 as QA (a comeback before its plan): the band said "record the cause" over the comeback.
const CB_BEFORE = { 390: [10, 21], 1440: [10, 21] };
const CB_BUDGET = { 390: [12, 12], 1440: [12, 12] }; // after: 12 and 12

// Drawn: a box, and no closed <details> above it (Chrome keeps a box for what a closed fold hides).
const drawn = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => {
  for (let d = e.parentElement && e.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
    const sum = d.querySelector(':scope > summary');
    if (!d.open && !(sum && sum.contains(e))) return false;
  }
  return e.getClientRects().length > 0 && e.getBoundingClientRect().height > 1;
}).length, sel);
const errs = (page) => page.evaluate(() => window.__errs);

/** Item 1 and G1: HL-10 as QA shows the claim once, on the card; the step below and the band repeat nothing. */
async function claimOnce() {
  for (const w of WIDTHS) {
    const { context, page, counts } = await openScreen('panel-hl10-qa', w);
    try {
      withinBudget('HL-10 as QA', w, counts, HL10_BUDGET, HL10_BEFORE);
      ok((await drawn(page, '[data-testid="decide"] [data-testid="claim-6"]')) === 1 && (await drawn(page, '[data-testid="claim-6"]')) === 1, `${w}px HL-10: the claim (bars, reason, Accept, Send back) sits once, on the decision card`);
      ok((await drawn(page, 'button')) > 0 && (await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => /^Accept with (a )?reason$/.test(b.textContent.trim()) && b.getClientRects().length).length)) === 1, `${w}px HL-10: one Accept on screen`);
      ok((await drawn(page, '[data-testid="decide-claim"]')) === 1 && (await drawn(page, '[data-testid="decide-claim-back"]')) === 1, `${w}px HL-10: the card's buttons keep their test ids`);
      ok((await drawn(page, '[data-testid="step-detail"] [data-testid="photo-stamp"]')) === 0 && (await count(page, '[data-testid="decide"] img')) === 1, `${w}px HL-10: the step photo shows once, on the card`);
      ok((await drawn(page, '[data-testid="gate-go"]')) === 0 && !(await page.evaluate(() => [...document.querySelectorAll('[data-testid="gate"] button')].some((b) => /Ask SmartSnagFix/.test(b.textContent) && b.getClientRects().length))), `${w}px HL-10: under the card the band carries no second button and no Ask`);
      await onePrimary(page, `${w}px HL-10`);
      await foldOpens(page, `${w}px HL-10 step 6 proof`, '[data-testid="step-detail"] details.hl-proof-more > summary', '[data-testid="step-detail"] [data-testid="proof-6"]');
      // A tap on the step's tile still shows its photo there.
      await page.locator('[data-testid="step-row-6"] button').click();
      ok(await until(page, () => !!document.querySelector('[data-testid="step-detail"] [data-testid="photo-stamp"]')), `${w}px HL-10: tapping step 6 shows its photo in the step`);
      // Accept from the card, with a chip for the reason.
      await page.locator('[data-testid="claim-6"] button', { hasText: 'Extra area opened' }).click();
      await page.getByTestId('decide-claim').click();
      if (await until(page, () => !!document.querySelector('[data-testid="demo-override"]'), null, 3000)) await page.getByTestId('demo-override').click();
      ok(await until(page, () => !document.querySelector('[data-testid="claim-6"]')), `${w}px HL-10: Accept on the card clears the claim`);
      await noShift(page, `${w}px HL-10`);
      const e = await errs(page);
      ok(e.length === 0, `${w}px HL-10: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** Item 2: More holds folds; only what waits on the viewer opens; plan rows are name and state; history the last 3. */
async function moreFolds() {
  for (const w of WIDTHS) {
    const { context, page, counts } = await openScreen('panel-more', w);
    try {
      withinBudget('HL-10 More', w, counts, MORE_BUDGET, MORE_BEFORE);
      const closed = await page.evaluate(() => ['more-cause', 'more-plan', 'more-history', 'more-trail'].map((id) => document.querySelector(`[data-testid="${id}"]`)?.open));
      ok(closed.every((o) => o === false), `${w}px More: cause, plan, history and trail start closed (${closed.join(', ')})`);
      await foldOpens(page, `${w}px More plan`, '[data-testid="more-plan"] > summary', '[data-testid="plan-row-1"]');
      const row = (await text(page, '[data-testid="plan-row-1"] > summary')).replace(/\s+/g, ' ').trim();
      ok(/^1 Photograph stain/.test(row) && (await drawn(page, '[data-testid="more-plan"] .hl-flag')) === 0, `${w}px More plan: a row shows its step name and state, no tags ("${row}")`);
      await foldOpens(page, `${w}px More plan row 1`, '[data-testid="plan-row-1"] > summary', '[data-testid="plan-row-1"] .hl-flag');
      await foldOpens(page, `${w}px More history`, '[data-testid="more-history"] > summary', '[data-testid="more-history"] .hl-audit > div');
      const shown = await drawn(page, '[data-testid="more-history"] .hl-audit > div');
      const all = (await text(page, '[data-testid="history-all"]')).match(/\d+/)?.[0];
      ok(shown === 3 && Number(all) > 3, `${w}px More history: the last 3 rows, then "Show all ${all}"`);
      await page.getByTestId('history-all').focus();
      await page.keyboard.press('Enter');
      ok((await drawn(page, '[data-testid="more-history"] .hl-audit > div')) === Number(all), `${w}px More history: Show all lists every row`);
      const words = await text(page, '[data-testid="more-history"]');
      ok(!/_|\brca\b|stage /.test(words), `${w}px More history: rows read as sentences, no log codes`);
      await foldOpens(page, `${w}px More cause`, '[data-testid="more-cause"] > summary', '[data-testid="more-cause"] .hl-card-box, [data-testid="more-cause"] .hl-empty');
      await noShift(page, `${w}px More`);
    } finally {
      await context.close();
    }
  }
}

/** G1 and G4: the approver's card lists the plan's steps by name with Approve and Send back; the band is the state. */
async function planCard() {
  for (const w of WIDTHS) {
    const { context, page, counts } = await openScreen('approver-plan', w);
    try {
      withinBudget('HL-17 as approver', w, counts, PLAN_BUDGET, PLAN_BEFORE);
      const steps = await drawn(page, '[data-testid="decide-plan-steps"] li');
      ok(steps >= 3 && (await drawn(page, '[data-testid="decide-plan-steps"] .hl-flag')) === 0, `${w}px HL-17: the card lists the ${steps} steps by name only`);
      ok((await drawn(page, '[data-testid="decide-plan"]')) === 1 && (await drawn(page, '[data-testid="decide-plan-back"]')) === 1, `${w}px HL-17: Approve and Send back side by side`);
      ok((await drawn(page, '[data-testid="gate-go"]')) === 0 && (await drawn(page, '[data-testid="no-steps"]')) === 0, `${w}px HL-17: the band repeats no button and no plan box`);
      ok((await drawn(page, '[data-testid="more-plan"] .hl-plan-list')) === 0, `${w}px HL-17: the plan fold stays closed while the card holds the decision`);
      await onePrimary(page, `${w}px HL-17`);
      // Send back needs a reason; with one it returns the plan.
      await page.getByTestId('decide-plan-back').click();
      await page.getByTestId('decide-plan-back-reason-0').check();
      await page.getByTestId('decide-plan-back-send').click();
      if (await until(page, () => !!document.querySelector('[data-testid="demo-override"]'), null, 3000)) await page.getByTestId('demo-override').click();
      const r = await call(page, 'getSnagChain', { issueKey: 'HL-17' });
      const back = r.ok ? r.data.audit.filter((a) => a.action === 'plan_returned').at(-1) : undefined;
      ok(r.ok && r.data.plan?.status === 'returned' && back?.detail?.reason === 'Wrong procedure', `${w}px HL-17: Send back returned the plan with its reason (${r.ok ? r.data.plan?.status : r.error.message})`);
      await noShift(page, `${w}px HL-17`);
    } finally {
      await context.close();
    }
  }
}

/** G2: a comeback before its plan, and a triage item, never say "record the cause" in the band. */
async function triageWords() {
  for (const w of WIDTHS) {
    const { context, page, counts } = await openScreen('triage-hl25', w);
    try {
      withinBudget('HL-25 as QA', w, counts, CB_BUDGET, CB_BEFORE);
      const band = await text(page, '[data-testid="gate"]');
      ok(!/record the cause/i.test(band), `${w}px HL-25: the band says the comeback's turn, not "record the cause" ("${band.replace(/\s+/g, ' ').slice(0, 120)}")`);
      await page.goto(BASE + '?mock&view=panel&issue=HL-27&role=qa', { waitUntil: 'load' });
      await page.locator('[data-testid="decide"]').waitFor();
      await page.waitForTimeout(800);
      const band27 = await text(page, '[data-testid="gate"]');
      ok(!/record the cause|Propose a fix plan/i.test(band27) && (await drawn(page, '[data-testid="no-steps"]')) === 0, `${w}px HL-27 triage: no "record the cause" and no plan box under the triage card`);
      ok((await drawn(page, '[data-testid="gate"] h3')) === 0, `${w}px HL-27 triage: the band does not repeat the card's sentence`);
    } finally {
      await context.close();
    }
  }
}

/** G5 and G6: an owner says it is dangerous; QA's triage card marks it Urgent; "You were notified", never "You was". */
async function hazard() {
  for (const w of WIDTHS) {
    const a = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204&report', '[data-testid="tenant-report"]', { width: w, height: w === 390 ? 844 : 900, name: 'owner-report' });
    try {
      const p = a.page;
      ok((await drawn(p, '[data-testid="tenant-danger-yes"]')) === 1 && (await drawn(p, '[data-testid="tenant-danger-no"]')) === 1, `${w}px owner: the form asks if it is dangerous right now`);
      await p.locator('[data-testid="tenant-report"] .hl-chips button').first().click();
      await p.locator('#t-desc').fill('The outlet by the sink is warm and the breaker keeps tripping');
      await p.getByTestId('tenant-danger-yes').click();
      ok((await p.getByTestId('tenant-danger-yes').getAttribute('aria-pressed')) === 'true', `${w}px owner: Yes is picked`);
      await p.getByTestId('tenant-report-submit').click();
      ok(await until(p, () => !document.querySelector('[data-testid="tenant-report"]')), `${w}px owner: the report is sent`);
      // The owner's confirmation names the new item's reference.
      const key = ((await text(p, '.hl-msg')).match(/HL-\d+/) ?? [])[0];
      await p.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`, { waitUntil: 'load' });
      await p.locator('[data-testid="decide"]').waitFor();
      ok((await drawn(p, '[data-testid="decide-hazard"]')) === 1, `${w}px QA: ${key}'s triage card carries the Urgent mark`);
      ok(!/You was notified/.test(await p.evaluate(() => document.body.innerText)), `${w}px QA: never "You was notified"`);
      // Words alone mark a hazard too (sparks), with no answer from the owner.
      const r = await call(p, 'tenantRaiseSnag', { room: 'Kitchen', description: 'Sparks and a burning smell from the outlet by the sink' });
      ok(r.ok || /persona|tenant/i.test(r.error?.message ?? ''), `${w}px owner words: sent (${r.ok ? 'ok' : r.error.message})`);
    } finally {
      await a.context.close();
    }
  }
}

/** G10 and G11: a proven item that came back says so; the crew sees where a comeback came from. */
async function comebacks() {
  for (const w of WIDTHS) {
    const a = await openPage(browser, '?mock&reset&view=panel&issue=HL-14&role=qa', '[data-testid="chain"]', { width: w, height: w === 390 ? 844 : 900, name: 'hl14' });
    try {
      const p = a.page;
      await p.waitForTimeout(800);
      ok(/^Came back as HL-\d+$/.test((await text(p, '[data-testid="came-back"]')).trim()), `${w}px HL-14: the proven card says it came back (${await text(p, '[data-testid="came-back"]')})`);
      // HL-23: AquaSeal's comeback in the demo, its plan not approved yet.
      await p.goto(BASE + '?mock&view=portal&request=DCP-1&snag=HL-23&persona=contractor&company=AquaSeal%20Contractors', { waitUntil: 'load' });
      ok(await until(p, () => !!document.querySelector('[data-testid="portal-cameback"]')), `${w}px crew portal HL-23: the comeback names where it came from`);
      const line = await text(p, '[data-testid="portal-cameback"]');
      ok(/^This came back from HL-\d+\.( Step \d+ failed\.)?$/.test(line.trim()), `${w}px crew portal: "${line}"`);
    } finally {
      await a.context.close();
    }
  }
}

export const groups = { claimOnce, moreFolds, planCard, triageWords, hazard, comebacks };
