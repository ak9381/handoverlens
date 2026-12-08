import { describe, expect, it } from 'vitest';
import { hmacSha256Hex } from '../src/crypto';
import { holdpointClient, HoldpointError, SIGNATURE_HEADER, signRequest, TIMESTAMP_HEADER } from '../src/holdpoint';

const SECRET = 'test-hmac-secret-not-real';
const URL_ = 'https://example.test/x/webtrigger';

describe('signing requests to Holdpoint', () => {
  it('signs "<timestamp>.<body>" with HMAC-SHA256, hex', async () => {
    const body = '{"op":"openSteps","phone":"16505551234"}';
    const h = await signRequest(SECRET, body, 1_765_200_000_123);
    expect(h[TIMESTAMP_HEADER]).toBe('1765200000');
    expect(h[SIGNATURE_HEADER]).toBe(`sha256=${await hmacSha256Hex(SECRET, `1765200000.${body}`)}`);
    expect(h[SIGNATURE_HEADER]).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it('client posts the op with signed headers and returns the JSON', async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | undefined;
    const f = (async (u: RequestInfo | URL, init?: RequestInit) => {
      seen = { url: String(u), headers: init?.headers as Record<string, string>, body: String(init?.body) };
      return new Response(JSON.stringify({ ok: false, code: 'UNKNOWN_PHONE' }));
    }) as typeof fetch;
    const r = await holdpointClient(URL_, SECRET, f, () => 1_765_200_000_000).openSteps('16505551234');
    expect(r).toEqual({ ok: false, code: 'UNKNOWN_PHONE' });
    expect(seen!.url).toBe(URL_);
    expect(JSON.parse(seen!.body)).toEqual({ op: 'openSteps', phone: '16505551234' });
    expect(seen!.headers[SIGNATURE_HEADER]).toBe(`sha256=${await hmacSha256Hex(SECRET, `1765200000.${seen!.body}`)}`);
  });

  it('recordStep sends the full contract body', async () => {
    let body: Record<string, unknown> = {};
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ ok: true, message: 'Saved step 6.' }));
    }) as typeof fetch;
    const req = { phone: '16505551234', issueKey: 'HL-19', seq: 6, photo: { base64: 'AAEC', mime: 'image/jpeg', sha256: 'ab'.repeat(32) }, sentAt: '2026-12-08T14:14:00.000Z', crew: 2, materialQty: 1.4, waMessageId: 'wamid.1' };
    expect(await holdpointClient(URL_, SECRET, f).recordStep(req)).toEqual({ ok: true, message: 'Saved step 6.' });
    expect(body).toEqual({ op: 'recordStep', ...req });
  });

  it('non-2xx or non-JSON is a transport error; http URLs are refused', async () => {
    const f = (async () => new Response('nope', { status: 500 })) as typeof fetch;
    await expect(holdpointClient(URL_, SECRET, f).openSteps('1')).rejects.toBeInstanceOf(HoldpointError);
    expect(() => holdpointClient('http://example.test', SECRET)).toThrow(HoldpointError);
  });
});
