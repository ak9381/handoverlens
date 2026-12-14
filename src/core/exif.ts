// When a photo was taken, read from the JPEG's own EXIF data in the browser, and the server's rule on it.
// A small hand-written reader (no dependency): APP1 "Exif" -> TIFF -> IFD0 -> Exif IFD -> DateTimeOriginal.
// EXIF can be edited, so this raises the bar for an old photo; it does not prove the time. Pure, no Forge imports.

const DATE_ORIGINAL = 0x9003;
const DATE_DIGITIZED = 0x9004;
const OFFSET_ORIGINAL = 0x9011;
const OFFSET_DIGITIZED = 0x9012;
const EXIF_IFD = 0x8769;

/** The TIFF block inside the first APP1 Exif segment, or undefined. */
function tiffBlock(b: Uint8Array): DataView | undefined {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xd9 || marker === 0xda) return undefined; // end of image, or image data: no more metadata
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) return undefined;
    const start = i + 4;
    if (marker === 0xe1 && len >= 16 && String.fromCharCode(...b.subarray(start, start + 4)) === 'Exif' && b[start + 4] === 0 && b[start + 5] === 0) {
      return new DataView(b.buffer, b.byteOffset + start + 6, len - 8);
    }
    i += 2 + len;
  }
  return undefined;
}

/** ASCII tags of one IFD, plus the Exif IFD pointer. Offsets are checked against the block; bad ones are skipped. */
function readIfd(v: DataView, at: number, little: boolean): Map<number, string | number> {
  const out = new Map<number, string | number>();
  if (at + 2 > v.byteLength) return out;
  const n = v.getUint16(at, little);
  for (let k = 0; k < n; k++) {
    const e = at + 2 + k * 12;
    if (e + 12 > v.byteLength) break;
    const tag = v.getUint16(e, little);
    const type = v.getUint16(e + 2, little);
    const count = v.getUint32(e + 4, little);
    if (tag === EXIF_IFD && type === 4) out.set(tag, v.getUint32(e + 8, little));
    else if (type === 2 && count > 0 && count < 64) {
      const off = count <= 4 ? e + 8 : v.getUint32(e + 8, little);
      if (off + count > v.byteLength) continue;
      let s = '';
      for (let j = 0; j < count; j++) s += String.fromCharCode(v.getUint8(off + j));
      out.set(tag, s.replace(/\0+$/, '').trim());
    }
  }
  return out;
}

/**
 * The photo's capture time as an ISO string, from DateTimeOriginal (else DateTimeDigitized). With its EXIF offset
 * when present; without one it is the local time of the device reading it (the phone that took it, as a rule).
 * Undefined when the file has no readable capture time.
 */
export function exifCapturedAt(bytes: Uint8Array): string | undefined {
  try {
    const v = tiffBlock(bytes);
    if (!v || v.byteLength < 8) return undefined;
    const order = v.getUint16(0, false);
    if (order !== 0x4949 && order !== 0x4d4d) return undefined;
    const little = order === 0x4949;
    if (v.getUint16(2, little) !== 42) return undefined;
    const ifd0 = readIfd(v, v.getUint32(4, little), little);
    const ptr = ifd0.get(EXIF_IFD);
    if (typeof ptr !== 'number') return undefined;
    const exif = readIfd(v, ptr, little);
    const [dateTag, offTag] = exif.has(DATE_ORIGINAL) ? [DATE_ORIGINAL, OFFSET_ORIGINAL] : [DATE_DIGITIZED, OFFSET_DIGITIZED];
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(exif.get(dateTag) ?? ''));
    if (!m || m[1] === '0000') return undefined;
    const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
    const off = String(exif.get(offTag) ?? '');
    const ms = Date.parse(/^[+-]\d{2}:\d{2}$/.test(off) ? `${local}${off}` : local);
    return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
  } catch {
    return undefined;
  }
}

export const CAPTURE_MAX_AGE_HOURS = 48;
/** A phone's clock can lag the server's: a photo up to 10 minutes "before" the item was raised still counts. */
const CLOCK_SKEW_MS = 10 * 60_000;

/** The phone's clock may run a little ahead of the server's; more than this is refused. */
const FUTURE_SKEW_MS = 5 * 60_000;

/**
 * Why a step photo's capture time is refused, or undefined when it is fine. The app stamps every photo it takes, so
 * a missing time means the photo did not come through SmartSnagFix's camera.
 */
export function captureTimeProblem(capturedAt: unknown, raisedAt: string, now: string, since = 'this punch item was raised'): string | undefined {
  if (capturedAt === undefined || capturedAt === null || capturedAt === '') return 'Take the photo in SmartSnagFix so its time is recorded.';
  const at = Date.parse(String(capturedAt));
  if (Number.isNaN(at)) return 'The photo capture time could not be read. Take the photo again.';
  if (at > Date.parse(now) + FUTURE_SKEW_MS) return "This photo's time is in the future. Check the phone's clock and take it again.";
  if (at < Date.parse(raisedAt) - CLOCK_SKEW_MS) return `This photo was taken before ${since}. Take a new one.`;
  if (at < Date.parse(now) - CAPTURE_MAX_AGE_HOURS * 3600_000) return `This photo was taken more than ${CAPTURE_MAX_AGE_HOURS} hours ago. Take a new one.`;
  return undefined;
}
