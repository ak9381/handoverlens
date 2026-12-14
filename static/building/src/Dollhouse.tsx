// Dollhouse view of a room from its Apple RoomPlan layout (iPhone LiDAR scans, and the demo's sample room): walls
// with real door and window gaps, the walls facing the camera cut low so you see in, the floor, and the furniture as
// soft boxes coloured by kind. Part of the lazy 3D chunk (RoomViewer imports it), never the panel's first load.
// The pin uses the same coordinates as the Scan view, so it marks the same spot in both.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { floorFinishOf, wallPieces, type LayoutCategory, type RoomLayout, type WallHole, type WallPiece } from '@app/core/roomLayout';
import { isTap, PinLabel, round3 } from './RoomPin';
import { useScene } from './colors';
import { feetInches } from './words';

/** Walls facing the camera stop here, in metres above the floor. */
const CUT = 0.35;
/** RoomPlan walls have no thickness; drawn this thick, outwards, so the inside faces stay where the scan put them. */
const T = 0.1;
const SLAB = 0.08;
const CAP = 0.03;
const UP = new THREE.Vector3(0, 1, 0);
const C = { wall: '#EFECE5', cap: '#8A857A', slab: '#D6D1C6', door: '#1E1F21', glass: '#D3D8DA', frame: '#F8F6F1' };
/** The paper palette as warm greys: fixtures paper, furniture and fabric in steps of grey, the TV ink. Only the floor keeps its wood or tile. */
const CATEGORY: Record<LayoutCategory, string> = {
  bathtub: '#F8F6F1', sink: '#F8F6F1', toilet: '#F8F6F1',
  storage: '#B3AEA3', table: '#B3AEA3', chair: '#8F8A80', stairs: '#B3AEA3',
  bed: '#E8E4DB', sofa: '#8A857A',
  refrigerator: '#D6D1C6', stove: '#D6D1C6', oven: '#D6D1C6', dishwasher: '#D6D1C6', washerDryer: '#D6D1C6',
  fireplace: '#6B675E', television: '#1E1F21',
};
const WATER = new Set<LayoutCategory>(['bathtub', 'sink']);

type Wall = { o: THREE.Vector3; u: THREE.Vector3; quat: THREE.Quaternion; origin: THREE.Vector3; len: number; height: number; holes: WallHole[]; pieces: WallPiece[]; windows: WallHole[]; doors: WallHole[] };
type Thing = { category: LayoutCategory; pos: THREE.Vector3; quat: THREE.Quaternion; size: [number, number, number] };
type Model = { floorY: number; walls: Wall[]; floor: THREE.Shape; floorPts: number[][]; things: Thing[]; target: THREE.Vector3; radius: number; width: number; depth: number };
/** The opening view: three-quarter from the front right, looking down a little. */
const VIEW = { az: THREE.MathUtils.degToRad(38), el: THREE.MathUtils.degToRad(34) };
const isCut = (w: Wall, dir: THREE.Vector3) => w.o.dot(dir) > 0.3;

const flat = (v: THREE.Vector3) => new THREE.Vector3(v.x, 0, v.z);

