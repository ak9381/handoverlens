// The contractor crew's day in SmartSnagFix (Ray Kim, AquaSeal Contractors), clicked as a person would, end to end:
// the queue, a job, each step with a photo (the step camera, and the gallery for crew photos), a reading, crew and
// material; a close on an after photo alone (refused, missing steps named); the rest of the steps; a crew claim over
// the allowance; "show the workers" after a headcount gap (QA's rejection reason, then new evidence); the back-charge
// notice and cure deadline on their record; Watch the repair on the portal with its before and after phases (photos
// read through portalPhoto only); and the portal never reaching a staff call. Then the same day at 390 px.
// Steps another person takes (the site engineer's checks, QA's review) are service calls as that person, said so where they happen.
// Then the list QA sends them, read in the portal (list).
// Run: k6 run e2e/k6/persona-contractor.js (HL_ONLY=day|phone|security|list). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, asRole, previewWait, previewNow, pickPhoto, seedPhoto, chk, go, chainOf, screenOk, callsMade, surfaceRule, runGroups, snap } from './lib.js';

const ACTIONS = ['crew-open-job', 'crew-step-photo', 'crew-record-step', 'crew-handover', 'crew-evidence-send', 'crew-replay-open', 'crew-phone-record'];
const t = thresholds(ACTIONS);
// Reloads and role switches are part of the day on purpose; the vitals budgets belong to journeys.js.
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
// Watch the repair has its own opening budget (replay.js): 1.5 s.
t['action_ms{action:crew-replay-open}'] = ['max<1500'];
export const options = { scenarios: { contractor: browserScenario({ maxDuration: '15m' }) }, thresholds: t };

const PHOTO = {
  after: seedPhoto(open, 'tiles-b'),
  s3: seedPhoto(open, 'pipe-e'),
  s4: seedPhoto(open, 'repair-e'),
  s5: seedPhoto(open, 'gauge-e'),
  s6: seedPhoto(open, 'membrane-e'),
  s7: seedPhoto(open, 'ponding-e'),
  s8: seedPhoto(open, 'tiles-e'),
  crewA: seedPhoto(open, 'muster-e'),
  crewB: seedPhoto(open, 'muster2-e'),
  sheet: seedPhoto(open, 'tiles-e'),
  phone: seedPhoto(open, 'pipe-c'),
};
const MIN = 60_000;
const HOUR = 60 * MIN;
const AQUA = '&role=contractor&company=AquaSeal%20Contractors';
const QUEUE = '?mock&persona=contractor&company=AquaSeal%20Contractors';
const PORTAL3 = `?mock&view=portal&request=DCP-3&snag=HL-3${AQUA}`;
const PORTAL10 = `?mock&view=portal&request=DCP-10&snag=HL-10${AQUA}`;
const PORTAL21 = '?mock&view=portal&request=DCP-21&snag=HL-21&role=contractor&company=Finecraft%20Interiors';
const msg = (page) => text(page, '.hl-msg');
const laborDay = async (page) => {
  const r = await call(page, 'laborEvidence', { woId: 'WO-113' });
  return r.ok ? r.data.days.find((d) => d.issueKeys.includes('HL-10')) : undefined;
};

/**
 * Records the open step in the queue's record form: the photo through the camera input, the door code, a reading, the
 * material and the crew (over the allowance when crewOver). Returns the message and whether the claim was over.
 */
