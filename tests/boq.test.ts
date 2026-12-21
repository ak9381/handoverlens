// BOQ + labour: a running bill has two parts, BOQ quantities and labour, kept separate. The costing engineer relates
// them: this much quantity done and signed, and this many person-days seen on site and justified by the customer's own
// norm. Pure core tests first; the service tests follow.
import { describe, expect, it } from 'vitest';
import { boqCards, checkArea, checkBoqItems, checkMeasured, checkQty, halfDown, labourJustified, labourSeen, parseQuantity, quantityDone, quantityLedger, type BoqItem, type BoqProof, type QtyRecord } from '../src/core/boq';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { buildSheet, checkLines, guessMapping, linesFromCsv, parseCsv, reconcile, type Proof, type RaLine } from '../src/core/runningBill';
import { PROCEDURES, WORK_ORDERS } from '../src/seed/demodev';
import { bigProject } from './bigProject';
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
  it('BOQ: ready to certify is the least of billed, done and signed, and contract left; labour: billed, seen, justified', () => {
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
    expect(unit).toMatchObject({ certifiable: 0, reasons: ['billed in sq m, the SOV unit is sq ft'] });
    expect(code).toMatchObject({ certifiable: 0, reasons: ['no SOV line WP-09'] });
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
    expect(bad).toMatchObject({ certifiable: 0, reasons: ['labor is billed in person-days, not sq ft'] });
  });
});

describe('running bill CSV: the part and BOQ code columns', () => {
  it('reads part and BOQ code; old CSVs (no part column) map and parse exactly as before', () => {
    const rows = parseCsv(['Part,BOQ code,Description,Qty,Unit,Rate,Amount', 'BOQ,wp-02,Waterproofing membrane,120,sq ft,$6.50,$780.00', 'Labour,WP-02,Membrane crew,6,person-day,$320.00,"$1,920.00"', 'extra,,Skip bin,1,no,50,50'].join('\n'));
    const map = guessMapping(rows[0]);
    expect(map).toMatchObject({ part: 0, boqCode: 1, description: 2, quantity: 3, unit: 4, rate: 5, amount: 6 });
    const { lines, problems } = linesFromCsv(rows, map);
    expect(lines.map((l) => [l.part, l.boqCode])).toEqual([['boq', 'WP-02'], ['labour', 'WP-02'], [undefined, undefined]]);
    expect(problems).toEqual(['Row 4: the part "extra" is not SOV or labor, so it is left blank.']);
    // The US words read the same: a SOV part and a SOV code column.
    const us = parseCsv(['Part,SOV code,Description,Qty,Unit,Rate,Amount', 'SOV,WP-02,Membrane,120,sq ft,$6.50,$780.00', 'Labor,WP-02,Membrane crew,6,person-day,$320.00,"$1,920.00"'].join('\n'));
    expect(linesFromCsv(us, guessMapping(us[0])).lines.map((l) => [l.part, l.boqCode])).toEqual([['boq', 'WP-02'], ['labour', 'WP-02']]);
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
    expect(cards[0].line).toBe('WP-02 Waterproofing membrane, done 40 of 120 sq ft, labor billed 6, seen 4, justified 0.8 at your norm 60 sq ft/day');
    expect(cards[1].line).toBe('AA-01 Screed, done 0 of 120 sq ft');
    expect(cards[1].exception).toBe(false);
    expect(JSON.stringify(cards)).not.toMatch(/[–—]|snag|stage/i);
  });

  it('the demo BOQ: WO-113 WP-02, 120 sq ft, proven by MS-WP-03, norm 60 sq ft per person-day', () => {
    const wo = WORK_ORDERS.find((w) => w.woId === 'WO-113')!;
    expect(wo.boq?.[0]).toEqual(expect.objectContaining({ code: 'WP-02', unit: 'sq ft', contractQty: 120, procedureId: 'MS-WP-03', norm: { qty: 60, unit: 'sq ft', perPersonDay: 1 } }));
    // The rest of its schedule of values carries no procedure, so only WP-02 meets a recorded quantity.
    expect(wo.boq!.slice(1).every((i) => !i.procedureId)).toBe(true);
  });
});

// ---------- service: record path, BOQ items, BOQ status, the demo ----------
import { SEED_SNAGS } from '../src/seed/demodev';
import { sheetTotalsLine } from '../src/core/runningBill';
import { makeService, passVideoCheck, photo, sendVideo } from './helpers';

