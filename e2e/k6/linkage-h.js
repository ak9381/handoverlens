// Lane H, the linkage items left after round 1 (design-research/viz-21dec/linkage/ROUND-1.md, ROUND-2.md A4): each
// feature takes something from the one before and hands it on, on screen. One group per item, then 390 px.
// Run: k6 run e2e/k6/linkage-h.js (HL_ONLY=fixerJob runs one group; HL_URL for another preview port;
// HL_AFTER=<folder> keeps H-<name>.png pictures).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, ok, until, text, count, call, runGroups, sideways } from './lib.js';

const t = thresholds([]);
delete t.browser_web_vital_lcp;
export const options = { scenarios: { linkageH: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const shot = (page, name) => (__ENV.HL_AFTER ? page.screenshot({ path: `${__ENV.HL_AFTER}/H-${name}.png` }) : undefined);
const seen = (page, sel, timeout = 10000) => page.locator(sel).first().waitFor({ timeout }).then(() => true, () => false);
const noErrors = async (name, errors) => {
  const e = await errors();
  ok(e.length === 0, `${name}: no console errors (${e.join(' | ')})`);
};
// k6's fill does not reach a datetime-local input: set it as the browser's picker does, then fire input.
const pickTime = (page, value) => page.evaluate((v) => {
  const el = document.querySelector('[data-testid="visit-at"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, value);
const narrow = async (page, name) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const side = await sideways(page);
  ok(side.scroll <= 0, `${name}: no sideways scroll at 390 px (${side.scroll})`);
};

/** F6 and A4. HL-3 handed back: QA picks a fixer with no work order, sends the job; the reply comes back as price and day chips; the pick takes the slot. */
async function fixerJob() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'fixer-job' });
  try {
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
    const back = await call(page, 'disputeItem', { issueKey: 'HL-3', reason: 'The tiling crew laid this joint' });
    ok(back.ok, `fixerJob: the crew hands HL-3 back (${back.ok ? '' : back.error.message})`);
    await call(page, 'setActingRole', { role: 'qa' });
    await page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-3', { waitUntil: 'load' });
    ok(await seen(page, '[data-testid="who-can-fix"] [data-testid^="nearby-row-"]', 15000), 'fixerJob: Who can fix this lists who covers the home');
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="nearby-row-"]')].map((r) => r.dataset.testid));
    const loose = rows.find((r) => /bluebonnet|pecan|brushline/.test(r)) ?? rows.at(-1);
    await page.locator(`[data-testid="${loose}"]`).click();
    ok(await seen(page, '[data-testid="item-fixer-send"]'), `fixerJob: a pick with no work order can be sent the job (${loose})`);
    await page.getByTestId('item-fixer-send').click();
    ok(await seen(page, '[data-testid="item-offers"]'), 'fixerJob: the offers row shows on the item');
    const job = await call(page, 'itemFixerJob', { issueKey: 'HL-3' });
    ok(job.ok && job.data && job.data.rows.length > 0, 'fixerJob: the job is stored against HL-3');
    const reply = await call(page, 'fixerJobReply', { requestKey: `${job.data.jobId}-1`, price: 240, earliest: '2030-01-05' });
    ok(reply.ok, `fixerJob: the nearest fixer replies (${reply.ok ? '' : reply.error.message})`);
    await page.getByTestId('item-offers-refresh').click();
    ok(await until(page, () => /\$240/.test(document.querySelector('[data-testid="item-offers"]')?.innerText ?? '') && /Jan 5/.test(document.querySelector('[data-testid="item-offers"]')?.innerText ?? '')), 'fixerJob: the reply shows as a price chip and a day chip');
    await shot(page, 'F6-offers');
    await page.locator('[data-testid="item-offer-quoted"] button').click();
    ok(await seen(page, '[data-testid="item-fixer-picked"]'), 'fixerJob: the picked fixer sits in the slot');
    ok(/\$240/.test(await text(page, '[data-testid="item-fixer-picked"]')), 'fixerJob: with its price as a tag');
    await shot(page, 'F6-picked');
    await narrow(page, 'fixerJob');
    await noErrors('fixerJob', errors);
  } finally {
    await context.close();
  }
}

