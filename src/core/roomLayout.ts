// Room in 3D, iPhone route: the room's layout (Apple RoomPlan's walls, doors, windows, floor and furniture boxes) sent
// by the SmartSnagFix Scan app as a small JSON attachment, and the issue property that announces a new scan.
// No Forge imports. Everything from the phone is untrusted: these checks decide what SmartSnagFix will read or show.

/** The issue property the SmartSnagFix Scan app sets after it attaches the files. */
export const PHONE_SCAN_PROPERTY = 'handoverlens.roomscan';
export const LAYOUT_FORMAT = 'holdpoint-room/1';
export const MAX_LAYOUT_ELEMENTS = 400;
export const MAX_LAYOUT_BYTES = 500_000;
const MAX_POLYGON = 200;
/** Metres. RoomPlan works in the phone's world frame, so centres can be some way from 0, but never kilometres. */
const MAX_COORD = 10_000;
const MAX_SIZE = 100;

/** RoomPlan's object categories, lower camel case. */
export const LAYOUT_CATEGORIES = [
  'bathtub', 'sink', 'toilet', 'storage', 'table', 'chair', 'bed', 'sofa', 'refrigerator', 'stove', 'oven', 'dishwasher', 'washerDryer', 'fireplace',
  'television', 'stairs',
] as const;
export type LayoutCategory = (typeof LAYOUT_CATEGORIES)[number];

export type Vec3 = [number, number, number];
/** RoomPlan semantics: the transform is element centred (16 numbers, column major); dimensions are width, height, depth. */
export type LayoutElement = { transform: number[]; dimensions: Vec3 };
export type LayoutFloor = LayoutElement & { polygon?: [number, number][] };
export type LayoutObject = LayoutElement & { category: LayoutCategory };
export type RoomLayout = {
  format: typeof LAYOUT_FORMAT;
  units: 'm';
  room?: string;
  capturedAt?: string;
  walls: LayoutElement[];
  doors: LayoutElement[];
  windows: LayoutElement[];
  openings: LayoutElement[];
  floors: LayoutFloor[];
  objects: LayoutObject[];
};

const KINDS = ['walls', 'doors', 'windows', 'openings', 'floors', 'objects'] as const;
const finite = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max;
const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[^A-Za-z0-9 _.,'()/-]/g, '').trim().slice(0, max) : undefined);

function element(v: unknown): LayoutElement | string {
  const e = v as { transform?: unknown; dimensions?: unknown } | null;
  if (!e || typeof e !== 'object') return 'an element is not an object';
  if (!Array.isArray(e.transform) || e.transform.length !== 16 || !e.transform.every((x) => finite(x, MAX_COORD))) return 'a transform is not 16 numbers';
  // RoomPlan gives walls, doors and windows a depth of 0, so sizes may be 0, never negative.
  if (!Array.isArray(e.dimensions) || e.dimensions.length !== 3 || !e.dimensions.every((x) => finite(x, MAX_SIZE) && x >= 0)) return 'a size is not 3 numbers';
  return { transform: [...e.transform] as number[], dimensions: [...e.dimensions] as Vec3 };
}

/** The layout file as text: a clean copy with only the fields SmartSnagFix knows, or what is wrong in plain words. */
export function parseLayout(input: string | Uint8Array): { layout: RoomLayout } | { error: string } {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input).length : input.length;
  if (bytes > MAX_LAYOUT_BYTES) return { error: 'The room layout is too large.' };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(typeof input === 'string' ? input : new TextDecoder().decode(input));
  } catch {
    return { error: 'The room layout is not JSON.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The room layout is not JSON.' };
  if (raw.format !== LAYOUT_FORMAT) return { error: 'The room layout is in an unknown format.' };
  if (raw.units !== undefined && raw.units !== 'm') return { error: 'The room layout is not in metres.' };
  let count = 0;
  const out: RoomLayout = { format: LAYOUT_FORMAT, units: 'm', walls: [], doors: [], windows: [], openings: [], floors: [], objects: [] };
  const room = cleanText(raw.room, 60);
  if (room) out.room = room;
  if (typeof raw.capturedAt === 'string' && Number.isFinite(Date.parse(raw.capturedAt))) out.capturedAt = new Date(raw.capturedAt).toISOString();
  for (const kind of KINDS) {
    const list = raw[kind] ?? [];
    if (!Array.isArray(list)) return { error: `The room layout's ${kind} are not a list.` };
    count += list.length;
    if (count > MAX_LAYOUT_ELEMENTS) return { error: `The room layout has more than ${MAX_LAYOUT_ELEMENTS} parts.` };
    for (const item of list) {
      const e = element(item);
      if (typeof e === 'string') return { error: `The room layout is damaged: ${e}.` };
      if (kind === 'objects') {
        const category = (item as { category?: unknown }).category;
        if (!LAYOUT_CATEGORIES.includes(category as LayoutCategory)) return { error: 'The room layout has an unknown kind of object.' };
        out.objects.push({ ...e, category: category as LayoutCategory });
      } else if (kind === 'floors') {
        const poly = (item as { polygon?: unknown }).polygon;
        if (poly === undefined || poly === null) out.floors.push(e);
        else if (Array.isArray(poly) && poly.length <= MAX_POLYGON && poly.every((p) => Array.isArray(p) && p.length === 2 && p.every((x) => finite(x, MAX_COORD)))) {
          out.floors.push({ ...e, polygon: poly.map((p) => [p[0], p[1]] as [number, number]) });
        } else return { error: 'The room layout is damaged: a floor outline is not a list of points.' };
      } else out[kind].push(e);
    }
  }
  if (out.walls.length === 0 && out.floors.length === 0) return { error: 'The room layout has no walls or floor.' };
  return { layout: out };
}

