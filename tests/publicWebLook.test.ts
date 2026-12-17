// The web app's look photo and request (remote-agent/web/look.ts), after the Android Public.java and SelfCheck.
import { describe, expect, it } from 'vitest';
import { encodeUnder, fitSize, lookPayload, mailBody, markLine, markRadius, month, subject, an, validZip, MAX_BYTES, MAX_PX, LABEL } from '../remote-agent/web/look';

describe('the look photo and request (Public.java)', () => {
  it('fits 768 px on the long side and never upscales', () => {
    expect(fitSize(1280, 720)).toEqual({ w: 768, h: 432 });
    expect(fitSize(1080, 1920)).toEqual({ w: 432, h: 768 });
    expect(fitSize(640, 480)).toEqual({ w: 640, h: 480 });
    expect(markRadius(768)).toBe(768 / 28);
    expect(markLine(300)).toBe(3);
    expect(markLine(768)).toBeCloseTo(5.12, 6);
    for (const [w, h] of [[4032, 3024], [3024, 4032], [769, 10], [1, 5000]]) {
      const f = fitSize(w, h);
      expect(Math.max(f.w, f.h)).toBe(MAX_PX);
      expect(Math.min(f.w, f.h)).toBeGreaterThanOrEqual(1);
    }
    expect(LABEL).toBe('What we see (a suggestion)');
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
    expect(body).toContain('What we see (a suggestion): A stain.');
    expect(body).toContain('Is it still dripping? Yes');
    expect(month('2026-12')).toBe('Dec 2026');
  });
});
