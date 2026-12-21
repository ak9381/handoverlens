// The decision card first in the issue panel (workflow redesign, track J1): journeys at 390 and 1440 px and the edges
// a person on a phone hits. Each check says what the person should see. Run: k6 run e2e/k6/redesign-panel.js
// (HL_ONLY=selfApprove runs one group). The card follows the server's waitingFor.
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, text, count, ok, until, call, asRole, previewWait, shiftSoFar, sideways } from './lib.js';
import { toHold, recordSteps } from './features.js';

const ACTIONS = ['card-witness', 'card-triage', 'card-sign'];
const t = thresholds(ACTIONS);
// The demo override and reloads are part of the run on purpose; the vitals budget belongs to the journey suites.
delete t.browser_web_vital_lcp;
export const options = { scenarios: { redesignPanel: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const CARD = '[data-testid="decide"]';
const WIDTHS = [390, 1440];
const errs = (page) => page.evaluate(() => window.__errs);
const top = (page, sel) => page.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1, sel);
const stageOf = async (page, key, seq) => {
  const r = await call(page, 'getSnagChain', { issueKey: key });
  return r.ok ? r.data.stages.find((s) => s.seq === seq) : undefined;
};
const audits = async (page, key, action) => {
  const r = await call(page, 'getSnagChain', { issueKey: key });
  return r.ok ? r.data.audit.filter((a) => a.action === action).length : -1;
};
/** The demo plays every role as one person: the server refuses first, then offers its labelled override. */
async function takeOverride(page) {
  if (await until(page, () => !!document.querySelector('[data-testid="demo-override"]'), null, 3000)) {
    await page.getByTestId('demo-override').click();
    await page.waitForTimeout(600);
  }
}

/** HL-3 with steps 3 to 5 recorded by the contractor and step 5's video sent, so it waits on the site engineer. Returns the page. */
async function heldForWitness(width) {
  const a = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { width, name: 'contractor' });
  const pre = await toHold(a.page);
  ok(pre.results.every((r) => r === 'ok'), `${width}px: HL-3 steps 3 to 5 recorded by the contractor (${pre.results.join(', ')})`);
  await a.page.goto(BASE + '?mock&view=panel&issue=HL-3&role=qa', { waitUntil: 'load' });
  await a.page.locator(CARD).waitFor();
  return a;
}

