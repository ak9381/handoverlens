// "Set up DemoDev" and "Reset DemoDev": admin only, idempotent, and the only users of the Jira configuration port.
import { describe, expect, it } from 'vitest';
import { PropertySetup } from '../src/service/propertySetup';
import { makeService, photo } from './helpers';
import { musterKey } from '../src/core/muster';

const admin = { accountId: 'akash' };
const stranger = { accountId: 'mallory' };

describe('Set up DemoDev', () => {
  it('is refused for a non-admin, before touching Jira configuration', async () => {
    const { svc, jira, jiraAdmin } = makeService();
    jira.admins = new Set(['akash']);
    const r = await svc.setupDemoDev(stranger, {});
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
    expect((await svc.resetDemo(stranger)).ok).toBe(false);
    expect(jiraAdmin.calls).toEqual([]);
  });

  it('creates what is missing, attaches the validator through a gated scheme, seeds, and is safe to run twice', async () => {
    const { svc, jiraAdmin, store } = makeService();
    const first = await svc.setupDemoDev(admin, { projectKey: 'SKY', spaceKey: 'SKYD' });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    if (!first.ok) return;
    expect(first.data.steps.map((x) => [x.label, x.ok])).toEqual([['Jira project', true], ['Confluence space', true], ['Validator on Done', true], ['Contractor portal', true], ['Billing group', true], ['Demo data', true], ['Property book', true], ['Phone app units', true]]);
    expect(jiraAdmin.calls).toContain('createProject SKY');
    // Money status (Rovo, and Teamwork Graph when on) is for this Jira group (owner, 15 Dec).
    expect(jiraAdmin.calls).toContain('ensureGroup smartsnagfix-billing');
    expect(jiraAdmin.calls.some((c) => c.startsWith('switchScheme'))).toBe(true);
    expect((await store.getSettings()).projectKey).toBe('SKY');
    // Setup says where things live on the site, never that something is kept in a browser.
    expect(first.data.steps[0].detail).toBe('Punch items are issues in the new Jira project SKY (DemoDev Skyline punch list)');
    expect(first.data.steps[1].detail).toBe('Procedures and handover records are pages in the Confluence space SKYD, which was already here');
    const again = await svc.setupDemoDev(admin, { projectKey: 'SKY', spaceKey: 'SKYD' });
    expect(again.ok && again.data.steps.find((x) => x.label === 'Validator on Done')?.detail).toBe('already attached');
    expect(again.ok && again.data.steps.find((x) => x.label === 'Demo data')?.detail).toBe('already loaded');
    expect(again.ok && again.data.steps[0].detail).toBe('Punch items are issues in the Jira project SKY, which was already here');
  });

  it('says how to attach the validator by hand when Jira does not list it, and still loads the data', async () => {
    const { svc, jiraAdmin } = makeService();
    jiraAdmin.installed = false;
    const r = await svc.setupDemoDev(admin, {});
    const v = r.ok ? r.data.steps.find((x) => x.label === 'Validator on Done') : undefined;
    expect(v?.ok).toBe(false);
    expect(v?.detail).toContain('Fix chain complete and signed');
    expect(r.ok && r.data.steps.find((x) => x.label === 'Demo data')?.ok).toBe(true);
  });

  it('no other action touches the Jira configuration port', async () => {
    const { svc, jiraAdmin } = makeService();
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'contractor' });
    await svc.recordStage(admin, { issueKey: 'HL-3', seq: 3, photoKey: await photo(svc, admin, 'HL-3', 'x3') });
    await svc.getSnagChain(admin, { issueKey: 'HL-3' });
    await svc.getDashboard(admin);
    await svc.saveSetup(admin, { issueTypeName: 'Task' });
    await svc.resetDemo(admin);
    expect(jiraAdmin.calls).toEqual([]);
  });
});

describe('Reset DemoDev', () => {
  it('puts the seeded items back to their starting state, including demo overrides and Jira status', async () => {
    const { svc, store, jira } = makeService();
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'contractor' });
    for (const seq of [3, 4]) expect((await svc.recordStage(admin, { issueKey: 'HL-3', seq, photoKey: await photo(svc, admin, 'HL-3', `r${seq}`) })).ok).toBe(true);
    expect((await store.listRecords('HL-3')).length).toBe(4);
    const r = await svc.resetDemo(admin);
    expect(r.ok && r.data).toMatchObject({ reset: 27, wowIssueKey: 'HL-3' });
    expect((await store.listRecords('HL-3')).length).toBe(2);
    const chain = await svc.getSnagChain(admin, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.gate.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");
    expect(jira.issues.get('HL-3')?.status).toBe('In Progress');
  });

  it('relabels items seeded before the rename: handoverlens goes, smartsnagfix stays once, other labels are kept', async () => {
    const { svc, jira } = makeService();
    await svc.seedDemo(admin, {});
    jira.issues.get('HL-3')!.labels = ['handoverlens', 'kept'];
    jira.issues.get('HL-4')!.labels = ['smartsnagfix'];
    await svc.resetDemo(admin);
    expect(jira.issues.get('HL-3')?.labels).toEqual(['kept', 'smartsnagfix']);
    expect(jira.issues.get('HL-4')?.labels).toEqual(['smartsnagfix']);
  });
});

