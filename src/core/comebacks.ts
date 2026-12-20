// Rules, not a model, decide which comebacks share a cause: the same procedure and the same failed step, often enough,
// recently enough. Rovo only reads the notes of a group these rules made and words the new step.
import type { Step } from './types';

/** A group needs this many comebacks on one failed step to count as a common cause. */
export const COMMON_AT = 3;
/** Only comebacks raised in the last this many days count. */
export const WINDOW_DAYS = 90;

/** The step of the original item's procedure that QA marked as failed on a comeback. sample: AI sample photo (demo only). */
export type ComebackStep = {
  stepId: string;
  note: string;
  sample?: string;
  /** QA who marked it at triage, and when (absent on seeded ones). */
  by?: string;
  at?: string;
  /** Earlier marks a QA person corrected, oldest first, each with who changed it, when and why. Grouping reads only the current one. */
  was?: (Omit<ComebackStep, 'was'> & { changedBy: string; changedAt: string; reason: string })[];
};

/**
 * A procedure change drafted from a group of comebacks. Approval writes the next Confluence version of the page.
 * add-step (absent on older drafts): step is the new last step, stepNo its number. tighten-limit: step is the failed
 * step with one limit made stricter, stepNo the failed step's number (numbering never changes), tighten says from what to what.
 */
export type ProcedureChange = {
  kind?: 'add-step' | 'tighten-limit';
  tighten?: Tightening;
  id: string;
  pageId: string;
  procedureId: string;
  title: string;
  url: string;
  fromVersion: number;
  /** SHA-256 of the page body the draft was made on: a later version with the same body (a status write) is no edit. */
  fromHash?: string;
  failedStepId: string;
  step: Omit<Step, 'stepId' | 'stepNo'>;
  /** Rovo's reading of the comeback notes, kept apart from the rules' grouping. */
  reading: string;
  comebacks: string[];
  status: 'draft' | 'approved' | 'rejected';
  proposedBy: string;
  proposedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  toVersion?: number;
  stepNo?: number;
};

export type ComebackFact ={ issueKey: string; procedureId: string; stepId: string; raisedAt: string };
export type ComebackGroup<T extends ComebackFact> = { procedureId: string; stepId: string; items: T[]; common: boolean };

/** Groups by procedure and failed step within the window; biggest group first, items in the order given. */
export function groupComebacks<T extends ComebackFact>(items: T[], now: string): ComebackGroup<T>[] {
  const from = Date.parse(now) - WINDOW_DAYS * 86_400_000;
  const groups = new Map<string, ComebackGroup<T>>();
  for (const it of items) {
    if (!(Date.parse(it.raisedAt) >= from)) continue;
    const k = `${it.procedureId}|${it.stepId}`;
    const g = groups.get(k) ?? { procedureId: it.procedureId, stepId: it.stepId, items: [], common: false };
    g.items.push(it);
    groups.set(k, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, common: g.items.length >= COMMON_AT }))
    .sort((a, b) => a.procedureId.localeCompare(b.procedureId) || b.items.length - a.items.length || a.stepId.localeCompare(b.stepId));
}

// ---------- tighten a limit (rules, not the model, decide what counts as stricter) ----------
/** The numbers a procedure step carries that a change may tighten. */
export type LimitKind = 'reading' | 'time' | 'pressure' | 'crew' | 'material';
export const LIMIT_KINDS: LimitKind[] = ['reading', 'time', 'pressure', 'crew', 'material'];
export type Way = 'higher' | 'lower';
/**
 * Which way is stricter for each kind: a longer hold or cure time and a higher test pressure ask more of the repair; a
 * smaller crew or material allowance pays for less. A test reading follows its own limit: an "at most" (a pressure drop,
 * a ponding drop, a resistance in Ohm) goes down, an "at least" (insulation in MOhm) goes up.
 */
const WAY: Record<Exclude<LimitKind, 'reading'>, Way> = { time: 'higher', pressure: 'higher', crew: 'lower', material: 'lower' };
export const stricterWay = (kind: LimitKind, step: Step): Way => (kind === 'reading' ? (step.limit?.op === '>=' ? 'higher' : 'lower') : WAY[kind]);

const KIND_WORDS: Record<LimitKind, string> = { reading: 'reading limit', time: 'time limit', pressure: 'test pressure', crew: 'crew allowance', material: 'material allowance' };
const TIME_RE = /^(\d+(?:\.\d+)?)\s*([a-z]+)$/i;
/** A test's pressure lives in its wording ("Pressure test at 100 psi"), so only that form counts. */
const PRESSURE_RE = /\bat (\d+(?:\.\d+)?)\s*(psi|kPa|bar)\b/i;

