// A unit type's plan image (a drawing the builder exported as PNG or JPEG). The browser downscales it to 1600 px
// and sends one data URL; Forge's invoke request limit is 500 KB, so the server takes up to 460,000 characters.
// A KVS value holds at most 240 KiB, so the image is stored in chunks with the photo storage (putPhoto/getPhoto).
import type { PlanImageRef, Settings, Store } from './ports';
import { DEMO_PLAN_TYPES } from '../seed/demoPlan';

export const PLAN_MAX_CHARS = 460_000;
const CHUNK = 200_000;
const PLAN_URL = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;

/** JPEG or PNG only, checked by the file's first bytes as well as its label. */
export function isPlanImage(dataUrl: string): boolean {
  if (!PLAN_URL.test(dataUrl)) return false;
  const head = atob(dataUrl.slice(dataUrl.indexOf(',') + 1, dataUrl.indexOf(',') + 17));
  const b = [...head].map((c) => c.charCodeAt(0));
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return jpeg || png;
}

export async function putPlanImage(store: Store, key: string, dataUrl: string): Promise<number> {
  const chunks = Math.max(1, Math.ceil(dataUrl.length / CHUNK));
  for (let i = 0; i < chunks; i++) await store.putPhoto(`${key}/${i}`, dataUrl.slice(i * CHUNK, (i + 1) * CHUNK));
  return chunks;
}

export async function readPlanImage(store: Store, ref: PlanImageRef): Promise<string | undefined> {
  const parts = await Promise.all(Array.from({ length: ref.chunks }, (_, i) => store.getPhoto(`${ref.key}/${i}`)));
  return parts.every((p) => p) ? parts.join('') : undefined;
}

/** Plan images by unit type: the property's own, or the demo's drawn illustration when no property is set up. */
export function planRefs(s: Settings): Record<string, PlanImageRef> {
  if (s.property) return s.plans ?? {};
  // Both demo types are drawn, so the hero unit (Type B) shows the same detailed plan as Type A.
  return Object.fromEntries(DEMO_PLAN_TYPES.map((t) => [t, { key: 'demo', chunks: 0, at: '', illustration: true }]));
}
