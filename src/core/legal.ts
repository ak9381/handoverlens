// The legal check: a setting or a step against cited rules (plan docs/superpowers/plans/2026-12-17-legal-agent.md,
// Task 1). Pure, no Forge imports. The page runs it for the live line; the server run is the one that counts.
import type { Bound, Finding, FindingStatus, FlagScope, LegalFlag, LegalRule, LegalState, PinnedRules, SettingKey } from './legalTypes';
import { LEGAL_LIBRARY } from './legalRules';
import { RULES, type RulesPack, type RulesPackId } from './rules';
import type { Step } from './types';
import { periodMs } from './comebacks';
import { holdMs } from './gate';
import { localParts } from './siteTime';

export function jurisdictionOf(pack: RulesPack): 'US-TX' | 'US-CA' | undefined {
  if (pack.id in RULES) return pack.id as RulesPackId;
  return (Object.keys(RULES) as RulesPackId[]).find((id) => RULES[id].label === pack.label);
}

/** Shipped rules for the pack's state plus US-wide, then every pinned page's rules (on the pinned version). */
export function legalRules(pack: RulesPack, pins: PinnedRules[]): LegalRule[] {
  const state = jurisdictionOf(pack);
  return [...LEGAL_LIBRARY.filter((r) => r.jurisdiction === 'US' || r.jurisdiction === state), ...pins.flatMap((p) => p.rules)];
}

export function citeOf(r: LegalRule): string {
  if (r.page) return `${r.page.title}, clause ${r.page.clause}`;
  return r.section ? `${r.source} ${r.section}` : r.source;
}

const fmt = (value: number | string, unit: string) => (unit === '%' ? `${value}%` : `${value} ${unit}`);
const boundWords = (b: Bound) => `${b.op === '>=' ? 'at least' : 'at most'} ${fmt(b.value, b.unit)}`;
/** "IPC §312.9 (shower liners)": the summary's own topic when it opens with one. */
const named = (r: LegalRule) => {
  const m = /^([^:]{2,30}):/.exec(r.summary);
  return m && !r.page ? `${citeOf(r)} (${m[1].toLowerCase()})` : citeOf(r);
};
const unitKey = (u: string) => u.trim().toLowerCase().replace(/^percent$/, '%').replace(/s$/, '');

/** The unit each setting is kept in. A rule in any other unit is not compared. */
const SETTING_UNIT: Record<string, string> = { retainagePct: '%', coverYears: 'years', cureDays: 'working days', proofAskDays: 'working days' };
const settingUnit = (key: SettingKey) => SETTING_UNIT[key] ?? 'days';

type Ctx = { stories?: number; contractDate?: string; from?: number };

function finding(rule: LegalRule, status: FindingStatus, line: string, value?: number | string, opts: { from?: string; fix?: string } = {}): Finding {
  const gate = status === 'deviates' && rule.checked && rule.force === 'must';
  const options =
    status !== 'deviates'
      ? []
      : [
          ...(opts.fix ? [opts.fix] : []),
          ...(opts.from !== undefined ? [`Restore ${opts.from}.`] : []),
          gate ? 'Keep it with a written reason. A second person must acknowledge.' : 'Keep it with a written reason.',
        ];
  return { rule, status, value, cite: citeOf(rule), line, gate, options };
}

/** Not checked, or information only: shown, never compared. */
function passive(r: LegalRule, value?: number | string): Finding | undefined {
  if (!r.checked) return finding(r, 'not_checked', r.summary, value);
  if (r.force === 'info' || !r.bound) return finding(r, 'info', `${citeOf(r)}: ${r.summary}`, value);
  return undefined;
}

/** Compare a value already in the bound's unit. */
function compare(b: Bound, v: number): FindingStatus {
  if (b.op === '>=' ? v < b.value : v > b.value) return 'deviates';
  return v === b.value ? 'meets' : 'exceeds';
}
const verb = (s: FindingStatus, b: Bound) => (s === 'deviates' ? (b.op === '>=' ? 'Below' : 'Above') : 'Meets');
const range = (b: Bound) => `Set it to ${fmt(b.value, b.unit)} or ${b.op === '>=' ? 'more' : 'less'}.`;

export function checkSetting(key: SettingKey, value: number, rules: LegalRule[], ctx: Ctx): Finding[] {
  return rules
    .filter((r) => r.target.kind === 'setting' && r.target.key === key)
    .map((r) => {
      const p = passive(r, value);
      if (p) return p;
      const b = r.bound!;
      if (r.contractsFrom && ctx.contractDate && ctx.contractDate < r.contractsFrom)
        return finding(r, 'info', `${named(r)} covers contracts from ${r.contractsFrom}. This contract is dated ${ctx.contractDate}.`, value);
      if (r.exemptMaxStories !== undefined && ctx.stories !== undefined && ctx.stories <= r.exemptMaxStories)
        return finding(r, 'info', `${named(r)} may not apply to a building of ${ctx.stories} floors.`, value);
      if (unitKey(b.unit) !== unitKey(settingUnit(key)))
        return finding(r, 'cannot_compare', `${named(r)}: ${boundWords(b)}. This is ${fmt(value, settingUnit(key))}. Check this one by hand.`, value);
      const s = compare(b, value);
      return finding(r, s, `${verb(s, b)} ${named(r)}: ${boundWords(b)}. This is ${fmt(value, b.unit)}.`, value, {
        fix: range(b),
        from: ctx.from === undefined ? undefined : fmt(ctx.from, b.unit),
      });
    });
}

