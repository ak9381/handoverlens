// Public mode (no sign-in): anyone with the phone app sends a photo, words and a ZIP; Gemma 4 reads it with the same
// model call as the Forge /look route (look.ts, runLook in worker.ts),
// fixed rules give the safety line, and the published fixer directory lists who is near. Nothing the person sends is
// stored: not the photo, not the words, not the ZIP, not the IP (the rate count is keyed by a hash of IP and day).
// See docs/superpowers/specs/2026-12-15-public-phone-design.md.
import { fixerName, fixerTradeKey, publicSearch, tradeLicenceUrl, stateOfZip, validZip } from '../../src/core/fixer';
import { nearestFixers, type Fixer } from '../../src/core/fixerNetwork';
import { checkBuilder, checkSnapshot, demoDirectory, type PublishedBuilder, type PublishedFixer } from '../../src/core/publicDirectory';
import { milesBetween, zipPoint } from '../../src/core/nearby';
import { hazardKind, SAFETY } from '../../src/core/safety';
import { askFixer, packForZip, rightsOf, RIGHTS_NOTE, type AskStep, type Rights } from '../../src/core/ownerNext';
import { STARTER_PROCEDURES } from '../../src/seed/starter';
import type { LookInput, LookOut } from './look';

// The safety rules live in src/core/safety.ts so the owner's report in the app reads the same table.
export { HAZARDS, SAFETY, hazardKind, hazardOf, type Hazard } from '../../src/core/safety';

/** The shared photo read (worker.ts runLook): the same models, prompt and checks as the Forge /look route. */
export type LookRunner = (i: LookInput) => Promise<LookOut | { error: string }>;

/** The KV calls public mode makes (Workers KV satisfies it; tests pass a fake). */
export type PublicKV = {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string, o?: { expirationTtl?: number }): Promise<void>;
  list(o: { prefix: string }): Promise<{ keys: { name: string }[] }>;
};
export type PublicEnv = {
  STATE: PublicKV;
  PUBLIC_LOOKS_PER_DAY?: string;
  PUBLIC_ROUNDS_PER_DAY?: string;
  PUBLIC_LOOKS_TOTAL_PER_DAY?: string;
  PUBLIC_FIXER_LOOKUPS_PER_DAY?: string;
  PUBLIC_DEMO_FIXERS?: string;
};

export const MAX_IMAGE_CHARS = 200_000;
export const MAX_IMAGE_PX = 768;
export const MAX_ROUNDS = 3;
export const FIXERS_SHOWN = 5;
export const LABEL = 'What we see (a suggestion)';
export const DIRECTORY_NOTE = 'Results come from fixers who joined SmartSnagFix. We have not checked them.';
export const FICTIONAL_NOTE = 'These fixers come with Skyline.';
const DAY_TTL_S = 2 * 86_400;

