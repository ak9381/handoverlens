// Every SmartSnagFix persona end to end in the local preview, clicked as a person would, each to its final state
// (docs/planning USER-JOURNEYS-15DEC.md): admin, QA, contractor crew, approver, witness, owner, VP, independent fixer,
// the public, and the judge's cold path; then a 390 px pass of QA, crew and owner. Each journey checks console errors,
// dashes and middle dots in the visible words, and the click to result budget of journeys.js.
// Every check names the persona and step, and a failed one leaves a screenshot in HL_SHOTS.
// Steps another person or another channel takes (the phone app's capture, the Rovo action that sends a fixer job, the
// witness of the crew's hold points) are service calls, the way those channels reach the preview; each is said so.
// Run: k6 run e2e/k6/personas.js (HL_ONLY=qa runs one: admin, qa, crew, approver, witness, owner, vp, fixer, public,
// judge, phone, tipBack, lists, refusalKept, labor, laborEdges, oldSeed, severity, walkDrafts, ledger, setupFirstPaint). HL_SHOTS=/some/folder keeps the screenshots.
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, asRole, sendVideo, previewWait, pickPhoto, seedPhoto, sideways, bannedMarks, snap, claimWords, claimReason } from './lib.js';

const ACTIONS = ['crew-pay-step', 'crew-pay-record', 'qa-unit-open', 'qa-raise', 'qa-look-open', 'qa-triage', 'qa-recheck-send', 'qa-claim-accept', 'qa-sign', 'crew-open-item', 'crew-record', 'crew-handover', 'approver-plan', 'approver-certify', 'witness-approve', 'owner-report-send', 'owner-not-fixed', 'owner-replay-open', 'vp-trail-open', 'vp-replay-open', 'fixer-send', 'fixer-done', 'public-scan-open', 'judge-open-item', 'judge-refused', 'phone-raise', 'phone-record', 'phone-report-send', 'labor-reject', 'labor-send', 'labor-accept', 'labor-trail-open', 'qa-severity', 'approver-cure-notice', 'approver-issue-charge'];
const t = thresholds(ACTIONS);
// Reloads, role switches and the demo load are part of these journeys on purpose; the vitals budgets belong to journeys.js.
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
// Batch jobs, not taps: the demo reset and the judge's demo load (27 items) get the first screen budget.
t['action_ms{action:admin-reset}'] = ['max<3000'];
t['action_ms{action:judge-demo-load}'] = ['max<15000'];
t.judge_path_ms = ['max<180000'];
export const options = { scenarios: { personas: browserScenario({ maxDuration: '25m' }) }, thresholds: t };

import { Trend } from 'k6/metrics';
const judgePath = new Trend('judge_path_ms', true);

const PHOTO = {
  raise: seedPhoto(open, 'damp-c'),
  capture: seedPhoto(open, 'damp-b'),
  recheck: seedPhoto(open, 'opened-c'),
  owner: seedPhoto(open, 'resident-wall-stain'),
  step3: seedPhoto(open, 'pipe-e'),
  step4: seedPhoto(open, 'repair-e'),
  step5: seedPhoto(open, 'gauge-e'),
  step6: seedPhoto(open, 'membrane-e'),
  step7: seedPhoto(open, 'ponding-e'),
  step8: seedPhoto(open, 'tiles-e'),
  witness: seedPhoto(open, 'gauge-c'),
  phoneRaise: seedPhoto(open, 'damp-d'),
  phoneStep: seedPhoto(open, 'pipe-c'),
  phoneOwner: seedPhoto(open, 'resident-tile-crack'),
};
const dataUrl = (p) => `data:image/jpeg;base64,${p.buffer}`;
const CREW = '&persona=contractor&company=AquaSeal%20Contractors';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** A check that leaves a screenshot when it fails. */
async function chk(page, cond, msg) {
  ok(cond, msg);
  if (!cond) await snap(page, `fail-${msg}`);
  return !!cond;
}
/** The two checks every screen of a journey ends with: no console errors, no dash or middle dot in the words. */
async function clean(page, errors, who) {
  const marks = await bannedMarks(page);
  await chk(page, marks.length === 0, `${who}: no dash or middle dot in the visible words (${marks.join(' | ')})`);
  const e = (await errors()) ?? [];
  await chk(page, e.length === 0, `${who}: no console errors (${e.join(' | ').slice(0, 300)})`);
}
const go = (page, query) => page.goto(BASE + query, { waitUntil: 'load' });
const chain = async (page, key) => {
  const r = await call(page, 'getSnagChain', { issueKey: key });
  return r.ok ? r.data : undefined;
};
const msgText = (page) => text(page, '.hl-msg');
/** The preview's own clock (it can run ahead of this machine's), for a photo's capture time. */
const previewNow = async (page) => {
  await page.waitForFunction(() => !!window.__hlTest, { timeout: 20000 });
  return page.evaluate(() => window.__hlTest.previewNow());
};

/** The 3D tower, from whichever tab the app opens on: the Dashboard tab on its tower view, or the Tower tab. */
async function toTower(page) {
  const dash = page.locator('[data-testid="mode-overview"]');
  if ((await dash.count()) && (await dash.getAttribute('aria-selected')) !== 'true') await dash.click();
  const list = page.locator('[data-testid="view-list"][aria-pressed="true"]');
  if (await list.count()) await list.click();
  return until(page, () => !!document.querySelector('[data-testid="tower-canvas"] canvas, [data-testid="flat-grid"]'), null, 15000);
}

/** 1. Admin: the setup page, the demo seeded, the Teamwork Graph line, reset the demo. */
async function admin() {
  // &portal: the site has the contractor portal, as setup makes it with Jira Service Management (Setup checks it).
  const { context, page, errors } = await openPage(browser, '?mock&reset&portal&view=admin', '[data-testid="admin"]', { name: 'admin' });
  try {
    await chk(page, (await text(page, '#adm-demo-h')) === 'Skyline is set up', `admin: the setup page says the demo is set up ("${await text(page, '#adm-demo-h')}")`);
    const made = await page.evaluate(() => [...document.querySelectorAll('.hl-adm-checks li')].map((l) => l.className));
    await chk(page, made.length > 0 && made.every((c) => c === 'ok'), `admin: every setup part is ready (${made.join(',')})`);
    const graph = (await text(page, '[data-testid="graph-counts"]')).trim();
    await chk(page, /^In Teamwork Graph: \d+ items, \d+ contractors, \d+ decisions$/.test(graph), `admin: the Teamwork Graph line counts the demo ("${graph}")`);
    // Live 16 Dec: "27 punch items loaded" beside a graph line of 25. The Demo data line counts the items here now.
    const demoLine = await demoDataLine(page);
    await chk(page, demoLine === '27 punch items here now.' && /^In Teamwork Graph: 27 items/.test(graph), `admin: the Demo data line and the graph line count the same 27 items ("${demoLine}" / "${graph}")`);
    // Something to undo first: the crew records HL-3 step 3, then the reset puts it back.
    const up = await asRole(page, 'HL-3', 'contractor', 'uploadPhoto', { dataUrl: dataUrl(PHOTO.step3) });
    const rec = up.ok ? await asRole(page, 'HL-3', 'contractor', 'recordStage', { seq: 3, photoKey: up.data.photoKey, capturedAt: await previewNow(page), doorCode: (await chain(page, 'HL-3')).demoDoorCode }) : up;
    await chk(page, rec.ok, `admin: HL-3 step 3 recorded before the reset (${rec.ok ? 'ok' : rec.error.message})`);
    await page.getByTestId('reset-btn').click();
    await page.getByTestId('reset-confirm').waitFor();
    await timed('admin-reset', () => page.getByTestId('reset-yes').click(), () => until(page, () => /Skyline is back to its start/.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? ''), null, 20000));
    const said = await text(page, '[data-testid="setup-demodev"] .hl-msg');
    await chk(page, /^Skyline is back to its start: HL-3 is back to steps 1 and 2 recorded\. To see "Is it fixed\?", switch View as to the owner of Unit 0504\.$/.test(said.trim()), `admin: the reset says what it did ("${said}")`);
    const c = await chain(page, 'HL-3');
    await chk(page, c && c.stages.find((s) => s.seq === 3).status === 'open' && c.stages.filter((s) => s.status === 'verified').length === 2, 'admin: HL-3 is back to steps 1 and 2 recorded');
    await clean(page, errors, 'admin');
  } finally {
    await snap(page, 'admin-end');
    await context.close();
  }
}

/** The four re-check screens: photo, Not fixed, words and the failed step, Dangerous now: No (as recheck.js). */
async function notFixed(page, step, name, result) {
  await page.getByTestId('recheck-open').click();
  await page.locator('[data-testid="recheck"][data-screen="photo"]').waitFor();
  await pickPhoto(page, '[data-testid="recheck-file"]', PHOTO.recheck);
  await page.getByTestId('recheck-new').waitFor();
  await page.getByTestId('recheck-next').click();
  await page.locator('[data-testid="recheck"][data-screen="verdict"]').waitFor();
  await page.getByTestId('recheck-notfixed').click();
  await page.locator('[data-testid="recheck"][data-screen="words"]').waitFor();
  await page.getByTestId('recheck-words').fill('The outlet moved but the plate is loose and sparks when used');
  await page.locator('[data-testid="recheck-step"]').selectOption(String(step));
  await page.getByTestId('recheck-words-next').click();
  await page.locator('[data-testid="recheck"][data-screen="danger"]').waitFor();
  await timed(name, () => page.getByTestId('recheck-danger-no').click(), result);
}

/** Raises one item on the unit plan: Raise, photo, room, words, trade, Done. Returns the toast. */
async function raiseOnPlan(page, photo, words, name) {
  await page.getByTestId('plan-raise').click();
  await page.getByTestId('new-snag').waitFor();
  await pickPhoto(page, '[data-testid="walk-file"]', photo);
  await page.locator('[data-testid="new-snag"] img.hl-photo').waitFor();
  await page.locator('[data-testid="plan-rooms"] button', { hasText: 'Master bath' }).click();
  await page.locator('#st').fill(words);
  await page.locator('[data-testid="new-snag"] [data-testid="trade-plumbing"]').click();
  await timed(name, () => page.getByTestId('raise-done').click(), visible(page, '[data-testid="raise-toast"]'));
  return text(page, '[data-testid="raise-toast"]');
}

/** 2. QA engineer: tower, unit, raise from a photo, the photo read and its follow-up, triage, to the crew; a re-check
 * makes a comeback; a self-approval is refused; the sign-off on a fully proven item closes it. */