/** Journey: the site engineer approves HL-3's critical step 5 from the card; the card always sits above the band. */
async function witnessApproves() {
  for (const w of WIDTHS) {
    const { context, page, errors } = await heldForWitness(w);
    try {
      await page.waitForTimeout(1500);
      const sh = await shiftSoFar(page);
      ok(sh.total < 0.1, `${w}px witness: layout shift ${sh.total.toFixed(4)} as the card and its photo load${sh.big ? ` (${sh.big})` : ''}`);
      const sentence = await text(page, `${CARD} h3`);
      ok(/^Check the video of step \d+\.$/.test(sentence), `${w}px witness: the card's one sentence names the step ("${sentence}")`);
      // Under his card the band is not drawn (the card holds his one action); where a band shows, it sits under the card.
      const band = await top(page, '[data-testid="gate"]');
      ok((await top(page, CARD)) >= 0 && (band < 0 || (await top(page, CARD)) < band), `${w}px witness: the card leads; no band above it`);
      ok((await count(page, `${CARD} [data-testid="decide-frames"] li`)) === 6 && (await count(page, `${CARD} [data-testid="decide-visit"]`)) === 1, `${w}px witness: the card shows the 6 frames and Visit within 24 hours`);
      ok((await count(page, `${CARD} [data-testid="decide-sign"]`)) === 0 && !/Sign and close/.test(await text(page, CARD)), `${w}px witness: the witness card never offers "Sign and close"`);
      ok((await count(page, `[data-testid="gate-go"].primary`)) === 0, `${w}px witness: the card holds the one primary button; the band's is plain`);
      // Approve every hold point the card brings up until step 5 is witnessed.
      for (let i = 0; i < 5; i++) {
        const s5 = await stageOf(page, 'HL-3', 5);
        if (!s5 || s5.status !== 'witness_pending') break;
        if (!(await count(page, '[data-testid="decide-witness"]'))) break;
        const label = await text(page, '[data-testid="decide-witness"]');
        if (!/^Approve step \d+$/.test(label)) break;
        const isFive = /^Check the video of step 5\./.test(await text(page, `${CARD} h3`));
        if (isFive) ok(/^Video check/.test(await text(page, `${CARD} [data-testid="decide-mark"]`)), `${w}px witness: step 5's AI check line sits on the card`);
        await timed('card-witness', () => page.getByTestId('decide-witness').click(), () => until(page, () => !!document.querySelector('[data-testid="demo-override"], .hl-msg.success, .hl-msg.warning')));
        await takeOverride(page);
      }
      const s5 = await stageOf(page, 'HL-3', 5);
      ok(s5 && s5.status !== 'witness_pending' && s5.record?.witnessDecision === 'witnessed', `${w}px witness: step 5 witnessed from the card (${s5 ? s5.status : 'missing'})`);
      const e = await errors();
      ok(e.length === 0, `${w}px witness: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** Journey: QA triages a phone capture from the card: the drafted trade on Accept, the raw words frozen. */
async function qaTriages() {
  for (const w of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&tab=site', '[data-testid="dashboard"]', { width: w, name: 'site' });
    try {
      // A phone capture with no trade, as the Capture app sends it: the server drafts the trade and holds it for QA.
      const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Master bath', text: 'Grout cracked by the shower, two tiles loose' });
      const key = cap.ok ? cap.data.issueKey : '';
      ok(!!key && cap.data.triage === 'pending', `${w}px triage: the phone capture waits for QA (${cap.ok ? `${key} ${cap.data.triage}` : cap.error.message})`);
      if (!key) continue;
      await page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`, { waitUntil: 'load' });
      await page.locator(CARD).waitFor();
      ok(new RegExp(`^Triage ${key}: check the trade and room\\.$`).test(await text(page, `${CARD} h3`)), `${w}px triage: the card asks for the triage (${await text(page, `${CARD} h3`)})`);
      ok(/^Raised on the phone/.test(await text(page, `${CARD} .hl-decide-who`)), `${w}px triage: the card says it came from the phone (${await text(page, `${CARD} .hl-decide-who`)})`);
      const accept = await text(page, '[data-testid="decide-triage-accept"]');
      ok(/^Accept as \w+/.test(accept), `${w}px triage: Accept carries the drafted trade ("${accept}")`);
      await page.locator(`${CARD} details > summary`).click();
      ok(/Grout cracked by the shower, two tiles loose/.test(await text(page, `${CARD} details blockquote.raw`)), `${w}px triage: the raw words sit quoted, unchanged, in the card's details`);
      await timed('card-triage', () => page.getByTestId('decide-triage-accept').click(), () => until(page, () => !document.querySelector('[data-testid="triage"]')));
      const r = await call(page, 'getSnagChain', { issueKey: key });
      ok(r.ok && r.data.snag.rawText === 'Grout cracked by the shower, two tiles loose', `${w}px triage: the raw text is kept frozen after the accept`);
      ok(r.ok && r.data.snag.triage === 'accepted' && (await count(page, '[data-testid="decide-triage-accept"]')) === 0, `${w}px triage: accepted from the card, and the card moves on (${r.ok ? r.data.snag.triage : r.error.message})`);
      const e = await errors();
      ok(e.length === 0, `${w}px triage: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/**
 * Mock only: takes HL-3 to a complete chain through the service, as the contractor, witness and QA would (readings
 * inside the limit, crew within the allowance, the preview clock moved on past each hold). Returns the last state.
 */
async function completeHl3(page) {
  for (let i = 0; i < 30; i++) {
    const r = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
    if (!r.ok || r.data.snag.state === 'chain_complete') return r.ok ? r.data.snag.state : r.error.message;
    const st = r.data.stages;
    const wit = st.find((s) => s.status === 'witness_pending');
    const crew = st.find((s) => s.status === 'headcount_pending');
    const claim = st.find((s) => s.status === 'claim_pending');
    const open = st.find((s) => s.status === 'open' || s.status === 'rejected');
    if (wit) await asRole(page, 'HL-3', 'qa', 'witnessStage', { seq: wit.seq, decision: 'witnessed', ...(wit.record?.crew !== undefined && wit.step?.crewMax !== undefined ? { crewSeen: wit.record.crew } : {}) });
    else if (crew) await asRole(page, 'HL-3', 'qa', 'confirmCrew', { seq: crew.seq, crewSeen: crew.record.crew });
    else if (claim) await asRole(page, 'HL-3', 'qa', 'reviewClaim', { seq: claim.seq, decision: 'accept', reason: 'Checked on site' });
    else if (open) {
      const s = open.step ?? {};
      const lim = s.limit;
      const one = { seq: open.seq, ...(lim ? { reading: lim.op === '<=' ? lim.value / 2 : lim.value * 1.5 } : {}), ...(s.crewMax !== undefined ? { crew: Math.min(1, s.crewMax) } : {}), ...(s.material ? { materialQty: Math.min(0.5, s.material.max) } : {}) };
      const done = await recordSteps(page, 'HL-3', [one]);
      const hold = /hold has run: (\d+(?:\.\d+)?) (min|h) left/.exec(done.results[0] ?? '');
      if (hold) await previewWait(page, Number(hold[1]) * (hold[2] === 'h' ? 3600000 : 60000) + 60000);
    } else return r.data.snag.state;
  }
  return 'not complete after 30 moves';
}

/** Journey: a complete item, signed from the card by the witness (who signs and closes in this app). */
async function signsComplete() {
  for (const w of WIDTHS) {
    const { context, page } = await openPage(browser, '?mock&reset&tab=site', '[data-testid="dashboard"]', { width: w, name: 'site' });
    try {
      const state = await completeHl3(page);
      const key = state === 'chain_complete' ? 'HL-3' : '';
      ok(!!key, `${w}px sign: HL-3 taken to a complete chain (${state})`);
      if (!key) continue;
      await page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`, { waitUntil: 'load' });
      await page.locator(CARD).waitFor();
      ok(/^Every step is proven\. Sign and close/.test(await text(page, `${CARD} h3`)), `${w}px sign: the card says every step is proven (${await text(page, `${CARD} h3`)})`);
      await timed('card-sign', () => page.getByTestId('decide-sign').click(), () => until(page, () => !!document.querySelector('[data-testid="demo-override"], [data-testid="closed-sentence"]')));
      await takeOverride(page);
      const r = await call(page, 'getSnagChain', { issueKey: key });
      ok(r.ok && ['signed', 'closed'].includes(r.data.snag.state), `${w}px sign: signed from the card (${r.ok ? r.data.snag.state : r.error.message})`);
    } finally {
      await context.close();
    }
  }
}

