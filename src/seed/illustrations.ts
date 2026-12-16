// Flat drawn illustrations for the fictional demo's seeded evidence, so a seeded step shows a picture
// instead of a grey box. They are drawings, never photos, and each one carries an "Illustration" label
// baked into the SVG, so the label travels with the image wherever it is shown.
// Each is a small inline SVG (a few KB), rendered in the browser and never stored in KVS.
// They must still read at photo tile size (about 96 x 72 px), so shapes are bold and details are few.

const W = 320;
const H = 240;
/** The line where wall meets floor in the room scenes. */
const FLOOR_Y = 176;

/** One flat palette shared by every drawing. */
const C = {
  ink: '#2b2f33',
  tile: '#e7edef',
  grout: '#bcc7cc',
  wall: '#ece5d8',
  wallShade: '#d6ccba',
  bareWall: '#d9d0c1',
  sub: '#b9a588',
  cavity: '#7a6850',
  copper: '#c8742f',
  copperLight: '#eba567',
  copperDark: '#8e4d1f',
  water: '#2f8fd8',
  waterLight: '#9fd0f2',
  coat1: '#5fbcb1',
  coat2: '#24728d',
  tool: '#f2a516',
  toolDark: '#b87400',
  steel: '#a2abb1',
  steelDark: '#5d666c',
  white: '#fbfbf8',
  red: '#d6453d',
  green: '#3a9a5b',
  floor: '#cbbea9',
  floorLine: '#a8997f',
  stain: '#8f7449',
  screen: '#cfe8d4',
};
const FONT = 'font-family="system-ui,Arial,sans-serif" font-weight="700"';
/** The standard dark outline for objects. */
const O = `stroke="${C.ink}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;

const rect = (x: number, y: number, w: number, h: number, fill: string, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const text = (x: number, y: number, size: number, fill: string, body: string, anchor = 'middle') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" ${FONT}>${body}</text>`;

/** The corner label, part of every drawing so it can never be mistaken for a site photo. */
const label = () =>
  `<rect x="214" y="204" width="98" height="28" rx="7" fill="#1d1d1b" fill-opacity=".75"/>` +
  text(263, 223, 14, '#fff', 'Illustration');

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}${label()}</svg>`;

/** A wall of square tiles from the top down to `bottom`. */
const tileWall = (bottom = FLOOR_Y, size = 40, fill = C.tile, line = C.grout) => {
  let d = '';
  for (let x = size; x < W; x += size) d += `M${x} 0V${bottom}`;
  for (let y = size; y < bottom; y += size) d += `M0 ${y}H${W}`;
  return rect(0, 0, W, bottom, fill) + `<path d="${d}" stroke="${line}" stroke-width="2.5"/>`;
};
const plainWall = (fill = C.wall, bottom = H) => rect(0, 0, W, bottom, fill);

/** A tiled floor seen from slightly above: lines fan out from the middle for depth. */
const floor = (fill = C.floor, line = C.floorLine, top = FLOOR_Y) => {
  let d = `M0 ${top + 26}H${W}`;
  for (let x = -80; x <= W + 80; x += 56) d += `M${x} ${top}L${Math.round(x + (x - 160) * 0.5)} ${H}`;
  return rect(0, top, W, H - top, fill) + `<path d="${d}" stroke="${line}" stroke-width="2"/>` + `<path d="M0 ${top}H${W}" stroke="${C.ink}" stroke-opacity=".35" stroke-width="3"/>`;
};

/** A water drop with its point at the top. */
const drop = (x: number, y: number, s = 1, fill = C.water) =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0-12c4 6 7 10 7 14a7 7 0 0 1-14 0c0-4 3-8 7-14z" fill="${fill}" ${O}/>`;

/** Wall with the tiles hacked out: a rough substrate edge around a dark cavity. */
const opening = () =>
  `<path d="M64 44l14-8 18 6 16-6 20 5 18-5 22 6 20-4 18 5 22-3 18 4v20l-6 18 6 16-5 20 6 18-4 24 3 16H64l5-22-6-20 5-18-6-18 6-20z" fill="${C.sub}" ${O}/>` +
  rect(80, 56, 154, FLOOR_Y - 56, C.cavity, `rx="3"`);

