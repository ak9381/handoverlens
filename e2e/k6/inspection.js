// The video check on a critical step, clicked as each person would (docs/superpowers/specs/2026-12-18-site-engineer-
// inspection-design.md): the contractor records a video and says what he did (the phone keeps 6 frames and the words),
// the AI check marks it Green or Suspicious, and the site engineer approves, visits within 24 hours or rejects. The
// next step stays locked until he approves. The AI never decides. HL-2's step 5 (the pressure test) is the step.
// The contractor's earlier record of step 5 and, where a group is about the engineer, the video itself are service
// calls as that person, said so where they happen.
// Run: k6 run e2e/k6/inspection.js (HL_ONLY=contractor|green|suspicious|reject|aifail|own|vp|owner|phone|shots).
// HL_SHOTS=<folder> keeps screenshots; HL_ONLY=shots writes the review set (3 sizes, light and dark) there.
import { browser } from 'k6/browser';
import encoding from 'k6/encoding';
import { actionMs, browserScenario, thresholds, openPage, timed, visible, text, count, until, call, asRole, previewWait, previewNow, seedPhoto, dataUrl, chk, go, chainOf, screenOk, runGroups, snap } from './lib.js';

const ACTIONS = ['crew-video-read', 'crew-video-send', 'eng-check-open', 'eng-approve', 'eng-visit', 'eng-visit-save', 'eng-reject'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
// Reading 6 frames out of a video in the browser seeks the video 6 times; sending uploads 6 frames then the video.
t['action_ms{action:crew-video-read}'] = ['max<4000'];
t['action_ms{action:crew-video-send}'] = ['max<3000'];
export const options = { scenarios: { inspection: browserScenario({ maxDuration: '15m' }) }, thresholds: t };

const VIDEO = { name: 'step5.mp4', mimeType: 'video/mp4', buffer: encoding.b64encode(open('../../static/building/public/seed/clip-sample.mp4', 'b')) };
const STEP = seedPhoto(open, 'gauge-c');
const REDO = seedPhoto(open, 'gauge.jpg'.replace('.jpg', ''));
const FRAMES = ['gauge-b', 'gauge-d', 'gauge-e', 'gauge-f', 'gauge-h', 'gauge-i'].map((k) => seedPhoto(open, k));
const VISIT = seedPhoto(open, 'gauge-j');
const KEY = 'HL-2';
const HOUR = 3_600_000;
const SAID = 'Pressure test at 100 psi. The gauge held for 15 minutes with no drop.';
const msg = (page) => text(page, '.hl-msg');
const company = async (page) => (await chainOf(page, KEY))?.workorder?.contractorName ?? '';
const crewPanel = async (page) => `?mock&role=contractor&view=panel&issue=${KEY}&company=${encodeURIComponent(await company(page))}`;
const ENG = `?mock&as=sam-engineer&role=qa&view=panel&issue=${KEY}`;

/** The crew records step 5, the critical pressure test (the contractor, as a service call). */
async function recordStep5(page, photo = STEP) {
  const c = await chainOf(page, KEY);
  const up = await asRole(page, KEY, 'contractor', 'uploadPhoto', { dataUrl: dataUrl(photo) });
  const r = up.ok ? await asRole(page, KEY, 'contractor', 'recordStage', { seq: 5, photoKey: up.data.photoKey, capturedAt: await previewNow(page), reading: 0.4, doorCode: c && c.demoDoorCode }) : up;
  return r;
}
/** The crew's video of step 5 as the phone sends it: 6 frames, then the words (the contractor, as a service call). */
async function sendVideo(page) {
  const keys = [];
  for (const f of FRAMES) {
    const up = await asRole(page, KEY, 'contractor', 'uploadPhoto', { dataUrl: dataUrl(f) });
    if (up.ok) keys.push(up.data.photoKey);
  }
  return asRole(page, KEY, 'contractor', 'inspectVideo', { seq: 5, frames: keys, transcript: SAID });
}
const step = async (page, seq) => (await chainOf(page, KEY))?.stages.find((s) => s.seq === seq);
/** The engineer's check: his decision card, and the frames open in the step under it. */
async function openCheck(page, name = 'eng-check-open') {
  const t0 = Date.now();
  await page.getByTestId('decide-witness').waitFor();
  await page.getByTestId('inspect-5').waitFor();
  timedDone(name, t0);
}
const timedDone = (name, t0) => actionMs.add(Date.now() - t0, { action: name });
const approve = (page) => page.getByRole('button', { name: 'Approve step 5' }).first();

/** 1. Contractor: step 5 recorded, the video card asks; he films, says what he did, sends, and waits. Step 6 stays locked. */
async function contractor() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'crew-open' });
  try {
    const r5 = await recordStep5(page);
    await chk(page, r5.ok && r5.data.status === 'witness_pending', `contractor: step 5 waits for its video check (${r5.ok ? r5.data.status : r5.error.message})`);
    await go(page, await crewPanel(page));
    await page.getByTestId('record-video-5').waitFor();
    const lead = await text(page, '[data-testid="record-video-5"] .hl-inspect-lead');
    await chk(page, /^Step 5 is hard to check once covered\. Record a 30 second video and say what you did\.$/.test(lead), `contractor: the card asks for a 30 second video ("${lead}")`);
    await chk(page, (await page.locator('[data-testid="video-input-5"]').getAttribute('capture')) === null, 'contractor: the video step offers the camera or the library (no capture attribute), so a glasses video can be picked');
    await chk(page, (await count(page, '[data-testid="video-send-5"]')) === 0 && /^Record the video of step 5$/.test((await text(page, '[data-testid="video-pick-5"]')).trim()), 'contractor: the pinned bar holds one live action, Record the video of step 5');
    // Step 6 is locked on the server, not only on screen.
    const six = await asRole(page, KEY, 'contractor', 'recordStage', { seq: 6, photoKey: 'x', capturedAt: await previewNow(page) });
    await chk(page, !six.ok && /locked/.test(six.error.message), `contractor: step 6 is refused while step 5 waits (${six.ok ? 'saved' : six.error.message})`);
    await timed('crew-video-read', () => page.setInputFiles('[data-testid="video-input-5"]', VIDEO), () => until(page, () => document.querySelectorAll('[data-testid="record-video-5"] .hl-inspect-frames img').length === 6, null, 8000));
    const shown = await count(page, '[data-testid="record-video-5"] .hl-inspect-frames img');
    await chk(page, shown === 6, `contractor: the phone keeps 6 frames of the video (${shown})`);
    const sizes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="record-video-5"] .hl-inspect-frames img')].map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, n: i.src.length })));
    await chk(page, sizes.every((s) => Math.max(s.w, s.h) <= 768 && s.n <= 230000), `contractor: each frame is 768 px or less and 170 KB or less (${JSON.stringify(sizes[0])})`);
    await page.getByTestId('video-said-5').fill(SAID);
    await snap(page, 'contractor-video-ready');
    await timed('crew-video-send', () => page.getByTestId('video-send-5').click(), visible(page, '[data-testid="inspect-wait-5"]', 15000));
    const wait = await text(page, '[data-testid="inspect-wait-5"]');
    await chk(page, /^Wait for the site engineer to check step 5\.$/.test(wait.trim()), `contractor: he waits, with no date given ("${wait.trim()}")`);
    const s5 = await step(page, 5);
    const ins = s5 && s5.record && s5.record.inspection;
    await chk(page, ins && ins.frames.length === 6 && ins.transcript === SAID && !ins.report, `contractor: he reads his 6 frames and his words, never the AI check's report (${ins ? `${ins.frames.length} frames, report ${ins.report ? 'shown' : 'hidden'}` : 'none'})`);
    const eng = await asRole(page, KEY, 'qa', 'getSnagChain', {});
    const mark = eng.ok ? eng.data.stages.find((x) => x.seq === 5).record.inspection.report.mark : '';
    await chk(page, mark === 'green', `contractor: the site engineer reads the AI check's mark (${mark})`);
    await call(page, 'setActingRole', { role: 'contractor', issueKey: KEY });
    const again = await sendVideo(page);
    await chk(page, !again.ok && /already sent/.test(again.error.message), `contractor: a second video is refused (${again.ok ? 'saved' : again.error.message})`);
    const self = await asRole(page, KEY, 'contractor', 'witnessStage', { seq: 5, decision: 'witnessed' });
    await chk(page, !self.ok, 'contractor: he can never approve his own step');
    await screenOk(page, errors, 'contractor video');
  } finally {
    await snap(page, 'contractor-end');
    await context.close();
  }
}

