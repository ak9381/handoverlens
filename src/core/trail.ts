// The item trail, the contractor roll-up and the VP numbers: counted from stored punch items, causes, steps, decisions
// and pay app lines only. No model, no ranking. Every number carries the keys (or pay app lines) behind it.
// Pure, no Forge imports.
import type { FixPlan, PayerDraft, Rca, Snag, StageRecord, WorkOrder } from './types';
import { CAUSE_CLASSES } from './types';
import type { ComebackStep } from './comebacks';
import { comebackRate } from './scorecard';
import { money } from './bill';
import { siteDay } from './muster';
import { statusBucket } from './state';
import type { CauseBucket, Cited, GateAtClose, HeldLine, Opened, Rollup, StepGroup, Trail, TrailItem, VpNumbers, Rework } from './vpTypes';

export type ItemFacts = {
  snag: Snag;
  rca?: Rca;
  plan?: FixPlan;
  records: StageRecord[];
  payer?: PayerDraft;
  /** The step QA marked as failed when this item came back. */
  failed?: ComebackStep;
  stepName: (procedureId: string, version: string, stepId: string) => { stepNo: number; name: string; evidence?: string; photoOnly?: boolean } | undefined;
  /** Steps verified, and the plan's steps. */
  proven: number;
  total: number;
};
/** weekFrom, weekTo: site days (YYYY-MM-DD). overdue: the keys the due rules found late. */
export type VpInput = { facts: ItemFacts[]; wos: WorkOrder[]; lines: HeldLine[]; overdue: Set<string>; now: string; weekFrom: string; weekTo: string; currency: string; timeZone?: string; /** Back-charge ledger prices by item (src/core/ledger.ts), for a return visit with no pay app line yet. */ rulePrices?: Record<string, number>; /** Approved procedure changes: the procedure and when the approver approved it. */ changes?: { procedureId: string; decidedAt: string }[] };

export const VP_NOTE =
  "Counted from punch items, causes, steps, decisions and pay app lines stored in SmartSnagFix. An item that came back counts against the contractor who fixed the first visit. Under 30 closed items the rate is a count. Money held is the hold on pay app lines; on a bill not yet certified it is SmartSnagFix's recommendation.";

const isLive = (s: Snag) => s.triage !== 'pending' && s.triage !== 'rejected';
const isClosed = (s: Snag) => s.state === 'closed' || s.state === 'signed';
const cited = (sources: string[], text = String(sources.length)): Cited => ({ n: sources.length, text, sources });
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
export const lineRef = (l: HeldLine) => `${l.woId} ${l.label} line ${l.lineNo}`;
const sum = (xs: number[]) => Number(xs.reduce((n, x) => n + x, 0).toFixed(2));

/** Money held on these lines; "no pay app" when there are none. Recommended while any line is not certified. */
function heldOf(lines: HeldLine[], currency: string): Cited & { recommended: boolean } {
  const n = sum(lines.map((l) => l.hold));
  return { n, text: lines.length ? money(n, currency) : 'no pay app yet', sources: lines.filter((l) => l.hold > 0).map(lineRef), recommended: lines.some((l) => !l.certified) };
}

/** "5 of 8": the items that came back, of the items proven, so the number says what it counts. */
const comebackText = (n: number, closed: number) => (closed ? `${n} of ${closed}` : String(n));

function opened(s: Snag): Opened {
  const base = { by: s.raisedBy, at: s.raisedAt };
  if (s.comebackOf) return { kind: 'comeback', of: s.comebackOf, ...base };
  return { kind: s.source === 'tenant' ? 'owner' : s.source === 'field' ? 'field' : 'qa', ...base };
}

