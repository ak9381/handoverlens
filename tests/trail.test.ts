// Trail, contractor roll-up and VP numbers: counted from stored punch items, causes, steps, decisions and pay app lines.
// Hand fixtures; the seeded service values are in tests/vp.test.ts.
import { describe, expect, it } from 'vitest';
import { itemTrail, rollups, vpNumbers, VP_NOTE, type ItemFacts, type VpInput } from '../src/core/trail';
import type { Cited, HeldLine, Trail } from '../src/core/vpTypes';
import type { PayerDraft, Rca, Snag, WorkOrder } from '../src/core/types';

const wo = (woId: string, contractorName: string, discipline = 'plumbing'): WorkOrder => ({ woId, contractorName, trade: discipline === 'plumbing' ? 'Plumbing' : 'Electrical', discipline, tower: 'A', floorFrom: 1, floorTo: 20 });
const snag = (issueKey: string, p: Partial<Snag> = {}): Snag => ({ issueKey, unitId: 'A-01-101', room: 'Bath', discipline: 'plumbing', rawText: 'Leak', state: 'raised', raisedBy: 'qa-1', raisedAt: '2026-11-01T14:00:00.000Z', woId: 'W1', ...p });
const closedOn = (day: string) => ({ state: 'closed' as const, signedAt: `${day}T15:00:00.000Z`, signedBy: 'qa-1' });
const rca = (issueKey: string, causeClass: Rca['causeClass'], status: Rca['status']): Rca => ({ issueKey, method: 'opened up', causeClass, note: '', status, recordedBy: 'ct-1', recordedAt: '2026-11-02T00:00:00.000Z', ...(status === 'confirmed' ? { confirmedBy: 'qa-1' } : {}) });
const payer = (issueKey: string, payerKind: PayerDraft['payerKind'], status: PayerDraft['status'] = 'confirmed'): PayerDraft => ({ issueKey, basis: 'workmanship', payerKind, payer: 'x', explanation: '', status, draftedAt: '2026-11-03T00:00:00.000Z' });
const NAMES: Record<string, string> = { 'MS-WP-03#3': 'Open up and photograph the leak source', 'MS-WP-03#8': 'Lay the mortar bed, retile, grout' };
const stepName = (_p: string, _v: string, stepId: string) => (NAMES[stepId] ? { stepNo: Number(stepId.split('#')[1]), name: NAMES[stepId] } : undefined);
const facts = (s: Snag, p: Partial<ItemFacts> = {}): ItemFacts => ({ snag: s, records: [], stepName, proven: 0, total: 0, ...p });
const line = (issueKey: string | undefined, lineNo: number, hold: number, p: Partial<HeldLine> = {}): HeldLine => ({ woId: 'W1', billNo: 'RA-1', label: 'Pay app #1', lineNo, ...(issueKey ? { issueKey } : {}), amount: hold + 100, hold, reasons: hold ? ['1 step not verified'] : [], certified: false, ...p });
const input = (f: ItemFacts[], p: Partial<VpInput> = {}): VpInput => ({ facts: f, wos: [wo('W1', 'AquaSeal'), wo('W2', 'VoltLine', 'electrical')], lines: [], overdue: new Set(), now: '2026-12-14T12:00:00.000Z', weekFrom: '2026-12-14', weekTo: '2026-12-20', currency: 'USD', ...p });
const keys = (t: Trail | undefined) => t?.items.map((i) => i.issueKey);
const noDash = (x: unknown) => expect(JSON.stringify(x)).not.toMatch(/[–—]/);

