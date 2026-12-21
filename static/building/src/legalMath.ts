// The legal parts' words, as plain TypeScript (no JSX) so the root tests can check them. No check runs here: the
// findings and flags come in as props (the server's check, or the page's live copy of the core check).
import { NO_RULE, type Finding, type FlagView } from '@app/core/legalTypes';

export { LEGAL_LABEL, NO_RULE } from '@app/core/legalTypes';

// A checked result outranks an unchecked one: a step that meets IPC §312.9 says so even when an unchecked edition note also matches.
const RANK = { deviates: 5, cannot_compare: 4, exceeds: 3, meets: 2, not_checked: 1, info: 0 } as const;
const rank = (f: Finding) => RANK[f.status] * 2 + (f.status === 'deviates' && f.gate ? 1 : 0);

/** The finding to show first: deviates (gate) > deviates > cannot_compare > not_checked > exceeds > meets > info. */
export function worst(fs: Finding[]): Finding | undefined {
  return fs.reduce<Finding | undefined>((w, f) => (!w || rank(f) > rank(w) ? f : w), undefined);
}

/** The one line under a step or a field. A deviation a second person acknowledged says who. */
export function lineOf(fs: Finding[], ack?: string): string {
  const w = worst(fs);
  if (!w) return NO_RULE;
  return w.status === 'deviates' && ack ? `${w.line} Acknowledged by ${ack}.` : w.line;
}

/** The line's tone: the unit tone tokens (tower.css), so a rule reads in the same colors as the building. */
export function toneOf(fs: Finding[], ack?: string): 'many' | 'some' | 'fixed' | 'clear' {
  const s = worst(fs)?.status;
  if (s === 'deviates') return ack ? 'some' : 'many';
  return s === 'meets' || s === 'exceeds' ? 'fixed' : 'clear';
}

const SETTING: Record<string, string> = {
  retainagePct: 'Retainage', retainageReleaseDays: 'Retainage release', cureDays: 'Cure time', proofAskDays: 'Proof request time', dueDays: 'Payment due time', coverYears: 'Cover',
};
/** The setting a flag is on, from its key (`wo:<woId>:<setting>:<ruleId>` or `pack:<setting>:<ruleId>`). */
const settingOf = (key: string, at: number) => {
  const k = key.split(':').slice(at).join(':').replace(/:[^:]*$/, '');
  return SETTING[k] ?? (k.startsWith('clock:') ? k.slice(6) : 'A setting');
};
const floorsWords = (r?: { from: number; to: number }) => (!r ? '' : r.from === r.to ? ` on floor ${r.from}` : ` on floors ${r.from} to ${r.to}`);

/** The one sentence under the tower in the Rules lens. Closed flags are history and say nothing here. */
export function lensSentence(flags: FlagView[], woFloors: Record<string, { from: number; to: number }>): string {
  const live = flags.filter((f) => !f.closed);
  const open = live.filter((f) => !f.ack);
  if (open.length === 1) {
    const s = open[0].scope;
    if (s.kind === 'wo') return `${settingOf(open[0].key, 2)} on ${s.woId} is off${floorsWords(woFloors[s.woId])}.`;
    if (s.kind === 'pack') return `${settingOf(open[0].key, 1)} on the Local rules page is off.`;
    return `Step ${s.stepNo} of ${s.procedureId} is off its rule.`;
  }
  if (open.length) return `${open.length} rules are off. Tap a floor.`;
  const n = live.length;
  if (n) return `${n} of ${n} legal ${n === 1 ? 'flag is' : 'flags are'} acknowledged.`;
  return 'Every checked rule is met.';
}

/**
 * The flag card's two bars on one scale from 0: what the rule asks (its bound) and what this setting holds. Null when
 * the flag has no bound or no number, so the card shows its line instead of a picture it cannot draw honestly.
 */
export function flagBars(f: Pick<FlagView, 'to' | 'bound'>): { scale: number; ask: number; is: number; unit: string; op: '>=' | '<=' } | null {
  const is = typeof f.to === 'number' ? f.to : /^\d+(\.\d+)?$/.test(String(f.to).trim()) ? Number(f.to) : NaN;
  if (!f.bound || !Number.isFinite(is)) return null;
  return { scale: Math.max(f.bound.value, is) || 1, ask: f.bound.value, is, unit: f.bound.unit, op: f.bound.op };
}

/** Why a typed reason cannot be saved yet (10 to 300 characters, trimmed), or undefined when it can. */
export function reasonWhy(raw: string): string | undefined {
  const n = raw.trim().length;
  if (n < 10) return `Write at least 10 characters. ${n} so far.`;
  if (n > 300) return `Keep it to 300 characters. ${n} now.`;
  return undefined;
}