async function qa() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'qa' });
  try {
    await chk(page, await toTower(page), 'qa: the tower is on screen');
    // The unit by its key on the tower (the canvas turns, so a pointer click lands on whatever unit is there).
    await page.evaluate(() => document.querySelector('[data-testid="key-A-12-1204"]')?.focus());
    await timed('qa-unit-open', () => page.keyboard.press('Enter'), visible(page, '[data-testid="unit-view"]', 15000));
    await chk(page, /1204/.test((await page.getByTestId('unit-view').getAttribute('aria-label')) ?? ''), 'qa: a unit on the tower opens Unit 1204');
    await page.keyboard.press('Escape');

    // Raise from a photo on the unit's plan.
    await go(page, '?mock&role=qa&floor=12&flat=A-12-1204&plan=1');
    await page.getByTestId('flat-plan').waitFor();
    const toast = await raiseOnPlan(page, PHOTO.raise, 'Grout cracked along the shower tray, water on the floor after use', 'qa-raise');
    const raised = (/HL-\d+/.exec(toast) || [])[0];
    await chk(page, /^HL-\d+ went to AquaSeal Contractors/.test(toast), `qa: the raise says where the item went ("${toast}")`);
    const rc = raised && (await chain(page, raised));
    await chk(page, rc && !!rc.snag.photoKey && rc.snag.room === 'Master bath' && rc.snag.unitId === 'A-12-1204', `qa: ${raised} carries the photo, unit and room`);

    // The photo read: a capture from the phone app (its send is a service call), read, asked, answered, triaged.
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Master bath', text: 'Stain on the ceiling by the window', pointX: 0.4, pointY: 0.3, dataUrl: dataUrl(PHOTO.capture), cropDataUrl: dataUrl(PHOTO.capture) });
    const key = cap.ok ? cap.data.issueKey : '';
    await chk(page, /^HL-\d+$/.test(key), `qa: the phone capture lands (${cap.ok ? key : cap.error.message})`);
    await timed('qa-look-open', () => go(page, `?mock&role=qa&view=panel&issue=${key}`), visible(page, '[data-testid="look-card"]'));
    const card = await text(page, '[data-testid="look-card"]');
    await chk(page, /Iris, photo read \(a suggestion\)/.test(card), `qa: the photo read answer card shows, labelled a suggestion ("${card.slice(0, 120)}")`);
    const q = await text(page, '[data-testid="look-question"]');
    await chk(page, /Asked on the phone: .+\?$/.test(q), `qa: the read asks one follow-up question ("${q}")`);
    const ans = await call(page, 'lookAnswer', { issueKey: key, answer: 'yes, damp to the touch' });
    await chk(page, ans.ok && ans.data.look && ans.data.look.round === 2, 'qa: the phone answer runs the follow-up round');
    await go(page, `?mock&role=qa&view=panel&issue=${key}`);
    await page.getByTestId('look-card').waitFor();
    // The question and the answer are the thread under the raise photo (wave 2B), one line; the card asks nothing more.
    const thread = await text(page, '[data-testid="look-thread"]');
    await chk(page, thread.includes('yes, damp to the touch') && (await count(page, '[data-testid="look-question"]')) === 0, 'qa: after the round the thread under the photo shows the answer and nothing more is asked');
    await timed('qa-triage', () => page.getByTestId('triage-accept').click(), () => until(page, () => !document.querySelector('[data-testid="triage"]')));
    const tc = await chain(page, key);
    await chk(page, tc && tc.snag.triage === 'accepted' && tc.snag.woId === 'WO-113', `qa: triage accepts it onto AquaSeal's work order (${tc ? `${tc.snag.triage} ${tc.snag.woId}` : '?'})`);
    await go(page, `?mock${CREW}`);
    await page.getByTestId('contractor-queue').waitFor();
    await chk(page, (await count(page, `[data-testid="qcard-${key}"]`)) === 1 && (await count(page, `[data-testid="qcard-${raised}"]`)) === 1, `qa: both new items land in AquaSeal's queue (${key}, ${raised})`);
    await go(page, '?mock&persona=developer&role=qa');
    await page.getByTestId('building').waitFor();

    // Later: a re-check on HL-8 (proven) says Not fixed, and makes a comeback.
    await go(page, '?mock&role=qa&view=panel&issue=HL-8');
    await page.getByTestId('chain').waitFor();
    await notFixed(page, 4, 'qa-recheck-send', () => until(page, () => /came back as HL-\d+/.test(document.body.innerText)));
    const c8 = await chain(page, 'HL-8');
    await chk(page, !!(c8 && c8.cameBackAs) && (await count(page, '[data-testid="came-back"]')) === 1, `qa: Not fixed makes a comeback (${c8 ? c8.cameBackAs : '?'})`);

    // A self-approval: the one demo person recorded HL-2's pressure test as the crew and sent its video (service
    // calls), then, as the site engineer, tries to approve it. The server refuses; only a labelled demo override would continue.
    const up = await asRole(page, 'HL-2', 'contractor', 'uploadPhoto', { dataUrl: dataUrl(PHOTO.witness) });
    const rec = up.ok ? await asRole(page, 'HL-2', 'contractor', 'recordStage', { seq: 5, photoKey: up.data.photoKey, capturedAt: await previewNow(page), reading: 0.4, doorCode: (await chain(page, 'HL-2')).demoDoorCode }) : up;
    await chk(page, rec.ok, `qa: HL-2 step 5 recorded by the crew (${rec.ok ? rec.data.status : rec.error.message})`);
    await sendVideo(page, 'HL-2', 5);
    await go(page, '?mock&role=qa&view=panel&issue=HL-2');
    await page.getByTestId('decide-witness').click();
    const refused = await until(page, () => !!document.querySelector('[data-testid="demo-override"]'));
    await chk(page, refused && /yourself/.test(await msgText(page)), `qa: approving a step you recorded yourself is refused ("${await msgText(page)}")`);
    const c2 = await chain(page, 'HL-2');
    await chk(page, c2 && c2.stages.find((s) => s.seq === 5).status === 'witness_pending', 'qa: the refused step still waits for a different site engineer');

    // Compete review B 17 Dec: the locked close says "Every step needs proof first" only while a step has no proof.
    await go(page, '?mock&role=qa&view=panel&issue=HL-10');
    // The site engineer's claim card holds HL-10's one action, so no band is drawn under it.
    await page.getByTestId('chain').waitFor();
    await page.getByTestId('decide').waitFor();
    const said10 = await page.evaluate(() => /Every step needs proof first/.test(document.body.innerText));
    await go(page, '?mock&role=qa&view=panel&issue=HL-3');
    await page.getByTestId('close-snag').waitFor();
    const said3 = await page.evaluate(() => document.querySelector(`#${document.querySelector('[data-testid="close-snag"]').getAttribute('aria-describedby')}`)?.textContent ?? '');
    await chk(page, !said10 && said3 === 'Every step needs proof first.', `qa: every step of HL-10 has proof, so its close does not say proof first; HL-3's does (${said10}; "${said3}")`);

    // HL-10: QA checks the claim on the card; then the sign-off closes the fully proven item.
    await go(page, '?mock&role=qa&view=panel&issue=HL-10');
    await page.getByTestId('decide-claim').waitFor();
    // Compete review 17 Dec: Accept names its dollars, and above the allowance a reason chip comes first (two taps).
    // Compete review B 17 Dec: Accept says exactly what it pays and what stays held (beats Procore's bare Approve).
    // Slice 2: the button names what it pays; what stays held is the line beside it; the reason is asked after the tap.
    const cw = await claimWords(page);
    await chk(page, /^Accept: pays 3 seen, \$720 over allowance(; \$1,440 stays held until crew evidence)?$/.test(cw.label) && /\$1,440 for crew not seen/.test(cw.block) && (cw.block.match(/\$1,440/g) ?? []).length === 1, `qa: Accept says what it pays and the money line says what stays held, $640 once ("${cw.label}")`);
    const asked = await claimReason(page);
    await chk(page, !asked.sentEarly && (await page.evaluate(() => !!document.querySelector('[data-testid="decide-claim-why"]')?.getClientRects().length)), `qa: above the allowance Accept waits for a reason (${JSON.stringify(asked)})`);
    const backText = (await text(page, '[data-testid="decide-claim-back"]')).trim();
    await chk(page, /^Send back: \$2,160 stays held$/.test(backText), `qa: Send back says what stays held ("${backText}")`);
    await page.locator('[data-testid="decide-claim-why"] button', { hasText: 'Extra area opened' }).click();
    await chk(page, !(await page.getByTestId('decide-claim').isDisabled()), 'qa: with one reason chip Accept can go');
    await timed('qa-claim-accept', () => page.getByTestId('decide-claim').click(), () => until(page, () => /Claim on step 6 accepted: Extra area opened/.test(document.body.innerText)));
    await chk(page, /\$720 moves to proven on Pay app #1\. \$1,440 stays held until crew evidence\./.test(await page.evaluate(() => document.body.innerText)), 'qa: the answer says the $720 moved to proven and the $640 stays held');
    await chk(page, (await count(page, '[data-testid="claim-note"]')) === 0, 'qa: no second reason box after an accept that already has one');
    // Owner 15 Dec: accepting the claim over the allowance does not say who was on site; only QA's review of the crew
    // evidence clears crew above headcount (the labor journey below checks it clears).
    await go(page, '?mock&role=qa&tab=vp&list');
    await page.locator('[data-testid="vp-disc-comebacks_at_step"]').waitFor();
    await chk(page, (await count(page, '[data-testid="vp-disc-crew_above_headcount"]')) === 1, 'qa: an accepted claim alone leaves HL-10 step 6 as crew above headcount on the VP view');
    await go(page, '?mock&role=qa&view=panel&issue=HL-10');
    await page.getByTestId('decide-sign').waitFor();
    await chk(page, /^Every step is proven\. Sign and close HL-10\.$/.test(await text(page, '[data-testid="decide"] h3')), 'qa: the fully proven item waits on the sign-off card');
    // Compete review B 17 Dec: with every step proven nothing says "Every step needs proof first" (seen or read aloud).
    await chk(page, !(await page.evaluate(() => /Every step needs proof first/.test(document.body.innerText))), 'qa: a ready item never says every step needs proof first');
    await timed('qa-sign', () => page.getByTestId('decide-sign').click(), visible(page, '[data-testid="closed-sentence"]'));
    const c10 = await chain(page, 'HL-10');
    await chk(page, c10 && (c10.snag.state === 'closed' || c10.snag.state === 'signed'), `qa: the sign-off closes HL-10 (${c10 ? c10.snag.state : '?'}; "${await msgText(page)}")`);
    await clean(page, errors, 'qa');
  } finally {
    await snap(page, 'qa-end');
    await context.close();
  }
}

/** Records the next step on the contractor's open item through the record form. */
async function recordStep(page, seq, photo, { reading, name } = {}) {
  const form = page.getByTestId('record-form');
  await form.waitFor();
  await pickPhoto(page, '#sp', photo);
  await page.getByTestId('photo-stamp').waitFor();
  const useCode = page.getByTestId('door-demo-use');
  // The server keeps today's code for this unit: the field can turn into "checked today" as the item reloads.
  if ((await useCode.count()) && !(await count(page, '[data-testid="door-kept"]'))) await useCode.click({ timeout: 3000 }).catch(() => {});
  if (reading !== undefined) await page.locator('#rd').fill(String(reading));
  if (await page.locator('#mat').count()) await page.locator('#mat').fill('1');
  const btn = form.getByRole('button', { name: `Record step ${seq}` });
  const done = () => until(page, (s) => new RegExp(`Step ${s} (recorded|rejected)`).test(document.body.innerText), seq);
  if (name) await timed(name, () => btn.click(), done);
  else {
    await btn.click();
    await done();
  }
  return msgText(page);
}

/** 3. Contractor crew: queue, item, a try to close on an after photo alone (refused, missing steps named), every step
 * with a photo and reading, then handed to QA. */
