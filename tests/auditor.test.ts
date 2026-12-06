// The assignable agent's logic: what it reads, what it says, when it trusts a model's wording, and the spend cap.
import { describe, expect, it } from 'vitest';
import { acceptRewrite, addSpend, plainAnswer, readInvocation, underCap, type GateSnapshot } from '../remote-agent/src/auditor';

const snap: GateSnapshot = {
  allowed: false,
  headline: "Can't close HL-3: 6 steps not recorded, 4 before closing.",
  missing: [
    { code: 'STEP_NOT_RECORDED', step: 3, name: 'Open up and photograph the leak source', why: 'before closing: not recorded', citation: { page: 'DemoDev MS-WP-03', step: 3, url: 'https://x/wiki/p/1' } },
    { code: 'STEP_NOT_RECORDED', step: 5, name: 'Pressure test the repaired line', why: 'before closing: not recorded', citation: { page: 'DemoDev MS-WP-03', step: 5, url: 'https://x/wiki/p/1#5' } },
  ],
  waitingOn: 'contractor: record step 3',
  chainVersion: 4,
  updatedAt: '2026-12-08T02:00:00.000Z',
};

describe('Chain Auditor', () => {
  it('reads the issue key from Jira assignment data, a mention, or chat text', () => {
    const assign = { message: { parts: [{ text: 'You have been assigned' }, { data: { invocationType: 'ISSUE_ASSIGNMENT', issue: { id: '1', fields: { key: 'HL-3' } } } }] } };
    expect(readInvocation(assign)).toMatchObject({ issueKey: 'HL-3', invocationType: 'ISSUE_ASSIGNMENT' });
    expect(readInvocation({ message: { parts: [{ text: 'why is HL-12 blocked?' }] } }).issueKey).toBe('HL-12');
    expect(readInvocation({ message: { parts: [{ text: 'hello' }] } }).issueKey).toBeUndefined();
  });

  it('answers plainly with cited steps, the snapshot time, and that Jira has the final word', () => {
    const a = plainAnswer('HL-3', snap);
    expect(a).toContain(snap.headline);
    expect(a).toContain('[DemoDev MS-WP-03, step 3](https://x/wiki/p/1)');
    expect(a).toContain('2026-12-08 02:00 UTC');
    expect(a).toMatch(/final word on HL-3/);
    expect(a).toMatch(/can't close, sign or skip/);
  });

  it("uses a model's wording only if it keeps the headline, every link and the final-word line, and never claims to close", () => {
    const plain = plainAnswer('HL-3', snap);
    expect(acceptRewrite(plain, snap, undefined)).toBe(plain);
    expect(acceptRewrite(plain, snap, 'All good, ship it.')).toBe(plain);
    const dropsLink = plain.replace('https://x/wiki/p/1#5', 'https://elsewhere');
    expect(acceptRewrite(plain, snap, dropsLink)).toBe(plain);
    expect(acceptRewrite(plain, snap, `${plain}\nI have closed HL-3.`)).toBe(plain);
    const good = `Quick update.\n${plain}`;
    expect(acceptRewrite(plain, snap, good)).toBe(good);
  });

  it('stops paid calls at the daily cap and starts again the next day', () => {
    let s = addSpend(undefined, '2026-12-08', 0.6);
    expect(underCap(s, '2026-12-08', 1, 100)).toBe(true);
    s = addSpend(s, '2026-12-08', 0.5);
    expect(underCap(s, '2026-12-08', 1, 100)).toBe(false);
    expect(underCap(s, '2026-12-09', 1, 100)).toBe(true);
    expect(underCap(undefined, '2026-12-08', 0, 100)).toBe(false);
  });
});
