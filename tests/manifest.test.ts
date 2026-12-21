// Every Rovo action must be reachable: an action that no agent lists is invisible in chat ("not available").
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { contextStatus } from '../src/core/status';

const m = parse(readFileSync('manifest.yml', 'utf8')).modules;
const actions: string[] = m.action.map((a: { key: string }) => a.key);
const listed = new Set<string>(m['rovo:agent'].flatMap((a: { actions?: string[] }) => a.actions ?? []));

describe('manifest', () => {
  it('every action is on the agent, and every listed action exists', () => {
    expect(actions.filter((k) => !listed.has(k))).toEqual([]);
    expect([...listed].filter((k) => !actions.includes(k))).toEqual([]);
  });

  // No new scope: a new one makes every site admin consent again (the 21 scopes at 7c0679a, copied here on purpose).
  // 15 Dec: + write/read/delete:object:jira for the Teamwork Graph connector (graph:connector). A major version: existing
  // installs keep the old version until a site admin accepts the upgrade; a fresh install (judges) consents once.
  it('the scopes are exactly the 24 granted ones', () => {
    expect(parse(readFileSync('manifest.yml', 'utf8')).permissions.scopes).toEqual([
      'storage:app', 'read:jira-work', 'write:jira-work', 'read:jira-user', 'read:page:confluence', 'write:page:confluence',
      'read:space:confluence', 'search:confluence', 'read:confluence-content.all', 'write:confluence-content', 'read:confluence-props',
      'read:servicedesk-request', 'write:servicedesk-request', 'manage:servicedesk-customer', 'read:app-user-token', 'read:app-system-token',
      'manage:jira-configuration', 'write:project.property:jira', 'read:graph:user:atlassian', 'read:graph:team:atlassian',
      'write:object:jira', 'read:object:jira', 'delete:object:jira', 'write:confluence-space',
    ]);
  });

  // The phone's "Waiting on me" JQL: a module only (a minor version), no new scope, egress, web trigger or remote.
  it('handoverlens.waiting and handoverlens.status are indexed for JQL, and nothing else that needs consent changed', () => {
    const full = parse(readFileSync('manifest.yml', 'utf8'));
    expect(m['jira:entityProperty']).toEqual([{
      key: 'hl-waiting-index', entityType: 'issue', propertyKey: 'handoverlens.waiting',
      values: [
        { path: 'who', type: 'user', searchAlias: 'ssfWaitingWho' },
        { path: 'waitingOn', type: 'string', searchAlias: 'ssfWaitingOn' },
        { path: 'since', type: 'date', searchAlias: 'ssfWaitingSince' },
      ],
    }, {
      // My reports (handoverlens.status): the raiser and the word, a second module of the same kind, still no consent.
      key: 'hl-status-index', entityType: 'issue', propertyKey: 'handoverlens.status',
      values: [
        { path: 'raisedBy', type: 'user', searchAlias: 'ssfRaisedBy' },
        { path: 'word', type: 'string', searchAlias: 'ssfStatus' },
      ],
    }, {
      // 18 Dec (legal agent): handoverlens.legal counts for JQL and Automation, a third module of the same kind.
      key: 'hl-legal-index', entityType: 'issue', propertyKey: 'handoverlens.legal',
      values: [
        { path: 'open', type: 'number', searchAlias: 'ssfLegalOpen' },
        { path: 'acknowledged', type: 'number', searchAlias: 'ssfLegalAck' },
      ],
    }]);
    expect(Object.keys(full.permissions)).toEqual(['scopes', 'content']);
    expect(m.webtrigger.map((w: { key: string }) => w.key)).toEqual(['hl-whatsapp']);
    // The Teamwork Graph connector: documents and customer orgs only, no form (no credentials), upsert.
    expect(m['graph:connector']).toEqual([expect.objectContaining({ key: 'hl-graph', objectTypes: ['atlassian:document', 'atlassian:customer-org'], datasource: { onConnectionChange: { function: 'twg-connection-change' } } })]);
    // documentationLink passes forge lint but fails the deploy ("No baseUrl provided in context").
    expect(m['graph:connector'][0]).not.toHaveProperty('documentationLink');
    expect(full.remotes.map((r: { key: string }) => r.key)).toEqual(['chain-auditor']);
  });

  it('the VP gadget loads the same UI and resolver; item-thread is a read-only action on the agent', () => {
    expect(m['jira:dashboardGadget']).toEqual([expect.objectContaining({ key: 'hl-vp-gadget', resource: 'ui', resolver: { function: 'resolver' }, thumbnail: 'resource:ui;hl-icon.svg' })]);
    const thread = m.action.find((a: { key: string }) => a.key === 'item-thread');
    expect(thread).toMatchObject({ function: 'act-item-thread', actionVerb: 'GET', inputs: { issueKey: { required: true } } });
    expect(listed.has('item-thread')).toBe(true);
  });

  // Live 16 Dec: the issue panel only shows once someone adds it, so judges missed it. The context entry shows on every
  // work item by default, opens the same panel, and its lozenge says the item's status before anyone opens it.
  it('every work item shows the SmartSnagFix context entry with its status lozenge, no panel to add', () => {
    expect(m['jira:issueContext']).toEqual([{ key: 'hl-context', title: 'SmartSnagFix', label: 'SmartSnagFix', resource: 'ui', resolver: { function: 'resolver' }, dynamicProperties: { function: 'context-status' } }]);
    expect(m['jira:issueContext'][0]).not.toHaveProperty('displayConditions');
    expect(m.function.find((f: { key: string }) => f.key === 'context-status')).toEqual({ key: 'context-status', handler: 'index.contextStatusProps' });
    expect(m['jira:issuePanel']).toEqual([expect.objectContaining({ key: 'hl-chain', resource: 'ui' })]);
    const st = (state: string, cameBackAs?: string) => contextStatus({ ...SEED_SNAGS[0], issueKey: 'HL-1', state, cameBackAs } as never);
    expect(st('raised')).toEqual({ status: { type: 'lozenge', value: { label: 'Open', type: 'new' } } });
    expect(st('in_progress').status!.value).toEqual({ label: 'Being fixed', type: 'inprogress' });
    expect(st('closed', 'HL-9').status!.value).toEqual({ label: 'Came back', type: 'removed' });
    expect(contextStatus(undefined)).toEqual({});
  });

  // 18 Dec (legal agent): two GET actions, a starter, no new trigger (the daily nudge re-reads pinned pages).
  it('legal-check and legal-flags are read only, on the agent, with a starter; no trigger was added', () => {
    for (const [k, fn, h] of [['legal-check', 'act-legal-check', 'index.actLegalCheck'], ['legal-flags', 'act-legal-flags', 'index.actLegalFlags']]) {
      const a = m.action.find((x: { key: string }) => x.key === k);
      expect(a).toMatchObject({ function: fn, actionVerb: 'GET' });
      expect(a.description.length).toBeLessThanOrEqual(255);
      expect(a.description).not.toMatch(/\b[A-Z][A-Z0-9]+-\d+\b/);
      expect(Object.values(a.inputs as Record<string, { required: boolean }>).every((i) => i.required === false)).toBe(true);
      expect(listed.has(k)).toBe(true);
      expect(m.function.find((f: { key: string }) => f.key === fn)).toEqual({ key: fn, handler: h });
    }
    expect(m['rovo:agent'][0].conversationStarters).toContain('Which rules apply to this punch item?');
    expect(m.trigger.map((t: { key: string }) => t.key)).toEqual(['hl-capture-created']);
    expect(m.trigger[0].events).toEqual(['avi:jira:created:issue', 'avi:jira:updated:issue', 'avi:jira:commented:issue', 'avi:jira:deleted:issue']);
    expect(m.scheduledTrigger.map((t: { key: string }) => t.key)).toEqual(['hl-daily-nudge']);
  });

  it('vp-brief is a read-only action on the agent with an optional contractor, and its description names no issue key', () => {
    const brief = m.action.find((a: { key: string }) => a.key === 'vp-brief');
    expect(brief).toMatchObject({ function: 'act-vp-brief', actionVerb: 'GET', inputs: { contractor: { required: false } } });
    expect(brief.description.length).toBeLessThanOrEqual(255);
    expect(brief.description).not.toMatch(/\b[A-Z][A-Z0-9]+-\d+\b/);
    expect(listed.has('vp-brief')).toBe(true);
    expect(m.function.find((f: { key: string }) => f.key === 'act-vp-brief')).toMatchObject({ handler: 'index.actVpBrief' });
  });
});

