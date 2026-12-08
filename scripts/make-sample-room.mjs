// Writes static/building/public/seed/sample-room.glb: a generated bathroom as coloured points (floor tiles, walls
// with a damp patch by the tub, a tub, a basin). Fictional and labelled "Sample 3D room" in the app. Y is up,
// metres. Deterministic, so running it again gives the same file:  node scripts/make-sample-room.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../static/building/public/seed/sample-room.glb', import.meta.url));
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const W = 2.4, D = 1.8, H = 2.4; // room: x 0..W, z 0..D, y 0..H
const pos = [];
const col = [];
const add = (x, y, z, [r, g, b]) => {
  const j = () => (rnd() - 0.5) * 18; // a little colour noise, like a real scan
  pos.push(x - W / 2, y, z - D / 2);
  // glTF vertex colours are linear; the colours above are picked as screen (sRGB) colours.
  const lin = (c) => Math.round(255 * Math.pow((Math.max(0, Math.min(255, c)) / 255 + 0.055) / 1.055, 2.4));
  col.push(...[r, g, b].map((c) => lin(c + j())), 255);
};

// Floor: grey tiles with darker grout lines.
for (let i = 0; i < 10500; i++) {
  const x = rnd() * W, z = rnd() * D;
  const grout = x % 0.3 < 0.012 || z % 0.3 < 0.012;
  add(x, 0, z, grout ? [62, 66, 72] : [124, 136, 146]);
}
// Walls: back (z=0), left (x=0), right (x=W). The front is left open so the camera sees in.
const wall = (n, at) => {
  for (let i = 0; i < n; i++) {
    const u = rnd(), v = rnd() * H;
    const [x, z] = at(u);
    // White tiles to 1.2 m, painted wall above.
    let c = v < 1.2 ? (v % 0.2 < 0.01 ? [170, 170, 168] : [232, 232, 228]) : [178, 196, 172];
    // The damp patch: a brown stain on the back wall just above the tub, where the punch item is.
    const dx = x - 1.65, dy = v - 0.95;
    if (z === 0 && dx * dx + dy * dy * 1.6 < 0.06) c = [112, 74, 38];
    add(x, v, z, c);
  }
};
wall(9000, (u) => [u * W, 0]);
wall(5200, (u) => [0, u * D]);
wall(5200, (u) => [W, u * D]);
// Tub along the back wall: a white block, its rim a little darker.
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
box(3800, 0.8, 2.4, 0, 0.55, 0, 0.72, [245, 245, 242], [212, 214, 216]);
// Basin on the left wall.
box(1300, 0, 0.45, 0.78, 0.88, 0.9, 1.4, [240, 240, 236]);

const n = pos.length / 3;
const posBytes = new Float32Array(pos);
const colBytes = new Uint8Array(col);
const min = [0, 1, 2].map((k) => Math.min(...pos.filter((_, i) => i % 3 === k)));
const max = [0, 1, 2].map((k) => Math.max(...pos.filter((_, i) => i % 3 === k)));
const bin = Buffer.concat([Buffer.from(posBytes.buffer), Buffer.from(colBytes.buffer)]);
const gltf = {
  asset: { version: '2.0', generator: 'Holdpoint sample room (generated)' },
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
console.log(`${OUT}: ${n} points`);
