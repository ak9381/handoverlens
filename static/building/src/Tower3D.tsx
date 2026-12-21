import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Edges, Html } from '@react-three/drei';
import * as THREE from 'three';
import { FLAT_SLOTS, FLAT_TYPES, PLATE, TOWER, unitIdFor } from '@app/core/layout';
import type { PlanUnit } from '@app/service/service';
import type { Role } from '@app/core/types';
import { bucketColor, palette, toneColor, useScene, type Bucket, type Palette } from './colors';
import type { UnitTone } from '@app/core/unitTone';
import { lineOf, toneOf } from './tone';
import { unitCount } from './words';
import { Icon } from './icons';
import { fitView } from './unitGeometry';
import { dprCap, median } from './webgl';
import { behindTower, placeTags, rowCount, rowTags, type TagAt } from './tagPlace';

export type TowerProps = {
  units: PlanUnit[];
  selectedFloor: number | null;
  selectedUnit: string | null;
  hoverUnit: string | null;
  onHover: (unitId: string | null) => void;
  onPickUnit: (unitId: string, floor: number) => void;
  onOpenPlan: (unitId: string) => void;
  onSlow: () => void;
  /** A unit is open over the tower: the tower stops drawing until it closes (one WebGL scene at a time). */
  paused?: boolean;
  dragState: { current: { moved: boolean } };
  /** The viewer's turn; tilt (radians up or down from the set view) and zoom (1 is the set distance) come from drag and pinch. */
  rotation: { current: { target: number; idleSince: number; tilt?: number; zoom?: number } };
  /** Whose "waiting on you" the hover line counts. */
  role?: Role | null;
  /** The money lens (Bills): units take the color of their pay app dollars and push them out as blocks. */
  money?: MoneyLens;
  /** The Rules lens: a unit with an open legal flag is red, an acknowledged one yellow, the rest white. */
  rules?: Record<string, RuleTone>;
  /** Ghosting: only these units are solid, every other is glass that cannot be picked (a selection, a floor, a filter). */
  solid?: ReadonlySet<string> | null;
  /** The camera eases to this unit (the unit stage); the others stay where they are. */
  focusUnit?: string | null;
  /** A lens's own colors (Schedule, Crew, Owners): a unit in a tone, its hover line beside it. */
  paint?: Record<string, UnitTone>;
  paintLine?: (flat: string, unitId: string) => string;
  /** The unit the title block's sentence is about: its centre in canvas pixels each drawn frame (null when hidden). */
  callout?: string | null;
  onCallout?: (p: { x: number; y: number } | null) => void;
  /** The Agents lens: these units' centres in canvas pixels each drawn frame (null when hidden), for its chains' leaders. */
  anchors?: string[];
  onAnchors?: (p: Record<string, { x: number; y: number } | null>, size: { width: number; height: number }) => void;
};

export type RuleTone = 'open' | 'acknowledged';
const ruleColor = (t: RuleTone | undefined, S: Palette) => (t === 'open' ? S.open : t === 'acknowledged' ? S.fixing : S.clear);
const RULE_TONE = { open: 'many', acknowledged: 'some' } as const;
const ruleLine = (flat: string, t?: RuleTone) => `Unit ${flat}: ${t === 'open' ? 'a rule is off.' : t === 'acknowledged' ? 'a flag is acknowledged.' : 'every checked rule is met.'}`;

export type MoneyKind = 'proven' | 'held' | 'back';
/** One unit's dollars on the pay app: its tag ("$1,654"), its hover line, and its parts in order (proven first). */
export type MoneyPaint = { tag: string; line: string; parts: { amount: number; kind: MoneyKind }[]; /** Who pays is disputed on an item here (lane H F12): a mark on the tag. */ disputed?: true; /** An outside fixer's price here, as quoted (round 3, K4): its own tagged cell on the tag, never in the dollars. */ quote?: string };
/** max: the largest unit total, the scale every block is drawn to. picked: the unit whose piece is open. */
/** The camera fits the lit units, and each tag stands in a column beside the drawing with a leader to its unit. */
/** floors: retainage per floor ("release": every item there proven; "held": an item still holds it), drawn as a band. */
/** inPlace: the units take the color where they stand and the tags point at them; no blocks, and the camera stays the
 * Items camera (the sheet's Rework lens). */
export type MoneyLens = { units: Record<string, MoneyPaint>; max: number; picked?: string | null; floors?: Record<number, 'release' | 'held'>; inPlace?: boolean };
/** A unit is as bad as its worst dollar: came back, then held, then proven. */
export const moneyKind = (p: MoneyPaint): MoneyKind => (p.parts.some((x) => x.kind === 'back') ? 'back' : p.parts.some((x) => x.kind === 'held') ? 'held' : 'proven');
const moneyColor = (k: MoneyKind, S: Palette) => (k === 'back' ? S.open : k === 'held' ? S.fixing : S.verified);
const MONEY_TONE: Record<MoneyKind, string> = { proven: 'fixed', held: 'some', back: 'many' };
/** The longest block, in tower units: a little longer than a unit is wide, so the dollars read from across the site. */
const BLOCK_MAX = 16;

const floorBase = (f: number) => TOWER.podiumHeight + (f - 1) * TOWER.floorHeight;
const TOP = floorBase(TOWER.floors + 1);

/** Room rectangle in world coordinates (tower centred on the origin). */
function roomWorld(slot: (typeof FLAT_SLOTS)[number], r: { x: number; y: number; w: number; h: number }) {
  const t = FLAT_TYPES[slot.typeId];
  const lx = slot.rot === 180 ? t.w - r.x - r.w : r.x;
  const ly = slot.rot === 180 ? t.d - r.y - r.h : r.y;
  return { x: slot.x + lx - PLATE.w / 2, z: slot.z + ly - PLATE.d / 2, w: r.w, d: r.h };
}
function flatWorld(slot: (typeof FLAT_SLOTS)[number]) {
  const t = FLAT_TYPES[slot.typeId];
  return { x: slot.x - PLATE.w / 2, z: slot.z - PLATE.d / 2, w: t.w, d: t.d };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A unit's centre in the tower's frame, turned as the tower will stand. */
function unitAt(unitId: string, turn: number): THREE.Vector3 | null {
  const slot = FLAT_SLOTS.find((s) => unitId.endsWith(s.suffix));
  const floor = Number(unitId.split('-')[1]);
  if (!slot || !Number.isFinite(floor)) return null;
  const f = flatWorld(slot);
  return new THREE.Vector3(f.x + f.w / 2, floorBase(floor) + TOWER.floorHeight / 2, f.z + f.d / 2).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
}

function CameraRig({ selectedFloor, focusUnit, rotation }: { selectedFloor: number | null; focusUnit?: string | null; rotation: TowerProps['rotation'] }) {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, TOP * 0.48, 0));
  const view = useRef('');
  const sph = useRef(new THREE.Spherical()).current;
  useFrame((_, dt) => {
    // A new floor or unit starts from its own set view: the viewer's tilt and zoom were for the last one.
    const key = `${selectedFloor}|${focusUnit ?? ''}`;
    if (key !== view.current) {
      view.current = key;
      rotation.current.tilt = 0;
      rotation.current.zoom = 1;
    }
    // A frame taller than it is wide (a phone's stage) pulls the camera back so the whole tower stays in it.
    const narrow = size.width / Math.max(1, size.height) < 0.9 ? 1.25 : 1;
    const at = focusUnit ? unitAt(focusUnit, rotation.current.target) : null;
    // A picked unit: the camera comes in along the same diagonal, close enough that the unit reads among its ghosts.
    const targetPos = at ? at.clone().add(new THREE.Vector3(46 * narrow, 26 * narrow, 46 * narrow)) : selectedFloor ? new THREE.Vector3(30 * narrow, floorBase(selectedFloor) + 40 * narrow, 36 * narrow) : new THREE.Vector3(102 * narrow, TOP * 0.8, 102 * narrow);
    const targetLook = at ?? (selectedFloor ? new THREE.Vector3(0, floorBase(selectedFloor) + 1, 0) : new THREE.Vector3(0, TOP * 0.44, 0));
    sph.setFromVector3(targetPos.sub(targetLook));
    sph.phi = clamp(sph.phi - (rotation.current.tilt ?? 0), 0.12, 1.5);
    sph.radius *= rotation.current.zoom ?? 1;
    targetPos.setFromSpherical(sph).add(targetLook);
    // Reduced motion gets the end state at once.
    const k = reducedMotion() ? 1 : 1 - Math.pow(0.0015, dt);
    camera.position.lerp(targetPos, k);
    look.current.lerp(targetLook, k);
    camera.lookAt(look.current);
  });
  return null;
}

