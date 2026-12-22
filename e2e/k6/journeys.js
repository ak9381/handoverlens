// Each persona's main journey in the local preview, clicked as a person would, with the time from each click to its
// visible result. Run: k6 run e2e/k6/journeys.js (with the preview up; see e2e/k6/README.md).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, visible, text, count, ok, seedPhoto, pickPhoto } from './lib.js';

const DAMP = seedPhoto(open, 'damp-e');
const PIPE = seedPhoto(open, 'pipe-e');
const OPENED = seedPhoto(open, 'opened-e');

const ACTIONS = ['muster-save', 'raise-open', 'raise-submit', 'approval-open', 'tab-bills', 'bill-show-folded', 'certify', 'tab-overview', 'queue-open-item', 'step-photo', 'step-record', 'owner-report-open', 'owner-photo', 'owner-report-send'];
// One browser at a time (this Mac has 8 GB), journeys one after another; HL_ONLY=owner runs one of them.
export const options = { scenarios: { journeys: browserScenario() }, thresholds: thresholds(ACTIONS) };
export default async function () {
  for (const [name, fn] of Object.entries({ siteManager, billCheck, contractor, owner })) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    // A journey that throws fails its own check and lets the next journey run.
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}

const until = (page, fn, arg) => () => page.waitForFunction(fn, { timeout: 10000 }, arg);

