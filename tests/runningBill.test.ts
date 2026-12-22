// The contractor's running bill, line by line, against what SmartSnagFix proved: CSV parsing, the reasons on each line,
// and the certification sheet. Amounts only from the bill. Pure core tests here; the service tests follow.
import { describe, expect, it } from 'vitest';
import { applyOverrides, billLabel, billNoFromFileName, buildSheet, canonBillNo, checkLines, cumulative, cumulativeLine, guessMapping, linesFromCsv, parseCsv, parseNumber, priorFrom, reconcile, sheetCsv, sheetTotalsLine, type CertSheet, type Proof, type RaLine } from '../src/core/runningBill';
import { SEED_SNAGS } from '../src/seed/demodev';
import { makeService } from './helpers';

describe('CSV parsing', () => {
  it('quotes, commas inside quotes, doubled quotes, CRLF, a BOM and blank lines', () => {
    const csv = '﻿No,Description,Qty\r\n1,"Labour, crew of ""five""",5\r\n\r\n2,Membrane,1.2\n,,\n3,"two\nlines",1';
    expect(parseCsv(csv)).toEqual([['No', 'Description', 'Qty'], ['1', 'Labour, crew of "five"', '5'], ['2', 'Membrane', '1.2'], ['3', 'two\nlines', '1']]);
  });

  it('numbers with currency symbols, codes, thousands separators and brackets', () => {
    expect(parseNumber('$1,600.00')).toBe(1600);
    expect(parseNumber(' USD 45 ')).toBe(45);
    expect(parseNumber('₹ 1,23,456')).toBe(123456);
    expect(parseNumber('(120.50)')).toBe(-120.5);
    expect(parseNumber('1.2')).toBe(1.2);
    expect(parseNumber('five')).toBeUndefined();
    expect(parseNumber('')).toBeUndefined();
  });

  it('guesses the columns from the header, maps rows to lines, skips headings and totals, reports bad rows', () => {
    const rows = parseCsv([
      'Sr,Description of work,Qty,Unit,Rate,Amount,Punch item,Step,Date',
      ',Waterproofing,,,,,,,',
      '1,"Labour, membrane crew",5,person-day,$320.00,"$1,600.00",HL-10,6,11/27/2026',
      '2,Membrane,1.2,gal,45,,HL-10,6,',
      '3,Bad row,lots,gal,45,90,,,',
      'Total,,,,,"$1,744.00",,,',
    ].join('\n'));
    const map = guessMapping(rows[0]);
    expect(map).toEqual({ description: 1, quantity: 2, unit: 3, rate: 4, amount: 5, item: 6, step: 7, date: 8 });
    const { lines, problems } = linesFromCsv(rows, map);
    expect(lines).toEqual([
      { no: 1, description: 'Labour, membrane crew', quantity: 5, unit: 'person-day', rate: 320, amount: 1600, issueKey: 'HL-10', seq: 6, day: '2026-11-27' },
      { no: 2, description: 'Membrane', quantity: 1.2, unit: 'gal', rate: 45, amount: 54, issueKey: 'HL-10', seq: 6 },
    ]);
    expect(problems).toEqual(['Row 5: the quantity "lots" is not a number.']);
    expect(linesFromCsv(rows, { description: 1 }).problems[0]).toMatch(/Pick the column for Quantity, Unit, Amount/);
  });

  it('the server checks every line again and never trusts the browser', () => {
    expect(checkLines([{ description: 'x', quantity: 1, unit: 'gal', amount: 5 }]).ok).toBe(true);
    expect(checkLines([]).ok).toBe(false);
    expect(checkLines([{ description: '', quantity: 1, amount: 5 }]).ok).toBe(false);
    expect(checkLines([{ description: 'x', quantity: -1, amount: 5 }]).ok).toBe(false);
    expect(checkLines([{ description: 'x', quantity: 1, amount: 'free' }]).ok).toBe(false);
    expect(checkLines([{ description: 'x', quantity: 1, amount: 5, day: 'soon' }]).ok).toBe(false);
    const r = checkLines([{ description: 'x', quantity: '2', amount: '$10', issueKey: 'hl-3; drop', seq: 999 }]);
    expect(r.ok && r.lines[0]).toEqual({ no: 1, description: 'x', quantity: 2, unit: '', amount: 10 });
  });
});

const proof: Proof = {
  days: [
    { day: '2026-11-27', steps: [{ issueKey: 'HL-10', seq: 6 }], claimed: 5, allowed: 2, seen: 3, certified: 2, notSeen: 2, overAllowance: 1, noMuster: false },
    { day: '2026-11-28', steps: [{ issueKey: 'HL-3', seq: 2 }], claimed: 2, certified: 0, notSeen: 0, overAllowance: 0, noMuster: true },
  ],
  materials: [{ name: 'Membrane', unit: 'gal', claimed: 1.2, accepted: 1.2 }],
  items: { 'HL-14': { state: 'closed', verified: [1, 2], stepDays: {} }, 'HL-19': { state: 'in_progress', verified: [1], stepDays: { 2: '2026-11-26' } } },
  rates: { labourRate: 320, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 45 }] },
};
const line = (l: Partial<RaLine>): RaLine => ({ no: 1, description: 'x', quantity: 1, unit: 'no', amount: 100, ...l });

