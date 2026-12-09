// Room in 3D, the Worker side: fal's queue replies, the daily cap, the size cap, and the /scan routes end to end
// against a fake fal and a fake KV (the Forge token check is stubbed; a missing token is still refused).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addScan, checkFrames, falInput, MAX_GLB_BYTES, readPointCloud, readStatus, readSubmit, underScanCap } from '../remote-agent/src/scan';

// The Worker's own copy of jose (remote-agent has its own node_modules).
vi.mock('../remote-agent/node_modules/jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: async (token: string) => {
    if (token !== 'good') throw new Error('bad token');
    return { payload: { app: { installationId: 'install-1' }, context: { cloudId: 'cloud-1' } } };
  },
}));

const frame = 'data:image/jpeg;base64,/9j/4AAQ';
const frames = (n: number) => Array.from({ length: n }, () => frame);

describe('scan helpers', () => {
  it('checks frames again on the Worker', () => {
    expect(checkFrames(frames(24))).toBeNull();
    expect(checkFrames(frames(7))).toMatch(/8 to 32/);
    expect(checkFrames([...frames(9), 'https://example.com/x.jpg'])).toMatch(/JPEG/);
  });

  it("sends fal VGGT's documented inputs: points only, 100k points, confidence 50", () => {
    expect(falInput(frames(8))).toEqual({ image_urls: frames(8), export_point_cloud: true, export_depth_maps: false, export_prediction_data: false, max_points: 100000, confidence_percentile: 50 });
  });

  it("only trusts fal's own queue URLs", () => {
    const ok = { request_id: 'r1', status_url: 'https://queue.fal.run/fal-ai/vggt-1b/requests/r1/status', response_url: 'https://queue.fal.run/fal-ai/vggt-1b/requests/r1' };
    expect(readSubmit(ok)).toEqual({ requestId: 'r1', statusUrl: ok.status_url, responseUrl: ok.response_url });
    expect(readSubmit({ ...ok, status_url: 'https://evil.example/requests/r1/status' })).toBeUndefined();
    expect(readSubmit({})).toBeUndefined();
  });

  it('reads queue status: running, completed, and completed with an error', () => {
    expect(readStatus({ status: 'IN_QUEUE' })).toEqual({ state: 'running' });
    expect(readStatus({ status: 'IN_PROGRESS' })).toEqual({ state: 'running' });
    expect(readStatus({ status: 'COMPLETED' })).toEqual({ state: 'completed' });
    expect(readStatus({ status: 'COMPLETED', error: 'boom', error_type: 'runner_server_error' }).state).toBe('failed');
  });

  it('reads the point cloud file and refuses a big one', () => {
    expect(readPointCloud({ point_cloud: { url: 'https://v3.fal.media/files/x.glb', file_size: 1000 } })).toEqual({ url: 'https://v3.fal.media/files/x.glb', size: 1000 });
    expect(readPointCloud({ point_cloud: { url: 'https://v3.fal.media/files/x.glb', file_size: MAX_GLB_BYTES + 1 } })).toEqual({ error: 'Scan too large, try a shorter video' });
    expect('error' in readPointCloud({})).toBe(true);
  });

  it('counts scans per day', () => {
    expect(underScanCap(undefined, '2026-12-08', 20)).toBe(true);
    expect(underScanCap({ day: '2026-12-08', n: 20 }, '2026-12-08', 20)).toBe(false);
    expect(underScanCap({ day: '2026-12-07', n: 20 }, '2026-12-08', 20)).toBe(true);
    expect(underScanCap(undefined, '2026-12-08', 0)).toBe(false);
    expect(addScan({ day: '2026-12-07', n: 5 }, '2026-12-08')).toEqual({ day: '2026-12-08', n: 1 });
  });
});

// ---------- routes ----------
class FakeKV {
  m = new Map<string, { v: string; ttl?: number }>();
  async get(k: string, type?: 'json') {
    const e = this.m.get(k);
    return e ? (type === 'json' ? JSON.parse(e.v) : e.v) : null;
  }
  async put(k: string, v: string, o?: { expirationTtl?: number }) {
    this.m.set(k, { v, ttl: o?.expirationTtl });
  }
}

const WORKER = '../remote-agent/src/worker';
type WorkerMod = { default: { fetch(req: Request, env: Record<string, unknown>): Promise<Response> } };
const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 20, 0, 0, 0]);
let falCalls: { url: string; init?: RequestInit }[] = [];
let falStatus = 'IN_PROGRESS';
let fileSize = glbBytes.length;

