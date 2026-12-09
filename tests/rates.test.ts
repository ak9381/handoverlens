// Rates to a payment certificate: the customer's own rates times the quantities an engineer accepted.
// Labour is per person-day (by day from the crew muster; with musters off, each recorded step is one day of its crew);
// material is per unit, by name.
// No rate means "no rate" and the row stays out of the totals. SmartSnagFix never invents a rate.
import { describe, expect, it } from 'vitest';
import { billCsv, billStatement, money, type BillRow } from '../src/core/bill';
import type { WorkOrder } from '../src/core/types';
import { PropertySetup } from '../src/service/propertySetup';
import { SEED_SNAGS, WORK_ORDERS } from '../src/seed/demodev';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
const VARIANCE = `HL-${SEED_SNAGS.findIndex((s) => s.claim) + 1}`;
const WO = 'WO-113';

const wo = (rates: Partial<WorkOrder> = {}): WorkOrder => ({ woId: 'WO-1', contractorName: 'Acme', trade: 'Plumbing', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 2, ...rates });
const row = (r: Partial<BillRow>): BillRow => ({ issueKey: 'HL-1', unitId: 'A-01-101', room: 'Bath', seq: 1, recordedAt: '2026-12-01T14:00:00.000Z', status: 'within', ...r });
const membrane = { crewClaimed: 5, crewAllowed: 2, crewAccepted: 2, crewOver: 3, materialName: 'Membrane', materialUnit: 'gal', materialClaimed: 1.2, materialAllowed: 1.5, materialAccepted: 1.2, materialOver: 0, status: 'waiting' as const };

describe('rate math (core)', () => {
  it('labour: claimed crew x one day x rate; certified uses the accepted crew; withheld is the difference', () => {
    const s = billStatement(wo({ labourRate: 300 }), [row({ crewClaimed: 5, crewAllowed: 2, crewAccepted: 2, crewOver: 3, status: 'waiting' })]);
    expect(s.rows[0]).toMatchObject({ claimedAmount: 1500, certifiedAmount: 600, withheldAmount: 900 });
    expect(s.amounts).toEqual({ claimed: 1500, certified: 600, withheld: 900, priced: 1, noRate: 0 });
    expect(s.currency).toBe('USD');
  });

  it('material: quantity x the rate for that material name and unit; labour and material add up on one row', () => {
    const s = billStatement(wo({ labourRate: 300, materialRates: [{ name: 'membrane', unit: 'gal', rate: 40 }] }), [row(membrane)]);
    expect(s.rows[0]).toMatchObject({ claimedAmount: 1548, certifiedAmount: 648, withheldAmount: 900 });
    expect(s.rows[0].noRate).toBeUndefined();
  });

  it('a row with a claim that has no rate shows "no rate" and stays out of the totals', () => {
    const s = billStatement(wo({ labourRate: 300 }), [row(membrane), row({ seq: 2, crewClaimed: 2, crewAllowed: 2, crewAccepted: 2, crewOver: 0 })]);
    expect(s.rows[0]).toMatchObject({ noRate: 'no rate for membrane (gal)' });
    expect(s.rows[0].claimedAmount).toBeUndefined();
    expect(s.rows[1]).toMatchObject({ claimedAmount: 600, certifiedAmount: 600, withheldAmount: 0 });
    expect(s.amounts).toEqual({ claimed: 600, certified: 600, withheld: 0, priced: 1, noRate: 1 });
  });

  it('no rates at all: nothing is priced, nothing is invented; a different unit is not converted', () => {
    const none = billStatement(wo(), [row(membrane)]);
    expect(none.rows[0]).toMatchObject({ noRate: 'no rate for crew, membrane (gal)' });
    expect(none.amounts).toEqual({ claimed: 0, certified: 0, withheld: 0, priced: 0, noRate: 1 });
    const litres = billStatement(wo({ labourRate: 300, materialRates: [{ name: 'Membrane', unit: 'L', rate: 10 }] }), [row(membrane)]);
    expect(litres.rows[0].noRate).toBe('no rate for membrane (gal)');
  });

  it('cents are rounded; the currency comes from the property and is only a symbol (no conversion)', () => {
    const s = billStatement(wo({ labourRate: 0, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 33.335 }] }), [row({ ...membrane, crewClaimed: 1, crewAccepted: 1, crewOver: 0, status: 'within' })], {}, 'INR');
    expect(s.rows[0].claimedAmount).toBe(40);
    expect(s.currency).toBe('INR');
    expect(money(1548, 'USD')).toBe('$1,548');
    expect(money(12.5, 'USD')).toBe('$12.50');
    expect(money(1548, 'INR')).toMatch(/₹/);
  });
});

async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}
async function statements(m: ReturnType<typeof makeService>, p: { woId?: string; contractor?: string } = { woId: WO }, caller = me) {
  const r = await m.svc.billStatement(caller, p);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data;
}

