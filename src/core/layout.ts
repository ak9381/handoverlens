// Fictional DemoDev "Skyline" Tower A: block model shared by the seed and the 3D building view.
// Units are metres. Plan origin is the flat's top-left corner (x right, y down) looking from above.

export type RoomRect = { room: string; x: number; y: number; w: number; h: number };
export type FlatType = { typeId: string; label: string; bhk: string; w: number; d: number; carpetSqm: number; rooms: RoomRect[] };

export const FLAT_TYPES: Record<string, FlatType> = {
  B: {
    typeId: 'B',
    label: 'Type B',
    bhk: '2 bed, 2 bath',
    w: 12,
    d: 10,
    carpetSqm: 104,
    // Sized like a US condo: a 5 x 10 ft hall bath, a 9 x 10 ft master bath, living and dining as one great room.
    rooms: [
      { room: 'Balcony', x: 0, y: 0, w: 7, h: 1.5 },
      { room: 'Kitchen', x: 7, y: 0, w: 5, h: 3.5 },
      { room: 'Living', x: 0, y: 1.5, w: 7, h: 5.5 },
      { room: 'Dining', x: 7, y: 3.5, w: 5, h: 3.5 },
      { room: 'Master bedroom', x: 0, y: 7, w: 4.5, h: 3 },
      { room: 'Master bath', x: 4.5, y: 7, w: 2.75, h: 3 },
      { room: 'Hall bath', x: 7.25, y: 7, w: 1.52, h: 3 },
      { room: 'Bedroom 2', x: 8.77, y: 7, w: 3.23, h: 3 },
    ],
  },
  A: {
    typeId: 'A',
    label: 'Type A',
    bhk: '2 bed, 1 bath',
    w: 10,
    d: 10,
    carpetSqm: 86,
    rooms: [
      { room: 'Balcony', x: 0, y: 0, w: 6, h: 1.5 },
      { room: 'Kitchen', x: 6, y: 0, w: 4, h: 3.5 },
      { room: 'Living', x: 0, y: 1.5, w: 6, h: 4.5 },
      // One full bath, about 13 x 8 ft.
      { room: 'Bath', x: 6, y: 3.5, w: 4, h: 2.5 },
      { room: 'Bedroom 1', x: 0, y: 6, w: 5, h: 4 },
      { room: 'Bedroom 2', x: 5, y: 6, w: 5, h: 4 },
    ],
  },
};

export const TOWER = {
  id: 'A',
  name: 'Tower A',
  project: 'DemoDev Skyline',
  floors: 20,
  floorHeight: 3.2,
  podiumHeight: 4.5,
  corridor: 2.4,
};

/** Flat slot on a floor plate: position of the flat's top-left corner and rotation (0 or 180 degrees). */
export type FlatSlot = { suffix: string; typeId: string; x: number; z: number; rot: 0 | 180 };

// Plate is 22 m x 22.4 m: front row (01 B, 02 A), corridor, back row (03 A, 04 B) rotated so balconies face out.
export const FLAT_SLOTS: FlatSlot[] = [
  { suffix: '01', typeId: 'B', x: 0, z: 0, rot: 0 },
  { suffix: '02', typeId: 'A', x: 12, z: 0, rot: 0 },
  { suffix: '03', typeId: 'A', x: 0, z: 10 + TOWER.corridor, rot: 180 },
  { suffix: '04', typeId: 'B', x: 10, z: 10 + TOWER.corridor, rot: 180 },
];
export const PLATE = { w: 22, d: 20 + TOWER.corridor };

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const unitIdFor = (floor: number, suffix: string) => `${TOWER.id}-${pad2(floor)}-${pad2(floor)}${suffix}`;
export const flatNoFor = (floor: number, suffix: string) => `${pad2(floor)}${suffix}`;

export function parseUnitId(unitId: string): { tower: string; floor: number; flat: string; suffix: string } | null {
  const m = /^([A-Z])-(\d{2})-(\d{2})(\d{2})$/.exec(unitId);
  if (!m) return null;
  return { tower: m[1], floor: Number(m[2]), flat: `${m[3]}${m[4]}`, suffix: m[4] };
}

export function allUnits() {
  const out: { unitId: string; tower: string; floor: number; flat: string; typeId: string; rooms: string[] }[] = [];
  for (let f = 1; f <= TOWER.floors; f++) {
    for (const s of FLAT_SLOTS) {
      out.push({ unitId: unitIdFor(f, s.suffix), tower: TOWER.id, floor: f, flat: flatNoFor(f, s.suffix), typeId: s.typeId, rooms: FLAT_TYPES[s.typeId].rooms.map((r) => r.room) });
    }
  }
  return out;
}

export function roomsFor(unitId: string): string[] {
  const p = parseUnitId(unitId);
  const slot = p && FLAT_SLOTS.find((s) => s.suffix === p.suffix);
  return slot ? FLAT_TYPES[slot.typeId].rooms.map((r) => r.room) : [];
}

export function typeFor(unitId: string): FlatType | undefined {
  const p = parseUnitId(unitId);
  const slot = p && FLAT_SLOTS.find((s) => s.suffix === p.suffix);
  return slot ? FLAT_TYPES[slot.typeId] : undefined;
}

/** Simple stable hash (not cryptographic) for seeded photo fingerprints. */
export function fakeSha(input: string): string {
  let out = '';
  let h = 2166136261;
  for (let round = 0; round < 8; round++) {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) + round;
      h = Math.imul(h, 16777619) >>> 0;
    }
    out += h.toString(16).padStart(8, '0');
  }
  return out;
}