/** Width and height from a JPEG's frame header (SOF0 to SOF15 but not DHT, JPG or DAC); undefined if not a JPEG. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | undefined {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return undefined;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + len;
  }
  return undefined;
}

function b64bytes(s: string): Uint8Array | undefined {
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
    return out;
  } catch {
    return undefined;
  }
}

export type LookAsk = { image?: string; pin?: { x: number; y: number }; seen?: string; words: string; zip: string; round: number; answers: { q: string; a: string }[] };
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The request, checked: round 1 needs the photo, rounds 2 and 3 are text only and carry the first reading and the answers so far. */
export function checkLook(b: unknown): { ok: true; ask: LookAsk } | { ok: false; status: number; problem: string } {
  const r = (b ?? {}) as Record<string, unknown>;
  const round = Number(r.round ?? 1);
  if (!Number.isInteger(round) || round < 1 || round > MAX_ROUNDS) return { ok: false, status: 400, problem: `round is 1 to ${MAX_ROUNDS}.` };
  const zip = clip(r.zip, 10);
  if (!validZip(zip)) return { ok: false, status: 400, problem: 'Give a 5 digit US ZIP, like 78701.' };
  const words = clip(r.words, 500);
  const raw = Array.isArray(r.answers) ? r.answers : [];
  if (raw.length > MAX_ROUNDS - 1) return { ok: false, status: 400, problem: 'At most 2 answers.' };
  const answers = raw.map((x) => ({ q: clip((x as { q?: unknown })?.q, 200), a: clip((x as { a?: unknown })?.a, 200) })).filter((x) => x.a);
  if (answers.length !== round - 1) return { ok: false, status: 400, problem: 'Send one answer for each round so far.' };
  if (round > 1) {
    if (r.image !== undefined) return { ok: false, status: 400, problem: 'Only the first round carries the photo.' };
    const seen = clip(r.seen, 400);
    if (!seen) return { ok: false, status: 400, problem: 'Send the first reading (seen) with the answers.' };
    return { ok: true, ask: { words, zip, round, answers, seen } };
  }
  const image = r.image;
  if (typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,')) return { ok: false, status: 400, problem: 'Send the photo as a JPEG data URL.' };
  if (image.length > MAX_IMAGE_CHARS) return { ok: false, status: 413, problem: 'The photo is too large. Send it at 768 px or less.' };
  const bytes = b64bytes(image.slice('data:image/jpeg;base64,'.length));
  const size = bytes && jpegSize(bytes);
  if (!size) return { ok: false, status: 400, problem: 'The photo is not a JPEG.' };
  if (size.w > MAX_IMAGE_PX || size.h > MAX_IMAGE_PX) return { ok: false, status: 413, problem: 'The photo is too large. Send it at 768 px or less.' };
  const p = r.pin as { x?: unknown; y?: unknown } | undefined;
  const pin = p && typeof p.x === 'number' && typeof p.y === 'number' && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? { x: p.x, y: p.y } : undefined;
  return { ok: true, ask: { image, ...(pin ? { pin } : {}), words, zip, round: 1, answers: [] } };
}

/** The caller's daily key: a hash of IP and day, so the IP itself is never stored. */
export async function callerKey(ip: string, day: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${day}|${ip}`));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/**
 * Adds one to a daily count if it is under the cap; false when it is full.
 * shortcut: KV has no atomic add, so two calls in the same instant can both pass; move to a Durable Object if abuse shows.
 */
export async function take(kv: PublicKV, key: string, cap: number): Promise<boolean> {
  const n = Number((await kv.get(key, 'json')) ?? 0);
  if (!(cap > 0) || n >= cap) return false;
  await kv.put(key, String(n + 1), { expirationTtl: DAY_TTL_S });
  return true;
}

export type PublicFixerRow = { name: string; trades: string[]; miles?: number; /** Compass bearing from the ZIP, for the distance rings. */ bearing?: number; licence: string; licenceState: string; licenseUrl?: string; phone?: string; email?: string; since?: string; fictional?: true };

/** Nearest first, with the nearestFixers code of the fixer network; up to FIXERS_SHOWN. Never ranked by anything else. */
export function fixersNear(directory: PublishedFixer[], trade: string, zip: string): PublicFixerRow[] {
  const asFixers: Fixer[] = directory.map((f, i) => ({ id: String(i), name: f.name, trades: f.trades, baseZip: f.baseZip, radiusMiles: f.radiusMiles, licence: f.licence, licenceState: f.licenceState, contact: '', status: 'approved' }));
  return nearestFixers(asFixers, trade, zip, FIXERS_SHOWN).map(({ fixer, miles, bearing }) => {
    const f = directory[Number(fixer.id)];
    const lic = tradeLicenceUrl(trade, f.licenceState);
    return { name: f.name, trades: f.trades, ...(miles !== undefined ? { miles } : {}), ...(bearing !== undefined ? { bearing } : {}), licence: f.fictional ? '' : f.licence, licenceState: f.licenceState, ...(lic ? { licenseUrl: lic } : {}), ...(f.phone ? { phone: f.phone } : {}), ...(f.email ? { email: f.email } : {}), ...(f.since ? { since: f.since } : {}), ...(f.fictional ? { fictional: true as const } : {}) };
  });
}

/** The starter procedure a fixer trade's repair follows (src/seed/starter.ts); none for drywall and painting. */
const TRADE_PROCEDURE: Record<string, string> = {
  plumber: 'SP-WP-01', 'mold-water': 'SP-WP-01', electrician: 'SP-EL-01', hvac: 'SP-ME-01', 'structural-engineer': 'SP-ST-01', roofer: 'SP-EN-01', 'general-contractor': 'SP-EN-01',
};

/**
 * After the fixers: the state's rules (Texas and California only, information not advice) and the steps to ask the
 * fixer to show, from the starter procedure library. Rules and library only, never the model.
 */
export function rightsAndAsk(trade: string, zip: string): { rights?: Rights; rightsNote: string; ask?: { title: string; steps: AskStep[] } } {
  const pack = packForZip(zip);
  const proc = STARTER_PROCEDURES.find((p) => p.procedureId === TRADE_PROCEDURE[trade]);
  return { ...(pack ? { rights: rightsOf(pack) } : {}), rightsNote: RIGHTS_NOTE, ...(proc ? { ask: { title: proc.title.replace(/^Starter /, ''), steps: askFixer(proc.steps) } } : {}) };
}

/** Every site's pushed snapshot, plus the fictional DemoDev fixers while the demo is on. */
async function directory(env: PublicEnv): Promise<PublishedFixer[]> {
  const out: PublishedFixer[] = env.PUBLIC_DEMO_FIXERS === 'on' ? demoDirectory() : [];
  // shortcut: one KV read per installation on each lookup; cache a merged copy when installs pass a few hundred.
  const keys = await env.STATE.list({ prefix: 'pubdir:' });
  for (const k of keys.keys) {
    const snap = (await env.STATE.get(k.name, 'json')) as PublishedFixer[] | null;
    if (Array.isArray(snap)) out.push(...snap);
  }
  return out;
}

/** Builders whose homes are near the ZIP (within 25 miles of the property's ZIP): their report and join links. */
const BUILDER_MILES = 25;
async function buildersNear(env: PublicEnv, zip: string): Promise<Omit<PublishedBuilder, 'zip'>[]> {
  const here = zipPoint(zip);
  if (!here) return [];
  const out: Omit<PublishedBuilder, 'zip'>[] = [];
  for (const k of (await env.STATE.list({ prefix: 'pubbuilder:' })).keys) {
    const b = (await env.STATE.get(k.name, 'json')) as PublishedBuilder | null;
    const at = b ? zipPoint(b.zip) : undefined;
    if (b && at && milesBetween(here, at) <= BUILDER_MILES) out.push({ name: b.name, reportUrl: b.reportUrl, ...(b.joinUrl ? { joinUrl: b.joinUrl } : {}) });
  }
  return out;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** /public/* routes. verifyInstall checks the Forge Invocation Token and gives the installation, for the directory push only. */
export async function publicRoute(req: Request, env: PublicEnv, verifyInstall: () => Promise<string | undefined>, look: LookRunner | undefined): Promise<Response> {
  const path = new URL(req.url).pathname;
  const day = new Date().toISOString().slice(0, 10);
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';

  if (path === '/public/directory' && req.method === 'POST') {
    const install = await verifyInstall();
    if (!install) return new Response('Unauthorized', { status: 401 });
    const snap = checkSnapshot(await req.clone().json().catch(() => null));
    if (!snap.ok) return json({ error: snap.problem }, 400);
    const body = (await req.clone().json().catch(() => null)) as { builder?: unknown } | null;
    const builder = body?.builder === undefined ? undefined : checkBuilder(body.builder);
    if (builder && !builder.ok) return json({ error: builder.problem }, 400);
    await env.STATE.put(`pubdir:${install}`, JSON.stringify(snap.fixers));
    // The builder's portal links: replaced on every push, gone when a push has none.
    if (builder) await env.STATE.put(`pubbuilder:${install}`, JSON.stringify(builder.builder));
    else if (await env.STATE.get(`pubbuilder:${install}`, 'json')) await env.STATE.put(`pubbuilder:${install}`, 'null');
    return json({ ok: true, count: snap.fixers.length });
  }

  if (path === '/public/fixers' && req.method === 'GET') {
    const q = new URL(req.url).searchParams;
    const name = fixerName(q.get('trade') ?? '');
    const zip = clip(q.get('zip'), 10);
    const search = publicSearch(q.get('trade') ?? '', zip);
    if (!name || !search) return json({ error: 'Give a trade we know and a 5 digit US ZIP.' }, 400);
    if (!(await take(env.STATE, `pub:fixers:${await callerKey(ip, day)}`, Number(env.PUBLIC_FIXER_LOOKUPS_PER_DAY ?? '60')))) return json({ error: 'Too many lookups today. Try again tomorrow.' }, 429);
    const key = fixerTradeKey(q.get('trade') ?? '')!;
    const rows = fixersNear(await directory(env), key, zip);
    const licenceUrl = tradeLicenceUrl(key, stateOfZip(zip));
    const builders = await buildersNear(env, zip);
    return json({ zip, trade: key, tradeLabel: name.tradeLabel, fixers: rows, note: DIRECTORY_NOTE, mapsUrl: search.mapsUrl, ...(licenceUrl ? { licenceUrl } : {}), ...rightsAndAsk(key, zip), ...(builders.length ? { builders } : {}) });
  }

  if (path === '/public/look' && req.method === 'POST') {
    if (Number(req.headers.get('content-length') ?? '0') > MAX_IMAGE_CHARS + 4_000) return json({ error: 'The photo is too large. Send it at 768 px or less.' }, 413);
    const checked = checkLook(await req.json().catch(() => null));
    if (!checked.ok) return json({ error: checked.problem }, checked.status);
    const ask = checked.ask;
    if (!look) return json({ error: 'The photo reader is not set up.' }, 503);
    const who = await callerKey(ip, day);
    const usedUp = () => json({ error: 'The photo read is used up for today.' }, 429);
    // The caller's own limit first: a caller over it never uses a slot of the day's total.
    if (ask.round === 1) {
      if (!(await take(env.STATE, `pub:look:${who}`, Number(env.PUBLIC_LOOKS_PER_DAY ?? '10')))) return usedUp();
    } else if (!(await take(env.STATE, `pub:round:${who}`, Number(env.PUBLIC_ROUNDS_PER_DAY ?? '20')))) return usedUp();
    // Every round is a model call, so every round counts against the day's total for everyone (bounds the Workers AI bill).
    if (!(await take(env.STATE, `pub:looks:${day}`, Number(env.PUBLIC_LOOKS_TOTAL_PER_DAY ?? '500')))) return usedUp();
    const input: LookInput = ask.round === 1
      ? { frame: ask.image, ...(ask.pin ? { pin: ask.pin } : {}), words: ask.words, room: 'a room at home' }
      : { words: ask.words, room: 'a room at home', seen: ask.seen, history: ask.answers };
    const read = await look(input);
    if ('error' in read) return json({ error: 'The photo reader is busy. Try again in a minute.' }, 502);
    const hazard = hazardKind(read.hazard, read.trade, [ask.words, ...ask.answers.map((a) => a.a)].join(' '));
    // At most 2 follow-up questions: the last round asks nothing.
    const question = ask.round < MAX_ROUNDS && read.question ? read.question : undefined;
    return json({ label: LABEL, seen: read.seen, trade: read.trade, tradeLabel: fixerName(read.trade)?.tradeLabel ?? read.trade, hazard, safety: SAFETY[hazard], round: ask.round, ...(question ? { question, choices: ['Yes', 'No', 'Not sure'] } : {}) });
  }

  return new Response('Not found', { status: 404 });
}
