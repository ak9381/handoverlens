// Room in 3D, iPhone route: the RoomPlan layout check, the issue property check and the wall cut-outs for the dollhouse.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPhoneScan, floorFinishOf, LAYOUT_FORMAT, MAX_LAYOUT_BYTES, MAX_LAYOUT_ELEMENTS, parseLayout, wallPieces } from '../src/core/roomLayout';

const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.2, -0.9, 1];
const wall = { transform: ID, dimensions: [2.4, 2.4, 0] };
const good = () => ({
  format: LAYOUT_FORMAT,
  units: 'm',
  room: 'Common bath',
  capturedAt: '2026-12-10T09:30:00Z',
  walls: [wall],
  doors: [{ transform: ID, dimensions: [0.8, 2.05, 0] }],
  windows: [],
  openings: [],
  floors: [{ transform: ID, dimensions: [2.4, 1.8, 0], polygon: [[-1.2, -0.9], [1.2, -0.9], [1.2, 0.9], [-1.2, 0.9]] }],
  objects: [{ category: 'bathtub', transform: ID, dimensions: [1.6, 0.55, 0.72] }],
});
const err = (v: unknown) => {
  const r = parseLayout(typeof v === 'string' ? v : JSON.stringify(v));
  return 'error' in r ? r.error : null;
};

describe('room layout file', () => {
  it('reads a good file and keeps only the fields SmartSnagFix knows', () => {
    const r = parseLayout(JSON.stringify({ ...good(), extra: '<script>', room: 'Common bath <b>' }));
    expect('layout' in r).toBe(true);
    if (!('layout' in r)) return;
    expect(r.layout).not.toHaveProperty('extra');
    expect(r.layout.room).toBe('Common bath b');
    expect(r.layout.walls).toHaveLength(1);
    expect(r.layout.objects[0].category).toBe('bathtub');
    expect(r.layout.floors[0].polygon).toHaveLength(4);
  });

  it('the shipped sample layout is a valid file', () => {
    const text = readFileSync('static/building/public/seed/sample-room.layout.json', 'utf8');
    const r = parseLayout(text);
    expect('layout' in r && r.layout.objects.map((o) => o.category).sort()).toEqual(['bathtub', 'sink', 'toilet']);
    expect('layout' in r && [r.layout.walls.length, r.layout.doors.length, r.layout.windows.length]).toEqual([4, 1, 1]);
  });

  it('refuses an unknown format, not metres, or no room at all', () => {
    expect(err({ ...good(), format: 'holdpoint-room/2' })).toMatch(/unknown format/);
    expect(err({ ...good(), format: undefined })).toMatch(/unknown format/);
    expect(err({ ...good(), units: 'ft' })).toMatch(/metres/);
    expect(err({ ...good(), walls: [], floors: [] })).toMatch(/no walls or floor/);
    expect(err('not json')).toMatch(/not JSON/);
    expect(err('[1,2]')).toMatch(/not JSON/);
  });

  it(`refuses more than ${MAX_LAYOUT_ELEMENTS} parts and a file over ${MAX_LAYOUT_BYTES / 1000} KB`, () => {
    const objects = Array.from({ length: MAX_LAYOUT_ELEMENTS }, () => ({ category: 'storage', transform: ID, dimensions: [1, 1, 1] }));
    expect(err({ ...good(), objects })).toMatch(/more than 400 parts/);
    expect(err({ ...good(), objects: objects.slice(0, MAX_LAYOUT_ELEMENTS - 3) })).toBeNull();
    expect(err({ ...good(), room: 'x'.repeat(MAX_LAYOUT_BYTES) })).toMatch(/too large/);
  });

  it('refuses bad numbers: not finite, wrong counts, negative or huge sizes, a bad floor outline', () => {
    const json = JSON.stringify(good()).replace('"dimensions":[2.4,2.4,0]', '"dimensions":[2.4,1e999,0]');
    expect(err(json)).toMatch(/size is not 3 numbers/);
    expect(err({ ...good(), walls: [{ transform: ID.slice(0, 15), dimensions: [1, 1, 0] }] })).toMatch(/transform is not 16 numbers/);
    expect(err({ ...good(), walls: [{ transform: [...ID.slice(0, 15), '1'], dimensions: [1, 1, 0] }] })).toMatch(/transform/);
    expect(err({ ...good(), walls: [{ transform: ID, dimensions: [1, -1, 0] }] })).toMatch(/size/);
    expect(err({ ...good(), walls: [{ transform: ID, dimensions: [1, 1] }] })).toMatch(/size/);
    expect(err({ ...good(), walls: [{ transform: ID, dimensions: [1000, 1, 0] }] })).toMatch(/size/);
    expect(err({ ...good(), walls: 'x' })).toMatch(/not a list/);
    expect(err({ ...good(), floors: [{ transform: ID, dimensions: [1, 1, 0], polygon: [[0, 'a']] }] })).toMatch(/floor outline/);
  });

  it('refuses an object of an unknown kind', () => {
    expect(err({ ...good(), objects: [{ category: 'spaceship', transform: ID, dimensions: [1, 1, 1] }] })).toMatch(/unknown kind/);
    expect(err({ ...good(), objects: [{ category: 'washerDryer', transform: ID, dimensions: [0.6, 0.9, 0.6] }] })).toBeNull();
  });
});

