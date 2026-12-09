// The drawn map's geometry: bearings from the home, the ring scale, and dots that never sit on each other.
import { describe, expect, it } from 'vitest';
import { ZIP_POINTS } from '../src/core/nearby';
import { bearingDeg, placeDots, ringFraction } from '../src/core/proofmap';

describe('bearingDeg', () => {
  const home = { lat: 30, lng: -97 };
  it('reads the compass: north 0, east 90, south 180, west 270', () => {
    expect(bearingDeg(home, { lat: 30.1, lng: -97 })).toBe(0);
    expect(bearingDeg(home, { lat: 30, lng: -96.9 })).toBe(90);
    expect(bearingDeg(home, { lat: 29.9, lng: -97 })).toBe(180);
    expect(bearingDeg(home, { lat: 30, lng: -97.1 })).toBe(270);
  });
  it('puts south Austin below and to the left of downtown', () => {
    const b = bearingDeg(ZIP_POINTS['78701'], ZIP_POINTS['78745']);
    expect(b).toBeGreaterThan(180);
    expect(b).toBeLessThan(270);
  });
});

describe('ringFraction', () => {
  it('spaces the 5, 10 and 25 mile rings evenly', () => {
    expect(ringFraction(0).fraction).toBe(0);
    expect(ringFraction(5).fraction).toBeCloseTo(1 / 3);
    expect(ringFraction(7.5).fraction).toBeCloseTo(0.5);
    expect(ringFraction(10).fraction).toBeCloseTo(2 / 3);
    expect(ringFraction(25)).toEqual({ fraction: 1, beyond: false });
  });
  it('keeps a contractor past 25 miles on the edge and says so', () => {
    expect(ringFraction(40)).toEqual({ fraction: 1, beyond: true });
  });
});

describe('placeDots', () => {
  const o = { centre: 100, radius: 90, minRadius: 20, gap: 18 };
  it('draws north up and east to the right', () => {
    const [n, e] = placeDots([{ miles: 25, bearing: 0 }, { miles: 5, bearing: 90 }], o);
    expect(n.x).toBeCloseTo(100);
    expect(n.y).toBeCloseTo(10);
    expect(e.x).toBeCloseTo(130);
    expect(e.y).toBeCloseTo(100);
  });
  it('keeps a dot off the home glyph and two contractors in one ZIP apart', () => {
    const dots = placeDots([{ miles: 0, bearing: 0 }, { miles: 3, bearing: 200 }, { miles: 3, bearing: 200 }], o);
    expect(Math.hypot(dots[0].x - 100, dots[0].y - 100)).toBeCloseTo(20);
    expect(Math.hypot(dots[1].x - dots[2].x, dots[1].y - dots[2].y)).toBeGreaterThanOrEqual(17);
  });
  it('moves a crowded dot to the nearest free spot without leaving its distance band', () => {
    // 5.5 miles is just past the 5 mile ring (30 from the centre); a dot at 2.4 miles on the same bearing is in its way.
    const [near, far] = placeDots([{ miles: 2.4, bearing: 215 }, { miles: 5.5, bearing: 215 }], o);
    const r = (d: { x: number; y: number }) => Math.hypot(d.x - 100, d.y - 100);
    expect(r(near)).toBeLessThanOrEqual(30);
    expect(r(far)).toBeGreaterThanOrEqual(30);
    expect(r(far)).toBeLessThanOrEqual(60);
    expect(Math.hypot(near.x - far.x, near.y - far.y)).toBeGreaterThanOrEqual(18);
    const edge = placeDots([{ miles: 40, bearing: 90 }, { miles: 60, bearing: 90 }], o);
    for (const d of edge) expect(r(d)).toBeCloseTo(90);
  });
});
