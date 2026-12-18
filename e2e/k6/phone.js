// Steps sent from the phone app (crews with no Jira seat): the panel and the bill check show them as recorded on the
// phone, with the photo, and they feed the same claims. ?phonestep makes the mock play the crew's phone: HL-3 steps 3
// to 6 arrive as comments on its repair request, through the same trigger the site runs. Run: k6 run e2e/k6/phone.js
// (HL_ONLY=bill runs one group: panel, bill, edges).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, sideways } from './lib.js';

const ACTIONS = ['phone-bill-open'];
export const options = { scenarios: { phone: browserScenario() }, thresholds: thresholds(ACTIONS) };
const BANNED = /[–—·]|\breal\b/i;
// The proof line of a step that is not selected is read to screen readers only, so its text, not its layout, is checked.
const words = (page, sel) => page.evaluate((s) => (document.querySelector(s) || {}).textContent || '', sel);
/** Opens the work order and its step claims (folded until asked for, under the pay application). */
async function openClaims(page) {
  const wo = page.getByTestId('bill-WO-113');
  await wo.waitFor();
  if ((await wo.getAttribute('aria-expanded')) !== 'true') await wo.click();
  const show = page.getByTestId('bill-wo-totals-show');
  await show.waitFor();
  if ((await show.getAttribute('aria-expanded')) !== 'true') await show.click();
}

export default async function () {
  for (const [name, fn] of Object.entries({ panel, bill, edges })) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}

/** The item panel: each phone step's proof line says so, with the hours said. */
export async function panel() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&phonestep&view=panel&issue=HL-3&role=qa', '[data-testid="decision"]', { name: 'panel' });
  try {
    await page.locator('[data-testid="proof-6"]').waitFor({ state: 'attached' });
    const six = await words(page, '[data-testid="proof-6"]');
    ok(/recorded on the phone/.test(six), `panel: step 6 says recorded on the phone (${six})`);
    ok(/3 h said/.test(six), `panel: step 6 keeps the hours said (${six})`);
    ok(/recorded on the phone/.test(await words(page, '[data-testid="proof-3"]')), 'panel: step 3 says recorded on the phone');
    const chain = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
    const phone = chain.ok ? chain.data.stages.filter((s) => s.record && s.record.channel === 'phone').map((s) => s.seq) : [];
    ok(phone.join(',') === '3,4,5,6', `panel: steps 3 to 6 came from the phone (${phone.join(',')})`);
    const six6 = chain.ok ? chain.data.stages.find((s) => s.seq === 6) : null;
    ok(six6 && six6.record && six6.record.claimFlag === 'over', 'panel: step 6 claim over the allowance waits for an engineer');
    const errs = await errors();
    ok(errs.length === 0, `panel: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** The bill check: the phone step's row says so, with its photo, and its claim is held like any other. */
export async function bill() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&phonestep&role=approver&tab=bills&lines', '[data-testid="bill-check"]', { name: 'bill' });
  try {
    await timed('phone-bill-open', () => openClaims(page), visible(page, '[data-testid="bill-phone-HL-3-6"]'));
    const mark = await text(page, '[data-testid="bill-phone-HL-3-6"]');
    ok(/Recorded on the phone by the crew/.test(mark), `bill: HL-3 step 6 says recorded on the phone (${mark})`);
    ok(!BANNED.test(mark), 'bill: the phone words have no dashes, middle dots or banned words');
    const row = page.getByTestId('bill-step-HL-3-6');
    ok(/over|waiting|held/i.test(await row.innerText()), 'bill: the over-allowance claim from the phone is held');
    const photo = await until(page, () => {
      const li = document.querySelector('[data-testid="bill-step-HL-3-6"]');
      const img = li && li.querySelector('[data-testid="row-thumb"] img');
      return !!img && img.complete && img.naturalWidth > 0;
    });
    ok(photo, 'bill: the phone step shows its photo');
    const statement = await call(page, 'billStatement', {});
    const r = statement.ok ? statement.data.statements.flatMap((s) => s.rows).find((x) => x.issueKey === 'HL-3' && x.seq === 6) : null;
    ok(r && r.channel === 'phone' && r.crewClaimed === 3 && r.materialClaimed === 2, 'bill: the row is the phone claim, crew 3 and 2 gal');
    const errs = await errors();
    ok(errs.length === 0, `bill: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edges: a reload never records the phone steps twice; 390 px has no sideways scroll; plain-step rows have no mark. */
export async function edges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&phonestep&role=approver&tab=bills&lines', '[data-testid="bill-check"]', { name: 'edges', width: 390, height: 844 });
  try {
    await page.goto(BASE + '?mock&phonestep&role=approver&tab=bills&lines', { waitUntil: 'load' });
    await page.getByTestId('bill-check').waitFor();
    const chain = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
    const attempts = chain.ok ? chain.data.stages.filter((s) => s.record && s.record.channel === 'phone').length : -1;
    ok(attempts === 4, `edges: a reload with the same link records nothing again (${attempts} phone steps)`);
    await openClaims(page);
    await page.getByTestId('bill-phone-HL-3-6').waitFor();
    const side = await sideways(page);
    ok(side.scroll <= 0, `edges: no sideways scroll at 390 px with the phone mark (${side.scroll} px; ${side.wide.join(', ')})`);
    const marks = await count(page, '[data-testid^="bill-phone-"]');
    const notPhone = await count(page, '[data-testid^="bill-step-"]:not([data-testid^="bill-step-HL-3-"]) [data-testid^="bill-phone-"]');
    ok(marks >= 1 && notPhone === 0, `edges: only phone steps carry the mark (${marks} marks, ${notPhone} elsewhere)`);
    const errs = await errors();
    ok(errs.length === 0, `edges: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}
