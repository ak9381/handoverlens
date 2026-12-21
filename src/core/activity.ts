// Agent activity: one row per Rovo action call (what was asked, by whom, what came back, what it cited).
// Pure: the Forge entry point records each row; the service lists them with the human step that followed.
import type { ErrorCode, Result } from './types';

export type ActivityKind = 'ok' | 'refused' | 'error';
export type ActivityCitation = { label: string; url: string };
export type ActivityEntry = {
  at: string;
  action: string;
  issueKey?: string;
  /** The accountId from the Forge context, never from an input. */
  by: string;
  kind: ActivityKind;
  summary: string;
  citations: ActivityCitation[];
  /** How long the call took, when it was timed. */
  ms?: number;
  /** Workers AI neurons the call cost (an estimate, remote-agent/README.md); absent when rules answered, at no cost. */
  neurons?: number;
  /** A row Reset the demo wrote: its time is a sample, said so on the row. */
  sample?: boolean;
  /** A photo read: the trade it suggested ("plumber"), for "QA kept the suggested trade" (activityTotals). */
  trade?: string;
  /** The action's own inputs as short text ("issueKey: HL-3"): never the Rovo context, never the chat. */
  input?: string;
};

/** An action's inputs for its row: every field but the Rovo context, clipped. */
export function actionInput(p: Record<string, unknown>): string | undefined {
  const parts = Object.entries(p ?? {}).filter(([k, v]) => k !== 'context' && v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  return parts.length ? clip(parts.join(', '), 200) : undefined;
}

/** Rows kept per site (one storage value each, newest first). 21 Dec: 50, not 200: the tower load lists them all. */
export const ACTIVITY_MAX = 50;
/** Rows expire on their own; the prune below only trims a busy day. */
const ACTIVITY_TTL_DAYS = 14;
const MAX_CITES = 3;
/**
 * At most n characters, never cut inside a word: whole sentences when one ends in reach, else whole words and an
 * ellipsis. A single word longer than n (a URL) is cut.
 */
export function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const head = s.slice(0, n);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '));
  if (end > n / 3) return head.slice(0, end + 1);
  const space = s.slice(0, n).lastIndexOf(' ');
  return space > 0 ? `${s.slice(0, space).replace(/[\s,;:]+$/, '')}…` : `${s.slice(0, n - 1)}…`;
}
/** The server said no on purpose (a rule, a role, bad input); anything else is an error. */
const REFUSALS: ErrorCode[] = ['FORBIDDEN_ROLE', 'SOD_VIOLATION', 'INVALID_STATE', 'GATE_BLOCKED', 'NOT_FOUND', 'VALIDATION', 'CONFLICT'];

export function activityEntry(action: string, issueKey: string | undefined, by: string, r: Result<unknown>, at: string, ms?: number, input?: string): ActivityEntry {
  const base = { at, action: clip(action, 40), ...(issueKey ? { issueKey: clip(issueKey, 20) } : {}), by: clip(by, 128), ...(ms !== undefined && ms >= 0 ? { ms: Math.round(ms) } : {}), ...(input ? { input: clip(input, 200) } : {}) };
  if (!r.ok) return { ...base, kind: REFUSALS.includes(r.error.code) ? 'refused' : 'error', summary: clip(String(r.error.message ?? ''), 200), citations: [] };
  return { ...base, kind: 'ok', summary: clip(summarize(action, r.data as Data), 200), citations: citationsIn(r.data) };
}

/** Rules cost nothing; a photo read costs Workers AI neurons (an estimate per call, remote-agent/README.md). */
export const costWords = (neurons: number | undefined) => (neurons ? `about ${neurons} neurons` : 'no cost');

/** The action name of a photo read the trigger ran (the Rovo action that reads the stored one is photo-read). */
export const LOOK_ACTION = 'photo-look';
/** Neurons per Gemma call, as estimated in remote-agent/README.md: a round with the photo, and a text-only round. */
const LOOK_NEURONS = { photo: 19, text: 11 };
type LookDone = { round: number; seen: string; status: string; model: string; at: string; startedAt?: string; modelMs?: number; error?: string; trade?: string };
/** The model's own time when the Worker sent it, else the round's time from start to finish (an error, the sample reader). */
function lookMs(l: LookDone): number | undefined {
  if (typeof l.modelMs === 'number') return Math.round(l.modelMs);
  const ms = l.startedAt ? Date.parse(l.at) - Date.parse(l.startedAt) : NaN;
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}
/**
 * One photo read round as an activity row: what the model saw, its time and its estimated neurons. The demo's sample
 * reader names no Workers AI model, so its rows cost nothing.
 */
export function lookActivity(issueKey: string, l: LookDone): ActivityEntry {
  const ran = l.model.startsWith('@cf/');
  return {
    at: l.at, action: LOOK_ACTION, issueKey: clip(issueKey, 20), by: '', kind: l.status === 'ready' ? 'ok' : 'error',
    summary: clip(l.status === 'ready' ? l.seen : l.error ?? 'The photo could not be read', 200), citations: [],
    ...(lookMs(l) !== undefined ? { ms: lookMs(l) } : {}), ...(ran ? { neurons: l.round > 1 ? LOOK_NEURONS.text : LOOK_NEURONS.photo } : {}),
    ...(l.status === 'ready' && l.trade ? { trade: clip(l.trade, 40) } : {}),
  };
}

