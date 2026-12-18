// SmartSnagFix Auditor: a Forge remote agent (rovo:agentConnector, A2A 1.0 JSON-RPC) on Cloudflare Workers.
// Assign a punch item to it, or @mention it: it reads the item's handoverlens.gate snapshot with the user's own
// Jira token and replies with what is missing, cited. It can't change anything in Jira. "Read the photo on HL-61" gets
// the stored photo read (handoverlens.look) instead; no image passes through Rovo.
// Photo read (/look): the capture trigger sends the crop around the pin; Gemma 4 on Workers AI reads it (Mistral if not).
// Room in 3D (/scan): SmartSnagFix's resolver sends a phone video's still frames (invokeRemote, same token check); this
// passes them to Meta's VGGT on fal under a daily cap and hands the point cloud (GLB) back. It keeps only job ids.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { addSpend, lookAnswer, noSnapshotAnswer, plainAnswer, readInvocation, task, underCap, wantsPhoto, type GateSnapshot, type Spend, type StoredLook } from './auditor';
import {
  addScan, checkFrames, FAL_SUBMIT_URL, falInput, MAX_GLB_BYTES, NOT_SET_UP, readPointCloud, readStatus, readSubmit, SCAN_ID, SCAN_TTL_S, TOO_LARGE, underScanCap,
  type ScanCount, type ScanJob,
} from './scan';
import { publicRoute, type PublicEnv } from './public';
import { addLook, checkCriticalInput, checkInspectInput, checkLookInput, criticalModelInput, cropBox, CROP_PX, FRAME_PX, inspectModelInput, LOOK_MODELS, modelInput, readCritical, readInspect, readLook, replyText, underLookCap, type CriticalInput, type CriticalOut, type InspectInput, type InspectOut, type LookCount, type LookInput, type LookOut } from './look';
import { checkCompareInput, compareModelInput, cropSpots, readCompare, type CompareInput, type CompareOut, type Spot } from './compare';

export interface Env {
  FORGE_APP_ID: string;
  /** Room in 3D: fal's API key (a secret), scans per day, and a high per-scan estimate for the shared USD cap. */
  FAL_KEY?: string;
  DAILY_SCANS_CAP?: string;
  /** All sites together, per day: bounds the paid model whatever the number of installs. */
  DAILY_SCANS_TOTAL_CAP?: string;
  /** Room scans' spend cap (USD per day). */
  DAILY_SCAN_USD_CAP?: string;
  EST_USD_PER_SCAN?: string;
  STATE: KVNamespace;
  /** Photo read: Workers AI (no key; the account's own binding) and Cloudflare Images for the crop around the pin. */
  AI: Ai;
  IMAGES?: ImagesBinding;
  DAILY_LOOKS_CAP?: string;
  DAILY_LOOKS_TOTAL_CAP?: string;
  /** Total time for one look, both models together (ms). */
  LOOK_BUDGET_MS?: string;
}
// Public mode's bindings and caps (src/public.ts): Workers AI and the daily limits.
export type WorkerEnv = Env & PublicEnv;

type Fit = { app?: { apiBaseUrl?: string; installationId?: string }; context?: { cloudId?: string } };

