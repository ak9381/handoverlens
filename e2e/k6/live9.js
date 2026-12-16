// Live 17 Dec (87cbe9b on one-atlas-armd): what the production check found, checked on the preview. Agent activity
// rows show seconds and cost after a reset, never a key that is no punch item, and one row for identical calls in a row;
// Reset counts the demo items here (25 when two were deleted in Jira); no text is cut inside a word in Agent activity,
// the before-and-after slider or the money tags; the money tags stay inside the tower after a held piece zooms it; the
// owner of 1204 sees the leak as Reported and the opened wall as work in progress; HL-10's sample line fits the story.
// Run: k6 run e2e/k6/live9.js (HL_ONLY=<name> runs one). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, text, count, ok, until, runGroups } from './lib.js';

export const options = { scenarios: { live9: browserScenario({ maxDuration: '8m' }) }, thresholds: thresholds([]) };

const go = (page, q) => page.goto(BASE + q, { waitUntil: 'load' });
/** Every Agent activity row as [key, outcome, meter], every fold open. */
const rows = async (page) => {
  await page.getByTestId('activity-row').first().waitFor({ timeout: 15000 });
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="activity-row"]')].map((r) => [r.querySelector('.key')?.textContent ?? '', r.querySelector('[data-testid="activity-outcome"]')?.textContent ?? '', r.querySelector('[data-testid="activity-cost"]')?.textContent ?? '']));
};
const SECONDS = /(\d+\.\d s|under 0\.1 s)/;
/** Text cut by the browser (an ellipsis or hidden overflow) or ending in an ellipsis right after a letter. */
const cutText = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => {
  const st = getComputedStyle(e);
  return (st.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) || /\w…$/.test(e.textContent.trim());
}).map((e) => e.textContent.trim()), sel);

async function activitySeconds() {
  const { context, page } = await openPage(browser, '?mock&reset&tab=agent', '[data-testid="agent-activity"]', { name: 'agent' });
  try {
    const r = await rows(page);
    ok(r.length >= 5 && r.every(([, , m]) => SECONDS.test(m) && /cost|neurons/.test(m)), `activity: every seeded row shows its seconds and cost (${r.map((x) => x[2]).join(' | ')})`);
    ok(r.some(([, , m]) => /\(sample\)/.test(m)), 'activity: the seeded times are labelled samples');
    ok((await cutText(page, '[data-testid="agent-activity"] .line')).length === 0, 'activity: no row is cut inside a word');
  } finally {
    await context.close();
  }
}

async function liveSiteReset() {
  // As one-atlas-armd is now: the older seed, its first 2 demo items deleted in Jira, Agent activity left with refusals
  // for keys that are no punch item and 10 identical contractor lookups.
  const { context, page, errors } = await openPage(browser, '?mock&reset&oldseed&demogone=2&tab=agent', '[data-testid="agent-activity"]', { name: 'live-agent' });
  try {
    let r = await rows(page);
    ok(!r.some(([k]) => k === 'HL-1' || k === 'HL-2'), `live site: no row for the demo items deleted in Jira (${r.map((x) => x[0]).join(', ')})`);
    const grouped = r.filter(([, , m]) => /^10 times (today|since)/.test(m));
    ok(grouped.length === 1 && /No matching procedure|No contractor/.test(grouped[0][1]), `live site: the 10 identical lookups are one row that says 10 times (${r.filter(([, o]) => /procedure|contractor/.test(o)).map((x) => x[2]).join(' | ')})`);
    await go(page, '?mock&view=admin');
    await page.getByTestId('reset-btn').waitFor({ timeout: 15000 });
    await page.getByTestId('reset-btn').click();
    const ask = await text(page, '[data-testid="reset-ask"]');
    ok(/^Reset the demo\? The 25 demo punch items go back/.test(ask), `live site: the reset asks about the 25 demo items here ("${ask}")`);
    // Every progress line the reset shows, caught as it changes.
    await page.evaluate(() => {
      window.__said = [];
      new MutationObserver(() => window.__said.push(document.querySelector('[data-testid="setup-demodev"] .hl-msg')?.innerText ?? '')).observe(document.querySelector('[data-testid="setup-demodev"]'), { subtree: true, childList: true, characterData: true });
    });
    await page.getByTestId('reset-yes').click();
    await until(page, () => /The demo is reset/.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? ''), null, 30000);
    const said = [...new Set(await page.evaluate(() => window.__said.filter((x) => /Resetting: \d/.test(x))))];
    ok(said.length > 0 && said.every((x) => / of 25 punch items/.test(x)), `live site: the progress counts of 25 (${said.join(' | ')})`);
    await go(page, '?mock&tab=agent');
    r = await rows(page);
    ok(r.every(([, , m]) => SECONDS.test(m)), `live site: after the reset every row shows seconds (${r.map((x) => x[2]).join(' | ')})`);
    ok(!r.some(([k, o]) => k === 'HL-1' || k === 'HL-2' || /is not a SmartSnagFix punch item/.test(o)), `live site: after the reset no row is about a key that is no punch item (${r.map((x) => `${x[0]} ${x[1]}`).join(' | ')})`);
    ok(((await errors()) ?? []).length === 0, `live site: no page errors (${((await errors()) ?? []).join(' | ')})`);
  } finally {
    await context.close();
  }
}

