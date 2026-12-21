// Forge KVS reads and writes are billed by size (0.1 GB free each per app per month; an empty read counts as 1 KB). This
// test counts every store read and write the real handlers make against the DemoDev seed and fails when an operation
// reads or writes more than today.
// KVS_BUDGET_OUT=<file> writes the full measurement as JSON (used for the budget write-up).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADMIN, freshSite, site } from './evals/harness';
import * as app from '../src/index';
import { MemoryStore } from '../src/service/memory';
import { CONNECTION_KEY } from '../src/service/graphSync';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin } from '../src/service/memory';
import { loadDemo, resetInBatches, type Run } from '../static/building/src/demoLoad';

vi.mock('../src/forge/photoLooker', () => ({ ForgePhotoLooker: class { async look() { return { seen: 'A stain.', trade: 'plumbing', hazard: false, question: 'Is it wet?', confidence: 0.9, model: 'm' }; } } }));

const EMPTY = 1024;
const READ = /^(get|list|find|claim)/;
type Tally = { calls: number; bytes: number; memo: number; by: Record<string, { calls: number; bytes: number }>; writes: number; wbytes: number; wby: Record<string, { calls: number; bytes: number }>; error?: string };
const zero = (): Tally => ({ calls: 0, bytes: 0, memo: 0, by: {}, writes: 0, wbytes: 0, wby: {} });
const NOT_STORE = new Set(['snapshot', 'restore']);
/**
 * Bytes a write sends. The pricing page does not say how writes are measured; assumed here: the value's size (a key
 * argument before it is not counted) and 1 KB per deleted key, like an empty read.
 */
function writeSize(prop: string, args: unknown[]): number {
  if (prop.startsWith('delete') || prop === 'removeSnag' || prop === 'clearChain') return EMPTY * (Array.isArray(args[0]) ? args[0].length : 1);
  const vals = typeof args[0] === 'string' && args.length > 1 ? args.slice(1) : args;
  return vals.reduce<number>((n, v) => n + (typeof v === 'string' ? v.length : JSON.stringify(v ?? null).length), 0);
}
let tally = zero();
/** memo: what the same journey would read if each invocation kept what it read until its next write. */
let seen = new Set<string>();
const sizeOf = (v: unknown) => (v === undefined || v === null || (Array.isArray(v) && v.length === 0) ? EMPTY : JSON.stringify(v).length);

/** Wraps the seeded store: every read method is counted with the size of what it returned (as Forge bills it). */
function counting(store: MemoryStore): MemoryStore {
  return new Proxy(store, {
    get(t, prop, recv) {
      const v = Reflect.get(t, prop, recv);
      if (typeof v !== 'function' || typeof prop !== 'string') return v;
      if (!READ.test(prop)) {
        if (NOT_STORE.has(prop)) return v.bind(t);
        return (...args: unknown[]) => {
          seen = new Set();
          const bytes = writeSize(prop, args);
          const m = (tally.wby[prop] ??= { calls: 0, bytes: 0 });
          m.calls++; m.bytes += bytes; tally.writes++; tally.wbytes += bytes;
          return v.apply(t, args);
        };
      }
      return async (...args: unknown[]) => {
        const out = await v.apply(t, args);
        // The Forge store adds reads the in-memory one does not: listSnags is one query per state (9), listUnits and
        // listWorkOrders read the settings first. Counted here so the numbers match the live store.
        let bytes = sizeOf(prop === 'claimMeta' ? undefined : out);
        if (prop === 'listSnags') bytes += EMPTY * Math.max(0, 9 - new Set((out as { state: string }[]).map((s) => s.state)).size);
        if (prop === 'listUnits' || prop === 'listWorkOrders') bytes += sizeOf(t.settings);
        // The Forge store answers an unset legal key with nothing (billed 1 KB); the in-memory one with its empty value.
        if (prop === 'getLegal' && t.legal === undefined) bytes = EMPTY;
        const m = (tally.by[prop] ??= { calls: 0, bytes: 0 });
        m.calls++; m.bytes += bytes; tally.calls++; tally.bytes += bytes;
        const k = prop + JSON.stringify(args);
        if (!seen.has(k)) { seen.add(k); tally.memo += bytes; }
        return out;
      };
    },
  });
}