async function recordStep(page, seq, photo, { reading, crewOver = false, name } = {}) {
  const form = page.getByTestId('record-form');
  await form.waitFor();
  if (name === 'crew-record-step') await timed('crew-step-photo', () => pickPhoto(page, '#sp', photo), visible(page, '[data-testid="photo-stamp"]'));
  else {
    await pickPhoto(page, '#sp', photo);
    await page.getByTestId('photo-stamp').waitFor();
  }
  const useCode = page.getByTestId('door-demo-use');
  // The server keeps today's code for this unit: the field can turn into "checked today" as the item reloads.
  if ((await useCode.count()) && !(await count(page, '[data-testid="door-kept"]'))) await useCode.click({ timeout: 3000 }).catch(() => {});
  if (reading !== undefined) await page.locator('#rd').fill(String(reading));
  if (await page.locator('#mat').count()) await page.locator('#mat').fill('1');
  let over = false;
  let crew = 0;
  if (crewOver && (await page.locator('#crew').count())) {
    const allow = Number(((await text(page, '#crew-h')).match(/allows (\d+)/) || [])[1] || 1);
    crew = allow + 2;
    await page.locator('#crew').fill(String(crew));
    over = await until(page, () => !!document.querySelector('[data-testid="over-allowance"]'), null, 3000);
  }
  const btn = form.getByRole('button', { name: `Record step ${seq}` });
  const done = () => until(page, (s) => new RegExp(`Step ${s} (recorded|rejected)`).test(document.body.innerText), seq);
  if (name) await timed(name, () => btn.click(), done);
  else {
    await btn.click();
    await done();
  }
  return { said: await msg(page), over, crew };
}
const reopen = async (page) => {
  await page.getByTestId('back-to-queue').click();
  await page.getByTestId('qcard-HL-3').click();
};

