// The Agents lens's hop log (src/core/hops.ts, design-research/agents-page/v2/DATA.md): bounded per item and per site,
// with TTLs, written beside the work it describes, and read once per screen. A value not measured is never written.
import { describe, expect, it } from 'vitest';
import { appendHops, chainOf, clipHop, HOPS_INDEX, HOPS_MAX, HOPS_TTL_DAYS, hopsKey, INDEX_MAX, INDEX_TTL_DAYS, modelWords, MONEY_ACTIONS, tookWords, type Hop, type HopUnit } from '../src/core/hops';
import { actionInput, activityEntry } from '../src/core/activity';
import { MemoryStore } from '../src/service/memory';
import { agentNotes } from '../src/service/graphSync';
import type { CriticalCall, InspectCall, PhotoLooker } from '../src/service/ports';
import { makeService, photo, sendVideo } from './helpers';

const me = { accountId: 'akash' };
const eng = { accountId: 'site-engineer-2' };
const head = { unitId: 'A-07-0701', state: 'held' as const, who: { name: 'Paula Nash', role: 'site engineer' } };
const hop = (i: number): Hop => ({ agent: i % 2 ? 'iris' : 'penn', at: new Date(Date.UTC(2026, 11, 18, 9, i)).toISOString() });

describe('the hop log, pure', () => {
  it('keeps the last 12 hops of an item for 30 days, and the last 24 units for 2 days', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < 15; i++) await appendHops(store, 'HL-2', [hop(i)], head);
    const log = (await store.getMeta<Hop[]>(hopsKey('HL-2')))!;
    expect(log).toHaveLength(HOPS_MAX);
    expect(log.at(-1)!.at).toBe(hop(14).at);
    expect(store.metaTtl.get(hopsKey('HL-2'))).toBe(HOPS_TTL_DAYS);
    for (let i = 0; i < 30; i++) await appendHops(store, `HL-${100 + i}`, [hop(i)], { ...head, unitId: `A-01-01${i}` });
    const index = (await store.getMeta<HopUnit[]>(HOPS_INDEX))!;
    expect(index).toHaveLength(INDEX_MAX);
    expect(index[0].issueKey).toBe('HL-129');
    expect(store.metaTtl.get(HOPS_INDEX)).toBe(INDEX_TTL_DAYS);
    expect(index.filter((r) => r.issueKey === 'HL-129')).toHaveLength(1);
  });
  it('a unit appears once in the index, on top after its newest hop, its chain in first-worked order', async () => {
    const store = new MemoryStore();
    await appendHops(store, 'HL-3', [{ agent: 'janus', at: '2026-12-18T08:15:00.000Z' }], { ...head, unitId: 'A-12-1204', state: 'open' });
    await appendHops(store, 'HL-2', [{ agent: 'person', at: '2026-12-18T09:42:00.000Z', by: 'Ray Kim, crew' }, { agent: 'iris', at: '2026-12-18T09:43:00.000Z' }], head);
    await appendHops(store, 'HL-3', [{ agent: 'penn', at: '2026-12-18T09:50:00.000Z' }], { unitId: 'A-12-1204', state: 'open' });
    const index = (await store.getMeta<HopUnit[]>(HOPS_INDEX))!;
    expect(index.map((r) => r.issueKey)).toEqual(['HL-3', 'HL-2']);
    expect(index[0]).toMatchObject({ chain: ['janus', 'penn'], who: head.who, at: '2026-12-18T09:50:00.000Z' });
    expect(index[1].chain).toEqual(['iris']);
    expect(chainOf([{ agent: 'carter', at: '' }, { agent: 'iris', at: '' }, { agent: 'carter', at: '' }])).toEqual(['carter', 'iris']);
  });
  it('clips every string, keeps at most 3 reasons and 6 frames, and drops a time that was not measured', () => {
    const long = 'word '.repeat(200);
    const h = clipHop({ agent: 'iris', at: 'x', ms: Number.NaN, in: { said: long, frames: Array.from({ length: 9 }, (_, i) => `HL-2/${i}`) }, out: { text: long, reasons: [1, 2, 3, 4].map((frame) => ({ frame, text: long })) } });
    expect(h.ms).toBeUndefined();
    expect('ms' in h).toBe(false);
    expect(h.in!.said!.length).toBeLessThanOrEqual(200);
    expect(h.in!.frames).toHaveLength(6);
    expect(h.out!.reasons).toHaveLength(3);
    expect(h.out!.text!.length).toBeLessThanOrEqual(160);
    expect(JSON.stringify(clipHop({ agent: 'iris', at: '2026-12-18T09:43:00.000Z', ms: 1800, model: '@cf/google/gemma-4-26b-a4b-it', in: { frames: Array.from({ length: 6 }, (_, i) => `HL-2/abcdef0123456789-${i}`), said: long, step: 'Step 5', limit: 'at most 1.5 psi drop in 15 min' }, out: { mark: 'green', reasons: [1, 2, 3].map((frame) => ({ frame, text: long })) } })).length).toBeLessThan(1400);
  });
  it('names the model plainly and the time to one decimal', () => {
    expect(modelWords('@cf/google/gemma-4-26b-a4b-it')).toBe('Gemma 4 26B, Workers AI');
    expect(modelWords('@cf/mistralai/mistral-small-3.1-24b-instruct')).toBe('Mistral Small 3.1 24B, Workers AI');
    expect(modelWords(undefined)).toBeUndefined();
    expect(tookWords(1834)).toBe('1.8 s');
    expect(tookWords(40)).toBe('under 0.1 s');
  });
  it("Penn's input is the action's own parameters, never the Rovo context", () => {
    expect(actionInput({ issueKey: 'HL-3', context: { jira: { issueKey: 'HL-3' } }, empty: '' })).toBe('issueKey: HL-3');
    expect(activityEntry('explain-block', 'HL-3', 'a', { ok: true, data: { allowed: false, missing: [1] } }, 'x', 12, 'issueKey: HL-3').input).toBe('issueKey: HL-3');
  });
});