const ctx = { principal: { accountId: ADMIN } };
const resolve = (name: string, payload: Record<string, unknown> = {}, issueKey = 'HL-3') =>
  (seen = new Set(), app.handler as (r: unknown, b: unknown) => Promise<unknown>)({ call: { functionKey: name, payload }, context: { extension: { issue: { key: issueKey } } } }, { principal: { accountId: ADMIN } });
const run: Run = (name, payload) => resolve(name, payload) as ReturnType<Run>;
type Act = (p: Record<string, unknown>, c: typeof ctx) => Promise<unknown>;

/** The journeys judges and the site take. Each runs on a fresh seed. */
const JOURNEYS: Record<string, () => Promise<unknown>> = {
  'tower dashboard load': async () => { for (const n of ['whoami', 'getPlanView', 'getDashboard', 'getProcedureChanges', 'musterToday', 'agentActivity', 'contractorScorecard', 'graphStatus']) await resolve(n); },
  'tower dashboard load (getHome, one call)': async () => { await resolve('getHome'); },
  'issue panel open (getIssuePanel, one call)': async () => { await resolve('getIssuePanel'); },
  'Money lens retainage': async () => { await resolve('retainage'); },
  'VP page load': async () => { for (const n of ['whoami', 'getVpSummary']) await resolve(n); },
  'issue panel open': async () => { for (const n of ['whoami', 'getSnagChain', 'getItemTrail', 'waitingFor', 'getMaterials', 'getRoomScan', 'contractorScorecard']) await resolve(n); },
  'unit open (3D)': async () => { const u = (await site.store.listUnits())[0]; tally = zero(); await resolve('getUnit', { unitId: u.unitId }); await resolve('getUnitItems', { unitId: u.unitId }); },
  'phone capture (create+photo update events)': async () => {
    const u = (await site.store.listUnits())[0];
    const [key] = await site.jira.createIssues('HL', 'Task', [{ summary: 'wires', description: 'wires out of the wall' }]);
    site.jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: u.unitId, room: u.rooms[0], trade: '', text: 'wires', pointX: 0.5, pointY: 0.5 }, photoDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(60_000) });
    tally = zero();
    await app.captureCreated({ issue: { key }, atlassianId: ADMIN });
    await app.captureCreated({ issue: { key }, atlassianId: ADMIN });
  },
  'comment trigger (phone answer)': async () => {
    const u = (await site.store.listUnits())[0];
    const [key] = await site.jira.createIssues('HL', 'Task', [{ summary: 'stain', description: 'stain on the wall' }]);
    site.jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: u.unitId, room: u.rooms[0], trade: '', text: 'stain', pointX: 0.5, pointY: 0.5 }, photoDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(60_000) });
    await app.captureCreated({ issue: { key }, atlassianId: ADMIN });
    site.jira.peopleComments.set('901', { issueKey: key, text: 'SmartSnagFix answer: dry', author: ADMIN });
    tally = zero();
    await app.captureCreated({ issue: { key }, comment: { id: 901 }, atlassianId: ADMIN });
  },
  'comment trigger (plain comment)': async () => {
    site.jira.peopleComments.set('902', { issueKey: 'HL-3', text: 'Looks fine to me', author: ADMIN });
    await app.captureCreated({ issue: { key: 'HL-3' }, comment: { id: 902 }, atlassianId: ADMIN });
  },
  'issue updated event': async () => { await app.captureCreated({ issue: { key: 'HL-3', fields: { status: { statusCategory: { key: 'indeterminate' } } } }, atlassianId: ADMIN, changelog: { items: [{ field: 'summary' }] } }); },
  // Every issue on the site fires the trigger: one in another project reads the settings and stops.
  'issue event in another project': async () => { await app.captureCreated({ issue: { key: 'OPS-7' }, atlassianId: ADMIN }); },
  // A deleted punch item (a comeback with a chain, a bill line and links): forgotten, one tombstone written.
  'issue deleted event': async () => { site.jira.issues.delete('HL-19'); await app.captureCreated({ eventType: 'avi:jira:deleted:issue', issue: { key: 'HL-19' }, atlassianId: ADMIN }); },
  'issue deleted in another project': async () => { await app.captureCreated({ eventType: 'avi:jira:deleted:issue', issue: { key: 'OPS-7' }, atlassianId: ADMIN }); },
  'daily scheduled job': async () => { await app.dailyNudge(); },
  'Teamwork Graph sync': async () => { await site.store.putMeta(CONNECTION_KEY, { connectionId: 'c1', name: 'x', at: '2026-12-15' }); tally = zero(); await resolve('syncGraph'); },
  // 16 Dec: a refused close is a decision, so the item's record goes up again (connected site).
  'refused close (Teamwork Graph push)': async () => { await site.store.putMeta(CONNECTION_KEY, { connectionId: 'c1', name: 'x', at: '2026-12-15' }); tally = zero(); await resolve('requestClose', { issueKey: 'HL-2' }, 'HL-2'); },
  'Rovo graph-patterns approvals': async () => { await (app.actGraphPatterns as Act)({ topic: 'approvals' }, ctx); },
  'Rovo graph-patterns money': async () => { await (app.actGraphPatterns as Act)({ topic: 'money' }, ctx); },
  // The legal agent's resolvers and Rovo actions (18 Dec), on the seed with nothing pinned.
  'Rules lens (getLegal)': async () => { await resolve('getLegal'); },
  'legal register write': async () => { await resolve('writeLegalRegister'); },
  'legal acknowledge (no such flag)': async () => { await resolve('legalAcknowledge', { flagId: 'LF1', reason: 'A reason long enough' }); },
  'site rules draft (HOA)': async () => { await resolve('draftSiteRules', { kind: 'hoa' }); },
  'site rules pin (no such page)': async () => { await resolve('pinSiteRules', { pageId: '999' }); },
  'Rovo legal-check (an item)': async () => { await (app.actLegalCheck as Act)({ issueKey: 'HL-3' }, ctx); },
  'Rovo legal-flags (a building)': async () => { await (app.actLegalFlags as Act)({ tower: 'A' }, ctx); },
  'Agents lens (getAgentsLens)': async () => { await resolve('getAgentsLens'); },
  'Agents job card (getAgentCard)': async () => { await resolve('getAgentCard', { issueKey: 'HL-3' }); },
  'demo first load (Try the demo, all parts)': async () => {
    site.store = counting(new MemoryStore());
    site.jira = new FakeJira('HL'); site.confluence = new FakeConfluence(); site.jiraAdmin = new FakeJiraAdmin(); site.graph = new FakeGraph();
    site.jira.admins = new Set([ADMIN]);
    tally = zero();
    const r = await loadDemo(run, () => undefined);
    if (r.error) throw new Error(r.error);
  },
  'demo reset (UI, batches of 5)': async () => { const e = await resetInBatches(run); if (e) throw new Error(e); },
};