const me = { accountId: 'akash' };
const HL10 = `HL-${SEED_SNAGS.findIndex((s) => s.qty) + 1}`;
async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}
/** HL-3 recorded up to step 5 by the contractor, so step 6 (membrane, with a quantity) is open. */
async function toMembrane() {
  const m = await seeded();
  await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
  for (const seq of [3, 4]) expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `q${seq}`) })).ok).toBe(true);
  expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'q5'), reading: 0.05 })).ok).toBe(true);
  await passVideoCheck(m.svc, me, 'HL-3', 5);
  return m;
}

describe('quantities on the record path (server side, with separation of duties)', () => {
  it('the contractor enters the membrane area on step 6; it is stamped with the BOQ code; a bad number is refused', async () => {
    const m = await toMembrane();
    const bad = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'q6a'), crew: 2, materialQty: 1, qty: 'lots' });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    const r = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'q6'), crew: 2, materialQty: 1, qty: 30 });
    expect(r.ok).toBe(true);
    const rec = (await m.store.listRecords('HL-3')).find((x) => x.seq === 6);
    expect(rec).toMatchObject({ qty: 30, qtyUnit: 'sq ft', boqCode: 'WP-02' });
    // The ponding test carries the area too, but the engineer measures it: the contractor can't type it there.
    const own = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 7, photoKey: await photo(m.svc, me, 'HL-3', 'q7'), reading: 0.02, qty: 30 });
    expect(!own.ok && own.error.message).toMatch(/site engineer measures/);
  });

  it('the witness measures at the hold point; the site engineer measures later; never the person who recorded the step', async () => {
    const m = await toMembrane();
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'w6'), crew: 2, materialQty: 1, qty: 30 })).ok).toBe(true);
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 7, photoKey: await photo(m.svc, me, 'HL-3', 'w7'), reading: 0.02 })).ok).toBe(true);
    // The recorder can't measure, even as QA (demo: one person, a labelled override only).
    await m.svc.setActingRole(me, { role: 'qa' });
    const self = await m.svc.measureStep(me, { issueKey: 'HL-3', seq: 7, measuredQty: 28 });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    await sendVideo(m.svc, me, 'HL-3', 7);
    const witness = { accountId: 'witness-9' };
    await m.svc.setActingRole(witness, { role: 'qa' });
    expect((await m.svc.witnessStage(witness, { issueKey: 'HL-3', seq: 7, decision: 'witnessed', measuredQty: 'x' })).ok).toBe(false);
    expect((await m.svc.witnessStage(witness, { issueKey: 'HL-3', seq: 7, decision: 'witnessed', measuredQty: 28 })).ok).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((x) => x.seq === 7)).toMatchObject({ measuredQty: 28, measuredBy: expect.stringContaining('witness-9') });
    // A contractor never measures; QA (another person) re-measures, and the audit keeps what it was.
    const other = { accountId: 'contractor-2' };
    await m.svc.setActingRole(other, { role: 'contractor', company: 'AquaSeal Contractors' });
    const c = await m.svc.measureStep(other, { issueKey: 'HL-3', seq: 7, measuredQty: 30 });
    expect(!c.ok && c.error.code).toBe('FORBIDDEN_ROLE');
    const qa = { accountId: 'qa-2' };
    await m.svc.setActingRole(qa, { role: 'qa' });
    expect((await m.svc.measureStep(qa, { issueKey: 'HL-3', seq: 6, measuredQty: 30 })).ok).toBe(false);
    const ok = await m.svc.measureStep(qa, { issueKey: 'HL-3', seq: 7, measuredQty: 29 });
    expect(ok.ok && ok.data).toEqual({ measuredQty: 29 });
    expect((await m.store.listAudit('HL-3')).find((a) => a.action === 'quantity_measured')?.detail).toEqual({ seq: 7, measuredQty: 29, was: 28 });
  });
});