/** Journey: the contractor never sees Approve; their first block stays the record form. */
async function contractorNoApprove() {
  for (const w of WIDTHS) {
    const { context, page } = await openPage(browser, '?mock&reset&view=panel&issue=HL-3&role=contractor', '[data-testid="chain"]', { width: w, name: 'panel' });
    try {
      await page.waitForTimeout(800);
      ok((await count(page, CARD)) === 0 && (await page.getByRole('button', { name: 'Approve' }).count()) === 0, `${w}px contractor: no decision card and no Approve`);
    } finally {
      await context.close();
    }
  }
}

/** Edge: the recorder acting as witness. The server refuses a forced call; the card says why and offers only the demo's labelled override. */
async function selfApprove() {
  const { context, page } = await heldForWitness(1440);
  try {
    const seq = Number(((await text(page, `${CARD} h3`)).match(/step (\d+)/) || [])[1]);
    const forced = await call(page, 'witnessStage', { issueKey: 'HL-3', seq, decision: 'witnessed' });
    ok(!forced.ok && forced.error.code === 'SOD_VIOLATION', `selfApprove: a forced witness call by the person who recorded the step is refused (${forced.ok ? 'allowed' : forced.error.code})`);
    await page.getByTestId('decide-witness').click();
    const said = await until(page, () => /yourself|different person/i.test(document.querySelector('.hl-msg.error')?.textContent ?? ''));
    ok(said && (await count(page, '[data-testid="demo-override"]')) === 1, 'selfApprove: pressing Approve shows the duty refusal and one labelled demo override');
    ok((await stageOf(page, 'HL-3', seq))?.status === 'witness_pending', 'selfApprove: nothing was witnessed');
    // The disabled card (real property or same actor) is covered by tests/uiDecide.test.ts: the mock demo is one person in four roles.
  } finally {
    await context.close();
  }
}