describe('iPhone scan property', () => {
  const now = '2026-12-10T10:00:00.000Z';
  const ok = { v: 1, glb: '10001', layout: '10002', pin: [0.4, 1, -0.9], capturedAt: '2026-12-10T09:30:00Z', app: 'SmartSnagFix Scan 1.0' };
  it('takes the contract as written', () => {
    expect(checkPhoneScan(ok, now)).toEqual({ scan: { glb: '10001', layout: '10002', pin: [0.4, 1, -0.9], capturedAt: '2026-12-10T09:30:00.000Z', app: 'SmartSnagFix Scan 1.0' } });
    expect(checkPhoneScan({ ...ok, layout: null, pin: null }, now)).toMatchObject({ scan: { layout: null, pin: null } });
  });
  it('refuses anything else', () => {
    expect(checkPhoneScan({ ...ok, v: 2 }, now)).toHaveProperty('error');
    expect(checkPhoneScan({ ...ok, glb: '../etc' }, now)).toHaveProperty('error');
    expect(checkPhoneScan({ ...ok, layout: 'abc' }, now)).toHaveProperty('error');
    expect(checkPhoneScan({ ...ok, pin: [1, 2] }, now)).toHaveProperty('error');
    expect(checkPhoneScan({ ...ok, pin: [1, 2, 'x'] }, now)).toHaveProperty('error');
    expect(checkPhoneScan({ ...ok, capturedAt: 'yesterday' }, now)).toHaveProperty('error');
    // A date far ahead would beat every later room on this item.
    expect(checkPhoneScan({ ...ok, capturedAt: '2027-01-01T00:00:00Z' }, now)).toHaveProperty('error');
    expect(checkPhoneScan(null, now)).toHaveProperty('error');
  });
});

describe('dollhouse wall pieces', () => {
  const area = (ps: { x0: number; x1: number; y0: number; y1: number }[]) => ps.reduce((n, p) => n + (p.x1 - p.x0) * (p.y1 - p.y0), 0);
  it('a wall with no holes is one piece', () => {
    expect(wallPieces(2.4, 2.4, [])).toEqual([{ x0: 0, x1: 2.4, y0: 0, y1: 2.4 }]);
  });
  it('a door and a window become real gaps, and the pieces cover the rest of the wall exactly', () => {
    const holes = [{ x0: 0.3, x1: 1.1, y0: 0, y1: 2.05 }, { x0: 1.4, x1: 2.2, y0: 1.25, y1: 1.95 }];
    const ps = wallPieces(2.4, 2.4, holes);
    expect(area(ps)).toBeCloseTo(2.4 * 2.4 - 0.8 * 2.05 - 0.8 * 0.7, 6);
    // Nothing solid inside the door or the window.
    for (const h of holes) for (const p of ps) expect(p.x1 <= h.x0 + 1e-9 || p.x0 >= h.x1 - 1e-9 || p.y1 <= h.y0 + 1e-9 || p.y0 >= h.y1 - 1e-9).toBe(true);
  });
  it('clips holes that run past the wall', () => {
    expect(area(wallPieces(2, 2, [{ x0: -1, x1: 0.5, y0: -1, y1: 3 }]))).toBeCloseTo(3, 6);
  });
});

describe('the sample room is a real hall bath', () => {
  it('5 ft by about 10 ft, an 8 ft ceiling, a tile floor, with a tub, a toilet and a sink', () => {
    const sample = parseLayout(readFileSync('static/building/public/seed/sample-room.layout.json'));
    if (!('layout' in sample)) throw new Error('the sample layout does not parse');
    const l = sample.layout;
    expect(l.room).toBe('Sample hall bath');
    const [w, d] = l.floors[0].dimensions;
    expect(Math.round(w / 0.3048)).toBe(10);
    expect(Math.round(d / 0.3048)).toBe(5);
    expect(Math.round(l.walls[0].dimensions[1] / 0.3048)).toBe(8);
    expect(l.objects.map((o) => o.category).sort()).toEqual(['bathtub', 'sink', 'toilet']);
    expect(floorFinishOf(l)).toBe('tile');
  });
  it('a room with no wet fixtures, named like a bedroom, gets a wood floor', () => {
    expect(floorFinishOf({ room: 'Bedroom 2', objects: [] })).toBe('wood');
    expect(floorFinishOf({ room: 'Hall bath', objects: [] })).toBe('tile');
  });
});