/**
 * The canvas renders on demand: a change of what is drawn, a pointer move, a drag or a turn buys two seconds of frames,
 * longer than any ease here takes to settle (camera, opacity, lift and turn all reach 99.8 percent inside one second).
 */
function Settle({ kick, deps }: { kick: { current: () => void }; deps: unknown[] }) {
  const invalidate = useThree((t) => t.invalidate);
  const clock = useThree((t) => t.clock);
  const size = useThree((t) => t.size);
  const until = useRef(0);
  kick.current = () => {
    // From rest, restart the clock so the first frame's step is one frame, not the whole pause (an ease would jump).
    if (performance.now() >= until.current) clock.getDelta();
    until.current = performance.now() + 2000;
    invalidate();
  };
  useEffect(() => kick.current(), [...deps, size.width, size.height]);
  useFrame(() => {
    // Frames drawn, for the e2e checks: opening a drawer or a list never draws the scene again.
    const w = window as unknown as { __hlRenders?: number };
    w.__hlRenders = (w.__hlRenders ?? 0) + 1;
    if (performance.now() < until.current) invalidate();
  });
  return null;
}

/** The GPU dropped the tower (a screen recorder and Rovo on a laptop): the page shows the grid and offers the tower again. */
const towerLost = () => window.dispatchEvent(new Event('ssf-tower-lost'));

function FpsWatch({ onSlow }: { onSlow: () => void }) {
  const s = useRef({ dts: [] as number[], t: 0, skip: 10, done: false });
  useFrame((_, dt) => {
    const st = s.current;
    if (st.done) return;
    // The first frames compile shaders and are slow everywhere: they are not counted.
    if (st.skip > 0) return void st.skip--;
    // A frame after a pause is the pause, not the device.
    if (dt > 0.5) return;
    st.dts.push(dt);
    st.t += dt;
    // A second and a half of frames, or 120, whichever comes first: a slow device gets the flat grid without a long wait.
    // The canvas renders on demand, so the device's frame time is the median, not the mean (a gap between bursts is
    // not a slow frame).
    if (st.dts.length >= 120 || (st.t >= 1.5 && st.dts.length >= 8)) {
      st.done = true;
      if (median(st.dts) > 0.07) onSlow();
    }
  });
  return null;
}

type FlatMeshProps = { unit?: PlanUnit; paint?: string; unitId: string; floor: number; slot: (typeof FLAT_SLOTS)[number]; mode: 'tower' | 'sliced' | 'lifted' | 'below'; hovered: boolean; selected: boolean; ghost: boolean; tapped: { current: string | null } } & Pick<TowerProps, 'onHover' | 'onPickUnit' | 'onOpenPlan' | 'dragState'>;

const isTouch = (e: { nativeEvent: Event }) => (e.nativeEvent as PointerEvent).pointerType === 'touch';

function FlatMesh({ unit, paint, unitId, floor, slot, mode, hovered, selected, ghost, tapped, onHover, onPickUnit, onOpenPlan, dragState }: FlatMeshProps) {
  const S = useScene();
  const f = flatWorld(slot);
  const tone = toneOf(unit).tone;
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const edge = useRef<{ material: { opacity: number } }>(null);
  const h = TOWER.floorHeight - 0.42;
  // A ghost is glass in the clear tone, never a state color (no ochre or brick cast through the building).
  const color = useMemo(() => new THREE.Color(ghost ? S.clear : paint ?? toneColor(tone, S)), [ghost, paint, tone, S]);
  // The material starts at the first colour and then follows `color` itself, so a new tone fades in over about 400 ms
  // (the unit turning green on sign, a lens switch) instead of jumping. Reduced motion sets it at once.
  const [first] = useState(() => color.clone());
  const invalidate = useThree((t) => t.invalidate);
  useFrame((_, dt) => {
    if (!mat.current || !mesh.current) return;
    const c = mat.current.color;
    if (!c.equals(color)) {
      // 1e-5 per second: 99 percent of the way in 0.4 s. The canvas draws on demand, so each frame asks for the next.
      if (reducedMotion() || Math.abs(c.r - color.r) + Math.abs(c.g - color.g) + Math.abs(c.b - color.b) < 0.004) c.copy(color);
      else c.lerp(color, 1 - Math.pow(1e-5, Math.min(dt, 0.1)));
      invalidate();
    }
    const k = 1 - Math.pow(0.002, dt);
    // Solid units at the solid opacity; a unit outside the selection, floor or filter goes to glass, its edge kept.
    const targetOpacity = mode === 'lifted' || mode === 'sliced' ? 0 : ghost ? S.ghost : S.solid;
    const step = reducedMotion() ? 1 : k;
    mat.current.opacity += (targetOpacity - mat.current.opacity) * step;
    if (edge.current) edge.current.material.opacity += ((ghost ? S.ghostEdge : 1) - edge.current.material.opacity) * step;
    mesh.current.visible = mat.current.opacity > 0.02;
    const targetScale = mode === 'sliced' ? 0.05 : 1;
    mesh.current.scale.y += (targetScale - mesh.current.scale.y) * k;
  });
  // A ghosted unit is glass to the pointer; the keyboard still reaches it through the unit keys.
  const interactive = (mode === 'tower' || mode === 'below') && !ghost;
  return (
    <mesh
      ref={mesh}
      position={[f.x + f.w / 2, floorBase(floor) + 0.21 + h / 2, f.z + f.d / 2]}
      castShadow
      raycast={interactive ? undefined : () => null}
      onPointerOver={(e) => {
        if (!interactive) return;
        e.stopPropagation();
        onHover(unitId);
      }}
      // A finger leaving the glass is no hover end: the line stays until the next tap.
      onPointerOut={(e) => interactive && !isTouch(e) && onHover(null)}
      onClick={(e) => {
        if (!interactive || dragState.current.moved) return;
        e.stopPropagation();
        // Touch has no hover: the first tap shows the unit's line, a second tap on the same unit opens it.
        if (isTouch(e) && tapped.current !== unitId) {
          tapped.current = unitId;
          onHover(unitId);
          return;
        }
        onPickUnit(unitId, floor);
      }}
      onDoubleClick={(e) => {
        if (!interactive) return;
        e.stopPropagation();
        onOpenPlan(unitId);
      }}
    >
      <boxGeometry args={[f.w - 0.12, h, f.d - 0.12]} />
      <meshStandardMaterial ref={mat} color={first} transparent opacity={S.solid} roughness={0.18} metalness={0.15} depthWrite={!ghost} />
      {/* A thin edge keeps a white unit apart from the gray ground; hover and focus turn it to ink. */}
      <Edges ref={edge as never} color={hovered || selected ? S.select : S.unitEdge} threshold={20} transparent />
    </mesh>
  );
}

