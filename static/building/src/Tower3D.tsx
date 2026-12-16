import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Edges, Html } from '@react-three/drei';
import * as THREE from 'three';
import { FLAT_SLOTS, FLAT_TYPES, PLATE, TOWER, unitIdFor } from '@app/core/layout';
import type { PlanUnit } from '@app/service/service';
import type { Role } from '@app/core/types';
import { bucketColor, toneColor, useScene, type Bucket, type Palette } from './colors';
import { lineOf, toneOf } from './tone';
import { unitCount } from './words';
import { keepInFrame } from './pinSpread';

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
  rotation: { current: { target: number; idleSince: number } };
  /** Whose "waiting on you" the hover line counts. */
  role?: Role | null;
  /** The money lens (Bills): units take the color of their pay app dollars and push them out as blocks. */
  money?: MoneyLens;
};

export type MoneyKind = 'proven' | 'held' | 'back';
/** One unit's dollars on the pay app: its tag ("$1,654"), its hover line, and its parts in order (proven first). */
export type MoneyPaint = { tag: string; line: string; parts: { amount: number; kind: MoneyKind }[] };
/** max: the largest unit total, the scale every block is drawn to. picked: the unit whose piece is open. */
/** aside (the VP's rework tower): the camera fits the lit floors, and the tags sit beyond the blocks, never over a unit. */
export type MoneyLens = { units: Record<string, MoneyPaint>; max: number; picked?: string | null; aside?: boolean };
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

/**
 * Where the camera stands to fit floors lo to hi with the blocks and tags either side: the vertical span or the width
 * (the plate's diagonal, the longest blocks and the tags both ways), whichever needs the camera further back.
 */
export function fitView(lo: number, hi: number, aspect: number, fovDeg = 34): { look: [number, number, number]; pos: [number, number, number] } {
  // Three floors below: the tags of the low units sit lower on screen than their blocks (the leader runs toward you).
  const y0 = floorBase(lo) - 3 * TOWER.floorHeight;
  const y1 = floorBase(hi + 1) + TOWER.floorHeight;
  const tall = y1 - y0;
  const wide = Math.hypot(PLATE.w, PLATE.d) + 2 * (BLOCK_MAX + 14);
  const half = Math.tan((fovDeg * Math.PI) / 360);
  // 1.5: the near corner of the plate and the blocks toward the camera draw larger than the span at the centre.
  const dist = (1.5 * Math.max(tall / 2, wide / 2 / Math.max(aspect, 0.3))) / half;
  const cy = (y0 + y1) / 2;
  const d = new THREE.Vector3(1, 0.32, 1).normalize().multiplyScalar(dist);
  return { look: [0, cy, 0], pos: [d.x, cy + d.y, d.z] };
}

function CameraRig({ selectedFloor, close, fit }: { selectedFloor: number | null; close?: boolean; fit?: { lo: number; hi: number } }) {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, TOP * 0.48, 0));
  useFrame((_, dt) => {
    // The money lens sits in a narrow panel beside its bars: the tower keeps its full size there.
    const narrow = size.width < 700 && !close ? 1.25 : 1;
    const f = !selectedFloor && fit ? fitView(fit.lo, fit.hi, size.width / Math.max(size.height, 1)) : undefined;
    const targetPos = f
      ? new THREE.Vector3(...f.pos)
      : selectedFloor
      ? new THREE.Vector3(30 * narrow, floorBase(selectedFloor) + 40 * narrow, 36 * narrow)
      : new THREE.Vector3(98 * narrow, TOP * 0.78, 98 * narrow);
    const targetLook = f ? new THREE.Vector3(...f.look) : selectedFloor ? new THREE.Vector3(0, floorBase(selectedFloor) + 1, 0) : new THREE.Vector3(0, TOP * 0.44, 0);
    // A fitted view stands where it fits: no fly-in, and a resize (a drawer opening) refits at once, so its tags are
    // still and tappable from the first frame.
    const k = f ? 1 : 1 - Math.pow(0.0015, dt);
    camera.position.lerp(targetPos, k);
    look.current.lerp(targetLook, k);
    camera.lookAt(look.current);
  });
  return null;
}

