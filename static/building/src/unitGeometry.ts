// The unit model's geometry, worked out from the plan (src/core/layout.ts): walls with their door gaps and windows,
// the merged meshes, the furniture, where the photo stands and where the crew stand. No React: UnitModel3D draws it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
// Relative, not @app: tests/uiUnitModel.test.ts type checks this file with the root tsconfig.
import { TOWER, type FlatType, type RoomRect } from '../../../src/core/layout';

/** The same three.js for tests/uiUnitModel.test.ts, which cannot resolve 'three' from the root. */
export { THREE };

/** Walls stop here, the tower's own cut wall height (Tower3D's floor slice), so every room is open to the camera. */
export const H = 1.25;
/** A wall on the far side of the unit stands to the ceiling, as a dollhouse's back walls do. */
export const FULL = TOWER.floorHeight - 0.42;
/** Window heads on a full wall. */
export const HEAD = 2.2;
export const T = 0.12; // the tower's wall thickness
export const SLAB = 0.06;
export const BASE = 0.12;
/** Window sills: the wall under a window, with glass above it to the cut. */
export const SILL = 0.5;
/** Balcony rail height. */
export const RAIL = 0.45;

/** The photo board: 4:3, sized to read when the camera is on the item. */
export const BOARD = { w: 1.5, h: 1.125, frame: 0.035 };
/** How far a wall may be from the pin for the photo to stand on it. */
export const REACH = 1.5;
export const VIEW = { az: THREE.MathUtils.degToRad(30), el: THREE.MathUtils.degToRad(38) };

export type Seg = { o: 'h' | 'v'; at: number; a: number; b: number; kind: 'wall' | 'sill' | 'rail' };
export type Box = { x0: number; z0: number; x1: number; z1: number };
export type Board = { pos: THREE.Vector3; rotY: number; normal: THREE.Vector3 };

/**
 * The plan's walls as unique segments: every room edge on the same line merged, door openings cut out, windows on
 * the outer wall lowered to a sill, the balcony's open sides a low rail. Plan metres: x right, y down.
 */
export function unitWalls(t: FlatType): Seg[] {
  const key = (o: string, at: number) => `${o}${at.toFixed(3)}`;
  const lines = new Map<string, { o: 'h' | 'v'; at: number; iv: [number, number][] }>();
  const add = (o: 'h' | 'v', at: number, a: number, b: number) => {
    const k = key(o, at);
    if (!lines.has(k)) lines.set(k, { o, at, iv: [] });
    lines.get(k)!.iv.push([a, b]);
  };
  for (const r of t.rooms) {
    add('h', r.y, r.x, r.x + r.w);
    add('h', r.y + r.h, r.x, r.x + r.w);
    add('v', r.x, r.y, r.y + r.h);
    add('v', r.x + r.w, r.y, r.y + r.h);
  }
  const cut = (iv: [number, number][], a: number, b: number): [number, number][] => iv.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : ([[p, a], [b, q]] as [number, number][]).filter(([x, y]) => y - x > 0.04)));
  const out: Seg[] = [];
  const balcony = t.rooms.find((r) => /balcony|terrace|patio/i.test(r.room));
  for (const l of lines.values()) {
    l.iv.sort((p, q) => p[0] - q[0]);
    let iv: [number, number][] = [];
    for (const [a, b] of l.iv) {
      const last = iv[iv.length - 1];
      if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b);
      else iv.push([a, b]);
    }
    for (const d of t.doors ?? []) if (d.o === l.o && Math.abs((d.o === 'h' ? d.y : d.x) - l.at) < 0.03) iv = cut(iv, d.o === 'h' ? d.x : d.y, (d.o === 'h' ? d.x : d.y) + (d.w ?? 0.9));
    const wins = (t.windows ?? []).filter((w) => (w.o ?? 'h') === l.o && Math.abs((l.o === 'h' ? w.y : w.x) - l.at) < 0.03);
    for (const w of wins) {
      const a = l.o === 'h' ? w.x : w.y;
      const inside = iv.some(([p, q]) => a >= p - 0.01 && a + w.w <= q + 0.01);
      iv = cut(iv, a, a + w.w);
      if (inside) out.push({ o: l.o, at: l.at, a, b: a + w.w, kind: 'sill' });
    }
    for (const [a, b] of iv) {
      // A side of the balcony on the outside of the unit is a rail, not a wall.
      const mid = (a + b) / 2;
      const onEdge = l.o === 'h' ? l.at <= 0.01 || l.at >= t.d - 0.01 : l.at <= 0.01 || l.at >= t.w - 0.01;
      const px = l.o === 'h' ? mid : l.at;
      const py = l.o === 'h' ? l.at : mid;
      const onBalcony = !!balcony && onEdge && px >= balcony.x - 0.01 && px <= balcony.x + balcony.w + 0.01 && py >= balcony.y - 0.01 && py <= balcony.y + balcony.h + 0.01;
      out.push({ o: l.o, at: l.at, a, b, kind: onBalcony ? 'rail' : 'wall' });
    }
  }
  return out;
}