/** Ceilings: the bytes after the KVS budget fixes (15 Dec) plus 10%. Lower one when a fix lands; never raise one without a reason. */
const CEILING: Record<string, number> = {
  // 17 Dec: +16 KB and +8 KB, Agent activity's sample Rovo calls run on the seed so their rows say what is true there
  // (four single-item reads and the procedure search), and the reset reads the old rows to clear them.
  // 17 Dec (retainage): +2.5 KB and +3.6 KB, the demo's certified VoltLine Pay app #1 (its frozen sheet) is read back
  // while the seed refreshes the bills, and the retainage release rows are listed to clear them.
  // 18 Dec (Agents lens): +5 KB and +3 KB, the two sample items' chains read again for their Janus and Penn hops, and
  // the hop log and lens index read once each (src/core/hops.ts appendHops).
  // 21 Dec (review 4): +54 KB, the load ends with the procedure keeper in its own call (the comeback groups, every
  // item once) and the demo's one procedure draft (the groups again), so MS-WP-03 shows Needs review at once.
  // 21 Dec (visual pass): +3 KB, Reset's page refresh in its own call reads the settings and its resume point.
  // 22 Dec (VP gadget): +40 KB, every work order now carries its schedule of values (the project estimate), and the
  // load reads the work order list many times.
  'demo first load (Try the demo, all parts)': 741376,
  // 20 Dec: +1 KB, Reset records each procedure's written version as the keeper's baseline.
  // 21 Dec (review 4): +54 KB, the keeper's own last call and the demo's procedure draft, as on the first load.
  // 21 Dec (visual pass): +3 KB, the page refresh's own call, as on the first load.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'demo reset (UI, batches of 5)': 681984,
  // New 17 Dec: the Money lens's retainage, every work order's stored inputs once and the release rows.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'Money lens retainage': 90112,
  // 21 Dec (lane H F7): +10 KB, the waiting strip's desk tiles: each work order's headcounts and pay apps, the fixers.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'tower dashboard load': 370688,
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'VP page load': 234496,
  // 18 Dec (legal agent): +1 KB, the Rules lens reads the legal key once (empty, billed 1 KB).
  // 21 Dec (lane H F7): +2 KB, the same desk tiles in the one call.
  // 21 Dec (lane I A1): +1 KB, the fixer jobs listed once for QA's Check tiles (the fixer's done photo).
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'tower dashboard load (getHome, one call)': 211968,
  // 16 Dec: +41 KB, each item's audit log is read for its decisions (who approved, witnessed, signed, refused).
  // 20 Dec: +11 KB, each item's agent hops are read once so what the agents said becomes memory on its graph record.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'Teamwork Graph sync': 267264,
  // New 16 Dec. approvals reads every chain and audit log, as the comebacks topic always has; money reads the bill
  // snapshots; a refused close pushes its item with the parents' context (units, items, procedures).
  'Rovo graph-patterns approvals': 230400,
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'Rovo graph-patterns money': 113664,
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'refused close (Teamwork Graph push)': 59392,
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'issue panel open': 165888,
  // 18 Dec (legal agent): +1 KB, each step's rule line reads the legal key once (empty, billed 1 KB).
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'issue panel open (getIssuePanel, one call)': 69632,
  'unit open (3D)': 34816,
  // New 15 Dec (deleted work items): the item's bill part, its work order's snapshot summed again, its link rows.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'issue deleted event': 35840,
  'issue deleted in another project': 1024,
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'phone capture (create+photo update events)': 24576,
  // 18 Dec (legal agent): +1 KB, the daily check of pinned site rules pages reads the legal key once (empty, billed 1 KB).
  // 20 Dec: the procedure keeper runs once a day: every item's facts and the comeback groups (about 220 KB, once a day).
  // 21 Dec: -186 KB, the keeper counts items from the snag list, not every chain's facts (44 KB measured).
  'daily scheduled job': 49152,
  'issue updated event': 3072,
  'comment trigger (phone answer)': 2048,
  'issue event in another project': 1024,
  'comment trigger (plain comment)': 0,
  // New 18 Dec (legal agent, measured plus 10%): each reads the caller's role and the legal key once (empty, 1 KB);
  // legal-check also reads the item's plan and procedure, legal-flags its work orders, units and plans only when a flag needs them.
  'Rules lens (getLegal)': 4096,
  'legal register write': 4096,
  'legal acknowledge (no such flag)': 4096,
  'site rules draft (HOA)': 4096,
  'site rules pin (no such page)': 4096,
  // 18 Dec (Agents lens): +2 KB, Penn's hop on the item (its snag, its hop log and the lens index, one read each).
  // 20 Dec: +1 KB, the item's graph push reads its agent hops (memory).
  'Rovo legal-check (an item)': 11264,
  // New 18 Dec (Agents lens, measured plus about 10%): the lens reads the hop index once; the job card is the chain load
  // the unit stage makes plus the item's hop log.
  'Agents lens (getAgentsLens)': 4096,
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'Agents job card (getAgentCard)': 16384,
  'Rovo legal-flags (a building)': 4096,
};