/** Comebacks of closed items (wherever QA routed them), and the closed items with none: proven first time. */
function provenAndComebacks(closed: ItemFacts[], live: ItemFacts[]) {
  const fixed = new Set(closed.map((f) => f.snag.issueKey));
  const comebacks = live.filter((f) => f.snag.comebackOf && fixed.has(f.snag.comebackOf));
  const back = new Set(comebacks.map((f) => f.snag.comebackOf));
  // A re-check that sent the work back before it was signed takes it off "proven first time" too.
  const first = closed.filter((f) => !back.has(f.snag.issueKey) && !f.snag.recheckAt).map((f) => f.snag.issueKey);
  return {
    provenFirstTime: cited(first, closed.length ? `${first.length} of ${closed.length}` : 'none proven yet'),
    comebacks: cited(comebacks.map((f) => f.snag.issueKey), comebackText(comebacks.length, closed.length)),
    comebackFacts: comebacks,
  };
}

/** The failed step on a comeback, named from the procedure version the first visit's plan pinned. */
function failedStep(f: ItemFacts, byKey: Map<string, ItemFacts>): TrailItem['failedStep'] {
  if (!f.failed) return undefined;
  const procedureId = f.failed.stepId.split('#')[0];
  const version = byKey.get(f.snag.comebackOf ?? '')?.plan?.pageVersion ?? '';
  const named = f.stepName(procedureId, version, f.failed.stepId);
  return { procedureId, version, stepNo: named?.stepNo ?? Number(f.failed.stepId.split('#')[1]), stepName: named?.name ?? '', ...(named?.evidence ? { evidence: named.evidence } : {}), ...(named?.photoOnly ? { photoOnly: true } : {}), note: f.failed.note, ...(f.failed.by ? { by: f.failed.by } : {}) };
}

function trailItem(f: ItemFacts, input: VpInput, byKey: Map<string, ItemFacts>, children: Map<string, string[]>): TrailItem {
  const s = f.snag;
  const wo = input.wos.find((w) => w.woId === s.woId);
  const recs = f.records.filter((r) => !r.superseded);
  const lines = input.lines.filter((l) => l.issueKey === s.issueKey);
  const crews = recs.flatMap((r) => (r.crew !== undefined ? [r.crew] : []));
  const fs = failedStep(f, byKey);
  return {
    issueKey: s.issueKey,
    unitId: s.unitId,
    room: s.room,
    state: s.state,
    opened: opened(s),
    cause: f.rca ? { cause: f.rca.causeClass, status: f.rca.status, ...(f.rca.causedByWo ? { causedByWo: f.rca.causedByWo } : {}), recordedBy: f.rca.recordedBy, ...(f.rca.confirmedBy ? { confirmedBy: f.rca.confirmedBy } : {}) } : { cause: 'not_recorded' },
    ...(f.plan ? { procedure: { procedureId: f.plan.procedureId, version: f.plan.pageVersion, proven: f.proven, total: f.total } } : {}),
    ...(fs ? { failedStep: fs } : {}),
    contractor: wo?.contractorName ?? 'Unassigned',
    woId: s.woId,
    crew: uniq(recs.map((r) => r.recordedBy)),
    ...(crews.length ? { crewMax: Math.max(...crews) } : {}),
    checkers: uniq([...recs.flatMap((r) => [r.witnessBy, r.headcountBy, r.claimReviewedBy, r.measuredBy]), s.signedBy]),
    lines,
    held: sum(lines.map((l) => l.hold)),
    ...(f.payer ? { payer: { kind: f.payer.payerKind, status: f.payer.status } } : {}),
    ...(s.comebackOf ? { comebackOf: s.comebackOf } : {}),
    comebacks: children.get(s.issueKey) ?? [],
    ...(s.comebackOf && !byKey.has(s.comebackOf) ? { missingOriginal: true } : {}),
  };
}

/**
 * The chain an item is part of: back to the first visit, then every comeback after it, first visit on top. A missing
 * first visit stops the walk (missingOriginal); a cycle stops it too, never loops.
 */
