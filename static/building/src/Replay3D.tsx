// The replay's room: the same Room in 3D dollhouse, unchanged, with two overlays in the room's own coordinates.
// The spot is a marker in the state color (red open, amber being fixed, green proven) with a steady ring on the floor;
// the crew on the step is a row of small ink figures beside it. Lazy chunk: only an opened replay loads three.js.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges } from '@react-three/drei';
import * as THREE from 'three';
import type { ReplaySpot, ReplayState } from '@app/core/replay';
import { hasLayout, type RoomScan } from '@app/core/roomScan';
import { parseLayout, type RoomLayout } from '@app/core/roomLayout';
import { call } from './api';
import { useScene } from './colors';
import Dollhouse from './Dollhouse';
import { layoutOf } from './RoomViewer';
import { Skeleton } from './ui';

// The demo's sample room (src/service/roomScan.ts SAMPLE_LAYOUT_URL), named here so this chunk carries no service code.
const SAMPLE_LAYOUT = 'seed/sample-room.layout.json';
/** Most figures drawn: past this a row of people reads as a crowd, and the number is in the caption. */
const MAX_FIGURES = 6;

type Room = { layout: RoomLayout; pin?: [number, number, number]; sample: boolean };

/** The item's own room when it has a scan with a layout the viewer may read, else the labelled sample room. */
async function roomFor(issueKey: string): Promise<Room> {
  const r = await call<{ scan: RoomScan | null }>('getRoomScan', { issueKey });
  const scan = r.ok ? r.data.scan : null;
  if (scan && hasLayout(scan)) {
    try {
      return { layout: await layoutOf(issueKey, scan), pin: scan.pin, sample: scan.source === 'sample' };
    } catch {
      // The layout could not be read: the sample room below still shows where the work happened.
    }
  }
  const res = await fetch(SAMPLE_LAYOUT);
  const parsed = parseLayout(await res.text());
  if ('error' in parsed) throw new Error(parsed.error);
  return { layout: parsed.layout, sample: true };
}

/** The floor's box (x and z) and height, as the dollhouse draws them: the floor outline, else the walls' centres. */
function floorBox(l: RoomLayout) {
  const poly = l.floors.find((f) => f.polygon && f.polygon.length >= 3)?.polygon;
  const pts = poly ?? l.walls.map((w) => [w.transform[12], w.transform[14]]);
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  const y = l.floors[0] ? l.floors[0].transform[13] : Math.min(...l.walls.map((w) => w.transform[13] - w.dimensions[1] / 2));
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y: Number.isFinite(y) ? y : 0 };
}

function Marker({ at, floorY, state }: { at: THREE.Vector3; floorY: number; state: ReplayState }) {
  const S = useScene();
  const color = state === 'proven' ? S.verified : state === 'fixing' ? S.fixing : S.open;
  const h = Math.max(0.05, at.y - floorY);
  return (
    <group>
      <mesh position={at}>
        <sphereGeometry args={[0.09, 20, 14]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={at} scale={1.3}>
        <sphereGeometry args={[0.09, 20, 14]} />
        <meshBasicMaterial color={S.pinRing} side={THREE.BackSide} />
      </mesh>
      <mesh position={[at.x, floorY + h / 2, at.z]}>
        <cylinderGeometry args={[0.008, 0.008, h, 6]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {/* A steady ring on the floor under the spot: it marks the place, it never pulses. */}
      <mesh position={[at.x, floorY + 0.006, at.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.17, 0.21, 40]} />
        <meshBasicMaterial color={color} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** A person, low poly: a tapered body and a head, in the scene's ink. */
function Figure({ x, z, y }: { x: number; z: number; y: number }) {
  const S = useScene();
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 0.6, 0]} castShadow>
        <cylinderGeometry args={[0.09, 0.13, 1.2, 6]} />
        <meshStandardMaterial color={S.select} roughness={0.8} flatShading />
      </mesh>
      <mesh position={[0, 1.36, 0]} castShadow>
        <icosahedronGeometry args={[0.105, 0]} />
        <meshStandardMaterial color={S.select} roughness={0.8} flatShading />
      </mesh>
    </group>
  );
}

/** Where n people stand: in a row beside the spot, 0.42 m apart, kept inside the floor. */
export function crewSpots(n: number, at: { x: number; z: number }, box: { x0: number; x1: number; z0: number; z1: number }): [number, number][] {
  const m = 0.18;
  const clamp = (v: number, a: number, b: number) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)));
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    // Alternate left and right of the spot so the row stays centred on it, stepping back a little each pair.
    const side = k % 2 === 0 ? 1 : -1;
    const step = Math.floor(k / 2) + 1;
    out.push([clamp(at.x + side * 0.42 * step, box.x0 + m, box.x1 - m), clamp(at.z - 0.35 - 0.1 * step, box.z0 + m, box.z1 - m)]);
  }
  return out;
}

