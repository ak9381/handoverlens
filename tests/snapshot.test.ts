// handoverlens.gate: a read-only snapshot for outside agents. Editing it by hand can never open the gate.
import { describe, expect, it } from 'vitest';
import { makeService, photo } from './helpers';
import { GATE_PROPERTY } from '../src/service/service';

const me = { accountId: 'akash' };

describe('gate snapshot (issue property)', () => {
  it('is published on seed and after each change, with only the allowed fields', async () => {
    const { svc, jira } = makeService();
    await svc.seedDemo(me, {});
    const snap = jira.properties.get(`HL-3/${GATE_PROPERTY}`) as Record<string, unknown>;
    expect(snap).toMatchObject({ allowed: false, headline: "Can't close HL-3: 6 steps not recorded, 4 before closing." });
    expect(Object.keys(snap).sort()).toEqual(['allowed', 'chainVersion', 'headline', 'missing', 'updatedAt', 'waitingOn']);
    expect(JSON.stringify(snap)).not.toMatch(/payer|note|priya|ravi|meera|arun|demo:/i);
    await svc.setActingRole(me, { role: 'contractor' });
    await svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(svc, me, 'HL-3', 's3') });
    const after = jira.properties.get(`HL-3/${GATE_PROPERTY}`) as { chainVersion: number; headline: string };
    expect(after.headline).toBe("Can't close HL-3: 5 steps not recorded, 3 before closing.");
    expect(after.chainVersion).toBeGreaterThan((snap as { chainVersion: number }).chainVersion);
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
