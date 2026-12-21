// Room in 3D: input checks, the upload in parts, the scan record and pin, who may change it, and the PLY colours.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { RoomScanDesk } from '../src/service/roomScan';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import type { RoomScanner, ScanPoll } from '../src/service/ports';
import {
  base64ToBytes, bytesToBase64, checkFrames, cleanPin, isJpegDataUrl, joinFrames, MAX_FRAMES, MAX_FRAMES_CHARS, MIN_FRAMES, modelFormat, modelProblem, PART_CHARS,
  scanFileName, shToColour, splatColours, splitFrames, toParts,
} from '../src/core/roomScan';

const me = { accountId: 'judge' };
// A tiny real JPEG header (FF D8 FF E0) plus filler, as a data URL.
const frame = (i: number) => `data:image/jpeg;base64,${bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, i, 1, 2, 3, 4]))}`;
const frames = (n: number) => Array.from({ length: n }, (_, i) => frame(i));
/** A minimal real glTF binary (header and an empty model), padded to `size`, so the header check accepts it. */
const glb = (size = 64) => {
  const json = new TextEncoder().encode('{"asset":{"version":"2.0"}}   '.slice(0, 28));
  const b = new Uint8Array(Math.max(size, 20 + json.length));
  const dv = new DataView(b.buffer);
  b.set([0x67, 0x6c, 0x54, 0x46]);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, b.length, true);
  dv.setUint32(12, json.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  b.set(json, 20);
  return b;
};
const ply = () => new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nend_header\n');

class FakeScanner implements RoomScanner {
  sent: string[][] = [];
  next: ScanPoll = { state: 'running' };
  startError?: { error: string; unavailable?: boolean };
  async start(f: string[]) {
    if (this.startError) return this.startError;
    this.sent.push(f);
    return { scanId: '00000000-0000-0000-0000-000000000001' };
  }
  async poll() {
    return this.next;
  }
}

async function setup(scanner: RoomScanner | undefined = new FakeScanner()) {
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  let t = Date.parse('2026-12-08T06:00:00.000Z');
  let n = 0;
  const desk = new RoomScanDesk({ store, jira, confluence: new FakeConfluence(), scanner, now: () => new Date((t += 1000)).toISOString(), rand: () => String(++n) });
  await desk.seedDemo(me, {});
  const sn = (await store.listSnags()).find((s) => s.woId && s.triage !== 'pending')!;
  return { desk, store, jira, key: sn.issueKey, scanner: scanner as FakeScanner, tick: (ms: number) => (t += ms) };
}

/** Sends a string in parts as the panel does; returns the upload id. */
async function send(desk: RoomScanDesk, issueKey: string, data: string, uploadId = 'up12345678') {
  const parts = toParts(data);
  for (let i = 0; i < parts.length; i++) {
    const r = await desk.roomScanPart(me, { issueKey, uploadId, index: i, data: parts[i] });
    if (!r.ok) throw new Error(JSON.stringify(r));
  }
  return { uploadId, parts: parts.length };
}