function FpsWatch({ onSlow }: { onSlow: () => void }) {
  const s = useRef({ n: 0, t: 0, skip: 10, done: false });
  useFrame((_, dt) => {
    const st = s.current;
    if (st.done) return;
    // The first frames compile shaders and are slow everywhere: they are not counted.
    if (st.skip > 0) return void st.skip--;
    // A frame after a pause is the pause, not the device.
    if (dt > 0.5) return;
    st.n++;
    st.t += dt;
    // A second and a half of frames, or 120, whichever comes first: a slow device gets the flat grid without a long wait.
    if (st.n >= 120 || (st.t >= 1.5 && st.n >= 8)) {
      st.done = true;
      if (st.t / st.n > 0.07) onSlow();
    }
  });
  return null;
}

type FlatMeshProps = { unit?: PlanUnit; paint?: string; unitId: string; floor: number; slot: (typeof FLAT_SLOTS)[number]; mode: 'tower' | 'sliced' | 'lifted' | 'below'; hovered: boolean; selected: boolean; tapped: { current: string | null } } & Pick<TowerProps, 'onHover' | 'onPickUnit' | 'onOpenPlan' | 'dragState'>;

const isTouch = (e: { nativeEvent: Event }) => (e.nativeEvent as PointerEvent).pointerType === 'touch';

function FlatMesh({ unit, paint, unitId, floor, slot, mode, hovered, selected, tapped, onHover, onPickUnit, onOpenPlan, dragState }: FlatMeshProps) {
  const S = useScene();
  const f = flatWorld(slot);
  const tone = toneOf(unit).tone;
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const h = TOWER.floorHeight - 0.42;
  const color = useMemo(() => new THREE.Color(paint ?? toneColor(tone, S)), [paint, tone, S]);
  useFrame((_, dt) => {
    if (!mat.current || !mesh.current) return;
    const k = 1 - Math.pow(0.002, dt);
    // The tower's own glass: every unit, white included, at the opacity the colored units always had.
    const targetOpacity = mode === 'lifted' ? 0.06 : mode === 'sliced' ? 0.0 : 0.88;
    mat.current.opacity += (targetOpacity - mat.current.opacity) * k;
    mesh.current.visible = mat.current.opacity > 0.02;
    const targetScale = mode === 'sliced' ? 0.05 : 1;
    mesh.current.scale.y += (targetScale - mesh.current.scale.y) * k;
  });
  const interactive = mode === 'tower' || mode === 'below';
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
      <meshStandardMaterial ref={mat} color={color} transparent opacity={0.88} roughness={0.18} metalness={0.15} />
      {/* A thin edge keeps a white unit apart from the gray ground; hover and focus turn it to ink. */}
      <Edges color={hovered || selected ? S.select : S.unitEdge} threshold={20} />
    </mesh>
  );
}