/** Edge: a double tap on Approve witnesses the step once. */
async function doubleTap() {
  const { context, page } = await heldForWitness(390);
  try {
    const seq = Number(((await text(page, `${CARD} h3`)).match(/step (\d+)/) || [])[1]);
    const before = await audits(page, 'HL-3', 'stage_witnessed');
    await page.getByTestId('decide-witness').dblclick();
    await page.waitForTimeout(800);
    ok((await count(page, '[data-testid="demo-override"]')) <= 1, 'double tap: one refusal line, not two');
    if (await count(page, '[data-testid="demo-override"]')) await page.getByTestId('demo-override').dblclick();
    await page.waitForTimeout(1000);
    ok((await audits(page, 'HL-3', 'stage_witnessed')) === before + 1, `double tap: step ${seq} witnessed once (${(await audits(page, 'HL-3', 'stage_witnessed')) - before} rows)`);
  } finally {
    await context.close();
  }
}

/** Edge: Reject with no reason is blocked and says why; a reload in the middle of a reject sends nothing. */
async function rejectReasons() {
  const { context, page } = await heldForWitness(390);
  try {
    const seq = Number(((await text(page, `${CARD} h3`)).match(/step (\d+)/) || [])[1]);
    await page.getByTestId('decide-reject').click();
    await page.getByTestId('decide-reject-form').waitFor();
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    ok(focused === 'decide-reject-reason-0', `reject: the first reason has the focus (${focused})`);
    await page.getByTestId('decide-reject-send').click();
    await page.waitForTimeout(500);
    ok((await count(page, '[data-testid="decide-reject-form"]')) === 1 && /Pick a reason/.test(await text(page, CARD)) && (await stageOf(page, 'HL-3', seq))?.status === 'witness_pending', 'reject with no reason: blocked, says "Pick a reason.", nothing sent');
    await page.getByTestId('decide-reject-reason-3').check();
    await page.getByTestId('decide-reject-send').click();
    await page.waitForTimeout(400);
    ok(/note for Other/.test(await text(page, CARD)) && (await stageOf(page, 'HL-3', seq))?.status === 'witness_pending', 'reject with Other and no note: blocked until a note is written');
    await page.getByTestId('decide-reject-reason-1').check();
    await page.reload({ waitUntil: 'load' });
    await page.locator(CARD).waitFor();
    ok((await count(page, '[data-testid="decide-reject-form"]')) === 0 && (await stageOf(page, 'HL-3', seq))?.status === 'witness_pending', 'reload mid-reject: the card is back, nothing was rejected');
    // A reason sends it, through the existing reject resolver's reason field.
    await page.getByTestId('decide-reject').click();
    await page.getByTestId('decide-reject-reason-1').check();
    await page.getByTestId('decide-reject-send').click();
    await takeOverride(page);
    await page.waitForTimeout(600);
    const s = await stageOf(page, 'HL-3', seq);
    ok(s && s.status === 'rejected' && /Reading out of limit/.test(JSON.stringify(s.record ?? {}) + (await text(page, '.hl-chain'))), `reject with a reason: step ${seq} sent back (${s ? s.status : 'missing'})`);
  } finally {
    await context.close();
  }
}