describe('reconcile', () => {
  it('labour over the muster: ready to certify 2 of 5, with how many were not seen and over the allowance', () => {
    const [r] = reconcile([line({ description: 'Labour', quantity: 5, unit: 'person-day', rate: 320, amount: 1600, day: '2026-11-27' })], proof);
    expect(r).toMatchObject({ kind: 'labour', proven: 3, certifiable: 2, difference: 3, certifiableAmount: 640, holdAmount: 960, reasons: ['2 not seen on site', '1 over allowance not accepted'] });
  });

  it('labour on a day with no muster, and labour beyond any proof', () => {
    const [a, b] = reconcile([line({ quantity: 2, unit: 'man-days', amount: 640, day: '2026-11-28' }), line({ no: 2, quantity: 1, unit: 'days', amount: 320, day: '2026-12-01' })], proof);
    expect(a).toMatchObject({ certifiable: 0, reasons: ['2 no crew count that day'], holdAmount: 640 });
    expect(b).toMatchObject({ certifiable: 0, reasons: ['1 no matching proof'] });
  });

  it('material by name and unit (gallons is gal); lines share the proof so nothing is certified twice', () => {
    const [a, b] = reconcile([line({ description: 'Membrane, liquid', quantity: 1.2, unit: 'gallons', rate: 45, amount: 54 }), line({ no: 2, description: 'Membrane again', quantity: 1, unit: 'gal', amount: 45 })], proof);
    expect(a).toMatchObject({ kind: 'material', certifiable: 1.2, difference: 0, reasons: [], holdAmount: 0 });
    expect(b).toMatchObject({ kind: 'material', certifiable: 0, reasons: ['1 no matching proof'], holdAmount: 45 });
  });

  it('punch item lines pay only when the item is closed or the step verified', () => {
    const [closed, open, step, unknown] = reconcile([
      line({ issueKey: 'HL-14', amount: 450 }),
      line({ no: 2, issueKey: 'HL-19', amount: 650 }),
      line({ no: 3, issueKey: 'HL-19', seq: 1, amount: 100 }),
      line({ no: 4, issueKey: 'HL-99', amount: 10 }),
    ], proof);
    expect(closed).toMatchObject({ kind: 'item', certifiable: 1, holdAmount: 0 });
    expect(open).toMatchObject({ kind: 'item', certifiable: 0, reasons: ['1 step not verified'], holdAmount: 650 });
    expect(step).toMatchObject({ certifiable: 1, holdAmount: 0 });
    expect(unknown).toMatchObject({ certifiable: 0, reasons: ['1 no matching proof'] });
  });

  it('the sheet: lines in the bill\'s own order (1, 2), totals billed, ready to certify and hold', () => {
    const recon = reconcile([line({ description: 'Membrane', quantity: 1.2, unit: 'gal', amount: 54 }), line({ no: 2, description: 'Labour', quantity: 5, unit: 'person-day', rate: 320, amount: 1600, day: '2026-11-27' })], proof);
    const s = buildSheet({ woId: 'WO-113', contractor: 'AquaSeal Contractors', billNo: 'RA-1', currency: 'USD' }, recon);
    expect(s.lines.map((l) => l.no)).toEqual([1, 2]);
    expect(s.totals).toEqual({ billed: 1654, certifiable: 694, certified: 694, hold: 960 });
    const csv = sheetCsv(s).split('\r\n');
    expect(csv[0]).toMatch(/^Pay application,Work order,Contractor,Line,Description/);
    expect(csv[2]).toContain('2 not seen on site; 1 over allowance not accepted');
  });

  it('an override above the recommendation needs a reason, is capped at what was billed, and shows on the sheet', () => {
    const recon = reconcile([line({ description: 'Labour', quantity: 5, unit: 'person-day', rate: 320, amount: 1600, day: '2026-11-27' })], proof);
    expect(applyOverrides(recon, [{ no: 1, quantity: 3 }]).ok).toBe(false);
    expect(applyOverrides(recon, [{ no: 1, quantity: 6, reason: 'more' }]).ok).toBe(false);
    expect(applyOverrides(recon, [{ no: 9, quantity: 1, reason: 'x y z' }]).ok).toBe(false);
    const r = applyOverrides(recon, [{ no: 1, quantity: 3, reason: 'Third man seen at the gate late' }], 'Morgan');
    expect(r.ok && r.lines[0]).toMatchObject({ certified: 3, certifiedAmount: 960, holdAmount: 640, override: { quantity: 3, reason: 'Third man seen at the gate late', by: 'Morgan' } });
    const s = buildSheet({ woId: 'W', contractor: 'C', billNo: 'RA-1', currency: 'USD' }, r.ok ? r.lines : []);
    expect(s).toMatchObject({ overrides: 1, totals: { certifiable: 640, certified: 960, hold: 640 } });
  });
});

