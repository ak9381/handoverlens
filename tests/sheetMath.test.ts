import { describe, expect, it } from 'vitest';
import { FILTER_WORD, crewLens, filterSentence, filterUnits, floorSentence, floorSums, ownersLens, scheduleLens, tradesOf } from '../static/building/src/sheetMath';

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
    expect(ownersLens(units)).toEqual({ paint: { 'A-14-1401': 'many' }, sentence: '1 owner report is open, 1 says a fix did not hold.' });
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
    expect(floorSentence(14, f, '$960')).toBe('Floor 14 has 2 open items and $960 held.');
    expect(floorSentence(20, floorSums(units, 20, [], new Set()))).toBe('Floor 20 has no open item.');
  });
});
