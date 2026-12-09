// The drawn "Who can fix this" map: where a contractor's dot goes around the home. Pure geometry, no map service.
// The rings are drawn evenly spaced at 5, 10 and 25 miles, so the scale is linear inside each band, not across them.

export const RING_MILES = [5, 10, 25] as const;

type LatLng = { lat: number; lng: number };

/** Compass bearing from one point to another, in whole degrees: 0 is north, 90 is east. */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLng = r(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(r(to.lat));
  const x = Math.cos(r(from.lat)) * Math.sin(r(to.lat)) - Math.sin(r(from.lat)) * Math.cos(r(to.lat)) * Math.cos(dLng);
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

/** How far out a dot sits, 0 (home) to 1 (the 25 mile ring). `beyond` is true past the last ring: the dot stays on the edge. */
export function ringFraction(miles: number): { fraction: number; beyond: boolean } {
  const m = Math.max(0, miles);
  let from = 0;
  for (let i = 0; i < RING_MILES.length; i++) {
    const to = RING_MILES[i];
    if (m <= to) return { fraction: (i + (m - from) / (to - from)) / RING_MILES.length, beyond: false };
    from = to;
  }
  return { fraction: 1, beyond: true };
}

export type MapDot = { x: number; y: number; beyond: boolean };

/**
 * Dot positions in a square drawing: the home at (centre, centre), north up, the last ring at `radius`. Dots never
 * sit closer to the home than `minRadius` (the home glyph is there). A dot that would land on an earlier one moves to
 * the nearest free spot between its own two rings, so two contractors in one ZIP both stay readable and no dot ever
 * crosses into another distance band.
 */
export function placeDots(items: { miles: number; bearing: number }[], o: { centre: number; radius: number; minRadius: number; gap: number }): MapDot[] {
  const band = o.radius / RING_MILES.length;
  const at = (r: number, a: number) => ({ x: o.centre + r * Math.sin(a), y: o.centre - r * Math.cos(a) });
  const placed: MapDot[] = [];
  for (const it of items) {
    const f = ringFraction(it.miles);
    const a0 = (it.bearing * Math.PI) / 180;
    const r0 = Math.max(o.minRadius, f.fraction * o.radius);
    // The rings this dot must stay between. Past the last ring it stays on the edge.
    const lo = f.beyond ? o.radius : Math.max(o.minRadius, Math.min(RING_MILES.length - 1, Math.floor(f.fraction * RING_MILES.length - 1e-9)) * band);
    const hi = f.beyond ? o.radius : Math.max(lo, Math.min(o.radius, lo < band ? band : lo + band));
    const want = at(r0, a0);
    const free = (c: { x: number; y: number }) => !placed.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < o.gap);
    let best = want;
    let cost = free(want) ? 0 : Number.POSITIVE_INFINITY;
    for (let r = lo; cost > 0 && r <= hi + 1e-9; r += Math.max(1, (hi - lo) / 12)) {
      for (let k = -36; k < 36; k++) {
        const c = at(r, a0 + (k * Math.PI) / 36);
        const moved = Math.hypot(c.x - want.x, c.y - want.y);
        if (moved < cost && free(c)) {
          best = c;
          cost = moved;
        }
      }
    }
    placed.push({ ...best, beyond: f.beyond });
  }
  return placed;
}
