// Teamwork Graph sync: every chain write pushes that punch item's record (and its unit, building, contractor and work
// order) to the graph as a Forge connector, so Rovo Search, Rovo Chat and any agent on the site can read the proof chain
// across buildings. The graph-memory action reads an item's record back for the agents; a failed push never blocks the chain.
// It is a no-op until a site admin connects SmartSnagFix in Atlassian Administration (Connected apps > Connections).
import { DONE_STATES, STATE_LABEL } from '../core/state';
import { stageStatuses } from '../core/gate';
import { tradeName } from '../core/scope';
import { unitWords } from '../core/property';
import type { ComebackStep } from '../core/comebacks';
import { retainageLine, type WoRetention } from '../core/retention';
import { approvalLines, batches, BILLING_GROUP, crossBuilding, graphIds, graphObjects, itemText, moneyLines, moneyObject, workOrderObject, type CrewDecision, type Decision, type GraphObject, type ItemFact, type MoneyFact, type WoItem } from '../core/graphMap';
import { billLabel } from '../core/runningBill';
import type { HeldLine } from '../core/vpTypes';
import type { LegalFlag } from '../core/legalTypes';
import type { AuditEntry, FixPlan, Procedure, Snag, StageRecord, Unit, WorkOrder } from '../core/types';
import type { Deps, Settings, Store } from './ports';
import { appendHops, hopState, hopsKey, isMoneyHop, HOPS_INDEX, type Hop, type HopUnit } from '../core/hops';
import { statusBucket } from '../core/state';

/** The last agent answers on an item as memory lines (agent name, day, its answer), newest last. */
export function agentNotes(hops: Hop[], max = AGENT_NOTES_MAX): Decision[] {
  return hops
    .filter((h) => h.agent !== 'person' && h.agent !== 'archie' && h.out?.text && !isMoneyHop(h))
    .slice(-max)
    .map((h) => ({ kind: 'agent_note' as const, by: h.agent[0].toUpperCase() + h.agent.slice(1), at: h.at, line: h.out!.text!.replace(/\s+/g, ' ').slice(0, 240) }));
}
const AGENT_NOTES_MAX = 6;
/** People's decisions on the record; the agents' notes are memory, not decisions. */
const decisionCount = (f: ItemFact) => (f.decisions ?? []).filter((d) => d.kind !== 'agent_note').length;

type Chain = { snag: Snag; plan?: FixPlan; records: StageRecord[]; procedure?: Procedure };
export type GraphConnection = { connectionId: string; name?: string; at: string };
/** decisions: decision lines on the item records. money: money records, counted only while the setting is on. */
export type GraphSyncStatus = { connected: boolean; items: number; contractors: number; decisions: number; money?: number; pending: number; lastAt?: string; lastError?: string; /** The setup page's picture: items in the graph per unit, and the floors each contractor's items sit on. */ units?: Record<string, number>; links?: { contractor: string; floors: number[] }[] };
export type GraphTopic = 'comebacks' | 'approvals' | 'money';

export const CONNECTION_KEY = 'twg:connection';
const ITEM_PREFIX = 'twg:item:';
const PENDING_KEY = 'twg:pending';
const SYNC_KEY = 'twg:sync';
const MONEY_PREFIX = 'twg:money:';
/** Decision lines kept on one item record, newest last. */
const DECISIONS_MAX = 60;
/** Items a retry picks up per call (the daily trigger runs it). */
const RETRY_MAX = 200;

export type GraphHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  /** Display names for actor ids: never an account id, email or phone. */
  names: (actors: string[], s: Settings) => Promise<Record<string, string>>;
  /** The pay app lines of these work orders as the bill check sees them (BillingDesk.heldLines). */
  heldLines?: (wos: WorkOrder[], s: Settings) => Promise<HeldLine[]>;
  /** Held lines and retainage per floor from one read of each work order (the money topic). */
  moneyAll?: (wos: WorkOrder[], s: Settings) => Promise<{ lines: HeldLine[]; retainage: WoRetention[] }>;
};

type Ctx = { units: Map<string, Unit>; wos: WorkOrder[]; steps: Record<string, ComebackStep>; procs: Procedure[]; s: Settings; site: string; home: string };

