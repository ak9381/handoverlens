import { describe, expect, it } from 'vitest';
import { FILTER_WORD, contractorsLens, crewLens, filterSentence, filterUnits, floorSentence, floorSums, ownersLens, scheduleLens, tradesOf } from '../static/building/src/sheetMath';

const s = (issueKey: string, extra: Record<string, unknown> = {}) => ({ issueKey, state: 'raised' as const, bucket: 'open' as const, discipline: 'plumbing', source: 'qa', ...extra });
const units = [
  { unitId: 'A-14-1401', floor: 14, flat: '1401', snags: [s('HL-10', { severity: 'urgent' }), s('HL-11', { discipline: 'electrical', source: 'tenant', comeback: true })] },
  { unitId: 'A-14-1402', floor: 14, flat: '1402', snags: [s('HL-12', { state: 'signed', bucket: 'verified' })] },
  { unitId: 'A-12-1204', floor: 12, flat: '1204', snags: [s('HL-3', { severity: 'cosmetic' }), s('HL-4', { source: 'tenant', triage: 'rejected' })] },
];
const ctx = { late: [{ issueKey: 'HL-3', unitId: 'A-12-1204', daysLate: 6 }], legalUnits: new Set(['A-14-1402']) };

describe('the sheet filters: matching units solid, the rest ghosted', () => {
  it('All with no trade ghosts nothing', () => expect(filterUnits(units, 'all', ctx)).toBeNull());
  it('each filter keeps its units', () => {
    expect([...filterUnits(units, 'urgent', ctx)!]).toEqual(['A-14-1401']);
    expect([...filterUnits(units, 'cosmetic', ctx)!]).toEqual(['A-12-1204']);
    expect([...filterUnits(units, 'overdue', ctx)!]).toEqual(['A-12-1204']);
    expect([...filterUnits(units, 'legal', ctx)!]).toEqual(['A-14-1402']);
    expect([...filterUnits(units, 'rework', ctx)!]).toEqual(['A-14-1401']);
    // A turned-down owner report is no punch item.
    expect([...filterUnits(units, 'owner', ctx)!]).toEqual(['A-14-1401']);
    expect([...filterUnits(units, 'money', ctx)!]).toEqual([]);
    expect([...filterUnits(units, 'money', { ...ctx, heldUnits: new Set(['A-12-1204']) })!]).toEqual(['A-12-1204']);
  });
  it('Handed back keeps the units where the crew handed an item back (lane F2)', () => {
    const back = [...units, { unitId: 'A-03-301', floor: 3, flat: '301', snags: [s('HL-20', { handBack: 'access' })] }, { unitId: 'A-03-302', floor: 3, flat: '302', snags: [s('HL-21', { handBack: 'notOurs', triage: 'rejected' })] }];
    expect([...filterUnits(back, 'handback', ctx)!]).toEqual(['A-03-301']);
    expect(FILTER_WORD.handback).toBe('Handed back');
    expect(filterSentence('handback', 1)).toBe('1 unit has an item the crew handed back.');
  });
  it('a trade narrows the filter', () => {
    expect([...filterUnits(units, 'all', { ...ctx, trade: 'electrical' })!]).toEqual(['A-14-1401']);
    expect([...filterUnits(units, 'overdue', { ...ctx, trade: 'electrical' })!]).toEqual([]);
    expect(tradesOf(units)).toEqual(['electrical', 'plumbing']);
  });
  it('names the filters in site words (spec 6)', () => {
    expect([FILTER_WORD.overdue, FILTER_WORD.rework]).toEqual(['Late', 'Came back']);
    expect(filterSentence('overdue', 2)).toBe('2 units have a late item.');
  });
  it('says the count in a sentence', () => {
    expect(filterSentence('urgent', 1)).toBe('1 unit has a critical item.');
    expect(filterSentence('owner', 2, 'plumbing')).toBe('2 units have an owner report in Plumbing.');
  });
});

describe('the lenses: one sentence with a baseline each', () => {
  it('Schedule', () => {
    expect(scheduleLens([])).toEqual({ paint: {}, sentence: 'No item is late.' });
    const l = scheduleLens([{ issueKey: 'a', unitId: 'u1', daysLate: 2 }, { issueKey: 'b', unitId: 'u2', daysLate: 6 }]);
    expect(l.sentence).toBe('2 items are late, the oldest by 6 days.');
    expect(l.paint).toEqual({ u1: 'some', u2: 'many' });
  });
  it('Owners', () => {
    expect(ownersLens(units)).toEqual({ paint: { 'A-14-1401': 'many' }, sentence: '1 owner report is not proven yet, 1 says a fix did not hold.' });
  });
  it('Crew', () => {
    const c = crewLens([{ unitId: 'A-14-1401', crewClaimed: 5, crewAllowed: 2, crewOver: 3, status: 'waiting', withheldAmount: 960 }, { unitId: 'A-12-1204', status: 'accepted', withheldAmount: 640 }], (id) => id.slice(-4));
    expect(c.sentence).toBe('Unit 1401 claims 5 crew where the step allows 2.');
    expect(c.paint).toEqual({ 'A-14-1401': 'many', 'A-12-1204': 'some' });
    expect([...c.held].sort()).toEqual(['A-12-1204', 'A-14-1401']);
    expect(crewLens([], (x) => x).sentence).toBe('No crew claim is over what its step allows.');
  });
  it('a floor adds up', () => {
    const f = floorSums(units, 14, ctx.late, ctx.legalUnits);
    expect([f.open, f.fixing, f.proven, f.back, f.late, f.legal]).toEqual([2, 0, 1, 1, 0, 1]);
    expect(floorSentence(14, f, '$960')).toBe('Floor 14 has 2 items left and $960 held.');
    expect(floorSentence(20, floorSums(units, 20, [], new Set()))).toBe('Floor 20 has no item left.');
  });
});

