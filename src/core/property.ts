// A builder's own property: one home, several homes, or buildings with floors and units. Generated from a few
// numbers or a unit list (CSV), so nobody has to send us drawings. Pure TypeScript, no Forge imports.
import type { Unit } from './types';

export type PropertyKind = 'home' | 'homes' | 'building';
/** A room's box on the unit type's plan image, as fractions of the image (0 to 1, top-left origin). */
export type RoomBox = { room: string; x: number; y: number; w: number; h: number };
export type Layout = { id: string; label: string; rooms: string[]; boxes?: RoomBox[] };
export type PropertyBuilding = { id: string; name: string; floors: number; unitsPerFloor: number };
export type Property = { name: string; kind: PropertyKind; buildings: PropertyBuilding[]; layouts: Layout[]; demo?: boolean; /** Its own Confluence space (setupWorkspace makes it), never the demo's. */ spaceKey?: string };

export const MAX_UNITS = 2000;

export const LAYOUTS: Layout[] = [
  { id: 'studio', label: 'Studio', rooms: ['Living', 'Kitchen', 'Bath'] },
  { id: '1bed', label: '1 bedroom', rooms: ['Living', 'Kitchen', 'Bedroom', 'Bath', 'Balcony'] },
  { id: '2bed', label: '2 bedrooms', rooms: ['Living', 'Kitchen', 'Bedroom 1', 'Bedroom 2', 'Bath 1', 'Bath 2', 'Balcony'] },
  { id: '3bed', label: '3 bedrooms', rooms: ['Living', 'Kitchen', 'Bedroom 1', 'Bedroom 2', 'Bedroom 3', 'Bath 1', 'Bath 2', 'Balcony'] },
  { id: 'house', label: 'House', rooms: ['Living', 'Kitchen', 'Dining', 'Bedroom 1', 'Bedroom 2', 'Bedroom 3', 'Bath 1', 'Bath 2', 'Garage', 'Exterior'] },
];

export type PropertySpec = {
  name: string;
  kind: PropertyKind;
  /** Rooms for every unit (a preset's rooms, edited by the user). Ignored when layouts are given. */
  rooms: string[];
  layoutLabel?: string;
  /** Several unit types, each with its own rooms (for example from a drawing Rovo read and a person confirmed). */
  layouts?: { label: string; rooms: string[]; boxes?: RoomBox[] }[];
  /** Which layout (index) each unit position takes: unit 1, 2, 3 on a floor, or home 1, 2, 3. Repeats when shorter. */
  typeOrder?: number[];
  /** homes: how many, and the name prefix ("Lot " gives Lot 1, Lot 2, ...). */
  count?: number;
  prefix?: string;
  /** building: how many buildings, floors each, units per floor. */
  buildings?: number;
  floors?: number;
  unitsPerFloor?: number;
};

type Built = { ok: true; property: Property; units: Unit[] } | { ok: false; error: string };

const clean = (s: unknown, max = 60) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const int = (n: unknown, lo: number, hi: number) => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;
};
const pad2 = (n: number) => String(n).padStart(2, '0');
const letter = (i: number) => String.fromCharCode(65 + i);

function cleanRooms(rooms: unknown): string[] {
  const list = Array.isArray(rooms) ? rooms.map((r) => clean(r, 40)).filter(Boolean) : [];
  return [...new Set(list)].slice(0, 30);
}

