// Edge cases a real user hits: double clicks on save and certify, empty and very long words, emoji and non-Latin
// text, a photo that is not a photo or is very large, back and forward, a reload in the middle of a step, a phone and
// a wide screen, and a slow phone. Each check states what the user should see; a failed check is a bug to write up.
// Run: k6 run e2e/k6/edges.js (HL_ONLY=photos runs one group).
import { browser } from 'k6/browser';
import { BASE, ACTION_BUDGET_MS, browserScenario, thresholds, openPage, timed, visible, text, count, ok, seedPhoto, pickPhoto } from './lib.js';

const OPENED = seedPhoto(open, 'opened-e');
const GAUGE = seedPhoto(open, 'gauge-e');
const REPAIR = seedPhoto(open, 'repair-e');
const TILES = seedPhoto(open, 'tiles-e');
// A file a phone could hand over with an image name that is not an image (a broken download, a HEIC renamed).
const NOT_A_PHOTO = { name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer: 'bm90IGEgcGhvdG8gYXQgYWxs' };

const SLOW_BUDGET_MS = 2 * ACTION_BUDGET_MS;
const ACTIONS = ['huge-photo', 'cpu4x-queue-open-item', 'cpu4x-step-photo', 'cpu4x-step-record', 'cpu4x-owner-report-send'];
const t = thresholds([]);
for (const a of ACTIONS) t[`action_ms{action:${a}}`] = [`max<${a.startsWith('cpu4x') ? SLOW_BUDGET_MS : ACTION_BUDGET_MS}`];
// The edge runs throw on purpose (bad files, odd widths): the vitals of those pages are not the budget here.
delete t.browser_web_vital_lcp;
export const options = { scenarios: { edges: browserScenario({ maxDuration: '8m' }) }, thresholds: t };

const CONTRACTOR = '?mock&reset&persona=contractor&company=AquaSeal%20Contractors';
const OWNER = '?mock&reset&persona=tenant&unit=A-12-1204';
const until = (page, fn, arg, timeout = 10000) => page.waitForFunction(fn, { timeout }, arg).then(() => true, () => false);
// The app's own api.ts, by the URL it loaded: after a hot reload that URL carries ?t=, and a bare '/src/api.ts' would be
// a second copy whose mock, seeing ?reset, wipes the store.
const call = async (page, name, payload) => {
  await page.waitForFunction(() => !!window.__hlTest, { timeout: 20000 });
  return page.evaluate(([n, p]) => window.__hlTest.call(n, p), [name, payload]);
};
const errs = (page) => page.evaluate(() => window.__errs);

/** The owner's report form, open, room picked. */
async function ownerForm(page) {
  await page.getByTestId('tenant-report-open').click();
  await page.locator('#t-desc').waitFor();
  await page.locator('.hl-chips button', { hasText: 'Hall bath' }).click();
}
/** The contractor's record form on HL-3, with the door code in. */
async function stepForm(page) {
  await page.getByTestId('qcard-HL-3').click();
  await page.getByTestId('record-form').waitFor();
  if (await page.getByTestId('door-demo-use').count()) await page.getByTestId('door-demo-use').click();
}
async function fillClaim(page) {
  if (await page.locator('#crew').count()) await page.locator('#crew').fill('1');
  if (await page.locator('#mat').count()) await page.locator('#mat').fill('0.5');
}
// The step number is on the Record step button (the "Step N of M" line was cut on 15 Dec). The pinned bar shows it once
// a photo is in; before that, and again after a step is recorded, the bar holds Take photo.
const stepCount = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="record-form"] button')].map((b) => (b.textContent ?? '').trim()).find((t) => /^Record step \d+/.test(t)) ?? '');
/** The raise form on the site dashboard, filled up to the words. */
async function raiseForm(page) {
  await page.getByTestId('raise-open').click();
  await page.locator('#ru').waitFor();
  await page.selectOption('#ru', 'A-19-1901');
  await page.waitForFunction(() => document.querySelectorAll('#rr option').length > 1);
  await page.selectOption('#rr', { index: 1 });
  await page.getByTestId('trade-plumbing').click();
}