class Looker implements PhotoLooker {
  ms?: number = 1834;
  async look() { return { error: 'not used' }; }
  async inspect(_i: InspectCall) { return { mark: 'green' as const, reasons: [{ frame: 1, text: 'Gauge reads 100 psi at the start.' }], model: '@cf/google/gemma-4-26b-a4b-it', ...(this.ms !== undefined ? { ms: this.ms } : {}) }; }
  async critical(_i: CriticalCall) { return { critical: [], model: 'x' }; }
}
async function toStep5(looker = new Looker()) {
  const m = makeService({ looker });
  await m.svc.seedDemo(me, {});
  await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
  for (const seq of [3, 4]) expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `h${seq}`) })).ok).toBe(true);
  expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'h5'), reading: 0.05 })).ok).toBe(true);
  return m;
}

describe('the hop writes on the service', () => {
  it('a video from the panel: the crew, Iris with her logged model, time and reasons, then Portia; the unit waits on the site engineer', async () => {
    const m = await toStep5();
    await m.store.deleteMeta(hopsKey('HL-3'));
    const v = await sendVideo(m.svc, me, 'HL-3', 5);
    expect(v.inspection.report?.ms).toBe(1834);
    const log = (await m.store.getMeta<Hop[]>(hopsKey('HL-3')))!;
    expect(log.map((h) => h.agent)).toEqual(['person', 'iris', 'portia']);
    expect(log[0]).toMatchObject({ by: 'Ray Kim, crew', started: { kind: 'tap' } });
    expect(log[1]).toMatchObject({ started: { kind: 'tap' }, ranOn: 'worker', model: '@cf/google/gemma-4-26b-a4b-it', ms: 1834, in: { frames: v.inspection.frames, step: 'Step 5', limit: 'at most 1.5 psi drop in 15 min' }, out: { mark: 'green', reasons: [{ frame: 1 }] } });
    expect(log[2]).toMatchObject({ agent: 'portia', ranOn: 'forge', in: { step: 'Step 5' } });
    expect(typeof log[2].ms).toBe('number');
    const index = (await m.store.getMeta<HopUnit[]>(HOPS_INDEX))!;
    expect(index[0]).toMatchObject({ issueKey: 'HL-3', unitId: 'A-12-1204', step: 5, who: { name: 'Paula Nash', role: 'site engineer' } });
    expect(m.store.metaTtl.get(hopsKey('HL-3'))).toBe(30);
  });
  it('a Worker that sent no time leaves Took out: no sample number stands in', async () => {
    const looker = new Looker();
    looker.ms = undefined;
    const m = await toStep5(looker);
    const v = await sendVideo(m.svc, me, 'HL-3', 5);
    expect('ms' in v.inspection.report!).toBe(false);
    const iris = (await m.store.getMeta<Hop[]>(hopsKey('HL-3')))!.find((h) => h.agent === 'iris')!;
    expect('ms' in iris).toBe(false);
  });
  it("Jira's Done transition refused: one Janus hop, run by the validator, with the steps he read; a pass writes none", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.store.deleteMeta(hopsKey('HL-3'));
    const r = await m.svc.validateClose('HL-3');
    expect(r.result).toBe(false);
    const log = (await m.store.getMeta<Hop[]>(hopsKey('HL-3')))!;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ agent: 'janus', started: { kind: 'transition' }, ranOn: 'validator', out: { mark: 'refused' } });
    expect(log[0].in!.steps!.length).toBe(8);
    expect(log[0].out!.text).toMatch(/^\d of 8 steps unproven$/);
    expect(log[0].model).toBeUndefined();
    const closed = (await m.store.listSnags()).find((s) => s.state === 'closed')!;
    expect((await m.svc.validateClose(closed.issueKey)).result).toBe(true);
    expect(await m.store.getMeta(hopsKey(closed.issueKey))).toBeUndefined();
  });
  it("Penn's answer ends on the tower: a link opens the item's unit with its panel", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/jira/apps/a/e?${q}`;
    const r = await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    const unitId = (await m.store.getSnag('HL-3'))!.unitId;
    expect(r.ok && r.data.explanationText.split('\n')).toContain(`[See HL-3 on the tower](https://site/jira/apps/a/e?flat=${unitId}&snag=HL-3)`);
    // Tally reads the same link from the gate snapshot (remote-agent prints it last).
    await m.svc.publishGate('HL-3');
    const props = (m.jira as unknown as { properties: Map<string, { towerUrl?: string }> }).properties;
    expect(props.get('HL-3/handoverlens.gate')?.towerUrl).toBe(`https://site/jira/apps/a/e?flat=${unitId}&snag=HL-3`);
  });
  it('open-screen gives a link to a unit, an item, a lens or a drawer, and refuses what it cannot find', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    const unitId = (await m.store.getSnag('HL-3'))!.unitId;
    const flat = (await m.store.getUnit(unitId))!.flat;
    expect(await m.svc.openScreen(me, { screen: 'unit', unit: `Unit ${flat}` })).toEqual({ ok: true, data: { screen: 'unit', link: `[Show Unit ${flat} on the tower](https://site/p?flat=${unitId})` } });
    expect(await m.svc.openScreen(me, { screen: 'replay', issueKey: 'hl-3' })).toMatchObject({ ok: true, data: { link: `[Watch the repair of HL-3](https://site/p?flat=${unitId}&snag=HL-3&replay=1)` } });
    expect(await m.svc.openScreen(me, { screen: 'money-lines' })).toMatchObject({ ok: true, data: { link: '[Show the pay app lines](https://site/p?tab=bills&lines=1)' } });
    expect(await m.svc.openScreen(me, { screen: 'rework' })).toMatchObject({ ok: true, data: { link: '[Show the rework on the tower](https://site/p?tab=vp)' } });
    expect(await m.svc.openScreen(me, { screen: 'contractors' })).toMatchObject({ ok: true, data: { link: '[Show the contractors on the tower](https://site/p?tab=contractors)' } });
    expect(await m.svc.openScreen(me, { screen: 'unit', unit: '9999' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await m.svc.openScreen(me, { screen: 'item' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await m.svc.openScreen(me, { screen: 'approve' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
  it('open-screen picks a contractor and a step, opens the procedure changes, and the owner page of an owner report', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    const unitId = (await m.store.getSnag('HL-3'))!.unitId;
    const name = (await m.store.listWorkOrders())[0].contractorName;
    const pick = new URLSearchParams({ tab: 'contractors', pick: name }).toString();
    expect(await m.svc.openScreen(me, { screen: 'contractors', contractor: name.toUpperCase() })).toMatchObject({ ok: true, data: { link: `[Show ${name} on the tower](https://site/p?${pick})` } });
    expect(await m.svc.openScreen(me, { screen: 'contractors', contractor: 'Nobody Ltd' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await m.svc.openScreen(me, { screen: 'item', issueKey: 'HL-3', step: '4' })).toMatchObject({ ok: true, data: { link: `[See step 4 of HL-3 on the tower](https://site/p?flat=${unitId}&snag=HL-3&step=4)` } });
    expect(await m.svc.openScreen(me, { screen: 'item', issueKey: 'HL-3', step: 99 })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await m.svc.openScreen(me, { screen: 'procedure-changes', agent: 'vera' })).toMatchObject({ ok: true, data: { link: '[Open the procedure changes](https://site/p?tab=site)' } });
    // Round 3, K5: Vera names the procedure (or one of its comebacks): the link opens that change's card.
    expect(await m.svc.openScreen(me, { screen: 'procedure-changes', issueKey: 'MS-WP-03', agent: 'vera' })).toMatchObject({ ok: true, data: { link: '[Open the change to MS-WP-03](https://site/p?tab=site&change=MS-WP-03)' } });
    const proc = (await m.store.getSnag('HL-3'))!.procedureId;
    expect(await m.svc.openScreen(me, { screen: 'procedure-changes', issueKey: 'HL-3' })).toMatchObject({ ok: true, data: { link: `[Open the change to ${proc}](https://site/p?tab=site&change=${proc})` } });
    expect(await m.svc.openScreen(me, { screen: 'procedure-changes', issueKey: 'MS-NOPE-99' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    // An owner report made in the owner app has no portal request: the Owners lens on its unit (lane I, B2).
    expect(await m.svc.openScreen(me, { screen: 'owner-next', issueKey: 'HL-3' })).toMatchObject({ ok: true, data: { link: `[Open what happens next for the owner of HL-3](https://site/p?tab=owners&flat=${unitId})` } });
    await m.store.putSnag({ ...(await m.store.getSnag('HL-3'))!, ownerRequestKey: 'HLS-7' });
    await m.store.putSettings({ ...(await m.store.getSettings()), portal: { projectKey: 'HLS', serviceDeskId: '14', requestTypeId: '320', url: 'https://site/servicedesk/customer/portal/14' } });
    expect(await m.svc.openScreen(me, { screen: 'owner-next', issueKey: 'HL-3' })).toMatchObject({ ok: true, data: { link: '[Open what happens next for the owner of HL-3](https://site/servicedesk/customer/portal/14/HLS-7)' } });
  });
  it('a Rovo action that names an item adds one Penn hop with its input and answer', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.store.deleteMeta(hopsKey('HL-3'));
    const r = await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    await m.svc.notePenn(activityEntry('explain-block', 'HL-3', me.accountId, r, '2026-12-18T09:47:00.000Z', 420, 'issueKey: HL-3'), 'penn');
    const log = (await m.store.getMeta<Hop[]>(hopsKey('HL-3')))!;
    expect(log).toEqual([expect.objectContaining({ agent: 'penn', ms: 420, in: { params: 'issueKey: HL-3' } })]);
    expect(log[0].out!.text).toMatch(/^explain-block: Can't close yet/);
    expect(log[0].model).toBeUndefined();
  });
  it('a money answer is never an item hop, so it never reaches the workspace through Teamwork Graph', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.store.deleteMeta(hopsKey('HL-3'));
    for (const action of MONEY_ACTIONS) await m.svc.notePenn(activityEntry(action, 'HL-3', me.accountId, { ok: true, data: { summary: 'Pay app 1: $12,400 certified, $1,240 retainage' } }, '2026-12-18T09:47:00.000Z', 420, 'bill: 1'));
    expect(await m.store.getMeta(hopsKey('HL-3'))).toBeUndefined();
    await m.svc.notePenn(activityEntry('get-snag', 'HL-3', me.accountId, { ok: true, data: {} }, '2026-12-18T09:48:00.000Z', 420, 'issueKey: HL-3'));
    expect(await m.store.getMeta(hopsKey('HL-3'))).toHaveLength(1);
    // A money hop saved before this rule is left out of the graph's agent notes.
    expect(agentNotes([{ agent: 'penn', at: 'x', out: { text: 'bill-statement: $12,400 certified' } }, { agent: 'janus', at: 'y', out: { text: "explain-block: Can't close yet" } }]).map((n) => n.by)).toEqual(['Janus']);
  });
  it('Reset leaves sample hops on two demo items with no time taken, and the lens and card read them for the site team only', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.seedActivity(me, (await m.store.getSettings()).seedKeys ?? []);
    const lens = await m.svc.getAgentsLens(me);
    expect(lens.ok && lens.data.units.map((u) => u.issueKey).sort()).toEqual(['HL-10', 'HL-3']);
    expect(lens.ok && lens.data.units.every((u) => u.sample)).toBe(true);
    for (const k of ['HL-3', 'HL-10']) for (const h of (await m.store.getMeta<Hop[]>(hopsKey(k)))!) expect(h).toMatchObject({ sample: true }), expect('ms' in h).toBe(false);
    const card = await m.svc.getAgentCard(me, { issueKey: 'HL-3' });
    expect(card.ok && card.data).toMatchObject({ sentence: 'Jira will not close HL-3.', action: { resolver: 'open' } });
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await m.svc.getAgentsLens(me)).ok).toBe(false);
    expect((await m.svc.getAgentCard(me, { issueKey: 'HL-3' })).ok).toBe(false);
  });
  it('the job card of a video check: the frames, his words, the hops and Approve; the decider fills once he approves', async () => {
    const m = await toStep5();
    await sendVideo(m.svc, me, 'HL-3', 5);
    await m.svc.setActingRole(eng, { role: 'qa' });
    const c = await m.svc.getAgentCard(eng, { issueKey: 'HL-3' });
    expect(c.ok && c.data).toMatchObject({ sentence: 'Check the step 5 video in Unit 1204.', action: { label: 'Approve step 5', resolver: 'witnessStage' }, step: { seq: 5 }, transcript: 'I did this step as the procedure says.' });
    expect(c.ok && c.data.frames).toHaveLength(6);
    expect((await m.svc.witnessStage(eng, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' })).ok).toBe(true);
    const after = await m.svc.getAgentCard(eng, { issueKey: 'HL-3' });
    expect(after.ok && after.data.decider).toMatchObject({ decided: 'approved', role: 'site engineer' });
  });
});