// Forge custom entities refuse attributes the manifest doesn't declare ("semantic errors" on a live site only).
import { PropertySetup } from '../src/service/propertySetup';
import { jpeg, makeService, photo, sendVideo } from './helpers';
import { SEED_SNAGS, WORK_ORDERS } from '../src/seed/demodev';
const entities: Record<string, Set<string>> = Object.fromEntries(
  parse(readFileSync('manifest.yml', 'utf8')).app.storage.entities.map((e: { name: string; attributes: Record<string, unknown> }) => [e.name, new Set(Object.keys(e.attributes))]),
);
describe('storage entities declare every field we write', () => {
  it('snag, unit, workorder and stage record after a property, a contractor with rates, a pin on a plan image, a quick fix, a formal notice, a reviewed claim, a witness crew count, a crew confirmed on site, a door code, a crew muster, a certified running bill and the demo', async () => {
    const m = makeService();
    const admin = { accountId: 'akash' };
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    await m.svc.seedDemo(admin);
    // Claimed vs proven: send the seeded variance back, enter the numbers again, then accept it.
    const variance = `HL-${SEED_SNAGS.findIndex((x) => x.claim) + 1}`;
    await m.svc.setActingRole(admin, { role: 'qa' });
    if (!(await m.svc.reviewClaim(admin, { issueKey: variance, seq: 6, decision: 'send_back', reason: 'Too many people' })).ok) throw new Error('send back');
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: variance });
    if (!(await m.svc.recordStage(admin, { issueKey: variance, seq: 6, crew: 4, materialQty: 2.5 })).ok) throw new Error('record');
    await m.svc.setActingRole(admin, { role: 'approver' });
    if (!(await m.svc.reviewClaim(admin, { issueKey: variance, seq: 6, decision: 'accept', reason: 'Big bathroom', demoOverride: true })).ok) throw new Error('accept');
    await m.svc.setActingRole(admin, { role: 'qa' });
    // The engineer tags the area a measure covers (no double billing of one area).
    if (!(await m.svc.measureStep(admin, { issueKey: variance, seq: 7, measuredQty: 40, areaTag: 'bath floor', demoOverride: true })).ok) throw new Error('measure');
    const claimRecords = await m.store.listRecords(variance);
    // The witness's headcount: HL-3 step 5 (a hold point) gets a crew allowance, the witness counts a different crew.
    const plan = (await m.store.getPlan('HL-3'))!;
    const proc = (await m.store.getProcedureCache(plan.pageId))!;
    proc.steps[4] = { ...proc.steps[4], crewMax: 2 };
    await m.store.putProcedureCache(proc);
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4, 5]) {
      const rec = await m.svc.recordStage(admin, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, admin, 'HL-3', `mf${seq}`), ...(seq === 5 ? { reading: 0.05, crew: 2 } : {}) });
      if (!rec.ok) throw new Error(JSON.stringify(rec));
    }
    await sendVideo(m.svc, admin, 'HL-3', 5);
    const witness = { accountId: 'witness-9' };
    await m.svc.setActingRole(witness, { role: 'qa' });
    if (!(await m.svc.witnessStage(witness, { issueKey: 'HL-3', seq: 5, decision: 'witnessed', crewSeen: 3 })).ok) throw new Error('witness');
    // Crew seen on site: an over-allowance claim on step 6 (not a hold point) is confirmed by someone who did not record it.
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-3' });
    if (!(await m.svc.recordStage(admin, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, admin, 'HL-3', 'mf6'), crew: 5, materialQty: 1 })).ok) throw new Error('step 6');
    if (!(await m.svc.confirmCrew(witness, { issueKey: 'HL-3', seq: 6, crewSeen: 5 })).ok) throw new Error('crew');
    const witnessRecords = await m.store.listRecords('HL-3');
    await m.svc.setActingRole(admin, { role: 'qa' });
    const demoSnags = await m.store.listSnags();
    // Crew muster: seeded days, then today's count with names and a photo, edited once the same day.
    if (!(await m.svc.recordMuster(admin, { woId: 'WO-113', headcount: 2, names: ['Sam', 'Lee'], dataUrl: jpeg('gate') })).ok) throw new Error('muster');
    if (!(await m.svc.recordMuster(admin, { woId: 'WO-113', headcount: 3, names: 'Sam, Lee, Ana' })).ok) throw new Error('muster edit');
    const musters = await m.store.listMusters('WO-113');
    // Names typed at the muster become the work order's roster (a phone is optional).
    if (!(await m.svc.recordMuster(admin, { woId: 'WO-113', headcount: 3, names: ['Sam', 'Lee', 'Ana'], add: [{ name: 'Sam', phone: '+1 555 0100' }] })).ok) throw new Error('roster');
    const rostered = (await m.store.listWorkOrders()).filter((w) => w.roster?.length);
    expect(rostered.length).toBe(1);
    // Running bill: the seeded RA-1, then RA-2 imported and certified with an override (the frozen sheet and page link).
    await m.svc.setActingRole(admin, { role: 'approver' });
    if (!(await m.svc.importRunningBill(admin, { woId: 'WO-113', billNo: 'RA-2', from: '2026-11-01', to: '2026-12-31', fileName: 'ra2.csv', lines: [{ description: 'Labour', quantity: 2, unit: 'person-day', rate: 320, amount: 640, issueKey: 'HL-3', seq: 2, day: '2026-11-30' }] })).ok) throw new Error('import');
    if (!(await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-1' })).ok) throw new Error('certify RA-1');
    if (!(await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-2', overrides: [{ no: 1, quantity: 2, reason: 'Seen at the gate' }] })).ok) throw new Error('certify');
    await m.svc.setActingRole(admin, { role: 'qa' });
    const bills = await m.store.listRunningBills('WO-113');
    await ps.createProperty(admin, { spec: { name: 'X', kind: 'building', floors: 1, unitsPerFloor: 2, rooms: ['Bath'] }, handoverDate: '2026-01-01' });
    await ps.saveOwners(admin, { owners: [{ unitId: 'A-01-101', email: 'o@x.test' }] });
    await ps.saveContractor(admin, { company: 'Acme', trades: ['architectural'], area: { kind: 'units', units: ['A-01-101'] }, emails: ['a@x.test'], phone: '555' });
    // Rates on the work order (labour per person-day, material per unit), then edit the contractor: they stay.
    const acmeWo = (await m.store.listWorkOrders())[0].woId;
    if (!(await m.svc.saveRates(admin, { woId: acmeWo, labourRate: 250.5, materialRates: [{ name: 'Paint', unit: 'gal', rate: 30 }], currency: 'USD', retentionPct: 5 })).ok) throw new Error('rates');
    // The customer's BOQ and labour tolerance on the work order (and the edit below keeps them).
    if (!(await m.svc.saveBoqItems(admin, { woId: acmeWo, items: [{ code: 'PT-01', description: 'Paint walls', unit: 'sq ft', contractQty: 900, rate: 1.2, norm: { qty: 300, unit: 'sq ft' } }], tolerance: 1.1 })).ok) throw new Error('boq');
    await ps.saveContractor(admin, { company: 'Acme', trades: ['architectural'], area: { kind: 'units', units: ['A-01-101'] }, emails: ['a@x.test'], phone: '555' }, 'Acme');
    // A pin on the unit type's plan image (pinOnPlan).
    const planPng = `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47) + 'plan')}`;
    if (!(await ps.savePlanImage(admin, { typeId: 'default', dataUrl: planPng })).ok) throw new Error('plan');
    const r = await m.svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'architectural', rawText: 'Scuffed door frame', pinX: 0.5, pinY: 0.5, onPlan: true });
    if (!r.ok) throw new Error(JSON.stringify(r));
    await m.svc.setNotice(admin, { issueKey: r.data.issueKey, date: '2026-12-01' });
    await m.svc.setActingRole(admin, { role: 'contractor', issueKey: r.data.issueKey });
    await m.svc.recordStage(admin, { issueKey: r.data.issueKey, seq: 1, photoKey: await photo(m.svc, admin, r.data.issueKey, 'q') });
    await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', portal: { projectKey: 'DCP', serviceDeskId: '1', requestTypeId: '1', ownerRequestTypeId: '2', url: 'u' } });
    m.jira.ownerRequests.set('DCP-5', { requestTypeId: '2', reporterAccountId: 'o', reporterEmail: 'o@x.test', summary: 'Bath leak', description: '' });
    expect((await m.svc.ingestOwnerReport('DCP-5')).ok).toBe(true);
    const missing = (name: string, objs: object[]) => [...new Set(objs.flatMap((o) => Object.keys(o)))].filter((k) => !entities[name].has(k));
    expect(missing('snag', [...demoSnags, ...(await m.store.listSnags())])).toEqual([]);
    expect((await m.store.getSnag(r.data.issueKey))?.pinOnPlan).toBe(true);
    expect(missing('unit', await m.store.listUnits())).toEqual([]);
    expect(missing('muster', musters)).toEqual([]);
    expect(missing('ra_bill', bills)).toEqual([]);
    // Each punch item's share of its work order's bills (the bill check reads these, not every chain).
    expect(m.store.billParts.size).toBeGreaterThan(5);
    expect(missing('bill_part', [...m.store.billParts.values()])).toEqual([]);
    expect(Object.keys(bills.find((b) => b.status === 'certified') ?? {})).toEqual(expect.arrayContaining(['key', 'woId', 'billNo', 'from', 'to', 'fileName', 'currency', 'lines', 'importedBy', 'importedAt', 'status', 'certifiedBy', 'certifiedAt', 'sheet', 'pageUrl', 'pageTitle']));
    expect(bills.some((b) => b.sample)).toBe(true);
    expect(Object.keys(musters.find((x) => x.edits) ?? {})).toEqual(expect.arrayContaining(['key', 'woId', 'day', 'headcount', 'names', 'photoKey', 'recordedBy', 'recordedAt', 'edits']));
    expect(musters.length).toBeGreaterThan(1);
    expect(missing('workorder', [...WORK_ORDERS, ...rostered, ...(await m.store.listWorkOrders())])).toEqual([]);
    expect(Object.keys((await m.store.listWorkOrders()).find((w) => w.woId === acmeWo) ?? {})).toEqual(expect.arrayContaining(['labourRate', 'materialRates', 'boq', 'boqTolerance', 'retentionPct']));
    // Quantities on steps: the contractor's (HL-10 step 6, seeded) and the witness's measure (step 7).
    expect([...new Set(claimRecords.flatMap((x) => Object.keys(x)))]).toEqual(expect.arrayContaining(['qty', 'qtyUnit', 'boqCode', 'measuredQty', 'measuredBy', 'measuredAt', 'areaTag']));
    expect(missing('stage_record', [...claimRecords, ...witnessRecords, ...(await m.store.listRecords(r.data.issueKey))])).toEqual([]);
    expect(witnessRecords.some((x) => x.witnessCrew === 3 && x.claimFlag === 'over')).toBe(true);
    expect(witnessRecords.some((x) => x.capturedAt)).toBe(true);
    expect(witnessRecords.some((x) => typeof x.headcountSample === 'boolean')).toBe(true);
    expect(witnessRecords.some((x) => x.capturedSource === 'app')).toBe(true);
    expect(witnessRecords.some((x) => x.headcountBy && x.headcountAt && x.doorCheck === 'ok' && x.receivedAt)).toBe(true);
    expect(Object.keys(claimRecords.find((x) => x.claimDecision === 'accepted') ?? {})).toEqual(expect.arrayContaining(['crew', 'materialQty', 'materialUnit', 'claimFlag', 'claimReason', 'claimReviewedBy', 'claimReviewedAt', 'claimNote']));
  });
});

