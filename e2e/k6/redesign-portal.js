// The redesigned contractor portal step card (Track J3, 15 Dec), on a phone: Step n of m on the rail, Take photo
// first, the reading stepper only when the step asks, door code, crew and material under one fold, Record step n, then
// "Step n recorded" with who was told and "Next: step n+1", and the refused close with the first missing step's
// citation. Journeys at 390 px, then the edges: not a photo, a 6000 x 4000 photo, a double tap on Record, back and
// forward, a reload mid-step and a 4x slower phone. Run: k6 run e2e/k6/redesign-portal.js (HL_ONLY=edges runs one group).
import { browser } from 'k6/browser';
import { ACTION_BUDGET_MS, BASE, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, seedPhoto, pickPhoto, shiftSoFar, sideways } from './lib.js';

const OPENED = seedPhoto(open, 'opened-e');
const MEMBRANE = seedPhoto(open, 'membrane-e');
// One photo per step walked: the service refuses a photo already used on the item.
const WALK = ['gauge-e', 'repair-b', 'pipe-e', 'damp-e', 'ponding-e'].map((k) => seedPhoto(open, k));
// A file with a photo's name that is not a photo (a broken download, a HEIC renamed).
const NOT_A_PHOTO = { name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer: 'bm90IGEgcGhvdG8gYXQgYWxs' };

const ACTIONS = ['portal-photo', 'portal-record', 'portal-next', 'portal-crew-record', 'portal-huge-photo', 'cpu4x-portal-photo', 'cpu4x-portal-record'];
const t = thresholds([]);
for (const a of ACTIONS) t[`action_ms{action:${a}}`] = [`max<${a.startsWith('cpu4x') ? 2 * ACTION_BUDGET_MS : ACTION_BUDGET_MS}`];
export const options = { scenarios: { portal: browserScenario({ maxDuration: '8m' }) }, thresholds: t };

const PHONE = { width: 390, height: 844 };
const HL3 = '?mock&reset&view=portal&request=DCP-1&snag=HL-3';
const HL19 = '?mock&reset&view=portal&request=DCP-1&snag=HL-19';
// The same page without &reset: a reload with it would wipe the preview's store.
const HL3_KEEP = HL3.replace('&reset', '');
const FILE = '[data-testid="portal-step"] input[type="file"]';
const READY = '[data-testid="portal-step"]';

/** Takes the photo and enters the demo door code: what a crew does before Record. */
async function photoAndDoor(page, photo) {
  await pickPhoto(page, FILE, photo);
  await page.getByTestId('portal-thumb').waitFor();
  if (await page.getByTestId('p-door-demo-use').count()) await page.getByTestId('p-door-demo-use').click();
}
const stepOf = (page) => text(page, '[data-testid="portal-stepof"]');
const nextSeq = async (page) => {
  const r = await call(page, 'portalView', { requestKey: 'DCP-1' });
  return r.ok && r.data.next ? r.data.next.seq : 0;
};

