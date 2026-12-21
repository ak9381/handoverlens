// The public directory push from Forge: an approval sends the site's whole snapshot, with only the fields a fixer
// agreed to publish, and only fixers who ticked the consent box. Fictional, pending and declined fixers never go.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import type { PublishedFixer } from '../src/core/publicDirectory';

const QA = { accountId: 'akash' };
const FORM = { name: 'Northgate Roof Care', trades: ['roofer'], baseZip: '78727', radiusMiles: 30, licence: 'RC-20931', licenceState: 'TX', contact: '512-555-0142' };

async function site(fail = false) {
  const pushes: PublishedFixer[][] = [];
  const builders: unknown[] = [];
  const m = makeService({ publicDirectory: { push: async (f, b) => { pushes.push(f); builders.push(b); if (fail) throw new Error('Worker down'); } } });
  await m.svc.seedDemo(QA);
  const s = await m.store.getSettings();
  await m.store.putSettings({ ...s, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', url: 'https://x/servicedesk/customer/portal/14', fixerJoinRequestTypeId: '323', fixerJobRequestTypeId: '324' } });
  for (const [key, who] of [['DCP-50', 'fixer-1'], ['DCP-51', 'fixer-2']]) m.jira.ownerRequests.set(key, { requestTypeId: '323', reporterAccountId: who, summary: 'Join as a fixer', description: '' });
  m.jira.admins = new Set([QA.accountId]);
  return { m, pushes, builders };
}

describe('publishing approved fixers to the public directory', () => {
  it("the builder's report and join links ride with the push (lane E6)", async () => {
    const { m, builders } = await site();
    await m.store.putSettings({ ...(await m.store.getSettings()), portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'https://x/servicedesk/customer/portal/14', fixerJoinRequestTypeId: '323', fixerJobRequestTypeId: '324' } });
    await m.svc.fixerJoinSave({ accountId: 'fixer-1' }, { ...FORM, publish: true, requestKey: 'DCP-50' });
    await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'approve' });
    expect(builders.at(-1)).toEqual({ name: 'DemoDev', zip: '78701', reportUrl: 'https://x/servicedesk/customer/portal/14/create/321', joinUrl: 'https://x/servicedesk/customer/portal/14/create/323' });
  });

  it('approving pushes only consented fixers, with only the published fields', async () => {
    const { m, pushes } = await site();
    await m.svc.fixerJoinSave({ accountId: 'fixer-1' }, { ...FORM, publish: true, requestKey: 'DCP-50' });
    await m.svc.fixerJoinSave({ accountId: 'fixer-2' }, { ...FORM, name: 'Quiet Roofs', publish: false, requestKey: 'DCP-51' });
    expect(pushes).toEqual([]);
    const r = await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'approve' });
    expect(r.ok).toBe(true);
    await m.svc.decideFixer(QA, { fixerId: 'f-DCP-51', decision: 'approve' });
    expect(pushes).toHaveLength(2);
    const last = pushes.at(-1)!;
    expect(last).toHaveLength(1);
    expect(Object.keys(last[0]).sort()).toEqual(['baseZip', 'licence', 'licenceState', 'name', 'phone', 'radiusMiles', 'since', 'trades']);
    expect(last[0]).toMatchObject({ name: 'Northgate Roof Care', phone: '512-555-0142', licence: 'RC-20931', since: expect.stringMatching(/^\d{4}-\d\d$/) });
    expect(JSON.stringify(pushes)).not.toMatch(/fixer-1|DCP-50|akash|Leakwise|demo-fixer/);
  });

  it('declining an approved fixer takes them out; a failed push never blocks the decision', async () => {
    const { m, pushes } = await site(true);
    await m.svc.fixerJoinSave({ accountId: 'fixer-1' }, { ...FORM, publish: true, requestKey: 'DCP-50' });
    expect((await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'approve' })).ok).toBe(true);
    expect((await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'decline' })).ok).toBe(true);
    expect(pushes.map((p) => p.length)).toEqual([1, 0]);
  });

  it('the consent box is off unless ticked, and shows on the saved fixer', async () => {
    const { m } = await site();
    const off = await m.svc.fixerJoinSave({ accountId: 'fixer-1' }, { ...FORM, requestKey: 'DCP-50' });
    expect(off.ok && off.data.fixer.publish).toBeUndefined();
    const on = await m.svc.fixerJoinSave({ accountId: 'fixer-1' }, { ...FORM, publish: 'yes', requestKey: 'DCP-50' });
    expect(on.ok && on.data.fixer.publish).toBeUndefined();
    const yes = await m.svc.fixerJoinSave({ accountId: 'fixer-1' }, { ...FORM, publish: true, requestKey: 'DCP-50' });
    expect(yes.ok && yes.data.fixer.publish).toBe(true);
  });
});