describe('the customer\'s rates price the sheet, never the contractor\'s', () => {
  it('labour at the work order\'s labour rate, material at its material rate; the billed amount is for comparison', () => {
    const [lab, mat] = reconcile([
      line({ description: 'Labour', quantity: 2, unit: 'person-day', rate: 500, amount: 1000, day: '2026-11-27' }),
      line({ no: 2, description: 'Membrane', quantity: 1.2, unit: 'gal', rate: 90, amount: 108 }),
    ], proof);
    expect(lab).toMatchObject({ certifiable: 2, unitRate: 320, certifiableAmount: 640, amount: 1000, holdAmount: 360, reasons: ['billed at $500 per person-day, your rate is $320'] });
    expect(mat).toMatchObject({ certifiable: 1.2, unitRate: 45, certifiableAmount: 54, amount: 108, holdAmount: 54, reasons: ['billed at $90 per gal, your rate is $45'] });
  });

  it('never more than billed: a lower contractor rate caps the amount', () => {
    const [lab] = reconcile([line({ description: 'Labour', quantity: 2, unit: 'person-day', rate: 300, amount: 600, day: '2026-11-27' })], proof);
    expect(lab).toMatchObject({ certifiableAmount: 600, holdAmount: 0, reasons: [] });
  });

  it('no customer rate: the line is "no rate" and stays out of the totals', () => {
    const bare: Proof = { ...proof, rates: { materialRates: [] } };
    const recon = reconcile([line({ description: 'Labour', quantity: 2, unit: 'person-day', rate: 320, amount: 640, day: '2026-11-27' }), line({ no: 2, description: 'Membrane', quantity: 1.2, unit: 'gal', rate: 45, amount: 54 }), line({ no: 3, issueKey: 'HL-14', amount: 450 })], bare);
    expect(recon[0]).toMatchObject({ certifiable: 2, noRate: 'no rate', certifiableAmount: 0 });
    expect(recon[1]).toMatchObject({ certifiable: 1.2, noRate: 'no rate', certifiableAmount: 0 });
    const s = buildSheet({ woId: 'W', contractor: 'C', billNo: 'RA-1', currency: 'USD' }, recon);
    expect(s).toMatchObject({ noRate: 2, totals: { billed: 450, certifiable: 450, certified: 450, hold: 0 } });
  });
});

describe('overlapping bills never certify the same proof twice', () => {
  const ra1 = (l: RaLine[], p: Proof = proof) => buildSheet({ woId: 'WO-113', contractor: 'C', billNo: 'RA-1', currency: 'USD' }, reconcile(l, p));
  const labour = (q: number, day = '2026-11-27') => line({ description: 'Labour', quantity: q, unit: 'person-day', rate: 320, amount: q * 320, day });

  it('labour per day: what RA-1 certified that day is held on RA-2 as already certified', () => {
    const prior = priorFrom([ra1([labour(2)])]);
    expect(prior.labour).toEqual({ '2026-11-27': { qty: 2, on: 'Pay app #1' } });
    const [again, other] = reconcile([labour(5), labour(1, '2026-11-26')], { ...proof, prior });
    expect(again).toMatchObject({ certifiable: 0, proven: 1, reasons: ['2 already certified on Pay app #1', '2 not seen on site', '1 over allowance not accepted'] });
    expect(other).toMatchObject({ certifiable: 0, reasons: ['1 no matching proof'] });
  });

  it('labour with no date on the line draws by day, and the certified days are placed where it drew', () => {
    const s = ra1([line({ description: 'Labour', quantity: 2, unit: 'person-day', amount: 640 })]);
    expect(s.lines[0].drawn).toEqual([{ day: '2026-11-27', qty: 2 }]);
    const [r] = reconcile([labour(2)], { ...proof, prior: priorFrom([s]) });
    expect(r).toMatchObject({ certifiable: 0, reasons: ['2 already certified on Pay app #1'] });
  });

  it('an override above the recommendation counts as certified on the days the line drew', () => {
    const recon = reconcile([labour(3)], proof);
    const o = applyOverrides(recon, [{ no: 1, quantity: 3, reason: 'Third man at the gate' }]);
    const s = buildSheet({ woId: 'WO-113', contractor: 'C', billNo: 'RA-1', currency: 'USD' }, o.ok ? o.lines : []);
    expect(priorFrom([s]).labour['2026-11-27']).toEqual({ qty: 3, on: 'Pay app #1' });
  });

  it('material per name and unit, and lump sums per punch item', () => {
    const s = ra1([line({ description: 'Membrane', quantity: 1, unit: 'gal', amount: 45 }), line({ no: 2, issueKey: 'HL-14', amount: 450 })]);
    const prior = priorFrom([s]);
    const [mat, item, step] = reconcile([line({ description: 'Membrane, liquid', quantity: 1.2, unit: 'gallons', amount: 54 }), line({ no: 2, issueKey: 'HL-14', amount: 450 }), line({ no: 3, issueKey: 'HL-19', seq: 1, amount: 100 })], { ...proof, prior });
    expect(mat).toMatchObject({ certifiable: 0.2, reasons: ['1 already certified on Pay app #1'] });
    expect(item).toMatchObject({ certifiable: 0, holdAmount: 450, reasons: ['1 already certified on Pay app #1'] });
    expect(step).toMatchObject({ certifiable: 1 });
  });

  it('two lines on one bill for the same punch item pay it once', () => {
    const [a, b] = reconcile([line({ issueKey: 'HL-14', amount: 450 }), line({ no: 2, issueKey: 'HL-14', amount: 450 })], proof);
    expect(a.certifiable).toBe(1);
    expect(b).toMatchObject({ certifiable: 0, reasons: ['1 already certified on line 1'] });
  });

  it('several earlier bills are named together', () => {
    const one = ra1([labour(1)]);
    const two = { ...ra1([labour(1)], { ...proof, prior: priorFrom([one]) }), billNo: 'RA-2' };
    expect(two.lines[0].certifiable).toBe(1);
    expect(priorFrom([one, two]).labour['2026-11-27']).toEqual({ qty: 2, on: 'Pay app #1, Pay app #2' });
    const [third] = reconcile([labour(1)], { ...proof, prior: priorFrom([one, two]) });
    expect(third.reasons).toEqual(['1 already certified on Pay app #1, Pay app #2']);
  });
});

