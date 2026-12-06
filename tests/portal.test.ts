// Contractor portal: JSM customers record repair steps without a Jira licence. The person is checked first.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService } from './helpers';

const sub = { accountId: 'portal-customer-1' };

async function portal(demoMode = true) {
  const ctx = makeService();
  await ctx.svc.seedDemo({ accountId: 'akash' }, {});
  ctx.jira.links.set('DCP-1', 'HL-3');
  await ctx.store.putSettings({ ...(await ctx.store.getSettings()), demoMode });
  return ctx;
}

describe('contractor portal', () => {
  it('shows the next step of the linked punch item and records it with a photo', async () => {
    const { svc, store } = await portal(true);
    const v = await svc.portalView(sub, { requestKey: 'DCP-1' });
    expect(v.ok && v.data).toMatchObject({ issueKey: 'HL-3', company: 'AquaSeal Contractors', done: 2, total: 8, next: { seq: 3 } });
    const r = await svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('portal-3') });
    expect(r.ok && r.data.status).toBe('verified');
    const rec = (await store.listRecords('HL-3')).find((x) => x.seq === 3);
    expect(rec?.recordedBy).toBe('portal-customer-1:contractor');
    expect(rec?.photoKey?.startsWith('HL-3/')).toBe(true);
  });

  it('outside demo mode, a customer not mapped to the work order company is refused', async () => {
    const { svc, store } = await portal(false);
    expect((await svc.portalView(sub, { requestKey: 'DCP-1' })).ok).toBe(false);
    await store.putSettings({ ...(await store.getSettings()), portalCompanyMap: { 'portal-customer-1': 'VoltLine Electricals' } });
    const wrong = await svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('x') });
    expect(!wrong.ok && wrong.error.code).toBe('FORBIDDEN_ROLE');
    await store.putSettings({ ...(await store.getSettings()), portalCompanyMap: { 'portal-customer-1': 'AquaSeal Contractors' } });
    expect((await svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('y') })).ok).toBe(true);
  });

  it('a request not linked to a punch item, or a photo that is not an image, gets nothing', async () => {
    const { svc } = await portal(true);
    expect((await svc.portalView(sub, { requestKey: 'DCP-99' })).ok).toBe(false);
    expect((await svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: 'data:text/plain;base64,aGk=' })).ok).toBe(false);
  });
});
