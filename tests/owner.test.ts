// Homeowners in the JSM portal: report a problem, follow it, say whether it's fixed. No Jira licence.
import { describe, expect, it, vi } from 'vitest';
import { PropertySetup } from '../src/service/propertySetup';
import { HANDBACK, handBackOf } from '../src/service/service';
import { makeService, photo } from './helpers';

const admin = { accountId: 'akash' };
const owner = { accountId: 'owner-1' };
const stranger = { accountId: 'someone-else' };

async function world() {
  const m = makeService();
  const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
  await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Kitchen', 'Bath'] }, handoverDate: '2026-10-01' });
  await ps.saveContractor(admin, { company: 'Lone Star', trades: ['plumbing', 'architectural'], area: { kind: 'all' }, emails: [] });
  await ps.saveOwners(admin, { owners: [{ unitId: 'A-02-201', email: 'pat@example.test' }] });
  await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', demoMode: true, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' } });
  const report = (key: string, r: Partial<{ email: string; summary: string; description: string; type: string; reporter: string }>) =>
    m.jira.ownerRequests.set(key, { requestTypeId: r.type ?? '321', reporterAccountId: r.reporter ?? owner.accountId, ...(r.email ? { reporterEmail: r.email } : {}), summary: r.summary ?? 'Leak', description: r.description ?? '' });
  return { ...m, ps, report };
}

describe('owner reports from the portal', () => {
  it('matched by the owner list email: a warranty item waiting for the site engineer, linked, with a received note', async () => {
    const w = await world();
    w.report('DCP-9', { email: 'pat@example.test', summary: 'Water under the kitchen sink', description: 'It drips when the tap runs.' });
    const r = await w.svc.ingestOwnerReport('DCP-9');
    expect(r.ok && r.data.issueKey).toBeTruthy();
    const sn = await w.store.getSnag(r.ok ? r.data.issueKey! : '');
    expect(sn).toMatchObject({ unitId: 'A-02-201', room: 'Kitchen', source: 'tenant', triage: 'pending', stage: 'warranty', ownerRequestKey: 'DCP-9', woId: 'C-lone-star-plumbing' });
    expect(w.jira.comments.at(-1)).toMatchObject({ key: 'DCP-9' });
    expect((await w.svc.ingestOwnerReport('DCP-9')).ok).toBe(false);
  });

  it('matched by a unit number in the words; unknown unit: we ask instead of guessing', async () => {
    const w = await world();
    w.report('DCP-10', { summary: 'Unit 102 bath fan is noisy' });
    const r = await w.svc.ingestOwnerReport('DCP-10');
    expect(r.ok && (await w.store.getSnag(r.data.issueKey!))?.unitId).toBe('A-01-102');
    w.report('DCP-11', { summary: 'My door sticks' });
    const ask = await w.svc.ingestOwnerReport('DCP-11');
    expect(ask.ok && ask.data.asked).toBe(true);
    expect(w.jira.comments.at(-1)?.body).toMatch(/unit number/);
  });

  it('repair-step requests (our own type) are not owner reports', async () => {
    const w = await world();
    w.report('DCP-12', { type: '320', summary: 'HL-1 repair steps' });
    expect((await w.svc.ingestOwnerReport('DCP-12')).ok).toBe(false);
  });

  it('the owner sees plain status; only the reporter can answer; "not fixed" opens a proven-repair comeback', async () => {
    const w = await world();
    w.report('DCP-20', { email: 'pat@example.test', summary: 'Scuffed paint in the bath' });
    const key = (await w.svc.ingestOwnerReport('DCP-20')) as { ok: true; data: { issueKey: string } };
    const k = key.data.issueKey;
    expect((await w.svc.ownerView(stranger, { requestKey: 'DCP-20' })).ok).toBe(false);
    const v1 = await w.svc.ownerView(owner, { requestKey: 'DCP-20' });
    expect(v1.ok && v1.data).toMatchObject({ label: 'Reported', canConfirm: false });
    // QA accepts, contractor fixes, someone else verifies
    await w.svc.setActingRole(admin, { role: 'qa' });
    expect((await w.svc.triageSnag(admin, { issueKey: k, decision: 'accept', discipline: 'architectural', room: 'Bath' })).ok).toBe(true);
    await w.svc.setActingRole(admin, { role: 'contractor', issueKey: k });
    await w.svc.recordStage(admin, { issueKey: k, seq: 1, photoKey: await photo(w.svc, admin, k, 'o1') });
    const qa2 = { accountId: 'qa-2' };
    await w.svc.setActingRole(qa2, { role: 'qa' });
    expect((await w.svc.signAndClose(qa2, { issueKey: k })).ok).toBe(true);
    expect(w.jira.comments.filter((c) => c.key === 'DCP-20').map((c) => c.body.split('.')[0])).toContain('Proven');
    const v2 = await w.svc.ownerView(owner, { requestKey: 'DCP-20' });
    expect(v2.ok && v2.data.canConfirm).toBe(true);
    const no = await w.svc.ownerConfirm(owner, { requestKey: 'DCP-20', fixed: false, note: 'Still marked' });
    expect(no.ok && no.data.comeback).toBeTruthy();
    const back = await w.store.getSnag(no.ok ? no.data.comeback! : '');
    expect(back).toMatchObject({ lane: 'proven', comebackOf: k, ownerRequestKey: 'DCP-20' });
    // The back-link is stored on the original when the comeback is made: the panel reads it without scanning every item.
    expect((await w.store.getSnag(k))?.cameBackAs).toBe(back!.issueKey);
    const scan = vi.spyOn(w.store, 'listSnags');
    const chain = await w.svc.getSnagChain(admin, { issueKey: k });
    expect(chain.ok && chain.data.cameBackAs).toBe(back!.issueKey);
    expect(scan).not.toHaveBeenCalled();
    scan.mockRestore();
    expect((await w.svc.ownerView(owner, { requestKey: 'DCP-20' })).ok && (await w.svc.ownerView(owner, { requestKey: 'DCP-20' }) as any).data.issueKey).toBe(back!.issueKey);
  });
});