const hatches = new Map<string, THREE.CanvasTexture>();
/** Diagonal stripes of a state color on its own pale tint: held money reads as hatched, as on the bars beside the tower. */
function hatch(color: string): THREE.CanvasTexture {
  const k = color;
  const ground = `#${new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 0.7).getHexString()}`;
  let t = hatches.get(k);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    g.fillStyle = ground;
    g.fillRect(0, 0, 32, 32);
    g.strokeStyle = color;
    g.lineWidth = 8;
    for (const o of [-32, -16, 0, 16, 32]) {
      g.beginPath();
      g.moveTo(o, 32);
      g.lineTo(o + 32, 0);
      g.stroke();
    }
    t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    hatches.set(k, t);
  }
  return t;
}

/** The length of each of a unit's blocks, one scale for the tower: dollars over the largest unit's total. */
const blockLens = (paint: MoneyPaint, max: number) => paint.parts.map((p) => Math.max(0.6, (p.amount / Math.max(max, 1)) * BLOCK_MAX));
/** Which way a slot's blocks leave the plate: out of its outer side face, -x or +x. */
const sideOf = (slot: (typeof FLAT_SLOTS)[number]) => { const f = flatWorld(slot); return f.x + f.w / 2 >= 0 ? 1 : -1; };

/** Where a unit's tag leader ends and the box its unit and blocks fill, in its floor's frame (read by MoneyRig). */
/** unit: the unit's own corners at mid height, where a leader ends when its blocks are hidden behind the tower. */
export type MoneyAnchor = { end: [number, number, number]; box: [number, number, number, number, number, number]; unit: [number, number, number][] };

/** A unit's pay app dollars pushed out of its side face: block length is dollars, on one scale for the tower. */
function MoneyBlocks({ floor, slot, paint, max, onPick, anchor, inPlace }: { floor: number; slot: (typeof FLAT_SLOTS)[number]; paint: MoneyPaint; max: number; onPick: () => void; anchor: (o: THREE.Object3D | null, a: MoneyAnchor) => void; inPlace?: boolean }) {
  const S = useScene();
  const f = flatWorld(slot);
  const dir = sideOf(slot);
  const h = TOWER.floorHeight - 0.42;
  const y = floorBase(floor) + 0.21 + h / 2;
  const z = f.z + f.d / 2;
  const x0 = dir > 0 ? f.x + f.w : f.x;
  let x = x0;
  const blocks = blockLens(paint, max).map((len, i) => {
    const cx = x + (dir * len) / 2;
    x += dir * len;
    const kind = paint.parts[i].kind;
    const solid = moneyColor(kind, S);
    return (
      <mesh key={i} position={[cx, y, z]} castShadow onClick={(e) => { e.stopPropagation(); onPick(); }}>
        <boxGeometry args={[len - 0.06, h + 0.3, f.d - 0.6]} />
        {/* Unlit: the block is the same green or hatch as the bar beside the tower, whatever side the sun is on. */}
        {kind === 'proven' ? <meshBasicMaterial color={solid} /> : <meshBasicMaterial map={hatch(solid)} />}
        <Edges color={S.select} threshold={20} />
      </mesh>
    );
  });
  // The leader ends just inside the block's outer end, on the face toward the camera's side of the plate.
  const a: MoneyAnchor = { end: [x - dir * 0.3, y, z], box: [Math.min(f.x, x), Math.max(f.x + f.w, x), y - h / 2 - 0.15, y + h / 2 + 0.15, f.z, f.z + f.d], unit: [[f.x, y, f.z], [f.x + f.w, y, f.z], [f.x, y, f.z + f.d], [f.x + f.w, y, f.z + f.d]] };
  // In place: no blocks; the leader ends on the unit's own outer face.
  if (inPlace) {
    const fx = dir > 0 ? f.x + f.w : f.x;
    return <group ref={(o) => anchor(o, { end: [fx, y, z], box: [f.x, f.x + f.w, y - h / 2, y + h / 2, f.z, f.z + f.d], unit: a.unit })} />;
  }
  return <group ref={(o) => anchor(o, a)}>{blocks}</group>;
}

const V = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** The overview looks down the tower's diagonal; a picked floor is seen from above, as the items lens does. */
const OVER = new THREE.Vector3(1, 0.32, 1).normalize();
const ABOVE = new THREE.Vector3(30, 40, 36).normalize();
/** Tag column gap from the drawing, and the frame's own padding, in px. */
const GAP = 22;
const PAD = 8;

/** The money tags' DOM, drawn over the canvas by Tower3D and placed here every frame (no React render per frame). */
export type TagDom = { tags: Map<string, HTMLButtonElement>; lines: Map<string, SVGLineElement>; layer: { current: HTMLDivElement | null } };

/**
 * The money lens's camera and tags: the camera fits the lit floors (or the picked floor) with room either side, and
 * every tag stands in a column beside the drawing, never over a unit, with a leader to its unit's blocks. A unit off
 * the frame (a floor lifted away) hides its tag: no tag points at nothing (live 17 Dec: 1003 and 0903 floated alone).
 */
