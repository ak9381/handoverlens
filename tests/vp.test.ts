// The VP desk on the seeded demo: numbers, discrepancies, the trail, the weekly page and the brief. Values checked
// 14 Dec on a seeded fake store. People's names come through SEED_NAMES (a separate builder renames the seed).
import { describe, expect, it } from 'vitest';
import { VpDesk, type VpHost } from '../src/service/vp';
import type { HandoverService } from '../src/service/service';
import { sheetTotalsLine } from '../src/core/runningBill';
import { SEED_ACTORS, SEED_NAMES } from '../src/seed/demodev';
import type { ThreadRow } from '../src/core/vpTypes';
import { rework } from '../src/core/trail';
import { makeService } from './helpers';
import { bigProject } from './bigProject';

const me = { accountId: 'akash' };
const KEY = /^[A-Z]+-\d+$/;

/** The desk built from the service's own helpers, as service.ts hands them over (Track B wires the delegation). */
function desk(svc: HandoverService, extra: Partial<VpHost> = {}): VpDesk {
  return new VpDesk({
    deps: svc['deps'],
    store: svc['store'],
    now: () => svc['now'](),
    viewer: (c) => svc.viewer(c),
    safe: (fn) => svc['safe'](fn),
    loadChain: (k) => svc['loadChain'](k),
    nameOf: (a, v) => svc.nameOf(a, v),
    rules: (s) => svc['rulesOf'](s),
    billing: svc['billing'],
    teamsOf: async () => [],
    thread: async () => [],
    ...extra,
  });
}