/** Site manager (QA): muster the crew, raise a punch item, open what waits on the team. */
export async function siteManager() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    ok(await page.getByTestId('crew-today').waitFor().then(() => true, () => false), 'site: the Site tab opens on crew today');
    // The daily headcount is one line until Count.
    await page.getByTestId('crew-today-open').click();
    await page.getByTestId('muster-WO-113-count').fill('3');
    await pickPhoto(page, '[data-testid="muster-WO-113-file"]', DAMP);
    await page.getByTestId('muster-WO-113-shot').waitFor();
    await timed('muster-save', () => page.getByTestId('muster-save').click(), visible(page, '[data-testid="muster-WO-113-saved"]'));
    ok(/^Saved .* by .*, photo$/.test(await text(page, '[data-testid="muster-WO-113-saved"]')), 'site: muster saved with who and the photo');

    await timed('raise-open', () => page.getByTestId('raise-open').click(), visible(page, '#ru'));
    await page.selectOption('#ru', 'A-19-1901');
    await page.waitForFunction(() => document.querySelectorAll('#rr option').length > 1);
    await page.selectOption('#rr', { index: 1 });
    await page.getByTestId('trade-plumbing').click();
    await page.locator('#rt').fill('Damp patch on the wall below the window');
    await timed('raise-submit', () => page.getByTestId('raise-submit').click(), until(page, () => /Raised HL-\d+/.test(document.body.innerText)));
    ok(true, 'site: raise form creates a punch item');
    await page.keyboard.press('Escape');
    // Every visit opens on the tower (owner's rule, 15 Dec): the Site tab's link opens the lists.
    await page.goto(BASE + '?mock&tab=site', { waitUntil: 'load' });
    await page.getByTestId('approvals').waitFor();
    await timed('approval-open', () => page.getByTestId('approval-HL-10').first().click(), visible(page, '.hl-drawer [data-testid="decision"]'));
    ok(/HL-10/.test(await text(page, '.hl-drawer')), 'site: the approval opens HL-10 with its decision block');
    const errs = await errors();
    ok(errs.length === 0, `site: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** The bill check (approver): the Money lens's Pay app lines drawer, the exceptions first, the folded rows on demand. */
export async function billCheck() {
  // The line table is in the drawer behind Pay app lines (the lens itself is e2e/k6/money.js).
  const { context, page, errors } = await openPage(browser, '?mock&reset&tab=bills', '[data-testid="bills-lines"]', { name: 'bills' });
  try {
    await timed('tab-bills', () => page.getByTestId('bills-lines').click(), visible(page, '[data-testid="drawer"] [data-testid="ra-totals"]'));
    const totals = await text(page, '[data-testid="ra-totals"]');
    ok(/Billed \$11,681\.60; Ready to certify \$1,521\.60; (Pay app #1 )?[Hh]eld \$10,160/.test(totals), `bills: the pay app is the one money headline (${totals})`);
    await page.getByTestId('bill-wo-totals').waitFor();
    ok(/\$2,160 held/.test(await text(page, '[data-testid="bill-wo-totals"]')), 'bills: WO-113 step claims withhold $2,160');
    const before = await count(page, '[data-testid^="bill-WO-"]');
    await timed('bill-show-folded', () => page.getByTestId('bill-wos-folded').getByRole('button', { name: 'Show' }).click(), until(page, (n) => document.querySelectorAll('[data-testid^="bill-WO-"]').length > n, before));
    ok(true, 'bills: Show lists the folded work orders');
    // The approver certifies the contractor's pay application, line by line, as recommended.
    await page.goto(BASE + '?mock&role=approver&tab=bills&lines', { waitUntil: 'load' });
    await page.getByTestId('bill-WO-113').waitFor();
    if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
    await page.getByTestId('ra-sheet').waitFor();
    await page.getByTestId('ra-RA-1').click();
    await page.getByTestId('ra-certify').waitFor();
    // Live 15 Dec: the shown lines read 1, 3, 4 (line 2 folded) and the status "Not certified , imported by".
    const nos = await page.evaluate(() => [...document.querySelectorAll('[data-testid="ra-lines"] [data-testid^="ra-no-"]')].map((e) => e.textContent.trim()));
    ok(nos.length > 1 && nos.every((n, i) => n === String(i + 1)), `bills: the shown lines are numbered in order with no gap (${nos.join(', ')})`);
    const st = (await text(page, '[data-testid="ra-status"]')).replace(/\s+/g, ' ');
    ok(/^Not certified, imported by /.test(st) && !/\s,/.test(st), `bills: the status reads "Not certified, imported by", no space before the comma ("${st}")`);
    await timed('certify', () => page.getByTestId('ra-certify').click(), visible(page, '[data-testid="ra-page"]'));
    ok(/Certified by .* Read only\./.test(await text(page, '[data-testid="ra-status"]')), `bills: Pay app #1 certified, read only (${await text(page, '[data-testid="ra-status"]')})`);
    // Money is a lens, not a list: List holds Site, Overview and Agent activity.
    await page.getByTestId('drawer-close').click();
    await page.getByTestId('lens-items').click();
    await page.getByTestId('view-list').click();
    await page.getByTestId('dash-tab-overview').waitFor();
    await timed('tab-overview', () => page.getByTestId('dash-tab-overview').click(), visible(page, '[data-testid="kpi-open"]'));
    // No count badge on a lens (spec 3): the one claim over the allowance is counted on its contractor's line.
    ok((await count(page, '[data-testid="tab-count-bills"]')) === 0 && /1 claim over allowance: 1 waiting/.test(await text(page, '[data-testid="score-WO-114"]')), 'bills: the Overview counts the one claim over allowance on its contractor, not on the Money lens');
    const errs = await errors();
    ok(errs.length === 0, `bills: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Contractor: the queue, open HL-3, door code, a step photo, record the step. */
export async function contractor() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { name: 'contractor' });
  try {
    await timed('queue-open-item', () => page.getByTestId('qcard-HL-3').click(), visible(page, '[data-testid="record-form"]'));
    // The step number is on the Record step button, which the pinned bar shows once the photo is in (Take photo before).
    const stepLabel = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="record-form"] button')].map((b) => (b.textContent ?? '').trim()).find((t) => /^Record step \d+/.test(t)) ?? '');
    if (await page.getByTestId('door-demo-use').count()) await page.getByTestId('door-demo-use').click();
    await timed('step-photo', () => pickPhoto(page, '#sp', OPENED), visible(page, '[data-testid="photo-stamp"]'));
    const step = await stepLabel();
    if (await page.locator('#crew').count()) await page.locator('#crew').fill('1');
    if (await page.locator('#mat').count()) await page.locator('#mat').fill('0.5');
    const seq = (step.match(/Record step (\d+)/) || [])[1];
    await timed('step-record', () => page.getByTestId('record-form').getByRole('button', { name: `Record step ${seq}` }).click(), until(page, (s) => new RegExp(`Step ${s} recorded`).test(document.body.innerText), seq));
    ok(true, `contractor: step ${seq} recorded`);
    const next = await page.waitForFunction((s) => ([...document.querySelectorAll('[data-testid="record-form"] button')].map((b) => (b.textContent ?? '').trim()).find((t) => /^Record step \d+/.test(t)) ?? '') !== s, { timeout: 3000 }, step).then(() => true, () => false);
    ok(next, `contractor: the form moves on from "${step}" to "${await stepLabel()}"`);
    const errs = await errors();
    ok(errs.length === 0, `contractor: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Owner: report a problem in the home with a photo, see it in the list. */
export async function owner() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tenant-home"]', { name: 'owner' });
  try {
    const before = await count(page, '[data-testid^="tsnag-"]');
    await timed('owner-report-open', () => page.getByTestId('tenant-report-open').click(), visible(page, '#t-desc'));
    await page.locator('.hl-chips button', { hasText: 'Hall bath' }).click();
    await page.locator('#t-desc').fill('Water seeps out under the shower screen, baseboard outside damp');
    await timed('owner-photo', () => pickPhoto(page, '#t-photo', PIPE), visible(page, 'img[alt="Your photo"]'));
    await timed('owner-report-send', () => page.getByTestId('tenant-report-submit').click(), visible(page, '.hl-msg.success'));
    const ref = ((await text(page, '.hl-msg.success')).match(/HL-\d+/) || [])[0];
    ok(!!ref, `owner: report logged with a reference (${ref})`);
    ok((await count(page, '[data-testid^="tsnag-"]')) === before + 1, 'owner: the new report is in the list');
    const errs = await errors();
    ok(errs.length === 0, `owner: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}
