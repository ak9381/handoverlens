// Discrepancies the rules find for the VP: thresholds are constants, every one carries its sources and a question for Rovo.
import { describe, expect, it } from 'vitest';
import { discrepancies, DROP_MIN_CLOSED, DROP_WINDOW_DAYS, WAIT_DAYS } from '../src/core/discrepancy';
import type { ItemFacts, VpInput } from '../src/core/trail';
import type { Discrepancy, HeldLine } from '../src/core/vpTypes';
import type { Snag, WorkOrder } from '../src/core/types';

const NOW = '2026-12-14T12:00:00.000Z';
const daysAgo = (d: number) => new Date(Date.parse(NOW) - d * 86_400_000).toISOString();
const wo = (woId: string, contractorName: string): WorkOrder => ({ woId, contractorName, trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 1, floorTo: 20 });
const snag = (issueKey: string, p: Partial<Snag> = {}): Snag => ({ issueKey, unitId: 'A-01-101', room: 'Bath', discipline: 'electrical', rawText: 'x', state: 'raised', raisedBy: 'qa-1', raisedAt: daysAgo(60), woId: 'W1', ...p });
const stepName = (_p: string, _v: string, stepId: string) => ({ stepNo: Number(stepId.split('#')[1]), name: 'Step' });
const facts = (s: Snag, p: Partial<ItemFacts> = {}): ItemFacts => ({ snag: s, records: [], stepName, proven: 0, total: 0, ...p });
const input = (f: ItemFacts[], lines: HeldLine[] = []): VpInput => ({ facts: f, wos: [wo('W1', 'VoltLine Electric')], lines, overdue: new Set(), now: NOW, weekFrom: '2026-12-14', weekTo: '2026-12-20', currency: 'USD' });
const run = (f: ItemFacts[], p: Partial<Parameters<typeof discrepancies>[0]> = {}) => discrepancies({ input: input(f), waiting: [], headcount: [], ...p });
const rules = (d: Discrepancy[]) => d.map((x) => x.rule);
const KEY = /^[A-Z]+-\d+$/;

/** closed items in the recent window and before, `back` of each come back. */
function closedSet(recent: number, recentBack: number, before: number, beforeBack: number): ItemFacts[] {
  const f: ItemFacts[] = [];
  const add = (prefix: string, n: number, back: number, signedDaysAgo: number) => {
    for (let i = 0; i < n; i++) {
      const k = `${prefix}-${i + 1}`;
      f.push(facts(snag(k, { state: 'closed', signedAt: daysAgo(signedDaysAgo) })));
      if (i < back) f.push(facts(snag(`${prefix}${prefix}-${i + 1}`, { comebackOf: k, raisedAt: daysAgo(1) })));
    }
  };
  add('R', recent, recentBack, 5);
  add('B', before, beforeBack, DROP_WINDOW_DAYS + 10);
  return f;
}