/** Everything the scene needs, worked out once per layout. */
function buildModel(layout: RoomLayout): Model {
  const m4 = (t: number[]) => new THREE.Matrix4().fromArray(t);
  const centreOf = (t: number[]) => new THREE.Vector3().setFromMatrixPosition(m4(t));
  const axis = (t: number[], i: 0 | 2) => flat(new THREE.Vector3().setFromMatrixColumn(m4(t), i)).normalize();
  const floorY = layout.floors.length
    ? centreOf(layout.floors[0].transform).y
    : Math.min(...layout.walls.map((w) => centreOf(w.transform).y - w.dimensions[1] / 2));

  const centres = layout.walls.map((w) => centreOf(w.transform));
  const roomMid = centres.length ? centres.reduce((a, c) => a.add(flat(c)), new THREE.Vector3()).divideScalar(centres.length) : new THREE.Vector3();
  const box = new THREE.Box3();

  const walls: Wall[] = layout.walls.map((w, i) => {
    const c = centres[i];
    const len = w.dimensions[0];
    // Outward: the wall's facing, turned away from the middle of the room. Along: so that along × up = outward.
    const o = axis(w.transform, 2);
    if (o.lengthSq() < 0.5 || o.dot(flat(c).sub(roomMid)) < 0) o.negate();
    const u = new THREE.Vector3().crossVectors(UP, o).normalize();
    const height = c.y + w.dimensions[1] / 2 - floorY;
    const origin = flat(c).addScaledVector(u, -(len / 2 + T)).setY(floorY);
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, UP, o));
    box.expandByPoint(origin.clone().addScaledVector(o, T)).expandByPoint(origin.clone().addScaledVector(u, len + 2 * T).setY(floorY + height));
    return { o, u, quat, origin, len: len + 2 * T, height, holes: [], pieces: [], windows: [], doors: [] };
  });

  // Each door, window and opening goes on the wall it sits in: close to its plane, inside its length, parallel to it.
  const holes: WallHole[][] = walls.map(() => []);
  const place = (e: { transform: number[]; dimensions: number[] }, kind: 'door' | 'window' | 'opening') => {
    const p = centreOf(e.transform);
    const eu = axis(e.transform, 0);
    let best = -1;
    let bestD = 0.3;
    walls.forEach((w, i) => {
      const rel = flat(p).sub(flat(centres[i]));
      const d = Math.abs(rel.dot(w.o));
      if (d < bestD && Math.abs(rel.dot(w.u)) <= layout.walls[i].dimensions[0] / 2 + 0.1 && Math.abs(eu.dot(w.u)) > 0.8) [best, bestD] = [i, d];
    });
    if (best < 0) return;
    const w = walls[best];
    const x = flat(p).sub(w.origin.clone().setY(0)).dot(w.u);
    const y = p.y - floorY;
    const [ew, eh] = e.dimensions;
    const h: WallHole = { x0: x - ew / 2, x1: x + ew / 2, y0: kind !== 'window' && y - eh / 2 < 0.08 ? 0 : y - eh / 2, y1: Math.min(y + eh / 2, w.height) };
    holes[best].push(h);
    if (kind === 'window') w.windows.push(h);
    if (kind === 'door') w.doors.push(h);
  };
  layout.doors.forEach((e) => place(e, 'door'));
  layout.windows.forEach((e) => place(e, 'window'));
  layout.openings.forEach((e) => place(e, 'opening'));
  walls.forEach((w, i) => {
    w.holes = holes[i];
    w.pieces = wallPieces(w.len, w.height, holes[i]);
  });

  // The floor: RoomPlan's outline (x, z), else the walls' footprint.
  const poly = layout.floors.find((f) => f.polygon && f.polygon.length >= 3)?.polygon;
  const pts = poly ?? (box.isEmpty() ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[box.min.x, box.min.z], [box.max.x, box.min.z], [box.max.x, box.max.z], [box.min.x, box.max.z]]);
  const floor = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  pts.forEach(([x, z]) => box.expandByPoint(new THREE.Vector3(x, floorY - SLAB, z)));

  const things: Thing[] = layout.objects.map((o) => {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    m4(o.transform).decompose(pos, quat, new THREE.Vector3());
    const size = o.dimensions.map((d) => Math.max(d, 0.02)) as [number, number, number];
    box.expandByPoint(pos);
    return { category: o.category, pos, quat, size };
  });

  // Look a little below the middle: the cut walls keep the interest low.
  const target = box.getCenter(new THREE.Vector3()).setY(floorY + Math.min(0.7, (box.max.y - floorY) * 0.3));
  const corners = [box.min, box.max].flatMap((a) => [box.min, box.max].flatMap((b) => [box.min, box.max].map((c) => new THREE.Vector3(a.x, b.y, c.z))));
  const radius = Math.max(0.5, ...corners.map((p) => p.distanceTo(target)));
  // The room's size for the caption: its longest wall, and the longest wall across it.
  const byLen = layout.walls.map((w, i) => ({ len: w.dimensions[0], u: walls[i].u })).sort((a, b) => b.len - a.len);
  const across = byLen.find((w) => Math.abs(w.u.dot(byLen[0]?.u ?? UP)) < 0.3);
  return { floorY, walls, floor, floorPts: pts, things, target, radius, width: byLen[0]?.len ?? 0, depth: across?.len ?? 0 };
}

