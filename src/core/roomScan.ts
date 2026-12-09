// Room in 3D: the rules for a punch item's 3D room (a phone video turned into points, a 3D file from a scanner app, or
// an iPhone LiDAR scan from the SmartSnagFix Scan app with its RoomPlan layout, see ./roomLayout.ts).
// No Forge imports. The 3D file itself is a Jira attachment; this is only the small record and the input checks.
// The pin is a location only: nothing here, or anywhere, lets it change the close gate.

export type RoomScanSource = 'video' | 'file' | 'sample' | 'iphone';
export type RoomScanFormat = 'glb' | 'ply';

export type RoomScan = {
  issueKey: string;
  source: RoomScanSource;
  format: RoomScanFormat;
  fileName: string;
  /** Jira attachment id. Absent only for the built-in sample room, which ships with the app (sampleUrl). */
  attachmentId?: string;
  sampleUrl?: string;
  /** Size of the 3D file in bytes. */
  bytes: number;
  /** Still frames sent to the model (video only). */
  frames?: number;
  model?: string;
  by: string;
  at: string;
  /** The punch item's spot in the room, in the model's own coordinates. Location only. */
  pin?: [number, number, number];
  /** iPhone scans: the RoomPlan layout (walls, doors, windows, furniture) as a JSON attachment, for the dollhouse view. */
  layoutAttachmentId?: string;
  /** The sample room's layout, shipped with the app like sampleUrl. */
  sampleLayoutUrl?: string;
  /** iPhone scans: when the phone captured the room, and which app version sent it. */
  capturedAt?: string;
  app?: string;
};

/** The viewer can draw the dollhouse when the scan has a layout. */
export const hasLayout = (s: Pick<RoomScan, 'layoutAttachmentId' | 'sampleLayoutUrl'>) => !!(s.layoutAttachmentId || s.sampleLayoutUrl);

export const MIN_FRAMES = 8;
export const MAX_FRAMES = 32;
/** All frames together, as data URLs. About 24 frames at 518 px are 1 to 1.5 MB. */
export const MAX_FRAMES_CHARS = 4_000_000;
/**
 * Forge's invoke request limit from Custom UI is 500 KB, so the browser sends big payloads in parts of this many
 * characters (room for the JSON around it). Parts wait in app storage until the last one arrives.
 */
export const PART_CHARS = 450_000;
export const MAX_PARTS = 12;
/** An uploaded 3D file, raw bytes (about 4.7 MB as base64, sent in parts). */
export const MAX_FILE_BYTES = 3_500_000;
/** A scan from the model: the Worker refuses bigger ones ("try a shorter video"). */
export const MAX_SCAN_BYTES = 3_000_000;
/** The viewer reads the file back in parts this size (Forge's invoke response limit is 5 MB). */
export const READ_PART_CHARS = 3_000_000;
export const VGGT_MODEL = 'VGGT-1B on fal';

export const ISSUE_KEY = /^[A-Z][A-Z0-9]{1,9}-\d{1,7}$/;
export const UPLOAD_ID = /^[a-z0-9]{8,24}$/;
const JPEG_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const cleanIssueKey = (v: unknown): string | undefined => {
  const k = String(v ?? '').trim().toUpperCase();
  return ISSUE_KEY.test(k) ? k : undefined;
};

function headBytes(b64: string, n: number): number[] {
  const take = Math.ceil(n / 3) * 4;
  const bin = atob(b64.slice(0, take));
  return [...bin.slice(0, n)].map((c) => c.charCodeAt(0));
}

/** A JPEG data URL whose bytes really start like a JPEG (FF D8 FF). */
export function isJpegDataUrl(v: unknown): boolean {
  if (typeof v !== 'string' || !JPEG_URL.test(v)) return false;
  const b = headBytes(v.slice(v.indexOf(',') + 1), 3);
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/** null when the frames can go to the model, else what is wrong in plain words. */
export function checkFrames(frames: unknown): string | null {
  if (!Array.isArray(frames)) return 'No frames were read from the video.';
  if (frames.length < MIN_FRAMES) return `Too few frames (${frames.length}). Film a little longer, about 10 seconds.`;
  if (frames.length > MAX_FRAMES) return `Too many frames (${frames.length}); the most is ${MAX_FRAMES}.`;
  if (!frames.every(isJpegDataUrl)) return 'A frame was not a JPEG image.';
  const total = frames.reduce((n: number, f: string) => n + f.length, 0);
  if (total > MAX_FRAMES_CHARS) return 'The frames are too large. Try a shorter video.';
  return null;
}

/** Frames travel joined by new lines (a data URL never has one), so frames and files share one upload path. */
export const joinFrames = (frames: string[]) => frames.join('\n');
export const splitFrames = (joined: string) => (joined ? joined.split('\n') : []);

/** Cut a long string into upload parts. */
export function toParts(s: string, size = PART_CHARS): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
  return out.length ? out : [''];
}

/** What a 3D file is, from its first bytes: binary glTF starts "glTF", PLY starts "ply" and a new line. */
export function modelFormat(bytes: Uint8Array): RoomScanFormat | undefined {
  if (bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) return 'glb';
  if (bytes.length >= 4 && bytes[0] === 0x70 && bytes[1] === 0x6c && bytes[2] === 0x79 && (bytes[3] === 0x0a || bytes[3] === 0x0d)) return 'ply';
  return undefined;
}

export const isBase64 = (s: string) => s.length % 4 === 0 && BASE64.test(s);

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Raw size of a base64 string without decoding it. */
export const base64Bytes = (b64: string) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

