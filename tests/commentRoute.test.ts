// One comment trigger, two readers: the photo read's answer and the phone's SSF1 block each reach only their own desk.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { commentRoute, routeComment } from '../src/service/commentRoute';
import { formatBlock } from '../src/core/phoneBlock';
import { FakeJira } from '../src/service/memory';

const step = formatBlock({ kind: 'answer', id: 'abcdef0123', fixed: true });

function wire() {
  const jira = new FakeJira();
  const calls: string[] = [];
  const readers = {
    jira,
    look: async (k: string, c: string) => { calls.push(`look ${k} ${c}`); },
    phone: async (ev: { issueKey: string; commentId: string }) => { calls.push(`phone ${ev.issueKey} ${ev.commentId}`); },
  };
  return { jira, calls, readers };
}

describe('comment route', () => {
  it('reads the words: answer prefix is the photo read, an SSF1 line is the phone, anything else is ignored', () => {
    expect(commentRoute('SmartSnagFix answer: yes, still dripping')).toBe('look');
    expect(commentRoute('  smartsnagfix ANSWER: no')).toBe('look');
    expect(commentRoute(step)).toBe('phone');
    expect(commentRoute('SmartSnagFix answer:')).toBe('ignored');
    expect(commentRoute('Thanks, we will come on Tuesday.')).toBe('ignored');
  });

  it('a photo read answer goes to the look desk only', async () => {
    const w = wire();
    w.jira.peopleComments.set('501', { issueKey: 'HL-61', text: 'SmartSnagFix answer: yes', author: 'eng-1' });
    expect(await routeComment(w.readers, { issueKey: 'HL-61', commentId: '501' })).toBe('look');
    expect(w.calls).toEqual(['look HL-61 501']);
  });

  it('a phone block goes to the phone desk only, with the event author', async () => {
    const w = wire();
    const id = w.jira.phonePost('crew-1', 'DCP-1', step);
    expect(await routeComment(w.readers, { issueKey: 'DCP-1', commentId: id, atlassianId: 'crew-1' })).toBe('phone');
    expect(w.calls).toEqual([`phone DCP-1 ${id}`]);
  });

  it('an ordinary comment, a missing one, or an answer while the photo read is off reaches nobody', async () => {
    const w = wire();
    w.jira.peopleComments.set('502', { issueKey: 'HL-61', text: 'Looks fine to me', author: 'eng-1' });
    w.jira.peopleComments.set('503', { issueKey: 'HL-61', text: 'SmartSnagFix answer: no', author: 'eng-1' });
    expect(await routeComment(w.readers, { issueKey: 'HL-61', commentId: '502' })).toBe('ignored');
    expect(await routeComment(w.readers, { issueKey: 'HL-61', commentId: '999' })).toBe('ignored');
    expect(await routeComment({ ...w.readers, look: undefined }, { issueKey: 'HL-61', commentId: '503' })).toBe('ignored');
    expect(w.calls).toEqual([]);
  });

  it("Tally's reply in Jira (its fixed closing words) becomes Tally's hop on the item, and only that", async () => {
    const { plainAnswer, noSnapshotAnswer } = await import('../remote-agent/src/auditor');
    const snap = { allowed: false, headline: "HL-3 can't close yet: 6 of 8 steps unproven.", missing: [], waitingOn: 'the contractor', chainVersion: 4, updatedAt: '2026-12-21T10:00:00Z' };
    expect(commentRoute(plainAnswer('HL-3', snap))).toBe('tally');
    expect(commentRoute(noSnapshotAnswer('HL-54'))).toBe('tally');
    const w = wire();
    const said: string[] = [];
    w.jira.peopleComments.set('601', { issueKey: 'HL-3', text: plainAnswer('HL-3', snap), author: 'tally' });
    expect(await routeComment({ ...w.readers, tally: async (k, t) => void said.push(`${k} ${t.split('\n')[0]}`) }, { issueKey: 'HL-3', commentId: '601' })).toBe('tally');
    expect(said).toEqual(["HL-3 **HL-3 can't close yet: 6 of 8 steps unproven.**"]);
    expect(await routeComment(w.readers, { issueKey: 'HL-3', commentId: '601' })).toBe('ignored');
    // A person who types Tally's closing words is not Tally: only an app account's comment logs the hop.
    w.jira.peopleComments.set('602', { issueKey: 'HL-3', text: plainAnswer('HL-3', snap), author: 'eng-1', authorType: 'atlassian' });
    w.jira.peopleComments.set('603', { issueKey: 'HL-3', text: plainAnswer('HL-3', snap), author: 'owner-1', authorType: 'customer' });
    w.jira.peopleComments.set('604', { issueKey: 'HL-3', text: plainAnswer('HL-3', snap), author: 'tally', authorType: 'app' });
    const tally = async (k: string, t: string) => void said.push(`${k} ${t.split('\n')[0]}`);
    expect(await routeComment({ ...w.readers, tally }, { issueKey: 'HL-3', commentId: '602' })).toBe('ignored');
    expect(await routeComment({ ...w.readers, tally }, { issueKey: 'HL-3', commentId: '603' })).toBe('ignored');
    expect(await routeComment({ ...w.readers, tally }, { issueKey: 'HL-3', commentId: '604' })).toBe('tally');
    expect(said).toHaveLength(2);
    const { makeService } = await import('./helpers');
    const { hopsKey } = await import('../src/core/hops');
    const m = makeService();
    await m.svc.seedDemo({ accountId: 'akash' }, {});
    await m.store.deleteMeta(hopsKey('HL-3'));
    await m.svc.noteTally('HL-3', plainAnswer('HL-3', snap));
    expect(await m.store.getMeta(hopsKey('HL-3'))).toEqual([expect.objectContaining({ agent: 'tally', ranOn: 'worker', out: { text: "HL-3 can't close yet: 6 of 8 steps unproven." } })]);
    const lens = await m.svc.getAgentsLens({ accountId: 'akash' });
    expect(lens.ok && lens.data.units.find((u) => u.issueKey === 'HL-3')?.chain).toContain('tally');
  });

  it('the manifest has exactly one handler for the comment event', () => {
    const m = parse(readFileSync('manifest.yml', 'utf8'));
    const on = (m.modules.trigger as { key: string; events: string[] }[]).filter((t) => t.events.includes('avi:jira:commented:issue'));
    expect(on.map((t) => t.key)).toEqual(['hl-capture-created']);
  });
});
