// Photos are downscaled in the browser (max 640 px JPEG) and fingerprinted with SHA-256 before upload,
// so the 500 KB invoke limit never bites and a reused photo can be refused by its hash.
// Evidence photos come from the camera input. The app stamps the moment the photo reached it; the photo's own EXIF
// time (read from the original file first: re-encoding drops it) or the file's date wins when either is older, so a
// picked old photo is refused by the server, never passed off as new.
import { exifCapturedAt } from '@app/core/exif';
import { isForge } from './api';
import { previewNow } from './previewClock';
import { CROP_MAX_BYTES, cropBox, dataUrlBytes } from './phoneMath';

/** When the photo was taken: its EXIF time, else the older of the file's date and now (the moment the app got it). */
async function captureTime(file: File): Promise<string> {
  let exif: string | undefined;
  try {
    exif = exifCapturedAt(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
  } catch {
    exif = undefined;
  }
  if (exif) return exif;
  // The local preview runs on site hours (previewClock): its photos take that clock's time, like its service does.
  if (!isForge) return previewNow();
  const now = Date.now();
  return new Date(file.lastModified > 0 ? Math.min(file.lastModified, now) : now).toISOString();
}

export async function preparePhoto(file: File): Promise<{ dataUrl: string; sha: string; capturedAt: string }> {
  const capturedAt = await captureTime(file);
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * scale));
  c.height = Math.max(1, Math.round(bmp.height * scale));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  let q = 0.72;
  let dataUrl = c.toDataURL('image/jpeg', q);
  while (dataUrl.length > 200_000 && q > 0.3) {
    q -= 0.12;
    dataUrl = c.toDataURL('image/jpeg', q);
  }
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (ch) => ch.charCodeAt(0));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { dataUrl, sha, capturedAt };
}

/**
 * A plan image for a unit type: at most 1600 px on the longest side, JPEG about 0.75, and under 450,000 characters
 * so it fits one invoke (500 KB). The server stores it in chunks under the 240 KiB storage value limit.
 */
export async function preparePlan(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  // Drawings often have a transparent background; JPEG would turn it black.
  return encodePlan(bmp, bmp.width, bmp.height, paper());
}

/** A drawing at an image URL (such as the sample plans' SVG data URLs), as a plan image the same size preparePlan makes. */
export async function planFromUrl(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return encodePlan(img, img.naturalWidth, img.naturalHeight, paper());
}

/** The plan's margin: the stamp's light token, light in both themes, so a drawing's black lines read on it. */
const paper = () => getComputedStyle(document.documentElement).getPropertyValue('--hl-on-stamp').trim();

function encodePlan(src: CanvasImageSource, w: number, h: number, bg: string): string {
  let side = Math.min(1600, Math.max(w, h));
  for (;;) {
    const scale = side / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext('2d')!;
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    for (let q = 0.75; q >= 0.45; q -= 0.1) {
      const url = c.toDataURL('image/jpeg', q);
      if (url.length <= 450_000) return url;
    }
    side = Math.round(side * 0.8);
  }
}

/**
 * crop.jpg from the full photo: the square around the pin, a fresh JPEG (so no EXIF), quality 0.85 down to 0.45, then
 * three quarters the size, until it fits 170 KB. Undefined when it never fits or the image cannot be read.
 */
export async function cropAround(src: Blob | string, px: number, py: number): Promise<string | undefined> {
  try {
    const bmp = typeof src === 'string' ? await createImageBitmap(await (await fetch(src)).blob()) : await createImageBitmap(src);
    const b = cropBox(bmp.width, bmp.height, px, py);
    let out = b.out;
    for (let round = 0; round < 5; round++) {
      const c = document.createElement('canvas');
      c.width = c.height = out;
      c.getContext('2d')!.drawImage(bmp, b.x, b.y, b.side, b.side, 0, 0, out, out);
      for (let q = 0.85; q >= 0.45; q -= 0.1) {
        const url = c.toDataURL('image/jpeg', q);
        if (dataUrlBytes(url) <= CROP_MAX_BYTES) return url;
      }
      out = Math.floor((out * 3) / 4);
    }
  } catch {
    // No crop: the server cuts its own square from the photo around the pin.
  }
  return undefined;
}
