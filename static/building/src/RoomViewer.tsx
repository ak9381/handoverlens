// Room in 3D viewer: its own lazily loaded chunk (three's loaders and the canvas), so the panel opens as fast as before.
// Two views when the room has a RoomPlan layout (iPhone scans, the demo's sample room): Dollhouse (default, ./Dollhouse)
// and Scan. Scan shows a GLB (points or mesh) or a PLY (points or mesh, Gaussian splat colours from f_dc_*), fits the
// camera to it and orbits. In both, a tap places the red pin, saved in the model's own coordinates.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { base64ToBytes, hasLayout, modelProblem, splatColours, type RoomScan } from '@app/core/roomScan';
import { parseLayout, type RoomLayout } from '@app/core/roomLayout';
import { call } from './api';
import { Spinner } from './ui';
import Dollhouse from './Dollhouse';
import { isTap, PinLabel, round3 } from './RoomPin';
import { palette, useScene } from './colors';
import { dprCap } from './webgl';

type Loaded = { root: THREE.Group; radius: number; center: THREE.Vector3 };
type Mode = 'dollhouse' | 'scan';
type Props = { issueKey: string; scan: RoomScan; canPin: boolean; onPin: (pin: [number, number, number]) => void };

/** The last file read, so switching Dollhouse and Scan back and forth does not fetch a big scan again. */
let lastFile: { key: string; bytes: Promise<ArrayBuffer> } | null = null;
function cachedBytes(issueKey: string, scan: RoomScan): Promise<ArrayBuffer> {
  const key = [issueKey, scan.attachmentId ?? scan.sampleUrl, scan.at].join('|');
  if (lastFile?.key !== key) {
    const bytes = modelBytes(issueKey, scan);
    bytes.catch(() => (lastFile = null));
    lastFile = { key, bytes };
  }
  return lastFile.bytes;
}

/** The file's bytes: the shipped sample from the app's own files, anything else from the Jira attachment in parts. */
async function modelBytes(issueKey: string, scan: RoomScan): Promise<ArrayBuffer> {
  if (!scan.attachmentId && scan.sampleUrl) {
    const r = await fetch(scan.sampleUrl);
    if (!r.ok) throw new Error('The Skyline room is missing.');
    return r.arrayBuffer();
  }
  const parts: string[] = [];
  for (let part = 0, total = 1; part < total && part < 8; part++) {
    const r = await call<{ data: string; parts: number }>('getRoomScanModel', { issueKey, part });
    if (!r.ok) throw new Error(r.error.message);
    parts.push(r.data.data);
    total = r.data.parts;
  }
  const bytes = base64ToBytes(parts.join(''));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** The layout for the dollhouse: the sample's from the app's own files, an iPhone scan's from the work item (one call). */
export async function layoutOf(issueKey: string, scan: RoomScan): Promise<RoomLayout> {
  let text: string;
  if (!scan.layoutAttachmentId && scan.sampleLayoutUrl) {
    const r = await fetch(scan.sampleLayoutUrl);
    if (!r.ok) throw new Error('The Skyline room layout is missing.');
    text = await r.text();
  } else {
    const r = await call<{ layout: RoomLayout }>('getRoomScanLayout', { issueKey });
    if (!r.ok) throw new Error(r.error.message);
    text = JSON.stringify(r.data.layout);
  }
  const parsed = parseLayout(text);
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.layout;
}

// A unit multiplier leaves scan colours as captured; a scan without colours takes the scene's edge grey.
const ONE = new THREE.Color(1, 1, 1);
const pointsMaterial = (colours: boolean) => new THREE.PointsMaterial({ size: 1, vertexColors: colours, color: colours ? ONE : palette().unitEdge, sizeAttenuation: true, toneMapped: false });

async function buildRoom(buf: ArrayBuffer, scan: RoomScan): Promise<Loaded> {
  // The same header check the server runs, again here: the loaders must never see counts the bytes can't back.
  if (modelProblem(new Uint8Array(buf))) throw new Error('This 3D file could not be shown.');
  const root = new THREE.Group();
  if (scan.format === 'glb') {
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    gltf.scene.updateMatrixWorld(true);
    if (scan.source === 'video') {
      // VGGT's GLB holds the fused points and a cone per camera: keep only the points.
      gltf.scene.traverse((o) => {
        const p = o as THREE.Points;
        if (!p.isPoints) return;
        const g = p.geometry.clone();
        g.applyMatrix4(p.matrixWorld);
        root.add(new THREE.Points(g, pointsMaterial(!!g.getAttribute('color'))));
      });
    } else {
      gltf.scene.traverse((o) => {
        const p = o as THREE.Points;
        if (p.isPoints) p.material = pointsMaterial(!!p.geometry.getAttribute('color'));
      });
      root.add(gltf.scene);
    }
  } else {
    const loader = new PLYLoader();
    loader.setCustomPropertyNameMapping({ f_dc: ['f_dc_0', 'f_dc_1', 'f_dc_2'] });
    const g = loader.parse(buf);
    const dc = g.getAttribute('f_dc');
    if (!g.getAttribute('color') && dc) {
      const c = splatColours(dc.array as Float32Array);
      if (c) {
        const lin = new THREE.Color();
        for (let i = 0; i < c.length; i += 3) {
          lin.setRGB(c[i], c[i + 1], c[i + 2], THREE.SRGBColorSpace);
          c[i] = lin.r;
          c[i + 1] = lin.g;
          c[i + 2] = lin.b;
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      }
    }
    if (dc) g.deleteAttribute('f_dc');
    const colours = !!g.getAttribute('color');
    if (g.index) {
      g.computeVertexNormals();
      root.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: colours, color: colours ? ONE : palette().glass, side: THREE.DoubleSide })));
    } else root.add(new THREE.Points(g, pointsMaterial(colours)));
  }
  // VGGT works in OpenCV camera axes (y down, z forward): turn it over so up is up.
  if (scan.source === 'video') root.rotation.x = Math.PI;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(sphere.radius, 1e-3);
  // Point size from the room's size (whatever the units), so dense and sparse scans both read.
  root.traverse((o) => {
    const p = o as THREE.Points;
    if (p.isPoints) (p.material as THREE.PointsMaterial).size = radius / 85;
  });
  return { root, radius, center: sphere.center };
}

