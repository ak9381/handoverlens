// Room boxes on a unit type's plan image: checked on save, the smallest box wins a tap, and the sample boxes sit on
// the drawn rooms of Type A and Type B.
import { describe, expect, it } from 'vitest';
import { boxCenter, cleanRoomBoxes, roomAt } from '../src/core/property';
import { FLAT_TYPES } from '../src/core/layout';
import { demoPlanBoxes, demoPlanPoint } from '../src/seed/demoPlan';
import { PropertySetup } from '../src/service/propertySetup';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };

function setup() {
  const m = makeService();
  return { ...m, ps: new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence }) };
}

describe('room boxes', () => {
  it('cleanRoomBoxes keeps boxes inside the drawing and on a known room', () => {
    const rooms = ['Living', 'Bath'];
    const ok = [{ room: 'Living', x: 0.1, y: 0.1, w: 0.5, h: 0.4 }];
    expect(cleanRoomBoxes(ok, rooms)).toEqual(ok);
    expect(cleanRoomBoxes([{ room: 'Living', x: 0.7, y: 0.1, w: 0.5, h: 0.4 }], rooms)).toMatch(/inside the drawing/);
    expect(cleanRoomBoxes([{ room: 'Garage', x: 0, y: 0, w: 0.2, h: 0.2 }], rooms)).toMatch(/Garage is not a room of this type/);
    expect(cleanRoomBoxes([ok[0], ok[0]], rooms)).toMatch(/Living is placed twice/);
    expect(cleanRoomBoxes([{ room: 'Bath', x: 0, y: 0, w: 0.01, h: 0.2 }], rooms)).toMatch(/too small/);
    expect(cleanRoomBoxes([{ room: 'Bath', x: 'a', y: 0, w: 0.2, h: 0.2 }], rooms)).toMatch(/numbers/);
    expect(cleanRoomBoxes(undefined, rooms)).toEqual([]);
  });
  it('roomAt picks the smallest box that holds the point, and nothing outside every box', () => {
    const boxes = [{ room: 'Living', x: 0, y: 0, w: 1, h: 1 }, { room: 'Bath', x: 0.6, y: 0.6, w: 0.3, h: 0.3 }];
    expect(roomAt(boxes, 0.7, 0.7)).toBe('Bath');
    expect(roomAt(boxes, 0.2, 0.2)).toBe('Living');
    expect(roomAt([boxes[1]], 0.1, 0.1)).toBeUndefined();
    expect(roomAt(undefined, 0.5, 0.5)).toBeUndefined();
  });
  it('the sample boxes sit exactly on the drawn rooms of Type A and Type B', () => {
    for (const t of ['A', 'B'] as const) {
      const boxes = demoPlanBoxes(t);
      expect(boxes.map((b) => b.room)).toEqual(FLAT_TYPES[t].rooms.map((r) => r.room));
      for (const b of boxes) {
        const c = boxCenter(b);
        const p = demoPlanPoint(b.room, 0.5, 0.5, t)!;
        expect(c.x).toBeCloseTo(p.x, 9);
        expect(c.y).toBeCloseTo(p.y, 9);
        expect(cleanRoomBoxes(boxes, FLAT_TYPES[t].rooms.map((r) => r.room))).toEqual(boxes);
      }
    }
  });
  it("createProperty keeps each type's boxes and returns the saved layouts", async () => {
    const { ps, store } = setup();
    const rooms = FLAT_TYPES.A.rooms.map((r) => r.room);
    const r = await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms, layouts: [{ label: 'Type A', rooms, boxes: demoPlanBoxes('A') }] } });
    expect(r.ok && r.data.layouts.map((l) => l.id)).toEqual(['typea']);
    expect((await store.getSettings()).property?.layouts[0].boxes).toEqual(demoPlanBoxes('A'));
    const bad = await ps.createProperty(admin, { spec: { name: 'X', kind: 'home', rooms, layouts: [{ label: 'Type A', rooms, boxes: [{ room: 'Nope', x: 0, y: 0, w: 0.2, h: 0.2 }] }] } });
    expect(!bad.ok && bad.error.message).toMatch(/Nope is not a room of Type A/);
  });
});