/** Units from a few numbers. Unit numbers follow the usual US pattern: floor 3, unit 4 is "304". */
export function buildProperty(spec: PropertySpec): Built {
  const name = clean(spec?.name);
  if (!name) return { ok: false, error: 'Give the property a name.' };
  const layouts = specLayouts(spec);
  if (typeof layouts === 'string') return { ok: false, error: layouts };
  const order = (spec.typeOrder ?? []).map((i) => int(i, 0, layouts.length - 1) ?? 0);
  // Unit position n (1-based) takes the layout the person picked for it; positions past the list repeat it.
  const at = (n: number) => layouts[order.length ? order[(n - 1) % order.length] : 0];
  const units: Unit[] = [];
  const buildings: PropertyBuilding[] = [];
  if (spec.kind === 'home') {
    buildings.push({ id: 'H', name, floors: 1, unitsPerFloor: 1 });
    units.push({ unitId: 'H-01-1', tower: 'H', floor: 1, flat: name, typeId: at(1).id, rooms: at(1).rooms });
  } else if (spec.kind === 'homes') {
    const count = int(spec.count, 1, MAX_UNITS);
    if (!count) return { ok: false, error: `Number of homes must be 1 to ${MAX_UNITS}.` };
    const prefix = clean(spec.prefix, 20) || 'Home ';
    buildings.push({ id: 'L', name, floors: 1, unitsPerFloor: count });
    for (let i = 1; i <= count; i++) units.push({ unitId: `L-01-${i}`, tower: 'L', floor: 1, flat: `${prefix}${i}`.trim(), typeId: at(i).id, rooms: at(i).rooms });
  } else if (spec.kind === 'building') {
    const nb = int(spec.buildings ?? 1, 1, 26);
    const floors = int(spec.floors, 1, 200);
    const per = int(spec.unitsPerFloor, 1, 99);
    if (!nb || !floors || !per) return { ok: false, error: 'Buildings 1 to 26, floors 1 to 200, units per floor 1 to 99.' };
    if (nb * floors * per > MAX_UNITS) return { ok: false, error: `That's ${nb * floors * per} units. Up to ${MAX_UNITS} per setup; upload a unit list for more detail.` };
    for (let b = 0; b < nb; b++) {
      const id = letter(b);
      buildings.push({ id, name: nb === 1 ? name : `Building ${id}`, floors, unitsPerFloor: per });
      for (let f = 1; f <= floors; f++) {
        for (let u = 1; u <= per; u++) {
          const flat = `${f}${pad2(u)}`;
          units.push({ unitId: `${id}-${pad2(f)}-${flat}`, tower: id, floor: f, flat, typeId: at(u).id, rooms: at(u).rooms });
        }
      }
    }
  } else return { ok: false, error: 'Pick what you are checking.' };
  const used = new Set(units.map((u) => u.typeId));
  return { ok: true, property: { name, kind: spec.kind, buildings, layouts: layouts.filter((l) => used.has(l.id)) }, units };
}

/** The spec's unit types with ids, or the reason they can't be used. One type ("default") when only rooms are given. */
function specLayouts(spec: PropertySpec): Layout[] | string {
  if (!spec.layouts?.length) {
    const rooms = cleanRooms(spec.rooms);
    return rooms.length ? [{ id: 'default', label: clean(spec.layoutLabel, 40) || 'Standard', rooms }] : 'Add at least one room.';
  }
  if (spec.layouts.length > MAX_TYPES) return `Up to ${MAX_TYPES} unit types.`;
  const out: Layout[] = [];
  for (const l of spec.layouts) {
    const label = clean(l?.label, 40);
    if (!label) return 'Give each unit type a name.';
    const rooms = cleanRooms(l.rooms);
    if (!rooms.length) return `Add at least one room to ${label}.`;
    const base = slug(label).toLowerCase().replace(/^common$/, 'common1'); // "common" is the common areas
    const boxes = cleanRoomBoxes(l.boxes, rooms);
    if (typeof boxes === 'string') return boxes.replace('of this type', `of ${label}`);
    let id = base;
    for (let n = 2; out.some((x) => x.id === id); n++) id = `${base}${n}`;
    out.push({ id, label, rooms, ...(boxes.length ? { boxes } : {}) });
  }
  return out;
}