describe('item trail', () => {
  it('opened: a comeback beats its source; an owner report is owner; a phone capture is field; else the site engineer', () => {
    const t = itemTrail('B', input([facts(snag('A', closedOn('2026-11-05'))), facts(snag('B', { source: 'tenant', comebackOf: 'A', raisedAt: '2026-11-20T00:00:00.000Z' })), facts(snag('C', { source: 'tenant' })), facts(snag('D', { source: 'field' }))]))!;
    expect(t.items.map((i) => i.opened.kind)).toEqual(['qa', 'comeback']);
    expect(t.items[1].opened).toEqual({ kind: 'comeback', of: 'A', by: 'qa-1', at: '2026-11-20T00:00:00.000Z' });
    expect(itemTrail('C', input([facts(snag('C', { source: 'tenant' }))]))!.items[0].opened.kind).toBe('owner');
    expect(itemTrail('D', input([facts(snag('D', { source: 'field' }))]))!.items[0].opened.kind).toBe('field');
  });

  it('a chain A, B (of A), C (of B) reads A, B, C from any of them', () => {
    const f = [facts(snag('A', closedOn('2026-11-05'))), facts(snag('B', { ...closedOn('2026-11-10'), comebackOf: 'A' })), facts(snag('C', { comebackOf: 'B' }))];
    expect(keys(itemTrail('B', input(f)))).toEqual(['A', 'B', 'C']);
    expect(keys(itemTrail('A', input(f)))).toEqual(['A', 'B', 'C']);
    expect(itemTrail('A', input(f))!.items.map((i) => i.comebacks)).toEqual([['B'], ['C'], []]);
  });

  it('a missing first visit stops with missingOriginal; a cycle stops and never loops', () => {
    const gone = itemTrail('X', input([facts(snag('X', { comebackOf: 'GONE' }))]))!;
    expect(gone.items).toHaveLength(1);
    expect(gone.items[0].missingOriginal).toBe(true);
    const loop = itemTrail('A', input([facts(snag('A', { comebackOf: 'B' })), facts(snag('B', { comebackOf: 'A' }))]))!;
    expect(loop.items.map((i) => i.issueKey).sort()).toEqual(['A', 'B']);
    expect(itemTrail('NOPE', input([]))).toBeUndefined();
  });

  it('cause, failed step, procedure, crew, checkers, money held and who pays per item', () => {
    const a = facts(snag('A', closedOn('2026-11-05')), {
      rca: rca('A', 'workmanship', 'confirmed'),
      plan: { issueKey: 'A', procedureId: 'MS-WP-03', pageId: 'p', pageVersion: '1', proposedBy: 'qa-1', proposalSource: 'seed', status: 'approved', stages: [] },
      records: [{ key: 'A#2#1', issueKey: 'A', seq: 2, attempt: 1, stepId: 'MS-WP-03#2', pinRoom: 'Bath', recordedBy: 'ct-1', recordedAt: '2026-11-03T00:00:00.000Z', pass: true, crew: 2, witnessBy: 'wt-1' }],
      payer: payer('A', 'fixer_own_cost'),
      proven: 8,
      total: 8,
    });
    const b = facts(snag('B', { comebackOf: 'A', raisedAt: '2026-11-25T00:00:00.000Z' }), { failed: { stepId: 'MS-WP-03#8', note: 'Grout cracked again', by: 'qa-1' } });
    const t = itemTrail('B', input([a, b], { lines: [line('A', 3, 450), line('B', 4, 650), line('Z', 5, 99)] }))!;
    expect(t.items[0]).toMatchObject({ cause: { cause: 'workmanship', status: 'confirmed', recordedBy: 'ct-1', confirmedBy: 'qa-1' }, procedure: { procedureId: 'MS-WP-03', version: '1', proven: 8, total: 8 }, contractor: 'AquaSeal', woId: 'W1', crew: ['ct-1'], crewMax: 2, checkers: ['wt-1', 'qa-1'], held: 450, payer: { kind: 'fixer_own_cost', status: 'confirmed' } });
    expect(t.items[1]).toMatchObject({ cause: { cause: 'not_recorded' }, failedStep: { procedureId: 'MS-WP-03', version: '1', stepNo: 8, stepName: 'Lay the mortar bed, retile, grout', note: 'Grout cracked again', by: 'qa-1' }, held: 650, comebackOf: 'A' });
    expect(t.held).toEqual({ n: 1100, text: '$1,100', sources: ['W1 Pay app #1 line 3', 'W1 Pay app #1 line 4'] });
    noDash(t);
  });

  it('triage pending or rejected items are left out of the trail, except the item asked about (its thread waits on the site engineer)', () => {
    const f = [facts(snag('A', closedOn('2026-11-05'))), facts(snag('B', { comebackOf: 'A', triage: 'rejected' })), facts(snag('C', { triage: 'pending' })), facts(snag('D', { comebackOf: 'A', triage: 'pending' }))];
    expect(keys(itemTrail('A', input(f)))).toEqual(['A']);
    expect(keys(itemTrail('C', input(f)))).toEqual(['C']);
    expect(keys(itemTrail('D', input(f)))).toEqual(['A', 'D']);
  });
});

