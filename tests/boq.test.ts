// BOQ + labour: a running bill has two parts, BOQ quantities and labour, kept separate. The costing engineer relates
// them: this much quantity done and signed, and this many person-days seen on site and justified by the customer's own
// norm. Pure core tests first; the service tests follow.
import { describe, expect, it } from 'vitest';
import { boqCards, checkBoqItems, checkMeasured, checkQty, halfDown, labourJustified, labourSeen, parseQuantity, quantityDone, type BoqItem, type BoqProof, type QtyRecord } from '../src/core/boq';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { buildSheet, checkLines, guessMapping, linesFromCsv, parseCsv, reconcile, type Proof, type RaLine } from '../src/core/runningBill';
import { PROCEDURES, WORK_ORDERS } from '../src/seed/demodev';
import type { Step } from '../src/core/types';

const meta = { pageId: 'p1', title: 'T', version: 1, url: 'https://x/wiki/p1' };
const WP02: BoqItem = { code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 120, rate: 6.5, procedureId: 'MS-WP-03', norm: { qty: 60, unit: 'sq ft', perPersonDay: 1 } };

describe('procedure pages: the Quantity column', () => {
  it('parses "Membrane area, sq ft" and round-trips it; pages without it parse as before', () => {
    expect(parseQuantity('Membrane area, sq ft')).toEqual({ name: 'Membrane area', unit: 'sq ft' });
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('lots')).toBe('invalid');
    const r = parseProcedurePage(renderProcedurePage(PROCEDURES[0]), meta);
    if (!r.ok) throw new Error(r.error);
    expect(r.procedure.steps[5].quantity).toEqual({ name: 'Membrane area', unit: 'sq ft' });
    expect(r.procedure.steps[6].quantity).toEqual({ name: 'Membrane area', unit: 'sq ft' });
    expect('quantity' in r.procedure.steps[0]).toBe(false);
    const el = parseProcedurePage(renderProcedurePage(PROCEDURES[1]), meta);
    expect(el.ok && renderProcedurePage(PROCEDURES[1])).not.toMatch(/Quantity/);
  });

  it('rejects a bad quantity cell instead of guessing', () => {
    const page = (q: string) =>
      `<table><tr><th>Procedure ID</th><td>X-1</td></tr><tr><th>Discipline</th><td>plumbing</td></tr><tr><th>Defect types</th><td>leak</td></tr><tr><th>Version</th><td>1</td></tr></table>` +
      `<table><tr><th>Step</th><th>Name</th><th>Trade</th><th>Kind</th><th>Required</th><th>Before closing</th><th>Witness</th><th>Evidence</th><th>Limit</th><th>Quantity</th></tr>` +
      `<tr><td>1</td><td>Coat</td><td>WP</td><td>work</td><td>yes</td><td>no</td><td>no</td><td>Photo</td><td></td><td>${q}</td></tr></table>`;
    expect(parseProcedurePage(page('Area, sq ft'), meta).ok).toBe(true);
    const bad = parseProcedurePage(page('some area'), meta);
    expect(!bad.ok && bad.error).toMatch(/Step 1: quantity "some area"/);
  });
});

const work: Step = { stepId: 'MS-WP-03#6', stepNo: 6, name: 'Membrane', trade: 'WP', kind: 'work', required: true, beforeClosing: true, witness: false, evidence: '', limit: null, quantity: { name: 'Membrane area', unit: 'sq ft' } };
const test7: Step = { ...work, stepId: 'MS-WP-03#7', stepNo: 7, kind: 'test', witness: true };

describe('quantities on steps', () => {
  it('the contractor enters a quantity on a work step; never on a measuring step; blank is no quantity', () => {
    expect(checkQty(work, 40)).toEqual({ ok: true, fields: { qty: 40, qtyUnit: 'sq ft' } });
    expect(checkQty(work, '')).toEqual({ ok: true, fields: {} });
    expect(checkQty(work, -1).ok).toBe(false);
    expect(checkQty(work, 'lots').ok).toBe(false);
    expect(checkQty(work, 2_000_000).ok).toBe(false);
    const m = checkQty(test7, 40);
    expect(!m.ok && m.message).toMatch(/engineer measures/);
    expect(checkQty({ ...work, quantity: undefined }, 4).ok).toBe(false);
    expect(checkQty({ ...work, quantity: undefined }, undefined)).toEqual({ ok: true, fields: {} });
  });

  it('the engineer measures on an inspection, test or witnessed step only', () => {
    expect(checkMeasured(test7, 40)).toEqual({ ok: true, measuredQty: 40 });
    expect(checkMeasured(test7, 'x').ok).toBe(false);
    expect(checkMeasured(work, 40).ok).toBe(false);
    expect(checkMeasured({ ...work, witness: true }, 38.5)).toEqual({ ok: true, measuredQty: 38.5 });
  });
});