/** Where the photo stands: on the nearest wall of the room within reach, facing in; else upright on the spot. */
export function boardFor(r: RoomRect, px: number, py: number, t: FlatType): Board {
  const sides = [
    { d: py - r.y, n: [0, 1], along: 'x', at: r.y },
    { d: r.y + r.h - py, n: [0, -1], along: 'x', at: r.y + r.h },
    { d: px - r.x, n: [1, 0], along: 'y', at: r.x },
    { d: r.x + r.w - px, n: [-1, 0], along: 'y', at: r.x + r.w },
  ].sort((a, b) => a.d - b.d);
  const s = sides[0];
  const y = H + 0.12 + BOARD.h / 2;
  const toWorld = (x: number, z: number) => new THREE.Vector3(x - t.w / 2, y, z - t.d / 2);
  if (s.d <= REACH) {
    const normal = new THREE.Vector3(s.n[0], 0, s.n[1]);
    const [lo, hi] = s.along === 'x' ? [r.x, r.x + r.w] : [r.y, r.y + r.h];
    const half = BOARD.w / 2 + 0.15;
    const c = hi - lo < 2 * half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, s.along === 'x' ? px : py));
    const off = T / 2 + 0.06;
    const pos = s.along === 'x' ? toWorld(c, s.at + s.n[1] * off) : toWorld(s.at + s.n[0] * off, c);
    return { pos, normal, rotY: Math.atan2(normal.x, normal.z) };
  }
  // No wall near: upright just behind the pin, facing the opening view.
  const normal = new THREE.Vector3(Math.sin(VIEW.az), 0, Math.cos(VIEW.az));
  const pos = toWorld(px, py).addScaledVector(normal, -0.45).setY(BOARD.h / 2 + 0.05);
  return { pos, normal, rotY: VIEW.az };
}

/**
 * Where the crew stand: in a row either side of the pin, a step out from the photo's wall so nobody stands in front
 * of the photo, kept inside the room (model coordinates).
 */
export function crewAt(n: number, at: THREE.Vector3, b: Board, box: Box): [number, number][] {
  const m = 0.2;
  const clamp = (v: number, a: number, c: number) => (a > c ? (a + c) / 2 : Math.min(c, Math.max(a, v)));
  const right = new THREE.Vector3(Math.cos(b.rotY), 0, -Math.sin(b.rotY));
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const step = Math.floor(k / 2);
    const p = at.clone().addScaledVector(right, side * (0.5 + 0.4 * step)).addScaledVector(b.normal, 0.25 + 0.2 * step);
    out.push([clamp(p.x, box.x0 + m, box.x1 - m), clamp(p.z, box.z0 + m, box.z1 - m)]);
  }
  return out;
}


/** The outward side of a wall on the unit's edge, [0, 0] for an inner wall (plan axes: x right, y down). */
export const outwardOf = (t: FlatType, sg: Seg): [number, number] => (sg.o === 'h' ? (sg.at <= 0.01 ? [0, -1] : sg.at >= t.d - 0.01 ? [0, 1] : [0, 0]) : sg.at <= 0.01 ? [-1, 0] : sg.at >= t.w - 0.01 ? [1, 0] : [0, 0]);

/**
 * The walls as merged geometry in model coordinates (the unit centred, floor at 0): solid walls and window heads,
 * their edge lines, window glass, mullion fins and the shade at their feet. cut: '1' for each edge wall cut low.
 */
