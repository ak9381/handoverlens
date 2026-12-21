// The hop log behind the Agents lens (design-research/agents-page/v2/DATA.md): one small value per punch item with its
// last hops, and one index of the units agents touched. Display data only: the gate, the bill and the trail never read it.
import { clip } from './activity';

export type AgentId = 'iris' | 'janus' | 'portia' | 'penn' | 'vera' | 'tally' | 'carter' | 'belle' | 'hermes' | 'archie';
export type Hop = {
  agent: AgentId | 'person';
  /** ISO, when the work was logged. */
  at: string;
  /** A person's display name and role ("Ray Kim, crew"), resolved by the service. Never an account id or a phone number. */
  by?: string;
  started?: { kind: 'trigger' | 'tap' | 'schedule' | 'transition' | 'panel' | 'webtrigger' | 'agent'; ref?: string; agent?: AgentId };
  ranOn?: 'forge' | 'worker' | 'validator';
  /** The stored model id; absent for fixed rules. */
  model?: string;
  /** Measured time. Absent when it was not measured: never a guess. */
  ms?: number;
  in?: { frames?: string[]; said?: string; step?: string; limit?: string; steps?: { no: number; proven: boolean }[]; procedure?: string; params?: string };
  out?: { mark?: 'green' | 'suspicious' | 'refused' | 'ok'; text?: string; reasons?: { frame?: number; quote?: string; text: string }[] };
  /** Written by Reset the demo. */
  sample?: boolean;
};
export type HopState = 'held' | 'open' | 'ok';
export type HopWho = { name: string; role: string };
/** One row of the lens: a unit an agent touched, and the person it waits on now. */
export type HopUnit = {
  unitId: string; issueKey: string; state: HopState; chain: AgentId[];
  /** Each chain agent's latest time, in chain order; and Iris's latest mark (an outlined square beside her time). */
  times: string[]; mark?: 'green' | 'suspicious';
  who: HopWho; step?: number; at: string; sample?: boolean;
};

export const HOPS_MAX = 12;
/** A punch item's state bucket as the lens colours it. */
export const hopState = (b: 'open' | 'fixing' | 'verified'): HopState => (b === 'fixing' ? 'held' : b === 'verified' ? 'ok' : 'open');
export const HOPS_TTL_DAYS = 30;
export const INDEX_MAX = 24;
export const INDEX_TTL_DAYS = 2;
export const HOPS_INDEX = 'hops:index';
export const hopsKey = (issueKey: string) => `hops:${issueKey}`;
/**
 * Actions whose answer is money (bill totals, holds, retainage, who pays): never an item's hop. Hops become agent notes
 * on the item's Teamwork Graph record, which every licensed user can read; money is for the billing group only.
 */
export const MONEY_ACTIONS: ReadonlySet<string> = new Set(['bill-statement', 'contractor-scorecard', 'vp-brief', 'draft-payer', 'graph-patterns']);
/** True when a hop's text is a money action's answer (hops saved before 21 Dec can hold one). */
export const isMoneyHop = (h: Hop) => [...MONEY_ACTIONS].some((a) => h.out?.text?.startsWith(`${a}:`));

/** Every string clipped, at most 3 reasons and 6 frames: a hop stays under about 700 bytes. */
export function clipHop(h: Hop): Hop {
  const c = (s: string | undefined, n: number) => (s === undefined ? undefined : clip(String(s), n));
  const drop = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
  return drop({
    agent: h.agent,
    at: h.at,
    by: c(h.by, 60),
    started: h.started && drop({ kind: h.started.kind, ref: c(h.started.ref, 60), agent: h.started.agent }),
    ranOn: h.ranOn,
    model: c(h.model, 80),
    ms: typeof h.ms === 'number' && Number.isFinite(h.ms) && h.ms >= 0 ? Math.round(h.ms) : undefined,
    in: h.in && drop({ frames: h.in.frames?.slice(0, 6).map((k) => String(k).slice(0, 80)), said: c(h.in.said, 200), step: c(h.in.step, 40), limit: c(h.in.limit, 60), steps: h.in.steps?.slice(0, 12).map((s) => ({ no: Number(s.no), proven: !!s.proven })), procedure: c(h.in.procedure, 60), params: c(h.in.params, 200) }),
    out: h.out && drop({ mark: h.out.mark, text: c(h.out.text, 160), reasons: h.out.reasons?.slice(0, 3).map((r) => drop({ frame: r.frame, quote: c(r.quote, 160), text: clip(String(r.text ?? ''), 160) })) }),
    sample: h.sample || undefined,
  });
}