async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return { ...m, vp: desk(m.svc) };
}
const data = <T>(r: { ok: true; data: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data;
};

describe('held pay app lines', () => {
  it('WO-113 Pay app #1 holds 2160, 0, 3800, 4200 by line; Pay app #2 holds 11200; none certified', async () => {
    const m = await seeded();
    const wos = (await m.store.listWorkOrders()).filter((w) => w.woId === 'WO-113');
    const lines = await m.svc['billing'].heldLines(wos, await m.store.getSettings());
    expect(lines.filter((l) => l.billNo === 'RA-1').map((l) => [l.lineNo, l.hold, l.label])).toEqual([[1, 2160, 'Pay app #1'], [2, 0, 'Pay app #1'], [3, 3800, 'Pay app #1'], [4, 4200, 'Pay app #1']]);
    expect(lines.filter((l) => l.billNo === 'RA-2').reduce((n, l) => n + l.hold, 0)).toBe(11200);
    expect(lines.every((l) => !l.certified)).toBe(true);
    expect(lines.find((l) => l.lineNo === 3 && l.billNo === 'RA-1')).toMatchObject({ issueKey: 'HL-14', reasons: ['1 came back as HL-19, held until it is proven'] });
    // Each line carries the step it bills, so a discrepancy about a step cites that step's line.
    expect(lines.find((l) => l.lineNo === 1 && l.billNo === 'RA-1')).toMatchObject({ issueKey: 'HL-10', seq: 6 });
  });

  it('Bills tab sheet unchanged: Pay app #1 billed 11681.60, ready to certify 1521.60, hold 10160', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    const r = data(await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' }));
    expect(r.sheet.totals).toMatchObject({ billed: 11681.6, certifiable: 1521.6, hold: 10160 });
    expect(sheetTotalsLine(r.sheet)).toBe('Billed $11,681.60; Ready to certify $1,521.60; Pay app #1 held $10,160');
  });
});

describe('VP summary', () => {
  it('open 13 (the Overview\'s Open tile), proven first time "3 of 8" from HL-1, HL-8, HL-18, comebacks HL-19 HL-23 HL-24 HL-25 HL-26, held $21,360 recommended', async () => {
    const m = await seeded();
    const s = data(await m.vp.getVpSummary(me, {}));
    expect(s.numbers.open.n).toBe(19);
    expect(s.numbers.provenFirstTime).toEqual({ n: 3, text: '3 of 8', sources: ['HL-1', 'HL-8', 'HL-18'] });
    expect(s.numbers.comebacks.sources).toEqual(['HL-19', 'HL-23', 'HL-24', 'HL-25', 'HL-26']);
    expect(s.numbers.held).toMatchObject({ n: 21360, text: '$21,360', recommended: true });
    expect(s.numbers.backCharges.sources).toEqual(['HL-1', 'HL-14', 'HL-16', 'HL-21', 'HL-22']);
    expect(s.note).toMatch(/^Counted from punch items/);
    expect(JSON.stringify(s)).not.toMatch(/[–—]|NaN/);
  });

  it('floors: the highest floor a work order covers, for the gadget\'s mini tower (every rework unit sits under it)', async () => {
    const m = await seeded();
    const s = data(await m.vp.getVpSummary(me, {}));
    expect(s.floors).toBeGreaterThan(0);
    for (const u of s.rework.units) expect(Number(u.split('-')[1])).toBeLessThanOrEqual(s.floors!);
  });

  it('headline: reopen rate with its n, rework dollars per trade from pay app lines, the units behind them', async () => {
    const m = await seeded();
    const r = data(await m.vp.getVpSummary(me, {})).rework;
    // Five of the eight closed items came back (each once, though three items came back after HL-16 and its chain).
    expect(r.reopened).toEqual({ n: 5, text: '5 of 8', sources: ['HL-9', 'HL-14', 'HL-16', 'HL-21', 'HL-22'] });
    expect([r.closed, r.rate]).toEqual([8, '5 of 8']);
    // HL-14's first visit ($3,800) and its return visit HL-19 ($4,200) on WO-113's pay app: $8,000 under that work order's trade.
    expect(r.byTrade).toEqual([{ trade: 'Plumbing', n: 8000, text: '$8,000', sources: ['HL-14', 'HL-19'], units: ['A-13-1302'] }]);
    expect(r.byUnit).toEqual([{ unitId: 'A-13-1302', n: 8000, text: '$8,000', sources: ['HL-14', 'HL-19'] }]);
    expect(r.total).toMatchObject({ n: 8000, text: '$8,000' });
    expect(r.units).toContain('A-13-1302');
    expect(r.basis).toMatch(/pay app lines/);
  });

  it('headline: under five closed the rate is a count, nothing closed says so, and a return visit with no pay app line counts at the rule price', () => {
    const sn = (issueKey: string, state: string, extra: object = {}) => ({ snag: { issueKey, unitId: 'A-02-0201', room: 'Bath', state, woId: 'WO-1', triage: 'accepted', ...extra }, records: [], stepName: () => undefined, proven: 0, total: 0 }) as never;
    const base = { wos: [{ woId: 'WO-1', trade: 'Tiling', contractorName: 'T', discipline: 'architectural' }] as never, lines: [], overdue: new Set<string>(), now: '', weekFrom: '', weekTo: '', currency: 'USD' };
    expect(rework({ ...base, facts: [sn('X-1', 'raised')] })).toMatchObject({ rate: 'None proven', closed: 0, byTrade: [], total: { n: 0 } });
    const r = rework({ ...base, facts: [sn('X-1', 'closed'), sn('X-2', 'closed'), sn('X-3', 'raised', { comebackOf: 'X-1' }), sn('X-4', 'raised', { comebackOf: 'X-1' })], rulePrices: { 'X-3': 300 } });
    expect([r.rate, r.reopened.text, r.reopened.sources]).toEqual(['1 of 2', '1 of 2', ['X-1']]);
    expect(r.byTrade).toEqual([{ trade: 'Tiling', n: 300, text: '$300', sources: ['X-3'], units: ['A-02-0201'] }]);
  });

  it('projects: one option, the Settings project key with its name', async () => {
    const m = await seeded();
    const s = data(await m.vp.getVpSummary(me, {}));
    expect(s.projects).toEqual([{ key: 'HL', name: 'Skyline' }]);
    expect(s.projectName).toBe('Skyline');
    expect(data(await m.vp.getVpSummary(me, { project: 'hl' })).projects).toHaveLength(1);
    const other = await m.vp.getVpSummary(me, { project: 'ZZ' });
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
  });

  it('discrepancies on the seed: comebacks at step 8, held grew on WO-113, HL-10 step 6 crew above crew count; first time drop does not fire', async () => {
    const m = await seeded();
    const d = data(await m.vp.getVpSummary(me, {})).discrepancies;
    const by = Object.fromEntries(d.map((x) => [x.rule, x]));
    expect(by.comebacks_at_step).toMatchObject({ text: 'MS-WP-03 step 8 came back 3 times in 90 days', sources: ['HL-19', 'HL-23', 'HL-24'] });
    expect(by.held_grew.text).toBe('WO-113 Pay app #2 holds $11,200, up from $10,160 on Pay app #1');
    expect(by.held_grew.sources).toEqual(expect.arrayContaining(['WO-113 Pay app #1 line 1', 'WO-113 Pay app #1 line 4']));
    expect(by.crew_above_headcount).toMatchObject({ text: 'HL-10 step 6: claimed 5 crew, 3 seen on site', sources: ['HL-10', 'WO-113 Pay app #1 line 1'] });
    expect(by.first_time_dropped).toBeUndefined();
    // Rule order, never ranked.
    const order = ['comebacks_at_step', 'held_grew', 'first_time_dropped', 'crew_above_headcount', 'waiting_review'];
    expect(d.map((x) => order.indexOf(x.rule))).toEqual([...d.map((x) => order.indexOf(x.rule))].sort((a, b) => a - b));
  });

  it('owner 15 Dec: crew above crew count clears only when the site engineer accepts the crew evidence, not when the claim is accepted', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'approver' });
    expect(data(await m.vp.getVpSummary(me, {})).discrepancies.map((x) => x.rule)).toContain('crew_above_headcount');
    await m.svc.setActingRole(me, { role: 'qa' });
    const list = await m.svc.laborEvidence(me, { woId: 'WO-113' });
    if (!list.ok) throw new Error(JSON.stringify(list));
    const day = list.data.days.find((d) => d.issueKeys.includes('HL-10'))!;
    const ok = await m.svc.reviewLaborEvidence(me, { woId: 'WO-113', day: day.day, evidenceId: day.evidence[0].id, decision: 'accept', reason: 'Five at work in the photo, names match the gate log' });
    expect(ok).toMatchObject({ ok: true, data: { status: 'accepted', headcount: 5, accepted: 2, notSeen: 0 } });
    await m.svc.setActingRole(me, { role: 'approver' });
    expect(data(await m.vp.getVpSummary(me, {})).discrepancies.map((x) => x.rule)).not.toContain('crew_above_headcount');
  });

  it('every discrepancy has sources and an ask that names its keys', async () => {
    const m = await seeded();
    for (const x of data(await m.vp.getVpSummary(me, {})).discrepancies) {
      expect(x.sources.length).toBeGreaterThan(0);
      for (const k of x.sources.filter((s) => KEY.test(s))) expect(x.ask).toContain(k);
    }
  });

  it('AquaSeal roll-up: 15 items, 5 closed, "1 of 5", step 8 HL-19 HL-23 HL-24 and step 3 HL-25, causes workmanship 9 and another trade HL-21 (the back-charge example), waiting HL-6, not recorded 4', async () => {
    const m = await seeded();
    const aq = data(await m.vp.getVpSummary(me, {})).contractors.find((r) => r.contractor === 'AquaSeal Contractors')!;
    expect(aq.woIds.sort()).toEqual(['WO-113', 'WO-114']);
    expect(aq.items.n).toBe(15);
    expect(aq.closed.n).toBe(5);
    expect(aq.provenFirstTime).toMatchObject({ text: '1 of 5', sources: ['HL-1'] });
    expect(aq.comebacks).toMatchObject({ n: 4, text: '4 of 5' });
    expect(aq.byStep.map((g) => [g.stepNo, g.keys])).toEqual([[8, ['HL-19', 'HL-23', 'HL-24']], [3, ['HL-25']]]);
    expect(aq.byStep[0].stepName).toMatch(/^Lay the mortar bed, retile, grout/);
    const causes = Object.fromEntries(aq.causes.map((c) => [c.cause, c.keys]));
    expect(causes.workmanship).toHaveLength(9);
    expect(causes.other_trade).toEqual(['HL-21']);
    expect(causes.waiting).toEqual(['HL-6']);
    expect(causes.not_recorded).toHaveLength(4);
    expect(aq.held).toMatchObject({ n: 21360, recommended: true });
    // Contractors in work order order.
    const wos = await m.store.listWorkOrders();
    const firstWo = (name: string) => wos.findIndex((w) => w.contractorName === name);
    const rows = data(await m.vp.getVpSummary(me, {})).contractors.map((r) => firstWo(r.contractor));
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
  });
});