/** A warm oak floor: planks 15 cm wide with staggered joints, drawn once on a canvas (1.2 m square, repeating). */
let oak: THREE.CanvasTexture | null = null;
function oakTexture(): THREE.CanvasTexture {
  if (oak) return oak;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const rows = 8;
  const ph = 512 / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 300;
    while (x < 512) {
      const len = 220 + rnd() * 200;
      const l = 58 + rnd() * 9;
      g.fillStyle = `hsl(${30 + rnd() * 5}, ${40 + rnd() * 8}%, ${l}%)`;
      g.fillRect(x, r * ph, len, ph);
      // A few soft grain lines.
      g.strokeStyle = 'rgba(120, 80, 40, 0.10)';
      for (let k = 0; k < 5; k++) {
        const y = r * ph + 4 + rnd() * (ph - 8);
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + len * 0.3, y + (rnd() - 0.5) * 6, x + len * 0.7, y + (rnd() - 0.5) * 6, x + len, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(90, 60, 35, 0.35)';
      g.fillRect(x, r * ph, 1.5, ph);
      x += len;
    }
    g.fillStyle = 'rgba(90, 60, 35, 0.3)';
    g.fillRect(0, r * ph, 512, 1.5);
  }
  oak = new THREE.CanvasTexture(c);
  oak.wrapS = oak.wrapT = THREE.RepeatWrapping;
  oak.repeat.set(1 / 1.2, 1 / 1.2);
  oak.colorSpace = THREE.SRGBColorSpace;
  oak.anisotropy = 4;
  return oak;
}

/** A wet room's floor: 30 cm porcelain tiles in a pale warm grey with light grout, drawn once (1.2 m square, repeating). */
let tile: THREE.CanvasTexture | null = null;
function tileTexture(): THREE.CanvasTexture {
  if (tile) return tile;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const n = 4;
  const s = 512 / n;
  g.fillStyle = 'hsl(30, 6%, 72%)';
  g.fillRect(0, 0, 512, 512);
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) {
      // Each tile a shade apart, as real tiles are, inside a 3 px grout joint.
      g.fillStyle = `hsl(${32 + rnd() * 4}, ${8 + rnd() * 4}%, ${84 + rnd() * 4}%)`;
      g.fillRect(k * s + 1.5, r * s + 1.5, s - 3, s - 3);
    }
  }
  tile = new THREE.CanvasTexture(c);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.repeat.set(1 / 1.2, 1 / 1.2);
  tile.colorSpace = THREE.SRGBColorSpace;
  tile.anisotropy = 4;
  return tile;
}

/** The points that must be on screen in the opening view: walls (cut ones at the cut), the floor slab, the furniture. */
function fitPoints(model: Model, dir: THREE.Vector3): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const w of model.walls) {
    const top = isCut(w, dir) ? CUT : w.height;
    for (const x of [0, w.len]) for (const t of [0, T]) for (const y of [0, top]) out.push(w.origin.clone().addScaledVector(w.u, x).addScaledVector(w.o, t).setY(model.floorY + y));
  }
  for (const [x, z] of model.floorPts) out.push(new THREE.Vector3(x, model.floorY - SLAB, z));
  for (const t of model.things) out.push(t.pos.clone().setY(t.pos.y + t.size[1] / 2));
  return out;
}

/**
 * Camera: the three-quarter view, centred on what is visible and as close as it can be with a margin all round
 * (worked out by projecting the points, so a wide canvas and a phone both fit).
 */
