// Local mock backend: the real HandoverService with in-memory Jira, Confluence and storage.
// State is saved to IndexedDB after every call, so a reload keeps your demo where you left it.
// ?reset starts again from the seed.
import { WhatsAppDesk } from '@app/service/whatsapp';
import { FakeConfluence, FakeJira, MemoryStore } from '@app/service/memory';
import { PropertySetup } from '@app/service/propertySetup';

const DB = 'handoverlens-mock';
const KEY = 'state-v2';

function idb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
async function load(): Promise<any> {
  const db = await idb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    const r = db.transaction('kv').objectStore('kv').get(KEY);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(undefined);
  });
}
async function save(v: unknown): Promise<void> {
  const db = await idb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(v, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
async function clear(): Promise<void> {
  await save(undefined);
}

const READS = new Set(['propertySummary', 'whoami', 'getPlanView', 'getUnit', 'getSnagChain', 'getPhoto', 'explainBlock', 'findProcedure', 'getProcedure', 'getSetup', 'tenantView', 'contractorQueue', 'getDashboard', 'billStatement', 'contractorScorecard', 'getRates', 'getLayoutDraft', 'getPlanImage', 'doorCodes', 'whatsappSetup', 'musterToday', 'runningBills', 'runningBillSheet']);

export async function createMock() {
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  // WhatsAppDesk is the service plus the WhatsApp methods (Settings > Connect WhatsApp).
  const svc = new WhatsAppDesk({ store, jira, confluence });
  jira.validator = (k) => svc.validateClose(k);
  const q = new URLSearchParams(location.search);
  // ?as=sam plays a second person in the browser (tests of a real property, where no demo override exists).
  const as = q.get('as');
  const me = { accountId: as && /^[a-z][a-z0-9-]{1,30}$/.test(as) ? as : 'local-demo-user' };
  if (q.has('reset')) await clear();
  const saved = await load();
  if (saved?.store) {
    store.restore(saved.store);
    jira.restore(saved.jira);
    confluence.restore(saved.confluence);
  } else if (!q.has('fresh')) {
    await svc.seedDemo(me, {});
  } else {
    // ?fresh: an empty site, as a judge or builder first sees it.
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL', spaceKey: 'DD', demoMode: true });
  }
  const ps = new PropertySetup({ store, jira, confluence });
  const persist = () => save({ store: store.snapshot(), jira: jira.snapshot(), confluence: confluence.snapshot() });

  // Deep links for demos and tests
  const role = q.get('role');
  const persona = q.get('persona');
  if (persona) await svc.setPersonaView(me, { persona: persona as any, company: q.get('company') ?? undefined, unitId: q.get('unit') ?? undefined });
  // Portal preview: ?view=portal&request=DCP-1&snag=HL-3 links a fake portal request to a punch item.
  if (q.get('view') === 'portal' && q.get('request') && q.get('snag')) await jira.linkIssues(q.get('request')!.toUpperCase(), q.get('snag')!);
  if (role) await svc.setActingRole(me, { role: role as any, issueKey: q.get('snag') ?? q.get('issue') ?? undefined, company: q.get('company') ?? undefined });
  await persist();

  const S = svc as any;
  const map: Record<string, (p: any) => Promise<any>> = {
    draftPayer: (p) => svc.draftPayerFor(me, p),
    // agent simulation (mock only): the same action calls the Rovo agent makes
    findProcedure: (p) => svc.findProcedure(p),
    getProcedure: (p) => svc.getProcedure(p),
    saveProposal: (p) => svc.saveProposal(me, p, 'agent'),
    explainBlock: (p) => svc.explainBlock(me, p),
    propertySummary: () => ps.summary(me),
    createProperty: (p) => ps.createProperty(me, p),
    setupWorkspace: async () => ({ ok: true, data: { steps: [{ label: 'Jira project', ok: true, detail: 'HL (local)' }] } }),
    createStarterProcedures: () => ps.createStarterProcedures(me),
    saveContractor: (p) => ps.saveContractor(me, p?.contractor, p?.previousCompany),
    deleteContractor: (p) => ps.deleteContractor(me, p),
    saveOwners: (p) => ps.saveOwners(me, p),
    clearProperty: (p) => ps.clearProperty(me, p),
    // agent simulation (mock only): the propose-layouts action Rovo calls after reading a drawing
    proposeLayouts: (p) => ps.proposeLayouts(me, p),
    getLayoutDraft: () => ps.getLayoutDraft(me),
    clearLayoutDraft: () => ps.clearLayoutDraft(me),
    savePlanImage: (p) => ps.savePlanImage(me, p),
    removePlanImage: (p) => ps.removePlanImage(me, p),
    setupDemoDev: async () => {
      const r = await svc.seedDemo(me, {});
      return r.ok ? { ok: true, data: { steps: [{ label: 'Demo data', ok: true, detail: `${r.data.snags} punch items loaded` }], wowIssueKey: r.data.wowIssueKey } } : r;
    },
    seedDemo: async (p) => {
      const r = await svc.seedDemo(me, p);
      return r;
    },
    resetDemo: async () => {
      await clear();
      return { ok: true, data: {} };
    },
  };
  return {
    call: async (name: string, payload: any) => {
      await new Promise((r) => setTimeout(r, 40));
      const fn = map[name] ?? (typeof S[name] === 'function' ? (p: any) => S[name](me, p) : null);
      if (!fn) return { ok: false, error: { code: 'NOT_FOUND', message: `No mock for ${name}` } };
      const out = await fn(payload);
      if (!READS.has(name) && name !== 'resetDemo') await persist();
      return out;
    },
  };
}