export function buildWalls(t: FlatType, segs: Seg[], cut: string) {
  const solid: THREE.BufferGeometry[] = [];
  const edges: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const fins: THREE.BufferGeometry[] = [];
  const ao: THREE.BufferGeometry[] = [];
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
  const wall = (g: THREE.BoxGeometry) => {
    solid.push(g);
    edges.push(new THREE.EdgesGeometry(g, 20));
  };
  segs.forEach((sg, i) => {
    const [ox, oz] = outwardOf(t, sg);
    const tall = (ox || oz) && cut[i] !== '1';
    const len = sg.b - sg.a + (sg.kind === 'sill' ? 0 : T);
    const h = sg.kind === 'sill' ? SILL : sg.kind === 'rail' ? RAIL : (tall ? FULL : H) - (sg.o === 'v' ? 0.002 : 0);
    const mid = (sg.a + sg.b) / 2;
    const at = (u: number): [number, number] => (sg.o === 'h' ? [u - t.w / 2, sg.at - t.d / 2] : [sg.at - t.w / 2, u - t.d / 2]);
    const make = (l: number, hh: number, d: number, u: number, y: number) => {
      const [x, z] = at(u);
      return sg.o === 'h' ? box(l, hh, d, x, y, z) : box(d, hh, l, x, y, z);
    };
    wall(make(len, h, T, mid, h / 2));
    if (sg.kind === 'sill') {
      const top = tall ? HEAD : H;
      glass.push(make(sg.b - sg.a, top - SILL, 0.03, mid, (SILL + top) / 2));
      // The tower's facade: white mullion fins across the glass, about a metre apart.
      const n = Math.round((sg.b - sg.a) / 0.9);
      for (let k = 1; k < n; k++) fins.push(make(0.05, top - SILL, 0.08, sg.a + ((sg.b - sg.a) * k) / n, (SILL + top) / 2));
      if (tall) wall(make(sg.b - sg.a, FULL - HEAD, T, mid, (HEAD + FULL) / 2));
    }
    // Soft shade along the foot of the wall, on each side that has a floor.
    for (const side of [-1, 1]) {
      const off = T / 2 + 0.16;
      const px = sg.o === 'h' ? mid : sg.at + side * off;
      const py = sg.o === 'h' ? sg.at + side * off : mid;
      if (!t.rooms.some((r) => px > r.x && px < r.x + r.w && py > r.y && py < r.y + r.h)) continue;
      const rz = sg.o === 'h' ? (side > 0 ? Math.PI : 0) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
      ao.push(new THREE.PlaneGeometry(sg.b - sg.a, 0.32).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.PI / 2, 0, rz))).translate(px - t.w / 2, 0.002, py - t.d / 2));
    }
  });
  const merge = (gs: THREE.BufferGeometry[]) => {
    if (!gs.length) return undefined;
    const m = mergeGeometries(gs);
    gs.forEach((g) => g.dispose());
    return m ?? undefined;
  };
  return { wall: merge(solid)!, edges: merge(edges)!, glass: merge(glass), fins: merge(fins), ao: merge(ao) };
}

export type Piece = { x: number; z: number; w: number; d: number; h: number; tone: 'fixture' | 'bed' | 'sofa' | 'wood' };
/**
 * Soft rounded boxes for what a room holds, so a room reads as what it is (bed, sofa, tub, counter, table): placed
 * from the room's own box, clear of its doors' side where the plan has one. Plan metres, x right, y down.
 */
