// A phone browser's pure rules, ported from the Android app's Look.java: the photo read's polling and crop.jpg's square.
// Relative import: the unit tests load this file without the @app alias.
import { PENDING_STALE_MS, type PhotoLook } from '../../../src/core/look';

/** The wait before the next read of handoverlens.look; -1: stop asking. */
export const lookDelay = (sinceStartMs: number) => (sinceStartMs < 20_000 ? 1_500 : sinceStartMs < 120_000 ? 5_000 : -1);

/** pending, ready or error. Not there yet is pending; a pending older than 90 s is lost and said as an error. */
export function lookState(l: PhotoLook | null | undefined, nowMs: number): 'pending' | 'ready' | 'error' {
  if (!l) return 'pending';
  if (l.status === 'ready' || l.status === 'error') return l.status;
  return nowMs - Date.parse(l.at) > PENDING_STALE_MS ? 'error' : 'pending';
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
