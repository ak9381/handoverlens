// Client for SmartSnagFix's Forge webtrigger. Every request is signed; the contract is in CONTRACT.md.
import { hmacSha256Hex } from './crypto';

export type Step = {
  seq: number;
  name: string;
  instruction: string;
  crewMax?: number;
  material?: { name: string; max: number; unit: string };
  witness?: boolean;
  doorCode?: boolean;
};
export type OpenItem = { issueKey: string; unit: string; room: string; step: Step; left: number; total: number };

export type OpenStepsResult = { ok: true; crewName: string; items: OpenItem[] } | { ok: false; code: 'UNKNOWN_PHONE' | string; message?: string };

export type RecordStepRequest = {
  phone: string;
  issueKey: string;
  seq: number;
  photo: { base64: string; mime: string; sha256: string };
  sentAt: string;
  crew?: number;
  materialQty?: number;
  doorCode?: string;
  waMessageId: string;
};
export type RecordStepResult = { ok: true; message: string; next?: { seq: number; name: string } } | { ok: false; message: string };

export interface HoldpointApi {
  openSteps(phone: string): Promise<OpenStepsResult>;
  recordStep(req: RecordStepRequest): Promise<RecordStepResult>;
}

export class HoldpointError extends Error {}

export const SIGNATURE_HEADER = 'x-holdpoint-signature';
export const TIMESTAMP_HEADER = 'x-holdpoint-timestamp';

/**
 * The signed string is `<timestamp>.<body>`, so the timestamp can't be changed without breaking the signature.
 * The Forge side rejects a timestamp more than 5 minutes from its own clock.
 */
export async function signRequest(secret: string, body: string, nowMs: number): Promise<Record<string, string>> {
  const ts = String(Math.floor(nowMs / 1000));
  return {
    'Content-Type': 'application/json',
    [TIMESTAMP_HEADER]: ts,
    [SIGNATURE_HEADER]: `sha256=${await hmacSha256Hex(secret, `${ts}.${body}`)}`,
  };
}

type Fetch = typeof fetch;

/**
 * The Worker answers Meta first and does the work in ctx.waitUntil, which Cloudflare may cut about 30 s after the
 * response. A SmartSnagFix call stops at 20 s so the reply (or the "send it again") still goes out in time.
 */
export const HOLDPOINT_TIMEOUT_MS = 20_000;

export function holdpointClient(url: string, secret: string, f: Fetch = fetch, now: () => number = Date.now): HoldpointApi {
  if (!url.startsWith('https://')) throw new HoldpointError('webtrigger url must be https');
  const call = async <T>(payload: Record<string, unknown>): Promise<T> => {
    const body = JSON.stringify(payload);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), HOLDPOINT_TIMEOUT_MS);
    let r: Response;
    let out: T | null;
    try {
      r = await f(url, { method: 'POST', headers: await signRequest(secret, body, now()), body, signal: abort.signal });
      out = (await r.json().catch(() => null)) as T | null;
    } finally {
      clearTimeout(timer);
    }
    // A refusal from the gate is a normal 200 with ok:false. Anything else is a transport problem.
    if (!r.ok || !out || typeof out !== 'object') throw new HoldpointError(`holdpoint ${r.status}`);
    return out;
  };
  return {
    openSteps: (phone) => call<OpenStepsResult>({ op: 'openSteps', phone }),
    recordStep: (req) => call<RecordStepResult>({ op: 'recordStep', ...req }),
  };
}