describe('the Contractors lens: who holds which floors, and what waits on each', () => {
  const wos = [
    { woId: 'WO-114', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', floorFrom: 1, floorTo: 10 },
    { woId: 'WO-113', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', floorFrom: 11, floorTo: 20 },
    { woId: 'WO-121', contractorName: 'VoltLine Electric', trade: 'Electrical', floorFrom: 1, floorTo: 20 },
    { woId: 'WO-131', contractorName: 'AirFlow MEP', trade: 'HVAC', floorFrom: 1, floorTo: 20 },
  ];
  const aq = (k: string, extra: Record<string, unknown> = {}) => s(k, { woId: 'WO-113', ...extra });
  const cu = [
    { unitId: 'A-14-1401', floor: 14, flat: '1401', snags: [aq('HL-10'), aq('HL-11'), aq('HL-12', { state: 'chain_complete', bucket: 'fixing' })] },
    { unitId: 'A-14-1402', floor: 14, flat: '1402', snags: [aq('HL-13', { state: 'signed', bucket: 'verified' })] },
    { unitId: 'A-07-0701', floor: 7, flat: '0701', snags: [aq('HL-4', { woId: 'WO-114' }), s('HL-5', { woId: 'WO-121', discipline: 'electrical' })] },
    // An owner report still in triage is not the contractor's yet.
    { unitId: 'A-03-0301', floor: 3, flat: '0301', snags: [aq('HL-20', { woId: 'WO-114', source: 'tenant', triage: 'pending' })] },
    { unitId: 'A-05-0501', floor: 5, flat: '0501', snags: [s('HL-30', { woId: 'WO-131', state: 'signed', bucket: 'verified' })] },
  ];
  it('merges split work orders into one row', () => {
    const l = contractorsLens(cu, wos, null);
    expect(l.rows.find((r) => r.name === 'AquaSeal Contractors')?.spans).toEqual([[1, 10], [11, 20]]);
    expect(l.rows.filter((r) => r.name === 'AquaSeal Contractors')).toHaveLength(1);
  });
  it('picks the row with the most waiting, counts it per floor and paints its units', () => {
    const l = contractorsLens(cu, wos, null);
    expect(l.rows.map((r) => [r.name, r.waiting, r.withSite])).toEqual([['AquaSeal Contractors', 3, 1], ['VoltLine Electric', 1, 0], ['AirFlow MEP', 0, 0]]);
    expect(l.picked).toBe('AquaSeal Contractors');
    expect(l.counts).toEqual({ 14: 2, 7: 1 });
    expect(l.paint['A-14-1401']).toBe('many');
    expect(l.paint['A-07-0701']).toBe('some');
    // Nothing waits on AquaSeal there: clear, never green.
    expect(l.paint['A-14-1402']).toBe('clear');
    expect(l.solid?.has('A-05-0501')).toBe(true);
    expect(l.sentence).toBe('AquaSeal Contractors holds floors 1 to 20 for plumbing. 3 items wait on it.');
    // The oldest item waiting on it (the lowest key).
    expect(l.lead).toEqual({ unitId: 'A-07-0701', issueKey: 'HL-4' });
  });
  it('one item waits', () => {
    expect(contractorsLens(cu, wos, 'VoltLine Electric').sentence).toBe('VoltLine Electric holds floors 1 to 20 for electrical. 1 item waits on it.');
  });
  it('with nothing waiting: a quiet sentence and clear units, never a blank tower', () => {
    const l = contractorsLens(cu, wos, 'AirFlow MEP');
    expect(l.sentence).toBe('AirFlow MEP has nothing waiting on floors 1 to 20.');
    expect(l.counts).toEqual({});
    expect(l.lead).toBeNull();
    expect(Object.values(l.paint).every((t) => t === 'clear')).toBe(true);
    expect(l.solid?.size).toBe(cu.length);
  });
  it('a contractor on part of the tower: the other floors go to glass', () => {
    const l = contractorsLens(cu, [{ woId: 'WO-9', contractorName: 'Low Co', trade: 'Finishes', floorFrom: 1, floorTo: 7 }, { woId: 'WO-8', contractorName: 'Low Co', trade: 'Finishes', floorFrom: 12, floorTo: 12 }], 'Nobody');
    expect(l.picked).toBe('Low Co');
    expect([...l.solid!].sort()).toEqual(['A-03-0301', 'A-05-0501', 'A-07-0701']);
    expect(l.sentence).toBe('Low Co has nothing waiting on floors 1 to 7 and 12.');
  });
  it('no work orders', () => {
    const l = contractorsLens(cu, [], null);
    expect([l.rows, l.picked, l.solid, l.sentence]).toEqual([[], null, null, 'No work order names a contractor yet.']);
  });
});