/** Room boxes a person placed on a plan image, or the reason they can't be saved. One box per known room. */
export function cleanRoomBoxes(boxes: unknown, rooms: string[]): RoomBox[] | string {
  if (boxes === undefined || boxes === null) return [];
  if (!Array.isArray(boxes)) return 'Room boxes must be a list.';
  if (boxes.length > 30) return 'Up to 30 room boxes.';
  const out: RoomBox[] = [];
  for (const b of boxes as Record<string, unknown>[]) {
    const room = plain(b?.room);
    if (!rooms.includes(room)) return `${room} is not a room of this type.`;
    if (out.some((o) => o.room === room)) return `${room} is placed twice.`;
    const { x, y, w, h } = b;
    if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) return 'Room boxes must be numbers.';
    const [nx, ny, nw, nh] = [x, y, w, h] as number[];
    if (nw < 0.02 || nh < 0.02) return `${room} is too small to tap.`;
    // A hair over 1 so a box dragged to the very edge survives float rounding.
    if (nx < 0 || ny < 0 || nx + nw > 1.0001 || ny + nh > 1.0001) return `Keep ${room} inside the drawing.`;
    out.push({ room, x: nx, y: ny, w: nw, h: nh });
  }
  return out;
}

/** The room under a point on the plan image: the smallest box holding it, so a bath inside a living box wins. */
export function roomAt(boxes: RoomBox[] | undefined, x: number, y: number): string | undefined {
  let best: RoomBox | undefined;
  for (const b of boxes ?? []) {
    if (x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h) continue;
    if (!best || b.w * b.h < best.w * best.h) best = b;
  }
  return best?.room;
}

export const boxCenter = (b: RoomBox): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

// ---------- a drawing Rovo read: unit types and rooms, a draft until a person confirms it ----------
export const MAX_TYPES = 12;
export const MAX_TYPE_ROOMS = 20;
export type DraftType = { name: string; rooms: string[] };
type DraftResult = { ok: true; types: DraftType[] } | { ok: false; error: string };

