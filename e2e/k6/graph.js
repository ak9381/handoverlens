// Teamwork Graph line on Setup: the journey (counts after the demo, Sync now) and edges (not connected yet, a double
// tap, a reload, 390 px, layout shift, the agent's cross-building read). Run: k6 run e2e/k6/graph.js (HL_ONLY=phone).
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, text, count, ok, until, call, shiftSoFar, sideways, snap } from './lib.js';

const t = thresholds(['graph-sync']);
delete t.browser_web_vital_lcp;
export const options = { scenarios: { graph: browserScenario({ maxDuration: '5m' }) }, thresholds: t };

const ADMIN = '?mock&reset&view=admin';
const LINE = '[data-testid="graph-line"]';
const BANNED = /[–—·]/;
const errs = (page) => page.evaluate(() => window.__errs);

async function journey() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { name: 'admin' });
  try {
    const said = await text(page, '[data-testid="graph-counts"]');
    const m = /^In Teamwork Graph: (\d+) items, (\d+) contractors, (\d+) decisions$/.exec(said.trim());
    const dash = await call(page, 'getDashboard');
    ok(m && Number(m[1]) > 0 && Number(m[2]) > 1 && Number(m[3]) > Number(m[1]), `journey: the line counts the demo's items, contractors and decisions ("${said}")`);
    ok(!BANNED.test(await text(page, LINE)), 'journey: no dashes or middle dots in the line');
    // Lane D (D2): the picture holds what the status counts: a dot per unit with an item, a node per contractor, a tick per decision.
    const st = await call(page, 'graphStatus');
    const pic = await page.evaluate(() => ({ dots: document.querySelectorAll('[data-testid="graph-dot"]').length, nodes: document.querySelectorAll('[data-testid="graph-contractor"]').length, ticks: document.querySelectorAll('[data-testid="graph-picture"] .tick').length }));
    ok(st.ok && pic.dots === Object.keys(st.data.units).length && pic.nodes === st.data.contractors && pic.ticks === st.data.decisions, `journey: the picture draws the status (${JSON.stringify(pic)})`);
    await timed('graph-sync', () => page.getByTestId('graph-sync').click(), () => page.locator(`${LINE} [role="status"]`).waitFor());
    ok(/^Synced \d+ items\.$/.test((await text(page, `${LINE} [role="status"]`)).trim()), `journey: Sync now says how many went in ("${await text(page, `${LINE} [role="status"]`)}")`);
    const r = await call(page, 'graphPatterns', { trade: 'waterproofing' });
    ok(r.ok && r.data.groups[0]?.contractor === 'AquaSeal Contractors' && r.data.groups[0].comebacks.length >= 3, 'journey: the agent read across buildings names AquaSeal with its comebacks');
    // 16 Dec: the same action answers approvals (display names, no account ids) and money (the billing group).
    const ap = await call(page, 'graphPatterns', { topic: 'approvals' });
    ok(ap.ok && ap.data.answer.some((l) => / approved \d+ fix plans?; \d+ came back/.test(l)) && !ap.data.answer.some((l) => /@|demo:/.test(l)), 'journey: approvals names who approved the plans that came back, by display name');
    const mo = await call(page, 'graphPatterns', { topic: 'money' });
    ok(mo.ok && /^AquaSeal Contractors, WO-113, Pay app #1 .*withheld \$/.test(mo.data.answer[0]) && !/your rate|per person-day/.test(mo.data.answer.join(' ')), 'journey: money gives withheld per pay app and why, with no rates');
    // 20 Dec: graph-memory reads the item's record back (decisions and what the agents said), naming its source.
    const mem = await call(page, 'graphMemory', { issueKey: 'HL-3' });
    ok(mem.ok && /^HL-3: /.test(mem.data.lines[0] ?? '') && ['teamwork-graph', 'smartsnagfix'].includes(mem.data.source), `journey: graph-memory reads HL-3's record back (${mem.ok ? mem.data.source : JSON.stringify(mem.error)})`);
    ok(dash.ok, 'journey: the site still loads its dashboard');
    ok(((await errs(page)) ?? []).length === 0, `journey: no page errors (${JSON.stringify(await errs(page))})`);
  } finally {
    await context.close();
  }
}

async function notConnected() {
  const { context, page } = await openPage(browser, '?mock&reset&nograph&view=admin', LINE, { name: 'admin' });
  try {
    ok(/not connected/.test(await text(page, LINE)) && /Atlassian Administration, Connected apps, Connections/.test(await text(page, LINE)), 'not connected: the line says where to connect');
    ok((await count(page, '[data-testid="graph-sync"]')) === 0, 'not connected: no Sync now button');
    ok((await count(page, '[data-testid="graph-picture"].off')) === 1 && (await count(page, '[data-testid="graph-dot"]')) === 0, 'not connected: the picture is drawn empty and dashed');
    const r = await call(page, 'syncGraph');
    ok(!r.ok && r.error.code === 'INVALID_STATE', 'not connected: a sync call is refused with a reason');
  } finally {
    await context.close();
  }
}