describe('room scan inputs', () => {
  it('takes 8 to 32 real JPEG frames under the size cap, and says what is wrong otherwise', () => {
    expect(checkFrames(frames(24))).toBeNull();
    expect(checkFrames(frames(MIN_FRAMES - 1))).toMatch(/Too few frames/);
    expect(checkFrames(frames(MAX_FRAMES + 1))).toMatch(/Too many frames/);
    expect(checkFrames([...frames(9), 'data:image/png;base64,iVBORw0KGgo='])).toMatch(/not a JPEG/);
    // Labelled JPEG, but the bytes are not.
    expect(isJpegDataUrl(`data:image/jpeg;base64,${btoa('GIF89a-not-a-jpeg')}`)).toBe(false);
    const big = `data:image/jpeg;base64,/9j/${'A'.repeat(Math.ceil(MAX_FRAMES_CHARS / 10))}`;
    expect(checkFrames(Array.from({ length: 10 }, () => big))).toMatch(/too large/);
    expect(checkFrames('nope')).toMatch(/No frames/);
  });

  it('frames survive the join and the parts, and every part fits under the 500 KB invoke limit', () => {
    const f = frames(24);
    const joined = joinFrames(f);
    expect(splitFrames(toParts(joined, 10).join(''))).toEqual(f);
    expect(toParts('x'.repeat(PART_CHARS * 2 + 1)).map((p) => p.length)).toEqual([PART_CHARS, PART_CHARS, 1]);
    expect(PART_CHARS).toBeLessThan(500_000);
  });

  it('knows a GLB and a PLY by their first bytes', () => {
    expect(modelFormat(glb())).toBe('glb');
    expect(modelFormat(ply())).toBe('ply');
    expect(modelFormat(new TextEncoder().encode('<html>not a model</html>'))).toBeUndefined();
  });

  it('a pin is three finite numbers', () => {
    expect(cleanPin([1, -2.5, 0])).toEqual([1, -2.5, 0]);
    expect(cleanPin([1, 2])).toBeUndefined();
    expect(cleanPin([1, NaN, 2])).toBeUndefined();
    expect(cleanPin([1, Infinity, 2])).toBeUndefined();
    expect(cleanPin(['1', 2, 3])).toBeUndefined();
    expect(cleanPin([1e9, 0, 0])).toBeUndefined();
  });

  it('turns Gaussian splat colour terms into 0..1 and clamps', () => {
    expect(shToColour(0)).toBe(0.5);
    expect(shToColour(1)).toBeCloseTo(0.78209, 4);
    expect(shToColour(10)).toBe(1);
    expect(shToColour(-10)).toBe(0);
    const c = splatColours(new Float32Array([0, 1, -10, 10, 0, NaN]))!;
    expect([...c].map((x) => Number(x.toFixed(3)))).toEqual([0.5, 0.782, 0, 1, 0.5, 0.5]);
    // A PLY without splat terms: PLYLoader fills the mapped attribute with NaN.
    expect(splatColours(new Float32Array([NaN, NaN, NaN]))).toBeUndefined();
    expect(splatColours([])).toBeUndefined();
  });

  it('names files safely', () => {
    expect(scanFileName('glb', '2026-12-08T06:00:00.000Z')).toBe('room-scan-2026-12-08.glb');
    expect(scanFileName('ply', '2026-12-08T06:00:00.000Z', '../../My Bath<script>.PLY')).toBe('My Bathscript.ply');
  });

  it('base64 helpers round trip', () => {
    const b = new Uint8Array(70_000).map((_, i) => i % 251);
    expect(base64ToBytes(bytesToBase64(b))).toEqual(b);
  });
});

describe('scan the room (video)', () => {
  it('sends the frames, polls, then attaches the GLB to the work item and records it', async () => {
    const { desk, jira, key, scanner } = await setup();
    const up = await send(desk, key, joinFrames(frames(24)));
    const start = await desk.startRoomScan(me, { issueKey: key, ...up });
    expect(start).toEqual({ ok: true, data: { scanning: true, frames: 24 } });
    expect(scanner.sent[0]).toHaveLength(24);
    expect((await desk.getRoomScan(me, { issueKey: key })).ok && (await desk.getRoomScan(me, { issueKey: key }))).toMatchObject({ data: { scan: null, scanning: true, canEdit: true, videoScan: true } });
    expect(await desk.roomScanStatus(me, { issueKey: key })).toEqual({ ok: true, data: { state: 'running' } });

    scanner.next = { state: 'done', glb: glb(128) };
    const done = await desk.roomScanStatus(me, { issueKey: key });
    expect(done.ok && done.data.state === 'done' && done.data.scan).toMatchObject({ source: 'video', format: 'glb', frames: 24, model: 'VGGT-1B on fal', bytes: 128, fileName: 'room-scan-2026-12-08.glb' });
    const att = [...jira.attachments.values()];
    expect(att).toHaveLength(1);
    expect(att[0]).toMatchObject({ issueKey: key, mimeType: 'model/gltf-binary' });
    // Polling again does not attach twice.
    await desk.roomScanStatus(me, { issueKey: key });
    expect(jira.attachments.size).toBe(1);

    const model = await desk.getRoomScanModel(me, { issueKey: key });
    expect(model.ok && base64ToBytes(model.data.data)).toEqual(glb(128));
    expect(model.ok && model.data.parts).toBe(1);
  });

  it('refuses bad frames before anything leaves, and a second scan while one runs', async () => {
    const { desk, key, scanner } = await setup();
    let up = await send(desk, key, joinFrames(frames(5)));
    const few = await desk.startRoomScan(me, { issueKey: key, ...up });
    expect(!few.ok && few.error.message).toMatch(/Too few frames/);
    expect(scanner.sent).toHaveLength(0);
    up = await send(desk, key, joinFrames(frames(10)));
    expect((await desk.startRoomScan(me, { issueKey: key, ...up })).ok).toBe(true);
    up = await send(desk, key, joinFrames(frames(10)));
    const again = await desk.startRoomScan(me, { issueKey: key, ...up });
    expect(!again.ok && again.error.code).toBe('INVALID_STATE');
  });

  it('a scan the model refuses, or one too large, ends with a plain message', async () => {
    const { desk, key, scanner } = await setup();
    const up = await send(desk, key, joinFrames(frames(10)));
    await desk.startRoomScan(me, { issueKey: key, ...up });
    scanner.next = { state: 'failed', message: 'Scan too large, try a shorter video' };
    const r = await desk.roomScanStatus(me, { issueKey: key });
    expect(!r.ok && r.error.message).toBe('Scan too large, try a shorter video');
    expect((await desk.getRoomScan(me, { issueKey: key })).ok && (await desk.getRoomScan(me, { issueKey: key }))).toMatchObject({ data: { scanning: false } });
  });

  it('without the service set up it says so', async () => {
    const off = new FakeScanner();
    off.startError = { error: "Room scan is not set up on this site's service.", unavailable: true };
    const { desk, key } = await setup(off);
    const up = await send(desk, key, joinFrames(frames(10)));
    const r = await desk.startRoomScan(me, { issueKey: key, ...up });
    expect(!r.ok && r.error).toMatchObject({ code: 'UNAVAILABLE', message: "Room scan is not set up on this site's service." });
  });

  it('a part from an older upload is refused, and a part over the limit too', async () => {
    const { desk, key } = await setup();
    await desk.roomScanPart(me, { issueKey: key, uploadId: 'aaaaaaaa1', index: 0, data: 'x' });
    const stale = await desk.roomScanPart(me, { issueKey: key, uploadId: 'bbbbbbbb2', index: 1, data: 'y' });
    expect(stale.ok).toBe(false);
    const big = await desk.roomScanPart(me, { issueKey: key, uploadId: 'aaaaaaaa1', index: 1, data: 'x'.repeat(PART_CHARS + 1) });
    expect(big.ok).toBe(false);
    const badKey = await desk.roomScanPart(me, { issueKey: 'HL-3; DROP', uploadId: 'aaaaaaaa1', index: 0, data: 'x' });
    expect(!badKey.ok && badKey.error.code).toBe('VALIDATION');
  });
});

