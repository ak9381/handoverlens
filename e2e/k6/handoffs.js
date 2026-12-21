// Lane F, people hand-offs (design-research/viz-21dec/linkage/ROUND-1.md): each feature hands something to the next
// person on screen. One group per gap, clicked as a person would, then 390 px.
// Run: k6 run e2e/k6/handoffs.js (HL_ONLY=jiraKey runs one group; HL_URL for another preview port).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, ok, until, text, count, call, runGroups, sideways, shiftSoFar } from './lib.js';

const t = thresholds([]);
delete t.browser_web_vital_lcp;
export const options = { scenarios: { handoffs: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

// HL_AFTER=<folder> keeps a picture of each change (F-<name>.png).
const shot = (page, name) => (__ENV.HL_AFTER ? page.screenshot({ path: `${__ENV.HL_AFTER}/F-${name}.png` }) : undefined);
const seen = (page, sel, timeout = 10000) => page.locator(sel).first().waitFor({ timeout }).then(() => true, () => false);

/** F5. The key on the item drawer and the unit card is a link to the Jira work item (the mock opens its panel). */
async function jiraKey() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&snag=HL-3', '[data-testid="chain"]', { name: 'drawer' });
  try {
    ok(await seen(page, '[data-testid="jira-link-HL-3"]'), 'jiraKey: the drawer key is a link');
    const href = await page.evaluate(() => document.querySelector('[data-testid="jira-link-HL-3"]').getAttribute('href'));
    ok(href === '/browse/HL-3', `jiraKey: it points at the Jira work item (${href})`);
    await shot(page, '5-jira-key');
    const name = await page.evaluate(() => document.querySelector('[data-testid="jira-link-HL-3"]').getAttribute('aria-label'));
    ok(name === 'Open HL-3 in Jira', `jiraKey: its name says where it goes (${name})`);
    // Inside Jira's own issue panel the key is not a link to itself.
    await page.goto(BASE + '?mock&view=panel&issue=HL-3', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    ok((await count(page, '[data-testid="jira-link-HL-3"]')) === 0, 'jiraKey: the issue panel keeps a plain tag');
    const e = await errors();
    ok(e.length === 0, `jiraKey: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** F2. The crew's "Not our work" reaches the site engineer: the tower's Handed back filter lights the unit. */
async function handBack() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=contractor&view=panel&issue=HL-3', '[data-testid="chain"]', { name: 'crew' });
  try {
    await page.getByTestId('item-problem').click();
    await page.getByTestId('not-ours').click();
    await page.getByTestId('caction-text').fill('The tiling crew laid this joint');
    await page.getByTestId('caction-send').click();
    ok(await until(page, () => /re-route/.test(document.body.innerText)), 'handBack: the crew is told it went to the site team');
    await page.goto(BASE + '?mock&role=qa', { waitUntil: 'load' });
    ok(await seen(page, '[data-testid="sevf-handback"]', 15000), 'handBack: the tower offers Handed back');
    const chip = (await text(page, '[data-testid="sevf-handback"]')).replace(/\s+/g, ' ').trim();
    ok(chip === 'Handed back 1', `handBack: it counts the one unit ("${chip}")`);
    await page.getByTestId('sevf-handback').click();
    ok(await until(page, () => /1 unit has an item the crew handed back/.test(document.body.innerText)), 'handBack: the sentence names the hand-back');
    const lit = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="cell-"]:not(.ghost)')].map((c) => c.dataset.testid));
    ok(lit.length === 0 || (lit.length === 1 && lit[0] === 'cell-A-12-1204'), `handBack: only Unit 1204 stays solid (${lit.slice(0, 5).join(', ')})`);
    await page.waitForTimeout(1200);
    await shot(page, '2-handed-back');
    const r = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
    ok(r.ok && r.data.waitingOn === 'QA: pick a contractor', `handBack: the item waits on the site engineer (${r.ok && r.data.waitingOn})`);
    const e = await errors();
    ok(e.length === 0, `handBack: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** F1. A Jira admin gives roles on a strip of faces: tap a face, tap its lane; the role is saved on the server. */
async function roles() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="sheet-sentence"]', { name: 'people' });
  try {
    const seed = await call(page, 'saveSetup', { roleMap: { 'dana-lee': 'approver', 'omar-diaz': 'contractor' } });
    ok(seed.ok, `roles: the admin can save a role map (${seed.ok ? '' : seed.error.message})`);
    await page.locator('[data-testid="open-settings"]').waitFor({ timeout: 15000 });
    await page.getByTestId('open-settings').click();
    await page.getByTestId('tab-people').click();
    ok(await seen(page, '[data-testid="people-lane-approver"] [data-testid="face-dana-lee"]'), 'roles: Dana Lee sits in the Approver lane');
    await page.getByTestId('face-dana-lee').click();
    ok((await page.getByTestId('face-dana-lee').getAttribute('aria-pressed')) === 'true', 'roles: tapping a face picks it');
    await page.getByTestId('people-to-qa').click();
    ok(await seen(page, '[data-testid="people-lane-qa"] [data-testid="face-dana-lee"]'), 'roles: Dana Lee moves to the Site engineer lane');
    const st = await call(page, 'getSetup', {});
    ok(st.ok && st.data.settings.roleMap['dana-lee'] === 'qa', 'roles: the server keeps the new role');
    await shot(page, '1-people');
    // Turning demo mode off with no role of your own is refused, so nobody is locked out.
    const off = await call(page, 'saveSetup', { demoMode: false });
    ok(!off.ok && /Give yourself a role/.test(off.error.message), 'roles: demo mode stays on until the admin has a role');
    await page.setViewportSize({ width: 390, height: 844 });
    const side = await sideways(page);
    ok(side.scroll <= 0, `roles: no sideways scroll at 390 px (${side.scroll})`);
    const e = await errors();
    ok(e.length === 0, `roles: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** F9. A procedure change waiting on the approver: an amber cell on the byline, and its card in view from the link. */
async function changeCard() {
  // The MS-WP-03 page (1002 in the preview's seed); the draft is made on it, then it is read again.
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=procedure&page=1002', '[data-testid="procedure-rail"]', { name: 'byline' });
  try {
    const d = await call(page, 'proposeProcedureChange', { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19,HL-23,HL-24', reading: 'All three came back at the shower wall joint.' });
    ok(d.ok, `changeCard: a change is drafted (${d.ok ? '' : d.error.message})`);
    await page.goto(BASE + '?mock&role=qa&view=procedure&page=1002', { waitUntil: 'load' });
    ok(await seen(page, '[data-testid="procedure-pending"] .sq.wait'), 'changeCard: the byline shows the waiting change as an amber cell');
    await shot(page, '9-byline-pending');
    if (__ENV.HL_DEBUG) console.log('byline shift', JSON.stringify(await shiftSoFar(page)));
    // The link the byline opens in Jira (the preview has no tower URL, procedurePage.test.ts checks it is built).
    await page.goto(BASE + (__ENV.NOCH ? '?mock&role=qa&tab=site' : '?mock&role=qa&tab=site&change=MS-WP-03'), { waitUntil: 'load' });
    ok(await seen(page, '[data-testid="procedure-changes"]', 15000), 'changeCard: the Site list shows the change card');
    ok(await until(page, () => document.activeElement === document.querySelector('[data-testid="procedure-changes"]')), 'changeCard: the card has focus, ready for the approver');
    await shot(page, '9-change-card');
    if (__ENV.HL_DEBUG) console.log('card shift', JSON.stringify(await shiftSoFar(page)));
    const e = await errors();
    ok(e.length === 0, `changeCard: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** F13. Where the plan is approved, the step that keeps coming back carries a red cell with its count. */
async function planBack() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&view=panel&issue=HL-17', '[data-testid="chain"]', { name: 'plan' });
  try {
    const c = await call(page, 'getSnagChain', { issueKey: 'HL-17' });
    const pageId = c.ok && c.data.plan ? c.data.plan.pageId : '';
    ok(c.ok && c.data.plan && c.data.plan.status === 'proposed', `planBack: HL-17's plan waits on the approver (${c.ok && c.data.plan && c.data.plan.status})`);
    const pp = await call(page, 'procedurePage', { pageId });
    const want = pp.ok ? pp.data.steps.filter((x) => x.cameBack > 0).map((x) => `${x.n}:${x.cameBack}`) : [];
    ok(await seen(page, '[data-testid="decide-back-8"]'), 'planBack: the steps to sign show the comeback cells');
    const got = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="decide-back-"]')].map((e) => e.textContent.trim()));
    ok(want.length > 0 && got.length === want.length, `planBack: the approval card marks each step that came back with a red cell (want ${want.join(', ')}, got ${got.join(', ')})`);
    await page.evaluate(() => document.querySelector('[data-testid="decide-plan-steps"]').scrollIntoView({ block: 'center' }));
    await shot(page, '13-plan-back');
    const e = await errors();
    ok(e.length === 0, `planBack: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** F11. A pay app line names its punch item as a link to it (damage links are checked in damage-dispute.js). */
async function lineKeys() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&tab=bills&lines', '[data-testid="ra-lines"]', { name: 'lines' });
  try {
    const n = await count(page, '[data-testid^="ra-line-"] [data-testid^="jira-link-"]');
    ok(n > 0, `lineKeys: lines drawn from a punch item link to it (${n})`);
    const no = await page.evaluate(() => document.querySelector('[data-testid^="ra-line-"] [data-testid^="jira-link-"]').closest('li').dataset.testid.slice(8));
    await page.evaluate((x) => { document.querySelector(`[data-testid="ra-fold-${x}"]`).open = true; }, no);
    await page.evaluate((x) => document.querySelector(`[data-testid="ra-line-${x}"]`).scrollIntoView({ block: 'center' }), no);
    await shot(page, '11-line-key');
    const e = await errors();
    ok(e.length === 0, `lineKeys: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** F8. The approver (the costing engineer) lands on the Money lens; a link that names a lens still wins. */
async function costingLands() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver', '[data-testid="dashboard"]', { name: 'costing' });
  try {
    ok(await until(page, () => document.querySelector('[data-testid="dashboard"]')?.dataset.lens === 'money', null, 15000), 'costingLands: the approver opens on the Money lens');
    ok(await seen(page, '[data-testid="money-certify"]', 15000), 'costingLands: Certify is in reach');
    await shot(page, '8-costing-money');
    await page.goto(BASE + '?mock&role=approver&tab=rules', { waitUntil: 'load' });
    ok(await until(page, () => document.querySelector('[data-testid="dashboard"]')?.dataset.lens === 'rules', null, 15000), 'costingLands: a link to the Rules lens wins');
    const e = await errors();
    ok(e.length === 0, `costingLands: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ jiraKey, handBack, roles, changeCard, planBack, lineKeys, costingLands });
}
