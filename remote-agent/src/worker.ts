// SmartSnagFix Auditor: a Forge remote agent (rovo:agentConnector, A2A 1.0 JSON-RPC) on Cloudflare Workers.
// Assign a punch item to it, or @mention it: it reads the item's handoverlens.gate snapshot with the user's own
// Jira token and replies with what is missing, cited. It can't change anything in Jira.
// Room in 3D (/scan): SmartSnagFix's resolver sends a phone video's still frames (invokeRemote, same token check); this
// passes them to Meta's VGGT on fal under a daily cap and hands the point cloud (GLB) back. It keeps only job ids.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { addSpend, noSnapshotAnswer, plainAnswer, readInvocation, task, underCap, type GateSnapshot, type Spend } from './auditor';
import {
  addScan, checkFrames, FAL_SUBMIT_URL, falInput, MAX_GLB_BYTES, NOT_SET_UP, readPointCloud, readStatus, readSubmit, SCAN_ID, SCAN_TTL_S, TOO_LARGE, underScanCap,
  type ScanCount, type ScanJob,
} from './scan';
import { publicRoute, type PublicEnv } from './public';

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
    if (url.pathname.startsWith('/public/')) return publicRoute(req, env, async () => { const f = await verifyFit(req, env); return f ? installOf(f) || undefined : undefined; });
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
    } else {
      const snap = await readSnapshot(req, fit, inv.issueKey);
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

/** The gate snapshot, read as the user who asked (their Jira permissions apply); the system token only if no user. */
async function readSnapshot(req: Request, fit: Fit, issueKey: string): Promise<GateSnapshot | undefined> {
  const token = req.headers.get('x-forge-oauth-user') ?? req.headers.get('x-forge-oauth-system');
  const base = fit.app?.apiBaseUrl;
  if (!token || !base || !/^[A-Z][A-Z0-9]{1,9}-\d+$/.test(issueKey)) return undefined;
  const r = await fetch(`${base}/rest/api/3/issue/${issueKey}/properties/handoverlens.gate`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (!r.ok) return undefined;
  return ((await r.json()) as { value?: GateSnapshot }).value;
}
