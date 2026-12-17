// The web app's point and speak and look photo rules, with the Android SelfCheck's own cases (remote-agent/web).
import { describe, expect, it } from 'vitest';
import { choose, covers, DIP, pin, sharpness, steadyWindow, TIP, type Sample } from '../remote-agent/web/point';
import { encodeUnder, fitSize, lookPayload, mailBody, markRadius, month, subject, an, validZip, MAX_BYTES } from '../remote-agent/web/look';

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

describe('the look photo and request (Public.java)', () => {
  it('fits 768 px on the long side and never upscales', () => {
    expect(fitSize(1280, 720)).toEqual({ w: 768, h: 432 });
    expect(fitSize(1080, 1920)).toEqual({ w: 432, h: 768 });
    expect(fitSize(640, 480)).toEqual({ w: 640, h: 480 });
    expect(markRadius(768)).toBe(768 / 28);
  });

  it('steps the quality down until the JPEG is under the cap, and stays inside the Worker cap once base64', async () => {
    const tried: number[] = [];
    const b = await encodeUnder(async (q) => { tried.push(q); return new Blob([new Uint8Array(q > 0.55 ? 300_000 : 100_000)]); });
    expect(tried).toEqual([0.8, 0.7, 0.6, 0.5]);
    expect(b.size).toBe(100_000);
    expect(Math.ceil(MAX_BYTES / 3) * 4 + 'data:image/jpeg;base64,'.length).toBeLessThanOrEqual(200_000);
    const last: number[] = [];
    await encodeUnder(async (q) => { last.push(q); return new Blob([new Uint8Array(400_000)]); });
    expect(last[last.length - 1]).toBe(0.3);
  });

  it('round 1 carries the photo and the pin; later rounds the first reading and the answers', () => {
    const one = lookPayload('data:image/jpeg;base64,AA', 0.5, 0.25, null, ' Stain on the ceiling ', '78701', 1, []);
    expect(one).toEqual({ words: 'Stain on the ceiling', zip: '78701', round: 1, image: 'data:image/jpeg;base64,AA', pin: { x: 0.5, y: 0.25 } });
    expect(lookPayload('x', -1, -1, null, 'x', '78701', 1, [])).not.toHaveProperty('pin');
    const qa = [{ q: 'Is it still dripping?', a: 'Yes' }];
    expect(lookPayload(null, -1, -1, 'A stain.', 'Stain', '78701', 2, qa)).toEqual({ words: 'Stain', zip: '78701', round: 2, seen: 'A stain.', answers: qa });
    expect(() => lookPayload(null, -1, -1, null, 'x', '78701', 1, [])).toThrow();
    expect(() => lookPayload(null, -1, -1, null, 'x', '78701', 2, qa)).toThrow();
    expect(() => lookPayload('x', -1, -1, null, 'x', '7870', 1, [])).toThrow();
    expect(() => lookPayload(null, -1, -1, 'A', 'x', '78701', 4, [qa[0], qa[0], qa[0]])).toThrow();
  });

  it('ZIPs, the subject, and the email that carries the read labelled a suggestion', () => {
    for (const z of ['78701', ' 10001 ']) expect(validZip(z)).toBe(true);
    for (const z of [null, '', '7870', '787011', '7870a', '78 01']) expect(validZip(z)).toBe(false);
    expect(subject('plumber', '78701')).toBe('A plumber job near 78701');
    expect(subject('electrician', '78701')).toBe('An electrician job near 78701');
    expect(an('HVAC')).toBe('an HVAC');
    const body = mailBody('Leakwise Plumbing', 'Stain on the ceiling', 'A stain.', [{ q: 'Is it still dripping?', a: 'Yes' }], '78701');
    expect(body).toContain('Photo read (a suggestion): A stain.');
    expect(body).toContain('Is it still dripping? Yes');
    expect(month('2026-12')).toBe('Dec 2026');
  });
});
