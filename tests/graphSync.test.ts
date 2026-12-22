// Teamwork Graph connector: the mapping (src/core/graphMap.ts) and the sync from the chain writes (src/service/graphSync.ts).
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { approvalLines, batches, BILLING_GROUP, crossBuilding, graphIds, graphObjects, holdsByWhy, itemObject, itemText, moneyObject, parseItemText, type Decision, type ItemFact, type MoneyFact } from '../src/core/graphMap';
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

describe('item memory read back', () => {
  it('parseItemText gives back the steps and every kind of decision itemText wrote', () => {
    const at = '2026-12-05T09:00:00.000Z';
    const decisions: Decision[] = [
      { kind: 'plan_approved', by: 'Morgan Shaw', at },
      { kind: 'step_recorded', by: 'Raj Patel', at, step: 3 },
      { kind: 'step_witnessed', by: 'Morgan Shaw', at, step: 3 },
      { kind: 'step_witness_rejected', by: 'Morgan Shaw', at, step: 5 },
      { kind: 'claim_accepted', by: 'Lena Ortiz', at, step: 6 },
      { kind: 'claim_sent_back', by: 'Lena Ortiz', at, step: 6 },
      { kind: 'signed', by: 'Lena Ortiz', at },
      { kind: 'close_refused', by: 'Raj Patel', at, missing: [{ no: 4, name: 'Flood test' }] },
      { kind: 'recheck_comeback', by: 'Owner on (unit)', at, comeback: 'HL-19' },
      { kind: 'legal_flag', by: 'Portia', at, line: 'Clause 7.2 asks 10%.' },
      { kind: 'legal_ack', by: 'Morgan Shaw', at, line: 'Clause 7.2: agreed.' },
      { kind: 'agent_note', by: 'Iris', at, line: 'Step 4 has no reading.' },
    ];
    const f = fact({ decisions, steps: [{ no: 1, name: 'Find the source', proven: true }, { no: 8, name: 'Flood test: 24 h', proven: false }] });
    const m = parseItemText(itemText(f));
    expect(m.steps).toEqual([{ no: 1, name: 'Find the source', proven: true }, { no: 8, name: 'Flood test: 24 h', proven: false }]);
    expect(m.decisions.map((d) => [d.kind, d.by, d.at, d.step])).toEqual(decisions.map((d) => [d.kind, d.by, '2026-12-05', d.step]));
    expect(m.decisions.find((d) => d.kind === 'recheck_comeback')?.comeback).toBe('HL-19');
    expect(parseItemText('Something new the graph says.\nStep x: maybe.')).toEqual({ steps: [], decisions: [] });
  });
});