async function crew() {
  const { context, page, errors } = await openPage(browser, `?mock&reset${CREW}`, '[data-testid="contractor-queue"]', { name: 'crew' });
  try {
    await timed('crew-open-item', () => page.getByTestId('qcard-HL-3').click(), visible(page, '[data-testid="record-form"]'));
    // An after photo only: the crew's portal states the refusal and names what is missing, with the procedure step.
    await go(page, `?mock&view=portal&request=DCP-3&snag=HL-3&role=contractor&company=AquaSeal%20Contractors`);
    await page.getByTestId('portal-step').waitFor();
    await pickPhoto(page, '[data-testid="portal-step"] input[type="file"]', PHOTO.step8);
    await page.getByTestId('portal-thumb').waitFor();
    const refused = await text(page, '[data-testid="portal-refused"] summary');
    await chk(page, /^Can't close HL-3 yet\. 6 steps have no proof\.$/.test(refused), `crew: with an after photo alone the close is refused, the missing steps counted ("${refused}")`);
    await page.locator('[data-testid="portal-refused"] summary').click();
    const named = await text(page, '[data-testid="portal-refused"]');
    await chk(page, /MS-WP-03/.test(named) && /step 3|Step 3|#3|3\b/.test(named), `crew: the refusal names the procedure step that is next ("${named.replace(/\s+/g, ' ').slice(0, 160)}")`);
    // The close itself, as Jira's Done asks it (requestClose): the gate refuses and lists each missing step.
    const close = await asRole(page, 'HL-3', 'contractor', 'requestClose');
    const c0 = await chain(page, 'HL-3');
    const missing = c0 ? [...new Set(c0.gate.missing.map((m) => m.stepId).filter(Boolean))] : [];
    await chk(page, close.ok && !close.data.allowed && missing.length === 6, `crew: Done is refused and the 6 missing steps are named (${missing.join(', ')})`);
    // Labor and materials, said on the record: the materials line shows when the step has one.
    // Every step, in the queue's record form, as the crew does it.
    await go(page, `?mock${CREW}`);
    await page.getByTestId('qcard-HL-3').click();
    const s3 = await recordStep(page, 3, PHOTO.step3, { name: 'crew-record' });
    await chk(page, /Step 3 recorded/.test(s3), `crew: step 3 recorded with its photo ("${s3}")`);
    const s4 = await recordStep(page, 4, PHOTO.step4);
    await chk(page, /Step 4 recorded/.test(s4), `crew: step 4 recorded ("${s4}")`);
    const s5 = await recordStep(page, 5, PHOTO.step5, { reading: 0.5 });
    await chk(page, /Step 5 recorded\. Now record its video\./.test(s5), `crew: step 5 with its reading asks for its video ("${s5}")`);
    // Its video, then the site engineer (another person) approves it; the 15 min hold runs.
    const w5 = await asRole(page, 'HL-3', 'witness', 'witnessStage', { seq: 5, decision: 'witnessed' });
    await chk(page, w5.ok, `crew: the site engineer approves step 5 (${w5.ok ? 'ok' : w5.error.message})`);
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
    await previewWait(page, 20 * MIN);
    await page.getByTestId('back-to-queue').click();
    await page.getByTestId('qcard-HL-3').click();
    const mat = await count(page, '[data-testid="record-form"] #mat');
    const s6 = await recordStep(page, 6, PHOTO.step6);
    await chk(page, /Step 6 recorded/.test(s6), `crew: step 6 recorded with crew and membrane used (${mat ? 'materials line shown' : 'no materials line'}; "${s6}")`);
    const s7 = await recordStep(page, 7, PHOTO.step7, { reading: 0.02 });
    await chk(page, /Step 7 recorded/.test(s7), `crew: step 7 ponding test recorded ("${s7}")`);
    const w7 = await asRole(page, 'HL-3', 'witness', 'witnessStage', { seq: 7, decision: 'witnessed' });
    if (!w7.ok && /measure/i.test(w7.error.message)) await asRole(page, 'HL-3', 'witness', 'witnessStage', { seq: 7, decision: 'witnessed', measuredQty: 40 });
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
    await previewWait(page, 25 * HOUR);
    await page.getByTestId('back-to-queue').click();
    await page.getByTestId('qcard-HL-3').click();
    await timed('crew-handover', async () => { await recordStep(page, 8, PHOTO.step8); }, () => until(page, () => /Every step is recorded|Ready to sign|waits for (QA|the witness)/i.test(document.body.innerText)));
    const c = await chain(page, 'HL-3');
    const left = c ? c.stages.filter((s) => s.status !== 'verified').map((s) => `${s.seq}:${s.status}`) : [];
    await chk(page, c && c.snag.state === 'chain_complete', `crew: every step proven, HL-3 is handed to QA to sign (${c ? c.snag.state : '?'}; not verified: ${left.join(', ') || 'none'})`);
    await clean(page, errors, 'crew');
  } finally {
    await snap(page, 'crew-end');
    await context.close();
  }
}

/** 4. Approver / costing engineer: approve a fix plan; the bills tab certifies what is proven and holds what is not. */
async function approver() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&view=panel&issue=HL-17', '[data-testid="chain"]', { name: 'approver' });
  try {
    await page.getByTestId('decide-plan').waitFor();
    await chk(page, /^Approve the fix plan from MS-WP-03\.$/.test(await text(page, '[data-testid="decide"] h3')), 'approver: the plan waits on the approver as the decision card');
    const steps = await count(page, '[data-testid="decide-plan-steps"] li');
    await chk(page, steps === 8, `approver: the plan's steps are on the card (${steps})`);
    // Lane D (D4): the plan is the rail at large size: a proof glyph per cell (video checks on 5 and 7), the wall beside it, all hollow.
    const rail = await page.evaluate(() => ({ video: [...document.querySelectorAll('[data-testid="decide-plan-steps"] li')].filter((li) => /video check/.test(li.getAttribute('aria-label') ?? '')).length, wall: !!document.querySelector('[data-testid="decide"] [data-testid="wall-section"]') }));
    await chk(page, rail.video >= 1 && rail.wall, `approver: the plan is drawn as a rail with the wall beside it (${JSON.stringify(rail)})`);
    await timed('approver-plan', () => page.getByTestId('decide-plan').click(), () => until(page, () => /The plan is approved|one-person mode|yourself/i.test(document.body.innerText)));
    if (await page.getByTestId('demo-override').count()) await page.getByTestId('demo-override').click();
    const c = await chain(page, 'HL-17');
    await chk(page, c && c.plan.status === 'approved' && c.stages[0].status === 'open', `approver: the plan is approved and step 1 opens for the crew (${c ? c.plan.status : '?'})`);
    await go(page, '?mock&role=approver&tab=bills&lines');
    await page.getByTestId('ra-totals').waitFor();
    const totals = await text(page, '[data-testid="ra-totals"]');
    await chk(page, /Ready to certify \$\d[\d,]*; (Pay app #1 )?[Hh]eld \$\d[\d,]*/.test(totals), `approver: the bill shows what is certifiable and what is held ("${totals}")`);
    await page.getByTestId('bill-WO-113').waitFor();
    if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
    await page.getByTestId('ra-sheet').waitFor();
    await page.getByTestId('ra-RA-1').click();
    await page.getByTestId('ra-certify').waitFor();
    await timed('approver-certify', () => page.getByTestId('ra-certify').click(), visible(page, '[data-testid="ra-page"]'));
    const st = await text(page, '[data-testid="ra-status"]');
    await chk(page, /Certified by .* Read only\./.test(st), `approver: Pay app #1 is certified ("${st}")`);
    const held = await text(page, '[data-testid="bill-check"]');
    const w = /held \$([\d,]+)/i.exec(held);
    await chk(page, !!w && w[1] !== '0', `approver: the certified pay app still holds the unproven amount (${w ? w[0] : 'no held line'})`);
    await clean(page, errors, 'approver');
  } finally {
    await snap(page, 'approver-end');
    await context.close();
  }
}

/** 5. Site engineer: a critical step recorded by the crew with its video, approved by a different person. */
async function witness() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'witness' });
  try {
    // HL-2's crew records step 5, the pressure test, and sends its video (another person, as service calls).
    const up = await asRole(page, 'HL-2', 'contractor', 'uploadPhoto', { dataUrl: dataUrl(PHOTO.witness) });
    const rec = up.ok ? await asRole(page, 'HL-2', 'contractor', 'recordStage', { seq: 5, photoKey: up.data.photoKey, capturedAt: await previewNow(page), reading: 0.4, doorCode: (await chain(page, 'HL-2')).demoDoorCode }) : up;
    await chk(page, rec.ok && rec.data.status === 'witness_pending', `witness: HL-2 step 5 waits for its video check (${rec.ok ? rec.data.status : rec.error.message})`);
    await sendVideo(page, 'HL-2', 5);
    await go(page, '?mock&as=aaron-witness&role=qa&view=panel&issue=HL-2');
    await page.getByTestId('decide-witness').waitFor();
    await chk(page, /^Check the video of step 5\.$/.test(await text(page, '[data-testid="decide"] h3')), `witness: the video check is the decision card ("${await text(page, '[data-testid="decide"] h3')}")`);
    await chk(page, (await count(page, '[data-testid="decide-frames"] li')) === 6, 'witness: the 6 frames sit on the card');
    await page.getByTestId('inspect-5').waitFor();
    await timed('witness-approve', () => page.getByTestId('decide-witness').click(), () => until(page, () => /Step 5 approved|yourself|different person/.test(document.body.innerText)));
    const said = await msgText(page);
    await chk(page, /Step 5 approved/.test(said), `witness: a different person approves step 5 ("${said}")`);
    const c = await chain(page, 'HL-2');
    await chk(page, c && c.stages.find((s) => s.seq === 5).status === 'verified', 'witness: step 5 is proven');
    await clean(page, errors, 'witness');
  } finally {
    await snap(page, 'witness-end');
    await context.close();
  }
}

/** 6. Owner: home, report a new problem, see its status, say a repair is not fixed (and another is), Watch the repair. */
async function owner() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-05-0504', '[data-testid="tenant-home"]', { name: 'owner' });
  try {
    // 16 Dec (beats the PlanRadar and Buildertrend homeowner portals, which are text lists): the owner's home leads
    // with proof. Their unit plan with a pin per problem, then each problem's photos on one slider (before against
    // after), the status in one sentence. The words and the history wait behind What happened.
    await page.locator('[data-testid="tfixed-slider-HL-8"] [data-testid="ba-after"] img').waitFor();
    const proof = await page.evaluate(() => {
      const box = (s) => document.querySelector(s)?.getBoundingClientRect();
      const card = document.querySelector('[data-testid="tsnag-HL-8"]');
      const [plan, pin, slider, line] = [box('[data-testid="tenant-plan"] img'), box('[data-testid="tpin-HL-8"]'), box('[data-testid="tfixed-slider-HL-8"]'), box('[data-testid="tsnag-HL-8"] .hl-ps-signed')];
      return {
        planFirst: !!plan && !!slider && plan.bottom <= slider.top, pinOn: !!pin && !!plan && pin.left >= plan.left - 30 && pin.right <= plan.right + 30 && pin.top >= plan.top - 40 && pin.bottom <= plan.bottom + 10,
        photosFirst: card.firstElementChild?.getAttribute('data-testid') === 'tproof-HL-8' && !!line && slider.bottom <= line.top,
        imgs: card.querySelectorAll('[data-testid="tfixed-slider-HL-8"] img').length, tags: [...card.querySelectorAll('.hl-ba-tag')].map((t) => t.textContent).join(' / '),
        sentence: card.querySelector('.hl-ps-signed')?.textContent.trim() ?? '', words: card.querySelectorAll('.desc, .hl-timeline, .hl-ps-meta').length, pinTap: Math.min(pin?.width ?? 0, pin?.height ?? 0),
        firstScreen: !!slider && slider.top < innerHeight,
      };
    });
    await chk(page, proof.planFirst && proof.pinOn, `owner: the unit plan with their pin leads the home (plan first ${proof.planFirst}, pin on it ${proof.pinOn})`);
    await chk(page, proof.photosFirst && proof.imgs === 2 && proof.tags === 'Before the repair / After the repair' && proof.firstScreen, `owner: each item shows its before and after photos first, on a slider (${proof.imgs} photos, "${proof.tags}")`);
    await chk(page, /^Repaired, and signed off by an independent checker on [A-Z][a-z]{2} \d{1,2}, \d{4}\.$/.test(proof.sentence) && proof.words === 0, `owner: the status is one sentence, and the words and history wait behind a tap ("${proof.sentence}", ${proof.words} text blocks shown)`);
    await page.getByTestId('tfixed-slider-HL-8-handle').focus();
    await page.keyboard.press('ArrowRight');
    await chk(page, (await page.getByTestId('tfixed-slider-HL-8').getAttribute('data-split')) === '55', 'owner: the slider moves with the arrow keys (more of the before photo)');
    await page.getByTestId('tmore-HL-8').click();
    await chk(page, /TV outlet on the wrong wall/.test(await text(page, '[data-testid="tsnag-HL-8"] .desc')) && (await count(page, '[data-testid="tsnag-HL-8"] .hl-timeline li')) > 0, 'owner: What happened opens the words and the dated history');
    await page.getByTestId('tmore-HL-8').click();
    await page.getByTestId('tpin-HL-8').click();
    await chk(page, await until(page, () => { const r = document.querySelector('[data-testid="tsnag-HL-8"]').getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight / 2; }, null, 4000), 'owner: a tap on the pin brings that problem and its photos into view');
    await page.getByTestId('tenant-report-open').click();
    await page.locator('[data-testid="tenant-report"] .hl-chips button').first().click();
    await page.locator('#t-desc').fill('A crack runs across the floor tile in front of the closet');
    await page.getByTestId('tenant-danger-no').click();
    await pickPhoto(page, '#t-photo', PHOTO.owner);
    await page.locator('img[alt="Your photo"]').waitFor();
    await timed('owner-report-send', () => page.getByTestId('tenant-report-submit').click(), visible(page, '.hl-msg.success'));
    const ref = ((await text(page, '.hl-msg.success')).match(/HL-\d+/) || [])[0];
    await chk(page, !!ref && (await count(page, `[data-testid="tsnag-${ref}"]`)) === 1, `owner: the report is logged and listed (${ref})`);
    const status = await text(page, `[data-testid="tsnag-${ref}"]`);
    await chk(page, /\S/.test(status) && !/undefined|null/.test(status), `owner: the new report shows its status ("${status.replace(/\s+/g, ' ').slice(0, 120)}")`);
    // HL-8, proven: the owner says it is not fixed, with what they still see.
    await page.getByTestId('tfixed-no-HL-8').click();
    await page.locator('[data-testid="tfixed-HL-8"] textarea').fill('The outlet still sparks when the TV is plugged in');
    await timed('owner-not-fixed', () => page.getByTestId('tfixed-no-send-HL-8').click(), visible(page, '[data-testid="tfixed-back-HL-8"]'));
    await chk(page, /back on the list/.test(await text(page, '[data-testid="tfixed-back-HL-8"]')), `owner: Not fixed reopens HL-8 ("${await text(page, '[data-testid="tfixed-back-HL-8"]')}")`);
    // Watch the repair of HL-8, from its card.
    const more = page.locator('[data-testid="tsnag-HL-8"] .hl-ps-more');
    if (await more.count()) await more.click();
    await timed('owner-replay-open', () => page.locator('[data-testid="tsnag-HL-8"] [data-testid="replay-open"]').first().click(), visible(page, '[data-testid="replay"]', 15000));
    const rp = await call(page, 'getItemReplay', { issueKey: 'HL-8' });
    await chk(page, rp.ok && rp.data.events.length > 3 && (await count(page, '[data-testid="replay-caption"]')) === 1, `owner: Watch the repair plays HL-8 (${rp.ok ? `${rp.data.events.length} events` : rp.error.message})`);
    await page.keyboard.press('Escape');
    // Another home, another proven repair: the owner says yes.
    await go(page, '?mock&persona=tenant&unit=A-20-2004');
    await page.getByTestId('tfixed-yes-HL-18').click();
    const yes = await until(page, () => !!document.querySelector('[data-testid="tfixed-done-HL-18"]'));
    await chk(page, yes, `owner: Yes on HL-18 is kept with its date ("${await text(page, '[data-testid="tsnag-HL-18"]')}")`);
    await clean(page, errors, 'owner');
  } finally {
    await snap(page, 'owner-end');
    await context.close();
  }
}

