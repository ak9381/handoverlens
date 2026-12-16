// Bills is the tower with the money on it (static/building/src/MoneyTower.tsx): each unit carries its pay app dollars,
// green proven, hatched amber held until proof, hatched red held because it came back; the four reasons that explain
// the withheld total sit together with their dollars; one decision, Certify $694; a tap on a held piece shows what is
// missing; the line table is one tap away under Lines.
// Journeys: lands on the tower (not the table), four reasons with dollars that sum to the withheld total, Certify in
// view at 1440 and 390, a held piece shows the missing proof and opens its item, the tower's unit opens its piece,
// Lines shows the table and its CSV, certify by the billing role. Edges: reduced motion and Grid view, 390 px bottom
// sheet, no sideways scroll, no layout shift, QA cannot certify, Pay app #2, a double click certifies once.
// Run: k6 run e2e/k6/money.js (HL_ONLY=<name> runs one). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { BASE, REST_OPEN, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, shiftSoFar, sideways } from './lib.js';

const ACTIONS = ['money-ask', 'money-piece', 'money-open-item', 'money-lines', 'money-tower-back', 'money-certify', 'money-payapp', 'money-unit'];
export const options = { scenarios: { money: browserScenario({ maxDuration: '8m' }) }, thresholds: thresholds(ACTIONS) };

const BILLS = '?mock&reset&role=approver&tab=bills';
const CERTIFY = '[data-testid="money-certify"]';
const TOWER = '[data-testid="money-tower"]';
/** Opens Bills as the approver and waits for the pay app's decision to be on screen. */
async function openBills(opts = {}) {
  const o = await openPage(browser, BILLS, TOWER, { name: 'bills', ...opts });
  await o.page.locator(CERTIFY).waitFor({ timeout: 20000 });
  return o;
}
const usd = (s) => Number(String(s).replace(/[^0-9.]/g, ''));
/** The element is wholly inside the window: reachable with no scroll. */
/** still: and the page has not been scrolled to get it there. */
const inView = (page, sel, still = true) => page.evaluate(([s, still]) => {
  const e = document.querySelector(s);
  if (!e) return false;
  const b = e.getBoundingClientRect();
  return b.width > 0 && b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth && (still ? scrollY === 0 : true);
}, [sel, still]);
const reasons = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="money-reasons"] button')].map((b) => [b.querySelector('span').innerText.trim(), b.querySelector('b').innerText.trim()]));

