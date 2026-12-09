// Room in 3D: the Worker's side, with no network and no secrets (unit tested from the root tests/).
// Frames go to fal's queue for Meta's VGGT (fal-ai/vggt-1b); the point cloud comes back as a GLB.
// fal queue API: POST https://queue.fal.run/<model> returns request_id, status_url and response_url; status is
// IN_QUEUE, IN_PROGRESS or COMPLETED (a failed request is COMPLETED with an `error` field).

export const FAL_MODEL = 'fal-ai/vggt-1b';
export const FAL_SUBMIT_URL = `https://queue.fal.run/${FAL_MODEL}`;
export const MIN_FRAMES = 8;
export const MAX_FRAMES = 32;
export const MAX_FRAMES_CHARS = 4_000_000;
/** The GLB handed back to Forge: bigger ones are refused with a plain message. */
export const MAX_GLB_BYTES = 3_000_000;
export const SCAN_TTL_S = 86_400;
export const NOT_SET_UP = "Room scan is not set up on this site's service.";
export const TOO_LARGE = 'Scan too large, try a shorter video';
export const SCAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the Worker keeps for one scan, for one day: ids and fal's own URLs, never the frames or the model. */
export type ScanJob = { install: string; requestId: string; statusUrl: string; responseUrl: string; at: string };

/** null when the frames can go, else why not. The Forge side checked them already; this is the second lock. */
export function checkFrames(frames: unknown): string | null {
  if (!Array.isArray(frames) || frames.length < MIN_FRAMES || frames.length > MAX_FRAMES) return `Send ${MIN_FRAMES} to ${MAX_FRAMES} frames.`;
  if (!frames.every((f) => typeof f === 'string' && f.startsWith('data:image/jpeg;base64,'))) return 'Frames must be JPEG data URLs.';
  if (frames.reduce((n: number, f: string) => n + f.length, 0) > MAX_FRAMES_CHARS) return 'The frames are too large.';
  return null;
}

/** fal's input for VGGT: points only (no depth maps or per-frame data), at most 100k points, the surer half. */
export function falInput(frames: string[]) {
  return { image_urls: frames, export_point_cloud: true, export_depth_maps: false, export_prediction_data: false, max_points: 100_000, confidence_percentile: 50 };
}

const QUEUE_URL = /^https:\/\/queue\.fal\.run\/[A-Za-z0-9/_.-]+$/;

/** The submit reply, checked: only fal's own queue URLs are ever called back. */
export function readSubmit(b: unknown): Pick<ScanJob, 'requestId' | 'statusUrl' | 'responseUrl'> | undefined {
  const r = (b ?? {}) as { request_id?: unknown; status_url?: unknown; response_url?: unknown };
  if (typeof r.request_id !== 'string' || typeof r.status_url !== 'string' || typeof r.response_url !== 'string') return undefined;
  if (!QUEUE_URL.test(r.status_url) || !QUEUE_URL.test(r.response_url)) return undefined;
  return { requestId: r.request_id, statusUrl: r.status_url, responseUrl: r.response_url };
}

export type StatusRead = { state: 'running' } | { state: 'completed' } | { state: 'failed'; message: string };
export function readStatus(b: unknown): StatusRead {
  const r = (b ?? {}) as { status?: unknown; error?: unknown };
  if (r.status === 'IN_QUEUE' || r.status === 'IN_PROGRESS') return { state: 'running' };
  if (r.status === 'COMPLETED' && !r.error) return { state: 'completed' };
  if (r.status === 'COMPLETED') return { state: 'failed', message: 'The 3D model could not read this video. Film again slowly, walking around the room.' };
  return { state: 'failed', message: 'The 3D service sent an answer SmartSnagFix does not understand. Try again.' };
}

/** The point cloud file from VGGT's result (`point_cloud` is a File: url, content_type, file_name, file_size). */
export function readPointCloud(b: unknown): { url: string; size?: number } | { error: string } {
  const pc = ((b ?? {}) as { point_cloud?: { url?: unknown; file_size?: unknown } }).point_cloud;
  if (!pc || typeof pc.url !== 'string' || !pc.url.startsWith('https://')) return { error: 'The 3D model returned no points. Try a longer, steadier video.' };
  const size = typeof pc.file_size === 'number' ? pc.file_size : undefined;
  if (size !== undefined && size > MAX_GLB_BYTES) return { error: TOO_LARGE };
  return { url: pc.url, ...(size !== undefined ? { size } : {}) };
}

/** Today's scans against the daily cap. */
export type ScanCount = { day: string; n: number };
export function underScanCap(c: ScanCount | undefined, today: string, cap: number): boolean {
  return cap > 0 && (!c || c.day !== today || c.n < cap);
}
export const addScan = (c: ScanCount | undefined, today: string): ScanCount => ({ day: today, n: c && c.day === today ? c.n + 1 : 1 });