/** 7. VP: the VP view, an item's trail, the 2 day waiting rule, Watch the repair on the HL-14 to HL-19 comeback. */
async function vp() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { name: 'vp' });
  try {
    const nums = await count(page, '[data-testid="vp-strip"] [data-testid^="vp-num-"]');
    await chk(page, nums >= 4, `vp: the VP view shows its numbers (${nums})`);
    await timed('vp-trail-open', () => page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-key-HL-19"]').click(), visible(page, '.hl-drawer [data-testid="trail-block"]'));
    const trail = await text(page, '.hl-drawer [data-testid="trail-block"]');
    await chk(page, /HL-14/.test(trail) && /HL-19/.test(trail), 'vp: the trail links HL-19 back to HL-14');
    await timed('vp-replay-open', () => page.locator('.hl-drawer [data-testid="trail-block"] [data-testid="replay-open"]').first().click(), visible(page, '[data-testid="replay"]', 15000));
    await until(page, () => /of HL-/.test(document.querySelector('#hl-replay-h')?.textContent ?? ''), null, 10000);
    const h = await text(page, '[data-testid="replay"] h3');
    await chk(page, /HL-19/.test(h), `vp: Watch the repair plays the comeback chain ("${h}")`);
    await page.keyboard.press('Escape');
    // The waiting rule: a decision left more than 2 days shows as a finding. A fresh phone capture waits on QA triage.
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1203', room: 'Kitchen', text: 'Cabinet door hangs crooked', dataUrl: dataUrl(PHOTO.capture) });
    const key = cap.ok ? cap.data.issueKey : 'none';
    const waits = async () => {
      await go(page, '?mock&role=qa&tab=vp&list');
      await page.getByTestId('vp-discrepancies').waitFor();
      return (await text(page, '[data-testid="vp-disc-waiting_review"]')).replace(/\s+/g, ' ');
    };
    const before = await waits();
    await chk(page, !before.includes(`${key} `), `vp: ${key}, waiting an hour, is not out of line yet ("${before.slice(0, 140)}")`);
    await previewWait(page, 2 * DAY + HOUR);
    const after = await waits();
    await chk(page, after.includes(`${key} report waits on review by the site engineer`), `vp: after 2 days the waiting rule lists ${key} ("${after.slice(0, 200)}")`);
    await clean(page, errors, 'vp');
  } finally {
    await snap(page, 'vp-end');
    await context.close();
  }
}

/** 8. Independent fixer: the owner's job with its photo, a price, the owner's pick, a photo of the finished work, Done; QA has it. */
async function fixer() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="building"], [data-testid="tenant-home"], [data-testid="start"]', { name: 'fixer' });
  try {
    // The owner reports a leak with a photo, then asks Rovo for a fixer from that item (the tenant report and the
    // send-fixer-request action, service calls here).
    const own = await call(page, 'tenantRaiseSnag', { room: 'Kitchen', description: 'Water drips under the kitchen sink', dataUrl: dataUrl(PHOTO.owner) });
    const item = own.ok ? own.data.ref : '';
    await chk(page, !!item, `fixer: the owner's report is logged (${own.ok ? item : own.error.message})`);
    const sent = await call(page, 'sendFixerRequest', { trade: 'plumber', zip: '78701', defect: 'Water drips under the kitchen sink', area: 'Kitchen sink cabinet', photoRead: 'Water drops on the trap under a kitchen sink.', issueKey: item });
    const jobId = sent.ok && sent.data.sent ? sent.data.jobId : '';
    const key = jobId ? `${jobId}-1` : '';
    await chk(page, !!key, `fixer: the job reaches the nearest fixers (${sent.ok ? JSON.stringify(sent.data).slice(0, 120) : sent.error.message})`);
    await go(page, `?mock&view=portal&request=${key}`);
    await page.getByTestId('fixer-job').waitFor();
    await chk(page, /Water drips under the kitchen sink/.test(await text(page, '[data-testid="job-defect"]')), 'fixer: the job says what the homeowner sees');
    await chk(page, await until(page, () => (document.querySelector('[data-testid="job-photo"]')?.naturalWidth ?? 0) > 0), "fixer: the job shows the owner's photo of the problem");
    await page.getByTestId('job-price').fill('180');
    await page.getByTestId('job-date').fill('2030-01-05');
    await timed('fixer-send', () => page.getByTestId('job-send').click(), visible(page, '[data-testid="job-status"]'));
    await chk(page, /\$180, from 2030-01-05/.test(await text(page, '[data-testid="job-status"]')), `fixer: the price and date are sent ("${await text(page, '[data-testid="job-status"]')}")`);
    await chk(page, (await count(page, '[data-testid="job-done"]')) === 0, 'fixer: no Done before the owner picks this fixer');
    // The owner picks this fixer (the pick-fixer action, a service call), and the fixer opens the job again.
    const quoted = await call(page, 'fixerReplies', { jobId });
    const name = quoted.ok ? quoted.data.rows.find((r) => r.status === 'quoted')?.fixer : undefined;
    const picked = name ? await call(page, 'pickFixer', { jobId, fixer: name }) : quoted;
    await chk(page, picked.ok, `fixer: the owner picks ${name} (${picked.ok ? 'ok' : picked.error.message})`);
    await go(page, `?mock&view=portal&request=${key}`);
    await page.getByTestId('job-finish').waitFor();
    await chk(page, (await count(page, '[data-testid="fixer-job"] input[type="file"]')) > 0, 'fixer: after the pick the fixer can add a photo of the finished work');
    // Done with no photo: the server refuses, in words.
    await page.getByTestId('job-done').click();
    await chk(page, await until(page, () => /Add a photo of the finished work first\./.test(document.querySelector('[data-testid="job-finish"]')?.innerText ?? '')), `fixer: Done without a photo is refused ("${await text(page, '[data-testid="job-finish"]')}")`);
    // A photo, then a reload mid job: the job still waits for its Done, and the photo is taken again.
    await pickPhoto(page, '[data-testid="job-finished-file"]', PHOTO.step8);
    await page.getByTestId('job-finished-preview').waitFor();
    await page.reload({ waitUntil: 'load' });
    await page.getByTestId('job-finish').waitFor();
    await chk(page, (await count(page, '[data-testid="job-finished-preview"]')) === 0 && /You were chosen/.test(await text(page, '[data-testid="job-status"]')), 'fixer: a reload mid job keeps the job open for Done');
    await pickPhoto(page, '[data-testid="job-finished-file"]', PHOTO.step8);
    await page.getByTestId('job-finished-preview').waitFor();
    await snap(page, 'fixer-done-step');
    // A double tap on Done records it once.
    await timed('fixer-done', () => page.evaluate(() => { const b = document.querySelector('[data-testid="job-done"]'); b.click(); b.click(); }), visible(page, '[data-testid="job-finished-photo"]'));
    const status = await text(page, '[data-testid="job-status"]');
    await chk(page, status.startsWith(`Done. The site engineer checks ${item} and signs.`), `fixer: Done hands ${item} to QA ("${status}")`);
    await chk(page, (await count(page, '[data-testid="job-done"]')) === 0, 'fixer: no second Done after the job is done');
    // QA's side (a service call as the site team): the item's thread has the fixer's Done once, and the item is not closed.
    await call(page, 'setPersonaView', { persona: 'developer' });
    const thread = await call(page, 'getItemThread', { issueKey: item });
    const dones = thread.ok ? thread.data.rows.filter((r) => r.action === 'fixer_done').length : -1;
    await chk(page, dones === 1, `fixer: ${item}'s thread says the fixer finished, once (${dones})`);
    const c = await chain(page, item);
    await chk(page, c && !['signed', 'closed'].includes(c.snag.state), `fixer: the fixer never closes ${item} (${c?.snag.state})`);
    // 390 px: the done job fits a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'load' });
    await page.getByTestId('job-finished-photo').waitFor();
    const side = await sideways(page);
    await chk(page, side.scroll <= 0, `fixer: no sideways scroll at 390 px (${side.scroll} px ${side.wide.join(', ')})`);
    await clean(page, errors, 'fixer');
  } finally {
    await snap(page, 'fixer-end');
    await context.close();
  }
}

/** 9. The public: a photo, its read, the fixers near them. The preview's nearest thing is the site's Rovo scan draft. */
async function publicPerson() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&as=visitor', '[data-testid="building"], [data-testid="tenant-home"], [data-testid="start"]', { name: 'public' });
  try {
    // Note: the no sign-in "Get help with a problem at home" door (photo, read, fixers) lives in the phone app and the
    // Worker routes, not in this preview, so it is not checked here.
    // The same chain for a signed-in site: Rovo read a photo; the raise card shows the read and who can fix it.
    await go(page, '?mock&reset&role=qa&scan=plumbing&tab=site');
    await page.getByTestId('raise-card').waitFor();
    const raise = page.locator('[data-testid="raise-card"] [data-testid="raise-open"]');
    await chk(page, (await count(page, '[data-testid="scan-draft"]')) === 1, `public: the photo read shows as the scan draft ("${await text(page, '[data-testid="scan-draft"]')}")`);
    await timed('public-scan-open', () => raise.click(), visible(page, '[data-testid="who-can-fix"]'));
    const list = await count(page, '[data-testid="who-can-fix"] input[type="radio"], [data-testid="who-can-fix"] [role="radio"], [data-testid="who-can-fix"] li');
    await chk(page, list > 0, `public: the fixers near the home are listed (${list})`);
    await clean(page, errors, 'public');
  } finally {
    await snap(page, 'public-end');
    await context.close();
  }
}

/** 10. The judge, cold: a fresh site, Try the demo, the tip, the item, the refused close: under 3 minutes of clicks. */
async function judge() {
  const t0 = Date.now();
  const { context, page, errors } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'judge' });
  try {
    await timed('judge-demo-load', () => page.getByTestId('try-demo').click(), visible(page, '[data-testid="start-here"]', 20000));
    const tip = await text(page, '[data-testid="start-here"]');
    await chk(page, /Try to close HL-3/.test(tip), `judge: the tip says where to start ("${tip.replace(/\s+/g, ' ')}")`);
    await timed('judge-open-item', () => page.getByTestId('start-open').click(), visible(page, '.hl-drawer [data-testid="chain"]'));
    // The tip says "Try to close HL-3": the item opens as the site engineer, who has Sign and close, and the switcher says so.
    const close = page.locator('.hl-drawer [data-testid="close-snag"]');
    await chk(page, await until(page, () => document.querySelectorAll('.hl-drawer [data-testid="close-snag"]').length === 1), 'judge: the item the tip opens offers Sign and close');
    const role = (await text(page, '[data-testid="demo-pill-open"]')).trim();
    const note = (await text(page, '[data-testid="demo-role-note"]')).trim();
    await chk(page, /Site engineer/.test(role) && note === 'You are the site engineer, who signs and closes.', `judge: the role switcher says the tip switched to the site engineer ("${note}", "${role}")`);
    const wow = (tip.match(/Try to close (HL-\d+)/) ?? [])[1];
    await timed('judge-refused', () => close.click(), visible(page, '[data-testid="gate-rules"]'));
    // The refusal is the server's gate: requestClose logged it on the item's thread.
    const thread = await call(page, 'getItemThread', { issueKey: wow });
    await chk(page, thread.ok && thread.data.rows.some((r) => r.action === 'close_refused'), `judge: the gate refused the close and logged it on ${wow}`);
    const rules = await page.evaluate(() => [...document.querySelectorAll('[data-testid="gate-rules"] li')].map((l) => l.innerText.replace(/\s+/g, ' ')));
    await chk(page, rules.length > 0 && rules.some((r) => /photo|step/i.test(r)), `judge: the refused close lists what it needs (${rules.join(' | ')})`);
    const ms = Date.now() - t0;
    judgePath.add(ms);
    await chk(page, ms < 180000, `judge: the wow is reached in under 3 minutes (${Math.round(ms / 1000)} s)`);
    await snap(page, 'judge-wow');
    await clean(page, errors, 'judge');
  } finally {
    await snap(page, 'judge-end');
    await context.close();
  }
}

