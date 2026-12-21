// Lane H (linkage round 1, items left): the owner notices on the trail, the visit time, the fixer job from the item,
// the back charge on the pay app, disputed money on the Money lens and the decisions in the waiting strip.
import { describe, expect, it } from 'vitest';
import { PropertySetup } from '../src/service/propertySetup';
import { auditWords } from '../src/core/thread';
import { inHours, visitWords } from '../src/core/visitTime';
import type { AuditEntry } from '../src/core/types';
import { billCut, type LedgerEntry } from '../src/core/ledger';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };
const owner = { accountId: 'owner-1' };

async function world() {
  const m = makeService();
  const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
  await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Kitchen', 'Bath'] }, handoverDate: '2026-10-01' });
  await ps.saveContractor(admin, { company: 'Lone Star', trades: ['plumbing', 'architectural'], area: { kind: 'all' }, emails: [] });
  await ps.saveOwners(admin, { owners: [{ unitId: 'A-02-201', email: 'pat@example.test' }] });
  await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', demoMode: true, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' } });
  m.jira.ownerRequests.set('DCP-40', { requestTypeId: '321', reporterAccountId: owner.accountId, reporterEmail: 'pat@example.test', summary: 'Kitchen tap drips', description: '' });
  const r = (await m.svc.ingestOwnerReport('DCP-40')) as { ok: true; data: { issueKey: string } };
  await m.svc.setActingRole(admin, { role: 'qa' });
  await m.svc.triageSnag(admin, { issueKey: r.data.issueKey, decision: 'accept', discipline: 'plumbing', room: 'Kitchen' });
  return { ...m, ps, key: r.data.issueKey };
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const e = (action: string, detail?: unknown): AuditEntry => ({ key: 'k', issueKey: 'HL-1', at: '2026-12-01T10:00:00.000Z', actor: 'smartsnagfix', action, ...(detail ? { detail } : {}) });

describe('F20: each notice sent to the owner is a row on the trail', () => {
  it('a status posted on the owner request and the overdue reminder each leave an audit row', async () => {
    const w = await world();
    await settle();
    const told = (await w.store.listAudit(w.key)).filter((a) => a.action === 'owner_told');
    expect(told.length).toBeGreaterThan(0);
    const sn = (await w.store.getSnag(w.key))!;
    await w.store.putSnag({ ...sn, raisedAt: '2026-10-01T12:00:00.000Z' });
    expect((await w.svc.nudgeOverdue()).nudged).toBe(1);
    expect((await w.store.listAudit(w.key)).filter((a) => a.action === 'owner_nudged')).toHaveLength(1);
  });
  it('reads as a plain sentence', () => {
    expect(auditWords(e('owner_told', { line: 'Being fixed' }), (a) => a)).toBe('Told the owner: Being fixed');
    expect(auditWords(e('owner_nudged'), (a) => a)).toBe('Reminded the owner that it runs late');
  });
});

const data = <T,>(r: { ok: true; data: T } | { ok: false; error: { message: string } }): T => (r.ok ? r.data : expect.fail(r.error.message));

describe('F6 and A4: the site team sends the job from the item and sees the offers there', () => {
  async function item() {
    const m = makeService();
    await m.svc.seedDemo(admin);
    await m.svc.setActingRole(admin, { role: 'qa' });
    const r = data(await m.svc.createSnag(admin, { unitId: 'A-13-1302', room: 'Kitchen', discipline: 'plumbing', rawText: 'Water drips under the kitchen sink' }));
    return { m, key: r.issueKey };
  }
  it('a picked fixer in the network gets the job alone; their price and day come back on the item; the sender picks', async () => {
    const { m, key } = await item();
    expect(data(await m.svc.itemFixerJob(admin, { issueKey: key }))).toBeNull();
    const sent = data(await m.svc.sendItemJob(admin, { issueKey: key, fixer: 'Leakwise Plumbing' }));
    expect(sent).toMatchObject({ sent: true, sentTo: [{ fixer: 'Leakwise Plumbing' }] });
    expect(data(await m.svc.sendItemJob(admin, { issueKey: key, fixer: 'Leakwise Plumbing' }))).toMatchObject({ alreadySent: true });
    const jobId = sent.sent ? sent.jobId : '';
    await m.svc.fixerJobReply(admin, { requestKey: `${jobId}-1`, price: 240, earliest: '2030-01-05' });
    expect(data(await m.svc.itemFixerJob(admin, { issueKey: key }))).toMatchObject({ jobId, canPick: true, rows: [{ fixer: 'Leakwise Plumbing', status: 'quoted', price: 240, earliest: '2030-01-05' }] });
    data(await m.svc.pickFixer(admin, { jobId, fixer: 'Leakwise Plumbing' }));
    expect(data(await m.svc.itemFixerJob(admin, { issueKey: key }))).toMatchObject({ picked: 'Leakwise Plumbing', pickedPrice: 240, canPick: false });
  });
  it('a pick outside the network sends to the nearest approved fixers; a contractor cannot send', async () => {
    const { m, key } = await item();
    const sent = data(await m.svc.sendItemJob(admin, { issueKey: key, fixer: 'Bluebonnet Pipeworks' }));
    expect(sent.sent && sent.sentTo.length).toBeGreaterThan(1);
    await m.svc.setActingRole(admin, { role: 'contractor' });
    expect((await m.svc.sendItemJob(admin, { issueKey: key, fixer: 'Leakwise Plumbing' })).ok).toBe(false);
  });
});

