// Runs the real Rovo action handlers (src/index.ts) against the in-memory adapters and the DemoDev seed.
// Only the Forge adapters are swapped (for MemoryStore, FakeJira, FakeConfluence); the service code is the real one.
import { vi } from 'vitest';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, FakePeople, MemoryStore } from '../../src/service/memory';
import { HandoverService } from '../../src/service/service';

export const site = {} as { store: MemoryStore; jira: FakeJira; confluence: FakeConfluence; jiraAdmin: FakeJiraAdmin; graph: FakeGraph };

vi.mock('@forge/api', () => ({ getAppContext: () => ({ appAri: 'ari:cloud:ecosystem::app/eval', environmentAri: 'ari:cloud:ecosystem::environment/eval/dev' }) }));
vi.mock('../../src/forge/kvsStore', () => ({ KvsStore: class { constructor() { return site.store; } } }));
vi.mock('../../src/forge/jira', () => ({
  ForgeJira: class { constructor() { return site.jira; } },
  ForgeJiraAdmin: class { constructor() { return site.jiraAdmin; } },
}));
vi.mock('../../src/forge/confluence', () => ({ ForgeConfluence: class { constructor() { return site.confluence; } } }));
vi.mock('../../src/forge/people', async () => ({ ForgePeople: (await import('../../src/service/memory')).FakePeople }));
vi.mock('../../src/forge/whatsapp', () => ({ whatsappDesk: () => ({}), whatsappHook: async () => ({}) }));
vi.mock('../../src/forge/roomScanner', () => ({ ForgeRoomScanner: class {} }));
vi.mock('../../src/forge/teamworkGraph', () => ({ ForgeGraph: class { constructor() { return site.graph; } } }));

export const ADMIN = 'akash';

/** A fresh site with the DemoDev seed loaded by a Jira admin, as "Set up DemoDev" does. */
export async function freshSite() {
  site.store = new MemoryStore();
  site.jira = new FakeJira('HL');
  site.confluence = new FakeConfluence();
  site.jiraAdmin = new FakeJiraAdmin();
  site.graph = new FakeGraph();
  const svc = new HandoverService({ store: site.store, jira: site.jira, confluence: site.confluence, jiraAdmin: site.jiraAdmin, people: new FakePeople() as never });
  site.jira.validator = (key) => svc.validateClose(key);
  const r = await svc.seedDemo({ accountId: ADMIN }, {});
  if (!r.ok) throw new Error(JSON.stringify(r));
  site.jira.admins = new Set([ADMIN]);
  return { svc, ...site };
}

/** The Forge action context: the caller always comes from here, never from an input. */
export const ctxOf = (accountId: string) => ({ principal: { accountId } });
