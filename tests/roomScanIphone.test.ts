// Room in 3D, iPhone route: getRoomScan adopts the SmartSnagFix Scan app's issue property only when the files are on the
// same work item, sent by someone who may add a room, small enough, really glTF, with a valid layout, and newer.
import { describe, expect, it } from 'vitest';
import { RoomScanDesk } from '../src/service/roomScan';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import { bytesToBase64, MAX_FILE_BYTES, toParts } from '../src/core/roomScan';
import { LAYOUT_FORMAT, PHONE_SCAN_PROPERTY } from '../src/core/roomLayout';

const me = { accountId: 'judge' };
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
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.2, -0.9, 1];
const layoutJson = (extra: Record<string, unknown> = {}) =>
  new TextEncoder().encode(JSON.stringify({ format: LAYOUT_FORMAT, units: 'm', walls: [{ transform: ID, dimensions: [2.4, 2.4, 0] }], objects: [{ category: 'toilet', transform: ID, dimensions: [0.4, 0.8, 0.7] }], ...extra }));

async function setup() {
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  // The server's clock: every phone capture time in these tests is a little before it, as on a real phone.
  let t = Date.parse('2026-12-08T07:30:00.000Z');
  let n = 0;
  const desk = new RoomScanDesk({ store, jira, confluence: new FakeConfluence(), now: () => new Date((t += 1000)).toISOString(), rand: () => String(++n) });
  await desk.seedDemo(me, {});
  const snags = (await store.listSnags()).filter((s) => s.woId && s.triage !== 'pending');
  return { desk, store, jira, key: snags[0].issueKey, other: snags[1].issueKey, tick: (ms: number) => (t += ms) };
}

/** What the phone app does: attach the files as its signed-in person, then set the property. */
async function phoneSends(jira: FakeJira, key: string, o: { author?: string; onKey?: string; bytes?: Uint8Array; layout?: Uint8Array | null; capturedAt?: string; pin?: unknown } = {}) {
  const author = o.author ?? 'judge';
  const g = await jira.attachFrom(author, o.onKey ?? key, 'room-20261208-0630.glb', o.bytes ?? glb(), 'model/gltf-binary');
  const l = o.layout === null ? null : await jira.attachFrom(author, key, 'room-20261208-0630.layout.json', o.layout ?? layoutJson(), 'application/json');
  await jira.setIssueProperty(key, PHONE_SCAN_PROPERTY, { v: 1, glb: g.id, layout: l?.id ?? null, pin: 'pin' in o ? o.pin : [0.45, 0.95, -0.9], capturedAt: o.capturedAt ?? '2026-12-08T06:30:00Z', app: 'SmartSnagFix Scan 1.0' });
  return { glb: g.id, layout: l?.id };
}
const view = async (desk: RoomScanDesk, key: string) => {
  const r = await desk.getRoomScan(me, { issueKey: key });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data;
};