export function furnish(t: FlatType): Piece[] {
  const out: Piece[] = [];
  for (const r of t.rooms) {
    const n = r.room.toLowerCase();
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    if (/bed/.test(n)) out.push({ x: cx, z: r.y + r.h - 0.15 - 1.0, w: Math.min(1.6, r.w - 0.8), d: 2.0, h: 0.5, tone: 'bed' });
    else if (/living/.test(n)) {
      out.push({ x: r.x + 0.15 + 0.45, z: cy, w: 0.9, d: Math.min(2.2, r.h - 1.2), h: 0.75, tone: 'sofa' });
      out.push({ x: r.x + 1.9, z: cy, w: 0.6, d: 1.1, h: 0.42, tone: 'wood' });
    } else if (/kitchen/.test(n)) out.push({ x: cx, z: r.y + 0.15 + 0.32, w: r.w - 0.5, d: 0.62, h: 0.9, tone: 'wood' });
    else if (/dining/.test(n)) out.push({ x: cx, z: cy, w: Math.min(1.6, r.w - 1.4), d: 0.9, h: 0.75, tone: 'wood' });
    else if (/bath/.test(n)) {
      const tub = r.w >= 2.2;
      if (tub) out.push({ x: r.x + r.w - 0.15 - 0.38, z: r.y + 0.15 + 0.85, w: 0.75, d: 1.7, h: 0.55, tone: 'fixture' });
      out.push({ x: r.x + Math.min(r.w / 2, 1.2), z: r.y + 0.15 + 0.3, w: 0.42, d: 0.6, h: 0.42, tone: 'fixture' });
    }
  }
  return out;
}

export const dirOf = (az: number, el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
const UP = new THREE.Vector3(0, 1, 0);
const ITEM_EL = THREE.MathUtils.degToRad(32);
/** The nearest a camera may stand to a wall's face: the near plane (0.1) and a little more, so no wall fills the view. */
const WALL_CLEAR = 0.35;

/** Where the points may reach on screen, in normalized device units from the centre: left, right, bottom, top. */
export type FitBox = { l: number; r: number; b: number; t: number };

/**
 * The camera points that must be on screen for a goal, and the fit: as close as the points allow with a margin. A box
 * margin keeps one side clear (the tower's money tags stand in columns beside the drawing); far: the farthest stand.
 */
export function fitView(fov: number, aspect: number, aim: THREE.Vector3, dir: THREE.Vector3, pts: THREE.Vector3[], margin: number | FitBox, far = 80): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const m = typeof margin === 'number' ? { l: margin, r: margin, b: margin, t: margin } : margin;
  // A stage not laid out yet (0 wide or high) would fit to nothing: fit a square stage until it has a size.
  const cam = new THREE.PerspectiveCamera(fov, Number.isFinite(aspect) && aspect > 0.05 && aspect < 20 ? aspect : 1, 0.1, Math.max(300, far * 2));
  const target = aim.clone();
  const v = new THREE.Vector3();
  const box = (d: number) => {
    cam.position.copy(target).addScaledVector(dir, d);
    cam.lookAt(target);
    cam.updateMatrixWorld(true);
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, behind: false };
    for (const p of pts) {
      v.copy(p).project(cam);
      b.x0 = Math.min(b.x0, v.x);
      b.x1 = Math.max(b.x1, v.x);
      b.y0 = Math.min(b.y0, v.y);
      b.y1 = Math.max(b.y1, v.y);
      b.behind ||= v.z >= 1;
    }
    return b;
  };
  const search = () => {
    let [lo, hi] = [1, far];
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      const b = box(mid);
      // Fits when the points span no more than the box, wherever they sit: the aim moves them into it after.
      if (!b.behind && b.x1 - b.x0 <= m.l + m.r && b.y1 - b.y0 <= m.b + m.t && (typeof margin !== 'number' || (Math.max(-b.x0, b.x1) <= margin && Math.max(-b.y0, b.y1) <= margin))) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  // Twice: fit, move the aim to the middle of what shows (perspective leaves the far side smaller), fit again.
  for (let pass = 0; pass < 2; pass++) {
    const d = search();
    const b = box(d);
    const halfH = d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    target.addScaledVector(right, ((b.x0 + b.x1) / 2 - (m.r - m.l) / 2) * halfH * cam.aspect).addScaledVector(up, ((b.y0 + b.y1) / 2 - (m.t - m.b) / 2) * halfH);
  }
  return { pos: target.clone().addScaledVector(dir, search()), target };
}

