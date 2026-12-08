import { describe, expect, it } from 'vitest';
import { hmacSha256Hex, maskPhone, normalisePhone, timingSafeEqual, verifyMetaSignature } from '../src/crypto';

const SECRET = 'test-app-secret-not-real';
const body = new TextEncoder().encode('{"object":"whatsapp_business_account","entry":[]}');

describe('X-Hub-Signature-256', () => {
  it('accepts a valid signature of the raw body', async () => {
    const sig = `sha256=${await hmacSha256Hex(SECRET, body)}`;
    expect(await verifyMetaSignature(body, sig, SECRET)).toBe(true);
    expect(await verifyMetaSignature(body, sig.toUpperCase().replace('SHA256=', 'sha256='), SECRET)).toBe(true);
  });
  it('rejects a wrong secret, a changed body, a bad format and a missing header or secret', async () => {
    const sig = `sha256=${await hmacSha256Hex(SECRET, body)}`;
    expect(await verifyMetaSignature(body, `sha256=${await hmacSha256Hex('other', body)}`, SECRET)).toBe(false);
    expect(await verifyMetaSignature(new TextEncoder().encode('{"object":"x"}'), sig, SECRET)).toBe(false);
    expect(await verifyMetaSignature(body, sig.replace('sha256=', 'sha1='), SECRET)).toBe(false);
    expect(await verifyMetaSignature(body, 'sha256=abc', SECRET)).toBe(false);
    expect(await verifyMetaSignature(body, null, SECRET)).toBe(false);
    expect(await verifyMetaSignature(body, sig, undefined)).toBe(false);
  });
  it('matches a known HMAC-SHA256 vector (RFC 4231 case 2)', async () => {
    expect(await hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  });
});

describe('helpers', () => {
  it('timingSafeEqual', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(timingSafeEqual('', '')).toBe(true);
  });
  it('normalises phones to E.164 digits', () => {
    expect(normalisePhone('+1 (650) 555-1234')).toBe('16505551234');
    expect(normalisePhone('0016505551234')).toBe('16505551234');
    expect(normalisePhone('16505551234')).toBe('16505551234');
    expect(normalisePhone('12')).toBeUndefined();
    expect(normalisePhone('abc')).toBeUndefined();
  });
  it('masks all but the last 4 digits', () => {
    expect(maskPhone('16505551234')).toBe('***1234');
    expect(maskPhone('123')).toBe('****');
  });
});