/**
 * Agent activity's top line, counted from the kept rows only: calls, seconds and neurons since the oldest, how many are
 * the demo reset's samples, and how often QA kept the trade the photo reader suggested. kept/of counts each item once
 * (its latest read) and only once QA triaged it: kept when the discipline QA accepted is the suggested trade's.
 */
export type ActivityTotals = { calls: number; ms: number; neurons: number; samples: number; since?: string; trade: { kept: number; of: number } };
export function activityTotals(rows: ActivityEntry[], item: (issueKey: string) => { discipline?: string; triage?: string } | undefined, discipline: (trade: string) => string | undefined): ActivityTotals {
  const seen = new Set<string>();
  const trade = { kept: 0, of: 0 };
  for (const r of rows) {
    if (r.action !== LOOK_ACTION || !r.trade || !r.issueKey || seen.has(r.issueKey)) continue;
    seen.add(r.issueKey);
    const it = item(r.issueKey);
    if (it?.triage !== 'accepted') continue;
    trade.of++;
    if (discipline(r.trade) === it.discipline) trade.kept++;
  }
  const since = rows.map((r) => r.at).sort()[0];
  return { calls: rows.length, ms: rows.reduce((n, r) => n + (r.ms ?? 0), 0), neurons: rows.reduce((n, r) => n + (r.neurons ?? 0), 0), samples: rows.filter((r) => r.sample).length, ...(since ? { since } : {}), trade };
}

/**
 * The top line: "6 calls since Dec 16, 11.0 s in all, no cost (all written by the demo reset). QA kept the suggested
 * trade 1 of 1." Counted by the service from the kept rows (src/core/activity.ts activityTotals); nothing is counted here.
 */
export function totalsLine(t: ActivityTotals): string {
  if (!t.calls) return '';
  const day = t.since ? new Date(t.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  const samples = t.samples === t.calls ? ' (all written when Skyline was set up)' : t.samples ? ` (${t.samples} of them written when Skyline was set up)` : '';
  const trade = t.trade.of ? ` The site engineer kept the suggested trade ${t.trade.kept} of ${t.trade.of}.` : '';
  return `${t.calls} ${t.calls === 1 ? 'call' : 'calls'}${day ? ` since ${day}` : ''}, ${(t.ms / 1000).toFixed(1)} s in all, ${costWords(t.neurons)}${samples}.${trade}`;
}

// Results are each action's own JSON; only the fields read here are typed.
type Data = Record<string, any>; // any: each action has its own result shape; missing fields read as undefined
const n = (x: unknown) => (Array.isArray(x) ? x.length : 0);
const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** One short sentence per action, from the result only. */
function summarize(action: string, d: Data): string {
  switch (action) {
    case 'explain-block':
      return d.allowed ? 'Can close: every step is proven' : `Can't close yet: ${plural(n(d.missing), 'step')} missing`;
    case 'save-proposal':
      return `Saved a proposal with ${plural(Number(d.stageCount) || 0, 'step')}; an engineer approves it`;
    case 'draft-payer':
      return d.status === 'confirmed' ? `Who pays, already confirmed: ${d.payer ?? ''}` : `Drafted who pays: ${d.payer ?? ''}`;
    case 'find-procedure':
      return n(d.candidates) ? `Found ${d.candidates[0].title ?? 'a procedure'}` : 'No matching procedure';
    case 'get-procedure':
      return `Read ${d.procedure?.title ?? 'the procedure'}`;
    case 'get-snag':
      return `Read ${d.snag?.issueKey ?? 'the punch item'}`;
    case 'find-contractors':
      // Not matched: no company procedure, so no contractor on a work order; the nearby fixers are what it gave instead.
      return d.matched ? `Matched ${d.procedure?.title ?? 'a procedure'}; ${plural(n(d.contractors), 'contractor')} on work orders` : n(d.nearby) ? `No contractor on a work order for this; listed ${plural(n(d.nearby), 'nearby fixer')}` : 'No contractor on a work order for this';
    case 'list-claims':
      return d.items ? `${plural(Number(d.total) || 0, 'item')} with a claim waiting` : `${plural(n(d.claims), 'claim')} on ${d.issueKey ?? 'the item'}`;
    case 'bill-statement':
      return d.summary ? String(d.summary) : `${plural(n(d.statements), 'work order')} read`;
    case 'contractor-scorecard':
      return `${plural(n(d.cards), 'contractor record')} read`;
    case 'draft-local-rules':
      return `Drafted ${d.title ?? 'a Local rules page'}; a person approves it`;
    case 'propose-layouts':
      return `Drafted ${plural(n(d.draft?.types), 'unit type')}; a person checks them in setup`;
    case 'read-property-book':
      return String(d.answer ?? 'Read the property book');
    case 'draft-material-request':
      return `Drafted ${plural(n(d.lines), 'material line')}; a person sends it`;
    case 'explain-materials':
      return `Explained ${plural(n(d.lines), 'materials line')}`;
    case 'materials-policy':
      return d.approved?.cite ? `Read ${d.approved.cite}` : 'No approved materials policy';
    case 'create-handover-report':
      return `Wrote ${d.title ?? 'the handover record'}`;
    case 'send-fixer-request':
      return d.sent ? `Sent ${d.jobId ?? 'a job'} to ${plural(n(d.sentTo), 'fixer')}; they reply with a price` : 'No fixer in range; gave the Google Maps link';
    case 'fixer-replies':
      return `${plural(n((d.rows ?? []).filter((r: Data) => r.status === 'quoted' || r.status === 'chosen')), 'price')} on ${d.jobId ?? 'the job'}`;
    case 'pick-fixer':
      return `The person picked ${d.picked ?? 'a fixer'}`;
    default:
      return 'Answered';
  }
}

const MD_LINK = /\[([^\]]{1,200})\]\((https:\/\/[^)\s]{1,400})\)/g;