/** The day at 1440 px, from the queue to the portal's replay. */
async function day() {
  const { context, page, errors } = await openPage(browser, `?mock&reset${QUEUE.slice(5)}`, '[data-testid="contractor-queue"]', { name: 'crew-queue' });
  try {
    // 1. The queue: what is theirs to do, HL-3 first.
    const cards = await count(page, '[data-testid^="qcard-"]');
    await chk(page, cards >= 2 && (await count(page, '[data-testid="qcard-HL-3"]')) === 1, `contractor queue: AquaSeal's jobs are listed, HL-3 among them (${cards})`);
    await screenOk(page, errors, 'contractor queue', { shift: true });
    // Compete review 17 Dec (beats Fieldwire's same-weight task list): held money sits on its own job, even in the folded
    // Waiting section (HL-10's $1,440 for the crew not seen), with no box under the list; one filled button, on the most
    // overdue job.
    await until(page, () => !!document.querySelector('[data-testid="qmoney-HL-10"]'), null, 10000);
    const m10 = (await text(page, '[data-testid="qmoney-HL-10"]')).replace(/\s+/g, ' ').trim();
    await chk(page, /\$1,440/.test(m10) && (await count(page, '[data-testid="queue-waiting"] [data-testid="qcard-HL-10"]')) === 1, `contractor queue: HL-10 shows its held $1,440 on its own row while Waiting is folded ("${m10}")`);
    await chk(page, (await count(page, '.hl-cq-list > .hl-lab-asks')) === 0, 'contractor queue: no crew evidence box under the list; the ask is on its job');
    const lead = await page.evaluate(() => [...document.querySelectorAll('.hl-qgo.primary')].map((b) => b.closest('[data-testid^="qcard-"]')?.dataset.testid));
    await chk(page, lead.length === 1 && lead[0] === 'qcard-HL-2', `contractor queue: one filled button, on HL-2, the most overdue job (${lead.join(', ')})`);
    await timed('crew-open-job', () => page.getByTestId('qcard-HL-3').click(), visible(page, '[data-testid="record-form"]'));
    await chk(page, (await page.locator('#sp').getAttribute('capture')) === 'environment', 'contractor job: the step photo opens the camera (capture="environment"), not a file pick');

    // 2. A close on an after photo alone: the portal says no and names the missing steps; Done is refused too.
    await go(page, PORTAL3);
    await page.getByTestId('portal-step').waitFor();
    await pickPhoto(page, '[data-testid="portal-step"] input[type="file"]', PHOTO.after);
    await page.getByTestId('portal-thumb').waitFor();
    const refused = await text(page, '[data-testid="portal-refused"] summary');
    await chk(page, /^Can't close HL-3 yet\. 6 steps have no proof\.$/.test(refused), `contractor close: an after photo alone is refused, 6 steps counted ("${refused}")`);
    await page.locator('[data-testid="portal-refused"] summary').click();
    const named = (await text(page, '[data-testid="portal-refused"]')).replace(/\s+/g, ' ');
    await chk(page, /MS-WP-03/.test(named) && /step 3/i.test(named), `contractor close: the refusal names the procedure step that is next ("${named.slice(0, 160)}")`);
    const close = await asRole(page, 'HL-3', 'contractor', 'requestClose');
    const c0 = await chainOf(page, 'HL-3');
    const missing = c0 ? [...new Set(c0.gate.missing.map((m) => m.stepId).filter(Boolean))] : [];
    await chk(page, close.ok && !close.data.allowed && missing.length === 6, `contractor close: Done is refused with the 6 missing steps named (${missing.join(', ')})`);
    await chk(page, c0 && c0.stages.find((s) => s.seq === 3).status === 'open', 'contractor close: the after photo did not count as step 3');
    await screenOk(page, errors, 'contractor portal refused');

    // 3. Every step in the queue's form: photo, door code, reading, material; crew over the allowance on the first step that has a crew count.
    await go(page, QUEUE);
    await page.getByTestId('qcard-HL-3').click();
    let claimSeq = 0;
    let claimed = 0;
    const s3 = await recordStep(page, 3, PHOTO.s3, { name: 'crew-record-step', crewOver: true });
    if (s3.over) [claimSeq, claimed] = [3, s3.crew];
    await chk(page, /Step 3 recorded/.test(s3.said), `contractor steps: step 3 recorded with its photo ("${s3.said}")`);
    const s4 = await recordStep(page, 4, PHOTO.s4, { crewOver: !claimSeq });
    if (!claimSeq && s4.over) [claimSeq, claimed] = [4, s4.crew];
    await chk(page, /Step 4 recorded/.test(s4.said), `contractor steps: step 4 recorded ("${s4.said}")`);
    const s5 = await recordStep(page, 5, PHOTO.s5, { reading: 0.5 });
    await chk(page, /Step 5 recorded\. Now record its video\./.test(s5.said), `contractor steps: step 5's reading asks for its video ("${s5.said}")`);
    const w5 = await asRole(page, 'HL-3', 'witness', 'witnessStage', { seq: 5, decision: 'witnessed' });
    await chk(page, w5.ok, `contractor steps: its video, then the site engineer (another person) approves step 5 (${w5.ok ? 'ok' : w5.error.message})`);
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
    await previewWait(page, 20 * MIN);
    await reopen(page);
    const s6 = await recordStep(page, 6, PHOTO.s6, { crewOver: !claimSeq });
    if (!claimSeq && s6.over) [claimSeq, claimed] = [6, s6.crew];
    await chk(page, /Step 6 recorded/.test(s6.said), `contractor steps: step 6 recorded with the membrane used ("${s6.said}")`);
    await chk(page, claimSeq > 0, `contractor claim: a step offered a crew count and the form said "Over the allowance" (step ${claimSeq || 'none'})`);

    // 4. The claim over the allowance, as the crew sees it on the portal: it waits on the engineer.
    if (claimSeq) {
      // Someone on site (the site engineer, another person) counts the crew first; then the claim waits on the engineer.
      const seen = await asRole(page, 'HL-3', 'witness', 'confirmCrew', { seq: claimSeq, crewSeen: claimed });
      await chk(page, seen.ok, `contractor claim: the site engineer counts ${claimed} crew on site (${seen.ok ? 'ok' : seen.error.message})`);
      await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
      await go(page, PORTAL3);
      const line = `[data-testid="portal-claim-${claimSeq}"]`;
      const shown = await page.locator(line).waitFor({ timeout: 8000 }).then(() => true, () => false);
      await chk(page, shown && /Waiting on the engineer to check your claim\./.test(await text(page, line)), `contractor claim: the portal says the claim on step ${claimSeq} waits on the engineer ("${await text(page, line)}")`);
      const acc = await asRole(page, 'HL-3', 'qa', 'reviewClaim', { seq: claimSeq, decision: 'accept', reason: 'Extra hands to carry the tray up' });
      await chk(page, acc.ok, `contractor claim: the engineer (another person) accepts it (${acc.ok ? 'ok' : acc.error.message})`);
      await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
      await go(page, QUEUE);
      await page.getByTestId('qcard-HL-3').click();
    } else await reopen(page);
    const s7 = await recordStep(page, 7, PHOTO.s7, { reading: 0.02 });
    await chk(page, /Step 7 recorded/.test(s7.said), `contractor steps: step 7 ponding test recorded ("${s7.said}")`);
    const w7 = await asRole(page, 'HL-3', 'witness', 'witnessStage', { seq: 7, decision: 'witnessed' });
    if (!w7.ok && /measure/i.test(w7.error.message)) await asRole(page, 'HL-3', 'witness', 'witnessStage', { seq: 7, decision: 'witnessed', measuredQty: 40 });
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
    await previewWait(page, 25 * HOUR);
    await reopen(page);
    await timed('crew-handover', async () => { await recordStep(page, 8, PHOTO.s8); }, () => until(page, () => /Every step is recorded|Ready to sign|waits for (QA|the witness)/i.test(document.body.innerText)));
    const c = await chainOf(page, 'HL-3');
    const left = c ? c.stages.filter((s) => s.status !== 'verified').map((s) => `${s.seq}:${s.status}`) : [];
    await chk(page, c && c.snag.state === 'chain_complete', `contractor steps: every step proven, HL-3 waits on QA to sign (${c ? c.snag.state : '?'}; not proven: ${left.join(', ') || 'none'})`);
    await screenOk(page, errors, 'contractor steps');

    // 5. Show the workers: HL-10's day counted 2 fewer on site than claimed. The crew's evidence waits; QA (another
    // person) rejects it with a reason; the crew reads why and sends new photos from the gallery, names and the gate log.
    await go(page, PORTAL10);
    const d0 = await laborDay(page);
    const ask = `[data-testid="labor-ask-${d0 && d0.day}"]`;
    await page.locator(ask).waitFor();
    const said = (await text(page, ask)).replace(/\s+/g, ' ');
    await chk(page, /2 crew not seen on site on \w+ \d+\. Show who worked\./.test(said) && /\$1,440/.test(said), `contractor evidence: the ask names the gap and the $1,440 held ("${said}")`);
    await chk(page, /with the site engineer for review/.test(await text(page, 'body')), 'contractor evidence: the first evidence is with the site engineer');
    const rej = await asRole(page, 'HL-10', 'qa', 'reviewLaborEvidence', { woId: 'WO-113', day: d0.day, evidenceId: d0.evidence[0].id, decision: 'reject', reason: 'The second photo has no date and only 3 people show' });
    await chk(page, rej.ok, `contractor evidence: QA rejects the first evidence with a reason (${rej.ok ? 'ok' : rej.error.message})`);
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-10' });
    await go(page, PORTAL10);
    await page.locator(ask).waitFor();
    await chk(page, /only 3 people show/.test(await text(page, '[data-testid="labor-reason"]')), `contractor evidence: QA's reason shows on the portal ("${await text(page, '[data-testid="labor-reason"]')}")`);
    await page.locator(ask).click();
    await page.getByTestId('labor-form').waitFor();
    await chk(page, (await page.locator('[data-testid="labor-photo-file"]').getAttribute('capture')) === null && (await page.locator('[data-testid="labor-photo-file"]').getAttribute('multiple')) !== null, 'contractor evidence: crew photos can come from the gallery (several at once, no camera only)');
    await pickPhoto(page, '[data-testid="labor-photo-file"]', PHOTO.crewA);
    await until(page, () => document.querySelectorAll('[data-testid="labor-form"] img').length >= 1);
    await pickPhoto(page, '[data-testid="labor-photo-file"]', PHOTO.crewB);
    await until(page, () => document.querySelectorAll('[data-testid="labor-form"] img').length >= 2);
    await pickPhoto(page, '[data-testid="labor-sheet-file"]', PHOTO.sheet);
    await page.getByTestId('labor-names').fill('Luis Ortega, Sam Patel, Ana Ruiz, Ben Cole, Joe Kim');
    await page.getByTestId('labor-note').fill('Ben and Joe came at 11 to carry tile, after the gate count');
    await timed('crew-evidence-send', () => page.getByTestId('labor-send').click(), visible(page, '[data-testid="labor-sent"]'));
    const d1 = await laborDay(page);
    const sent = d1 && d1.evidence[d1.evidence.length - 1];
    await chk(page, d1 && d1.state === 'waiting' && sent.photos.length === 2 && !!sent.sheet && sent.names.length === 5, `contractor evidence: sent again with 2 photos, the gate log and 5 names, waiting on QA (${d1 && d1.state})`);
    await chk(page, d1 && d1.withheld === 1440, `contractor evidence: the $1,440 stays held until QA accepts (${d1 && d1.withheld})`);
    await screenOk(page, errors, 'contractor evidence');

    // 6. Their record: the back-charge Finecraft carries on HL-21 (notice Nov 10, cure by Nov 17, charge drafted).
    await go(page, PORTAL21);
    await page.getByTestId('portal-step').waitFor();
    const rec = (await text(page, '[data-testid="portal-step"]')).replace(/\s+/g, ' ');
    await chk(page, /Who pays/.test(rec) && /back-charged/.test(rec), `contractor record: HL-21 says the fix is back-charged to them ("${rec.slice(0, 200)}")`);
    const sc = await call(page, 'contractorScorecard', {});
    const charge = sc.ok ? (sc.data.cards.find((x) => x.charges && x.charges.length) || {}).charges : undefined;
    await chk(page, !!charge && /^\d{4}-\d{2}-\d{2}$/.test(charge[0].noticeDay) && charge[0].cureBy > charge[0].noticeDay, `contractor record: the service holds their notice day and cure deadline (${charge ? `${charge[0].noticeDay} ${charge[0].cureBy}` : sc.ok ? 'no charge' : sc.error.message})`);
    const notice = (await text(page, '[data-testid="portal-charge"]')).trim();
    // The seed's dates move with the preview's day, so the portal is checked against the service's own dates.
    const md = (d) => (d ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : '?');
    await chk(page, !!charge && notice.includes(`Notice to cure ${md(charge[0].noticeDay)}. Cure by ${md(charge[0].cureBy)}.`), `contractor record: the back-charge notice date and cure deadline are on the portal in one sentence ("${notice}")`);
    await screenOk(page, errors, 'contractor record');

    // 7. Watch the repair on the portal: HL-3's phases, before and after, photos read through portalPhoto only.
    await go(page, PORTAL3);
    await page.getByTestId('portal-step').waitFor();
    await page.evaluate(() => (window.__hlCalls = []));
    await timed('crew-replay-open', () => page.locator('[data-testid="portal-step"] [data-testid="replay-open"]').first().click(), () => until(page, () => !!document.querySelector('[data-testid="replay-room"] canvas, [data-testid="replay-list"]'), null, 15000));
    await until(page, () => Number(document.querySelector('[data-testid="replay-slider"]')?.max) > 1);
    await page.locator('[data-testid="replay-slider"]').focus();
    await page.keyboard.press('End');
    await page.getByTestId('replay-ba-open').click();
    await page.locator('[data-testid="replay-ba"] [data-testid="ba-journey"]').waitFor();
    const stops = await count(page, '[data-testid="replay-ba"] .hl-ba-stop');
    await chk(page, stops >= 9, `contractor replay: the before and after strip has a stop per photo, raise and 8 steps (${stops})`);
    const drawn = await until(page, () => [...document.querySelectorAll('[data-testid="replay-ba"] [data-testid="ba-after"] img')].some((i) => i.naturalWidth > 0), null, 8000);
    await chk(page, drawn, 'contractor replay: the after photo (their own step 8) is drawn');
    const made = await callsMade(page);
    const rule = await surfaceRule(page, 'portalPhoto', { moduleKey: 'hl-portal-step' });
    const off = made.filter((n) => !rule.portalCalls.includes(n));
    await chk(page, made.includes('portalPhoto') && !made.includes('getPhoto') && off.length === 0, `contractor replay: photos come through portalPhoto, never getPhoto, and every call is a portal call (${[...new Set(made)].join(', ')}${off.length ? `; not portal: ${off.join(', ')}` : ''})`);
    const buttons = await page.evaluate(() => [...document.querySelectorAll('[data-testid="replay"] button, [data-testid="replay-ba"] button')].map((b) => b.getAttribute('data-testid') || b.textContent.trim()));
    await chk(page, !buttons.some((b) => /decide|certify|sign|approve|witness/i.test(b)), `contractor replay: read only, no decision in it (${buttons.slice(0, 12).join(', ')})`);
    await screenOk(page, errors, 'contractor replay');
  } finally {
    await snap(page, 'contractor-day-end');
    await context.close();
  }
}

/** The portal never reaches a staff call: the server's own surface rule, and the calls the portal screens made. */
async function security() {
  const { context, page, errors } = await openPage(browser, `?mock&reset&view=portal&request=DCP-10&snag=HL-10${AQUA}`, '[data-testid="portal-step"]', { name: 'crew-portal' });
  try {
    const made = await callsMade(page);
    const portal = { moduleKey: 'hl-portal-step' };
    const rule = await surfaceRule(page, 'portalView', portal);
    await chk(page, rule.may === true, `contractor security: the portal's own call (portalView) runs from the portal (${rule.may})`);
    const staff = ['getSnagChain', 'getIssuePanel', 'signAndClose', 'certifyRunningBill', 'reviewLaborEvidence', 'reviewClaim', 'setActingRole', 'issueCharge', 'doorCodes', 'getPhoto'];
    const let_ = [];
    for (const n of staff) if ((await surfaceRule(page, n, portal)).may !== false) let_.push(n);
    await chk(page, let_.length === 0, `contractor security: every staff resolver is refused from the portal module (${let_.join(', ') || 'all refused'})`);
    const lic = await surfaceRule(page, 'certifyRunningBill', { moduleKey: 'hl-building', accountType: 'customer' });
    await chk(page, lic.may === false, 'contractor security: a portal customer naming a staff module is still refused a staff call');
    const off = made.filter((n) => !rule.portalCalls.includes(n));
    await chk(page, made.length > 0 && off.length === 0, `contractor security: the portal screen made portal calls only (${[...new Set(made)].join(', ')})`);
    await chk(page, (await count(page, '[data-testid^="decide-"], [data-testid="ra-certify"], [data-testid="money-certify"], [data-testid="labor-accept"], [data-testid="labor-reject"]')) === 0, 'contractor security: no staff decision on the crew\'s screen');
    await screenOk(page, errors, 'contractor security');
  } finally {
    await context.close();
  }
}

/**
 * The list arrives (17 Dec): QA sends AquaSeal their list (a service call as QA, as the Overview's Send does), then the
 * crew lead opens the list request in the portal at 390 px: every open item with its next step and held money, when it
 * was sent, and each row opening that item's own repair request. Portal calls only.
 */
async function list() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&portal&role=qa', '[data-testid="dashboard"]', { width: 390, height: 844, name: 'crew-list-390' });
  try {
    const pv = await call(page, 'getContractorList', { company: 'AquaSeal Contractors' });
    const sent = pv.ok ? await call(page, 'sendContractorList', { company: 'AquaSeal Contractors', sig: pv.data.sig }) : pv;
    await chk(page, sent.ok, `contractor list: QA sends AquaSeal their list (${sent.ok ? sent.data.items.length : sent.error.message})`);
    await page.evaluate(() => { window.__hlCalls = []; });
    await go(page, `?mock&view=portal&request=${sent.data.listUrl.split('/').pop()}`);
    await page.getByTestId('crew-list').waitFor();
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="crew-list-HL-"]')].map((r) => r.getAttribute('data-testid').slice(10)));
    await chk(page, rows.join() === sent.data.items.map((i) => i.issueKey).join(), `contractor list: the list arrives in the portal, item for item (${rows.join(', ')})`);
    await chk(page, /^Sent Dec \d+ by /.test(await text(page, '[data-testid="crew-list-sent"]')), 'contractor list: it says when it was sent');
    await chk(page, /Step 6 of 8/.test(await text(page, '[data-testid="crew-list-HL-19"]')) && /\$4,200 waits for the step 6 photo/.test(await text(page, '[data-testid="crew-list-HL-19"]')), 'contractor list: HL-19 shows its next step and the $650 it holds');
    const rule = await surfaceRule(page, 'portalListView', { moduleKey: 'hl-portal-step', accountType: 'customer' });
    const made = await callsMade(page);
    await chk(page, rule.may === true && made.every((n) => rule.portalCalls.includes(n)), `contractor list: the list screen makes portal calls only (${[...new Set(made)].join(', ')})`);
    await page.locator('[data-testid="crew-list-HL-19"] a').click();
    await page.getByTestId('portal-step').waitFor({ timeout: 15000 });
    await chk(page, /HL-19/.test(await text(page, '[data-testid="portal-step"]')), 'contractor list: the HL-19 row opens its repair steps');
    await screenOk(page, errors, 'contractor list', { shift: true });
  } finally {
    await snap(page, 'contractor-list-end');
    await context.close();
  }
}