// WhatsApp: the webtrigger is wired to its function, and a step recorded by WhatsApp writes only declared fields.
import { createHash } from 'node:crypto';
import { WhatsAppDesk } from '../src/service/whatsapp';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import { doorCode } from '../src/core/proof';
describe('WhatsApp webtrigger and fields', () => {
  it('hl-whatsapp runs whatsapp-hook (index.whatsappHook) with a dynamic response', () => {
    const doc = parse(readFileSync('manifest.yml', 'utf8'));
    const wt = doc.modules.webtrigger.find((w: { key: string }) => w.key === 'hl-whatsapp');
    expect(wt).toMatchObject({ function: 'whatsapp-hook', response: { type: 'dynamic' } });
    expect(wt.function.length).toBeLessThanOrEqual(23);
    expect(doc.modules.function.find((f: { key: string }) => f.key === 'whatsapp-hook').handler).toBe('index.whatsappHook');
    expect(readFileSync('src/index.ts', 'utf8')).toMatch(/export \{ whatsappHook \}/);
  });

  it('a WhatsApp step record and crew phones on the work order are declared', async () => {
    let t = Date.parse('2026-12-06T06:00:00.000Z');
    const store = new MemoryStore();
    const desk = new WhatsAppDesk({ store, jira: new FakeJira('HL'), confluence: new FakeConfluence(), now: () => new Date((t += 1000)).toISOString() });
    await desk.seedDemo({ accountId: 'akash' }, {});
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const sn = (await store.getSnag('HL-3'))!;
    const code = await doorCode((await store.getMeta<string>('doorSecret'))!, (await store.getSettings()).projectKey ?? '', sn.unitId);
    const r = await desk.whatsappRecordStep({ phone: '15555550100', issueKey: 'HL-3', seq: 3, photo: { base64: bytes.toString('base64'), mime: 'image/jpeg', sha256: createHash('sha256').update(bytes).digest('hex') }, sentAt: new Date(t).toISOString(), doorCode: code, waMessageId: 'wamid.M' });
    expect(r.ok).toBe(true);
    const recs = await store.listRecords('HL-3');
    expect(recs.some((x) => x.channel === 'whatsapp' && x.capturedSource === 'whatsapp')).toBe(true);
    const missing = (name: string, objs: object[]) => [...new Set(objs.flatMap((o) => Object.keys(o)))].filter((k) => !entities[name].has(k));
    expect(missing('stage_record', recs)).toEqual([]);
    const wos = await store.listWorkOrders();
    expect(wos.some((w) => w.crew?.length)).toBe(true);
    expect(missing('workorder', wos)).toEqual([]);
  });
});

// Lane G (G7): "Open these in Jira" on the Rules lens searches by the app's own aliases on handoverlens.legal.
describe('Rules lens JQL', () => {
  it('uses only search aliases the manifest declares on the legal property', () => {
    const doc = parse(readFileSync('manifest.yml', 'utf8'));
    const legal = doc.modules['jira:entityProperty'].find((e: { propertyKey: string }) => e.propertyKey === 'handoverlens.legal');
    const aliases = new Set(legal.values.map((v: { searchAlias: string }) => v.searchAlias));
    const jql = /export const LEGAL_JQL = '([^']+)'/.exec(readFileSync('static/building/src/RulesBlock.tsx', 'utf8'))![1];
    const used = [...jql.matchAll(/\bssf[A-Za-z]+/g)].map((m) => m[0]);
    expect(used.length).toBeGreaterThan(0);
    for (const a of used) expect(aliases.has(a)).toBe(true);
  });
});
