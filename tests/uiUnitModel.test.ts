// The unit model's geometry from the plan: walls with door gaps and window sills, and where the photo stands.
import { describe, expect, it } from 'vitest';
import { FLAT_TYPES } from '../src/core/layout';
import * as THREE from '../static/building/node_modules/three';
import { boardFor, buildWalls, clearView, furnish, itemView, unitView, unitWalls } from '../static/building/src/unitGeometry';

describe('unit model from the plan', () => {
  const A = FLAT_TYPES.A;
  const walls = unitWalls(A);
  const on = (o: 'h' | 'v', at: number) => walls.filter((s) => s.o === o && Math.abs(s.at - at) < 1e-6);

  it('every door on the plan is a gap in its wall', () => {
    for (const d of A.doors ?? []) {
      const a = d.o === 'h' ? d.x : d.y;
      const b = a + (d.w ?? 0.9);
      const line = on(d.o, d.o === 'h' ? d.y : d.x).filter((s) => s.kind !== 'sill');
      expect(line.some((s) => s.a < b - 0.01 && s.b > a + 0.01)).toBe(false);
    }
  });

  it('a shared wall is drawn once, and windows sit on a sill', () => {
    // The wall between the bedrooms (x = 5, y 6 to 10) is one segment, not two.
    expect(on('v', 5).filter((s) => s.a >= 6 - 1e-6)).toHaveLength(1);
    expect(walls.filter((s) => s.kind === 'sill')).toHaveLength((A.windows ?? []).length);
    // The balcony's open front is a rail, its back to the living room a wall.
    expect(on('h', 0).some((s) => s.kind === 'rail')).toBe(true);
  });

  it('edge walls stand full height until they face the camera, then are cut low like the inner walls', () => {
    const tall = buildWalls(A, walls, '0'.repeat(walls.length));
    const low = buildWalls(A, walls, '1'.repeat(walls.length));
    tall.wall.computeBoundingBox();
    low.wall.computeBoundingBox();
    expect(tall.wall.boundingBox!.max.y).toBeGreaterThan(2.5);
    expect(low.wall.boundingBox!.max.y).toBeLessThan(1.3);
    expect(tall.edges.getAttribute('position').count).toBeGreaterThan(0);
  });

  it('every room with a known use gets its pieces, inside the room', () => {
    for (const f of furnish(A)) {
      const r = A.rooms.find((q) => f.x > q.x && f.x < q.x + q.w && f.z > q.y && f.z < q.y + q.h);
      expect(r && f.x - f.w / 2 >= r.x - 1e-6 && f.x + f.w / 2 <= r.x + r.w + 1e-6).toBeTruthy();
    }
  });

  it('the photo stands on the nearest wall within reach, facing into the room, else upright on the spot', () => {
    const bath = A.rooms.find((r) => r.room === 'Bath')!;
    const near = boardFor(bath, bath.x + 1, bath.y + 0.3, A);
    expect([near.normal.x, near.normal.z]).toEqual([0, 1]);
    const living = A.rooms.find((r) => r.room === 'Living')!;
    const mid = boardFor({ ...living, w: 6, h: 6 }, living.x + 3, living.y + 3, A);
    expect(mid.pos.y).toBeLessThan(1);
  });
});

// Live 16 Dec (HL-37, Watch the repair in the Jira panel): the view was a gray blur, the camera too close. Every unit
// type, every room, pins across the room and stage shapes from a phone to a wide panel: the opening view frames the
// whole unit from outside it, and the item view stands clear of every wall with nothing between it and the item.
describe('replay camera framing', () => {
  const ASPECTS = [0.5, 0.8, 1, 1.25, 1.6, 2.4, 0, Infinity];
  for (const t of Object.values(FLAT_TYPES)) {
    const segs = unitWalls(t);
    it(`type ${t.typeId}: the whole unit fits with a margin, the camera outside it`, () => {
      for (const a of ASPECTS) {
        const v = unitView(t, a, 34);
        expect(Number.isFinite(v.pos.x + v.pos.y + v.pos.z), `aspect ${a}`).toBe(true);
        expect(Math.abs(v.pos.x) > t.w / 2 || Math.abs(v.pos.z) > t.d / 2 || v.pos.y > 3, `aspect ${a}`).toBe(true);
        const cam = new THREE.PerspectiveCamera(34, Number.isFinite(a) && a > 0.05 ? a : 1, 0.1, 300);
        cam.position.copy(v.pos);
        cam.lookAt(v.target);
        cam.updateMatrixWorld(true);
        for (const x of [-t.w / 2, t.w / 2]) for (const z of [-t.d / 2, t.d / 2]) {
          const q = new THREE.Vector3(x, 0, z).project(cam);
          expect(Math.max(Math.abs(q.x), Math.abs(q.y)), `corner at aspect ${a}`).toBeLessThan(1);
        }
      }
    });
    it(`type ${t.typeId}: each item view is clear of the walls and at least 2.5 m out`, () => {
      for (const r of t.rooms) for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) for (const a of ASPECTS) {
        const px = r.x + r.w * (0.1 + 0.8 * fx);
        const py = r.y + r.h * (0.1 + 0.8 * fy);
        const v = itemView(t, segs, new THREE.Vector3(px - t.w / 2, 0, py - t.d / 2), boardFor(r, px, py, t), { x0: r.x, z0: r.y, x1: r.x + r.w, z1: r.y + r.h }, a, 34);
        const where = `${r.room} ${fx},${fy} aspect ${a}`;
        expect(clearView(t, segs, v.pos, v.target), where).toBe(true);
        expect(v.pos.distanceTo(v.target), where).toBeGreaterThanOrEqual(2.5);
      }
    });
  }
});

