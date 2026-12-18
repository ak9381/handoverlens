import type { Deps, Store } from '../src/chat';
import type { HoldpointApi, OpenItem, OpenStepsResult, RecordStepRequest, RecordStepResult } from '../src/holdpoint';
import type { Inbound, MetaApi, Photo } from '../src/meta';

export const PHONE = '16505551234';
export const PNID = '106540352242922';

export function memStore(): Store & { map: Map<string, string>; ttls: Map<string, number | undefined> } {
  const map = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    map,
    ttls,
    async get(k) {
      return map.get(k) ?? null;
    },
    async put(k, v, o) {
      map.set(k, v);
      ttls.set(k, o?.expirationTtl);
    },
    async delete(k) {
      map.delete(k);
    },
  };
}

let n = 0;
const at = '2026-12-08T14:14:00.000Z';
export const text = (body: string, from = PHONE): Inbound => ({ kind: 'text', id: `wamid.T${++n}`, from, sentAt: at, phoneNumberId: PNID, text: body });
export const image = (mediaId = '1003383421387256', mime = 'image/jpeg', from = PHONE): Inbound => ({ kind: 'image', id: `wamid.I${++n}`, from, sentAt: at, phoneNumberId: PNID, mediaId, mime });
export const other = (type: string): Inbound => ({ kind: 'other', id: `wamid.O${++n}`, from: PHONE, sentAt: at, phoneNumberId: PNID, type });

/** Sample (fictional) punch item: a wet-area membrane step with crew, material and door code questions. */
export const membrane = (): OpenItem => ({
  issueKey: 'HL-19',
  unit: '1302',
  room: 'Kitchen',
  step: { seq: 6, name: 'Apply membrane', instruction: 'Two coats, full cure between', crewMax: 2, material: { name: 'Membrane', max: 1.5, unit: 'gal' }, doorCode: true },
  left: 3,
  total: 8,
});
export const ponding = (): OpenItem => ({ issueKey: 'HL-19', unit: '1302', room: 'Kitchen', step: { seq: 7, name: 'Ponding test', instruction: '24 hours, 2 in of water', witness: true }, left: 2, total: 8 });
export const socket = (): OpenItem => ({ issueKey: 'HL-23', unit: '1305', room: 'Bedroom', step: { seq: 2, name: 'Chase wall', instruction: 'Cut chase to the marked line' }, left: 4, total: 5 });

/** A fake SmartSnagFix gate: order-free, idempotent by waMessageId, flags crew over the allowance in its own words. */
export function fakeHoldpoint(start: OpenItem[] = [membrane(), socket()]) {
  let items = start;
  const records: RecordStepRequest[] = [];
  const byMessage = new Map<string, RecordStepResult>();
  const known = new Set([PHONE]);
  const api: HoldpointApi = {
    async openSteps(phone): Promise<OpenStepsResult> {
      if (!known.has(phone)) return { ok: false, code: 'UNKNOWN_PHONE' };
      return { ok: true, crewName: 'Sample Crew A', items };
    },
    async recordStep(req): Promise<RecordStepResult> {
      const prior = byMessage.get(req.waMessageId);
      if (prior) return prior;
      records.push(req);
      const item = items.find((i) => i.issueKey === req.issueKey && i.step.seq === req.seq);
      if (!item) return { ok: false, message: `Step ${req.seq} is not open on ${req.issueKey}.` };
      const over = item.step.crewMax !== undefined && (req.crew ?? 0) > item.step.crewMax ? ` Crew ${req.crew} is over the allowance of ${item.step.crewMax}, flagged for an engineer.` : '';
      const res: RecordStepResult =
        item.step.seq === 6
          ? { ok: true, message: `Saved step 6.${over} Next: step 7 Ponding test. Record its 30 second video in the SmartSnagFix app.`, next: { seq: 7, name: 'Ponding test' } }
          : { ok: true, message: `Saved step ${item.step.seq}.` };
      items = items.flatMap((i) => (i === item ? (i.step.seq === 6 ? [ponding()] : []) : [i]));
      byMessage.set(req.waMessageId, res);
      return res;
    },
  };
  return { api, records, setItems: (x: OpenItem[]) => (items = x) };
}

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
export function fakeMedia(photo: Photo = { bytes: JPEG, mime: 'image/jpeg' }): Pick<MetaApi, 'downloadImage'> & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async downloadImage(id) {
      calls.push(id);
      return photo;
    },
  };
}

export function deps(hp = fakeHoldpoint(), media = fakeMedia(), store = memStore()): Deps & { hp: ReturnType<typeof fakeHoldpoint>; mem: ReturnType<typeof memStore>; m: ReturnType<typeof fakeMedia> } {
  return { holdpoint: hp.api, media, store, hp, mem: store, m: media };
}
