// Retainage per floor (beats Procore Pay, where retention is released on the pay app with no tie to punch proof): the
// math against the Texas rule pack, release gated per floor on proven items, a comeback holds the floor again, only the
// billing engineer releases, and a second release moves nothing.
import { describe, expect, it } from 'vitest';
import { blockersOn, floorOf, releaseCheck, retainageLine, retainagePct, sheetRetention, woRetention, type RetainItem } from '../src/core/retention';
import { cumulative, buildSheet, type CertSheet, type ReconLine } from '../src/core/runningBill';
import { rulesFor, TX_RETAINAGE } from '../src/core/rules';
import { makeService } from './helpers';

const WO = { woId: 'WO-121', contractor: 'VoltLine Electric', trade: 'Electrical' };
const line = (no: number, issueKey: string | undefined, certifiedAmount: number): ReconLine =>
  ({ no, description: `line ${no}`, quantity: 1, unit: 'item', amount: certifiedAmount, ...(issueKey ? { issueKey } : {}), kind: 'item', proven: 1, certifiable: 1, difference: 0, reasons: [], unitRate: certifiedAmount, certifiableAmount: certifiedAmount, certified: 1, certifiedAmount, holdAmount: 0 }) as ReconLine;
function sheet(billNo: string, lines: ReconLine[], pct: number): CertSheet {
  const s = buildSheet({ woId: WO.woId, contractor: WO.contractor, billNo, currency: 'USD' }, lines);
  return { ...s, cumulative: cumulative(s, [], [], pct) };
}
const items = (over: Partial<Record<string, Partial<RetainItem>>> = {}): RetainItem[] => ([
  { issueKey: 'HL-5', unitId: 'A-05-0504', state: 'closed' },
  { issueKey: 'HL-9', unitId: 'A-09-0903', state: 'closed' },
  { issueKey: 'HL-30', unitId: 'A-09-0901', state: 'closed' },
] as RetainItem[]).map((i) => ({ ...i, ...over[i.issueKey] }));

describe('the rule pack', () => {
  it('Texas claims 10% with its statute and link; California claims no default; the work order wins, 0 included', () => {
    expect(rulesFor('US-TX').retainage).toBe(TX_RETAINAGE);
    expect(TX_RETAINAGE).toMatchObject({ pct: 10, daysAfterCompletion: 30, url: 'https://statutes.capitol.texas.gov/Docs/PR/htm/PR.53.htm' });
    expect(TX_RETAINAGE.source).toMatch(/§53\.101/);
    expect(TX_RETAINAGE.note).toMatch(/^Indicative, not legal advice\./);
    expect(rulesFor('US-CA').retainage?.pct).toBeUndefined();
    expect(retainagePct(undefined, 10)).toBe(10);
    expect(retainagePct(5, 10)).toBe(5);
    expect(retainagePct(0, 10)).toBe(0);
    expect(retainagePct(undefined, undefined)).toBe(0);
  });
});

describe('retainage math', () => {
  it('each floor holds the pay app\'s percentage of what it certified there; the floors sum to the sheet\'s retainage', () => {
    const s = sheet('RA-1', [line(1, 'HL-5', 1350), line(2, 'HL-9', 1100)], 10);
    expect(s.cumulative?.retention).toBe(245);
    const by = sheetRetention(s, (k) => items().find((i) => i.issueKey === k)?.unitId);
    expect(Object.fromEntries(by)).toEqual({ 'A-05': 135, 'A-09': 110 });
  });
  it('odd cents: the shares still sum to the sheet exactly; a line with no item is held off the floors', () => {
    const s = sheet('RA-2', [line(1, 'HL-5', 333.33), line(2, 'HL-9', 333.33), line(3, undefined, 333.34)], 7.5);
    const by = sheetRetention(s, (k) => items().find((i) => i.issueKey === k)?.unitId);
    expect([...by.values()].reduce((n, x) => n + x, 0)).toBeCloseTo(s.cumulative!.retention, 2);
    expect(by.get('')).toBeGreaterThan(0);
    const r = woRetention(WO, [s], items(), []);
    expect(r.loose).toBe(by.get(''));
    expect(r.held).toBe(s.cumulative!.retention);
  });
  it('accumulates over certified pay apps, less what was released', () => {
    const r = woRetention(WO, [sheet('RA-1', [line(1, 'HL-5', 1000)], 10), sheet('RA-2', [line(1, 'HL-5', 500)], 10)], items(), [{ floor: 'A-05', amount: 100, by: 'x', at: '2026-12-01', items: ['HL-5'] }]);
    expect(r).toMatchObject({ bills: ['RA-1', 'RA-2'], retained: 150, released: 100, held: 50, releasable: 50, pct: 10 });
  });
  it('floorOf reads the tower and floor from the unit id', () => {
    expect(floorOf('A-12-1204')).toEqual({ floor: 'A-12', level: 12 });
    expect(floorOf('weird')).toBeUndefined();
  });
});