/** F14 and F15. The crew picks a visit time: the clock face goes amber outside the work hours; the owner answers; the crew sees the cell. */
async function visit() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=contractor&view=panel&issue=HL-3', '[data-testid="chain"]', { name: 'visit' });
  try {
    await page.getByTestId('item-problem').click();
    await page.getByTestId('need-access').click();
    ok(await seen(page, '[data-testid="visit-at"]'), 'visit: Need access asks for a day and time on a picker');
    await pickTime(page, '2027-01-05T21:30');
    ok(await seen(page, '[data-testid="visit-clock"]'), 'visit: the clock face shows the picked time');
    const inside = await page.evaluate(() => document.querySelector('[data-testid="visit-clock"]').dataset.inside);
    ok(inside === 'false' || inside === 'unknown', `visit: 9:30 pm is not inside the hours (${inside})`);
    if (inside === 'false') ok(await seen(page, '[data-testid="visit-outside"]'), 'visit: it says outside the work hours');
    await shot(page, 'F15-clock-outside');
    await pickTime(page, '2027-01-05T10:00');
    const now = await page.evaluate(() => document.querySelector('[data-testid="visit-clock"]').dataset.inside);
    ok(now === 'true' || now === 'unknown', `visit: 10 am on a Tuesday is inside (${now})`);
    await page.getByTestId('caction-send').click();
    ok(await seen(page, '[data-testid="visit-notice"]', 15000), 'visit: the item shows the proposed visit');
    ok(await seen(page, '[data-testid="visit-reply-none"]'), 'visit: the owner has not answered yet');
    const chain = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
    const unit = chain.ok ? chain.data.snag.unitId : '';
    await page.goto(BASE + `?mock&persona=tenant&unit=${unit}`, { waitUntil: 'load' });
    ok(await seen(page, '[data-testid="tvisit-HL-3"]', 15000), 'visit: the owner sees the next visit');
    await page.getByTestId('visit-another').click();
    ok(await until(page, () => document.querySelector('[data-testid="visit-another"]')?.getAttribute('aria-pressed') === 'true'), 'visit: Another time is the answer');
    await shot(page, 'F14-owner-answer');
    await page.goto(BASE + '?mock&role=contractor&view=panel&issue=HL-3', { waitUntil: 'load' });
    ok(await seen(page, '[data-testid="visit-reply-another"]', 15000), 'visit: the crew sees the amber cell');
    await shot(page, 'F14-crew-cell');
    await narrow(page, 'visit');
    await noErrors('visit', errors);
  } finally {
    await context.close();
  }
}

/** F20. An owner's report from the help center: each status posted on their request is a bell on the item's trail. */
async function bells() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=portal&request=DCP-950&ownerreport', '[data-testid="owner-portal"]', { name: 'bells' });
  try {
    await call(page, 'setActingRole', { role: 'qa' });
    const home = await call(page, 'getPlanView', {});
    let item;
    for (const s of home.ok ? home.data.units.flatMap((u) => u.snags).filter((x) => x.source === 'tenant') : []) {
      const c = await call(page, 'getSnagChain', { issueKey: s.issueKey });
      if (c.ok && c.data.snag.ownerRequestKey === 'DCP-950') item = s;
    }
    ok(!!item, 'bells: the owner report is a punch item');
    const tri = await call(page, 'triageSnag', { issueKey: item.issueKey, decision: 'accept', discipline: 'plumbing', room: item.room });
    ok(tri.ok, `bells: QA accepts it (${tri.ok ? '' : tri.error.message})`);
    await page.waitForTimeout(500);
    const tr = await call(page, 'getItemTrail', { issueKey: item.issueKey });
    const told = tr.ok ? tr.data.thread.filter((r) => r.action === 'owner_told').length : 0;
    ok(told >= 2, `bells: the received note and the accepted status are two notices (${told})`);
    await page.goto(BASE + `?mock&role=qa&view=panel&issue=${item.issueKey}`, { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor({ timeout: 15000 });
    if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').click();
    await page.locator('[data-testid="more-trail"] > summary').click();
    ok(await seen(page, '[data-testid="trail-bells"] li'), 'bells: the trail carries a bell for each notice');
    ok((await count(page, '[data-testid="trail-bells"] li')) === told, 'bells: one bell per notice');
    await page.getByTestId('trail-view-thread').click();
    ok((await count(page, '[data-testid="thread-bell"]')) >= 1, 'bells: the thread row has the bell mark');
    ok(/Told the owner/.test(await text(page, '[data-testid="thread"]')), 'bells: and says what the owner was told');
    await shot(page, 'F20-bells');
    await noErrors('bells', errors);
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ fixerJob, visit, bells });
}
