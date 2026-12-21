// Try the demo on a brand new site, with a slow Jira and Confluence: the page loads it in parts, no call comes near
// Forge's 25 s limit, the screen says what it is doing, and a load that stopped part way finishes on the next press.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { bringBack, DONE_CHECK, loadDemo, resetInBatches } from '../static/building/src/demoLoad';
import { PropertySetup } from '../src/service/propertySetup';
import { SEED_ACTORS, SEED_NAMES, SEED_SNAGS, WORK_ORDERS } from '../src/seed/demodev';
import { DEMO_HOA_TITLE, DEMO_SUBCONTRACT_TITLE } from '../src/seed/legalPages';
import { LEGAL_LABEL_TAG } from '../src/core/legalPage';
import { openHolds } from '../src/core/legal';

const admin = { accountId: 'akash' };

// Seconds a call takes on a brand new Codegeist site (guessed high from the 14 Dec walk: Reset took about 12 s a batch).
const SLOW: Record<string, number> = { createProject: 8, createSpace: 6, ensureGatedScheme: 6, switchScheme: 2, ensurePortal: 10, createPage: 1.5 };
const CALL_S = 1; // any other Jira or Confluence call
const STORE_S = 0.03; // one Forge storage read or write
const MS_PER_S = 40; // the test runs 25 times faster than the site; slow enough that the service's own CPU time barely counts
const BUDGET_S = 20; // inside Forge's 25 s with room, on a cost model that adds parallel storage calls up one after another

/** A site where every Jira and Confluence call is slow (real waits, so calls made side by side overlap) and storage costs a little. */
/**
 * heavyRows: each storage transaction costs real time by its rows, and every item writes twice as many (as when the
 * seed writes its audit rows: about 20 to 30 rows, two transactions of 25, instead of about 12).
 */
function slowSite({ heavyRows = false } = {}) {
  const m = makeService();
  m.jiraAdmin.projects.clear(); // brand new: no HL project yet
  m.confluence.spaces = new Set();
  let storeOps = 0;
  // A simulated clock in test milliseconds: a wait starts at the current time and ends cost later; waits started side by
  // side overlap. No real timers, so a busy machine cannot make a call look slower than the site would be.
  let vnow = 0;
  const wait = async (ms: number) => {
    const start = vnow;
    await new Promise((res) => setImmediate(res));
    vnow = Math.max(vnow, start + ms);
  };
  const fail = { at: '', times: 0, after: false };
  const slow = <T extends object>(o: T): T =>
    new Proxy(o, {
      get(t, k, r) {
        const v = Reflect.get(t, k, r);
        if (typeof v !== 'function' || typeof k !== 'string') return v;
        return async (...a: unknown[]) => {
          const cost = k === 'createIssues' ? 1 + 0.3 * (a[2] as unknown[]).length : (SLOW[k] ?? CALL_S);
          await wait(cost * MS_PER_S);
          if (fail.at === k && fail.times > 0 && !fail.after) {
            fail.times--;
            throw new Error(`Task timed out (${k})`);
          }
          const out = await v.apply(t, a);
          // Jira did the work, then the call was stopped before the app saw the answer.
          if (fail.at === k && fail.times > 0 && fail.after) {
            fail.times--;
            throw new Error(`Task timed out after ${k}`);
          }
          return out;
        };
      },
    });
  const svc = m.svc as unknown as { deps: Record<string, unknown> };
  svc.deps.jira = slow(m.jira);
  svc.deps.confluence = slow(m.confluence);
  svc.deps.jiraAdmin = slow(m.jiraAdmin);
  // The server's own time guard, on the test's clock: 8 s of item work a call.
  svc.deps.itemBudgetMs = 8 * MS_PER_S;
  svc.deps.clockMs = () => vnow;
  if (heavyRows) {
    const atomically = m.store.atomically.bind(m.store);
    m.store.atomically = async (ops) => {
      for (let n = 0; n < 2; n++) await wait((0.2 + 0.04 * ops.length) * MS_PER_S);
      return atomically(ops);
    };
  }
  for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(m.store)) as (keyof typeof m.store)[]) {
    const f = m.store[k];
    if (typeof f === 'function' && (k as string) !== 'constructor') (m.store as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => ((storeOps++), (f as (...x: unknown[]) => unknown).apply(m.store, a));
  }
  const calls: { name: string; phase?: string; from?: number; seconds: number }[] = [];
  const ps = new PropertySetup({ store: m.store, jira: svc.deps.jira as never, confluence: svc.deps.confluence as never });
  const resolvers: Record<string, (p: any) => Promise<any>> = {
    setupDemoDev: (p) => m.svc.setupDemoDev(admin, p),
    resetDemo: (p) => m.svc.resetDemo(admin, p),
    clearProperty: (p) => ps.clearProperty(admin, p),
  };
  /** The Forge bridge as the page sees it: one resolver call, timed like the site would time it. */
  const call = async (name: string, payload: any) => {
    const ops = storeOps;
    const t0 = vnow;
    const r = await resolvers[name](payload);
    calls.push({ name, phase: payload?.phase, from: payload?.from, seconds: (vnow - t0) / MS_PER_S + (storeOps - ops) * STORE_S });
    if (process.env.HL_TIMES) console.log(name, payload?.phase ?? payload?.from ?? "", calls.at(-1)!.seconds.toFixed(1), "s", storeOps - ops, "store ops");
    return r;
  };
  return { ...m, call, calls, fail, ps };
}

