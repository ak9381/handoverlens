// Drawn floor plans for the fictional demo's unit types (A and B), so the demo can show the walk on a drawing: tap
// the plan, drop a pin, pick the room. Each is an illustration we drew from the demo's own room layout
// (src/core/layout.ts), to scale, with walls, doors, windows and room sizes in feet, labelled "Illustration" on the
// image, rendered in the browser and never stored in KVS.
import { FLAT_TYPES } from '../core/layout';

/** The first type drawn (kept for callers that name one type). */
export const DEMO_PLAN_TYPE = 'A';
/** Every demo type that has a drawing: the same detail for both, so the hero unit (1204, Type B) is drawn too. */
export const DEMO_PLAN_TYPES = ['A', 'B'] as const;
/**
 * The types the server offers as drawings. Type B joins once the screen passes the unit's type to demoPlanUrl and
 * demoPlanPoint (static/building/src/PlanImage.tsx); until then a Type B unit would be shown the Type A drawing.
 */
export const DEMO_PLAN_SERVED: readonly string[] = ['A'];

const S = 100; // px per metre
const M = 40; // margin around the plan
const FOOT = 100; // label strip under the plan
const FT_PER_M = 3.2808;

/** Door openings with their swing: [x, y, along a horizontal wall 'h' or a vertical wall 'v'], in metres. */
type Door = [number, number, 'h' | 'v'];
/** Windows on the outer wall: [x, y, width], in metres (a top or bottom wall). */
type Win = [number, number, number];
const OPENINGS: Record<string, { doors: Door[]; windows: Win[] }> = {
  A: {
    doors: [
      [2.2, 1.5, 'h'], // living to balcony
      [6, 4.3, 'v'], // living to bath
      [6, 1.9, 'v'], // living to kitchen
      [1.2, 6, 'h'], // living to bedroom 1
      [5.6, 6, 'h'], // living to bedroom 2
    ],
    windows: [[0.8, 0, 4], [7, 0, 2.2], [1, 10, 3], [6, 10, 3]],
  },
  B: {
    doors: [
      [2.6, 1.5, 'h'], // living to balcony
      [7, 2.1, 'v'], // living to kitchen
      [7, 4.6, 'v'], // living to dining
      [1.2, 7, 'h'], // living to master bedroom
      [4.5, 7.9, 'v'], // master bedroom to master bath
      [7.4, 7, 'h'], // dining to hall bath
      [9.8, 7, 'h'], // dining to bedroom 2
    ],
    windows: [[0.9, 0, 4.8], [8, 0, 3], [0.8, 10, 2.8], [5.2, 10, 1.2], [9.4, 10, 2]],
  },
};

const typeOf = (typeId: string) => FLAT_TYPES[typeId in OPENINGS ? typeId : DEMO_PLAN_TYPE];
const sizeOf = (typeId: string) => {
  const t = typeOf(typeId);
  return { W: t.w * S + 2 * M, H: t.d * S + 2 * M + FOOT };
};
/** "5 x 10 ft": a room's size in whole feet, as a US plan labels it. */
export const feetLabel = (wM: number, hM: number) => `${Math.round(wM * FT_PER_M)} x ${Math.round(hM * FT_PER_M)} ft`;

/** Where a point given as fractions of a room's box falls on the drawing of a type, as fractions of the image. */
export function demoPlanPoint(room: string, fx: number, fy: number, typeId: string = DEMO_PLAN_TYPE): { x: number; y: number } | undefined {
  const r = typeOf(typeId).rooms.find((x) => x.room === room);
  if (!r) return undefined;
  const { W, H } = sizeOf(typeId);
  return { x: (M + (r.x + r.w * fx) * S) / W, y: (M + (r.y + r.h * fy) * S) / H };
}

function svg(typeId: string): string {
  const t = typeOf(typeId);
  const { doors, windows } = OPENINGS[t.typeId];
  const { W, H } = sizeOf(t.typeId);
  const px = (m: number) => M + m * S;
  const wet = /bath|kitchen/i;
  const font = 'font-family="Helvetica, Arial, sans-serif"';
  let g = `<rect width="${W}" height="${H}" fill="#fbfaf7"/>`;
  for (const r of t.rooms) {
    const fill = r.room === 'Balcony' ? '#eef1ea' : wet.test(r.room) ? '#e6eff4' : '#f6f2ea';
    g += `<rect x="${px(r.x)}" y="${px(r.y)}" width="${r.w * S}" height="${r.h * S}" fill="${fill}" stroke="#3b3f44" stroke-width="5"/>`;
  }
  g += `<rect x="${px(0)}" y="${px(0)}" width="${t.w * S}" height="${t.d * S}" fill="none" stroke="#24282c" stroke-width="10"/>`;
  for (const [x, y, o] of doors) {
    const d = 0.9 * S;
    if (o === 'h') {
      g += `<rect x="${px(x)}" y="${px(y) - 6}" width="${d}" height="12" fill="#fbfaf7"/>`;
      g += `<path d="M${px(x)} ${px(y)} L${px(x)} ${px(y) + d} A${d} ${d} 0 0 0 ${px(x) + d} ${px(y)}" fill="none" stroke="#8a8f94" stroke-width="2"/>`;
    } else {
      g += `<rect x="${px(x) - 6}" y="${px(y)}" width="12" height="${d}" fill="#fbfaf7"/>`;
      g += `<path d="M${px(x)} ${px(y)} L${px(x) + d} ${px(y)} A${d} ${d} 0 0 1 ${px(x)} ${px(y) + d}" fill="none" stroke="#8a8f94" stroke-width="2"/>`;
    }
  }
  // Windows: thin double lines on the outer wall.
  for (const [x, y, w] of windows) {
    g += `<rect x="${px(x)}" y="${px(y) - 7}" width="${w * S}" height="14" fill="#fbfaf7" stroke="#3b3f44" stroke-width="2"/>`;
    g += `<line x1="${px(x)}" y1="${px(y)}" x2="${px(x + w)}" y2="${px(y)}" stroke="#3b3f44" stroke-width="2"/>`;
  }
  // Room names and sizes sit in the top right corner of each room: clear of the door swings, and clear of the middle
  // of the room, where a pin lands, so a pin never covers the name of the room it is in. A narrow room (the 5 ft hall
  // bath) gets smaller type so its name stays inside its walls.
  for (const r of t.rooms) {
    const big = r.h < 2 || r.w < 2 ? 24 : 32;
    g += `<text x="${px(r.x + r.w) - 20}" y="${px(r.y) + 48}" ${font} font-size="${big}" fill="#3b3f44" text-anchor="end">${r.room}</text>`;
    if (r.h >= 2) g += `<text x="${px(r.x + r.w) - 20}" y="${px(r.y) + 48 + big}" ${font} font-size="${big - 8}" fill="#6b7076" text-anchor="end">${feetLabel(r.w, r.h)}</text>`;
  }
  g += `<text x="${M}" y="${H - FOOT / 2 + 4}" ${font} font-size="28" font-weight="700" fill="#5b6066">ILLUSTRATION</text>`;
  g += `<text x="${M + 220}" y="${H - FOOT / 2 + 4}" ${font} font-size="28" fill="#5b6066">DemoDev ${t.label} plan, fictional, sizes in feet</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${g}</svg>`;
}

/** The drawing of a type (A when none is given) as a data URL for an <img>. */
export function demoPlanUrl(typeId: string = DEMO_PLAN_TYPE): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(typeId))}`;
}
