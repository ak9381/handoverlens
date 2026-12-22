// The VP's day in SmartSnagFix (one person over the projects), clicked as a person would: the landing on the tower,
// the Rework lens (the reopen rate with its n, rework dollars by trade on the building), the trail of a comeback chain
// (HL-14 came back as HL-19), Watch the repair of that chain, the 2 day waiting rule, the Money lens read only, the
// gadget, and the vp-brief lines Rovo reads (the action's service call, as the mock's Rovo reaches it). Then 390 px.
// The VP is the demo's read-only role (role=vp): it lands on the Rework lens, reads the Money lens and takes no action.
// The preview's person is a Jira admin, and an admin may certify: the VP role is never taken for one (16 Dec; this
// was the journey's FINDING, now a check).
// Run: k6 run e2e/k6/persona-vp.js (HL_ONLY=day|gadget|phone). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, previewWait, seedPhoto, chk, go, screenOk, runGroups, snap, dataUrl } from './lib.js';

const ACTIONS = ['vp-gadget-trade', 'vp-rework-lens', 'vp-unit-open-cold', 'vp-unit-open', 'vp-trail-open', 'vp-replay-open', 'vp-ask', 'vp-money-lens'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
t['action_ms{action:vp-replay-open}'] = ['max<1500'];
t['action_ms{action:vp-unit-open-cold}'] = ['max<3000'];
export const options = { scenarios: { vp: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const CAPTURE = seedPhoto(open, 'damp-b');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Compete review B 17 Dec: the headline says the gate checked every step when the five closed (from each item's history).
const HEADLINE = '5 of 8 proven items came back so far. All 5 were signed off with every step proven. Rework cost $8,000 in Plumbing.';
const lensRow = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="lenses"] button')].map((b) => `${b.textContent.trim().replace(/\d.*$/, '')}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join(' '));
const tag1302 = '[data-testid="vp-tower"] [data-testid="money-tag-1302"], [data-testid="vp-tower"] [data-testid="money-cell-1302"]';

async function day() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=vp', '[data-testid="vp-headline"]', { name: 'vp-land' });
  try {
    // 1. The landing: the VP opens on the Rework lens, and the role switch says VP. Items is the tower, one tap away.
    await page.waitForTimeout(800);
    await chk(page, (await lensRow(page)) === 'Items Money Rework* Rules Agents Schedule Contractors Owners' && /Acting as VP/.test(await text(page, '[data-testid="demo-pill"]')), `vp land: the VP lands on the Rework lens, acting as VP (${await lensRow(page)}; "${(await text(page, '[data-testid="demo-pill"]')).replace(/\s+/g, ' ').trim()}")`);
    await page.getByTestId('lens-items').click();
    await page.locator('[data-testid="dashboard"][data-view="tower"]').waitFor();
    await chk(page, (await count(page, '[data-testid="tower-canvas"] canvas, [data-testid="flat-grid"]')) >= 1, 'vp land: the building is on screen');
    await screenOk(page, errors, 'vp land', { shift: true });
    // Round 3, K7: what waits on a step's video check names the site engineer; no witness in the VP's words.
    const vs = await call(page, 'getVpSummary', {});
    const said = vs.ok ? JSON.stringify(vs.data.discrepancies ?? []) : '';
    await chk(page, vs.ok && !/witness/i.test(said), `vp land: the out of line rows never say witness (${(said.match(/[^"]*witness[^"]*/i) ?? [''])[0]})`);

    // 2. The Rework lens: one sentence, then the building lit where repairs came back, then the numbers.
    await timed('vp-rework-lens', () => page.getByTestId('dash-tab-vp').click(), visible(page, '[data-testid="vp-headline"]'));
    const head = (await text(page, '[data-testid="vp-headline"]')).replace(/\s+/g, ' ').trim();
    await chk(page, head === HEADLINE, `vp rework: the headline is the reopen rate with its n and rework dollars by trade ("${head}")`);
    // Compete review 17 Dec (beats the Buildots and Procore dashboards): the cause is one line under the sentence, and
    // Ask Rovo now carries the question (in the preview, shown to copy).
    const cause = (await text(page, '[data-testid="vp-cause"]')).replace(/\s+/g, ' ').trim();
    await chk(page, /^Most items that came back failed at step 8, .+ \(3 of 5\)\. Its only proof is a photo of the finished area\. Ask Vera now: why does step 8 come back\?$/.test(cause), `vp rework: the cause line names step 8 by its own words, 3 of 5, and its weak proof ("${cause}")`);
    await page.getByTestId('vp-cause-ask').click();
    await chk(page, await until(page, () => /^Why did MS-WP-03 step 8 come back on HL-19, HL-23 and HL-24/.test(document.querySelector('[data-testid="vp-cause-prompt"]')?.textContent?.replace(/^\W+/, '') ?? '')), 'vp rework: Ask Rovo now shows the question, ready to copy');
    await page.locator('[data-testid="vp-tower"]').waitFor({ timeout: 15000 });
    const lit = await page.getByTestId('vp-tower').getAttribute('data-units');
    const tagged = await until(page, (s) => /\$8,000/.test(document.querySelector(s)?.textContent ?? ''), tag1302, 15000);
    await chk(page, lit === '5' && tagged, `vp rework: the building lights the 5 units where a repair came back, unit 1302 tagged $8,000 (${lit})`);
    const sum = await call(page, 'getVpSummary', {});
    await chk(page, sum.ok && sum.data.rework.reopened.text === '5 of 8' && sum.data.rework.byTrade[0].trade === 'Plumbing' && sum.data.rework.byTrade[0].sources.join() === 'HL-14,HL-19', `vp rework: the dollars come from HL-14 and HL-19, the service's own sources (${sum.ok ? sum.data.rework.byTrade.map((x) => x.sources.join(' ')).join('; ') : sum.error.message})`);
    await screenOk(page, errors, 'vp rework', { shift: true });

    // 3. The comeback chain: unit 1302 opens HL-19; its trail goes back to HL-14 with the money held.
    // The first tap loads the item panel's code on the dev server (unbundled), a first-screen cost; a second tap is the tap.
    await timed('vp-unit-open-cold', () => page.locator(tag1302).first().click(), visible(page, '.hl-drawer [data-testid="chain"]'));
    await page.getByTestId('drawer-close').click();
    await timed('vp-unit-open', () => page.locator(tag1302).first().click(), visible(page, '.hl-drawer [data-testid="chain"]'));
    await chk(page, await until(page, () => /HL-19/.test(document.querySelector('.hl-drawer')?.textContent ?? '')), 'vp rework: unit 1302 opens HL-19, the return visit its dollars sit on');
    // From a VP finding the item opens on its trail, thread first; Graph shows the chain.
    await page.locator('.hl-drawer [data-testid="more"]').waitFor();
    if (!(await until(page, () => !!document.querySelector('.hl-drawer [data-testid="trail-block"]'), null, 2000))) {
      if ((await page.locator('.hl-drawer [data-testid="more"]').getAttribute('open')) === null) await page.locator('.hl-drawer [data-testid="more"] > summary').click();
      await page.locator('.hl-drawer [data-testid="more-trail"] > summary').click();
    }
    // The drawer is narrow, so the graph reads as one card per visit (the wide panel draws nodes and edges).
    await timed('vp-trail-open', () => page.locator('.hl-drawer [data-testid="trail-view-graph"]').click(), () => until(page, () => /HL-14 proven/.test(document.querySelector('.hl-drawer [data-testid="trail-block"]')?.innerText ?? '')));
    const graph = (await text(page, '.hl-drawer [data-testid="trail-block"]')).replace(/\s+/g, ' ');
    await chk(page, /HL-14 proven/.test(graph) && /HL-19 being fixed/.test(graph) && /Came back from HL-14/.test(graph) && /failed: MS-WP-03 v1 step 8/.test(graph), `vp trail: HL-19 is a comeback of HL-14, failed at MS-WP-03 step 8 ("${graph.slice(0, 220)}")`);
    await chk(page, /\$4,200 held/.test(graph) && /Total held on this item: \$8,000/.test(graph), 'vp trail: the money held on each visit and on the whole chain ($8,000)');
    await page.locator('.hl-drawer [data-testid="trail-block"] button', { hasText: 'HL-14' }).first().click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="thread"] > li.picked[data-item="HL-14"]')), 'vp trail: tapping HL-14 shows its rows in the thread');

    // 4. Watch the repair of the chain: green at HL-14's sign-off, red when it came back as HL-19, amber at the end.
    await timed('vp-replay-open', () => page.locator('.hl-drawer [data-testid="trail-block"] [data-testid="replay-open"]').first().click(), () => until(page, () => !!document.querySelector('[data-testid="replay-room"] canvas, [data-testid="replay-list"]'), null, 15000));
    await until(page, () => /of HL-/.test(document.querySelector('#hl-replay-h')?.textContent ?? ''), null, 10000);
    const rp = await call(page, 'getItemReplay', { issueKey: 'HL-19' });
    const back = rp.ok ? rp.data.events.findIndex((e) => e.kind === 'came_back') : -1;
    await until(page, () => Number(document.querySelector('[data-testid="replay-slider"]')?.max) > 1);
    await page.locator('[data-testid="replay-slider"]').focus();
    await page.keyboard.press('Home');
    for (let k = 0; k < back; k++) await page.keyboard.press('ArrowRight');
    const cap = await text(page, '[data-testid="replay-caption"] .text');
    await chk(page, back > 0 && /Came back as HL-19/.test(cap) && (await page.getByTestId('replay').getAttribute('data-state')) === 'open', `vp replay: at event ${back} the repair came back as HL-19, red again ("${cap}")`);
    await page.keyboard.press('End');
    await chk(page, (await page.getByTestId('replay').getAttribute('data-state')) === 'fixing', 'vp replay: the chain ends with HL-19 being fixed');
    await screenOk(page, errors, 'vp replay');
    await page.keyboard.press('Escape');
    await page.getByTestId('drawer-close').click().catch(() => undefined);

    // 5. A finding the rules raised: Ask the agent writes the question (the preview's simulated reply).
    await go(page, '?mock&role=vp&tab=vp&list');
    await page.locator('[data-testid="vp-disc-comebacks_at_step"]').waitFor();
    await timed('vp-ask', () => page.getByTestId('vp-ask-comebacks_at_step').click(), visible(page, '[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-agent-reply"]'));
    await chk(page, /Why did MS-WP-03 step 8 come back on HL-19, HL-23 and HL-24/.test(await text(page, '[data-testid="vp-agent-reply"]')), 'vp ask: the agent is asked why step 8 keeps coming back, with the items named');

    // 6. Rovo's vp-brief: the lines Rovo answers from match the screen, each with its sources.
    const brief = await call(page, 'vpBrief', {});
    const lines = brief.ok ? brief.data.lines : [];
    const held = (await text(page, '[data-testid="vp-num-held"]')).replace(/\s+/g, ' ');
    const has = (re) => lines.some((l) => re.test(l.text));
    await chk(page, has(/^Came back: 5 of 8$/) && has(/^Proven first time: 3 of 8$/), `vp brief: Rovo's lines say 5 comebacks (63%) and 3 of 8 proven first time, as the headline (${lines.slice(0, 4).map((l) => l.text).join(' | ')})`);
    await chk(page, has(/^Held across all pay apps: \$21,360/) && /\$21,360/.test(held), `vp brief: the held money matches the strip ($21,360; "${held}")`);
    await chk(page, has(/^Out of line: MS-WP-03 step 8 came back 3 times in 90 days$/), 'vp brief: the comebacks rule is a line Rovo can cite');
    await chk(page, lines.length > 0 && lines.every((l) => l.sources.length > 0 && !/[–—·]/.test(l.text)), `vp brief: every line has its sources and no dash or middle dot (${lines.length} lines)`);

    // 7. The waiting rule: a decision left 2 days shows up; one left an hour does not.
    const cap2 = await call(page, 'phoneCapture', { unitId: 'A-12-1203', room: 'Kitchen', text: 'Cabinet door hangs crooked', dataUrl: dataUrl(CAPTURE) });
    const key = cap2.ok ? cap2.data.issueKey : 'none';
    const waits = async () => {
      await go(page, '?mock&role=vp&tab=vp&list');
      await page.getByTestId('vp-discrepancies').waitFor();
      return (await text(page, '[data-testid="vp-disc-waiting_review"]')).replace(/\s+/g, ' ');
    };
    await chk(page, !(await waits()).includes(`${key} `), `vp waiting: ${key}, an hour old, is not out of line yet`);
    await previewWait(page, 2 * DAY + HOUR);
    const after = await waits();
    await chk(page, after.includes(`${key} report waits on review by the site engineer`), `vp waiting: after 2 days the rule lists ${key} ("${after.slice(0, 160)}")`);
    await screenOk(page, errors, 'vp numbers');

    // 8. The Money lens: the VP reads the pay app on the building and has no Certify.
    await timed('vp-money-lens', () => page.getByTestId('dash-tab-bills').click(), visible(page, '[data-testid="money-tower"]'));
    const seen = await until(page, () => /\$10,160 is held of \$11,681\.60/.test(document.querySelector('[data-testid="money-headline"]')?.innerText ?? ''), null, 10000);
    await chk(page, seen, `vp money: the VP sees the pay app's held money on the tower ("${(await text(page, '[data-testid="money-headline"]')).replace(/\s+/g, ' ')}")`);
    const sheet = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    const offered = (await count(page, '[data-testid="money-certify"]')) === 1;
    await chk(page, sheet.ok && offered === sheet.data.canCertify, `vp money: the Certify button follows the server's canCertify (${sheet.ok && sheet.data.canCertify})`);
    await chk(page, !offered && sheet.ok && sheet.data.canCertify === false, 'vp money: the Money lens is read only for the VP, no Certify, though the preview person is a Jira admin');
    // No review and no charge either: the server refuses the VP each one, whatever a screen offered.
    const tries = [await call(page, 'certifyRunningBill', { woId: 'WO-113', billNo: 'RA-1' }), await call(page, 'reviewClaim', { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Extra area opened' }), await call(page, 'issueCharge', { issueKey: 'HL-21' })];
    await chk(page, tries.every((r) => !r.ok && r.error.code === 'FORBIDDEN_ROLE') && (await count(page, '[data-testid^="decide-"], [data-testid="ra-certify"], [data-testid="vp-write-report"]')) === 0, `vp money: certify, claim review and issue charge are refused to the VP (${tries.map((r) => (r.ok ? 'allowed' : r.error.code)).join(', ')})`);
    await screenOk(page, errors, 'vp money');
  } finally {
    await snap(page, 'vp-day-end');
    await context.close();
  }
}

/**
 * 9. The gadget on the VP's Jira dashboard (22 Dec, layered): layer 1 is the project (four tiles, then cost estimate
 * against actual by trade, where the cost is, days to fix against the target), a trade opens layer 2 (its
 * contractors), a contractor opens layer 3 (its work orders, Open on the tower). Read only, no 3D code. HL_ONLY=gadget.
 */
async function gadget() {
  const g = await openPage(browser, '?mock&reset&role=vp&view=gadget', '[data-testid="vp-pf-HL"]', { name: 'vp-gadget' });
  const look = (page) => page.evaluate(() => {
    const ids = (sel, pre) => [...document.querySelectorAll(sel)].map((b) => `${b.tagName === 'BUTTON' ? '' : '!'}${b.dataset.testid.replace(pre, '')}`);
    const pie = document.querySelector('[data-testid="vp-gd-pie"] svg');
    return {
      layer: document.querySelector('[data-testid="vp-pf-HL"]')?.dataset.layer,
      crumbs: document.querySelector('[data-testid="vp-gd-crumbs"]')?.innerText.replace(/\s+/g, ' ').trim(),
      cost: ids('[data-testid^="vp-gd-cost-"]', 'vp-gd-cost-'), time: ids('[data-testid^="vp-gd-time-"]', 'vp-gd-time-'),
      costText: [...document.querySelectorAll('[data-testid^="vp-gd-cost-"] svg text')].map((x) => x.textContent.trim()).join(' | '),
      timeText: [...document.querySelectorAll('[data-testid^="vp-gd-time-"] svg text')].map((x) => x.textContent.trim()).join(' | '), late: [...document.querySelectorAll('[data-testid^="vp-gd-time-"]')].filter((r) => r.querySelector('rect.late')).map((r) => r.dataset.testid.replace('vp-gd-time-', '')).join(','),
      pieRole: pie?.getAttribute('role'), pieLabel: pie?.getAttribute('aria-label'),
      slices: [...document.querySelectorAll('[data-testid^="vp-gd-slice-"]')].map((c) => `${c.dataset.testid.replace('vp-gd-slice-', '')} ${getComputedStyle(c).fill === 'none' ? 'ring' : 'filled'}`),
      labels: [...document.querySelectorAll('[data-testid^="vp-gd-label-"]')].map((l) => l.innerText.replace(/\s+/g, ' ').trim()),
      none: document.querySelector('[data-testid="vp-gd-nocost"]')?.innerText.trim(),
      imgs: [...document.querySelectorAll('[data-testid="vp-gadget"] [role="img"]')].map((x) => x.getAttribute('aria-label') ?? ''),
      tiles: [...document.querySelectorAll('[data-testid="vp-gd-tiles"] > div')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()),
      words: document.querySelector('[data-testid="vp-gadget"]').innerText,
    };
  });
  try {
    const sum = await call(g.page, 'getVpSummary', {});
    const p = sum.ok ? sum.data.portfolio[0] : null;
    await chk(g.page, !!p && p.estimate.total === 13277480 && p.estimate.allowance === 663874 && p.estimate.used === 8000, `vp gadget: estimate $13,277,480, allowance $663,874, rework $8,000 (${p ? JSON.stringify(p.estimate) : sum.error?.message})`);
    const plumb = p && p.trades[0];
    await chk(g.page, !!plumb && plumb.trade === 'Plumbing' && plumb.actual === 8000 && plumb.held === 21360 && plumb.allowance === 78589 && plumb.contractors[0].wos.map((w) => `${w.woId} ${w.actual} ${w.held}`).join(',') === 'WO-113 8000 21360,WO-114 0 0', `vp gadget: Plumbing first, $8,000 rework and $21,360 held, all on WO-113 (${JSON.stringify(plumb && { a: plumb.actual, h: plumb.held, wos: plumb.contractors[0].wos })})`);
    // Layer 1.
    let l = await look(g.page);
    await chk(g.page, l.layer === '1' && l.crumbs === 'Skyline' && l.tiles.join(' | ') === '$8K of $663.9K defect allowance used (1.2%), 5% of the $13.3M estimate | $29.4K at stake: rework and money held | 19 punch items left | 5 came back after a fix', `vp gadget L1: the four tiles (${l.tiles.join(' | ')})`);
    await chk(g.page, l.cost.join(',') === 'Plumbing' && l.none === 'No cost yet: Structure, Finishes, Electrical, HVAC' && l.time.join(',') === 'Plumbing,Structure,Finishes,Electrical,HVAC' && l.costText === '$78.6K | $29.4K', `vp gadget L1: a cost row only for a trade with cost, the rest in one line; a time row per trade (${l.cost}; ${l.none}; ${l.time}; ${l.costText})`);
    await chk(g.page, l.pieRole === 'img' && l.pieLabel === 'Actual cost by trade, $29.4K in all. Plumbing $29.4K, 100%.' && l.slices.join(',') === 'Plumbing ring' && l.labels.join('|') === 'Plumbing $29.4K 100%', `vp gadget L1: the donut, its label and its parts with their share (${l.pieLabel}; ${l.slices}; ${l.labels})`);
    await chk(g.page, /^7\.5 d \| \d+(\.\d)? d \| no planned days \| /.test(l.timeText) && l.late === 'Electrical' && !/target/i.test(l.words), `vp gadget L1: days estimated from the procedure against actual, Electrical late, no service target (${l.timeText}; late ${l.late})`);
    // Who is in charge: open items per site engineer, by the floors each covers; they add up to the items left.
    const eng = await g.page.evaluate(() => [...document.querySelectorAll('[data-testid^="vp-gd-eng-"]')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
    await chk(g.page, eng.join(' | ') === 'Aaron Price 11 items | Paula Nash 8 items' && /^Open punch items by site engineer\. Aaron Price: 11 items\. Paula Nash: 8 items\.$/.test(l.imgs.find((x) => x.startsWith('Open punch items')) ?? ''), `vp gadget L1: open punch items by site engineer, most first (${eng.join(' | ')})`);
    await chk(g.page, l.imgs.filter((x) => /^(Cost by trade|Actual cost by trade|Days to fix by trade)/.test(x)).length === 3, `vp gadget L1: each chart has its numbers for a screen reader (${l.imgs.length})`);
    await chk(g.page, !/[–—·!]|\b(demo|sample|fictional|real|snag|witness|India)\b/i.test(l.words), 'vp gadget: no dashes, middle dots, exclamation marks or banned words');
    await chk(g.page, /\$21\.4K held/.test(await text(g.page, '[data-testid="vp-pf-saved"]')) && /\d+ found by rules/.test(await text(g.page, '[data-testid="vp-pf-rules"]')), 'vp gadget L1: saved line and the rules link');
    await chk(g.page, (await count(g.page, '[data-testid="money-certify"], [data-testid="ra-certify"], [data-testid^="decide-"]')) === 0, 'vp gadget: read only, no Certify and no decision');
    const three = await g.page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/three\/|three\.module|Tower3D|Dollhouse/.test(n)));
    await chk(g.page, three.length === 0, `vp gadget: no 3D code loaded (${three.slice(0, 2).join(', ')})`);
    await snap(g.page, 'J-gadget');
    // Layer 2: a trade's slice label opens its contractors.
    await timed('vp-gadget-trade', () => g.page.getByTestId('vp-gd-label-Plumbing').click(), visible(g.page, '[data-testid="vp-pf-HL"][data-layer="2"]'));
    l = await look(g.page);
    await chk(g.page, l.crumbs === 'Skyline / Plumbing' && l.cost.join(',') === 'AquaSeal Contractors' && l.costText === '$78.6K | $29.4K' && (await count(g.page, '[data-testid="vp-pf-saved"], [data-testid="vp-gd-tiles"]')) === 0, `vp gadget L2: Plumbing by contractor, no tiles or saved line (${l.crumbs}; ${l.cost}; ${l.costText})`);
    // Layer 3: a contractor's bar opens its work orders and the link to the tower.
    await g.page.getByTestId('vp-gd-time-AquaSeal Contractors').click();
    await g.page.locator('[data-testid="vp-pf-HL"][data-layer="3"]').waitFor();
    l = await look(g.page);
    await chk(g.page, l.crumbs === 'Skyline / Plumbing / AquaSeal Contractors' && l.cost.join(',') === '!WO-113' && l.costText === '$38.3K | $29.4K' && l.none === 'No cost yet: WO-114, floors 1 to 10', `vp gadget L3: AquaSeal by work order (${l.crumbs}; ${l.cost}; ${l.costText}; ${l.none})`);
    // Back up the breadcrumb, then down again by keyboard.
    await g.page.getByTestId('vp-gd-crumb-1').click();
    await chk(g.page, (await look(g.page)).layer === '2', 'vp gadget: the breadcrumb goes back to the trade');
    await g.page.getByTestId('vp-gd-crumb-0').click();
    await chk(g.page, (await look(g.page)).layer === '1', 'vp gadget: and back to the project');
    await g.page.getByTestId('vp-gd-cost-Plumbing').focus();
    await g.page.keyboard.press('Enter');
    await chk(g.page, (await look(g.page)).layer === '2', 'vp gadget: Enter on a cost bar opens the trade');
    await g.page.getByTestId('vp-gd-cost-AquaSeal Contractors').click();
    await g.page.getByTestId('vp-gd-open-tower').click();
    await chk(g.page, await until(g.page, () => /tab=contractors&pick=AquaSeal/.test(location.search)), 'vp gadget L3: Open on the tower opens the Contractors lens with AquaSeal picked');
    await go(g.page, '?mock&role=vp&view=gadget');
    await g.page.getByTestId('vp-pf-rules').click();
    await chk(g.page, await until(g.page, () => /tab=vp/.test(location.search)), 'vp gadget: the rules link opens the Rework lens');
  } finally {
    await g.context.close();
  }
}

/** 390 px: the Rework lens and the gadget on a phone. */
async function phone() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=vp&tab=vp', '[data-testid="vp-headline"]', { width: 390, height: 844, name: 'vp-390' });
  try {
    await chk(page, (await text(page, '[data-testid="vp-headline"]')).replace(/\s+/g, ' ').trim() === HEADLINE, 'vp 390: the headline reads the same on a phone');
    const top = await page.evaluate(() => document.querySelector('[data-testid="vp-headline"]').getBoundingClientRect().top);
    await chk(page, top < 844, `vp 390: the headline is on the first screen (top ${Math.round(top)})`);
    await page.locator('[data-testid="vp-tower"]').waitFor({ timeout: 15000 });
    await screenOk(page, errors, 'vp 390 rework', { shift: true });
    await go(page, '?mock&role=vp&view=gadget');
    await page.locator('[data-testid="vp-pf-HL"]').waitFor();
    await screenOk(page, errors, 'vp 390 gadget', { shift: true });
  } finally {
    await snap(page, 'vp-phone-end');
    await context.close();
  }
}

export default async function () {
  await runGroups({ day, gadget, phone });
}