/** 2. Green: the engineer sees the mark and the frames, approves, and step 6 opens. */
async function green() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'green' });
  try {
    await recordStep5(page);
    const v = await sendVideo(page);
    await chk(page, v.ok && v.data.inspection.report.mark === 'green', `green: the AI check marks it Green (${v.ok ? v.data.inspection.report.mark : v.error.message})`);
    await go(page, ENG);
    await openCheck(page);
    const card = await text(page, '[data-testid="decide"] h3');
    await chk(page, /^Check the video of step 5\.$/.test(card), `green: the engineer's card names the check ("${card}")`);
    await chk(page, (await count(page, '[data-testid="decide-frames"] li')) === 6 && (await count(page, '[data-testid="decide"] .hl-decide-photo')) === 0, 'green: the card shows the 6 frames in place of the step photo');
    await chk(page, (await count(page, '[data-testid="decide-witness"]')) === 1 && (await count(page, '[data-testid="decide-visit"]')) === 1 && (await count(page, '[data-testid="decide-reject"]')) === 1, 'green: Approve, Visit within 24 hours and Reject are all on the card');
    const cardMark = await text(page, '[data-testid="decide-mark"]');
    await chk(page, /^Video check: Green\. /.test(cardMark), `green: the card carries the AI check's line ("${cardMark}")`);
    const mark = await text(page, '[data-testid="inspect-mark-5"]');
    await chk(page, /^Video check: Green\. /.test(mark), `green: one line says the mark and a reason ("${mark}")`);
    await chk(page, (await count(page, '[data-testid^="inspect-frame-"]')) === 6, 'green: the 6 frames are the picture');
    await page.getByTestId('inspect-frame-1').click();
    await chk(page, await until(page, () => !!document.querySelector('.hl-inspect-big'), null, 5000), 'green: a frame opens large on a tap');
    await page.locator('[data-testid="inspect-more-5"] summary').click();
    await chk(page, (await text(page, '[data-testid="inspect-more-5"]')).includes(SAID), 'green: what he said is one tap away');
    await chk(page, (await count(page, '[data-testid="inspect-visit-5"]')) === 1 && (await count(page, '[data-testid="reject-reason-5"]')) === 1, 'green: Visit within 24 hours and Reject are there too; the AI decides nothing');
    await snap(page, 'green-check');
    await timed('eng-approve', () => approve(page).click(), () => until(page, () => /Step 5 approved/.test(document.body.innerText)));
    const s5 = await step(page, 5);
    const s6 = await step(page, 6);
    await chk(page, s5 && s5.status === 'verified' && s6 && s6.status === 'open', `green: step 5 is proven and step 6 opens (${s5 && s5.status}, ${s6 && s6.status})`);
    await screenOk(page, errors, 'engineer green');
  } finally {
    await snap(page, 'green-end');
    await context.close();
  }
}