/** Every decision on an item, oldest first, with actor ids (named later). */
function decisionsOf(c: Chain, audit: AuditEntry[]): Decision[] {
  const noOf = new Map(stageStatuses(c).map((st) => [st.seq, st.step?.stepNo ?? st.seq]));
  const out: Decision[] = [];
  if (c.plan?.status === 'approved' && c.plan.approvedBy) out.push({ kind: 'plan_approved', by: c.plan.approvedBy, at: c.plan.approvedAt ?? '' });
  for (const r of c.records) {
    const step = noOf.get(r.seq) ?? r.seq;
    out.push({ kind: 'step_recorded', by: r.recordedBy, at: r.recordedAt, step });
    if (r.witnessBy) out.push({ kind: r.witnessDecision === 'rejected' ? 'step_witness_rejected' : 'step_witnessed', by: r.witnessBy, at: r.witnessAt ?? r.recordedAt, step });
    if (r.claimDecision && r.claimReviewedBy) out.push({ kind: r.claimDecision === 'accepted' ? 'claim_accepted' : 'claim_sent_back', by: r.claimReviewedBy, at: r.claimReviewedAt ?? r.recordedAt, step });
  }
  if (c.snag.signedBy) out.push({ kind: 'signed', by: c.snag.signedBy, at: c.snag.signedAt ?? '' });
  for (const e of audit) {
    const d = (e.detail ?? {}) as { missing?: number; steps?: { no: number; name?: string }[]; comeback?: string };
    if (e.action === 'close_refused') out.push({ kind: 'close_refused', by: e.actor, at: e.at, ...(d.steps?.length ? { missing: d.steps } : { missingCount: d.missing ?? 0 }) });
    if (e.action === 'recheck_not_fixed') out.push({ kind: 'recheck_comeback', by: e.actor, at: e.at, ...(d.comeback ? { comeback: d.comeback } : {}) });
  }
  return out.filter((d) => d.at).sort((a, b) => a.at.localeCompare(b.at)).slice(-DECISIONS_MAX);
}

/** The procedure flags on the version this item's plan pinned or earlier (as the issue panel shows them). */
export function itemFlags(c: { plan?: FixPlan; procedure?: Procedure }, flags: LegalFlag[]): LegalFlag[] {
  const version = Number(c.plan?.pageVersion);
  const id = c.procedure?.procedureId ?? c.plan?.procedureId;
  if (!id || !Number.isFinite(version)) return [];
  return flags.filter((f) => f.scope.kind === 'procedure' && f.scope.procedureId === id && f.scope.version <= version);
}
const flagActor = (f: LegalFlag) => (f.by === 'confluence-edit' ? f.author ?? f.by : f.by);
/** A flag and its acknowledgment as decision lines (actor ids, named later). */
const legalDecisions = (fs: LegalFlag[]): Decision[] =>
  fs.flatMap((f) => [
    { kind: 'legal_flag' as const, by: flagActor(f), at: f.at, line: f.line },
    ...(f.ack ? [{ kind: 'legal_ack' as const, by: f.ack.by, at: f.ack.at, line: `${f.cite}. ${f.ack.reason}` }] : []),
  ]);
const isOpen = (f: LegalFlag) => !f.closed && !f.ack;

export class GraphDesk {
  constructor(private h: GraphHost) {}

  private async connection(): Promise<GraphConnection | undefined> {
    if (!this.h.deps.graph) return undefined;
    const c = await this.h.store.getMeta<GraphConnection>(CONNECTION_KEY);
    return c?.connectionId ? c : undefined;
  }

  private async ctx(): Promise<Ctx> {
    const [units, wos, steps, procs, s, site] = await Promise.all([this.h.store.listUnits(), this.h.store.listWorkOrders(), this.h.store.getMeta<Record<string, ComebackStep>>('comebackSteps'), this.h.store.listProcedureCache(), this.h.store.getSettings(), this.h.deps.jira.siteUrl().catch(() => '')]);
    // The tower page first: a unit's record opens that unit, a contractor's that contractor (graphMap towerAt).
    const home = (await this.h.deps.towerUrl?.('').catch(() => undefined)) || (s.projectKey && (await this.h.deps.appPageUrl?.(s.projectKey).catch(() => undefined))) || site || 'https://www.atlassian.com';
    return { units: new Map(units.map((u) => [u.unitId, u])), wos, steps: steps ?? {}, procs, s, site, home };
  }