describe('upload a 3D file', () => {
  it('attaches a PLY and records it; a file that is not a model is refused', async () => {
    const { desk, jira, key } = await setup();
    let up = await send(desk, key, bytesToBase64(ply()));
    const r = await desk.saveRoomScanFile(me, { issueKey: key, ...up, fileName: 'bath.ply' });
    expect(r.ok && r.data.scan).toMatchObject({ source: 'file', format: 'ply', fileName: 'bath.ply' });
    expect([...jira.attachments.values()][0].fileName).toBe('bath.ply');
    up = await send(desk, key, bytesToBase64(new TextEncoder().encode('hello there, not a model')));
    const bad = await desk.saveRoomScanFile(me, { issueKey: key, ...up, fileName: 'x.glb' });
    expect(!bad.ok && bad.error.message).toMatch(/\.glb or \.ply/);
  });

  it('a file over 3.5 MB is refused with "Export at a lower quality"', async () => {
    const { desk, key } = await setup();
    const up = await send(desk, key, bytesToBase64(glb(3_600_000)));
    const r = await desk.saveRoomScanFile(me, { issueKey: key, ...up });
    expect(!r.ok && r.error.message).toMatch(/Export at a lower quality/);
  });

  it('a big file is read back in parts', async () => {
    const { desk, key } = await setup();
    const big = glb(3_000_000);
    for (let i = 48; i < big.length; i++) big[i] = i % 256; // after the glTF header
    const up = await send(desk, key, bytesToBase64(big));
    expect((await desk.saveRoomScanFile(me, { issueKey: key, ...up })).ok).toBe(true);
    const first = await desk.getRoomScanModel(me, { issueKey: key, part: 0 });
    if (!first.ok) throw new Error('no model');
    const all = [first.data.data];
    for (let i = 1; i < first.data.parts; i++) {
      const r = await desk.getRoomScanModel(me, { issueKey: key, part: i });
      if (r.ok) all.push(r.data.data);
    }
    expect(first.data.parts).toBe(2);
    expect(Buffer.from(base64ToBytes(all.join(''))).equals(Buffer.from(big))).toBe(true);
  }, 30_000);
});

