// A phone browser signed in to Jira or the portal does what the Android app does (except point-and-speak in Forge),
// at 390 x 844 in mock mode, one journey per person:
// - QA, the web walk: photo, a tap on the spot, Raise; "What we see (a suggestion)" reads the crop, asks, takes the answer.
// - The crew, a step in the portal: the reading said aloud (hidden where the browser cannot listen), then the signal
//   drops: the step is kept, "Waiting for signal, 1 to send", and it sends itself once back online, recorded once.
// - The resident, their own report in the portal: a tap on their photo, then the photo read and their answer.
// Run: k6 run e2e/k6/phone-browser.js (HL_ONLY=qa|crew|resident).
import { browser } from 'k6/browser';
import { BASE, snap, browserScenario, thresholds, openPage, timed, visible, text, count, until, call, pickPhoto, seedPhoto, chk, go, chainOf, screenOk, runGroups } from './lib.js';

const ACTIONS = ['walk-raise', 'walk-answer', 'crew-kept', 'crew-sent', 'owner-read'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { phone: browserScenario({ maxDuration: '6m' }) }, thresholds: t };

// HL_PHONE=360x573 runs every journey on the small phone.
const [PW, PH] = (__ENV.HL_PHONE || '390x844').split('x').map(Number);
const PHONE = { width: PW, height: PH };
const PHOTO = { raise: seedPhoto(open, 'resident-wall-stain'), step: seedPhoto(open, 'opened-e') };
/** Every target at least 44 px tall, as a thumb needs. */
/** A thumb's tap at a point inside the element (k6's click with a position waits on the image). */
async function tapAt(page, testid, x, y) {
  // On a short phone the photo sits below the fold: bring it into view first.
  await page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`).scrollIntoView({ block: 'center' }), testid);
  const b = await page.getByTestId(testid).boundingBox();
  await page.mouse.click(b.x + x, b.y + y);
}
/** A stand-in for the browser's speech recognition: it "hears" window.__say, so the voice buttons can be checked. */
const FAKE_SPEECH = "window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { this.onresult && this.onresult({ results: [[{ transcript: window.__say || '' }]] }); this.onend && this.onend(); }, 30); } stop() { this.onend && this.onend(); } };";
const tall = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => Math.round(e.getBoundingClientRect().height)), sel);

async function qa() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1', '[data-testid="flat-plan"]', { ...PHONE, name: 'walk' });
  try {
    await context.addInitScript(FAKE_SPEECH);
    await go(page, '?mock&role=qa&floor=12&flat=A-12-1204&plan=1');
    await page.getByTestId('flat-plan').waitFor();
    await page.getByTestId('plan-raise').click();
    await page.getByTestId('new-snag').waitFor();
    await pickPhoto(page, '[data-testid="walk-file"]', PHOTO.raise);
    await page.getByTestId('walk-pin').waitFor();
    await tapAt(page, 'walk-pin', 80, 50);
    await chk(page, (await count(page, '[data-testid="walk-pin-ring"]')) === 1, 'qa walk: the tap marks the spot on the photo');
    await page.locator('[data-testid="plan-rooms"] button', { hasText: 'Master bath' }).click();
    await page.locator('#st').fill('Brown stain on the ceiling by the vent');
    await page.locator('[data-testid="new-snag"] [data-testid="trade-plumbing"]').click();
    await timed('walk-raise', () => page.getByTestId('raise-next').click(), visible(page, '[data-testid="raise-toast"]'));
    const key = (/HL-\d+/.exec(await text(page, '[data-testid="raise-toast"]')) || [])[0];
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="look-watch-seen"]'), null, 10000), 'qa walk: What we see (a suggestion) shows the reading');
    await chk(page, /What we see \(a suggestion\)/.test(await text(page, '[data-testid="look-watch"]')), 'qa walk: the reading is labelled a suggestion');
    const read = await call(page, 'getPhotoRead', { issueKey: key });
    await chk(page, read.ok && read.data.look && read.data.look.from === 'crop', `qa walk: ${key} was read from crop.jpg around the tap (${read.ok ? read.data.look && read.data.look.from : read.error.message})`);
    const calls = await page.evaluate(() => window.__hlCalls || []);
    await chk(page, calls.includes('raiseCapture') && !calls.includes('createSnag'), 'qa walk: the raise goes through raiseCapture');
    await page.evaluate(() => { window.__say = 'Yes it is wet to the touch'; });
    await page.getByTestId('look-watch-say').click();
    await chk(page, await until(page, () => document.querySelector('[data-testid="look-watch-answer"]').value === 'Yes it is wet to the touch', null, 3000), 'qa walk: Say the answer fills the answer box');
    await timed('walk-answer', () => page.getByTestId('look-watch-send').click(), visible(page, '[data-testid="look-watch-qa-0"]'));
    await chk(page, (await count(page, '[data-testid="look-watch-hazard"]')) === 1, 'qa walk: the answer runs the next round, and wet now says make it safe');
    const c = await chainOf(page, key);
    await chk(page, c && c.look && c.look.round === 2, 'qa walk: the panel has the same reading, round 2');
    const h = await tall(page, '[data-testid="look-watch-send"], [data-testid="raise-next"], [data-testid="walk-photo"]');
    await chk(page, h.every((x) => x >= 44), `qa walk: the buttons are 44 px or taller (${h.join(', ')})`);
    await screenOk(page, errors, `qa walk ${PW}`);
  } finally {
    await page.close();
    await context.close();
  }
}

/** Raises one punch item on Unit 1204's plan with a photo and a tap, from the page as it is. */
async function raiseOne(page, words) {
  await page.getByTestId('plan-raise').click();
  await page.getByTestId('new-snag').waitFor();
  await pickPhoto(page, '[data-testid="walk-file"]', PHOTO.raise);
  await page.getByTestId('walk-pin').waitFor();
  await tapAt(page, 'walk-pin', 60, 40);
  await page.locator('[data-testid="plan-rooms"] button', { hasText: 'Master bath' }).click();
  await page.locator('#st').fill(words);
  await page.locator('[data-testid="new-snag"] [data-testid="trade-plumbing"]').click();
  await page.getByTestId('raise-next').click();
  await page.getByTestId('raise-toast').waitFor();
}

/** The same walk, with no signal: the raise is kept, so no toast appears. */
async function raiseOneKept(page, words) {
  // Raise and next keeps the card open in the same room.
  if (!(await count(page, '[data-testid="new-snag"]'))) await page.getByTestId('plan-raise').click();
  await page.getByTestId('new-snag').waitFor();
  await pickPhoto(page, '[data-testid="walk-file"]', PHOTO.raise);
  await page.getByTestId('walk-pin').waitFor();
  if (await count(page, '[data-testid="plan-rooms"]')) await page.locator('[data-testid="plan-rooms"] button', { hasText: 'Master bath' }).click();
  await page.locator('#st').fill(words);
  await page.locator('[data-testid="new-snag"] [data-testid="trade-plumbing"]').click();
  await page.getByTestId('raise-next').click();
  await page.getByTestId('walk-waiting').waitFor();
}

/** The read lands 4 s after the raise (?lookdelay=4000): the page says it is reading, then shows it. The read off: none. */
async function lookTiming() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1&lookdelay=4000', '[data-testid="flat-plan"]', { ...PHONE, name: 'look-late' });
  try {
    await raiseOne(page, 'Brown stain on the ceiling by the fan');
    await chk(page, (await count(page, '[data-testid="look-watch-pending"]')) === 1, 'qa late read: the page says it is reading the photo');
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="look-watch-seen"]'), null, 15000), 'qa late read: the reading shows once it lands');
    // No signal: the raise is kept, with no toast, and the line says it once; back online it goes and its read shows.
    await context.setOffline(true);
    await raiseOneKept(page, 'Paint peeling above the shower');
    await chk(page, (await count(page, '[data-testid="raise-toast"]')) === 0, 'qa walk offline: no toast for a kept raise');
    const sig = await page.evaluate(() => document.body.innerText.split('\n').filter((l) => /signal/i.test(l)));
    await chk(page, sig.length === 1 && /Waiting for signal, 1 to send/.test(sig[0]), `qa walk offline: the line says signal once (${sig.join(' | ')})`);
    await context.setOffline(false);
    await chk(page, await until(page, () => !document.querySelector('[data-testid="walk-waiting"]'), null, 10000), 'qa walk online: the kept raise goes');
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="look-watch-seen"]') && /Paint peeling|ceiling/.test(document.body.innerText), null, 15000), 'qa walk online: the raise sent later shows its read');
    await go(page, '?mock&role=qa&floor=12&flat=A-12-1204&plan=1&lookoff');
    await page.getByTestId('flat-plan').waitFor();
    await raiseOne(page, 'Grout cracked at the tub edge');
    await chk(page, /HL-\d+/.test(await text(page, '[data-testid="raise-toast"]')), 'qa read off: the raise still goes through');
    await page.waitForTimeout(1500);
    await chk(page, (await count(page, '[data-testid="look-watch"]')) === 0, 'qa read off: no reading is shown or waited for');
    await screenOk(page, errors, `qa read timing ${PW}`);
  } finally {
    await page.close();
    await context.close();
  }
}

async function crew() {
  const q = '?mock&reset&view=portal&request=DCP-1&snag=HL-3';
  const { context, page, errors } = await openPage(browser, q, '[data-testid="portal-step"]', { ...PHONE, name: 'crew' });
  try {
    await context.addInitScript(FAKE_SPEECH);
    await go(page, q.replace('&reset', ''));
    await page.getByTestId('portal-step').waitFor();
    await chk(page, (await count(page, '[data-testid="portal-say"]')) <= 1, 'crew: at most one "Say materials and labor"');
    // The signal drops: the step is kept on the phone, Record waits, the quiet line counts it.
    await context.setOffline(true);
    await pickPhoto(page, '[data-testid="portal-step"] input[type="file"]', PHOTO.step);
    await page.getByTestId('portal-thumb').waitFor();
    if (await page.getByTestId('p-door-demo-use').count()) await page.getByTestId('p-door-demo-use').click();
    await timed('crew-kept', () => page.getByTestId('portal-save').click(), visible(page, '[data-testid="portal-waiting"]'));
    await chk(page, (await count(page, '[data-testid="portal-thumb"]')) === 1, 'crew offline: the taken photo stays on screen while the step waits');
    const said = await page.evaluate(() => document.body.innerText.split('\n').filter((l) => /signal/i.test(l)));
    await chk(page, said.length === 1, `crew offline: the screen says it waits for signal once (${said.join(' | ')})`);
    await chk(page, (await text(page, '[data-testid="portal-waiting"]')) === 'Waiting for signal, 1 to send', `crew offline: the quiet line ("${await text(page, '[data-testid="portal-waiting"]')}")`);
    await chk(page, await page.getByTestId('portal-save').isDisabled(), 'crew offline: Record waits while the step is kept');
    await chk(page, (await text(page, '#p-why')).trim() === '', `crew offline: no helper line beside the outbox line ("${await text(page, '#p-why')}")`);
    await chk(page, !(await chainOf(page, 'HL-3')).stages.find((s) => s.seq === 3).record, 'crew offline: nothing reached the server yet');
    // Back online: it sends itself, once.
    await timed('crew-sent', () => context.setOffline(false), async () => { await page.waitForFunction(() => !document.querySelector('[data-testid="portal-waiting"]'), { timeout: 10000 }); });
    await chk(page, await until(page, () => /Step 3 sent/.test(document.body.innerText), null, 5000), 'crew online: the kept step says it was sent');
    const after = await chainOf(page, 'HL-3');
    await chk(page, after.stages.find((s) => s.seq === 3).record, 'crew online: step 3 is recorded');
    // The outbox's repeat of the same send: the server records it once and answers the same.
    const v = await call(page, 'portalView', { requestKey: 'DCP-1' });
    const clock = await call(page, 'previewWait', { ms: 1000 });
    const send = { requestKey: 'DCP-1', seq: 4, dataUrl: `data:image/jpeg;base64,${PHOTO.raise.buffer}`, capturedAt: clock.data.now, ...(v.ok && v.data.demoDoorCode ? { doorCode: v.data.demoDoorCode } : {}), clientId: 'k6repeat0004' };
    const one = await call(page, 'portalRecordStep', send);
    const two = await call(page, 'portalRecordStep', send);
    const recs = (await chainOf(page, 'HL-3')).stages.filter((s) => s.seq === 4 && s.record).length;
    await chk(page, !!(one.ok && two.ok && one.data.status === two.data.status && recs === 1), `crew repeat: one send, one record, one answer (${JSON.stringify(one).slice(0, 80)} | ${JSON.stringify(two).slice(0, 80)} | ${recs})`);
    await screenOk(page, errors, `crew ${PW}`);
  } finally {
    await page.close();
    await context.close();
  }
  // A step with a crew and a material (HL-19 step 6): the spoken words fill both, through src/core/spoken.ts.
  const talk = await browser.newContext({ viewport: PHONE });
  await talk.addInitScript(FAKE_SPEECH);
  const p3 = await talk.newPage();
  try {
    await p3.goto(BASE + '?mock&reset&view=portal&request=DCP-1&snag=HL-19', { waitUntil: 'load' });
    await p3.locator('[data-testid="portal-say"]').waitFor();
    await p3.evaluate(() => { window.__say = 'three guys and one gallon'; });
    await p3.getByTestId('portal-say').click();
    await chk(p3, await until(p3, () => document.querySelector('[data-testid="portal-crew"]')?.value === '3' && document.querySelector('[data-testid="portal-mat"]')?.value === '1', null, 3000), 'crew voice: "three guys and one gallon" fills crew 3 and 1 gal of membrane');
  } finally {
    await p3.close();
    await talk.close();
  }
  // A browser that cannot listen: no voice buttons, typing stays.
  const deaf = await browser.newContext({ viewport: PHONE });
  await deaf.addInitScript('delete window.webkitSpeechRecognition; delete window.SpeechRecognition;');
  const p2 = await deaf.newPage();
  try {
    await p2.goto(BASE + q.replace('&reset', ''), { waitUntil: 'load' });
    await p2.locator('[data-testid="portal-step"]').waitFor();
    await chk(p2, (await count(p2, '[data-testid="portal-say"], [data-testid="portal-reading-say"]')) === 0, 'crew no speech: the voice buttons are hidden');
  } finally {
    await p2.close();
    await deaf.close();
  }
}

/**
 * Jira's portal has no ?request= in the frame's URL: the open request comes from Forge's context (the preview plays
 * it with ?ctxrequest=). Two requests on the same item share step 3: a step kept on DCP-1 never shows, blocks or goes
 * from DCP-2's page, and goes from DCP-1's once it is open and online.
 */
async function twoRequests() {
  const A = '?mock&reset&view=portal&ctxrequest=DCP-1&snag=HL-3';
  const B = '?mock&view=portal&ctxrequest=DCP-2&snag=HL-3';
  const { context, page: pageA } = await openPage(browser, A, '[data-testid="portal-step"]', { ...PHONE, name: 'two-requests' });
  let page = pageA;
  try {
    await context.setOffline(true);
    await pickPhoto(page, '[data-testid="portal-step"] input[type="file"]', PHOTO.step);
    await page.getByTestId('portal-thumb').waitFor();
    if (await page.getByTestId('p-door-demo-use').count()) await page.getByTestId('p-door-demo-use').click();
    await page.getByTestId('portal-save').click();
    await page.getByTestId('portal-waiting').waitFor();
    // A's page closes while still offline, so only B is open when the signal comes back.
    await pageA.close();
    page = await context.newPage();
    page.setDefaultTimeout(10000);
    await context.setOffline(false);
    await go(page, B);
    await page.getByTestId('portal-step').waitFor();
    await page.waitForTimeout(2500);
    await chk(page, (await count(page, '[data-testid="portal-thumb"]')) === 0 && (await count(page, '[data-testid="portal-waiting"]')) === 0, "two requests: B's page shows none of A's kept step");
    await chk(page, /Take a photo first/.test(await text(page, '#p-why')), `two requests: B's Record waits only on its own photo ("${await text(page, '#p-why')}")`);
    const c = await chainOf(page, 'HL-3');
    const rows = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('ssf-outbox', 1); r.onsuccess = () => { const g = r.result.transaction('sends').objectStore('sends').getAll(); g.onsuccess = () => res(g.result.map((x) => `${x.scope}:${x.payload.seq}:${x.tries ?? 0}`)); }; r.onerror = () => res([]); }));
    const rec3 = c.stages.find((x) => x.seq === 3).record;
    await chk(page, !rec3, `two requests: A's kept step was not sent from B's page (outbox ${rows.join(',')}; record ${rec3 ? rec3.recordedAt : 'none'})`);
    const wrong = await call(page, 'portalRecordStep', { requestKey: 'DCP-1', seq: 3, dataUrl: `data:image/jpeg;base64,${PHOTO.raise.buffer}`, clientId: 'k6wrongreq01' });
    await chk(page, !wrong.ok && wrong.error.code === 'CONFLICT', `two requests: a send for A from B's page is CONFLICT, kept (${wrong.ok ? 'ok' : wrong.error.code})`);
    await go(page, A.replace('&reset', ''));
    await page.getByTestId('portal-step').waitFor();
    await chk(page, await until(page, () => !document.querySelector('[data-testid="portal-waiting"]'), null, 10000), "two requests: A's page sends its kept step");
    await chk(page, !!(await chainOf(page, 'HL-3')).stages.find((x) => x.seq === 3).record, 'two requests: step 3 is recorded from A');
    // The first page is closed: this page's own errors (the init script collects them on every page).
    await screenOk(page, () => page.evaluate(() => window.__errs || []), `two requests ${PW}`);
  } finally {
    await page.close();
    await context.close();
  }
}