describe('quick fixes reach the contractor portal', () => {
  it('a routed quick fix gets a portal request at once; the portal asks for one after photo', async () => {
    const w = await world();
    await w.svc.setActingRole(admin, { role: 'qa' });
    const r = await w.svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'architectural', rawText: 'Chipped tile edge' });
    const k = r.ok ? r.data.issueKey : '';
    const sn = await w.store.getSnag(k);
    expect(sn?.portalRequestKey).toMatch(/^DCP-/);
    const view = await w.svc.portalView(admin, { requestKey: sn!.portalRequestKey! });
    expect(view.ok && view.data.next).toMatchObject({ seq: 1, name: 'After photo' });
  });
});

describe('contractor: not ours, need access', () => {
  it('not ours: back to the site engineer with the reason; need access: the owner is asked on their request', async () => {
    const w = await world();
    w.report('DCP-30', { email: 'pat@example.test', summary: 'Kitchen tap drips' });
    const r = (await w.svc.ingestOwnerReport('DCP-30')) as { ok: true; data: { issueKey: string } };
    const k = r.data.issueKey;
    await w.svc.setActingRole(admin, { role: 'qa' });
    await w.svc.triageSnag(admin, { issueKey: k, decision: 'accept', discipline: 'plumbing', room: 'Kitchen' });
    await w.svc.setActingRole(admin, { role: 'contractor', issueKey: k });
    expect((await w.svc.needAccess(admin, { issueKey: k, when: 'Tue 9–11am' })).ok).toBe(true);
    expect(w.jira.comments.at(-1)).toMatchObject({ key: 'DCP-30' });
    expect(w.jira.comments.at(-1)?.body).toMatch(/Tue 9–11am/);
    expect((await w.svc.disputeItem(admin, { issueKey: k, reason: '' })).ok).toBe(false);
    expect((await w.svc.disputeItem(admin, { issueKey: k, reason: 'Tiling crew laid this' })).ok).toBe(true);
    const sn = await w.store.getSnag(k);
    expect(sn?.woId).toBe('');
    // The hand-back is kept, so the tower marks the unit until a contractor is picked again.
    expect(await w.store.getMeta(HANDBACK + k)).toBeTruthy();
    // The site engineer is told on the item, as for every decision that waits on them (src/core/notify.ts).
    expect(w.jira.issueComments.filter((c) => c.issueKey === k).map((c) => c.text).join(' ')).toMatch(/handed it back as not their work.*pick of another contractor/);
    expect(handBackOf(sn!, true)).toBe('notOurs');
    expect(handBackOf({ ...sn!, woId: 'WO-9' }, true)).toBe('access');
    expect(handBackOf({ ...sn!, woId: 'WO-9', accessRequest: undefined }, true)).toBeUndefined();
    expect(handBackOf({ ...sn!, state: 'closed' }, true)).toBeUndefined();
    await w.svc.setActingRole(admin, { role: 'qa' });
    await w.svc.setPersonaView(admin, { persona: 'developer' });
    const chain = await w.svc.getSnagChain(admin, { issueKey: k });
    expect(chain.ok && chain.data.waitingOn).toBe('QA: pick a contractor');
    const plan = await w.svc.getPlanView(admin);
    expect(plan.ok && plan.data.units.flatMap((u) => u.snags).find((x) => x.issueKey === k)?.handBack).toBe('notOurs');

  });

  it('assign: an optional reason is kept in the audit, trimmed; none is stored when none is given', async () => {
    const w = await world();
    await w.svc.setActingRole(admin, { role: 'qa' });
    const made = await w.svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'plumbing', rawText: 'Tap drips at the basin' });
    const k = made.ok ? made.data.issueKey : '';
    const wos = (await w.store.listWorkOrders()).filter((x) => x.discipline === 'plumbing');
    const assigned = async () => (await w.store.listAudit(k)).filter((a) => a.action === 'contractor_assigned').at(-1)?.detail;
    expect((await w.svc.assignContractor(admin, { issueKey: k, woId: wos[0].woId, reason: '  Closer, and free this week  ' })).ok).toBe(true);
    expect(await assigned()).toMatchObject({ woId: wos[0].woId, reason: 'Closer, and free this week' });
    expect((await w.svc.assignContractor(admin, { issueKey: k, woId: wos[0].woId })).ok).toBe(true);
    expect(await assigned()).not.toHaveProperty('reason');
    // The role rule is unchanged: a contractor cannot assign, with or without a reason.
    await w.svc.setActingRole(admin, { role: 'contractor', issueKey: k });
    expect(await w.svc.assignContractor(admin, { issueKey: k, woId: wos[0].woId, reason: 'Ours' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  });

  it('electrical work never goes to a finishes work order: a licensed trade takes only its own trade\'s work', async () => {
    const w = await world();
    await w.svc.setActingRole(admin, { role: 'qa' });
    const made = await w.svc.createSnag(admin, { unitId: 'A-02-201', room: 'Kitchen', discipline: 'electrical', rawText: 'Outlet by the window has no power' });
    const k = made.ok ? made.data.issueKey : '';
    const r = await w.svc.assignContractor(admin, { issueKey: k, woId: 'C-lone-star-architectural', reason: 'They are on site' });
    expect(!r.ok && r.error.message).toBe("Electrical work needs a licensed electrician. Lone Star's work order is for Finishes. Add a licensed electrician in Settings.");
    expect((await w.store.getSnag(k))).toMatchObject({ woId: '', discipline: 'electrical' });
    // Finishes work may still go to the finishes work order.
    const paint = await w.svc.createSnag(admin, { unitId: 'A-02-201', room: 'Kitchen', discipline: 'architectural', rawText: 'Paint scuff by the door' });
    expect((await w.svc.assignContractor(admin, { issueKey: paint.ok ? paint.data.issueKey : '', woId: 'C-lone-star-architectural' })).ok).toBe(true);
  });
});

import { FakePeople } from '../src/service/memory';
import { HandoverService } from '../src/service/service';
describe('suggested checker (people with a checking role; teammates first)', () => {
  it('only the site engineer and approvers, teammates first; never a bot, someone with no role, or anyone who did work on it', async () => {
    const w = await world();
    const people = new FakePeople();
    // Codegeist sites carry bot accounts of Jira's person type in every project: only a SmartSnagFix role counts.
    people.team.set('akash', ['priya', 'ravi', 'bob', 'dana']);
    people.project = [{ accountId: 'config-fy26-bot', name: 'config-fy26-bot' }, { accountId: 'sam', name: 'Sam' }, { accountId: 'akash', name: 'Akash' }];
    await w.store.putSettings({ ...(await w.store.getSettings()), roleMap: { priya: 'qa', ravi: 'qa', sam: 'approver', dana: 'contractor', akash: 'qa' } });
    const svc = new HandoverService({ store: w.store, jira: w.jira, confluence: w.confluence, people });
    await svc.setActingRole(admin, { role: 'qa' });
    const r = await svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'architectural', rawText: 'Chipped tile edge' });
    const k = r.ok ? r.data.issueKey : '';
    // ravi records the after photo: he can't be suggested
    const ravi = { accountId: 'ravi' };
    await svc.setActingRole(ravi, { role: 'contractor', issueKey: k });
    // This service is built here, outside the test helper, so it stamps the capture time the way the app does.
    await svc.recordStage(ravi, { issueKey: k, seq: 1, photoKey: await photo(svc, ravi, k, 'r1'), capturedAt: new Date().toISOString() });
    const s = await svc.suggestChecker(admin, { issueKey: k });
    expect(s.ok && s.data.people.map((x) => [x.accountId, x.why])).toEqual([['priya', 'Site engineer, on your team'], ['sam', 'Approver']]);
  });
});