describe('F14 and F15: the crew proposes a visit time, the owner answers', () => {
  it('inside the work hours: a working day and from <= time < to', () => {
    const h = { from: '08:00', to: '18:00', days: [1, 2, 3, 4, 5] };
    expect(inHours('2026-12-22T09:30', h)).toBe(true); // a Tuesday
    expect(inHours('2026-12-22T19:00', h)).toBe(false);
    expect(inHours('2026-12-27T10:00', h)).toBe(false); // a Sunday
    expect(inHours('soon', h)).toBeUndefined();
    expect(inHours('2026-12-22T09:30', undefined)).toBeUndefined();
    expect(visitWords('2026-12-22T09:30')).toBe('Tue, Dec 22, 9:30 AM');
  });
  it('a picked time is kept with words; the owner answers and the crew and site team see it', async () => {
    const w = await world();
    await w.svc.setActingRole(admin, { role: 'contractor', issueKey: w.key });
    const sent = await w.svc.needAccess(admin, { issueKey: w.key, when: '', at: '2026-12-22T09:30' });
    expect(sent.ok ? sent.data : sent.error.message).toEqual({ askedOwner: true });
    expect((await w.store.getSnag(w.key))!.accessRequest).toMatch(/^Tue, Dec 22, 9:30 AM/);
    await w.svc.setPersonaView(owner, { persona: 'tenant', unitId: 'A-02-201' });
    expect((await w.svc.answerVisit(owner, { ref: w.key, answer: 'maybe' })).ok).toBe(false);
    expect((await w.svc.answerVisit(owner, { ref: w.key, answer: 'another' })).ok).toBe(true);
    const view = await w.svc.tenantView(owner);
    expect(view.ok && view.data.snags.find((x) => x.ref === w.key)).toMatchObject({ visitAt: '2026-12-22T09:30', visitReply: 'another' });
    const chain = await w.svc.getSnagChain(admin, { issueKey: w.key });
    expect(chain.ok && chain.data.visit).toMatchObject({ at: '2026-12-22T09:30', reply: 'another' });
    // A new proposal clears the old answer.
    await w.svc.needAccess(admin, { issueKey: w.key, when: '', at: '2026-12-23T10:00' });
    const again = await w.svc.getSnagChain(admin, { issueKey: w.key });
    expect(again.ok && again.data.visit).toEqual({ when: 'Wed, Dec 23, 10:00 AM', at: '2026-12-23T10:00' });
  });
});

