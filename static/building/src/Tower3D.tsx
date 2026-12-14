import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges, Html } from '@react-three/drei';
import * as THREE from 'three';
import { FLAT_SLOTS, FLAT_TYPES, PLATE, TOWER, unitIdFor } from '@app/core/layout';
import type { PlanUnit } from '@app/service/service';
import type { Role } from '@app/core/types';
import { bucketColor, toneColor, useScene, type Bucket } from './colors';
import { lineOf, toneOf } from './tone';
import { unitCount } from './words';

export type TowerProps = {
  units: PlanUnit[];
  selectedFloor: number | null;
  selectedUnit: string | null;
  hoverUnit: string | null;
  onHover: (unitId: string | null) => void;
  onPickUnit: (unitId: string, floor: number) => void;
  onOpenPlan: (unitId: string) => void;
  onSlow: () => void;
  dragState: { current: { moved: boolean } };
  rotation: { current: { target: number; idleSince: number } };
  /** Whose "waiting on you" the hover line counts. */
  role?: Role | null;
};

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

function CameraRig({ selectedFloor }: { selectedFloor: number | null }) {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, TOP * 0.48, 0));
  useFrame((_, dt) => {
    const narrow = size.width < 700 ? 1.25 : 1;
    const targetPos = selectedFloor
      ? new THREE.Vector3(30 * narrow, floorBase(selectedFloor) + 40 * narrow, 36 * narrow)
      : new THREE.Vector3(98 * narrow, TOP * 0.78, 98 * narrow);
    const targetLook = selectedFloor ? new THREE.Vector3(0, floorBase(selectedFloor) + 1, 0) : new THREE.Vector3(0, TOP * 0.44, 0);
    const k = 1 - Math.pow(0.0015, dt);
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

function Context() {
  const S = useScene();
  // A quiet architectural-model site: ground, plaza, roads, trees and white neighbour blocks.
  const trees = useMemo(() => {
    const out: { x: number; z: number; s: number; dark: boolean }[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 24 + rnd() * 60;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(z - 34) < 6 || Math.abs(x + 36) < 6) continue; // keep roads clear
      out.push({ x, z, s: 0.8 + rnd() * 0.9, dark: rnd() > 0.6 });
    }
    return out;
  }, []);
  const blocks = useMemo(
    () => [
      [-58, -40, 18, 14, 22], [-62, 8, 14, 20, 12], [52, -54, 22, 16, 30], [70, 10, 16, 18, 16], [24, 70, 26, 14, 10],
      [-30, 72, 18, 16, 18], [-80, 54, 14, 14, 8], [86, -20, 12, 22, 24], [-20, -82, 28, 14, 14], [40, -88, 16, 16, 20],
    ],
    [],
  );
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.02} receiveShadow>
        <circleGeometry args={[240, 64]} />
        <meshStandardMaterial color={S.ground} roughness={1} />
      </mesh>
      <mesh position={[0, 0.02, 0]} receiveShadow>
        <boxGeometry args={[46, 0.06, 48]} />
        <meshStandardMaterial color={S.plaza} roughness={1} />
      </mesh>
      <mesh position={[0, 0.01, 34]} receiveShadow>
        <boxGeometry args={[400, 0.03, 9]} />
        <meshStandardMaterial color={S.road} roughness={1} />
      </mesh>
      <mesh position={[-36, 0.012, 0]} receiveShadow>
        <boxGeometry args={[9, 0.03, 400]} />
        <meshStandardMaterial color={S.road} roughness={1} />
      </mesh>
      {blocks.map(([x, z, w, d, h], i) => (
        <mesh key={i} position={[x, h / 2, z]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color={S.neighbour} roughness={0.9} />
        </mesh>
      ))}
      {trees.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]} scale={t.s}>
          <mesh position-y={1.1}>
            <cylinderGeometry args={[0.15, 0.2, 2.2, 6]} />
            <meshStandardMaterial color={S.trunk} />
          </mesh>
          <mesh position-y={3} castShadow>
            <sphereGeometry args={[1.6, 12, 10]} />
            <meshStandardMaterial color={t.dark ? S.treeDark : S.tree} roughness={0.95} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

type FlatMeshProps = { unit?: PlanUnit; unitId: string; floor: number; slot: (typeof FLAT_SLOTS)[number]; mode: 'tower' | 'sliced' | 'lifted' | 'below'; hovered: boolean; selected: boolean; tapped: { current: string | null } } & Pick<TowerProps, 'onHover' | 'onPickUnit' | 'onOpenPlan' | 'dragState'>;

const isTouch = (e: { nativeEvent: Event }) => (e.nativeEvent as PointerEvent).pointerType === 'touch';

function FlatMesh({ unit, unitId, floor, slot, mode, hovered, selected, tapped, onHover, onPickUnit, onOpenPlan, dragState }: FlatMeshProps) {
  const S = useScene();
  const f = flatWorld(slot);
  const tone = toneOf(unit).tone;
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const h = TOWER.floorHeight - 0.42;
  const color = useMemo(() => new THREE.Color(toneColor(tone, S)), [tone, S]);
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

const hits = (a: DOMRect, b: DOMRect, pad = 3) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
/** A point in the floor's own space on screen: the tower turns, so it goes through the floor group's world matrix first. */
const toScreen = (p: THREE.Vector3, space: THREE.Object3D, camera: THREE.Camera, box: DOMRect) => {
  const v = space.localToWorld(p.clone()).project(camera);
  return { x: box.left + ((v.x + 1) / 2) * box.width, y: box.top + ((1 - v.y) / 2) * box.height };
};

/**
 * Room labels never sit under a unit pill or a punch item pin. A label a pin covers moves a line down (or up); one that
 * still collides, or that a unit pill covers, fades out. The pins and pills say more than the room name under them.
 */
function declutter(canvas: HTMLCanvasElement, space: THREE.Object3D, camera: THREE.Camera, pins: { head: THREE.Vector3; foot: THREE.Vector3 }[]) {
  // drei puts its Html labels beside the canvas, in the Canvas root (the events target), not in the canvas's own parent.
  const root = canvas.parentElement?.parentElement;
  if (!root) return;
  const box = canvas.getBoundingClientRect();
  const pills = [...root.querySelectorAll('.hl-mini')].map((e) => e.getBoundingClientRect());
  const heads = pins.map(({ head, foot }) => {
    const h = toScreen(head, space, camera, box);
    const f = toScreen(foot, space, camera, box);
    return new DOMRect(Math.min(h.x, f.x) - 11, Math.min(h.y, f.y) - 11, Math.abs(h.x - f.x) + 22, Math.abs(h.y - f.y) + 14);
  });
  for (const el of root.querySelectorAll<HTMLElement>('.hl-roomlabel')) {
    el.style.transform = '';
    const r = el.getBoundingClientRect();
    const at = (dy: number) => new DOMRect(r.x, r.y + dy, r.width, r.height);
    const pinned = (q: DOMRect) => heads.some((h) => hits(q, h));
    const dy = !pinned(r) ? 0 : !pinned(at(16)) ? 16 : !pinned(at(-16)) ? -16 : 0;
    const q = at(dy);
    el.style.transform = dy ? `translateY(${dy}px)` : '';
    el.classList.toggle('covered', pinned(q) || pills.some((p) => hits(q, p)));
  }
}

function SlicedFloor({ floor, units, selectedUnit, onOpenPlan }: { floor: number; units: Map<string, PlanUnit>; selectedUnit: string | null; onOpenPlan: (u: string) => void }) {
  const S = useScene();
  const y = floorBase(floor) + 0.2;
  const wallH = 1.25;
  const { gl, camera } = useThree();
  // Where each pin stands on this floor, in the floor group's space, for the label check.
  const pins = useMemo(() => FLAT_SLOTS.flatMap((slot) => {
    const t = FLAT_TYPES[slot.typeId];
    return (units.get(unitIdFor(floor, slot.suffix))?.snags ?? []).filter((s) => s.bucket !== 'verified').flatMap((s) => {
      const rr = t.rooms.find((r) => r.room === s.room);
      if (!rr) return [];
      const w = roomWorld(slot, rr);
      const px = w.x + w.w * (slot.rot === 180 ? 1 - (s.pinX ?? 0.5) : s.pinX ?? 0.5);
      const pz = w.z + w.d * (slot.rot === 180 ? 1 - (s.pinY ?? 0.5) : s.pinY ?? 0.5);
      return [{ head: new THREE.Vector3(px, y + 1.6, pz), foot: new THREE.Vector3(px, y, pz) }];
    });
  }), [units, floor, y]);
  const frame = useRef(0);
  const space = useRef<THREE.Group>(null);
  // Every other frame: the tower turns slowly when idle, so a stale check would leave a label under a pill.
  useFrame(() => {
    if (++frame.current % 2) return;
    if (space.current) declutter(gl.domElement, space.current, camera, pins);
  });
  return (
    <group ref={space}>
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
                  <Html position={[w.x + w.w / 2, y + 0.15, w.z + w.d / 2]} center zIndexRange={[10, 0]}>
                    <div className="hl-roomlabel">{r.room}</div>
                  </Html>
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
            <Html position={[fw.x + fw.w / 2, y + 6.5, fw.z + fw.d / 2]} center zIndexRange={[20, 10]}>
              <div className={`hl-mini${selectedUnit === unitId ? ' selected' : ''}`} data-flat={unitId} onClick={() => onOpenPlan(unitId)} style={selectedUnit === unitId ? { outline: '2px solid var(--hl-text)' } : undefined}>
                <span className={`hl-dot tone-${tone}`} />
                <b>{unit?.flat ?? unitId.slice(-4)}</b>
                <span>{unit && unit.openSnags + unit.fixingSnags > 0 ? unitCount(unit.openSnags, unit.fixingSnags)?.text : toneOf(unit).proven ? 'All fixed' : 'No issues'}</span>
              </div>
            </Html>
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

function Tower({ units, selectedFloor, selectedUnit, hoverUnit, onHover, onPickUnit, onOpenPlan, dragState, rotation, role }: Omit<TowerProps, 'onSlow'>) {
  const S = useScene();
  const group = useRef<THREE.Group>(null);
  const tapped = useRef<string | null>(null);
  // On a phone the line sits centred above the unit, so it never runs off the screen or under the floor rail.
  const narrow = useThree((t) => t.size.width < 600);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  useFrame((_, dt) => {
    if (!group.current) return;
    const r = rotation.current;
    if (selectedFloor === null && performance.now() - r.idleSince > 5000) r.target += dt * 0.06;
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
  return (
    <group ref={group}>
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
              return (
                <FlatMesh key={unitId} unit={byId.get(unitId)} unitId={unitId} floor={floor} slot={slot} mode={mode(floor)} hovered={hoverUnit === unitId} selected={selectedUnit === unitId} tapped={tapped} onHover={onHover} onPickUnit={onPickUnit} onOpenPlan={onOpenPlan} dragState={dragState} />
              );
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
      {hovered && hoverPos && (
        <Html position={hoverPos} zIndexRange={[30, 20]} style={{ transform: narrow ? 'translate(-50%, calc(-100% - 10px))' : 'translate(14px, -50%)' }}>
          <div className="hl-card line" data-testid="hover-card">
            <i className={`hl-dot tone-${toneOf(hovered).tone}`} />
            {lineOf(hovered, role)}
          </div>
        </Html>
      )}
    </group>
  );
}

export default function Tower3D(props: TowerProps) {
  const S = useScene();
  const wrap = useRef<HTMLDivElement>(null);
  // The color each unit block is drawn in, for the e2e checks: WebGL pixels can't be read by unit.
  const drawn = useMemo(() => JSON.stringify(Object.fromEntries(props.units.map((u) => [u.unitId, toneColor(toneOf(u).tone, S)]))), [props.units, S]);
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
      <Canvas shadows dpr={[1, 1.75]} camera={{ fov: 34, near: 1, far: 900, position: [98, 54, 98] }} gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }} onPointerMissed={() => props.onHover(null)}>
        <fog attach="fog" args={[S.sky, 160, 420]} />
        <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemi]} />
        <directionalLight position={[60, 110, 40]} intensity={S.sun} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={90} shadow-camera-bottom={-40} shadow-bias={-0.0004} />
        <directionalLight position={[-50, 40, -30]} intensity={S.fill} />
        <CameraRig selectedFloor={props.selectedFloor} />
        <FpsWatch onSlow={props.onSlow} />
        <Context />
        <Tower {...props} />
      </Canvas>
    </div>
  );
}