export function itemTrail(focus: string, input: VpInput): Trail | undefined {
  // The item asked about is always on its own trail, even while it waits on triage.
  const live = input.facts.filter((f) => isLive(f.snag) || f.snag.issueKey === focus);
  const byKey = new Map(live.map((f) => [f.snag.issueKey, f]));
  if (!byKey.has(focus)) return undefined;
  const children = new Map<string, string[]>();
  for (const f of [...live].sort((a, b) => a.snag.raisedAt.localeCompare(b.snag.raisedAt))) {
    const of = f.snag.comebackOf;
    if (of) children.set(of, [...(children.get(of) ?? []), f.snag.issueKey]);
  }
  let root = focus;
  const back = new Set([root]);
  for (let of = byKey.get(root)!.snag.comebackOf; of && byKey.has(of) && !back.has(of); of = byKey.get(of)!.snag.comebackOf) {
    root = of;
    back.add(of);
  }
  const order: string[] = [];
  const seen = new Set<string>();
  for (let queue = [root]; queue.length; ) {
    const k = queue.shift()!;
    if (seen.has(k)) continue;
    seen.add(k);
    order.push(k);
    queue = [...queue, ...(children.get(k) ?? [])];
  }
  const items = order.map((k) => trailItem(byKey.get(k)!, input, byKey, children));
  const lines = items.flatMap((i) => i.lines);
  const held = heldOf(lines, input.currency);
  return { focus, items, held: { n: held.n, text: money(held.n, input.currency), sources: held.sources }, currency: input.currency };
}

/** Comebacks by the step QA marked as failed: biggest group first, keys in the order given. */
function byStep(comebacks: ItemFacts[], byKey: Map<string, ItemFacts>): StepGroup[] {
  const groups = new Map<string, StepGroup>();
  for (const f of comebacks) {
    const fs = failedStep(f, byKey);
    if (!fs) continue;
    const k = `${fs.procedureId}|${fs.stepNo}`;
    const g = groups.get(k) ?? { procedureId: fs.procedureId, stepNo: fs.stepNo, stepName: fs.stepName, ...(fs.evidence ? { evidence: fs.evidence } : {}), ...(fs.photoOnly ? { photoOnly: true } : {}), keys: [] };
    g.keys.push(f.snag.issueKey);
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => b.keys.length - a.keys.length || a.procedureId.localeCompare(b.procedureId) || a.stepNo - b.stepNo);
}

/** Confirmed causes by class; recorded or returned and not yet confirmed: waiting; none: not recorded. */
function causes(mine: ItemFacts[]): CauseBucket[] {
  const bucket = (f: ItemFacts): CauseBucket['cause'] => (!f.rca ? 'not_recorded' : f.rca.status === 'confirmed' ? f.rca.causeClass : 'waiting');
  const order: CauseBucket['cause'][] = [...CAUSE_CLASSES, 'waiting', 'not_recorded'];
  return order.map((cause) => ({ cause, keys: mine.filter((f) => bucket(f) === cause).map((f) => f.snag.issueKey) })).filter((b) => b.keys.length);
}

/** One roll-up per contractor and trade (its work orders together), in work order order, like the scorecards. */
/** The building an item is in: the first part of its unit id (A-12-1204). */
const bldg = (f: ItemFacts) => f.snag.unitId.split('-')[0];

export function rollups(input: VpInput): Rollup[] {
  const live = input.facts.filter((f) => isLive(f.snag));
  const byKey = new Map(live.map((f) => [f.snag.issueKey, f]));
  const groups = new Map<string, WorkOrder[]>();
  for (const w of input.wos) {
    const k = `${w.contractorName}|${w.discipline}`;
    groups.set(k, [...(groups.get(k) ?? []), w]);
  }
  return [...groups.values()].map((list) => {
    const ids = new Set(list.map((w) => w.woId));
    const mine = live.filter((f) => ids.has(f.snag.woId));
    const closed = mine.filter((f) => isClosed(f.snag));
    const pc = provenAndComebacks(closed, live);
    const payers = new Map<string, Rollup['payers'][number]>();
    for (const f of mine) {
      if (!f.payer) continue;
      const k = `${f.payer.payerKind}|${f.payer.status}`;
      const p = payers.get(k) ?? { kind: f.payer.payerKind, status: f.payer.status, keys: [] };
      p.keys.push(f.snag.issueKey);
      payers.set(k, p);
    }
    return {
      contractor: list[0].contractorName,
      trade: list[0].trade,
      woIds: list.map((w) => w.woId),
      items: cited(mine.map((f) => f.snag.issueKey)),
      closed: cited(closed.map((f) => f.snag.issueKey)),
      provenFirstTime: pc.provenFirstTime,
      comebacks: pc.comebacks,
      byStep: byStep(pc.comebackFacts, byKey),
      causes: causes(mine),
      held: heldOf(input.lines.filter((l) => ids.has(l.woId)), input.currency),
      payers: [...payers.values()],
      buildings: [...new Set(mine.map(bldg))].sort().map((b) => ({ building: b, items: mine.filter((f) => bldg(f) === b).map((f) => f.snag.issueKey), comebacks: pc.comebackFacts.filter((f) => bldg(f) === b).map((f) => f.snag.issueKey) })),
    };
  });
}

