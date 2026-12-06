// Scene colours for the 3D block model. WebGL materials can't read CSS tokens, so the palette lives here,
// matched to the status colours in styles.css. Colour always comes with a word in the UI.
export const SCENE = {
  sky: '#eeece7',
  ground: '#e7e4dc',
  plaza: '#f3f1ec',
  road: '#d7d3ca',
  roadLine: '#f7f6f2',
  tree: '#9cb894',
  treeDark: '#7fa078',
  trunk: '#b8a993',
  neighbour: '#f5f4f0',
  slab: '#fbfaf7',
  podium: '#8fa6b0',
  core: '#d9d6cf',
  glass: '#c4d8e0',
  mullion: '#ffffff',
  wall: '#3a3935',
  roomFloor: '#e9d4b0',
  tile: '#e3e6e6',
  roomSnag: '#fde7e4',
  open: '#e0574f',
  fixing: '#eaa93e',
  verified: '#35a872',
  hover: '#ffffff',
  select: '#1d1d1b',
} as const;

export type Bucket = 'none' | 'open' | 'fixing' | 'verified';
export const bucketColor = (b: Bucket) => (b === 'open' ? SCENE.open : b === 'fixing' ? SCENE.fixing : b === 'verified' ? SCENE.verified : SCENE.glass);
export const BUCKET_LABEL: Record<Bucket, string> = { none: 'No snags', open: 'Open', fixing: 'Fix in progress', verified: 'Verified' };
