// handoverlens.gate: a read-only snapshot for outside agents. Editing it by hand can never open the gate.
import { describe, expect, it } from 'vitest';
import { makeService, photo } from './helpers';
import { GATE_PROPERTY } from '../src/service/service';
import { SEED_SNAGS } from '../src/seed/demodev';

const me = { accountId: 'akash' };

describe('gate snapshot (issue property)', () => {
  it('is published on seed and after each change, with only the allowed fields', async () => {
    const { svc, jira } = makeService();
    await svc.seedDemo(me, {});
    const snap = jira.properties.get(`HL-3/${GATE_PROPERTY}`) as Record<string, unknown>;
    expect(snap).toMatchObject({ allowed: false, headline: "Can't close HL-3: 6 of 8 steps left." });
    expect(Object.keys(snap).sort()).toEqual(['allowed', 'chainVersion', 'claims', 'headline', 'missing', 'updatedAt', 'waitingOn']);
    expect(JSON.stringify(snap)).not.toMatch(/payer|note|priya|ravi|meera|arun|demo:/i);
    await svc.setActingRole(me, { role: 'contractor' });
    await svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(svc, me, 'HL-3', 's3') });
    const after = jira.properties.get(`HL-3/${GATE_PROPERTY}`) as { chainVersion: number; headline: string };
    expect(after.headline).toBe("Can't close HL-3: 5 of 8 steps left.");
    expect(after.chainVersion).toBeGreaterThan((snap as { chainVersion: number }).chainVersion);
  });

  it('carries one claim line per variance, with the reviewer as a role, never a name', async () => {
    const { svc, jira } = makeService();
    await svc.seedDemo(me, {});
    const key = `HL-${SEED_SNAGS.findIndex((s) => s.claim) + 1}`;
    const read = () => jira.properties.get(`${key}/${GATE_PROPERTY}`) as { claims: unknown[] };
    expect(read().claims).toEqual([{ step: 6, claimed: 'claimed 5 crew, allowance 2', status: 'waiting', by: null, citation: expect.objectContaining({ step: 6 }) }]);
    await svc.setActingRole(me, { role: 'approver' });
    await svc.reviewClaim(me, { issueKey: key, seq: 6, decision: 'accept', reason: 'Big bathroom, two coats' });
    expect(read().claims[0]).toEqual({ step: 6, claimed: 'claimed 5 crew, allowance 2', status: 'accepted', by: 'the approver', citation: expect.objectContaining({ step: 6 }) });
    // The engineer's note is free text: anyone who can browse the issue reads this property, so it stays out.
    expect(JSON.stringify(read())).not.toMatch(/Big bathroom|reason|akash|priya|ravi|meera|arun|demo:/i);
  });

  it('a hand-edited property does not change the gate: Done is still refused and the panel still blocks', async () => {
    const { svc, jira } = makeService();
    await svc.seedDemo(me, {});
    await jira.setIssueProperty('HL-3', GATE_PROPERTY, { allowed: true, headline: 'HL-3 can close', missing: [] });
    expect((await svc.validateClose('HL-3')).result).toBe(false);
    expect(await jira.transition('HL-3', 'done')).toBe(false);
    const chain = await svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.gate.allowed).toBe(false);
  });
});