describe('graph mapping', () => {
  it('an item is a page document under its unit, associated with its Jira issue and, for a comeback, the original', () => {
    const o = itemObject(fact({ issueKey: 'HL-19', comebackOf: 'HL-14', failedStep: { no: 8, name: 'Flood test' }, stateLabel: 'In progress', done: false }), NOW) as any;
    expect(o.id).toBe('ssf-item-HL-19');
    expect(o.parentKey).toEqual({ type: 'atlassian:document', value: { entityId: graphIds.unit('A-12-1204') } });
    expect(o.associations.set).toEqual([{ associationType: 'issueIdOrKeys', values: ['HL-19', 'HL-14'] }]);
    expect(o['atlassian:document'].type.category).toBe('PAGE');
    expect(o['atlassian:document'].labels).toEqual(expect.arrayContaining(['contractor:aquaseal-contractors', 'trade:plumbing', 'building:a', 'comeback', 'procedure:ms-wp-03']));
    expect(o['atlassian:document'].content.text).toMatch(/The site engineer marked the failed step: step 8 Flood test\./);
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

  it('on the tower page, a unit record opens its unit and a contractor or work order record opens that contractor', () => {
    const wo = { woId: 'WO-113', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', discipline: 'plumbing', tower: 'A', floorFrom: 11, floorTo: 20 };
    const unit = { unitId: 'A-12-1204', tower: 'A', floor: 12, flat: '1204', typeId: 'B', rooms: [] };
    const url = (home: string) => graphObjects({ items: [fact()], units: new Map([[unit.unitId, { unit, label: 'Unit 1204' }]]), workOrders: [wo], woItems: [{ issueKey: 'HL-1', woId: 'WO-113', done: true }], home, now: NOW }).map((o) => (o as unknown as { url: string }).url);
    expect(url('https://site/jira/apps/a1/e1?')).toEqual([
      'https://site/jira/apps/a1/e1?tab=items', 'https://site/jira/apps/a1/e1?flat=A-12-1204', 'https://site/jira/apps/a1/e1?tab=contractors&pick=AquaSeal+Contractors',
      'https://site/jira/apps/a1/e1?tab=contractors&pick=AquaSeal+Contractors', 'https://site/browse/HL-1',
    ]);
    // No tower link (an older install): the project page, as before.
    expect(url('https://site/app').slice(0, 4)).toEqual(Array(4).fill('https://site/app'));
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
    expect(g[0].line).toBe('AquaSeal Contractors, Plumbing: 2 items came back in 2 of 3 buildings, 3 items.');
    // Ready-made lines: summary, then one per failed step with the citation and each comeback's original.
    expect(g[0].lines).toEqual([
      'AquaSeal Contractors, Plumbing: 2 items came back in 2 of 3 buildings, 3 items.',
      'Step 8, Flood test (MS-WP-03, step 8): 2 items came back (HL-3 from HL-2, HL-4 from HL-1).',
      'Done with a step not proven: HL-6.',
    ]);
    expect(crossBuilding(facts, { contractor: 'voltline' }).map((x) => x.contractor)).toEqual(['VoltLine Electric']);
  });
});

const WORKSPACE_ACL = [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }];

describe('graph mapping: decisions and money (owner, 15 Dec)', () => {
  const decided = fact({
    decisions: [
      { kind: 'plan_approved', by: 'Morgan Shaw', at: '2026-12-02T09:00:00.000Z' },
      { kind: 'step_recorded', by: 'Ray Kim', at: '2026-12-03T09:00:00.000Z', step: 8 },
      { kind: 'step_witness_rejected', by: 'Aaron Price', at: '2026-12-03T10:00:00.000Z', step: 8 },
      { kind: 'close_refused', by: 'Paula Nash', at: '2026-12-03T11:00:00.000Z', missing: [{ no: 8, name: 'Flood test' }] },
      { kind: 'claim_accepted', by: 'Morgan Shaw', at: '2026-12-03T12:00:00.000Z', step: 8 },
      { kind: 'step_witnessed', by: 'Aaron Price', at: '2026-12-04T09:00:00.000Z', step: 8 },
      { kind: 'signed', by: 'Aaron Price', at: '2026-12-04T15:00:00.000Z' },
      { kind: 'recheck_comeback', by: 'Paula Nash', at: '2026-12-09T09:00:00.000Z', comeback: 'HL-9' },
    ],
    cameBackAs: 'HL-9',
  });

  it('every decision is a line and a label on the item record, by display name, workspace readable', () => {
    const o = itemObject(decided, NOW) as any;
    const text: string = o['atlassian:document'].content.text;
    expect(text).toContain('Fix plan approved by Morgan Shaw on 2026-12-02.');
    expect(text).toContain('Step 8 rejected at the video check by Aaron Price on 2026-12-03.');
    expect(text).toContain('Close refused for Paula Nash on 2026-12-03: missing step 8 Flood test.');
    expect(text).toContain('Step 8 claim accepted by Morgan Shaw on 2026-12-03.');
    expect(text).toContain('Signed off by Aaron Price on 2026-12-04.');
    expect(text).toContain('Re-check by Paula Nash on 2026-12-09 found it not fixed, comeback HL-9 raised.');
    expect(o['atlassian:document'].labels).toEqual(expect.arrayContaining(['approved-by:morgan-shaw', 'signed-by:aaron-price', 'step-approved-by:aaron-price', 'refused:close', 'refused:recheck', 'step-8-failed']));
    expect(o.permissions).toEqual(WORKSPACE_ACL);
  });

  it('approval lines: plans that came back, steps refused most, the site engineer time to sign', () => {
    expect(approvalLines([decided])).toEqual([
      'Morgan Shaw approved 1 fix plan; 1 came back (HL-1 as HL-9).',
      'Step 8, Flood test (MS-WP-03, step 8): refused 2 times (HL-1).',
      'Aaron Price signed 1 item, median 6 hours after the last step was proven.',
    ]);
    expect(approvalLines([fact()])).toEqual(['No refused steps recorded.']);
  });

  const m: MoneyFact = {
    woId: 'WO-113', contractor: 'AquaSeal Contractors', trade: 'Plumbing', tower: 'A', billNo: 'RA-1', label: 'Pay app #1', certified: true, certifiedBy: 'Morgan Shaw', certifiedAt: '2026-12-10T10:00:00.000Z', currency: 'USD', evidenceWaiting: 1,
    lines: [
      { amount: 960, hold: 640, reasons: ['2 not seen on site', 'billed at $480.00 per person-day, your rate is $320.00'] },
      { amount: 500, hold: 300, reasons: ['1 over allowance not accepted', '2 no matching proof'] },
      { amount: 100, hold: 100, reasons: ['billed at $100.00 per lot, your rate is $0.00'] },
      { amount: 1200, hold: 0, reasons: [] },
    ],
  };

  it('a money record is readable by the billing group only, and carries totals and reasons, never a rate', () => {
    const o = moneyObject(m, 'https://site/app', NOW) as any;
    expect(o.id).toBe('ssf-money-wo-113-ra-1');
    expect(o.permissions).toEqual([{ accessControls: [{ principals: [{ type: 'GROUP', id: BILLING_GROUP }] }] }]);
    expect(o.parentKey).toEqual({ type: 'atlassian:document', value: { entityId: graphIds.workOrder('WO-113') } });
    const text: string = o['atlassian:document'].content.text;
    expect(text).toBe('AquaSeal Contractors, WO-113, Pay app #1 (certified by Morgan Shaw on 2026-12-10): billed $2,760, certified $1,720, held $1,040. Held for crew not seen $640 (1 line); over allowance $100 (1 line); proof missing $200 (1 line); billed above the agreed price $100 (1 line). Crew evidence waiting for the site engineer on 1 day.');
    expect(JSON.stringify(o)).not.toMatch(/\$480|\$320\.00|per person-day|your rate|per lot/);
    expect(o['atlassian:document'].labels).toEqual(expect.arrayContaining(['money', 'certified', 'withheld:crew-not-seen', 'withheld:over-allowance', 'evidence-waiting']));
  });

  it('a held line splits by the quantities its reasons name', () => {
    expect(Object.fromEntries(holdsByWhy([{ amount: 900, hold: 900, reasons: ['1 not seen on site', '2 no crew count that day'] }]))).toEqual({ 'crew not seen': { lines: 1, amount: 300 }, 'proof missing': { lines: 1, amount: 600 } });
  });
});

describe('graph sync', () => {
  it('the status carries its picture: items per unit and the floors each contractor is linked to, from the same records', async () => {
    const { svc, store } = await site();
    expect((await svc.seedDemo({ accountId: ADMIN }, {})).ok).toBe(true);
    const st = await svc.graphStatus({ accountId: ADMIN });
    if (!st.ok) throw new Error('status');
    const snags = await store.listSnags();
    expect(Object.values(st.data.units ?? {}).reduce((a, b) => a + b, 0)).toBe(st.data.items);
    expect(st.data.links?.length).toBe(st.data.contractors);
    for (const l of st.data.links ?? []) for (const f of l.floors) expect(snags.some((x) => Number(x.unitId.split('-')[1]) === f)).toBe(true);
    const off = await site(false);
    const empty = await off.svc.graphStatus({ accountId: ADMIN });
    expect(empty.ok && empty.data).toMatchObject({ units: {}, links: [] });
  });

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
    expect((graph.objects.get(graphIds.item(cb.issueKey)) as any)['atlassian:document'].content.text).toMatch(/The site engineer marked the failed step: step \d+/);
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

  it('a refused close goes up as a decision on the item, with the missing steps', async () => {
    const { svc, store, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    const key = (await store.listSnags()).find((s) => s.state === 'in_progress' && !s.comebackOf)!.issueKey;
    const before = graph.calls.length;
    const r = await svc.requestClose({ accountId: ADMIN }, { issueKey: key });
    expect(r.ok && r.data.allowed).toBe(false);
    expect(graph.calls.length).toBe(before + 1);
    const o = graph.objects.get(graphIds.item(key)) as any;
    expect(o['atlassian:document'].content.text).toMatch(/Close refused for .+ on \d{4}-\d\d-\d\d: missing step \d+ /);
    expect(o['atlassian:document'].labels).toEqual(expect.arrayContaining(['refused:close']));
    const st = await svc.graphStatus({ accountId: ADMIN });
    expect(st.ok && st.data.decisions).toBeGreaterThan(st.ok ? st.data.items : 0);
    expect(st.ok && st.data.money).toBeUndefined();
  });

  it('decisions name people by display name only: never an account id or email', async () => {
    const { svc, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    const json = JSON.stringify([...graph.objects.values()]);
    expect(json).toMatch(/Fix plan approved by Morgan Shaw \(approver\)/);
    expect(json).not.toMatch(/demo:|akash|@[a-z]/);
  });

  it('money records go in only with the setting on, behind the billing group, after the group is synced', async () => {
    const { svc, graph, jira } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    const money = () => [...graph.objects.values()].filter((o) => o.id.startsWith('ssf-money-'));
    expect(money()).toEqual([]);
    expect(graph.groups.size).toBe(0);
    // Only a Jira admin turns it on.
    expect((await svc.setGraphMoney({ accountId: 'mallory' }, { on: true })).ok).toBe(false);
    jira.groups = new Map([[BILLING_GROUP, new Set(['acc-billing-1', 'acc-billing-2'])]]);
    expect((await svc.setGraphMoney({ accountId: ADMIN }, { on: true })).ok).toBe(true);
    await svc.syncGraph({ accountId: ADMIN });
    expect(graph.groups.get(BILLING_GROUP)).toEqual({ displayName: 'SmartSnagFix billing', members: ['acc-billing-1', 'acc-billing-2'] });
    expect([...graph.users]).toEqual(['acc-billing-1', 'acc-billing-2']);
    expect(money().length).toBeGreaterThan(0);
    for (const o of money()) expect(o.permissions).toEqual([{ accessControls: [{ principals: [{ type: 'GROUP', id: BILLING_GROUP }] }] }]);
    // Every other record stays workspace readable, and nothing carries a rate.
    for (const o of graph.objects.values()) if (!o.id.startsWith('ssf-money-')) expect(o.permissions).toEqual(WORKSPACE_ACL);
    expect(JSON.stringify(money())).not.toMatch(/your rate|per person-day|labourRate|@/);
    const st = await svc.graphStatus({ accountId: ADMIN });
    expect(st.ok && st.data.money).toBe(money().length);
  });

  it('a pay app or crew evidence change pushes its work order again (and its money records when on)', async () => {
    const { svc, store, graph } = await site();
    await svc.seedDemo({ accountId: ADMIN }, {});
    await store.putSettings({ ...(await store.getSettings()), graphMoney: true });
    const before = graph.calls.length;
    await (svc as any).graph.workOrderChanged('WO-113');
    expect(graph.calls.length).toBe(before + 1);
    expect(graph.objects.has(graphIds.money('WO-113', 'RA-1'))).toBe(true);
    expect((graph.objects.get(graphIds.workOrder('WO-113')) as any)['atlassian:document'].content.text).toMatch(/Crew evidence for \d{4}-\d\d-\d\d waiting for the site engineer\./);
  });

  it('Sync now runs in batches across calls (Forge stops a call at 25 s), and the connection push leaves the rest for the daily retry (audit #5)', async () => {
    const store = new MemoryStore();
    const jira = new FakeJira('HL');
    const graph = new FakeGraph();
    let t = Date.parse(NOW);
    // Each clock read is 1 s later: a 3 s budget fits only a couple of 20-item batches per call.
    let ms = 0;
    const svc = new HandoverService({ store, jira, confluence: new FakeConfluence(), jiraAdmin: new FakeJiraAdmin(), graph, now: () => new Date((t += 1000)).toISOString(), itemBudgetMs: 3000, clockMs: () => (ms += 1000) });
    jira.validator = (k) => svc.validateClose(k);
    jira.admins = new Set([ADMIN]);
    await svc.seedDemo({ accountId: ADMIN }, {});
    await store.putMeta(CONNECTION_KEY, { connectionId: 'conn-1', at: NOW });
    const snags = await store.listSnags();
    let from: number | undefined = 0;
    let calls = 0;
    let pushed = 0;
    while (from !== undefined) {
      const r = await svc.syncGraph({ accountId: ADMIN }, { from });
      if (!r.ok) throw new Error(r.error.message);
      calls++;
      pushed += r.data.pushed;
      expect(r.data.next === undefined || r.data.next > from).toBe(true);
      from = r.data.next;
    }
    expect(calls).toBeGreaterThan(1);
    expect(pushed).toBe(snags.length);
    for (const s of snags) expect(graph.objects.has(graphIds.item(s.issueKey))).toBe(true);
    // A connection made in Atlassian Administration: one call's worth now, every other item on the retry list.
    graph.objects.clear();
    const first = await svc.syncGraphAsApp();
    expect(first.next).toBeDefined();
    const st = await svc.graphStatus({ accountId: ADMIN });
    expect(st.ok && st.data.pending).toBe(snags.length - first.pushed);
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
