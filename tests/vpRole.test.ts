// The demo's read-only VP role: it reads the Rework and Money lenses and takes no action, even when the person playing
// it is a Jira admin (an admin may certify). Outside demo mode the role does not exist, and real roles are unchanged.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import type { Role } from '../src/core/types';

const admin = { accountId: 'akash' };

async function seeded() {
  const ctx = makeService();
  const r = await ctx.svc.seedDemo(admin, {});
  if (!r.ok) throw new Error(JSON.stringify(r));
  ctx.jira.admins = new Set(['akash']);
  const as = async (role: Role) => expect((await ctx.svc.setActingRole(admin, { role })).ok).toBe(true);
  // The demo's first pay application on the plumbing work order, whatever its number is.
  const bills = await ctx.svc.runningBills(admin, { woId: 'WO-113' });
  if (!bills.ok) throw new Error(JSON.stringify(bills));
  return { ...ctx, as, bill: { woId: 'WO-113', billNo: bills.data.bills[0].billNo } };
}

describe('the demo VP reads and never acts', () => {
  it('reads the VP summary and the pay app; Certify is not offered though the person is a Jira admin', async () => {
    const m = await seeded();
    await m.as('vp');
    const who = await m.svc.whoami(admin);
    expect(who.ok && who.data).toMatchObject({ role: 'vp', persona: 'developer' });
    expect((await m.svc.getVpSummary(admin)).ok).toBe(true);
    const sheet = await m.svc.runningBillSheet(admin, m.bill);
    expect(sheet.ok && sheet.data.canCertify).toBe(false);
    // The same person as the approver may certify: the VP role is what holds it back.
    await m.as('approver');
    const again = await m.svc.runningBillSheet(admin, m.bill);
    expect(again.ok && again.data.canCertify).toBe(true);
  });

  it('the server refuses the VP every money and review action', async () => {
    const m = await seeded();
    await m.as('vp');
    for (const r of [
      await m.svc.certifyRunningBill(admin, m.bill),
      await m.svc.reviewClaim(admin, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Extra area opened' }),
      await m.svc.issueCharge(admin, { issueKey: 'HL-21' }),
      await m.svc.saveRates(admin, { woId: 'WO-113', labourRate: 1 }),
      await m.svc.signAndClose(admin, { issueKey: 'HL-10' }),
    ]) expect(r.ok ? 'allowed' : r.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('outside demo mode nobody can take the role', async () => {
    const m = await seeded();
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false });
    expect((await m.svc.setActingRole(admin, { role: 'vp' })).ok).toBe(false);
  });
});
