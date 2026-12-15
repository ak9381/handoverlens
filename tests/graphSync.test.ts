// Teamwork Graph connector: the mapping (src/core/graphMap.ts) and the sync from the chain writes (src/service/graphSync.ts).
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { batches, crossBuilding, graphIds, graphObjects, itemObject, type ItemFact } from '../src/core/graphMap';
import { CONNECTION_KEY } from '../src/service/graphSync';

const ADMIN = 'akash';
const NOW = '2026-12-15T10:00:00.000Z';

function fact(over: Partial<ItemFact> = {}): ItemFact {
  return {
    issueKey: 'HL-1', link: 'https://site/browse/HL-1', building: 'A', unitId: 'A-12-1204', unitLabel: 'Unit 1204', room: 'Bath', trade: 'Plumbing',
    contractor: 'AquaSeal Contractors', woId: 'WO-113', stateLabel: 'Closed', done: true,
    procedure: { id: 'MS-WP-03', title: 'MS-WP-03 Wet area waterproofing', url: 'https://site/wiki/p1' },
    steps: [{ no: 1, name: 'Find the source', proven: true }, { no: 8, name: 'Flood test', proven: true }],
    raisedAt: '2026-12-01T10:00:00.000Z', ...over,
  };
}

async function site(connected = true) {
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const graph = new FakeGraph();
  let t = Date.parse(NOW);
  const svc = new HandoverService({ store, jira, confluence: new FakeConfluence(), jiraAdmin: new FakeJiraAdmin(), graph, now: () => new Date((t += 1000)).toISOString() });
  jira.validator = (k) => svc.validateClose(k);
  jira.admins = new Set([ADMIN]);
  if (connected) await store.putMeta(CONNECTION_KEY, { connectionId: 'conn-1', at: NOW });
  return { svc, store, jira, graph };
}

describe('graph mapping', () => {
  it('an item is a page document under its unit, associated with its Jira issue and, for a comeback, the original', () => {
    const o = itemObject(fact({ issueKey: 'HL-19', comebackOf: 'HL-14', failedStep: { no: 8, name: 'Flood test' }, stateLabel: 'In progress', done: false }), NOW) as any;
    expect(o.id).toBe('ssf-item-HL-19');
    expect(o.parentKey).toEqual({ type: 'atlassian:document', value: { entityId: graphIds.unit('A-12-1204') } });
    expect(o.associations.set).toEqual([{ associationType: 'issueIdOrKeys', values: ['HL-19', 'HL-14'] }]);
    expect(o['atlassian:document'].type.category).toBe('PAGE');
    expect(o['atlassian:document'].labels).toEqual(expect.arrayContaining(['contractor:aquaseal-contractors', 'trade:plumbing', 'building:a', 'comeback', 'procedure:ms-wp-03']));
    expect(o['atlassian:document'].content.text).toMatch(/QA marked the failed step: step 8 Flood test\./);
    expect(o.permissions).toEqual([{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }]);
    expect(o.updateSequenceNumber).toBe(Date.parse(NOW));
  });

  it('parents come first: building, unit, contractor, work order, then the item; no contact details or rates anywhere', () => {
    const wo = { woId: 'WO-113', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', discipline: 'plumbing', tower: 'A', floorFrom: 11, floorTo: 20, email: 'crew@aquaseal.example', phone: '15550100', labourRate: 320 };
    const unit = { unitId: 'A-12-1204', tower: 'A', floor: 12, flat: '1204', typeId: 'B', rooms: [], ownerEmail: 'owner@example.com', handoverDate: '2026-06-01' };
    const objs = graphObjects({ items: [fact()], units: new Map([[unit.unitId, { unit, label: 'Unit 1204' }]]), workOrders: [wo], woItems: [{ issueKey: 'HL-1', woId: 'WO-113', done: true }], home: 'https://site/app', now: NOW });
    expect(objs.map((o) => o.id)).toEqual(['ssf-building-a', 'ssf-unit-a-12-1204', 'ssf-contractor-aquaseal-contractors', 'ssf-wo-wo-113', 'ssf-item-HL-1']);
    const json = JSON.stringify(objs);
    for (const secret of ['crew@aquaseal.example', '15550100', '320', 'owner@example.com', '2026-06-01']) expect(json).not.toContain(secret);
    expect((objs[2] as any)['atlassian:customer-org']).toMatchObject({ key: 'aquaseal-contractors', industry: 'Construction trade' });
  });

  it('batches never pass 100 objects', () => {
    expect(batches(Array.from({ length: 250 }, (_, i) => i)).map((b) => b.length)).toEqual([100, 100, 50]);
  });

  it('crossBuilding counts a comeback against the original fixer, per contractor and trade, across buildings', () => {
    const facts = [
      fact({ issueKey: 'HL-1', building: 'A' }),
      fact({ issueKey: 'HL-2', building: 'B', unitId: 'B-03-0301', unitLabel: 'Unit 301' }),
      // The comeback went to another contractor's work order: it still counts against AquaSeal.
      fact({ issueKey: 'HL-3', building: 'B', unitId: 'B-03-0301', contractor: 'Other Co', comebackOf: 'HL-2', failedStep: { no: 8, name: 'Flood test' }, done: false }),
      fact({ issueKey: 'HL-4', building: 'A', comebackOf: 'HL-1', failedStep: { no: 8, name: 'Flood test' }, done: false }),
      fact({ issueKey: 'HL-5', building: 'C', contractor: 'VoltLine Electric', trade: 'Electrical', procedure: { id: 'MS-EL-02', title: 'MS-EL-02 Outlet relocation', url: 'u' } }),
      fact({ issueKey: 'HL-6', building: 'C', steps: [{ no: 1, name: 'Find the source', proven: false }] }),
    ];
    const g = crossBuilding(facts, { trade: 'waterproofing' });
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ contractor: 'AquaSeal Contractors', trade: 'Plumbing', buildings: ['A', 'B', 'C'], items: 3 });
    expect(g[0].comebacks.map((c) => c.issueKey)).toEqual(['HL-3', 'HL-4']);
    expect(g[0].line).toBe('AquaSeal Contractors, Plumbing: 2 comebacks in 2 of 3 buildings, 3 items.');
    // Ready-made lines: summary, then one per failed step with the citation and each comeback's original.
    expect(g[0].lines).toEqual([
      'AquaSeal Contractors, Plumbing: 2 comebacks in 2 of 3 buildings, 3 items.',
      'Step 8, Flood test (MS-WP-03, step 8): 2 comebacks (HL-3 from HL-2, HL-4 from HL-1).',
      'Done with a step not proven: HL-6.',
    ]);
    expect(crossBuilding(facts, { contractor: 'voltline' }).map((x) => x.contractor)).toEqual(['VoltLine Electric']);
  });
});