/** What the SmartSnagFix Scan app writes to the issue property (see the iPhone scan contract). */
export type PhoneScan = { glb: string; layout: string | null; pin: Vec3 | null; capturedAt: string; app?: string };
const ATTACHMENT_ID = /^\d{1,20}$/;
/** A phone's clock is close to the server's: a capture time far ahead would make every later scan look older. */
const FUTURE_SLACK_MS = 10 * 60_000;

/** The property's value, checked: a clean copy, or what is wrong in plain words. */
export function checkPhoneScan(v: unknown, now: string): { scan: PhoneScan } | { error: string } {
  const p = v as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || p.v !== 1) return { error: 'its details are in an unknown form' };
  const glb = String(p.glb ?? '');
  if (!ATTACHMENT_ID.test(glb)) return { error: 'its 3D file is missing' };
  const layout = p.layout === null || p.layout === undefined ? null : String(p.layout);
  if (layout !== null && !ATTACHMENT_ID.test(layout)) return { error: 'its room layout is missing' };
  let pin: Vec3 | null = null;
  if (p.pin !== null && p.pin !== undefined) {
    if (!Array.isArray(p.pin) || p.pin.length !== 3 || !p.pin.every((x) => finite(x, MAX_COORD))) return { error: 'its pin is not a point' };
    pin = [p.pin[0], p.pin[1], p.pin[2]];
  }
  const at = typeof p.capturedAt === 'string' ? Date.parse(p.capturedAt) : NaN;
  if (!Number.isFinite(at) || at > Date.parse(now) + FUTURE_SLACK_MS) return { error: 'its capture time is not a date' };
  const app = cleanText(p.app, 40);
  return { scan: { glb, layout, pin, capturedAt: new Date(at).toISOString(), ...(app ? { app } : {}) } };
}

/** One solid piece of a wall, in the wall's own frame: x along the wall from its left end, y up from its bottom. */
export type WallPiece = { x0: number; x1: number; y0: number; y1: number };
/** A door, window or opening on that wall, in the same frame. */
export type WallHole = { x0: number; x1: number; y0: number; y1: number };

/**
 * A wall of width w and height h with holes cut out, as solid rectangles (vertical strips split where a hole starts or
 * ends). The dollhouse draws each piece as a box, so doors and windows are real gaps, without a CSG library.
 */
export function wallPieces(w: number, h: number, holes: WallHole[]): WallPiece[] {
  const hs = holes
    .map((o) => ({ x0: Math.max(0, o.x0), x1: Math.min(w, o.x1), y0: Math.max(0, o.y0), y1: Math.min(h, o.y1) }))
    .filter((o) => o.x1 - o.x0 > 1e-3 && o.y1 - o.y0 > 1e-3);
  const xs = [...new Set([0, w, ...hs.flatMap((o) => [o.x0, o.x1])])].sort((a, b) => a - b);
  const out: WallPiece[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const [x0, x1] = [xs[i], xs[i + 1]];
    if (x1 - x0 < 1e-4) continue;
    const mid = (x0 + x1) / 2;
    const cuts = hs.filter((o) => o.x0 <= mid && mid <= o.x1).sort((a, b) => a.y0 - b.y0);
    let y = 0;
    for (const c of cuts) {
      if (c.y0 > y + 1e-4) out.push({ x0, x1, y0: y, y1: c.y0 });
      y = Math.max(y, c.y1);
    }
    if (h > y + 1e-4) out.push({ x0, x1, y0: y, y1: h });
  }
  return out;
}

/**
 * The floor to draw under a layout: tile in a wet room (a tub, toilet, sink or washer in it, or a bath, kitchen or
 * laundry by name), wood elsewhere. RoomPlan does not say what the floor is made of, so the room's fixtures decide.
 */
export function floorFinishOf(layout: Pick<RoomLayout, 'objects' | 'room'>): 'tile' | 'wood' {
  const wet = layout.objects.some((o) => ['bathtub', 'toilet', 'sink', 'washerDryer'].includes(o.category));
  return wet || /bath|kitchen|laundry|shower/i.test(layout.room ?? '') ? 'tile' : 'wood';
}