/** The 390 px pass: QA raises on the plan, the crew records a step, the owner reports. */
async function phone() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1', '[data-testid="flat-plan"]', { width: 390, height: 844, name: 'phone' });
  try {
    const toast = await raiseOnPlan(page, PHOTO.phoneRaise, 'Silicone missing at the base of the shower screen', 'phone-raise');
    await chk(page, /^HL-\d+ went to /.test(toast), `phone qa: raised at 390 px ("${toast}")`);
    let side = await sideways(page);
    await chk(page, side.scroll <= 0, `phone qa: no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    await clean(page, errors, 'phone qa');

    await go(page, `?mock${CREW}`);
    await page.getByTestId('qcard-HL-3').click();
    const s3 = await recordStep(page, 3, PHOTO.phoneStep, { name: 'phone-record' });
    await chk(page, /Step 3 recorded/.test(s3), `phone crew: step 3 recorded at 390 px ("${s3}")`);
    side = await sideways(page);
    await chk(page, side.scroll <= 0, `phone crew: no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    await clean(page, errors, 'phone crew');

    await go(page, '?mock&persona=tenant&unit=A-12-1204');
    await page.getByTestId('tenant-report-open').click();
    await page.locator('[data-testid="tenant-report"] .hl-chips button').first().click();
    await page.locator('#t-desc').fill('Paint is peeling off the ceiling above the bed');
    await page.getByTestId('tenant-danger-no').click();
    await pickPhoto(page, '#t-photo', PHOTO.phoneOwner);
    await page.locator('img[alt="Your photo"]').waitFor();
    await timed('phone-report-send', () => page.getByTestId('tenant-report-submit').click(), visible(page, '.hl-msg.success'));
    await chk(page, /HL-\d+/.test(await text(page, '.hl-msg.success')), 'phone owner: the report is logged at 390 px');
    side = await sideways(page);
    await chk(page, side.scroll <= 0, `phone owner: no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    await clean(page, errors, 'phone owner');
  } finally {
    await snap(page, 'phone-end');
    await context.close();
  }
}

/**
 * 12. The start tip in a browser that ran the demo before (live 15 Dec it never showed for Builder or QA):
 * an older run's flag and an item opened from the list do not hide it on the next visit; once used it stays away, and a
 * demo reset on the setup page brings it back.
 */
async function tipBack() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'tip-back' });
  const tip = () => page.locator('[data-testid="start-here"]').waitFor({ timeout: 8000 }).then(() => true, () => false);
  try {
    // An older run: the flag it left, and an item opened by its link, not from the tip.
    await page.evaluate(() => localStorage.setItem('hl-start-dismissed', '1'));
    await go(page, '?mock&role=qa&snag=HL-10');
    await page.locator('.hl-drawer [data-testid="chain"]').waitFor();
    for (const role of ['qa', 'approver']) {
      await go(page, `?mock&role=${role}`);
      await page.getByTestId('building').waitFor();
      await chk(page, await tip(), `tip: the start tip shows on the landing as ${role} in a browser with an older run`);
    }
    await page.getByTestId('start-hide').click();
    await go(page, '?mock&role=qa');
    await page.getByTestId('building').waitFor();
    await page.waitForTimeout(800);
    await chk(page, (await count(page, '[data-testid="start-here"]')) === 0, 'tip: once hidden it stays away on the next visit');
    await go(page, '?mock&view=admin');
    await page.getByTestId('reset-btn').click();
    await page.getByTestId('reset-confirm').waitFor();
    await page.getByTestId('reset-yes').click();
    await until(page, () => /Skyline is back to its start/.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? ''), null, 20000);
    await go(page, '?mock&role=qa');
    await page.getByTestId('building').waitFor();
    await chk(page, await tip(), 'tip: after a demo reset the start tip shows again');
    await clean(page, errors, 'tip');
  } finally {
    await snap(page, 'tip-end');
    await context.close();
  }
}

// Forge storage's list indexes trail a write (live 15 Dec): the preview plays that with ?indexlag, list reads 1.5 s behind.
const LAG = '&indexlag=1500';
/**
 * 13. Lists after a write, with storage lists lagging as on the live site: the raised item's pin and count on the open
 * plan, Sign and close and a triaged report leave the waiting lists at once, the owner's new report joins the list,
 * and a repair said not fixed no longer says Proven. None needs a reload or a tab switch.
 */
async function lists() {
  const { context, page, errors } = await openPage(browser, `?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1${LAG}`, '[data-testid="flat-plan"]', { name: 'lists' });
  const pins = '[data-testid="flat-plan"] [data-testid^="pin-HL-"]';
  try {
    const before = await count(page, pins);
    await raiseOnPlan(page, PHOTO.raise, 'Grout cracked along the shower tray, water on the floor after use', 'lists-raise');
    const shown = await until(page, ([sel, n]) => document.querySelectorAll(sel).length > n, [pins, before], 6000);
    await chk(page, shown, `lists: the raised item's pin shows on the open plan without reopening it (${before} before, ${await count(page, pins)} now)`);
    // The site engineer signs HL-10 from the team's list (QA accepted its claim first, a service call).
    const acc = await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry the tiles up' });
    await chk(page, acc.ok, `lists: QA accepted HL-10's claim (${acc.ok ? 'ok' : acc.error.message})`);
    await go(page, `?mock&as=sam-engineer&role=qa${LAG}`);
    const mine = '[data-testid="approvals"]';
    // The sheet at rest holds no rows (slice 1): the list is behind "See all" in the title block.
    await page.getByTestId('view-list').click();
    await page.locator(mine).waitFor();
    await chk(page, /HL-10/.test(await text(page, mine)), 'lists: Sign and close HL-10 waits on the site engineer');
    await page.locator(`${mine} .hl-wait-row`, { hasText: 'HL-10' }).first().click();
    await page.locator('.hl-drawer [data-testid="decide-sign"]').waitFor();
    await page.locator('.hl-drawer [data-testid="decide-sign"]').click();
    await page.locator('.hl-drawer [data-testid="closed-sentence"]').waitFor();
    // The team list keeps HL-10's next decision (the approver's who pays); its sign-off row is what leaves.
    const signRow = (sel) => [...document.querySelectorAll(`${sel} .hl-wait-row`)].some((r) => /HL-10/.test(r.innerText) && /Sign/i.test(r.innerText));
    const gone = await until(page, (sel) => ![...document.querySelectorAll(`${sel} .hl-wait-row`)].some((r) => /HL-10/.test(r.innerText) && /Sign/i.test(r.innerText)), mine, 1000);
    await chk(page, gone, `lists: after Sign and close, HL-10's sign-off leaves the waiting list at once ("${(await text(page, mine)).replace(/\s+/g, ' ').slice(0, 120)}")`);
    await page.waitForTimeout(3000);
    await chk(page, !(await page.evaluate(signRow, mine)), 'lists: and it does not come back when the lists read again');
    // QA triages a phone capture from the team's list.
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1203', room: 'Kitchen', text: 'Cabinet door hangs crooked', dataUrl: dataUrl(PHOTO.capture) });
    const key = cap.ok ? cap.data.issueKey : 'none';
    await go(page, `?mock&role=qa&tab=site${LAG}`);
    const team = '[data-testid="approvals"]';
    await page.locator(team).waitFor();
    await chk(page, (await text(page, team)).includes(key), `lists: ${key} waits on QA triage`);
    await page.locator(`${team} .hl-wait-row`, { hasText: key }).first().click();
    await page.locator('.hl-drawer [data-testid="triage-accept"]').waitFor();
    await page.locator('.hl-drawer [data-testid="triage-accept"]').click();
    await until(page, () => !document.querySelector('.hl-drawer [data-testid="triage-accept"]'), null, 5000);
    const out = await until(page, ([sel, k]) => !(document.querySelector(sel)?.innerText ?? '').includes(k), [team, key], 1000);
    await chk(page, out, `lists: the triaged ${key} leaves the triage list at once`);
    await clean(page, errors, 'lists');
    // The owner: a new report joins "Your problems"; a repair said not fixed reads Reopened, not Proven.
    await go(page, `?mock&persona=tenant&unit=A-05-0504${LAG}`);
    await page.getByTestId('tenant-home').waitFor();
    const cards = await count(page, '[data-testid^="tsnag-"]');
    await page.getByTestId('tenant-report-open').click();
    await page.locator('[data-testid="tenant-report"] .hl-chips button').first().click();
    await page.locator('#t-desc').fill('A crack runs across the floor tile in front of the closet');
    await page.getByTestId('tenant-danger-no').click();
    await page.getByTestId('tenant-report-submit').click();
    await page.locator('.hl-msg.success').waitFor();
    const ref = ((await text(page, '.hl-msg.success')).match(/HL-\d+/) || [])[0];
    const listed = await until(page, (r) => !!document.querySelector(`[data-testid="tsnag-${r}"]`), ref, 7000);
    await chk(page, listed, `owner lists: the new report ${ref} joins the list without a reload (${cards} cards before)`);
    await page.getByTestId('tfixed-no-HL-8').click();
    await page.locator('[data-testid="tfixed-HL-8"] textarea').fill('The outlet still sparks when the TV is plugged in');
    await page.getByTestId('tfixed-no-send-HL-8').click();
    await page.locator('[data-testid="tfixed-back-HL-8"]').waitFor();
    const chip = (await text(page, '[data-testid="tsnag-HL-8"] .hl-ps-head .hl-tag')).trim();
    await chk(page, chip === 'Came back', `owner lists: HL-8 said not fixed reads Reopened, not Proven, beside "We reopened it" ("${chip}")`);
    await clean(page, errors, 'owner lists');
  } finally {
    await snap(page, 'lists-end');
    await context.close();
  }
}

/** 14. The refused close stays red while the page lays out again (Rovo chat opening narrows it) and after Ask SmartSnagFix. */
async function refusalKept() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&snag=HL-3', '.hl-drawer [data-testid="chain"]', { width: 1480, height: 900, name: 'refusal' });
  const red = () => page.evaluate(() => /\brefused\b/.test(document.querySelector('[data-testid="gate"]')?.className ?? '') && !!document.querySelector('[data-testid="gate-rules"]'));
  try {
    await page.locator('.hl-drawer [data-testid="close-snag"]').click();
    await page.locator('[data-testid="gate-rules"]').waitFor();
    await page.setViewportSize({ width: 1060, height: 900 });
    await page.locator('[data-testid="gate-ask"]').click();
    await page.waitForTimeout(9000);
    await chk(page, await red(), 'refusal: after Ask SmartSnagFix, a narrower page and 9 s the refusal card is still red');
    await page.reload({ waitUntil: 'load' });
    await page.locator('.hl-drawer [data-testid="gate"]').waitFor();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="gate-rules"]'), null, 5000), 'refusal: the panel drawn again (a remount) still shows the refusal');
    await page.locator('[data-testid="steps"] .hl-tile button').first().click();
    await chk(page, !(await red()), 'refusal: a click elsewhere in the panel still takes it back to held');
    await clean(page, errors, 'refusal');
  } finally {
    await snap(page, 'refusal-end');
    await context.close();
  }
}

const PORTAL10 = '?mock&view=portal&request=DCP-10&snag=HL-10&role=contractor&company=AquaSeal%20Contractors';
const CREW_PHOTO = { a: seedPhoto(open, 'muster-e'), b: seedPhoto(open, 'muster2-e'), sheet: seedPhoto(open, 'tiles-e') };
/** HL-10's labor day with workers not seen on site, from the service (QA sees every work order). */
/** QA's Site tab in its list view, where crew evidence waits for review. */
async function toSite(page) {
  await go(page, '?mock&role=qa&tab=site');
  await page.waitForTimeout(1500);
  const list = page.locator('[data-testid="view-list"][aria-pressed="false"]');
  if (await list.count()) await list.click();
  await page.getByTestId('labor-review').waitFor();
}
async function laborDay(page) {
  const r = await call(page, 'laborEvidence', { woId: 'WO-113' });
  return r.ok ? r.data.days.find((d) => d.issueKeys.includes('HL-10')) : undefined;
}

