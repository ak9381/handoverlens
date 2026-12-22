// The costing engineer's day in SmartSnagFix (Morgan Shaw: the approver and billing role), clicked as a person would:
// the Money lens (the pay app on the building, four reasons in dollars), a tap on each held piece down to the missing
// proof, the crew evidence trail, the Lines table and its CSV; then QA accepts HL-10's crew evidence and its claim (QA
// is another person: service calls) and the bill moves only when both are accepted ($1,440 workers not seen plus $720
// over the allowance); Certify takes the proven amount only; the back-charge ledger: no draft before the cure date,
// drafted after, issued by the billing role, refused for anyone else. Then 390 px.
// Run: k6 run e2e/k6/persona-costing.js (HL_ONLY=day|phone). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, asRole, previewWait, chk, go, screenOk, runGroups, snap } from './lib.js';

const ACTIONS = ['cost-retain', 'cost-piece', 'cost-trail', 'cost-lines', 'cost-csv', 'cost-certify', 'cost-notice', 'cost-draft', 'cost-issue'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { costing: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const DAY = 86_400_000;
const BILLS = '?mock&role=approver&tab=bills';
const CERTIFY = '[data-testid="money-certify"]';
const usd = (s) => Number(String(s).replace(/[^0-9.]/g, ''));
/** The Money lens's bar: its held segments as [reason, dollars]. */
const reasons = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="money-reasons"] [data-reason]')].filter((b) => b.dataset.reason !== 'proven').map((b) => [b.dataset.reason, Number(b.dataset.amount)]));
/** A tap on a unit on the building: its dollar tag in 3D, or its cell on the grid. */
const tapUnit = async (page, flat) => {
  await until(page, (f) => !!document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`), flat, 15000);
  await page.evaluate((f) => document.querySelector(`[data-testid="money-tag-${f}"], [data-testid="money-cell-${f}"]`).click(), flat);
};
const detail = async (page) => (await text(page, '[data-testid="money-detail"]')).replace(/\s+/g, ' ');
const sheet = async (page, billNo = 'RA-1') => {
  const r = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo });
  return r.ok ? r.data : undefined;
};
const laborDay = async (page) => {
  const r = await call(page, 'laborEvidence', { woId: 'WO-113' });
  return r.ok ? r.data.days.find((d) => d.issueKeys.includes('HL-10')) : undefined;
};
/** Opens the Money lens; true when it shows WO-113's pay app (the one with money held). */
async function towerOn113(page) {
  await go(page, BILLS);
  await page.locator('[data-testid="money-tower"]').waitFor({ timeout: 20000 });
  return until(page, () => /WO-113/.test(document.querySelector('[data-testid="money-tower"]')?.textContent ?? '') && !!document.querySelector('[data-testid="money-certify"], [data-testid="money-page"]'), null, 8000);
}
/** Lines: WO-113's Pay app #1 sheet, from the folded list when nothing on WO-113 is left to check. */
async function linesSheet(page) {
  await go(page, `${BILLS}&lines`);
  await until(page, () => !!document.querySelector('[data-testid="bill-WO-113"], [data-testid="bill-wos-folded"]'));
  if (!(await page.getByTestId('bill-WO-113').count())) await page.locator('[data-testid="bill-wos-folded"] button').click();
  await page.getByTestId('bill-WO-113').waitFor();
  if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
  await page.getByTestId('ra-sheet').waitFor();
  if (await page.getByTestId('ra-RA-1').count()) await page.getByTestId('ra-RA-1').click();
}

async function day() {
  const { context, page, errors } = await openPage(browser, `${BILLS}&reset`, '[data-testid="money-tower"]', { name: 'cost-bills' });
  try {
    // 1. The Money lens: billed, proven and held in one sentence; four reasons with dollars; one decision.
    await page.locator(CERTIFY).waitFor({ timeout: 20000 });
    const head = (await text(page, '[data-testid="money-headline"]')).replace(/\s+/g, ' ');
    await chk(page, /^\$10,160 is held of \$11,681\.60 billed on pay app 1\.$/.test(head.trim()), `costing money: the sentence says withheld of billed ("${head}")`);
    const rs = await reasons(page);
    await chk(page, JSON.stringify(rs) === JSON.stringify([['not_seen', 1440], ['over_allowance', 720], ['came_back', 3800], ['proof_missing', 4200]]), `costing money: the four held reasons on the bar, each in dollars (${JSON.stringify(rs)})`);
    await chk(page, rs.reduce((n, r) => n + r[1], 0) === 10160, 'costing money: the reasons add up to the $10,160 held');
    await chk(page, (await text(page, CERTIFY)).trim() === 'Certify $1,521.60', `costing money: Certify offers the proven amount only ("${(await text(page, CERTIFY)).trim()}")`);
    await screenOk(page, errors, 'costing money', { shift: true });

    // 2. Each held piece, down to what is missing.
    await timed('cost-piece', () => tapUnit(page, '1302'), visible(page, '[data-testid="money-detail"]'));
    await chk(page, /\$4,200 is held on Unit 1302 until HL-19 step 6 has a photo\./.test(await detail(page)), `costing piece: a tap on Unit 1302 names HL-19 step 6 ("${(await detail(page)).slice(0, 120)}")`);
    await chk(page, (await text(page, '[data-testid="money-slot"]')).replace(/\s+/g, ' ').trim() === 'Step 6 photo', 'costing piece: the missing proof is an empty slot named Step 6 photo');
    await page.getByTestId('money-piece-1302-came_back').click();
    await chk(page, /until HL-19 is proven\./.test(await detail(page)) && /HL-14 came back as HL-19\./.test(await detail(page)), 'costing piece: came back names the item that holds it');
    await page.getByTestId('money-detail-close').click();
    await page.getByTestId('money-reason-over_allowance').click();
    await chk(page, /\$720 is held on Unit 1401: 1 crew claimed on step 6 is over the allowance\./.test(await detail(page)), `costing piece: over allowance on unit 1401 ("${(await detail(page)).slice(0, 120)}")`);
    await page.getByTestId('money-piece-1401-not_seen').click();
    await chk(page, /\$1,440 is held on Unit 1401/.test(await detail(page)) && /waits on the site engineer's review/.test(await detail(page)), 'costing piece: workers not seen says the crew evidence waits on QA');
    await chk(page, (await count(page, '[data-testid="money-review"]')) === 0, 'costing piece: the billing role reads the evidence and cannot review it');
    // The labor trail: what the crew sent for the day.
    await timed('cost-trail', () => page.getByTestId('money-trail').click(), () => until(page, () => document.querySelectorAll('[data-testid="money-detail"] [data-testid="labor-trail-photo"]').length > 0));
    await page.getByTestId('money-piece-1401-proven').click();
    await chk(page, await until(page, () => !!document.querySelector('[data-testid="money-detail"] [data-testid="row-thumb"] img')), 'costing piece: proven money shows the photo that proves it');
    await page.getByTestId('money-detail-close').click();
    await screenOk(page, errors, 'costing pieces');

    // 3. Lines: the table for auditors, with its CSV.
    await timed('cost-lines', () => page.getByTestId('bills-lines').click(), visible(page, '[data-testid="drawer"] [data-testid="ra-lines"]'));
    const lines = await count(page, '[data-testid^="ra-line-"]');
    await chk(page, lines >= 3, `costing lines: the line table lists the pay app's lines (${lines})`);
    await page.evaluate(() => {
      const make = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => {
        if (b instanceof Blob && /csv/.test(b.type)) {
          b.text().then((x) => (window.__csv = x));
          URL.createObjectURL = make;
        }
        return make(b);
      };
    });
    await timed('cost-csv', () => page.getByTestId('ra-csv').click(), () => until(page, () => typeof window.__csv === 'string'));
    const csv = await page.evaluate(() => window.__csv ?? '');
    const rows = csv.trim().split(/\r?\n/).map((r) => r.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '')));
    const col = (name) => rows[0].indexOf(name);
    // The two rows under the lines: retainage held from the certified amount and the net (the Texas pack's 10%).
    const tail = rows.filter((r) => r[col('Line')] === 'Retainage' || r[col('Line')] === 'Net');
    const body = rows.filter((r, i) => i > 0 && !tail.includes(r));
    const sum = (name) => body.reduce((n, r) => n + Number(r[col(name)] || 0), 0);
    const all = ((await sheet(page)) || { sheet: { lines: [] } }).sheet.lines.length;
    await chk(page, tail.length === 2 && Number(tail[0][col('Certified amount')]) === 152.16 && Number(tail[1][col('Certified amount')]) === 1369.44, `costing csv: retainage 10% of $1,521.60 ($152.16) and the net ($1,369.44) close the CSV (${JSON.stringify(tail.map((r) => r[col('Certified amount')]))})`);
    await chk(page, body.length === all && col('Certified amount') > 0 && col('Held amount') > 0, `costing csv: the download has a header and one row per line, folded ones too (${rows.length - 1} rows for ${all} lines, ${lines} shown)`);
    await chk(page, sum('Certified amount') === 1521.6 && sum('Held amount') === 10160, `costing csv: its amounts add up to the screen, $1,521.60 certifiable and $10,160 withheld (${sum('Certified amount')}, ${sum('Held amount')})`);
    await screenOk(page, errors, 'costing lines');
    await page.getByTestId('drawer-close').click();
    await page.locator(CERTIFY).waitFor();

    // 4. The back-charge ledger on HL-10 (before its repair is cured): who pays confirmed, then the notice, the cure period, the charge.
    await asRole(page, 'HL-10', 'qa', 'draftPayer', {});
    const payer = await asRole(page, 'HL-10', 'approver', 'reviewPayer', { decision: 'confirm' });
    await chk(page, payer.ok, `costing ledger: who pays on HL-10 is confirmed (${payer.ok ? 'ok' : payer.error.message})`);
    await go(page, '?mock&role=approver&view=panel&issue=HL-10');
    await page.getByTestId('ledger').waitFor();
    await chk(page, /^No notice to cure on record/.test(await text(page, '[data-testid="ledger-line"]')), 'costing ledger: no notice on record yet');
    const early = await call(page, 'draftCharge', { issueKey: 'HL-10' });
    await chk(page, !early.ok && /^No notice on record/.test(early.error.message), `costing ledger: no charge without a notice ("${early.ok ? 'drafted' : early.error.message}")`);
    await timed('cost-notice', () => page.getByTestId('ledger-notice').click(), () => until(page, () => /has until/.test(document.querySelector('[data-testid="ledger-line"]')?.innerText ?? '')));
    const steps = (await text(page, '[data-testid="ledger-steps"]')).replace(/\s+/g, ' ');
    await chk(page, /Notice \w{3} \d+/.test(steps) && /Cure by \w{3} \d+/.test(steps), `costing ledger: the notice date and cure deadline show ("${steps}")`);
    const before = await call(page, 'draftCharge', { issueKey: 'HL-10' });
    await chk(page, !before.ok && /A charge can be drafted after that\.$/.test(before.error.message), `costing ledger: a draft before the cure deadline is refused ("${before.ok ? 'drafted' : before.error.message}")`);
    await chk(page, (await count(page, '[data-testid="ledger-draft"]')) === 0, 'costing ledger: no Draft button inside the cure period');
    await previewWait(page, 5 * DAY);
    await previewWait(page, 4 * DAY);
    await go(page, '?mock&role=approver&view=panel&issue=HL-10');
    await page.getByTestId('ledger-draft').waitFor();
    await timed('cost-draft', () => page.getByTestId('ledger-draft').click(), () => until(page, () => /^Charge drafted: \$/.test(document.querySelector('[data-testid="ledger-line"]')?.innerText ?? '')));
    // Only the billing role issues (an approver, or a Jira admin: the preview's person is one, so QA is not tried on
    // the server here). The contractor is refused, and QA's panel offers no Issue.
    const byCrew = await asRole(page, 'HL-10', 'contractor', 'issueCharge', {});
    await chk(page, !byCrew.ok && byCrew.error.code === 'FORBIDDEN_ROLE', `costing ledger: the contractor cannot issue the charge ("${byCrew.ok ? 'issued' : byCrew.error.message}")`);
    await call(page, 'setActingRole', { role: 'approver' });
    await go(page, '?mock&role=qa&view=panel&issue=HL-10');
    await page.getByTestId('ledger').waitFor();
    await chk(page, (await count(page, '[data-testid="ledger-issue"]')) === 0, 'costing ledger: QA\'s panel has no Issue the charge');
    await go(page, '?mock&role=approver&view=panel&issue=HL-10');
    await timed('cost-issue', () => page.getByTestId('ledger-issue').click(), () => until(page, () => /^Charge issued/.test(document.querySelector('[data-testid="ledger-line"]')?.innerText ?? '')));
    await chk(page, /^Charge issued: \$[\d,]+(\.\d\d)? to AquaSeal Contractors\.$/.test(await text(page, '[data-testid="ledger-line"]')), `costing ledger: the billing role issues it ("${await text(page, '[data-testid="ledger-line"]')}")`);
    await screenOk(page, errors, 'costing ledger');

    // 5. Back on the money: QA (another person) accepts the crew evidence: the $1,440 moves to over allowance, still held.
    await call(page, 'setActingRole', { role: 'approver' });
    const d = await laborDay(page);
    const ev = await asRole(page, 'HL-10', 'qa', 'reviewLaborEvidence', { woId: 'WO-113', day: d.day, evidenceId: d.evidence[0].id, decision: 'accept', count: 2, reason: 'The gate log names all five' });
    await chk(page, ev.ok, `costing release: QA accepts the crew evidence (${ev.ok ? 'ok' : ev.error.message})`);
    await call(page, 'setActingRole', { role: 'approver' });
    const s1 = await sheet(page);
    await chk(page, s1 && s1.money.byReason.not_seen === 0 && s1.money.byReason.over_allowance === 2160 && s1.sheet.totals.hold === 10160, `costing release: with the evidence alone the $1,440 is still held, now over the allowance (${s1 ? JSON.stringify(s1.money.byReason) : '?'})`);
    const first = await towerOn113(page);
    let onTower = first;
    if (onTower) await chk(page, (await text(page, CERTIFY)).trim() === 'Certify $1,521.60', `costing release: Certify still offers $1,521.60 ("${(await text(page, CERTIFY)).trim()}")`);
    // Then the claim over the allowance: both accepted, $1,440 and $720 are proven.
    const cl = await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry the tiles up' });
    await chk(page, cl.ok, `costing release: QA accepts the claim on step 6 (${cl.ok ? 'ok' : cl.error.message})`);
    await call(page, 'setActingRole', { role: 'approver' });
    const s2 = await sheet(page);
    await chk(page, s2 && s2.money.byReason.proven === 3681.6 && s2.money.byReason.not_seen === 0 && s2.money.byReason.over_allowance === 0 && s2.sheet.totals.hold === 8000, `costing release: claim and evidence accepted, the $1,440 and $720 are proven, $8,000 held (${s2 ? JSON.stringify(s2.money.byReason) : '?'})`);
    onTower = await towerOn113(page);
    // Seen on every run once both are accepted, and on some runs with the evidence alone.
    await chk(page, first && onTower, `costing release: once QA accepts HL-10's crew evidence and claim, the Money lens still opens WO-113, whose Pay app #1 holds $8,000, never a work order with no pay app (evidence alone: ${first ? 'WO-113' : 'other'}, both: ${onTower ? 'WO-113' : 'other'})`);
    if (onTower) {
      const rs2 = await reasons(page);
      await chk(page, JSON.stringify(rs2) === JSON.stringify([['came_back', 3800], ['proof_missing', 4200]]), `costing release: two held reasons are left on the bar (${JSON.stringify(rs2)})`);
    }
    // The labor line's trail on Lines says who accepted what.
    await linesSheet(page);
    // Line 1 is certifiable in full now, so it sits under the folded lines.
    if (!(await count(page, '[data-testid="ra-fold-1"]'))) await page.locator('[data-testid="ra-lines-folded"] button').click();
    await page.locator('[data-testid="ra-fold-1"] summary').click();
    await page.locator(`[data-testid="ra-trail-${d.day}"]`).click();
    await chk(page, await until(page, () => /The site engineer accepted 2 crew/.test(document.querySelector('[data-testid="ra-lines"] [data-testid="labor-trail-line"]')?.innerText ?? '')), `costing release: line 1's trail says QA accepted 2 workers ("${await text(page, '[data-testid="ra-lines"] [data-testid="labor-trail-line"]')}")`);

    // 6. Certify: the proven amount only, once (on the tower when it shows WO-113, else on Lines).
    const certify = onTower ? CERTIFY : '[data-testid="ra-certify"]';
    if (onTower) {
      await towerOn113(page);
      await chk(page, (await text(page, CERTIFY)).trim() === 'Certify $3,681.60', `costing certify: Certify offers the new proven amount ("${(await text(page, CERTIFY)).trim()}")`);
    } else await page.locator(certify).waitFor();
    await timed('cost-certify', () => page.locator(certify).dblclick(), visible(page, onTower ? '[data-testid="money-page"]' : '[data-testid="ra-page"]'));
    const done = await sheet(page);
    await chk(page, done && done.status === 'certified' && done.sheet.totals.certified === 3681.6 && done.sheet.totals.hold === 8000 && done.sheet.overrides === 0, `costing certify: $3,681.60 certified, $8,000 still held, no override (${done ? JSON.stringify(done.sheet.totals) : '?'})`);
    await chk(page, /Certified by .*/.test(await text(page, onTower ? '[data-testid="money-status"]' : '[data-testid="ra-status"]')) && (await count(page, certify)) === 0, 'costing certify: the pay app says who certified it, and Certify is gone');
    const again = await call(page, 'certifyRunningBill', { woId: 'WO-113', billNo: 'RA-1' });
    await chk(page, !again.ok, 'costing certify: a certified pay app cannot be certified twice');
    await screenOk(page, errors, 'costing certify');

  } finally {
    await snap(page, 'costing-day-end');
    await context.close();
  }
}