/** 1. The approver's Bills tab is the tower with money on it: no table, the headline, the four reasons, the units. */
async function lands() {
  const { context, page, errors } = await openBills();
  try {
    ok((await count(page, '[data-testid="money-tower"]')) === 1 && (await count(page, '[data-testid="bill-check"], [data-testid="ra-lines"], [data-testid="ra-totals"]')) === 0, 'lands: Bills opens on the tower with money on it, not the line table');
    const head = (await text(page, '[data-testid="money-headline"]')).replace(/\s+/g, ' ');
    ok(/Pay app #1 bills \$2,754\. \$694 is proven and \$2,060 is held at 2 units/.test(head), `lands: the headline says billed, proven and held (${head})`);
    const rs = await reasons(page);
    const want = [['Workers not seen', '$640'], ['Over allowance', '$320'], ['Came back', '$450'], ['Proof missing', '$650']];
    ok(JSON.stringify(rs) === JSON.stringify(want), `lands: the four reasons sit together, each with its dollars (${JSON.stringify(rs)})`);
    ok(rs.reduce((n, r) => n + usd(r[1]), 0) === 2060, 'lands: the four reasons sum to the $2,060 withheld');
    const view = await page.getByTestId('money-board').getAttribute('data-view');
    // The tower itself: 3D with a dollar tag per unit, or (slow software WebGL) the grid with the same units.
    const onTower = await until(page, () => ['1401', '1302'].every((f) => document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`)), null, 15000);
    const tags = await page.evaluate(() => ['1401', '1302'].map((f) => document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`)?.innerText.replace(/\s+/g, ' ').trim()));
    ok(onTower && /1401 \$1,654/.test(tags[0]) && /1302 \$1,100/.test(tags[1]), `lands: units 1401 and 1302 carry their number and dollars on the tower (${view}: ${tags.join(' | ')})`);
    const units = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="money-unit-"]')].map((u) => [u.querySelector('h3').innerText.replace(/\s+/g, ' '), [...u.querySelectorAll('.hl-money-seg')].map((s) => `${s.className.replace('hl-money-seg ', '')} ${s.querySelector('b').innerText} ${s.querySelector('span').innerText}`)]));
    ok(JSON.stringify(units.map((u) => u[1])) === JSON.stringify([['back $450 Came back', 'held $650 Proof missing'], ['proven $694 Proven', 'held $640 Workers not seen', 'held $320 Over allowance']]), `lands: each unit's bar is green proven, amber held, red came back (${JSON.stringify(units)})`);
    ok(/Unit 1302/.test(units[0][0]) && /Unit 1401/.test(units[1][0]), 'lands: unit numbers are on the bars');
    const hatch = await page.evaluate(() => ['money-piece-1401-proven', 'money-piece-1401-not_seen', 'money-piece-1302-came_back'].map((id) => getComputedStyle(document.querySelector(`[data-testid="${id}"] > i`)).backgroundImage.includes('repeating-linear-gradient')));
    ok(JSON.stringify(hatch) === '[false,true,true]', `lands: proven is solid, held and came back are hatched (${hatch})`);
    ok((await text(page, CERTIFY)).trim() === 'Certify $694' && (await inView(page, CERTIFY)), 'lands: Certify $694 is in view at 1440 with no scroll');
    ok((await count(page, '.hl-money .hl-btn.primary')) === 1, 'lands: one primary button on the screen');
    ok((await count(page, 'table.hl-flats')) === 0, 'lands: no unit list beside the money tower');
    const side = await sideways(page);
    ok(side.scroll <= 0, `lands: no sideways scroll at 1440 (${JSON.stringify(side)})`);
    await page.waitForTimeout(1200);
    const shift = await shiftSoFar(page);
    ok(shift.total < 0.02, `lands: the page does not move while it loads (layout shift ${shift.total.toFixed(4)}${shift.big ? `: ${shift.big}` : ''})`);
    const copy = await text(page, '[data-testid="money-tower"]');
    ok(!/[·—–→]|\breal\b/i.test(copy), 'lands: no middle dots, long dashes, arrows or the word real in the copy');
    const e = await errors();
    ok(e.length === 0, `lands: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. A tap on a held piece shows what is missing, with a photo or a dashed empty slot, and opens the item. */
async function heldPiece() {
  const { context, page, errors } = await openBills();
  try {
    await timed('money-piece', () => page.getByTestId('money-piece-1302-proof_missing').click(), visible(page, '[data-testid="money-detail"]'));
    const d = (await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ');
    ok(/\$650 Proof missing, unit 1302/.test(d) && /HL-19 step 6 has no proof yet/.test(d), `piece: proof missing names the item and the step that owes the proof (${d})`);
    ok((await text(page, '[data-testid="money-slot"]')).replace(/\s+/g, ' ').trim() === 'Step 6 photo' && (await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="money-slot"]')).borderTopStyle)) === 'dashed', 'piece: the missing proof is a dashed empty slot named Step 6 photo');
    ok(await inView(page, CERTIFY), 'piece: Certify stays in view with the piece open');
    await page.getByTestId('money-piece-1302-came_back').click();
    const back = (await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ');
    ok(/\$450 Came back, unit 1302/.test(back) && /HL-14 came back as HL-19\. It is held until HL-19 is proven\./.test(back) && (await text(page, '[data-testid="money-open"]')).trim() === 'Open HL-19', `piece: came back names the item that holds it (${back})`);
    await page.getByTestId('money-piece-1401-not_seen').click();
    const crew = (await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ');
    ok(/\$640 Workers not seen, unit 1401/.test(crew) && /2 workers claimed on \w+ \d+ were not counted on site\. 2 workers not seen on site on \w+ \d+; the contractor's evidence is waiting on QA's review\./.test(crew), `piece: workers not seen says the crew evidence waits on QA (${crew})`);
    ok((await count(page, '[data-testid="money-trail"]')) === 1 && (await count(page, '[data-testid="money-review"]')) === 0, 'piece: the billing role reads the crew evidence trail and cannot review it');
    await page.getByTestId('money-trail').click();
    ok(await until(page, () => document.querySelectorAll('[data-testid="money-detail"] [data-testid="labor-trail-photo"]').length > 0), 'piece: the trail opens the crew photos the contractor sent');
    await page.getByTestId('money-piece-1401-proven').click();
    ok(await until(page, () => !!document.querySelector('[data-testid="money-detail"] [data-testid="row-thumb"] img')), 'piece: proven money shows the photo that proves it');
    // A reason opens its first piece too, and the unit on the tower opens that unit's held piece.
    await page.getByTestId('money-reason-over_allowance').click();
    ok(/\$320 Over allowance, unit 1401/.test((await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ')), 'piece: a reason opens the piece it explains');
    await page.getByTestId('money-detail-close').click();
    ok((await count(page, '[data-testid="money-detail"]')) === 0, 'piece: Close puts the piece away');
    // The tower is still settling back from the fly, so the tap goes straight to the unit's tag (a person does not wait for it to stop).
    await timed('money-unit', () => page.evaluate(() => document.querySelector('[data-testid="money-tag-1302"], [data-testid="money-cell-1302"]').click()), visible(page, '[data-testid="money-detail"]'));
    ok(/Came back, unit 1302/.test((await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ')), 'piece: a tap on unit 1302 on the tower opens its first held piece');
    await page.getByTestId('money-piece-1302-proof_missing').click();
    await timed('money-open-item', () => page.getByTestId('money-open').click(), visible(page, '.hl-drawer [data-testid="chain"], .hl-drawer .hl-drawer-body > *'));
    ok(await until(page, () => /HL-19/.test(document.querySelector('.hl-drawer')?.textContent || '')), 'piece: Open HL-19 opens the punch item that owes the proof');
    const side = await sideways(page);
    ok(side.scroll <= 0, `piece: no sideways scroll with the item open (${JSON.stringify(side)})`);
    const e = await errors();
    ok(e.length === 0, `piece: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 3. Lines is the old table, one tap away, with its CSV; Tower comes back; ?lines links straight to it. */
async function lines() {
  const { context, page, errors } = await openBills();
  try {
    ok((await text(page, '[data-testid="bills-lines"]')).trim() === 'Lines' && (await page.getByTestId('bills-lines').getAttribute('aria-pressed')) === 'false', 'lines: a Lines switch sits by the pay apps');
    await timed('money-lines', () => page.getByTestId('bills-lines').click(), visible(page, '[data-testid="ra-lines"]'));
    ok((await count(page, '[data-testid="bill-check"]')) === 1 && (await count(page, '[data-testid="money-tower"]')) === 0 && (await count(page, '[data-testid^="ra-line-"]')) >= 3, 'lines: one tap shows the line table for auditors');
    ok((await count(page, '[data-testid="ra-csv"]')) === 1 && (await count(page, '[data-testid="ra-certify"]')) === 1, 'lines: the table keeps its CSV download and its own Certify');
    await timed('money-tower-back', () => page.getByTestId('bills-lines').click(), visible(page, CERTIFY));
    ok((await count(page, '[data-testid="bill-check"]')) === 0, 'lines: the same switch goes back to the tower');
    await page.goto(`${BASE}?mock&role=approver&tab=bills&lines`, { waitUntil: 'load' });
    ok(await page.getByTestId('ra-lines').waitFor({ timeout: 10000 }).then(() => true, () => false), 'lines: a link with lines opens the table directly');
    const e = await errors();
    ok(e.length === 0, `lines: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 4. 390 px: the tower strip, the reasons, and a bottom sheet with the one decision; a piece opens in the sheet. */
async function phone() {
  const { context, page, errors } = await openBills({ width: 390, height: 844, name: 'bills-390' });
  try {
    ok((await text(page, CERTIFY)).trim() === 'Certify $694' && (await inView(page, CERTIFY)), 'phone: Certify $694 is in view at 390 with no scroll');
    const sheet = await page.evaluate(() => {
      const f = document.querySelector('[data-testid="money-foot"]').getBoundingClientRect();
      const b = document.querySelector('[data-testid="money-board"]').getBoundingClientRect();
      return { fixed: getComputedStyle(document.querySelector('[data-testid="money-foot"]')).position, bottom: Math.round(innerHeight - f.bottom), board: Math.round(b.height), boardTop: Math.round(b.top), footTop: Math.round(f.top) };
    });
    ok(sheet.fixed === 'fixed' && sheet.bottom === 0, `phone: the decision sits in a bottom sheet (${JSON.stringify(sheet)})`);
    ok(sheet.board > 0 && sheet.board <= 280 && sheet.boardTop < sheet.footTop, `phone: the tower is a strip above the sheet (${JSON.stringify(sheet)})`);
    ok((await reasons(page)).length === 4, 'phone: the four reasons with dollars are on the page');
    const side = await sideways(page);
    ok(side.scroll <= 0, `phone: no sideways scroll at 390 (${JSON.stringify(side)})`);
    await page.waitForTimeout(1200);
    const shift = await shiftSoFar(page);
    ok(shift.total < 0.02, `phone: the page does not move while it loads (layout shift ${shift.total.toFixed(4)}${shift.big ? `: ${shift.big}` : ''})`);
    await page.getByTestId('money-piece-1302-proof_missing').click();
    await page.getByTestId('money-detail').waitFor();
    const inSheet = await page.evaluate(() => !!document.querySelector('[data-testid="money-foot"] [data-testid="money-detail"] [data-testid="money-slot"]'));
    ok(inSheet && (await inView(page, '[data-testid="money-slot"]', false)) && (await inView(page, CERTIFY, false)), 'phone: the tapped piece opens in the bottom sheet with its empty proof slot');
    const taps = await page.evaluate(() => [...document.querySelectorAll('.hl-money-seg, [data-testid="money-certify"], [data-testid="money-open"], [data-testid="bills-lines"]')].map((b) => Math.round(b.getBoundingClientRect().height)));
    ok(taps.every((h) => h >= 44), `phone: every control is at least 44 px tall (${taps})`);
    const e = await errors();
    ok(e.length === 0, `phone: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 5. Reduced motion gets the grid with the same colors and dollars; Grid view is one tap for everyone else. */
async function fallbacks() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(REST_OPEN);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.goto(BASE + BILLS, { waitUntil: 'load' });
    await page.locator(CERTIFY).waitFor();
    ok((await page.getByTestId('money-board').getAttribute('data-view')) === 'grid' && (await count(page, '[data-testid="money-board"] canvas')) === 0, 'fallback: reduced motion draws the grid, no 3D canvas');
    const cells = await page.evaluate(() => ['1401', '1302'].map((f) => { const c = document.querySelector(`[data-testid="money-cell-${f}"]`); return [c.innerText.replace(/\s+/g, ' ').trim(), [...c.querySelectorAll('.hl-mgrid-band i')].map((i) => i.className).join(',')]; }));
    ok(JSON.stringify(cells) === JSON.stringify([['1401 $1,654', 'proven,held,held'], ['1302 $1,100', 'back,held']]), `fallback: the grid's units carry their number, dollars and colors (${JSON.stringify(cells)})`);
    ok((await count(page, '.hl-mgrid-cell')) === 80 && /2004/.test(await text(page, '[data-testid="money-grid"]')), 'fallback: every unit of the tower is on the grid with its number');
    ok((await count(page, '[data-testid="money-grid-toggle"]')) === 0, 'fallback: no 3D switch under reduced motion');
    await page.getByTestId('money-cell-1401').click();
    ok(/Workers not seen, unit 1401/.test((await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ')), 'fallback: a tap on a grid unit opens its held piece');
    ok(await inView(page, CERTIFY), 'fallback: Certify is in view on the grid');
  } finally {
    await context.close();
  }
  const b = await openBills();
  try {
    // Software WebGL may already have fallen back to the grid: the switch is offered either way.
    const sw = b.page.getByTestId('money-grid-toggle');
    await sw.waitFor();
    if ((await b.page.getByTestId('money-board').getAttribute('data-view')) === '3d') await sw.click();
    ok(await until(b.page, () => document.querySelector('[data-testid="money-board"]').dataset.view === 'grid' && !!document.querySelector('[data-testid="money-cell-1302"]')), 'fallback: Grid view swaps the 3D tower for the grid');
    ok((await text(b.page, '[data-testid="money-grid-toggle"]')).trim() === '3D view', 'fallback: the switch then offers 3D view');
  } finally {
    await b.context.close();
  }
}

/** 6. The billing role certifies with the same server call; QA sees the money and no Certify; Pay app #2 switches. */
async function certify() {
  const { context, page, errors } = await openBills();
  try {
    await timed('money-payapp', () => page.getByTestId('money-RA-2').click(), () => until(page, () => /Pay app #2 bills \$2,700/.test(document.querySelector('[data-testid="money-headline"]').innerText)));
    const two = await reasons(page);
    ok(two.reduce((n, r) => n + usd(r[1]), 0) === 2280 && (await text(page, CERTIFY)).trim() === 'Certify $420', `certify: Pay app #2 shows its own reasons ($2,280 held) and Certify $420 (${JSON.stringify(two)})`);
    await page.getByTestId('money-RA-1').click();
    await until(page, () => /Pay app #1/.test(document.querySelector('[data-testid="money-headline"]').innerText));
    // A double click certifies once.
    await timed('money-certify', () => page.locator(CERTIFY).dblclick(), visible(page, '[data-testid="money-page"]'));
    const status = (await text(page, '[data-testid="money-status"]')).replace(/\s+/g, ' ');
    ok(/Certified by Megan Shaw \(approver\) on /.test(status) && (await count(page, CERTIFY)) === 0, `certify: the sheet is certified once, by the billing role, and Certify is gone (${status})`);
    ok(/Pay app #1 certified and written to Confluence\./.test(await text(page, '[data-testid="money-msg"]')), 'certify: it says the pay app was certified and written to Confluence');
    const sheet = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    ok(sheet.ok && sheet.data.status === 'certified' && sheet.data.sheet.totals.certified === 694 && sheet.data.sheet.totals.hold === 2060 && sheet.data.sheet.overrides === 0, 'certify: the server froze $694 certified and $2,060 held, with no override');
    const by = sheet.data.money.byReason;
    ok([by.proven, by.not_seen, by.over_allowance, by.came_back, by.proof_missing, by.other].join() === '694,640,320,450,650,0', `certify: the money map still sums by reason (${JSON.stringify(by)})`);
    const again = await call(page, 'certifyRunningBill', { woId: 'WO-113', billNo: 'RA-1' });
    ok(!again.ok, 'certify: a certified pay app cannot be certified again');
    const e = await errors();
    ok(e.length === 0, `certify: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
  const q = await openPage(browser, '?mock&reset&role=qa&tab=bills', '[data-testid="money-status"]', { name: 'bills' });
  try {
    // Who may certify is the server's answer (the billing role or a Jira admin; the preview's person is an admin): the button only follows it.
    const sheet = await call(q.page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    ok(sheet.ok && ((await count(q.page, CERTIFY)) === 1) === sheet.data.canCertify, `certify: the Certify button follows the server's canCertify (${sheet.ok && sheet.data.canCertify})`);
    ok(/\$2,060 is held at 2 units/.test(await text(q.page, '[data-testid="money-headline"]')), 'certify: QA sees the same money on the tower');
    await q.page.getByTestId('money-piece-1401-not_seen').click();
    ok((await text(q.page, '[data-testid="money-review"]')).trim() === 'Review crew evidence', 'certify: QA is offered the crew evidence review from the held piece');
    await q.page.getByTestId('money-review').click();
    ok(await q.page.locator('[data-testid="dash-tab-site"][aria-selected="true"]').waitFor({ timeout: 5000 }).then(() => true, () => false), 'certify: it opens the Site tab, where QA reviews crew evidence');
  } finally {
    await q.context.close();
  }
}

/**
 * 7. Held money ends in an action (competitor review 16 Dec; Procore Pay has no link from a pay app to the missing
 * proof): the held piece asks AquaSeal for the step 6 photo, once a day, on the item's thread; no money moves.
 */
async function askProof() {
  const { context, page, errors } = await openBills();
  try {
    await page.getByTestId('money-piece-1302-proof_missing').click();
    await page.getByTestId('money-ask').waitFor();
    // Compete review B 17 Dec (one demo clock): the seed's ask, five working days back, is late and red after a reset.
    const late = (await text(page, '[data-testid="money-asked"]')).trim();
    ok(/^[A-Z][a-z]+ [A-Z][a-z]+ \(approver\) asked AquaSeal [A-Z][a-z]{2} \d{1,2}\. Late: was due [A-Z][a-z]{2} \d{1,2}\.$/.test(late) && (await count(page, '[data-testid="money-asked"].late')) === 1, `ask: the seeded ask is past its due day and shows late (${late})`);
    const lateColor = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="money-asked"]')).color);
    ok(/^rgb\((1[2-9]\d|2\d\d), \d{1,2}, \d{1,2}\)$/.test(lateColor), `ask: late reads red (${lateColor})`);
    ok((await text(page, '[data-testid="money-ask"]')).trim() === 'Ask again', 'ask: the held piece offers to ask again');
    // A double tap sends one ask.
    await timed('money-ask', () => page.evaluate(() => { const b = document.querySelector('[data-testid="money-ask"]'); b.click(); b.click(); }), () => until(page, () => / Due /.test(document.querySelector('[data-testid="money-asked"]')?.textContent || '')));
    const asked = (await text(page, '[data-testid="money-asked"]')).trim();
    ok(/^[A-Z][a-z]+ [A-Z][a-z]+ \(\w+\) asked AquaSeal [A-Z][a-z]{2} \d{1,2}\. Due [A-Z][a-z]{2} \d{1,2}\.$/.test(asked) && (await count(page, '[data-testid="money-asked"].late')) === 0, `ask: the piece says who asked, when, and the due day by the rule (${asked})`);
    ok(/Asked AquaSeal Contractors for the step 6 photo\. No money moved\./.test(await text(page, '[data-testid="money-msg"]')), 'ask: the answer says who was asked and that no money moved');
    ok(/\$694 is proven and \$2,060 is held/.test(await text(page, '[data-testid="money-headline"]')) && (await text(page, CERTIFY)).trim() === 'Certify $694', 'ask: the amounts do not move');
    const thread = await call(page, 'getItemThread', { issueKey: 'HL-19' });
    const rows = thread.ok ? JSON.stringify(thread.data).match(/Asked AquaSeal Contractors for the step 6 photo/g) ?? [] : [];
    ok(rows.length === 2, `ask: the item's thread records the seeded ask and this one (${rows.length})`);
    // The same day again: nothing is sent twice.
    await page.getByTestId('money-ask').click();
    ok(await until(page, () => /already asked today/.test(document.querySelector('[data-testid="money-msg"]')?.textContent || '')), 'ask: asking again the same day sends nothing');
    // Only the missing photo is asked for: a crew evidence hold keeps its own review path.
    await page.getByTestId('money-piece-1401-not_seen').click();
    ok((await count(page, '[data-testid="money-ask"]')) === 0, 'ask: a workers-not-seen hold has no photo ask');
    const crew = await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-19' }).then(() => call(page, 'askForProof', { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 }));
    ok(!crew.ok, 'ask: a contractor cannot send the ask');
    const e = await errors();
    ok(e.length === 0, `ask: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
  // QA asks from the same piece.
  const q = await openPage(browser, '?mock&reset&role=qa&tab=bills', TOWER, { name: 'bills' });
  try {
    await q.page.getByTestId('money-piece-1302-proof_missing').waitFor({ timeout: 20000 });
    await q.page.getByTestId('money-piece-1302-proof_missing').click();
    await q.page.getByTestId('money-ask').click();
    ok(await q.page.getByTestId('money-asked').waitFor({ timeout: 10000 }).then(() => true, () => false), 'ask: QA can ask for the photo too');
  } finally {
    await q.context.close();
  }
}

const ALL = { lands, heldPiece, lines, phone, fallbacks, certify, askProof };
export default async function () {
  for (const [name, fn] of Object.entries(ALL)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name}: ran to the end (${String(e && e.message ? e.message : e).slice(0, 300)})`);
    }
  }
}