/** Fewer closed items than this and the VP's reopen rate is a count ("5 of 8 so far"), never a percent (compete review B: 10 was too few). */
export const VP_SMALL_N = 30;

export const REWORK_BASIS = 'Rework dollars are the pay app lines billed on first visits that came back and on their return visits. A return visit with no pay app line yet counts at its back-charge rule price.';

/**
 * The VP headline. Reopen rate: closed items that came back, out of all closed items (each counted once, however many
 * times it came back). Rework dollars per trade: what was billed on a first visit that came back and on its return
 * visit, under the trade of the work order that billed it; a return visit not billed yet counts at the ledger's rule
 * price under the trade that fixes it. Nothing is estimated: an item with neither adds no dollars.
 */
export function rework(input: VpInput): Rework {
  const live = input.facts.filter((f) => isLive(f.snag));
  const byKey = new Map(live.map((f) => [f.snag.issueKey, f]));
  const closed = live.filter((f) => isClosed(f.snag));
  const comebacks = live.filter((f) => f.snag.comebackOf && byKey.has(f.snag.comebackOf));
  const firsts = new Set(comebacks.map((f) => f.snag.comebackOf!));
  const reopened = closed.filter((f) => firsts.has(f.snag.issueKey)).map((f) => f.snag.issueKey);
  const gate = gateAtClose(closed.filter((f) => firsts.has(f.snag.issueKey)), input.changes ?? []);
  const tradeOf = new Map(input.wos.map((w) => [w.woId, w.trade]));
  const rows = new Map<string, { n: number; sources: string[]; units: Set<string> }>();
  const onUnit = new Map<string, { n: number; sources: string[] }>();
  const onWo = new Map<string, number>();
  const add = (woId: string, n: number, source: string, unitId: string | undefined) => {
    const trade = tradeOf.get(woId);
    if (!trade || !(n > 0)) return;
    onWo.set(woId, (onWo.get(woId) ?? 0) + n);
    const r = rows.get(trade) ?? { n: 0, sources: [], units: new Set<string>() };
    r.n += n;
    if (!r.sources.includes(source)) r.sources.push(source);
    if (unitId) r.units.add(unitId);
    rows.set(trade, r);
    if (!unitId) return;
    const u = onUnit.get(unitId) ?? { n: 0, sources: [] };
    u.n += n;
    if (!u.sources.includes(source)) u.sources.push(source);
    onUnit.set(unitId, u);
  };
  const billed = new Set<string>();
  for (const l of input.lines) {
    if (!l.issueKey || !(firsts.has(l.issueKey) || comebacks.some((f) => f.snag.issueKey === l.issueKey))) continue;
    billed.add(l.issueKey);
    add(l.woId, l.amount, l.issueKey, byKey.get(l.issueKey)?.snag.unitId);
  }
  for (const f of comebacks) {
    const price = input.rulePrices?.[f.snag.issueKey];
    if (!billed.has(f.snag.issueKey) && price) add(f.snag.woId, price, f.snag.issueKey, f.snag.unitId);
  }
  const byTrade = [...rows.entries()].map(([trade, r]) => ({ trade, n: sum([r.n]), text: money(sum([r.n]), input.currency), sources: r.sources, units: [...r.units] })).sort((a, b) => b.n - a.n || a.trade.localeCompare(b.trade));
  const total = sum(byTrade.map((r) => r.n));
  return {
    reopened: cited(reopened, closed.length ? `${reopened.length} of ${closed.length}` : 'none proven yet'),
    closed: closed.length,
    // Under VP_SMALL_N closed items a percent overstates what is known: the VP reads "5 of 8" (said "so far").
    rate: !closed.length ? 'None proven' : closed.length < VP_SMALL_N ? `${reopened.length} of ${closed.length}` : comebackRate(reopened.length, closed.length),
    gate,
    total: { n: total, text: money(total, input.currency), sources: uniq(byTrade.flatMap((r) => r.sources)) },
    byTrade,
    byWo: Object.fromEntries([...onWo.entries()].map(([w, n]) => [w, sum([n])])),
    byUnit: [...onUnit.entries()].map(([unitId, u]) => ({ unitId, n: sum([u.n]), text: money(sum([u.n]), input.currency), sources: u.sources })).sort((a, b) => b.n - a.n || a.unitId.localeCompare(b.unitId)),
    units: uniq(comebacks.flatMap((f) => [f.snag.unitId, byKey.get(f.snag.comebackOf!)?.snag.unitId])),
    basis: REWORK_BASIS,
  };
}