/**
 * 15. Crew evidence, "show the workers" (owner 15 Dec): HL-10's day withholds $1,440 for 2 workers not seen on site and
 * the crew's evidence waits on QA. QA rejects it with a reason (a blank reason is refused); the crew reads why on the
 * portal and sends new photos, names and a gate log; QA accepts; the approver reads the trail on the bill and
 * certifies Pay app #1 with the released amount; the VP's crew above headcount row is gone.
 */
async function labor() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'labor' });
  try {
    const d0 = await laborDay(page);
    await chk(page, d0 && d0.state === 'waiting' && d0.notSeen === 2 && d0.withheld === 1440, `labor: the demo's HL-10 day asks about 2 workers, $1,440, evidence waiting (${d0 ? `${d0.state} ${d0.notSeen} ${d0.withheld}` : 'no day'})`);
    // The engineer accepts the claim over the allowance on the panel's card (as QA does in the qa journey).
    const claim = await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry the tiles up' });
    await chk(page, claim.ok, `labor: the claim on step 6 is accepted (${claim.ok ? 'ok' : claim.error.message})`);

    // QA, the Site tab: the waiting evidence; Reject with no reason is refused, then with a reason.
    await toSite(page);
    const row = `[data-testid="labor-review-WO-113-${d0.day}"]`;
    await page.locator(row).waitFor();
    await page.locator(row).click();
    await page.getByTestId('labor-reject').waitFor();
    await chk(page, (await count(page, '[data-testid="labor-ev-photo"]')) >= 2, 'labor qa: the crew photos show before the decision');
    await page.getByTestId('labor-reject').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="labor-review-error"]')?.innerText.trim()), `labor qa: Reject with no reason says why it can't ("${await text(page, '[data-testid="labor-review-error"]')}")`);
    await chk(page, (await laborDay(page)).state === 'waiting', 'labor qa: a blank reason changes nothing');
    await page.getByTestId('labor-review-reason').fill('The second photo has no date and only 3 people show');
    await timed('labor-reject', () => page.getByTestId('labor-reject').click(), () => until(page, () => !!document.querySelector('[data-testid="labor-review-done"]')));
    const d1 = await laborDay(page);
    await chk(page, d1.state === 'rejected' && d1.withheld === 640, `labor qa: rejected, the money stays withheld (${d1.state}, $${d1.withheld})`);
    await clean(page, errors, 'labor qa');

    // The crew, on the portal: the reason, then new evidence.
    await go(page, PORTAL10);
    const ask = `[data-testid="labor-ask-${d0.day}"]`;
    await page.locator(ask).waitFor();
    const said = await text(page, ask);
    await chk(page, /2 crew not seen on site on \w+ \d+\. Show who worked\./.test(said) && /\$1,440/.test(said), `labor crew: the ask reads in the owner's words with the amount ("${said.replace(/\s+/g, ' ')}")`);
    await chk(page, /only 3 people show/.test(await text(page, '[data-testid="labor-reason"]')), 'labor crew: QA\'s reason shows on the portal');
    await page.locator(ask).click();
    await page.getByTestId('labor-form').waitFor();
    await pickPhoto(page, '[data-testid="labor-photo-file"]', CREW_PHOTO.a);
    await until(page, () => document.querySelectorAll('[data-testid="labor-form"] img').length >= 1);
    await pickPhoto(page, '[data-testid="labor-photo-file"]', CREW_PHOTO.b);
    await until(page, () => document.querySelectorAll('[data-testid="labor-form"] img').length >= 2);
    await pickPhoto(page, '[data-testid="labor-sheet-file"]', CREW_PHOTO.sheet);
    await page.getByTestId('labor-names').fill('Luis Ortega, Sam Patel, Ana Ruiz, Ben Cole, Joe Kim');
    await page.getByTestId('labor-note').fill('Ben and Joe came at 11 to carry tile, after the gate count');
    await timed('labor-send', () => page.getByTestId('labor-send').click(), visible(page, '[data-testid="labor-sent"]'));
    const d2 = await laborDay(page);
    const sent = d2.evidence[d2.evidence.length - 1];
    await chk(page, d2.state === 'waiting' && sent.photos.length === 2 && !!sent.sheet && sent.names.length === 5, `labor crew: sent with 2 photos, the gate log and 5 names, waiting on QA (${d2.state})`);
    // The sample photos carry no capture date: marked, never refused.
    await chk(page, sent.photos.every((p) => p.mark), `labor crew: photos with no capture date are marked (${sent.photos.map((p) => p.mark).join(', ')})`);
    await clean(page, errors, 'labor crew');

    // QA accepts 2.
    await toSite(page);
    await page.locator(row).waitFor();
    await page.locator(row).click();
    await page.getByTestId('labor-accept').waitFor();
    await page.getByTestId('labor-accept-count').fill('2');
    await page.getByTestId('labor-review-reason').fill('The gate log names all five');
    await timed('labor-accept', () => page.getByTestId('labor-accept').click(), () => until(page, () => !!document.querySelector('[data-testid="labor-review-done"]')));
    const d3 = await laborDay(page);
    await chk(page, d3.state === 'clear' && d3.notSeen === 0 && d3.seen === 5, `labor qa: accepted, the day's headcount is 5 and nobody is withheld as not seen (${d3.state}, seen ${d3.seen})`);
    await clean(page, errors, 'labor qa accept');

    // The approver: the trail on the bill's labor day, then Pay app #1 certified with the released amount.
    await go(page, '?mock&role=approver&tab=bills&lines');
    await page.getByTestId('ra-totals').waitFor({ state: 'attached' }).catch(() => undefined);
    // With nothing left withheld on its step claims, WO-113 folds under "work orders with nothing to check".
    await until(page, () => !!document.querySelector('[data-testid="bill-WO-113"], [data-testid="bill-wos-folded"]'));
    if (!(await page.getByTestId('bill-WO-113').count())) await page.locator('[data-testid="bill-wos-folded"] button').click();
    await page.getByTestId('bill-WO-113').waitFor();
    if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
    const trail = `[data-testid="labor-trail-${d0.day}"]`;
    // The labor days may sit behind the step claims line: open it when the trail is not on screen yet.
    const claims = page.locator('[data-testid="bill-claims"] button').first();
    await claims.waitFor();
    if ((await claims.getAttribute('aria-expanded')) !== 'true') await claims.click();
    await page.locator(trail).waitFor();
    await timed('labor-trail-open', () => page.locator(trail).click(), visible(page, '[data-testid="labor-trail-photo"]'));
    const line = await text(page, '[data-testid="labor-trail-line"]');
    await chk(page, /The site engineer accepted 2 crew/.test(line), `labor approver: the trail says QA accepted 2 workers ("${line}")`);
    await chk(page, (await count(page, '[data-testid="labor-trail-photo"]')) >= 4, 'labor approver: both submissions show their photos');
    const sheet = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    const l1 = sheet.ok ? sheet.data.sheet.lines[0] : undefined;
    await chk(page, l1 && l1.certified === 5 && !l1.reasons.join(' ').includes('not seen'), `labor approver: Pay app #1 line 1 is certifiable for all 5 person-days (${l1 ? `${l1.certified}, ${l1.reasons.join('; ')}` : 'no sheet'})`);
    await page.getByTestId('ra-sheet').waitFor();
    await page.getByTestId('ra-RA-1').click();
    await page.getByTestId('ra-certify').waitFor();
    await page.getByTestId('ra-certify').click();
    await page.locator('[data-testid="ra-page"]').waitFor();
    const done = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    await chk(page, done.ok && done.data.status === 'certified' && done.data.sheet.lines[0].certifiedAmount === 1600, `labor approver: certified with labor line 1 at $1,600 (${done.ok ? done.data.sheet.lines[0].certifiedAmount : done.error.message})`);
    await clean(page, errors, 'labor approver');

    await go(page, '?mock&role=qa&tab=vp&list');
    await page.locator('[data-testid="vp-disc-comebacks_at_step"]').waitFor();
    await chk(page, (await count(page, '[data-testid="vp-disc-crew_above_headcount"]')) === 0, 'labor: once QA accepts the crew evidence, crew above headcount is gone from the VP view');
  } finally {
    await snap(page, 'labor-end');
    await context.close();
  }
}

/** 16. Crew evidence edges: a double tap on Accept accepts once, a second accept is refused, the contractor can't review. */
async function laborEdges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'labor-edges' });
  try {
    const d = await laborDay(page);
    const ev = d.evidence[0].id;
    // The contractor tries to review their own evidence: refused by the server.
    const asCrew = await asRole(page, 'HL-10', 'contractor', 'reviewLaborEvidence', { woId: 'WO-113', day: d.day, evidenceId: ev, decision: 'accept' });
    await chk(page, !asCrew.ok && asCrew.error.code === 'FORBIDDEN_ROLE', `labor edges: a contractor can't review crew evidence (${asCrew.ok ? 'accepted' : asCrew.error.message})`);
    const asApprover = await asRole(page, 'HL-10', 'approver', 'reviewLaborEvidence', { woId: 'WO-113', day: d.day, evidenceId: ev, decision: 'reject', reason: 'No' });
    await chk(page, !asApprover.ok && asApprover.error.code === 'FORBIDDEN_ROLE', `labor edges: the billing engineer can't review it either (${asApprover.ok ? 'decided' : asApprover.error.message})`);
    const blank = await asRole(page, 'HL-10', 'qa', 'reviewLaborEvidence', { woId: 'WO-113', day: d.day, evidenceId: ev, decision: 'reject', reason: '   ' });
    await chk(page, !blank.ok && blank.error.code === 'VALIDATION', `labor edges: reject without a reason is refused (${blank.ok ? 'rejected' : blank.error.message})`);
    // QA double taps Accept on the Site tab: one acceptance.
    await toSite(page);
    const row = `[data-testid="labor-review-WO-113-${d.day}"]`;
    await page.locator(row).waitFor();
    await page.locator(row).click();
    await page.getByTestId('labor-accept').waitFor();
    await page.getByTestId('labor-accept').dblclick();
    await until(page, () => !!document.querySelector('[data-testid="labor-review-done"]'));
    const after = await laborDay(page);
    await chk(page, after.evidence.filter((e) => e.status === 'accepted').length === 1 && after.seen === 5, `labor edges: a double tap accepts once (seen ${after.seen})`);
    const again = await call(page, 'reviewLaborEvidence', { woId: 'WO-113', day: d.day, evidenceId: ev, decision: 'accept' });
    await chk(page, !again.ok && again.error.code === 'INVALID_STATE', `labor edges: accepting twice is refused (${again.ok ? 'accepted again' : again.error.message})`);
    // Nothing left to show: the crew's portal asks no more.
    await go(page, PORTAL10);
    await page.getByTestId('portal-step').waitFor({ state: 'attached' }).catch(() => undefined);
    await page.waitForTimeout(500);
    await chk(page, (await count(page, `[data-testid="labor-ask-${d.day}"]`)) === 0, 'labor edges: once accepted, the portal no longer asks about that day');
    await clean(page, errors, 'labor edges');
  } finally {
    await snap(page, 'labor-edges-end');
    await context.close();
  }
}

/**
 * 17. A site an older seed loaded (one-atlas-armd, 15 Dec; ?mock&oldseed): headcounts off, musters with no crew
 * evidence, 3 items deleted in Jira while nothing listened, 2 graph records of forgotten items, and the 14 Dec tests: a
 * kept re-check comeback missing from the graph and a Rovo scan draft from a test item since deleted. Reset the demo says
 * how many it removed, the graph line counts all 28 punch items with none waiting, and the scan banner is gone; the tip's Open HL-3 says who you are even as the site engineer
 * already; switching to QA in the pill brings the headcount and the waiting evidence; Pay app #1's labor line has the trail.
 */
