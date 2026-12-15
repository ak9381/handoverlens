// Teamwork Graph sync: every chain write pushes that punch item's record (and its unit, building, contractor and work
// order) to the graph as a Forge connector, so Rovo Search, Rovo Chat and any agent on the site can read the proof chain
// across buildings. Output only: nothing in the app reads the graph back, and a failed push never blocks the chain.
// It is a no-op until a site admin connects SmartSnagFix in Atlassian Administration (Connected apps > Connections).
import { DONE_STATES, STATE_LABEL } from '../core/state';
import { stageStatuses } from '../core/gate';
import { tradeName } from '../core/scope';
import { unitWords } from '../core/property';
import type { ComebackStep } from '../core/comebacks';
import { batches, crossBuilding, graphIds, graphObjects, type GraphObject, type ItemFact, type WoItem } from '../core/graphMap';
import type { FixPlan, Procedure, Snag, StageRecord, Unit, WorkOrder } from '../core/types';
import type { Deps, Settings, Store } from './ports';

type Chain = { snag: Snag; plan?: FixPlan; records: StageRecord[]; procedure?: Procedure };
export type GraphConnection = { connectionId: string; name?: string; at: string };
export type GraphSyncStatus = { connected: boolean; items: number; contractors: number; pending: number; lastAt?: string; lastError?: string };

export const CONNECTION_KEY = 'twg:connection';
const ITEM_PREFIX = 'twg:item:';
const PENDING_KEY = 'twg:pending';
const SYNC_KEY = 'twg:sync';
/** Items a retry picks up per call (the daily trigger runs it). */
const RETRY_MAX = 200;

export type GraphHost = { deps: Deps; store: Store; now: () => string; loadChain: (issueKey: string) => Promise<Chain | undefined> };

type Ctx = { units: Map<string, Unit>; wos: WorkOrder[]; steps: Record<string, ComebackStep>; procs: Procedure[]; s: Settings; site: string; home: string };

export class GraphDesk {
  constructor(private h: GraphHost) {}

  private async connection(): Promise<GraphConnection | undefined> {
    if (!this.h.deps.graph) return undefined;
    const c = await this.h.store.getMeta<GraphConnection>(CONNECTION_KEY);
    return c?.connectionId ? c : undefined;
  }

  private async ctx(): Promise<Ctx> {
    const [units, wos, steps, procs, s, site] = await Promise.all([this.h.store.listUnits(), this.h.store.listWorkOrders(), this.h.store.getMeta<Record<string, ComebackStep>>('comebackSteps'), this.h.store.listProcedureCache(), this.h.store.getSettings(), this.h.deps.jira.siteUrl().catch(() => '')]);
    const home = (s.projectKey && (await this.h.deps.appPageUrl?.(s.projectKey).catch(() => undefined))) || site || 'https://www.atlassian.com';
    return { units: new Map(units.map((u) => [u.unitId, u])), wos, steps: steps ?? {}, procs, s, site, home };
  }

  private fact(c: Chain, x: Ctx): ItemFact {
    const sn = c.snag;
    const wo = x.wos.find((w) => w.woId === sn.woId);
    const unit = x.units.get(sn.unitId);
    const cb = x.steps[sn.issueKey];
    const cbProc = cb ? x.procs.find((p) => p.procedureId === cb.stepId.split('#')[0]) : undefined;
    const cbStep = cbProc?.steps.find((st) => st.stepId === cb!.stepId);
    return {
      issueKey: sn.issueKey,
      link: `${x.site}/browse/${sn.issueKey}`,
      building: unit?.tower ?? sn.unitId.split('-')[0],
      unitId: sn.unitId,
      unitLabel: unitWords(unit, sn.unitId, x.s.property),
      room: sn.room,
      trade: wo?.trade ?? tradeName(String(sn.discipline)),
      contractor: sn.pick?.contractor ?? wo?.contractorName,
      woId: sn.woId || undefined,
      stateLabel: STATE_LABEL[sn.state] ?? sn.state,
      done: DONE_STATES.includes(sn.state),
      ...(c.procedure ? { procedure: { id: c.procedure.procedureId, title: c.procedure.title, url: c.procedure.url } } : {}),
      steps: stageStatuses(c).map((st) => ({ no: st.step?.stepNo ?? st.seq, name: st.step?.name ?? st.stepId, proven: st.status === 'verified' })),
      ...(sn.comebackOf ? { comebackOf: sn.comebackOf } : {}),
      ...(sn.cameBackAs ? { cameBackAs: sn.cameBackAs } : {}),
      ...(cb ? { failedStep: { no: cbStep?.stepNo ?? (Number(cb.stepId.split('#')[1]) || undefined), name: cbStep?.name, procedure: cbProc?.procedureId } } : {}),
      raisedAt: sn.raisedAt,
    };
  }