async function demoComplete(m: ReturnType<typeof makeService>) {
  const s = await m.store.getSettings();
  expect(s.seedKeys).toHaveLength(SEED_SNAGS.length);
  for (const k of s.seedKeys!) expect(await m.store.getSnag(k), k).toBeDefined();
  expect(m.jira.issues.size).toBe(SEED_SNAGS.length);
  const g = await m.svc.getSnagChain(admin, { issueKey: 'HL-3' });
  expect(g.ok && g.data.gate.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");
  const setup = await m.svc.getSetup(admin);
  expect(setup.ok && setup.data.checks.find((c) => c.id === 'seed')?.ok).toBe(true);
}

describe('Try the demo on a brand new, slow site', () => {
  it('items twice as heavy to write: the batches shrink by measured cost and still stay inside the limit', async () => {
    const m = slowSite({ heavyRows: true });
    const r = await loadDemo(m.call, () => undefined);
    expect(r.error).toBeUndefined();
    await demoComplete(m);
    const resets = m.calls.filter((c) => c.name === 'resetDemo');
    const worst = m.calls.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    expect(worst.seconds, `${worst.name} ${worst.phase ?? ''}: ${worst.seconds.toFixed(1)} s`).toBeLessThan(BUDGET_S);
    // A batch the time budget cut short: fewer items than the page asked for (7), where a light site builds all 7.
    const steps = resets.slice(1, -1).map((c, i) => (resets[i + 2].from ?? 0) - (c.from ?? 0)).slice(0, -1);
    expect(steps.some((d) => d < 7), `steps ${steps}`).toBe(true);
    expect(await resetInBatches(m.call)).toBeNull();
    await demoComplete(m);
    expect(m.calls.reduce((a, b) => (b.seconds > a.seconds ? b : a)).seconds).toBeLessThan(BUDGET_S);
  }, 60_000);

  it('loads in parts, each well inside 25 s, and says what it is doing', async () => {
    const m = slowSite();
    const seen: string[] = [];
    const r = await loadDemo(m.call, (t: string) => seen.push(t));
    expect(r.error).toBeUndefined();
    await demoComplete(m);
    const worst = m.calls.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    expect(worst.seconds, `${worst.name} ${worst.phase ?? ''}: ${worst.seconds.toFixed(1)} s`).toBeLessThan(BUDGET_S);
    expect(m.jiraAdmin.calls).toContain('createProject HL');
    expect(seen).toContain('Creating the Jira project');
    expect(seen).toContain(`Creating ${SEED_SNAGS.length} punch items: 10 of ${SEED_SNAGS.length}`);
    expect(seen.filter((t) => /^Building the repair steps: \d+ of 27$/.test(t)).length).toBeGreaterThan(3);
    expect(seen).toContain(`Building the repair steps: ${SEED_SNAGS.length} of ${SEED_SNAGS.length}`);
    // One call that did everything took well over 25 s on this site: the old way would time out.
    expect(m.calls.reduce((a, b) => a + b.seconds, 0)).toBeGreaterThan(60);
  }, 60_000);

  it('stopped while Jira was creating issues: the next press finishes it, with no issue made twice', async () => {
    const m = slowSite();
    m.fail.at = 'createIssues';
    m.fail.times = 1;
    m.fail.after = true; // Jira made the batch, the call never came back
    const first = await loadDemo(m.call, () => undefined);
    expect(first.error).toMatch(/could not finish that just now/);
    // Never "ready" while chains are missing.
    const mid = await m.svc.getSetup(admin);
    expect(mid.ok && mid.data.checks.find((c) => c.id === 'seed')?.ok).toBe(false);
    const again = await loadDemo(m.call, () => undefined);
    expect(again.error).toBeUndefined();
    await demoComplete(m);
  }, 60_000);

  it('pressed again while Jira search still lags behind the batch it made: it waits, never makes an issue twice', async () => {
    const m = slowSite();
    m.fail.at = 'createIssues';
    m.fail.times = 1;
    m.fail.after = true;
    let t = Date.parse('2026-12-21T10:00:00.000Z');
    (m.svc as unknown as { deps: { now: () => string } }).deps.now = () => new Date(t).toISOString();
    expect((await loadDemo(m.call, () => undefined)).error).toBeDefined();
    // Search does not list the new issues yet, 20 s later.
    const find = m.jira.findIssuesBySummary.bind(m.jira);
    m.jira.findIssuesBySummary = async () => ({});
    t += 20_000;
    expect((await loadDemo(m.call, () => undefined)).error).toMatch(/could not finish that just now/);
    // A minute later search has caught up: the load finishes with every issue made once.
    m.jira.findIssuesBySummary = find;
    t += 60_000;
    expect((await loadDemo(m.call, () => undefined)).error).toBeUndefined();
    await demoComplete(m);
  }, 60_000);

  it('stopped while building the chains: setup says not ready, Done waits, and the next press finishes it', async () => {
    const m = slowSite();
    m.fail.at = 'updateIssue';
    m.fail.times = 0;
    let n = 0;
    const call = async (name: string, payload: any) => {
      // Twice: one failed batch is tried again at once (audit #6).
      if (name === 'resetDemo' && [3, 4].includes(++n)) return { ok: false as const, error: { message: 'Task timed out after 25.00 seconds' } };
      return m.call(name, payload);
    };
    const first = await loadDemo(call, () => undefined);
    expect(first.error).toMatch(/timed out/);
    const setup = await m.svc.getSetup(admin);
    expect(setup.ok && setup.data.checks.find((c) => c.id === 'seed')?.ok).toBe(false);
    const view = await m.svc.getPlanView(admin);
    expect(view.ok && view.data.demoUnfinished).toBe(true);
    const keys = (await m.store.getSettings()).seedKeys!;
    expect((await m.svc.validateClose(keys[26])).errorMessage).toBe('SmartSnagFix is still building this Skyline item. Open Apps, SmartSnagFix and press Set up Skyline to finish loading it.');
    const again = await loadDemo(m.call, () => undefined);
    expect(again.error).toBeUndefined();
    await demoComplete(m);
    const done = await m.svc.getPlanView(admin);
    expect(done.ok && done.data.demoUnfinished).toBeFalsy();
  }, 60_000);

  it('a second press on a loaded demo changes nothing a person did', async () => {
    const m = slowSite();
    await loadDemo(m.call, () => undefined);
    await m.svc.setActingRole(admin, { role: 'qa' });
    const before = JSON.stringify(await m.store.listSnags());
    const r = await loadDemo(m.call, () => undefined);
    expect(r.error).toBeUndefined();
    expect(JSON.stringify(await m.store.listSnags())).toBe(before);
    expect(m.jira.issues.size).toBe(SEED_SNAGS.length);
  }, 60_000);

  it('Reset and Bring the demo back show their steps and stay inside the limit', async () => {
    const m = slowSite();
    await loadDemo(m.call, () => undefined);
    const seen: string[] = [];
    expect(await resetInBatches(m.call, (d: number, t: number) => seen.push(`${d} of ${t}`))).toBeNull();
    expect(seen.at(-1)).toBe(`${SEED_SNAGS.length} of ${SEED_SNAGS.length}`);
    expect((await m.ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } })).ok).toBe(true);
    const back: string[] = [];
    expect(await bringBack(m.call, 'Maple Court', (t: string) => back.push(t))).toBeNull();
    expect(back).toContain(`Building the repair steps: ${SEED_SNAGS.length} of ${SEED_SNAGS.length}`);
    await demoComplete(m);
    const worst = m.calls.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    expect(worst.seconds, `${worst.name} ${worst.phase ?? ''}`).toBeLessThan(BUDGET_S);
  }, 60_000);
});

