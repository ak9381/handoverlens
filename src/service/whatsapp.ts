// WhatsApp for contractors: the holdpoint-whatsapp Worker calls one signed webtrigger (contract:
// whatsapp-worker/CONTRACT.md). It is one more way in, like the portal: the same record path and the same gate.
// It can list a crew member's open steps and record one step. It never closes, signs, witnesses or approves.
import { HandoverService, type Viewer } from './service';
import { ok, type Result, type Snag, type Step } from '../core/types';
import { crewByPhone, last4, normalisePhone, type CrewMember } from '../core/phone';
import { latestRecords, stageStatuses } from '../core/gate';
import { canDo, DONE_STATES } from '../core/state';
import { numbersOnlyRedo } from '../core/claim';
import { sha256Hex } from '../core/photo';
import type { Caller } from './ports';

export const WA_MAX_SKEW_S = 300;
/** The Worker forwards photos up to this many raw bytes (about 4.8 MB as base64, inside Forge's 5 MB request). */
export const WA_MAX_PHOTO_BYTES = 3_600_000;
const SECRET_KEY = 'whatsapp';
const MAX_ITEMS = 10;

export type WaRequest = { method?: string; body?: string; headers?: Record<string, string[] | string | undefined> };
export type WaResponse = { statusCode: number; headers: Record<string, string[]>; body: string };
export type WaItem = {
  issueKey: string;
  unit: string;
  room: string;
  step: { seq: number; name: string; instruction: string; crewMax?: number; material?: { name: string; max: number; unit: string }; witness: boolean; doorCode: boolean };
  left: number;
  total: number;
};
export type WaOpenSteps = { ok: true; crewName: string; items: WaItem[] } | { ok: false; code: 'UNKNOWN_PHONE' };
export type WaRecordStep = { ok: true; message: string; next?: { seq: number; name: string } } | { ok: false; message: string; code?: 'UNKNOWN_PHONE' };
export type WaRecordRequest = {
  phone: string;
  issueKey: string;
  seq: number;
  photo?: { base64: string; mime: string; sha256: string };
  sentAt: string;
  crew?: number;
  materialQty?: number;
  doorCode?: string;
  waMessageId: string;
};

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

/** Compares every byte even after a mismatch, so the time taken does not leak where the strings differ. */
function sameText(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Forge passes header values as arrays; names are compared without case. */
function header(h: WaRequest['headers'], name: string): string | undefined {
  const hit = Object.entries(h ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
  return Array.isArray(hit) ? hit[0] : hit;
}

const reply = (statusCode: number, body: unknown): WaResponse => ({ statusCode, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body) });

/** Text for a phone: the words "step" and "punch item", no en or em dashes, under 1,000 characters. */
export function phoneText(s: string): string {
  return s
    .replace(/\bStages\b/g, 'Steps').replace(/\bStage\b/g, 'Step').replace(/\bstages\b/g, 'steps').replace(/\bstage\b/g, 'step')
    .replace(/\bSnag\b/g, 'Punch item').replace(/\bsnag\b/g, 'punch item')
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1 to $2').replace(/\s*[–—]\s*/g, ', ')
    .slice(0, 1000);
}

/** Types only (ranges are business refusals, answered in words). Undefined: a 400. */
function parseRecord(p: Record<string, unknown>): WaRecordRequest | undefined {
  const str = (v: unknown) => typeof v === 'string';
  const optNum = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v));
  if (!str(p.phone) || !str(p.issueKey) || !Number.isInteger(p.seq) || !str(p.sentAt) || !str(p.waMessageId)) return undefined;
  const wa = String(p.waMessageId);
  if (!wa || wa.length > 256) return undefined;
  if (!optNum(p.crew) || !optNum(p.materialQty) || !(p.doorCode === undefined || str(p.doorCode))) return undefined;
  const ph = p.photo as Record<string, unknown> | undefined;
  if (ph !== undefined && (typeof ph !== 'object' || ph === null || !str(ph.base64) || !str(ph.mime) || !str(ph.sha256))) return undefined;
  return {
    phone: String(p.phone), issueKey: String(p.issueKey), seq: Number(p.seq), sentAt: String(p.sentAt), waMessageId: wa,
    ...(ph ? { photo: { base64: String(ph.base64), mime: String(ph.mime), sha256: String(ph.sha256) } } : {}),
    ...(p.crew !== undefined ? { crew: Number(p.crew) } : {}),
    ...(p.materialQty !== undefined ? { materialQty: Number(p.materialQty) } : {}),
    ...(p.doorCode !== undefined ? { doorCode: String(p.doorCode) } : {}),
  };
}