describe('BOQ items and status (service)', () => {
  it('an approver or a Jira admin sets the BOQ; the site engineer, contractors and owners cannot; bad items are refused', async () => {
    const m = await seeded();
    m.jira.admins = new Set();
    const items = [{ code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 150, rate: 7, procedureId: 'MS-WP-03', norm: { qty: 50, unit: 'sq ft' } }];
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.saveBoqItems(me, { woId: 'WO-113', items })).ok).toBe(false);
    const view = await m.svc.boqItems(me, { woId: 'WO-113' });
    expect(view.ok && view.data).toMatchObject({ canEdit: false, tolerance: 1.2, items: expect.arrayContaining([expect.objectContaining({ code: 'WP-02', contractQty: 120 })]), procedures: [{ procedureId: 'MS-WP-03', quantities: [{ name: 'Membrane area', unit: 'sq ft' }] }] });
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const c = await m.svc.saveBoqItems(me, { woId: 'WO-113', items });
    expect(!c.ok && c.error.code).toBe('FORBIDDEN_ROLE');
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.saveBoqItems(me, { woId: 'WO-113', items: [{ ...items[0], contractQty: -1 }] })).ok).toBe(false);
    expect((await m.svc.saveBoqItems(me, { woId: 'WO-999', items })).ok).toBe(false);
    const saved = await m.svc.saveBoqItems(me, { woId: 'WO-113', items, tolerance: 1.1 });
    expect(saved.ok && saved.data).toMatchObject({ tolerance: 1.1, items: [{ contractQty: 150, norm: { qty: 50, unit: 'sq ft', perPersonDay: 1 } }] });
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')).toMatchObject({ boqTolerance: 1.1, labourRate: 720 });
    expect((await m.store.listAudit('boq:WO-113')).map((a) => a.action)).toEqual(['boq_saved']);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    expect((await m.svc.boqStatus(me, { woId: 'WO-113' })).ok).toBe(false);
  });

  it('the demo: HL-10 has 40 sq ft done and measured; RA-2 certifies 40 sq ft and half a person-day and holds the rest with reasons', async () => {
    const m = await seeded();
    const recs = await m.store.listRecords(HL10);
    expect(recs.find((r) => r.seq === 6)).toMatchObject({ qty: 40, qtyUnit: 'sq ft', boqCode: 'WP-02', crew: 5 });
    expect(recs.find((r) => r.seq === 7)).toMatchObject({ measuredQty: 40, boqCode: 'WP-02', witnessDecision: 'witnessed' });
    await m.svc.setActingRole(me, { role: 'approver' });
    const sheet = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-2' });
    if (!sheet.ok) throw new Error(JSON.stringify(sheet));
    expect(sheetTotalsLine(sheet.data.sheet)).toBe('Billed $11,820; Ready to certify $620; Pay app #2 held $11,200');
    const [boq, lab] = sheet.data.sheet.lines;
    expect(boq).toMatchObject({ part: 'boq', boqCode: 'WP-02', quantity: 120, certifiable: 40, reasons: ['80 sq ft not inspected'], certifiableAmount: 260, holdAmount: 520 });
    // 6 billed, 3 seen on site the day the membrane went on (the muster), 40 sq ft justifies 0.8 at your norm: 0.5.
    expect(lab).toMatchObject({ part: 'labour', quantity: 6, proven: 3, certifiable: 0.5, certifiableAmount: 360, holdAmount: 3960, reasons: ['3 person-days not seen on site', '2.5 person-days more than 40 sq ft needs at your norm (60 sq ft per person-day)'] });
    const st = await m.svc.boqStatus(me, { woId: 'WO-113' });
    if (!st.ok) throw new Error(JSON.stringify(st));
    expect(st.data).toMatchObject({ billNo: 'RA-2', billStatus: 'imported', tolerance: 1.2 });
    expect(st.data.cards[0]).toMatchObject({ code: 'WP-02', exception: true, done: 40, line: 'WP-02 Waterproofing membrane, done 40 of 120 sq ft, labor billed 6, seen 3, justified 0.8 at your norm 60 sq ft/day', amounts: 'Certify $620; hold $4,480' });
    // Rovo's bill-statement output carries the cards (read only).
    const b = await m.svc.billStatement(me, { woId: 'WO-113' });
    expect(b.ok && b.data.boq?.[0].cards[0].code).toBe('WP-02');
    // HL-3's wow story and RA-1 are untouched.
    const hl3 = await m.svc.requestClose(me, { issueKey: 'HL-3' });
    expect(hl3.ok && hl3.data).toMatchObject({ allowed: false, counts: { total: 8, recorded: 2 } });
    const ra1 = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(ra1.ok && sheetTotalsLine(ra1.data.sheet)).toBe('Billed $11,681.60; Ready to certify $1,521.60; Pay app #1 held $10,160');
  });

  it('certifying RA-2 counts toward the contract: the next bill has 80 sq ft of contract left', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    // The running account goes in order: RA-1 first.
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-2' })).ok).toBe(true);
    expect((await m.svc.importRunningBill(me, { woId: 'WO-113', billNo: 'RA-3', lines: [{ description: 'Membrane', quantity: 100, unit: 'sq ft', rate: 6.5, amount: 650, part: 'boq', boqCode: 'WP-02' }] })).ok).toBe(true);
    const s = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-3' });
    // HL-10's 40 sq ft were certified on RA-2: a later bill never counts them again.
    expect(s.ok && s.data.sheet.lines[0]).toMatchObject({ certifiable: 0, reasons: ['20 sq ft over contract quantity', '40 sq ft already counted on Pay app #2', '40 sq ft not inspected'] });
    const st = await m.svc.boqStatus(me, { woId: 'WO-113' });
    expect(st.ok && st.data.billNo).toBe('RA-3');
  });

  it('a BOQ code on a certified sheet can\'t be renamed or removed; a new item can be added', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-2' })).ok).toBe(true);
    const wp02 = (await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')!.boq![0];
    const renamed = await m.svc.saveBoqItems(me, { woId: 'WO-113', items: [{ ...wp02, code: 'WP-2' }] });
    expect(!renamed.ok && renamed.error).toMatchObject({ code: 'VALIDATION', message: 'WP-02 is on certified Pay app #2; add a new line instead.' });
    const removed = await m.svc.saveBoqItems(me, { woId: 'WO-113', items: [] });
    expect(!removed.ok && removed.error.message).toBe('WP-02 is on certified Pay app #2; add a new line instead.');
    expect((await m.svc.saveBoqItems(me, { woId: 'WO-113', items: [...(await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')!.boq!, { ...wp02, code: 'WP-03', description: 'Second coat' }] })).ok).toBe(true);
  });

  it('reset puts the BOQ and RA-2 back in the first batch, like the work orders', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    await m.svc.saveBoqItems(me, { woId: 'WO-113', items: [] });
    await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' });
    await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-2' });
    const first = await m.svc.resetDemo(me, { from: 0, count: 5 });
    expect(first.ok && first.data.next).toBe(2);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')?.boq?.[0].code).toBe('WP-02');
    expect(await m.store.getRunningBill('WO-113#RA-2')).toMatchObject({ status: 'imported', sample: true, lines: [{ part: 'boq' }, { part: 'labour' }, { part: 'boq', boqCode: 'PL-02' }] });
    // Loading the demo again on a seeded site keeps a certified RA-2.
    await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-2' })).ok).toBe(true);
    await m.svc.seedDemo(me, {});
    expect((await m.store.getRunningBill('WO-113#RA-2'))?.status).toBe('certified');
  });
});

describe('no double billing of a measured area', () => {
  const tagged = (r: Partial<QtyRecord>) => rec({ seq: 7, work: false, unitId: 'A-14-1401', room: 'Hall bath', area: 'bath floor', ...r });

  it('the area tag: optional, plain, short', () => {
    expect(checkArea('')).toEqual({ ok: true });
    expect(checkArea('  bath   floor ')).toEqual({ ok: true, area: 'bath floor' });
    expect(checkArea('x'.repeat(41)).ok).toBe(false);
    expect(checkArea('<b>').ok).toBe(false);
    // One area, however it is typed: lower case, no punctuation, spaces and hyphens collapsed.
    for (const t of ['Bath floor', 'bath-floor', 'Bath  -  Floor.', '(bath) floor', 'BATH_FLOOR'.replace('_', ' ')]) expect(checkArea(t)).toEqual({ ok: true, area: 'bath floor' });
    expect(checkArea('#3').ok && checkArea('#3')).toEqual({ ok: true, area: '3' });
    expect(checkArea('.,()').ok).toBe(false);
  });

  it('tags stored before they were normalised still count as one area', () => {
    const l = quantityLedger([WP02], [tagged({ measuredQty: 40, area: 'Bath-Floor' }), tagged({ issueKey: 'HL-12', measuredQty: 40, area: 'bath floor.' })]);
    expect(l.done).toEqual({ 'WP-02': 40 });
    expect(l.dupes['WP-02']).toEqual([{ qty: 40, on: 'HL-10', issueKey: 'HL-12' }]);
  });

  it('the same unit, room, BOQ code and area tag counts once across punch items; the second says where it was counted', () => {
    const records = [tagged({ measuredQty: 40 }), tagged({ issueKey: 'HL-12', measuredQty: 40, day: '2026-11-27' }), tagged({ issueKey: 'HL-13', measuredQty: 25, area: 'shower wall' })];
    const l = quantityLedger([WP02], records);
    expect(l.done).toEqual({ 'WP-02': 65 });
    expect(l.dupes['WP-02']).toEqual([{ qty: 40, on: 'HL-10', issueKey: 'HL-12' }]);
    // A different room, or no tag at all, is a different piece of work.
    expect(quantityLedger([WP02], [tagged({ measuredQty: 40 }), tagged({ issueKey: 'HL-12', measuredQty: 40, room: 'Master bath' })]).done).toEqual({ 'WP-02': 80 });
    expect(quantityDone([WP02], [rec({ seq: 7, work: false, measuredQty: 40 }), rec({ issueKey: 'HL-12', seq: 7, work: false, measuredQty: 40 })])).toEqual({ 'WP-02': 80 });
  });

  it('an area certified on an earlier bill is not counted again, and the hold says which bill', () => {
    const records = [tagged({ measuredQty: 40 })];
    const before = quantityLedger([WP02], records);
    const key = before.shares['WP-02'][0].key;
    const l = quantityLedger([WP02], records, {}, { [key]: { qty: 40, on: 'Pay app #2' } });
    expect(l.done).toEqual({ 'WP-02': 0 });
    const [b] = reconcile([boqLine], proof(boqProof({ done: l.done, shares: l.shares, dupes: l.dupes })));
    expect(b).toMatchObject({ certifiable: 0, reasons: ['40 sq ft already counted on Pay app #2', '80 sq ft not inspected'] });
  });

  it('a bill line over a duplicate holds it as already counted, and records which areas it certified', () => {
    const l = quantityLedger([WP02], [tagged({ measuredQty: 40 }), tagged({ issueKey: 'HL-12', measuredQty: 40 })]);
    const [b] = reconcile([{ ...boqLine, quantity: 80, amount: 520 }], proof(boqProof({ done: l.done, shares: l.shares, dupes: l.dupes })));
    expect(b).toMatchObject({ certifiable: 40, reasons: ['40 sq ft already counted on HL-10'] });
    expect(b.counted).toEqual([{ key: l.shares['WP-02'][0].key, issueKey: 'HL-10', qty: 40 }]);
  });
});

describe('no double billing (service)', () => {
  it('the engineer tags the area a measure covers; a bad tag is refused', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const bad = await m.svc.measureStep(me, { issueKey: HL10, seq: 7, measuredQty: 40, areaTag: '<script>', demoOverride: true });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    const r = await m.svc.measureStep(me, { issueKey: HL10, seq: 7, measuredQty: 40, areaTag: 'bath floor', demoOverride: true });
    expect(r.ok).toBe(true);
    expect((await m.store.listRecords(HL10)).find((x) => x.seq === 7 && !x.superseded)).toMatchObject({ measuredQty: 40, areaTag: 'bath floor' });
  });

  it('two punch items measuring the same unit, room, BOQ code and area: the bill holds the second as already counted on the first', async () => {
    const m = await bigProject();
    const hl1 = (await m.base.getSnag('HL-1'))!;
    await m.base.putSnag({ ...(await m.base.getSnag('HL-4'))!, unitId: hl1.unitId, room: hl1.room });
    for (const key of ['HL-1', 'HL-4']) for (const r of await m.base.listRecords(key)) if (r.boqCode) await m.base.putRecord({ ...r, boqCode: 'B-000', ...(r.seq === 7 ? { areaTag: 'Bath floor' } : {}) });
    await m.svc.recalcBills(m.me, { woId: 'WO-1' });
    const sheet = await m.svc.runningBillSheet(m.me, { woId: 'WO-1', billNo: 'RA-1' });
    if (!sheet.ok) throw new Error(JSON.stringify(sheet));
    const line = sheet.data.sheet.lines.find((l) => l.boqCode === 'B-000' && l.part === 'boq')!;
    expect(line.reasons).toContain('10 sq ft already counted on HL-1');
    const st = await m.svc.boqStatus(m.me, { woId: 'WO-1' });
    expect(st.ok && st.data.cards.find((c) => c.code === 'B-000')?.boq?.reasons).toContain('10 sq ft already counted on HL-1');
  }, 60_000);
});