describe('a setup step that needs a hand (review 4 #1)', () => {
  it('Jira does not list the validator yet: the load finishes, and the failed Done check comes back with its manual line for Start to show', async () => {
    const m = slowSite();
    m.jiraAdmin.validatorRuleId = async () => undefined;
    const r = await loadDemo(m.call, () => undefined);
    expect(r.error).toBeUndefined();
    const failed = r.steps.filter((x) => !x.ok);
    expect(failed).toEqual([expect.objectContaining({ label: DONE_CHECK, detail: expect.stringContaining('Add the validator') })]);
  }, 60_000);
});

describe('a reset batch that fails (audit #6)', () => {
  /** A reset of 20 items, 5 a call; fails lists the from values whose next call fails (each entry once). */
  const fake = (fails: number[]) => {
    const froms: number[] = [];
    const run = async (_name: string, p: { from: number }) => {
      froms.push(p.from);
      const i = fails.indexOf(p.from);
      if (i >= 0) {
        fails.splice(i, 1);
        return { ok: false as const, error: { message: 'Something went wrong: timed out' } };
      }
      return { ok: true as const, data: { total: 20, ...(p.from + 5 < 20 ? { next: p.from + 5 } : {}) } };
    };
    return { run, froms };
  };

  it('is tried once more at once, and the reset finishes', async () => {
    const f = fake([10]);
    expect(await resetInBatches(f.run)).toBeNull();
    expect(f.froms).toEqual([0, 5, 10, 10, 15]);
  });

  it('when it fails twice, the next press carries on from that batch, not from the start', async () => {
    const f = fake([10, 10]);
    expect(await resetInBatches(f.run)).toMatch(/timed out/);
    expect(f.froms).toEqual([0, 5, 10, 10]);
    const again = fake([]);
    expect(await resetInBatches(again.run)).toBeNull();
    expect(again.froms).toEqual([10, 15]);
    // Finished: the press after that starts from the beginning.
    const fresh = fake([]);
    expect(await resetInBatches(fresh.run)).toBeNull();
    expect(fresh.froms[0]).toBe(0);
  });
});

