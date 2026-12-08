// Meta WhatsApp Cloud API: read webhook payloads, download photos, send replies.
// Docs: developers.facebook.com/docs/whatsapp/cloud-api (webhooks payload, media reference, messages).
import { normalisePhone } from './crypto';

export const DEFAULT_GRAPH_VERSION = 'v27.0';
/** The task cap for any download. Meta itself limits images to 5 MB. */
export const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png'] as const;

export type Inbound =
  | { kind: 'text'; id: string; from: string; sentAt: string; phoneNumberId: string; text: string }
  | { kind: 'image'; id: string; from: string; sentAt: string; phoneNumberId: string; mediaId: string; mime: string; sha256b64?: string }
  | { kind: 'other'; id: string; from: string; sentAt: string; phoneNumberId: string; type: string };

type RawMessage = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; mime_type?: string; sha256?: string };
};
type RawPayload = {
  object?: string;
  entry?: { changes?: { field?: string; value?: { metadata?: { phone_number_id?: string }; messages?: RawMessage[] } }[] }[];
};

/**
 * Pulls customer messages out of a webhook body. Status callbacks (sent, delivered, read), other fields and
 * messages without a sender or id are dropped: nothing here ever needs a reply.
 */
export function parseWebhook(body: unknown): Inbound[] {
  const p = body as RawPayload | null;
  if (!p || p.object !== 'whatsapp_business_account' || !Array.isArray(p.entry)) return [];
  const out: Inbound[] = [];
  for (const entry of p.entry) {
    for (const change of entry?.changes ?? []) {
      if (change?.field !== 'messages') continue;
      const phoneNumberId = change.value?.metadata?.phone_number_id ?? '';
      for (const m of change.value?.messages ?? []) {
        const from = m?.from ? normalisePhone(m.from) : undefined;
        const ts = Number(m?.timestamp);
        if (!from || !m.id || !Number.isFinite(ts) || ts <= 0) continue;
        const base = { id: m.id, from, sentAt: new Date(ts * 1000).toISOString(), phoneNumberId };
        if (m.type === 'text' && typeof m.text?.body === 'string') out.push({ ...base, kind: 'text', text: m.text.body });
        else if (m.type === 'image' && m.image?.id) out.push({ ...base, kind: 'image', mediaId: m.image.id, mime: (m.image.mime_type ?? '').split(';')[0]!.trim().toLowerCase(), sha256b64: m.image.sha256 });
        else out.push({ ...base, kind: 'other', type: m.type ?? 'unknown' });
      }
    }
  }
  return out;
}

export type Photo = { bytes: Uint8Array; mime: string };
export class MediaError extends Error {
  constructor(public readonly reason: 'type' | 'size' | 'fetch') {
    super(`media ${reason}`);
  }
}

export interface MetaApi {
  downloadImage(mediaId: string): Promise<Photo>;
  sendText(phoneNumberId: string, to: string, body: string): Promise<void>;
  markRead(phoneNumberId: string, messageId: string): Promise<void>;
}

type Fetch = typeof fetch;

export function metaClient(token: string, version = DEFAULT_GRAPH_VERSION, f: Fetch = fetch): MetaApi {
  const graph = `https://graph.facebook.com/${version}`;
  const auth = { Authorization: `Bearer ${token}` };
  const post = async (path: string, body: unknown) => {
    const r = await f(`${graph}/${path}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`graph ${r.status}`);
  };
  return {
    async downloadImage(mediaId) {
      if (!/^\d{1,32}$/.test(mediaId)) throw new MediaError('fetch');
      // Step 1: the media id gives a short-lived (5 min) URL. A fresh one each time, so a slow reply never expires.
      const meta = await f(`${graph}/${mediaId}`, { headers: auth, signal: AbortSignal.timeout(10_000) });
      if (!meta.ok) throw new MediaError('fetch');
      const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: string | number };
      const mime = (info.mime_type ?? '').split(';')[0]!.trim().toLowerCase();
      if (!isAllowedMime(mime)) throw new MediaError('type');
      if (Number(info.file_size) > MAX_MEDIA_BYTES) throw new MediaError('size');
      if (!info.url?.startsWith('https://')) throw new MediaError('fetch');
      // Step 2: the URL itself needs the same bearer token.
      const r = await f(info.url, { headers: auth, signal: AbortSignal.timeout(20_000) });
      if (!r.ok || !r.body) throw new MediaError('fetch');
      if (Number(r.headers.get('content-length')) > MAX_MEDIA_BYTES) throw new MediaError('size');
      const bytes = await readCapped(r.body, MAX_MEDIA_BYTES);
      return { bytes, mime };
    },
    async sendText(phoneNumberId, to, body) {
      await post(`${phoneNumberId}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body } });
    },
    async markRead(phoneNumberId, messageId) {
      await post(`${phoneNumberId}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: messageId });
    },
  };
}

export function isAllowedMime(mime: string): mime is (typeof ALLOWED_IMAGE_MIME)[number] {
  return (ALLOWED_IMAGE_MIME as readonly string[]).includes(mime);
}

/** Reads a stream but stops (and throws) as soon as it passes the cap, so a lying content-length can't exhaust memory. */
export async function readCapped(stream: ReadableStream<Uint8Array>, cap: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > cap) {
      await reader.cancel();
      throw new MediaError('size');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}