  /** Facts for these items (every stored item when keys is absent). */
  async facts(keys?: string[]): Promise<{ facts: ItemFact[]; ctx: Ctx }> {
    const x = await this.ctx();
    const want = keys ?? (await this.h.store.listSnags()).map((s) => s.issueKey);
    const chains = await Promise.all(want.map((k) => this.h.loadChain(k)));
    return { facts: chains.filter((c): c is Chain => !!c).map((c) => this.fact(c, x)), ctx: x };
  }

  /** After a chain write (publishGate). One push for the item and its parents. */
  async chainChanged(c: Chain): Promise<void> {
    const conn = await this.connection();
    if (!conn) return;
    const x = await this.ctx();
    await this.push([this.fact(c, x)], x, conn);
  }

  /** Push these items (the demo seed, Sync now, the daily retry), in batches of 100 objects. */
  async syncKeys(keys?: string[]): Promise<{ pushed: number; failed: number }> {
    if (!(await this.connection())) return { pushed: 0, failed: 0 };
    const { facts, ctx } = await this.facts(keys);
    return this.push(facts, ctx);
  }

  /** A punch item deleted in Jira: its record leaves the graph and the retry list. Never throws. */
  async removeItem(issueKey: string): Promise<void> {
    const [conn, pending] = await Promise.all([this.connection(), this.h.store.getMeta<string[]>(PENDING_KEY)]);
    await Promise.all([
      this.h.store.deleteMeta(`${ITEM_PREFIX}${issueKey}`),
      pending?.includes(issueKey) ? this.h.store.putMeta(PENDING_KEY, pending.filter((k) => k !== issueKey)) : undefined,
      conn ? this.h.deps.graph!.deleteObjects(conn.connectionId, [graphIds.item(issueKey)]).catch((e) => console.warn(`twg delete ${issueKey} failed: ${String(e).slice(0, 300)}`)) : undefined,
    ]);
  }

  /** The issue keys of every item record SmartSnagFix put in the graph. */
  async itemKeys(): Promise<string[]> {
    return (await this.h.store.listMeta(ITEM_PREFIX)).map((m) => m.key.slice(ITEM_PREFIX.length));
  }

  /** Every punch item in keys (or stored) with no record here is pushed: a reset ends with each item in the graph. */
  async syncMissing(keys: string[] = []): Promise<{ pushed: number; failed: number }> {
    if (!(await this.connection())) return { pushed: 0, failed: 0 };
    const have = new Set(await this.itemKeys());
    const want = [...new Set([...(await this.h.store.listSnags()).map((s) => s.issueKey), ...keys])].filter((k) => !have.has(k));
    return want.length ? this.syncKeys(want) : { pushed: 0, failed: 0 };
  }

  /** The daily trigger: items whose push failed earlier. */
  async retryPending(): Promise<void> {
    const pending = (await this.h.store.getMeta<string[]>(PENDING_KEY)) ?? [];
    if (!pending.length || !(await this.connection())) return;
    await this.h.store.putMeta(PENDING_KEY, pending.slice(RETRY_MAX));
    await this.syncKeys(pending.slice(0, RETRY_MAX));
  }