function MoneyRig({ money, selectedFloor, group, anchors, dom }: { money: MoneyLens; selectedFloor: number | null; group: { current: THREE.Group | null }; anchors: Map<string, { o: THREE.Object3D; a: MoneyAnchor }>; dom: TagDom }) {
  const { camera, size } = useThree();
  const look = useRef<THREE.Vector3 | null>(null);
  const last = useRef('');
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const drawing = useRef<THREE.Vector3[]>([]);
  // A hidden tag measures 0 wide: its last width, or a guess from its text until it shows.
  const widths = useRef(new Map<string, number>()).current;
  const ids = Object.keys(money.units);
  // How far the blocks reach on each side of the plate, the longest unit's.
  const reach = { [-1]: 0, [1]: 0 } as Record<number, number>;
  for (const id of ids) {
    const slot = FLAT_SLOTS.find((x) => id.endsWith(x.suffix));
    if (slot && !money.inPlace) reach[sideOf(slot)] = Math.max(reach[sideOf(slot)], blockLens(money.units[id], money.max).reduce((n, l) => n + l, 0));
  }
  const lit = litFloors(money);
  useFrame((_, dt) => {
    const g = group.current;
    const W = size.width;
    const H = size.height;
    if (!g || !lit || !W || !H) return;
    const dir = selectedFloor ? ABOVE : OVER;
    const right = new THREE.Vector3().crossVectors(UP, dir).normalize();
    const sizeOf = (id: string) => {
      const el = dom.tags.get(id);
      if (el?.offsetWidth) widths.set(id, el.offsetWidth);
      return { w: widths.get(id) ?? (el?.textContent?.length ?? 4) * 8 + 18, h: el?.offsetHeight || 24 };
    };
    // Each tag's side: the side of the tower axis its blocks reach on screen.
    const axis = g.localToWorld(V.set(0, 0, 0)).clone();
    const side = new Map<string, -1 | 1>();
    for (const [id, { o, a }] of anchors) if (money.units[id] && o.parent) side.set(id, o.localToWorld(V.set(...a.end)).sub(axis).dot(right) < 0 ? -1 : 1);
    const colW = (s: number) => Math.max(0, ...[...side].filter(([, x]) => x === s).map(([id]) => sizeOf(id).w));
    const reserve = (s: number) => (colW(s) ? colW(s) + GAP + PAD : PAD);
    // Two columns while they leave the drawing 40% of the frame; else the tags go in rows above it.
    const cols = W - reserve(-1) - reserve(1) >= W * 0.4;
    const tagH = Math.max(24, ...[...side.keys()].map((id) => sizeOf(id).h));
    const rows = cols ? 0 : rowCount([...side.keys()].map((id) => sizeOf(id).w), W, PAD);
    const rl = cols ? reserve(-1) : PAD;
    const rr = cols ? reserve(1) : PAD;
    const rt = cols ? 16 : rows * (tagH + 6) + GAP + PAD;
    // Refit only when the turn, the frame, the tags or the floor change.
    const key = `${g.rotation.y.toFixed(3)}|${W}x${H}|${rl}|${rr}|${rt}|${selectedFloor}`;
    if (key !== last.current) {
      last.current = key;
      const [lo, hi] = selectedFloor ? [selectedFloor, selectedFloor] : [lit.lo, lit.hi];
      // Half a floor of margin above and below the lit units; the roof joins the view when they nearly reach it (a
      // cut-off top reads as a mistake); a picked floor keeps its unit labels (6.5 above it).
      const top = selectedFloor ? floorBase(selectedFloor) + 7.5 : hi >= TOWER.floors - 3 ? TOP + 1.8 : floorBase(hi + 1) + TOWER.floorHeight / 2;
      const foot = selectedFloor ? floorBase(selectedFloor) - 0.3 : floorBase(lo) - TOWER.floorHeight / 2;
      const pts: THREE.Vector3[] = [];
      for (const x of [-PLATE.w / 2 - reach[-1], PLATE.w / 2 + reach[1]]) for (const z of [-PLATE.d / 2, PLATE.d / 2]) for (const y of [foot, top]) pts.push(g.localToWorld(new THREE.Vector3(x, y, z)));
      drawing.current = pts;
      const aim = pts.reduce((c, p) => c.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
      const n = (px: number, of: number) => Math.max(0.1, 1 - (2 * px) / of);
      goal.current = fitView((camera as THREE.PerspectiveCamera).fov, W / H, aim, dir, pts, { l: n(rl, W), r: n(rr, W), b: n(16, H), t: n(rt, H) }, 900);
    }
    const f = goal.current;
    if (!f) return;
    // The whole view stands where it fits from the first frame (a resize refits at once), so its tags are still and
    // tappable; a picked floor eases in.
    if (!money.inPlace) {
      const k = !selectedFloor || !look.current ? 1 : 1 - Math.pow(0.0015, dt);
      look.current ??= f.target.clone();
      camera.position.lerp(f.pos, k);
      look.current.lerp(f.target, k);
      camera.lookAt(look.current);
    }
    camera.updateMatrixWorld();
    const sx = (p: THREE.Vector3) => [((p.x + 1) * W) / 2, ((1 - p.y) * H) / 2] as const;
    // The drawing on screen: the plate and the longest blocks at the fitted floors. Tags stay outside it.
    let [x0, y0, x1] = [Infinity, Infinity, -Infinity];
    for (const p of drawing.current) {
      const [px, py] = sx(V.copy(p).project(camera));
      [x0, y0, x1] = [Math.min(x0, px), Math.min(y0, py), Math.max(x1, px)];
    }
    // Each unit's leader end on screen; a unit off the frame or behind the camera shows no tag.
    const at: (TagAt & { id: string })[] = [];
    const boxes: Record<string, number[]> = {};
    const hiddenIds: string[] = [];
    for (const [id, { o, a }] of anchors) {
      if (!dom.tags.get(id) || !money.units[id] || !o.parent) continue;
      const [bx0, bx1, by0, by1, bz0, bz1] = a.box;
      let bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (const x of [bx0, bx1]) for (const y of [by0, by1]) for (const z of [bz0, bz1]) {
        const [px, py] = sx(o.localToWorld(V.set(x, y, z)).project(camera));
        bb = [Math.min(bb[0], px), Math.min(bb[1], py), Math.max(bb[2], px), Math.max(bb[3], py)];
      }
      boxes[id] = bb.map(Math.round);
      // A unit whose blocks stand on the far side of the tower shows no tag: its leader would end inside the grey
      // tower with no color in sight (live 17 Dec: "1302 $1,100" after closing the piece).
      // When its blocks are hidden, the leader ends on a corner of the unit that is in sight; no corner in sight: no tag.
      const camLocal = g.worldToLocal(camera.position.clone());
      const tower = { w: PLATE.w, d: PLATE.d, top: selectedFloor ? floorBase(selectedFloor) + TOWER.floorHeight : TOP };
      const seen = [a.end, ...a.unit].find((pt) => !behindTower(camLocal, g.worldToLocal(o.localToWorld(V.set(...pt)).clone()), tower));
      if (!seen) {
        hiddenIds.push(id);
        continue;
      }
      const p = o.localToWorld(V.set(...seen)).project(camera);
      const [ex, ey] = sx(p);
      if (p.z < 1 && ex >= 0 && ex <= W && ey >= 0 && ey <= H) at.push({ id, x: ex, y: ey, side: side.get(id) ?? 1, ...sizeOf(id) });
    }
    const placed = cols ? placeTags(at, { width: W, height: H }, { left: x0 - GAP, right: x1 + GAP }, PAD) : rowTags(at, { width: W, height: H }, y0 - GAP, PAD);
    for (const [id, el] of dom.tags) {
      const line = dom.lines.get(id);
      const i = at.findIndex((t) => t.id === id);
      if (i < 0) {
        el.style.display = 'none';
        line?.setAttribute('visibility', 'hidden');
        continue;
      }
      const t = at[i];
      const q = placed[i];
      el.style.display = '';
      el.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
      if (!line) continue;
      // From the tag's edge toward the drawing (its inner side in a column, its foot in a row) to the unit.
      const [lx, ly] = cols ? [t.side < 0 ? q.x + t.w : q.x, q.y + t.h / 2] : [q.x + t.w / 2, q.y + t.h];
      line.setAttribute('visibility', 'visible');
      line.setAttribute('x1', String(Math.round(lx)));
      line.setAttribute('y1', String(Math.round(ly)));
      line.setAttribute('x2', String(Math.round(t.x)));
      line.setAttribute('y2', String(Math.round(t.y)));
    }
    // The lit units' screen boxes, for the e2e checks (a tag never over one): written only when they change.
    const layer = dom.layer.current;
    const json = JSON.stringify({ shown: at.map((t) => t.id), behind: hiddenIds, boxes });
    if (layer && layer.dataset.boxes !== json) layer.dataset.boxes = json;
  });
  return null;
}

/** A floor's retainage as a band around its slab: green when it can be released, hatched amber while an item holds it. */
function RetainBand({ floor, kind }: { floor: number; kind: 'release' | 'held' }) {
  const S = useScene();
  const solid = kind === 'release' ? S.verified : S.fixing;
  return (
    <mesh position={[0, floorBase(floor) + 0.12, 0]}>
      <boxGeometry args={[PLATE.w + 1.2, 0.55, PLATE.d + 1.2]} />
      {kind === 'release' ? <meshBasicMaterial color={solid} /> : <meshBasicMaterial map={hatch(solid)} />}
    </mesh>
  );
}

/** A room's floor on the slice, tinted a little toward its unit's color so the four units read apart. */
const tintCache = new Map<string, string>();
function tint(base: string, tone: UnitTone): string {
  const S = palette();
  const k = `${base}|${tone}|${S.open}`;
  let c = tintCache.get(k);
  if (!c) tintCache.set(k, (c = `#${new THREE.Color(base).lerp(new THREE.Color(toneColor(tone, S)), tone === 'clear' ? 0 : 0.18).getHexString()}`));
  return c;
}

function SlicedFloor({ floor, units, selectedUnit, onOpenPlan, tags = true }: { floor: number; units: Map<string, PlanUnit>; selectedUnit: string | null; onOpenPlan: (u: string) => void; tags?: boolean }) {
  const S = useScene();
  const y = floorBase(floor) + 0.2;
  const wallH = 1.25;
  // drei's Html moves to the event layer once it is connected and its new root never draws: mount the tags after that.
  const connected = useThree((st) => !!st.events.connected);
  return (
    <group>
      {FLAT_SLOTS.map((slot) => {
        const unitId = unitIdFor(floor, slot.suffix);
        const unit = units.get(unitId);
        const t = FLAT_TYPES[slot.typeId];
        const fw = flatWorld(slot);
        const snagRooms = new Map<string, Bucket>();
        for (const s of unit?.snags ?? []) {
          const cur = snagRooms.get(s.room);
          const rank = { none: 0, verified: 1, fixing: 2, open: 3 } as const;
          if (!cur || rank[s.bucket] > rank[cur]) snagRooms.set(s.room, s.bucket);
        }
        const tone = toneOf(unit).tone;
        return (
          <group key={slot.suffix}>
            {t.rooms.map((r) => {
              const w = roomWorld(slot, r);
              const b = snagRooms.get(r.room);
              return (
                <group key={r.room}>
                  <mesh position={[w.x + w.w / 2, y + 0.03, w.z + w.d / 2]} receiveShadow onClick={(e) => { e.stopPropagation(); onOpenPlan(unitId); }}>
                    <boxGeometry args={[w.w - 0.04, 0.06, w.d - 0.04]} />
                    <meshStandardMaterial color={b ? bucketColor(b, S) : tint(r.room === 'Balcony' ? S.plaza : /bath|kitchen/i.test(r.room) ? S.tile : S.roomFloor, tone)} transparent opacity={b ? 0.55 : 1} roughness={1} />
                  </mesh>
                  {/* walls along the room outline */}
                  {[
                    [w.x + w.w / 2, w.z, w.w, 0.12],
                    [w.x + w.w / 2, w.z + w.d, w.w, 0.12],
                    [w.x, w.z + w.d / 2, 0.12, w.d],
                    [w.x + w.w, w.z + w.d / 2, 0.12, w.d],
                  ].map(([cx, cz, sx, sz], i) => (
                    <mesh key={i} position={[cx, y + wallH / 2, cz]} castShadow>
                      <boxGeometry args={[sx, r.room === 'Balcony' && i === 0 ? 0.5 : wallH, sz]} />
                      <meshStandardMaterial color={S.slab} roughness={0.9} />
                    </mesh>
                  ))}
                </group>
              );
            })}
            {(unit?.snags ?? [])
              .filter((s) => s.bucket !== 'verified')
              .map((s) => {
                const rr = t.rooms.find((r) => r.room === s.room);
                if (!rr) return null;
                const w = roomWorld(slot, rr);
                const px = w.x + w.w * (slot.rot === 180 ? 1 - (s.pinX ?? 0.5) : s.pinX ?? 0.5);
                const pz = w.z + w.d * (slot.rot === 180 ? 1 - (s.pinY ?? 0.5) : s.pinY ?? 0.5);
                return (
                  <group key={s.issueKey} position={[px, y, pz]}>
                    <mesh position-y={1.6}>
                      <sphereGeometry args={[0.38, 16, 12]} />
                      <meshStandardMaterial color={bucketColor(s.bucket, S)} />
                    </mesh>
                    <mesh position-y={0.8}>
                      <cylinderGeometry args={[0.05, 0.05, 1.6, 6]} />
                      <meshStandardMaterial color={bucketColor(s.bucket, S)} />
                    </mesh>
                  </group>
                );
              })}
            {connected && tags && <Html position={[fw.x + fw.w / 2, y + 6.5, fw.z + fw.d / 2]} center zIndexRange={[20, 10]}>
              <div className={`hl-mini${selectedUnit === unitId ? ' selected' : ''}`} data-flat={unitId} data-testid={`unit-tag-${unitId}`} onClick={() => onOpenPlan(unitId)} style={selectedUnit === unitId ? { outline: '2px solid var(--hl-text)' } : undefined}>
                <span className={`hl-dot tone-${tone}`} data-testid="tone-dot" data-tone={tone} />
                <b>{unit?.flat ?? unitId.slice(-4)}</b>
                <span>{unit && unit.openSnags + unit.fixingSnags > 0 ? unitCount(unit.openSnags, unit.fixingSnags)?.text : toneOf(unit).proven ? 'All fixed' : 'No issues'}</span>
              </div>
            </Html>}
          </group>
        );
      })}
      {/* corridor */}
      <mesh position={[0, y + 0.02, 10 + TOWER.corridor / 2 - PLATE.d / 2]}>
        <boxGeometry args={[PLATE.w, 0.05, TOWER.corridor]} />
        <meshStandardMaterial color={S.core} />
      </mesh>
    </group>
  );
}

/** White vertical fins around the floor plate: the facade grid that makes the block read as a building. */
function Fins({ floor, selectedFloor, dim }: { floor: number; selectedFloor: number | null; dim?: boolean }) {
  const S = useScene();
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const spots = useMemo(() => {
    const out: [number, number][] = [];
    const hw = PLATE.w / 2 + 0.12;
    const hd = PLATE.d / 2 + 0.12;
    for (let x = -hw; x <= hw + 0.01; x += 1.6) out.push([x, -hd], [x, hd]);
    for (let z = -hd + 1.6; z < hd - 0.01; z += 1.6) out.push([-hw, z], [hw, z]);
    return out;
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    const m = new THREE.Matrix4();
    spots.forEach(([x, z], i) => {
      m.makeTranslation(x, floorBase(floor) + TOWER.floorHeight / 2, z);
      ref.current!.setMatrixAt(i, m);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [floor, spots]);
  useFrame((_, dt) => {
    if (!mat.current || !ref.current) return;
    // Floors lifted above a picked floor leave the picture entirely: no faint roof or slab floats over the slice.
    const target = (selectedFloor === null ? 1 : floor >= selectedFloor ? 0 : 1) * (dim ? 0.3 : 1);
    mat.current.opacity += (target - mat.current.opacity) * (1 - Math.pow(0.002, dt));
    ref.current.visible = mat.current.opacity > 0.02;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]} raycast={() => null} castShadow>
      <boxGeometry args={[0.16, TOWER.floorHeight, 0.16]} />
      <meshStandardMaterial ref={mat} color={S.mullion} roughness={0.6} transparent />
    </instancedMesh>
  );
}

/** One storey of the lift/stair core. Cut away on the sliced floor so the plan is readable. */
function CoreSegment({ floor, selectedFloor, dim }: { floor: number; selectedFloor: number | null; dim?: boolean }) {
  const S = useScene();
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((_, dt) => {
    if (!mat.current) return;
    const target = (selectedFloor !== null && floor > selectedFloor ? 0 : 1) * (dim ? 0.3 : 1);
    mat.current.opacity += (target - mat.current.opacity) * (1 - Math.pow(0.002, dt));
    mat.current.visible = mat.current.opacity > 0.02;
  });
  return (
    <mesh position={[0, floorBase(floor) + TOWER.floorHeight / 2, 10 + TOWER.corridor / 2 - PLATE.d / 2]} raycast={() => null}>
      <boxGeometry args={[PLATE.w - 2, TOWER.floorHeight, TOWER.corridor - 0.2]} />
      <meshStandardMaterial ref={mat} color={S.core} transparent />
    </mesh>
  );
}

function FloorGroup({ floor, selectedFloor, children }: { floor: number; selectedFloor: number | null; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!g.current) return;
    const lift = selectedFloor !== null && floor > selectedFloor ? 22 + (floor - selectedFloor) * 0.9 : 0;
    g.current.position.y += (lift - g.current.position.y) * (1 - Math.pow(0.003, dt));
  });
  return <group ref={g}>{children}</group>;
}

function Slab({ floor, selectedFloor, dim }: { floor: number; selectedFloor: number | null; dim?: boolean }) {
  const S = useScene();
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((_, dt) => {
    if (!mat.current) return;
    // A picked unit or floor: the structure steps back (in dark the slabs were the brightest thing on the sheet).
    const target = (selectedFloor !== null && floor > selectedFloor ? 0 : 1) * (dim && floor !== selectedFloor ? 0.3 : 1);
    mat.current.opacity += (target - mat.current.opacity) * (1 - Math.pow(0.002, dt));
    mat.current.visible = mat.current.opacity > 0.02;
  });
  return (
    <mesh position={[0, floorBase(floor), 0]} castShadow receiveShadow>
      <boxGeometry args={[PLATE.w + 0.7, 0.42, PLATE.d + 0.7]} />
      <meshStandardMaterial ref={mat} color={S.slab} roughness={0.85} transparent />
    </mesh>
  );
}

function Tower({ units, selectedFloor, selectedUnit, hoverUnit, onHover, onPickUnit, onOpenPlan, dragState, rotation, role, money, rules, solid, paint, paintLine, tagDom, callout, onCallout, focusUnit, anchors: agentUnits, onAnchors }: Omit<TowerProps, 'onSlow'> & { tagDom: TagDom }) {
  const S = useScene();
  const dim = !!focusUnit || selectedFloor !== null;
  const group = useRef<THREE.Group>(null);
  const tapped = useRef<string | null>(null);
  const turned = useRef(false);
  // On a phone the line sits centred above the unit, so it never runs off the screen or under the floor rail.
  const narrow = useThree((t) => t.size.width < 600);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  useFrame((_, dt) => {
    if (!group.current) return;
    const r = rotation.current;
    // The money tower opens already turned, as its camera fits at once (MoneyRig).
    if (money && !money.inPlace && !turned.current) {
      group.current.rotation.y = r.target;
      turned.current = true;
    }
    group.current.rotation.y += (r.target - group.current.rotation.y) * (1 - Math.pow(0.004, dt));
  });
  const hovered = hoverUnit
    ? byId.get(hoverUnit) ?? ({ unitId: hoverUnit, floor: Number(hoverUnit.split('-')[1]), flat: hoverUnit.split('-')[2] ?? hoverUnit, snags: [] } as unknown as PlanUnit)
    : undefined;
  const hoverPos = useMemo(() => {
    if (!hovered) return null;
    const slot = FLAT_SLOTS.find((s) => hovered.unitId.endsWith(s.suffix))!;
    const f = flatWorld(slot);
    return [f.x + f.w / 2, floorBase(hovered.floor) + TOWER.floorHeight, f.z + f.d / 2] as [number, number, number];
  }, [hovered]);
  const floors = Array.from({ length: TOWER.floors }, (_, i) => i + 1);
  const anchors = useRef(new Map<string, { o: THREE.Object3D; a: MoneyAnchor }>()).current;
  const anchorFor = (id: string) => (o: THREE.Object3D | null, a: MoneyAnchor) => void (o ? anchors.set(id, { o, a }) : anchors.delete(id));
  return (
    <>
    {money && <MoneyRig money={money} selectedFloor={selectedFloor} group={group} anchors={anchors} dom={tagDom} />}
    {onCallout && <CalloutProbe unitId={callout ?? null} group={group} onPos={onCallout} />}
    {onAnchors && <AnchorProbe ids={agentUnits ?? []} group={group} onPos={onAnchors} />}
    <group ref={group}>
      {/* A soft contact shadow so the tower stands: drawn once, it turns with the tower, so it costs no frame after. */}
      <ContactShadows position={[0, 0.01, 0]} scale={Math.max(PLATE.w, PLATE.d) * 2.2} blur={2.4} far={10} opacity={0.4} resolution={512} frames={1} color={S.shade} />
      {/* podium */}
      <mesh position={[0, TOWER.podiumHeight / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[PLATE.w - 1.2, TOWER.podiumHeight - 0.2, PLATE.d - 1.2]} />
        <meshStandardMaterial color={S.podium} roughness={0.2} metalness={0.2} transparent opacity={0.9} />
      </mesh>
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
        <mesh key={`${sx}${sz}`} position={[sx * (PLATE.w / 2 - 0.4), TOWER.podiumHeight / 2, sz * (PLATE.d / 2 - 0.4)]} castShadow>
          <boxGeometry args={[0.8, TOWER.podiumHeight, 0.8]} />
          <meshStandardMaterial color={S.slab} />
        </mesh>
      )))}
      {floors.map((floor) => {
        const mode = (fl: number): FlatMeshProps['mode'] => (selectedFloor === null ? 'tower' : fl > selectedFloor ? 'lifted' : fl === selectedFloor ? 'sliced' : 'below');
        return (
          <FloorGroup key={floor} floor={floor} selectedFloor={selectedFloor}>
            <Slab floor={floor} selectedFloor={selectedFloor} dim={dim} />
            <Fins floor={floor} selectedFloor={selectedFloor} dim={dim} />
            {selectedFloor !== floor && <CoreSegment floor={floor} selectedFloor={selectedFloor} dim={dim} />}
            {FLAT_SLOTS.map((slot) => {
              const unitId = unitIdFor(floor, slot.suffix);
              const paid = money?.units[unitId];
              return (<group key={unitId}>
                {paid && <MoneyBlocks floor={floor} slot={slot} paint={paid} max={money!.max} onPick={() => onPickUnit(unitId, floor)} anchor={anchorFor(unitId)} inPlace={money!.inPlace} />}
                <FlatMesh key={unitId} paint={money ? (paid?.parts.length ? moneyColor(moneyKind(paid), S) : S.clear) : rules ? ruleColor(rules[unitId], S) : paint ? toneColor(paint[unitId] ?? 'clear', S) : undefined} unit={byId.get(unitId)} unitId={unitId} floor={floor} slot={slot} mode={mode(floor)} hovered={hoverUnit === unitId} selected={selectedUnit === unitId} ghost={!!solid && !solid.has(unitId)} tapped={tapped} onHover={onHover} onPickUnit={onPickUnit} onOpenPlan={onOpenPlan} dragState={dragState} />
              </group>);
            })}
            {money?.floors?.[floor] && selectedFloor === null && <RetainBand floor={floor} kind={money.floors[floor]} />}
            {/* The money lens labels its units with tags beside the tower: the floor's own unit tags stay off it. */}
            {selectedFloor === floor && <SlicedFloor floor={floor} units={byId} selectedUnit={selectedUnit} onOpenPlan={onOpenPlan} tags={!money} />}
          </FloorGroup>
        );
      })}
      {/* The roof goes with the floors lifted above a picked floor: nothing floats over the slice. */}
      {selectedFloor === null && (
        <FloorGroup floor={TOWER.floors + 1} selectedFloor={selectedFloor}>
          <Slab floor={TOWER.floors + 1} selectedFloor={selectedFloor} dim={dim} />
          <mesh position={[0, TOP + 0.9, 0]}>
            <boxGeometry args={[8, 1.6, 6]} />
            <meshStandardMaterial color={S.slab} transparent opacity={dim ? 0.3 : 1} />
          </mesh>
        </FloorGroup>
      )}
      {/* The line sits beside the pointer: it must never take the click meant for the unit under it. */}
      {hovered && hoverPos && (
        <Html position={hoverPos} zIndexRange={[30, 20]} style={{ pointerEvents: 'none', transform: narrow ? 'translate(-50%, calc(-100% - 10px))' : 'translate(14px, -50%)' }}>
          <div className="hl-card line" data-testid="hover-card">
            <i className={`hl-dot tone-${money ? (money.units[hovered.unitId]?.parts.length ? MONEY_TONE[moneyKind(money.units[hovered.unitId])] : 'clear') : rules ? (rules[hovered.unitId] ? RULE_TONE[rules[hovered.unitId]] : 'clear') : paint ? paint[hovered.unitId] ?? 'clear' : toneOf(hovered).tone}`} />
            {money ? money.units[hovered.unitId]?.line ?? `Unit ${hovered.flat}: nothing billed on this pay app.` : rules ? ruleLine(hovered.flat, rules[hovered.unitId]) : paint && paintLine ? paintLine(hovered.flat, hovered.unitId) : lineOf(hovered, role)}
          </div>
        </Html>
      )}
    </group>
    </>
  );
}