describe('contractor roll-up', () => {
  const build = () => {
    const f: ItemFacts[] = [];
    for (let i = 1; i <= 5; i++) f.push(facts(snag(`A${i}`, closedOn('2026-11-10')), { rca: rca(`A${i}`, 'workmanship', 'confirmed'), payer: payer(`A${i}`, 'fixer_own_cost') }));
    f.push(facts(snag('B1', { comebackOf: 'A1' }), { failed: { stepId: 'MS-WP-03#8', note: 'grout' } }));
    f.push(facts(snag('B2', { comebackOf: 'A2' }), { failed: { stepId: 'MS-WP-03#8', note: 'grout' }, rca: rca('B2', 'workmanship', 'recorded') }));
    f.push(facts(snag('B3', { comebackOf: 'A3' }), { failed: { stepId: 'MS-WP-03#3', note: 'source' } }));
    // Routed to the other contractor: still counts against the one who fixed the first visit.
    f.push(facts(snag('B4', { comebackOf: 'A4', woId: 'W2' })));
    // Found no defect at triage: not a comeback.
    f.push(facts(snag('B5', { comebackOf: 'A5', triage: 'rejected' })));
    f.push(facts(snag('V1', { woId: 'W2', ...closedOn('2026-11-12') })));
    f.push(facts(snag('V2', { woId: 'W2', ...closedOn('2026-11-12') })));
    f.push(facts(snag('V3', { woId: 'W2', comebackOf: 'V1' })));
    return f;
  };

  it('items, closed, proven first time, comebacks by failed step, causes and who pays, in work order order', () => {
    const [aq, volt] = rollups(input(build()));
    expect(aq.contractor).toBe('AquaSeal');
    expect(volt.contractor).toBe('VoltLine');
    expect(aq).toMatchObject({ trade: 'Plumbing', woIds: ['W1'] });
    expect(aq.items).toMatchObject({ n: 8 });
    expect(aq.closed).toEqual({ n: 5, text: '5', sources: ['A1', 'A2', 'A3', 'A4', 'A5'] });
    expect(aq.provenFirstTime).toEqual({ n: 1, text: '1 of 5', sources: ['A5'] });
    expect(aq.comebacks).toMatchObject({ n: 4, sources: ['B1', 'B2', 'B3', 'B4'] });
    expect(aq.comebacks.text).toBe('4 of 5');
    expect(aq.byStep).toEqual([
      { procedureId: 'MS-WP-03', stepNo: 8, stepName: 'Lay the mortar bed, retile, grout', keys: ['B1', 'B2'] },
      { procedureId: 'MS-WP-03', stepNo: 3, stepName: 'Open up and photograph the leak source', keys: ['B3'] },
    ]);
    expect(aq.causes).toEqual([{ cause: 'workmanship', keys: ['A1', 'A2', 'A3', 'A4', 'A5'] }, { cause: 'waiting', keys: ['B2'] }, { cause: 'not_recorded', keys: ['B1', 'B3'] }]);
    expect(aq.payers).toEqual([{ kind: 'fixer_own_cost', status: 'confirmed', keys: ['A1', 'A2', 'A3', 'A4', 'A5'] }]);
    expect(volt.provenFirstTime.text).toBe('1 of 2');
    expect(volt.comebacks.text).toContain('1 of 2');
  });

  it('the same contractor across buildings: its items and the comebacks against it, per building', () => {
    const f = build().map((x) => (['A2', 'B1', 'B2'].includes(x.snag.issueKey) ? { ...x, snag: { ...x.snag, unitId: 'B-03-301' } } : x));
    const [aq] = rollups(input(f));
    expect(aq.buildings).toEqual([
      { building: 'A', items: aq.items.sources.filter((k) => !['A2', 'B1', 'B2'].includes(k)), comebacks: ['B3', 'B4'] },
      { building: 'B', items: ['A2', 'B1', 'B2'], comebacks: ['B1', 'B2'] },
    ]);
  });

  it('nothing closed: "none closed", and the order follows the work orders even when a later one has more items', () => {
    const f = [facts(snag('V1', { woId: 'W2' })), facts(snag('V2', { woId: 'W2' }))];
    const out = rollups(input(f, { wos: [wo('W2', 'VoltLine', 'electrical'), wo('W1', 'AquaSeal')] }));
    expect(out.map((r) => r.contractor)).toEqual(['VoltLine', 'AquaSeal']);
    expect(out[0].provenFirstTime.text).toBe('none proven yet');
  });

  it('held sums the work orders\' pay app lines; recommended while a line is not certified; "no pay app" without lines', () => {
    const lines = [line('A1', 1, 450), line(undefined, 2, 200), line(undefined, 1, 0, { woId: 'W2', certified: true })];
    const [aq, volt] = rollups(input(build(), { lines }));
    expect(aq.held).toEqual({ n: 650, text: '$650', sources: ['W1 Pay app #1 line 1', 'W1 Pay app #1 line 2'], recommended: true });
    expect(volt.held).toEqual({ n: 0, text: '$0', sources: [], recommended: false });
    const none = rollups(input(build()))[0].held;
    expect(none).toEqual({ n: 0, text: 'no pay app yet', sources: [], recommended: false });
  });
});

