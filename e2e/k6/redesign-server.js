// Track S of the workflow redesign (docs/superpowers/plans/2026-12-14-workflow-ui-redesign.md): phone captures in
// QA triage, and the handoverlens.waiting property the Capture app's "Waiting on me" list reads with JQL. Journeys
// clicked as a person would, then the edges: a double tap, a reload mid-triage, an unknown room, demo mode's one person.
// Run: k6 run e2e/k6/redesign-server.js (HL_ONLY=waitingProp runs one).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, visible, text, ok, until, call } from './lib.js';
import { showWaiting, toHold } from './features.js';

const ACTIONS = ['capture-row-open', 'capture-accept', 'prop-witness'];
export const options = { scenarios: { redesignServer: browserScenario({ maxDuration: '6m' }) }, thresholds: thresholds(ACTIONS) };

const JQL = 'project = "HL" AND ssfWaitingWho = currentUser() ORDER BY ssfWaitingSince ASC';
const CAPTURE = { unitId: 'A-12-1204', room: 'Master bath', text: 'Grout cracked by the shower, two tiles loose' };
const waitingKeys = async (page, as) => {
  const r = await call(page, 'searchJql', { jql: JQL, ...(as ? { as } : {}) });
  return r.ok ? r.data.issues.map((i) => i.key) : [`error: ${r.error.message}`];
};
const audits = async (page, key, action) => {
  const c = await call(page, 'getSnagChain', { issueKey: key });
  return c.ok ? c.data.audit.filter((a) => a.action === action).length : -1;
};
/** A phone capture through the mock, as the Capture app makes one (no trade): its key, or why it was refused. */
const capture = async (page, extra = {}) => {
  const r = await call(page, 'phoneCapture', { ...CAPTURE, ...extra });
  return r.ok ? { key: r.data.issueKey, triage: r.data.triage } : { error: r.error.message };
};
const panel = async (page, key) => {
  await page.goto(BASE + `?mock&role=qa&view=panel&issue=${key}`, { waitUntil: 'load' });
  await page.getByTestId('chain').waitFor();
};

