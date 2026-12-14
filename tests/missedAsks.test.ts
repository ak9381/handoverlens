// Three owner asks: the QA walk checklist (M1), "something else got damaged" (R4) and the approver's decision on a
// contractor's who pays dispute (C1). docs/planning ASK-AUDIT-15DEC.md and SCENARIOS-DEEPDIVE-15DEC.md.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService, photo } from './helpers';
import type { Persona, Role } from '../src/core/types';
import { checkPointsFor, failWords, walkCounts, walkRooms } from '../src/core/qaWalk';
import { itemThread } from '../src/core/thread';

const me = { accountId: 'akash' };
const UNIT = 'A-12-1204';

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role) => expect((await ctx.svc.setActingRole(me, { role })).ok).toBe(true);
  const persona = async (p: Persona, company?: string) => expect((await ctx.svc.setPersonaView(me, { persona: p, ...(company ? { company } : {}) })).ok).toBe(true);
  return { ...ctx, as, persona };
}

describe('check points per room', () => {
  it('gives each room kind its own points and the general ones otherwise', () => {
    expect(checkPointsFor('Master bath').map((p) => p.id)).toContain('toilet');
    expect(checkPointsFor('Bath 2').map((p) => p.id)).toContain('shower');
    expect(checkPointsFor('Kitchen').map((p) => p.id)).toContain('cabinets');
    expect(checkPointsFor('Bedroom 2').map((p) => p.id)).toContain('closet');
    expect(checkPointsFor('Balcony').map((p) => p.id)).toContain('railing');
    expect(checkPointsFor('Living').map((p) => p.id)).toEqual(['walls', 'ceiling', 'floor', 'door', 'window', 'power', 'light', 'air']);
    for (const r of ['Master bath', 'Kitchen', 'Laundry', 'Bedroom 1', 'Balcony', 'Garage', 'Exterior', 'Den']) {
      const ids = checkPointsFor(r).map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it('counts a point never marked as not checked', () => {
    const rooms = walkRooms(['Living', 'Kitchen'], { unitId: 'u', marks: { Living: { walls: { mark: 'pass', by: 'a', at: 't' }, floor: { mark: 'fail', by: 'a', at: 't', issueKey: 'HL-9' } } }, walks: [] });
    expect(rooms[0]).toMatchObject({ checked: 2, failed: 1 });
    expect(rooms[1]).toMatchObject({ checked: 0, failed: 0 });
    const all = checkPointsFor('Living').length + checkPointsFor('Kitchen').length;
    expect(walkCounts(rooms)).toEqual({ pass: 1, fail: 1, none: all - 2 });
    expect(failWords('Kitchen', checkPointsFor('Kitchen')[0], '  door   rubs ')).toBe('Cabinets and doors in Kitchen failed the QA walk: door rubs');
  });
});

describe('QA walk of a unit (M1)', () => {
  it('walks room by room: pass, fail raises a prefilled item with its photo, finish records who and when', async () => {
    const { svc, store, as } = await setup();
    await as('qa');
    const w0 = await svc.getQaWalk(me, { unitId: UNIT });
    if (!w0.ok) throw new Error(JSON.stringify(w0));
    expect(w0.data.rooms.map((r) => r.room)).toEqual((await store.getUnit(UNIT))!.rooms);
    expect(w0.data).toMatchObject({ canWalk: true, label: expect.stringContaining('1204') });
    const pass = await svc.markWalkPoint(me, { unitId: UNIT, room: 'Kitchen', point: 'cabinets', mark: 'pass' });
    expect(pass.ok && pass.data.rooms.find((r) => r.room === 'Kitchen')!.checked).toBe(1);
    // Fail needs a photo, then raises the item at the unit, room and point, routed like any raise.
    expect((await svc.walkFail(me, { unitId: UNIT, room: 'Kitchen', point: 'faucet', words: 'drips' })).ok).toBe(false);
    const f = await svc.walkFail(me, { unitId: UNIT, room: 'Kitchen', point: 'faucet', words: 'Drips at the base', dataUrl: jpeg('walk-faucet') });
    if (!f.ok) throw new Error(JSON.stringify(f));
    const sn = (await store.getSnag(f.data.issueKey))!;
    expect(sn).toMatchObject({ unitId: UNIT, room: 'Kitchen', discipline: 'plumbing', rawText: 'Sink and faucet in Kitchen failed the QA walk: Drips at the base', raisedBy: 'akash:qa' });
    expect(sn.photoKey).toBeTruthy();
    expect(f.data.walk.rooms.find((r) => r.room === 'Kitchen')).toMatchObject({ checked: 2, failed: 1 });
    // A raised point cannot be raised twice or quietly flipped to Pass.
    expect((await svc.walkFail(me, { unitId: UNIT, room: 'Kitchen', point: 'faucet', dataUrl: jpeg('again') })).ok).toBe(false);
    expect((await svc.markWalkPoint(me, { unitId: UNIT, room: 'Kitchen', point: 'faucet', mark: 'pass' })).ok).toBe(false);
    const done = await svc.finishQaWalk(me, { unitId: UNIT });
    if (!done.ok) throw new Error(JSON.stringify(done));
    expect(done.data.last).toMatchObject({ by: 'akash:qa', pass: 1, fail: 1, failed: [f.data.issueKey], byName: expect.any(String) });
    expect(done.data.rooms.every((r) => r.checked === 0)).toBe(true);
  });

  it('refuses a bad room or point, an empty finish and anyone but QA', async () => {
    const { svc, as, persona } = await setup();
    await as('qa');
    expect((await svc.markWalkPoint(me, { unitId: UNIT, room: 'Garage', point: 'walls', mark: 'pass' })).ok).toBe(false);
    expect((await svc.markWalkPoint(me, { unitId: UNIT, room: 'Kitchen', point: 'toilet', mark: 'pass' })).ok).toBe(false);
    expect((await svc.markWalkPoint(me, { unitId: UNIT, room: 'Kitchen', point: 'sink', mark: 'fail' as never })).ok).toBe(false);
    expect((await svc.finishQaWalk(me, { unitId: UNIT })).ok).toBe(false);
    await as('witness');
    const w = await svc.getQaWalk(me, { unitId: UNIT });
    expect(w.ok && w.data.canWalk).toBe(false);
    expect((await svc.markWalkPoint(me, { unitId: UNIT, room: 'Kitchen', point: 'cabinets', mark: 'pass' })).ok).toBe(false);
    await persona('contractor', 'AquaSeal Contractors');
    expect((await svc.getQaWalk(me, { unitId: UNIT })).ok).toBe(false);
    await persona('tenant');
    expect((await svc.getQaWalk(me, { unitId: UNIT })).ok).toBe(false);
  });
});

describe('Something else got damaged (R4)', () => {
  it('raises a linked item whose cause draft charges the repairing work order', async () => {
    const { svc, store, jira, as, persona } = await setup();
    await as('qa');
    const r = await svc.raiseDamage(me, { issueKey: 'HL-8', room: 'Living', discipline: 'plumbing', words: 'Drilled into the pipe behind the new outlet, water leak at the baseboard', dataUrl: jpeg('damage') });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.chargedTo).toBe('WO-121 (VoltLine Electric)');
    const key = r.data.issueKey;
    const sn = (await store.getSnag(key))!;
    expect(sn).toMatchObject({ unitId: 'A-05-0504', room: 'Living', lane: 'proven', causedBy: { issueKey: 'HL-8', woId: 'WO-121' }, rawText: 'Damaged during the repair of HL-8: Drilled into the pipe behind the new outlet, water leak at the baseboard' });
    // The original stays as signed; it carries the back-link.
    expect(await store.getSnag('HL-8')).toMatchObject({ state: 'closed', damaged: [key] });
    expect(jira.links.get('HL-8')).toBe(key);
    expect((await store.getPlan(key))?.proposedCause).toBe('other_trade');
    const names = (a: string) => a;
    expect(itemThread(await store.listAudit(key), [], names, () => undefined).map((x) => x.words)).toContain('Damaged during the repair of HL-8');
    expect(itemThread(await store.listAudit('HL-8'), [], names, () => undefined).map((x) => x.words)).toContain(`Something else got damaged during the repair: ${key}`);
    // The plumber records other trade without naming the work order: the repairing one is filled in.
    await persona('contractor', 'AquaSeal Contractors');
    const rec = await svc.recordRca(me, { issueKey: key, method: 'looked at it', causeClass: 'other_trade', note: 'The electrician drilled the pipe', photoKey: await photo(svc, me, key, 'rca') });
    expect(rec.ok, JSON.stringify(rec)).toBe(true);
    expect((await store.getRca(key))?.causedByWo).toBe('WO-121');
    await persona('developer');
    await as('qa');
    expect((await svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true })).ok).toBe(true);
    const payer = await svc.draftPayerFor(me, { issueKey: key });
    expect(payer.ok && payer.data).toMatchObject({ payerKind: 'back_charge', payerWoId: 'WO-121', status: 'draft' });
  });

  it('refuses before any repair work, without a photo or words, and for anyone but QA', async () => {
    const { svc, as } = await setup();
    await as('qa');
    expect((await svc.raiseDamage(me, { issueKey: 'HL-4', room: 'Master bedroom', discipline: 'architectural', words: 'Scuffed wall', dataUrl: jpeg('x') })).ok).toBe(false);
    expect((await svc.raiseDamage(me, { issueKey: 'HL-14', room: 'Bath', discipline: 'architectural', words: 'Cracked tile' })).ok).toBe(false);
    expect((await svc.raiseDamage(me, { issueKey: 'HL-14', room: 'Bath', discipline: 'architectural', words: 'ok', dataUrl: jpeg('y') })).ok).toBe(false);
    expect((await svc.raiseDamage(me, { issueKey: 'HL-14', room: 'Garage', discipline: 'architectural', words: 'Cracked tile', dataUrl: jpeg('z') })).ok).toBe(false);
    await as('witness');
    expect((await svc.raiseDamage(me, { issueKey: 'HL-14', room: 'Bath', discipline: 'architectural', words: 'Cracked tile', dataUrl: jpeg('w') })).ok).toBe(false);
  });
});