/** A step's number drawn once on a small texture, for its frame's corner. */
const numberTextures = new Map<string, THREE.CanvasTexture>();
function numberTexture(n: number, ink: string): THREE.CanvasTexture {
  const k = `${n}|${ink}`;
  let t = numberTextures.get(k);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = ink;
  g.font = '700 44px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 32, 35);
  numberTextures.set(k, (t = new THREE.CanvasTexture(c)));
  return t;
}

/** The wall as a grid of step panels, four to a row; a panel not yet proven hangs this far out in front of its slot. */
const FRAME = { w: 1, h: 0.75, gap: 0.08, cols: 4, pulled: 0.75 };
const slot = (k: number, n: number): [number, number] => {
  const rows = Math.ceil(n / FRAME.cols);
  const col = k % FRAME.cols;
  const row = Math.floor(k / FRAME.cols);
  return [(col - (FRAME.cols - 1) / 2) * (FRAME.w + FRAME.gap), ((rows - 1) / 2 - row) * (FRAME.h + FRAME.gap)];
};

/**
 * One step as a panel of the wall: proven, it carries its photo and sits in its slot; not yet proven, it hangs pulled
 * out in front of the slot as an empty outline in the gate's red; the step at hand is amber. It moves only when its
 * state changes.
 */
function StepFrame({ n, k, of, state, photo, reduced }: { n: number; k: number; of: number; state: 'proven' | 'current' | 'later'; photo?: string; reduced: boolean }) {
  const S = useScene();
  const g = useRef<THREE.Group>(null);
  const invalidate = useThree((t) => t.invalidate);
  const [map, setMap] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!photo || state !== 'proven') return;
    let live = true;
    new THREE.TextureLoader().load(photo, (t) => {
      if (!live) return;
      t.colorSpace = THREE.SRGBColorSpace;
      setMap(t);
      invalidate();
    });
    return () => {
      live = false;
    };
  }, [photo, state]);
  const [x, y] = slot(k, of);
  // Pulled panels stagger a little in depth by column, so their outlines never sit on one line.
  const z = state === 'proven' ? 0 : FRAME.pulled + (k % FRAME.cols) * 0.06;
  useFrame((_, dt) => {
    const o = g.current;
    if (!o) return;
    const d = z - o.position.z;
    if (Math.abs(d) < 0.001) return;
    // About 300 ms to slide into place; reduced motion lands at once.
    o.position.z = reduced ? z : o.position.z + d * (1 - Math.pow(2e-6, Math.min(dt, 0.1)));
    invalidate();
  });
  const edge = state === 'proven' ? S.select : state === 'current' ? S.fixing : S.open;
  return (
    <group ref={g} position={[x, y, z]}>
      <mesh>
        <planeGeometry args={[FRAME.w, FRAME.h]} />
        {/* Keyed, so the photo arriving builds a new material with its map rather than reusing the plain one. */}
        {state === 'proven' ? (
          map ? <meshBasicMaterial key="photo" map={map} side={THREE.DoubleSide} /> : <meshBasicMaterial key="plain" color={S.verified} side={THREE.DoubleSide} />
        ) : (
          <meshBasicMaterial color={state === 'current' ? S.fixing : S.open} transparent opacity={state === 'current' ? 0.18 : 0.04} side={THREE.DoubleSide} depthWrite={false} />
        )}
        <Edges color={edge} threshold={1} />
      </mesh>
      <mesh position={[-FRAME.w / 2 + 0.15, FRAME.h / 2 - 0.15, 0.002]}>
        <planeGeometry args={[0.26, 0.26]} />
        <meshBasicMaterial map={numberTexture(n, state === 'proven' ? '#ffffff' : edge)} transparent depthWrite={false} color={state === 'proven' ? S.select : '#ffffff'} />
      </mesh>
    </group>
  );
}