describe('portfolio (the VP gadget)', () => {
  it('Skyline: the estimate is the BOQ, 5% of it the allowance by trade share, Plumbing rework against its part', async () => {
    const m = await seeded();
    const s = data(await m.vp.getVpSummary(me, {}));
    const [p] = s.portfolio;
    expect(s.portfolio).toHaveLength(1);
    expect(p).toMatchObject({ key: 'HL', name: 'Skyline', estimate: { total: 13277480, allowance: 663874, pct: 5, used: 8000 }, saved: { held: 21360, retainageKept: 130, backCharges: 0 } });
    // Plumbing first: the only trade with money at stake (rework $8,000 and $21,360 held on AquaSeal's pay apps).
    expect(p.trades.map((t) => [t.trade, t.boq, t.allowance, t.actual, t.held, t.medianDays, t.plannedDays, t.comebacks, t.provenFirstTime, t.contractor])).toEqual([
      ['Plumbing', 1571780, 78589, 8000, 21360, 5.1, 7.5, 4, 1, 'AquaSeal Contractors'],
      ['Structure', 6552500, 327625, 0, 0, 9.8, undefined, 0, 0, 'Bedrock Structures'],
      ['Finishes', 2494000, 124700, 0, 0, 1.8, undefined, 0, 0, 'Finecraft Interiors'],
      ['Electrical', 1118000, 55900, 0, 0, 2.8, 1.3, 1, 2, 'VoltLine Electric'],
      ['HVAC', 1541200, 77060, 0, 0, 0.8, undefined, 0, 0, 'AirFlow MEP'],
    ]);
    expect(p.trades.reduce((n, t) => n + t.held, 0)).toBe(s.numbers.held.n);
    // Open punch items by site engineer: Paula has floors 1 to 10, Aaron 11 to 20; together they are the strip's left count.
    expect(p.engineers.map((e) => [e.name, e.n])).toEqual([['Aaron Price', 11], ['Paula Nash', 8]]);
    expect(p.engineers.reduce((n, e) => n + e.n, 0)).toBe(s.numbers.open.n);
    // Layer 2 and 3: Plumbing is AquaSeal alone; its money sits on WO-113 (floors 11 to 20), none on WO-114.
    const plumb = p.trades[0];
    expect(plumb.contractors.map((c) => [c.contractor, c.allowance, c.actual, c.held, c.comebacks, c.provenFirstTime])).toEqual([['AquaSeal Contractors', 78589, 8000, 21360, 4, 1]]);
    expect(plumb.contractors[0].wos.map((w) => [w.woId, w.floors, w.boq, w.allowance, w.actual, w.held])).toEqual([
      ['WO-113', 'floors 11 to 20', 766780, 38339, 8000, 21360],
      ['WO-114', 'floors 1 to 10', 805000, 40250, 0, 0],
    ]);
    // Finishes is Finecraft on two work orders of the same schedule of values: equal shares.
    expect(p.trades.find((t) => t.trade === 'Finishes')!.contractors[0].wos.map((w) => [w.woId, w.allowance])).toEqual([['WO-111', 62350], ['WO-112', 62350]]);
    // The rework total is the per-trade rework, and the allowance shares add up to the whole.
    expect(p.estimate.used).toBe(s.rework.total.n);
    expect(p.trades.reduce((n, t) => n + t.allowance, 0)).toBe(663874);
  });

  it('defectAllowancePct: 0 to 25, a Jira admin only, and the allowance follows it', async () => {
    const m = await seeded();
    for (const bad of [-1, 26, 'x']) expect((await m.svc.saveSetup(me, { defectAllowancePct: bad as number })).ok).toBe(false);
    expect((await m.svc.saveSetup(me, { defectAllowancePct: 10 })).ok).toBe(true);
    expect(data(await m.vp.getVpSummary(me, {})).portfolio[0].estimate).toMatchObject({ pct: 10, allowance: 1327748 });
    expect((await m.svc.saveSetup(me, { defectAllowancePct: 0 })).ok).toBe(true);
    expect(data(await m.vp.getVpSummary(me, {})).portfolio[0].trades.every((t) => t.allowance === 0)).toBe(true);
    m.jira.admins = new Set();
    const r = await m.svc.saveSetup(me, { defectAllowancePct: 5 });
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
  });
});