/** 3. Suspicious: he visits within 24 hours (the clock shows, then late), records what he saw, then approves. */
async function suspicious() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&inspect=suspicious&role=qa', '[data-testid="building"]', { name: 'suspicious' });
  try {
    await recordStep5(page);
    const v = await sendVideo(page);
    await chk(page, v.ok && v.data.inspection.report.mark === 'suspicious', `suspicious: the AI check marks it Suspicious (${v.ok ? v.data.inspection.report.mark : v.error.message})`);
    await go(page, ENG);
    await openCheck(page);
    const mark = await text(page, '[data-testid="inspect-mark-5"]');
    await chk(page, /^Video check: Suspicious\. /.test(mark), `suspicious: the mark and its reason ("${mark}")`);
    await chk(page, (await count(page, '[data-testid="inspect-5"] .hl-inspect-frame.marked')) === 1 && (await count(page, '[data-testid="decide-frames"] .hl-inspect-frame.marked')) === 1, 'suspicious: the frame the reason names is marked, on the card and in the step');
    // Play this moment: a tap on the reason's frame opens that frame large on the card; a reason with no frame has no tap.
    await page.locator('[data-testid="inspect-more-5"] summary').click();
    await page.locator('[data-testid="inspect-5"] [data-testid="inspect-moment-6"]').click();
    await chk(page, await until(page, () => document.querySelector('[data-testid="inspect-5"] [data-testid="inspect-big"]')?.dataset.frame === '6'), 'suspicious: a tap on "Frame 6." opens frame 6 large, the moment it was called out');
    await chk(page, (await count(page, '[data-testid="inspect-5"] [data-testid^="inspect-moment-"]')) === 1, 'suspicious: only the reason that names a frame is a tap');
    await timed('eng-visit', () => page.getByTestId('inspect-visit-5').click(), visible(page, '[data-testid="inspect-clock-5"]'));
    const clock = await text(page, '[data-testid="inspect-clock-5"]');
    await chk(page, /^Visit due in 2[34] h\.$/.test(clock.trim()), `suspicious: a 24 hour clock shows ("${clock.trim()}")`);
    const early = await asRole(page, KEY, 'qa', 'witnessStage', { seq: 5, decision: 'witnessed' });
    await chk(page, !early.ok && /visit/.test(early.error.message), `suspicious: approve waits for what he saw on the visit (${early.ok ? 'approved' : early.error.message})`);
    const crewView = await asRole(page, KEY, 'contractor', 'getSnagChain', {});
    await chk(page, crewView.ok, 'suspicious: the contractor still reads the item');
    await snap(page, 'suspicious-visit');
    // A day and an hour later the clock is late, worked out when read.
    await previewWait(page, 25 * HOUR);
    await go(page, ENG);
    await openCheck(page, 'eng-check-reopen');
    const late = await text(page, '[data-testid="inspect-clock-5"]');
    await chk(page, /^Visit is \d+ h late\.$/.test(late.trim()), `suspicious: the overdue visit shows as late ("${late.trim()}")`);
    await page.setInputFiles('[data-testid="inspect-photo-input-5"]', VISIT);
    await page.locator('[data-testid="inspect-findings-form-5"] .hl-inspect-frames img').waitFor();
    await page.getByTestId('inspect-note-5').fill('Gauge read 100 psi after 15 minutes.');
    await timed('eng-visit-save', () => page.getByTestId('inspect-save-5').click(), visible(page, '[data-testid="inspect-findings-5"]'));
    await snap(page, 'suspicious-findings');
    await approve(page).click();
    await chk(page, await until(page, () => /Step 5 approved/.test(document.body.innerText)), `suspicious: approved after the visit ("${await msg(page)}")`);
    const s6 = await step(page, 6);
    await chk(page, s6 && s6.status === 'open', 'suspicious: step 6 opens');
    await screenOk(page, errors, 'engineer suspicious');
  } finally {
    await snap(page, 'suspicious-end');
    await context.close();
  }
}

