// Scene colours for the 3D block model and the room viewer. WebGL materials can't read CSS tokens, so the palettes
// live here: one for light Jira and one for dark, with the same three state hues as the solid state tokens in
// styles.css (--hl-open, --hl-fixing, --hl-verified). Everything that is not a state stays a quiet neutral, so the
// only colour in the scene is a status. Colour always comes with a word in the UI.
import { useSyncExternalStore } from 'react';

export type Palette = {
  sky: string; ground: string; plaza: string; road: string; roadLine: string;
  tree: string; treeDark: string; trunk: string;
  neighbour: string; slab: string; podium: string; core: string; glass: string; mullion: string;
  wall: string; roomFloor: string; tile: string; roomSnag: string;
  open: string; fixing: string; verified: string;
  hover: string; select: string;
  /** Hemisphere light: sky colour, ground bounce and strength. */
  hemiSky: string; hemiGround: string; hemi: number;
  /** Strength of the sun and of the fill light opposite it. */
  sun: number; fill: number;
  /** The room viewer's pin (refused red) and the ring that keeps it readable on any floor. */
  pin: string; pinRing: string;
};

const LIGHT: Palette = {
  sky: '#F7F8F9',
  ground: '#E9EBEE',
  plaza: '#F4F5F7',
  road: '#D9DDE2',
  roadLine: '#F7F8F9',
  tree: '#BCCBC1',
  treeDark: '#A7B8AD',
  trunk: '#B3B9C4',
  neighbour: '#F4F5F7',
  slab: '#FCFCFD',
  podium: '#8590A2',
  core: '#DCDFE4',
  glass: '#C9D6E2',
  mullion: '#FFFFFF',
  wall: '#172B4D',
  roomFloor: '#EEF0F2',
  tile: '#E1E5EA',
  roomSnag: '#FFECEB',
  open: '#C9372C',
  fixing: '#E2B203',
  verified: '#1F845A',
  hover: '#FFFFFF',
  select: '#172B4D',
  hemiSky: '#FFFFFF',
  hemiGround: '#D5D9E0',
  hemi: 0.85,
  sun: 1.6,
  fill: 0.35,
  pin: '#C9372C',
  pinRing: '#FFFFFF',
};

const DARK: Palette = {
  sky: '#161A1D',
  ground: '#22272B',
  plaza: '#2C333A',
  road: '#1A1E22',
  roadLine: '#38414A',
  tree: '#55685D',
  treeDark: '#465A4F',
  trunk: '#596773',
  neighbour: '#3B444C',
  slab: '#738496',
  podium: '#454F59',
  core: '#596773',
  glass: '#8696A7',
  mullion: '#9FADBC',
  wall: '#B6C2CF',
  roomFloor: '#38414A',
  tile: '#454F59',
  roomSnag: '#42221F',
  open: '#F87168',
  fixing: '#F5CD47',
  verified: '#4BCE97',
  hover: '#FFFFFF',
  select: '#DEE4EA',
  hemiSky: '#DEE4EA',
  hemiGround: '#596773',
  hemi: 1.35,
  sun: 1.7,
  fill: 0.45,
  pin: '#F87168',
  pinRing: '#161A1D',
};

/** The light palette. Kept under its old name for code that only needs a fixed colour. */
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