/** Write ceilings (bytes written; $1.09/GB, 20x the read price): today's plus 10%. Reads-only screens stay at 0. */
const CEILING_W: Record<string, number> = {
  // 17 Dec: +7 KB each, Agent activity's six sample rows (and the refused sample proposal's audit line) written again.
  // 17 Dec (retainage): +2 KB, the demo's certified VoltLine Pay app #1 with its frozen sheet.
  // 17 Dec (compete review B): +1 KB, the demo's one late ask for a step photo (its row and the item's thread line).
  // 18 Dec (legal agent, Task 8): +3955 bytes as measured, the legal key written once with the two pinned DemoDev site
  // rules pages (6 rules) and the acknowledged WO-121 flag. The two pages themselves go to Confluence, not KVS.
  // 21 Dec (review 4): +3 KB, the demo's procedure draft, its 3 audit lines and the keeper's baseline.
  // 21 Dec (visual pass): +4 KB, Reset's page refresh puts the tower link on the demo's policy page once and pins
  // that version again (the settings row), where the page was written before the link existed.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'demo first load (Try the demo, all parts)': 363520,
  // 15 Dec wave 2: +3 KB, the back-charge ledger rows of the demo's 5 chargeable items written again (src/core/ledger.ts).
  // 16 Dec: +1 KB, the demo's three refused closes and the phone capture's triage line and sample clip (live 16 Dec fixes).
  // 17 Dec (retainage): +1 KB, the certified VoltLine Pay app #1 written again.
  // 18 Dec (legal agent, Task 8): +3938 bytes as measured, the legal key written back to the seeded pins and flag.
  // 21 Dec (review 4): +3 KB, the demo's procedure draft and its 3 audit lines again.
  // 21 Dec (visual pass): +3 KB, the same one-time policy link and pin as the first load.
  // 22 Dec (VP gadget): every work order now carries its schedule of values (the project estimate), so the work
  // order list and each bill snapshot (its SOV status) are larger.
  'demo reset (UI, batches of 5)': 312320,
  'Money lens retainage': 0,
  'tower dashboard load': 0,
  'VP page load': 0,
  'tower dashboard load (getHome, one call)': 0,
  'Teamwork Graph sync': 3072,
  // The activity row a Rovo action writes; the refusal's audit line and the item's graph bookkeeping.
  'Rovo graph-patterns approvals': 1024,
  'Rovo graph-patterns money': 1024,
  // 18 Dec (Agents lens): +1 KB, Janus's hop on the item and the lens index (src/core/hops.ts).
  'refused close (Teamwork Graph push)': 2048,
  'issue panel open': 0,
  'issue panel open (getIssuePanel, one call)': 0,
  'unit open (3D)': 0,
  // 12 keyed rows deleted (1 KB each, assumed), the work order's snapshot rewritten, one tombstone line.
  // 15 Dec wave 2: +2 KB, the item's phone walk draft row and back-charge ledger row are deleted too.
  'issue deleted event': 26624,
  'issue deleted in another project': 0,
  'phone capture (create+photo update events)': 68608,
  // 20 Dec: the keeper writes its baseline of approved procedure versions once, the first day only.
  'daily scheduled job': 1024,
  'issue updated event': 1024,
  // 16 Dec: the photo read's follow-up round writes its Agent activity row (about 130 bytes, no read): what the model
  // saw, its seconds and its neurons. Round 1's row rides inside the phone capture's ceiling above.
  'comment trigger (phone answer)': 1024,
  'issue event in another project': 0,
  'comment trigger (plain comment)': 0,
  // New 18 Dec (legal agent): reads write nothing; a draft records who drafted the page in the legal key; a Rovo
  // action writes its Agent activity row. The register page and the issue property go to Confluence and Jira, not KVS.
  'Rules lens (getLegal)': 0,
  'legal register write': 0,
  'legal acknowledge (no such flag)': 0,
  'site rules draft (HOA)': 1024,
  'site rules pin (no such page)': 0,
  'Rovo legal-check (an item)': 1024,
  'Rovo legal-flags (a building)': 1024,
};

