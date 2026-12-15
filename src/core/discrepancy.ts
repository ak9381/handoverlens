// What is out of line, found by fixed rules on stored data only. One row per rule, in the table's order (never ranked).
// Each carries its sources and the question prefilled for Rovo. Pure, no Forge imports.
import { groupComebacks } from './comebacks';
import { money } from './bill';
import type { ItemFacts, VpInput } from './trail';
import { lineRef } from './trail';
import type { Discrepancy } from './vpTypes';

/** A decision waiting longer than this many days on a reviewer is out of line (owner, 14 Dec). */
export const WAIT_DAYS = 2;
/** Proven first time compares the last this many days with before, and only with at least this many closed in each. */
export const DROP_WINDOW_DAYS = 30;
export const DROP_MIN_CLOSED = 5;

const DAY = 86_400_000;
const isLive = (f: ItemFacts) => f.snag.triage !== 'pending' && f.snag.triage !== 'rejected';
const isClosed = (f: ItemFacts) => f.snag.state === 'closed' || f.snag.state === 'signed';
/** "HL-1", "HL-1 and HL-2", "HL-1, HL-2 and HL-3" */
const listed = (keys: string[]) => (keys.length < 2 ? keys.join('') : `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`);
const stepNo = (stepId: string) => stepId.split('#')[1];

type Found = { text: string; sources: string[]; ask: string };
/** Several findings of one rule read as one row: texts and questions joined, sources together. */
const row = (rule: Discrepancy['rule'], found: Found[]): Discrepancy[] =>
  found.length ? [{ rule, text: found.map((f) => f.text).join('; '), sources: [...new Set(found.flatMap((f) => f.sources))], ask: found.map((f) => f.ask).join(' ') }] : [];

function comebacksAtStep(input: VpInput): Found[] {
  const marked = input.facts.filter((f) => isLive(f) && f.snag.comebackOf && f.failed).map((f) => ({ issueKey: f.snag.issueKey, procedureId: f.failed!.stepId.split('#')[0], stepId: f.failed!.stepId, raisedAt: f.snag.raisedAt }));
  return groupComebacks(marked, input.now)
    .filter((g) => g.common)
    .map((g) => {
      const keys = g.items.map((i) => i.issueKey);
      const step = `${g.procedureId} step ${stepNo(g.stepId)}`;
      return { text: `${step} came back ${keys.length} times in 90 days`, sources: keys, ask: `Why did ${step} come back on ${listed(keys)}, and who decided what on each? Cite the decisions.` };
    });
}

function heldGrew(input: VpInput): Found[] {
  const bills = new Map<string, Map<string, { label: string; hold: number; refs: string[] }>>();
  for (const l of input.lines) {
    const wo = bills.get(l.woId) ?? new Map();
    const b = wo.get(l.billNo) ?? { label: l.label, hold: 0, refs: [] };
    b.hold = Number((b.hold + l.hold).toFixed(2));
    if (l.hold > 0) b.refs.push(lineRef(l));
    wo.set(l.billNo, b);
    bills.set(l.woId, wo);
  }
  const num = (billNo: string) => Number(billNo.replace(/\D/g, '')) || 0;
  const out: Found[] = [];
  for (const [woId, wo] of bills) {
    const sorted = [...wo.entries()].sort((a, b) => num(a[0]) - num(b[0])).map(([, b]) => b);
    if (sorted.length < 2) continue;
    const [prev, last] = sorted.slice(-2);
    if (!(last.hold > prev.hold)) continue;
    const said = `${woId} ${last.label} holds ${money(last.hold, input.currency)}, up from ${money(prev.hold, input.currency)} on ${prev.label}`;
    out.push({ text: said, sources: [...prev.refs, ...last.refs], ask: `Why does ${woId} ${last.label} hold ${money(last.hold, input.currency)}, up from ${money(prev.hold, input.currency)} on ${prev.label}? Name the lines and their reasons.` });
  }
  return out;
}

function firstTimeDropped(input: VpInput): Found[] {
  const live = input.facts.filter(isLive);
  const back = new Set(live.flatMap((f) => (f.snag.comebackOf ? [f.snag.comebackOf] : [])));
  const from = Date.parse(input.now) - DROP_WINDOW_DAYS * DAY;
  const groups = new Map<string, { name: string; ids: Set<string> }>();
  for (const w of input.wos) {
    const k = `${w.contractorName}|${w.discipline}`;
    const g = groups.get(k) ?? { name: w.contractorName, ids: new Set<string>() };
    g.ids.add(w.woId);
    groups.set(k, g);
  }
  const out: Found[] = [];
  for (const g of groups.values()) {
    const closed = live.filter((f) => isClosed(f) && g.ids.has(f.snag.woId) && f.snag.signedAt);
    const recent = closed.filter((f) => Date.parse(f.snag.signedAt!) >= from);
    const before = closed.filter((f) => Date.parse(f.snag.signedAt!) < from);
    if (recent.length < DROP_MIN_CLOSED || before.length < DROP_MIN_CLOSED) continue;
    const first = (xs: ItemFacts[]) => xs.filter((f) => !back.has(f.snag.issueKey)).length;
    const [r, b] = [first(recent), first(before)];
    if (!(r / recent.length < b / before.length)) continue;
    const keys = [...recent, ...before].map((f) => f.snag.issueKey);
    out.push({
      text: `${g.name}: ${r} of ${recent.length} proven first time in the last ${DROP_WINDOW_DAYS} days, ${b} of ${before.length} before`,
      sources: keys,
      ask: `Why did fewer of ${g.name}'s punch items stay fixed the first time in the last ${DROP_WINDOW_DAYS} days (${r} of ${recent.length}) than before (${b} of ${before.length})? The closed items: ${listed(keys)}. Name the comebacks and their failed steps.`,
    });
  }
  return out;
}

/**
 * The rules over one project's stored data. waiting: decisions waiting on a reviewer and since when; headcount: crew
 * claimed on a step against the count someone else saw on site (ref: the pay app line that bills it, when one does;
 * accepted: QA accepted the contractor's crew evidence for that day, so the check is done and the row goes).
 */
export function discrepancies(i: { input: VpInput; waiting: { issueKey: string; what: string; since: string }[]; headcount: { issueKey: string; seq: number; claimed: number; seen: number; ref?: string; accepted?: boolean }[] }): Discrepancy[] {
  const now = Date.parse(i.input.now);
  const crew = i.headcount
    .filter((h) => h.claimed > h.seen && !h.accepted)
    .map((h) => ({ text: `${h.issueKey} step ${h.seq}: claimed ${h.claimed} crew, ${h.seen} seen on site`, sources: [h.issueKey, ...(h.ref ? [h.ref] : [])], ask: `Why did ${h.issueKey} step ${h.seq} claim ${h.claimed} crew when ${h.seen} were seen on site, and who checked it? Cite the decisions.` }));
  const waiting = i.waiting
    .filter((w) => now - Date.parse(w.since) > WAIT_DAYS * DAY)
    .map((w) => ({ text: `${w.issueKey} ${w.what}`, sources: [w.issueKey], ask: `What is ${w.issueKey} waiting on, since when, and who was told? Cite the thread.` }));
  return [
    ...row('comebacks_at_step', comebacksAtStep(i.input)),
    ...row('held_grew', heldGrew(i.input)),
    ...row('first_time_dropped', firstTimeDropped(i.input)),
    ...row('crew_above_headcount', crew),
    ...row('waiting_review', waiting),
  ];
}