function matches(r: LegalRule, step: Step, procedureId: string): boolean {
  if (r.target.kind !== 'step') return false;
  const m = r.target.match;
  if (m.procedureId !== undefined && m.procedureId !== procedureId) return false;
  if (m.stepNo !== undefined && m.stepNo !== step.stepNo) return false;
  if (m.trade !== undefined && m.trade.toLowerCase() !== step.trade.toLowerCase()) return false;
  return m.words === undefined || new RegExp(m.words, 'i').test(step.name);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function stepFinding(r: LegalRule, step: Step): Finding {
  const on = r.target.kind === 'step' ? r.target.on : 'info';
  if (on === 'evidence' && r.checked && r.force !== 'info' && r.evidence) {
    const ok = new RegExp(`\\b${escape(r.evidence)}\\b`, 'i').test(step.evidence);
    return ok
      ? finding(r, 'meets', `Meets ${named(r)}: the proof shows the ${r.evidence}.`, step.evidence)
      : finding(r, 'deviates', `Short of ${named(r)}: the proof must show the ${r.evidence}.`, step.evidence, { fix: `Ask for the ${r.evidence} in the step's proof.` });
  }
  const p = passive(r);
  if (p || on === 'info' || on === 'evidence') return p ?? finding(r, 'info', `${citeOf(r)}: ${r.summary}`);
  const b = r.bound!;
  if (on === 'period') {
    const period = step.limit?.period;
    const have = holdMs(step);
    const want = periodMs(`${b.value} ${b.unit}`);
    if (have === undefined || want === undefined)
      return finding(r, 'cannot_compare', `${named(r)}: hold ${boundWords(b)}. This step holds ${period || 'no set time'}. Check this one by hand.`, period);
    const s = compare({ ...b, value: want }, have);
    return finding(r, s, `${verb(s, b)} ${named(r)}: hold ${boundWords(b)}. This step holds ${period}.`, period, { fix: `Hold it ${boundWords(b)}.` });
  }
  // on 'value': the step's own limit must be no looser than the rule's, in the same unit and direction.
  const lim = step.limit;
  if (!lim || lim.op !== b.op || unitKey(lim.unit) !== unitKey(b.unit))
    return finding(r, 'cannot_compare', `${named(r)}: ${boundWords(b)}. Check this one by hand.`, lim ? fmt(lim.value, lim.unit) : undefined);
  const s = compare(b, lim.value);
  return finding(r, s, `${verb(s, b)} ${named(r)}: ${boundWords(b)}. This step allows ${fmt(lim.value, lim.unit)}.`, lim.value, { fix: range(b) });
}

export function checkStep(step: Step, procedureId: string, rules: LegalRule[], viewer?: 'contractor'): Finding[] {
  return rules
    .filter((r) => !(r.target.kind === 'step' && r.target.on === 'hours'))
    .filter((r) => viewer !== 'contractor' || (r.binds !== 'owner' && r.binds !== 'builder'))
    .filter((r) => matches(r, step, procedureId))
    .map((r) => stepFinding(r, step));
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysWords = (days: number[]) => {
  const d = [...days].sort((a, b) => a - b);
  const run = d.length > 2 && d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  return run ? `${DAY[d[0] % 7]} to ${DAY[d[d.length - 1] % 7]}` : d.map((x) => DAY[x % 7]).join(', ');
};

/** A record made outside a checked work-hours rule: for the audit log and the item thread only, never a flag. */
export function checkHours(rules: LegalRule[], step: Step, procedureId: string, recordedAt: string, timeZone: string): Finding | undefined {
  const t = Date.parse(recordedAt);
  if (Number.isNaN(t)) return undefined;
  const p = localParts(t, timeZone);
  const hhmm = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  const day = p.weekday === 0 ? 7 : p.weekday; // 1 = Monday, 7 = Sunday
  const r = rules.find(
    (x) => x.checked && x.hours && x.target.kind === 'step' && x.target.on === 'hours' && matches(x, step, procedureId) &&
      ((!x.hours.days.includes(day) && !(day === 7 && x.hours.days.includes(0))) || hhmm < x.hours.from || hhmm >= x.hours.to),
  );
  if (!r) return undefined;
  const h = r.hours!;
  return { ...finding(r, 'deviates', `Recorded outside ${citeOf(r)}: work hours ${h.from} to ${h.to} ${daysWords(h.days)}. Recorded ${DAY[p.weekday]} ${hhmm}.`, hhmm), gate: false, options: [] };
}

/** The finding that holds the save: the first checked 'must' deviation. */
export function gateOf(fs: Finding[]): Finding | undefined {
  return fs.find((f) => f.gate);
}

export function openHolds(state: LegalState, scope: FlagScope): LegalFlag[] {
  return state.flags.filter((f) => {
    if (!f.gate || f.ack || f.closed || f.scope.kind !== scope.kind) return false;
    if (f.scope.kind === 'wo') return scope.kind === 'wo' && f.scope.woId === scope.woId;
    if (f.scope.kind === 'procedure')
      return scope.kind === 'procedure' && f.scope.procedureId === scope.procedureId && f.scope.stepNo === scope.stepNo && f.scope.version <= scope.version;
    return true;
  });
}

export function reasonOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim();
  return t.length >= 10 && t.length <= 300 ? t : undefined;
}

/** Why this person cannot acknowledge this flag, or undefined. Roles (approver or Jira admin) are checked by the desk. */
export function ackProblem(flag: LegalFlag, actorId: string, reason: unknown): string | undefined {
  if (flag.closed) return 'This flag is closed.';
  if (flag.ack) return 'This flag is already acknowledged.';
  if (actorId === flag.by) return 'You made this change. Another approver must acknowledge it.';
  if (flag.author && actorId === flag.author) return 'You wrote this page version. Another approver must acknowledge it.';
  if (!reasonOf(reason)) return 'Give a reason of 10 to 300 characters.';
  return undefined;
}
