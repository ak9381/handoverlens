// The Money lens on the sheet (static/building/src/MoneyTower.tsx, docs/DESIGN_SPEC.md 5): the building carries the
// pay app's dollars (units in their money colors with dollar tags), the title block says what is held of what was
// billed, one bar splits it by reason, and the one decision is Certify $1,521.60. A tap on a unit or a segment puts that
// held piece in the title block: the photo or the empty proof slot, one sentence, who was asked, one action. Every line
// of the pay app, its CSV and retainage by floor are in the drawer behind "Pay app lines".
// Journeys: lands on the lens (not the table), the bar's reasons sum to the withheld total, Certify in view at 1440 and
// 390, a unit tap shows the empty slot and opens its item, the lines drawer with CSV and its own Certify, certify by the
// billing role. Edges: reduced motion grid, 390 px pinned bar, no sideways scroll, no layout shift, QA cannot certify,
// Pay app 2, a double click certifies once, Escape and focus.
// Run: k6 run e2e/k6/money.js (HL_ONLY=<name> runs one). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { BASE, REST_OPEN, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, shiftSoFar, sideways } from './lib.js';

const ACTIONS = ['money-retain-release', 'money-ask', 'money-piece', 'money-open-item', 'money-lines', 'money-lines-close', 'money-certify', 'money-payapp', 'money-unit'];
export const options = { scenarios: { money: browserScenario({ maxDuration: '8m' }) }, thresholds: thresholds(ACTIONS) };

const BILLS = '?mock&reset&role=approver&tab=bills';
const CERTIFY = '[data-testid="money-certify"]';
const TOWER = '[data-testid="money-tower"]';
const DETAIL = '[data-testid="money-detail"]';
/** Opens the Money lens as the approver and waits for the pay app's decision to be on screen. */
async function openBills(opts = {}) {
  const o = await openPage(browser, BILLS, TOWER, { name: 'bills', ...opts });
  await o.page.locator(CERTIFY).waitFor({ timeout: 20000 });
  return o;
}
const usd = (s) => Number(String(s).replace(/[^0-9.]/g, ''));
/** The element is wholly inside the window; still: and the page has not been scrolled to get it there. */
const inView = (page, sel, still = true) => page.evaluate(([s, still]) => {
  const e = document.querySelector(s);
  if (!e) return false;
  const b = e.getBoundingClientRect();
  return b.width > 0 && b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth && (still ? scrollY === 0 : true);
}, [sel, still]);
/** The bar's segments: [reason, dollars] in order. */
const reasons = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="money-reasons"] [data-reason]')].map((b) => [b.dataset.reason, Number(b.dataset.amount)]));
/** A tap on a unit as a person does it: its dollar tag on the 3D tower, or its cell on the grid. */
const tapUnit = (page, flat) => page.evaluate((f) => document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`).click(), flat);
const onTower = (page, flat) => until(page, (f) => !!document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`), flat, 15000);
const detailWords = async (page) => (await text(page, DETAIL)).replace(/\s+/g, ' ');