/** 4. Reject with a reason: the contractor records step 5 again and sends a new video. */
async function reject() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'reject' });
  try {
    await recordStep5(page);
    await sendVideo(page);
    await go(page, ENG);
    await openCheck(page);
    const select = page.getByTestId('reject-reason-5');
    const reason = await page.evaluate(() => [...document.querySelectorAll('[data-testid="reject-reason-5"] option')].map((o) => o.value).find((x) => x && x !== 'Other'));
    await select.selectOption(reason);
    await snap(page, 'reject-reason');
    await timed('eng-reject', () => page.getByRole('button', { name: 'Reject' }).last().click(), () => until(page, () => /Step 5 rejected/.test(document.body.innerText)));
    const s5 = await step(page, 5);
    await chk(page, s5 && s5.status === 'rejected' && s5.record.witnessDecision === 'rejected', `reject: step 5 goes back with the reason (${s5 && s5.status})`);
    await go(page, await crewPanel(page));
    await page.getByTestId('record-form').waitFor();
    await chk(page, /Record it again/.test(await text(page, '[data-testid="record-form"]')), 'reject: the contractor records step 5 again');
    const redo = await recordStep5(page, REDO);
    await chk(page, redo.ok && redo.data.status === 'witness_pending', `reject: the redo waits for a new video (${redo.ok ? redo.data.status : redo.error.message})`);
    await go(page, await crewPanel(page));
    await page.getByTestId('record-video-5').waitFor();
    await chk(page, (await count(page, '[data-testid="video-pick-5"]')) === 1, 'reject: the video card asks again');
    await screenOk(page, errors, 'reject and redo');
  } finally {
    await snap(page, 'reject-end');
    await context.close();
  }
}