describe('access', () => {
  it('owner and contractor refused on the summary; AquaSeal contractor reads HL-19, VoltLine contractor gets NOT_FOUND', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const c = await m.vp.getVpSummary(me, {});
    expect(!c.ok && c.error.code).toBe('FORBIDDEN_ROLE');
    expect(data(await m.vp.getItemTrail(me, { issueKey: 'HL-19' })).trail.items.map((i) => i.issueKey)).toEqual(['HL-14', 'HL-19']);
    await m.svc.setActingRole(me, { role: 'contractor', company: 'VoltLine Electric' });
    const v = await m.vp.getItemTrail(me, { issueKey: 'HL-19' });
    expect(!v.ok && v.error.code).toBe('NOT_FOUND');
    expect(JSON.stringify(v)).not.toMatch(/AquaSeal|\$/);
    await m.svc.setActingRole(me, { role: 'qa' });
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    for (const r of [await m.vp.getVpSummary(me, {}), await m.vp.getItemTrail(me, { issueKey: 'HL-19' }), await m.vp.vpBrief(me, {}), await m.vp.writeVpReport(me)]) expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('a contractor on a chain that crosses to another company sees no lines, crew, money, payer or thread of the other item', async () => {
    const m = await seeded();
    // HL-19 routed to VoltLine: the VoltLine contractor reads it, but HL-14 is AquaSeal's work.
    await m.store.putSnag({ ...(await m.store.getSnag('HL-19'))!, woId: 'WO-121' });
    const asked: string[] = [];
    const vp = desk(m.svc, { thread: async (k) => (asked.push(k), [{ key: `${k}#1`, at: '2026-11-25T14:00:00.000Z', actor: 'x', action: 'raised', words: 'Raised', evidence: {} } satisfies ThreadRow]) });
    await m.svc.setActingRole(me, { role: 'contractor', company: 'VoltLine Electric' });
    const t = data(await vp.getItemTrail(me, { issueKey: 'HL-19' }));
    const hl14 = t.trail.items.find((i) => i.issueKey === 'HL-14')!;
    expect(hl14).toMatchObject({ crew: [], checkers: [], lines: [], held: 0 });
    expect(hl14.payer).toBeUndefined();
    expect(hl14.crewMax).toBeUndefined();
    expect(t.trail.items.flatMap((i) => i.lines).every((l) => l.woId === 'WO-121')).toBe(true);
    expect(asked).toEqual(['HL-19']);
    expect(t.thread.map((r) => r.key)).toEqual(['HL-19#1']);
  });
});

describe('trail', () => {
  it('HL-19: HL-14 then HL-19, failed step 8, workmanship confirmed, held 4200 and 3800, total "$8,000", HL-14 who pays fixer_own_cost confirmed', async () => {
    const m = await seeded();
    const { trail } = data(await m.vp.getItemTrail(me, { issueKey: 'hl-19' }));
    expect(trail.items.map((i) => i.issueKey)).toEqual(['HL-14', 'HL-19']);
    const [hl14, hl19] = trail.items;
    expect(hl19).toMatchObject({ comebackOf: 'HL-14', opened: { kind: 'comeback', of: 'HL-14' }, failedStep: { procedureId: 'MS-WP-03', stepNo: 8 }, cause: { cause: 'workmanship', status: 'confirmed' }, held: 4200, woId: 'WO-113' });
    expect(hl14).toMatchObject({ held: 3800, payer: { kind: 'fixer_own_cost', status: 'confirmed' }, comebacks: ['HL-19'], procedure: { procedureId: 'MS-WP-03', proven: 8, total: 8 } });
    expect(trail.held).toMatchObject({ n: 8000, text: '$8,000' });
    // Names, never actor ids, through the seed's names.
    expect(hl19.crew).toEqual([SEED_NAMES[SEED_ACTORS.contractor]]);
    expect(hl14.checkers).toContain(SEED_NAMES[SEED_ACTORS.qa]);
    expect(JSON.stringify(trail)).not.toMatch(/demo:/);
    // The demo's people have no Teamwork Graph teams: no teams line.
    expect(hl19.teams).toBeUndefined();
  });

  it('a teams line when Teamwork Graph answers for the crew and the checker', async () => {
    const m = await seeded();
    const vp = desk(m.svc, { teamsOf: async (a) => (a.includes('ravi') ? [{ id: 't1', name: 'AquaSeal crew' }] : [{ id: 't2', name: 'Site the site engineer' }]) });
    const { trail } = data(await vp.getItemTrail(me, { issueKey: 'HL-19' }));
    expect(trail.items[1].teams).toEqual({ crew: ['AquaSeal crew'], checker: ['Site the site engineer'], same: false });
  });

  it('an item waiting on triage is on its own trail only (the site engineer reads its thread before triage), and counts as open', async () => {
    const m = await seeded();
    const r = data(await m.vp.getItemTrail(me, { issueKey: 'HL-27' }));
    expect(r.trail.items.map((i) => i.issueKey)).toEqual(['HL-27']);
    expect(data(await m.vp.getVpSummary(me, {})).numbers.open.sources).toContain('HL-27');
  });
});

describe('weekly page', () => {
  it('written in the space with label smartsnagfix-vp-report; a second write the same week updates the one page', async () => {
    const m = await seeded();
    const first = data(await m.vp.writeVpReport(me));
    expect(first.updated).toBe(false);
    expect(first.title).toMatch(/^SmartSnagFix weekly report, week of /);
    const page = m.confluence.pages.get(first.pageId)!;
    expect(page).toMatchObject({ space: 'DD', label: 'smartsnagfix-vp-report' });
    const again = data(await m.vp.writeVpReport(me));
    expect(again).toMatchObject({ pageId: first.pageId, title: first.title, updated: true });
    expect([...m.confluence.pages.values()].filter((p) => p.label === 'smartsnagfix-vp-report')).toHaveLength(1);
    for (const k of ['HL-19', 'HL-23', 'HL-24']) expect(page.body).toContain(k);
    expect(page.body).not.toMatch(/<img|[–—]/);
  });

  it('no space key is VALIDATION and writes nothing; Confluence down stores nothing', async () => {
    const m = await seeded();
    const before = m.confluence.pages.size;
    await m.store.putSettings({ ...(await m.store.getSettings()), spaceKey: undefined });
    const r = await m.vp.writeVpReport(me);
    expect(!r.ok && r.error.code).toBe('VALIDATION');
    expect(m.confluence.pages.size).toBe(before);
    const m2 = await seeded();
    const n2 = m2.confluence.pages.size;
    m2.confluence.down = true;
    const down = await m2.vp.writeVpReport(me);
    expect(!down.ok && down.error.code).toBe('CONFLUENCE_UNAVAILABLE');
    m2.confluence.down = false;
    expect(m2.confluence.pages.size).toBe(n2);
  });

  it('a contractor cannot write it', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const r = await m.vp.writeVpReport(me);
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
  });
});

