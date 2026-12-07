// A builder's own property: one home, several homes, or buildings with floors and units. Generated from a few
// numbers or a unit list (CSV), so nobody has to send us drawings. Pure TypeScript, no Forge imports.
import type { Unit } from './types';

export type PropertyKind = 'home' | 'homes' | 'building';
export type Layout = { id: string; label: string; rooms: string[] };
export type PropertyBuilding = { id: string; name: string; floors: number; unitsPerFloor: number };
export type Property = { name: string; kind: PropertyKind; buildings: PropertyBuilding[]; layouts: Layout[]; demo?: boolean };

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
  /** Rooms for every unit (a preset's rooms, edited by the user). */
  rooms: string[];
  layoutLabel?: string;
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
  const rooms = cleanRooms(spec.rooms);
  if (!rooms.length) return { ok: false, error: 'Add at least one room.' };
  const layout: Layout = { id: 'default', label: clean(spec.layoutLabel, 40) || 'Standard', rooms };
  const units: Unit[] = [];
  const buildings: PropertyBuilding[] = [];
  if (spec.kind === 'home') {
    buildings.push({ id: 'H', name, floors: 1, unitsPerFloor: 1 });
    units.push({ unitId: 'H-01-1', tower: 'H', floor: 1, flat: name, typeId: layout.id, rooms });
  } else if (spec.kind === 'homes') {
    const count = int(spec.count, 1, MAX_UNITS);
    if (!count) return { ok: false, error: `Number of homes must be 1 to ${MAX_UNITS}.` };
    const prefix = clean(spec.prefix, 20) || 'Home ';
    buildings.push({ id: 'L', name, floors: 1, unitsPerFloor: count });
    for (let i = 1; i <= count; i++) units.push({ unitId: `L-01-${i}`, tower: 'L', floor: 1, flat: `${prefix}${i}`.trim(), typeId: layout.id, rooms });
  } else if (spec.kind === 'building') {
    const nb = int(spec.buildings ?? 1, 1, 26);
    const floors = int(spec.floors, 1, 200);
    const per = int(spec.unitsPerFloor, 1, 99);
    if (!nb || !floors || !per) return { ok: false, error: 'Buildings 1–26, floors 1–200, units per floor 1–99.' };
    if (nb * floors * per > MAX_UNITS) return { ok: false, error: `That's ${nb * floors * per} units. Up to ${MAX_UNITS} per setup; upload a unit list for more detail.` };
    for (let b = 0; b < nb; b++) {
      const id = letter(b);
      buildings.push({ id, name: nb === 1 ? name : `Building ${id}`, floors, unitsPerFloor: per });
      for (let f = 1; f <= floors; f++) {
        for (let u = 1; u <= per; u++) {
          const flat = `${f}${pad2(u)}`;
          units.push({ unitId: `${id}-${pad2(f)}-${flat}`, tower: id, floor: f, flat, typeId: layout.id, rooms });
        }
      }
    }
  } else return { ok: false, error: 'Pick what you are checking.' };
  return { ok: true, property: { name, kind: spec.kind, buildings, layouts: [layout] }, units };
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

export const COMMON_ROOMS = ['Lobby', 'Corridors', 'Stairs', 'Elevators', 'Roof', 'Exterior', 'Parking'];

/** One "Common areas" location per building, where leaks often start. Floor 0 so it sorts first. */
export function commonAreas(p: Property): Unit[] {
  if (p.kind !== 'building') return [];
  return p.buildings.map((b) => ({ unitId: `${b.id}-00-common`, tower: b.id, floor: 0, flat: p.buildings.length > 1 ? `${b.name} common areas` : 'Common areas', typeId: 'common', rooms: COMMON_ROOMS }));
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
