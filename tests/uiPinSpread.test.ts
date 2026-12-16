import { describe, expect, it } from 'vitest';
import { spreadPins } from '../static/building/src/pinSpread';

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('pins on a plan never pile up', () => {
  it('leaves pins that are already apart where they are', () => {
    const pins = [{ x: 1, y: 1 }, { x: 3, y: 1 }];
    expect(spreadPins(pins, 0.5)).toEqual(pins);
  });

  it('pushes close pins apart to the gap, and pins on one spot apart too', () => {
    const out = spreadPins([{ x: 1, y: 1 }, { x: 1.1, y: 1 }, { x: 1.1, y: 1 }], 0.5);
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(dist(out[i], out[j])).toBeGreaterThanOrEqual(0.49);
  });

  it('keeps each pin inside its own room', () => {
    const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const out = spreadPins([{ x: 0.02, y: 0.02, box }, { x: 0.05, y: 0.03, box }], 0.3);
    for (const p of out) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
      expect(p.y).toBeLessThanOrEqual(1);
    }
    expect(dist(out[0], out[1])).toBeGreaterThan(0.2);
  });
});

import { keepInFrame } from '../static/building/src/pinSpread';
describe('a money tag stays whole inside the frame', () => {
  const frame = { width: 400, height: 300 };
  it('moves a tag past the left or right edge, or above the top, just inside', () => {
    expect(keepInFrame(10, 100, 80, 20, frame)).toEqual([44, 100]);
    expect(keepInFrame(390, 100, 80, 20, frame)).toEqual([356, 100]);
    expect(keepInFrame(200, 5, 80, 20, frame)).toEqual([200, 30]);
  });
  it('leaves a tag already inside where it is, and centres one wider than the frame', () => {
    expect(keepInFrame(200, 150, 80, 20, frame)).toEqual([200, 150]);
    expect(keepInFrame(10, 150, 500, 20, frame)[0]).toBe(200);
  });
});
