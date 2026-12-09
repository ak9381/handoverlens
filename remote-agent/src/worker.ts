// SmartSnagFix Auditor: a Forge remote agent (rovo:agentConnector, A2A 1.0 JSON-RPC) on Cloudflare Workers.
// Assign a punch item to it, or @mention it: it reads the item's handoverlens.gate snapshot with the user's own
// Jira token and replies with what is missing, cited. It can't change anything in Jira.
// Room in 3D (/scan): SmartSnagFix's resolver sends a phone video's still frames (invokeRemote, same token check); this
// passes them to Meta's VGGT on fal under a daily cap and hands the point cloud (GLB) back. It keeps only job ids.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { acceptRewrite, addSpend, plainAnswer, readInvocation, REWRITE_PROMPT, task, underCap, type GateSnapshot, type Spend } from './auditor';
import {
  addScan, checkFrames, FAL_SUBMIT_URL, falInput, MAX_GLB_BYTES, NOT_SET_UP, readPointCloud, readStatus, readSubmit, SCAN_ID, SCAN_TTL_S, TOO_LARGE, underScanCap,
  type ScanCount, type ScanJob,
} from './scan';

export interface Env {
  FORGE_APP_ID: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
  CLAUDE_MODEL?: string;
  GEMINI_MODEL?: string;
  DAILY_USD_CAP?: string;
  DAILY_CALLS_CAP?: string;
  // Conservative per-million-token estimates for the cap (not quoted prices): high on purpose, so the cap trips early.
  EST_USD_PER_M_IN?: string;
  EST_USD_PER_M_OUT?: string;
  /** Room in 3D: fal's API key (a secret), scans per day, and a high per-scan estimate for the shared USD cap. */
  FAL_KEY?: string;
  DAILY_SCANS_CAP?: string;
  /** All sites together, per day: bounds the paid model whatever the number of installs. */
  DAILY_SCANS_TOTAL_CAP?: string;
  /** Room scans' own spend cap (USD per day), apart from the Auditor's. */
  DAILY_SCAN_USD_CAP?: string;
  EST_USD_PER_SCAN?: string;
  STATE: KVNamespace;
}

type Fit = { app?: { apiBaseUrl?: string; installationId?: string }; context?: { cloudId?: string } };

const JWKS = createRemoteJWKSet(new URL('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const rpcError = (id: unknown, code: number, message: string) => json({ jsonrpc: '2.0', id, error: { code, message } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/healthz') return new Response('ok');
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
        t = task(id, contextId, 'TASK_STATE_COMPLETED', `I can't see a SmartSnagFix snapshot for ${inv.issueKey}. Open its SmartSnagFix panel once, or ask a Jira admin to open SmartSnagFix setup.`, now);
      } else {
        const plain = plainAnswer(inv.issueKey, snap);
        t = task(id, contextId, 'TASK_STATE_COMPLETED', acceptRewrite(plain, snap, await reword(env, plain, now)), now);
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
  // scans' own (apart from the Auditor's) bound the paid model. KV has no atomic add: two starts in the same instant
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

/** Claude first, Gemini second, both under a hard daily cap. Any failure returns undefined: the plain answer goes out. */
async function reword(env: Env, plain: string, now: string): Promise<string | undefined> {
  const today = now.slice(0, 10);
  const capUsd = Number(env.DAILY_USD_CAP ?? '1');
  const capCalls = Number(env.DAILY_CALLS_CAP ?? '200');
  const inM = Number(env.EST_USD_PER_M_IN ?? '5');
  const outM = Number(env.EST_USD_PER_M_OUT ?? '25');
  const tries: [string | undefined, () => Promise<{ text?: string; tin: number; tout: number }>][] = [
    [env.ANTHROPIC_API_KEY, () => claude(env, plain)],
    [env.GEMINI_API_KEY, () => gemini(env, plain)],
  ];
  for (const [key, call] of tries) {
    if (!key) continue;
    const spend = (await env.STATE.get('spend', 'json')) as Spend | null;
    if (!underCap(spend ?? undefined, today, capUsd, capCalls)) return undefined;
    try {
      const r = await call();
      await env.STATE.put('spend', JSON.stringify(addSpend(spend ?? undefined, today, (r.tin * inM + r.tout * outM) / 1e6)));
      if (r.text) return r.text;
    } catch {
      /* next provider, then the plain answer */
    }
  }
  return undefined;
}

async function claude(env: Env, plain: string) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: env.CLAUDE_MODEL ?? 'claude-haiku-5-5', max_tokens: 600, messages: [{ role: 'user', content: REWRITE_PROMPT + plain }] }),
  });
  if (!r.ok) throw new Error(`claude ${r.status}`);
  const b = (await r.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  return { text: b.content?.find((c) => c.type === 'text')?.text, tin: b.usage?.input_tokens ?? 2000, tout: b.usage?.output_tokens ?? 600 };
}

async function gemini(env: Env, plain: string) {
  const model = env.GEMINI_MODEL ?? 'gemini-3.8-flash';
  const r = await fetch(`https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent`, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { 'x-goog-api-key': env.GEMINI_API_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: REWRITE_PROMPT + plain }] }], generationConfig: { maxOutputTokens: 600 } }),
  });
  if (!r.ok) throw new Error(`gemini ${r.status}`);
  const b = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
  return { text: b.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join(''), tin: b.usageMetadata?.promptTokenCount ?? 2000, tout: b.usageMetadata?.candidatesTokenCount ?? 600 };
}
