// Bill check: a contractor work order's crew and material claims against the allowance and the engineer's decision,
// for the billing engineer to hold against the contractor's running bill. Read only.
import { describe, expect, it, vi } from 'vitest';
import { amountsLine, billCsv, csvField, type BillStatement } from '../src/core/bill';
import { withheldLabel } from '../src/core/runningBill';
import { SEED_SNAGS } from '../src/seed/demodev';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
const VARIANCE = `HL-${SEED_SNAGS.findIndex((s) => s.claim) + 1}`;
const WO = 'WO-113';

async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}
async function statement(m: ReturnType<typeof makeService>, caller = me, p: { woId?: string; contractor?: string; from?: string; to?: string } = { woId: WO }) {
  const r = await m.svc.billStatement(caller, p);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data;
}
const row = (s: BillStatement, key: string, seq: number) => s.rows.find((r) => r.issueKey === key && r.seq === seq);

describe('bill statement', () => {
  it('the seeded variance: 5 crew claimed, 2 allowed, 3 over and waiting on an engineer', async () => {
    const m = await seeded();
    const { statements } = await statement(m);
    expect(statements.map((s) => s.woId)).toEqual([WO]);
    const s = statements[0];
    expect(s.contractor).toBe('AquaSeal Contractors');
    expect(row(s, VARIANCE, 6)).toMatchObject({
      unitId: 'A-14-1401', room: 'Hall bath', stepName: expect.stringMatching(/membrane/i), cite: expect.stringMatching(/^MS-WP-03 v\d+, step 6$/),
      crewClaimed: 5, crewAllowed: 2, crewAccepted: 2, crewOver: 3, materialClaimed: 1.2, materialAllowed: 1.5, materialAccepted: 1.2, materialOver: 0, materialUnit: 'gal', status: 'waiting',
    });
    expect(s.counts.waiting).toBe(1);
    expect(s.counts.sent_back).toBe(0);
    expect(s.totals.crewOver).toBe(3);
    expect(s.totals.crewClaimed).toBe(s.totals.crewAccepted + s.totals.crewOver);
    // Money only from the work order's own (fictional demo) rates, never a saving.
    expect(s.currency).toBe('USD');
    expect(JSON.stringify(s)).not.toMatch(/saving/i);
  });

  it('after an engineer accepts: all of it counts as accepted, with the reason and the reviewer role', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand needed to carry tiles' })).ok).toBe(true);
    const s = (await statement(m)).statements[0];
    expect(row(s, VARIANCE, 6)).toMatchObject({ crewClaimed: 5, crewAccepted: 5, crewOver: 0, status: 'accepted', reason: 'Extra hand needed to carry tiles', reviewer: 'QA' });
    expect(s.counts).toMatchObject({ waiting: 0, accepted: 1 });
    expect(s.totals.crewOver).toBe(0);
  });

  it('sent back: over and not accepted; corrected within the allowance: nothing over, waiting on the engineer again', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'send_back', reason: 'Two people do one coat' })).ok).toBe(true);
    const back = (await statement(m)).statements[0];
    expect(row(back, VARIANCE, 6)).toMatchObject({ crewClaimed: 5, crewAccepted: 2, crewOver: 3, status: 'sent_back', reason: 'Two people do one coat', reviewer: 'the approver' });
    expect(back.counts.sent_back).toBe(1);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: VARIANCE });
    expect((await m.svc.recordStage(me, { issueKey: VARIANCE, seq: 6, crew: 2, materialQty: 1.2 })).ok).toBe(true);
    const fixed = (await statement(m)).statements[0];
    expect(row(fixed, VARIANCE, 6)).toMatchObject({ crewClaimed: 2, crewAccepted: 2, crewOver: 0, status: 'waiting' });
    expect(fixed.counts).toMatchObject({ waiting: 1, sent_back: 0 });
  });

  it('a date range keeps only steps recorded in it; a bad date is refused', async () => {
    const m = await seeded();
    const all = (await statement(m)).statements[0];
    const day = row(all, VARIANCE, 6)!.recordedAt.slice(0, 10);
    const only = (await statement(m, me, { woId: WO, from: day, to: day })).statements[0];
    expect(only.rows.length).toBeGreaterThan(0);
    expect(only.rows.every((r) => r.recordedAt.slice(0, 10) === day)).toBe(true);
    expect((await statement(m, me, { woId: WO, from: '2000-01-01', to: '2000-01-02' })).statements[0].rows).toEqual([]);
    const bad = await m.svc.billStatement(me, { woId: WO, from: 'last week' });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
  });

  it('without a work order: one statement per work order; by contractor name for the agent', async () => {
    const m = await seeded();
    const all = await statement(m, me, {});
    expect(all.statements.map((s) => s.woId)).toContain(WO);
    expect(all.statements.find((s) => s.woId === WO)?.counts.waiting).toBe(1);
    const byName = await statement(m, me, { contractor: 'aquaseal' });
    expect(byName.statements.map((s) => s.contractor)).toEqual(['AquaSeal Contractors', 'AquaSeal Contractors']);
    const nobody = await m.svc.billStatement(me, { woId: 'WO-999' });
    expect(!nobody.ok && nobody.error.code).toBe('NOT_FOUND');
  });

  it('a contractor sees only their own work orders', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const own = await statement(m, me, {});
    expect(new Set(own.statements.map((s) => s.contractor))).toEqual(new Set(['AquaSeal Contractors']));
    expect((await statement(m)).statements[0].woId).toBe(WO);
    const other = await m.svc.billStatement(me, { woId: 'WO-121' });
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
    const byName = await m.svc.billStatement(me, { contractor: 'VoltLine' });
    expect(!byName.ok && byName.error.code).toBe('NOT_FOUND');
  });

  it('owners, witnesses and people with no role are refused; nothing is written', async () => {
    const m = await seeded();
    m.jira.admins = new Set();
    const writes = vi.spyOn(m.store, 'atomically');
    const unitId = (await m.store.getSnag(VARIANCE))!.unitId;
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId });
    const owner = await m.svc.billStatement(me, { woId: WO });
    expect(!owner.ok && owner.error.code).toBe('FORBIDDEN_ROLE');
    expect(JSON.stringify(owner)).not.toMatch(/crew|allowance/i);
    await m.svc.setPersonaView(me, { persona: 'developer' });
    await m.svc.setActingRole(me, { role: 'witness' });
    const witness = await m.svc.billStatement(me, { woId: WO });
    expect(!witness.ok && witness.error.code).toBe('FORBIDDEN_ROLE');
    m.jira.admins.add('akash');
    expect((await m.svc.billStatement(me, { woId: WO })).ok).toBe(true);
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false, roleMap: {} });
    const stranger = await m.svc.billStatement({ accountId: 'nobody' }, {});
    expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN_ROLE');
    expect(writes).not.toHaveBeenCalled();
  });
});