describe('pin and permissions', () => {
  it('The site engineer pins the punch item; the pin never changes the gate', async () => {
    const { desk, store, key } = await setup();
    const up = await send(desk, key, bytesToBase64(glb()));
    await desk.saveRoomScanFile(me, { issueKey: key, ...up });
    const gate = async () => JSON.stringify(await desk.explainBlock(me, { issueKey: key }));
    const before = await gate();
    expect(before).toContain('"ok":true');
    expect(await desk.setRoomScanPin(me, { issueKey: key, pin: [0.5, 1, -2] })).toEqual({ ok: true, data: { pin: [0.5, 1, -2] } });
    expect(await gate()).toBe(before);
    expect((await desk.setRoomScanPin(me, { issueKey: key, pin: [1, 'x', 2] })).ok).toBe(false);
    expect(await desk.setRoomScanPin(me, { issueKey: key, pin: null })).toEqual({ ok: true, data: { pin: null } });
    expect((await store.listAudit(key)).map((a) => a.action)).toEqual(expect.arrayContaining(['room_scan_file', 'room_scan_pin', 'room_scan_pin_cleared']));
  });

  it("a contractor sees the scan on their own item but can't replace it or move the pin", async () => {
    const { desk, store, key } = await setup();
    const up = await send(desk, key, bytesToBase64(glb()));
    await desk.saveRoomScanFile(me, { issueKey: key, ...up });
    await desk.setActingRole(me, { role: 'contractor', issueKey: key });
    const view = await desk.getRoomScan(me, { issueKey: key });
    expect(view.ok && view.data).toMatchObject({ canEdit: false, scan: { source: 'file' } });
    expect((await desk.setRoomScanPin(me, { issueKey: key, pin: [0, 0, 0] })).ok).toBe(false);
    const part = await desk.roomScanPart(me, { issueKey: key, uploadId: 'cccccccc3', index: 0, data: 'x' });
    expect(!part.ok && part.error.code).toBe('FORBIDDEN_ROLE');
    // Another company's contractor can't even see it.
    await desk.setActingRole(me, { role: 'contractor', company: 'Some Other Co' });
    expect((await desk.getRoomScan(me, { issueKey: key })).ok).toBe(false);
    // Outside demo mode, a person with no SmartSnagFix role gets nothing.
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: {} });
    expect((await desk.getRoomScan({ accountId: 'stranger' }, { issueKey: key })).ok).toBe(false);
  });
});

describe('room scan on a demo site', () => {
  it('shows the labelled sample room on the video story item, and nothing once demo mode is off', async () => {
    const { desk, store } = await setup();
    const s = await store.getSettings();
    const { SEED_SNAGS } = await import('../src/seed/demodev');
    const key = s.seedKeys![SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined)];
    const r = await desk.getRoomScan(me, { issueKey: key });
    expect(r.ok && r.data.scan?.source).toBe('sample');
    expect(r.ok && r.data.scan?.sampleUrl).toBe('seed/sample-room.glb');
    const other = s.seedKeys!.find((k) => k !== key)!;
    const o = await desk.getRoomScan(me, { issueKey: other });
    expect(o.ok && o.data.scan).toBeNull();
    await store.putSettings({ ...s, demoMode: false });
    const off = await desk.getRoomScan(me, { issueKey: key });
    expect(off.ok ? off.data.scan : null).toBeNull();
  });
});

describe('modelProblem: 3D headers are checked before any loader sees them', () => {
  const ply = (header: string, body = 0) => new Uint8Array([...new TextEncoder().encode(header), ...new Uint8Array(body)]);
  const glb = (json: object, bin = 0) => {
    const j = new TextEncoder().encode(JSON.stringify(json));
    const pad = (4 - (j.length % 4)) % 4;
    const out = new Uint8Array(20 + j.length + pad + bin);
    const dv = new DataView(out.buffer);
    out.set([0x67, 0x6c, 0x54, 0x46]);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, out.length, true);
    dv.setUint32(12, j.length + pad, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.set(j, 20);
    out.fill(0x20, 20 + j.length, 20 + j.length + pad);
    return out;
  };
  it('refuses a tiny PLY that claims millions of elements with no properties (the loader would loop forever)', () => {
    expect(modelProblem(ply('ply\nformat binary_little_endian 1.0\nelement vertex 4000000\nend_header\n'))).toBeTruthy();
  });
  it('refuses a binary PLY whose rows do not fit in its bytes', () => {
    expect(modelProblem(ply('ply\nformat binary_little_endian 1.0\nelement vertex 1000\nproperty float x\nproperty float y\nproperty float z\nend_header\n', 100))).toBe('it claims more points than it has');
  });
  it('accepts a binary PLY whose rows fit', () => {
    expect(modelProblem(ply('ply\nformat binary_little_endian 1.0\nelement vertex 10\nproperty float x\nproperty float y\nproperty float z\nend_header\n', 120))).toBeUndefined();
  });
  it('refuses a GLB accessor with a huge count and no data behind it', () => {
    expect(modelProblem(glb({ asset: { version: '2.0' }, accessors: [{ count: 3_000_000, componentType: 5126, type: 'VEC3' }] }))).toBe('it claims points it does not contain');
  });
  it('accepts the shipped sample room', () => {
    const bytes = new Uint8Array(readFileSync('static/building/public/seed/sample-room.glb'));
    expect(modelProblem(bytes)).toBeUndefined();
  });
});