beforeEach(() => {
  falCalls = [];
  falStatus = 'IN_PROGRESS';
  fileSize = glbBytes.length;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    falCalls.push({ url, init });
    const j = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });
    if (url === 'https://queue.fal.run/fal-ai/vggt-1b') return j({ request_id: 'r1', status_url: 'https://queue.fal.run/fal-ai/vggt-1b/requests/r1/status', response_url: 'https://queue.fal.run/fal-ai/vggt-1b/requests/r1' });
    if (url.endsWith('/status')) return j({ status: falStatus });
    if (url.endsWith('/requests/r1')) return j({ point_cloud: { url: 'https://v3.fal.media/files/pc.glb', content_type: 'model/gltf-binary', file_size: fileSize } });
    if (url === 'https://v3.fal.media/files/pc.glb') return new Response(glbBytes, { headers: { 'content-length': String(fileSize) } });
    return new Response('nope', { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function worker() {
  return ((await import(/* @vite-ignore */ WORKER)) as WorkerMod).default;
}
const env = (extra: Record<string, unknown> = {}) => ({ FORGE_APP_ID: 'app', STATE: new FakeKV(), FAL_KEY: 'test-key-not-real', DAILY_SCANS_CAP: '2', ...extra });
const post = (body: unknown, token = 'good') => new Request('https://w.example/scan', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = (id: string, token = 'good') => new Request(`https://w.example/scan/${id}`, { headers: { authorization: `Bearer ${token}` } });

describe('/scan routes', () => {
  it('refuses a call without a valid Forge token', async () => {
    const w = await worker();
    expect((await w.fetch(post({ frames: frames(8) }, 'bad'), env())).status).toBe(401);
    expect(falCalls).toHaveLength(0);
  });

  it('says plainly when FAL_KEY is not set', async () => {
    const w = await worker();
    const r = await w.fetch(post({ frames: frames(8) }), env({ FAL_KEY: undefined }));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "Room scan is not set up on this site's service." });
  });

  it('submits to fal with the key header, keeps only ids for a day, polls, then returns the GLB bytes', async () => {
    const w = await worker();
    const e = env();
    const r = await w.fetch(post({ frames: frames(8) }), e);
    const { scanId } = (await r.json()) as { scanId: string };
    expect(scanId).toMatch(/^[0-9a-f-]{36}$/);
    expect((falCalls[0].init?.headers as Record<string, string>).Authorization).toBe('Key test-key-not-real');
    expect(JSON.parse(String(falCalls[0].init?.body))).toMatchObject({ max_points: 100000, export_point_cloud: true });
    const kept = e.STATE.m.get(`scan:${scanId}`)!;
    expect(kept.ttl).toBe(86_400);
    expect(kept.v).not.toContain('base64');

    expect(await (await w.fetch(get(scanId), e)).json()).toEqual({ state: 'running' });
    falStatus = 'COMPLETED';
    const done = await w.fetch(get(scanId), e);
    expect(done.headers.get('content-type')).toBe('model/gltf-binary');
    expect(new Uint8Array(await done.arrayBuffer())).toEqual(glbBytes);
  });

  it('refuses a scan that is too large, and stops at the daily cap', async () => {
    const w = await worker();
    const e = env();
    const { scanId } = (await (await w.fetch(post({ frames: frames(8) }), e)).json()) as { scanId: string };
    falStatus = 'COMPLETED';
    fileSize = MAX_GLB_BYTES + 1;
    expect(await (await w.fetch(get(scanId), e)).json()).toEqual({ state: 'failed', message: 'Scan too large, try a shorter video' });
    await w.fetch(post({ frames: frames(8) }), e);
    const third = await w.fetch(post({ frames: frames(8) }), e);
    expect(third.status).toBe(429);
  });

  it("one site's used-up day does not stop another site; the total cap still applies", async () => {
    const w = await worker();
    const today = new Date().toISOString().slice(0, 10);
    const e = env();
    e.STATE.m.set('scans:other-site', { v: JSON.stringify({ day: today, n: 2 }) });
    expect((await w.fetch(post({ frames: frames(8) }), e)).status).toBe(200);
    expect(e.STATE.m.has('scans:install-1')).toBe(true);
    const full = env({ DAILY_SCANS_TOTAL_CAP: '1' });
    full.STATE.m.set('scans', { v: JSON.stringify({ day: today, n: 1 }) });
    expect((await w.fetch(post({ frames: frames(8) }), full)).status).toBe(429);
  });

  it("another site's token can't poll this site's scan", async () => {
    const w = await worker();
    const e = env();
    const { scanId } = (await (await w.fetch(post({ frames: frames(8) }), e)).json()) as { scanId: string };
    const job = JSON.parse(e.STATE.m.get(`scan:${scanId}`)!.v);
    e.STATE.m.set(`scan:${scanId}`, { v: JSON.stringify({ ...job, install: 'other-site' }) });
    expect((await w.fetch(get(scanId), e)).status).toBe(404);
  });
});