function Fit({ model }: { model: Model }) {
  const { camera, controls, size } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls?: { target: THREE.Vector3; update(): void }; size: { width: number; height: number } };
  useEffect(() => {
    const dir = new THREE.Vector3(Math.sin(VIEW.az) * Math.cos(VIEW.el), Math.sin(VIEW.el), Math.cos(VIEW.az) * Math.cos(VIEW.el));
    const pts = fitPoints(model, dir.clone().setY(0).normalize());
    const target = model.target.clone();
    camera.aspect = size.width / Math.max(1, size.height);
    camera.near = model.radius / 50;
    camera.far = model.radius * 30;
    camera.updateProjectionMatrix();
    const v = new THREE.Vector3();
    const place = (d: number) => {
      camera.position.copy(target).addScaledVector(dir, d);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      for (const p of pts) {
        v.copy(p).project(camera);
        b.minX = Math.min(b.minX, v.x);
        b.maxX = Math.max(b.maxX, v.x);
        b.minY = Math.min(b.minY, v.y);
        b.maxY = Math.max(b.maxY, v.y);
      }
      return b;
    };
    const fitDistance = () => {
      let [lo, hi] = [model.radius * 0.3, model.radius * 12];
      for (let i = 0; i < 28; i++) {
        const mid = (lo + hi) / 2;
        const b = place(mid);
        if (Math.max(-b.minX, b.maxX) <= 0.9 && Math.max(-b.minY, b.maxY) <= 0.84) hi = mid;
        else lo = mid;
      }
      return hi;
    };
    // Twice: fit, move the target to the middle of what shows, fit again.
    for (let pass = 0; pass < 2; pass++) {
      const d = fitDistance();
      const b = place(d);
      const halfH = d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(right, ((b.minX + b.maxX) / 2) * halfH * camera.aspect).addScaledVector(up, ((b.minY + b.maxY) / 2) * halfH);
    }
    place(fitDistance());
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
  }, [camera, controls, model, size.width, size.height]);
  return null;
}

/** Which walls face the camera (and so are cut low), checked every frame, changed only when it flips. */
function Cutaway({ model, onCut }: { model: Model; onCut: (key: string) => void }) {
  const last = useRef('');
  const dir = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    dir.copy(camera.position).sub(model.target).setY(0).normalize();
    const key = model.walls.map((w) => (isCut(w, dir) ? '1' : '0')).join('');
    if (key !== last.current) {
      last.current = key;
      onCut(key);
    }
  });
  return null;
}

type Mats = Record<'wall' | 'cap' | 'glass' | 'frame' | 'door' | 'slab' | 'floor', THREE.Material>;

const EPS = 0.005;
/**
 * A wall as flat outlines (x along it, y up) to extrude: doors are notches from the floor, windows holes, an opening
 * as tall as the wall splits it. One solid per outline, so no seams where boxes would meet. null when openings overlap
 * along the wall or touch its ends (rare): then it is drawn as boxes from wallPieces.
 */
function wallShapes(len: number, top: number, holes: WallHole[]): { shapes: THREE.Shape[]; caps: [number, number][] } | null {
  const hs = holes
    .map((h) => ({ x0: Math.max(0, h.x0), x1: Math.min(len, h.x1), y0: Math.max(0, h.y0), y1: Math.min(top, h.y1) }))
    .filter((h) => h.x1 - h.x0 > 0.01 && h.y1 - h.y0 > 0.01)
    .sort((a, b) => a.x0 - b.x0);
  for (let i = 1; i < hs.length; i++) if (hs[i].x0 < hs[i - 1].x1 + 0.01) return null;
  const segs: { a: number; b: number; hs: typeof hs }[] = [];
  let a = 0;
  let cur: typeof hs = [];
  for (const h of hs) {
    if (h.y0 <= EPS && h.y1 >= top - EPS) {
      segs.push({ a, b: h.x0, hs: cur });
      [a, cur] = [h.x1, []];
    } else cur.push(h);
  }
  segs.push({ a, b: len, hs: cur });
  const shapes: THREE.Shape[] = [];
  const caps: [number, number][] = [];
  for (const g of segs) {
    if (g.b - g.a < 0.01) continue;
    if (g.hs.some((h) => h.x0 < g.a + 0.01 || h.x1 > g.b - 0.01)) return null;
    const floor = g.hs.filter((h) => h.y0 <= EPS);
    const ceil = g.hs.filter((h) => h.y0 > EPS && h.y1 >= top - EPS).reverse();
    const inner = g.hs.filter((h) => h.y0 > EPS && h.y1 < top - EPS);
    const pts: [number, number][] = [[g.a, 0]];
    for (const n of floor) pts.push([n.x0, 0], [n.x0, n.y1], [n.x1, n.y1], [n.x1, 0]);
    pts.push([g.b, 0], [g.b, top]);
    for (const n of ceil) pts.push([n.x1, top], [n.x1, n.y0], [n.x0, n.y0], [n.x0, top]);
    pts.push([g.a, top]);
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of inner) shape.holes.push(new THREE.Path([new THREE.Vector2(h.x0, h.y0), new THREE.Vector2(h.x1, h.y0), new THREE.Vector2(h.x1, h.y1), new THREE.Vector2(h.x0, h.y1)]));
    shapes.push(shape);
    let x = g.a;
    for (const n of [...ceil].reverse()) {
      caps.push([x, n.x0]);
      x = n.x1;
    }
    caps.push([x, g.b]);
  }
  return { shapes, caps };
}

