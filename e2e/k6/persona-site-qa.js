// The site engineer and QA's day in SmartSnagFix (Paula Nash), clicked as a person would: the tower, a unit, the daily
// headcount, a raise from a photo pinned on the unit's plan, the phone walk's drafts kept out of triage until Send
// (a withdrawn row gone), triage with severity (Cosmetic suggests the quick fix and stays picked after Details and a
// reload; a hazard stays Urgent), crew evidence rejected (a reason required) and accepted, a self-approval refused,
// the sign-off that closes HL-10, the handover record, then the warranty: a re-check Not fixed with the AI line labelled
// "AI suggestion", and the before and after slider with its phase strip, an empty "No photo for step N" stop included.
// Then 390 px. The phone app's captures and the crew's own sends are service calls or the crew's portal, said so.
// Run: k6 run e2e/k6/persona-site-qa.js (HL_ONLY=day|warranty|phone). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, asRole, sendVideo, pickPhoto, seedPhoto, chk, finding, go, chainOf, screenOk, runGroups, snap, showList, dataUrl, previewNow, shiftSoFar, claimWords, claimReason } from './lib.js';

const ACTIONS = ['qa-unit-open', 'qa-muster-save', 'qa-raise', 'qa-severity', 'qa-triage', 'qa-evidence-reject', 'qa-evidence-accept', 'qa-claim-accept', 'qa-sign', 'qa-handover-record', 'qa-recheck-send', 'qa-ba-drag', 'qa-ba-stop'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { siteqa: browserScenario({ maxDuration: '15m' }) }, thresholds: t };

const PHOTO = {
  muster: seedPhoto(open, 'muster-e'),
  raise: seedPhoto(open, 'damp-c'),
  capture: seedPhoto(open, 'damp-b'),
  witness: seedPhoto(open, 'gauge-c'),
  recheck: seedPhoto(open, 'opened-c'),
  crewA: seedPhoto(open, 'muster-e'),
  crewB: seedPhoto(open, 'muster2-e'),
  sheet: seedPhoto(open, 'tiles-e'),
  phone: seedPhoto(open, 'damp-d'),
};
const PORTAL10 = '?mock&view=portal&request=DCP-10&snag=HL-10&role=contractor&company=AquaSeal%20Contractors';
const msg = (page) => text(page, '.hl-msg');
const queue = async (page) => {
  const q = await call(page, 'triageQueue', {});
  return q.ok ? q.data.items.map((i) => i.issueKey) : [];
};
const laborDay = async (page) => {
  const r = await call(page, 'laborEvidence', { woId: 'WO-113' });
  return r.ok ? r.data.days.find((d) => d.issueKeys.includes('HL-10')) : undefined;
};
/** QA's Site list, where the headcount and the crew evidence wait. */
async function toSite(page) {
  await go(page, '?mock&role=qa&tab=site');
  await showList(page);
  await page.getByTestId('approvals').waitFor();
}