// The legal agent's demo (plan 2026-12-17-legal-agent.md, Task 8): the two DemoDev site rules pages are written and
// pinned by the load and by Reset, with one acknowledged flag on WO-121. Nothing holds a work order or an item.
describe('the demo pins its site rules and keeps one acknowledged flag', () => {
  const run = (m: ReturnType<typeof makeService>) => (name: string, p: any) => (m.svc as any)[name](admin, p);
  async function loaded() {
    const m = makeService();
    const r = await loadDemo(run(m), () => undefined);
    expect(r.error).toBeUndefined();
    return m;
  }
  async function legalSeeded(m: ReturnType<typeof makeService>) {
    const l = await m.svc.getLegal(admin);
    if (!l.ok) throw new Error(JSON.stringify(l));
    expect(l.data.pins.map((p) => [p.title, p.seeded]).sort()).toEqual([[DEMO_HOA_TITLE, true], [DEMO_SUBCONTRACT_TITLE, true]]);
    for (const p of l.data.pins) {
      const page = m.confluence.pages.get(p.pageId)!;
      expect(page && page.label, p.title).toBe(LEGAL_LABEL_TAG);
      expect(page.version).toBe(p.version);
      expect(p.problems).toEqual([]);
    }
    expect(l.data.flags).toHaveLength(1);
    const [f] = l.data.flags;
    expect(f).toMatchObject({ scope: { kind: 'wo', woId: 'WO-121' }, to: 5, from: 10, cite: 'Skyline subcontract terms, clause 7.2', reason: 'Short job, owner agreed in writing', gate: true, ack: { by: SEED_ACTORS.approver } });
    expect(f.closed).toBeUndefined();
    expect(f.ackName).toBe(SEED_NAMES[SEED_ACTORS.approver]);
    expect(f.by).not.toBe(SEED_ACTORS.approver);
    expect(f.byName).toBe(SEED_NAMES[f.by]);
    // No open hold on any work order or procedure step.
    const state = await m.store.getLegal();
    for (const wo of WORK_ORDERS) expect(openHolds(state, { kind: 'wo', woId: wo.woId }), wo.woId).toEqual([]);
    expect(state.flags.filter((x) => x.gate && !x.ack && !x.closed)).toEqual([]);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-121')?.retentionPct).toBe(5);
  }

  it('after Try the demo and after Reset, with what a person changed in between put back', async () => {
    const m = await loaded();
    await legalSeeded(m);
    await m.svc.setActingRole(admin, { role: 'approver' });
    expect((await m.svc.saveRates(admin, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' })).ok).toBe(true);
    expect(await resetInBatches(run(m))).toBeNull();
    await legalSeeded(m);
  }, 60_000);

  it('WO-113 and WO-122 keep their retainage and sheets, and Certify and Done are not held', async () => {
    const m = await loaded();
    const plain = makeService();
    await plain.svc.seedDemo(admin, {});
    for (const site of [m, plain]) await site.svc.setActingRole(admin, { role: 'approver' });
    for (const woId of ['WO-113', 'WO-122']) {
      expect((await m.store.listWorkOrders()).find((w) => w.woId === woId)).toEqual(WORK_ORDERS.find((w) => w.woId === woId));
    }
    for (const [woId, billNo] of [['WO-113', 'RA-1'], ['WO-113', 'RA-2'], ['WO-122', 'RA-1']]) {
      const [a, b] = await Promise.all([m, plain].map((x) => x.svc.runningBillSheet(admin, { woId, billNo })));
      expect(a.ok && b.ok, `${woId} ${billNo}`).toBe(true);
      if (a.ok && b.ok) expect(JSON.stringify([a.data.sheet.totals, a.data.sheet.cumulative])).toBe(JSON.stringify([b.data.sheet.totals, b.data.sheet.cumulative]));
    }
    expect((await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    const keys = (await m.store.getSettings()).seedKeys!;
    for (const k of keys) expect((await m.svc.validateClose(k)).errorMessage ?? '', k).not.toMatch(/clause|acknowledge/);
  }, 60_000);

  it('a builder\'s own property drops the seeded pins and their flag, as it drops the demo Materials policy', async () => {
    const m = await loaded();
    expect((await m.store.getLegal()).pins).toHaveLength(2);
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    expect((await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } })).ok).toBe(true);
    const l = await m.store.getLegal();
    expect(l.pins).toEqual([]);
    expect(l.flags).toEqual([]);
  }, 60_000);

  it('a site loaded with seedDemo alone (the tests\' seed) has nothing pinned', async () => {
    const m = makeService();
    await m.svc.seedDemo(admin, {});
    expect(await m.store.getLegal()).toEqual({ pins: [], flags: [] });
  });
});
