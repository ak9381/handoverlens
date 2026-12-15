// "Watch the repair" on the whole unit: the unit's own plan (src/core/layout.ts, the one FlatPlan draws) as the
// tower's unit pulled out and opened up. The tower's materials, palette, edge lines and light rig (Tower3D.tsx), in a
// dollhouse cutaway: inner walls cut low, edge walls cut low where they face the camera. Every punch item in the unit
// is a marker at its pin; the repaired item's photos stand on the model at the spot in a thin ink frame. It opens on
// the whole unit, then flies to the item; "Whole unit" flies back. Geometry: unitGeometry.ts.
// Lazy chunk: only an opened replay loads three.js.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Edges, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { FlatType } from '@app/core/layout';
import { BASE, BOARD, boardFor, buildWalls, crewAt, furnish, H, outwardOf, SLAB, unitWalls, VIEW, type Board, type Box, type Seg } from './unitGeometry';
import type { ReplayState, ReplayUnitItem } from '@app/core/replay';
import { useScene, type Palette } from './colors';

const FLY_MS = 800;
const FADE_MS = 200;
/** A first look at the whole unit before the camera flies to the item. */
const BEAT_MS = 1500;
const MAX_FIGURES = 6;
const ITEM_EL = THREE.MathUtils.degToRad(32);
const UP = new THREE.Vector3(0, 1, 0);

type Goal = { key: string | null; pos: THREE.Vector3; target: THREE.Vector3; cut?: boolean };
export type UnitModelHook = { project: (key: string) => { x: number; y: number } | null; roomOf: (key: string) => Box | null; target: () => { x: number; z: number }; view: () => string; photoAt: () => { x: number; y: number } | null };

/** A soft dark edge where a wall meets the floor (baked ambient occlusion), drawn once and shared. */
let aoTex: THREE.CanvasTexture | null = null;
function aoTexture(): THREE.CanvasTexture {
  if (aoTex) return aoTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 64; y++) {
    const k = 1 - y / 63;
    g.fillStyle = `rgba(0,0,0,${(k * k * 0.9).toFixed(3)})`;
    g.fillRect(0, y, 4, 1);
  }
  aoTex = new THREE.CanvasTexture(c);
  return aoTex;
}

