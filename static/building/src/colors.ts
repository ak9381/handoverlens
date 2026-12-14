// Scene colors for the 3D block model and the room viewer. WebGL materials can't read CSS tokens, so the palettes
// live here: neutral gray and ink for light, charcoal for dark, with the same three state hues as the solid state tokens in
// styles.css (--hl-open, --hl-fixing, --hl-verified). Everything that is not a state stays a quiet neutral, so the
// only color in the scene is a status. Color always comes with a word in the UI.
import { useSyncExternalStore } from 'react';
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
};

const LIGHT: Palette = {
  sky: '#EEEEEE',
  ground: '#D9D9D9',
  plaza: '#E1E1E1',
  road: '#CDCDCD',
  roadLine: '#EEEEEE',
  tree: '#C2C2C2',
  treeDark: '#B2B2B2',
  trunk: '#A6A6A6',
  neighbour: '#E3E3E3',
  slab: '#E9E9E9',
  podium: '#858585',
  core: '#D4D4D4',
  glass: '#C9CDD1',
  mullion: '#F2F2F2',
  wall: '#1E1F21',
  roomFloor: '#EAEAEA',
  tile: '#DCDCDC',
  roomSnag: '#F5DCD8',
  open: '#B3261E',
  fixing: '#C98A0B',
  verified: '#2F6B45',
  clear: '#FAFAFA',
  unitEdge: '#8C8C8C',
  hover: '#FAFAFA',
  select: '#1E1F21',
  hemiSky: '#FAFAFA',
  hemiGround: '#D0D0D0',
  hemi: 0.85,
  sun: 1.6,
  fill: 0.35,
  pin: '#B3261E',
  pinRing: '#F2F2F2',
};

const DARK: Palette = {
  sky: '#141311',
  ground: '#1C1B18',
  plaza: '#252420',
  road: '#181715',
  roadLine: '#36342F',
  tree: '#56604F',
  treeDark: '#475041',
  trunk: '#5E5A52',
  neighbour: '#36342F',
  slab: '#77736A',
  podium: '#45423C',
  core: '#5E5A52',
  glass: '#8A949C',
  mullion: '#B3AEA3',
  wall: '#E9E5DC',
  roomFloor: '#36342F',
  tile: '#45423C',
  roomSnag: '#3D2220',
  open: '#E5776D',
  fixing: '#E0B04A',
  verified: '#7CC096',
  clear: '#E6E6E6',
  unitEdge: '#5A5A5A',
  hover: '#E9E5DC',
  select: '#E9E5DC',
  hemiSky: '#E9E5DC',
  hemiGround: '#5E5A52',
  hemi: 1.35,
  sun: 1.7,
  fill: 0.45,
  pin: '#E5776D',
  pinRing: '#141311',
};

/** The light palette. Kept under its old name for code that only needs a fixed color. */
export const SCENE = LIGHT;
export const PALETTES = { light: LIGHT, dark: DARK } as const;
export type SceneMode = keyof typeof PALETTES;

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
export const useScene = (): Palette => PALETTES[useSceneMode()];

export type Bucket = 'none' | 'open' | 'fixing' | 'verified';
export const bucketColor = (b: Bucket, s: Palette = SCENE) => (b === 'open' ? s.open : b === 'fixing' ? s.fixing : b === 'verified' ? s.verified : s.glass);
export const BUCKET_LABEL: Record<Bucket, string> = { none: 'No items', open: 'Open', fixing: 'Being fixed', verified: 'Proven' };

/** The dashboard tower's four unit colors: white, green, yellow, red (src/core/unitTone.ts says which). */
export const toneColor = (t: UnitTone, s: Palette = SCENE) => (t === 'many' ? s.open : t === 'some' ? s.fixing : t === 'fixed' ? s.verified : s.clear);