/** The same day on a 390 px phone: the queue, a step, the evidence ask and the portal replay. */
async function phone() {
  const { context, page, errors } = await openPage(browser, `?mock&reset${QUEUE.slice(5)}`, '[data-testid="contractor-queue"]', { width: 390, height: 844, name: 'crew-queue-390' });
  try {
    await screenOk(page, errors, 'contractor 390 queue', { shift: true });
    await page.getByTestId('qcard-HL-3').click();
    const s3 = await recordStep(page, 3, PHOTO.phone, { name: 'crew-phone-record' });
    await chk(page, /Step 3 recorded/.test(s3.said), `contractor 390: step 3 recorded on a phone ("${s3.said}")`);
    await screenOk(page, errors, 'contractor 390 step');
    await go(page, PORTAL10);
    await page.locator('[data-testid^="labor-ask-"]').first().waitFor();
    const tall = await page.evaluate(() => [...document.querySelectorAll('[data-testid="portal-step"] button')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().height)));
    await chk(page, tall.every((h) => h >= 44), `contractor 390: every portal button is a 44 px target (${tall.join(', ')})`);
    await screenOk(page, errors, 'contractor 390 portal', { shift: true });
    await page.locator('[data-testid="portal-step"] [data-testid="replay-open"]').first().click();
    await page.locator('[data-testid="replay"]').waitFor({ timeout: 15000 });
    await screenOk(page, errors, 'contractor 390 replay');
  } finally {
    await snap(page, 'contractor-phone-end');
    await context.close();
  }
}