describe('F10: an issued back charge is a read-only cut on the pay app bar', () => {
  const entry = (issueKey: string, woId: string, charge?: { amount: number; issuedAt?: string }): LedgerEntry => ({ issueKey, unitId: 'A-01-101', room: 'Bath', woId, contractor: 'X', basis: 'workmanship', payerKind: 'back_charge', currency: 'USD', ...(charge ? { charge: { amount: charge.amount, draftedBy: 'a', draftedAt: 'T', ...(charge.issuedAt ? { issuedAt: charge.issuedAt, issuedBy: 'b' } : {}) } } : {}) });
  it('issued charges on this work order only; a draft takes nothing; the net never goes below zero', () => {
    expect(billCut([entry('HL-2', 'WO-1', { amount: 300 })], 'WO-1', 1000)).toBeUndefined();
    expect(billCut([entry('HL-2', 'WO-1', { amount: 300, issuedAt: 'T2' }), entry('HL-1', 'WO-1', { amount: 200.5, issuedAt: 'T2' }), entry('HL-3', 'WO-2', { amount: 99, issuedAt: 'T2' })], 'WO-1', 1000)).toEqual({ items: [{ issueKey: 'HL-1', amount: 200.5 }, { issueKey: 'HL-2', amount: 300 }], total: 500.5, net: 499.5 });
    expect(billCut([entry('HL-2', 'WO-1', { amount: 300, issuedAt: 'T2' })], 'WO-1', 100)?.net).toBe(0);
  });
  it("the billing engineer issues HL-21's charge: WO-111's open pay app carries it; the sheet's own totals stay", async () => {
    const m = makeService();
    await m.svc.seedDemo(admin, {});
    await m.svc.setActingRole(admin, { role: 'approver' });
    const LUMP = { description: 'Tile repair (lump sum) HL-21', quantity: 1, unit: 'item', rate: 900, amount: 900, issueKey: 'HL-21' };
    expect((await m.svc.importRunningBill(admin, { woId: 'WO-111', billNo: 'RA-1', lines: [LUMP] })).ok).toBe(true);
    const before = data(await m.svc.runningBillSheet(admin, { woId: 'WO-111', billNo: 'RA-1' }));
    expect(before.backCharge).toBeUndefined();
    const issued = data(await m.svc.issueCharge(admin, { issueKey: 'HL-21' }));
    const after = data(await m.svc.runningBillSheet(admin, { woId: 'WO-111', billNo: 'RA-1' }));
    expect(after.backCharge?.items).toEqual([{ issueKey: 'HL-21', amount: issued.row.charge!.amount }]);
    expect(after.sheet.totals).toEqual(before.sheet.totals);
  });
});

describe('F12: disputed money is a mark on the unit in the Money lens', () => {
  it("the crew disputes HL-21's who pays: the pay app names the item and its unit until the approver decides", async () => {
    const m = makeService();
    await m.svc.seedDemo(admin, {});
    await m.svc.setActingRole(admin, { role: 'approver' });
    const LUMP = { description: 'Tile repair (lump sum) HL-21', quantity: 1, unit: 'item', rate: 900, amount: 900, issueKey: 'HL-21' };
    expect((await m.svc.importRunningBill(admin, { woId: 'WO-111', billNo: 'RA-1', lines: [LUMP] })).ok).toBe(true);
    expect(data(await m.svc.runningBillSheet(admin, { woId: 'WO-111', billNo: 'RA-1' })).disputed).toBeUndefined();
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-21' });
    data(await m.svc.disputePayer(admin, { issueKey: 'HL-21', reason: 'The grout was ours but the tub leaked first' }));
    await m.svc.setActingRole(admin, { role: 'approver' });
    const unitId = (await m.store.getSnag('HL-21'))!.unitId;
    expect(data(await m.svc.runningBillSheet(admin, { woId: 'WO-111', billNo: 'RA-1' })).disputed).toEqual([{ issueKey: 'HL-21', unitId }]);
  });
});

describe('F7: the decisions in the waiting strip', () => {
  it('a hand-back and a who pays dispute are item decisions; crew evidence, pay apps and fixers are desk tiles', async () => {
    const m = makeService();
    await m.svc.seedDemo(admin, {});
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-3' });
    data(await m.svc.disputeItem(admin, { issueKey: 'HL-3', reason: 'The tiling crew laid this joint' }));
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-21' });
    data(await m.svc.disputePayer(admin, { issueKey: 'HL-21', reason: 'The grout was ours but the tub leaked first' }));
    await m.store.putMeta('fixer:f-1', { id: 'f-1', name: 'Northgate Roof Care', trades: ['roofer'], baseZip: '78727', radiusMiles: 30, licence: 'RC-1', licenceState: 'TX', contact: '512', status: 'pending' });
    await m.svc.setActingRole(admin, { role: 'qa' });
    const d = data(await m.svc.getDashboard(admin));
    expect(d.approvals.find((a) => a.issueKey === 'HL-3' && a.what.startsWith('Pick who fixes it'))).toMatchObject({ role: 'qa' });
    expect(d.approvals.find((a) => a.issueKey === 'HL-21' && a.what === 'Decide the who pays dispute')).toMatchObject({ role: 'approver' });
    expect(d.approvals.every((a) => a.issueKey && a.unitId)).toBe(true);
    const desk = d.desk ?? [];
    expect(desk.find((x) => x.desk?.go === 'fixers')).toMatchObject({ role: 'qa', what: 'Check the fixers who asked to join', desk: { n: 1 } });
    expect(desk.some((x) => x.desk?.go === 'money' && x.role === 'approver')).toBe(true);
    expect(desk.some((x) => x.desk?.go === 'review' && x.role === 'qa')).toBe(true);
  });
});