describe('graph sync', () => {
  it('nothing is pushed until a site admin connects the connector', async () => {
    const { svc, graph } = await site(false);
    expect((await svc.seedDemo({ accountId: ADMIN }, {})).ok).toBe(true);
    expect(graph.calls).toEqual([]);
    const st = await svc.graphStatus({ accountId: ADMIN });
    expect(st.ok && st.data).toMatchObject({ connected: false, items: 0 });
    const r = await svc.syncGraph({ accountId: ADMIN });
    expect(!r.ok && r.error.code).toBe('INVALID_STATE');
  });

  it('the demo seed pushes every item in batches of at most 100, and the status counts items and contractors', async () => {
    const { svc, store, graph } = await site();
    expect((await svc.seedDemo({ accountId: ADMIN }, {})).ok).toBe(true);
    const snags = await store.listSnags();
    expect(graph.calls.length).toBeGreaterThan(0);
    expect(graph.calls.every((c) => c.count <= 100 && c.connectionId === 'conn-1')).toBe(true);
    // Batched: far fewer calls than items.
    expect(graph.calls.length).toBeLessThan(snags.length / 2);
    for (const s of snags) expect(graph.objects.has(graphIds.item(s.issueKey))).toBe(true);
    const st = await svc.graphStatus({ accountId: ADMIN });
    expect(st.ok && st.data).toMatchObject({ connected: true, items: snags.length, pending: 0 });
    expect(st.ok && st.data.contractors).toBeGreaterThan(1);
    // The seeded comebacks carry QA's failed step.
    const cb = snags.find((s) => s.comebackOf)!;
    expect((graph.objects.get(graphIds.item(cb.issueKey)) as any)['atlassian:document'].content.text).toMatch(/QA marked the failed step: step \d+/);
  });

  it('a chain write pushes that item again with its new state', async () => {
    const { svc, store, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    const key = (await store.listSnags()).find((s) => s.state !== 'closed')!.issueKey;
    const before = graph.calls.length;
    await svc.publishGate(key);
    expect(graph.calls.length).toBe(before + 1);
    expect((graph.objects.get(graphIds.item(key)) as any).lastUpdatedAt).toBeDefined();
  });

  it('a failed push is retried once, then kept as pending and pushed by the daily retry', async () => {
    const { svc, store, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    const key = (await store.listSnags())[0].issueKey;
    graph.failNext = 1;
    const calls = graph.calls.length;
    await svc.publishGate(key);
    expect(graph.calls.length).toBe(calls + 2);
    expect(await store.getMeta('twg:pending')).toBeUndefined();
    graph.failNext = 2;
    await svc.publishGate(key);
    expect(await store.getMeta('twg:pending')).toEqual([key]);
    const st = await svc.graphStatus({ accountId: ADMIN });
    expect(st.ok && st.data).toMatchObject({ pending: 1, lastError: 'Network request failed' });
    await svc.nudgeOverdue();
    expect(await store.getMeta('twg:pending')).toEqual([]);
  });

  it('a pending item leaves the retry list once a later push (Sync now or a gate change) sends it', async () => {
    // Production 15 Dec: Sync now pushed all 31 items but the line still said "31 waiting to retry".
    const { svc, store, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    const key = (await store.listSnags())[0].issueKey;
    graph.failNext = 2;
    await svc.publishGate(key);
    expect(await store.getMeta('twg:pending')).toEqual([key]);
    await svc.publishGate(key);
    expect(await store.getMeta('twg:pending')).toEqual([]);
  });

  it('a rejected item is not counted as in the graph', async () => {
    const { svc, store, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    await store.deleteMeta('twg:item:HL-1');
    graph.reject.add(graphIds.item('HL-1'));
    await svc.publishGate('HL-1');
    expect(await store.getMeta('twg:item:HL-1')).toBeUndefined();
    expect(await store.getMeta('twg:pending')).toEqual(['HL-1']);
  });

  it('Sync now and the status line are for Jira admins only', async () => {
    const { svc } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    expect((await svc.graphStatus({ accountId: 'mallory' })).ok).toBe(false);
    expect((await svc.syncGraph({ accountId: 'mallory' })).ok).toBe(false);
    const r = await svc.syncGraph({ accountId: ADMIN });
    expect(r.ok && r.data.failed).toBe(0);
  });
});
