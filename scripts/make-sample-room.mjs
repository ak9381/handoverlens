// Writes static/building/public/seed/sample-room.glb: a generated hall bath as colored points (a tile floor, tiled
// walls with a water stain above the tub, a tub across the end wall, a toilet, a basin on a vanity), and
// sample-room.layout.json: the same room as an Apple RoomPlan-style layout (walls, door, window, floor, furniture
// boxes) for the dollhouse view, in the same coordinates. Sized like a real US hall bath and like HL-10's hall bath
// on the Type B plan: 5 ft x 9 ft 10 in, an 8 ft ceiling, a 5 ft tub. Fictional and labelled "Sample 3D room" in the
// app. Y is up; the files are in metres (RoomPlan's unit), and the app shows feet. Deterministic, so running it again
// gives the same files:  node scripts/make-sample-room.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../static/building/public/seed/sample-room.glb', import.meta.url));
const LAYOUT = fileURLToPath(new URL('../static/building/public/seed/sample-room.layout.json', import.meta.url));
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const FT = 0.3048;
const W = 3.0, D = 5 * FT, H = 8 * FT; // room: x 0..W (9 ft 10 in), z 0..D (5 ft), y 0..H (8 ft)
const TUB = 2.5 * FT; // the tub runs across the end wall (x 0..TUB), the full 5 ft depth of the room
const pos = [];
const col = [];
const add = (x, y, z, [r, g, b]) => {
  const j = () => (rnd() - 0.5) * 18; // a little color noise, like a real scan
  pos.push(x - W / 2, y, z - D / 2);
  // glTF vertex colors are linear; the colors above are picked as screen (sRGB) colors.
  const lin = (c) => Math.round(255 * Math.pow((Math.max(0, Math.min(255, c)) / 255 + 0.055) / 1.055, 2.4));
  col.push(...[r, g, b].map((c) => lin(c + j())), 255);
};

// Floor: gray 12 in tiles with darker grout lines.
for (let i = 0; i < 10500; i++) {
  const x = rnd() * W, z = rnd() * D;
  const grout = x % FT < 0.012 || z % FT < 0.012;
  add(x, 0, z, grout ? [62, 66, 72] : [124, 136, 146]);
}
// Walls: back (z=0), left (x=0), right (x=W). The front is left open so the camera sees in.
const wall = (n, at) => {
  for (let i = 0; i < n; i++) {
    const u = rnd(), v = rnd() * H;
    const [x, z] = at(u);
    // White tile to 4 ft, painted wall above.
    let c = v < 4 * FT ? (v % 0.2 < 0.01 ? [170, 170, 168] : [232, 232, 228]) : [178, 196, 172];
    // The water stain: a brown stain on the back wall just above the tub, where the punch item is.
    const dx = x - 0.45, dy = v - 0.95;
    if (z === 0 && dx * dx + dy * dy * 1.6 < 0.06) c = [112, 74, 38];
    add(x, v, z, c);
  }
};
wall(9000, (u) => [u * W, 0]);
wall(5200, (u) => [0, u * D]);
wall(5200, (u) => [W, u * D]);
// Tub across the end wall: a white block, its rim a little darker.
const box = (n, x0, x1, y0, y1, z0, z1, c, rim) => {
  for (let i = 0; i < n; i++) {
    const f = Math.floor(rnd() * 5); // top and four sides
    let x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0), z = z0 + rnd() * (z1 - z0);
    if (f === 0) y = y1;
    if (f === 1) z = z1;
    if (f === 2) x = x0;
    if (f === 3) x = x1;
    if (f === 4) z = z0;
    add(x, y, z, f === 0 && rim ? rim : c);
  }
};
box(3800, 0, TUB, 0, 0.55, 0, D, [245, 245, 242], [212, 214, 216]);
// The toilet on the back wall beside the tub: bowl, then the tank against the wall.
box(1100, 1.05, 1.45, 0, 0.42, 0.2, 0.7, [244, 244, 240], [226, 228, 230]);
box(700, 1.03, 1.47, 0.42, 0.8, 0, 0.2, [240, 240, 236]);
// The vanity on the back wall at the door end, a white basin on top.
box(1400, 1.95, 2.85, 0, 0.82, 0, 0.55, [150, 112, 78]);
box(1300, 1.95, 2.85, 0.82, 0.9, 0, 0.55, [240, 240, 236]);