/** The agents in a unit's chain, in the order they first worked on it (people are drawn apart, as the hard hat). */
export const chainOf = (hops: Hop[]): AgentId[] => [...new Set(hops.flatMap((h) => (h.agent === 'person' ? [] : [h.agent])))];

type HopStore = { getMeta<T>(k: string): Promise<T | undefined>; putMeta(k: string, v: unknown, ttlDays?: number): Promise<void> };

/**
 * Adds hops to an item's log (newest last, the last HOPS_MAX kept) and moves its unit to the top of the lens index.
 * head: the unit, its state and who it waits on now; a field left out keeps the index row's last value. collapse: a
 * hop that repeats daily or on every write (Belle, Archie) replaces that agent's earlier hops: one per item, the newest.
 * shortcut: read then write with no lock, so two hops on one item in the same instant can lose one. Upgrade to the
 * store's atomically if that shows up in a rehearsal.
 */
export async function appendHops(store: HopStore, issueKey: string, hops: Hop[], head: Partial<HopUnit> & { unitId: string; state: HopState }, collapse = false): Promise<void> {
  if (!hops.length) return;
  const [had, index] = await Promise.all([store.getMeta<Hop[]>(hopsKey(issueKey)), store.getMeta<HopUnit[]>(HOPS_INDEX)]);
  const before = Array.isArray(had) ? had : [];
  const kept = collapse ? before.filter((h) => h.agent !== hops[0].agent) : before;
  const log = [...kept, ...hops.map(clipHop)].slice(-HOPS_MAX);
  await store.putMeta(hopsKey(issueKey), log, HOPS_TTL_DAYS);
  const rows = Array.isArray(index) ? index : [];
  const prev = rows.find((r) => r.issueKey === issueKey);
  const who = head.who ?? prev?.who;
  if (!who) return;
  const step = head.step ?? prev?.step;
  const chain = chainOf(log);
  const latest = (a: AgentId) => [...log].reverse().find((h) => h.agent === a);
  const mark = latest('iris')?.out?.mark;
  const row: HopUnit = { unitId: head.unitId, issueKey, state: head.state, chain, times: chain.map((a) => latest(a)!.at), ...(mark === 'green' || mark === 'suspicious' ? { mark } : {}), who: { name: clip(who.name, 60), role: clip(who.role, 40) }, ...(step ? { step } : {}), at: log[log.length - 1].at, ...(log.every((h) => h.sample) ? { sample: true } : {}) };
  await store.putMeta(HOPS_INDEX, [row, ...rows.filter((r) => r.issueKey !== issueKey)].slice(0, INDEX_MAX), INDEX_TTL_DAYS);
}

/** The model's plain name for a stored id: the fallback says so; a preview sample says no model ran. */
export function modelWords(model: string | undefined): string | undefined {
  if (!model) return undefined;
  if (/gemma/i.test(model)) return 'Gemma 4 26B, Workers AI';
  if (/mistral/i.test(model)) return 'Mistral Small 3.1 24B, Workers AI';
  if (/^sample/i.test(model)) return 'No model ran for this one';
  return model;
}

/** A step's limit in words for the page: "at most 1.5 psi drop in 15 min" (formatLimit's "<=" is the page's own syntax). */
export const limitWords = (l: { op: '<=' | '>='; value: number; unit: string; period?: string }) => `${l.op === '<=' ? 'at most' : 'at least'} ${l.value} ${l.unit}${l.period ? ` in ${l.period}` : ''}`;

/** "1.8 s", or "under 0.1 s". */
export const tookWords = (ms: number) => (ms < 100 ? 'under 0.1 s' : `${(ms / 1000).toFixed(1)} s`);