/** A photo as a texture: cropped to the board's 4:3, at most 1024 px wide, with its sample tag drawn in when it has one. */
function photoTexture(src: string, tag?: string): Promise<THREE.CanvasTexture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const W = 1024;
      const Hh = Math.round((W * BOARD.h) / BOARD.w);
      const c = document.createElement('canvas');
      c.width = W;
      c.height = Hh;
      const g = c.getContext('2d')!;
      const iw = img.naturalWidth || W;
      const ih = img.naturalHeight || Hh;
      const k = Math.max(W / iw, Hh / ih);
      g.fillStyle = '#FFFFFF';
      g.fillRect(0, 0, W, Hh);
      g.drawImage(img, (W - iw * k) / 2, (Hh - ih * k) / 2, iw * k, ih * k);
      if (tag) {
        g.font = `600 40px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
        const tw = g.measureText(tag).width;
        g.fillStyle = 'rgba(30,31,33,0.78)';
        g.fillRect(20, Hh - 80, tw + 36, 60);
        g.fillStyle = '#FFFFFF';
        g.textBaseline = 'middle';
        g.fillText(tag, 38, Hh - 50);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      resolve(tex);
    };
    img.onerror = () => reject(new Error('photo'));
    img.src = src;
  });
}

const PIN_WORD: Record<ReplayState, string> = { open: 'open', fixing: 'being fixed', proven: 'proven' };
const stateColor = (S: Palette, s: ReplayState) => (s === 'proven' ? S.verified : s === 'fixing' ? S.fixing : S.open);

/** Height of the marker's key above the floor: clear of the cut walls. */
const PIN_Y = 1.55;
/** The marker in the model: a small disc on the floor in the state color with a thin ink ring, and a thin ink stem up to its key. */
function Marker({ at, state, S }: { at: THREE.Vector3; state: ReplayState; S: Palette }) {
  return (
    <group position={at}>
      <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.15, 40]} />
        <meshBasicMaterial color={stateColor(S, state)} />
      </mesh>
      <mesh position={[0, 0.009, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.15, 0.18, 40]} />
        <meshBasicMaterial color={S.select} />
      </mesh>
      <mesh position={[0, PIN_Y / 2, 0]}>
        <cylinderGeometry args={[0.009, 0.009, PIN_Y, 6]} />
        <meshBasicMaterial color={S.select} />
      </mesh>
    </group>
  );
}

/** Keeps HTML over the canvas on points of the model as the camera moves (room names and marker keys). */
function Overlay({ at, els, rooms }: { at: Map<string, THREE.Vector3>; els: React.RefObject<Map<string, HTMLElement>>; rooms: boolean }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  const frame = useRef(0);
  useFrame(() => {
    for (const [k, p] of at) {
      const el = els.current?.get(k);
      if (!el) continue;
      v.copy(p).project(camera);
      el.style.visibility = v.z > 1 || (!rooms && k.startsWith('room:')) ? 'hidden' : 'visible';
      el.style.transform = `translate(${(((v.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - v.y) / 2) * size.height).toFixed(1)}px) translate(-50%, -50%)`;
    }
    if (++frame.current % 4 === 0 && els.current) declutter(els.current);
  });
  return null;
}

const hits = (a: DOMRect, b: DOMRect) => a.left < b.right + 2 && a.right > b.left - 2 && a.top < b.bottom + 2 && a.bottom > b.top - 2;
/**
 * Nothing on the model covers anything else: a marker key that meets another marker moves to the disc's left, and
 * goes quiet if it still meets one; a room name under a marker fades out. The marker says more than the room name.
 */
function declutter(els: Map<string, HTMLElement>) {
  const pins = [...els].filter(([k]) => k.startsWith('pin:')).map(([, el]) => el);
  const discs = pins.map((el) => el.querySelector('i')!.getBoundingClientRect());
  const keys: DOMRect[] = [];
  pins.forEach((el, i) => {
    const key = el.querySelector('span');
    if (!key) return;
    const others = [...discs.filter((_, j) => j !== i), ...keys];
    el.classList.remove('flip', 'quiet');
    for (const cls of ['', 'flip', 'quiet']) {
      if (cls) el.classList.add(cls);
      if (cls === 'quiet') break;
      const r = key.getBoundingClientRect();
      if (!others.some((t) => hits(r, t))) {
        keys.push(r);
        break;
      }
      if (cls) el.classList.remove(cls);
    }
  });
  const taken = [...discs, ...keys];
  for (const [k, el] of els) if (k.startsWith('room:')) el.classList.toggle('covered', taken.some((t) => hits(el.getBoundingClientRect(), t)));
}

/** A person, low poly, in the scene's ink. */
function Figure({ x, z, S }: { x: number; z: number; S: Palette }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.6, 0]} castShadow>
        <capsuleGeometry args={[0.085, 0.95, 4, 12]} />
        <meshStandardMaterial color={S.podium} roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.29, 0]} castShadow>
        <sphereGeometry args={[0.095, 16, 12]} />
        <meshStandardMaterial color={S.podium} roughness={0.85} />
      </mesh>
    </group>
  );
}

const toCam = new THREE.Vector3();

/** The photo in a thin ink frame. A new photo fades in over the last one (cut with reduced motion). */
function PhotoBoard({ board, src, tag, reduced, hidden, onOpen, S, onShown }: { board: Board; src?: string; tag?: string; reduced: boolean; hidden: boolean; onOpen: () => void; S: Palette; onShown: (src: string | null) => void }) {
  const cache = useRef(new Map<string, Promise<THREE.CanvasTexture>>());
  const [layers, setLayers] = useState<{ src: string; tex: THREE.CanvasTexture; born: number }[]>([]);
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const group = useRef<THREE.Group>(null);
  useEffect(() => {
    if (!src) {
      setLayers([]);
      onShown(null);
      return;
    }
    let live = true;
    const k = `${src}#${tag ?? ''}`;
    if (!cache.current.has(k)) cache.current.set(k, photoTexture(src, tag));
    cache.current.get(k)!.then(
      (tex) => {
        if (!live) return;
        setLayers((ls) => [...ls.filter((l) => l.src !== src).slice(-1), { src, tex, born: performance.now() }]);
        onShown(src);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [src, tag]);
  // Once the new photo is in, the one under it goes.
  useEffect(() => {
    if (layers.length < 2) return;
    const t = setTimeout(() => setLayers((ls) => ls.slice(-1)), reduced ? 0 : FADE_MS + 40);
    return () => clearTimeout(t);
  }, [layers, reduced]);
  useEffect(() => () => void [...cache.current.values()].forEach((p) => p.then((t) => t.dispose(), () => undefined)), []);
  useFrame(({ camera }) => {
    // Never from behind: on a comeback the board moves to the new item before the camera flies round, and its back
    // is the solid ink frame, a black block over the room (live 15 Dec, HL-50).
    if (group.current) group.current.visible = !hidden && toCam.subVectors(camera.position, board.pos).dot(board.normal) > 0;
    const now = performance.now();
    layers.forEach((l, i) => {
      const m = mats.current[i];
      if (!m) return;
      const top = i === layers.length - 1;
      m.opacity = !top || reduced || layers.length === 1 ? 1 : Math.min(1, (now - l.born) / FADE_MS);
    });
  });
  if (!layers.length) return null;
  const f = BOARD.frame;
  return (
    // Hidden on the whole unit: from across the unit the photo shows its back, and it reads on the item's view.
    <group ref={group} position={board.pos} rotation={[0, board.rotY, 0]} visible={false}>
      <mesh>
        <boxGeometry args={[BOARD.w + 2 * f, BOARD.h + 2 * f, 0.03]} />
        <meshBasicMaterial color={S.select} />
      </mesh>
      {layers.map((l, i) => (
        <mesh
          key={l.src}
          position={[0, 0, 0.0155 + i * 0.001]}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            if (e.delta > 8) return;
            e.stopPropagation();
            onOpen();
          }}
        >
          <planeGeometry args={[BOARD.w, BOARD.h]} />
          <meshBasicMaterial ref={(m) => void (mats.current[i] = m)} map={l.tex} transparent toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** The camera points that must be on screen for a goal, and the fit: as close as the points allow with a margin. */
function fitGoal(camera: THREE.PerspectiveCamera, aspect: number, aim: THREE.Vector3, dir: THREE.Vector3, pts: THREE.Vector3[], margin: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const cam = camera.clone();
  cam.aspect = aspect;
  cam.updateProjectionMatrix();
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
    let [lo, hi] = [1, 80];
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      const b = box(mid);
      if (!b.behind && Math.max(-b.x0, b.x1) <= margin && Math.max(-b.y0, b.y1) <= margin) hi = mid;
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
    target.addScaledVector(right, ((b.x0 + b.x1) / 2) * halfH * aspect).addScaledVector(up, ((b.y0 + b.y1) / 2) * halfH);
  }
  return { pos: target.clone().addScaledVector(dir, search()), target };
}

const dirOf = (az: number, el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));

type Controls = { target: THREE.Vector3; enabled: boolean; update: () => void; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };

/** Flies the camera to a goal over 0.8 s with an ease in and out (a cut with reduced motion). A drag cancels it. */
function Rig({ goal, reduced, onArrive }: { goal: Goal | null; reduced: boolean; onArrive: (key: string | null) => void }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls?: Controls };
  const fly = useRef<{ from: THREE.Vector3; fromT: THREE.Vector3; goal: Goal; t0: number } | null>(null);
  useEffect(() => {
    if (!goal || !controls) return;
    if (reduced || goal.cut) {
      fly.current = null;
      controls.enabled = true;
      camera.position.copy(goal.pos);
      controls.target.copy(goal.target);
      controls.update();
      onArrive(goal.key);
      return;
    }
    fly.current = { from: camera.position.clone(), fromT: controls.target.clone(), goal, t0: performance.now() };
    controls.enabled = false;
  }, [goal, controls]);
  useEffect(() => {
    if (!controls) return;
    const stop = () => {
      if (!fly.current) return;
      fly.current = null;
      controls.enabled = true;
    };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
  }, [controls]);
  useFrame(() => {
    const f = fly.current;
    if (!f || !controls) return;
    const t = Math.min(1, (performance.now() - f.t0) / FLY_MS);
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    camera.position.lerpVectors(f.from, f.goal.pos, e);
    controls.target.lerpVectors(f.fromT, f.goal.target, e);
    controls.update();
    if (t >= 1) {
      fly.current = null;
      controls.enabled = true;
      onArrive(f.goal.key);
    }
  });
  return null;
}

/** Says once when the scene has drawn its second frame (the first one compiles the shaders). */
function FirstFrame({ onDrawn }: { onDrawn: () => void }) {
  const n = useRef(0);
  useFrame(() => {
    if (++n.current === 2) onDrawn();
  });
  return null;
}

/** Which edge walls face the camera (and so are cut low), checked every frame, changed only when it flips. */
function Cutaway({ segs, onCut }: { segs: [number, number][]; onCut: (key: string) => void }) {
  const last = useRef('');
  const dir = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, controls }) => {
    const target = (controls as unknown as Controls | null)?.target ?? new THREE.Vector3();
    dir.copy(camera.position).sub(target).setY(0).normalize();
    const key = segs.map(([x, z]) => ((x || z) && x * dir.x + z * dir.z > 0.2 ? '1' : '0')).join('');
    if (key !== last.current) {
      last.current = key;
      onCut(key);
    }
  });
  return null;
}

