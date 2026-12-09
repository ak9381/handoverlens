// Small Web Crypto helpers shared by the Meta webhook check and the SmartSnagFix signer. No secrets live here.

const enc = new TextEncoder();

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

export async function hmacSha256Hex(secret: string, data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  return toHex(await crypto.subtle.sign('HMAC', key, bytes));
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', data));
}

/** Compares every byte even after a mismatch, so the time taken does not leak where the strings differ. */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Meta signs the raw request body with the app secret: `X-Hub-Signature-256: sha256=<lowercase hex>`.
 * The body must be the exact bytes received, never re-serialised JSON.
 */
export async function verifyMetaSignature(rawBody: ArrayBuffer | Uint8Array, header: string | null, appSecret: string | undefined): Promise<boolean> {
  if (!header || !appSecret) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return false;
  const expected = await hmacSha256Hex(appSecret, rawBody);
  return timingSafeEqual(expected, m[1]!.toLowerCase());
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

/** Only the last 4 digits ever reach a log line. */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.length <= 4 ? '****' : `***${d.slice(-4)}`;
}

/** E.164 digits without the plus: "+1 (650) 555-1234" and "001 650 555 1234" both become "16505551234". */
export function normalisePhone(raw: string): string | undefined {
  let d = raw.trim().replace(/[\s().-]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  return /^[1-9]\d{6,14}$/.test(d) ? d : undefined;
}