/** 5. The AI check fails: the note says so, he decides on the frames and the words, and can run it again. */
async function aifail() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&lookfail&role=qa', '[data-testid="building"]', { name: 'aifail' });
  try {
    await recordStep5(page);
    const v = await sendVideo(page);
    await chk(page, v.ok && v.data.inspection.report.status === 'error', `aifail: the video is kept though the AI check failed (${v.ok ? v.data.inspection.report.status : v.error.message})`);
    await go(page, `${ENG}&lookfail`);
    await openCheck(page);
    const mark = await text(page, '[data-testid="inspect-mark-5"]');
    await chk(page, /^Video check could not read the video\. Decide on the frames and what he said\.$/.test(mark.trim()), `aifail: the note says the AI could not read it ("${mark.trim()}")`);
    await chk(page, (await count(page, '[data-testid="inspect-again-5"]')) === 1 && (await count(page, '[data-testid^="inspect-frame-"]')) === 6, 'aifail: the frames stay, and the check can run again');
    await snap(page, 'aifail-check');
    await approve(page).click();
    await chk(page, await until(page, () => /Step 5 approved/.test(document.body.innerText)), `aifail: he approves on the frames alone ("${await msg(page)}")`);
    await screenOk(page, errors, 'engineer ai failed');
  } finally {
    await snap(page, 'aifail-end');
    await context.close();
  }
}

/** 6. The engineer is refused on a step he recorded himself (demo: the same person, a labelled override only). */
async function own() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'own' });
  try {
    await recordStep5(page);
    await sendVideo(page);
    await call(page, 'setActingRole', { role: 'qa', issueKey: KEY });
    const plain = await call(page, 'witnessStage', { issueKey: KEY, seq: 5, decision: 'witnessed' });
    await chk(page, !plain.ok && plain.error.code === 'SOD_VIOLATION', `own: the server refuses him on his own step (${plain.ok ? 'approved' : plain.error.code})`);
    const visit = await call(page, 'inspectVisit', { issueKey: KEY, seq: 5 });
    await chk(page, !visit.ok && visit.error.code === 'SOD_VIOLATION', `own: and refuses his visit too (${visit.ok ? 'saved' : visit.error.code})`);
    await go(page, `?mock&role=qa&view=panel&issue=${KEY}`);
    await openCheck(page, 'eng-check-own');
    await approve(page).click();
    await chk(page, await until(page, () => /recorded this step|yourself|different person/i.test(document.body.innerText)), `own: the panel says why ("${await msg(page)}")`);
    const s5 = await step(page, 5);
    await chk(page, s5 && s5.status === 'witness_pending', 'own: step 5 still waits for another site engineer');
    await screenOk(page, errors, 'engineer own step');
  } finally {
    await snap(page, 'own-end');
    await context.close();
  }
}

