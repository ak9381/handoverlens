// Capture time: the browser reads when a photo was taken from its EXIF data; the server refuses a step photo taken
// before the punch item was raised or more than 48 hours before it is recorded. No capture time: refused (the app
// stamps every photo it takes, so a missing time means the photo did not come through SmartSnagFix's camera).
import { describe, expect, it } from 'vitest';
import { captureTimeProblem, exifCapturedAt } from '../src/core/exif';
import { makeService, photo } from './helpers';

/** A minimal JPEG: SOI, one APP1 Exif segment (IFD0 -> Exif IFD with the given ASCII tags), EOI. */
function jpegWithExif(tags: Record<number, string>, little = true): Uint8Array {
  const entries = Object.entries(tags).map(([t, v]) => [Number(t), `${v}\0`] as const);
  const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (little ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  // TIFF: header (8) + IFD0 with one entry (2 + 12 + 4 = 18) at 8; Exif IFD at 26 with n entries; strings after.
  const exifAt = 26;
  const exifSize = 2 + entries.length * 12 + 4;
  const dataAt = exifAt + exifSize;
  const tiff: number[] = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8)];
  tiff.push(...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifAt), ...u32(0));
  const strings: number[] = [];
  tiff.push(...u16(entries.length));
  for (const [tag, v] of entries) {
    tiff.push(...u16(tag), ...u16(2), ...u32(v.length), ...u32(dataAt + strings.length));
    strings.push(...[...v].map((c) => c.charCodeAt(0)));
  }
  tiff.push(...u32(0), ...strings);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xd9]);
}

describe('EXIF capture time', () => {
  it('reads DateTimeOriginal with its offset, in either byte order', () => {
    const tags = { 0x9003: '2026:12:07 14:05:09', 0x9011: '+05:30' };
    expect(exifCapturedAt(jpegWithExif(tags))).toBe('2026-12-07T08:35:09.000Z');
    expect(exifCapturedAt(jpegWithExif(tags, false))).toBe('2026-12-07T08:35:09.000Z');
  });

  it('without an offset it is the local time of the device reading it', () => {
    expect(exifCapturedAt(jpegWithExif({ 0x9003: '2026:12:07 14:05:09' }))).toBe(new Date('2026-12-07T14:05:09').toISOString());
  });

  it('falls back to DateTimeDigitized, and gives nothing for a photo without EXIF or with a bad date', () => {
    expect(exifCapturedAt(jpegWithExif({ 0x9004: '2026:12:07 14:05:09', 0x9012: 'junk' }))).toBe(new Date('2026-12-07T14:05:09').toISOString());
    expect(exifCapturedAt(jpegWithExif({ 0x9004: '2026:12:07 14:05:09', 0x9012: '+00:00' }))).toBe('2026-12-07T14:05:09.000Z');
    expect(exifCapturedAt(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeUndefined();
    expect(exifCapturedAt(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeUndefined();
    expect(exifCapturedAt(jpegWithExif({ 0x9003: '0000:00:00 00:00:00' }))).toBeUndefined();
    expect(exifCapturedAt(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 40, 0x45, 0x78]))).toBeUndefined();
  });
});

describe('capture time rule', () => {
  const raisedAt = '2026-12-05T10:00:00.000Z';
  const now = '2026-12-07T10:00:00.000Z';
  it('refuses before the item was raised, more than 48 hours old, or unknown', () => {
    expect(captureTimeProblem(undefined, raisedAt, now)).toMatch(/Take the photo in SmartSnagFix/);
    expect(captureTimeProblem('2026-12-06T09:00:00.000Z', raisedAt, now)).toBeUndefined();
    expect(captureTimeProblem('2026-12-05T09:00:00.000Z', '2026-12-04T00:00:00.000Z', now)).toMatch(/more than 48 hours/);
    expect(captureTimeProblem('2026-12-05T09:45:00.000Z', raisedAt, now)).toMatch(/before this punch item was raised/);
    expect(captureTimeProblem('2026-12-05T09:55:00.000Z', raisedAt, '2026-12-06T10:00:00.000Z')).toBeUndefined(); // phone clock a few minutes behind
    expect(captureTimeProblem('not a date', raisedAt, now)).toMatch(/capture time/);
  });
});

describe('recording a step with a capture time', () => {
  it('stores it, refuses an old photo, and refuses an unknown time', async () => {
    const m = makeService();
    await m.svc.seedDemo({ accountId: 'akash' }, {});
    const me = { accountId: 'akash' };
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    const raisedAt = (await m.store.getSnag('HL-3'))!.raisedAt;
    const before = new Date(Date.parse(raisedAt) - 3600_000).toISOString();
    const old = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'old'), capturedAt: before });
    expect(!old.ok && old.error.message).toMatch(/before this punch item was raised/);
    const stale = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'stale'), capturedAt: '2026-12-01T06:00:00.000Z' });
    expect(!stale.ok && stale.error.message).toMatch(/more than 48 hours/);
    const fresh = '2026-12-06T05:30:00.000Z';
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'fresh'), capturedAt: fresh })).ok).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((r) => r.seq === 3 && !r.seeded)?.capturedAt).toBe(fresh);
    const unknown = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 4, photoKey: await photo(m.svc, me, 'HL-3', 'unknown'), capturedAt: undefined });
    expect(!unknown.ok && unknown.error.message).toMatch(/Take the photo in SmartSnagFix/);
  });

  it('the portal applies the same rule', async () => {
    const m = makeService();
    await m.svc.seedDemo({ accountId: 'akash' }, {});
    m.jira.links.set('DCP-1', 'HL-3');
    const sub = { accountId: 'portal-customer-1' };
    const { jpeg } = await import('./helpers');
    const r = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('portal-old'), capturedAt: '2026-11-01T06:00:00.000Z' });
    expect(!r.ok && r.error.message).toMatch(/before this punch item was raised|more than 48 hours/);
    const ok = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('portal-new'), capturedAt: '2026-12-06T05:59:00.000Z' });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
  });
});