async function oldSeed() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&oldseed&view=admin', '[data-testid="admin"]', { name: 'oldseed' });
  try {
    const before = (await text(page, '[data-testid="graph-counts"]')).trim();
    await chk(page, /^In Teamwork Graph: 32 items/.test(before), `oldseed: before the reset the graph still counts the deleted and forgotten items ("${before}")`);
    // The 14 Dec test scan sits on QA's Site tab as a banner before the reset.
    await go(page, '?mock&role=qa&tab=site');
    await page.getByTestId('raise-card').waitFor();
    await chk(page, (await count(page, '[data-testid="scan-draft"]')) === 1, `oldseed: before the reset the test scan shows ("${await text(page, '[data-testid="scan-draft"]')}")`);
    await go(page, '?mock&view=admin');
    await page.getByTestId('reset-btn').waitFor();
    await page.getByTestId('reset-btn').click();
    await page.getByTestId('reset-confirm').waitFor();
    await timed('admin-reset', () => page.getByTestId('reset-yes').click(), () => until(page, () => /Skyline is back to its start/.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? ''), null, 20000));
    const said = (await text(page, '[data-testid="setup-demodev"] .hl-msg')).trim();
    await chk(page, said === 'Removed 5 items deleted in Jira. Skyline is back to its start: HL-3 is back to steps 1 and 2 recorded. To see "Is it fixed?", switch View as to the owner of Unit 0504.', `oldseed: the reset says how many items deleted in Jira it removed ("${said}")`);
    await chk(page, await until(page, () => /^In Teamwork Graph: 28 items/.test(document.querySelector('[data-testid="graph-counts"]')?.innerText ?? '')), `oldseed: the graph line counts the 27 demo items and the kept comeback ("${await text(page, '[data-testid="graph-counts"]')}")`);
    await chk(page, (await count(page, '.hl-adm-wait')) === 0, `oldseed: nothing waits to retry ("${await text(page, '[data-testid="graph-line"]')}")`);
    await chk(page, await until(page, () => /28 punch items here now\./.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? '')), `oldseed: after the reset the Demo data line says 28 items here now, as the graph line does ("${await demoDataLine(page)}")`);
    await clean(page, errors, 'oldseed admin');

    // The tip, with the role already the site engineer: the line beside the switcher still says who you are.
    await go(page, '?mock&role=qa');
    await page.getByTestId('start-open').waitFor();
    await page.getByTestId('start-open').click();
    await page.locator('.hl-drawer [data-testid="chain"]').waitFor();
    await chk(page, await until(page, () => document.querySelector('[data-testid="demo-role-note"]')?.innerText.trim() === 'You are the site engineer, who signs and closes.'), `oldseed: Open HL-3 as the site engineer says so beside the switcher ("${await text(page, '[data-testid="demo-role-note"]')}")`);

    // The Site tab as the approver, then the site engineer from the pill: the headcount and the evidence come without a reload.
    await go(page, '?mock&role=approver&tab=site');
    const list = page.locator('[data-testid="view-list"][aria-pressed="false"]');
    await page.locator('[data-testid="view-list"]').waitFor();
    if (await list.count()) await list.click();
    await page.getByTestId('approvals').waitFor();
    await page.getByTestId('demo-pill-open').click();
    await page.getByTestId('demo-role-qa').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="crew-today"]'), null, 10000), 'oldseed: QA from the pill sees the daily headcount');
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="raise-open"]'), null, 10000) && (await count(page, '[data-testid="scan-draft"]')) === 0, 'oldseed: after the reset no scan banner is left on the Site tab');
    const d0 = await laborDay(page);
    await chk(page, d0 && d0.state === 'waiting' && d0.notSeen === 2 && d0.evidence.length === 1, `oldseed: HL-10's day has the crew evidence waiting (${d0 ? `${d0.state} ${d0.notSeen} ${d0.evidence.length}` : 'no day'})`);
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="labor-review"]'), null, 10000) && (await count(page, `[data-testid="labor-review-WO-113-${d0 && d0.day}"]`)) === 1, 'oldseed: the evidence waits on QA on the Site tab');
    await clean(page, errors, 'oldseed site');

    // The billing engineer: Pay app #1's labor line opens to the crew's photos and names.
    await go(page, '?mock&role=approver&tab=bills&lines');
    await until(page, () => !!document.querySelector('[data-testid="bill-WO-113"], [data-testid="bill-wos-folded"]'));
    if (!(await page.getByTestId('bill-WO-113').count())) await page.locator('[data-testid="bill-wos-folded"] button').click();
    await page.getByTestId('bill-WO-113').waitFor();
    if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
    await page.getByTestId('ra-sheet').waitFor();
    if (await page.getByTestId('ra-RA-1').count()) await page.getByTestId('ra-RA-1').click();
    const trail = `[data-testid="ra-trail-${d0 && d0.day}"]`;
    await page.locator('[data-testid="ra-fold-1"] summary').click();
    await page.locator(trail).waitFor();
    await page.locator(trail).click();
    await chk(page, await until(page, () => document.querySelectorAll('[data-testid="ra-lines"] [data-testid="labor-trail-photo"]').length >= 2), 'oldseed: Pay app #1 line 1 shows the crew evidence photos');
    const line = await page.evaluate(() => document.querySelector('[data-testid="ra-lines"] [data-testid="labor-trail-line"]')?.innerText ?? '');
    await chk(page, /site engineer/.test(line), `oldseed: the trail says it waits on the site engineer ("${line}")`);
    await clean(page, errors, 'oldseed bills');
  } finally {
    await snap(page, 'oldseed-end');
    await context.close();
  }
}


/** Wave 2: QA sets Cosmetic at triage and sees the quick-fix suggestion (never applied on its own); then 390 px. */
async function severity() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'severity' });
  try {
    // Live 16 Dec (HL-55): the owner report's Cosmetic was not saved (the snag entity did not declare severity), so the
    // suggestion never showed and Details showed nothing picked. The same sequence: Cosmetic, the suggestion, Details, reload.
    const q = await call(page, 'triageQueue', {});
    const own = q.ok ? q.data.items.find((i) => i.room === 'Hall bath' && /0704/.test(i.unitLabel)) : undefined;
    await chk(page, !!own, `severity: the owner report waits for triage (${q.ok ? q.data.items.map((i) => i.issueKey).join(' ') : q.error.message})`);
    await go(page, `?mock&role=qa&view=panel&issue=${own ? own.issueKey : ''}`);
    await page.locator('[data-testid="triage"] [data-testid="severity-cosmetic"]').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="quickfix-suggest"]')), 'severity: the owner report shows the quick-fix suggestion after Cosmetic');
    const o1 = await chain(page, own ? own.issueKey : '');
    await chk(page, o1 && o1.snag.severity === 'cosmetic' && o1.snag.lane === 'proven', `severity: the owner report's Cosmetic is saved, still the full procedure (${o1 ? `${o1.snag.severity} ${o1.snag.lane}` : '?'})`);
    await page.locator('[data-testid="details"] summary').first().click();
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true', 'severity: Cosmetic stays picked after Details opens');
    // Live 16 Dec (HL-55): Cosmetic picked beside "Full procedure because: Water on". The lane line no longer argues.
    const lane = (await text(page, '[data-testid="details"] [data-testid="lane"]')).trim();
    await chk(page, lane === 'Full procedure for now. The site engineer may switch to a quick fix.', `severity: with Cosmetic picked the lane line says the full procedure holds for now ("${lane}")`);
    await go(page, `?mock&role=qa&view=panel&issue=${own ? own.issueKey : ''}`);
    await page.locator('[data-testid="triage"] [data-testid="severity"]').waitFor();
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-testid="quickfix-suggest"]').count()) === 1, 'severity: after a reload Cosmetic is picked and the suggestion shows');
    await chk(page, (await chain(page, own ? own.issueKey : '')).snag.lane === 'proven', 'severity: nothing moved the owner report to the quick fix on its own');
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Old water stain on the ceiling, dry, paint only', dataUrl: dataUrl(PHOTO.capture) });
    const key = cap.ok ? cap.data.issueKey : '';
    await chk(page, cap.ok && cap.data.triage === 'pending', `severity: the phone capture waits for triage (${cap.ok ? key : cap.error.message})`);
    await go(page, `?mock&role=qa&view=panel&issue=${key}`);
    await page.locator('[data-testid="triage"] [data-testid="severity"]').waitFor();
    await timed('qa-severity', () => page.locator('[data-testid="triage"] [data-testid="severity-cosmetic"]').click(), visible(page, '[data-testid="quickfix-suggest"]'));
    const c1 = await chain(page, key);
    await chk(page, c1 && c1.snag.severity === 'cosmetic' && c1.snag.lane === 'proven', `severity: Cosmetic is saved and the lane is still the full procedure (${c1 ? `${c1.snag.severity} ${c1.snag.lane}` : '?'})`);
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true', 'severity: the Cosmetic segment shows as picked');
    await chk(page, /^Cosmetic: a quick fix may do\./.test(await text(page, '[data-testid="quickfix-suggest"]')), 'severity: one short sentence suggests the quick fix');
    await page.getByTestId('quickfix-use').click();
    await chk(page, await until(page, () => !document.querySelector('[data-testid="quickfix-suggest"]')), 'severity: the suggestion goes once QA confirms it');
    const c2 = await chain(page, key);
    await chk(page, c2 && c2.snag.lane === 'quick', `severity: QA's confirmation moves it to the quick fix (${c2 ? c2.snag.lane : '?'})`);
    await chk(page, await until(page, () => (document.querySelector('[data-testid="lane"]')?.textContent ?? '').trim() === 'Quick fix'), `severity: once QA switches, the lane line says Quick fix ("${await text(page, '[data-testid="lane"]')}")`);
    // A hazard stays Urgent: the other two segments are not offered.
    const hz = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Sparks from the outlet by the sink', dataUrl: dataUrl(PHOTO.capture) });
    await go(page, `?mock&role=qa&view=panel&issue=${hz.ok ? hz.data.issueKey : ''}`);
    await page.locator('[data-testid="triage"] [data-testid="severity"]').waitFor();
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').isDisabled()) && !(await page.locator('[data-testid="severity-urgent"]').isDisabled()), 'severity: a hazard offers Urgent only');
    const refused = await call(page, 'setSeverity', { issueKey: hz.ok ? hz.data.issueKey : '', severity: 'cosmetic' });
    await chk(page, !refused.ok && /stays Urgent/.test(refused.error.message), `severity: the server refuses Cosmetic on a hazard ("${refused.ok ? 'saved' : refused.error.message}")`);
    // The tower filter: Cosmetic leaves only the cosmetic item's unit coloured.
    await go(page, '?mock&role=qa');
    await page.getByTestId('severity-filter').waitFor();
    await page.getByTestId('sevf-cosmetic').click();
    await chk(page, (await page.getByTestId('sevf-cosmetic').getAttribute('aria-pressed')) === 'true', 'severity: the tower filter shows Cosmetic picked');
    await clean(page, errors, 'severity');
    // 390 px: the triage card with the three choices fits a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    await go(page, `?mock&role=qa&view=panel&issue=${hz.ok ? hz.data.issueKey : ''}`);
    await page.locator('[data-testid="severity"]').waitFor();
    const side = await sideways(page);
    await chk(page, side.scroll <= 0, `severity: no sideways scroll at 390 px (${side.scroll} px ${side.wide.join(', ')})`);
    const h = await page.evaluate(() => document.querySelector('[data-testid="severity-urgent"]').getBoundingClientRect().height);
    await chk(page, h >= 44, `severity: each choice is a 44 px target at 390 px (${h})`);
    await clean(page, errors, 'severity 390');
  } finally {
    await snap(page, 'severity-end');
    await context.close();
  }
}

/** Wave 2: phone walk rows wait out of triage until Send; a row taken out in the review disappears quietly. */
async function walkDrafts() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'walkDrafts' });
  try {
    const walk = (row, n) => ({ id: 'walkk6test01', row, n, state: 'draft' });
    const queue = async () => { const q = await call(page, 'triageQueue', {}); return q.ok ? q.data.items.map((i) => i.issueKey) : []; };
    const a = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Cabinet door rubs on the frame', walk: walk('rowk6aaaa01', 1), severity: 'standard', dataUrl: dataUrl(PHOTO.capture) });
    const b = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Living', text: 'Not a defect after all, sorry', walk: walk('rowk6bbbb02', 2), severity: 'standard', dataUrl: dataUrl(PHOTO.capture) });
    const ka = a.ok ? a.data.issueKey : '';
    const kb = b.ok ? b.data.issueKey : '';
    await chk(page, a.ok && a.data.walk === 'draft' && b.ok && b.data.walk === 'draft', 'walk: two rows raised as drafts during the walk');
    let q = await queue();
    await chk(page, !q.includes(ka) && !q.includes(kb), `walk: no draft is in the triage queue (${q.join(', ')})`);
    await chk(page, !(await chain(page, ka)), 'walk: a draft is not a punch item yet');
    // Send: the kept row with the review's words and Cosmetic; the other taken out.
    const sent = await call(page, 'phoneWalk', { issueKey: ka, state: 'sent', text: 'Cabinet door rubs on the frame, top hinge loose', severity: 'cosmetic' });
    const gone = await call(page, 'phoneWalk', { issueKey: kb, state: 'withdrawn' });
    await chk(page, sent.ok && sent.data.triage === 'pending' && gone.ok && gone.data.walk === 'withdrawn', 'walk: Send brings the kept row in and the removed one is withdrawn');
    q = await queue();
    await chk(page, q.includes(ka) && !q.includes(kb), `walk: the sent row is in triage, the withdrawn one is not (${q.join(', ')})`);
    const c = await chain(page, ka);
    await chk(page, c && c.snag.rawText === 'Cabinet door rubs on the frame' && c.snag.reviewedText === 'Cabinet door rubs on the frame, top hinge loose' && c.snag.severity === 'cosmetic', 'walk: the first words stay frozen, the review words sit beside them, Cosmetic carried');
    await chk(page, !(await chain(page, kb)), 'walk: the withdrawn row never became a punch item');
    await go(page, `?mock&role=qa&view=panel&issue=${ka}`);
    await page.getByTestId('triage').waitFor();
    await chk(page, (await count(page, '[data-testid="reviewed-words"]')) >= 1, 'walk: QA sees the words edited in the walk review beside the reported words');
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true', 'walk: the phone\'s Cosmetic shows picked at triage');
    await go(page, `?mock&role=qa&view=panel&issue=${kb}`);
    await page.locator('[data-testid="bring-in"], [data-testid="not-item"], .hl-empty, [role="alert"]').first().waitFor({ timeout: 10000 }).catch(() => {});
    await chk(page, (await count(page, '[data-testid="triage"]')) === 0, 'walk: the withdrawn row has no triage card');
    await clean(page, errors, 'walk');
  } finally {
    await snap(page, 'walk-drafts-end');
    await context.close();
  }
}

