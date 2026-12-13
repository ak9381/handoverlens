// Fix 3: when the user is refused, the refusal is final. The app's own (wider) rights are never tried instead.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
let userStatus = 403;

vi.mock('@forge/api', () => {
  const route = (strings: TemplateStringsArray, ...vals: unknown[]) => strings.reduce((a, s, i) => a + s + (i < vals.length ? String(vals[i]) : ''), '');
  return {
    route,
    default: {
      asUser: () => ({
        requestJira: async (p: string) => (calls.push(`user jira ${p}`), reply(userStatus, { transitions: [] })),
        requestConfluence: async (p: string) => (calls.push(`user wiki ${p}`), reply(userStatus, { results: [] })),
      }),
      asApp: () => ({
        requestJira: async (p: string) => (calls.push(`app jira ${p}`), reply(200, { transitions: [] })),
        requestConfluence: async (p: string) => (calls.push(`app wiki ${p}`), reply(200, { results: [] })),
      }),
    },
  };
});

import { ForgeJira } from '../src/forge/jira';
import { ForgeConfluence } from '../src/forge/confluence';

beforeEach(() => {
  calls.length = 0;
  userStatus = 403;
});

describe('Forge adapters', () => {
  it('Jira: a 403 for the user is returned, and nothing is retried as the app', async () => {
    const jira = new ForgeJira('user');
    expect(await jira.transition('HL-3', 'done')).toBe(false);
    await expect(jira.createIssues('HL', 'Task', [{ summary: 's', description: 'd' }])).rejects.toThrow('403');
    expect(calls.some((c) => c.startsWith('app '))).toBe(false);
  });

  it('Confluence: a 403 for the user is returned, and nothing is retried as the app', async () => {
    const wiki = new ForgeConfluence('user');
    await expect(wiki.listProcedurePages('DD')).rejects.toThrow('403');
    expect(await wiki.spaceId('DD')).toBeUndefined();
    expect(calls.some((c) => c.startsWith('app '))).toBe(false);
  });

  it('the validator (no user) runs as the app', async () => {
    const jira = new ForgeJira('app');
    await jira.transition('HL-3', 'done');
    expect(calls.every((c) => c.startsWith('app '))).toBe(true);
  });

  it('the admin check always asks as the user', async () => {
    userStatus = 200;
    await new ForgeJira('app').isAdmin();
    expect(calls).toEqual(['user jira /rest/api/3/mypermissions?permissions=ADMINISTER']);
  });

  it('procedure search is limited to one space', async () => {
    userStatus = 200;
    await new ForgeConfluence('user').listProcedurePages('DD');
    expect(calls[0]).toContain('space = "DD" AND label = "punchwalk-procedure"');
    expect(await new ForgeConfluence('user').listProcedurePages('DD" OR space = "X')).toEqual([]);
  });

  it('Confluence page properties use the v2 page endpoints as the user, never the classic property API or the app', async () => {
    userStatus = 200;
    const wiki = new ForgeConfluence('user');
    await wiki.getPageProperty('123', 'smartsnagfix.property');
    await wiki.setPageProperty('123', 'smartsnagfix.property', { v: 1 });
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((c) => c.startsWith('user wiki /wiki/api/v2/pages/123/properties'))).toBe(true);
    expect(calls[0]).toContain('key=smartsnagfix.property');
    expect(calls.some((c) => c.includes('/rest/api/content/123/property'))).toBe(false);
  });

  it('a refused property read is an error, not "no property"', async () => {
    await expect(new ForgeConfluence('user').getPageProperty('123', 'k')).rejects.toThrow('403');
  });
});

import { photoStorageKey } from '../src/forge/kvsStore';
describe('Forge storage keys', () => {
  it('photo keys fit the storage key pattern (no "/")', () => {
    const k = photoStorageKey('HL-22/0123456789abcdef');
    expect(k).toMatch(/^(?!\s+$)[a-zA-Z0-9:._\s#-]+$/);
    expect(k).toBe('photo:HL-22#0123456789abcdef');
  });
});

import { adfText } from '../src/forge/jira';
describe('issue description text', () => {
  it('reads an Atlassian document as plain lines', () => {
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Leak in ' }, { type: 'text', text: 'unit 1204' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Master bath' }, { type: 'hardBreak' }, { type: 'text', text: 'by the shower' }] },
    ] };
    expect(adfText(doc).trim()).toBe('Leak in unit 1204\nMaster bath\nby the shower');
    expect(adfText(null)).toBe('');
    expect(adfText('plain')).toBe('plain');
  });
});
