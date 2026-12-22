// The site engineer records the cause (Penn's draft fills the form), the approver confirms it, and the engineer
// who diagnosed it can still sign: recording the cause is not work on the fix.
import { describe, expect, it } from 'vitest';
import { makeService, photo } from './helpers';
import { signerConflicts } from '../src/core/sod';
import type { Role } from '../src/core/types';

const me = { accountId: 'akash' };

describe('the site engineer records the cause', () => {
  it('qa records, qa cannot confirm their own cause, the approver confirms', async () => {
    const ctx = makeService({ waitHolds: false });
    const seeded = await ctx.svc.seedDemo(me, {});
    if (!seeded.ok) throw new Error(JSON.stringify(seeded));
    const as = async (role: Role, issueKey?: string) => expect((await ctx.svc.setActingRole(me, { role, issueKey })).ok).toBe(true);
    await as('qa');
    const c = await ctx.svc.createSnag(me, { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const key = c.data.issueKey;
    const rec = await ctx.svc.recordRca(me, { issueKey: key, method: 'moisture reading', causeClass: 'workmanship', note: 'Failed joint at the shower wall', photoKey: await photo(ctx.svc, me, key, 'rca') });
    expect(rec.ok).toBe(true);
    const self = await ctx.svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true });
    expect(self.ok).toBe(false);
    await as('approver');
    expect((await ctx.svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true })).ok).toBe(true);
    expect(signerConflicts('akash:qa', { raisedBy: 'akash:qa', planApprovedBy: 'akash:approver', stageRecorders: ['akash:contractor'] })).toEqual([]);
  });
});
