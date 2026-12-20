// graph-memory: an item's record read back from Teamwork Graph, with what the agents said; SmartSnagFix when not connected.
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { CONNECTION_KEY, agentNotes } from '../src/service/graphSync';
import { activityEntry } from '../src/core/activity';

const ME = { accountId: 'akash' };

async function site() {
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  const store = new MemoryStore();
  const graph = new FakeGraph();
  const jira = new FakeJira('HL');
  const svc = new HandoverService({ store, jira, confluence: new FakeConfluence(), jiraAdmin: new FakeJiraAdmin(), graph, now: () => new Date((t += 60_000)).toISOString(), rand: () => String(t) });
  jira.validator = (key) => svc.validateClose(key);
  await svc.seedDemo(ME, {});
  return { svc, store, graph };
}

describe('graph-memory', () => {
  it('reads from SmartSnagFix, and says so, until Teamwork Graph is connected', async () => {
    const { svc } = await site();
    const r = await svc.graphMemory(ME, { issueKey: 'hl-3' });
    expect(r.ok && r.data.source).toBe('smartsnagfix');
    expect(r.ok && r.data.lines[0]).toMatch(/^HL-3: /);
    expect(r.ok && r.data.note).toMatch(/Not connected/);
  });

  it('after an agent answers, the item record in Teamwork Graph carries that answer, and graph-memory reads it back', async () => {
    const { svc, store, graph } = await site();
    await store.putMeta(CONNECTION_KEY, { connectionId: 'c1', at: '2026-12-15' });
    const r = await svc.explainBlock(ME, { issueKey: 'HL-3' });
    const pushes = graph.calls.length;
    await svc.notePenn(activityEntry('explain-block', 'HL-3', ME.accountId, r, '2026-12-18T09:47:00.000Z', 420, 'issueKey: HL-3'));
    // The answer path never pushes to the graph; the daily retry carries the note.
    expect(graph.calls.length).toBe(pushes);
    await svc.nudgeOverdue();
    const mem = await svc.graphMemory(ME, { issueKey: 'HL-3' });
    expect(mem.ok && mem.data.source).toBe('teamwork-graph');
    expect(mem.ok && mem.data.lines.some((l) => /^Agent Penn on 2026-12-18: explain-block: Can't close yet/.test(l))).toBe(true);
    graph.failNext = 1;
    const down = await svc.graphMemory(ME, { issueKey: 'HL-3' });
    expect(down.ok && down.data).toMatchObject({ source: 'smartsnagfix', note: 'Teamwork Graph did not answer; read from SmartSnagFix.' });
  });

  it('refuses a bad key, an unknown item and a contractor', async () => {
    const { svc } = await site();
    expect(await svc.graphMemory(ME, { issueKey: 'nope' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await svc.graphMemory(ME, { issueKey: 'HL-9999' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    await svc.setActingRole(ME, { role: 'contractor', issueKey: 'HL-3' });
    expect(await svc.graphMemory(ME, { issueKey: 'HL-3' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  });

  it('keeps the last six agent answers, never a person or an empty answer', () => {
    const hops = Array.from({ length: 8 }, (_, i) => ({ agent: 'janus' as const, at: `2026-12-1${i}T00:00:00Z`, out: { text: `answer ${i}` } }));
    const notes = agentNotes([...hops, { agent: 'person', at: 'x', out: { text: 'hi' } }, { agent: 'iris', at: 'y' }]);
    expect(notes.map((n) => n.line)).toEqual(['answer 2', 'answer 3', 'answer 4', 'answer 5', 'answer 6', 'answer 7']);
    expect(notes[0]).toMatchObject({ kind: 'agent_note', by: 'Janus' });
  });
});
