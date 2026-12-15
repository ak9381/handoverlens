// A demo site as older seeds left it (one-atlas-armd, 15 Dec): loaded with the 20-item seed and grown to 27 by Run
// setup again, musters with no crew evidence, daily headcounts and door codes off, items deleted in Jira while nothing
// listened, and Teamwork Graph records of items forgotten without leaving the graph. Reset must bring all of it back to
// what a fresh seed gives. Used by tests/olderSite.test.ts and the preview's ?mock&oldseed. Demo data only.
import type { HandoverService } from './service';
import type { FakeJira } from './memory';
import type { Store } from './ports';

/** The fresh demo already loaded in svc. Returns the keys deleted in Jira and the graph records that point at nothing. */
export async function makeOlderSite(svc: HandoverService, store: Store, jira: FakeJira, caller: { accountId: string }): Promise<{ deleted: string[]; orphans: string[] }> {
  const s = await store.getSettings();
  const keys = s.seedKeys!;
  // The 20-item seed: the 7 items added since were never there, nor anything pointing at them.
  for (const k of keys.slice(20)) {
    await store.removeSnag(k);
    await store.deleteMeta(`twg:item:${k}`);
    jira.issues.delete(k);
  }
  for (const k of keys.slice(0, 20)) {
    const sn = (await store.getSnag(k))!;
    if (sn.cameBackAs && !keys.slice(0, 20).includes(sn.cameBackAs)) await store.putSnag({ ...sn, cameBackAs: undefined });
  }
  await store.putSettings({ ...s, seedKeys: keys.slice(0, 20) });
  // Run setup again added the 7 on new issues past the end.
  const grown = await svc.seedDemo(caller, {});
  if (!grown.ok) throw new Error(JSON.stringify(grown));
  // Older seeds wrote musters with no crew evidence, and someone turned headcounts off; door codes came later.
  const wos = new Set((await store.listWorkOrders()).map((w) => w.woId));
  for (const wo of wos) for (const m of await store.listMusters(wo)) if (m.evidence) await store.putMuster({ ...m, evidence: undefined });
  await store.putSettings({ ...(await store.getSettings()), crewMusters: false, doorCodes: undefined });
  // Three test items deleted in Jira while nothing listened: still punch items here, and in the graph.
  const first = (await store.getSnag(keys[0]))!;
  const deleted = await jira.createIssues(s.projectKey ?? 'HL', 'Task', [1, 2, 3].map((i) => ({ summary: `Test item ${i}`, description: '' })));
  for (const k of deleted) {
    await store.putSnag({ ...first, issueKey: k, raisedBy: 'tester', cameBackAs: undefined, comebackOf: undefined });
    await store.putMeta(`twg:item:${k}`, { at: '2026-12-01T00:00:00.000Z', contractor: 'AquaSeal Contractors' });
    jira.issues.delete(k);
  }
  // Two forgotten by an older version that left their graph records behind.
  const orphans = ['HL-901', 'HL-902'];
  for (const k of orphans) await store.putMeta(`twg:item:${k}`, { at: '2026-12-01T00:00:00.000Z', contractor: 'AquaSeal Contractors' });
  return { deleted, orphans };
}
