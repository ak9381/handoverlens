// Where the "pointed here" ring lands on a cropped thumbnail (static/building/src/spot.ts): pure, no browser.
import { describe, expect, it } from 'vitest';
import { coverSpot } from '../static/building/src/spot';

describe('the ring on a cropped photo', () => {
  it('a photo shown whole keeps the spot where it was', () => {
    expect(coverSpot({ w: 800, h: 600 }, { w: 400, h: 300 }, { x: 0.4, y: 0.3 })).toEqual({ x: 0.4, y: 0.3 });
  });
  it('a wide photo in a square thumbnail loses its sides: the spot moves out from the middle', () => {
    const p = coverSpot({ w: 800, h: 400 }, { w: 64, h: 64 }, { x: 0.4, y: 0.5 });
    expect(p.x).toBeCloseTo(0.3);
    expect(p.y).toBeCloseTo(0.5);
  });
  it('a spot the crop cut off sits on the edge, never outside the frame', () => {
    expect(coverSpot({ w: 800, h: 400 }, { w: 64, h: 64 }, { x: 0.05, y: 0.5 }).x).toBe(0);
    expect(coverSpot({ w: 400, h: 800 }, { w: 64, h: 64 }, { x: 0.5, y: 0.98 }).y).toBe(1);
  });
  it('a photo not measured yet keeps the plain fractions', () => {
    expect(coverSpot({ w: 0, h: 0 }, { w: 64, h: 64 }, { x: 0.4, y: 1.3 })).toEqual({ x: 0.4, y: 1 });
  });
});

describe('a label on a ringed photo', () => {
  it('goes to the corner across from the spot', async () => {
    const { labelCorner } = await import('../static/building/src/spot');
    expect(labelCorner(undefined)).toBeUndefined();
    expect(labelCorner({ x: 0.62, y: 0.55 })).toEqual({ top: 4, bottom: 'auto', left: 4, right: 'auto' });
    expect(labelCorner({ x: 0.2, y: 0.2 }, 6)).toEqual({ top: 'auto', bottom: 6, left: 'auto', right: 6 });
  });
});