const rec = (r: Partial<QtyRecord>): QtyRecord => ({ issueKey: 'HL-10', seq: 6, day: '2026-11-25', procedureId: 'MS-WP-03', unit: 'sq ft', verified: true, work: true, ...r });

describe('quantity done and labour justified', () => {
  it('sums verified quantities by BOQ code (or procedure and unit); the engineer\'s measure wins per punch item', () => {
    const records = [
      rec({ qty: 50 }),
      rec({ seq: 7, work: false, measuredQty: 40, day: '2026-11-26' }),
      rec({ issueKey: 'HL-3', qty: 30, verified: false }),
      rec({ issueKey: 'HL-14', qty: 25, boqCode: 'WP-02', procedureId: 'OTHER' }),
      rec({ issueKey: 'HL-19', qty: 10, day: '2026-10-01' }),
      rec({ issueKey: 'HL-20', qty: 7, unit: 'ft' }),
    ];
    expect(quantityDone([WP02], records, { from: '2026-11-01' })).toEqual({ 'WP-02': 65 });
    expect(quantityDone([WP02], records)).toEqual({ 'WP-02': 75 });
  });

  it('labour justified is quantity done over your norm, with the tolerance; certify in half person-days, rounded down', () => {
    expect(labourJustified(40, WP02.norm!, 1.2)).toBe(0.8);
    expect(labourJustified(40, WP02.norm!, 1)).toBe(0.67);
    expect(labourJustified(40, WP02.norm!)).toBe(0.8);
    expect(labourJustified(120, { qty: 120, unit: 'sq ft', perPersonDay: 3 }, 1)).toBe(3);
    expect([halfDown(0.8), halfDown(1), halfDown(1.49), halfDown(1.5), halfDown(0.49)]).toEqual([0.5, 1, 1, 1.5, 0]);
  });

  it('labour seen: the muster on the days the item was worked, at most the crew on its steps; no muster, none seen', () => {
    const records = [rec({ crew: 5 }), rec({ issueKey: 'HL-3', crew: 2, day: '2026-11-28' }), rec({ seq: 7, work: false, day: '2026-11-26' })];
    const musters = [{ day: '2026-11-25', headcount: 3 }, { day: '2026-11-26', headcount: 4 }];
    expect(labourSeen([WP02], records, musters, {}, true)).toEqual({ 'WP-02': 3 });
    // Musters off: the crew on the steps (the bill check's fallback).
    expect(labourSeen([WP02], records, musters, {}, false)).toEqual({ 'WP-02': 7 });
  });

  it('checks the customer\'s BOQ: codes, units, quantities, norms and the tolerance', () => {
    const good = checkBoqItems([{ code: ' wp-02 ', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: '120', rate: '6.50', procedureId: 'ms-wp-03', norm: { qty: 60, unit: 'sq ft' } }], 1.2);
    expect(good).toEqual({ ok: true, items: [{ ...WP02 }], tolerance: 1.2 });
    const bad = (x: object, t?: unknown) => { const r = checkBoqItems([{ ...WP02, ...x }], t); return r.ok ? '' : r.message; };
    expect(bad({ code: '' })).toMatch(/code/);
    expect(bad({ contractQty: 0 })).toMatch(/contract quantity/);
    expect(bad({ rate: -1 })).toMatch(/rate/);
    expect(bad({ unit: '' })).toMatch(/unit/);
    expect(bad({ norm: { qty: 60, unit: 'sq m', perPersonDay: 1 } })).toMatch(/norm/);
    expect(bad({ norm: { qty: 0, unit: 'sq ft', perPersonDay: 1 } })).toMatch(/norm/);
    expect(bad({}, 5)).toMatch(/tolerance/);
    const twice = checkBoqItems([WP02, WP02]);
    expect(!twice.ok && twice.message).toMatch(/twice/);
    const noRate = checkBoqItems([{ ...WP02, rate: '' }]);
    expect(noRate.ok && 'rate' in noRate.items[0]).toBe(false);
  });
});