/** The day at 1440 px: from the tower to the handover record. */
async function day() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'qa-tower' });
  try {
    // 1. The tower, then Unit 1204 by its key (the canvas turns, so the key is the sure way to the unit).
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="tower-canvas"] canvas, [data-testid="flat-grid"]'), null, 15000), 'qa tower: the building is on screen');
    await screenOk(page, errors, 'qa tower', { shift: true });
    await page.evaluate(() => document.querySelector('[data-testid="key-A-12-1204"]')?.focus());
    await timed('qa-unit-open', () => page.keyboard.press('Enter'), visible(page, '[data-testid="unit-view"]', 15000));
    await chk(page, /1204/.test((await page.getByTestId('unit-view').getAttribute('aria-label')) ?? ''), 'qa tower: the key opens Unit 1204');
    await page.keyboard.press('Escape');

    // 2. The daily headcount: AquaSeal's crew counted with a photo.
    await toSite(page);
    await page.getByTestId('crew-today-open').click();
    await page.getByTestId('muster-WO-113-count').fill('3');
    await pickPhoto(page, '[data-testid="muster-WO-113-file"]', PHOTO.muster);
    await page.getByTestId('muster-WO-113-shot').waitFor();
    await timed('qa-muster-save', () => page.getByTestId('muster-save').click(), visible(page, '[data-testid="muster-WO-113-saved"]'));
    await chk(page, /^Saved .* by .*, photo$/.test(await text(page, '[data-testid="muster-WO-113-saved"]')), `qa headcount: saved with who and the photo ("${await text(page, '[data-testid="muster-WO-113-saved"]')}")`);
    await screenOk(page, errors, 'qa site', { shift: false });

    // 3. Raise from a photo on the unit's plan, pinned where it was seen.
    await go(page, '?mock&role=qa&floor=12&flat=A-12-1204&plan=1');
    await page.getByTestId('flat-plan').waitFor();
    const pins = '[data-testid="flat-plan"] [data-testid^="pin-HL-"]';
    const pins0 = await count(page, pins);
    await page.getByTestId('plan-raise').click();
    await page.getByTestId('new-snag').waitFor();
    await pickPhoto(page, '[data-testid="walk-file"]', PHOTO.raise);
    await page.locator('[data-testid="new-snag"] img.hl-photo').waitFor();
    await page.locator('[data-testid="plan-rooms"] button', { hasText: 'Master bath' }).click();
    await page.locator('#st').fill('Grout cracked along the shower tray, water on the floor after use');
    await page.locator('[data-testid="new-snag"] [data-testid="trade-plumbing"]').click();
    await timed('qa-raise', () => page.getByTestId('raise-done').click(), visible(page, '[data-testid="raise-toast"]'));
    const toast = await text(page, '[data-testid="raise-toast"]');
    const raised = (/HL-\d+/.exec(toast) || [])[0];
    await chk(page, /^HL-\d+ went to AquaSeal Contractors/.test(toast), `qa raise: the raise says where it went ("${toast}")`);
    const rc = raised && (await chainOf(page, raised));
    await chk(page, rc && !!rc.snag.photoKey && rc.snag.room === 'Master bath' && rc.snag.unitId === 'A-12-1204', `qa raise: ${raised} carries the photo, unit and room`);
    await chk(page, await until(page, ([s, n]) => document.querySelectorAll(s).length > n, [pins, pins0], 6000), `qa raise: a new pin shows on the open plan (${pins0} before, ${await count(page, pins)} now)`);
    await screenOk(page, errors, 'qa raise', { shift: false });

    // 4. The phone walk (the phone app's calls): rows wait as drafts, out of triage, until Send; a withdrawn row is gone.
    const walk = (row, n) => ({ id: 'walkqa0001', row, n, state: 'draft' });
    const a = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Cabinet door rubs on the frame', walk: walk('rowqaaaaa01', 1), severity: 'standard', dataUrl: dataUrl(PHOTO.capture) });
    const b = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Living', text: 'Not a defect after all, sorry', walk: walk('rowqabbbb02', 2), severity: 'standard', dataUrl: dataUrl(PHOTO.capture) });
    const ka = a.ok ? a.data.issueKey : '';
    const kb = b.ok ? b.data.issueKey : '';
    let q = await queue(page);
    await chk(page, a.ok && b.ok && !q.includes(ka) && !q.includes(kb) && !(await chainOf(page, ka)), `qa walk: two drafts during the walk, neither in triage nor a punch item yet (${q.join(', ')})`);
    await call(page, 'phoneWalk', { issueKey: ka, state: 'sent', text: 'Cabinet door rubs on the frame, top hinge loose', severity: 'cosmetic' });
    await call(page, 'phoneWalk', { issueKey: kb, state: 'withdrawn' });
    q = await queue(page);
    await chk(page, q.includes(ka) && !q.includes(kb) && !(await chainOf(page, kb)), `qa walk: after Send the kept row is in triage and the withdrawn one is gone (${q.join(', ')})`);
    await go(page, `?mock&role=qa&view=panel&issue=${ka}`);
    await page.getByTestId('triage').waitFor();
    await chk(page, (await count(page, '[data-testid="reviewed-words"]')) >= 1 && (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true', 'qa walk: the review\'s words sit beside the first words, and the phone\'s Cosmetic is picked');
    await go(page, `?mock&role=qa&view=panel&issue=${kb}`);
    await page.waitForTimeout(1200);
    await chk(page, (await count(page, '[data-testid="triage"]')) === 0, 'qa walk: the withdrawn row has no triage card');

    // 5. Triage with severity: Cosmetic suggests the quick fix and stays picked; QA confirms it; a hazard stays Urgent.
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Old water stain on the ceiling, dry, paint only', dataUrl: dataUrl(PHOTO.capture) });
    const key = cap.ok ? cap.data.issueKey : '';
    await go(page, `?mock&role=qa&view=panel&issue=${key}`);
    await page.locator('[data-testid="triage"] [data-testid="severity"]').waitFor();
    await timed('qa-severity', () => page.locator('[data-testid="triage"] [data-testid="severity-cosmetic"]').click(), visible(page, '[data-testid="quickfix-suggest"]'));
    await chk(page, /^Cosmetic: a quick fix may do\./.test(await text(page, '[data-testid="quickfix-suggest"]')), 'qa severity: Cosmetic suggests the quick fix in one sentence');
    await page.locator('[data-testid="details"] summary').first().click();
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true', 'qa severity: Cosmetic stays picked after Details opens');
    await go(page, `?mock&role=qa&view=panel&issue=${key}`);
    await page.locator('[data-testid="triage"] [data-testid="severity"]').waitFor();
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').getAttribute('aria-pressed')) === 'true' && (await count(page, '[data-testid="quickfix-suggest"]')) === 1, 'qa severity: after a reload Cosmetic is picked and the suggestion shows');
    await chk(page, (await chainOf(page, key)).snag.lane === 'proven', 'qa severity: nothing moved it to the quick fix on its own');
    await page.getByTestId('quickfix-use').click();
    await chk(page, await until(page, () => !document.querySelector('[data-testid="quickfix-suggest"]')), 'qa severity: the suggestion goes once QA confirms it');
    await chk(page, (await chainOf(page, key)).snag.lane === 'quick', 'qa severity: QA\'s confirmation moves it to the quick fix');
    await timed('qa-triage', () => page.getByTestId('triage-accept').click(), () => until(page, () => !document.querySelector('[data-testid="triage"]')));
    const tc = await chainOf(page, key);
    await chk(page, tc && tc.snag.triage === 'accepted' && !!tc.snag.woId, `qa triage: accepted onto a work order (${tc ? `${tc.snag.triage} ${tc.snag.woId}` : '?'})`);
    // Was a FINDING (16 Dec): Accept re-ran the lane suggestion and undid QA's quick fix. QA's choice now survives.
    await chk(page, tc && tc.snag.lane === 'quick', `qa triage: the quick fix QA confirmed survives Accept (lane ${tc && tc.snag.lane})`);
    const hz = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Sparks from the outlet by the sink', dataUrl: dataUrl(PHOTO.capture) });
    const hk = hz.ok ? hz.data.issueKey : '';
    await go(page, `?mock&role=qa&view=panel&issue=${hk}`);
    await page.locator('[data-testid="triage"] [data-testid="severity"]').waitFor();
    await chk(page, (await page.locator('[data-testid="severity-cosmetic"]').isDisabled()) && !(await page.locator('[data-testid="severity-urgent"]').isDisabled()), 'qa severity: a hazard offers Urgent only');
    const lower = await call(page, 'setSeverity', { issueKey: hk, severity: 'cosmetic' });
    await chk(page, !lower.ok && /stays Urgent/.test(lower.error.message), `qa severity: the server refuses lowering a hazard ("${lower.ok ? 'saved' : lower.error.message}")`);
    await screenOk(page, errors, 'qa triage');

    // 6. Crew evidence: HL-10's day has 2 workers not seen. Reject needs a reason; the crew sends more; QA accepts.
    await toSite(page);
    const d0 = await laborDay(page);
    const row = `[data-testid="labor-review-WO-113-${d0.day}"]`;
    await page.locator(row).click();
    await page.getByTestId('labor-reject').waitFor();
    await chk(page, (await count(page, '[data-testid="labor-ev-photo"]')) >= 2, 'qa evidence: the crew\'s photos show before the decision');
    await page.getByTestId('labor-reject').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="labor-review-error"]')?.innerText.trim()) && (await laborDay(page)).state === 'waiting', `qa evidence: Reject with no reason says why and changes nothing ("${await text(page, '[data-testid="labor-review-error"]')}")`);
    await page.getByTestId('labor-review-reason').fill('The second photo has no date and only 3 people show');
    await timed('qa-evidence-reject', () => page.getByTestId('labor-reject').click(), () => until(page, () => !!document.querySelector('[data-testid="labor-review-done"]')));
    await chk(page, (await laborDay(page)).state === 'rejected', 'qa evidence: rejected with the reason, the money stays held');
    // The crew (another person) reads why on its portal and sends new evidence.
    await go(page, PORTAL10);
    await page.locator(`[data-testid="labor-ask-${d0.day}"]`).click();
    await page.getByTestId('labor-form').waitFor();
    await pickPhoto(page, '[data-testid="labor-photo-file"]', PHOTO.crewA);
    await until(page, () => document.querySelectorAll('[data-testid="labor-form"] img').length >= 1);
    await pickPhoto(page, '[data-testid="labor-photo-file"]', PHOTO.crewB);
    await until(page, () => document.querySelectorAll('[data-testid="labor-form"] img').length >= 2);
    await pickPhoto(page, '[data-testid="labor-sheet-file"]', PHOTO.sheet);
    await page.getByTestId('labor-names').fill('Luis Ortega, Sam Patel, Ana Ruiz, Ben Cole, Joe Kim');
    await page.getByTestId('labor-send').click();
    await page.getByTestId('labor-sent').waitFor();
    await toSite(page);
    await page.locator(row).click();
    await page.getByTestId('labor-accept').waitFor();
    await page.getByTestId('labor-accept-count').fill('2');
    await page.getByTestId('labor-review-reason').fill('The gate log names all five');
    await timed('qa-evidence-accept', () => page.getByTestId('labor-accept').click(), () => until(page, () => !!document.querySelector('[data-testid="labor-review-done"]')));
    const d1 = await laborDay(page);
    await chk(page, d1.state === 'clear' && d1.notSeen === 0 && d1.seen === 5, `qa evidence: accepted, the day's headcount is 5 with nobody unseen (${d1.state}, seen ${d1.seen})`);
    await screenOk(page, errors, 'qa evidence');

    // 7. A self-approval: the demo person recorded HL-2's pressure test and its video as the crew, then as the site engineer tries to approve it.
    const up = await asRole(page, 'HL-2', 'contractor', 'uploadPhoto', { dataUrl: dataUrl(PHOTO.witness) });
    const rec = up.ok ? await asRole(page, 'HL-2', 'contractor', 'recordStage', { seq: 5, photoKey: up.data.photoKey, capturedAt: await previewNow(page), reading: 0.4, doorCode: (await chainOf(page, 'HL-2')).demoDoorCode }) : up;
    await chk(page, rec.ok, `qa self-approval: HL-2 step 5 recorded as the crew (${rec.ok ? rec.data.status : rec.error.message})`);
    await sendVideo(page, 'HL-2', 5);
    await go(page, '?mock&role=qa&view=panel&issue=HL-2');
    await page.getByTestId('decide-witness').click();
    await chk(page, (await until(page, () => !!document.querySelector('[data-testid="demo-override"]'))) && /yourself/.test(await msg(page)), `qa self-approval: approving a step you recorded is refused ("${await msg(page)}")`);
    await chk(page, (await chainOf(page, 'HL-2')).stages.find((s) => s.seq === 5).status === 'witness_pending', 'qa self-approval: the step still waits for a different site engineer');

    // 8. HL-10: QA checks the claim on its card; the sign-off (a site engineer who recorded no step) closes it.
    await go(page, '?mock&role=qa&view=panel&issue=HL-10');
    await page.getByTestId('decide-claim').waitFor();
    // Compete review 17 Dec: above the allowance the reason comes first (a chip or a note), and Accept names its dollars.
    // Review B: it says what it pays; here QA accepted the crew evidence earlier in the day, so every worker counts as seen.
    const { label } = await claimWords(page);
    const asked = await claimReason(page);
    await chk(page, /^Accept: pays (\d+ seen, )?\$\d[\d,]* over allowance(; \$\d[\d,]* stays held until crew evidence)?$/.test(label) && !asked.sentEarly, `site-qa claim: Accept says what it pays, and waits for a reason (${label}, ${JSON.stringify(asked)})`);
    await page.locator('[data-testid="decide-claim-why"] input').fill('Extra hand needed to carry the tiles up');
    await timed('qa-claim-accept', () => page.getByTestId('decide-claim').click(), () => until(page, () => /Claim on step 6 accepted: Extra hand needed/.test(document.body.innerText)));
    await chk(page, (await count(page, '[data-testid="claim-note"]')) === 0, 'site-qa claim: the typed reason is saved with the accept, no box after');
    await go(page, '?mock&role=qa&view=panel&issue=HL-10');
    await page.getByTestId('decide-sign').waitFor();
    await chk(page, /^Every step is proven\. Sign and close HL-10\.$/.test(await text(page, '[data-testid="decide"] h3')), 'qa sign-off: the proven item waits on the sign-off card');
    await timed('qa-sign', () => page.getByTestId('decide-sign').click(), visible(page, '[data-testid="closed-sentence"]'));
    const c10 = await chainOf(page, 'HL-10');
    await chk(page, c10 && (c10.snag.state === 'closed' || c10.snag.state === 'signed'), `qa sign-off: HL-10 is closed (${c10 ? c10.snag.state : '?'})`);

    // 9. The handover record: Overview lists the units with every item proven; Create record writes the Confluence page.
    await go(page, '?mock&role=qa&tab=overview');
    await showList(page);
    await page.getByTestId('flats').waitFor();
    const ready = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="flat-row-"]')].map((r) => r.dataset.testid.slice(9)));
    const unit = ready.includes('A-14-1401') ? 'A-14-1401' : ready[0];
    await chk(page, ready.includes('A-14-1401'), `qa handover: Unit 1401 is ready for its record once HL-10 closed (${ready.join(', ')})`);
    await timed('qa-handover-record', () => page.getByTestId(`make-report-${unit}`).click(), visible(page, `[data-testid="report-link-${unit}"]`));
    const href = await page.getByTestId(`report-link-${unit}`).getAttribute('href');
    await chk(page, /\/wiki\/spaces\/.+\/pages\/\d+/.test(href || ''), `qa handover: the record links its Confluence page (${href})`);
    await screenOk(page, errors, 'qa handover');
  } finally {
    await snap(page, 'site-qa-day-end');
    await context.close();
  }
}