/** Copper pipe across the opening, an elbow, and a joint at x 136. `joint` sets the joint's fill. */
const pipeRun = (joint: string = C.copperDark) =>
  rect(76, 92, 130, 20, C.copper, O) +
  rect(76, 94, 130, 5, C.copperLight) +
  rect(190, 104, 20, FLOOR_Y - 104, C.copper, O) +
  rect(184, 86, 32, 32, C.copperDark, `rx="6" ${O}`) +
  rect(122, 85, 28, 34, joint, `rx="4" ${O}`);

const membraneWall = (upturnTop = 136) =>
  plainWall(C.bareWall, FLOOR_Y) +
  `<path d="M0 ${upturnTop}H${W}V${H}H0z" fill="${C.coat1}"/>` +
  `<path d="M0 ${upturnTop}H200c-8 10 6 18-2 ${FLOOR_Y - upturnTop - 18}s10 40-4 ${H - FLOOR_Y + 18}H0z" fill="${C.coat2}"/>` +
  `<path d="M0 ${FLOOR_Y}H${W}" stroke="${C.ink}" stroke-opacity=".45" stroke-width="3"/>` +
  `<path d="M0 ${upturnTop}H${W}" stroke="${C.ink}" stroke-width="3"/>`;

/** The pressure gauge face: 0 to 3 psi over a 270 degree sweep, needle at `value`. */
const gaugeFace = (cx: number, cy: number, value: number) => {
  const at = (v: number, r: number) => {
    const a = ((135 + (270 * v) / 3) * Math.PI) / 180;
    return [Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cy + r * Math.sin(a)) * 10) / 10];
  };
  let ticks = '';
  let nums = '';
  for (let i = 0; i <= 12; i++) {
    const v = i / 4;
    const [x1, y1] = at(v, i % 4 === 0 ? 44 : 50);
    const [x2, y2] = at(v, 58);
    ticks += `M${x1} ${y1}L${x2} ${y2}`;
    if (i % 4 === 0) {
      const [tx, ty] = at(v, 32);
      nums += text(tx, ty + 6, 16, C.ink, String(v));
    }
  }
  const [r1x, r1y] = at(2.25, 54);
  const [r2x, r2y] = at(3, 54);
  const [nx, ny] = at(value, 50);
  return (
    `<circle cx="${cx}" cy="${cy}" r="74" fill="${C.steel}" ${O}/>` +
    `<circle cx="${cx}" cy="${cy}" r="62" fill="${C.white}" ${O}/>` +
    `<path d="M${r1x} ${r1y}A54 54 0 0 1 ${r2x} ${r2y}" fill="none" stroke="${C.red}" stroke-width="9"/>` +
    `<path d="${ticks}" stroke="${C.ink}" stroke-width="3"/>` +
    nums +
    `<path d="M${cx} ${cy}L${nx} ${ny}" stroke="${C.red}" stroke-width="6" stroke-linecap="round"/>` +
    `<circle cx="${cx}" cy="${cy}" r="8" fill="${C.ink}"/>`
  );
};