// ---------- the running bill with two parts ----------
const boqProof = (over: Partial<BoqProof> = {}): BoqProof => ({ items: [WP02], done: { 'WP-02': 40 }, seen: { 'WP-02': 4 }, tolerance: 1.2, labourRate: 320, certifiedBefore: {}, ...over });
const proof = (b?: BoqProof): Proof => ({ days: [], materials: [], items: {}, ...(b ? { boq: b } : {}) });
const line = (l: Partial<RaLine>): RaLine => ({ no: 1, description: 'x', quantity: 1, unit: 'no', amount: 100, ...l });
const boqLine = line({ description: 'Waterproofing membrane', quantity: 120, unit: 'sq ft', rate: 6.5, amount: 780, part: 'boq', boqCode: 'WP-02' });
const labLine = line({ no: 2, description: 'Membrane crew', quantity: 6, unit: 'person-day', rate: 320, amount: 1920, part: 'labour', boqCode: 'WP-02' });

describe('reconcile: BOQ part and labour part', () => {
  it('BOQ: certifiable is the least of billed, done and signed, and contract left; labour: billed, seen, justified', () => {
    const [b, l] = reconcile([boqLine, labLine], proof(boqProof()));
    expect(b).toMatchObject({ kind: 'boq', proven: 40, certifiable: 40, difference: 80, reasons: ['80 sq ft not inspected'], unitRate: 6.5, certifiableAmount: 260, holdAmount: 520 });
    expect(l).toMatchObject({ kind: 'labour', proven: 4, certifiable: 0.5, difference: 5.5, unitRate: 320, certifiableAmount: 160, holdAmount: 1760 });
    expect(l.reasons).toEqual(['2 person-days not seen on site', '3.5 person-days more than 40 sq ft needs at your norm (60 sq ft per person-day)']);
  });

  it('over contract quantity, a wrong unit, an unknown code', () => {
    const [over, unit, code] = reconcile([
      { ...boqLine, quantity: 130, amount: 845 },
      { ...boqLine, no: 2, unit: 'sq m' },
      { ...boqLine, no: 3, boqCode: 'WP-09' },
    ], proof(boqProof({ done: { 'WP-02': 200 }, certifiedBefore: { 'WP-02': 20 } })));
    expect(over).toMatchObject({ certifiable: 100, reasons: ['30 sq ft over contract quantity'] });
    expect(unit).toMatchObject({ certifiable: 0, reasons: ['billed in sq m, the BOQ unit is sq ft'] });
    expect(code).toMatchObject({ certifiable: 0, reasons: ['no BOQ item WP-09'] });
  });

  it('two lines on one item share what was done, so nothing is certified twice', () => {
    const [a, b] = reconcile([{ ...boqLine, quantity: 30, amount: 195 }, { ...boqLine, no: 2, quantity: 30, amount: 195 }], proof(boqProof()));
    expect([a.certifiable, b.certifiable]).toEqual([30, 10]);
    const [x, y] = reconcile([{ ...labLine, quantity: 0.5, amount: 160 }, { ...labLine, no: 3, quantity: 1, amount: 320 }], proof(boqProof()));
    expect([x.certifiable, y.certifiable]).toEqual([0.5, 0]);
  });

  it('no customer rate: "no rate", and the line stays out of the totals', () => {
    const lines = reconcile([boqLine, labLine], proof(boqProof({ items: [{ ...WP02, rate: undefined }], labourRate: undefined })));
    expect(lines[0]).toMatchObject({ noRate: 'no rate', certifiable: 40, certifiableAmount: 0 });
    const s = buildSheet({ woId: 'WO-113', contractor: 'C', billNo: 'RA-2', currency: 'USD' }, lines);
    expect(s.totals).toEqual({ billed: 0, certifiable: 0, certified: 0, hold: 0 });
    expect(s.noRate).toBe(2);
  });

  it('labour with no norm is held only by what was seen; a labour line not in person-days is held', () => {
    const [l, bad] = reconcile([labLine, { ...labLine, no: 3, unit: 'sq ft' }], proof(boqProof({ items: [{ ...WP02, norm: undefined }], seen: { 'WP-02': 8 } })));
    expect(l).toMatchObject({ certifiable: 6, reasons: [] });
    expect(bad).toMatchObject({ certifiable: 0, reasons: ['labour is billed in person-days, not sq ft'] });
  });
});