/** The opening view: the whole unit, three-quarter from the front, its bounds with a margin on the stage. */
export function unitView(t: FlatType, aspect: number, fov: number) {
  const pts: THREE.Vector3[] = [];
  for (const x of [-t.w / 2 - 0.25, t.w / 2 + 0.25]) for (const z of [-t.d / 2 - 0.25, t.d / 2 + 0.25]) for (const y of [-SLAB - BASE, H]) pts.push(new THREE.Vector3(x, y, z));
  return fitView(fov, aspect, new THREE.Vector3(0, 0, 0), dirOf(VIEW.az, VIEW.el), pts, 0.94);
}

/**
 * The walls as boxes as the camera at pos sees them (model coordinates): an edge wall whose outside faces the camera
 * is cut low, as the Cutaway draws it. pad widens each box, so a camera within pad of a wall face counts as in it.
 */
function wallBoxes(t: FlatType, segs: Seg[], pos: THREE.Vector3, target: THREE.Vector3, pad: number): THREE.Box3[] {
  const dir = pos.clone().sub(target).setY(0).normalize();
  return segs.map((sg) => {
    const [ox, oz] = outwardOf(t, sg);
    const tall = (ox || oz) && !(ox * dir.x + oz * dir.z > 0.2);
    const h = sg.kind === 'sill' ? (tall ? FULL : H) : sg.kind === 'rail' ? RAIL : tall ? FULL : H;
    const [a, b] = [sg.a - T / 2 - pad, sg.b + T / 2 + pad];
    const [c, d] = [sg.at - T / 2 - pad, sg.at + T / 2 + pad];
    const [x0, x1, z0, z1] = sg.o === 'h' ? [a, b, c, d] : [c, d, a, b];
    return new THREE.Box3(new THREE.Vector3(x0 - t.w / 2, 0, z0 - t.d / 2), new THREE.Vector3(x1 - t.w / 2, h + pad, z1 - t.d / 2));
  });
}

/** The camera is clear of every wall (not in one, not within WALL_CLEAR of a face) and no wall stands between it and the target. */
export function clearView(t: FlatType, segs: Seg[], pos: THREE.Vector3, target: THREE.Vector3): boolean {
  if (wallBoxes(t, segs, pos, target, WALL_CLEAR).some((b) => b.containsPoint(pos))) return false;
  const ray = new THREE.Ray(pos, target.clone().sub(pos).normalize());
  const far = pos.distanceTo(target);
  const hit = new THREE.Vector3();
  // The wall the photo stands on is at the target, so a hit in the last 0.3 m is that wall, not one in the way.
  return !wallBoxes(t, segs, pos, target, 0).some((b) => ray.intersectBox(b, hit) && hit.distanceTo(pos) < far - 0.3);
}

/**
 * An item: the camera faces the photo's wall from the room side, the room, the pin and the photo in view. When that line
 * of sight starts in a wall or crosses one (a narrow room, a short stage), the camera climbs until it is clear.
 */
export function itemView(t: FlatType, segs: Seg[], p: THREE.Vector3, b: Board, room: Box | undefined, aspect: number, fov: number) {
  const target = p.clone().setY(0.7).lerp(b.pos, 0.5);
  const az = Math.atan2(b.normal.x, b.normal.z);
  const pts = [p.clone(), p.clone().setY(1.5)];
  // The whole room with its walls in view, not only the pin and the photo (live 16 Dec: in the narrow Jira panel the
  // close view was walls filling the frame, a gray blur until the photo loaded).
  if (room) for (const x of [room.x0, room.x1]) for (const z of [room.z0, room.z1]) pts.push(new THREE.Vector3(x - t.w / 2, 0, z - t.d / 2), new THREE.Vector3(x - t.w / 2, H, z - t.d / 2));
  const right = new THREE.Vector3(Math.cos(b.rotY), 0, -Math.sin(b.rotY));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) pts.push(b.pos.clone().addScaledVector(right, (sx * BOARD.w) / 2).addScaledVector(UP, (sy * BOARD.h) / 2));
  let g = fitView(fov, aspect, target, dirOf(az, ITEM_EL), pts, 0.78);
  // Up to 1.3 rad: the orbit controls keep the camera at most 75.7 degrees up (minPolarAngle 0.25).
  for (let el = ITEM_EL + 0.1; el <= 1.3 && !clearView(t, segs, g.pos, g.target); el += 0.1) g = fitView(fov, aspect, target, dirOf(az, el), pts, 0.78);
  return g;
}
