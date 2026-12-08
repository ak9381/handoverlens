// The punch item's red pin in the 3D room, shared by the Scan and Dollhouse views (same coordinates in both).
import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/** Keeps the pin's label (plain HTML over the canvas) on the pin as the room turns. */
export function PinLabel({ root, at, label }: { root: THREE.Object3D; at: THREE.Vector3 | null; label: React.RefObject<HTMLSpanElement | null> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const el = label.current;
    if (!el) return;
    if (!at) {
      el.style.display = 'none';
      return;
    }
    v.copy(at);
    root.localToWorld(v);
    v.project(camera);
    el.style.display = v.z > 1 ? 'none' : 'block';
    el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -150%)`;
  });
  return null;
}

/** A still tap places the pin; a drag only turns the room. */
export const isTap = (down: { x: number; y: number } | null, e: { clientX: number; clientY: number }) => !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 6;

export const round3 = (v: THREE.Vector3) => [v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000) as [number, number, number];