describe('iPhone scan intake', () => {
  it('adopts a good scan: labelled iPhone, with its layout and pin, audited, and the layout readable', async () => {
    const { desk, store, jira, key } = await setup();
    const ids = await phoneSends(jira, key);
    const v = await view(desk, key);
    expect(v.note).toBeUndefined();
    expect(v.videoScan).toBe(false); // no scanner set up: the panel hides "Scan the room"
    expect(v.scan).toMatchObject({ source: 'iphone', attachmentId: ids.glb, layoutAttachmentId: ids.layout, pin: [0.45, 0.95, -0.9], capturedAt: '2026-12-08T06:30:00.000Z', app: 'SmartSnagFix Scan 1.0' });
    expect((await store.listAudit(key)).filter((a) => a.action === 'room_scan_iphone')).toHaveLength(1);
    const lay = await desk.getRoomScanLayout(me, { issueKey: key });
    expect(lay.ok && lay.data.layout.objects[0].category).toBe('toilet');
    // Opening the panel again does not adopt it twice.
    await view(desk, key);
    expect((await store.listAudit(key)).filter((a) => a.action === 'room_scan_iphone')).toHaveLength(1);
  });

  it('a scan without a layout is fine (no dollhouse, the scan view only)', async () => {
    const { desk, jira, key } = await setup();
    await phoneSends(jira, key, { layout: null, pin: null });
    const v = await view(desk, key);
    expect(v.scan?.source).toBe('iphone');
    expect(v.scan?.layoutAttachmentId).toBeUndefined();
    expect(v.scan?.pin).toBeUndefined();
    expect((await desk.getRoomScanLayout(me, { issueKey: key })).ok).toBe(false);
  });

  it('ignores files attached to another punch item', async () => {
    const { desk, jira, key, other } = await setup();
    await phoneSends(jira, key, { onKey: other });
    const v = await view(desk, key);
    expect(v.scan).toBeNull();
    expect(v.note).toBe('An iPhone scan was ignored: its 3D file is not on this punch item.');
  });

  it("ignores a scan sent by someone who can't add scans (a contractor, or no SmartSnagFix role)", async () => {
    const { desk, store, jira, key } = await setup();
    await store.setPersona('crew-7', 'contractor');
    await phoneSends(jira, key, { author: 'crew-7' });
    let v = await view(desk, key);
    expect(v.scan).toBeNull();
    expect(v.note).toBe("An iPhone scan was ignored: it was sent by someone who can't add scans.");
    // Outside demo mode: someone with no role at all.
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: { judge: 'qa' } });
    await phoneSends(jira, key, { author: 'stranger', capturedAt: '2026-12-08T06:40:00Z' });
    v = await view(desk, key);
    expect(v.note).toMatch(/can't add scans/);
    // The QA in the role map is fine.
    await phoneSends(jira, key, { author: 'judge', capturedAt: '2026-12-08T06:50:00Z' });
    v = await view(desk, key);
    expect(v.scan?.source).toBe('iphone');
    expect(v.note).toBeUndefined();
  });

  it('ignores a 3D file over the size cap or one that is not glTF, and a bad layout', async () => {
    const { desk, jira, key } = await setup();
    await phoneSends(jira, key, { bytes: glb(MAX_FILE_BYTES + 1) });
    expect((await view(desk, key)).note).toMatch(/3D file is too large/);
    await phoneSends(jira, key, { bytes: new TextEncoder().encode('PK\u0003\u0004 a zip, not a model'), capturedAt: '2026-12-08T06:31:00Z' });
    expect((await view(desk, key)).note).toMatch(/not a glTF model/);
    await phoneSends(jira, key, { layout: layoutJson({ format: 'other/1' }), capturedAt: '2026-12-08T06:32:00Z' });
    expect((await view(desk, key)).note).toMatch(/room layout could not be read/);
    await jira.setIssueProperty(key, PHONE_SCAN_PROPERTY, { v: 2, glb: '1' });
    const v = await view(desk, key);
    expect(v.note).toMatch(/ignored/);
    expect(v.scan).toBeNull();
  });

  it('keeps a newer room: an older phone scan is skipped quietly, a newer one replaces it', async () => {
    const { desk, store, jira, key } = await setup();
    // A file uploaded in the panel at about 07:30.
    const parts = toParts(bytesToBase64(glb()));
    for (let i = 0; i < parts.length; i++) await desk.roomScanPart(me, { issueKey: key, uploadId: 'up12345678', index: i, data: parts[i] });
    expect((await desk.saveRoomScanFile(me, { issueKey: key, uploadId: 'up12345678', parts: parts.length })).ok).toBe(true);
    await phoneSends(jira, key, { capturedAt: '2026-12-08T05:00:00Z' });
    let v = await view(desk, key);
    expect(v.scan?.source).toBe('file');
    expect(v.note).toBeUndefined();
    await phoneSends(jira, key, { capturedAt: '2026-12-08T07:35:00Z' });
    v = await view(desk, key);
    expect(v.scan?.source).toBe('iphone');
    // A file uploaded after that wins, and the same phone property is not adopted again.
    for (let i = 0; i < parts.length; i++) await desk.roomScanPart(me, { issueKey: key, uploadId: 'up87654321', index: i, data: parts[i] });
    await desk.saveRoomScanFile(me, { issueKey: key, uploadId: 'up87654321', parts: parts.length });
    v = await view(desk, key);
    expect(v.scan?.source).toBe('file');
    expect((await store.listAudit(key)).filter((a) => a.action === 'room_scan_iphone')).toHaveLength(1);
  });

  it('replaces the sample room on the demo story item', async () => {
    const { desk, store, jira } = await setup();
    const s = await store.getSettings();
    const { SEED_SNAGS } = await import('../src/seed/demodev');
    const story = s.seedKeys![SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined)];
    const before = await view(desk, story);
    expect(before.scan).toMatchObject({ source: 'sample', sampleLayoutUrl: 'seed/sample-room.layout.json' });
    await phoneSends(jira, story);
    expect((await view(desk, story)).scan?.source).toBe('iphone');
  });

  it('the pin and the scan never change the gate', async () => {
    const { desk, jira, key } = await setup();
    const gate = async () => JSON.stringify([await desk.explainBlock(me, { issueKey: key }), await desk.validateClose(key)]);
    const before = await gate();
    await phoneSends(jira, key, { pin: [0.1, 0.2, 0.3] });
    expect((await view(desk, key)).scan?.pin).toEqual([0.1, 0.2, 0.3]);
    expect(await gate()).toBe(before);
    await desk.setRoomScanPin(me, { issueKey: key, pin: [1, 1, 1] });
    expect(await gate()).toBe(before);
  });

  it('a person who cannot see the punch item gets no layout', async () => {
    const { desk, store, jira, key } = await setup();
    await phoneSends(jira, key);
    await view(desk, key);
    await desk.setActingRole(me, { role: 'contractor', company: 'Some Other Co' });
    expect((await desk.getRoomScanLayout(me, { issueKey: key })).ok).toBe(false);
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: {} });
    expect((await desk.getRoomScanLayout({ accountId: 'stranger' }, { issueKey: key })).ok).toBe(false);
  });

  it('a replay of the stored file (or an older one) is skipped, even with a newer capture time', async () => {
    const { desk, jira, key } = await setup();
    const first = await phoneSends(jira, key, { capturedAt: '2026-12-08T07:00:00Z' });
    expect((await view(desk, key)).scan?.attachmentId).toBe(first.glb);
    // Someone with edit rights points the property back at the same file with a later time and a new pin.
    await jira.setIssueProperty(key, PHONE_SCAN_PROPERTY, { v: 1, glb: first.glb, layout: first.layout, pin: [9, 9, 9], capturedAt: '2026-12-08T07:20:00Z', app: 'SmartSnagFix Scan 1.0' });
    const v = await view(desk, key);
    expect(v.scan?.pin).toEqual([0.45, 0.95, -0.9]);
    expect(v.note).toBeUndefined();
  });

  it('a moment when Jira cannot hand over the file is retried, not remembered as a refusal', async () => {
    const { desk, jira, key } = await setup();
    const read = jira.readAttachment.bind(jira);
    jira.readAttachment = async () => undefined;
    await phoneSends(jira, key);
    expect((await view(desk, key)).note).toMatch(/waiting: its 3D file could not be read/);
    jira.readAttachment = read;
    const v = await view(desk, key);
    expect(v.scan?.source).toBe('iphone');
    expect(v.note).toBeUndefined();
  });

  it('a capture time far in the future is refused, so it can never make later scans look older', async () => {
    const { desk, jira, key } = await setup();
    await phoneSends(jira, key, { capturedAt: '2026-12-09T07:00:00Z' });
    expect((await view(desk, key)).note).toMatch(/capture time/);
  });
});
