// Flat drawn illustrations for the fictional demo's seeded evidence, so a seeded step shows a picture
// instead of a grey box. They are drawings, never photos, and the UI labels each one "Illustration".
// Each is a small inline SVG (well under 20 KB), rendered in the browser and never stored in KVS.

const W = 160;
const H = 120;
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${body}</svg>`;

/** A wall of square tiles: the background for most wet-area pictures. */
const tiles = (fill = '#e9eef0', line = '#c9d3d7', size = 20) => {
  let g = `<rect width="${W}" height="${H}" fill="${fill}"/>`;
  for (let x = size; x < W; x += size) g += `<rect x="${x - 0.75}" y="0" width="1.5" height="${H}" fill="${line}"/>`;
  for (let y = size; y < H; y += size) g += `<rect x="0" y="${y - 0.75}" width="${W}" height="1.5" fill="${line}"/>`;
  return g;
};
const plainWall = (fill = '#efe9df') => `<rect width="${W}" height="${H}" fill="${fill}"/>`;
const floor = (fill = '#cfc6b8') => `<rect y="96" width="${W}" height="24" fill="${fill}"/>`;

const PICTURES = {
  damp: svg(
    tiles() +
      floor() +
      `<path d="M52 96c-6-14 2-22-4-34s10-20 22-16 22-6 30 6 4 22 12 30 2 14 0 14z" fill="#b9a27a" opacity=".55"/>` +
      `<path d="M62 96c-3-10 3-16 0-24s8-12 16-10 14-2 18 6 0 14 6 20 0 8 0 8z" fill="#8f7a55" opacity=".45"/>` +
      `<rect x="112" y="30" width="26" height="40" rx="4" fill="#3d4a52"/><rect x="116" y="35" width="18" height="12" rx="2" fill="#bfe3c9"/>` +
      `<rect x="122" y="70" width="6" height="12" fill="#3d4a52"/>`,
  ),
  pipe: svg(
    tiles() +
      `<rect x="34" y="22" width="92" height="74" fill="#a89a86"/><rect x="34" y="22" width="92" height="74" fill="none" stroke="#7d705f" stroke-width="2" stroke-dasharray="5 4"/>` +
      `<rect x="34" y="54" width="92" height="12" fill="#c7793d"/><rect x="74" y="50" width="14" height="20" rx="3" fill="#9c5a2a"/>` +
      `<circle cx="81" cy="76" r="3" fill="#6fa8d6"/><circle cx="84" cy="86" r="2.4" fill="#6fa8d6"/>` +
      floor(),
  ),
  gauge: svg(
    plainWall('#e4e8ea') +
      `<rect x="76" y="92" width="8" height="28" fill="#8a8f93"/>` +
      `<circle cx="80" cy="56" r="40" fill="#4a5258"/><circle cx="80" cy="56" r="34" fill="#fbfbf8"/>` +
      `<path d="M52 72a30 30 0 1 1 56 0" fill="none" stroke="#d0d4d6" stroke-width="5"/><path d="M98 34a30 30 0 0 1 10 38" fill="none" stroke="#d9473f" stroke-width="5"/>` +
      `<path d="M80 56L62 42" stroke="#1d1d1b" stroke-width="3" stroke-linecap="round"/><circle cx="80" cy="56" r="4" fill="#1d1d1b"/>`,
  ),
  membrane: svg(
    tiles('#e9eef0', '#c9d3d7') +
      `<rect y="70" width="${W}" height="50" fill="#9fb6c2"/><path d="M0 70h160v8H0z" fill="#6f9fb7"/>` +
      `<path d="M0 84h104v36H0z" fill="#4f8fae"/>` +
      `<rect x="98" y="60" width="38" height="14" rx="4" fill="#e5a23a"/><rect x="114" y="30" width="5" height="32" fill="#6c5a3e"/>`,
  ),
  tiles: svg(
    tiles('#f3f5f4', '#d6dcdb', 24) +
      `<rect y="96" width="${W}" height="24" fill="#d9d4ca"/>` +
      `<path d="M126 22l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#ffffff" stroke="#c9d3d7"/>`,
  ),
  crack: svg(
    tiles('#eeeae2', '#cfc8bb', 24) +
      `<path d="M30 10l14 18-6 10 18 16-4 12 22 22-2 14 14 18" fill="none" stroke="#5e5d58" stroke-width="2.4" stroke-linejoin="round"/>` +
      `<path d="M56 54l14-4" stroke="#5e5d58" stroke-width="1.6"/>`,
  ),
  scuff: svg(
    plainWall('#efe6d6') +
      `<rect y="98" width="${W}" height="8" fill="#ffffff"/>` +
      floor('#b99d78') +
      `<path d="M40 70c14-6 30-4 44-10M52 80c12-4 26-2 38-8M60 62c8-2 14-2 22-6" stroke="#8b8a84" stroke-width="3" stroke-linecap="round" opacity=".7"/>`,
  ),
  outlet: svg(
    plainWall('#eef0ee') +
      `<rect x="56" y="30" width="48" height="64" rx="6" fill="#ffffff" stroke="#c9ccc7" stroke-width="2"/>` +
      `<rect x="70" y="42" width="5" height="12" rx="2" fill="#3d4a52"/><rect x="85" y="42" width="5" height="12" rx="2" fill="#3d4a52"/><path d="M76 60a4 4 0 0 1 8 0v4h-8z" fill="#3d4a52"/>` +
      `<rect x="70" y="70" width="5" height="12" rx="2" fill="#3d4a52"/><rect x="85" y="70" width="5" height="12" rx="2" fill="#3d4a52"/>` +
      `<circle cx="80" cy="35" r="2" fill="#c9ccc7"/><circle cx="80" cy="89" r="2" fill="#c9ccc7"/>`,
  ),
  conduit: svg(
    plainWall('#d8d2c6') +
      `<rect x="70" y="0" width="22" height="70" fill="#a89a86"/><rect x="77" y="0" width="8" height="62" fill="#e5a23a"/>` +
      `<rect x="62" y="58" width="38" height="38" rx="3" fill="#6c757b"/><rect x="68" y="64" width="26" height="26" fill="#4a5258"/>` +
      `<circle cx="81" cy="62" r="3" fill="#e5a23a"/>`,
  ),
  tester: svg(
    plainWall('#e4e8ea') +
      `<rect x="46" y="10" width="68" height="102" rx="10" fill="#e5a23a"/><rect x="54" y="18" width="52" height="30" rx="3" fill="#bfe3c9"/>` +
      `<rect x="60" y="27" width="6" height="12" fill="#1d4f2e"/><rect x="70" y="27" width="6" height="12" fill="#1d4f2e"/><rect x="82" y="27" width="6" height="12" fill="#1d4f2e"/><rect x="92" y="27" width="6" height="12" fill="#1d4f2e"/>` +
      `<circle cx="80" cy="74" r="16" fill="#3d4a52"/><path d="M80 74l8-10" stroke="#fbfbf8" stroke-width="3" stroke-linecap="round"/>` +
      `<circle cx="66" cy="100" r="4" fill="#d9473f"/><circle cx="94" cy="100" r="4" fill="#1d1d1b"/>`,
  ),
  plaster: svg(
    plainWall('#efe9df') +
      `<rect x="40" y="26" width="80" height="60" rx="4" fill="#f7f4ee" stroke="#e0d8ca" stroke-width="2"/>` +
      `<path d="M104 80l22-10 6 8-22 10z" fill="#8a8f93"/><rect x="124" y="60" width="6" height="16" rx="2" fill="#6c5a3e" transform="rotate(-25 127 68)"/>`,
  ),
} as const;

export type IllustrationKind = keyof typeof PICTURES;

/** Which drawing suits a step or defect, from the words in its name. Order matters: the first match wins. */
const MATCH: [RegExp, IllustrationKind][] = [
  [/pressure|gauge/i, 'gauge'],
  [/insulation|continuity|tester|prove dead|lock ?out|isolate/i, 'tester'],
  [/membrane|ponding|waterproof/i, 'membrane'],
  [/re-?tile|grout|finished/i, 'tiles'],
  [/conduit|chase/i, 'conduit'],
  [/plaster/i, 'plaster'],
  [/outlet|socket|switch|point|position|drawing|light box/i, 'outlet'],
  [/leak source|joint|trap|pipe|hack out|open(ed)? up|opened|diverter/i, 'pipe'],
  [/crack|honeycomb/i, 'crack'],
  [/paint|scuff/i, 'scuff'],
  [/stain|moisture|damp|seep|leak|wet|drip|ponding/i, 'damp'],
];

export function illustrationKind(hint?: string): IllustrationKind {
  const text = hint ?? '';
  return MATCH.find(([re]) => re.test(text))?.[1] ?? 'damp';
}

/** A data URL for the drawing that suits the hint (a step name or defect text). */
export function illustrationUrl(hint?: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(PICTURES[illustrationKind(hint)])}`;
}

/** Seeded evidence has a "seed/..." key and no stored photo: it shows a labelled illustration. */
export const isSeedPhoto = (photoKey?: string) => !!photoKey && photoKey.startsWith('seed/');

export const ILLUSTRATION_KINDS = Object.keys(PICTURES) as IllustrationKind[];
export const illustrationSvg = (kind: IllustrationKind) => PICTURES[kind];
