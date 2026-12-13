// Room boxes on a plan image, as fractions of the image (0..1). Pure math for the box editor.
import type { RoomBox } from '../../../src/core/property';

const MIN = 0.04; // the smallest box a finger can still hit on a phone-width plan
const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
// Four decimals: keyboard nudges of 0.01 add up without float drift, and stay far finer than a pixel.
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

export function moveBox(b: RoomBox, dx: number, dy: number): RoomBox {
  return { ...b, x: r4(clamp(b.x + dx, 0, 1 - b.w)), y: r4(clamp(b.y + dy, 0, 1 - b.h)) };
}

/** Drags the bottom-right corner. */
export function resizeBox(b: RoomBox, dw: number, dh: number): RoomBox {
  return { ...b, w: r4(clamp(b.w + dw, MIN, 1 - b.x)), h: r4(clamp(b.h + dh, MIN, 1 - b.y)) };
}

const overlaps = (a: RoomBox, b: Omit<RoomBox, 'room'>) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A 0.2 box in the first free spot of a 4 x 4 grid, read row by row; in the middle when none is free. */
export function newBox(room: string, taken: RoomBox[]): RoomBox {
  for (let i = 0; i < 16; i++) {
    const spot = { x: r4(0.05 + (i % 4) * 0.25), y: r4(0.05 + Math.floor(i / 4) * 0.25), w: 0.2, h: 0.2 };
    if (!taken.some((t) => overlaps(t, spot))) return { room, ...spot };
  }
  return { room, x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
}