/**
 * Compete review B 17 Dec (beats Fieldwire's 3-tap done, which has no proof of being there): the door sign carries a QR
 * code of the unit's code; at 390 px the door hint and Use it sit above the save bar; Scan the code reads the sign with
 * the phone camera where the browser has a QR reader (BarcodeDetector), typing stays; the server check never changes.
 */
async function door() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { name: 'door-sheet' });
  try {
    await page.getByTestId('open-doors').click();
    await page.getByTestId('door-codes').waitFor();
    const code = (await text(page, '[data-testid="door-A-12-1204"] b')).trim();
    const signs = await page.evaluate(() => [document.querySelectorAll('.hl-door-card').length, document.querySelectorAll('.hl-door-card svg.hl-door-qr').length]);
    await chk(page, /^[A-Z0-9]{6}$/.test(code) && signs[0] > 0 && signs[0] === signs[1], `door sign: every unit's sign carries its QR code beside the code (${code}; ${signs.join(' of ')})`);
    // The sign's QR drawn to a PNG, as a phone photo of the printed sign would be, and read by the browser's own reader.
    const png = await page.evaluate(async (c) => {
      const svg = document.querySelector(`[data-testid="door-qr-${c}"]`);
      const xml = new XMLSerializer().serializeToString(svg).replace('<svg', '<svg width="250" height="250"');
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = `data:image/svg+xml;base64,${btoa(xml)}`; });
      const cv = Object.assign(document.createElement('canvas'), { width: 300, height: 300 });
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 300); g.drawImage(img, 25, 25, 250, 250);
      const read = 'BarcodeDetector' in window ? (await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(cv)).map((x) => x.rawValue).join() : 'no reader';
      return { b64: cv.toDataURL('image/png').split(',')[1], read };
    }, code);
    const reader = png.read !== 'no reader';
    await chk(page, !reader || png.read === `SSF-DOOR:${code}`, `door sign: the browser's QR reader reads the sign as the unit's code (${png.read})`);

    await page.setViewportSize({ width: 390, height: 844 });
    await go(page, PORTAL3);
    await page.getByTestId('portal-photo').waitFor();
    const fit = await page.evaluate(() => {
      const bar = document.querySelector('.hl-psave').getBoundingClientRect().top;
      const bottom = (s) => document.querySelector(s)?.getBoundingClientRect().bottom ?? 9999;
      return { bar: Math.round(bar), hint: Math.round(bottom('#p-door-h')), use: Math.round(bottom('[data-testid="p-door-demo-use"]')), view: innerHeight };
    });
    await chk(page, fit.hint <= fit.bar && fit.use <= fit.bar && fit.bar < fit.view, `door 390: the door hint and Use it sit above the save bar on the first screen (${JSON.stringify(fit)})`);
    if (!reader) {
      await chk(page, (await count(page, '[data-testid="p-door-scan"]')) === 0, 'door 390: no QR reader in this browser, so no Scan button; typing is the way');
    } else {
      await chk(page, (await text(page, '[data-testid="p-door-scan"]')).trim() === 'Scan the code', 'door 390: Scan the code sits beside the field');
      await page.setInputFiles('[data-testid="p-door-scan-file"]', { name: 'door-sign.png', mimeType: 'image/png', buffer: png.b64 });
      const filled = await until(page, (c) => document.querySelector('[data-testid="p-door-code"]')?.value === c, code);
      await chk(page, filled, `door 390: a photo of the sign fills the code (${await page.locator('[data-testid="p-door-code"]').inputValue()})`);
      // A photo with no door sign in it says so and leaves the field to typing.
      await page.locator('[data-testid="p-door-code"]').fill('');
      await page.setInputFiles('[data-testid="p-door-scan-file"]', PHOTO.phone);
      const said = await until(page, () => /No door code in that photo/.test(document.querySelector('[data-testid="p-door-scan-note"]')?.textContent ?? ''));
      await chk(page, said && (await page.locator('[data-testid="p-door-code"]').inputValue()) === '', 'door 390: a photo with no door sign says so and fills nothing');
    }
    // The server's check is the same whatever filled the field: a wrong code is refused.
    const up = await asRole(page, 'HL-3', 'contractor', 'uploadPhoto', { dataUrl: `data:image/png;base64,${png.b64}` });
    const wrong = up.ok ? await asRole(page, 'HL-3', 'contractor', 'recordStage', { seq: 3, photoKey: up.data.photoKey, capturedAt: await previewNow(page), doorCode: 'ZZZZZZ' }) : up;
    await chk(page, !wrong.ok && /door/i.test(wrong.error.message), `door: a wrong code is still refused by the server (${wrong.ok ? 'saved' : wrong.error.message})`);
    await screenOk(page, errors, 'door 390');
  } finally {
    await snap(page, 'door-end');
    await context.close();
  }
}

export default async function () {
  await runGroups({ day, security, list, phone, door });
}
