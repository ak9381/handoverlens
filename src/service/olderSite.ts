// A demo site as older seeds left it (one-atlas-armd, 15 Dec): loaded with the 20-item seed and grown to 27 by Run
// setup again, musters with no crew evidence, daily headcounts and door codes off, items deleted in Jira while nothing
// listened, and Teamwork Graph records of items forgotten without leaving the graph. Then the 14 Dec tests: a re-check
// comeback (kept by Reset) whose graph record never landed, and a Rovo photo scan an Automation test ran on a test item
// since deleted, with that item's triage draft left behind. Reset must bring all of it back to what a fresh seed gives,
// with every punch item in the graph and no scan banner. Used by tests/olderSite.test.ts and the preview's ?mock&oldseed. Demo data only.
import type { HandoverService } from './service';
import type { FakeJira } from './memory';
import type { Store } from './ports';

/** The fresh demo already loaded in svc. Returns the keys deleted in Jira, the graph records that point at nothing and the comeback. */
export async function makeOlderSite(svc: HandoverService, store: Store, jira: FakeJira, caller: { accountId: string }): Promise<{ deleted: string[]; orphans: string[]; comeback: string }> {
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
  // 14 Dec: a re-check found a closed demo item not fixed. Its comeback is no demo item, so Reset keeps it; its graph
  // record never landed.
  const closed = (await store.listSnags()).find((x) => keys.includes(x.issueKey) && x.state === 'closed' && !x.cameBackAs && x.comebackOf === undefined)!;
  const [comeback] = await jira.createIssues(s.projectKey ?? 'HL', 'Task', [{ summary: `Came back after ${closed.issueKey}`, description: '' }]);
  await store.putSnag({ issueKey: comeback, unitId: closed.unitId, room: closed.room, discipline: closed.discipline, rawText: `Came back after ${closed.issueKey}: grout still cracked at the joint`, state: 'raised', raisedBy: 'tester', raisedAt: '2026-12-14T16:00:00.000Z', woId: closed.woId, source: 'field', triage: 'pending', lane: 'proven', comebackOf: closed.issueKey });
  await store.putSnag({ ...closed, cameBackAs: comeback });
  // An Automation test asked Rovo to scan the photo on a test item, since deleted: the draft and a triage draft stay.
  await store.putMeta(`scan:${caller.accountId}`, { defect: 'crack in the wall by the window', at: new Date(Date.parse((svc as unknown as { now: () => string }).now()) - 60 * 60_000).toISOString(), place: 'demo', source: deleted[0] });
  await store.putMeta(`triageDraft:${deleted[0]}`, [{ field: 'trade', to: 'drywall', status: 'pending' }]);
  return { deleted, orphans, comeback };
}