/** Projects the sentence's unit to canvas pixels every drawn frame, for the leader line the sheet draws over the page. */
function CalloutProbe({ unitId, group, onPos }: { unitId: string | null; group: { current: THREE.Group | null }; onPos: (p: { x: number; y: number } | null) => void }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  const local = useMemo(() => {
    if (!unitId) return null;
    const slot = FLAT_SLOTS.find((x) => unitId.endsWith(x.suffix));
    const floor = Number(unitId.split('-')[1]);
    if (!slot || !Number.isFinite(floor)) return null;
    const f = flatWorld(slot);
    return new THREE.Vector3(f.x + f.w / 2, floorBase(floor) + TOWER.floorHeight / 2, f.z + f.d / 2);
  }, [unitId]);
  useEffect(() => () => onPos(null), []);
  useFrame(() => {
    if (!local || !group.current) return onPos(null);
    v.copy(local).applyMatrix4(group.current.matrixWorld).project(camera);
    const p = { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
    onPos(v.z < 1 && p.x >= 0 && p.x <= size.width && p.y >= 0 && p.y <= size.height ? p : null);
  });
  return null;
}

/** A unit's centre on its floor, in the tower group's own frame. */
function unitLocal(unitId: string): THREE.Vector3 | null {
  const slot = FLAT_SLOTS.find((x) => unitId.endsWith(x.suffix));
  const floor = Number(unitId.split('-')[1]);
  if (!slot || !Number.isFinite(floor)) return null;
  const f = flatWorld(slot);
  return new THREE.Vector3(f.x + f.w / 2, floorBase(floor) + TOWER.floorHeight / 2, f.z + f.d / 2);
}

/** CalloutProbe for many units at once: the Agents lens joins each lit unit to its chain. */
function AnchorProbe({ ids, group, onPos }: { ids: string[]; group: { current: THREE.Group | null }; onPos: NonNullable<TowerProps['onAnchors']> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  const key = ids.join(' ');
  const locals = useMemo(() => ids.map((id) => [id, unitLocal(id)] as const), [key]);
  useFrame(() => {
    if (!group.current) return;
    const out: Record<string, { x: number; y: number } | null> = {};
    for (const [id, local] of locals) {
      if (!local) { out[id] = null; continue; }
      v.copy(local).applyMatrix4(group.current.matrixWorld).project(camera);
      out[id] = v.z < 1 ? { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height } : null;
    }
    onPos(out, size);
  });
  return null;
}

/** The lowest and highest floor with a lit unit ("A-13-1302" is floor 13) or a retainage band. */
export function litFloors(m: MoneyLens): { lo: number; hi: number } | undefined {
  const fl = [...Object.keys(m.units).map((id) => Number(id.split('-')[1])), ...Object.keys(m.floors ?? {}).map(Number)].filter((n) => Number.isFinite(n) && n > 0);
  return fl.length ? { lo: Math.min(...fl), hi: Math.max(...fl) } : undefined;
}

export default function Tower3D(props: TowerProps) {
  const S = useScene();
  const wrap = useRef<HTMLDivElement>(null);
  const kick = useRef<() => void>(() => {});
  // A hidden page draws nothing.
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  useEffect(() => {
    const seen = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  const layer = useRef<HTMLDivElement>(null);
  const tagDom = useRef<TagDom>({ tags: new Map(), lines: new Map(), layer }).current;
  const money = props.money;
  const flatOf = useMemo(() => new Map(props.units.map((u) => [u.unitId, u.flat])), [props.units]);
  // The color each unit block is drawn in, for the e2e checks: WebGL pixels can't be read by unit.
  const drawn = useMemo(() => JSON.stringify(Object.fromEntries(props.units.map((u) => [u.unitId, props.money ? (props.money.units[u.unitId]?.parts.length ? moneyColor(moneyKind(props.money.units[u.unitId]), S) : S.clear) : props.rules ? ruleColor(props.rules[u.unitId], S) : props.paint ? toneColor(props.paint[u.unitId] ?? 'clear', S) : toneColor(toneOf(u).tone, S)]))), [props.units, props.money, props.rules, props.paint, S]);
  // The units drawn solid, for the e2e checks (every unit when nothing is ghosted).
  const solidIds = props.solid ? [...props.solid].sort().join(' ') : undefined;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let down: { x: number; y: number } | null = null;
    // Fingers on the canvas: two of them pinch the zoom.
    const touches = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...touches.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const zoomBy = (f: number) => {
      const r = props.rotation.current;
      r.zoom = clamp((r.zoom ?? 1) * f, 0.45, 1.8);
      r.idleSince = performance.now();
    };
    const onDown = (e: PointerEvent) => {
      kick.current();
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
          pinch = spread();
          down = null;
          props.dragState.current.moved = true;
          return;
        }
      }
      down = { x: e.clientX, y: e.clientY };
      props.dragState.current.moved = false;
    };
    const onHoverMove = () => kick.current();
    const onMove = (e: PointerEvent) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && pinch) {
        kick.current();
        const d = spread();
        zoomBy(pinch / Math.max(1, d));
        pinch = d;
        return;
      }
      if (!down) return;
      kick.current();
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) props.dragState.current.moved = true;
      const r = props.rotation.current;
      r.target += dx * 0.008;
      // Up and down tilts the view (a finger's up and down scrolls the page instead).
      if (e.pointerType !== 'touch') r.tilt = clamp((r.tilt ?? 0) + dy * 0.006, -1.3, 1.3);
      r.idleSince = performance.now();
      down.x = e.clientX;
      down.y = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = 0;
      down = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      kick.current();
      // The wheel and a trackpad pinch zoom; a sideways swipe turns the tower.
      zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      props.rotation.current.target += e.deltaX * 0.0025;
      props.rotation.current.idleSince = performance.now();
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onHoverMove);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onHoverMove);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [props.dragState, props.rotation]);
  return (
    <div ref={wrap} className="hl-canvas" data-testid="tower-canvas" data-colors={drawn} data-solid={solidIds} data-retain={money?.floors ? JSON.stringify(money.floors) : undefined}>
      <Canvas shadows frameloop={props.paused || hidden ? 'never' : 'demand'} dpr={dprCap()} camera={{ fov: 34, near: 1, far: 900, position: [98, 54, 98] }} gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }} onCreated={({ scene, gl }) => { const w = window as unknown as { __hlTower3d?: THREE.Scene; __hlCanvases?: number }; w.__hlTower3d = scene; w.__hlCanvases = (w.__hlCanvases ?? 0) + 1; gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); towerLost(); props.onSlow(); }); }} onPointerMissed={() => props.onHover(null)}>
        <fog attach="fog" args={[S.sky, 160, 420]} />
        <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemi]} />
        <directionalLight position={[60, 110, 40]} intensity={S.sun} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={90} shadow-camera-bottom={-40} shadow-bias={-0.0004} />
        <directionalLight position={[-50, 40, -30]} intensity={S.fill} />
        {(!money || money.inPlace) && <CameraRig selectedFloor={props.selectedFloor} focusUnit={props.focusUnit} rotation={props.rotation} />}
        <Settle kick={kick} deps={[props.selectedFloor, props.selectedUnit, props.hoverUnit, props.money, props.rules, props.units, props.paused, hidden, S, solidIds, props.focusUnit, props.paint, props.anchors?.join(' ')]} />
        <FpsWatch onSlow={props.onSlow} />
        {/* The tower alone on a plain gray backdrop: no site, no neighbours (its contact shadow turns with it). */}
        <color attach="background" args={[S.sky]} />
        <Tower {...props} tagDom={tagDom} />
      </Canvas>
      {/* The money tags over the canvas, each with a leader to its unit; MoneyRig places them every frame. */}
      {money && (
        <div ref={layer} className="hl-mtag-layer" data-testid="money-tags">
          <svg aria-hidden="true">
            {Object.keys(money.units).map((id) => <line key={id} data-testid={`money-leader-${flatOf.get(id) ?? id.slice(-4)}`} ref={(el) => void (el ? tagDom.lines.set(id, el) : tagDom.lines.delete(id))} visibility="hidden" />)}
          </svg>
          {Object.entries(money.units).map(([id, paint]) => {
            const flat = flatOf.get(id) ?? id.slice(-4);
            return <button key={id} ref={(el) => void (el ? tagDom.tags.set(id, el) : tagDom.tags.delete(id))} type="button" className={`hl-mtag${money.picked === id ? ' on' : ''}`} style={{ display: 'none' }} data-testid={`money-tag-${flat}`} aria-label={paint.line} onClick={() => props.onPickUnit(id, Number(id.split('-')[1]))}>{flat}{paint.tag && <> <b>{paint.tag}</b></>}{paint.disputed && <i className="hl-mdisp" data-testid={`money-disputed-${flat}`} aria-hidden="true"><Icon name="scale" size={12} /></i>}{paint.quote && <i className="hl-mquote" data-testid={`money-quote-${flat}`} aria-hidden="true"><Icon name="tag" size={12} />{paint.quote}</i>}</button>;
          })}
        </div>
      )}
    </div>
  );
}