describe('portal access without a Jira licence', () => {
  it('crew emails become portal customers mapped to their company and see their own repair requests; owners are invited too', async () => {
    const w = await world();
    const saved = await w.ps.saveContractor(admin, { company: 'Lone Star', trades: ['plumbing', 'architectural'], area: { kind: 'all' }, emails: ['mike@lonestar.test'] }, 'Lone Star');
    expect(saved.ok && saved.data.invited).toBe(1);
    const mike = w.jira.customers.get('mike@lonestar.test')!;
    expect((await w.store.getSettings()).portalCompanyMap?.[mike]).toBe('Lone Star');
    await w.svc.setActingRole(admin, { role: 'qa' });
    const r = await w.svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'architectural', rawText: 'Chipped tile edge' });
    const req = (await w.store.getSnag(r.ok ? r.data.issueKey : ''))!.portalRequestKey!;
    expect(w.jira.participants.get(req)).toContain(mike);
    // Mike, as a portal customer (no SmartSnagFix role), can open his request and record the after photo.
    const view = await w.svc.portalView({ accountId: mike }, { requestKey: req });
    expect(view.ok && view.data.company).toBe('Lone Star');
    const own = await w.ps.saveOwners(admin, { owners: [{ unitId: 'A-01-102', email: 'jo@home.test' }] });
    expect(own.ok && own.data.invited).toBe(1);
  });
});