describe('vp-brief', () => {
  it('every line has sources; no line says best, worst, recommend, keep or stop', async () => {
    const m = await seeded();
    const b = data(await m.vp.vpBrief(me, {}));
    expect(b.lines.length).toBeGreaterThan(3);
    for (const l of b.lines) {
      expect(l.sources.length).toBeGreaterThan(0);
      expect(l.text).not.toMatch(/\b(best|worst|recommend|keep|stop)\b/i);
    }
    expect(b.lines.map((l) => l.text)).toContain('Proven first time: 3 of 8');
    expect(b.note).toMatch(/^Counted from punch items/);
  });

  it('one line per discrepancy, with the same sources, in rule order', async () => {
    const m = await seeded();
    const d = data(await m.vp.getVpSummary(me, {})).discrepancies;
    const b = data(await m.vp.vpBrief(me, {}));
    const out = b.lines.filter((l) => l.text.startsWith('Out of line: '));
    expect(out).toEqual(d.map((x) => ({ text: `Out of line: ${x.text}`, sources: x.sources })));
    expect(out.length).toBeGreaterThanOrEqual(3);
  });

  it('a named contractor keeps the discrepancies about its items', async () => {
    const m = await seeded();
    const b = data(await m.vp.vpBrief(me, { contractor: 'VoltLine' }));
    expect(b.lines.some((l) => l.text.includes('MS-WP-03 step 8'))).toBe(false);
    const aq = data(await m.vp.vpBrief(me, { contractor: 'AquaSeal' }));
    expect(aq.lines.some((l) => l.text === 'Out of line: MS-WP-03 step 8 came back 3 times in 90 days')).toBe(true);
  });

  it('a named contractor narrows to its roll-up; an unknown one is NOT_FOUND', async () => {
    const m = await seeded();
    const b = data(await m.vp.vpBrief(me, { contractor: 'aquaseal' }));
    expect(b.lines.filter((l) => !l.text.startsWith('Out of line: '))).toHaveLength(1);
    expect(b.lines.at(-1)!.text).toMatch(/^AquaSeal Contractors, Plumbing: 15 items, 5 proven, 1 of 5 proven first time, 4 of 5 came back/);
    const none = await m.vp.vpBrief(me, { contractor: 'Nobody' });
    expect(!none.ok && none.error.code).toBe('NOT_FOUND');
  });
});