/** A safe attachment name: the user's own name for an upload (letters, digits, - _ . and spaces), else a dated one. */
export function scanFileName(format: RoomScanFormat, at: string, given?: unknown): string {
  const base = String(given ?? '')
    .replace(/\.(glb|ply)$/i, '')
    .replace(/[^A-Za-z0-9 _.-]/g, '')
    .replace(/^[\s.]+/, '')
    .trim()
    .slice(0, 60);
  return `${base || `room-scan-${at.slice(0, 10)}`}.${format}`;
}

/** A pin is three finite numbers inside a generous box (scanner apps work in metres; VGGT has no true scale). */
export function cleanPin(v: unknown): [number, number, number] | undefined {
  if (!Array.isArray(v) || v.length !== 3) return undefined;
  const n = v.map((x) => (typeof x === 'number' ? x : NaN));
  if (!n.every((x) => Number.isFinite(x) && Math.abs(x) <= 10_000)) return undefined;
  return [n[0], n[1], n[2]];
}

/** Gaussian splat PLY files keep colour as spherical-harmonic DC terms; this is the usual conversion to 0..1. */
export const SH_C0 = 0.28209479177387814;
export const shToColour = (fdc: number) => Math.min(1, Math.max(0, 0.5 + SH_C0 * fdc));
/** f_dc_0..2 per point (r, g, b terms in a row) to sRGB colours 0..1; undefined when the file has no usable terms. */
export function splatColours(fdc: ArrayLike<number>): Float32Array | undefined {
  if (fdc.length === 0 || fdc.length % 3 !== 0 || !Number.isFinite(fdc[0])) return undefined;
  const out = new Float32Array(fdc.length);
  for (let i = 0; i < fdc.length; i++) out[i] = Number.isFinite(fdc[i]) ? shToColour(fdc[i]) : 0.5;
  return out;
}

export const SOURCE_LABEL: Record<RoomScanSource, string> = {
  video: '3D from your video · Meta VGGT',
  file: 'Uploaded 3D file',
  sample: 'Sample 3D room',
  iphone: 'iPhone LiDAR scan',
};

/** The most points or vertices a room may claim, far above a phone scan (VGGT about 100k, LiDAR mesh a few 100k). */
const MAX_ELEMENTS = 5_000_000;
const PLY_SIZE: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

/**
 * Checks a .glb or .ply header before any parser sees it, so a small crafted file can't make the 3D loaders allocate
 * millions of empty entries or loop forever (three's PLYLoader does on an element with a big count and no properties).
 * Returns a short reason, or undefined when the counts it claims fit in the bytes it has.
 */
export function modelProblem(bytes: Uint8Array): string | undefined {
  const fmt = modelFormat(bytes);
  if (fmt === 'glb') {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 20) return 'the file is cut short';
    const jsonLen = dv.getUint32(12, true);
    if (dv.getUint32(16, true) !== 0x4e4f534a || jsonLen > 4_000_000 || 20 + jsonLen > bytes.length) return 'its glTF header is not valid';
    let doc: { accessors?: { count?: unknown; bufferView?: unknown; sparse?: unknown }[]; bufferViews?: { byteLength?: unknown }[] };
    try {
      doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
    } catch {
      return 'its glTF header is not valid';
    }
    const accessors = Array.isArray(doc.accessors) ? doc.accessors : [];
    if (accessors.length > 10_000) return 'it has too many parts';
    let total = 0;
    for (const a of accessors) {
      const n = a?.count;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_ELEMENTS) return 'it claims too many points';
      // An accessor with no data behind it is allocated in full by the loader: only allow small ones.
      if (a.bufferView === undefined && n > 100_000) return 'it claims points it does not contain';
      total += n;
    }
    if (total > 4 * MAX_ELEMENTS) return 'it claims too many points';
    for (const v of Array.isArray(doc.bufferViews) ? doc.bufferViews : []) {
      if (typeof v?.byteLength !== 'number' || v.byteLength < 0 || v.byteLength > bytes.length) return 'it claims more data than it has';
    }
    return undefined;
  }
  if (fmt === 'ply') {
    const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 8192)));
    const end = head.indexOf('end_header');
    if (end < 0) return 'its PLY header is not valid';
    const nl = head.indexOf('\n', end);
    const body = bytes.length - (nl < 0 ? end + 10 : nl + 1);
    const lines = head.slice(0, end).split(/\r?\n/).map((l) => l.trim().split(/\s+/));
    const binary = lines.some((l) => l[0] === 'format' && /^binary_/.test(l[1] ?? ''));
    const elements: { count: number; size: number; props: number; list: boolean }[] = [];
    for (const l of lines) {
      if (l[0] === 'element') {
        const count = Number(l[2]);
        if (!Number.isInteger(count) || count < 0 || count > MAX_ELEMENTS) return 'it claims too many points';
        elements.push({ count, size: 0, props: 0, list: false });
      } else if (l[0] === 'property' && elements.length) {
        const e = elements[elements.length - 1];
        e.props++;
        if (l[1] === 'list') e.list = true;
        else e.size += PLY_SIZE[l[1] ?? ''] ?? 0;
      }
    }
    let need = 0;
    for (const e of elements) {
      if (e.count > 0 && e.props === 0) return 'its PLY header is not valid';
      // Binary: fixed-size rows must fit. ASCII or lists: at least one byte per value.
      need += binary && !e.list ? e.count * e.size : e.count * e.props;
    }
    if (need > body) return 'it claims more points than it has';
    return undefined;
  }
  return 'it is not a .glb or .ply file';
}
