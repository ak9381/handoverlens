// The web app's point and speak, with the Android SelfCheck's own cases (remote-agent/web).
import { describe, expect, it } from 'vitest';
import { choose, covers, DIP, pin, sharpness, steadyWindow, TIP, type Sample } from '../remote-agent/web/point';

/** A made-up hand: the fingertip and the joint below it where given, every other landmark well below them. */
function hand(tipX: number, tipY: number, dipX: number, dipY: number): number[] {
  const h: number[] = [];
  for (let k = 0; k < 21; k++) h.push(tipX, Math.min(1, tipY + 0.15 + k * 0.005));
  h[2 * TIP] = tipX; h[2 * TIP + 1] = tipY;
  h[2 * DIP] = dipX; h[2 * DIP + 1] = dipY;
  return h;
}
const f = Math.fround; // SelfCheck builds its hands from Java floats

describe('point and speak (SelfCheck cases)', () => {
  it('a steady fingertip for 0.8 s is a point; the sharpest frame wins and the pin goes one segment past the tip', () => {
    const s: Sample[] = [];
    for (let k = 0; k < 10; k++) {
      const still = k >= 2 && k <= 6;
      const x = f(still ? 0.5 + (k % 2) * 0.01 : 0.1 + k * 0.08);
      s.push({ t: k * 200, hand: hand(x, f(0.5), x, f(0.55)), sharp: k === 4 ? 50 : 10 + k });
    }
    expect(steadyWindow(s)).toEqual([2, 6]);
    const c = choose(s)!;
    expect(c.found).toBe(true);
    expect(c.index).toBe(4);
    expect(c.px).toBeCloseTo(0.5, 6);
    expect(c.py).toBeCloseTo(0.45, 6);
  });

  it('no point: the sharpest frame of the middle third, no pin', () => {
    const s: Sample[] = [];
    for (let k = 0; k < 9; k++) s.push({ t: k * 200, hand: hand(0.1 + k * 0.05, 0.5, 0.1 + k * 0.05, 0.55), sharp: k === 4 ? 99 : k === 8 ? 200 : 1 });
    const c = choose(s)!;
    expect(steadyWindow(s)).toBeNull();
    expect(c.found).toBe(false);
    expect(c.px).toBeLessThan(0);
    expect(c.index).toBe(4);
  });

  it('a 0.2 s pause is not a point', () => {
    const s: Sample[] = [];
    for (let k = 0; k < 6; k++) s.push({ t: k * 200, hand: k === 2 || k === 3 ? hand(0.5, 0.5, 0.5, 0.55) : hand(0.1 * k, 0.9, 0.1 * k, 0.95), sharp: 1 });
    expect(steadyWindow(s)).toBeNull();
  });

  it('a frame with no hand breaks the point', () => {
    const s: Sample[] = [];
    for (let k = 0; k < 6; k++) s.push({ t: k * 200, hand: k === 2 ? null : hand(0.5, 0.5, 0.5, 0.55), sharp: 1 });
    expect(steadyWindow(s)).toEqual([3, 5]);
  });

  it('the longest point wins', () => {
    const s: Sample[] = [];
    for (let k = 0; k < 12; k++) s.push({ t: k * 200, hand: k < 3 ? hand(0.2, 0.2, 0.2, 0.25) : hand(0.7, 0.7, 0.7, 0.75), sharp: 1 });
    expect(steadyWindow(s)).toEqual([3, 11]);
  });

  it('a frame where the hand covers the spot is passed over', () => {
    const s: Sample[] = [];
    for (let k = 0; k < 4; k++) {
      const h = hand(0.5, 0.5, 0.5, 0.55);
      if (k === 1) { h[8] = 0.5; h[9] = 0.45; } // the thumb tip (landmark 4) over the spot
      s.push({ t: k * 200, hand: h, sharp: k === 1 ? 90 : k === 2 ? 60 : 5 });
    }
    expect(covers(s[1].hand!, 0.5, 0.45)).toBe(true);
    expect(choose(s)!.index).toBe(2);
  });

  it('the pin stays inside the frame', () => {
    const [x, y] = pin(hand(0.02, 0.5, 0.06, 0.5));
    expect(x).toBe(0);
    expect(y).toBeCloseTo(0.5, 6);
  });

  it('sharpness: flat is 0, a checker is high', () => {
    const flat = new Array(100).fill(128);
    const checker = Array.from({ length: 100 }, (_, k) => ((Math.floor(k / 10) + (k % 10)) % 2) * 255);
    expect(sharpness(flat, 10, 10)).toBe(0);
    expect(sharpness(checker, 10, 10)).toBeGreaterThan(1000);
  });

  it('no frames: nothing chosen', () => {
    expect(choose([])).toBeNull();
  });
});