describe('the server reads the photo\'s own time', () => {
  const me = { accountId: 'akash' };
  const exifDay = (iso: string) => iso.slice(0, 19).replace('T', ' ').replace(/-/g, ':');
  const withExif = (iso: string) => `data:image/jpeg;base64,${Buffer.from(jpegWithExif({ 0x9003: exifDay(iso), 0x9011: '+00:00' })).toString('base64')}`;
  async function ready() {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    return m;
  }
  const upload = async (m: Awaited<ReturnType<typeof ready>>, dataUrl: string) => {
    const r = await m.svc.uploadPhoto(me, { issueKey: 'HL-3', dataUrl });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.data.photoKey;
  };

  it('EXIF DateTimeOriginal in the stored bytes wins over the time the browser sent, and the record says where the time came from', async () => {
    const m = await ready();
    const shot = '2026-12-06T05:20:00.000Z';
    const r = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await upload(m, withExif(shot)), capturedAt: '2026-12-06T06:00:00.000Z' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((x) => x.seq === 3 && !x.seeded)).toMatchObject({ capturedAt: shot, capturedSource: 'exif' });
    // No EXIF in the bytes: the phone's time, labelled as such.
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 4, photoKey: await photo(m.svc, me, 'HL-3', 'plain') })).ok).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((x) => x.seq === 4)?.capturedSource).toBe('app');
    const chain = await m.svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.stages.find((s) => s.seq === 3)?.record?.capturedSource).toBe('exif');
  });

  it('an old photo is refused by its own EXIF time, whatever time the browser sends', async () => {
    const m = await ready();
    const r = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await upload(m, withExif('2026-12-01T06:00:00.000Z')), capturedAt: '2026-12-06T06:00:00.000Z' });
    expect(!r.ok && r.error.message).toMatch(/more than 48 hours/);
  });
});