describe('release gating per floor', () => {
  const s = sheet('RA-1', [line(1, 'HL-5', 1350), line(2, 'HL-9', 1100)], 10);
  it('a floor where every item is proven is releasable; one with an open item names it', () => {
    const r = woRetention(WO, [s], items({ 'HL-30': { state: 'in_progress' } }), []);
    expect(r.floors.map((f) => [f.floor, f.state, f.held])).toEqual([['A-05', 'releasable', 135], ['A-09', 'held', 110]]);
    expect(r.floors[1].blockers).toEqual([{ issueKey: 'HL-30', why: 'open', unitId: 'A-09-0901' }]);
    expect(releaseCheck(r, 'A-05')).toEqual({ ok: true, amount: 135, already: false, items: ['HL-5'] });
    expect(releaseCheck(r, 'A-09')).toMatchObject({ ok: false, code: 'INVALID_STATE', message: '$110 on floor 9 stays held: HL-30 is open.' });
    expect(releaseCheck(r, 'A-07')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
  it('a comeback holds the floor again, named as what came back after what; it wins over the same item listed open', () => {
    const its = [...items({ 'HL-9': { comebacks: [{ issueKey: 'HL-25', done: false }] } }), { issueKey: 'HL-25', unitId: 'A-09-0903', state: 'raised' as const }];
    expect(blockersOn('A-09', its)).toEqual([{ issueKey: 'HL-25', why: 'came_back', of: 'HL-9', unitId: 'A-09-0903' }]);
    const r = woRetention(WO, [s], its, []);
    expect(r.floors.find((f) => f.floor === 'A-09')?.state).toBe('held');
    // Proven again: the floor opens.
    const fixed = its.map((i) => (i.issueKey === 'HL-25' ? { ...i, state: 'closed' as const } : i.issueKey === 'HL-9' ? { ...i, comebacks: [{ issueKey: 'HL-25', done: true }] } : i));
    expect(woRetention(WO, [s], fixed, []).floors.find((f) => f.floor === 'A-09')?.state).toBe('releasable');
  });
  it('a released floor reads released and a second release moves nothing', () => {
    const r = woRetention(WO, [s], items(), [{ floor: 'A-05', amount: 135, by: 'x', at: 't', items: ['HL-5'] }]);
    expect(r.floors.find((f) => f.floor === 'A-05')).toMatchObject({ state: 'released', held: 0, released: 135 });
    expect(releaseCheck(r, 'A-05')).toEqual({ ok: true, amount: 0, already: true, items: ['HL-5'] });
  });
  it('the line for Rovo and the VP: amounts and blockers, no rate', () => {
    const its = [...items({ 'HL-9': { comebacks: [{ issueKey: 'HL-25', done: false }] } }), { issueKey: 'HL-25', unitId: 'A-09-0903', state: 'raised' as const }];
    expect(retainageLine(woRetention(WO, [s], its, []))).toBe('VoltLine Electric, WO-121: retainage $245 held (10% of certified work). Floor 5: $135 can be released, every item proven. Floor 9: $110 held, HL-25 came back after HL-9.');
  });
});

describe('the service: the demo, release by the approver only, once', () => {
  const me = { accountId: 'akash' };
  async function demo() {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    return m;
  }
  it('the demo holds VoltLine\'s retainage on floor 20 (releasable) and floor 11 (an item still open)', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const r = await m.svc.retainage(me);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.canRelease).toBe(true);
    expect(r.data.note).toMatch(/^Indicative, not legal advice\./);
    expect(r.data.url).toBe(TX_RETAINAGE.url);
    const wo = r.data.workorders.find((w) => w.woId === 'WO-122')!;
    expect(wo).toMatchObject({ retained: 180, held: 180, releasable: 135, pct: 10 });
    expect(wo.floors.map((f) => [f.floor, f.state, f.held])).toEqual([['A-20', 'releasable', 135], ['A-11', 'held', 45]]);
    expect(wo.floors[1].blockers).toEqual([expect.objectContaining({ why: 'open', unitId: 'A-11-1103' })]);
    expect(wo.line).toMatch(/^VoltLine Electric, WO-122: retainage \$180 held \(10% of certified work\)\. Floor 20: \$135 can be released, every item proven\. Floor 11: \$45 held, HL-\d+ is open\.$/);
    // Nothing else retained yet: WO-113's pay apps are not certified.
    expect(r.data.workorders.map((w) => w.woId)).toEqual(['WO-122']);
  });
  it('The site engineer, the VP and a contractor are refused; the approver releases once; a held floor is refused with its blockers', async () => {
    const m = await demo();
    // Not a Jira admin: the acting role alone decides.
    m.jira.admins = new Set();
    for (const role of ['qa', 'vp'] as const) {
      await m.svc.setActingRole(me, { role });
      const no = await m.svc.releaseRetainage(me, { woId: 'WO-122', floor: 'A-20' });
      expect(no.ok || no.error.code).toBe('FORBIDDEN_ROLE');
    }
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    const c = await m.svc.releaseRetainage(me, { woId: 'WO-122', floor: 'A-20' });
    expect(c.ok || c.error.code).toBe('FORBIDDEN_ROLE');
    await m.svc.setActingRole(me, { role: 'approver' });
    const held = await m.svc.releaseRetainage(me, { woId: 'WO-122', floor: 'A-11' });
    expect(held.ok || held.error).toMatchObject({ code: 'INVALID_STATE', message: expect.stringMatching(/^\$45 on floor 11 stays held: HL-\d+ is open\.$/) });
    expect((await m.svc.releaseRetainage(me, { woId: 'WO-122', floor: 'nonsense' })).ok).toBe(false);
    const first = await m.svc.releaseRetainage(me, { woId: 'WO-122', floor: 'a-20' });
    expect(first.ok && first.data).toMatchObject({ floor: 'A-20', amount: 135, already: false });
    const again = await m.svc.releaseRetainage(me, { woId: 'WO-122', floor: 'A-20' });
    expect(again.ok && again.data).toMatchObject({ amount: 0, already: true });
    const audit = (await m.store.listAudit('bill:WO-122')).filter((e) => e.action === 'retainage_released');
    expect(audit).toHaveLength(1);
    const after = await m.svc.retainage(me);
    expect(after.ok && after.data.workorders[0]).toMatchObject({ released: 135, held: 45, releasable: 0 });
  });
  it('the work order\'s own retainage wins over the pack: 0 means none on new pay apps', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const sheet = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(sheet.ok && sheet.data.sheet.cumulative?.retentionPct).toBe(10);
    expect((await m.svc.saveRates(me, { woId: 'WO-113', labourRate: 320, retentionPct: 0 })).ok).toBe(true);
    const none = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(none.ok && none.data.sheet.cumulative).toMatchObject({ retentionPct: 0, retention: 0 });
    const rates = await m.svc.getRates(me);
    expect(rates.ok && rates.data.retainageDefault).toBe(10);
    expect(rates.ok && rates.data.workorders.find((w) => w.woId === 'WO-113')?.retentionPct).toBe(0);
  });
});