function WallMesh({ w, cut, mats }: { w: Wall; cut: boolean; mats: Mats }) {
  const top = (p: { y1: number }) => (cut ? Math.min(p.y1, CUT) : p.y1);
  const height = cut ? Math.min(CUT, w.height) : w.height;
  const solid = useMemo(() => {
    const r = wallShapes(w.len, height, w.holes.filter((h) => h.y0 < height - EPS));
    return r && { ...r, geo: new THREE.ExtrudeGeometry(r.shapes, { depth: T, bevelEnabled: false, curveSegments: 1 }) };
  }, [w, height]);
  useEffect(() => () => solid?.geo.dispose(), [solid]);
  const box = (key: string, x0: number, x1: number, y0: number, y1: number, depth: number, mat: THREE.Material, shadow = true) => {
    const at = w.origin.clone().addScaledVector(w.u, (x0 + x1) / 2).addScaledVector(UP, (y0 + y1) / 2).addScaledVector(w.o, T / 2);
    return (
      <mesh key={key} position={at} quaternion={w.quat} material={mat} castShadow={shadow}>
        <boxGeometry args={[x1 - x0, y1 - y0, depth]} />
      </mesh>
    );
  };
  const out: React.ReactNode[] = [];
  if (solid) {
    out.push(<mesh key="solid" geometry={solid.geo} position={w.origin} quaternion={w.quat} material={mats.wall} castShadow />);
    // The darker top edge, a little proud of the wall on every side so it never flickers against it.
    solid.caps.forEach(([x0, x1], i) => x1 - x0 > 0.005 && out.push(box(`c${i}`, x0, x1, height - CAP, height + 0.002, T + 0.002, mats.cap)));
  } else w.pieces.forEach((p, i) => {
    if (cut && p.y0 >= CUT) return;
    const y1 = top(p);
    // A darker top edge where the wall ends (its top, or the cut), not under a window.
    const capped = y1 >= w.height - 1e-3 || (cut && p.y1 > CUT);
    const body = capped ? Math.max(p.y0, y1 - CAP) : y1;
    // Pieces overlap by a millimetre so no hairline of background shows where they meet.
    if (body - p.y0 > 1e-3) out.push(box(`p${i}`, p.x0 - 0.001, p.x1 + 0.001, p.y0, body + (capped ? 0 : 0.001), T, mats.wall));
    if (capped) out.push(box(`c${i}`, p.x0 - 0.001, p.x1 + 0.001, body, y1, T + 0.002, mats.cap));
  });
  w.windows.forEach((h, i) => {
    if (cut && h.y0 >= CUT) return;
    const y1 = top(h);
    out.push(box(`g${i}`, h.x0, h.x1, h.y0, y1, 0.012, mats.glass, false));
    const f = 0.035;
    out.push(box(`fb${i}`, h.x0, h.x1, h.y0, h.y0 + f, T * 0.7, mats.frame));
    if (!cut || h.y1 <= CUT) out.push(box(`ft${i}`, h.x0, h.x1, y1 - f, y1, T * 0.7, mats.frame));
    out.push(box(`fl${i}`, h.x0, h.x0 + f, h.y0, y1, T * 0.7, mats.frame));
    out.push(box(`fr${i}`, h.x1 - f, h.x1, h.y0, y1, T * 0.7, mats.frame));
  });
  w.doors.forEach((h, i) => out.push(box(`d${i}`, h.x0, h.x1, h.y0, top(h), 0.02, mats.door, false)));
  return <>{out}</>;
}

