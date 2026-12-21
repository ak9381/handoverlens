// Lane F3: the crew's last recorded step is not a dead end. With nothing left to record on this item, the portal view
// names their next open job (its unit, floor and photo) with the link to its own request.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };
const ray = { accountId: 'ray' };

async function world() {
  const ctx = makeService();
  await ctx.svc.seedDemo(admin, {});
  await ctx.store.putSettings({ ...(await ctx.store.getSettings()), portal: { url: 'https://site/servicedesk/customer/portal/2', serviceDeskId: '2', requestTypeId: '9' } as never, portalCompanyMap: { ray: 'AquaSeal Contractors' } });
  const wos = new Set((await ctx.store.listWorkOrders()).filter((w) => w.contractorName === 'AquaSeal Contractors').map((w) => w.woId));
  const mine = (await ctx.store.listSnags()).filter((s) => wos.has(s.woId) && s.state !== 'closed' && s.triage !== 'pending' && s.triage !== 'rejected');
  return { ...ctx, mine };
}

describe('the next job after the last step', () => {
  it('nothing left to record here: the view names the next open job with a request', async () => {
    const w = await world();
    // An item of theirs with nothing to record now (every step in, or waiting on the site engineer).
    let done;
    for (const [i, sn] of w.mine.entries()) {
      w.jira.links.set(`DCP-${100 + i}`, sn.issueKey);
      const v = await w.svc.portalView(ray, { requestKey: `DCP-${100 + i}` });
      if (v.ok && !v.data.next) { done = sn; break; }
    }
    expect(done).toBeDefined();
    const other = w.mine.find((s) => s.issueKey !== done!.issueKey)!;
    await w.store.putSnag({ ...other, portalRequestKey: 'DCP-77' });
    w.jira.links.set('DCP-70', done!.issueKey);
    const r = await w.svc.portalView(ray, { requestKey: 'DCP-70' });
    expect(r.ok && r.data.next).toBeNull();
    const job = r.ok ? r.data.nextJob : undefined;
    expect(job).toMatchObject({ issueKey: other.issueKey, unitId: other.unitId, room: other.room, link: 'https://site/servicedesk/customer/portal/2/DCP-77' });
    expect(job?.floor).toBeGreaterThan(0);
    expect(job?.floors).toBeGreaterThanOrEqual(job!.floor);
  });

  it('a step still to record: no next job', async () => {
    const w = await world();
    const open = w.mine.find((s) => s.state === 'in_progress' || s.state === 'plan_approved')!;
    w.jira.links.set('DCP-71', open.issueKey);
    const r = await w.svc.portalView(ray, { requestKey: 'DCP-71' });
    expect(r.ok && r.data.next).not.toBeNull();
    expect(r.ok && r.data.nextJob).toBeUndefined();
  });
});
