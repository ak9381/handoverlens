// Review 4 (demo reliability): every Reset gives the same take. The keeper marks MS-WP-03 at once, a comeback raised in
// the last take stops counting, the demo's procedure draft waits for a different approver, and no cursor flies.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';

const me = { accountId: 'akash' };

async function resetAll(m: ReturnType<typeof makeService>) {
  let from: number | undefined = 0;
  while (from !== undefined) {
    const r = await m.svc.resetDemo(me, { from, count: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r));
    from = r.data.next;
  }
}

describe('Reset gives the same take every time', () => {
  it('the keeper runs at the end: MS-WP-03 is Needs review right after Reset', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    m.confluence.states.clear();
    await resetAll(m);
    const wp = (await m.store.listProcedureCache()).find((p) => p.procedureId === 'MS-WP-03')!;
    expect(m.confluence.states.get(wp.pageId)?.name).toBe('Needs review');
  });

  it("a comeback raised in the last take stops counting: MS-WP-03's groups are the seeded ones again", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const count = async () => {
      const r = await m.svc.comebackPatterns(me, { procedure: 'MS-WP-03' });
      return r.ok ? r.data.procedures[0].groups.flatMap((g) => g.comebacks.map((c) => c.issueKey)).sort() : [];
    };
    const before = await count();
    const orig = (await m.store.listSnags()).find((s) => s.procedureId === 'MS-WP-03' && !s.comebackOf && !s.cameBackAs)!;
    await m.store.putSnag({ ...orig, issueKey: 'HL-99', comebackOf: orig.issueKey, state: 'in_progress' });
    await m.store.putMeta('comebackSteps', { ...(await m.store.getMeta<Record<string, unknown>>('comebackSteps')), 'HL-99': { stepId: 'MS-WP-03#8', note: 'take' } });
    expect(await count()).not.toEqual(before);
    await resetAll(m);
    expect(await count()).toEqual(before);
    expect((await m.store.getSnag('HL-99'))?.comebackOf).toBeUndefined();
  });

  it("Reset's own sample calls move no one's screen", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const pushed: string[] = [];
    (m.svc as unknown as { deps: { pushScreen: (a: string, q: string) => Promise<void> } }).deps.pushScreen = async (_a, q) => void pushed.push(q);
    await resetAll(m);
    await m.svc.seedActivity(me, (await m.store.getSettings()).seedKeys ?? []);
    expect(pushed).toEqual([]);
    // A person's own explain-block still moves their screen.
    await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    expect(pushed).toHaveLength(1);
  });
});