describe('rates in the bill check (service)', () => {
  it('the demo work orders carry fictional rates, labelled; the waiting crew over the allowance is withheld', async () => {
    const m = await seeded();
    const rate = WORK_ORDERS.find((w) => w.woId === WO)!.labourRate!;
    expect(rate).toBeGreaterThan(0);
    const d = await statements(m);
    expect(d.ratesNote).toBe('Fictional demo rates');
    const s = d.statements[0];
    // Labour is priced by day from the crew muster: claimed 5, seen on site 3, allowance 2 (waiting): 3 withheld.
    const v = s.labour!.days.find((d) => d.steps.some((x) => x.issueKey === VARIANCE && x.seq === 6))!;
    expect(v.withheldAmount).toBe(3 * rate);
    expect(s.amounts.withheld).toBe(3 * rate);
    expect(s.amounts.claimed).toBe(s.amounts.certified + s.amounts.withheld);
    // The demo leaves one material unpriced on purpose: those rows say so and are not in the totals.
    expect(s.rows.some((r) => r.noRate)).toBe(true);
    expect(s.amounts.noRate).toBe(s.rows.filter((r) => r.noRate).length);
  });

  it('the CSV gains currency and amount columns, and "no rate" where there is none', async () => {
    const m = await seeded();
    const s = (await statements(m)).statements[0];
    const lines = billCsv(s).trimEnd().split('\r\n');
    expect(lines[0]).toMatch(/,Currency,Claimed amount,Certified amount,Withheld amount,Rate note$/);
    expect(lines.find((l) => l.includes(`,${VARIANCE},`) && l.includes(',6,'))).toMatch(/,USD,\d+,\d+,\d+,$/);
    expect(lines.some((l) => /,USD,,,,no rate for /.test(l))).toBe(true);
  });

  it('an approver or a Jira admin sets rates; QA, contractors and owners cannot; bad numbers are refused', async () => {
    const m = await seeded();
    m.jira.admins = new Set();
    await m.svc.setActingRole(me, { role: 'qa' });
    const qa = await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 400 });
    expect(!qa.ok && qa.error.code).toBe('FORBIDDEN_ROLE');
    await m.svc.setActingRole(me, { role: 'contractor', company: 'VoltLine Electricals' });
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 400 })).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: -1 })).ok).toBe(false);
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 400, materialRates: [{ name: '', unit: 'ft', rate: 2 }] })).ok).toBe(false);
    const ok = await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 400, materialRates: [{ name: 'Conduit', unit: 'ft', rate: 2.5 }], currency: 'usd' });
    expect(ok.ok).toBe(true);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-121')).toMatchObject({ labourRate: 400, materialRates: [{ name: 'Conduit', unit: 'ft', rate: 2.5 }] });
    // A blank labour rate removes it: never a made-up default.
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: '' as unknown as number, materialRates: [] })).ok).toBe(true);
    const cleared = (await m.store.listWorkOrders()).find((w) => w.woId === 'WO-121')!;
    expect(cleared.labourRate).toBeUndefined();
    expect(cleared.materialRates).toBeUndefined();
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 1, currency: 'dollars' })).ok).toBe(false);
    m.jira.admins.add('akash');
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 410 })).ok).toBe(true);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    expect((await m.svc.saveRates(me, { woId: 'WO-121', labourRate: 1 })).ok).toBe(false);
  });

  it('a contractor sees the amounts on their own work orders only; owners see none', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const own = await statements(m, {});
    expect(new Set(own.statements.map((s) => s.contractor))).toEqual(new Set(['AquaSeal Contractors']));
    expect(own.statements.find((s) => s.woId === WO)!.amounts.withheld).toBeGreaterThan(0);
    expect((await m.svc.billStatement(me, { woId: 'WO-121' })).ok).toBe(false);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    const owner = await m.svc.billStatement(me, {});
    expect(owner.ok).toBe(false);
    expect(JSON.stringify(owner)).not.toMatch(/amount|\$/i);
  });

  it('the rates editor lists each work order with its rates and the materials its procedures name', async () => {
    const m = await seeded();
    m.jira.admins = new Set();
    const r = await m.svc.getRates(me);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ currency: 'USD', canEdit: false, ratesNote: 'Fictional demo rates' });
    const wo113 = r.data.workorders.find((w) => w.woId === WO)!;
    expect(wo113).toMatchObject({ contractor: 'AquaSeal Contractors', labourRate: 320, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 45 }] });
    expect(wo113.materials).toEqual(expect.arrayContaining([{ name: 'Membrane', unit: 'gal' }, { name: 'Thinset', unit: 'bag' }]));
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.getRates(me)).ok && ((await m.svc.getRates(me)) as { data: { canEdit: boolean } }).data.canEdit).toBe(true);
    await m.svc.setActingRole(me, { role: 'contractor', company: 'VoltLine Electricals' });
    const own = await m.svc.getRates(me);
    expect(own.ok && [...new Set(own.data.workorders.map((w) => w.contractor))]).toEqual(['VoltLine Electricals']);
    expect(own.ok && own.data.canEdit).toBe(false);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    expect((await m.svc.getRates(me)).ok).toBe(false);
  });

  it('editing a contractor in Settings keeps its rates', async () => {
    const m = await seeded();
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    await ps.createProperty(me, { spec: { name: 'X', kind: 'building', floors: 1, unitsPerFloor: 2, rooms: ['Bath'] }, handoverDate: '2026-01-01' });
    const acme = { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' as const }, emails: [] };
    expect((await ps.saveContractor(me, acme)).ok).toBe(true);
    const id = (await m.store.listWorkOrders())[0].woId;
    expect((await m.svc.saveRates(me, { woId: id, labourRate: 250 })).ok).toBe(true);
    expect((await ps.saveContractor(me, { ...acme, emails: ['crew@acme.test'] }, 'Acme')).ok).toBe(true);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === id)?.labourRate).toBe(250);
    const own = await statements(m, {});
    expect(own.ratesNote).toBeUndefined();
  });
});
