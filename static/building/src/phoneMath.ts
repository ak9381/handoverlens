// A phone browser's pure rules, ported from the Android app's Look.java: the photo read's polling and crop.jpg's square.
// Relative import: the unit tests load this file without the @app alias.
import type { PhotoLook } from '../../../src/core/look';

/** The page stops polling this long after it first saw the read waiting, and says it could not be read. */
export const LOOK_CAP_MS = 60_000;
/** The wait before the next read of handoverlens.look: first at 4 s, every 3 s to 30 s, every 6 s to 60 s; -1: stop. */
export const lookDelay = (sinceMs: number) => (sinceMs < 4_000 ? 4_000 - sinceMs : sinceMs < 30_000 ? 3_000 : sinceMs < LOOK_CAP_MS ? 6_000 : -1);

/**
 * pending, ready or error. sinceMs: how long this page has seen it waiting (its own clock, never the server's look.at
 * against the phone's). Past LOOK_CAP_MS it is said as an error.
 */
export function lookState(l: PhotoLook | null | undefined, sinceMs: number): 'pending' | 'ready' | 'error' {
  if (l && (l.status === 'ready' || l.status === 'error')) return l.status;
  return sinceMs > LOOK_CAP_MS ? 'error' : 'pending';
}

/** crop.jpg's limits, as the phone's (Look.java): at most 768 px on a side and 170 KB. */
export const CROP_MAX_SIDE = 768;
export const CROP_MAX_BYTES = 170_000;

/** The square around the pin: half the short side, kept inside the frame (Look.java's rule). px, py: 0 to 1. */
export function cropBox(w: number, h: number, px: number, py: number): { x: number; y: number; side: number; out: number } {
  const side = Math.max(1, Math.floor(Math.min(w, h) / 2));
  const cx = Math.round(px * w);
  const cy = Math.round(py * h);
  return { x: Math.max(0, Math.min(w - side, cx - Math.floor(side / 2))), y: Math.max(0, Math.min(h - side, cy - Math.floor(side / 2))), side, out: Math.min(side, CROP_MAX_SIDE) };
}

/** Bytes in a base64 data URL. */
export const dataUrlBytes = (u: string) => {
  const b64 = u.slice(u.indexOf(',') + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
};

// ---------- the outbox's rules (outbox.ts keeps the sends; the rules are here so they can be tested) ----------
/** account: whose send it is (a shared phone never sends another person's). stopped: MAX_TRIES with no answer. */
export type Pending = { id: string; account: string; scope: string; name: string; payload: Record<string, unknown>; label: string; at: number; tries?: number; nextAt?: number; stopped?: boolean };
export type Box = { all(): Promise<Pending[]>; put(p: Pending): Promise<void>; del(id: string): Promise<void> };
export type Send = (name: string, payload: Record<string, unknown>) => Promise<Result<unknown>>;
type Result<T> = import('../../../src/core/types').Result<T>;

/** Sends at most this many times in a row; then the send stops, kept, until the page opens again or the phone is back online. */
export const MAX_TRIES = 5;
/** The wait before send n + 1: 2, 4, 8 and 16 seconds. */
export const backoffMs = (tries: number) => 2000 * 2 ** Math.max(0, tries - 1);

/** A send's id: 32 lower-case letters and digits, as the server checks it (and as the phone's block id). */
export const newSendId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`).replace(/[^a-z0-9]/g, '').slice(0, 32).padEnd(8, '0');

/** No answer came: fetch or the Forge bridge rejected, or it timed out (api.ts marks it). */
export const noAnswer = (r: Result<unknown>) => !r.ok && !!(r.error.details as { transport?: boolean } | undefined)?.transport;
/**
 * Worth sending again: no answer, the server failed (its 5xx: INTERNAL, UNAVAILABLE), or the first send of this id is
 * still being saved (CONFLICT). Any other answer is the server's word: a refusal is never sent again on its own.
 */
export const retryable = (r: Result<unknown>) => !r.ok && (noAnswer(r) || r.error.code === 'INTERNAL' || r.error.code === 'UNAVAILABLE' || r.error.code === 'CONFLICT');

/** The quiet line under the screen. "Waiting for signal" only when the device says it is offline. */
export const waitingLine = (n: number, online: boolean) => (n <= 0 ? '' : online ? `Sending again shortly, ${n} to send` : `Waiting for signal, ${n} to send`);

/**
 * One run over what waits, oldest first, at nowMs. wake (page load, back online, Try again): stopped sends and their
 * backoff start over. A send not due, or stopped, waits. An answer worth retrying counts a try and waits its backoff;
 * after MAX_TRIES it stops, kept. No answer at all ends the run (the signal is gone). A yes or a refusal takes the
 * send out: only the server's own answer ever deletes one. onDone gets each send that left, with that answer.
 */
export async function flush(box: Box, send: Send, nowMs: number, onDone?: (p: Pending, r: Result<unknown>) => void, wake = false): Promise<{ left: number; nextAt?: number }> {
  const all = (await box.all()).sort((a, b) => a.at - b.at);
  let left = 0;
  let nextAt: number | undefined;
  const wait = (p: Pending) => { left++; if (!p.stopped) nextAt = Math.min(nextAt ?? Infinity, p.nextAt ?? nowMs); };
  for (let i = 0; i < all.length; i++) {
    let p = all[i];
    if (wake && (p.stopped || p.nextAt)) p = { ...p, tries: 0, nextAt: undefined, stopped: undefined };
    if (p.stopped || (p.nextAt ?? 0) > nowMs) { wait(p); continue; }
    const r = await send(p.name, p.payload).catch((e): Result<unknown> => ({ ok: false, error: { code: 'INTERNAL', message: String(e), details: { transport: true } } }));
    if (retryable(r)) {
      // CONFLICT is the server still finishing the first send of this id (it takes a dead run over after 30 s): not a try.
      const tries = (p.tries ?? 0) + (!r.ok && r.error.code === 'CONFLICT' ? 0 : 1);
      const kept: Pending = tries >= MAX_TRIES ? { ...p, tries, nextAt: undefined, stopped: true } : { ...p, tries, nextAt: nowMs + backoffMs(tries) };
      await box.put(kept);
      wait(kept);
      if (noAnswer(r)) { all.slice(i + 1).forEach(wait); break; }
      continue;
    }
    await box.del(p.id);
    onDone?.(p, r);
  }
  return { left, ...(nextAt !== undefined ? { nextAt } : {}) };
}

/**
 * Whether this page may send a kept send: the signed-in person's own, and only for a screen open now (its exact scope:
 * a step taken on one portal request never goes from another request's page).
 */
export const sendable = (p: Pending, account: string, open: ReadonlySet<string>) => p.account === account && open.has(p.scope);

/** The quiet lines: what waits for signal or a retry, and what stopped after MAX_TRIES (tried again on load or online). */
export const stoppedLine = (n: number) => (n <= 0 ? '' : `${n === 1 ? 'One send' : `${n} sends`} did not go through. It goes again when this page opens or the phone is back online.`);

/** What a screen says when a send is kept: no signal, or no answer from the server while online. */
export const keptWords = (what: string, online: boolean) => (online ? `${what} did not reach the site yet. It is sent again shortly.` : `${what} is kept on this phone. It sends when there is signal.`);