/** The photo's bytes, checked: JPEG or PNG by its first bytes (matching the label), within the size limit. */
function photoBytes(photo: NonNullable<WaRecordRequest['photo']>): Uint8Array<ArrayBuffer> | string {
  const b64 = photo.base64;
  if (b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length > Math.ceil(WA_MAX_PHOTO_BYTES / 3) * 4) {
    return b64.length > Math.ceil(WA_MAX_PHOTO_BYTES / 3) * 4 ? 'This photo is too large. Send a smaller one.' : 'The photo did not arrive whole. Send it again.';
  }
  const bin = atob(b64);
  if (bin.length > WA_MAX_PHOTO_BYTES) return 'This photo is too large. Send a smaller one.';
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  const jpeg = out[0] === 0xff && out[1] === 0xd8 && out[2] === 0xff;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => out[i] === x);
  if (!((photo.mime === 'image/jpeg' && jpeg) || (photo.mime === 'image/png' && png))) return 'Send a camera photo (JPEG or PNG).';
  return out;
}

type Chain = NonNullable<Awaited<ReturnType<HandoverService['loadChain']>>>;
type Next = { seq: number; name: string; instruction: string; step?: Step; left: number; total: number };

export class WhatsAppDesk extends HandoverService {
  // ---------- the webtrigger ----------
  /** Checks, in order: headers, clock, signature, then the JSON. Business refusals are 200 with ok:false. */
  async whatsappWebhook(req: WaRequest, nowMs: number = Date.parse(this.now())): Promise<WaResponse> {
    try {
      if ((req.method ?? 'POST').toUpperCase() !== 'POST') return reply(405, { ok: false });
      const body = typeof req.body === 'string' ? req.body : '';
      const ts = header(req.headers, 'x-holdpoint-timestamp') ?? '';
      const sig = /^sha256=([0-9a-f]{64})$/.exec(header(req.headers, 'x-holdpoint-signature') ?? '');
      if (!sig || !/^\d{1,12}$/.test(ts)) return reply(401, { ok: false });
      if (Math.abs(Math.floor(nowMs / 1000) - Number(ts)) > WA_MAX_SKEW_S) return reply(401, { ok: false });
      const secret = await this.store.getSecret(SECRET_KEY);
      if (!secret || !sameText(await hmacSha256Hex(secret, `${ts}.${body}`), sig[1])) return reply(401, { ok: false });
      let p: Record<string, unknown>;
      try {
        p = JSON.parse(body);
      } catch {
        return reply(400, { ok: false });
      }
      if (!p || typeof p !== 'object') return reply(400, { ok: false });
      if (p.op === 'openSteps') return typeof p.phone === 'string' ? reply(200, await this.whatsappOpenSteps(p.phone)) : reply(400, { ok: false });
      if (p.op === 'recordStep') {
        const r = parseRecord(p);
        return r ? reply(200, await this.whatsappRecordStep(r)) : reply(400, { ok: false });
      }
      return reply(400, { ok: false });
    } catch (e) {
      console.error(`whatsapp: ${e instanceof Error ? e.message : 'error'}`);
      return reply(500, { ok: false });
    }
  }

  private async crewOf(raw: string): Promise<{ phone: string; who: CrewMember } | undefined> {
    const phone = normalisePhone(raw);
    const who = phone ? crewByPhone(await this.store.listWorkOrders(), phone) : undefined;
    return phone && who ? { phone, who } : undefined;
  }