/** 7. The VP reads; he takes no decision, in the panel or on the server. */
async function vp() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'vp' });
  try {
    await recordStep5(page);
    await sendVideo(page);
    await go(page, `?mock&role=vp&view=panel&issue=${KEY}`);
    await page.locator('[data-testid="chain"]').first().waitFor();
    await chk(page, (await count(page, '[data-testid="inspect-visit-5"]')) === 0 && (await page.getByRole('button', { name: 'Approve step 5' }).count()) === 0, 'vp: no Approve, Visit or Reject');
    for (const [name, p] of [['witnessStage', { decision: 'witnessed' }], ['inspectVisit', {}], ['inspectRead', {}]]) {
      const r = await call(page, name, { issueKey: KEY, seq: 5, ...p });
      await chk(page, !r.ok, `vp: the server refuses ${name} (${r.ok ? 'ok' : r.error.code})`);
    }
    await screenOk(page, errors, 'vp read only');
  } finally {
    await context.close();
  }
}

/** 8. The owner of the unit sees nothing of the video check. */
async function owner() {
  const { context, page } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'owner' });
  try {
    await recordStep5(page);
    await sendVideo(page);
    const unit = (await chainOf(page, KEY)).snag.unitId;
    await go(page, `?mock&persona=tenant&unit=${unit}`);
    await page.getByTestId('tenant-home').waitFor();
    const words = await page.evaluate(() => document.body.innerText);
    await chk(page, !/AI check|video|frame|site engineer|Suspicious/i.test(words), 'owner: no video, frames, mark or engineer on the owner screen');
    const tv = await call(page, 'tenantView', {});
    await chk(page, tv.ok && !/transcript|AI check|"frames"|"report"/.test(JSON.stringify(tv.data)), 'owner: the owner read carries none of it');
    const panel = await call(page, 'getSnagChain', { issueKey: KEY });
    await chk(page, !panel.ok, 'owner: the item chain is refused');
  } finally {
    await context.close();
  }
}

