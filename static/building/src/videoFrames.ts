// Reads still frames from a phone video in the browser: evenly spread, longest side 518 px (what VGGT works at),
// JPEG. Only these frames are sent on; the video never leaves the device.
import { MAX_FRAMES_CHARS } from '@app/core/roomScan';

const LONG_SIDE = 518;

function once(el: HTMLVideoElement, ev: 'loadedmetadata' | 'seeked' | 'loadeddata', ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('This video could not be read. Try an MP4 or MOV from the phone camera.')), ms);
    el.addEventListener(ev, () => (clearTimeout(t), resolve()), { once: true });
    el.addEventListener('error', () => (clearTimeout(t), reject(new Error('This video could not be read. Try an MP4 or MOV from the phone camera.'))), { once: true });
  });
}

async function seek(v: HTMLVideoElement, t: number) {
  const done = once(v, 'seeked');
  v.currentTime = t;
  await done;
}

/** A critical step's video check: up to 30 s, frames up to 768 px and 170 KB each (src/core/inspection.ts). */
export type FrameOpts = { longSide?: number; maxSeconds?: number; frameChars?: number };

export async function videoFrames(file: File, count: number, onFrame: (done: number) => void, opts: FrameOpts = {}): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  try {
    const meta = once(v, 'loadedmetadata');
    v.src = url;
    await meta;
    let duration = v.duration;
    // Some recordings report no length until the end is read.
    if (!Number.isFinite(duration)) {
      await seek(v, 1e7);
      duration = v.currentTime;
    }
    if (!(duration > 1)) throw new Error(opts.maxSeconds ? 'The video is too short. Film the step for a few seconds.' : 'The video is too short. Film the room for about 10 seconds.');
    if (opts.maxSeconds && duration > opts.maxSeconds + 0.5) throw new Error(`Keep the video under ${opts.maxSeconds} seconds.`);
    const scale = Math.min(1, (opts.longSide ?? LONG_SIDE) / Math.max(v.videoWidth, v.videoHeight, 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(v.videoWidth * scale));
    c.height = Math.max(1, Math.round(v.videoHeight * scale));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('This browser cannot read video frames.');
    const grab = (q: number) => c.toDataURL('image/jpeg', q);
    const frames: string[] = [];
    for (let i = 0; i < count; i++) {
      await seek(v, (duration * (i + 0.5)) / count);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      // A frame over its size cap is encoded again at a lower quality; the canvas keeps no EXIF.
      let q = 0.8;
      let f = grab(q);
      while (opts.frameChars && f.length > opts.frameChars && q > 0.35) f = grab((q -= 0.15));
      if (opts.frameChars && f.length > opts.frameChars) throw new Error('The frames are too large. Try a shorter video.');
      frames.push(f);
      onFrame(i + 1);
    }
    // Rare at 518 px (about 50 KB a frame), but the server would refuse it anyway: say so before sending.
    if (!opts.frameChars && frames.reduce((n, f) => n + f.length, 0) > MAX_FRAMES_CHARS) throw new Error('The frames are too large. Try a shorter video.');
    return frames;
  } finally {
    URL.revokeObjectURL(url);
    v.removeAttribute('src');
  }
}
