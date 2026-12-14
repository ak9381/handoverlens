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

  it('the manifest has exactly one handler for the comment event', () => {
    const m = parse(readFileSync('manifest.yml', 'utf8'));
    const on = (m.modules.trigger as { key: string; events: string[] }[]).filter((t) => t.events.includes('avi:jira:commented:issue'));
    expect(on.map((t) => t.key)).toEqual(['hl-capture-created']);
  });
});