const JWKS = createRemoteJWKSet(new URL('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const rpcError = (id: unknown, code: number, message: string) => json({ jsonrpc: '2.0', id, error: { code, message } });

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/healthz') return new Response('ok');
    // Public mode: no sign-in, except the directory push, which carries the Forge token like every other route.
    // The photo read is the same call as /look (runLook): the crop around the pin, Gemma 4, then Mistral.
    if (url.pathname.startsWith('/public/')) {
      const install = async () => { const f = await verifyFit(req, env); return f ? installOf(f) || undefined : undefined; };
      return publicRoute(req, env, install, env.AI ? async (i) => runLook(env, i.history?.length ? i : await prepareImages(env, i)) : undefined);
    }
    if (url.pathname === '/look') {
      if (req.method !== 'POST') return new Response('Not found', { status: 404 });
      const fit = await verifyFit(req, env);
      if (!fit) return new Response('Unauthorized', { status: 401 });
      return lookRoute(req, env, fit);
    }
    const scanRoute = url.pathname === '/scan' ? 'start' : /^\/scan\/[^/]+$/.test(url.pathname) ? 'poll' : undefined;
    if (scanRoute === 'start' && req.method !== 'POST') return new Response('Not found', { status: 404 });
    if (scanRoute === 'poll' && req.method !== 'GET') return new Response('Not found', { status: 404 });
    if (!scanRoute && (url.pathname !== '/a2a/json-rpc' || req.method !== 'POST')) return new Response('Not found', { status: 404 });

    // Every call must carry a Forge Invocation Token for this app.
    const fit = await verifyFit(req, env);
    if (!fit) return new Response('Unauthorized', { status: 401 });
    if (scanRoute === 'start') return startScan(req, env, fit);
    if (scanRoute === 'poll') return pollScan(url.pathname.slice('/scan/'.length), env, fit);

    const body = (await req.json().catch(() => null)) as { id?: unknown; method?: string; params?: Record<string, unknown> } | null;
    if (!body?.method) return rpcError(null, -32600, 'Invalid request');
    const now = new Date().toISOString();

    if (body.method === 'GetTask') {
      const t = await env.STATE.get(`task:${String(body.params?.id)}`, 'json');
      return t ? json({ jsonrpc: '2.0', id: body.id, result: t }) : rpcError(body.id, -32001, 'Task not found');
    }
    if (body.method === 'CancelTask') return rpcError(body.id, -32002, 'Task already finished');
    if (body.method !== 'SendMessage' && body.method !== 'SendStreamingMessage') return rpcError(body.id, -32004, 'Unsupported operation');

    // Rovo chat sends an empty contextId for a new chat: start a new context then.
    const contextId = String((body.params?.message as { contextId?: string } | undefined)?.contextId || crypto.randomUUID());
    const id = crypto.randomUUID();
    const inv = readInvocation(body.params);
    let t;
    if (!inv.issueKey) {
      t = task(id, contextId, 'TASK_STATE_INPUT_REQUIRED', 'Which punch item? Give me its key, for example HL-3.', now);
    } else if (wantsPhoto(inv.text)) {
      // "Read the photo on HL-61": the stored photo read, as the user who asked. No image passes through Rovo.
      t = task(id, contextId, 'TASK_STATE_COMPLETED', lookAnswer(inv.issueKey, await readProperty<StoredLook>(req, fit, inv.issueKey, 'handoverlens.look')), now);
    } else {
      const snap = await readProperty<GateSnapshot>(req, fit, inv.issueKey, 'handoverlens.gate');
      if (!snap) {
        t = task(id, contextId, 'TASK_STATE_COMPLETED', noSnapshotAnswer(inv.issueKey), now);
      } else {
        // Rule-built text only: no model words the Auditor's reply.
        t = task(id, contextId, 'TASK_STATE_COMPLETED', plainAnswer(inv.issueKey, snap), now);
      }
    }
    await env.STATE.put(`task:${id}`, JSON.stringify(t), { expirationTtl: 86_400 });
    return json({ jsonrpc: '2.0', id: body.id, result: { task: t } });
  },
};

async function verifyFit(req: Request, env: Env): Promise<Fit | undefined> {
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { payload } = await jwtVerify(token, JWKS, { issuer: 'forge/invocation-token', audience: `ari:cloud:ecosystem::app/${env.FORGE_APP_ID}` });
    return payload as Fit;
  } catch {
    return undefined;
  }
}