// ---------- service: import, sheet, certify ----------

const me = { accountId: 'akash' };
const VARIANCE = `HL-${SEED_SNAGS.findIndex((s) => s.claim) + 1}`;
async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}
const ra2 = [{ description: 'Labour, membrane crew', quantity: 2, unit: 'person-day', rate: 320, amount: 640 }, { description: 'Thinset', quantity: 1, unit: 'bag', amount: 30 }];

describe('bill number from a file name', () => {
  it('reads RA-3 from aquaseal-ra3.csv and RA 03 spellings; nothing from a name without one', () => {
    expect(billNoFromFileName('aquaseal-ra3.csv')).toBe('RA-3');
    expect(billNoFromFileName('AquaSeal RA-03 (fictional sample).csv')).toBe('RA-3');
    expect(billNoFromFileName('RA_12 final.csv')).toBe('RA-12');
    expect(billNoFromFileName('bill.csv')).toBeUndefined();
    expect(billNoFromFileName('extra3.csv')).toBeUndefined();
  });
});

describe('running bill (service)', () => {
  it('the demo RA-1 covers the days of the work it bills; RA-2 starts the next day and runs to date, so the periods never overlap', async () => {
    const m = await seeded();
    const [ra1, ra2b] = [await m.store.getRunningBill('WO-113#RA-1'), await m.store.getRunningBill('WO-113#RA-2')];
    const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(iso));
    // Every punch item RA-1 bills has its recorded work inside RA-1's period (HL-14's first visit included).
    for (const key of new Set(ra1!.lines.map((l) => l.issueKey!))) {
      for (const r of await m.store.listRecords(key)) {
        if (ra1!.lines.some((l) => l.issueKey === key && l.seq !== undefined) && !ra1!.lines.some((l) => l.issueKey === key && l.seq === r.seq)) continue;
        expect(day(r.recordedAt) >= ra1!.from! && day(r.recordedAt) <= ra1!.to!, `${key} step ${r.seq} on ${day(r.recordedAt)} is outside RA-1 ${ra1!.from} to ${ra1!.to}`).toBe(true);
      }
    }
    for (const l of ra1!.lines) if (l.day) expect(l.day >= ra1!.from! && l.day <= ra1!.to!).toBe(true);
    // RA-2 starts the day after RA-1 ends and runs to today.
    const next = new Date(Date.parse(`${ra1!.to}T12:00:00Z`) + 24 * 3600_000).toISOString().slice(0, 10);
    expect(ra2b!.from).toBe(next);
    expect(ra2b!.to! >= ra2b!.from!).toBe(true);
  });

  it('the demo RA-1 (fictional) reads Billed $11,681.60; Ready to certify $1,521.60; Held $10,160, with a reason on every held line', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    const list = await m.svc.runningBills(me, { woId: 'WO-113' });
    // RA-2 is the demo's two-part BOQ and labour bill (tests/boq.test.ts), so the next number is RA-3.
    expect(list.ok && list.data).toMatchObject({ canImport: true, nextBillNo: 'RA-3', bills: [{ billNo: 'RA-1', status: 'imported', sample: true, lines: 4 }, { billNo: 'RA-2', status: 'imported', sample: true, lines: 3 }] });
    const r = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(sheetTotalsLine(r.data.sheet)).toBe('Billed $11,681.60; Ready to certify $1,521.60; Pay app #1 held $10,160');
    expect(r.data.sheet.lines.map((l) => l.no)).toEqual([1, 2, 3, 4]);
    const [labour, open] = [r.data.sheet.lines[0], r.data.sheet.lines[3]];
    expect(labour).toMatchObject({ no: 1, kind: 'labour', issueKey: VARIANCE, quantity: 5, proven: 3, certifiable: 2, reasons: ['2 not seen on site', '1 over allowance not accepted'], holdAmount: 2160 });
    expect(open).toMatchObject({ no: 4, kind: 'item', reasons: ['1 step not verified'], holdAmount: 4200 });
    expect(r.data.sheet.lines.find((l) => l.no === 2)).toMatchObject({ kind: 'material', certifiable: 1.2, holdAmount: 0 });
    // HL-14's first visit was closed, then came back as HL-19: its lump sum is held while HL-19 is open (judge J #45).
    expect(r.data.sheet.lines.find((l) => l.no === 3)).toMatchObject({ kind: 'item', issueKey: 'HL-14', certifiable: 0, holdAmount: 3800, reasons: ['1 came back as HL-19, held until it is proven'] });
    const [hl14, hl19] = [await m.store.getSnag('HL-14'), await m.store.getSnag('HL-19')];
    expect(hl19?.comebackOf).toBe('HL-14');
    // The first visit was closed before its comeback was raised.
    expect(hl14!.state).toBe('closed');
    expect(Date.parse(hl14!.signedAt!)).toBeLessThan(Date.parse(hl19!.raisedAt));
    expect(r.data.canCertify).toBe(true);
    // An engineer accepts the extra crew: the line now certifies what was seen on site (3), never the 5 claimed.
    await m.svc.setActingRole(me, { role: 'qa' });
    await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' });
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(after.ok && after.data.sheet.lines.find((l) => l.no === 1)).toMatchObject({ certifiable: 3, reasons: ['2 not seen on site'] });
  });

  it('the approver imports a bill; a contractor, the site engineer and owners cannot; bad lines and numbers are refused', async () => {
    const m = await seeded();
    m.jira.admins = new Set();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const c = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', lines: ra2 });
    expect(!c.ok && c.error.message).toMatch(/contractor can't import/);
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', lines: ra2 })).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'bill 2', lines: ra2 })).ok).toBe(false);
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', lines: [{ description: 'x', quantity: 'many', amount: 1 }] })).ok).toBe(false);
    expect((await m.svc.importRunningBill(me, { woId: 'WO-999', billNo: 'RA-3', lines: ra2 })).ok).toBe(false);
    // A file named for another bill is refused under this number: aquaseal-ra2.csv is RA-2, never RA-3.
    const misnamed = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', fileName: 'aquaseal-ra2.csv', lines: ra2 });
    expect(!misnamed.ok && misnamed.error.message).toBe('The file is named for Pay app #2, not Pay app #3. Import it as Pay app #2, or rename the file.');
    const ok2 = await m.svc.importRunningBill(me, { woId: 'wo-113', billNo: 'ra-3', from: '2026-11-01', to: '2026-12-31', fileName: 'aquaseal-ra3.csv', lines: ra2 });
    expect(ok2.ok && ok2.data).toEqual({ billNo: 'RA-3', lines: 2 });
    // Not certified yet: it can be imported again.
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', lines: ra2.slice(0, 1) })).ok).toBe(true);
    expect((await m.store.listAudit('bill:WO-113')).map((a) => a.action)).toEqual(['running_bill_imported', 'running_bill_reimported']);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    const owner = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-4', lines: ra2 });
    expect(!owner.ok && owner.error.code).toBe('FORBIDDEN_ROLE');
    const ownerSheet = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(!ownerSheet.ok && ownerSheet.error.code).toBe('FORBIDDEN_ROLE');
    expect(JSON.stringify(ownerSheet)).not.toMatch(/AquaSeal|\$/);
  });

  it('certify: an override above the recommendation needs a reason; the sheet is then frozen and written to Confluence', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    const noReason = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', overrides: [{ no: 1, quantity: 3 }] });
    expect(!noReason.ok && noReason.error.code).toBe('VALIDATION');
    const r = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', overrides: [{ no: 1, quantity: 3, reason: 'Third man signed in late at the gate' }] });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.sheet.lines.find((l) => l.no === 1)).toMatchObject({ certifiable: 2, certified: 3, override: { reason: 'Third man signed in late at the gate' } });
    expect(r.data.sheet.totals).toMatchObject({ billed: 11681.6, certifiable: 1521.6, certified: 2241.6, hold: 9440 });
    const page = [...m.confluence.pages.values()].find((p) => p.title === 'Pay app #1 certification, AquaSeal Contractors WO-113');
    expect(page?.space).toBe('DD');
    expect(page?.body).toMatch(/Third man signed in late/);
    expect(page?.body).not.toMatch(/Fictional|sample/i);
    // Two lozenges with the totals lead the page; a Pay or Hold lozenge per line; no table wider than 6 columns.
    expect(page?.body).toMatch(/^<p><ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">Green<\/ac:parameter><ac:parameter ac:name="title">Certified \$2,241.60<\/ac:parameter>/);
    expect(page?.body).toContain('<ac:parameter ac:name="colour">Yellow</ac:parameter><ac:parameter ac:name="title">Held $9,440</ac:parameter>');
    const lozenges = (re: RegExp) => (page?.body.match(re) ?? []).length;
    expect(lozenges(/title">Pay</g) + lozenges(/title">Hold</g)).toBe(r.data.sheet.lines.length);
    // The strip on top: one lozenge per line, green pay or ochre hold with its amount; the line table folds below it.
    expect(lozenges(/title">Line \d+ pay</g) + lozenges(/title">Line \d+ hold \$/g)).toBe(r.data.sheet.lines.length);
    expect(page!.body.indexOf('<th>Line</th>')).toBeGreaterThan(page!.body.indexOf('ac:name="expand"'));
    for (const row of page!.body.match(/<tr>.*?<\/tr>/g) ?? []) expect((row.match(/<t[hd]>/g) ?? []).length).toBeLessThanOrEqual(6);
    // Shown full width, so the table never wraps a word letter by letter.
    expect(m.confluence.props.get(`${page!.pageId}/content-appearance-published`)?.value).toBe('full-width');
    expect(page?.body).toContain('<a href="https://site/p?tab=bills">See this pay app on the tower</a>');
    expect(r.data.pageUrl).toBe(page?.url);
    // Frozen: no second certification, no re-import, and the frozen copy ignores later proof.
    const again = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(!again.ok && again.error.code).toBe('INVALID_STATE');
    const reimport = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', lines: ra2 });
    expect(!reimport.ok && reimport.error.code).toBe('CONFLICT');
    await m.svc.setActingRole(me, { role: 'qa' });
    await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' });
    const sheet = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(sheet.ok && sheet.data).toMatchObject({ status: 'certified', canCertify: false, certifiedBy: 'Morgan Shaw (approver)', pageUrl: page?.url });
    expect(sheet.ok && sheet.data.sheet.lines.find((l) => l.no === 1)?.certifiable).toBe(2);
    expect((await m.store.listAudit('bill:WO-113')).some((a) => a.action === 'running_bill_certified')).toBe(true);
  });

  it('a contractor sees their own sheet read only and never certifies; another company\'s is not found', async () => {
    const m = await seeded();
    m.jira.admins = new Set();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const own = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(own.ok && own.data.canCertify).toBe(false);
    const list = await m.svc.runningBills(me, { woId: 'WO-113' });
    expect(list.ok && list.data.canImport).toBe(false);
    const cert = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(!cert.ok && cert.error.code).toBe('FORBIDDEN_ROLE');
    await m.svc.setActingRole(me, { role: 'contractor', company: 'VoltLine Electric' });
    const other = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
    // QA reads the sheet but does not certify.
    await m.svc.setActingRole(me, { role: 'qa' });
    const qa = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(qa.ok && qa.data.canCertify).toBe(false);
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(false);
  });

  it('overlapping bills: after RA-1 is certified, RA-2 and a copy of RA-1 hold what RA-1 already certified', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    const ra2 = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-2' });
    if (!ra2.ok) throw new Error(JSON.stringify(ra2));
    // The demo's RA-2 overlaps RA-1 by design: the 2 person-days RA-1 paid on that day are not paid again.
    expect(sheetTotalsLine(ra2.data.sheet)).toBe('Billed $11,820; Ready to certify $620; Pay app #2 held $11,200');
    expect(ra2.data.sheet.lines.find((l) => l.part === 'labour')).toMatchObject({ certifiable: 0.5, reasons: ['2 person-days already certified on Pay app #1', '3 person-days not seen on site', '0.5 person-days more than 40 sq ft needs at your norm (60 sq ft per person-day)'] });
    const ra1 = (await m.store.listRunningBills('WO-113')).find((b) => b.billNo === 'RA-1')!;
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', from: ra1.from, to: ra1.to, lines: ra1.lines })).ok).toBe(true);
    const copy = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-3' });
    if (!copy.ok) throw new Error(JSON.stringify(copy));
    expect(copy.data.sheet.totals).toMatchObject({ billed: 11681.6, certifiable: 0, hold: 11681.6 });
    expect(copy.data.sheet.lines.find((l) => l.no === 1)?.reasons[0]).toBe('2 already certified on Pay app #1');
    expect(copy.data.sheet.lines.find((l) => l.no === 2)?.reasons[0]).toBe('1.2 already certified on Pay app #1');
    expect(copy.data.sheet.lines.find((l) => l.no === 3)?.reasons).toEqual(['1 came back as HL-19, held until it is proven']);
  });

  it('the customer\'s rates price the sheet: a work order with no labour rate leaves labour out of the totals', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.saveRates(me, { woId: 'WO-113', labourRate: 300, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 45 }] })).ok).toBe(true);
    const r = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(r.ok && r.data.sheet.lines.find((l) => l.no === 1)).toMatchObject({ unitRate: 300, certifiableAmount: 600, amount: 3600, reasons: expect.arrayContaining(['billed at $720 per person-day, your rate is $300']) });
    expect((await m.svc.saveRates(me, { woId: 'WO-113', materialRates: [{ name: 'Membrane', unit: 'gal', rate: 45 }] })).ok).toBe(true);
    const none = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!none.ok) throw new Error(JSON.stringify(none));
    expect(none.data.sheet.lines.find((l) => l.no === 1)).toMatchObject({ noRate: 'no rate', certifiableAmount: 0 });
    expect(none.data.sheet).toMatchObject({ noRate: 1, totals: { billed: 8081.6, certifiable: 54 } });
  });

  it('certify reads the proof again: a bill part left stale by a failed write is rebuilt before the sheet is certified', async () => {
    const m = await seeded();
    const put = m.store.putBillPart.bind(m.store);
    m.store.putBillPart = async () => { throw new Error('storage down'); };
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' })).ok).toBe(true);
    m.store.putBillPart = put;
    await m.svc.setActingRole(me, { role: 'approver' });
    const r = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.sheet.lines.find((l) => l.no === 1)).toMatchObject({ certifiable: 3, certified: 3, reasons: ['2 not seen on site'] });
  });

  it('a bill number reads as a pay application: RA-1 is Pay app #1; "Pay app #2", "pay application 3" and "#4" are canonical', () => {
    expect(billLabel('RA-1')).toBe('Pay app #1');
    expect(billLabel('RA-07')).toBe('Pay app #7');
    expect(['Pay app #2', 'pay application 3', '#4', 'PA-5', 'ra-06'].map(canonBillNo)).toEqual(['RA-2', 'RA-3', 'RA-4', 'RA-5', 'RA-6']);
    expect(canonBillNo('bill')).toBeUndefined();
    expect(['AquaSeal pay app 1 (fictional sample).csv', 'payapp-03.csv', 'aquaseal-ra2.csv'].map(billNoFromFileName)).toEqual(['RA-1', 'RA-3', 'RA-2']);
  });

  it('bill numbers are canonical (RA-01 is RA-1), and a bill is certified only after every lower-numbered one', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    const early = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-2' });
    expect(!early.ok && early.error).toMatchObject({ code: 'INVALID_STATE', message: 'Certify Pay app #1 first.' });
    expect((await m.store.listRunningBills('WO-113')).find((b) => b.billNo === 'RA-2')?.status).toBe('imported');
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'ra-01' })).ok).toBe(true);
    const again = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-001', lines: ra2 });
    expect(!again.ok && again.error.code).toBe('CONFLICT');
    const three = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-03', lines: ra2 });
    expect(three.ok && three.data.billNo).toBe('RA-3');
    expect((await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-003' })).ok).toBe(true);
    expect((await m.store.listRunningBills('WO-113')).map((b) => b.billNo)).toEqual(['RA-1', 'RA-2', 'RA-3']);
    // A bill stored under an older spelling is the same bill: a new import of that number is refused.
    await m.store.putRunningBill({ ...(await m.store.getRunningBill('WO-113#RA-3'))!, key: 'WO-113#RA-07', billNo: 'RA-07' });
    const dup = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-7', lines: ra2 });
    expect(!dup.ok && dup.error).toMatchObject({ code: 'CONFLICT', message: expect.stringMatching(/same pay application as Pay app #7/) });
    const three2 = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-3' });
    expect(!three2.ok && three2.error.message).toBe('Certify Pay app #2 first.');
  });

  it('the walkthrough: RA-1 certified with 3 person-days on the membrane day leaves none of that day for RA-2', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', overrides: [{ no: 1, quantity: 3, reason: 'Third man signed in late at the gate' }] })).ok).toBe(true);
    const r = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-2' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(cumulativeLine(r.data.sheet.cumulative!, 'USD')).toBe('Previous certified $2,241.60; This pay app $260; To date $2,501.60; Retainage 10% $26; Net this pay app $234');
    expect(r.data.sheet.lines.find((l) => l.part === 'labour')?.reasons.slice(0, 2)).toEqual(['3 person-days already certified on Pay app #1', '3 person-days not seen on site']);
  });

  it('certify and import refuse when the bill changed under them: "This bill changed, reload"', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    const seen = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!seen.ok) throw new Error(JSON.stringify(seen));
    // Someone imports RA-1 again after the engineer read the sheet: certifying what they read is refused.
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', lines: ra2 })).ok).toBe(true);
    const stale = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', importedAt: seen.data.importedAt });
    expect(!stale.ok && stale.error).toMatchObject({ code: 'CONFLICT', message: 'This pay app changed, reload.' });
    // A re-import while the certification is being worked out: the write is refused, the new import stands.
    const parts = m.store.listBillParts.bind(m.store);
    let once = true;
    m.store.listBillParts = async (woId: string) => {
      if (once) {
        once = false;
        await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', lines: ra2.slice(0, 1) });
      }
      return parts(woId);
    };
    const raced = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(!raced.ok && raced.error).toMatchObject({ code: 'CONFLICT', message: 'This pay app changed, reload.' });
    expect(await m.store.getRunningBill('WO-113#RA-1')).toMatchObject({ status: 'imported', lines: [expect.objectContaining({ description: 'Labour, membrane crew' })] });
    expect((await m.store.getRunningBill('WO-113#RA-1'))?.lines).toHaveLength(1);
    m.store.listBillParts = parts;
    // An import that finds the bill certified meanwhile is refused and leaves the certified bill alone.
    const get = m.store.getRunningBill.bind(m.store);
    let first = true;
    m.store.getRunningBill = async (k: string) => {
      const b = await get(k);
      if (first && b) {
        first = false;
        await m.store.putRunningBill({ ...b, status: 'certified', certifiedAt: '2026-12-06T07:00:00.000Z', certifiedBy: 'x' });
      }
      return b;
    };
    const late = await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-1', lines: ra2 });
    m.store.getRunningBill = get;
    expect(!late.ok && late.error).toMatchObject({ code: 'CONFLICT', message: 'This pay app changed, reload.' });
    expect((await m.store.getRunningBill('WO-113#RA-1'))?.status).toBe('certified');
  });

  it('Rovo summarises a sheet, read only', async () => {
    const m = await seeded();
    const writes = (await m.store.listRunningBills('WO-113'))[0];
    const r = await m.svc.certificationSummary(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(r.ok && r.data.summary).toMatch(/^Pay app #1 for AquaSeal Contractors WO-113 \(not certified yet\): Billed \$11,681\.60; Ready to certify \$1,521\.60; Pay app #1 held \$10,160\. line 1 .*2 not seen on site/);
    expect((await m.store.listRunningBills('WO-113'))[0]).toEqual(writes);
  });
});

