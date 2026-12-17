// Scene colors for the 3D block model and the room viewer. WebGL materials can't read CSS, so the palette is read
// from the --scene-* tokens in styles/tokens.css at first use and again on a theme change. Everything that is not a
// state stays a quiet neutral, so the only color in the scene is a status. Color always comes with a word in the UI.
import { useMemo, useSyncExternalStore } from 'react';
import type { UnitTone } from '@app/core/unitTone';

export type Palette = {
  sky: string; ground: string; plaza: string; road: string; roadLine: string;
  tree: string; treeDark: string; trunk: string;
  neighbour: string; slab: string; podium: string; core: string; glass: string; mullion: string;
  wall: string; roomFloor: string; tile: string; roomSnag: string;
  open: string; fixing: string; verified: string;
  /** A unit with no punch items (white), and the thin edge that keeps it readable on the gray ground. */
  clear: string; unitEdge: string;
  hover: string; select: string;
  /** Hemisphere light: sky color, ground bounce and strength. */
  hemiSky: string; hemiGround: string; hemi: number;
  /** Strength of the sun and of the fill light opposite it. */
  sun: number; fill: number;
  /** The room viewer's pin (refused red) and the ring that keeps it readable on any floor. */
  pin: string; pinRing: string;
  /** The contact shadow and the baked dark edge where a wall meets the floor. */
  shade: string;
  /** A unit that does not match the selection, the floor or the filter: its face and its edge line (tokens.css). */
  ghost: number; ghostEdge: number; solid: number;
};

type ColorKey = Exclude<keyof Palette, 'hemi' | 'sun' | 'fill' | 'ghost' | 'ghostEdge' | 'solid'>;
/** The token each scene color reads. Site dressing with no token of its own takes the nearest scene tone. */
const TOKEN: Record<ColorKey, string> = {
  sky: '--scene-sky', ground: '--scene-ground', plaza: '--scene-ground', road: '--scene-tile', roadLine: '--scene-sky',
  tree: '--scene-core', treeDark: '--scene-glass', trunk: '--scene-glass', neighbour: '--scene-slab',
  slab: '--scene-slab', podium: '--scene-podium', core: '--scene-core', glass: '--scene-glass', mullion: '--scene-mullion',
  wall: '--scene-wall', roomFloor: '--scene-roomFloor', tile: '--scene-tile', roomSnag: '--hl-open-soft',
  open: '--scene-open', fixing: '--scene-fixing', verified: '--scene-verified', clear: '--scene-clear',
  unitEdge: '--scene-unitEdge', hover: '--scene-hover', select: '--scene-select',
  hemiSky: '--scene-hemiSky', hemiGround: '--scene-hemiGround', pin: '--scene-pin', pinRing: '--scene-pinRing', shade: '--scene-shade',
};
/** Light strengths are not colors, so they stay here: dark paper needs more light to keep the walls readable. */
const LIGHTS = { light: { hemi: 0.85, sun: 1.6, fill: 0.35 }, dark: { hemi: 4.2, sun: 1.7, fill: 1.6 } } as const;
export type SceneMode = keyof typeof LIGHTS;

let cached: { mode: SceneMode; p: Palette } | null = null;
/** The palette for a theme, read from the page's tokens once per theme. */
export function palette(mode: SceneMode = sceneMode()): Palette {
  if (cached?.mode === mode) return cached.p;
  const css = typeof document === 'undefined' ? null : getComputedStyle(document.documentElement);
  const colors = Object.fromEntries(Object.entries(TOKEN).map(([k, t]) => [k, css?.getPropertyValue(t).trim() ?? ''])) as Record<ColorKey, string>;
  const num = (t: string, d: number) => { const n = parseFloat(css?.getPropertyValue(t) ?? ''); return Number.isFinite(n) ? n : d; };
  const p = { ...colors, ...LIGHTS[mode], ghost: num('--scene-ghost-opacity', 0.08), ghostEdge: num('--scene-ghost-edge-opacity', 0.8), solid: num('--scene-solid-opacity', 0.92) };
  // An empty read means the tokens are not on the page yet; do not keep it.
  if (colors.sky) cached = { mode, p };
  return p;
}

const prefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

/**
 * The theme the page is in: Jira sets html[data-color-mode] through Forge theming (and ?theme= does in mock mode);
 * without it the CSS fallbacks follow the system setting, and so does the scene.
 */
export function sceneMode(): SceneMode {
  const set = typeof document === 'undefined' ? undefined : document.documentElement.dataset.colorMode;
  if (set === 'dark' || set === 'light') return set;
  return prefersDark() ? 'dark' : 'light';
}

// One observer for every mesh that reads the palette, started with the first reader.
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!stop) {
    const tell = () => listeners.forEach((l) => l());
    const seen = new MutationObserver(tell);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', tell);
    stop = () => {
      seen.disconnect();
      mq.removeEventListener('change', tell);
    };
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && stop) {
      stop();
      stop = null;
    }
  };
}

/** 'light' or 'dark', and a re-render when Jira's theme changes. */
export const useSceneMode = (): SceneMode => useSyncExternalStore(subscribe, sceneMode, () => 'light');
/** The palette for the theme the page is in. */
export const useScene = (): Palette => {
  const mode = useSceneMode();
  return useMemo(() => palette(mode), [mode]);
};

export type Bucket = 'none' | 'open' | 'fixing' | 'verified';
export const bucketColor = (b: Bucket, s: Palette) => (b === 'open' ? s.open : b === 'fixing' ? s.fixing : b === 'verified' ? s.verified : s.glass);
export const BUCKET_LABEL: Record<Bucket, string> = { none: 'No items', open: 'Open', fixing: 'Being fixed', verified: 'Proven' };

/** The dashboard tower's four unit colors: white, green, yellow, red (src/core/unitTone.ts says which). */
export const toneColor = (t: UnitTone, s: Palette) => (t === 'many' ? s.open : t === 'some' ? s.fixing : t === 'fixed' ? s.verified : s.clear);
