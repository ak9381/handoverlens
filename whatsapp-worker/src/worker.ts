// SmartSnagFix on WhatsApp: Meta webhook -> this Worker -> SmartSnagFix's Forge webtrigger (HMAC signed).
// Contractors record punch item steps by chatting. The gate in SmartSnagFix decides; this Worker never closes anything.
import { handleMessage, TEXT, type Deps } from './chat';
import { maskPhone, timingSafeEqual, verifyMetaSignature } from './crypto';
import { holdpointClient } from './holdpoint';
import { metaClient, parseWebhook, type Inbound, type MetaApi } from './meta';

export interface Env {
  // Secrets, set with `npx wrangler secret put <NAME>` by the account owner. Never in wrangler.toml.
  WHATSAPP_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  HOLDPOINT_WEBTRIGGER_URL?: string;
  HOLDPOINT_HMAC_SECRET?: string;
  // Plain vars.
  WHATSAPP_PHONE_NUMBER_ID?: string;
  GRAPH_API_VERSION?: string;
  CHAT: KVNamespace;
}

const MAX_BODY = 1024 * 1024;

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health' && req.method === 'GET') return new Response('ok');
    if (url.pathname !== '/webhook') return new Response('Not found', { status: 404 });
    if (req.method === 'GET') return handshake(url.searchParams, env.WHATSAPP_VERIFY_TOKEN);
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return new Response('Too large', { status: 413 });
    const raw = await req.arrayBuffer();
    if (raw.byteLength > MAX_BODY) return new Response('Too large', { status: 413 });
    if (!(await verifyMetaSignature(raw, req.headers.get('x-hub-signature-256'), env.WHATSAPP_APP_SECRET))) {
      return new Response('Unauthorized', { status: 401 });
    }
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    // Answer Meta at once (it retries slow webhooks); the conversation runs after the response.
    ctx.waitUntil(processAll(parseWebhook(body), env));
    return new Response('ok');
  },
};

/** Meta's GET handshake: echo hub.challenge only when hub.verify_token matches ours. */
export function handshake(q: URLSearchParams, verifyToken: string | undefined): Response {
  const challenge = q.get('hub.challenge') ?? '';
  const ok = q.get('hub.mode') === 'subscribe' && !!verifyToken && timingSafeEqual(q.get('hub.verify_token') ?? '', verifyToken) && /^[A-Za-z0-9_-]{1,128}$/.test(challenge);
  return ok ? new Response(challenge, { headers: { 'Content-Type': 'text/plain' } }) : new Response('Forbidden', { status: 403 });
}

export async function processAll(msgs: Inbound[], env: Env, meta?: MetaApi, deps?: Deps): Promise<void> {
  if (!msgs.length) return;
  if (!env.WHATSAPP_TOKEN || !env.HOLDPOINT_WEBTRIGGER_URL || !env.HOLDPOINT_HMAC_SECRET) {
    console.error('holdpoint-whatsapp: secrets not set, message dropped');
    return;
  }
  const api = meta ?? metaClient(env.WHATSAPP_TOKEN, env.GRAPH_API_VERSION || undefined);
  const d: Deps = deps ?? { holdpoint: holdpointClient(env.HOLDPOINT_WEBTRIGGER_URL, env.HOLDPOINT_HMAC_SECRET), media: api, store: env.CHAT };
  // One at a time, in order: two quick messages from one phone must not race on its chat state.
  for (const msg of msgs) {
    if (env.WHATSAPP_PHONE_NUMBER_ID && msg.phoneNumberId !== env.WHATSAPP_PHONE_NUMBER_ID) continue;
    await api.markRead(msg.phoneNumberId, msg.id).catch(() => undefined);
    let replies: string[];
    try {
      replies = await handleMessage(msg, d);
    } catch (e) {
      console.error(`holdpoint-whatsapp: handling failed for ${maskPhone(msg.from)}: ${e instanceof Error ? e.name : 'error'}`);
      replies = [TEXT.error];
    }
    for (const r of replies) {
      await api.sendText(msg.phoneNumberId, msg.from, r).catch(() => console.error(`holdpoint-whatsapp: reply failed for ${maskPhone(msg.from)}`));
    }
  }
}