// Plain words only: no markup, links or code, since the names end up on screen and in Jira.
const NOT_PLAIN = /[<>{}[\]`|\\]|https?:|www\./i;
const plain = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim();

/**
 * Unit types from the Rovo action's text, which comes from a model and may be wrong. Accepts JSON
 * ([{"name":"Type A","rooms":["Living","Kitchen"]}]) or lines ("Type A: Living, Kitchen; Type B: Living, Bath").
 * Refuses rather than trims, so the agent can correct the call and the person sees exactly what it read.
 */
export function parseLayoutTypes(input: unknown): DraftResult {
  const raw = typeof input === 'string' ? input.trim() : input;
  let items: { name?: unknown; rooms?: unknown }[] = [];
  if (Array.isArray(raw)) items = raw;
  else if (typeof raw === 'string' && raw.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return { ok: false, error: 'types must be a list of unit types.' };
      items = parsed;
    } catch {
      return { ok: false, error: 'types is not valid JSON. Or use lines like "Type A: Living, Kitchen, Bath".' };
    }
  } else if (typeof raw === 'string') {
    items = raw.split(/\r?\n|;/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const i = l.indexOf(':');
      return i < 0 ? { name: l, rooms: [] } : { name: l.slice(0, i), rooms: l.slice(i + 1).split(',') };
    });
  }
  if (!items.length) return { ok: false, error: 'Give at least one unit type with its rooms.' };
  if (items.length > MAX_TYPES) return { ok: false, error: `Up to ${MAX_TYPES} unit types.` };
  const types: DraftType[] = [];
  for (const it of items) {
    const name = plain(it?.name);
    if (!name) return { ok: false, error: 'Every unit type needs a name.' };
    if (name.length > 40 || NOT_PLAIN.test(name)) return { ok: false, error: `Unit type name "${name.slice(0, 40)}" must be plain words, 40 characters or fewer.` };
    if (types.some((t) => t.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `${name} is listed twice.` };
    const rooms: string[] = [];
    for (const r of Array.isArray(it?.rooms) ? it.rooms : []) {
      const room = plain(r);
      if (!room) continue;
      if (room.length > 40 || NOT_PLAIN.test(room)) return { ok: false, error: `Room "${room.slice(0, 40)}" in ${name} must be plain words, 40 characters or fewer.` };
      if (!rooms.some((x) => x.toLowerCase() === room.toLowerCase())) rooms.push(room);
    }
    if (!rooms.length) return { ok: false, error: `${name} needs at least one room.` };
    if (rooms.length > MAX_TYPE_ROOMS) return { ok: false, error: `${name} has ${rooms.length} rooms; up to ${MAX_TYPE_ROOMS}.` };
    types.push({ name, rooms });
  }
  return { ok: true, types };
}

/** Notes the agent adds about the drawing (what it couldn't read, unit mix). Plain text, short. */
export function cleanNotes(s: unknown): string {
  return plain(s).replace(/[<>]/g, '').slice(0, 400);
}

/**
 * Units from a unit list. Header row: building,floor,unit,layout,rooms,owner_email,handover_date (rooms separated by ";").
 * layout and rooms are optional; a row without rooms gets the rooms of its layout preset, or of the first row.
 */
export function parseUnitCsv(name: string, csv: string): Built {
  const pname = clean(name);
  if (!pname) return { ok: false, error: 'Give the property a name.' };
  const lines = String(csv ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { ok: false, error: 'The list needs a header row and at least one unit.' };
  const head = splitCsv(lines[0]).map((h) => h.toLowerCase());
  const col = (n: string) => head.indexOf(n);
  if (col('unit') < 0) return { ok: false, error: 'The header needs a "unit" column.' };
  if (lines.length - 1 > MAX_UNITS) return { ok: false, error: `Up to ${MAX_UNITS} units per list.` };
  const units: Unit[] = [];
  const layouts = new Map<string, Layout>();
  const bNames = new Map<string, string>();
  const seen = new Set<string>();
  const problems: string[] = [];
  lines.slice(1).forEach((line, i) => {
    const cells = splitCsv(line);
    const get = (n: string) => (col(n) >= 0 ? clean(cells[col(n)]) : '');
    const flat = get('unit');
    const bname = get('building') || pname;
    const floor = get('floor') === '' ? 1 : int(get('floor'), -5, 200);
    if (!flat || floor === undefined) return void problems.push(`Row ${i + 2}: needs a unit and a floor number.`);
    if (!bNames.has(bname)) bNames.set(bname, bNames.size < 26 ? letter(bNames.size) : '');
    const bid = bNames.get(bname)!;
    if (!bid) return void problems.push(`Row ${i + 2}: more than 26 buildings.`);
    const layoutName = get('layout') || 'Standard';
    const preset = LAYOUTS.find((l) => l.label.toLowerCase() === layoutName.toLowerCase() || l.id === layoutName.toLowerCase());
    const rooms = cleanRooms(get('rooms').split(';'));
    const lid = slug(layoutName);
    if (!layouts.has(lid)) layouts.set(lid, { id: lid, label: layoutName, rooms: rooms.length ? rooms : preset?.rooms ?? LAYOUTS[2].rooms });
    const unitId = `${bid}-${pad2(Math.max(floor, 0))}-${slug(flat)}`;
    if (seen.has(unitId)) return void problems.push(`Row ${i + 2}: unit ${flat} appears twice.`);
    seen.add(unitId);
    const email = get('owner_email').toLowerCase();
    const hd = get('handover_date');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return void problems.push(`Row ${i + 2}: owner_email is not an email.`);
    if (hd && !isDate(hd)) return void problems.push(`Row ${i + 2}: handover_date must be YYYY-MM-DD.`);
    units.push({ unitId, tower: bid, floor, flat, typeId: lid, rooms: rooms.length ? rooms : layouts.get(lid)!.rooms, ...(email ? { ownerEmail: email } : {}), ...(hd ? { handoverDate: `${hd}T00:00:00.000Z` } : {}) });
  });
  if (problems.length) return { ok: false, error: problems.slice(0, 5).join(' ') };
  const buildings = [...bNames].map(([n, id]) => {
    const mine = units.filter((u) => u.tower === id);
    const floors = Math.max(...mine.map((u) => u.floor), 1);
    const perFloor = Math.max(...[...new Set(mine.map((u) => u.floor))].map((f) => mine.filter((u) => u.floor === f).length));
    return { id, name: n, floors, unitsPerFloor: perFloor };
  });
  return { ok: true, property: { name: pname, kind: units.length === 1 ? 'home' : 'building', buildings, layouts: [...layouts.values()] }, units };
}

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Every common area a large building has (the demo tower's list). A smaller building gets the ones it has. */
export const COMMON_ROOMS = ['Lobby', 'Corridors', 'Stairs', 'Elevators', 'Roof', 'Exterior', 'Parking'];

/**
 * The common areas a building has, from its size: every building has an entrance (a lobby from 8 homes up), a roof and
 * an exterior; corridors from 3 homes a floor, stairs from 2 floors, elevators from 4 floors, parking from 10 homes.
 * A one-floor building with two homes has 3, not the tower's 7.
 */
export function commonRoomsFor(b: Pick<PropertyBuilding, 'floors' | 'unitsPerFloor'>): string[] {
  const floors = Math.max(1, b.floors || 1);
  const per = Math.max(1, b.unitsPerFloor || 1);
  const homes = floors * per;
  return [
    homes >= 8 ? 'Lobby' : 'Entrance',
    ...(per >= 3 ? ['Corridors'] : []),
    ...(floors >= 2 ? ['Stairs'] : []),
    ...(floors >= 4 ? ['Elevators'] : []),
    'Roof',
    'Exterior',
    ...(homes >= 10 ? ['Parking'] : []),
  ];
}

/** One "Common areas" location per building, where leaks often start. Floor 0 so it sorts first. */
export function commonAreas(p: Property): Unit[] {
  if (p.kind !== 'building') return [];
  return p.buildings.map((b) => ({ unitId: `${b.id}-00-common`, tower: b.id, floor: 0, flat: p.buildings.length > 1 ? `${b.name} common areas` : 'Common areas', typeId: 'common', rooms: commonRoomsFor(b) }));
}

function slug(s: string) {
  return s.replace(/[^a-zA-Z0-9]+/g, '').slice(0, 12) || 'x';
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') out.push(cur), (cur = '');
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/** A short label for a unit in lists and pins: "Unit 304", "Lot 7", or the home's name. */
export function unitLabel(u: Pick<Unit, 'flat' | 'tower'>, p?: Pick<Property, 'kind' | 'buildings'>): string {
  if (!p || p.kind === 'home' || p.kind === 'homes') return u.flat;
  const b = p.buildings.length > 1 ? p.buildings.find((x) => x.id === u.tower)?.name : undefined;
  return b ? `${b} · Unit ${u.flat}` : `Unit ${u.flat}`;
}

/**
 * What a person reads for a unit: "Unit 1204", "Building B · Unit 304" when a property has several buildings, a common
 * area's or a home's own name. The stored id (A-12-1204) stays the key and is never the label. With no unit record, the
 * demo's id form still reads "Unit 1204".
 */
export function unitWords(u: Pick<Unit, 'flat' | 'tower' | 'typeId'> | undefined, unitId: string, p?: Pick<Property, 'kind' | 'buildings'>): string {
  if (!u) {
    const m = /^[A-Z]+\d*-\d{2}-([A-Za-z0-9]+)$/.exec(unitId);
    return m && m[1] !== 'common' ? `Unit ${m[1]}` : unitId;
  }
  if (u.typeId === 'common') return u.flat;
  return p ? unitLabel(u, p) : `Unit ${u.flat}`;
}