/** Wave 2: the back-charge ledger: the seeded charge at the rule price, a notice, a refusal before the cure date, issue. */
async function ledger() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&view=panel&issue=HL-21', '[data-testid="ledger"]', { name: 'ledger' });
  try {
    const line = await text(page, '[data-testid="ledger-line"]');
    await chk(page, /^Charge drafted: \$[\d,]+(\.\d\d)? to Finecraft Interiors\.$/.test(line), `ledger: HL-21 shows the drafted charge at the rule price ("${line}")`);
    const steps = await text(page, '[data-testid="ledger-steps"]');
    await chk(page, /Notice \w{3} \d+/.test(steps) && /Cure by \w{3} \d+/.test(steps), `ledger: the notice date and cure deadline show ("${steps.replace(/\n/g, ' ')}")`);
    const sc = await call(page, 'contractorScorecard', { contractor: 'Finecraft' });
    const cl = sc.ok ? (sc.data.cards.find((c) => c.chargeLine) || {}).chargeLine : '';
    await chk(page, /^Finecraft Interiors: 1 back-charge drafted, \$[\d,]+(\.\d\d)?, noticed and past cure\.$/.test(cl || ''), `ledger: the scorecard's Rovo line ("${cl}")`);
    // A fresh charge on HL-10: who pays confirmed, no notice on record, then the notice and a refusal before the cure date.
    await asRole(page, 'HL-10', 'qa', 'draftPayer', {});
    await asRole(page, 'HL-10', 'approver', 'reviewPayer', { decision: 'confirm' });
    await go(page, '?mock&role=approver&view=panel&issue=HL-10');
    await page.getByTestId('ledger').waitFor();
    await chk(page, /^No notice to cure on record/.test(await text(page, '[data-testid="ledger-line"]')), 'ledger: HL-10 has no notice on record yet');
    const early = await call(page, 'draftCharge', { issueKey: 'HL-10' });
    await chk(page, !early.ok && /^No notice on record/.test(early.error.message), `ledger: no charge without a notice ("${early.ok ? 'drafted' : early.error.message}")`);
    await timed('approver-cure-notice', () => page.getByTestId('ledger-notice').click(), () => until(page, () => /has until/.test(document.querySelector('[data-testid="ledger-line"]')?.innerText ?? '')));
    const before = await call(page, 'draftCharge', { issueKey: 'HL-10' });
    await chk(page, !before.ok && /A charge can be drafted after that\.$/.test(before.error.message), `ledger: drafting before the cure deadline is refused ("${before.ok ? 'drafted' : before.error.message}")`);
    const issueEarly = await call(page, 'issueCharge', { issueKey: 'HL-10' });
    await chk(page, !issueEarly.ok, 'ledger: nothing can be issued before a charge is drafted');
    await chk(page, (await count(page, '[data-testid="ledger-draft"]')) === 0, 'ledger: no Draft button inside the cure period');
    await previewWait(page, 5 * DAY);
    await previewWait(page, 4 * DAY);
    await go(page, '?mock&role=approver&view=panel&issue=HL-10');
    await page.getByTestId('ledger-draft').waitFor();
    await page.getByTestId('ledger-draft').click();
    await chk(page, await until(page, () => /^Charge drafted: \$/.test(document.querySelector('[data-testid="ledger-line"]')?.innerText ?? '')), 'ledger: after the cure date the charge is drafted at the rule price');
    // The billing engineer issues HL-21's charge.
    await go(page, '?mock&role=approver&view=panel&issue=HL-21');
    await timed('approver-issue-charge', () => page.getByTestId('ledger-issue').click(), () => until(page, () => /^Charge issued/.test(document.querySelector('[data-testid="ledger-line"]')?.innerText ?? '')));
    await chk(page, /^Charge issued: \$/.test(await text(page, '[data-testid="ledger-line"]')), 'ledger: the billing engineer issues the drafted charge');
    await clean(page, errors, 'ledger');
    await page.setViewportSize({ width: 390, height: 844 });
    await go(page, '?mock&role=approver&view=panel&issue=HL-21');
    await page.getByTestId('ledger').waitFor();
    const side = await sideways(page);
    await chk(page, side.scroll <= 0, `ledger: no sideways scroll at 390 px (${side.scroll} px ${side.wide.join(', ')})`);
    await clean(page, errors, 'ledger 390');
  } finally {
    await snap(page, 'ledger-end');
    await context.close();
  }
}

/** The Demo data line on the setup page's checklist. */
const demoDataLine = (page) => page.evaluate(() => [...document.querySelectorAll('.hl-adm-checks li')].find((l) => l.querySelector('b')?.innerText === 'Skyline')?.querySelector('.hint')?.innerText.trim() ?? '');

/**
 * Live 16 Dec: the setup page showed a spinner for 10 to 13 s, then everything at once. With getSetup made slow
 * (?slowsetupread=4000), the page's frame and the Teamwork Graph line show first, the checks fill in after.
 */
async function setupFirstPaint() {
  const t0 = Date.now();
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=admin&slowsetupread=4000', '[data-testid="admin-shell"]', { name: 'setup-paint' });
  try {
    const shellMs = Date.now() - t0;
    await chk(page, (await text(page, 'h1')).trim() === 'SmartSnagFix setup' && (await count(page, '[data-testid="admin"]')) === 0, `setup paint: the frame shows while getSetup still runs (${shellMs} ms)`);
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="admin-shell"] [data-testid="graph-counts"]'), null, 3000), 'setup paint: the Teamwork Graph line shows before the checks');
    await chk(page, (await count(page, '[data-testid="admin-shell"] .hl-skel')) > 0 && (await count(page, '[data-testid="reset-btn"]')) === 0, 'setup paint: the checks and buttons hold their place while they load');
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="admin"] .hl-adm-checks li'), null, 10000), 'setup paint: the checks fill in when getSetup answers');
    await chk(page, (await demoDataLine(page)) === '27 punch items here now.', `setup paint: then the Demo data line counts the items ("${await demoDataLine(page)}")`);
    await clean(page, errors, 'setup paint');
  } finally {
    await context.close();
  }
}

/**
 * Competitor review 16 Dec (beats Procore and Buildertrend, where a sub never sees why pay is held; and the door code
 * friction on the step screen): held money sits on its job, the step says what it releases on the open pay app, the
 * portal step says it too, and the door code is asked once per unit per day for the same person.
 */
async function crewPay() {
  const { context, page, errors } = await openPage(browser, `?mock&reset${CREW}`, '[data-testid="contractor-queue"]', { name: 'crew' });
  try {
    await page.getByTestId('qmoney-HL-19').waitFor({ timeout: 15000 });
    const q19 = (await text(page, '[data-testid="qmoney-HL-19"]')).trim();
    // Compete review B: the seeded ask for this photo is past its due day, and the crew reads that it is late.
    await chk(page, /^\$4,200 waits for the step 6 photo, late, was due [A-Z][a-z]{2} \d{1,2}\.$/.test(q19), `crewPay: held money sits on its job, and the late ask says so (${q19})`);
    await page.getByTestId('queue-waiting-show').click();
    const q10 = (await text(page, '[data-testid="qmoney-HL-10"]')).trim();
    await chk(page, q10 === '$1,440 waits for the site engineer to check your crew photos, and $720 more.', `crewPay: the claim job says what its crew money waits for (${q10})`);
    // The same dollars as the bill rules: the three WO-113 jobs hold exactly Pay app #1's withheld total.
    const jobs = await call(page, 'crewMoney');
    const held = jobs.ok ? ['HL-10', 'HL-14', 'HL-19'].reduce((n, k) => n + (jobs.data.jobs[k]?.held ?? 0), 0) : -1;
    await chk(page, held === 10160, `crewPay: the jobs hold Pay app #1's $10,160, no more and no less (${held})`);
    await chk(page, (await count(page, '[data-testid="qmoney-HL-3"]')) === 0, 'crewPay: a job with nothing held shows no money line');
    await timed('crew-pay-step', () => page.getByTestId('qcard-HL-19').click(), visible(page, '[data-testid="step-money"]'));
    const s19 = (await text(page, '[data-testid="step-money"]')).trim();
    await chk(page, s19 === '$4,200 of Pay app #1 waits for this photo and the sign-off.', `crewPay: the step says what its photo is worth on the open pay app (${s19})`);
    await page.getByTestId('back-to-queue').click();
    await page.getByTestId('qcard-HL-3').click();
    await page.getByTestId('record-form').waitFor();
    // Slice 2 fix M4: a step with no money on it says nothing (it said "No money on this step.").
    const s3 = await until(page, () => !document.querySelector('[data-testid="step-money"]'), null, 5000);
    await chk(page, s3, 'crewPay: a step with no money on it shows no money line');
    // The door code: entered once on step 3, then not asked again for this unit today.
    await chk(page, (await count(page, '[data-testid="door-code"]')) === 1, 'crewPay: the first step of the day asks for the door code');
    const r3 = await recordStep(page, 3, PHOTO.step3, { name: 'crew-pay-record' });
    await chk(page, /Step 3 recorded/.test(r3), `crewPay: step 3 recorded with the code (${r3})`);
    await page.getByTestId('door-today').waitFor({ timeout: 10000 });
    await chk(page, (await count(page, '[data-testid="door-code"]')) === 0 && /Door code checked today for this unit\./.test(await text(page, '[data-testid="door-today"]')), 'crewPay: the next step does not ask for the code again today');
    const r4 = await recordStep(page, 4, PHOTO.step4);
    await chk(page, /Step 4 recorded/.test(r4), `crewPay: step 4 recorded with no code typed (${r4})`);
    // The portal step says the money too.
    await go(page, '?mock&view=portal&request=DCP-19&snag=HL-19&role=contractor&company=AquaSeal%20Contractors');
    await page.getByTestId('portal-step-money').waitFor({ timeout: 10000 });
    const p19 = (await text(page, '[data-testid="portal-step-money"]')).trim();
    await chk(page, p19 === '$4,200 of Pay app #1 waits for this photo and the sign-off.', `crewPay: the portal step says the same dollars (${p19})`);
    // The next day the code is asked again.
    await go(page, `?mock${CREW}`);
    await page.getByTestId('contractor-queue').waitFor();
    await previewWait(page, 25 * HOUR);
    await go(page, `?mock${CREW}`);
    await page.getByTestId('qcard-HL-3').click();
    await page.getByTestId('record-form').waitFor();
    await chk(page, (await count(page, '[data-testid="door-today"]')) === 0, 'crewPay: the next day the door code is asked again');
    await clean(page, errors, 'crewPay');
  } finally {
    await snap(page, 'crew-pay-end');
    await context.close();
  }
}

const GROUPS = { setupFirstPaint, admin, qa, crew, crewPay, approver, witness, owner, vp, fixer, public: publicPerson, judge, phone, tipBack, lists, refusalKept, labor, laborEdges, oldSeed, severity, walkDrafts, ledger };
export default async function () {
  for (const [name, fn] of Object.entries(GROUPS)) {
    if (__ENV.HL_ONLY && !__ENV.HL_ONLY.split(',').includes(name)) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}