function Thing({ t }: { t: Thing }) {
  const [w, h, d] = t.size;
  const r = Math.min(0.05, Math.min(w, h, d) * 0.22);
  const colour = CATEGORY[t.category];
  if (t.category === 'toilet' && d > 0.3 && h > 0.3) {
    // RoomPlan gives one box; a cistern at the back (local -z) and a lower bowl in front read as a toilet at a glance.
    const tank = Math.min(0.2, d * 0.3);
    const bowlH = Math.min(0.42, h * 0.55);
    return (
      <group position={t.pos} quaternion={t.quat}>
        <RoundedBox args={[w, h, tank]} radius={Math.min(0.04, tank * 0.3)} smoothness={4} position={[0, 0, -d / 2 + tank / 2]} castShadow receiveShadow>
          <meshStandardMaterial color={colour} roughness={0.5} />
        </RoundedBox>
        <RoundedBox args={[w * 0.9, bowlH, d - tank]} radius={Math.min(0.08, w * 0.2)} smoothness={4} position={[0, -h / 2 + bowlH / 2, tank / 2]} castShadow receiveShadow>
          <meshStandardMaterial color={colour} roughness={0.5} />
        </RoundedBox>
      </group>
    );
  }
  return (
    <group position={t.pos} quaternion={t.quat}>
      <RoundedBox args={[w, h, d]} radius={r} smoothness={4} castShadow receiveShadow>
        <meshStandardMaterial color={colour} roughness={0.62} />
      </RoundedBox>
      {/* Tubs and basins get a shallow inset on top, so they read as what they are. */}
      {WATER.has(t.category) && w > 0.2 && d > 0.2 && (
        <RoundedBox args={[w - 0.12, 0.02, d - 0.12]} radius={0.008} smoothness={2} position={[0, h / 2 - 0.004, 0]}>
          <meshStandardMaterial color="#E8E4DB" roughness={0.25} />
        </RoundedBox>
      )}
    </group>
  );
}

