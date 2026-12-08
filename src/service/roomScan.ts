// Room in 3D on step 1 (Raise): a punch item's room as points, from a phone video (frames go to VGGT through the
// Worker) or a 3D file from a free scanner app. Both end as a Jira attachment on the work item plus a small record.
// Who may add or replace a scan or move its pin: the people who raise and edit punch items (QA, the approver).
// Contractors may look at it on their own items. The pin is location only and never touches the gate.
import { HandoverService, type Viewer } from './service';
import { fail, ok, type Result, type Snag } from '../core/types';
import {
  base64Bytes, base64ToBytes, bytesToBase64, checkFrames, cleanIssueKey, cleanPin, isBase64, MAX_FILE_BYTES, MAX_PARTS, MAX_SCAN_BYTES, modelFormat,
  PART_CHARS, READ_PART_CHARS, scanFileName, splitFrames, UPLOAD_ID, VGGT_MODEL, type RoomScan,
} from '../core/roomScan';
import type { Caller } from './ports';
import { SEED_SNAGS } from '../seed/demodev';

type Job = { scanId: string; by: string; at: string; frames: number; done?: boolean };
type Upload = { uploadId: string; by: string };
/** A scan still running after this long has failed somewhere: say so instead of polling for ever. */
const JOB_MAX_MS = 10 * 60_000;

const scanKey = (k: string) => `roomscan:${k}`;
const jobKey = (k: string) => `roomscan-job:${k}`;
const upKey = (k: string, who: string) => `roomscan-up:${k}:${who}`;
const partKey = (k: string, who: string, i: number) => `roomscan-up/${k}/${who}/${i}`;
/** The video story's item (HL-10 in a fresh demo): on a demo site it shows the labelled sample room until a real one is added. */
const STORY_INDEX = SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined);
export const SAMPLE_ROOM_URL = 'seed/sample-room.glb';
export const SAMPLE_ROOM_BYTES = 560_648;
export const SAMPLE_ROOM_PIN: [number, number, number] = [0.45, 0.95, -0.9];
const MIME = { glb: 'model/gltf-binary', ply: 'application/octet-stream' } as const;

export type RoomScanView = { scan: RoomScan | null; scanning: boolean; canEdit: boolean };

export class RoomScanDesk extends HandoverService {
  /** The caller may see this punch item (and edit its scan when `edit`). */
  private async access(caller: Caller, issueKeyIn: unknown, edit: boolean): Promise<{ v: Viewer; sn: Snag } | Result<never>> {
    const issueKey = cleanIssueKey(issueKeyIn);
    if (!issueKey) return fail('VALIDATION', 'Unknown punch item.');
    const v = await this.viewer(caller);
    const sn = await this.store.getSnag(issueKey);
    if (!sn) return fail('NOT_FOUND', 'Unknown punch item.');
    const denied = await this.guard(v, sn);
    if (denied) return denied;
    if (edit && !canEditScan(v!)) return fail('FORBIDDEN_ROLE', 'QA or the approver adds the room in 3D.');
    return { v: v!, sn };
  }