describe('running bill CSV: the part and BOQ code columns', () => {
  it('reads part and BOQ code; old CSVs (no part column) map and parse exactly as before', () => {
    const rows = parseCsv(['Part,BOQ code,Description,Qty,Unit,Rate,Amount', 'BOQ,wp-02,Waterproofing membrane,120,sq ft,$6.50,$780.00', 'Labour,WP-02,Membrane crew,6,person-day,$320.00,"$1,920.00"', 'extra,,Skip bin,1,no,50,50'].join('\n'));
    const map = guessMapping(rows[0]);
    expect(map).toMatchObject({ part: 0, boqCode: 1, description: 2, quantity: 3, unit: 4, rate: 5, amount: 6 });
    const { lines, problems } = linesFromCsv(rows, map);
    expect(lines.map((l) => [l.part, l.boqCode])).toEqual([['boq', 'WP-02'], ['labour', 'WP-02'], [undefined, undefined]]);
    expect(problems).toEqual(['Row 4: the part "extra" is not boq or labour. Left blank.']);
    const old = guessMapping(['Sr', 'Description of work', 'Qty', 'Unit', 'Rate', 'Amount', 'Punch item', 'Step', 'Date']);
    expect(old).toEqual({ description: 1, quantity: 2, unit: 3, rate: 4, amount: 5, item: 6, step: 7, date: 8 });
  });

  it('the server checks part and BOQ code again', () => {
    const r = checkLines([{ description: 'x', quantity: 1, unit: 'sq ft', amount: 5, part: 'BOQ', boqCode: 'wp-02' }, { description: 'y', quantity: 1, unit: 'pd', amount: 5, part: 'labour' }]);
    expect(r.ok && r.lines.map((l) => [l.part, l.boqCode])).toEqual([['boq', 'WP-02'], ['labour', undefined]]);
    expect(checkLines([{ description: 'x', quantity: 1, amount: 5, part: 'materials' }]).ok).toBe(false);
    expect(checkLines([{ description: 'x', quantity: 1, amount: 5, part: 'boq', boqCode: 'WP 02; drop' }]).ok).toBe(false);
  });
});

describe('BOQ cards', () => {
  it('one card per item, exceptions first, in plain words', () => {
    const lines = reconcile([boqLine, labLine], proof(boqProof()));
    const items = [{ ...WP02, code: 'AA-01', description: 'Screed', norm: undefined }, WP02];
    const cards = boqCards(boqProof({ items, done: { 'WP-02': 40, 'AA-01': 0 } }), lines, 'USD');
    expect(cards.map((c) => c.code)).toEqual(['WP-02', 'AA-01']);
    expect(cards[0]).toMatchObject({ exception: true, done: 40, contractQty: 120, labour: { billed: 6, seen: 4, justified: 0.8, certifiable: 0.5 }, certifiableAmount: 420, holdAmount: 2280 });
    expect(cards[0].line).toBe('WP-02 Waterproofing membrane · done 40 of 120 sq ft · labour billed 6 · seen 4 · justified 0.8 at your norm 60 sq ft/day');
    expect(cards[1].line).toBe('AA-01 Screed · done 0 of 120 sq ft');
    expect(cards[1].exception).toBe(false);
    expect(JSON.stringify(cards)).not.toMatch(/[–—]|snag|stage/i);
  });

  it('the demo BOQ: WO-113 WP-02, 120 sq ft, proven by MS-WP-03, norm 60 sq ft per person-day', () => {
    const wo = WORK_ORDERS.find((w) => w.woId === 'WO-113')!;
    expect(wo.boq).toEqual([expect.objectContaining({ code: 'WP-02', unit: 'sq ft', contractQty: 120, procedureId: 'MS-WP-03', norm: { qty: 60, unit: 'sq ft', perPersonDay: 1 } })]);
  });
});