/** children: extra meshes in the room's own coordinates (the repair replay's marker and crew), drawn over the same room. */
export default function Dollhouse({ issueKey, layout, pin, canPin, onPin, children }: { issueKey: string; layout: RoomLayout; pin?: [number, number, number]; canPin: boolean; onPin: (p: [number, number, number]) => void; children?: React.ReactNode }) {
  const model = useMemo(() => buildModel(layout), [layout]);
  // The pin is the refused red of the page's theme, with a ring that separates it from any floor.
  const S = useScene();
  const [cut, setCut] = useState('');
  const root = useMemo(() => new THREE.Group(), []);
  const label = useRef<HTMLSpanElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const pinAt = useMemo(() => (pin ? new THREE.Vector3(...pin) : null), [pin]);
  const finish = floorFinishOf(layout);
  const mats = useMemo<Mats>(() => {
    // RoomPlan does not say what the floor is: a wet room (by its fixtures or name) gets tile, any other room wood.
    const floor = finish === 'tile' ? new THREE.MeshStandardMaterial({ map: tileTexture(), roughness: 0.55 }) : new THREE.MeshStandardMaterial({ map: oakTexture(), roughness: 0.78 });
    return {
      wall: new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.92 }),
      cap: new THREE.MeshStandardMaterial({ color: C.cap, roughness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: C.glass, emissive: '#B3AEA3', emissiveIntensity: 0.35, roughness: 0.1, transparent: true, opacity: 0.72, depthWrite: false }),
      frame: new THREE.MeshStandardMaterial({ color: C.frame, roughness: 0.5 }),
      door: new THREE.MeshBasicMaterial({ color: C.door, transparent: true, opacity: 0.55, depthWrite: false }),
      slab: new THREE.MeshStandardMaterial({ color: C.slab, roughness: 0.95 }),
      floor,
    };
  }, [finish]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const floorGeo = useMemo(() => new THREE.ExtrudeGeometry(model.floor, { depth: SLAB, bevelEnabled: false }), [model]);
  useEffect(() => () => floorGeo.dispose(), [floorGeo]);
  // The key light: a primitive so its target sits on the room (RoomPlan rooms are rarely at the origin).
  const keyLight = useMemo(() => {
    const l = new THREE.DirectionalLight('#FCFBF8', 2.4);
    l.position.copy(model.target).add(new THREE.Vector3(-2.2, 5.5, 3.2).multiplyScalar(model.radius / 2));
    l.target.position.copy(model.target);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.02;
    l.shadow.radius = 5;
    const s = model.radius * 1.4;
    Object.assign(l.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.1, far: model.radius * 8 });
    return l;
  }, [model]);
  const fill = useMemo(() => {
    const l = new THREE.DirectionalLight('#E9E5DC', 0.55);
    l.position.copy(model.target).add(new THREE.Vector3(3, 2, -2));
    l.target.position.copy(model.target);
    return l;
  }, [model]);

  const tap = (e: ThreeEvent<MouseEvent>) => {
    if (!canPin || !e.point || !isTap(down.current, e.nativeEvent)) return;
    e.stopPropagation();
    onPin(round3(root.worldToLocal(e.point.clone())));
  };
  const pr = Math.max(0.035, model.radius / 42);
  // Feet and inches, like every plan in the app (the 3D model itself is in metres).
  const size = model.width && model.depth ? `${feetInches(model.width)} × ${feetInches(model.depth)}` : '';

  return (
    <>
      <Canvas
        flat
        shadows
        data-testid="room3d-canvas"
        dpr={[1, 2]}
        camera={{ fov: 32 }}
        gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }}
        onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      >
        <hemisphereLight args={['#FCFBF8', '#4E5054', 1.7]} />
        <ambientLight intensity={0.35} />
        <primitive object={keyLight} />
        <primitive object={keyLight.target} />
        <primitive object={fill} />
        <primitive object={fill.target} />
        <primitive object={root} onClick={tap}>
          <mesh geometry={floorGeo} material={[mats.floor, mats.slab]} rotation={[-Math.PI / 2, 0, 0]} position={[0, model.floorY - SLAB, 0]} receiveShadow />
          {model.walls.map((w, i) => <WallMesh key={i} w={w} cut={cut[i] === '1'} mats={mats} />)}
          {model.things.map((t, i) => <Thing key={i} t={t} />)}
          {children}
          {pinAt && (
            <group position={pinAt}>
              <mesh>
                <sphereGeometry args={[pr, 20, 14]} />
                <meshBasicMaterial color={S.pin} />
              </mesh>
              <mesh scale={1.3}>
                <sphereGeometry args={[pr, 20, 14]} />
                <meshBasicMaterial color={S.pinRing} side={THREE.BackSide} />
              </mesh>
            </group>
          )}
        </primitive>
        <ContactShadows position={[model.target.x, model.floorY - SLAB - 0.004, model.target.z]} scale={model.radius * 3.2} blur={2.6} far={1.2} opacity={0.65} resolution={512} frames={1} color="#1E1F21" />
        <OrbitControls makeDefault enableDamping enablePan={false} minPolarAngle={0.2} maxPolarAngle={1.38} minDistance={model.radius * 0.8} maxDistance={model.radius * 5} />
        <Fit model={model} />
        <Cutaway model={model} onCut={setCut} />
        <PinLabel root={root} at={pinAt} label={label} />
      </Canvas>
      {pinAt && <span ref={label} className="hl-room3d-pin" data-testid="room3d-pin">{issueKey}</span>}
      {(layout.room || size) && <span className="hl-room3d-size" data-testid="room3d-size">{[layout.room, size].filter(Boolean).join(' · ')}</span>}
    </>
  );
}