describe('the pay app statement and its CSV carry the retainage', () => {
  it('two rows under the lines: retainage held and net; the Rovo summary ends with them', async () => {
    const { sheetCsv, sheetSummary } = await import('../src/core/runningBill');
    const s = sheet('RA-1', [line(1, 'HL-5', 1350), line(2, 'HL-9', 1100)], 10);
    const rows = sheetCsv(s).trim().split('\r\n');
    expect(rows.at(-2)).toBe('Pay app #1,WO-121,VoltLine Electric,Retainage,Retainage 10% held from the certified amount,,,,,,,,,,,,,,245,,,USD,,,');
    expect(rows.at(-1)).toBe('Pay app #1,WO-121,VoltLine Electric,Net,Net this pay app after retainage,,,,,,,,,,,,,,2205,,,USD,,,');
    expect(rows.every((r) => r.split(',').length >= 25)).toBe(true);
    expect(sheetSummary(s, 'certified')).toMatch(/ Nothing held\. Retainage 10% \$245, net \$2,205\.$/);
    expect(sheetCsv(sheet('RA-2', [line(1, 'HL-5', 100)], 0))).not.toMatch(/Retainage/);
  });
});

describe('after Certify: who owes each held dollar', () => {
  it('one line per held piece, with the ask\'s due day when there is one', async () => {
    const { owedLine } = await import('../src/core/crewMoney');
    expect(owedLine({ lineNo: 4, reason: 'proof_missing', amount: 650, issueKey: 'HL-19', seq: 6, askDue: '2026-12-18' }, 'AquaSeal')).toBe('$650: HL-19 step 6 photo, AquaSeal, due Dec 18.');
    expect(owedLine({ lineNo: 4, reason: 'proof_missing', amount: 650, issueKey: 'HL-19', seq: 6, askDue: '2026-12-10', askLate: true }, 'AquaSeal')).toBe('$650: HL-19 step 6 photo, AquaSeal, late, was due Dec 10.');
    expect(owedLine({ lineNo: 4, reason: 'proof_missing', amount: 650, issueKey: 'HL-19', seq: 6 }, 'AquaSeal')).toBe('$650: HL-19 step 6 photo, AquaSeal, not asked yet.');
    expect(owedLine({ lineNo: 3, reason: 'came_back', amount: 450, issueKey: 'HL-14', opens: 'HL-19' }, 'AquaSeal')).toBe('$450: HL-19 proven, AquaSeal.');
    expect(owedLine({ lineNo: 1, reason: 'not_seen', amount: 640, day: '2026-12-05', evidence: 'waiting' }, 'AquaSeal')).toBe('$640: crew evidence for Dec 5, the site engineer reviews it.');
    expect(owedLine({ lineNo: 1, reason: 'not_seen', amount: 640, day: '2026-12-05' }, 'AquaSeal')).toBe('$640: crew evidence for Dec 5, AquaSeal.');
    expect(owedLine({ lineNo: 1, reason: 'over_allowance', amount: 320, issueKey: 'HL-10', seq: 6 }, 'AquaSeal')).toBe('$320: HL-10 step 6 over the allowance, an engineer accepts it or sends it back.');
  });
});
