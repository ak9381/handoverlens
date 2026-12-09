// Photos are downscaled in the browser (max 640 px JPEG) and fingerprinted with SHA-256 before upload,
// so the 500 KB invoke limit never bites and a reused photo can be refused by its hash.
// Evidence photos come from the camera input. The app stamps the moment the photo reached it; the photo's own EXIF
// time (read from the original file first: re-encoding drops it) or the file's date wins when either is older, so a
// picked old photo is refused by the server, never passed off as new.
import { exifCapturedAt } from '@app/core/exif';
import { isForge } from './api';
import { previewNow } from './previewClock';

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
  let side = Math.min(1600, Math.max(bmp.width, bmp.height));
  for (;;) {
    const scale = side / Math.max(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    const g = c.getContext('2d')!;
    // Drawings often have a transparent background; JPEG would turn it black.
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (let q = 0.75; q >= 0.45; q -= 0.1) {
      const url = c.toDataURL('image/jpeg', q);
      if (url.length <= 450_000) return url;
    }
    side = Math.round(side * 0.8);
  }
}