describe('VP numbers', () => {
  it('open, overdue, proven this week, proven first time, comebacks, held and back-charges, each with its keys', () => {
    const f = [
      facts(snag('A', closedOn('2026-12-15')), { payer: payer('A', 'back_charge') }),
      facts(snag('B', closedOn('2026-12-01')), { payer: payer('B', 'paid_variation') }),
      facts(snag('C', { comebackOf: 'B' }), { payer: payer('C', 'fixer_own_cost', 'draft') }),
      facts(snag('D')),
      facts(snag('P', { triage: 'pending' })),
    ];
    const n = vpNumbers(input(f, { overdue: new Set(['D', 'P']), lines: [line('C', 1, 650)] }));
    // Open is the status word: nothing started, an owner report waiting on triage included (the Overview's Open tile).
    expect(n.open).toEqual({ n: 3, text: '3', sources: ['C', 'D', 'P'] });
    expect(n.overdue).toEqual({ n: 1, text: '1', sources: ['D'] });
    expect(n.provenThisWeek).toEqual({ n: 1, text: '1', sources: ['A'] });
    expect(n.provenFirstTime).toEqual({ n: 1, text: '1 of 2', sources: ['A'] });
    expect(n.comebacks).toMatchObject({ n: 1, sources: ['C'] });
    expect(n.held).toEqual({ n: 650, text: '$650', sources: ['W1 Pay app #1 line 1'], recommended: true });
    expect(n.backCharges).toEqual({ n: 2, text: '2', sources: ['A', 'C'] });
  });

  it('proven this week counts the site day of the sign-off, not its UTC date', () => {
    // Chicago: 03:00 UTC on Dec 14 is Sunday Dec 13 (last week); 03:00 UTC on Dec 21 is Sunday Dec 20 (this week).
    const f = [facts(snag('E', { state: 'closed', signedAt: '2026-12-14T03:00:00.000Z', signedBy: 'qa-1' })), facts(snag('F', { state: 'closed', signedAt: '2026-12-21T03:00:00.000Z', signedBy: 'qa-1' }))];
    expect(vpNumbers(input(f, { timeZone: 'America/Chicago' })).provenThisWeek.sources).toEqual(['F']);
    expect(vpNumbers(input(f)).provenThisWeek.sources).toEqual(['E']);
  });

  it('an empty project: every number is 0, nothing is NaN', () => {
    const n = vpNumbers(input([]));
    for (const c of Object.values(n) as Cited[]) expect(c.n).toBe(0);
    expect(n.provenFirstTime.text).toBe('none proven yet');
    expect(JSON.stringify(n)).not.toMatch(/null|NaN/);
    expect(JSON.stringify(rollups(input([])))).not.toMatch(/null|NaN/);
  });

  it('the note says how it is counted, with no dashes', () => {
    expect(VP_NOTE).toMatch(/^Counted from punch items/);
    expect(VP_NOTE).toContain("SmartSnagFix's recommendation");
    noDash(VP_NOTE);
    noDash(rollups(input([facts(snag('A', closedOn('2026-11-01')))])));
  });
});