describe('contractor portal from setup', () => {
  it('says plainly when the site has no JSM', async () => {
    const { svc, jiraAdmin } = makeService();
    jiraAdmin.hasJsm = false;
    const r = await svc.setupDemoDev(admin, {});
    expect(r.ok && r.data.steps.find((x) => x.label === 'Contractor portal')?.detail).toContain('contractors need a licensed Jira seat');
  });
});

describe('demo in batches (Forge stops calls at 25 s)', () => {
  it('seeding with deferred chains, then resetting 5 at a time, gives the same demo as a one-shot seed', async () => {
    const a = makeService();
    await a.svc.seedDemo(admin);
    const b = makeService();
    const s = await b.svc.seedDemo(admin, { deferChains: true });
    expect(s.ok && s.data.chainsPending).toBe(true);
    let from: number | undefined = 0;
    let calls = 0;
    while (from !== undefined) {
      const r = await b.svc.resetDemo(admin, { from, count: 5 });
      if (!r.ok) throw new Error(JSON.stringify(r));
      from = r.data.next;
      calls++;
    }
    // The first batch also puts the pages back (2 items), then 5 a call, then the bills and the book on their own,
    // then the page refresh on its own, then the procedure keeper on its own.
    expect(calls).toBe(9);
    const states = async (m: typeof a) => (await m.store.listSnags()).map((x) => [x.issueKey, x.state]).sort();
    expect(await states(b)).toEqual(await states(a));
    const g = await b.svc.getSnagChain(admin, { issueKey: 'HL-3' });
    expect(g.ok && g.data.gate.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");
  });
});

describe('a demo build that stopped part way', () => {
  /** Issues created and seed keys saved, but the batched chain build never ran (the page was closed). */
  async function interrupted() {
    const m = makeService();
    const s = await m.svc.seedDemo(admin, { deferChains: true });
    expect(s.ok && s.data.chainsPending).toBe(true);
    return m;
  }

  it('Done is refused on a demo item that has no chain yet', async () => {
    const m = await interrupted();
    const keys = (await m.store.getSettings()).seedKeys!;
    expect(await m.store.getSnag(keys[0])).toBeUndefined();
    expect(await m.svc.validateClose(keys[0])).toEqual({ result: false, errorMessage: 'SmartSnagFix is still building this demo item. Open Apps, SmartSnagFix and press Try the demo to finish loading it.' });
    // Issues SmartSnagFix never seeded still pass.
    expect((await m.svc.validateClose('OTHER-1')).result).toBe(true);
  });

  it('loading the demo again finishes the build instead of saying it is already loaded', async () => {
    const m = await interrupted();
    const again = await m.svc.seedDemo(admin, { deferChains: true });
    expect(again.ok && again.data).toMatchObject({ alreadySeeded: false, chainsPending: true });
    const setup = await m.svc.setupDemoDev(admin, { deferChains: true });
    expect(setup.ok && setup.data.chainsPending).toBe(true);
    // Without batches, the seed finishes the chains itself.
    const direct = await m.svc.seedDemo(admin, {});
    expect(direct.ok && direct.data.alreadySeeded).toBe(false);
    const keys = (await m.store.getSettings()).seedKeys!;
    for (const k of keys) expect(await m.store.getSnag(k)).toBeDefined();
    expect((await m.svc.seedDemo(admin, { deferChains: true })).ok && (await m.svc.seedDemo(admin, {}))).toMatchObject({ ok: true, data: { alreadySeeded: true } });
  });
});

describe('reset brings back the demo work orders', () => {
  it('restores the fictional demo rates on a site seeded before rates existed', async () => {
    const m = makeService();
    await m.svc.seedDemo(admin);
    const wos = await m.store.listWorkOrders();
    await m.store.putWorkOrders(wos.map((w) => ({ ...w, labourRate: undefined, materialRates: undefined })));
    expect((await m.store.listWorkOrders()).some((w) => w.labourRate)).toBe(false);
    await m.svc.resetDemo(admin, { from: 0, count: 5 });
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')?.labourRate).toBeGreaterThan(0);
  });
});

describe('a site loaded with the older 20-item seed', () => {
  /** The demo as an older seed left it: 20 Jira issues and chains, no trace of the 7 items added since. */
  async function oldSite() {
    const m = makeService();
    await m.svc.seedDemo(admin);
    const s = await m.store.getSettings();
    // An older seed never had the 7 items: no records, no Jira issues, and nothing points at them.
    for (const k of s.seedKeys!.slice(20)) {
      await m.store.removeSnag(k);
      m.jira.issues.delete(k);
    }
    for (const k of s.seedKeys!.slice(0, 20)) {
      const sn = (await m.store.getSnag(k))!;
      if (sn.cameBackAs && !s.seedKeys!.slice(0, 20).includes(sn.cameBackAs)) await m.store.putSnag({ ...sn, cameBackAs: undefined });
    }
    const steps = (await m.store.getMeta<Record<string, unknown>>('comebackSteps'))!;
    for (const k of s.seedKeys!.slice(20)) delete steps[k];
    await m.store.putMeta('comebackSteps', steps);
    await m.store.putSettings({ ...s, seedKeys: s.seedKeys!.slice(0, 20) });
    const old = s.seedKeys!.slice(0, 20);
    return { ...m, old, oldChains: JSON.stringify(await Promise.all(old.map((k) => m.store.getSnag(k)))) };
  }
  async function addInBatches(m: Awaited<ReturnType<typeof oldSite>>, from: number) {
    let next: number | undefined = from;
    while (next !== undefined) {
      const r = await m.svc.resetDemo(admin, { from: next, count: 5, add: true });
      if (!r.ok) throw new Error(JSON.stringify(r));
      next = r.data.next;
    }
  }

  it('Run setup again adds exactly the 7 new items, in batches, and leaves the 20 alone', async () => {
    const m = await oldSite();
    const r = await m.svc.setupDemoDev(admin, { deferChains: true });
    expect(r.ok && r.data.steps.find((x) => x.label === 'Demo data')?.detail).toBe('added 7 new demo items');
    expect(r.ok && r.data).toMatchObject({ chainsPending: true, addFrom: 20 });
    await addInBatches(m, 20);
    const keys = (await m.store.getSettings()).seedKeys!;
    expect(keys.length).toBe(27);
    expect(keys.slice(0, 20)).toEqual(m.old);
    expect(m.jira.issues.size).toBe(27);
    expect((await m.store.getSnag(keys[20]))?.state).toBe('closed');
    expect((await m.store.getSnag(keys[22]))?.comebackOf).toBe(keys[20]);
    expect(m.jira.issues.get(keys[20])?.status).toBe('Done');
    expect(Object.keys((await m.store.getMeta<Record<string, unknown>>('comebackSteps'))!).sort()).toEqual([keys[18], ...keys.slice(22, 26)].sort());
    expect(JSON.stringify(await Promise.all(m.old.map((k) => m.store.getSnag(k))))).toBe(m.oldChains);
  });

  it('running it twice adds nothing, and one call without batches does the same', async () => {
    const m = await oldSite();
    const direct = await m.svc.seedDemo(admin, {});
    expect(direct.ok && direct.data).toMatchObject({ alreadySeeded: false, added: 7 });
    expect(m.jira.issues.size).toBe(27);
    const again = await m.svc.setupDemoDev(admin, { deferChains: true });
    expect(again.ok && again.data.steps.find((x) => x.label === 'Demo data')?.detail).toBe('already loaded');
    // A stray add batch never rewrites an item that is already built.
    const keys = (await m.store.getSettings()).seedKeys!;
    const before = JSON.stringify(await Promise.all(keys.map((k) => m.store.getSnag(k))));
    await addInBatches(m, 0);
    expect(JSON.stringify(await Promise.all(keys.map((k) => m.store.getSnag(k))))).toBe(before);
    expect(m.jira.issues.size).toBe(27);
  });

  it('Reset the demo works with 27 afterwards', async () => {
    const m = await oldSite();
    expect((await m.svc.resetDemo(admin)).ok).toBe(false);
    await m.svc.setupDemoDev(admin, { deferChains: true });
    await addInBatches(m, 20);
    const r = await m.svc.resetDemo(admin);
    expect(r.ok && r.data.total).toBe(27);
  });

  it('a property the user set up is never touched', async () => {
    const m = await oldSite();
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    expect((await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } })).ok).toBe(true);
    const before = JSON.stringify(await m.store.getSettings());
    const r = await m.svc.seedDemo(admin, { deferChains: true });
    expect(!r.ok && r.error.code).toBe('CONFLICT');
    expect(m.jira.issues.size).toBe(20);
    expect(JSON.stringify(await m.store.getSettings())).toBe(before);
  });

  it('adding the missing items never overwrites a headcount a person entered; it fills only days with no count', async () => {
    // Which days the 7 new items worked, and the count the seed gives each, from a site that adds them untouched.
    const ref = await oldSite();
    await ref.svc.seedDemo(admin, {});
    const keys = (await ref.store.getSettings()).seedKeys!;
    const dayKeys = new Set<string>();
    const dayOf = (ref.svc as unknown as { billing: { dayOf(s: unknown): (iso: string) => string } }).billing.dayOf(await ref.store.getSettings());
    for (const k of keys.slice(20)) {
      const sn = (await ref.store.getSnag(k))!;
      for (const r of await ref.store.listRecords(k)) if (r.crew !== undefined) dayKeys.add(musterKey(sn.woId, dayOf(r.recordedAt)));
    }
    const days = [...dayKeys];
    expect(days.length).toBeGreaterThan(1);

    const m = await oldSite();
    for (const d of days) await m.store.deleteMuster(d);
    const hand = { ...(await ref.store.getMuster(days[0]))!, headcount: 99, recordedBy: 'site-manager', recordedAt: '2026-12-01T08:00:00.000Z' };
    await m.store.putMuster(hand);
    await m.svc.seedDemo(admin, {});
    expect(await m.store.getMuster(days[0])).toEqual(hand);
    for (const d of days.slice(1)) expect((await m.store.getMuster(d))?.headcount).toBe((await ref.store.getMuster(d))!.headcount);
  });
});