/** Edge: 390 px, no sideways scroll; the card loads with the band (layout shift under 0.1); dark card text at 4.5 to 1. */
async function screens() {
  for (const q of ['?mock&reset&view=panel&issue=HL-27&role=qa', '?mock&reset&view=panel&issue=HL-10&role=qa']) {
    const { context, page } = await openPage(browser, q, CARD, { width: 390, height: 844, name: 'panel' });
    try {
      await page.waitForTimeout(1500);
      const r = await sideways(page);
      ok(r.scroll <= 0, `390px ${q}: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
      const sh = await shiftSoFar(page);
      ok(sh.total < 0.1, `390px ${q}: layout shift ${sh.total.toFixed(4)} as the card loads${sh.big ? ` (${sh.big})` : ''}`);
      const h = await page.evaluate(() => Math.min(...[...document.querySelectorAll('[data-testid="decide"] .hl-btn')].map((b) => b.getBoundingClientRect().height)));
      ok(h >= 44, `390px ${q}: the card's buttons are thumb size (${Math.round(h)} px)`);
    } finally {
      await context.close();
    }
  }
  const { context, page } = await openPage(browser, '?mock&reset&view=panel&issue=HL-27&role=qa&theme=dark', CARD, { width: 760, name: 'panel' });
  try {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(800);
    const worst = await page.evaluate(() => {
      const lum = (c) => {
        const m = c.match(/[\d.]+/g).map(Number);
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
      };
      const bgOf = (el) => {
        for (let e = el; e; e = e.parentElement) {
          const b = getComputedStyle(e).backgroundColor;
          if (b && !/rgba\(.*, 0\)|transparent/.test(b)) return b;
        }
        return 'rgb(0,0,0)';
      };
      const out = [];
      for (const el of document.querySelectorAll('[data-testid="decide"] h3, [data-testid="decide"] .hl-decide-who, [data-testid="decide"] .hl-btn, [data-testid="decide"] summary')) {
        const a = lum(getComputedStyle(el).color);
        const b = lum(bgOf(el));
        out.push({ t: el.textContent.slice(0, 24), r: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) });
      }
      return out.sort((x, y) => x.r - y.r)[0];
    });
    ok(worst && worst.r >= 4.5, `dark theme: every card line reads at 4.5 to 1 or better (worst "${worst ? worst.t : ''}" ${worst ? worst.r.toFixed(2) : '?'})`);
    const e = await errs(page);
    ok(e.length === 0, `dark card: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * Visual pass 21 Dec, lane C: held money sits on the proof rail as hatched cells with their dollars (held pieces only,
 * nothing worked out in the page); the sentence opens on a tap.
 */
async function railMoney() {
  // QA checks HL-10's claim: step 6 holds the claim's dollars, the sentence waits behind a tap.
  let a = await openPage(browser, '?mock&reset&view=panel&issue=HL-10&role=qa', CARD, { name: 'panel' });
  try {
    const row = `${CARD} [data-testid="money-row"]`;
    await a.page.locator(row).waitFor();
    const cells = await a.page.evaluate((s) => [...document.querySelectorAll(`${s} [data-state]`)].map((c) => `${c.dataset.state}:${c.textContent}`), row);
    ok(cells.length === 8 && cells[5] === 'held:$2,160' && cells.filter((c) => c.startsWith('held')).length === 1, `HL-10 claim: eight cells, step 6 hatched with $2,160 (${cells.join(' ')})`);
    ok((await text(a.page, `${row} .hl-mrow-total`)) === '$2,160', 'HL-10 claim: the held total sits at the right end');
    ok(await a.page.evaluate(() => document.querySelector('[data-testid="money-line"]')?.classList.contains('hl-sr')), 'HL-10 claim: the sentence is folded until a tap');
    await a.page.locator(`${row} button`).click();
    ok(/^\$2,160 held on Pay app #1: \$720 over the allowance, \$1,440 for crew not seen\.$/.test(await text(a.page, '[data-testid="money-line"]')) && !(await a.page.evaluate(() => document.querySelector('[data-testid="money-line"]').classList.contains('hl-sr'))), 'HL-10 claim: a tap opens the sentence');
  } finally {
    await a.context.close();
  }
  // The crew's queue: HL-19's held photo money is the amber cell under step 6 of its rail.
  a = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { width: 390, name: 'crew' });
  try {
    const row = '[data-testid="qcard-HL-19"] [data-testid="money-row"]';
    await a.page.locator(row).waitFor();
    const held = await a.page.evaluate((s) => [...document.querySelectorAll(`${s} [data-state]`)].map((c, k) => (c.dataset.state === 'held' ? k + 1 : 0)).filter(Boolean), row);
    ok(held.length === 1 && held[0] === 6 && (await text(a.page, `${row} .hl-mrow-total`)) === '$4,200', `queue HL-19: one hatched cell under step 6 and $4,200 at the end (${held.join(',')})`);
    await a.page.getByTestId('qcard-HL-19').click();
    const step = '[data-testid="record-form"] [data-testid="money-row"]';
    await a.page.locator(step).waitFor();
    const tag = await a.page.evaluate((s) => document.querySelectorAll(`${s} [data-state]`)[5]?.textContent, step);
    ok(tag === '$4,200', `HL-19 step 6: the cell carries $4,200 (${tag})`);
  } finally {
    await a.context.close();
  }
}

/** Visual pass 21 Dec, lane C: the refusal stamps the empty cells, the close draws through the rail, and the panel links back to the tower. */
async function chainMotion() {
  for (const reduced of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await context.addInitScript("try { sessionStorage.setItem('hl-rest', '1'); } catch (e) {}");
    const page = await context.newPage();
    try {
      const tag = reduced ? 'reduced motion' : 'motion';
      await page.goto(BASE + '?mock&reset&view=panel&issue=HL-3&role=qa', { waitUntil: 'load' });
      await page.locator('[data-testid="close-snag"]').waitFor();
      // The panel in Jira links back to the tower at the item's unit.
      ok((await count(page, '[data-testid="see-on-tower"]')) === 1, `${tag}: the Jira panel shows See it on the tower`);
      await page.evaluate(() => document.querySelector('[data-testid="close-snag"]').click());
      await page.locator('.hl-rail--refused').waitFor();
      const r = await page.evaluate(() => ({
        stamps: document.querySelectorAll('.hl-rail--refused li[data-stamp="refused"]').length,
        missing: document.querySelectorAll('[data-testid="gate-rail"] li.missing').length,
        anims: document.querySelector('[data-testid="gate-rail"]').getAnimations({ subtree: true }).length,
        photosFolded: document.querySelector('[data-testid="gate-photos"]').classList.contains('hl-sr'),
        meta: document.querySelector('[data-testid="item-meta"]').innerText,
      }));
      ok(r.stamps === 6 && r.missing === 6, `${tag} HL-3: every empty cell stamps red (${r.stamps} of ${r.missing})`);
      ok(reduced ? r.anims === 0 : r.anims > 0, `${tag} HL-3: ${reduced ? 'no animation runs, the end state is there at once' : 'the stamp animates'} (${r.anims})`);
      ok(r.photosFolded && !/steps proven/.test(r.meta), `${tag} HL-3: the refusal says it once, the headline; the photo line and the count go to screen readers (${r.meta})`);
      if (!reduced) {
        await page.getByTestId('see-on-tower').click();
        ok(await until(page, () => /flat=A-12-1204/.test(location.search) && /snag=HL-3/.test(location.search) && !/view=panel/.test(location.search)), 'See it on the tower opens the tower at HL-3\'s unit');
        await page.locator('[data-testid="chain"]').waitFor({ timeout: 20000 });
        ok((await count(page, '[data-testid="see-on-tower"]')) === 0, 'the drawer over the tower shows no link back to it');
      }
    } finally {
      await context.close();
    }
  }
  // Signed: a line draws through the rail.
  const { context, page } = await openPage(browser, '?mock&reset&tab=site', '[data-testid="dashboard"]', { name: 'site' });
  try {
    const state = await completeHl3(page);
    ok(state === 'chain_complete', `close: HL-3 taken to a complete chain (${state})`);
    await page.goto(BASE + '?mock&view=panel&issue=HL-3&role=qa', { waitUntil: 'load' });
    await page.locator(CARD).waitFor();
    await page.getByTestId('decide-sign').click();
    await takeOverride(page);
    ok(await until(page, () => !!document.querySelector('.hl-rail--closed')), 'close: the rail is drawn closed after the sign');
  } finally {
    await context.close();
  }
  // A comeback mark reads as words, not "failedCorrect".
  const c = await openPage(browser, '?mock&reset&view=panel&issue=HL-19&role=qa', '[data-testid="comeback-mark"]', { name: 'panel' });
  try {
    ok(!/failedCorrect/.test(await text(c.page, '[data-testid="comeback-mark-box"]')), 'comeback: "failed" and "Correct the step" do not run together');
  } finally {
    await c.context.close();
  }
}

/** Visual pass 21 Dec, lane C: the shower wall in section on MS-WP-03's step detail, proven layers in ink and the current one amber. */
async function wallSection() {
  const { context, page } = await openPage(browser, '?mock&reset&view=panel&issue=HL-3&role=qa', '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.getByTestId('step-row-3').click();
    await page.locator('[data-testid="step-detail"] [data-testid="wall-section"]').waitFor();
    const st = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="step-detail"] [data-testid="wall-section"] [data-layer]')].map((g) => [g.dataset.layer, g.dataset.state])));
    ok(st.board === 'proven' && st.pipe === 'current' && st.coat2 === 'later' && st.tile === 'later', `HL-3 step 3: board proven, pipe current, the rest to come (${JSON.stringify(st)})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { witnessApproves, qaTriages, signsComplete, contractorNoApprove, selfApprove, doubleTap, rejectReasons, screens, railMoney, chainMotion, wallSection };
export default async function () {
  for (const [name, fn] of Object.entries(GROUPS)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}