describe('bill CSV', () => {
  it('escapes commas, quotes and line breaks, and neutralises formulas', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a, b')).toBe('"a, b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
    expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvField(-1)).toBe('-1');
    expect(csvField(undefined)).toBe('');
  });

  it('one header and one line per step, amounts only from the work order rates', async () => {
    const m = await seeded();
    const s = (await statement(m)).statements[0];
    const csv = billCsv(s);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines.length).toBe(s.rows.length + s.labour!.days.length + 1);
    expect(lines.find((l) => l.includes(',Labor day,') && l.includes('HL-10 step 6'))).toMatch(/,5,,2,3,.*seen on site 3,,2 not seen on site; 1 over allowance not accepted,USD,1600,640,960,$/);
    expect(lines[0]).toMatch(/^Work order,Contractor,Punch item/);
    expect(lines[0]).not.toMatch(/price|saving/i);
    const v = lines.find((l) => l.includes(`,${VARIANCE},A-14-1401,Hall bath,6,`))!;
    expect(v).toContain('"MS-WP-03 v');
    expect(v).toContain(',5,2,2,3,');
    expect(v).toContain('over, waiting on an engineer');
  });
});

describe('every withheld total names its scope', () => {
  it('step claims and a pay application never read as two bare "Withheld" totals', () => {
    expect(amountsLine({ priced: 3, noRate: 0, claimed: 6188, certified: 5228, withheld: 960 }, 'USD')).toBe('Step claims: claimed $6,188 · certified $5,228 · withheld $960');
    expect(withheldLabel('Step claims')).toBe('Step claims withheld');
    expect(withheldLabel('Pay app #2')).toBe('Pay app #2 withheld');
  });
});