describe('a demo put away while it had the older 20-item seed', () => {
  async function parkedOld() {
    const m = makeService();
    await m.svc.seedDemo(admin);
    const s = await m.store.getSettings();
    for (const k of s.seedKeys!.slice(20)) {
      await m.store.removeSnag(k);
      m.jira.issues.delete(k);
    }
    await m.store.putSettings({ ...s, seedKeys: s.seedKeys!.slice(0, 20) });
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    expect((await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } })).ok).toBe(true);
    expect((await m.store.getSettings()).parkedDemo?.seedKeys).toHaveLength(20);
    return { ...m, ps, old: s.seedKeys!.slice(0, 20) };
  }

  it('Bring the demo back restores it on the same 20 issues and adds the 7 missing ones, in batches', async () => {
    const m = await parkedOld();
    expect((await m.ps.clearProperty(admin, { confirmName: 'Maple Court' })).ok).toBe(true);
    const r = await m.svc.setupDemoDev(admin, { deferChains: true });
    expect(r.ok && r.data.steps.find((x) => x.label === 'Demo data')?.ok).toBe(true);
    expect(r.ok && r.data.chainsPending).toBe(true);
    let next: number | undefined = r.ok ? (r.data.addFrom ?? 0) : 0;
    while (next !== undefined) {
      const b = await m.svc.resetDemo(admin, { from: next, count: 5 });
      if (!b.ok) throw new Error(JSON.stringify(b));
      next = b.data.next;
    }
    const s = await m.store.getSettings();
    expect(s.seedKeys).toHaveLength(27);
    expect(s.seedKeys!.slice(0, 20)).toEqual(m.old);
    expect(s.parkedDemo).toBeUndefined();
    expect(m.jira.issues.size).toBe(27);
    for (const k of s.seedKeys!) expect(await m.store.getSnag(k)).toBeTruthy();
    expect((await m.store.getSnag(s.seedKeys![22]))?.comebackOf).toBe(s.seedKeys![20]);
    expect((await m.svc.resetDemo(admin)).ok).toBe(true);
  });

  it('in one call too: the same issues back and the missing ones added, never refused', async () => {
    const m = await parkedOld();
    await m.ps.clearProperty(admin, { confirmName: 'Maple Court' });
    const back = await m.svc.seedDemo(admin, {});
    expect(back.ok && back.data).toMatchObject({ snags: 27, added: 7 });
    const s = await m.store.getSettings();
    expect(s.seedKeys!.slice(0, 20)).toEqual(m.old);
    expect(m.jira.issues.size).toBe(27);
    expect((await m.store.getSnag(s.seedKeys![2]))?.unitId).toBe('A-12-1204');
  });
});