const n = pos.length / 3;
const posBytes = new Float32Array(pos);
const colBytes = new Uint8Array(col);
const min = [0, 1, 2].map((k) => Math.min(...pos.filter((_, i) => i % 3 === k)));
const max = [0, 1, 2].map((k) => Math.max(...pos.filter((_, i) => i % 3 === k)));
const bin = Buffer.concat([Buffer.from(posBytes.buffer), Buffer.from(colBytes.buffer)]);
const gltf = {
  asset: { version: '2.0', generator: 'SmartSnagFix sample room (generated)' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'Sample 3D room' }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, mode: 0 }] }],
  buffers: [{ byteLength: bin.length }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: posBytes.byteLength },
    { buffer: 0, byteOffset: posBytes.byteLength, byteLength: colBytes.byteLength },
  ],
  accessors: [
    { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max },
    { bufferView: 1, componentType: 5121, normalized: true, count: n, type: 'VEC4' },
  ],
};
const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
const json = pad(Buffer.from(JSON.stringify(gltf)), 0x20);
const body = pad(bin, 0);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + body.length, 8);
const chunk = (len, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(len, 0);
  b.writeUInt32LE(type, 4);
  return b;
};
writeFileSync(OUT, Buffer.concat([header, chunk(json.length, 0x4e4f534a), json, chunk(body.length, 0x004e4942), body]));
console.log(`${OUT}: ${n} points, ${12 + 8 + json.length + 8 + body.length} bytes`);

// The layout, in the points' coordinates (room x -W/2..W/2, z -D/2..D/2, floor y 0). RoomPlan conventions: each
// element's transform is centred on it, column major; x along its width, z its facing; walls, doors and windows have
// depth 0. The front wall (z = D/2) has the door at the vanity end; the window sits above the tub on the back wall.
const r4 = (v) => Math.round(v * 1e4) / 1e4;
/** A transform turned by `deg` about +Y (0: width along +x, facing +z) and centred at x, y, z. */
const at = (deg, x, y, z) => {
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t), s = Math.sin(t);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1].map(r4);
};
const el = (deg, [x, y, z], dimensions) => ({ transform: at(deg, x, y, z), dimensions });
const hx = W / 2, hz = D / 2;
const layout = {
  format: 'holdpoint-room/1',
  units: 'm',
  room: 'Sample hall bath',
  capturedAt: '2026-12-01T09:00:00Z',
  walls: [
    el(0, [0, H / 2, -hz], [W, H, 0]), // back
    el(90, [-hx, H / 2, 0], [D, H, 0]), // left
    el(-90, [hx, H / 2, 0], [D, H, 0]), // right
    el(180, [0, H / 2, hz], [W, H, 0]), // front
  ],
  doors: [el(180, [1.0, 1.015, hz], [0.76, 2.03, 0])],
  windows: [el(0, [TUB / 2 - hx, 1.75, -hz], [0.6, 0.6, 0])],
  openings: [],
  floors: [{ ...el(0, [0, 0, 0], [W, D, 0]), polygon: [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]] }],
  objects: [
    { category: 'bathtub', ...el(90, [TUB / 2 - hx, 0.275, 0], [D, 0.55, TUB]) },
    { category: 'toilet', ...el(0, [1.25 - hx, 0.4, 0.35 - hz], [0.44, 0.8, 0.7]) },
    { category: 'sink', ...el(0, [2.4 - hx, 0.45, 0.275 - hz], [0.9, 0.9, 0.55]) },
  ],
};
writeFileSync(LAYOUT, JSON.stringify(layout) + '\n');
console.log(`${LAYOUT}: ${layout.walls.length} walls, ${layout.objects.length} objects`);
