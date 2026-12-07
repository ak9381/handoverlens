import { describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ default: {}, route: () => '' }));
import { looksLikeBot } from '../src/forge/people';

describe('checker suggestions skip service accounts', () => {
  it('hides bot and integration accounts, keeps people', () => {
    for (const n of ['config-fy26-bot', 'provision-fy26-5-bot', 'OneAtlassian Bitbucket', 'OneAtlassian Bitbucket0', 'Jira Automation', 'bot']) expect(looksLikeBot(n)).toBe(true);
    for (const n of ['Akash K Raju', 'Abbott Lee', 'Bottomley Pat', 'Priya Nair']) expect(looksLikeBot(n)).toBe(false);
  });
});