  // ---------- openSteps ----------
  async whatsappOpenSteps(rawPhone: string): Promise<WaOpenSteps> {
    const crew = await this.crewOf(rawPhone);
    if (!crew) return { ok: false, code: 'UNKNOWN_PHONE' };
    const doorCodes = !!(await this.store.getSettings()).doorCodes;
    // Most urgent first, then oldest first: the order they should be done in.
    const snags = (await this.store.listSnags())
      .filter((s) => this.isMine(crew.who, s))
      .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.raisedAt.localeCompare(b.raisedAt));
    const items: WaItem[] = [];
    for (const s of snags) {
      if (items.length >= MAX_ITEMS) break;
      const c = await this.loadChain(s.issueKey);
      const nx = c && this.nextStep(c);
      if (!nx) continue;
      const st = nx.step;
      items.push({
        issueKey: s.issueKey,
        unit: `Unit ${s.unitId.split('-').pop()}`,
        room: s.room,
        step: {
          seq: nx.seq, name: nx.name, instruction: nx.instruction,
          ...(st?.crewMax !== undefined ? { crewMax: st.crewMax } : {}),
          ...(st?.material ? { material: st.material } : {}),
          witness: !!st?.witness,
          doorCode: doorCodes,
        },
        left: nx.left,
        total: nx.total,
      });
    }
    return { ok: true, crewName: crew.who.name, items };
  }

  private isMine(who: CrewMember, s: Snag): boolean {
    return who.woIds.includes(s.woId) && s.triage !== 'pending' && s.triage !== 'rejected' && !DONE_STATES.includes(s.state);
  }

  /** The step the gate would accept next on this item from a contractor, or undefined. */
  private nextStep(c: Chain): Next | undefined {
    if (c.snag.lane === 'quick') {
      if (!['raised', 'in_progress'].includes(c.snag.state)) return undefined;
      const rec = latestRecords(c.records).get(1);
      if (rec && rec.pass && rec.witnessDecision !== 'rejected') return undefined;
      return { seq: 1, name: 'After photo', instruction: 'A clear photo of the fixed area.', left: 1, total: 1 };
    }
    if (!c.plan || c.plan.status !== 'approved' || !canDo(c.snag.state, 'recordStage')) return undefined;
    const statuses = stageStatuses(c);
    const next = statuses.find((x) => x.status === 'open' || x.status === 'rejected');
    // A claim sent back is corrected by numbers only, on the same photo: that is done in the portal.
    if (!next?.step || numbersOnlyRedo(next.record, next.step, c.snag.room)) return undefined;
    const test = next.step.kind === 'test' ? ' This step needs a reading: record it in the contractor portal.' : '';
    return {
      seq: next.seq, name: next.step.name, instruction: `${next.step.evidence}.${test}`.replace(/\.\./g, '.'), step: next.step,
      left: statuses.filter((x) => x.status === 'open' || x.status === 'locked' || x.status === 'rejected').length,
      total: statuses.length,
    };
  }

  // ---------- recordStep ----------
  async whatsappRecordStep(req: WaRecordRequest): Promise<WaRecordStep> {
    const crew = await this.crewOf(req.phone);
    if (!crew) return { ok: false, code: 'UNKNOWN_PHONE', message: 'This number is not on a SmartSnagFix work order. Ask the site team to add it.' };
    // The Worker may deliver the same photo twice; the first reply stands and nothing is recorded again.
    const seenKey = `wa-msg:${await sha256Hex(enc.encode(req.waMessageId))}`;
    const seen = await this.store.getMeta<{ phone: string; result: WaRecordStep }>(seenKey);
    if (seen && seen.phone === crew.phone) return seen.result;
    const { result, keep } = await this.recordOnce(crew, req);
    if (keep) await this.store.putMeta(seenKey, { phone: crew.phone, at: this.now(), result });
    return result;
  }

  private async recordOnce(crew: { phone: string; who: CrewMember }, req: WaRecordRequest): Promise<{ result: WaRecordStep; keep: boolean }> {
    const refuse = (message: string, keep = true) => ({ result: { ok: false as const, message: phoneText(`Refused: ${message[0].toUpperCase()}${message.slice(1)}`) }, keep });
    const key = req.issueKey.trim().toUpperCase();
    const c = await this.loadChain(key);
    if (!c || !this.isMine(crew.who, c.snag)) return refuse(`${key} is not on your work order.`);
    const nx = this.nextStep(c);
    if (!nx) return refuse(`${key} has no step open for you right now.`);
    if (req.seq !== nx.seq) return refuse(`step ${req.seq} is not next on ${key}. Send a photo for step ${nx.seq} ${nx.name}.`);
    if (nx.step?.kind === 'test') return refuse(`step ${nx.seq} ${nx.name} needs a reading. Record it in the contractor portal.`);
    if (req.crew !== undefined && (!Number.isInteger(req.crew) || req.crew < 1 || req.crew > 50)) return refuse('the crew must be a whole number from 1 to 50.');
    if (req.materialQty !== undefined && (req.materialQty < 0 || req.materialQty > 10_000 || Math.round(req.materialQty * 1000) !== req.materialQty * 1000)) return refuse('the material used must be a number from 0 to 10,000 with at most 3 decimals.');
    if (req.doorCode !== undefined && (req.doorCode.length < 1 || req.doorCode.length > 32)) return refuse('the door code must be 1 to 32 characters.');
    if (!req.photo) return refuse(`send a photo of step ${nx.seq}.`);
    const bytes = photoBytes(req.photo);
    if (typeof bytes === 'string') return refuse(bytes);
    const sha = await sha256Hex(bytes);
    if (sha !== req.photo.sha256.toLowerCase()) return refuse('the photo did not arrive whole. Send it again.');
    const photoKey = `${key}/${sha.slice(0, 16)}`;
    // The record path reads the photo from storage. If the record is refused (door code, time, a used photo), the photo
    // stored here is removed again; one that was already there (an earlier record's) stays.
    const had = !!(await this.store.getPhoto(photoKey));
    if (!had) await this.store.putPhoto(photoKey, `data:${req.photo.mime};base64,${req.photo.base64}`);

    const s = await this.store.getSettings();
    // The crew member is a keyed hash of the full number (two phones ending 0100 are two people); the last 4 are for display.
    const actor = `wa:${(await hmacSha256Hex(await this.waActorSecret(), crew.phone)).slice(0, 12)}-${last4(crew.phone)}`;
    const v: Viewer = { accountId: actor, role: 'contractor', actorId: actor, demoMode: s.demoMode, persona: 'contractor', company: crew.who.company };
    // WhatsApp strips photo metadata: the message time stands in for the capture time, and the record says so.
    const r = await this.recordStageFor(v, { issueKey: key, seq: nx.seq, photoKey, crew: req.crew, materialQty: req.materialQty, capturedAt: req.sentAt, doorCode: req.doorCode }, { channel: 'whatsapp' });
    if (!r.ok) {
      if (!had) await this.store.deletePhoto(photoKey).catch(() => undefined);
      return refuse(r.error.message, r.error.code !== 'INTERNAL');
    }
    if (r.data.status === 'rejected') return refuse(`step ${nx.seq} did not pass: ${(r.data.missing ?? []).map((m) => m.why).join('; ') || 'check the step'}. Take it again.`);

    const parts = [`Saved step ${nx.seq}.`];
    if (r.data.claim) parts.push(`${r.data.claim}: over the allowance, flagged for an engineer.`);
    if (r.data.status === 'headcount_pending') parts.push('Someone from the site team will count the crew.');
    const after = await this.loadChain(key);
    const next = after && this.nextStep(after);
    // Hermes's hop on the Agents lens: the step he carried in from WhatsApp.
    if (after) await this.noteHops(after, [{ agent: 'hermes', at: this.now(), started: { kind: 'webtrigger' }, ranOn: 'forge', in: { step: `Step ${nx.seq}`, frames: [photoKey] }, out: { text: `Filed step ${nx.seq} on ${key} from WhatsApp` } }]);
    // A critical step waits for its video, which WhatsApp cannot take: the app records it.
    if (r.data.status === 'witness_pending') parts.push(`Record a 30 second video of step ${nx.seq} in the SmartSnagFix app.`);
    else if (next) parts.push(`Next: step ${next.seq} ${next.name}.${next.step?.witness ? ' Record its 30 second video in the SmartSnagFix app.' : ''}`);
    else parts.push(`Nothing more to record on ${key} for now. The site team checks it next.`);
    return { result: { ok: true, message: phoneText(parts.join(' ')), ...(next ? { next: { seq: next.seq, name: next.name } } : {}) }, keep: true };
  }

  /** The key for WhatsApp actor ids, made once and kept in storage (never returned). */
  private async waActorSecret(): Promise<string> {
    const have = await this.store.getMeta<string>('waActorSecret');
    if (have) return have;
    const secret = hex(globalThis.crypto.getRandomValues(new Uint8Array(24)).buffer);
    await this.store.putMeta('waActorSecret', secret);
    return secret;
  }

  // ---------- Connect WhatsApp (Settings, Jira admins) ----------
  /** Whether a secret exists, and this site's webtrigger URL. The secret itself is never returned here. */
  async whatsappSetup(caller: Caller): Promise<Result<{ connected: boolean; since?: string; url?: string }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      const made = await this.store.getMeta<{ at: string }>('whatsappSecretAt');
      const connected = !!(await this.store.getSecret(SECRET_KEY));
      const url = await this.deps.webhookUrl?.().catch(() => undefined);
      return ok({ connected, ...(connected && made ? { since: made.at } : {}), ...(url ? { url } : {}) });
    });
  }

  /** Makes a new shared secret (replacing any old one) and returns it this once, for the Worker. */
  async whatsappGenerateSecret(caller: Caller): Promise<Result<{ secret: string; url?: string }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      const secret = hex(globalThis.crypto.getRandomValues(new Uint8Array(32)).buffer);
      await this.store.putSecret(SECRET_KEY, secret);
      await this.store.putMeta('whatsappSecretAt', { at: this.now(), by: caller.accountId });
      const url = await this.deps.webhookUrl?.().catch(() => undefined);
      return ok({ secret, ...(url ? { url } : {}) });
    });
  }
}

