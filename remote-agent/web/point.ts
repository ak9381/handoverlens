// Point and speak, ported line for line from the Android app's Point.java (ssf-android, capture/Point.java).
// Which sampled frame shows the problem, and where. A point is the index fingertip (hand landmark 8) held steady,
// moving less than 3 percent of the frame, for at least 0.4 s. The longest point wins; its sharpest frame where the
// hand does not cover the spot becomes the photo, and the pin goes one finger segment past the tip, along 7 to 8.
// No browser code here, so the unit tests feed it made-up hands (tests/publicWebPoint.test.ts, SelfCheck's cases).

export const STEADY = 0.03;
export const HOLD_MS = 400;
export const TIP = 8;
export const DIP = 7;
export const MAX_MS = 10_000;

/** One sampled frame: its time, the hand's 21 landmarks as x0,y0,x1,y1... (0..1; null when no hand) and its sharpness. */
export type Sample = { t: number; hand: number[] | null; sharp: number };
/** The chosen frame and the pin on it (-1, -1 when no point was found, so the person taps). */
export type Choice = { index: number; px: number; py: number; found: boolean };

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** The longest run of frames whose fingertip stays within STEADY of the run's first, held at least HOLD_MS; null if none. */
export function steadyWindow(s: Sample[]): [number, number] | null {
  let best: [number, number] | null = null;
  let bestMs = -1;
  for (let i = 0; i < s.length; i++) {
    const h = s[i].hand;
    if (!h) continue;
    const x0 = h[2 * TIP], y0 = h[2 * TIP + 1];
    let j = i;
    while (j + 1 < s.length && s[j + 1].hand && Math.hypot(s[j + 1].hand![2 * TIP] - x0, s[j + 1].hand![2 * TIP + 1] - y0) < STEADY) j++;
    const ms = s[j].t - s[i].t;
    if (ms >= HOLD_MS && ms > bestMs) { best = [i, j]; bestMs = ms; }
  }
  return best;
}

/** One finger segment past the fingertip, along the finger; kept inside the frame. */
export function pin(hand: number[]): [number, number] {
  return [clamp(hand[2 * TIP] + (hand[2 * TIP] - hand[2 * DIP])), clamp(hand[2 * TIP + 1] + (hand[2 * TIP + 1] - hand[2 * DIP + 1]))];
}

/** The hand covers the spot when any landmark other than the fingertip's own two sits on it. */
export function covers(hand: number[], px: number, py: number): boolean {
  for (let k = 0; k < 21; k++) {
    if (k === TIP || k === DIP) continue;
    if (Math.hypot(hand[2 * k] - px, hand[2 * k + 1] - py) < STEADY) return true;
  }
  return false;
}

/** The point's frame and pin, or else the sharpest frame of the clip's middle third with no pin; null for no frames. */
export function choose(s: Sample[]): Choice | null {
  if (s.length === 0) return null;
  const w = steadyWindow(s);
  if (w) {
    let pick = -1, any = w[0];
    for (let i = w[0]; i <= w[1]; i++) {
      if (s[i].sharp > s[any].sharp) any = i;
      const [px, py] = pin(s[i].hand!);
      if (!covers(s[i].hand!, px, py) && (pick < 0 || s[i].sharp > s[pick].sharp)) pick = i;
    }
    if (pick < 0) pick = any; // the hand covers the spot in every frame: still the sharpest of the point
    const [px, py] = pin(s[pick].hand!);
    return { index: pick, px, py, found: true };
  }
  const from = Math.floor(s.length / 3), to = Math.max(from, Math.floor((2 * s.length) / 3) - 1);
  let pick = from;
  for (let i = from; i <= to && i < s.length; i++) if (s[i].sharp > s[pick].sharp) pick = i;
  return { index: pick, px: -1, py: -1, found: false };
}

/** Sharpness: the variance of the 4-neighbour Laplacian over a grayscale frame (w by h, row by row). */
export function sharpness(gray: ArrayLike<number>, w: number, h: number): number {
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
      sum += l;
      sq += l * l;
      n++;
    }
  if (n === 0) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}