async function resident() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=portal&request=DCP-950&ownerreport', '[data-testid="owner-portal"]', { ...PHONE, name: 'resident' });
  try {
    await page.getByTestId('owner-pin').waitFor();
    await chk(page, await page.getByTestId('owner-pin-read').isDisabled(), 'resident: Read my photo waits for the tap');
    await tapAt(page, 'owner-pin-photo', 120, 80);
    await timed('owner-read', () => page.getByTestId('owner-pin-read').click(), visible(page, '[data-testid="look-watch-seen"]'));
    await chk(page, (await count(page, '[data-testid="owner-pin"]')) === 0, 'resident: the photo to tap goes once it is read');
    await page.getByTestId('look-watch-answer').fill('No, it is dry');
    await page.getByTestId('look-watch-send').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="look-watch-qa-0"]'), null, 5000), 'resident: the answer shows under the question');
    await go(page, '?mock&view=portal&request=DCP-950&ownerreport');
    await page.getByTestId('owner-portal').waitFor();
    await chk(page, (await count(page, '[data-testid="look-watch-qa-0"]')) === 1 && (await count(page, '[data-testid="owner-pin"]')) === 0, 'resident: after a reload the reading and the answer stay');
    await screenOk(page, errors, `resident ${PW}`);
    // The read fails: the page says so and offers the tap again (the one retry the server allows).
    await go(page, '?mock&view=portal&request=DCP-951&ownerreport&lookfail');
    await page.getByTestId('owner-pin').waitFor();
    await tapAt(page, 'owner-pin-photo', 100, 60);
    await page.getByTestId('owner-pin-read').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="look-watch-error"]') && !!document.querySelector('[data-testid="owner-pin"]'), null, 8000), 'resident read failed: it says so and offers the tap again');
    await snap(page, `resident-read-failed-${PW}`);
  } finally {
    await page.close();
    await context.close();
  }
}

export default async function () {
  await runGroups({ qa, lookTiming, crew, twoRequests, resident });
}
