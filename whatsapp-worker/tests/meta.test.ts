import { describe, expect, it } from 'vitest';
import { MAX_MEDIA_BYTES, MediaError, metaClient, parseWebhook } from '../src/meta';
import imageFx from './fixtures/image.json';
import statusFx from './fixtures/status.json';
import textFx from './fixtures/text.json';
import unsupportedFx from './fixtures/unsupported.json';

describe('parseWebhook', () => {
  it('reads a text message', () => {
    expect(parseWebhook(textFx)).toEqual([{ kind: 'text', id: 'wamid.TEXT0001', from: '16505551234', sentAt: new Date(1749416383 * 1000).toISOString(), phoneNumberId: '106540352242922', text: 'hi' }]);
  });
  it('reads an image message (media id, mime, Meta sha256)', () => {
    expect(parseWebhook(imageFx)).toEqual([
      { kind: 'image', id: 'wamid.IMAGE0001', from: '16505551234', sentAt: new Date(1744344496 * 1000).toISOString(), phoneNumberId: '106540352242922', mediaId: '1003383421387256', mime: 'image/jpeg', sha256b64: 'SfInY0gGKTsJlUWbwxC1k+FAD0FZHvzwfpvO0zX0GUI=' },
    ]);
  });
  it('ignores status callbacks', () => {
    expect(parseWebhook(statusFx)).toEqual([]);
  });
  it('marks unsupported and audio messages as other', () => {
    expect(parseWebhook(unsupportedFx).map((m) => [m.kind, m.kind === 'other' ? m.type : ''])).toEqual([
      ['other', 'unsupported'],
      ['other', 'audio'],
    ]);
  });
  it('drops junk and messages with no sender', () => {
    expect(parseWebhook(null)).toEqual([]);
    expect(parseWebhook({ object: 'page', entry: [] })).toEqual([]);
    const noFrom = structuredClone(textFx) as { entry: { changes: { value: { messages: { from?: string }[] } }[] }[] };
    delete noFrom.entry[0]!.changes[0]!.value.messages[0]!.from;
    expect(parseWebhook(noFrom)).toEqual([]);
  });
});

type Call = { url: string; init?: RequestInit };
function fakeFetch(routes: (url: string) => Response) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return routes(url);
  }) as typeof fetch;
  return { f, calls };
}
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });

describe('metaClient', () => {
  const token = 'test-token-not-real';
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 9, 9]);
  const mediaUrl = 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1';

  it('downloads a photo in two steps, both with the bearer token', async () => {
    const { f, calls } = fakeFetch((u) => (u.includes('graph.facebook.com') ? json({ url: mediaUrl, mime_type: 'image/jpeg', file_size: '5', id: '1' }) : new Response(photo)));
    const got = await metaClient(token, 'v27.0', f).downloadImage('1003383421387256');
    expect(got.mime).toBe('image/jpeg');
    expect([...got.bytes]).toEqual([...photo]);
    expect(calls[0]!.url).toBe('https://graph.facebook.com/v27.0/1003383421387256');
    expect(calls[1]!.url).toBe(mediaUrl);
    for (const c of calls) expect((c.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
  });
  it('refuses types other than jpeg and png', async () => {
    const { f } = fakeFetch(() => json({ url: mediaUrl, mime_type: 'image/webp', file_size: '5' }));
    await expect(metaClient(token, 'v27.0', f).downloadImage('1')).rejects.toMatchObject({ reason: 'type' });
  });
  it('refuses a file over 8 MB by size field, header or stream', async () => {
    const big = fakeFetch(() => json({ url: mediaUrl, mime_type: 'image/png', file_size: String(MAX_MEDIA_BYTES + 1) }));
    await expect(metaClient(token, 'v27.0', big.f).downloadImage('1')).rejects.toMatchObject({ reason: 'size' });
    const stream = fakeFetch((u) => (u.includes('graph') ? json({ url: mediaUrl, mime_type: 'image/png', file_size: '5' }) : new Response(new Uint8Array(MAX_MEDIA_BYTES + 1))));
    await expect(metaClient(token, 'v27.0', stream.f).downloadImage('1')).rejects.toBeInstanceOf(MediaError);
  });
  it('refuses a non-numeric media id and a non-https URL', async () => {
    const { f } = fakeFetch(() => json({ url: 'http://example.test/x', mime_type: 'image/png', file_size: '5' }));
    await expect(metaClient(token, 'v27.0', f).downloadImage('../me')).rejects.toMatchObject({ reason: 'fetch' });
    await expect(metaClient(token, 'v27.0', f).downloadImage('1')).rejects.toMatchObject({ reason: 'fetch' });
  });
  it('sends a text reply and marks read', async () => {
    const { f, calls } = fakeFetch(() => json({ messaging_product: 'whatsapp' }));
    const api = metaClient(token, 'v27.0', f);
    await api.sendText('106540352242922', '16505551234', 'Crew on this step? (allowance 2)');
    await api.markRead('106540352242922', 'wamid.X');
    expect(calls[0]!.url).toBe('https://graph.facebook.com/v27.0/106540352242922/messages');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ messaging_product: 'whatsapp', recipient_type: 'individual', to: '16505551234', type: 'text', text: { preview_url: false, body: 'Crew on this step? (allowance 2)' } });
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({ messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.X' });
  });
});
