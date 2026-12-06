// HandoverLens Chain Auditor: a Forge remote agent (rovo:agentConnector, A2A 1.0 JSON-RPC) on Cloudflare Workers.
// Assign a punch item to it, or @mention it: it reads the item's handoverlens.gate snapshot with the user's own
// Jira token and replies with what is missing, cited. It can't change anything in Jira.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { acceptRewrite, addSpend, plainAnswer, readInvocation, REWRITE_PROMPT, task, underCap, type GateSnapshot, type Spend } from './auditor';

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
  STATE: KVNamespace;
}

const JWKS = createRemoteJWKSet(new URL('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const rpcError = (id: unknown, code: number, message: string) => json({ jsonrpc: '2.0', id, error: { code, message } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/healthz') return new Response('ok');
    if (url.pathname !== '/a2a/json-rpc' || req.method !== 'POST') return new Response('Not found', { status: 404 });

    // Every call must carry a Forge Invocation Token for this app.
    let fit: { app?: { apiBaseUrl?: string } };
    try {
      const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { payload } = await jwtVerify(token, JWKS, { issuer: 'forge/invocation-token', audience: `ari:cloud:ecosystem::app/${env.FORGE_APP_ID}` });
      fit = payload as typeof fit;
    } catch {
      return new Response('Unauthorized', { status: 401 });
    }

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
        t = task(id, contextId, 'TASK_STATE_COMPLETED', `I can't see a HandoverLens snapshot for ${inv.issueKey}. Open its Snag chain panel once, or ask a Jira admin to run Set up DemoDev.`, now);
      } else {
        const plain = plainAnswer(inv.issueKey, snap);
        t = task(id, contextId, 'TASK_STATE_COMPLETED', acceptRewrite(plain, snap, await reword(env, plain, now)), now);
      }
    }
    await env.STATE.put(`task:${id}`, JSON.stringify(t), { expirationTtl: 86_400 });
    return json({ jsonrpc: '2.0', id: body.id, result: { task: t } });
  },
};

/** The gate snapshot, read as the user who asked (their Jira permissions apply); the system token only if no user. */
async function readSnapshot(req: Request, fit: { app?: { apiBaseUrl?: string } }, issueKey: string): Promise<GateSnapshot | undefined> {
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