describe('daily overdue nudge', () => {
  it('one comment per overdue item per day, on the contractor request and the owner request', async () => {
    const w = await world();
    w.report('DCP-40', { email: 'pat@example.test', summary: 'Kitchen tap drips' });
    const r = (await w.svc.ingestOwnerReport('DCP-40')) as { ok: true; data: { issueKey: string } };
    await w.svc.setActingRole(admin, { role: 'qa' });
    await w.svc.triageSnag(admin, { issueKey: r.data.issueKey, decision: 'accept', discipline: 'plumbing', room: 'Kitchen' });
    const sn = (await w.store.getSnag(r.data.issueKey))!;
    await w.store.putSnag({ ...sn, raisedAt: '2026-10-01T12:00:00.000Z', portalRequestKey: 'DCP-41' });
    const before = w.jira.comments.length;
    expect((await w.svc.nudgeOverdue()).nudged).toBe(1);
    expect(w.jira.comments.slice(before).map((c) => c.key).sort()).toEqual(['DCP-40', 'DCP-41']);
    expect((await w.svc.nudgeOverdue()).nudged).toBe(0);
  });

  it('never writes back an old copy of an item signed off while the nudge was commenting (audit #3)', async () => {
    const w = await world();
    w.report('DCP-40', { email: 'pat@example.test', summary: 'Kitchen tap drips' });
    const r = (await w.svc.ingestOwnerReport('DCP-40')) as { ok: true; data: { issueKey: string } };
    await w.svc.setActingRole(admin, { role: 'qa' });
    await w.svc.triageSnag(admin, { issueKey: r.data.issueKey, decision: 'accept', discipline: 'plumbing', room: 'Kitchen' });
    const sn = (await w.store.getSnag(r.data.issueKey))!;
    await w.store.putSnag({ ...sn, raisedAt: '2026-10-01T12:00:00.000Z', portalRequestKey: 'DCP-41' });
    // QA signs and closes it while the nudge posts its comment.
    const comment = w.jira.commentOnRequest.bind(w.jira);
    w.jira.commentOnRequest = async (key: string, body: string) => {
      const cur = (await w.store.getSnag(r.data.issueKey))!;
      if (cur.state !== 'closed') await w.store.putSnag({ ...cur, state: 'closed' });
      return comment(key, body);
    };
    await w.svc.nudgeOverdue();
    expect((await w.store.getSnag(r.data.issueKey))?.state).toBe('closed');
  });
});