  /** known: the connection the caller just read (a chain write), so it is not read again. */
  private async push(facts: ItemFact[], x: Ctx, known?: GraphConnection): Promise<{ pushed: number; failed: number }> {
    const conn = known ?? (await this.connection());
    if (!conn || !facts.length) return { pushed: 0, failed: 0 };
    const now = this.h.now();
    // The retry list is read with the items, so the bookkeeping after the push is one round of writes.
    const [all, pendingBefore] = await Promise.all([this.h.store.listSnags(), this.h.store.getMeta<string[]>(PENDING_KEY)]);
    const woItems: WoItem[] = all.map((s) => ({ issueKey: s.issueKey, woId: s.woId, done: DONE_STATES.includes(s.state), ...(s.comebackOf ? { comebackOf: s.comebackOf } : {}) }));
    const units = new Map([...x.units].map(([id, u]) => [id, { unit: u, label: unitWords(u, id, x.s.property) }]));
    // Small batches of items keep each item with its parents in one call (parents are pushed again: upsert).
    let pushed = 0;
    const failed: string[] = [];
    let lastError: string | undefined;
    for (const group of batches(facts, 20)) {
      const objects = graphObjects({ items: group, units, workOrders: x.wos, woItems, home: x.home, now });
      const rejected = new Set<string>();
      let sent = true;
      for (const part of batches<GraphObject>(objects)) {
        const r = await this.send(conn.connectionId, part);
        if ('error' in r) { sent = false; lastError = r.error; break; }
        for (const j of r.rejected) { rejected.add(j.id); lastError = `${j.id}: ${j.why}`; }
      }
      const went = group.filter((f) => sent && !rejected.has(graphIds.item(f.issueKey)));
      for (const f of group) if (!went.includes(f)) failed.push(f.issueKey);
      await Promise.all(went.map((f) => this.h.store.putMeta(`${ITEM_PREFIX}${f.issueKey}`, { at: now, ...(f.contractor ? { contractor: f.contractor } : {}), building: f.building })));
      pushed += went.length;
    }
    // Items that went in leave the retry list; items that failed join it.
    const pending = pendingBefore ?? [];
    const sentNow = new Set(facts.map((f) => f.issueKey).filter((k) => !failed.includes(k)));
    const next = [...new Set([...pending.filter((k) => !sentNow.has(k)), ...failed])].slice(0, 1000);
    await Promise.all([
      next.length !== pending.length || failed.length ? this.h.store.putMeta(PENDING_KEY, next) : undefined,
      this.h.store.putMeta(SYNC_KEY, { at: now, ...(lastError ? { error: lastError.slice(0, 300) } : {}) }),
    ]);
    return { pushed, failed: failed.length };
  }

  /** One retry on a network or server error; a rejected object is not retried (its data would be refused again). */
  private async send(connectionId: string, objects: GraphObject[]): Promise<{ rejected: { id: string; why: string }[] } | { error: string }> {
    let last = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.h.deps.graph!.setObjects(connectionId, objects);
      } catch (e) {
        last = e instanceof Error ? e.message : String(e);
        console.warn(`twg push attempt ${attempt + 1} failed: ${last.slice(0, 400)}`);
      }
    }
    return { error: last };
  }

  async status(): Promise<GraphSyncStatus> {
    const conn = await this.connection();
    const [items, pending, sync] = await Promise.all([this.h.store.listMeta<{ contractor?: string }>(ITEM_PREFIX), this.h.store.getMeta<string[]>(PENDING_KEY), this.h.store.getMeta<{ at: string; error?: string }>(SYNC_KEY)]);
    return {
      connected: !!conn,
      items: items.length,
      contractors: new Set(items.map((i) => i.value.contractor).filter(Boolean)).size,
      pending: pending?.length ?? 0,
      ...(sync?.at ? { lastAt: sync.at } : {}),
      ...(sync?.error ? { lastError: sync.error } : {}),
    };
  }

  /** graph-patterns: the cross-building view over the same facts the graph holds. */
  // shortcut: reads every item's chain per call (fine for a few hundred items); keep a facts snapshot when a site grows past that.
  async patterns(filter: { trade?: string; contractor?: string }) {
    const { facts } = await this.facts();
    const st = await this.status();
    const groups = crossBuilding(facts, filter);
    const inTeamworkGraph = st.connected ? `${st.items} items and ${st.contractors} contractors are in Teamwork Graph; Rovo Search finds each item record by its Jira key.` : 'Not connected to Teamwork Graph yet: a site admin connects SmartSnagFix in Atlassian Administration, Connected apps, Connections.';
    const what = [filter.trade, filter.contractor].filter(Boolean).join(', ');
    return {
      /** What the agent quotes, one line each, unchanged. */
      answer: [...(groups.length ? groups.flatMap((g) => g.lines) : [`No items found${what ? ` for ${what}` : ''} in any building.`]), inTeamworkGraph],
      groups,
      buildings: [...new Set(facts.map((f) => f.building))].length,
      inTeamworkGraph,
      rule: 'Comebacks count against the contractor who fixed the original item, by fixed rules. Counts only, no ranking.',
    };
  }
}
