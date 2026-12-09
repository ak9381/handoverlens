import { afterEach, describe, expect, it, vi } from 'vitest';
import { hmacSha256Hex } from '../src/crypto';
import worker, { processAll, type Env } from '../src/worker';
import { TEXT } from '../src/chat';
import type { MetaApi } from '../src/meta';
import statusFx from './fixtures/status.json';
import textFx from './fixtures/text.json';
import { deps, membrane, memStore, text } from './helpers';

const APP_SECRET = 'test-app-secret-not-real';
const HMAC = 'test-hmac-secret-not-real';
const HOOK = 'https://example.test/x/webtrigger';

function env(over: Partial<Env> = {}): Env {
  return {
    WHATSAPP_TOKEN: 'test-token-not-real',
    WHATSAPP_APP_SECRET: APP_SECRET,
    WHATSAPP_VERIFY_TOKEN: 'my-verify-token',
    HOLDPOINT_WEBTRIGGER_URL: HOOK,
    HOLDPOINT_HMAC_SECRET: HMAC,
    GRAPH_API_VERSION: 'v27.0',
    CHAT: memStore() as unknown as KVNamespace,
    ...over,
  };
}
function ctx() {
  const waits: Promise<unknown>[] = [];
  return { waits, c: { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException: () => undefined } as unknown as ExecutionContext };
}
const get = (path: string) => new Request(`https://w.example.test${path}`);
async function post(body: unknown, sig?: string | null) {
  const raw = JSON.stringify(body);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const s = sig === undefined ? `sha256=${await hmacSha256Hex(APP_SECRET, raw)}` : sig;
  if (s !== null) headers['X-Hub-Signature-256'] = s;
  return new Request('https://w.example.test/webhook', { method: 'POST', headers, body: raw });
}

afterEach(() => vi.unstubAllGlobals());

describe('routes', () => {
  it('GET /health', async () => {
    const r = await worker.fetch(get('/health'), env(), ctx().c);
    expect(r.status).toBe(200);
  });

  it('GET /webhook handshake echoes the challenge only with the right token', async () => {
    const ok = await worker.fetch(get('/webhook?hub.mode=subscribe&hub.verify_token=my-verify-token&hub.challenge=1158201444'), env(), ctx().c);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('1158201444');
    expect((await worker.fetch(get('/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1'), env(), ctx().c)).status).toBe(403);
    expect((await worker.fetch(get('/webhook?hub.mode=unsubscribe&hub.verify_token=my-verify-token&hub.challenge=1'), env(), ctx().c)).status).toBe(403);
    expect((await worker.fetch(get('/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=1'), env({ WHATSAPP_VERIFY_TOKEN: undefined }), ctx().c)).status).toBe(403);
    expect((await worker.fetch(get('/webhook?hub.mode=subscribe&hub.verify_token=my-verify-token&hub.challenge=%3Cscript%3E'), env(), ctx().c)).status).toBe(403);
  });

  it('POST /webhook: valid signature is 200 and processed later; invalid or missing is 401', async () => {
    const x = ctx();
    expect((await worker.fetch(await post(statusFx), env(), x.c)).status).toBe(200);
    expect(x.waits).toHaveLength(1);
    await Promise.all(x.waits);
    const y = ctx();
    expect((await worker.fetch(await post(statusFx, 'sha256=' + '0'.repeat(64)), env(), y.c)).status).toBe(401);
    expect((await worker.fetch(await post(statusFx, null), env(), y.c)).status).toBe(401);
    expect((await worker.fetch(await post(statusFx), env({ WHATSAPP_APP_SECRET: undefined }), y.c)).status).toBe(401);
    expect(y.waits).toHaveLength(0);
  });

  it('other paths are 404', async () => {
    expect((await worker.fetch(get('/'), env(), ctx().c)).status).toBe(404);
  });
});

describe('end to end with stubbed network', () => {
  it('"hi" from Meta -> signed openSteps to SmartSnagFix -> reply via Graph API', async () => {
    const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
    vi.stubGlobal('fetch', async (u: RequestInfo | URL, init?: RequestInit) => {
      const url = String(u);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? '') });
      if (url === HOOK) return new Response(JSON.stringify({ ok: true, crewName: 'Sample Crew A', items: [membrane()] }));
      return new Response(JSON.stringify({ messaging_product: 'whatsapp' }));
    });
    const x = ctx();
    const e = env();
    expect((await worker.fetch(await post(textFx), e, x.c)).status).toBe(200);
    await Promise.all(x.waits);

    const hp = calls.find((c) => c.url === HOOK)!;
    const ts = hp.headers['x-holdpoint-timestamp']!;
    expect(hp.headers['x-holdpoint-signature']).toBe(`sha256=${await hmacSha256Hex(HMAC, `${ts}.${hp.body}`)}`);
    expect(JSON.parse(hp.body)).toEqual({ op: 'openSteps', phone: '16505551234' });

    const sends = calls.filter((c) => c.url === 'https://graph.facebook.com/v27.0/106540352242922/messages').map((c) => JSON.parse(c.body));
    expect(sends[0]).toEqual({ messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.TEXT0001' });
    expect(sends[1].to).toBe('16505551234');
    expect(sends[1].text.body).toContain('Step 6: Apply membrane.');

    // Meta redelivers the same webhook: no second reply.
    const y = ctx();
    calls.length = 0;
    await worker.fetch(await post(textFx), e, y.c);
    await Promise.all(y.waits);
    expect(calls.filter((c) => c.body.includes('"type":"text"'))).toHaveLength(0);
  });

  it('ignores webhooks for another phone number id when one is configured', async () => {
    const f = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', f);
    const x = ctx();
    await worker.fetch(await post(textFx), env({ WHATSAPP_PHONE_NUMBER_ID: '999' }), x.c);
    await Promise.all(x.waits);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('a failure while processing', () => {
  it('replies "Something went wrong, send it again" and leaves the message unseen', async () => {
    const sent: string[] = [];
    const meta = { markRead: async () => undefined, sendText: async (_p: string, _to: string, body: string) => void sent.push(body), downloadImage: async () => ({ bytes: new Uint8Array(), mime: 'image/jpeg' }) } as unknown as MetaApi;
    const d = deps();
    d.store.get = async (k) => {
      if (k.startsWith('chat:')) throw new Error('kv down');
      return d.mem.map.get(k) ?? null;
    };
    const m = text('hi');
    await processAll([m], env(), meta, d);
    expect(TEXT.error).toBe('Something went wrong, send it again.');
    expect(sent).toEqual([TEXT.error]);
    expect(d.mem.map.has(`seen:${m.id}`)).toBe(false);
  });
});
