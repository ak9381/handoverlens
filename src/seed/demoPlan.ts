// A drawn floor plan for the fictional demo's Type A units, so the demo can show the walk on a drawing: tap the
// plan, drop a pin, pick the room. It is an illustration we drew from the demo's own room layout (src/core/layout.ts),
// labelled "Illustration" on the image, rendered in the browser and never stored in KVS.
import { FLAT_TYPES } from '../core/layout';

export const DEMO_PLAN_TYPE = 'A';
const S = 100; // px per metre
const M = 40; // margin around the plan
const FOOT = 100; // label strip under the plan
const t = FLAT_TYPES[DEMO_PLAN_TYPE];
const W = t.w * S + 2 * M;
const H = t.d * S + 2 * M + FOOT;

/** Where a point given as fractions of a room's box falls on the drawing, as fractions of the image. */
export function demoPlanPoint(room: string, fx: number, fy: number): { x: number; y: number } | undefined {
  const r = t.rooms.find((x) => x.room === room);
  if (!r) return undefined;
  return { x: (M + (r.x + r.w * fx) * S) / W, y: (M + (r.y + r.h * fy) * S) / H };
}

function svg(): string {
  const px = (m: number) => M + m * S;
  const wet = /bath|kitchen/i;
  let g = `<rect width="${W}" height="${H}" fill="#fbfaf7"/>`;
  for (const r of t.rooms) {
    const fill = r.room === 'Balcony' ? '#eef1ea' : wet.test(r.room) ? '#e6eff4' : '#f6f2ea';
    g += `<rect x="${px(r.x)}" y="${px(r.y)}" width="${r.w * S}" height="${r.h * S}" fill="${fill}" stroke="#3b3f44" stroke-width="5"/>`;
  }
  g += `<rect x="${px(0)}" y="${px(0)}" width="${t.w * S}" height="${t.d * S}" fill="none" stroke="#24282c" stroke-width="10"/>`;
  // Door openings with their swing, drawn on the inner walls.
  const doors: [number, number, 'h' | 'v'][] = [
    [2.2, 1.5, 'h'], // living to balcony
    [6, 4.2, 'v'], // living to bath
    [6, 1.8, 'v'], // living to kitchen
    [1.2, 6, 'h'], // living to bedroom 1
    [5.6, 6, 'h'], // living to bedroom 2
  ];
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
  for (const [x, y, w] of [[0.8, 0, 4], [7, 0, 2.2], [1, 10, 3], [6, 10, 3]] as const) {
    g += `<rect x="${px(x)}" y="${px(y) - 7}" width="${w * S}" height="14" fill="#fbfaf7" stroke="#3b3f44" stroke-width="2"/>`;
    g += `<line x1="${px(x)}" y1="${px(y)}" x2="${px(x + w)}" y2="${px(y)}" stroke="#3b3f44" stroke-width="2"/>`;
  }
  // Room names sit in the top right corner of each room: clear of the door swings, and clear of the middle of the
  // room, where a pin lands, so a pin never covers the name of the room it is in.
  for (const r of t.rooms) {
    g += `<text x="${px(r.x + r.w) - 28}" y="${px(r.y) + 52}" font-family="Helvetica, Arial, sans-serif" font-size="${r.h < 2 ? 26 : 32}" fill="#3b3f44" text-anchor="end">${r.room}</text>`;
  }
  g += `<text x="${M}" y="${H - FOOT / 2 + 4}" font-family="Helvetica, Arial, sans-serif" font-size="28" font-weight="700" fill="#5b6066">ILLUSTRATION</text>`;
  g += `<text x="${M + 220}" y="${H - FOOT / 2 + 4}" font-family="Helvetica, Arial, sans-serif" font-size="28" fill="#5b6066">DemoDev Type A plan, fictional</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${g}</svg>`;
}

/** The drawing as a data URL for an <img>. */
export function demoPlanUrl(): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg())}`;
}