describe('cumulative running bill', () => {
  const item = { code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 120, rate: 6.5 };
  const sheetWith = (billNo: string, certified: number, amount: number): CertSheet => buildSheet({ woId: 'WO-113', contractor: 'A', billNo, currency: 'USD' }, reconcile([{ no: 1, description: 'Membrane', quantity: certified, unit: 'sq ft', rate: 6.5, amount, part: 'boq', boqCode: 'WP-02' }], { days: [], materials: [], items: {}, boq: { items: [item], done: { 'WP-02': certified }, seen: {}, tolerance: 1.2, certifiedBefore: {} } }));

  it('previous certified, this bill and to date per BOQ line, the balance, and retention off this bill', () => {
    const c = cumulative(sheetWith('RA-3', 30, 195), [sheetWith('RA-1', 40, 260), sheetWith('RA-2', 20, 130)], [item], 5);
    expect(c).toMatchObject({ previousBills: ['RA-1', 'RA-2'], previousAmount: 390, thisAmount: 195, toDateAmount: 585, retentionPct: 5, retention: 9.75, net: 185.25 });
    expect(c.lines).toEqual([{ code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 120, rate: 6.5, previousQty: 60, thisQty: 30, toDateQty: 90, balanceQty: 30, previousAmount: 390, thisAmount: 195, toDateAmount: 585 }]);
    expect(cumulativeLine(c, 'USD')).toBe('Previous certified $390; This pay app $195; To date $585; Retainage 5% $9.75; Net this pay app $185.25');
    expect(cumulativeLine(cumulative(sheetWith('RA-1', 40, 260), [], [item]), 'USD')).toBe('Previous certified $0; This pay app $260; To date $260');
  });

  it('the demo: RA-1 and RA-2 chain, retention is the customer\'s (default: the Texas pack\'s 10%), and a certified sheet keeps its cumulative', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-2' });
    expect(before.ok && before.data.sheet.cumulative).toMatchObject({ previousBills: [], previousAmount: 0, thisAmount: 620, toDateAmount: 620, retentionPct: 10, retention: 62, net: 558 });
    expect(before.ok && before.data.sheet.cumulative?.lines).toEqual([expect.objectContaining({ code: 'WP-02', contractQty: 120, previousQty: 0, thisQty: 40, toDateQty: 40, balanceQty: 80 }), expect.objectContaining({ code: 'PL-02', thisQty: 0, toDateQty: 0, balanceQty: 7000 })]);
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    expect((await m.svc.saveRates(me, { woId: 'WO-113', labourRate: 720, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 68 }, { name: 'Thinset', unit: 'bag', rate: 30 }], retentionPct: 5 })).ok).toBe(true);
    expect((await m.svc.saveRates(me, { woId: 'WO-113', labourRate: 720, retentionPct: 60 })).ok).toBe(false);
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-2' });
    if (!after.ok) throw new Error(JSON.stringify(after));
    expect(after.data.sheet.cumulative).toMatchObject({ previousBills: ['RA-1'], previousAmount: 1521.6, thisAmount: 620, toDateAmount: 2141.6, retentionPct: 5, retention: 31, net: 589 });
    const cert = await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-2' });
    expect(cert.ok && cert.data.sheet.cumulative?.toDateAmount).toBe(2141.6);
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', lines: [{ description: 'Membrane', quantity: 10, unit: 'sq ft', rate: 6.5, amount: 65, part: 'boq', boqCode: 'WP-02' }] })).ok).toBe(true);
    const ra3 = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-3' });
    expect(ra3.ok && ra3.data.sheet.cumulative).toMatchObject({ previousBills: ['RA-1', 'RA-2'], previousAmount: 2141.6, lines: [{ code: 'WP-02', previousQty: 40, thisQty: 0, toDateQty: 40, balanceQty: 80 }, { code: 'PL-02', previousQty: 0, toDateQty: 0 }] });
    // The frozen RA-2 still reads as it was certified.
    const ra2 = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-2' });
    expect(ra2.ok && ra2.data.sheet.cumulative?.previousAmount).toBe(1521.6);
  });
});
