// The VP gadget's estimate, allowance per trade and days to sign-off (src/core/portfolio.ts).
import { describe, expect, it } from 'vitest';
import { allowanceByTrade, boqTotal, daysByTrade, heldByWo, issuedCharges, openByEngineer, plannedBy, projectEstimate, tradeHealth } from '../src/core/portfolio';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES } from '../src/seed/demodev';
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
  it('held per work order from the pay app lines', () => {
    expect(heldByWo([{ woId: 'W1', hold: 10.5 }, { woId: 'W1', hold: 4 }, { woId: 'W2', hold: 0 }, { woId: 'W3', hold: 7 }])).toEqual({ W1: 14.5, W3: 7 });
  });
  it('trades, then contractors, then work orders: estimate, actual, held and days at every layer, most money at stake first', () => {
    const c = (n: number) => ({ n, text: String(n), sources: [] });
    const now = '2026-12-21T00:00:00Z';
    const TREE = [
      { ...WOS[0], contractorName: 'Aqua', floorFrom: 1, floorTo: 10 },
      { ...WOS[1], contractorName: 'Pipe', floorFrom: 11, floorTo: 20 },
      { ...WOS[2], contractorName: 'Volt' },
      { ...WOS[3], contractorName: 'Air', floorFrom: 1, floorTo: 20 },
    ];
    const rows = tradeHealth({
      wos: TREE, pct: 5, reworkByWo: { W1: 110, W2: 20 }, heldByWo: { W1: 40, W4: 200.5 }, now, planned: { A: 7.5, B: 7.5, C: 1.3 },
      snags: [snag({ issueKey: 'A', signedAt: '2026-12-03T00:00:00Z' }), snag({ issueKey: 'B', woId: 'W2', signedAt: '2026-12-11T00:00:00Z' }), snag({ issueKey: 'C', woId: 'W2', state: 'in_progress' })],
      rollups: [
        { trade: 'Plumbing', contractor: 'Aqua', comebacks: c(2), provenFirstTime: c(1) },
        { trade: 'Plumbing', contractor: 'Pipe', comebacks: c(1), provenFirstTime: c(3) },
        { trade: 'HVAC', contractor: 'Air', comebacks: c(0), provenFirstTime: c(0) },
      ],
    });
    // HVAC holds 200.50, more than Plumbing's 130 rework plus 40 held: it comes first.
    expect(rows.map((r) => r.trade)).toEqual(['HVAC', 'Plumbing', 'Electrical']);
    // Plumbing's days: 2, 10 and 20 (open, counted to now): median 10; planned 7.5, 7.5 and 1.3: median 7.5.
    expect(rows[1]).toMatchObject({ trade: 'Plumbing', boq: 1500, allowance: 75, actual: 130, held: 40, medianDays: 10, plannedDays: 7.5, comebacks: 3, provenFirstTime: 4, contractor: 'Aqua' });
    expect(rows[1].contractors).toEqual([
      { contractor: 'Aqua', boq: 1200, allowance: 60, actual: 110, held: 40, medianDays: 2, plannedDays: 7.5, comebacks: 2, provenFirstTime: 1, wos: [{ woId: 'W1', floors: 'floors 1 to 10', boq: 1200, allowance: 60, actual: 110, held: 40, medianDays: 2, plannedDays: 7.5 }] },
      { contractor: 'Pipe', boq: 300, allowance: 15, actual: 20, held: 0, medianDays: 15, plannedDays: 4.4, comebacks: 1, provenFirstTime: 3, wos: [{ woId: 'W2', floors: 'floors 11 to 20', boq: 300, allowance: 15, actual: 20, held: 0, medianDays: 15, plannedDays: 4.4 }] },
    ]);
    expect(rows[2]).toEqual({ trade: 'Electrical', boq: 500, allowance: 25, actual: 0, held: 0, comebacks: 0, provenFirstTime: 0, contractors: [{ contractor: 'Volt', boq: 500, allowance: 25, actual: 0, held: 0, comebacks: 0, provenFirstTime: 0, wos: [{ woId: 'W3', floors: 'all floors', boq: 500, allowance: 25, actual: 0, held: 0 }] }] });
    // An empty project has no trades.
    expect(tradeHealth({ wos: [], pct: 5, reworkByWo: {}, heldByWo: {}, snags: [], now, planned: {}, rollups: [] })).toEqual([]);
  });
});

describe('planned days: the time estimate', () => {
  it('the procedure page carries a Planned days column that parses back; a page without it parses as before', () => {
    const wp = PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!;
    const meta = { pageId: '1', title: wp.title, version: 1, url: 'u' };
    const r = parseProcedurePage(renderProcedurePage(wp), meta);
    expect(r.ok && r.procedure.steps.map((s) => s.plannedDays)).toEqual([0.5, 1, 0.5, 0.5, 0.5, 2, 1, 1.5]);
    const bare = parseProcedurePage(renderProcedurePage({ ...wp, steps: wp.steps.map(({ plannedDays: _p, ...st }) => st) }), meta);
    expect(bare.ok && bare.procedure.steps.every((s) => s.plannedDays === undefined)).toBe(true);
    const bad = renderProcedurePage(wp).replace('<td>1.5</td></tr>', '<td>soon</td></tr>');
    expect(parseProcedurePage(bad, meta)).toMatchObject({ ok: false, error: 'Step 8: planned days "soon" must be a number of days, like 0.5' });
  });
  it('per key, the median of the items\' planned days; items with no plan are left out', () => {
    const snags = [snag({ issueKey: 'A' }), snag({ issueKey: 'B' }), snag({ issueKey: 'C', woId: 'W3' }), snag({ issueKey: 'D', triage: 'rejected' })];
    expect(plannedBy(snags, { A: 7.5, B: 1.3, D: 9 }, (s) => s.woId)).toEqual({ W1: 4.4 });
  });
});

describe('open punch items by site engineer', () => {
  it('counts each open item for the engineer whose floors hold its unit, most first; none still shows', () => {
    const areas = [{ accountId: 'paula', floorFrom: 1, floorTo: 10 }, { accountId: 'aaron', floorFrom: 11, floorTo: 20 }, { accountId: 'zoe', floorFrom: 21, floorTo: 30 }];
    const snags = [snag({ issueKey: 'A', unitId: 'A-3-301', state: 'raised' }), snag({ issueKey: 'B', unitId: 'A-12-1201', state: 'raised' }), snag({ issueKey: 'C', unitId: 'A-14-1401', state: 'in_progress' }), snag({ issueKey: 'D', unitId: 'A-15-1501', state: 'signed' }), snag({ issueKey: 'E', unitId: 'B-40-4001', state: 'raised' })];
    expect(openByEngineer(snags, areas, (s) => s.state !== 'signed')).toEqual([{ accountId: 'aaron', n: 2, keys: ['B', 'C'] }, { accountId: 'paula', n: 1, keys: ['A'] }, { accountId: 'zoe', n: 0, keys: [] }]);
    expect(openByEngineer(snags, [], () => true)).toEqual([]);
  });
});