  private fact(c: Chain, x: Ctx, decisions: Decision[] = []): ItemFact {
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
      ...(decisions.length ? { decisions } : {}),
    };
  }

  /** Facts for these chains, with each item's decisions read from its audit log and named once for the batch. */
  private async factsOf(chains: Chain[], x: Ctx, notes = false): Promise<ItemFact[]> {
    const [audits, legal] = await Promise.all([Promise.all(chains.map((c) => this.h.store.listAudit(c.snag.issueKey))), this.h.store.getLegal().then((l) => l.flags).catch(() => [] as LegalFlag[])]);
    const flags = chains.map((c) => itemFlags(c, legal));
    const hops = notes ? await Promise.all(chains.map((c) => this.h.store.getMeta<Hop[]>(hopsKey(c.snag.issueKey)).catch(() => undefined))) : [];
    const ds = chains.map((c, i) => [...decisionsOf(c, audits[i]), ...legalDecisions(flags[i])].sort((a, b) => a.at.localeCompare(b.at)).slice(-DECISIONS_MAX));
    const names = await this.h.names([...new Set(ds.flat().map((d) => d.by))], x.s);
    const who = (by: string) => names[by] ?? (by === 'confluence-edit' ? 'a Confluence edit' : 'a teammate');
    // The agents' memory: what each agent last said about the item, so any agent (or Rovo Search) reads it back.
    return chains.map((c, i) => ({ ...this.fact(c, x, [...ds[i].map((d) => ({ ...d, by: who(d.by) })), ...agentNotes(hops[i] ?? [])]), ...(flags[i].some(isOpen) ? { legalOpen: true } : {}) }));
  }

  /** Facts for these items (every stored item when keys is absent). */
  /** notes: also the agents' last answers (the graph record and graph-memory), not the pattern reports. */
  async facts(keys?: string[], notes = false): Promise<{ facts: ItemFact[]; ctx: Ctx }> {
    const x = await this.ctx();
    const want = keys ?? (await this.h.store.listSnags()).map((s) => s.issueKey);
    const chains = (await Promise.all(want.map((k) => this.h.loadChain(k)))).filter((c): c is Chain => !!c);
    return { facts: await this.factsOf(chains, x, notes), ctx: x };
  }

  /** After a chain write (publishGate) or a refused close. One push for the item and its parents. */
  async chainChanged(c: Chain): Promise<void> {
    const conn = await this.connection();
    if (!conn) return;
    const x = await this.ctx();
    const r = await this.push(await this.factsOf([c], x, true), x, conn);
    if (r.pushed) await this.noteArchie(c).catch(() => undefined);
  }

  /** Archie's hop on the Agents lens: the item's record went into Teamwork Graph (one hop, the newest, per item). */
  private async noteArchie(c: Chain): Promise<void> {
    const key = c.snag.issueKey;
    const prev = ((await this.h.store.getMeta<HopUnit[]>(HOPS_INDEX)) ?? []).find((u) => u.issueKey === key);
    const hop: Hop = { agent: 'archie', at: this.h.now(), ranOn: 'forge', out: { text: `Filed ${key} in Teamwork Graph` } };
    await appendHops(this.h.store, key, [hop], { unitId: c.snag.unitId, state: hopState(statusBucket(c.snag.state)), ...(prev ? { who: prev.who, ...(prev.step ? { step: prev.step } : {}) } : {}) }, true);
  }

  /** A work order's crew evidence or pay apps changed: its record (and its money records, when on) go up again. */
  async workOrderChanged(woId: string): Promise<void> {
    const conn = await this.connection();
    if (!conn) return;
    const x = await this.ctx();
    const wo = x.wos.find((w) => w.woId === woId);
    if (!wo) return;
    const items: WoItem[] = (await this.h.store.listSnags()).filter((s) => s.woId === woId).map((s) => ({ issueKey: s.issueKey, woId: s.woId, done: DONE_STATES.includes(s.state), ...(s.comebackOf ? { comebackOf: s.comebackOf } : {}) }));
    const [{ crew, money }, legal] = await Promise.all([this.woExtras([wo], x), this.woLegal(x)]);
    const objects = [workOrderObject(wo, items, x.home, this.h.now(), crew.get(woId), legal.get(woId)), ...money.map((m) => moneyObject(m, x.home, this.h.now()))];
    const r = await this.send(conn.connectionId, objects);
    if (!('error' in r)) await this.noteMoney(money, r.rejected.map((j) => j.id));
  }

  /** QA's crew evidence reviews per work order, and (setting on) each pay app's money status. */
  private async woExtras(wos: WorkOrder[], x: Ctx): Promise<{ crew: Map<string, CrewDecision[]>; money: MoneyFact[]; retainage: WoRetention[] }> {
    const musters = await Promise.all(wos.map((w) => this.h.store.listMusters(w.woId)));
    const evs = musters.map((ms) => ms.flatMap((m) => (m.evidence ?? []).map((e) => ({ day: m.day, e }))));
    const names = await this.h.names([...new Set(evs.flat().flatMap(({ e }) => (e.review?.by ? [e.review.by] : [])))], x.s);
    const crew = new Map(wos.map((w, i) => [w.woId, evs[i].map(({ day, e }): CrewDecision => ({ day, status: e.status, by: e.review?.by ? names[e.review.by] ?? 'the site engineer' : '', at: e.review?.at ?? e.at }))]));
    if (!x.s.graphMoney || !this.h.heldLines) return { crew, money: [], retainage: [] };
    const [{ lines, retainage }, bills] = await Promise.all([this.h.moneyAll ? this.h.moneyAll(wos, x.s) : this.h.heldLines(wos, x.s).then((l) => ({ lines: l, retainage: [] as WoRetention[] })), Promise.all(wos.map((w) => this.h.store.listRunningBills(w.woId)))]);
    const certifiers = await this.h.names([...new Set(bills.flat().flatMap((b) => (b.certifiedBy ? [b.certifiedBy] : [])))], x.s);
    const money = wos.flatMap((w, i) => bills[i].map((b): MoneyFact => ({
      woId: w.woId, contractor: w.contractorName, trade: w.trade, tower: w.tower, billNo: b.billNo, label: billLabel(b.billNo), certified: b.status === 'certified',
      ...(b.certifiedBy ? { certifiedBy: certifiers[b.certifiedBy] ?? 'the approver', certifiedAt: b.certifiedAt } : {}),
      currency: b.currency || x.s.currency || 'USD',
      lines: lines.filter((l) => l.woId === w.woId && l.billNo === b.billNo).map((l) => ({ amount: l.amount, hold: l.hold, reasons: l.reasons })),
      // Days in the pay app's period whose crew evidence waits for QA.
      evidenceWaiting: new Set(evs[i].filter(({ day, e }) => e.status === 'waiting' && (!b.from || day >= b.from) && (!b.to || day <= b.to)).map(({ day }) => day)).size,
    })));
    return { crew, money, retainage };
  }

  /** Each work order's legal flags not closed, one line each: the cite and who acknowledged it. No amounts or percentages. */
  private async woLegal(x: Ctx): Promise<Map<string, string[]>> {
    const flags = (await this.h.store.getLegal().catch(() => undefined))?.flags.filter((f) => f.scope.kind === 'wo' && !f.closed) ?? [];
    if (!flags.length) return new Map();
    const names = await this.h.names([...new Set(flags.flatMap((f) => [f.by, ...(f.ack ? [f.ack.by] : [])]))], x.s);
    const out = new Map<string, string[]>();
    for (const f of flags) {
      const woId = f.scope.kind === 'wo' ? f.scope.woId : '';
      const state = f.ack ? `acknowledged by ${names[f.ack.by] ?? 'a teammate'} on ${f.ack.at.slice(0, 10)}` : f.gate ? 'open, release and certify held' : 'open';
      out.set(woId, [...(out.get(woId) ?? []), `Legal flag ${f.cite}, raised by ${names[f.by] ?? 'a teammate'} on ${f.at.slice(0, 10)}: ${state}.`]);
    }
    return out;
  }

  private async noteMoney(money: MoneyFact[], rejected: string[]): Promise<void> {
    const now = this.h.now();
    await Promise.all(money.filter((m) => !rejected.includes(graphIds.money(m.woId, m.billNo))).map((m) => this.h.store.putMeta(`${MONEY_PREFIX}${m.woId}#${m.billNo}`, { at: now })));
  }

  /**
   * The billing group in Teamwork Graph: its Jira members mapped to their accounts, then the group with them, so a
   * money record's GROUP permission resolves. Only while money records are on. Never throws.
   */
  async syncBillingGroup(): Promise<void> {
    const conn = await this.connection();
    const s = await this.h.store.getSettings();
    if (!conn || !s.graphMoney) return;
    try {
      const ids = await this.h.deps.jira.groupMembers(BILLING_GROUP);
      if (!ids) return console.warn(`twg: Jira group ${BILLING_GROUP} is missing; money records stay unreadable until a site admin creates it`);
      for (const part of batches(ids)) await this.h.deps.graph!.mapUsers(conn.connectionId, part, this.h.now());
      await this.h.deps.graph!.setGroup(conn.connectionId, BILLING_GROUP, 'SmartSnagFix billing', ids);
    } catch (e) {
      console.warn(`twg billing group sync failed: ${String(e).slice(0, 300)}`);
    }
  }

  /** Push these items (the demo seed, Sync now, the daily retry), in batches of 100 objects. */
  async syncKeys(keys?: string[]): Promise<{ pushed: number; failed: number }> {
    if (!(await this.connection())) return { pushed: 0, failed: 0 };
    if (!keys) await this.syncBillingGroup();
    const { facts, ctx } = await this.facts(keys, true);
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

  /** An item to push with the daily retry, when the graph is connected: what an agent said, off the answer's path. */
  async later(issueKey: string): Promise<void> {
    if (await this.connection()) await this.queue([issueKey]);
  }

  /** Items left for the daily retry (a first push that ran out of time). */
  async queue(keys: string[]): Promise<void> {
    if (!keys.length) return;
    const pending = (await this.h.store.getMeta<string[]>(PENDING_KEY)) ?? [];
    await this.h.store.putMeta(PENDING_KEY, [...new Set([...pending, ...keys])]);
  }

  /** The daily trigger: items whose push failed earlier. */
  async retryPending(): Promise<void> {
    // Billing group changes in Jira reach the graph once a day.
    await this.syncBillingGroup();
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
    const legal = await this.woLegal(x);
    for (const group of batches(facts, 20)) {
      const { crew, money } = await this.woExtras(x.wos.filter((w) => group.some((f) => f.woId === w.woId)), x);
      const objects = [...graphObjects({ items: group, units, workOrders: x.wos, woItems, home: x.home, now, crew, legal }), ...money.map((m) => moneyObject(m, x.home, now))];
      const rejected = new Set<string>();
      let sent = true;
      for (const part of batches<GraphObject>(objects)) {
        const r = await this.send(conn.connectionId, part);
        if ('error' in r) { sent = false; lastError = r.error; break; }
        for (const j of r.rejected) { rejected.add(j.id); lastError = `${j.id}: ${j.why}`; }
      }
      const went = group.filter((f) => sent && !rejected.has(graphIds.item(f.issueKey)));
      for (const f of group) if (!went.includes(f)) failed.push(f.issueKey);
      await Promise.all([
        ...went.map((f) => this.h.store.putMeta(`${ITEM_PREFIX}${f.issueKey}`, { at: now, ...(f.contractor ? { contractor: f.contractor } : {}), building: f.building, unit: f.unitId, ...(decisionCount(f) ? { decisions: decisionCount(f) } : {}) })),
        sent ? this.noteMoney(money, [...rejected]) : undefined,
      ]);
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
    // One round: the connection is read beside the rest (the setup page's first paint waits on this line).
    const [conn, items, pending, sync, s] = await Promise.all([this.connection(),this.h.store.listMeta<{ contractor?: string; decisions?: number; unit?: string }>(ITEM_PREFIX), this.h.store.getMeta<string[]>(PENDING_KEY), this.h.store.getMeta<{ at: string; error?: string }>(SYNC_KEY), this.h.store.getSettings()]);
    const units: Record<string, number> = {};
    const floors = new Map<string, Set<number>>();
    for (const i of items) {
      // Each record keeps its unit (records pushed before 21 Dec have none until the next sync), so no item list is read.
      const u = i.value.unit;
      if (!u) continue;
      units[u] = (units[u] ?? 0) + 1;
      const f = Number(u.split('-')[1]);
      if (i.value.contractor && Number.isFinite(f)) floors.set(i.value.contractor, (floors.get(i.value.contractor) ?? new Set()).add(f));
    }
    return {
      units,
      links: [...floors].map(([contractor, f]) => ({ contractor, floors: [...f].sort((a, b) => a - b) })).sort((a, b) => a.contractor.localeCompare(b.contractor)),
      connected: !!conn,
      items: items.length,
      contractors: new Set(items.map((i) => i.value.contractor).filter(Boolean)).size,
      decisions: items.reduce((n, i) => n + (i.value.decisions ?? 0), 0),
      ...(s.graphMoney ? { money: (await this.h.store.listMeta(MONEY_PREFIX)).length } : {}),
      pending: pending?.length ?? 0,
      ...(sync?.at ? { lastAt: sync.at } : {}),
      ...(sync?.error ? { lastError: sync.error } : {}),
    };
  }

  /**
   * graph-memory: what the team and the agents already decided and said about one item, read back from its Teamwork
   * Graph record. Until the connector is connected (or when the read fails) the same record is built from SmartSnagFix,
   * and the answer says which.
   */
  async recall(issueKey: string): Promise<{ issueKey: string; source: 'teamwork-graph' | 'smartsnagfix'; lines: string[]; note?: string }> {
    const conn = await this.connection();
    let note: string | undefined;
    if (conn && this.h.deps.graph?.getDocuments) {
      try {
        // An agent answer queued off the answer path (later) goes up first, so memory is never a day behind.
        const pending = (await this.h.store.getMeta<string[]>(PENDING_KEY)) ?? [];
        if (pending.includes(issueKey) && !(await this.syncKeys([issueKey])).failed) await this.h.store.putMeta(PENDING_KEY, pending.filter((k) => k !== issueKey));
        const [doc] = await this.h.deps.graph.getDocuments(conn.connectionId, [graphIds.item(issueKey)]);
        if (doc?.text) return { issueKey, source: 'teamwork-graph', lines: doc.text.split('\n').filter(Boolean) };
        note = 'Not in Teamwork Graph yet; read from SmartSnagFix.';
      } catch (e) {
        console.warn(`twg recall failed: ${String(e).slice(0, 300)}`);
        note = 'Teamwork Graph did not answer; read from SmartSnagFix.';
      }
    }
    const { facts } = await this.facts([issueKey], true);
    if (!facts[0]) return { issueKey, source: 'smartsnagfix', lines: [], note: 'No such punch item.' };
    return { issueKey, source: 'smartsnagfix', lines: itemText(facts[0]).split('\n'), note: note ?? 'Not connected to Teamwork Graph yet; read from SmartSnagFix.' };
  }

  /** graph-patterns: the cross-building view over the same facts the graph holds. */
  // shortcut: reads every item's chain per call (fine for a few hundred items); keep a facts snapshot when a site grows past that.
  async patterns(filter: { trade?: string; contractor?: string }, topic: GraphTopic = 'comebacks') {
    const st = await this.status();
    const inTeamworkGraph = !st.connected
      ? 'Not connected to Teamwork Graph yet: a site admin connects SmartSnagFix in Atlassian Administration, Connected apps, Connections.'
      : topic === 'money'
        ? st.money !== undefined ? `${st.money} money records are in Teamwork Graph, readable by the ${BILLING_GROUP} group only.` : 'Money records are not in Teamwork Graph; this answer comes from SmartSnagFix.'
        : `${st.items} items, ${st.contractors} contractors and ${st.decisions} decisions are in Teamwork Graph; Rovo Search finds each item record by its Jira key.`;
    if (topic === 'money') {
      const ctx = await this.ctx();
      const wos = ctx.wos.filter((w) => !filter.contractor || w.contractorName.toLowerCase().includes(filter.contractor.trim().toLowerCase()));
      const { money, retainage } = await this.woExtras(wos, { ...ctx, s: { ...ctx.s, graphMoney: true } });
      const t = filter.trade?.trim().toLowerCase();
      const retained = retainage.filter((r) => !t || r.trade.toLowerCase().includes(t)).map(retainageLine);
      return { topic, answer: [...moneyLines(money, filter), ...retained, inTeamworkGraph], inTeamworkGraph, rule: 'Held money per pay app as the pay app check found it, and retainage per floor from certified pay apps, no rates or unit prices. The approver certifies and releases.' };
    }
    const { facts } = await this.facts();
    const buildings = [...new Set(facts.map((f) => f.building))].length;
    if (topic === 'approvals') return { topic, answer: [...approvalLines(facts, filter), inTeamworkGraph], buildings, inTeamworkGraph, rule: 'Decisions as recorded in SmartSnagFix, people by display name. Counts only, no ranking.' };
    const groups = crossBuilding(facts, filter);
    const what = [filter.trade, filter.contractor].filter(Boolean).join(', ');
    return {
      topic,
      /** What the agent quotes, one line each, unchanged. */
      answer: [...(groups.length ? groups.flatMap((g) => g.lines) : [`No items found${what ? ` for ${what}` : ''} in any building.`]), inTeamworkGraph],
      groups,
      buildings,
      inTeamworkGraph,
      rule: 'Comebacks count against the contractor who fixed the original item, by fixed rules. Counts only, no ranking.',
    };
  }
}