describe('a large property', () => {
  it('500 items: summary under 10 s and listRecords called once per item', async () => {
    const m = await bigProject();
    // The bill snapshots exist on a working site (written on every chain write); build them first.
    await m.svc.recalcBills(m.me, {});
    const calls: string[] = [];
    const list = m.base.listRecords.bind(m.base);
    m.base.listRecords = async (k: string) => (calls.push(k), list(k));
    const t = performance.now();
    const r = await desk(m.svc).getVpSummary(m.me, {});
    expect(r.ok).toBe(true);
    expect(performance.now() - t).toBeLessThan(10_000);
    expect(calls).toHaveLength(500);
    expect(new Set(calls).size).toBe(500);
  }, 60_000);
});

describe('wired in the service', () => {
  it('the trail of HL-19 carries the real thread; each row key starts with its item key (the UI maps rows by it)', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const r = data(await m.svc.getItemTrail(me, { issueKey: 'HL-19' }));
    expect(r.thread.length).toBeGreaterThan(5);
    expect(new Set(r.thread.map((row) => row.key.split('#')[0]))).toEqual(new Set(r.trail.items.map((i) => i.issueKey)));
    expect(data(await m.svc.getVpSummary(me, {})).numbers.held.n).toBeGreaterThan(0);
    expect(data(await m.svc.vpBrief(me, {})).lines.length).toBeGreaterThan(0);
  });
});

describe('site engineers in charge of floors (Settings engineerAreas)', () => {
  it('a Jira admin sets the floors; bad ranges are refused; the gadget counts by them', async () => {
    const m = await seeded();
    expect((await m.store.getSettings()).engineerAreas).toEqual([{ accountId: SEED_ACTORS.qa, floorFrom: 1, floorTo: 10 }, { accountId: SEED_ACTORS.witness, floorFrom: 11, floorTo: 20 }]);
    for (const bad of [[{ accountId: 'x', floorFrom: 5, floorTo: 2 }], [{ accountId: '', floorFrom: 1, floorTo: 2 }], [{ accountId: 'x', floorFrom: 1.5, floorTo: 2 }], 'x']) expect((await m.svc.saveSetup(me, { engineerAreas: bad as never })).ok).toBe(false);
    expect((await m.svc.saveSetup(me, { engineerAreas: [{ accountId: SEED_ACTORS.qa, floorFrom: 1, floorTo: 20 }] })).ok).toBe(true);
    const [p] = data(await m.vp.getVpSummary(me, {})).portfolio;
    expect(p.engineers.map((e) => [e.name, e.n])).toEqual([['Paula Nash', 19]]);
  });
});