async function measure(job: () => Promise<unknown>) {
  await freshSite();
  site.store = counting(site.store);
  seen = new Set();
  tally = zero();
  await job().catch((e) => { tally.error = String(e); });
  return tally;
}

// The seed's rows carry dates, so bytes drift day by day: the clock stands on the day the ceilings were measured.
// Only Date is faked; timers stay real (the harness awaits real promises).
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-12-18T06:00:00Z'));

describe('KVS read budget', () => {
  it('measures every journey, resolver, Rovo action and trigger', async () => {
    const rows: { op: string; legal?: number; error?: string; calls: number; bytes: number; memo: number; top: string; writes: number; wbytes: number; wtop: string }[] = [];
    const add = (op: string, t: Tally) => rows.push({ op, ...(t.error ? { error: t.error } : {}), calls: t.calls, bytes: t.bytes, memo: t.memo, top: Object.entries(t.by).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 3).map(([k, v]) => `${k} x${v.calls} ${Math.round(v.bytes / 1024)}K`).join(', '),
      legal: t.by.getLegal?.calls ?? 0, writes: t.writes, wbytes: t.wbytes, wtop: Object.entries(t.wby).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 3).map(([k, v]) => `${k} x${v.calls} ${Math.round(v.bytes / 1024)}K`).join(', ') });
    for (const [op, run] of Object.entries(JOURNEYS)) add(op, await measure(run));
    for (const r of rows) expect(r.error, r.op).toBeUndefined();
    // The full sweep (every resolver and Rovo action, about a minute) runs only when writing the measurement.
    if (process.env.KVS_BUDGET_OUT) {
    const resolvers = [...readFileSync(join(__dirname, '../src/index.ts'), 'utf8').matchAll(/resolver\.define\('([a-zA-Z]+)'/g)].map((m) => m[1]);
    for (const n of resolvers) add(`resolver ${n}`, await measure(() => resolve(n, { issueKey: 'HL-3' })));
    for (const [n, fn] of Object.entries(app).filter(([k, v]) => k.startsWith('act') && typeof v === 'function')) add(`action ${n}`, await measure(() => (fn as Act)({ issueKey: 'HL-3' }, ctx)));
    }
    rows.sort((a, b) => b.bytes - a.bytes);
    if (process.env.KVS_BUDGET_OUT) writeFileSync(process.env.KVS_BUDGET_OUT, JSON.stringify(rows, null, 1));
    expect(Object.keys(CEILING_W).filter((op) => !rows.some((r) => r.op === op))).toEqual([]);
    expect(Object.keys(CEILING).filter((op) => !rows.some((r) => r.op === op))).toEqual([]);
    for (const r of rows) if (CEILING[r.op] !== undefined) expect(r.bytes, r.op).toBeLessThanOrEqual(CEILING[r.op]);
    for (const r of rows) if (CEILING_W[r.op] !== undefined) expect(r.wbytes, `${r.op} (writes)`).toBeLessThanOrEqual(CEILING_W[r.op]);
  }, 600_000);
});