/**
 * Watch the repair's hero: the wall taken apart, one frame per step of the procedure, photos where the step is proven
 * and hollow red frames where the gate still waits. As the replay plays, each proven frame slides back into the wall.
 * Lazy with this chunk (three.js is already here); no new geometry beyond planes.
 */
export function WallLayers3D({ steps, current, proven, photos, reduced }: { steps: number[]; current: number; proven: number[]; photos: Record<number, string | undefined>; reduced: boolean }) {
  const S = useScene();
  const rows = Math.ceil(steps.length / FRAME.cols);
  return (
    // From the front and to the right, a little above: the panels' faces read, and the gap to the wall shows.
    <Canvas frameloop="demand" dpr={[1, 2]} camera={{ fov: 36, position: [1.3, 0.9, 6.1] }} gl={{ antialias: true, alpha: true }} onCreated={({ camera }) => camera.lookAt(0.15, 0, 0.35)}>
      {/* The wall itself, behind the panels: each slot an empty recess until its step is proven. */}
      <mesh position={[0, 0, -0.03]}>
        <planeGeometry args={[FRAME.cols * (FRAME.w + FRAME.gap) + 0.1, rows * (FRAME.h + FRAME.gap) + 0.1]} />
        <meshBasicMaterial color={S.clear} />
        <Edges color={S.unitEdge} threshold={1} />
      </mesh>
      {steps.map((n, k) => <StepFrame key={n} n={n} k={k} of={steps.length} state={proven.includes(n) ? 'proven' : n === current ? 'current' : 'later'} photo={photos[n]} reduced={reduced} />)}
    </Canvas>
  );
}

export default function Replay3D({ focus, spot, issueKey, state, crew, onRoom }: { focus: string; spot: ReplaySpot; issueKey: string; state: ReplayState; crew: number; onRoom: (r: { sample: boolean }) => void }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true;
    roomFor(focus)
      .then((r) => {
        if (!live) return;
        setRoom(r);
        onRoom({ sample: r.sample });
      })
      .catch(() => live && setErr(true));
    return () => {
      live = false;
    };
  }, [focus]);
  const box = useMemo(() => (room ? floorBox(room.layout) : null), [room]);
  if (err) return <p className="hl-replay-empty" role="alert">The room could not be drawn. The caption below still plays the repair.</p>;
  if (!room || !box) return <Skeleton className="hl-replay-wait" height="100%" />;
  const inset = (a: number, b: number, f: number) => a + 0.15 + Math.max(0, b - a - 0.3) * f;
  // The focus item's own pin when its scan has one; else the plan pin placed on the floor, about wall height.
  const at = issueKey === focus && room.pin ? new THREE.Vector3(...room.pin) : new THREE.Vector3(inset(box.x0, box.x1, spot.x), box.y + 0.9, inset(box.z0, box.z1, spot.y));
  const people = crewSpots(Math.min(crew, MAX_FIGURES), { x: at.x, z: at.z }, box);
  return (
    <div className="hl-room3d-stage dollhouse hl-replay-room" data-testid="replay-room" data-crew={people.length} data-sample={room.sample ? 'yes' : 'no'}>
      <Dollhouse issueKey={issueKey} layout={room.layout} canPin={false} onPin={() => undefined}>
        <Marker at={at} floorY={box.y} state={state} />
        {people.map(([x, z], k) => <Figure key={k} x={x} z={z} y={box.y} />)}
      </Dollhouse>
    </div>
  );
}