export type StepLimit = { kind: LimitKind; value: number; unit: string; stricter: Way };
/** Every limit a step has, in a fixed order: reading, time, pressure, crew, material. */
export function limitsOf(step: Step): StepLimit[] {
  const out: StepLimit[] = [];
  const add = (kind: LimitKind, value: number, unit: string) => out.push({ kind, value, unit, stricter: stricterWay(kind, step) });
  if (step.limit) add('reading', step.limit.value, step.limit.unit);
  const t = TIME_RE.exec(step.limit?.period ?? '');
  if (t) add('time', Number(t[1]), t[2]);
  const p = step.kind === 'test' ? PRESSURE_RE.exec(step.name) : null;
  if (p) add('pressure', Number(p[1]), p[2]);
  if (step.crewMax !== undefined) add('crew', step.crewMax, 'people');
  if (step.material) add('material', step.material.max, step.material.unit);
  return out;
}

const num = (n: number) => String(Number(n.toFixed(2)));
/** A limit as people read it: "<= 1.5 psi drop", "30 min", "100 psi", "2 people", "Patching plaster 5 lb". */
function limitText(kind: LimitKind, step: Step, value: number, unit: string): string {
  if (kind === 'reading') return `${step.limit!.op} ${num(value)} ${unit}`;
  if (kind === 'crew') return value === 1 ? '1 person' : `${num(value)} people`;
  if (kind === 'material') return `${step.material!.name} ${num(value)} ${unit}`;
  return `${num(value)} ${unit}`;
}

export type Tightening = { kind: LimitKind; stepId: string; stepNo: number; from: number; to: number; unit: string; fromText: string; toText: string };

/** "15 min" to "30 min" wherever the wording repeats the figure (a step that says "held 15 min"), and nowhere else. */
function swapFigure(text: string, from: number, to: number, unit: string): string {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(^|[^\\d.])${esc(num(from))}\\s*${esc(unit)}\\b`, 'g'), `$1${num(to)} ${unit}`);
}

/**
 * The step with one limit made stricter. Refuses a looser or equal value, a limit the step does not have, a non-number,
 * a crew that is not whole people, and a jump of more than 10 times (a typo or a model's guess). Only the limit and the
 * same figure in the step's own wording change; trade, kind, flags and every other number stay as they were.
 */
export function tightenStep(step: Step, kind: unknown, to: unknown): { ok: true; step: Step; tightening: Tightening } | { ok: false; error: string } {
  if (!LIMIT_KINDS.includes(kind as LimitKind)) return { ok: false, error: `The kind of limit must be one of ${LIMIT_KINDS.join(', ')}.` };
  const k = kind as LimitKind;
  const lim = limitsOf(step).find((l) => l.kind === k);
  if (!lim) return { ok: false, error: `Step ${step.stepNo} has no ${KIND_WORDS[k]} to tighten.` };
  const n = typeof to === 'number' ? to : String(to ?? '').trim() === '' ? NaN : Number(to);
  if (k === 'crew' && Number.isFinite(n) && (!Number.isInteger(n) || n < 1)) return { ok: false, error: 'A crew allowance is a whole number of people, 1 or more.' };
  if (!Number.isFinite(n) || n < 0 || (n === 0 && k !== 'reading')) return { ok: false, error: `The new ${KIND_WORDS[k]} must be a number${k === 'reading' ? ', 0 or more' : ' more than 0'}.` };
  const v = Number(n.toFixed(2));
  const fromText = limitText(k, step, lim.value, lim.unit);
  const toText = limitText(k, step, v, lim.unit);
  if (v === lim.value) return { ok: false, error: `Step ${step.stepNo} already has ${fromText}.` };
  if (lim.stricter === 'higher' ? v < lim.value : v > lim.value) return { ok: false, error: `That would loosen step ${step.stepNo} from ${fromText} to ${toText}. Only a stricter limit can be proposed: ${lim.stricter} than ${num(lim.value)} ${lim.unit}.` };
  if (v > lim.value * 10 || (v > 0 && v < lim.value / 10)) return { ok: false, error: `${toText} is more than 10 times away from ${fromText}; check the number.` };
  let next: Step;
  if (k === 'reading') next = { ...step, limit: { ...step.limit!, value: v } };
  else if (k === 'crew') next = { ...step, crewMax: v };
  else if (k === 'material') next = { ...step, material: { ...step.material!, max: v } };
  else {
    next = { ...step, name: swapFigure(step.name, lim.value, v, lim.unit), evidence: swapFigure(step.evidence, lim.value, v, lim.unit) };
    if (k === 'time') next.limit = { ...step.limit!, period: `${num(v)} ${lim.unit}` };
  }
  return { ok: true, step: next, tightening: { kind: k, stepId: step.stepId, stepNo: step.stepNo, from: lim.value, to: v, unit: lim.unit, fromText, toText } };
}

/** "15 min", "24 h", "2 days" in milliseconds; undefined when the words are not a time. */
export function periodMs(period: string | undefined): number | undefined {
  const m = TIME_RE.exec(period ?? '');
  if (!m) return undefined;
  const u = m[2].toLowerCase();
  const per = /^(m|min|mins|minute|minutes)$/.test(u) ? 60_000 : /^(h|hr|hrs|hour|hours)$/.test(u) ? 3_600_000 : /^(d|day|days)$/.test(u) ? 86_400_000 : undefined;
  return per === undefined ? undefined : Number(m[1]) * per;
}