/** Which installation a scan belongs to: one site can never poll another site's scan. */
const installOf = (fit: Fit) => String(fit.app?.installationId ?? fit.context?.cloudId ?? '');
const falHeaders = (env: Env) => ({ Authorization: `Key ${env.FAL_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' });

async function startScan(req: Request, env: Env, fit: Fit): Promise<Response> {
  if (!env.FAL_KEY) return json({ error: NOT_SET_UP }, 503);
  const install = installOf(fit);
  if (!install) return json({ error: 'Unknown site.' }, 400);
  const body = (await req.json().catch(() => null)) as { frames?: unknown } | null;
  const bad = checkFrames(body?.frames);
  if (bad) return json({ error: bad }, 400);
  const frames = body!.frames as string[];

  const today = new Date().toISOString().slice(0, 10);
  // Each site has its own daily count, so one busy site never uses up another's; a total and a spend cap of the
  // scans' own bound the paid model. KV has no atomic add: two starts in the same instant
  // can both pass, a small overshoot the caps' margins absorb.
  const usedUp = () => json({ error: "Today's room scans are used up. Try again tomorrow." }, 429);
  const siteKey = `scans:${install}`;
  const siteCount = ((await env.STATE.get(siteKey, 'json')) as ScanCount | null) ?? undefined;
  if (!underScanCap(siteCount, today, Number(env.DAILY_SCANS_CAP ?? '20'))) return usedUp();
  const count = ((await env.STATE.get('scans', 'json')) as ScanCount | null) ?? undefined;
  if (!underScanCap(count, today, Number(env.DAILY_SCANS_TOTAL_CAP ?? '100'))) return usedUp();
  const spend = ((await env.STATE.get('scan-spend', 'json')) as Spend | null) ?? undefined;
  if (!underCap(spend, today, Number(env.DAILY_SCAN_USD_CAP ?? '2'), Number(env.DAILY_SCANS_TOTAL_CAP ?? '100'))) return usedUp();

  const r = await fetch(FAL_SUBMIT_URL, { method: 'POST', signal: AbortSignal.timeout(20_000), headers: falHeaders(env), body: JSON.stringify(falInput(frames)) }).catch(() => undefined);
  const sub = r?.ok ? readSubmit(await r.json().catch(() => null)) : undefined;
  if (!sub) return json({ error: 'The 3D service is busy. Try again in a minute.' }, 502);
  await env.STATE.put(siteKey, JSON.stringify(addScan(siteCount, today)), { expirationTtl: 2 * SCAN_TTL_S });
  await env.STATE.put('scans', JSON.stringify(addScan(count, today)), { expirationTtl: 2 * SCAN_TTL_S });
  await env.STATE.put('scan-spend', JSON.stringify(addSpend(spend, today, Number(env.EST_USD_PER_SCAN ?? '0.04'))), { expirationTtl: 2 * SCAN_TTL_S });
  const scanId = crypto.randomUUID();
  const job: ScanJob = { install, ...sub, at: new Date().toISOString() };
  await env.STATE.put(`scan:${scanId}`, JSON.stringify(job), { expirationTtl: SCAN_TTL_S });
  return json({ scanId });
}

/** Running, failed, or done: then the GLB itself (raw bytes, model/gltf-binary), straight from fal's file. */
async function pollScan(scanId: string, env: Env, fit: Fit): Promise<Response> {
  if (!env.FAL_KEY) return json({ error: NOT_SET_UP }, 503);
  const job = SCAN_ID.test(scanId) ? ((await env.STATE.get(`scan:${scanId}`, 'json')) as ScanJob | null) : null;
  if (!job || job.install !== installOf(fit)) return json({ error: 'Unknown scan. Start it again.' }, 404);
  const st = await fetch(job.statusUrl, { headers: falHeaders(env), signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
  // A hiccup on fal's side is not the end of the scan: the panel asks again in a few seconds.
  if (!st || st.status >= 500) return json({ state: 'running' });
  if (!st.ok) return json({ state: 'failed', message: 'The 3D service lost this scan. Try again.' });
  const status = readStatus(await st.json().catch(() => null));
  if (status.state !== 'completed') return json(status);
  const res = await fetch(job.responseUrl, { headers: falHeaders(env), signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
  if (!res?.ok) return json({ state: 'running' });
  const pc = readPointCloud(await res.json().catch(() => null));
  if ('error' in pc) return json({ state: 'failed', message: pc.error });
  const file = await fetch(pc.url, { signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
  if (!file?.ok) return json({ state: 'running' });
  const declared = Number(file.headers.get('content-length') ?? '0');
  if (declared > MAX_GLB_BYTES) return json({ state: 'failed', message: TOO_LARGE });
  const glb = await file.arrayBuffer();
  if (glb.byteLength > MAX_GLB_BYTES) return json({ state: 'failed', message: TOO_LARGE });
  return new Response(glb, { headers: { 'Content-Type': 'model/gltf-binary' } });
}

/** Photo read: caps per site and in total, then the models. The Worker keeps nothing about the image. */
async function lookRoute(req: Request, env: Env, fit: Fit): Promise<Response> {
  const install = installOf(fit);
  if (!install) return json({ error: 'Unknown site.' }, 400);
  const body = (await req.json().catch(() => null)) as { mode?: unknown } | null;
  // Before and after check: the same route, caps and models; two photos instead of one.
  const compare = body?.mode === 'compare';
  // A critical step's video check (frames, his words, the step) and the plan's critical marks (text): same caps and models.
  const inspect = body?.mode === 'inspect';
  const critical = body?.mode === 'critical';
  const input = compare ? checkCompareInput(body) : inspect ? checkInspectInput(body) : critical ? checkCriticalInput(body) : checkLookInput(body);
  if (typeof input === 'string') return json({ error: input }, 400);
  const today = new Date().toISOString().slice(0, 10);
  const siteKey = `looks:${install}`;
  const site = ((await env.STATE.get(siteKey, 'json')) as LookCount | null) ?? undefined;
  const all = ((await env.STATE.get('looks', 'json')) as LookCount | null) ?? undefined;
  if (!underLookCap(site, today, Number(env.DAILY_LOOKS_CAP ?? '200')) || !underLookCap(all, today, Number(env.DAILY_LOOKS_TOTAL_CAP ?? '2000'))) {
    return json({ error: "The photo read is resting until tomorrow. You can still raise the item and add words." }, 429);
  }
  // Counted before the model runs: a failing model still costs, and KV has no atomic add (a small overshoot is fine).
  await env.STATE.put(siteKey, JSON.stringify(addLook(site, today)), { expirationTtl: 2 * 86_400 });
  await env.STATE.put('looks', JSON.stringify(addLook(all, today)), { expirationTtl: 2 * 86_400 });
  if (inspect || critical) {
    const r = inspect ? await runInspect(env, input as InspectInput) : await runCritical(env, input as CriticalInput);
    return 'error' in r ? json(r, 502) : json(r);
  }
  const r = compare ? await runCompare(env, await prepareCompare(env, input as CompareInput)) : await runLook(env, (input as LookInput).history?.length ? (input as LookInput) : await prepareImages(env, input as LookInput));
  return 'error' in r ? json(r, 502) : json(r);
}

/** One photo cut around a spot (the same square as the photo read), or as it came when Images is missing or fails. */
async function cutAround(env: Env, dataUrl: string, spot: Spot | undefined): Promise<string> {
  if (!env.IMAGES || !spot) return dataUrl;
  try {
    const bytes = b64(dataUrl);
    const info = (await env.IMAGES.info(stream(bytes))) as { width?: number; height?: number };
    if (!info.width || !info.height) return dataUrl;
    const b = cropBox(info.width, info.height, spot);
    const cut = await env.IMAGES.input(stream(bytes))
      .transform({ trim: { left: b.left, top: b.top, right: b.right, bottom: b.bottom } })
      .transform({ width: Math.min(CROP_PX, b.side) })
      .output({ format: 'image/jpeg', quality: 85 });
    return await toDataUrl(cut.response());
  } catch (e) {
    console.log(`compare: crop failed, photo as is (${String(e).slice(0, 120)})`);
    return dataUrl;
  }
}

/** Both photos cut around the pointed spot; a photo with no spot is cut at its center when the other has one. */
async function prepareCompare(env: Env, i: CompareInput): Promise<CompareInput> {
  const at = cropSpots(i);
  const [before, after] = await Promise.all([cutAround(env, i.before, at.before), cutAround(env, i.after, at.after)]);
  return { ...i, before, after };
}

/** Gemma first, Mistral if Gemma errors, times out or answers off the schema; the same budget as the photo read. */
export function runCompare(env: Env, i: CompareInput, models: readonly string[] = LOOK_MODELS) {
  return runModels<CompareOut>(env, models, (m) => compareModelInput(m, i), readCompare, 'compare', 'The photos could not be compared just now.');
}

/** Gemma first, Mistral if Gemma errors, times out or answers off the schema; the same budget as the photo read. */
export function runInspect(env: Env, i: InspectInput, models: readonly string[] = LOOK_MODELS) {
  return runModels<InspectOut>(env, models, (m) => inspectModelInput(m, i), (t) => readInspect(t, i.frames.length), 'inspect', 'The video could not be checked just now.');
}

export function runCritical(env: Env, i: CriticalInput, models: readonly string[] = LOOK_MODELS) {
  return runModels<CriticalOut>(env, models, (m) => criticalModelInput(m, i), (t) => readCritical(t, i.steps.map((x) => x.no)), 'critical', 'The steps could not be read just now.');
}

const b64 = (s: string) => Uint8Array.from(atob(s.slice(s.indexOf(',') + 1)), (c) => c.charCodeAt(0));
const stream = (bytes: Uint8Array) => new Blob([bytes]).stream();
async function toDataUrl(r: Response) {
  const bytes = new Uint8Array(await r.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(s)}`;
}

/** The crop around the pin and a small whole frame, cut here when the phone sent no crop. Any failure keeps the frame as is. */
async function prepareImages(env: Env, i: LookInput): Promise<LookInput> {
  if (!env.IMAGES || !i.frame) return i;
  try {
    const bytes = b64(i.frame);
    const info = (await env.IMAGES.info(stream(bytes))) as { width?: number; height?: number };
    if (!info.width || !info.height) return i;
    const small = await env.IMAGES.input(stream(bytes)).transform({ width: Math.min(FRAME_PX, info.width) }).output({ format: 'image/jpeg', quality: 80 });
    const frame = await toDataUrl(small.response());
    if (i.crop || !i.pin) return { ...i, frame };
    const b = cropBox(info.width, info.height, i.pin);
    const cut = await env.IMAGES.input(stream(bytes))
      .transform({ trim: { left: b.left, top: b.top, right: b.right, bottom: b.bottom } })
      .transform({ width: Math.min(CROP_PX, b.side) })
      .output({ format: 'image/jpeg', quality: 85 });
    return { ...i, crop: await toDataUrl(cut.response()), frame };
  } catch (e) {
    console.log(`look: crop failed, frame as is (${String(e).slice(0, 120)})`);
    return i;
  }
}

/** Gemma first, Mistral if Gemma errors, times out or answers off the schema; both inside one time budget. */
export function runLook(env: Env, i: LookInput, models: readonly string[] = LOOK_MODELS) {
  return runModels<LookOut>(env, models, (m) => modelInput(m, i), (t) => readLook(t, i.words), 'look', 'The photo could not be read just now.');
}

async function runModels<T>(env: Env, models: readonly string[], input: (model: string) => unknown, parse: (text: string) => T | undefined, tag: string, failed: string): Promise<(T & { model: string; ms: number; usage?: unknown }) | { error: string; ms: number }> {
  const t0 = Date.now();
  const budget = Number(env.LOOK_BUDGET_MS ?? '20000');
  for (const [n, model] of models.entries()) {
    const left = budget - (Date.now() - t0);
    // Gemma answers in about 2 s (p95 4 s in the 15 Dec test); a hung call hands over to Mistral after 8 s.
    const slice = n === 0 ? Math.min(8000, Math.round(budget * 0.65)) : left;
    if (left < 1000) break;
    try {
      const r = await Promise.race([
        env.AI.run(model as Parameters<Ai['run']>[0], input(model) as never),
        new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), Math.min(slice, left))),
      ]);
      const out = parse(replyText(r));
      if (out) return { ...out, model, ms: Date.now() - t0, usage: (r as { usage?: unknown })?.usage };
      console.log(`${tag}: ${model} answered off the schema`);
    } catch (e) {
      console.log(`${tag}: ${model} failed (${String(e).slice(0, 120)})`);
    }
  }
  return { error: failed, ms: Date.now() - t0 };
}

/** An issue property (the gate snapshot, the photo read), read as the user who asked (their Jira permissions apply); the system token only if no user. */
async function readProperty<T>(req: Request, fit: Fit, issueKey: string, propertyKey: 'handoverlens.gate' | 'handoverlens.look'): Promise<T | undefined> {
  const token = req.headers.get('x-forge-oauth-user') ?? req.headers.get('x-forge-oauth-system');
  const base = fit.app?.apiBaseUrl;
  if (!token || !base || !/^[A-Z][A-Z0-9]{1,9}-\d+$/.test(issueKey)) return undefined;
  const r = await fetch(`${base}/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (!r.ok) return undefined;
  return ((await r.json()) as { value?: T }).value;
}