async function doubleTap() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { name: 'admin' });
  try {
    const before = await text(page, '[data-testid="graph-counts"]');
    await page.getByTestId('graph-sync').dblclick();
    await page.locator(`${LINE} [role="status"]`).waitFor();
    await page.waitForTimeout(800);
    ok((await count(page, `${LINE} [role="status"]`)) === 1 && (await text(page, '[data-testid="graph-counts"]')) === before, `double tap: one message, the same counts (${before})`);
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="graph-counts"]').waitFor();
    ok((await text(page, '[data-testid="graph-counts"]')) === before, 'reload: the counts stay');
  } finally {
    await context.close();
  }
}

async function phone() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { width: 390, height: 844, name: 'admin-390' });
  try {
    const wide = await sideways(page);
    ok(wide.scroll <= 1, `390 px: no sideways scroll (${JSON.stringify(wide)})`);
    const box = await page.locator('[data-testid="graph-sync"]').boundingBox();
    ok(box && box.height >= 32, `390 px: Sync now is a full size target (${box ? Math.round(box.height) : '?'} px)`);
  } finally {
    await context.close();
  }
}

async function noShift() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { name: 'admin' });
  try {
    await page.waitForTimeout(1200);
    const s = await shiftSoFar(page);
    ok(s.total < 0.1, `layout shift on Setup stays under 0.1 (${s.total.toFixed(3)} ${s.big})`);
    ok(await until(page, () => !!document.querySelector('[data-testid="graph-counts"]')), 'the counts are on screen');
  } finally {
    await context.close();
  }
}

// Audit 15 Dec #5: Sync now carries on from where a call stopped (from), and a later part never repeats the first.
async function batches() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { name: 'admin' });
  try {
    const all = await call(page, 'syncGraph');
    const rest = await call(page, 'syncGraph', { from: 5 });
    ok(all.ok && rest.ok && rest.data.pushed === all.data.pushed - 5 && rest.data.next === undefined, `batches: a call from item 5 pushes the rest only (${all.ok && all.data.pushed}, ${rest.ok && rest.data.pushed})`);
  } finally {
    await context.close();
  }
}

// Audit 15 Dec #10: the video story buttons are off on every site until a Jira admin turns them on in Setup.
async function demoTools() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { name: 'admin' });
  try {
    ok((await count(page, '[data-testid="video-story"]')) === 0, 'demo tools: off by default, no video story buttons');
    const story = await call(page, 'videoStory', { story: 'raised' });
    ok(!story.ok && /Turn on Walkthrough tools/.test(story.error.message), `demo tools: the server refuses a story while off (${story.ok ? 'ran' : story.error.message})`);
    await page.locator('details:has([data-testid="demo-tools-on"]) summary').click();
    await page.getByTestId('demo-tools-on').check();
    await page.locator('details:has([data-testid="demo-tools-on"]) button.primary').click();
    ok(await until(page, () => !!document.querySelector('[data-testid="video-story"]')), 'demo tools: ticked and saved, the video story buttons show');
    ok(!BANNED.test(await text(page, 'details:has([data-testid="demo-tools-on"])')), 'demo tools: no dashes or middle dots');
  } finally {
    await context.close();
  }
}

/** Lane G (G8): the owner's money switch in the graph line, and the contractor's rail across buildings on the Rework list. */
async function linkage() {
  const { context, page } = await openPage(browser, ADMIN, LINE, { name: 'admin' });
  try {
    const box = page.locator('[data-testid="graph-money"] input');
    ok(!(await box.isChecked()) && !/money records/.test(await page.evaluate(() => document.querySelector('[data-testid="graph-picture"]').textContent)), 'linkage: money records start off, and the picture draws none');
    await box.click();
    await until(page, () => /money records, billing group only/.test(document.querySelector('[data-testid="graph-picture"]')?.textContent ?? ''), null, 5000);
    ok(await box.isChecked(), 'linkage: the switch turns money records on');
    const pic = await page.evaluate(() => document.querySelector('[data-testid="graph-picture"]').textContent);
    ok(/\d+ money records, billing group only/.test(pic), `linkage: the picture counts the money records once on ("${pic.slice(-60)}")`);
    const st = await call(page, 'graphStatus');
    ok(st.ok && st.data.money !== undefined, 'linkage: the service says money is on');
    await snap(page, 'G-graph-money');
    await box.click();
    await until(page, () => !/money records/.test(document.querySelector('[data-testid="graph-picture"]')?.textContent ?? ''), null, 5000);
    ok(!(await box.isChecked()), 'linkage: and off again');
  } finally {
    await context.close();
  }
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const p = await openPage(browser, '?mock&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { width: w, height: h, name: 'vp' });
    try {
      await p.page.locator('[data-testid^="vp-row-"]', { hasText: 'AquaSeal' }).click();
      await p.page.locator('[data-testid^="rollup-buildings-"]').first().waitFor();
      const label = await p.page.locator('[data-testid^="rollup-buildings-"]').first().getAttribute('aria-label');
      ok(/^Across buildings: building A, \d+ items, \d+ came back/.test(label ?? ''), `${w}px linkage: the roll-up draws the contractor across buildings ("${label}")`);
      const r = await sideways(p.page);
      ok(r.scroll <= 0, `${w}px linkage: no sideways scroll with the rail (${r.scroll}px)`);
      await snap(p.page, `G-rollup-rail-${w}`);
    } finally {
      await p.context.close();
    }
  }
}

const GROUPS = { journey, notConnected, doubleTap, phone, noShift, batches, demoTools, linkage };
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