/** HL-3 step 3: the card's order, Record, the recorded line and the next step, then the refused close. */
async function recordStep() {
  const { context, page, errors } = await openPage(browser, HL3, READY, { ...PHONE, name: 'portal' });
  try {
    ok((await stepOf(page)) === 'Step 3 of 8', `portal: "Step 3 of 8" sits on the rail (${await stepOf(page)})`);
    const order = await page.evaluate(() => ['portal-stepof', 'portal-rail', 'p-step', 'portal-photo', 'portal-more', 'portal-save'].map((id) => {
      const e = document.querySelector(`[data-testid="${id}"]`) ?? document.getElementById(id);
      return e ? Math.round(e.getBoundingClientRect().top) : -1;
    }));
    ok(order.slice(0, 5).every((y, i) => y >= 0 && (i === 0 || y > order[i - 1])), `portal: count, rail, step name, Take photo, then the fold, top to bottom (${order.join(', ')})`);
    const take = await page.getByTestId('portal-photo').boundingBox();
    ok(take && take.height >= 56 && take.y + take.height <= PHONE.height, `portal: Take photo is 56 px or taller and on the first screen (${take ? `${Math.round(take.height)} px at ${Math.round(take.y)}` : 'missing'})`);
    ok((await count(page, '[data-testid="portal-reading"]')) === 0, 'portal: no reading stepper on a step that takes no reading');
    // The site requires a door code: the fold opened itself so Record never waits on a hidden field.
    ok(await page.evaluate(() => !!document.querySelector('[data-testid="portal-more"]')?.open), 'portal: the fold opens itself when the site needs the door code');
    ok(/Take a photo first/.test(await text(page, '#p-why')) && (await page.getByTestId('portal-save').isDisabled()), 'portal: Record is disabled and says why');

    await timed('portal-photo', () => pickPhoto(page, FILE, OPENED), visible(page, '[data-testid="portal-thumb"]'));
    if (await page.getByTestId('p-door-demo-use').count()) await page.getByTestId('p-door-demo-use').click();
    await timed('portal-record', () => page.getByTestId('portal-save').click(), visible(page, '[data-testid="portal-recorded"]'));
    const rec = await text(page, '[data-testid="portal-recorded"]');
    ok(/Step 3 recorded \d{1,2}:\d{2}\s?[AP]M/.test(rec), `portal: after Record, "Step 3 recorded" and the time (${rec.split('\n')[0]})`);
    ok(/was told to check it\.|counts as proven\.|confirms the crew next\./.test(await text(page, '[data-testid="portal-recorded-who"]')), `portal: who hears about it, in one line (${await text(page, '[data-testid="portal-recorded-who"]')})`);
    ok((await count(page, '[data-testid="portal-save"]')) === 0, 'portal: no second Record button under the recorded line');
    ok((await text(page, '[data-testid="portal-next"]')) === 'Next: step 4', `portal: the way on reads "Next: step 4" (${await text(page, '[data-testid="portal-next"]')})`);
    await timed('portal-next', () => page.getByTestId('portal-next').click(), visible(page, '[data-testid="portal-photo"]'));
    ok((await stepOf(page)) === 'Step 4 of 8', `portal: Next shows step 4 (${await stepOf(page)})`);
    ok(await until(page, () => document.activeElement?.getAttribute('data-testid') === 'portal-photo', null, 2000), 'portal: Next hands focus to Take photo');

    // The refused close: one red line; open, the first missing step's citation and the red caps on the rail.
    const refused = await text(page, '[data-testid="portal-refused"] summary');
    ok(refused === "Can't close HL-3 yet. 5 steps have no proof.", `portal: the refused close counts what has no proof (${refused})`);
    await page.locator('[data-testid="portal-refused"] summary').click();
    const why = await text(page, '[data-testid="portal-refused"]');
    ok(/MS-WP-03, step 4/.test(why) && /Ask SmartSnagFix why/.test(why), `portal: open, it names the first missing step and why (${why.replace(/\s+/g, ' ').slice(0, 120)})`);
    const caps = await page.evaluate(() => [...document.querySelectorAll('[data-testid="portal-rail"] > span')].map((s) => (s.classList.contains('done') ? 'd' : ((c) => c.borderTopColor !== c.borderBottomColor)(getComputedStyle(s.querySelector('i'))) ? 'r' : '-')).join(''));
    ok(/^d+r+$/.test(caps) && caps.replace(/d/g, '').length === 5, `portal: every unproven cell on the rail gets its red cap, proven ones stay green (${caps})`);
    const sh = await shiftSoFar(page);
    ok(sh.total < 0.1, `portal: recording and moving on does not jump the page (layout shift ${sh.total.toFixed(3)}${sh.big ? `: ${sh.big}` : ''})`);
    const side = await sideways(page);
    ok(side.scroll <= 0, `portal 390 px: no sideways scroll (${side.scroll}px${side.wide.length ? `: ${side.wide.join(', ')}` : ''})`);
    const e = await errors();
    ok(e.length === 0, `portal: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** HL-19 step 6: crew and membrane under the fold, the over-allowance warning, Record with the numbers. */
async function crewStep() {
  const { context, page, errors } = await openPage(browser, HL19, READY, { ...PHONE, name: 'portal' });
  try {
    const sum = await text(page, '[data-testid="portal-more"] summary');
    ok(sum === 'Door code, crew 2, membrane', `portal: the fold names door code, crew and membrane in one line (${sum})`);
    ok((await page.getByTestId('portal-crew').inputValue()) === '2', 'portal: the crew starts at the allowance');
    await photoAndDoor(page, MEMBRANE);
    ok(/Add the membrane used/.test(await text(page, '#p-why')), `portal: Record waits on the membrane amount and says so (${await text(page, '#p-why')})`);
    await page.getByTestId('portal-mat').fill('1');
    await page.getByRole('button', { name: 'More: crew' }).click();
    ok(await page.getByTestId('portal-over').isVisible(), 'portal: a crew over the allowance warns that the engineer will check it');
    await page.getByRole('button', { name: 'Fewer: crew' }).click();
    await timed('portal-crew-record', () => page.getByTestId('portal-save').click(), visible(page, '[data-testid="portal-recorded"]'));
    ok(/Step 6 recorded/.test(await text(page, '[data-testid="portal-recorded"]')), 'portal: step 6 recorded with crew and membrane');
    const sh = await shiftSoFar(page);
    ok(sh.total < 0.1, `portal crew step: layout shift ${sh.total.toFixed(3)}${sh.big ? `: ${sh.big}` : ''}`);
    const e = await errors();
    ok(e.length === 0, `portal crew step: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** A test step: the reading stepper only appears here, and its bar turns red past the limit. */
async function readingStep() {
  const { context, page } = await openPage(browser, HL3, READY, { ...PHONE, name: 'portal' });
  try {
    // Walk HL-3 to its first test step through the service, as the crew would, then reload the card.
    let seq = await nextSeq(page);
    let kind = '';
    for (let n = 0; n < 8 && seq; n++) {
      const v = await call(page, 'portalView', { requestKey: 'DCP-1' });
      kind = v.ok && v.data.next ? v.data.next.kind : '';
      if (kind === 'test') break;
      await page.goto(BASE + HL3_KEEP, { waitUntil: 'load' });
      await page.locator(READY).waitFor();
      await photoAndDoor(page, WALK[n % WALK.length]);
      if (await page.getByTestId('portal-mat').count()) await page.getByTestId('portal-mat').fill('0.5');
      await page.getByTestId('portal-save').click();
      await page.getByTestId('portal-recorded').waitFor().catch(() => {});
      seq = await nextSeq(page);
    }
    ok(kind === 'test', `portal: HL-3 reaches a step that takes a reading (step ${seq}, ${kind})`);
    if (kind !== 'test') return;
    await page.goto(BASE + HL3_KEEP, { waitUntil: 'load' });
    await page.locator(READY).waitFor();
    ok((await count(page, '[data-testid="portal-reading"]')) === 1, `portal: step ${seq} asks for a reading and shows the stepper`);
    await page.getByRole('button', { name: 'Higher: reading' }).click();
    ok((await page.getByTestId('portal-reading').inputValue()) !== '' && (await count(page, '#p-reading-h [data-testid="reading-bar"]')) === 1, 'portal: one tap gives a number and the bar against the limit');
    await page.getByTestId('portal-reading').fill('999');
    ok(await until(page, () => !!document.querySelector('#p-reading-h .hl-readbar.out'), null, 2000), 'portal: a reading past the limit turns the bar to its out state');
  } finally {
    await context.close();
  }
}

async function edges() {
  // Not a photo: refused in words, Record stays disabled.
  let c = await openPage(browser, HL3, READY, { ...PHONE, name: 'portal' });
  await pickPhoto(c.page, FILE, NOT_A_PHOTO);
  ok(await until(c.page, () => /could not be read as a photo/.test(document.querySelector('[data-testid="portal-step"]')?.innerText ?? ''), null, 3000), 'portal: a file that is not a photo is refused in words');
  ok(await c.page.getByTestId('portal-save').isDisabled(), 'portal: Record stays disabled after a file that is not a photo');

  // A 6000 x 4000 phone photo: shrunk in the browser and shown in time.
  const bytes = await c.page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 6000;
    cv.height = 4000;
    const g = cv.getContext('2d');
    const img = g.createImageData(6000, 4000);
    const px = new Uint32Array(img.data.buffer);
    let x = 12345;
    for (let i = 0; i < px.length; i++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      px[i] = (x & 0x00ffffff) | 0xff000000;
    }
    g.putImageData(img, 0, 0);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.95));
    window.__huge = new File([blob], 'IMG_9001.jpg', { type: 'image/jpeg' });
    return blob.size;
  });
  await timed('portal-huge-photo', () => c.page.evaluate((sel) => {
    const dt = new DataTransfer();
    dt.items.add(window.__huge);
    const input = document.querySelector(sel);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, FILE), visible(c.page, '[data-testid="portal-thumb"]'));
  ok(true, `portal: a ${(bytes / 1e6).toFixed(1)} MB 6000 x 4000 photo is taken and shown`);

  // Double tap on Record: one step recorded, not two.
  if (await c.page.getByTestId('p-door-demo-use').count()) await c.page.getByTestId('p-door-demo-use').click();
  const s0 = await nextSeq(c.page);
  await c.page.getByTestId('portal-save').dblclick();
  await c.page.getByTestId('portal-recorded').waitFor().catch(() => {});
  await c.page.waitForTimeout(800);
  const s1 = await nextSeq(c.page);
  ok(s1 === s0 + 1, `portal: a double tap on Record records one step (next was ${s0}, now ${s1})`);
  ok((await count(c.page, '[data-testid="portal-recorded"]')) === 1 && (await count(c.page, '.hl-msg.error')) === 0, 'portal: one recorded line, no error after the double tap');
  await c.context.close();

  // Reload mid-step: nothing recorded, the photo gone with the page, the step still there, no error.
  c = await openPage(browser, HL3, READY, { ...PHONE, name: 'portal' });
  const r0 = await stepOf(c.page);
  await photoAndDoor(c.page, OPENED);
  await c.page.reload({ waitUntil: 'load' });
  await c.page.locator(READY).waitFor();
  await c.page.getByTestId('portal-stepof').waitFor();
  ok((await stepOf(c.page)) === r0 && (await count(c.page, '[data-testid="portal-thumb"]')) === 0, `reload mid-step: still ${r0}, nothing recorded, no photo carried over`);
  await photoAndDoor(c.page, OPENED);
  await c.page.getByTestId('portal-save').click();
  ok(await c.page.getByTestId('portal-recorded').waitFor().then(() => true, () => false), 'reload mid-step: the same photo, never recorded, records after the reload');
  const e = await c.errors();
  ok(e.length === 0, `reload mid-step: no page errors (${e.join(' | ')})`);

  // Back and forward: leaving the portal and coming back shows the step again, never a blank page.
  await c.page.goto(BASE + '?mock&persona=tenant&unit=A-12-1204', { waitUntil: 'load' });
  await c.page.getByTestId('tenant-home').waitFor().catch(() => {});
  await c.page.goBack({ waitUntil: 'load' }).catch(() => null);
  ok(await c.page.locator(READY).waitFor({ timeout: 8000 }).then(() => true, () => false), 'back: the portal step is there again');
  await c.page.goForward({ waitUntil: 'load' }).catch(() => null);
  ok(await c.page.getByTestId('tenant-home').waitFor({ timeout: 8000 }).then(() => true, () => false), 'forward: the page the user went to comes back');
  await c.context.close();

  // Loading the card does not move it: Take photo stays where it first appeared.
  c = await openPage(browser, HL3, READY, { ...PHONE, name: 'portal' });
  await c.page.waitForTimeout(1200);
  const sh = await shiftSoFar(c.page);
  ok(sh.total < 0.1, `portal: layout shift ${sh.total.toFixed(3)} under 0.1${sh.big ? ` (${sh.big})` : ''}`);
  await c.context.close();
}

async function slowPhone() {
  const c = await openPage(browser, HL3, READY, { ...PHONE, name: 'portal' });
  const spin = () => c.page.evaluate(() => {
    const t0 = performance.now();
    let x = 0;
    for (let i = 0; i < 3e7; i++) x += i % 7;
    return performance.now() - t0 + (x < 0 ? 1 : 0);
  });
  const fast = await spin();
  await c.page.throttleCPU({ rate: 4 });
  const slow = await spin();
  ok(slow > 2 * fast, `cpu 4x: the throttle is in effect (${Math.round(fast)} ms, then ${Math.round(slow)} ms)`);
  await timed('cpu4x-portal-photo', () => pickPhoto(c.page, FILE, OPENED), visible(c.page, '[data-testid="portal-thumb"]'));
  if (await c.page.getByTestId('p-door-demo-use').count()) await c.page.getByTestId('p-door-demo-use').click();
  await timed('cpu4x-portal-record', () => c.page.getByTestId('portal-save').click(), visible(c.page, '[data-testid="portal-recorded"]'));
  ok(true, 'cpu 4x: the crew records a step in the portal');
  await c.context.close();
}

const GROUPS = { recordStep, crewStep, readingStep, edges, slowPhone };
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
