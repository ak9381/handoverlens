// The owner's report still files the Jira item exactly as before, and now returns "What happens next" from rules.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { PropertySetup } from '../src/service/propertySetup';

const me = { accountId: 'akash' };

async function asOwner(unitId = 'A-12-1204') {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const r = await ctx.svc.setPersonaView(me, { persona: 'tenant', unitId });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return ctx;
}

describe('tenantRaiseSnag: what happens next', () => {
  it('a dangerous leak: the Jira item as before, the water safety line, Texas rules, the work order plumber, MS-WP-03 steps', async () => {
    const { svc, store } = await asOwner();
    const r = await svc.tenantRaiseSnag(me, { room: 'Kitchen', description: 'Water leaking under the kitchen sink cabinet', urgent: true });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    const sn = await store.getSnag(r.data.ref);
    expect(sn).toMatchObject({ source: 'tenant', triage: 'pending', urgent: true, discipline: 'plumbing' });
    const n = r.data.next!;
    expect(n.ref).toBe(r.data.ref);
    expect(n.hazard).toBe('water');
    expect(n.safety).toBe('Make it safe first. Turn off the water at the main valve.');
    expect(n.rights?.state).toBe('Texas, USA');
    expect(n.rights?.days[0]).toMatchObject({ at: 35, cite: 'Tex. Prop. Code §27.004(a)' });
    expect(n.assigned).toBe('AquaSeal Contractors');
    expect(n.procedure?.title).toMatch(/MS-WP-03/);
    expect(n.procedure?.steps.map((s) => s.stepNo)).toEqual([1, 3, 5, 6, 7]);
    // The owner has no Jira seat: staff see the link on the Owners lens (ownerNextForUnit).
    expect(n.link).toBeUndefined();
  });
  it('no danger: no safety line; an electrical fault gets the electrical procedure', async () => {
    const { svc } = await asOwner();
    const r = await svc.tenantRaiseSnag(me, { room: 'Kitchen', description: 'The outlet by the fridge is on the wrong wall, outlet position' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.data.next).toMatchObject({ hazard: 'none', safety: '', trade: 'electrical', assigned: 'VoltLine Electric' });
    expect(r.data.next?.procedure?.title).toMatch(/MS-EL-02/);
  });
  it('a fixer the site engineer approved in Settings is ranked in Who can fix this; a pending one is not', async () => {
    const { svc, store } = await asOwner();
    const f = { trades: ['plumber'], baseZip: '78702', radiusMiles: 20, licence: 'M-4410', licenceState: 'TX', contact: '512-555-0177' };
    await store.putMeta('fixer:f-1', { ...f, id: 'f-1', name: 'Eastside Leak Repair', status: 'approved' });
    await store.putMeta('fixer:f-2', { ...f, id: 'f-2', name: 'Waiting Pipes', status: 'pending' });
    const r = await svc.nearbyContractors(me, { trade: 'plumbing' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    const names = r.data.nearby.map((n) => n.name);
    expect(names).toContain('Eastside Leak Repair');
    expect(names).not.toContain('Waiting Pipes');
    expect(r.data.nearby.find((n) => n.name === 'Eastside Leak Repair')).toMatchObject({ onWorkOrder: false, licence: 'License TX M-4410' });
    expect((await svc.nearbyContractors(me, { trade: 'electrical' })).ok && !JSON.stringify(await svc.nearbyContractors(me, { trade: 'electrical' })).includes('Eastside')).toBe(true);
  });
  it('the portal owner gets the card (status, cover) and what happens next, with no Jira link', async () => {
    const m = makeService();
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    await ps.createProperty(me, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Kitchen', 'Bath'] }, handoverDate: '2026-10-01' });
    await ps.saveContractor(me, { company: 'Lone Star', trades: ['plumbing', 'architectural'], area: { kind: 'all' }, emails: [] });
    await ps.saveOwners(me, { owners: [{ unitId: 'A-02-201', email: 'pat@example.test' }] });
    await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', demoMode: true, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' } });
    m.jira.ownerRequests.set('DCP-9', { requestTypeId: '321', reporterAccountId: 'owner-1', reporterEmail: 'pat@example.test', summary: 'Water gushing under the kitchen sink', description: 'The pipe burst.' });
    expect((await m.svc.ingestOwnerReport('DCP-9')).ok).toBe(true);
    const v = await m.svc.ownerView({ accountId: 'owner-1' }, { requestKey: 'DCP-9' });
    expect(v.ok, JSON.stringify(v)).toBe(true);
    if (!v.ok) return;
    expect(v.data.card).toMatchObject({ room: 'Kitchen', reportedBy: 'you' });
    expect(v.data.card?.cover.kind).toBe('systems');
    expect(v.data.next).toMatchObject({ hazard: 'water', assigned: 'Lone Star', trade: 'plumbing' });
    expect(v.data.next?.link).toBeUndefined();
    expect(v.data.rules?.label).toBe('Texas, USA');
  });
  it('a refused report returns no next steps and files nothing', async () => {
    const { svc, store } = await asOwner();
    const before = (await store.listSnags()).length;
    const r = await svc.tenantRaiseSnag(me, { room: 'Rooftop', description: 'Something is broken here for sure' });
    expect(r.ok).toBe(false);
    expect((await store.listSnags()).length).toBe(before);
  });
});