/** The warranty: a re-check says Not fixed (AI suggestion beside it), then the before and after of a comeback. */
async function warranty() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'qa-warranty' });
  try {
    // A quick fix done weeks ago, all on site photos (no demo samples, so the AI check runs): the phone app raised it,
    // QA set Cosmetic and accepted it, the crew sent the after photo, the site engineer signed. Service calls as those people.
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Paint scuffed on the hallway wall by the door', dataUrl: dataUrl(PHOTO.capture) });
    const k = cap.ok ? cap.data.issueKey : '';
    await asRole(page, k, 'qa', 'setSeverity', { severity: 'cosmetic' });
    await asRole(page, k, 'qa', 'triageSnag', { decision: 'accept', discipline: 'architectural', room: 'Kitchen' });
    const up = await asRole(page, k, 'contractor', 'uploadPhoto', { dataUrl: dataUrl(PHOTO.sheet) });
    const rec = up.ok ? await asRole(page, k, 'contractor', 'recordStage', { seq: 1, photoKey: up.data.photoKey, capturedAt: await previewNow(page), doorCode: (await chainOf(page, k)).demoDoorCode }) : up;
    const sg = await asRole(page, k, 'qa', 'signAndClose', {});
    await chk(page, rec.ok && sg.ok, `qa recheck: ${k}, a quick fix with its after photo, was signed and closed (${sg.ok ? sg.data.state : sg.error.message})`);
    await call(page, 'setActingRole', { role: 'qa' });
    await go(page, `?mock&role=qa&view=panel&issue=${k}`);
    await page.getByTestId('chain').waitFor();
    await page.getByTestId('recheck-open').click();
    await page.locator('[data-testid="recheck"][data-screen="photo"]').waitFor();
    await chk(page, (await count(page, '[data-testid="recheck-before"] img')) === 1, 'qa recheck: the old proof photo sits beside the new one');
    await pickPhoto(page, '[data-testid="recheck-file"]', PHOTO.recheck);
    await page.getByTestId('recheck-new').waitFor();
    await page.getByTestId('recheck-next').click();
    await page.getByTestId('recheck-notfixed').click();
    await page.getByTestId('recheck-words').fill('The scuff shows through the new paint');
    if (await page.locator('[data-testid="recheck-step"]').count()) await page.locator('[data-testid="recheck-step"]').selectOption({ index: 1 });
    await page.getByTestId('recheck-words-next').click();
    await page.locator('[data-testid="recheck"][data-screen="danger"]').waitFor();
    await timed('qa-recheck-send', () => page.getByTestId('recheck-danger-no').click(), () => until(page, () => /came back as HL-\d+/.test(document.body.innerText)));
    const c = await chainOf(page, k);
    await chk(page, !!(c && c.cameBackAs), `qa recheck: Not fixed reopens ${k} as a comeback (${c && c.cameBackAs})`);
    // The AI line the re-check ran: labelled a suggestion; QA's Not fixed stands whatever it says.
    await go(page, `?mock&role=qa&view=panel&issue=${k}`);
    await page.getByTestId('chain').waitFor();
    const ai = await until(page, () => /AI suggestion/.test(document.querySelector('[data-testid="ba-ai"]')?.innerText ?? '') && !!document.querySelector('[data-testid="ba-ai-line"]'), null, 10000);
    const aiText = (await text(page, '[data-testid="ba-ai"]')).replace(/\s+/g, ' ');
    await chk(page, ai && /^AI suggestion/.test(aiText) && /(Still there|Looks fixed|Cannot tell):/.test(aiText), `qa recheck: the AI compare line says "AI suggestion" and what it saw ("${aiText.slice(0, 160)}")`);
    const c2 = await chainOf(page, k);
    await chk(page, c2 && !!c2.cameBackAs, 'qa recheck: the AI line never undoes QA\'s Not fixed');
    await chk(page, (await count(page, '[data-testid="came-back"]')) === 1, 'qa recheck: the item says it came back');
    await screenOk(page, errors, 'qa recheck');

    // The before and after of HL-19 (a comeback with steps to record): drag the slider, step the phases, an empty stop.
    await go(page, '?mock&role=qa&view=panel&issue=HL-19');
    const card = '[data-testid="ba-card"]';
    await page.locator(card).waitFor();
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start' }), card);
    const frame = `${card} [data-testid="ba-slider"]`;
    const box = await page.locator(frame).boundingBox();
    const y = box.y + box.height / 2;
    await timed('qa-ba-drag', async () => {
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.3, y, { steps: 4 });
      await page.mouse.move(box.x + box.width * 0.2, y, { steps: 4 });
      await page.mouse.up();
    }, () => until(page, (s) => Number(document.querySelector(s).getAttribute('data-split')) <= 22, frame));
    const split = Number(await page.locator(frame).getAttribute('data-split'));
    await chk(page, split >= 18 && split <= 22, `qa before and after: a drag to a fifth moves the split there (${split})`);
    await chk(page, (await page.locator(`${card} [data-testid="ba-ai-line"]`).getAttribute('data-verdict')) === 'still_there' && /AI suggestion/.test(await text(page, `${card} [data-testid="ba-ai"]`)), 'qa before and after: the comeback\'s AI line says Still there, labelled AI suggestion');
    await page.locator(`${card} [data-testid="ba-all"] > summary`).click();
    const gaps = await page.evaluate((s) => [...document.querySelectorAll(`${s} .hl-ba-stop.gap`)].map((b) => b.getAttribute('aria-label')), card);
    await chk(page, gaps.length >= 1 && /No photo for step 6/.test(gaps[0]), `qa before and after: steps with no photo are empty stops named for the step (${gaps.join(', ')})`);
    await timed('qa-ba-stop', () => page.locator(`${card} [data-testid="ba-stop-6"]`).click(), () => until(page, (s) => /No photo for step 6/.test(document.querySelector(`${s} [data-testid="ba-after"]`)?.innerText ?? ''), card));
    await chk(page, (await page.evaluate((s) => getComputedStyle(document.querySelector(`${s} .hl-ba-stop.gap`)).borderStyle, card)) === 'dashed', 'qa before and after: an empty stop is dashed');
    await page.locator(`${card} [data-testid="ba-stop-1"]`).click();
    await page.keyboard.press('ArrowRight');
    await chk(page, await until(page, (s) => document.querySelector(`${s} [data-testid="ba-journey"]`).getAttribute('data-end') === '2', card, 3000), 'qa before and after: ArrowRight on the strip moves both photos one phase');
    await screenOk(page, errors, 'qa before and after');
  } finally {
    await snap(page, 'site-qa-warranty-end');
    await context.close();
  }
}

