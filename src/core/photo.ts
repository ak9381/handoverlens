// The server's own fingerprint of a stored photo. The browser's hash is never trusted:
// a reused photo is caught by these bytes, whatever the client claims.
// Limit: an exact hash catches the same image reused, not a re-encoded or edited copy.

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

export function photoBytes(dataUrl: string): Uint8Array<ArrayBuffer> | undefined {
  const m = DATA_URL.exec(String(dataUrl));
  if (!m) return undefined;
  const bin = atob(m[2]);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of the decoded image bytes, or undefined if this is not a JPEG, PNG or WebP data URL. */
export async function photoSha(dataUrl: string): Promise<string | undefined> {
  const bytes = photoBytes(dataUrl);
  return bytes ? sha256Hex(bytes) : undefined;
}