const hatches = new Map<string, THREE.CanvasTexture>();
/** Diagonal stripes of a state color on its own pale tint: held money reads as hatched, as on the bars beside the tower. */
function hatch(color: string): THREE.CanvasTexture {
  const k = color;
  const ground = `#${new THREE.Color(color).lerp(new THREE.Color('#FFFFFF'), 0.7).getHexString()}`;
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

/** A unit's pay app dollars pushed out of its side face: block length is dollars, on one scale for the tower. */
const TAG_AT = new THREE.Vector3();
/** A money tag: the unit's number and dollars, a button that opens the unit. */
type MoneyTag = { flat: string; paint: MoneyPaint; picked: boolean; onPick: () => void };
/**
 * tags: the tags drawn above this unit's blocks. Units lit on floors one above the other share one row of tags, at the
 * top of the stack (live 16 Dec: 1003's tag sat on 0903's), so the lower units pass none.
 */
function MoneyBlocks({ floor, slot, paint, max, tags, onPick, aside }: { floor: number; slot: (typeof FLAT_SLOTS)[number]; paint: MoneyPaint; max: number; tags: MoneyTag[]; onPick: () => void; aside?: boolean }) {
  const S = useScene();
  const f = flatWorld(slot);
  const dir = f.x + f.w / 2 >= 0 ? 1 : -1;
  const h = TOWER.floorHeight - 0.42;
  const y = floorBase(floor) + 0.21 + h / 2;
  const z = f.z + f.d / 2;
  const connected = useThree((st) => !!st.events.connected);
  // The tags stay whole inside the frame however close the camera comes (drei's own projection, then kept in).
  const tagsEl = useRef<HTMLSpanElement>(null);
  const inFrame = useCallback((o: THREE.Object3D, cam: THREE.Camera, size: { width: number; height: number }) => {
    const p = TAG_AT.setFromMatrixPosition(o.matrixWorld).project(cam);
    return keepInFrame((p.x + 1) * size.width / 2, (1 - p.y) * size.height / 2, tagsEl.current?.offsetWidth ?? 0, tagsEl.current?.offsetHeight ?? 0, size);
  }, []);
  let x = dir > 0 ? f.x + f.w : f.x;
  const blocks = paint.parts.map((p, i) => {
    const len = Math.max(0.6, (p.amount / Math.max(max, 1)) * BLOCK_MAX);
    const cx = x + (dir * len) / 2;
    x += dir * len;
    const solid = moneyColor(p.kind, S);
    return (
      <mesh key={i} position={[cx, y, z]} castShadow onClick={(e) => { e.stopPropagation(); onPick(); }}>
        <boxGeometry args={[len - 0.06, h + 0.3, f.d - 0.6]} />
        {/* Unlit: the block is the same green or hatch as the bar beside the tower, whatever side the sun is on. */}
        {p.kind === 'proven' ? <meshBasicMaterial color={solid} /> : <meshBasicMaterial map={hatch(solid)} />}
        <Edges color={S.select} threshold={20} />
      </mesh>
    );
  });
  return (
    <group>
      {blocks}
      {connected && tags.length > 0 && aside && (
        // Beyond the longest block on this side, at the block's height, with a leader to it: the tag covers no unit.
        <>
          <mesh position={[(x + (f.x + f.w / 2 + dir * (f.w / 2 + BLOCK_MAX + 9))) / 2, y, z]}>
            <boxGeometry args={[Math.abs(f.x + f.w / 2 + dir * (f.w / 2 + BLOCK_MAX + 9) - x), 0.08, 0.08]} />
            <meshBasicMaterial color={S.select} />
          </mesh>
          <Html position={[f.x + f.w / 2 + dir * (f.w / 2 + BLOCK_MAX + 9), y, z]} center zIndexRange={[20, 10]}>
            <span className="hl-mtags aside">
              {tags.map((g) => <button key={g.flat} type="button" className={`hl-mtag${g.picked ? ' on' : ''}`} data-testid={`money-tag-${g.flat}`} aria-label={g.paint.line} onClick={g.onPick}>{g.flat} <b>{g.paint.tag}</b></button>)}
            </span>
          </Html>
        </>
      )}
      {connected && tags.length > 0 && !aside && (
        // Above the far end of the blocks, so the tag never covers the dollars it names from either side of the tower.
        <Html position={[x - dir * 1.5, y + h / 2 + 0.3, z]} zIndexRange={[20, 10]} calculatePosition={inFrame} style={{ transform: 'translate(-50%, calc(-100% - 6px))' }}>
          <span className="hl-mtags" ref={tagsEl}>
            {tags.map((g) => <button key={g.flat} type="button" className={`hl-mtag${g.picked ? ' on' : ''}`} data-testid={`money-tag-${g.flat}`} aria-label={g.paint.line} onClick={g.onPick}>{g.flat} <b>{g.paint.tag}</b></button>)}
          </span>
        </Html>
      )}
    </group>
  );
}

function SlicedFloor({ floor, units, selectedUnit, onOpenPlan }: { floor: number; units: Map<string, PlanUnit>; selectedUnit: string | null; onOpenPlan: (u: string) => void }) {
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
                    <meshStandardMaterial color={b ? bucketColor(b, S) : r.room === 'Balcony' ? S.plaza : /bath|kitchen/i.test(r.room) ? S.tile : S.roomFloor} transparent opacity={b ? 0.55 : 1} roughness={1} />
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
            {connected && <Html position={[fw.x + fw.w / 2, y + 6.5, fw.z + fw.d / 2]} center zIndexRange={[20, 10]}>
              <div className={`hl-mini${selectedUnit === unitId ? ' selected' : ''}`} data-flat={unitId} onClick={() => onOpenPlan(unitId)} style={selectedUnit === unitId ? { outline: '2px solid var(--hl-text)' } : undefined}>
                <span className={`hl-dot tone-${tone}`} />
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
function Fins({ floor, selectedFloor }: { floor: number; selectedFloor: number | null }) {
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
    const target = selectedFloor === null ? 1 : floor > selectedFloor ? 0.06 : floor === selectedFloor ? 0 : 1;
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
function CoreSegment({ floor, selectedFloor }: { floor: number; selectedFloor: number | null }) {
  const S = useScene();
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((_, dt) => {
    if (!mat.current) return;
    const target = selectedFloor !== null && floor > selectedFloor ? 0.1 : 1;
    mat.current.opacity += (target - mat.current.opacity) * (1 - Math.pow(0.002, dt));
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

function Slab({ floor, selectedFloor }: { floor: number; selectedFloor: number | null }) {
  const S = useScene();
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((_, dt) => {
    if (!mat.current) return;
    const target = selectedFloor !== null && floor > selectedFloor ? 0.12 : 1;
    mat.current.opacity += (target - mat.current.opacity) * (1 - Math.pow(0.002, dt));
  });
  return (
    <mesh position={[0, floorBase(floor), 0]} castShadow receiveShadow>
      <boxGeometry args={[PLATE.w + 0.7, 0.42, PLATE.d + 0.7]} />
      <meshStandardMaterial ref={mat} color={S.slab} roughness={0.85} transparent />
    </mesh>
  );
}

function Tower({ units, selectedFloor, selectedUnit, hoverUnit, onHover, onPickUnit, onOpenPlan, dragState, rotation, role, money }: Omit<TowerProps, 'onSlow'>) {
  const S = useScene();
  const group = useRef<THREE.Group>(null);
  const tapped = useRef<string | null>(null);
  const turned = useRef(false);
  // On a phone the line sits centred above the unit, so it never runs off the screen or under the floor rail.
  const narrow = useThree((t) => t.size.width < 600);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  useFrame((_, dt) => {
    if (!group.current) return;
    const r = rotation.current;
    // The money lens keeps the side with the dollars toward you: no idle turn.
    if (selectedFloor === null && !money && performance.now() - r.idleSince > 5000) r.target += dt * 0.06;
    // The fitted rework tower opens already turned, as its camera does (CameraRig).
    if (money?.aside && !turned.current) {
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
  // The tags of a stack of lit units (same slot, floors one above the other), top first, on its top unit only.
  const stackTags = (floor: number, suffix: string): MoneyTag[] => {
    if (!money || money.units[unitIdFor(floor + 1, suffix)]) return [];
    const out: MoneyTag[] = [];
    for (let f = floor; f >= 1 && money.units[unitIdFor(f, suffix)]; f--) {
      const id = unitIdFor(f, suffix);
      out.push({ flat: byId.get(id)?.flat ?? id.slice(-4), paint: money.units[id], picked: money.picked === id, onPick: () => onPickUnit(id, f) });
    }
    return out;
  };
  return (
    <group ref={group}>
      {/* A soft contact shadow so the tower stands: drawn once, it turns with the tower, so it costs no frame after. */}
      <ContactShadows position={[0, 0.01, 0]} scale={Math.max(PLATE.w, PLATE.d) * 2.2} blur={2.4} far={10} opacity={0.4} resolution={512} frames={1} color="#1E1F21" />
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
            <Slab floor={floor} selectedFloor={selectedFloor} />
            <Fins floor={floor} selectedFloor={selectedFloor} />
            {selectedFloor !== floor && <CoreSegment floor={floor} selectedFloor={selectedFloor} />}
            {FLAT_SLOTS.map((slot) => {
              const unitId = unitIdFor(floor, slot.suffix);
              const paid = money?.units[unitId];
              return (<group key={unitId}>
                {paid && <MoneyBlocks floor={floor} slot={slot} paint={paid} max={money!.max} tags={stackTags(floor, slot.suffix)} onPick={() => onPickUnit(unitId, floor)} aside={money!.aside} />}
                <FlatMesh key={unitId} paint={money ? (paid ? moneyColor(moneyKind(paid), S) : S.clear) : undefined} unit={byId.get(unitId)} unitId={unitId} floor={floor} slot={slot} mode={mode(floor)} hovered={hoverUnit === unitId} selected={selectedUnit === unitId} tapped={tapped} onHover={onHover} onPickUnit={onPickUnit} onOpenPlan={onOpenPlan} dragState={dragState} />
              </group>);
            })}
            {selectedFloor === floor && <SlicedFloor floor={floor} units={byId} selectedUnit={selectedUnit} onOpenPlan={onOpenPlan} />}
          </FloorGroup>
        );
      })}
      <FloorGroup floor={TOWER.floors + 1} selectedFloor={selectedFloor}>
        <Slab floor={TOWER.floors + 1} selectedFloor={selectedFloor} />
        <mesh position={[0, TOP + 0.9, 0]}>
          <boxGeometry args={[8, 1.6, 6]} />
          <meshStandardMaterial color={S.slab} transparent opacity={selectedFloor === null ? 1 : 0.1} />
        </mesh>
      </FloorGroup>
      {/* The line sits beside the pointer: it must never take the click meant for the unit under it. */}
      {hovered && hoverPos && (
        <Html position={hoverPos} zIndexRange={[30, 20]} style={{ pointerEvents: 'none', transform: narrow ? 'translate(-50%, calc(-100% - 10px))' : 'translate(14px, -50%)' }}>
          <div className="hl-card line" data-testid="hover-card">
            <i className={`hl-dot tone-${money ? (money.units[hovered.unitId] ? MONEY_TONE[moneyKind(money.units[hovered.unitId])] : 'clear') : toneOf(hovered).tone}`} />
            {money ? money.units[hovered.unitId]?.line ?? `Unit ${hovered.flat}: nothing billed on this pay app.` : lineOf(hovered, role)}
          </div>
        </Html>
      )}
    </group>
  );
}

/** The lowest and highest floor with a lit unit ("A-13-1302" is floor 13). */
export function litFloors(m: MoneyLens): { lo: number; hi: number } | undefined {
  const fl = Object.keys(m.units).map((id) => Number(id.split('-')[1])).filter((n) => Number.isFinite(n) && n > 0);
  return fl.length ? { lo: Math.min(...fl), hi: Math.max(...fl) } : undefined;
}

export default function Tower3D(props: TowerProps) {
  const S = useScene();
  const wrap = useRef<HTMLDivElement>(null);
  // The color each unit block is drawn in, for the e2e checks: WebGL pixels can't be read by unit.
  const drawn = useMemo(() => JSON.stringify(Object.fromEntries(props.units.map((u) => [u.unitId, props.money ? (props.money.units[u.unitId] ? moneyColor(moneyKind(props.money.units[u.unitId]), S) : S.clear) : toneColor(toneOf(u).tone, S)]))), [props.units, props.money, S]);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let down: { x: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX };
      props.dragState.current.moved = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 4) props.dragState.current.moved = true;
      props.rotation.current.target += dx * 0.008;
      props.rotation.current.idleSince = performance.now();
      down.x = e.clientX;
    };
    const onUp = () => {
      down = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      props.rotation.current.target += (e.deltaY + e.deltaX) * 0.0025;
      props.rotation.current.idleSince = performance.now();
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [props.dragState, props.rotation]);
  return (
    <div ref={wrap} className="hl-canvas" data-testid="tower-canvas" data-colors={drawn}>
      <Canvas shadows frameloop={props.paused ? 'never' : 'always'} dpr={[1, 1.75]} camera={{ fov: 34, near: 1, far: 900, position: [98, 54, 98] }} gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }} onCreated={({ scene }) => void ((window as unknown as { __hlTower3d?: THREE.Scene }).__hlTower3d = scene)} onPointerMissed={() => props.onHover(null)}>
        <fog attach="fog" args={[S.sky, 160, 420]} />
        <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemi]} />
        <directionalLight position={[60, 110, 40]} intensity={S.sun} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={90} shadow-camera-bottom={-40} shadow-bias={-0.0004} />
        <directionalLight position={[-50, 40, -30]} intensity={S.fill} />
        <CameraRig selectedFloor={props.selectedFloor} close={!!props.money} fit={props.money?.aside ? litFloors(props.money) : undefined} />
        <FpsWatch onSlow={props.onSlow} />
        {/* The tower alone on a plain gray backdrop: no site, no neighbours (its contact shadow turns with it). */}
        <color attach="background" args={[S.sky]} />
        <Tower {...props} />
      </Canvas>
    </div>
  );
}