describe('Who pays dispute (C1)', () => {
  it('the contractor disputes; it waits on the approver, who changes the cause with a reason; the contractor is told', async () => {
    const { svc, store, jira, as, persona } = await setup();
    const sn = (await store.getSnag('HL-1'))!;
    await store.atomically([{ kind: 'snag', value: { ...sn, portalRequestKey: 'DCP-1' } }]);
    await persona('contractor', 'VoltLine Electric');
    expect((await svc.disputePayer(me, { issueKey: 'HL-1', reason: 'Not ours at all' })).ok).toBe(false);
    await persona('contractor', 'AquaSeal Contractors');
    expect((await svc.disputePayer(me, { issueKey: 'HL-1', reason: 'no' })).ok).toBe(false);
    const d = await svc.disputePayer(me, { issueKey: 'HL-1', reason: 'The grout was supplied by the builder and failed' });
    expect(d.ok, JSON.stringify(d)).toBe(true);
    expect((await svc.disputePayer(me, { issueKey: 'HL-1', reason: 'Again with feeling' })).ok).toBe(false);
    expect(await store.getPayer('HL-1')).toMatchObject({ status: 'draft', dispute: { reason: 'The grout was supplied by the builder and failed', company: 'AquaSeal Contractors' } });
    // The contractor cannot decide its own dispute.
    expect((await svc.decideDispute(me, { issueKey: 'HL-1', decision: 'uphold', reason: 'Looks right to me' })).ok).toBe(false);
    await persona('developer');
    await as('approver');
    const w = await svc.waitingFor(me, { issueKey: 'HL-1' });
    expect(w.ok && w.data).toMatchObject({ decision: 'dispute', mine: true });
    expect((await svc.reviewPayer(me, { issueKey: 'HL-1', decision: 'confirm' })).ok).toBe(false);
    expect((await svc.decideDispute(me, { issueKey: 'HL-1', decision: 'change', reason: 'ok', causeClass: 'material' })).ok).toBe(false);
    expect((await svc.decideDispute(me, { issueKey: 'HL-1', decision: 'change', reason: 'Builder supplied the grout', causeClass: 'workmanship' })).ok).toBe(false);
    expect((await svc.decideDispute(me, { issueKey: 'HL-1', decision: 'change', reason: 'Builder supplied the grout', causeClass: 'other_trade' })).ok).toBe(false);
    const r = await svc.decideDispute(me, { issueKey: 'HL-1', decision: 'change', reason: 'The builder supplied the grout', causeClass: 'material' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.told).toBe(true);
    expect(r.data.payer).toMatchObject({ payerKind: 'supplier_claim', status: 'confirmed', confirmedBy: 'akash:approver', dispute: { decision: 'changed', from: 'workmanship', to: 'material', decisionReason: 'The builder supplied the grout' } });
    expect((await store.getRca('HL-1'))?.causeClass).toBe('material');
    expect(jira.comments.at(-1)).toMatchObject({ key: 'DCP-1', body: expect.stringContaining('changed the cause to material') });
    const words = itemThread(await store.listAudit('HL-1'), [], (a) => a, () => undefined);
    expect(words.find((x) => x.action === 'payer_disputed')).toMatchObject({ reason: 'The grout was supplied by the builder and failed' });
    expect(words.find((x) => x.action === 'dispute_decided')).toMatchObject({ words: 'Decided the dispute: changed the cause from workmanship to material', reason: 'The builder supplied the grout' });
    const after = await svc.waitingFor(me, { issueKey: 'HL-1' });
    expect(after.ok && after.data).toBeNull();
    expect((await svc.decideDispute(me, { issueKey: 'HL-1', decision: 'uphold', reason: 'Second thoughts here' })).ok).toBe(false);
    await persona('contractor', 'AquaSeal Contractors');
    expect((await svc.disputePayer(me, { issueKey: 'HL-1', reason: 'One more time please' })).ok).toBe(false);
  });

  it('uphold keeps the draft and confirms it; QA cannot decide', async () => {
    const { svc, store, as, persona } = await setup();
    const before = (await store.getPayer('HL-16'))!;
    await persona('contractor', 'AquaSeal Contractors');
    expect((await svc.disputePayer(me, { issueKey: 'HL-16', reason: 'The tile setter cut the membrane' })).ok).toBe(true);
    await persona('developer');
    await as('qa');
    expect((await svc.decideDispute(me, { issueKey: 'HL-16', decision: 'uphold', reason: 'Photos show the joint' })).ok).toBe(false);
    await as('approver');
    const r = await svc.decideDispute(me, { issueKey: 'HL-16', decision: 'uphold', reason: 'The step 8 photo shows the open joint' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.told).toBe(false);
    expect(r.data.payer).toMatchObject({ payer: before.payer, payerKind: before.payerKind, status: 'confirmed', dispute: { decision: 'upheld' } });
    expect((await store.getRca('HL-16'))?.causeClass).toBe('workmanship');
  });

  it('the approver who recorded the cause may not decide; the portal path checks the person', async () => {
    const { svc, store, as, persona } = await setup();
    const rca = (await store.getRca('HL-22'))!;
    await store.atomically([{ kind: 'rca', value: { ...rca, recordedBy: 'akash:approver' } }]);
    await persona('contractor', 'AquaSeal Contractors');
    expect((await svc.disputePayer(me, { issueKey: 'HL-22', reason: 'Not our workmanship here' })).ok).toBe(true);
    await persona('developer');
    await as('approver');
    const w = await svc.waitingFor(me, { issueKey: 'HL-22' });
    expect(w.ok && w.data).toMatchObject({ decision: 'dispute', why: expect.stringContaining('another approver') });
    const r = await svc.decideDispute(me, { issueKey: 'HL-22', decision: 'uphold', reason: 'It was workmanship' });
    expect(!r.ok && r.error.code).toBe('SOD_VIOLATION');
    expect((await svc.portalDisputePayer({ accountId: 'stranger' }, { requestKey: 'DCP-404', reason: 'Not ours at all' })).ok).toBe(false);
  });
});
