// The VP gadget's estimate, allowance per trade and days to sign-off (src/core/portfolio.ts).
import { describe, expect, it } from 'vitest';
import { allowanceByTrade, boqTotal, daysByTrade, issuedCharges, projectEstimate, tradeHealth } from '../src/core/portfolio';
import type { Snag } from '../src/core/types';
import type { LedgerEntry } from '../src/core/ledger';

const line = (contractQty: number, rate?: number) => ({ code: 'X-1', description: 'x', unit: 'sq ft', contractQty, ...(rate !== undefined ? { rate } : {}) });
const WOS = [
  { woId: 'W1', trade: 'Plumbing', boq: [line(100, 10), line(50, 4)] }, // 1,200
  { woId: 'W2', trade: 'Plumbing', boq: [line(10, 30)] }, // 300
  { woId: 'W3', trade: 'Electrical', boq: [line(500, 1), line(999)] }, // 500, the no-rate line adds nothing
  { woId: 'W4', trade: 'HVAC' }, // no BOQ
];
const snag = (o: Partial<Snag>): Snag => ({ issueKey: 'HL-1', unitId: 'A-1-101', room: 'Bath', discipline: 'plumbing', rawText: 'x', state: 'signed', raisedBy: 'q', raisedAt: '2026-12-01T00:00:00Z', woId: 'W1', ...o }) as Snag;

describe('estimate and allowance', () => {
  it('sums contract quantity x rate, skipping a line with no rate and a work order with no BOQ', () => {
    expect(boqTotal(WOS[0])).toBe(1200);
    expect(boqTotal(WOS[2])).toBe(500);
    expect(boqTotal(WOS[3])).toBe(0);
    expect(projectEstimate(WOS)).toBe(2000);
  });
  it('splits the allowance by each trade\'s BOQ share', () => {
    expect(allowanceByTrade(WOS, 5)).toEqual({ total: 2000, allowance: 100, pct: 5, trades: [{ trade: 'Plumbing', boq: 1500, allowance: 75 }, { trade: 'Electrical', boq: 500, allowance: 25 }, { trade: 'HVAC', boq: 0, allowance: 0 }] });
  });
  it('an empty project has no estimate and no allowance', () => {
    expect(allowanceByTrade([], 5)).toEqual({ total: 0, allowance: 0, pct: 5, trades: [] });
    expect(allowanceByTrade([WOS[3]], 5).trades).toEqual([{ trade: 'HVAC', boq: 0, allowance: 0 }]);
  });
});

describe('days to sign-off', () => {
  const now = '2026-12-21T00:00:00Z';
  it('takes the median per trade; an open item counts to now', () => {
    const snags = [
      snag({ signedAt: '2026-12-03T00:00:00Z' }), // 2
      snag({ signedAt: '2026-12-11T00:00:00Z' }), // 10
      snag({ state: 'in_progress' }), // open: 20
      snag({ woId: 'W3', signedAt: '2026-12-04T12:00:00Z' }), // 3.5
      snag({ woId: 'W3', signedAt: '2026-12-08T12:00:00Z' }), // 7.5
    ];
    expect(daysByTrade(snags, WOS, now)).toEqual({ Plumbing: 10, Electrical: 5.5 });
  });
  it('leaves out rejected, pending and no-defect items, and items on no known work order', () => {
    const snags = [snag({ triage: 'rejected' }), snag({ triage: 'pending' }), snag({ state: 'no_defect' }), snag({ woId: 'W9' })];
    expect(daysByTrade(snags, WOS, now)).toEqual({});
  });
});

describe('back charges and trade rows', () => {
  it('counts issued charges only', () => {
    const e = (charge?: LedgerEntry['charge']) => ({ issueKey: 'HL-1', charge }) as LedgerEntry;
    expect(issuedCharges([e({ amount: 250.5, draftedBy: 'b', draftedAt: 'x', issuedBy: 'b', issuedAt: 'y' }), e({ amount: 900, draftedBy: 'b', draftedAt: 'x' }), e()])).toBe(250.5);
  });
  it('puts rework, held, days, the record and the contractor on each trade, most money at stake first', () => {
    const c = (n: number) => ({ n, text: String(n), sources: [] });
    const h = (n: number) => ({ ...c(n), recommended: true });
    const rows = tradeHealth(allowanceByTrade(WOS, 5).trades, [{ trade: 'Plumbing', n: 110 }], { Plumbing: 10 }, 30, [
      { trade: 'Plumbing', contractor: 'AquaSeal', comebacks: c(2), provenFirstTime: c(1), held: h(40) },
      { trade: 'Plumbing', contractor: 'Other', comebacks: c(1), provenFirstTime: c(3), held: h(0) },
      { trade: 'HVAC', contractor: 'Air', comebacks: c(0), provenFirstTime: c(0), held: h(200.5) },
    ]);
    // HVAC holds 200.50, more than Plumbing's 110 rework plus 40 held: it comes first.
    expect(rows.map((r) => r.trade)).toEqual(['HVAC', 'Plumbing', 'Electrical']);
    expect(rows[1]).toEqual({ trade: 'Plumbing', boq: 1500, allowance: 75, actual: 110, held: 40, medianDays: 10, targetDays: 30, comebacks: 3, provenFirstTime: 4, contractor: 'AquaSeal' });
    expect(rows[2]).toEqual({ trade: 'Electrical', boq: 500, allowance: 25, actual: 0, held: 0, targetDays: 30, comebacks: 0, provenFirstTime: 0 });
  });
});