describe('K1: the owner card in the portal reads its own photos', () => {
  it('ownerPhoto answers the reporter for photos of their item, nobody else, nothing else', async () => {
    const w = await world();
    w.report('DCP-30', { email: 'pat@example.test', summary: 'Water under the kitchen sink' });
    const k = ((await w.svc.ingestOwnerReport('DCP-30')) as { ok: true; data: { issueKey: string } }).data.issueKey;
    w.report('DCP-31', { email: 'pat@example.test', summary: 'Door sticks in the bath' });
    const k2 = ((await w.svc.ingestOwnerReport('DCP-31')) as { ok: true; data: { issueKey: string } }).data.issueKey;
    await w.svc.setActingRole(admin, { role: 'qa' });
    const mine = await photo(w.svc, admin, k, 'k1');
    const other = await photo(w.svc, admin, k2, 'k1b');
    const got = await w.svc.ownerCardPhoto(owner, { requestKey: 'DCP-30', photoKey: mine });
    expect(got.ok && got.data.dataUrl).toMatch(/^data:image/);
    expect((await w.svc.ownerCardPhoto(stranger, { requestKey: 'DCP-30', photoKey: mine })).ok).toBe(false);
    expect((await w.svc.ownerCardPhoto(owner, { requestKey: 'DCP-30', photoKey: other })).ok).toBe(false);
  });

  it('K6: a reopened item carries the comeback\'s own card, so "We reopened it as" goes to that card', async () => {
    const w = await world();
    w.report('DCP-32', { email: 'pat@example.test', summary: 'Water under the kitchen sink' });
    const k = ((await w.svc.ingestOwnerReport('DCP-32')) as { ok: true; data: { issueKey: string } }).data.issueKey;
    const sn = (await w.store.getSnag(k))!;
    // A staff re-check found it not fixed: a comeback linked to the owner's item, raised by the site team.
    await w.store.putSnag({ ...sn, issueKey: 'HL-900', ownerRequestKey: undefined, comebackOf: k, raisedAt: '2026-12-20T10:00:00.000Z' });
    const v = await w.svc.ownerView(owner, { requestKey: 'DCP-32' });
    expect(v.ok && v.data.comeback).toBe('HL-900');
    expect(v.ok && v.data.comebackCard?.ref).toBe('HL-900');
    expect(v.ok && v.data.card?.ref).toBe(k);
  });

  it('the portal allows ownerPhoto and still refuses getPhoto', async () => {
    const { mayCall } = await import('../src/service/surfaces');
    const ctx = { moduleKey: 'hl-portal-step', accountType: 'customer' };
    expect(mayCall('ownerCardPhoto', ctx)).toBe(true);
    expect(mayCall('getPhoto', ctx)).toBe(false);
  });
});