/** For the checks: where a marker is on screen, the room it is in, where the camera looks. */
function TestHook({ spots, rooms, t, view, board }: { spots: Map<string, THREE.Vector3>; rooms: Map<string, Box>; t: FlatType; view: string; board?: Board }) {
  const { camera, controls, gl } = useThree() as unknown as { camera: THREE.Camera; controls?: Controls; gl: THREE.WebGLRenderer };
  const viewRef = useRef(view);
  viewRef.current = view;
  const boardRef = useRef(board);
  boardRef.current = board;
  useEffect(() => {
    const w = window as unknown as { __hlUnit3d?: UnitModelHook };
    const screen = (p: THREE.Vector3) => {
      const v = p.project(camera);
      const r = gl.domElement.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    };
    w.__hlUnit3d = {
      project: (key) => {
        const p = spots.get(key);
        return p ? screen(p.clone().setY(PIN_Y)) : null;
      },
      photoAt: () => (boardRef.current ? screen(boardRef.current.pos.clone().addScaledVector(boardRef.current.normal, 0.02)) : null),
      roomOf: (key) => rooms.get(key) ?? null,
      target: () => ({ x: (controls?.target.x ?? 0) + t.w / 2, z: (controls?.target.z ?? 0) + t.d / 2 }),
      view: () => viewRef.current,
    };
    return () => void delete w.__hlUnit3d;
  }, [camera, controls, gl, spots, rooms, t]);
  return null;
}