  async getRoomScan(caller: Caller, p: { issueKey: string }): Promise<Result<RoomScanView>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, false);
      if ('ok' in a) return a;
      const job = await this.store.getMeta<Job>(jobKey(a.sn.issueKey));
      return ok({ scan: (await this.scanOf(a.sn.issueKey)) ?? null, scanning: !!job && !job.done, canEdit: canEditScan(a.v) });
    });
  }

  /** One part of a big upload (video frames or a 3D file). Parts wait in app storage, one slot per person per item. */
  async roomScanPart(caller: Caller, p: { issueKey: string; uploadId: string; index: number; data: string }): Promise<Result<{ received: number }>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, true);
      if ('ok' in a) return a;
      const uploadId = String(p.uploadId ?? '');
      if (!UPLOAD_ID.test(uploadId)) return fail('VALIDATION', 'Bad upload id.');
      const index = p.index;
      if (!Number.isInteger(index) || index < 0 || index >= MAX_PARTS) return fail('VALIDATION', 'The file is too large.');
      if (typeof p.data !== 'string' || p.data.length > PART_CHARS) return fail('VALIDATION', 'Upload part too large.');
      const key = a.sn.issueKey;
      const who = a.v.accountId;
      const up = await this.store.getMeta<Upload>(upKey(key, who));
      // Part 0 starts a new upload in this person's slot; later parts must belong to it.
      if (index === 0) await this.store.putMeta(upKey(key, who), { uploadId, by: who });
      else if (up?.uploadId !== uploadId) return fail('VALIDATION', 'The upload restarted. Try again.');
      await this.store.putPhoto(partKey(key, who, index), p.data);
      return ok({ received: index + 1 });
    });
  }

  /** The parts, joined, and the slot cleared. */
  private async takeUpload(issueKey: string, who: string, uploadId: unknown, parts: unknown): Promise<string | Result<never>> {
    const up = await this.store.getMeta<Upload>(upKey(issueKey, who));
    if (!up || up.uploadId !== String(uploadId ?? '')) return fail('VALIDATION', 'Nothing was uploaded. Try again.');
    const n = Number(parts);
    if (!Number.isInteger(n) || n < 1 || n > MAX_PARTS) return fail('VALIDATION', 'The file is too large.');
    const got = await Promise.all(Array.from({ length: n }, (_, i) => this.store.getPhoto(partKey(issueKey, who, i))));
    await Promise.all(Array.from({ length: MAX_PARTS }, (_, i) => this.store.deletePhoto(partKey(issueKey, who, i))));
    await this.store.putMeta(upKey(issueKey, who), { uploadId: '', by: who });
    if (!got.every((x) => typeof x === 'string')) return fail('VALIDATION', 'Part of the upload is missing. Try again.');
    return got.join('');
  }

  /** "Scan the room": the frames go to the model through the Worker. Only frames leave Atlassian, never the video. */
  async startRoomScan(caller: Caller, p: { issueKey: string; uploadId: string; parts: number }): Promise<Result<{ scanning: true; frames: number }>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, true);
      if ('ok' in a) return a;
      const key = a.sn.issueKey;
      const joined = await this.takeUpload(key, a.v.accountId, p.uploadId, p.parts);
      if (typeof joined !== 'string') return joined;
      const frames = splitFrames(joined);
      const bad = checkFrames(frames);
      if (bad) return fail('VALIDATION', bad);
      if (!this.deps.scanner) return fail('UNAVAILABLE', "Room scan is not set up on this site's service.");
      const job = await this.store.getMeta<Job>(jobKey(key));
      if (job && !job.done && Date.parse(this.now()) - Date.parse(job.at) < JOB_MAX_MS) return fail('INVALID_STATE', 'A scan of this room is already being built.');
      const started = await this.deps.scanner.start(frames);
      if ('error' in started) return fail(started.unavailable ? 'UNAVAILABLE' : 'VALIDATION', started.error);
      await this.store.putMeta(jobKey(key), { scanId: started.scanId, by: a.v.actorId, at: this.now(), frames: frames.length } satisfies Job);
      return ok({ scanning: true, frames: frames.length });
    });
  }

  /** Poll the running scan. When the model is done, the 3D file is attached to the work item and recorded here. */
  async roomScanStatus(caller: Caller, p: { issueKey: string }): Promise<Result<{ state: 'running' } | { state: 'done'; scan: RoomScan }>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, false);
      if ('ok' in a) return a;
      const key = a.sn.issueKey;
      const job = await this.store.getMeta<Job>(jobKey(key));
      if (!job) return fail('NOT_FOUND', 'No scan is running.');
      if (job.done) {
        const scan = await this.store.getMeta<RoomScan>(scanKey(key));
        return scan ? ok({ state: 'done' as const, scan }) : fail('NOT_FOUND', 'No scan is running.');
      }
      if (!this.deps.scanner) return fail('UNAVAILABLE', "Room scan is not set up on this site's service.");
      const end = async (message: string) => {
        await this.store.putMeta(jobKey(key), { ...job, done: true });
        return fail<never>('VALIDATION', message);
      };
      const r = await this.deps.scanner.poll(job.scanId);
      if (r.state === 'failed') return end(r.message);
      if (r.state === 'running') {
        if (Date.parse(this.now()) - Date.parse(job.at) > JOB_MAX_MS) return end('The scan took too long. Try again with a shorter video.');
        return ok({ state: 'running' as const });
      }
      if (modelFormat(r.glb) !== 'glb') return end('The scan came back in a form Holdpoint cannot show. Try again.');
      if (r.glb.length > MAX_SCAN_BYTES) return end('Scan too large, try a shorter video.');
      const at = this.now();
      const fileName = scanFileName('glb', at);
      const { id } = await this.deps.jira.addAttachment(key, fileName, r.glb, MIME.glb);
      const scan: RoomScan = {
        issueKey: key, source: r.sample ? 'sample' : 'video', format: 'glb', fileName, attachmentId: id, bytes: r.glb.length, frames: job.frames,
        ...(r.sample ? {} : { model: VGGT_MODEL }), by: job.by, at,
      };
      await this.saveScan(scan, 'room_scan_video');
      await this.store.putMeta(jobKey(key), { ...job, done: true });
      return ok({ state: 'done' as const, scan });
    });
  }

  /** "Upload 3D file": a .glb or .ply from a scanner app, sent in parts, attached to the work item. */
  async saveRoomScanFile(caller: Caller, p: { issueKey: string; uploadId: string; parts: number; fileName?: string }): Promise<Result<{ scan: RoomScan }>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, true);
      if ('ok' in a) return a;
      const key = a.sn.issueKey;
      const b64 = await this.takeUpload(key, a.v.accountId, p.uploadId, p.parts);
      if (typeof b64 !== 'string') return b64;
      if (!isBase64(b64)) return fail('VALIDATION', 'The file could not be read. Try again.');
      if (base64Bytes(b64) > MAX_FILE_BYTES) return fail('VALIDATION', 'The file is too large. Export at a lower quality.');
      const bytes = base64ToBytes(b64);
      const format = modelFormat(bytes);
      if (!format) return fail('VALIDATION', 'Pick a .glb or .ply file.');
      const at = this.now();
      const fileName = scanFileName(format, at, p.fileName);
      const { id } = await this.deps.jira.addAttachment(key, fileName, bytes, MIME[format]);
      const scan: RoomScan = { issueKey: key, source: 'file', format, fileName, attachmentId: id, bytes: bytes.length, by: a.v.actorId, at };
      await this.saveScan(scan, 'room_scan_file');
      return ok({ scan });
    });
  }

  /** The 3D file as base64, one part per call (Forge's invoke response limit is 5 MB). Jira checks the caller can read it. */
  async getRoomScanModel(caller: Caller, p: { issueKey: string; part?: number }): Promise<Result<{ data: string; part: number; parts: number; format: RoomScan['format'] }>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, false);
      if ('ok' in a) return a;
      const scan = await this.store.getMeta<RoomScan>(scanKey(a.sn.issueKey));
      if (!scan?.attachmentId) return fail('NOT_FOUND', 'No 3D file on this punch item.');
      const part = p.part ?? 0;
      if (!Number.isInteger(part) || part < 0) return fail('VALIDATION', 'Bad part.');
      const bytes = await this.deps.jira.readAttachment(scan.attachmentId);
      if (!bytes) return fail('NOT_FOUND', 'The 3D file is no longer on the work item.');
      const b64 = bytesToBase64(bytes);
      const parts = Math.max(1, Math.ceil(b64.length / READ_PART_CHARS));
      if (part >= parts) return fail('VALIDATION', 'Bad part.');
      return ok({ data: b64.slice(part * READ_PART_CHARS, (part + 1) * READ_PART_CHARS), part, parts, format: scan.format });
    });
  }

  /** Tap in the 3D room: where the punch item is. Location only; the gate never reads it. null removes it. */
  async setRoomScanPin(caller: Caller, p: { issueKey: string; pin: unknown }): Promise<Result<{ pin: RoomScan['pin'] | null }>> {
    return this.safe(async () => {
      const a = await this.access(caller, p?.issueKey, true);
      if ('ok' in a) return a;
      const scan = await this.scanOf(a.sn.issueKey);
      if (!scan) return fail('NOT_FOUND', 'Add the room in 3D first.');
      const pin = p.pin === null ? undefined : cleanPin(p.pin);
      if (p.pin !== null && !pin) return fail('VALIDATION', 'Tap a point in the room.');
      const next: RoomScan = { ...scan };
      if (pin) next.pin = pin;
      else delete next.pin;
      await this.store.putMeta(scanKey(a.sn.issueKey), next);
      await this.store.addAudit(await this.audit(a.sn.issueKey, a.v.actorId, pin ? 'room_scan_pin' : 'room_scan_pin_cleared', pin ? { pin } : undefined));
      return ok({ pin: next.pin ?? null });
    });
  }

  /** The stored scan, else on a demo site the sample room for the video story's item (not stored until pinned). */
  private async scanOf(issueKey: string): Promise<RoomScan | undefined> {
    const stored = await this.store.getMeta<RoomScan>(scanKey(issueKey));
    if (stored) return stored;
    const s = await this.store.getSettings();
    if (s.demoMode === false || !s.seededAt || STORY_INDEX < 0 || s.seedKeys?.[STORY_INDEX] !== issueKey) return undefined;
    return { issueKey, source: 'sample', format: 'glb', fileName: 'sample-room.glb', sampleUrl: SAMPLE_ROOM_URL, bytes: SAMPLE_ROOM_BYTES, by: 'seed', at: s.seededAt, pin: SAMPLE_ROOM_PIN };
  }

  /** Demo seed only: the generated sample room that ships with the app, clearly labelled. */
  async seedSampleScan(issueKey: string, sampleUrl: string, bytes: number, pin?: [number, number, number]): Promise<void> {
    const scan: RoomScan = { issueKey, source: 'sample', format: 'glb', fileName: 'sample-room.glb', sampleUrl, bytes, by: 'seed', at: this.now(), ...(pin ? { pin } : {}) };
    await this.store.putMeta(scanKey(issueKey), scan);
  }

  private async saveScan(scan: RoomScan, action: string) {
    // A new room replaces the old one; the old pin was in the old room's coordinates, so it goes too.
    await this.store.putMeta(scanKey(scan.issueKey), scan);
    await this.store.addAudit(await this.audit(scan.issueKey, scan.by, action, { attachmentId: scan.attachmentId, fileName: scan.fileName, bytes: scan.bytes, ...(scan.frames ? { frames: scan.frames } : {}) }));
  }
}

/** QA and the approver raise and edit punch items, in the site team view. Contractors and owners only look. */
export const canEditScan = (v: Viewer) => v.persona === 'developer' && (v.role === 'qa' || v.role === 'approver');