describe('discrepancy rules', () => {
  it('thresholds: 2 days waiting, 30 days and 5 closed for the first time drop', () => {
    expect([WAIT_DAYS, DROP_WINDOW_DAYS, DROP_MIN_CLOSED]).toEqual([2, 30, 5]);
  });

  it('nothing stored, nothing found', () => {
    expect(run([])).toEqual([]);
  });

  it('comebacks at one step: 3 on one failed step in 90 days fires; 2 does not', () => {
    const cb = (k: string) => facts(snag(k, { comebackOf: 'X', raisedAt: daysAgo(10) }), { failed: { stepId: 'MS-WP-03#8', note: 'grout' } });
    expect(run([cb('HL-1'), cb('HL-2')])).toEqual([]);
    const [d] = run([cb('HL-1'), cb('HL-2'), cb('HL-3')]);
    expect(d).toMatchObject({ rule: 'comebacks_at_step', text: 'MS-WP-03 step 8 came back 3 times in 90 days', sources: ['HL-1', 'HL-2', 'HL-3'] });
    expect(d.ask).toBe('Why did MS-WP-03 step 8 come back on HL-1, HL-2 and HL-3, and who decided what on each? Cite the decisions.');
  });

  it('held money grew: the latest pay app holds more than the one before on the same work order', () => {
    const l = (billNo: string, lineNo: number, hold: number): HeldLine => ({ woId: 'WO-113', billNo, label: `Pay app #${billNo.slice(3)}`, lineNo, amount: hold, hold, reasons: [], certified: false });
    const grew = discrepancies({ input: input([], [l('RA-1', 1, 960), l('RA-1', 2, 0), l('RA-2', 1, 2280)]), waiting: [], headcount: [] });
    expect(grew).toEqual([{ rule: 'held_grew', text: 'WO-113 Pay app #2 holds $2,280, up from $960 on Pay app #1', sources: ['WO-113 Pay app #1 line 1', 'WO-113 Pay app #2 line 1'], ask: 'Why does WO-113 Pay app #2 hold $2,280, up from $960 on Pay app #1? Name the lines and their reasons.' }]);
    expect(discrepancies({ input: input([], [l('RA-1', 1, 960), l('RA-2', 1, 500)]), waiting: [], headcount: [] })).toEqual([]);
    expect(discrepancies({ input: input([], [l('RA-1', 1, 960)]), waiting: [], headcount: [] })).toEqual([]);
  });

  it('proven first time dropped: only with 5 or more closed in both periods and a lower share in the last 30 days', () => {
    const [d] = run(closedSet(6, 3, 6, 1));
    expect(d.rule).toBe('first_time_dropped');
    expect(d.text).toBe('VoltLine Electric: 3 of 6 proven first time in the last 30 days, 5 of 6 before');
    expect(d.sources).toHaveLength(12);
    expect(rules(run(closedSet(4, 3, 6, 1)))).toEqual([]);
    expect(rules(run(closedSet(6, 3, 4, 0)))).toEqual([]);
    expect(rules(run(closedSet(6, 1, 6, 1)))).toEqual([]);
  });

  it('crew claimed above the crew count seen on site', () => {
    const [d] = run([], { headcount: [{ issueKey: 'HL-10', seq: 6, claimed: 5, seen: 3, ref: 'WO-113 Pay app #1 line 1' }, { issueKey: 'HL-1', seq: 2, claimed: 2, seen: 2 }] });
    expect(d).toMatchObject({ rule: 'crew_above_headcount', text: 'HL-10 step 6: claimed 5 crew, 3 seen on site', sources: ['HL-10', 'WO-113 Pay app #1 line 1'] });
  });

  it('a crew claim an engineer accepted with a reason is checked: no crew above crew count row', () => {
    expect(rules(run([], { headcount: [{ issueKey: 'HL-10', seq: 6, claimed: 5, seen: 3, accepted: true }] }))).toEqual([]);
  });

  it('waiting on a reviewer fires only after WAIT_DAYS', () => {
    expect(run([], { waiting: [{ issueKey: 'HL-10', what: 'claim on step 6 waits on the costing engineer', since: daysAgo(WAIT_DAYS - 0.5) }] })).toEqual([]);
    const [d] = run([], { waiting: [{ issueKey: 'HL-10', what: 'claim on step 6 waits on the costing engineer', since: daysAgo(WAIT_DAYS + 0.5) }] });
    expect(d).toMatchObject({ rule: 'waiting_review', text: 'HL-10 claim on step 6 waits on the costing engineer', sources: ['HL-10'] });
  });

  it('rules keep the table order; every one has sources and an ask that names its keys; no dashes', () => {
    const cb = (k: string) => facts(snag(k, { comebackOf: 'X', raisedAt: daysAgo(10) }), { failed: { stepId: 'MS-EL-02#5', note: 'patch' } });
    const all = run([...closedSet(6, 3, 6, 1), cb('HL-7'), cb('HL-8'), cb('HL-9')], {
      headcount: [{ issueKey: 'HL-10', seq: 6, claimed: 5, seen: 3 }],
      waiting: [{ issueKey: 'HL-11', what: 'report waits on the site engineer\'s review', since: daysAgo(5) }],
    });
    expect(rules(all)).toEqual(['comebacks_at_step', 'first_time_dropped', 'crew_above_headcount', 'waiting_review']);
    for (const d of all) {
      expect(d.sources.length).toBeGreaterThan(0);
      for (const s of d.sources.filter((x) => KEY.test(x))) expect(d.ask).toContain(s);
    }
    expect(JSON.stringify(all)).not.toMatch(/[–—]/);
  });
});

describe('round 3, K7: the waiting words', () => {
  it('a step waiting on its video check names the site engineer, never a witness', async () => {
    const { WAIT_WORDS } = await import('../src/service/vp');
    expect(WAIT_WORDS.witness_pending.replace('%s', '7')).toBe('video check on step 7 waits on the site engineer');
    expect(Object.values(WAIT_WORDS).some((w) => /witness/i.test(w))).toBe(false);
  });
});