/**
 * What the gate checked when each item closed, read from the item itself: a quick fix or steps left unproven is weak;
 * every step proven on a procedure approved stricter after the close is changed (the latest such change); else full.
 */
export function gateAtClose(items: ItemFacts[], changes: { procedureId: string; decidedAt: string }[]): GateAtClose {
  const out: GateAtClose = { weak: [], changed: [], full: [] };
  for (const f of items) {
    const s = f.snag;
    if (s.lane === 'quick' || !f.plan || !f.total || f.proven < f.total) {
      out.weak.push(s.issueKey);
      continue;
    }
    const later = changes.filter((c) => c.procedureId === f.plan!.procedureId && s.signedAt && c.decidedAt > s.signedAt).sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0];
    if (!later) {
      out.full.push(s.issueKey);
      continue;
    }
    const g = out.changed.find((c) => c.procedureId === later.procedureId && c.on === later.decidedAt) ?? (out.changed.push({ keys: [], procedureId: later.procedureId, on: later.decidedAt }), out.changed.at(-1)!);
    g.keys.push(s.issueKey);
  }
  return out;
}

/** The VP's strip: one project's numbers, each with the punch items (or pay app lines) behind it. */
export function vpNumbers(input: VpInput): VpNumbers {
  const live = input.facts.filter((f) => isLive(f.snag));
  const keys = (pred: (f: ItemFacts) => boolean) => live.filter(pred).map((f) => f.snag.issueKey);
  const closed = live.filter((f) => isClosed(f.snag));
  const pc = provenAndComebacks(closed, live);
  // The site week holds site days: a close just before midnight on site counts on that day.
  const inWeek = (iso?: string) => !!iso && siteDay(iso, input.timeZone) >= input.weekFrom && siteDay(iso, input.timeZone) <= input.weekTo;
  return {
    // "Open" is defined once (STATUS_WORD in state.ts): reported, nothing started, not turned down. An owner report
    // still waiting on triage is open too, so this equals the Overview's Open tile and the tower's Open count.
    // Left: open plus being fixed, the same count the tower calls left.
    open: cited(input.facts.filter((f) => f.snag.triage !== 'rejected' && statusBucket(f.snag.state) !== 'verified').map((f) => f.snag.issueKey)),
    overdue: cited(keys((f) => input.overdue.has(f.snag.issueKey))),
    provenThisWeek: cited(keys((f) => isClosed(f.snag) && inWeek(f.snag.signedAt))),
    provenFirstTime: pc.provenFirstTime,
    comebacks: pc.comebacks,
    held: heldOf(input.lines, input.currency),
    backCharges: cited(keys((f) => f.payer?.payerKind === 'back_charge' || f.payer?.payerKind === 'fixer_own_cost')),
  };
}