/** 9. The same two screens at 390 px: no sideways scroll, tap targets at least 44 px. */
async function phone() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { width: 390, height: 844, name: 'phone' });
  try {
    await recordStep5(page);
    await go(page, await crewPanel(page));
    await page.getByTestId('record-video-5').waitFor();
    const small = await page.evaluate(() => [...document.querySelectorAll('[data-testid="record-video-5"] button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim()));
    await chk(page, small.length === 0, `phone: the contractor's buttons are 44 px or taller (${small.join(', ')})`);
    await screenOk(page, errors, 'phone contractor');
    await sendVideo(page);
    await page.setViewportSize({ width: 360, height: 573 });
    await go(page, ENG);
    await openCheck(page, 'eng-check-phone');
    await page.evaluate(() => window.scrollTo(0, 0));
    const first = await page.evaluate(() => ['[data-testid="decide"] h3', '[data-testid="decide-mark"]', '[data-testid="decide-witness"]', '[data-testid="decide-visit"]', '[data-testid="decide-reject"]'].map((q) => { const e = document.querySelector(q); const b = e && e.getBoundingClientRect(); return b ? Math.round(b.bottom) : -1; }));
    const head = await text(page, '[data-testid="decide"] h3');
    await chk(page, head === 'Check the video of step 5.' && first.every((b) => b > 0 && b <= 573), `phone: at 360 px the heading, the AI line and the three buttons are on the first screen ("${head}", bottoms ${first.join(', ')})`);
    await page.setViewportSize({ width: 390, height: 844 });
    const tiny = await page.evaluate(() => [...document.querySelectorAll('[data-testid="inspect-5"] button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim()));
    await chk(page, tiny.length === 0, `phone: the engineer's buttons are 44 px or taller (${tiny.join(', ')})`);
    await screenOk(page, errors, 'phone engineer');
  } finally {
    await context.close();
  }
}

/** The review set: each screen at 1440, 390 and 360 px, light and dark, into HL_SHOTS (one browser per theme, so the state stays). */
async function shots() {
  if (!__ENV.HL_SHOTS) return;
  const sizes = [[1440, 900], [390, 844], [360, 573]];
  for (const theme of ['light', 'dark']) {
    const { context, page } = await openPage(browser, `?mock&reset&role=qa&theme=${theme}`, '[data-testid="building"]', { name: `shots-${theme}` });
    const at = (q) => `${q}&theme=${theme}`;
    const shotAll = async (name, url, ready, after) => {
      for (const [w, h] of sizes) {
        try {
          await page.setViewportSize({ width: w, height: h });
          await go(page, at(url));
          await page.locator(ready).first().waitFor({ timeout: 15000 });
          if (after) await after(page);
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${__ENV.HL_SHOTS}/${name}-${w}x${h}-${theme}.png` });
        } catch (e) {
          console.log(`shot ${name} ${w} ${theme}: ${String(e)}`);
        }
      }
    };
    const into = (sel) => async (p) => p.evaluate((q) => document.querySelector(q)?.scrollIntoView({ block: 'start' }), sel);
    const reason = async (p) => {
      await p.evaluate(() => document.querySelector('[data-testid="inspect-5"]')?.scrollIntoView({ block: 'start' }));
      const r = await p.evaluate(() => [...document.querySelectorAll('[data-testid="reject-reason-5"] option')].map((o) => o.value).find((x) => x && x !== 'Other'));
      await p.getByTestId('reject-reason-5').selectOption(r);
    };
    try {
      // The contractor's video screen, then the engineer notified (his card) and the video with the AI's Green, then approved.
      await recordStep5(page);
      const crew = await crewPanel(page);
      await shotAll('contractor-video', crew, '[data-testid="record-video-5"]', into('[data-testid="record-video-5"]'));
      await sendVideo(page);
      await shotAll('engineer-notified', ENG, '[data-testid="decide-witness"]');
      await shotAll('video-ai-green', ENG, '[data-testid="inspect-5"]', into('[data-testid="inspect-5"]'));
      await shotAll('contractor-waits', crew, '[data-testid="inspect-wait-5"]', into('[data-testid="inspect-wait-5"]'));
      await go(page, at(ENG));
      await page.getByTestId('decide-witness').waitFor();
      await call(page, 'witnessStage', { issueKey: KEY, seq: 5, decision: 'witnessed' });
      await shotAll('approved', ENG, '[data-testid="steps"]');
      // Reject with a reason, then the contractor's redo.
      await go(page, at('?mock&reset&role=qa'));
      await page.getByTestId('building').waitFor();
      await recordStep5(page);
      await sendVideo(page);
      await shotAll('reject', ENG, '[data-testid="inspect-5"]', reason);
      await call(page, 'witnessStage', { issueKey: KEY, seq: 5, decision: 'rejected', reason: 'The gauge is not readable at the end.' });
      await shotAll('rejected-contractor', crew, '[data-testid="record-form"]', into('[data-testid="record-form"]'));
      // Suspicious, then the visit route: the 24 hour clock, then the findings.
      await go(page, at('?mock&reset&inspect=suspicious&role=qa'));
      await page.getByTestId('building').waitFor();
      await recordStep5(page);
      await sendVideo(page);
      await shotAll('video-ai-suspicious', ENG, '[data-testid="inspect-5"]', into('[data-testid="inspect-5"]'));
      await go(page, at(ENG));
      await page.getByTestId('inspect-5').waitFor();
      await call(page, 'inspectVisit', { issueKey: KEY, seq: 5 });
      await shotAll('visit-clock', ENG, '[data-testid="inspect-findings-form-5"]', into('[data-testid="inspect-clock-5"]'));
      const up = await call(page, 'uploadPhoto', { issueKey: KEY, dataUrl: dataUrl(VISIT) });
      await call(page, 'inspectFindings', { issueKey: KEY, seq: 5, photos: [up.data.photoKey], capturedAt: [await previewNow(page)], note: 'Gauge read 100 psi after 15 minutes.' });
      await shotAll('visit-findings', ENG, '[data-testid="inspect-findings-5"]', into('[data-testid="inspect-findings-5"]'));
    } finally {
      await context.close();
    }
  }
}

export default async function () {
  await runGroups({ contractor, green, suspicious, reject, aifail, own, vp, owner, phone, shots });
}
