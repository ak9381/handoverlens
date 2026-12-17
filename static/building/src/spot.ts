// Where a spot on a photo lands inside its frame. A thumbnail crops its photo (object-fit: cover), so the place the
// person pointed at is not at the same fraction of the frame as of the photo. Pure, tested in tests/uiSpot.test.ts.
export type Spot = { x: number; y: number };

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * photo: the picture's own size. frame: the box it is drawn in, filled and centred, the overflow cut off. spot: 0..1 of
 * the photo. Returns 0..1 of the frame, held at the edge when the crop cut the spot off (the ring then sits on the edge).
 */
export function coverSpot(photo: { w: number; h: number }, frame: { w: number; h: number }, spot: Spot): Spot {
  if (!(photo.w > 0 && photo.h > 0 && frame.w > 0 && frame.h > 0)) return { x: clamp01(spot.x), y: clamp01(spot.y) };
  const s = Math.max(frame.w / photo.w, frame.h / photo.h);
  const x = (frame.w - photo.w * s) / 2 + spot.x * photo.w * s;
  const y = (frame.h - photo.h * s) / 2 + spot.y * photo.h * s;
  return { x: clamp01(x / frame.w), y: clamp01(y / frame.h) };
}

/**
 * Where a small label on a photo ("AI sample") goes so it never sits on the ring: the corner across from the spot.
 * No spot: undefined, and the stylesheet's own corner stands. inset: px from the photo's edges.
 */
export function labelCorner(spot: Spot | undefined, inset = 4): { top: number | 'auto'; bottom: number | 'auto'; left: number | 'auto'; right: number | 'auto' } | undefined {
  if (!spot) return undefined;
  const up = spot.y > 0.5;
  const lf = spot.x > 0.5;
  return { top: up ? inset : 'auto', bottom: up ? 'auto' : inset, left: lf ? inset : 'auto', right: lf ? 'auto' : inset };
}