async function doubleClicks() {
  // Owner: a double tap on Send report files one report, not two.
  let { context, page } = await openPage(browser, OWNER, '[data-testid="tenant-home"]', { name: 'owner' });
  const before = await count(page, '[data-testid^="tsnag-"]');
  await ownerForm(page);
  await page.locator('#t-desc').fill('Water seeps out under the shower screen');
  await page.getByTestId('tenant-report-submit').dblclick();
  await page.locator('.hl-msg.success').waitFor();
  await page.waitForTimeout(800);
  ok((await count(page, '[data-testid^="tsnag-"]')) === before + 1, `double tap on Send report files one report (${(await count(page, '[data-testid^="tsnag-"]')) - before} filed)`);
  await context.close();

  // Site: a double click on Raise punch item raises one item.
  ({ context, page } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' }));
  await raiseForm(page);
  await page.locator('#rt').fill('Damp patch on the wall below the window');
  await page.getByTestId('raise-submit').dblclick();
  await until(page, () => /Raised HL-\d+/.test(document.body.innerText));
  await page.waitForTimeout(800);
  const key = ((await page.evaluate(() => document.body.innerText)).match(/Raised (HL-\d+)/) || [])[1] || 'HL-0';
  const twin = `HL-${Number(key.slice(3)) + 1}`;
  ok(!(await call(page, 'getSnagChain', { issueKey: twin })).ok, `double click on Raise punch item raises one item (${key}; ${twin} should not exist)`);

  // Site: a double click on the crew Save saves once (no "edited" on a first save).
  await page.goto(BASE + '?mock&tab=site', { waitUntil: 'load' });
  await page.getByTestId('crew-today-open').click();
  await page.getByTestId('muster-WO-113-count').waitFor();
  // Two fills: the row counts as touched whatever the pre-filled number was.
  await page.getByTestId('muster-WO-113-count').fill('0');
  await page.getByTestId('muster-WO-113-count').fill('3');
  await page.getByTestId('muster-save').dblclick();
  await page.getByTestId('muster-WO-113-saved').waitFor();
  await page.waitForTimeout(800);
  const saved = await text(page, '[data-testid="muster-WO-113-saved"]');
  ok(!/edited/.test(saved), `double click on crew Save saves once (${saved})`);
  await context.close();

  // Contractor: a double tap on Record step records that step once and moves on by exactly one.
  ({ context, page } = await openPage(browser, CONTRACTOR, '[data-testid="contractor-queue"]', { name: 'contractor' }));
  await stepForm(page);
  await pickPhoto(page, '#sp', OPENED);
  await page.getByTestId('photo-stamp').waitFor();
  const s0 = await stepCount(page);
  await fillClaim(page);
  await page.getByTestId('record-form').getByRole('button', { name: /^Record step/ }).dblclick();
  const n0 = Number((s0.match(/Record step (\d+)/) || [])[1]);
  await until(page, (n) => new RegExp(`Step ${n} recorded`).test(document.body.innerText), n0, 5000);
  // The next step's number shows once its photo is in.
  await page.getByTestId('record-photo').waitFor({ timeout: 5000 });
  await pickPhoto(page, '#sp', TILES);
  await page.getByTestId('photo-stamp').waitFor();
  const s1 = await stepCount(page);
  ok(s1 === `Record step ${n0 + 1}` && !(await page.locator('.hl-drawer .hl-msg.error').count()), `double tap on Record step moves on by one step with no error ("${s0}" to "${s1}")`);
  await context.close();

  // Approver: a double click on Certify certifies once and shows success, not a refusal.
  ({ context, page } = await openPage(browser, '?mock&reset&role=approver&tab=bills&lines', '[data-testid="bill-check"]', { name: 'bills' }));
  if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
  await page.getByTestId('ra-RA-1').click();
  await page.getByTestId('ra-certify').waitFor();
  await page.getByTestId('ra-certify').dblclick();
  await page.getByTestId('ra-page').waitFor();
  await page.waitForTimeout(800);
  const msg = await text(page, '[data-testid="ra-msg"]');
  ok(/certified/.test(msg) && !(await page.locator('[data-testid="ra-msg"].error').count()), `double click on Certify certifies once with a success line ("${msg}")`);
  await context.close();
}

async function words() {
  const { context, page } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  await raiseForm(page);
  await page.locator('#rt').fill('      ');
  ok(await page.getByTestId('raise-submit').isDisabled(), 'raise: words of only spaces keep Raise disabled');
  // 2,001 characters: one over the server's limit. The user should be stopped while typing, or told the limit.
  await page.locator('#rt').fill('Leak '.repeat(400) + 'x');
  const typed = (await page.locator('#rt').inputValue()).length;
  // Stopped at the box, the 2,000 kept are valid and the form stays open for the next check; only an overflow is sent.
  if (typed > 2000 && (await page.getByTestId('raise-submit').isEnabled())) await page.getByTestId('raise-submit').click();
  await page.waitForTimeout(800);
  const said = await text(page, '.hl-msg.error');
  ok(typed <= 2000 || /2000/.test(said), `raise: 2,001 characters are stopped at the box or refused with the limit (kept ${typed}, said "${said}")`);
  ok((await page.locator('#rt').getAttribute('maxlength')) !== null, 'raise: the words box has a limit the browser enforces (maxlength), so nobody types more than the server keeps');
  // Emoji and non-Latin words are kept exactly as typed (raw input is frozen).
  const words = 'Wasser tropft 💧🚿 水漏れ تسرب المياه near the tub';
  await page.locator('#rt').fill(words);
  await page.getByTestId('raise-submit').click();
  await until(page, () => /Raised HL-\d+/.test(document.body.innerText));
  const key = ((await page.evaluate(() => document.body.innerText)).match(/Raised (HL-\d+)/) || [])[1];
  const chain = await call(page, 'getSnagChain', { issueKey: key });
  ok(chain.ok && chain.data.snag.rawText === words, `raise: emoji and non-Latin words are stored exactly (${chain.ok ? chain.data.snag.rawText : chain.error.message})`);
  await context.close();

  const o = await openPage(browser, OWNER, '[data-testid="tenant-home"]', { name: 'owner' });
  await ownerForm(o.page);
  await o.page.locator('#t-desc').fill('          ');
  ok(await o.page.getByTestId('tenant-report-submit').isDisabled(), 'owner: an empty report (spaces only) keeps Send disabled');
  await o.page.locator('#t-desc').fill('Damp '.repeat(200) + 'x');
  const otyped = (await o.page.locator('#t-desc').inputValue()).length;
  if (otyped > 1000) await o.page.getByTestId('tenant-report-submit').click();
  await o.page.waitForTimeout(800);
  const osaid = await text(o.page, '.hl-msg.error');
  ok(otyped <= 1000 || /1000/.test(osaid), `owner: 1,001 characters are stopped at the box or refused with the limit (kept ${otyped}, said "${osaid}")`);
  const owords = 'Le robinet fuit 🚰 güneş 床が濡れています Дверь не закрывается';
  await o.page.locator('#t-desc').fill(owords);
  await o.page.getByTestId('tenant-report-submit').click();
  await o.page.locator('.hl-msg.success').waitFor();
  const ref = ((await text(o.page, '.hl-msg.success')).match(/HL-\d+/) || [])[0];
  ok((await text(o.page, `[data-testid="tsnag-${ref}"]`)).includes(owords), `owner: emoji and non-Latin words show back exactly in the list (${ref})`);
  await o.context.close();
}

async function photos() {
  // A file that is not a photo: every photo button says so in words and nothing throws.
  const o = await openPage(browser, OWNER, '[data-testid="tenant-home"]', { name: 'owner' });
  await ownerForm(o.page);
  await pickPhoto(o.page, '#t-photo', NOT_A_PHOTO);
  ok(await o.page.locator('.hl-msg.error, [role="alert"]').first().waitFor({ timeout: 3000 }).then(() => true, () => false), `owner: a file that is not a photo is refused in words ("${await text(o.page, '.hl-msg.error')}")`);
  await o.context.close();

  const s = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  await s.page.getByTestId('crew-today-open').click();
  await pickPhoto(s.page, '[data-testid="muster-WO-113-file"]', NOT_A_PHOTO);
  ok(await until(s.page, () => /could not be read/.test(document.querySelector('[data-testid="crew-today"]')?.innerText ?? ''), null, 3000), 'site: crew photo that is not a photo is refused in words');
  await raiseForm(s.page);
  await pickPhoto(s.page, '[data-testid="raise-file"]', NOT_A_PHOTO);
  await s.page.waitForTimeout(1500);
  const raiseErrs = await errs(s.page);
  const raiseSaid = await text(s.page, '[data-testid="raise-card"] .hl-msg.error');
  ok(raiseSaid !== '' && raiseErrs.length === 0, `site: raise photo that is not a photo is refused in words (said "${raiseSaid}", page errors: ${raiseErrs.join(' | ')})`);
  await s.context.close();

  const c = await openPage(browser, CONTRACTOR, '[data-testid="contractor-queue"]', { name: 'contractor' });
  await stepForm(c.page);
  await pickPhoto(c.page, '#sp', NOT_A_PHOTO);
  ok(await until(c.page, () => /could not be read/.test(document.querySelector('[data-testid="record-form"]')?.innerText ?? ''), null, 3000), 'contractor: step photo that is not a photo is refused in words');
  // A very large phone photo (6000 x 4000, as a 24 MP camera saves it): shrunk in the browser, shown in time.
  const bytes = await c.page.evaluate(async () => {
    const cv = document.createElement('canvas');
    cv.width = 6000;
    cv.height = 4000;
    const g = cv.getContext('2d');
    // Noise, so the JPEG is as heavy as a real photo of a wall (several MB), not a few flat blocks.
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
  await timed('huge-photo', () => c.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(window.__huge);
    const input = document.querySelector('#sp');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }), visible(c.page, '[data-testid="photo-stamp"]'));
  ok(true, `contractor: a ${(bytes / 1e6).toFixed(1)} MB 6000 x 4000 photo is taken and shown`);
  await c.context.close();
}

async function backForwardReload() {
  // Back from an open punch item should close it, not leave the app.
  const { context, page } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  await page.getByTestId('approval-HL-10').first().click();
  await page.locator('.hl-drawer [data-testid="decision"]').waitFor();
  await page.goBack({ waitUntil: 'load' }).catch(() => null);
  await page.waitForTimeout(1000);
  const url = page.url();
  ok(/mock/.test(url), `back from an open punch item stays in the app (now at "${url}")`);
  await page.goForward({ waitUntil: 'load' }).catch(() => null);
  ok(await page.getByTestId('dashboard').waitFor({ timeout: 8000 }).then(() => true, () => false), 'forward again brings the dashboard back');
  await context.close();

  // Reload in the middle of a step: the punch item is still open where the user was, nothing is recorded, no error,
  // and the photo the user took before the reload can be taken again (it was never recorded).
  const c = await openPage(browser, CONTRACTOR, '[data-testid="contractor-queue"]', { name: 'contractor' });
  await stepForm(c.page);
  await pickPhoto(c.page, '#sp', GAUGE);
  await c.page.getByTestId('photo-stamp').waitFor();
  const s0 = await stepCount(c.page);
  await c.page.locator('#nt').fill('Half way through, phone rang');
  await c.page.reload({ waitUntil: 'load' });
  await c.page.getByTestId('contractor-queue').waitFor();
  const stillOpen = await c.page.getByTestId('record-form').waitFor({ timeout: 3000 }).then(() => true, () => false);
  ok(stillOpen, 'reload mid-step: the punch item the user was on is still open');
  if (!stillOpen) await stepForm(c.page);
  else if (await c.page.getByTestId('door-demo-use').count()) await c.page.getByTestId('door-demo-use').click();
  await pickPhoto(c.page, '#sp', GAUGE);
  const stamp = await c.page.getByTestId('photo-stamp').waitFor({ timeout: 5000 }).then(() => 1, () => 0);
  ok((await stepCount(c.page)) === s0, `reload mid-step: nothing was recorded (${await stepCount(c.page)})`);
  await fillClaim(c.page);
  if (stamp) await c.page.getByTestId('record-form').getByRole('button', { name: /^Record step/ }).click();
  await c.page.waitForTimeout(1000);
  const after = await text(c.page, '.hl-drawer');
  ok(stamp && !/already used/.test(after), `reload mid-step: the same photo, never recorded, can be used after the reload (${(after.match(/[^.]*already used[^.]*\./) || ['accepted'])[0]})`);
  const e = await errs(c.page);
  ok(e.length === 0, `reload mid-step: no page errors (${e.join(' | ')})`);
  await c.context.close();
}

async function widths() {
  const pages = [['site', '?mock&reset', '[data-testid="dashboard"]'], ['bills', '?mock&reset&role=approver&tab=bills&lines', '[data-testid="bill-check"]'], ['contractor', CONTRACTOR + '&snag=HL-3', '[data-testid="record-form"]'], ['owner', OWNER, '[data-testid="tenant-home"]']];
  for (const [w, h] of [[390, 844], [2560, 1440]]) {
    for (const [name, q, sel] of pages) {
      const { context, page } = await openPage(browser, q, sel, { width: w, height: h, name });
      await page.waitForTimeout(1200);
      const r = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const wide = [...document.querySelectorAll('body *')].filter((e) => {
          const b = e.getBoundingClientRect();
          return b.width > 0 && b.right > vw + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="overflow"], [data-scroll-x], table, canvas');
        }).slice(0, 3).map((e) => `${e.getAttribute('data-testid') || e.className || e.tagName} right ${Math.round(e.getBoundingClientRect().right)}`);
        const main = document.querySelector('main, .hl-app, #root > *');
        return { scroll: document.scrollingElement.scrollWidth - vw, wide, mainWidth: main ? Math.round(main.getBoundingClientRect().width) : 0 };
      });
      const cls = await page.evaluate(() => window.__shifts.reduce((a, x) => a + x.value, 0));
      const big = await page.evaluate(() => window.__shifts.filter((x) => x.value > 0.02).map((x) => `${x.value.toFixed(3)} ${x.node} at ${x.at} ms`).join(', '));
      ok(cls < 0.1, `${w}px ${name}: the page does not jump while it loads (layout shift ${cls.toFixed(3)}${big ? `: ${big}` : ''})`);
      ok(r.scroll <= 0, `${w}px ${name}: no sideways scroll (page is ${r.scroll}px wider than the screen${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
      await context.close();
    }
  }
}

async function slowPhone() {
  // A mid-range phone: CPU 4x slower. Budget doubles to 2 s per action.
  const c = await openPage(browser, CONTRACTOR, '[data-testid="contractor-queue"]', { name: 'contractor' });
  const spin = () => c.page.evaluate(() => {
    const t0 = performance.now();
    let x = 0;
    for (let i = 0; i < 3e7; i++) x += i % 7;
    return performance.now() - t0 + (x < 0 ? 1 : 0);
  });
  const fast = await spin();
  await c.page.throttleCPU({ rate: 4 });
  const slow = await spin();
  ok(slow > 2 * fast, `cpu 4x: the throttle is in effect (the same loop took ${Math.round(fast)} ms, then ${Math.round(slow)} ms)`);
  await timed('cpu4x-queue-open-item', () => c.page.getByTestId('qcard-HL-3').click(), visible(c.page, '[data-testid="record-form"]'));
  if (await c.page.getByTestId('door-demo-use').count()) await c.page.getByTestId('door-demo-use').click();
  await timed('cpu4x-step-photo', () => pickPhoto(c.page, '#sp', REPAIR), visible(c.page, '[data-testid="photo-stamp"]'));
  const n0 = ((await stepCount(c.page)).match(/Record step (\d+)/) || [])[1];
  await fillClaim(c.page);
  await timed('cpu4x-step-record', () => c.page.getByTestId('record-form').getByRole('button', { name: /^Record step/ }).click(), () => c.page.waitForFunction((n) => new RegExp(`Step ${n} recorded`).test(document.body.innerText), { timeout: 10000 }, n0));
  ok(true, 'cpu 4x: contractor records a step');
  await c.context.close();
  const o = await openPage(browser, OWNER, '[data-testid="tenant-home"]', { name: 'owner' });
  await o.page.throttleCPU({ rate: 4 });
  await ownerForm(o.page);
  await o.page.locator('#t-desc').fill('Tile loose by the door, it rocks underfoot');
  await pickPhoto(o.page, '#t-photo', TILES);
  await o.page.locator('img[alt="Your photo"]').waitFor();
  await timed('cpu4x-owner-report-send', () => o.page.getByTestId('tenant-report-submit').click(), visible(o.page, '.hl-msg.success'));
  ok(true, 'cpu 4x: owner sends a report');
  await o.context.close();
}

async function layoutShift() {
  // Opening the Bills tab straight from a link: the page should not jump as its parts load (CLS under 0.1).
  const { context, page } = await openPage(browser, '?mock&reset&role=approver&tab=bills&lines', '[data-testid="bill-check"]', { name: 'bills' });
  await page.waitForTimeout(2500);
  const shifts = await page.evaluate(() => window.__shifts);
  const total = shifts.reduce((a, s) => a + s.value, 0);
  const worst = shifts.slice().sort((a, b) => b.value - a.value)[0];
  ok(total < 0.1, `Bills tab from a link: layout shift ${total.toFixed(3)} under 0.1 (largest ${worst ? `${worst.value.toFixed(3)} on ${worst.node} at ${worst.at} ms` : 'none'})`);
  await context.close();
}

const GROUPS = { doubleClicks, words, photos, backForwardReload, widths, slowPhone, layoutShift };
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
