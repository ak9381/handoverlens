// The assignable agent's logic: what it reads, what it says (rules only, no model), and the room scan spend cap.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addSpend, claimLine, noSnapshotAnswer, plainAnswer, readInvocation, underCap, type GateSnapshot } from '../remote-agent/src/auditor';

const snap: GateSnapshot = {
  allowed: false,
  headline: "Can't close HL-3: 6 of 8 steps left.",
  missing: [
    { code: 'STEP_NOT_RECORDED', step: 3, name: 'Open up and photograph the leak source', why: 'before closing: not recorded', citation: { page: 'MS-WP-03', step: 3, url: 'https://x/wiki/p/1' } },
    { code: 'STEP_NOT_RECORDED', step: 5, name: 'Pressure test the repaired line', why: 'before closing: not recorded', citation: { page: 'MS-WP-03', step: 5, url: 'https://x/wiki/p/1#5' } },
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
    expect(a).toContain('[MS-WP-03, step 3](https://x/wiki/p/1)');
    expect(a).toContain('2026-12-08 02:00 UTC');
    expect(a).toMatch(/final word on HL-3/);
    expect(a).toMatch(/can't close, sign or skip/);
  });

  it('ends on the tower when the snapshot carries its link, and never prints a link that is not https', () => {
    const a = plainAnswer('HL-3', { ...snap, towerUrl: 'https://site/jira/apps/a/e?flat=A-14-1401&snag=HL-3' }).split('\n');
    expect(a[a.length - 1]).toBe('[See HL-3 on the tower](https://site/jira/apps/a/e?flat=A-14-1401&snag=HL-3)');
    expect(plainAnswer('HL-3', { ...snap, towerUrl: 'javascript:alert(1)' })).not.toMatch(/on the tower/);
  });

  it('each missing step links to that step on the tower (flat, snag, step), on its own line', () => {
    const a = plainAnswer('HL-3', { ...snap, towerUrl: 'https://site/jira/apps/a/e?flat=A-14-1401&snag=HL-3' }).split('\n');
    expect(a.find((l) => l.startsWith('- Step 3'))).toMatch(/ \[Step 3 on the tower\]\(https:\/\/site\/jira\/apps\/a\/e\?flat=A-14-1401&snag=HL-3&step=3\)$/);
    expect(a.find((l) => l.startsWith('- Step 5'))).toMatch(/&step=5\)$/);
    expect(plainAnswer('HL-3', snap)).not.toMatch(/on the tower/);
    expect(plainAnswer('HL-3', { ...snap, missing: [{ ...snap.missing[0], step: null }], towerUrl: 'https://site/p?flat=A&snag=HL-3' })).not.toMatch(/step=/);
  });

  it('no snapshot (a hand-made Jira item): says how to bring it in with the panel button, as Jira refuses Done', () => {
    const button = /data-testid="bring-in-go">([^<]+)</.exec(readFileSync('static/building/src/Chain.tsx', 'utf8'))![1];
    const a = noSnapshotAnswer('HL-54');
    expect(a).toContain("I can't see a SmartSnagFix snapshot for HL-54.");
    expect(a).toContain(`it is not a SmartSnagFix punch item yet and Jira refuses Done: open the SmartSnagFix panel on the work item and press ${button} (QA does this).`);
    expect(a).toContain("I can't close, sign or skip anything.");
    expect(readFileSync(join('remote-agent', 'src', 'worker.ts'), 'utf8')).toContain('noSnapshotAnswer(inv.issueKey)');
  });

  it('has no outside AI path: the reply is the rule-built text only', () => {
    const src = ['worker.ts', 'auditor.ts'].map((f) => readFileSync(join(__dirname, '../remote-agent/src', f), 'utf8')).join('\n');
    expect(src).not.toMatch(/anthropic|gemini|googleapis|ANTHROPIC_API_KEY|reword|acceptRewrite/i);
    expect(readFileSync(join(__dirname, '../remote-agent/wrangler.toml'), 'utf8')).not.toMatch(/ANTHROPIC|GEMINI|DAILY_USD_CAP|DAILY_CALLS_CAP/);
  });

  it('adds one line per claim, waiting or decided, and older snapshots without claims still work', () => {
    const cite = { page: 'MS-WP-03', step: 6, url: 'https://x/wiki/p/1#6' };
    expect(claimLine({ step: 6, claimed: 'claimed 5 crew, allowance 2', status: 'waiting', by: null, citation: cite })).toBe(
      'Step 6: claimed 5 crew, allowance 2, waiting on QA ([MS-WP-03, step 6](https://x/wiki/p/1#6))',
    );
    expect(claimLine({ step: 6, claimed: 'claimed 5 crew, allowance 2', status: 'accepted', by: 'QA', citation: null })).toBe(
      'Step 6: claimed 5 crew, allowance 2, accepted by QA',
    );
    expect(claimLine({ step: 2, claimed: 'claimed 3 gal membrane, allowance 1.5 gal', status: 'sent_back', by: 'the approver', citation: null })).toBe(
      'Step 2: claimed 3 gal membrane, allowance 1.5 gal, sent back by the approver',
    );
    // A closed-able item still reports the accepted variance.
    const done: GateSnapshot = { ...snap, allowed: true, headline: 'HL-10 can close: all 8 steps are proven.', missing: [], claims: [{ step: 6, claimed: 'claimed 5 crew, allowance 2', status: 'accepted', by: 'QA', citation: cite }] };
    const a = plainAnswer('HL-10', done);
    expect(a).toContain('- Step 6: claimed 5 crew, allowance 2, accepted by QA ([MS-WP-03, step 6](https://x/wiki/p/1#6))');
    expect(plainAnswer('HL-3', snap)).not.toMatch(/claimed/);
  });

  it('stops paid room scans at the daily cap and starts again the next day', () => {
    let s = addSpend(undefined, '2026-12-08', 0.6);
    expect(underCap(s, '2026-12-08', 1, 100)).toBe(true);
    s = addSpend(s, '2026-12-08', 0.5);
    expect(underCap(s, '2026-12-08', 1, 100)).toBe(false);
    expect(underCap(s, '2026-12-09', 1, 100)).toBe(true);
    expect(underCap(undefined, '2026-12-08', 0, 100)).toBe(false);
  });
});