export type UnitModelProps = {
  type: FlatType;
  items: ReplayUnitItem[];
  /** The marker state of each item at this moment of the replay; null hides an item not raised yet. */
  states: Record<string, ReplayState | null>;
  /** The item the replay is on at this moment (its photo, its crew). */
  current: string;
  crew: number;
  photo?: { src: string; sample: boolean };
  playing: boolean;
  reduced: boolean;
  onPhoto: () => void;
  /** A tapped marker: the screen may replay that item (the camera flies to it either way). */
  onPick?: (issueKey: string) => void;
  /** The replay has moved off its first event (or is playing). */
  started: boolean;
};

export default function UnitModel3D({ type: t, items, states: replayStates, current, crew, photo, playing, reduced, onPhoto, onPick, started }: UnitModelProps) {
  const S = useScene();
  const [view, setView] = useState<'unit' | 'flying' | 'item'>('unit');
  // The whole unit before the replay starts shows every item as it is today; from the first flight in (or once the
  // replay moves) the items on the chain show the moment being replayed, and a comeback not raised yet has no marker.
  const states = view === 'unit' && !started ? {} : replayStates;
  const segs = useMemo(() => unitWalls(t), [t]);
  const [sel, setSel] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [ready, setReady] = useState(false);
  const touched = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);
  const cam = useRef<THREE.PerspectiveCamera | null>(null);

  // Plan metres to the model: the unit centred on the origin, the floor's top at 0.
  const X = (x: number) => x - t.w / 2;
  const Z = (y: number) => y - t.d / 2;
  const roomRect = (room: string) => t.rooms.find((r) => r.room === room);
  const spots = useMemo(() => {
    const m = new Map<string, THREE.Vector3>();
    for (const it of items) {
      const r = roomRect(it.room);
      if (r) m.set(it.issueKey, new THREE.Vector3(X(r.x + r.w * (0.1 + 0.8 * it.x)), 0, Z(r.y + r.h * (0.1 + 0.8 * it.y))));
    }
    return m;
  }, [items, t]);
  const rooms = useMemo(() => {
    const m = new Map<string, Box>();
    for (const it of items) {
      const r = roomRect(it.room);
      if (r) m.set(it.issueKey, { x0: r.x, z0: r.y, x1: r.x + r.w, z1: r.y + r.h });
    }
    return m;
  }, [items, t]);
  const boards = useMemo(() => {
    const m = new Map<string, Board>();
    for (const it of items) {
      const r = roomRect(it.room);
      const p = spots.get(it.issueKey);
      if (r && p) m.set(it.issueKey, boardFor(r, p.x + t.w / 2, p.z + t.d / 2, t));
    }
    return m;
  }, [items, spots, t]);

  // The opening view: the whole unit, three-quarter from the front, fitted to the stage.
  const unitGoal = (aspect: number, c: THREE.PerspectiveCamera): Goal => {
    const target = new THREE.Vector3(0, 0, 0);
    const pts: THREE.Vector3[] = [];
    for (const x of [-t.w / 2 - 0.25, t.w / 2 + 0.25]) for (const z of [-t.d / 2 - 0.25, t.d / 2 + 0.25]) for (const y of [-SLAB - BASE, H]) pts.push(new THREE.Vector3(x, y, z));
    return { key: null, ...fitGoal(c, aspect, target, dirOf(VIEW.az, VIEW.el), pts, 0.94) };
  };
  // An item: the camera faces the photo's wall from inside the room, the pin and the photo both in view.
  const itemGoal = (key: string, aspect: number, c: THREE.PerspectiveCamera): Goal | null => {
    const p = spots.get(key);
    const b = boards.get(key);
    if (!p || !b) return null;
    const target = p.clone().setY(0.7).lerp(b.pos, 0.5);
    const az = Math.atan2(b.normal.x, b.normal.z);
    const pts = [p.clone(), p.clone().setY(1.5)];
    const right = new THREE.Vector3(Math.cos(b.rotY), 0, -Math.sin(b.rotY));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) pts.push(b.pos.clone().addScaledVector(right, (sx * BOARD.w) / 2).addScaledVector(UP, (sy * BOARD.h) / 2));
    return { key, ...fitGoal(c, aspect, target, dirOf(az, ITEM_EL), pts, 0.78) };
  };
  const [goal, setGoal] = useState<Goal | null>(null);
  const aspect = size.w / Math.max(1, size.h);
  // Timers and handlers read these, never a value from an older render.
  const live = useRef({ aspect, current, sel });
  live.current = { aspect, current, sel };
  const go = (key: string | null) => {
    if (!cam.current) return;
    const a = live.current.aspect;
    const g = key ? itemGoal(key, a, cam.current) : unitGoal(a, cam.current);
    if (!g) return;
    setSel(key);
    setView('flying');
    setGoal(g);
  };
  // Opens on the whole unit; a beat after the first frame is on screen the camera flies to the item (unless the
  // person already took over).
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!drawn) return;
    const k = setTimeout(() => !touched.current && live.current.current && go(live.current.current), BEAT_MS);
    return () => clearTimeout(k);
  }, [drawn]);
  // Play from the whole unit flies in.
  useEffect(() => {
    if (playing && live.current.sel === null) go(current);
  }, [playing]);
  // On the item, the replay moving on to another item of the chain (the comeback) takes the camera with it.
  useEffect(() => {
    if (sel !== null && sel in replayStates && sel !== current) go(current);
  }, [current]);
  // A new stage size refits the view it is on, without a flight.
  useEffect(() => {
    if (!cam.current || size.w <= 1) return;
    const g = sel ? itemGoal(sel, aspect, cam.current) : unitGoal(aspect, cam.current);
    if (g) setGoal({ ...g, cut: true });
  }, [size.w, size.h, ready]);

  // The tower's own materials: walls in the slab white with the mullion edge line, floors in its room colors.
  const floorOf = (room: string) => (/balcony|terrace|patio/i.test(room) ? S.plaza : /bath|kitchen|laundry/i.test(room) ? S.tile : S.roomFloor);
  const mats = useMemo(() => {
    const m = {
      wall: new THREE.MeshStandardMaterial({ color: S.slab, roughness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: S.glass, roughness: 0.18, metalness: 0.15, transparent: true, opacity: 0.55, depthWrite: false }),
      ao: new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: aoTexture(), transparent: true, opacity: 0.22, depthWrite: false }),
    };
    return m;
  }, [S]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const pieces = useMemo(() => furnish(t), [t]);
  const tone = { fixture: S.mullion, bed: S.slab, sofa: S.trunk, wood: S.core };
  // The outward side of each wall on the unit's edge (0 for an inner wall); a wall whose outside faces the camera is cut low.
  const outward = (sg: Seg) => outwardOf(t, sg);
  const [cut, setCut] = useState('');
  const walls = useMemo(() => buildWalls(t, segs, cut), [t, segs, cut]);
  useEffect(() => () => Object.values(walls).forEach((g) => g?.dispose()), [walls]);

  // The item the replay is on: its photo board and crew.
  const curSpot = spots.get(current);
  const curBoard = boards.get(current);
  const curRoom = rooms.get(current);
  const people = curSpot && curRoom && curBoard ? crewAt(Math.min(crew, MAX_FIGURES), curSpot, curBoard, { x0: X(curRoom.x0), x1: X(curRoom.x1), z0: Z(curRoom.z0), z1: Z(curRoom.z1) }) : [];
  const visible = items.filter((it) => spots.has(it.issueKey) && (states[it.issueKey] ?? (it.issueKey in states ? null : it.state)) !== null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Where each HTML tag sits on the model: a room name on its floor, a marker key at the top of its stem.
  const els = useRef(new Map<string, HTMLElement>());
  const anchors = useMemo(() => {
    const m = new Map<string, THREE.Vector3>();
    for (const r of t.rooms) m.set(`room:${r.room}`, new THREE.Vector3(X(r.x + r.w / 2), 0.15, Z(r.y + r.h / 2)));
    for (const [k, p] of spots) m.set(`pin:${k}`, p.clone().setY(PIN_Y));
    return m;
  }, [t, spots]);
  const tgt = goal?.target;
  return (
    <div
      ref={wrap}
      className="hl-replay-room hl-unit3d"
      data-testid="replay-room"
      data-model="unit"
      data-drawn={drawn ? 'yes' : undefined}
      data-view={view}
      data-selected={sel ?? ''}
      data-markers={visible.length}
      data-crew={people.length}
      data-photo={shown ?? ''}
      data-target={tgt ? `${(tgt.x + t.w / 2).toFixed(2)},${(tgt.z + t.d / 2).toFixed(2)}` : ''}
      onPointerDown={() => (touched.current = true)}
      onWheel={() => (touched.current = true)}
    >
      <Canvas
        shadows
        dpr={[1, 1.75]}
        camera={{ fov: 34, near: 0.1, far: 300, position: [0, 20, 20] }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ camera, size: sz }) => {
          cam.current = camera as THREE.PerspectiveCamera;
          setReady(true);
          const g = unitGoal(sz.width / Math.max(1, sz.height), cam.current);
          camera.position.copy(g.pos);
          camera.lookAt(g.target);
        }}
      >
        {/* The tower's light rig and site, scaled to one unit: the same sky, sun, fill and ground. */}
        <fog attach="fog" args={[S.sky, 40, 110]} />
        <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemi]} />
        <directionalLight position={[6, 11, 4]} intensity={S.sun} castShadow shadow-mapSize={[1024, 1024]} shadow-radius={4} shadow-camera-left={-12} shadow-camera-right={12} shadow-camera-top={12} shadow-camera-bottom={-12} shadow-bias={-0.0004} />
        <directionalLight position={[-5, 4, -3]} intensity={S.fill} />
        <mesh position={[0, -SLAB - BASE - 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[60, 64]} />
          <meshStandardMaterial color={S.ground} roughness={1} />
        </mesh>
        {/* The floor slab, as each floor of the tower has, then a floor per room on it. */}
        <mesh position={[0, -SLAB - BASE / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[t.w + 0.4, BASE, t.d + 0.4]} />
          <meshStandardMaterial color={S.slab} roughness={0.85} />
          <Edges color={S.mullion} threshold={20} />
        </mesh>
        {t.rooms.map((r) => (
          <mesh key={r.room} position={[X(r.x + r.w / 2), -SLAB / 2, Z(r.y + r.h / 2)]} receiveShadow>
            <boxGeometry args={[r.w - 0.04, SLAB, r.h - 0.04]} />
            <meshStandardMaterial color={floorOf(r.room)} roughness={1} />
          </mesh>
        ))}
        {/* Every wall, pane and fin of one kind is one merged mesh: a few draw calls, so the first frame is quick. */}
        <mesh geometry={walls.wall} material={mats.wall} castShadow receiveShadow />
        <lineSegments geometry={walls.edges}>
          <lineBasicMaterial color={S.mullion} />
        </lineSegments>
        {walls.glass && <mesh geometry={walls.glass} material={mats.glass} />}
        {walls.fins && (
          <mesh geometry={walls.fins}>
            <meshStandardMaterial color={S.mullion} roughness={0.6} />
          </mesh>
        )}
        {walls.ao && <mesh geometry={walls.ao} material={mats.ao} />}
        {pieces.map((f, i) => (
          <RoundedBox key={i} args={[f.w, f.h, f.d]} radius={Math.min(0.06, f.h * 0.2)} smoothness={4} position={[X(f.x), f.h / 2, Z(f.z)]} castShadow receiveShadow>
            <meshStandardMaterial color={tone[f.tone]} roughness={0.62} />
          </RoundedBox>
        ))}
        <Cutaway segs={segs.map(outward)} onCut={setCut} />
        <FirstFrame onDrawn={() => setDrawn(true)} />
        {visible.map((it) => (
          <Marker key={it.issueKey} at={spots.get(it.issueKey)!} state={(states[it.issueKey] ?? it.state) as ReplayState} S={S} />
        ))}
        {people.map(([x, z], k) => <Figure key={k} x={x} z={z} S={S} />)}
        {curBoard && <PhotoBoard board={curBoard} src={photo?.src} tag={photo?.sample ? 'AI sample photo' : undefined} reduced={reduced} hidden={sel === null} onOpen={onPhoto} S={S} onShown={setShown} />}
        <OrbitControls makeDefault enableDamping enablePan={false} minPolarAngle={0.25} maxPolarAngle={1.2} minDistance={2.5} maxDistance={Math.max(t.w, t.d) * 4} />
        <Rig
          goal={goal}
          reduced={reduced}
          onArrive={(k) => {
            setView(k ? 'item' : 'unit');
          }}
        />
        <TestHook spots={spots} rooms={rooms} t={t} view={view} board={shown ? curBoard : undefined} />
        <Overlay at={anchors} els={els} rooms={view === 'unit'} />
      </Canvas>
      {/* Room names as the tower labels them, and each marker's key: HTML on the model, so a marker is a button. */}
      {t.rooms.map((r) => (
        <span key={r.room} ref={(el) => void (el ? els.current.set(`room:${r.room}`, el) : els.current.delete(`room:${r.room}`))} className="hl-roomlabel hl-u3d-tag" aria-hidden="true">{r.room}</span>
      ))}
      {visible.map((it) => {
        const st = (states[it.issueKey] ?? it.state) as ReplayState;
        return (
          <button
            key={it.issueKey}
            type="button"
            ref={(el) => void (el ? els.current.set(`pin:${it.issueKey}`, el) : els.current.delete(`pin:${it.issueKey}`))}
            className={`hl-u3d-tag hl-u3d-pin ${st}`}
            aria-pressed={sel === it.issueKey}
            aria-label={`${it.issueKey} ${PIN_WORD[st]}, ${it.room}`}
            data-testid={`unit-pin-${it.issueKey}`}
            onClick={() => {
              touched.current = true;
              go(it.issueKey);
              onPick?.(it.issueKey);
            }}
          >
            <i aria-hidden="true" />
            <span>{it.issueKey}</span>
          </button>
        );
      })}
      {view !== 'unit' && (
        <button type="button" className="hl-btn hl-replay-whole" onClick={() => { touched.current = true; go(null); }} data-testid="replay-whole">
          Whole unit
        </button>
      )}
    </div>
  );
}