/** 390 px: the Money lens with its pinned bar, a held piece, retainage in the lines drawer, the ledger. */
async function phone() {
  const { context, page, errors } = await openPage(browser, `${BILLS}&reset`, '[data-testid="money-tower"]', { width: 390, height: 844, name: 'cost-390' });
  try {
    await page.locator(CERTIFY).waitFor({ timeout: 20000 });
    const inView = await page.evaluate(() => { const b = document.querySelector('[data-testid="money-certify"]').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
    await chk(page, inView, 'costing 390: Certify is on the first screen');
    await tapUnit(page, '1302');
    await chk(page, await until(page, () => { const d = document.querySelector('[data-testid="money-detail"] [data-testid="money-slot"]'); const f = document.querySelector('[data-testid="money-foot"]'); return !!d && !!f && d.getBoundingClientRect().top < f.getBoundingClientRect().top; }), 'costing 390: a held piece shows its empty slot above the pinned bar');
    await page.getByTestId('money-detail-close').click();
    // Retainage on a phone, in the lines drawer: the releasable floor's one button and the held floor's blocker.
    await page.getByTestId('bills-lines').click();
    await page.getByTestId('retain-release-20').waitFor({ timeout: 15000 });
    await page.evaluate(() => document.querySelector('[data-testid="retain-release-20"]').scrollIntoView({ block: 'center' }));
    const r = await page.evaluate(() => { const b = document.querySelector('[data-testid="retain-release-20"]').getBoundingClientRect(); return { h: Math.round(b.height), right: Math.round(b.right), w: innerWidth, blk: document.querySelector('[data-testid="retain-blockers-11"]')?.innerText.trim() }; });
    await chk(page, r.h >= 44 && r.right <= r.w && /^Held: HL-\d+ is open\.$/.test(r.blk ?? ''), `costing 390: Release $78 on floor 20 is a full tap target and floor 11 names its blocker (${JSON.stringify(r)})`);
    await screenOk(page, errors, 'costing 390 money', { shift: true });
    await go(page, '?mock&role=approver&view=panel&issue=HL-21');
    await page.getByTestId('ledger').waitFor();
    await screenOk(page, errors, 'costing 390 ledger');
  } finally {
    await snap(page, 'costing-phone-end');
    await context.close();
  }
}

/**
 * Retainage by floor (beats Procore Pay, whose retention release has no tie to punch proof): Morgan sees VoltLine's $130
 * held on WO-122, releases floor 20 ($78, every item proven) once, and floor 11 stays held by the item she can open.
 * QA reads it (who may release is the server's check; the preview's person is a Jira admin, so tests/retention.test.ts
 * covers the refusal).
 */
async function retainage() {
  const { context, page, errors } = await openPage(browser, `${BILLS}&reset`, '[data-testid="money-tower"]', { name: 'cost-retain' });
  try {
    await page.locator(CERTIFY).waitFor({ timeout: 20000 });
    await page.getByTestId('bills-lines').click();
    await page.getByTestId('retainage').waitFor({ timeout: 20000 });
    await chk(page, (await text(page, '[data-testid="retain-release-20"]')).trim() === 'Release $78 on floor 20', 'costing retainage: the releasable floor shows Release $78 on floor 20');
    const blk = (await text(page, '[data-testid="retain-blockers-11"]')).replace(/\s+/g, ' ').trim();
    await chk(page, /^Held: HL-\d+ is open\.$/.test(blk), `costing retainage: floor 11 names the item that holds its $52 (${blk})`);
    await timed('cost-retain', () => page.getByTestId('retain-release-20').click(), visible(page, '[data-testid="retain-msg"]'));
    await chk(page, /^\$78 released on floor 20\./.test((await text(page, '[data-testid="retain-msg"]')).trim()), 'costing retainage: $78 released on floor 20');
    const again = await call(page, 'releaseRetainage', { woId: 'WO-122', floor: 'A-20' });
    await chk(page, again.ok && again.data.already && again.data.amount === 0, 'costing retainage: a second release moves nothing');
    const audit = await call(page, 'retainage', {});
    await chk(page, audit.ok && audit.data.workorders[0].released === 78 && audit.data.workorders[0].held === 52, 'costing retainage: $78 released once, $52 still held');
    await call(page, 'setActingRole', { role: 'qa' });
    const qa = await call(page, 'retainage', {});
    await chk(page, qa.ok && qa.data.workorders.length === 1, 'costing retainage: QA reads the same retainage');
    await screenOk(page, errors, 'costing retainage');
  } finally {
    await snap(page, 'costing-retain-end');
    await context.close();
  }
}

export default async function () {
  await runGroups({ day, phone, retainage });
}