/** 1. QA: a phone capture lands in the triage group saying "phone", QA accepts it, and it leaves every waiting list. */
async function captureTriage() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    await call(page, 'saveSetup', { roleMap: { 'quinn-qa': 'qa' } });
    const cap = await capture(page);
    ok(cap.key && cap.triage === 'pending', `capture: a phone capture with no trade waits for QA triage (${JSON.stringify(cap)})`);
    const q = await call(page, 'triageQueue');
    const item = q.ok ? q.data.items.find((i) => i.issueKey === cap.key) : undefined;
    ok(item && item.source === 'field' && item.room === 'Master bath', `capture: the triage queue lists it as a field capture (${JSON.stringify(item)})`);
    ok((await waitingKeys(page, 'quinn-qa')).includes(cap.key), "capture: it is on QA's Waiting on me (the waiting property names QA)");
    await page.goto(BASE + '?mock&tab=site', { waitUntil: 'load' });
    await showWaiting(page);
    const row = await text(page, `[data-testid="approval-${cap.key}"]`);
    ok(/phone/i.test(row) && /triage/i.test(row), `capture: the Site tab row says it is a phone capture to triage ("${row.replace(/\s+/g, ' ')}")`);
    await timed('capture-row-open', () => page.getByTestId(`approval-${cap.key}`).first().click(), visible(page, '[data-testid="triage"]'));
    const band = await call(page, 'getSnagChain', { issueKey: cap.key });
    ok(band.ok && band.data.gate.explanationText.split('\n')[0] === `Triage ${cap.key}: check the trade and room.` && band.data.waitingOn === 'QA: triage the phone capture', `capture: the band and the waiting line name triage (${band.ok ? `${band.data.gate.explanationText.split('\n')[0]} / ${band.data.waitingOn}` : band.error.message})`);
    const wf = await call(page, 'waitingFor', { issueKey: cap.key });
    ok(wf.ok && wf.data && wf.data.decision === 'triage' && wf.data.mine === true, `capture: waitingFor says the triage is QA's (${JSON.stringify(wf.ok ? wf.data : wf.error)})`);
    const raw = band.ok ? band.data.snag.rawText : '';
    await timed('capture-accept', () => page.getByTestId('triage-accept').click(), () => until(page, () => !document.querySelector('[data-testid="triage"]')));
    const after = await call(page, 'getSnagChain', { issueKey: cap.key });
    ok(after.ok && after.data.snag.triage === 'accepted' && after.data.snag.rawText === raw, 'capture: accepted, with the phone words kept unchanged');
    const q2 = await call(page, 'triageQueue');
    ok(q2.ok && !q2.data.items.some((i) => i.issueKey === cap.key), 'capture: it leaves the triage queue');
    ok(!(await waitingKeys(page, 'quinn-qa')).includes(cap.key), 'capture: it leaves Waiting on me (the property is deleted)');
    const errs = await errors();
    ok(errs.length === 0, `capture: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. The contractor records HL-3 step 5 (a critical step) and its video: the property lists the site engineer, and approving clears it. */
async function waitingProp() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    await call(page, 'saveSetup', { roleMap: { 'aaron-witness': 'qa' } });
    const rec = await toHold(page);
    ok(rec.results.every((r) => r === 'ok'), `prop: the contractor records HL-3 steps 3 to 5 (${rec.results.join(', ')})`);
    const listed = await waitingKeys(page, 'aaron-witness');
    ok(listed.includes('HL-3'), `prop: HL-3 is on the site engineer's Waiting on me (${listed.join(', ')})`);
    ok(!(await waitingKeys(page)).includes('HL-3'), 'prop: never on the list of the person who recorded the step');
    await page.goto(BASE + '?mock&as=aaron-witness&role=qa&view=panel&issue=HL-3', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    const wf = await call(page, 'waitingFor', { issueKey: 'HL-3' });
    ok(wf.ok && wf.data && wf.data.decision === 'witness' && wf.data.step === 5 && wf.data.mine === true, `prop: waitingFor gives the site engineer step 5 as his (${JSON.stringify(wf.ok ? wf.data : wf.error)})`);
    const witness = page.locator('.hl-step-detail button.hl-btn.primary', { hasText: /^Approve step 5$/ }).first();
    const stage5 = async () => {
      const c = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
      return c.ok ? c.data.stages.find((s) => s.seq === 5)?.status : c.error.message;
    };
    await timed('prop-witness', () => witness.click(), async () => {
      for (let i = 0; i < 40 && (await stage5()) === 'witness_pending'; i++) await page.waitForTimeout(50);
    });
    ok((await stage5()) === 'verified', `prop: the site engineer approves step 5 in the panel (${await stage5()})`);
    let gone = false;
    for (let i = 0; i < 20 && !gone; i++) {
      gone = !(await waitingKeys(page, 'aaron-witness')).includes('HL-3');
      if (!gone) await page.waitForTimeout(150);
    }
    ok(gone, 'prop: once approved, HL-3 leaves the site engineer\'s Waiting on me');
    ok((await audits(page, 'HL-3', 'waiting_prop_failed')) === 0, 'prop: no failed property write on the way');
    const errs = await errors();
    ok(errs.length === 0, `prop: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edges: a double tap on Accept, a reload mid-triage, an unknown room, and demo mode's one person. */
async function edges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    // Unknown room: refused with words the phone shows, and nothing is made.
    const before = await call(page, 'triageQueue');
    const bad = await capture(page, { room: 'Garage' });
    ok(bad.error === 'Unknown unit or room.', `edge: a capture in a room the unit does not have is refused ("${bad.error ?? bad.key}")`);
    const after = await call(page, 'triageQueue');
    ok(before.ok && after.ok && after.data.total === before.data.total, 'edge: the refused capture adds nothing to triage');

    // Demo mode, one person in every role: the index lists nobody (no self-mention), and the triage is still the QA's.
    const demo = await capture(page);
    ok(demo.key && (await waitingKeys(page)).length === 0, `edge: demo mode with one person puts no one on Waiting on me (${(await waitingKeys(page)).join(', ')})`);

    // Reload in the middle of triage: nothing was saved, the box is back, and the accept still works once.
    await panel(page, demo.key);
    await page.getByTestId('triage').waitFor();
    await page.locator('#tri-d').selectOption('electrical');
    await page.reload({ waitUntil: 'load' });
    await page.getByTestId('triage').waitFor();
    const mid = await call(page, 'getSnagChain', { issueKey: demo.key });
    ok(mid.ok && mid.data.snag.triage === 'pending' && mid.data.snag.discipline === 'plumbing', `edge: a reload mid-triage saves nothing (${mid.ok ? `${mid.data.snag.triage} ${mid.data.snag.discipline}` : mid.error.message})`);

    // Double tap on Accept: one decision, one audit row.
    await page.getByTestId('triage-accept').dblclick();
    await until(page, () => !document.querySelector('[data-testid="triage"]'), null, 5000);
    await page.waitForTimeout(600);
    const n = await audits(page, demo.key, 'triage_accepted');
    ok(n === 1, `edge: a double tap on Accept triages once (${n} triage_accepted rows)`);
    const errs = await errors();
    ok(errs.length === 0, `edge: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { captureTriage, waitingProp, edges };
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
