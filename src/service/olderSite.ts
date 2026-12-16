// A demo site as older seeds left it (one-atlas-armd, 15 Dec): loaded with the 20-item seed and grown to 27 by Run
// setup again, musters with no crew evidence, daily headcounts and door codes off, items deleted in Jira while nothing
// listened, and Teamwork Graph records of items forgotten without leaving the graph. Then the 14 Dec tests: a re-check
// comeback (kept by Reset) whose graph record never landed, and a Rovo photo scan an Automation test ran on a test item
// since deleted, with that item's triage draft left behind. Reset must bring all of it back to what a fresh seed gives,
// with every punch item in the graph and no scan banner. Used by tests/olderSite.test.ts and the preview's ?mock&oldseed. Demo data only.
import type { HandoverService } from './service';
import type { FakeJira } from './memory';
import type { Store } from './ports';
import { activityKey } from '../core/activity';

/**
 * The fresh demo already loaded in svc. Returns the keys deleted in Jira, the graph records that point at nothing and the
 * comeback. demoGone: as the site is on 17 Dec, its first demo items deleted in Jira and forgotten (25 of 27 left), with
 * Agent activity rows left behind for them and for test issues that were never punch items.
 */
export async function makeOlderSite(svc: HandoverService, store: Store, jira: FakeJira, caller: { accountId: string }, opts: { demoGone?: number } = {}): Promise<{ deleted: string[]; orphans: string[]; comeback: string; demoGone: string[] }> {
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
  // 17 Dec: the first demo items deleted in Jira (HL-28 and HL-29 there), heard and forgotten. Rovo had been asked about them and about test
  // issues that were never punch items: the refusals stayed in Agent activity, with no time on them (older rows).
  const live = (await store.getSettings()).seedKeys!;
  const gone = opts.demoGone ? live.slice(0, opts.demoGone) : [];
  for (const k of gone) {
    jira.issues.delete(k);
    await svc.forgetDeleted(k);
  }
  if (opts.demoGone) {
    const at = (min: number) => new Date(Date.parse('2026-12-16T18:00:00.000Z') + min * 60_000).toISOString();
    for (const [i, k] of [...gone, ...deleted].entries()) await store.putMeta(activityKey(at(i + 1)), { at: at(i + 1), action: 'explain-block', issueKey: k, by: caller.accountId, kind: 'refused', summary: `${k} is not a SmartSnagFix punch item yet, so Jira refuses Done. To bring it in, open the SmartSnagFix panel on the work item.`, citations: [] });
    for (let i = 0; i < 10; i++) await store.putMeta(activityKey(at(-i)), { at: at(-i), action: 'find-contractors', by: caller.accountId, kind: 'ok', summary: 'No matching procedure', citations: [] });
  }
  return { deleted, orphans, comeback, demoGone: gone };
}
