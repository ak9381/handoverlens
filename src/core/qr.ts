// A QR code for the door sign: version 1 (21 x 21), error correction M, alphanumeric mode. Enough for "SSF-DOOR:" and
// a 6-character door code (20 characters at most). Written here, not added as a dependency, because the sign needs only
// this one size. Follows ISO/IEC 18004; tests/compete3.test.ts holds it to the qrencode tool's own output.
// Pure, no Forge imports.

const AN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const SIZE = 21;
const DATA_CW = 16;
const EC_CW = 10;

/** What the door sign's QR code holds: the code with a prefix, so a scan of any other QR code is not taken for one. */
export const doorQrText = (code: string) => `SSF-DOOR:${code}`;

/** The door code in a scanned QR text ("SSF-DOOR:K7Q2XM"), or undefined when it is not a door sign. */
export function doorFromQr(raw: string): string | undefined {
  const m = /^SSF-DOOR:([A-Z0-9]{6})$/.exec(raw.trim().toUpperCase());
  return m?.[1];
}

/** GF(256) multiply with the QR polynomial 0x11D. */
function mul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = mul(r[j], root);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    root = mul(root, 0x02);
  }
  return r;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const r = divisor.map(() => 0);
  for (const b of data) {
    const f = b ^ (r.shift() as number);
    r.push(0);
    divisor.forEach((d, i) => (r[i] ^= mul(d, f)));
  }
  return r;
}

/** The 16 data codewords and 10 error correction codewords for this text. */
function codewords(text: string): number[] {
  if (text.length > 20 || [...text].some((c) => !AN.includes(c))) throw new Error('QR: up to 20 characters of 0-9, A-Z, space and $%*+-./:');
  const bits: number[] = [];
  const put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(0b0010, 4);
  put(text.length, 9);
  for (let i = 0; i < text.length; i += 2) {
    if (i + 1 < text.length) put(AN.indexOf(text[i]) * 45 + AN.indexOf(text[i + 1]), 11);
    else put(AN.indexOf(text[i]), 6);
  }
  const cap = DATA_CW * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = Array.from({ length: DATA_CW }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  return [...data, ...rsRemainder(data, rsDivisor(EC_CW))];
}

type Grid = { dark: boolean[][]; fixed: boolean[][] };

function base(): Grid {
  const dark = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false));
  const fixed = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false));
  const set = (x: number, y: number, d: boolean) => { dark[y][x] = d; fixed[y][x] = true; };
  for (let i = 0; i < SIZE; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // Format areas are reserved now and written with the mask.
  format({ dark, fixed }, 0);
  return { dark, fixed };
}

/** The 15 format bits (level M, this mask) in both copies, and the dark module. */
function format(g: Grid, mask: number) {
  const data = (0b00 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  const set = (x: number, y: number, d: boolean) => { g.dark[y][x] = d; g.fixed[y][x] = true; };
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, bit(i));
  set(8, SIZE - 8, true);
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function place(g: Grid, cw: number[]) {
  let i = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < SIZE; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? SIZE - 1 - vert : vert;
        if (!g.fixed[y][x] && i < cw.length * 8) {
          g.dark[y][x] = ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }
}

/** The usual penalty (runs, 2 x 2 blocks, finder-like runs, dark balance): the lowest picks the mask. */
function penalty(d: boolean[][]): number {
  let p = 0;
  const lines = [...d, ...d[0].map((_, x) => d.map((r) => r[x]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) p += run - 2;
        run = 1;
      }
    }
    const s = line.map((b) => (b ? '1' : '0')).join('');
    p += 40 * ((s.match(/(?=10111010000)/g)?.length ?? 0) + (s.match(/(?=00001011101)/g)?.length ?? 0));
  }
  for (let y = 0; y < SIZE - 1; y++) for (let x = 0; x < SIZE - 1; x++) if (d[y][x] === d[y][x + 1] && d[y][x] === d[y + 1][x] && d[y][x] === d[y + 1][x + 1]) p += 3;
  const darkN = d.flat().filter(Boolean).length;
  p += 10 * Math.floor(Math.abs(darkN * 20 - SIZE * SIZE * 10) / (SIZE * SIZE));
  return p;
}

/** The QR modules, rows of true for dark. mask: force one mask (tests); otherwise the lowest penalty wins. */
export function qrModules(text: string, mask?: number): boolean[][] {
  const cw = codewords(text);
  let best: { p: number; dark: boolean[][] } | undefined;
  for (const m of mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [mask]) {
    const g = base();
    place(g, cw);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!g.fixed[y][x] && MASKS[m](x, y)) g.dark[y][x] = !g.dark[y][x];
    format(g, m);
    const p = penalty(g.dark);
    if (!best || p < best.p) best = { p, dark: g.dark };
  }
  return best!.dark;
}

/** One SVG path for the dark modules, in module units (draw it in a viewBox of 0 0 21 21 plus the quiet zone). */
export const qrPath = (m: boolean[][]): string => m.flatMap((row, y) => row.flatMap((d, x) => (d ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