/** 390 px: the Site list, a triage card, the before and after. */
async function phone() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=site', '[data-testid="dashboard"]', { width: 390, height: 844, name: 'qa-390' });
  try {
    await showList(page);
    await page.getByTestId('approvals').waitFor();
    await screenOk(page, errors, 'qa 390 site', { shift: true });
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Sparks from the outlet by the sink', dataUrl: dataUrl(PHOTO.phone) });
    await go(page, `?mock&role=qa&view=panel&issue=${cap.ok ? cap.data.issueKey : ''}`);
    await page.locator('[data-testid="severity"]').waitFor();
    const h = await page.evaluate(() => document.querySelector('[data-testid="severity-urgent"]').getBoundingClientRect().height);
    await chk(page, h >= 44, `qa 390: each severity choice is a 44 px target (${h})`);
    await screenOk(page, errors, 'qa 390 triage');
    await go(page, '?mock&role=qa&view=panel&issue=HL-19');
    await page.locator('[data-testid="ba-card"]').waitFor();
    const fb = await page.locator('[data-testid="ba-card"] [data-testid="ba-slider"]').boundingBox();
    await chk(page, fb && fb.width >= 300, `qa 390: the slider is nearly the full width (${fb && Math.round(fb.width)})`);
    const s = await shiftSoFar(page);
    await chk(page, s.total < 0.1, `qa 390: the panel does not jump as the photos load (${s.total.toFixed(3)} ${s.big})`);
    await screenOk(page, errors, 'qa 390 before and after');
    // Compete review 17 Dec (Procore's item page has no box): the held band is plain, the gate sentence one line beside
    // the tag, "Waiting on" said once (the first line); the refused close keeps its red card for the wow moment.
    await go(page, '?mock&role=qa&view=panel&issue=HL-3');
    await page.locator('[data-testid="gate"]').waitFor();
    const held = await page.evaluate(() => {
      const card = document.querySelector('.hl-jobcard');
      const cs = getComputedStyle(card);
      const h3 = getComputedStyle(document.querySelector('[data-testid="gate"] h3'));
      return { state: card.dataset.state, bg: cs.backgroundColor, rule: cs.borderTopColor, h3: parseFloat(h3.fontSize), next: document.querySelectorAll('.hl-gate-next').length, why: [...document.querySelectorAll('.hl-gate-why')].filter((e) => e.getClientRects().length).length };
    });
    await chk(page, held.state === 'held' && /rgba\(0, 0, 0, 0\)|transparent/.test(held.bg) && held.h3 <= 16 && held.next === 0 && held.why === 0, `qa 390 HL-3: the held band has no fill, one plain line, no repeated "Waiting on" (${JSON.stringify(held)})`);
    await page.evaluate(() => document.querySelector('[data-testid="close-snag"]').click());
    await page.locator('[data-testid="gate-rules"]').waitFor();
    // Slice 2 fix M2: no fill on the refused close; a brick top rule, the step rail and one line for the missing photos.
    const red = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.hl-jobcard')); return { state: document.querySelector('.hl-jobcard').dataset.state, bg: c.backgroundColor, rule: c.borderTopColor, frames: document.querySelectorAll('[data-testid="gate-rail"] li.missing').length, line: document.querySelector('[data-testid="gate-photos"]')?.textContent ?? '' }; });
    await chk(page, red.state === 'refused' && /rgba\(0, 0, 0, 0\)|transparent/.test(red.bg) && red.rule !== held.rule && red.frames === 6 && red.line === 'Steps 3 to 8 need a photo from AquaSeal Contractors.', `qa 390 HL-3: the refused close is a brick rule, six empty frames and one line, no fill (${JSON.stringify(red)})`);
  } finally {
    await snap(page, 'site-qa-phone-end');
    await context.close();
  }
}

export default async function () {
  await runGroups({ day, warranty, phone });
}
