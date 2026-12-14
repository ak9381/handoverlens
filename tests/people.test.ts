// Checker suggestions: people only, told apart by the account type Jira returns ('atlassian' is a person, 'app' a bot
// or integration, 'customer' a portal customer), never by the name.
import { describe, expect, it, vi } from 'vitest';

const USERS = [
  { accountId: 'u1', displayName: 'Priya Nair', accountType: 'atlassian', active: true },
  { accountId: 'u2', displayName: 'Abbot Bot', accountType: 'atlassian', active: true },
  { accountId: 'u3', displayName: 'Jira Automation', accountType: 'app', active: true },
  { accountId: 'u4', displayName: 'Maple Court owner', accountType: 'customer', active: true },
  { accountId: 'u5', displayName: 'Left the company', accountType: 'atlassian', active: false },
  { accountId: 'u6', displayName: 'Bitbucket Cloud', accountType: 'app' },
];

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestJira: async (path: string) => {
        const id = /accountId=([^&]+)/.exec(path)?.[1];
        const body = id ? USERS.find((u) => u.accountId === id) : USERS;
        return { ok: !!body, json: async () => body };
      },
    }),
  },
  route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? String(v[i]) : ''), ''),
}));

import { ForgePeople } from '../src/forge/people';

describe('checker suggestions skip apps, customers and deactivated accounts', () => {
  it('assignable people: only active atlassian accounts, whatever their name', async () => {
    expect(await new ForgePeople().projectPeople('HL')).toEqual([{ accountId: 'u1', name: 'Priya Nair' }, { accountId: 'u2', name: 'Abbot Bot' }]);
  });

  it('names: an app or a customer gets no name, a person named Bot keeps theirs', async () => {
    expect(await new ForgePeople().names(['u1', 'u2', 'u3', 'u4', 'u5'])).toEqual({ u1: 'Priya Nair', u2: 'Abbot Bot' });
  });
});