async function sliderWhole() {
  const { context, page } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-10', '[data-testid="ba-card"]', { width: 390, height: 844, name: 'panel' });
  try {
    const card = '[data-testid="ba-card"]';
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start' }), card);
    const tags = await page.evaluate((s) => [...document.querySelectorAll(`${s} .hl-ba-tag`)].map((e) => e.textContent), card);
    ok(tags.some((t) => /^Step 8: Lay the mortar bed, retile, grout, photograph the finished area$/.test(t)), `slider: the step 8 tag shows its whole name (${tags.join(' | ')})`);
    ok((await cutText(page, `${card} .hl-ba-tag, ${card} .hl-ba-pair`)).length === 0, 'slider: no tag or caption is cut inside a word');
    const line = await text(page, `${card} [data-testid="ba-ai-line"]`);
    ok(/^Looks fixed:.*wall beside the tub/.test(line), `slider: HL-10's sample line fits the story ("${line}")`);
  } finally {
    await context.close();
  }
}

async function ownerPair() {
  const { context, page } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tfixed-slider-HL-3"]', { name: 'owner' });
  try {
    const s = '[data-testid="tfixed-slider-HL-3"]';
    const tags = await page.evaluate((x) => [...document.querySelectorAll(`${x} .hl-ba-tag`)].map((e) => e.textContent), s);
    ok(tags.join('|') === 'Reported|Work in progress, step 2 of 8', `owner 1204: the pair says Reported and work in progress (${tags.join(', ')})`);
    ok((await count(page, `${s} .hl-ba-ring`)) === 1 && Number(await page.locator(s).getAttribute('data-split')) > 60, `owner 1204: the leak is ringed and the slider opens on it (split ${await page.locator(s).getAttribute('data-split')})`);
  } finally {
    await context.close();
  }
}

async function moneyTags() {
  const { context, page } = await openPage(browser, '?mock&reset&role=approver&tab=bills', '[data-testid="money-tower"]', { name: 'bills' });
  try {
    await page.getByTestId('money-piece-1302-proof_missing').waitFor({ timeout: 20000 });
    await page.getByTestId('money-piece-1302-proof_missing').click();
    await page.getByTestId('money-detail').waitFor();
    // The camera eases to the floor; then every tag sits wholly inside the tower's frame.
    const inside = () => {
      const f = document.querySelector('[data-testid="money-tower"]')?.getBoundingClientRect();
      const tags = [...document.querySelectorAll('[data-testid^="money-tag-"]')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
      return !!f && tags.length > 0 && tags.every((b) => b.left >= f.left - 1 && b.right <= f.right + 1 && b.top >= f.top - 1 && b.bottom <= f.bottom + 1);
    };
    await page.waitForTimeout(2500);
    ok(await until(page, inside, null, 5000), `money: after a held piece zooms the tower, every unit tag is inside the frame (${await page.evaluate(() => [...document.querySelectorAll('[data-testid^="money-tag-"]')].map((e) => { const b = e.getBoundingClientRect(); return `${e.textContent} ${Math.round(b.left)}..${Math.round(b.right)}`; }).join(' | '))})`);
    ok((await cutText(page, '[data-testid^="money-tag-"]')).length === 0, 'money: no tag is cut inside a word');
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ activitySeconds, liveSiteReset, sliderWhole, ownerPair, moneyTags });
}