/** Every citation the result carries, in the order it gives them: page objects, page links and markdown links. */
function citationsIn(data: unknown): ActivityCitation[] {
  const found: ActivityCitation[] = [];
  const seen = new Set<string>();
  const add = (label: string, url: string) => {
    const c = { label: clip(label, 120), url: clip(url, 400) };
    const id = `${c.label}|${c.url}`;
    if (!seen.has(id) && /^https:\/\//.test(c.url) && found.length < MAX_CITES) (seen.add(id), found.push(c));
  };
  const walk = (v: unknown, depth: number) => {
    if (found.length >= MAX_CITES || depth > 8 || v === null || v === undefined) return;
    if (typeof v === 'string') {
      for (const m of v.matchAll(MD_LINK)) add(m[1], m[2]);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (typeof v !== 'object') return;
    const o = v as Data;
    const title = o.pageTitle ?? o.title ?? o.cite;
    if (typeof o.url === 'string' && typeof title === 'string') add(typeof o.stepNo === 'number' ? `${title}, step ${o.stepNo}` : title, o.url);
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(data, 0);
  return found;
}

/** Where a site kept its rows before each row had its own key; still read, never written. */
export const ACTIVITY_KEY = 'agentActivity';
/** Each row is its own value under this prefix, so concurrent calls never overwrite each other. */
export const ACTIVITY_PREFIX = 'activity:';

type ActivityStore = {
  getMeta<T>(k: string): Promise<T | undefined>;
  putMeta(k: string, v: unknown, ttlDays?: number): Promise<void>;
  listMeta<T>(prefix: string): Promise<{ key: string; value: T }[]>;
  deleteMeta(k: string): Promise<void>;
};

const BIG = 9_999_999_999_999;
let seq = 0;
/** Newest sorts first: the time counted down, then a counter for calls in the same millisecond, then a random tail. */
export function activityKey(at: string): string {
  const ms = Date.parse(at);
  const t = BIG - (Number.isFinite(ms) ? ms : 0);
  seq = (seq + 1) % 1_000_000;
  return `${ACTIVITY_PREFIX}${String(t).padStart(13, '0')}:${String(999_999 - seq).padStart(6, '0')}:${Math.random().toString(36).slice(2, 10)}`;
}

/** Adds a row under its own key, then trims storage to the newest ACTIVITY_MAX. */
/** prune: about 1 call in 10 lists the rows to trim them, so most calls write one row and read nothing. */
export async function recordActivity(store: ActivityStore, e: ActivityEntry, prune = Math.random() < 0.1): Promise<void> {
  await store.putMeta(activityKey(e.at), e, ACTIVITY_TTL_DAYS);
  if (!prune) return;
  const old = (await store.listMeta<ActivityEntry>(ACTIVITY_PREFIX)).slice(ACTIVITY_MAX);
  await Promise.all(old.map((r) => store.deleteMeta(r.key)));
}

/** A site's rows, newest first, at most ACTIVITY_MAX (rows from the older single value included). */
export async function listActivity(store: ActivityStore): Promise<ActivityEntry[]> {
  const rows = (await store.listMeta<ActivityEntry>(ACTIVITY_PREFIX)).map((r) => r.value);
  const legacy = (await store.getMeta<ActivityEntry[]>(ACTIVITY_KEY)) ?? [];
  if (!legacy.length) return rows.slice(0, ACTIVITY_MAX);
  return [...rows, ...legacy].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, ACTIVITY_MAX);
}

/**
 * Identical calls in a row (the same action on the same item with the same outcome) as one row: the newest, with how
 * many times and the oldest call's time. Rows in between that differ keep them apart.
 */
export function groupRepeats<T extends ActivityEntry>(rows: T[]): (T & { times?: number; since?: string })[] {
  const out: (T & { times?: number; since?: string })[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.action === r.action && last.issueKey === r.issueKey && last.kind === r.kind && last.summary === r.summary) {
      last.times = (last.times ?? 1) + 1;
      last.since = r.at;
    } else out.push({ ...r });
  }
  return out;
}