function Fit({ center, radius }: { center: THREE.Vector3; radius: number }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls?: { target: THREE.Vector3; update(): void } };
  useEffect(() => {
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.78;
    camera.position.copy(center).add(new THREE.Vector3(0.3, 0.38, 1).normalize().multiplyScalar(dist));
    camera.near = radius / 200;
    camera.far = radius * 50;
    camera.updateProjectionMatrix();
    camera.lookAt(center);
    if (controls) {
      controls.target.copy(center);
      controls.update();
    }
  }, [camera, controls, center, radius]);
  return null;
}

/** The Scan view: the 3D file itself as points or a mesh. */
function ScanView({ issueKey, scan, canPin, onPin }: Props) {
  const [room, setRoom] = useState<Loaded | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const label = useRef<HTMLSpanElement>(null);
  const S = useScene();

  useEffect(() => {
    let live = true;
    setRoom(null);
    setErr(null);
    cachedBytes(issueKey, scan)
      .then((b) => buildRoom(b.slice(0), scan))
      .then((r) => live && setRoom(r))
      .catch((e) => live && setErr(e instanceof Error && e.message ? e.message : 'The 3D file could not be shown.'));
    return () => {
      live = false;
    };
    // A new file (attachment or sample) means a new room; a moved pin does not.
  }, [issueKey, scan.attachmentId, scan.sampleUrl, scan.at]);

  // The pin lives in the room's own coordinates, so it turns with the room.
  const pinAt = useMemo(() => (scan.pin ? new THREE.Vector3(...scan.pin) : null), [scan.pin]);

  if (err) return <div className="hl-room3d-empty" role="alert">{err}</div>;
  if (!room) return <div className="hl-room3d-empty"><Spinner /></div>;

  const tap = (e: ThreeEvent<MouseEvent>) => {
    if (!canPin || !e.point || !isTap(down.current, e.nativeEvent)) return;
    e.stopPropagation();
    onPin(round3(room.root.worldToLocal(e.point.clone())));
  };

  return (
    <>
      <Canvas
        flat
        data-testid="room3d-canvas"
        dpr={dprCap()}
        camera={{ fov: 50 }}
        gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }}
        raycaster={{ params: { Points: { threshold: room.radius / 60 }, Mesh: {}, Line: { threshold: 1 }, LOD: {}, Sprite: {} } }}
        onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      >
        <ambientLight intensity={1.4} />
        <directionalLight position={[3, 6, 4]} intensity={1.2} />
        <primitive object={room.root} onClick={tap}>
          {pinAt && (
            <mesh position={pinAt}>
              <sphereGeometry args={[room.radius / 32, 16, 12]} />
              <meshBasicMaterial color={S.pin} />
            </mesh>
          )}
        </primitive>
        <OrbitControls makeDefault enableDamping />
        <Fit center={room.center} radius={room.radius} />
        <PinLabel root={room.root} at={pinAt} label={label} />
      </Canvas>
      {pinAt && <span ref={label} className="hl-room3d-pin" data-testid="room3d-pin">{issueKey}</span>}
    </>
  );
}

export default function RoomViewer(props: Props) {
  const { issueKey, scan } = props;
  const withLayout = hasLayout(scan);
  const [mode, setMode] = useState<Mode>(withLayout ? 'dollhouse' : 'scan');
  const [layout, setLayout] = useState<RoomLayout | null>(null);
  const [layoutErr, setLayoutErr] = useState(false);

  useEffect(() => {
    let live = true;
    setLayout(null);
    setLayoutErr(false);
    setMode(withLayout ? 'dollhouse' : 'scan');
    if (withLayout) {
      layoutOf(issueKey, scan)
        .then((l) => live && setLayout(l))
        .catch(() => {
          // No dollhouse then: the scan view still shows the room.
          if (!live) return;
          setLayoutErr(true);
          setMode('scan');
        });
    }
    return () => {
      live = false;
    };
  }, [issueKey, withLayout, scan.layoutAttachmentId, scan.sampleLayoutUrl, scan.at]);

  const toggle = withLayout && !layoutErr;
  return (
    <div className={`hl-room3d-stage ${mode}`} data-mode={mode}>
      {mode === 'dollhouse' ? (
        layout ? <Dollhouse issueKey={issueKey} layout={layout} pin={scan.pin} canPin={props.canPin} onPin={props.onPin} /> : <div className="hl-room3d-empty"><Spinner /></div>
      ) : (
        <ScanView {...props} />
      )}
      {toggle && (
        <div className="hl-room3d-modes" role="group" aria-label="View">
          {(['dollhouse', 'scan'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} data-testid={`room3d-mode-${m}`} onClick={() => setMode(m)}>
              {m === 'dollhouse' ? 'Dollhouse' : 'Scan'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