const PICTURES = {
  // 1. Wet stain on a tiled wall with a moisture meter pressed to it.
  damp: svg(
    tileWall() +
      floor() +
      `<path d="M40 176c-8-20 4-34-4-54s8-42 26-50 20-28 44-24 30 16 46 12 30 14 24 36 10 30 4 48 6 22 2 32z" fill="${C.stain}" opacity=".55"/>` +
      `<path d="M62 176c-4-16 6-26 0-42s10-30 26-34 18-18 34-12 22 14 18 30 8 24 2 38 2 14 2 20z" fill="${C.stain}" opacity=".65"/>` +
      `<path d="M78 128v34M104 136v28M126 124v40M146 140v22" stroke="${C.stain}" stroke-width="7" stroke-linecap="round" opacity=".7"/>` +
      `<path d="M170 72h26M170 92h26" stroke="${C.steelDark}" stroke-width="5" stroke-linecap="round"/>` +
      rect(202, 30, 88, 148, '#000', `rx="14" opacity=".12" transform="translate(6 6)"`) +
      rect(194, 30, 88, 148, C.tool, `rx="14" ${O}`) +
      rect(206, 44, 64, 46, C.screen, `rx="5" ${O}`) +
      text(238, 78, 26, C.ink, '28%') +
      `<circle cx="238" cy="122" r="14" fill="${C.ink}"/>` +
      rect(212, 148, 52, 14, C.toolDark, `rx="7"`),
  ),
  // 2. Tiles hacked out: rough opening with the copper pipe and its joint exposed.
  opened: svg(
    tileWall() +
      floor() +
      opening() +
      pipeRun() +
      `<path d="M40 214l18-8 10 10-16 8zM78 222l14-10 12 6-10 12zM248 190l16-6 6 12-16 4z" fill="${C.tile}" ${O}/>` +
      `<g transform="translate(110 204) rotate(-8)">${rect(0, -5, 96, 10, C.toolDark, `rx="4" ${O}`)}${rect(-10, -16, 22, 32, C.steelDark, `rx="3" ${O}`)}</g>`,
  ),
  // 3. The leak source: the joint is ringed in red, dripping, with a wet streak and a puddle.
  pipe: svg(
    tileWall() +
      floor() +
      opening() +
      `<path d="M126 118c-4 20 6 40 0 58h22c-6-18 4-38 0-58z" fill="${C.water}" opacity=".35"/>` +
      pipeRun() +
      `<ellipse cx="138" cy="198" rx="44" ry="10" fill="${C.waterLight}" ${O}/>` +
      drop(136, 136, 1.1) +
      drop(136, 166, 0.9) +
      `<circle cx="136" cy="102" r="38" fill="none" stroke="${C.red}" stroke-width="6" stroke-dasharray="14 8"/>`,
  ),
  // 4. The repair: a new bright fitting with white thread tape, a wrench on it, no drops.
  repair: svg(
    tileWall() +
      floor() +
      opening() +
      pipeRun(C.copperLight) +
      rect(108, 90, 10, 24, C.white, O) +
      rect(154, 90, 10, 24, C.white, O) +
      `<g transform="translate(136 102) rotate(-40)">` +
      `<path d="M-20-30H26a14 14 0 0 1 14 14V16a14 14 0 0 1-14 14H-20V18H14V-18H-20z" fill="${C.steel}" ${O}/>` +
      rect(38, -11, 110, 22, C.tool, `rx="11" ${O}`) +
      `</g>`,
  ),
  // 5. Pressure test: gauge on a short pipe stub with a valve.
  gauge: svg(
    plainWall('#e3e8ea') +
      rect(0, 196, 160, 20, C.copper, O) +
      rect(0, 198, 160, 5, C.copperLight) +
      rect(140, 168, 20, 30, C.steelDark, O) +
      rect(46, 186, 40, 40, C.steelDark, `rx="6" ${O}`) +
      rect(30, 170, 72, 14, C.red, `rx="7" ${O}`) +
      `<circle cx="66" cy="184" r="6" fill="${C.ink}"/>` +
      gaugeFace(150, 96, 0.6) +
      rect(234, 24, 78, 34, C.screen, `rx="6" ${O}`) +
      text(273, 48, 18, C.ink, '0.6 psi'),
  ),
  // 6. Membrane: two coats (two tones) on the floor and turned 4 in up the wall, with the brush.
  membrane: svg(
    membraneWall() +
      `<path d="M292 136v40M282 136h20M282 176h20" stroke="${C.ink}" stroke-width="3"/>` +
      rect(250, 94, 64, 32, C.white, `rx="6" ${O}`) +
      text(282, 117, 18, C.ink, '4 in') +
      `<g transform="translate(206 150) rotate(-35)">` +
      rect(-10, -100, 16, 84, C.toolDark, `rx="6" ${O}`) +
      rect(-30, -22, 56, 24, C.tool, `rx="4" ${O}`) +
      `<path d="M-30 2h56v20h-56z" fill="${C.coat2}" ${O}/>` +
      `</g>`,
  ),
  // 7. Ponding test: water over the membraned floor, a red tape line at the water level, a ruler and a tag.
  ponding: svg(
    membraneWall(140) +
      rect(0, 158, W, 18, C.waterLight, `opacity=".85"`) +
      `<path d="M0 ${FLOOR_Y}H${W}V${H}H0z" fill="${C.waterLight}" opacity=".8"/>` +
      `<path d="M40 200q16-8 32 0M120 220q16-8 32 0M190 196q16-8 32 0" fill="none" stroke="${C.white}" stroke-width="4" stroke-linecap="round"/>` +
      `<path d="M0 158H${W}" stroke="${C.red}" stroke-width="6"/>` +
      rect(240, 70, 26, 108, C.tool, O) +
      `<path d="M240 86h12M240 102h8M240 118h12M240 134h8M240 150h12M240 166h8" stroke="${C.ink}" stroke-width="3"/>` +
      `<path d="M60 40l16 38" stroke="${C.ink}" stroke-width="2"/><circle cx="60" cy="40" r="4" fill="${C.ink}"/>` +
      `<g transform="translate(76 78) rotate(-8)">${rect(-36, 0, 72, 40, C.white, `rx="5" ${O}`)}${text(0, 27, 18, C.ink, '24 h')}</g>`,
  ),
  // 8. Finished: clean re-tiled wall and floor with a check mark.
  tiles: svg(
    tileWall(FLOOR_Y, 48, '#cfe3ec', '#ffffff') +
      floor('#d8cdb9', '#f6f1e8') +
      `<circle cx="262" cy="56" r="30" fill="${C.green}" ${O}/>` +
      `<path d="M247 57l11 11 20-22" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  // Electrical: duplex receptacle on the marked position.
  outlet: svg(
    plainWall('#eef0ec') +
      `<path d="M30 110H290M160 14V206" stroke="${C.red}" stroke-width="3" stroke-dasharray="12 8" opacity=".8"/>` +
      rect(124, 44, 84, 140, '#000', `rx="12" opacity=".12"`) +
      rect(118, 38, 84, 140, C.white, `rx="12" ${O}`) +
      [54, 114]
        .map(
          (y) =>
            rect(130, y, 60, 50, '#f0efe9', `rx="16" ${O}`) +
            rect(144, y + 12, 7, 18, C.ink, `rx="2"`) +
            rect(170, y + 12, 7, 22, C.ink, `rx="2"`) +
            `<path d="M155 ${y + 44}v-6a5 5 0 0 1 10 0v6z" fill="${C.ink}"/>`,
        )
        .join('') +
      `<circle cx="160" cy="108" r="4" fill="${C.steelDark}"/>`,
  ),
  // Electrical: wall chased, conduit run down to a steel box, wires out, before plaster.
  conduit: svg(
    plainWall() +
      `<path d="M132 0h56l-4 14 5 16-5 18 5 18-4 20 4 20-4 14h-50l4-16-5-18 5-18-5-18 5-18-4-14z" fill="${C.sub}" ${O}/>` +
      `<path d="M110 112h100l-4 18 6 20-6 22 4 30H110l4-26-6-22 6-20z" fill="${C.sub}" ${O}/>` +
      rect(148, -4, 24, 128, C.tool, O) +
      `<path d="M148 12h24M148 28h24M148 44h24M148 60h24M148 76h24M148 92h24M148 108h24" stroke="${C.toolDark}" stroke-width="3"/>` +
      rect(122, 120, 76, 72, C.steel, `rx="5" ${O}`) +
      rect(134, 132, 52, 48, C.steelDark, `rx="3"`) +
      [
        ['M150 136c-10 16-26 18-30 34', C.red],
        ['M160 136c0 18 14 24 8 40', C.ink],
        ['M170 136c14 10 24 14 30 30', '#fff'],
      ]
        .map(([d, c]) => `<path d="${d}" fill="none" stroke-width="5" stroke-linecap="round" stroke="${c}"/>`)
        .join(''),
  ),
  // Electrical: insulation or continuity tester with its display and two probes.
  tester: svg(
    plainWall('#e3e8ea') +
      `<path d="M140 184C124 230 50 222 50 172" fill="none" stroke-width="7" stroke-linecap="round" stroke="${C.red}"/>` +
      `<path d="M180 184C196 222 262 214 270 172" fill="none" stroke-width="7" stroke-linecap="round" stroke="${C.ink}"/>` +
      rect(110, 26, 112, 176, '#000', `rx="18" opacity=".12"`) +
      rect(104, 20, 112, 176, C.tool, `rx="18" ${O}`) +
      rect(118, 36, 84, 50, C.screen, `rx="6" ${O}`) +
      text(160, 72, 28, C.ink, '520') +
      `<circle cx="160" cy="130" r="26" fill="${C.steelDark}" ${O}/>` +
      `<path d="M160 130l14-16" stroke="#fff" stroke-width="6" stroke-linecap="round"/>` +
      `<circle cx="140" cy="178" r="8" fill="${C.red}" ${O}/><circle cx="180" cy="178" r="8" fill="${C.ink}" ${O}/>` +
      [
        [50, C.red, -12],
        [270, C.ink, 12],
      ]
        .map(
          ([x, fill, a]) =>
            `<g transform="translate(${x} 172) rotate(${a})">${rect(-8, -62, 16, 62, String(fill), `rx="6" ${O}`)}${rect(-2.5, -86, 5, 26, C.steel, O)}</g>`,
        )
        .join(''),
  ),
  // Electrical: breaker panel with one breaker locked off and a danger tag.
  lockout: svg(
    plainWall('#e3e8ea') +
      rect(70, 12, 150, 206, '#000', `rx="8" opacity=".12" transform="translate(6 6)"`) +
      rect(70, 12, 150, 206, C.steel, `rx="8" ${O}`) +
      rect(84, 26, 122, 178, '#d9dee1', `rx="4" stroke="${C.ink}" stroke-width="2"`) +
      [0, 1, 2, 3, 4, 5]
        .map((i) => {
          const y = 36 + i * 28;
          return [94, 152].map((x) => rect(x, y, 44, 20, C.white, `rx="3" stroke="${C.ink}" stroke-width="2"`) + rect(x + 14, y + 5, 16, 10, C.steelDark, `rx="2"`)).join('');
        })
        .join('') +
      rect(148, 88, 52, 28, C.red, `rx="5" ${O}`) +
      `<path d="M178 132v-16a10 10 0 0 1 20 0v16" fill="none" stroke="${C.steelDark}" stroke-width="6"/>` +
      rect(172, 128, 32, 30, C.red, `rx="5" ${O}`) +
      `<path d="M204 144L246 112" stroke="${C.ink}" stroke-width="2.5"/>` +
      `<g transform="translate(234 104) rotate(6)">` +
      rect(0, 0, 68, 96, C.tool, `rx="8" ${O}`) +
      rect(1.5, 18, 65, 24, C.red) +
      text(34, 35, 13, '#fff', 'DANGER') +
      `<circle cx="34" cy="9" r="4" fill="#e3e8ea" ${O}/>` +
      `<path d="M34 52l18 32H16z" fill="${C.ink}"/>` +
      rect(32, 62, 4, 11, C.tool) +
      rect(32, 76, 4, 4, C.tool) +
      `</g>`,
  ),
  // Electrical: the chase made good with a smooth plaster patch and a trowel.
  plaster: svg(
    plainWall(C.wallShade) +
      `<path d="M78 34c30-8 80-10 120-2s40 30 34 66 4 62-24 74-92 8-122-4-24-46-22-74-20-52 14-60z" fill="#fbf9f4" stroke="#bfb29c" stroke-width="4"/>` +
      `<path d="M104 70q40-14 80 0M96 112q48-14 100 0M110 150q36-10 70 0" fill="none" stroke="${C.wallShade}" stroke-width="3" stroke-linecap="round"/>` +
      `<g transform="translate(222 172) rotate(-14)">` +
      rect(-66, 0, 132, 14, C.steel, `rx="3" ${O}`) +
      `<path d="M-6 0v-18h28V0" fill="none" stroke="${C.ink}" stroke-width="5"/>` +
      rect(-26, -42, 72, 24, C.tool, `rx="12" ${O}`) +
      `</g>`,
  ),
  // Finishes: a bold crack through the plaster.
  crack: svg(
    plainWall() +
      `<path d="M96 0l18 34-12 18 30 30-8 24 34 32-4 26 30 40" fill="none" stroke="${C.wallShade}" stroke-width="14" stroke-linejoin="round" transform="translate(4 3)"/>` +
      `<path d="M96 0l18 34-12 18 30 30-8 24 34 32-4 26 30 40" fill="none" stroke="${C.ink}" stroke-width="9" stroke-linejoin="round"/>` +
      `<path d="M132 82l30-10 14 12M130 106l-34 14M184 164l34-6" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>` +
      `<path d="M150 136l10-4 4 8-10 4zM118 60l8-2 2 8-8 2z" fill="${C.wallShade}" ${O}/>`,
  ),
  // Finishes: scuffed paint just above the baseboard.
  scuff: svg(
    plainWall('#e9dfcc') +
      rect(0, 196, W, H - 196, '#b48f62') +
      `<path d="M0 218H${W}M90 196v22M210 218v22M260 196v22" stroke="#8f6c44" stroke-width="3"/>` +
      rect(-4, 172, W + 8, 26, C.white, O) +
      `<path d="M48 150c30-10 60-6 92-16M70 128c26-8 52-6 80-14M100 160c34-6 62-8 96-18M160 120c18-4 34-4 52-10" fill="none" stroke="#5e5b55" stroke-width="10" stroke-linecap="round" opacity=".6"/>` +
      `<path d="M60 162c22-4 40-4 60-10" fill="none" stroke="${C.ink}" stroke-width="12" stroke-linecap="round" opacity=".75"/>`,
  ),
} as const;

/**
 * Two electrical steps share a drawing with another step, but each has its own AI sample photo, so no two steps of one
 * item show the same picture.
 */
const DRAWINGS = { ...PICTURES, install: PICTURES.tester, blank: PICTURES.outlet } as const;

export type IllustrationKind = keyof typeof DRAWINGS;

/** Which drawing suits a step or defect, from the words in its name. Order matters: the first match wins. */
const MATCH: [RegExp, IllustrationKind][] = [
  [/crack|honeycomb|re-?measure|monitoring|assessment/i, 'crack'],
  [/pressure|gauge/i, 'gauge'],
  [/ponding|flood/i, 'ponding'],
  [/membrane|waterproof/i, 'membrane'],
  [/lock ?out|isolate|shut off|breaker/i, 'lockout'],
  [/install outlet/i, 'install'],
  [/blank plate/i, 'blank'],
  [/insulation|continuity|tester|prove dead|verify dead|re-?energi[sz]e|gfci|fault/i, 'tester'],
  [/re-?tile|grout|finished|mortar bed/i, 'tiles'],
  [/conduit|chase|cut the wall/i, 'conduit'],
  [/plaster|make good|patch(ed)? the wall/i, 'plaster'],
  [/water test|ingress/i, 'damp'],
  [/^repair|repaired joint|fitting/i, 'repair'],
  [/hack out|remove the tile|opening|opened|tiles? around/i, 'opened'],
  [/leak source|joint|trap|pipe|open(ed)? up|diverter|valve|drain|condensate|cause/i, 'pipe'],
  [/outlet|socket|switch|point|position|drawing|light box|blank plate|old box/i, 'outlet'],
  [/paint|scuff/i, 'scuff'],
  [/stain|moisture|damp|seep|leak|wet|drip/i, 'damp'],
];

export function illustrationKind(hint?: string): IllustrationKind {
  const text = hint ?? '';
  return MATCH.find(([re]) => re.test(text))?.[1] ?? 'damp';
}

/** A data URL for the drawing that suits the hint (a step name or defect text). */
export function illustrationUrl(hint?: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(DRAWINGS[illustrationKind(hint)])}`;
}

/**
 * AI-generated sample photos (made with Google Gemini) ship with the UI under seed/ and are always labelled
 * "AI sample", so nobody mistakes them for a real site photo. They come in sets, one set per demo item, so no photo
 * proves two items: set a is seed/<kind>.jpg, the others seed/<kind>-<set>.jpg. A kind a set lacks falls back to the
 * drawing.
 */
const WET: readonly IllustrationKind[] = ['damp', 'opened', 'pipe', 'repair', 'gauge', 'membrane', 'ponding', 'tiles'];
const ELECTRIC: readonly IllustrationKind[] = ['lockout', 'outlet', 'conduit', 'tester', 'plaster', 'install', 'blank'];
export const SAMPLE_PHOTO_SETS = {
  a: WET,
  b: WET,
  c: ['damp', 'opened', 'pipe', 'repair', 'gauge'],
  // d: HL-3's notice and first two steps, then the crew's phone steps 3 to 6 in the preview
  d: ['damp', 'opened', 'pipe', 'repair', 'gauge', 'membrane'],
  e: WET,
  f: WET,
  g: ['damp', 'opened', 'pipe', 'repair'],
  h: WET,
  i: WET,
  j: WET,
  k: ELECTRIC,
  l: ELECTRIC,
  m: ELECTRIC,
  n: ['lockout', 'outlet', 'conduit'],
} as const satisfies Record<string, readonly IllustrationKind[]>;
export type PhotoSet = keyof typeof SAMPLE_PHOTO_SETS;
const isPhotoSet = (x: string | undefined): x is PhotoSet => !!x && Object.hasOwn(SAMPLE_PHOTO_SETS, x);

/** The kinds set a has a photo for. */
export const SAMPLE_PHOTO_KINDS: readonly IllustrationKind[] = SAMPLE_PHOTO_SETS.a;

/** The file for a sample photo, relative to the UI: set a has no suffix. */
export const samplePhotoFile = (kind: IllustrationKind, set: PhotoSet) => `seed/${kind}${set === 'a' ? '' : `-${set}`}.jpg`;

/**
 * A relative URL for the AI sample photo that suits the hint in that set, or undefined when the set has none for
 * that kind. No set: undefined, so an item without its own set shows drawings and never borrows another's photos.
 */
export function samplePhotoUrl(hint?: string, set?: string): string | undefined {
  if (!isPhotoSet(set)) return undefined;
  const kind = illustrationKind(hint);
  return (SAMPLE_PHOTO_SETS[set] as readonly IllustrationKind[]).includes(kind) ? `./${samplePhotoFile(kind, set)}` : undefined;
}

/** Seeded evidence has a "seed/..." key and no stored photo: it shows a sample photo or a labelled illustration. */
export const isSeedPhoto = (photoKey?: string) => !!photoKey && photoKey.startsWith('seed/');

/**
 * The key for a seeded photo: seed/<issue>/<seq or raised>, plus /<set> when the item has its own photo set.
 * The set rides in the key so the UI picks the photo without another lookup.
 */
export const seedPhotoKey = (issueKey: string, slot: number | string, set?: PhotoSet) => `seed/${issueKey}/${slot}${set ? `/${set}` : ''}`;

/** A seeded owner report's photo: seed/<issue>/raised/<photo>, the photo one of the owner sample files. */
export const seedOwnerPhotoKey = (issueKey: string, photo: string) => `seed/${issueKey}/raised/${photo}`;
const OWNER_FILE = /^resident-[a-z-]+$/;

/**
 * The AI sample photo for a seeded key: an owner report's own photo (seed/resident-*.jpg), else the item's photo set
 * for that hint. undefined: the key shows a drawing.
 */
export function seedSampleUrl(photoKey: string | undefined, hint?: string): string | undefined {
  const last = photoKey?.split('/')[3];
  if (isSeedPhoto(photoKey) && last && OWNER_FILE.test(last)) return `./seed/${last}.jpg`;
  // A raise photo shows what the person saw (the stain), never the opened wall the words may name ("leak at the valve").
  const raised = photoKey?.split('/')[2] === 'raised';
  return samplePhotoUrl(raised ? 'stain' : hint, seedPhotoSet(photoKey));
}

/**
 * Where the defect sits in a set's raise photo (0..1 of its width and height), for sets whose stain is small in the
 * frame: the owner's slider rings it and opens on it, so "Reported" shows the leak (live 17 Dec: set d's stain at the
 * column base sat under the after photo, and the owner saw a clean shower).
 */
const RAISE_SPOT: Partial<Record<PhotoSet, { x: number; y: number }>> = { d: { x: 0.58, y: 0.5 } };
export function seedRaiseSpot(photoKey?: string): { x: number; y: number } | undefined {
  const set = seedPhotoSet(photoKey);
  return set && photoKey?.split('/')[2] === 'raised' ? RAISE_SPOT[set] : undefined;
}

/** The photo set a seeded key names, or undefined (no set, or not a seeded key). */
export function seedPhotoSet(photoKey?: string): PhotoSet | undefined {
  if (!photoKey || !isSeedPhoto(photoKey)) return undefined;
  const parts = photoKey.split('/');
  return parts.length === 4 && isPhotoSet(parts[3]) ? parts[3] : undefined;
}

export const ILLUSTRATION_KINDS = Object.keys(DRAWINGS) as IllustrationKind[];
export const illustrationSvg = (kind: IllustrationKind) => DRAWINGS[kind];