/** 1. The approver's Money lens: the sentence, one bar by reason, the units with their dollars, Certify $1,521.60. */
async function lands() {
  const { context, page, errors } = await openBills();
  try {
    ok((await count(page, TOWER)) === 1 && (await count(page, '[data-testid="bill-check"], [data-testid="ra-lines"], [data-testid="ra-totals"]')) === 0, 'lands: the Money lens opens on the tower with money on it, not the line table');
    ok((await page.locator('[data-testid="dash-tab-bills"]').getAttribute('aria-pressed')) === 'true', 'lands: Money is the pressed lens');
    const head = (await text(page, '[data-testid="money-headline"]')).replace(/\s+/g, ' ').trim();
    ok(head === '$10,160 is held of $11,681.60 billed on pay app 1.', `lands: the sentence says what is held of what was billed (${head})`);
    const rs = await reasons(page);
    ok(JSON.stringify(rs) === JSON.stringify([['proven', 1521.6], ['not_seen', 1440], ['over_allowance', 720], ['came_back', 3800], ['proof_missing', 4200]]), `lands: one bar, proven then each held reason with its dollars (${JSON.stringify(rs)})`);
    ok(rs.filter((r) => r[0] !== 'proven').reduce((n, r) => n + r[1], 0) === 10160, 'lands: the held segments sum to the $10,160 withheld');
    const names = await page.evaluate(() => [...document.querySelectorAll('[data-testid="money-reasons"] button')].map((b) => b.getAttribute('aria-label')));
    ok(names.includes('$1,440 held, crew not seen') && names.includes('$1,521.60 proven'), `lands: each segment is named with its dollars and reason (${names.join(' | ')})`);
    const hatch = await page.evaluate(() => ['money-reason-proven', 'money-reason-not_seen', 'money-reason-came_back'].map((id) => getComputedStyle(document.querySelector(`[data-testid="${id}"] > i`)).backgroundImage.includes('repeating-linear-gradient')));
    ok(JSON.stringify(hatch) === '[false,true,true]', `lands: proven is solid, held and came back are hatched (${hatch})`);
    const there = (await onTower(page, '1401')) && (await onTower(page, '1302'));
    const view = await page.getByTestId('money-board').getAttribute('data-view');
    const tags = await page.evaluate(() => ['1401', '1302'].map((f) => document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`)?.innerText.replace(/\s+/g, ' ').trim()));
    ok(there && /1401 \$2,160 held/.test(tags[0]) && /1302 \$8,000 held/.test(tags[1]), `lands: units 1401 and 1302 carry their number and dollars on the building (${view}: ${tags.join(' | ')})`);
    ok((await text(page, CERTIFY)).trim() === 'Certify $1,521.60' && (await inView(page, CERTIFY)), 'lands: Certify $1,521.60 is in view at 1440 with no scroll');
    ok((await count(page, '[data-variant="primary"]')) === 1, 'lands: one filled button on the screen');
    ok((await count(page, '[data-testid="unit-results"], [data-testid="severity-filter"]')) === 0, 'lands: no unit list and no filter row beside the money');
    const words = await page.evaluate(() => { const c = document.querySelector('.hl-titleblock').cloneNode(true); c.querySelectorAll('select, [data-sr]').forEach((x) => x.remove()); return c.textContent.split(/\s+/).filter((t) => /[A-Za-z0-9]/.test(t)).length; });
    ok(words <= 30, `lands: the title block stays short (${words} words)`);
    const side = await sideways(page);
    ok(side.scroll <= 0, `lands: no sideways scroll at 1440 (${JSON.stringify(side)})`);
    await page.waitForTimeout(1200);
    const shift = await shiftSoFar(page);
    ok(shift.total < 0.1, `lands: the page does not move while it loads (layout shift ${shift.total.toFixed(4)}${shift.big ? `: ${shift.big}` : ''})`);
    const copy = await text(page, '[data-testid="dashboard"]');
    ok(!/[·—–→]|\breal\b/i.test(copy), 'lands: no middle dots, long dashes, arrows or the word real in the copy');
    const e = await errors();
    ok(e.length === 0, `lands: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. A tap on a held unit shows the empty proof slot and opens the item; the unit's other pieces are one tap away. */
async function heldPiece() {
  const { context, page, errors } = await openBills();
  try {
    await onTower(page, '1302');
    await timed('money-unit', () => tapUnit(page, '1302'), visible(page, DETAIL));
    const d = await detailWords(page);
    ok(/\$4,200 is held on Unit 1302 until HL-19 step 6 has a photo\./.test(d) && /5 steps proven so far\./.test(d), `piece: a tap on 1302 shows the photo it waits for (${d})`);
    ok((await text(page, '[data-testid="money-slot"]')).replace(/\s+/g, ' ').trim() === 'Step 6 photo' && (await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="money-slot"]')).borderTopStyle)) === 'dashed', 'piece: the missing proof is a dashed empty slot named Step 6 photo');
    ok(await page.evaluate(() => document.activeElement?.dataset.testid === 'money-detail'), 'piece: focus moves to the piece');
    ok((await count(page, '[data-variant="primary"]')) === 1 && (await count(page, CERTIFY)) === 0, 'piece: one filled button, the piece\'s own');
    await timed('money-piece', () => page.getByTestId('money-piece-1302-came_back').click(), () => until(page, () => document.querySelector('[data-testid="money-detail"]')?.dataset.reason === 'came_back'));
    const back = await detailWords(page);
    ok(/\$3,800 is held on Unit 1302 until HL-19 is proven\./.test(back) && /HL-14 came back as HL-19\./.test(back) && (await text(page, '[data-testid="money-open"]')).trim() === 'Open HL-19', `piece: came back names the item that holds it (${back})`);
    await page.keyboard.press('Escape');
    ok(await until(page, () => !document.querySelector('[data-testid="money-detail"]')), 'piece: Escape puts the piece away');
    await page.getByTestId('money-reason-not_seen').click();
    await page.locator(DETAIL).waitFor();
    const crew = await detailWords(page);
    ok(/\$1,440 is held on Unit 1401: 2 crew claimed on \w+ \d+ were not counted on site\./.test(crew) && /crew evidence waits on the site engineer's review/.test(crew), `piece: workers not seen says the crew evidence waits on QA (${crew})`);
    ok((await count(page, '[data-testid="money-trail"]')) === 1 && (await count(page, '[data-testid="money-review"]')) === 0, 'piece: the billing role reads the crew evidence trail and cannot review it');
    await page.getByTestId('money-trail').click();
    ok(await until(page, () => document.querySelectorAll('[data-testid="money-detail"] [data-testid="labor-trail-photo"]').length > 0), 'piece: the trail opens the crew photos the contractor sent');
    await page.getByTestId('money-piece-1401-proven').click();
    ok(await until(page, () => !!document.querySelector('[data-testid="money-detail"] [data-testid="row-thumb"] img')), 'piece: proven money shows the photo that proves it');
    await page.getByTestId('money-detail-close').click();
    ok((await count(page, DETAIL)) === 0 && (await page.evaluate(() => document.activeElement?.dataset.testid)) === 'money-reason-not_seen', 'piece: Close puts the piece away and focus goes back to the segment that opened it');
    await tapUnit(page, '1302');
    await page.locator(DETAIL).waitFor();
    await timed('money-open-item', () => page.getByTestId('money-open').click(), visible(page, '[data-testid="drawer"] [data-testid="chain"]'));
    ok(await until(page, () => /HL-19/.test(document.querySelector('[data-testid="drawer"]')?.textContent || '')), 'piece: Open HL-19 opens the punch item that owes the proof');
    const side = await sideways(page);
    ok(side.scroll <= 0, `piece: no sideways scroll with the item open (${JSON.stringify(side)})`);
    const e = await errors();
    ok(e.length === 0, `piece: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 3. Pay app lines: the table in the drawer, with CSV and its own Certify; Close and Escape come back; ?lines links to it. */
async function lines() {
  const { context, page, errors } = await openBills();
  try {
    ok((await text(page, '[data-testid="bills-lines"]')).trim() === 'Pay app lines', 'lines: a Pay app lines link sits by Certify');
    await timed('money-lines', () => page.getByTestId('bills-lines').click(), visible(page, '[data-testid="drawer"] [data-testid="ra-lines"]'));
    ok((await count(page, '[data-testid="drawer"] [data-testid="bill-check"]')) === 1 && (await count(page, TOWER)) === 1 && (await count(page, '[data-testid^="ra-line-"]')) >= 3, 'lines: one tap shows the line table in the drawer, the lens stays under it');
    ok((await count(page, '[data-testid="ra-csv"]')) === 1 && (await count(page, '[data-testid="ra-certify"]')) === 1, 'lines: the table keeps its CSV download and its own Certify');
    await timed('money-lines-close', () => page.getByTestId('drawer-close').click(), () => until(page, () => !document.querySelector('[data-testid="drawer"]')));
    ok(await until(page, () => document.activeElement?.dataset.testid === 'bills-lines'), 'lines: closing the drawer puts focus back on Pay app lines');
    await page.getByTestId('bills-lines').click();
    await page.getByTestId('ra-lines').waitFor();
    await page.keyboard.press('Escape');
    ok(await until(page, () => !document.querySelector('[data-testid="drawer"]')), 'lines: Escape closes the drawer');
    await page.goto(`${BASE}?mock&role=approver&tab=bills&lines`, { waitUntil: 'load' });
    ok(await page.locator('[data-testid="drawer"] [data-testid="ra-lines"]').waitFor({ timeout: 15000 }).then(() => true, () => false), 'lines: a link with lines opens the drawer directly');
    const e = await errors();
    ok(e.length === 0, `lines: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 4. 390 px: the building on top, the sentence and the bar under it, the one decision pinned to the bottom edge. */
async function phone() {
  const { context, page, errors } = await openBills({ width: 390, height: 844, name: 'bills-390' });
  try {
    ok((await text(page, CERTIFY)).trim() === 'Certify $1,521.60' && (await inView(page, CERTIFY)), 'phone: Certify $1,521.60 is in view at 390 with no scroll');
    const bar = await page.evaluate(() => {
      const f = document.querySelector('[data-testid="money-foot"]');
      const b = document.querySelector('[data-testid="money-board"]').getBoundingClientRect();
      const r = f.getBoundingClientRect();
      return { fixed: getComputedStyle(f).position, bottom: Math.round(innerHeight - r.bottom), boardTop: Math.round(b.top), boardH: Math.round(b.height), footTop: Math.round(r.top) };
    });
    ok(bar.fixed === 'fixed' && bar.bottom === 0, `phone: the decision is pinned to the bottom edge (${JSON.stringify(bar)})`);
    ok(bar.boardH > 200 && bar.boardTop < bar.footTop, `phone: the building is on top (${JSON.stringify(bar)})`);
    ok(await inView(page, '[data-testid="money-headline"]'), 'phone: the sentence is on the first screen');
    const side = await sideways(page);
    ok(side.scroll <= 0, `phone: no sideways scroll at 390 (${JSON.stringify(side)})`);
    await page.waitForTimeout(1200);
    const shift = await shiftSoFar(page);
    ok(shift.total < 0.1, `phone: the page does not move while it loads (layout shift ${shift.total.toFixed(4)}${shift.big ? `: ${shift.big}` : ''})`);
    await onTower(page, '1302');
    await tapUnit(page, '1302');
    await page.locator(DETAIL).waitFor();
    await page.waitForTimeout(600);
    ok((await count(page, '[data-testid="money-foot"] [data-testid="money-ask"]')) === 1 && (await inView(page, '[data-testid="money-ask"]', false)), 'phone: the piece\'s one action is in the pinned bar');
    const slot = await page.evaluate(() => { const s = document.querySelector('[data-testid="money-slot"]').getBoundingClientRect(); const f = document.querySelector('[data-testid="money-foot"]').getBoundingClientRect(); return { top: Math.round(s.top), foot: Math.round(f.top) }; });
    ok(slot.top < slot.foot, `phone: the empty proof slot starts above the pinned bar (${JSON.stringify(slot)})`);
    const taps = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="money-piece-"], [data-testid="money-ask"], [data-testid="money-open"]')].map((b) => Math.round(b.getBoundingClientRect().height)));
    ok(taps.every((h) => h >= 44), `phone: every control is at least 44 px tall (${taps})`);
    const e = await errors();
    ok(e.length === 0, `phone: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 5. Reduced motion gets the grid on the stage, with the same colors and dollars; a cell opens its piece. */
async function fallbacks() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(REST_OPEN);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.goto(BASE + BILLS, { waitUntil: 'load' });
    await page.locator(CERTIFY).waitFor({ timeout: 20000 });
    await page.getByTestId('money-grid').waitFor();
    ok((await page.getByTestId('money-board').getAttribute('data-view')) === 'grid' && (await count(page, '[data-testid="money-board"] canvas')) === 0, 'fallback: reduced motion draws the grid, no 3D canvas');
    const cells = await page.evaluate(() => ['1401', '1302'].map((f) => { const c = document.querySelector(`[data-testid="money-cell-${f}"]`); return [c.innerText.replace(/\s+/g, ' ').trim(), [...c.querySelectorAll('[data-kind]')].map((i) => i.dataset.kind).join(',')]; }));
    ok(JSON.stringify(cells) === JSON.stringify([['1401 $2,160 held', 'proven,held,held'], ['1302 $8,000 held', 'back,held']]), `fallback: the grid's units carry their number, dollars and colors (${JSON.stringify(cells)})`);
    ok((await count(page, '[data-testid="money-grid"] [data-testid^="money-cell-"]')) === 80 && /2004/.test(await text(page, '[data-testid="money-grid"]')), 'fallback: every unit of the tower is on the grid with its number');
    await page.getByTestId('money-cell-1401').click();
    ok(/\$1,440 is held on Unit 1401/.test(await detailWords(page)), 'fallback: a tap on a grid unit opens its held piece');
  } finally {
    await context.close();
  }
  const g = await openPage(browser, `${BILLS}&grid`, TOWER, { name: 'bills' });
  try {
    ok(await g.page.getByTestId('money-grid').waitFor({ timeout: 15000 }).then(() => true, () => false), 'fallback: a link with grid draws the money grid');
  } finally {
    await g.context.close();
  }
}

/** 6. The billing role certifies with the same server call; QA sees the money and no Certify; Pay app 2 switches. */
async function certify() {
  const { context, page, errors } = await openBills();
  try {
    await timed('money-payapp', () => page.getByTestId('money-bill').selectOption('RA-2'), () => until(page, () => /pay app 2\./.test(document.querySelector('[data-testid="money-headline"]').innerText)));
    const two = await reasons(page);
    ok(two.filter((r) => r[0] !== 'proven').reduce((n, r) => n + r[1], 0) === 11200 && (await text(page, CERTIFY)).trim() === 'Certify $620', `certify: Pay app 2 shows its own split ($11,200 held) and Certify $620 (${JSON.stringify(two)})`);
    await page.getByTestId('money-bill').selectOption('RA-1');
    await until(page, () => /pay app 1\./.test(document.querySelector('[data-testid="money-headline"]').innerText));
    // A double click certifies once.
    await timed('money-certify', () => page.locator(CERTIFY).dblclick(), visible(page, '[data-testid="money-page"]'));
    const status = (await text(page, '[data-testid="money-status"]')).replace(/\s+/g, ' ');
    ok(/Certified by Morgan Shaw \(approver\) on /.test(status) && (await count(page, CERTIFY)) === 0, `certify: the pay app is certified once, by the billing role, and Certify is gone (${status})`);
    ok(/\$1,521\.60 of \$11,681\.60 is certified on pay app 1\./.test(await text(page, '[data-testid="money-headline"]')), 'certify: the sentence says what is certified');
    ok(/Pay app #1 certified and written to Confluence\./.test(await text(page, '[data-testid="money-msg"]')), 'certify: it says the pay app was certified and written to Confluence');
    const sheet = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    ok(sheet.ok && sheet.data.status === 'certified' && sheet.data.sheet.totals.certified === 1521.6 && sheet.data.sheet.totals.hold === 10160 && sheet.data.sheet.overrides === 0, 'certify: the server froze $1,521.60 certified and $10,160 held, with no override');
    const by = sheet.data.money.byReason;
    ok([by.proven, by.not_seen, by.over_allowance, by.came_back, by.proof_missing, by.other].join() === '1521.6,1440,720,3800,4200,0', `certify: the money map still sums by reason (${JSON.stringify(by)})`);
    const again = await call(page, 'certifyRunningBill', { woId: 'WO-113', billNo: 'RA-1' });
    ok(!again.ok, 'certify: a certified pay app cannot be certified again');
    const e = await errors();
    ok(e.length === 0, `certify: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
  const q = await openPage(browser, '?mock&reset&role=qa&tab=bills', '[data-testid="money-reasons"]', { name: 'bills' });
  try {
    // Who may certify is the server's answer (the billing role or a Jira admin; the preview's person is an admin): the button only follows it.
    const sheet = await call(q.page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
    ok(sheet.ok && ((await count(q.page, CERTIFY)) === 1) === sheet.data.canCertify, `certify: the Certify button follows the server's canCertify (${sheet.ok && sheet.data.canCertify})`);
    ok(/\$10,160 is held of \$11,681\.60/.test(await text(q.page, '[data-testid="money-headline"]')), 'certify: QA sees the same money on the building');
    await onTower(q.page, '1401');
    await tapUnit(q.page, '1401');
    ok((await text(q.page, '[data-testid="money-review"]')).trim() === 'Review crew evidence', 'certify: QA is offered the crew evidence review from the held piece');
    await q.page.getByTestId('money-review').click();
    ok(await q.page.locator('[data-testid="dash-tab-site"][aria-selected="true"]').waitFor({ timeout: 5000 }).then(() => true, () => false), 'certify: it opens the Site list, where QA reviews crew evidence');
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
    await onTower(page, '1302');
    await tapUnit(page, '1302');
    await page.getByTestId('money-ask').waitFor();
    // One demo clock: the seed's ask, five working days back, is late after a reset.
    const late = (await text(page, '[data-testid="money-asked"]')).trim();
    ok(/^[A-Z][a-z]+ [A-Z][a-z]+ \(approver\) asked AquaSeal [A-Z][a-z]{2} \d{1,2}\. Late: was due [A-Z][a-z]{2} \d{1,2}\.$/.test(late) && (await count(page, '[data-testid="money-asked"][data-late]')) === 1, `ask: the seeded ask is past its due day and shows late (${late})`);
    const lateColor = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="money-asked"]')).color);
    ok(/^rgb\((1[2-9]\d|2\d\d), \d{1,2}, \d{1,2}\)$/.test(lateColor), `ask: late reads brick (${lateColor})`);
    ok((await text(page, '[data-testid="money-ask"]')).trim() === 'Ask again', 'ask: the held piece offers to ask again');
    // A double tap sends one ask.
    await timed('money-ask', () => page.evaluate(() => { const b = document.querySelector('[data-testid="money-ask"]'); b.click(); b.click(); }), () => until(page, () => / Due /.test(document.querySelector('[data-testid="money-asked"]')?.textContent || '')));
    const asked = (await text(page, '[data-testid="money-asked"]')).trim();
    ok(/^[A-Z][a-z]+ [A-Z][a-z]+ \(\w+\) asked AquaSeal [A-Z][a-z]{2} \d{1,2}\. Due [A-Z][a-z]{2} \d{1,2}\.$/.test(asked) && (await count(page, '[data-testid="money-asked"][data-late]')) === 0, `ask: the piece says who asked, when, and the due day by the rule (${asked})`);
    ok(/Asked AquaSeal Contractors for the step 6 photo\. No money moved\./.test(await text(page, '[data-testid="money-msg"]')), 'ask: the answer says who was asked and that no money moved');
    const thread = await call(page, 'getItemThread', { issueKey: 'HL-19' });
    const rows = thread.ok ? JSON.stringify(thread.data).match(/Asked AquaSeal Contractors for the step 6 photo/g) ?? [] : [];
    ok(rows.length === 2, `ask: the item's thread records the seeded ask and this one (${rows.length})`);
    // The same day again: nothing is sent twice.
    await page.getByTestId('money-ask').click();
    ok(await until(page, () => /already asked today/.test(document.querySelector('[data-testid="money-msg"]')?.textContent || '')), 'ask: asking again the same day sends nothing');
    await page.getByTestId('money-detail-close').click();
    ok(/\$10,160 is held of \$11,681\.60/.test(await text(page, '[data-testid="money-headline"]')) && (await text(page, CERTIFY)).trim() === 'Certify $1,521.60', 'ask: the amounts do not move');
    // Only the missing photo is asked for: a crew evidence hold keeps its own review path.
    await page.getByTestId('money-reason-not_seen').click();
    ok((await count(page, '[data-testid="money-ask"]')) === 0, 'ask: a workers-not-seen hold has no photo ask');
    const crew = await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-19' }).then(() => call(page, 'askForProof', { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 }));
    ok(!crew.ok, 'ask: a contractor cannot send the ask');
    const e = await errors();
    ok(e.length === 0, `ask: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
  // QA asks from the same piece.
  const q = await openPage(browser, '?mock&reset&role=qa&tab=bills', '[data-testid="money-reasons"]', { name: 'bills' });
  try {
    await q.page.getByTestId('money-reason-proof_missing').click();
    await q.page.getByTestId('money-ask').click();
    ok(await q.page.getByTestId('money-asked').waitFor({ timeout: 10000 }).then(() => true, () => false), 'ask: QA can ask for the photo too');
  } finally {
    await q.context.close();
  }
}

/**
 * 8. Retainage by floor, in the lines drawer (beats Procore Pay, which releases retention on the pay app with no tie
 * to punch proof): VoltLine holds 10% on floor 20 (every item proven: one Release) and floor 11 (an item still open,
 * named, a tap away). The band sits on those floors of the building. Release works once.
 */
async function retainage() {
  const openRetain = async (o = {}) => {
    const r = await openBills(o);
    await r.page.getByTestId('bills-lines').click();
    await r.page.getByTestId('retainage').waitFor({ timeout: 15000 });
    return r;
  };
  const { context, page, errors } = await openRetain();
  try {
    ok((await count(page, '[data-testid="drawer"] [data-testid="retainage"]')) === 1, 'retainage: it sits in the lines drawer');
    const head = (await text(page, '[data-testid="retainage"] h3')).replace(/\s+/g, ' ').trim();
    ok(head === 'Retainage$130' || head === 'Retainage $130', `retainage: the section totals the $130 held (${head})`);
    const rel = (await text(page, '[data-testid="retain-release-20"]')).trim();
    ok(rel === 'Release $78 on floor 20', `retainage: the releasable floor offers one decision, Release $78 on floor 20 (${rel})`);
    ok((await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="retain-A-20"] > i')).backgroundImage)) === 'none', 'retainage: the releasable floor is solid green, not hatched');
    const blk = (await text(page, '[data-testid="retain-blockers-11"]')).replace(/\s+/g, ' ').trim();
    ok(/^Held: HL-\d+ is open\.$/.test(blk), `retainage: the held floor names the item that holds it (${blk})`);
    ok((await count(page, '[data-testid="retain-release-11"]')) === 0, 'retainage: a held floor has no Release button');
    const drawn = await page.evaluate(() => document.querySelector('[data-testid="tower-canvas"]')?.dataset.retain ?? JSON.stringify({ 20: document.querySelector('[data-testid="money-grid-retain-20"]')?.dataset.retain, 11: document.querySelector('[data-testid="money-grid-retain-11"]')?.dataset.retain }));
    ok(/"20":"release"/.test(drawn) && /"11":"held"/.test(drawn), `retainage: the building carries the band on floor 20 (release) and floor 11 (held) (${drawn})`);
    ok(/Indicative, not legal advice\./.test(await text(page, '[data-testid="retainage"]')) && /statutes\.capitol\.texas\.gov/.test(await page.getByTestId('retain-source').getAttribute('href')), 'retainage: the note says indicative, not legal advice, and links the Texas statute');
    const key = /HL-\d+/.exec(blk)[0];
    await page.getByTestId(`retain-open-${key}`).click();
    ok(await until(page, (k) => !!document.querySelector('[data-testid="drawer"] [data-testid="chain"]') && (document.querySelector('[data-testid="drawer"]')?.textContent || '').includes(k), key, 8000), `retainage: tapping ${key} opens the item`);
    const e = await errors();
    ok(e.length === 0, `retainage: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
  const r = await openRetain();
  try {
    await r.page.getByTestId('retain-release-20').waitFor({ timeout: 15000 });
    await timed('money-retain-release', () => r.page.getByTestId('retain-release-20').dblclick(), visible(r.page, '[data-testid="retain-msg"]'));
    const msg = (await text(r.page, '[data-testid="retain-msg"]')).trim();
    ok(/^\$78 released on floor 20\./.test(msg), `release: it says $78 released on floor 20 (${msg})`);
    ok(await until(r.page, () => !document.querySelector('[data-testid="retain-release-20"]')), 'release: the floor leaves the list, no Release button left');
    const v = await call(r.page, 'retainage', {});
    const wo = v.ok && v.data.workorders.find((w) => w.woId === 'WO-122');
    ok(wo && wo.released === 78 && wo.held === 52, `release: the server recorded $78 released once, $52 still held (${wo ? JSON.stringify([wo.released, wo.held]) : '?'})`);
    const again = await call(r.page, 'releaseRetainage', { woId: 'WO-122', floor: 'A-20' });
    ok(again.ok && again.data.already && again.data.amount === 0, 'release: asking again moves nothing');
    const held = await call(r.page, 'releaseRetainage', { woId: 'WO-122', floor: 'A-11' });
    ok(!held.ok && /stays held: HL-\d+ is open/.test(held.error.message), `release: the held floor is refused with its blocker (${held.ok ? 'ok' : held.error.message})`);
    await call(r.page, 'setActingRole', { role: 'contractor', issueKey: 'HL-3' });
    const crew = await call(r.page, 'releaseRetainage', { woId: 'WO-122', floor: 'A-20' });
    ok(!crew.ok && crew.error.code === 'FORBIDDEN_ROLE', 'release: a contractor is refused');
  } finally {
    await r.context.close();
  }
  const ph = await openRetain({ width: 390, height: 844, name: 'bills-390' });
  try {
    await ph.page.evaluate(() => document.querySelector('[data-testid="retain-release-20"]').scrollIntoView({ block: 'center' }));
    const b = await ph.page.evaluate(() => { const e = document.querySelector('[data-testid="retain-release-20"]').getBoundingClientRect(); return { h: Math.round(e.height), right: Math.round(e.right), w: innerWidth }; });
    ok(b.h >= 44 && b.right <= b.w, `retainage 390: the Release button is at least 44 px tall and inside the screen (${JSON.stringify(b)})`);
    const side = await sideways(ph.page);
    ok(side.scroll <= 0, `retainage 390: no sideways scroll (${JSON.stringify(side)})`);
  } finally {
    await ph.context.close();
  }
}

/** 9. Tags on the building: they never overlap, and none points at a unit hidden behind the tower, with a piece open or not. */
async function tags() {
  const { context, page } = await openBills();
  try {
    if ((await page.getByTestId('money-board').getAttribute('data-view')) !== '3d' || !(await until(page, () => !!document.querySelector('[data-testid="money-tags"]'), null, 8000))) { ok(true, 'tags: the grid has no 3D tags (software WebGL)'); return; }
    const free = () => page.evaluate(() => {
      const shown = [...document.querySelectorAll('[data-testid^="money-tag-"]')].filter((t) => t.style.display !== 'none').map((t) => t.getBoundingClientRect());
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const layer = JSON.parse(document.querySelector('[data-testid="money-tags"]').dataset.boxes || '{}');
      const behindShown = (layer.behind || []).filter((id) => { const t = [...document.querySelectorAll('[data-testid^="money-tag-"]')].find((x) => x.dataset.testid?.endsWith(id.slice(-4))); return t && t.style.display !== 'none'; });
      return { n: shown.length, overlap: shown.some((a, i) => shown.some((b, j) => j > i && hit(a, b))), behindShown };
    });
    await tapUnit(page, '1302');
    await page.locator(DETAIL).waitFor();
    await page.waitForTimeout(1500);
    const open = await free();
    ok(!open.overlap, `tags: with the piece open no tags overlap (${JSON.stringify(open)})`);
    await page.getByTestId('money-detail-close').click();
    await page.waitForTimeout(1500);
    const closed = await free();
    ok(!closed.overlap && closed.behindShown.length === 0, `tags: after Close no tag overlaps and none points at a unit behind the tower (${JSON.stringify(closed)})`);
  } finally {
    await context.close();
  }
}

/** 10. After Certify, what frees each held dollar: one line per held piece, who owes it and the due day when asked. */
async function owed() {
  const { context, page } = await openBills();
  try {
    await page.getByTestId('money-reason-proof_missing').click();
    await page.getByTestId('money-ask').click();
    await page.getByTestId('money-asked').waitFor();
    await until(page, () => / Due /.test(document.querySelector('[data-testid="money-asked"]')?.textContent || ''));
    await page.getByTestId('money-detail-close').click();
    ok((await count(page, '[data-testid="money-owed"]')) === 0, 'owed: nothing is listed before the pay app is certified');
    await page.locator(CERTIFY).click();
    await page.getByTestId('money-owed').waitFor({ timeout: 15000 });
    const lines = await page.evaluate(() => [...document.querySelectorAll('[data-testid="money-owed"] li')].map((l) => l.innerText.replace(/\s+/g, ' ').trim()));
    ok(lines.length === 4, `owed: one line per held piece (${lines.length})`);
    ok(lines.some((l) => /^\$4,200: HL-19 step 6 photo, AquaSeal, due [A-Z][a-z]{2} \d{1,2}\.$/.test(l)), `owed: the step photo line names AquaSeal and the ask's due day (${lines.join(' | ')})`);
    ok(lines.some((l) => /^\$3,800: HL-19 proven, AquaSeal\.$/.test(l)) && lines.some((l) => /^\$1,440: crew evidence for [A-Z][a-z]{2} \d{1,2}, the site engineer reviews it\.$/.test(l)) && lines.some((l) => /^\$720: HL-10 step 6 over the allowance/.test(l)), `owed: came back, crew evidence and over allowance each say who frees them (${lines.join(' | ')})`);
    ok(lines.reduce((n, l) => n + usd(l.split(':')[0]), 0) === 10160, 'owed: the lines sum to the $10,160 still held');
  } finally {
    await context.close();
  }
}

const ALL = { lands, heldPiece, lines, phone, fallbacks, certify, askProof, retainage, tags, owed };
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
