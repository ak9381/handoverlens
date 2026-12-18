// Custom Entity Store (+ plain kvs for settings, personas and photos). Schema in manifest.yml, frozen per doc 02.
import { kvs, WhereConditions } from '@forge/kvs';
import type { AuditEntry, FixPlan, PayerDraft, Procedure, Rca, Role, Snag, SnagState, StageRecord, Unit, WorkOrder } from '../core/types';
import { readRole, readRoleMap } from '../core/types';
import type { AtomicOp, Settings, Store } from '../service/ports';
import type { Muster } from '../core/muster';
import type { RaBill } from '../core/runningBill';
import type { BillPart } from '../core/billPart';
import type { LegalState } from '../core/legalTypes';

const STATES: SnagState[] = ['raised', 'rca_recorded', 'rca_confirmed', 'plan_approved', 'in_progress', 'chain_complete', 'signed', 'closed', 'no_defect'];

/** Entity attributes must not be empty strings, null or undefined; drop those before writing. */
function clean<T extends object>(v: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) {
    if (val === undefined || val === null || val === '') continue;
    out[k] = val;
  }
  return out as T;
}

async function all<T>(entity: string, index: string, partition?: unknown[]): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    let q = kvs.entity<T>(entity).query().index(index, partition ? { partition } : undefined).limit(100);
    if (cursor) q = q.cursor(cursor);
    const res = await q.getMany();
    for (const r of res.results) out.push(r.value);
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  return out;
}

const PHOTO_CHUNK = 200_000;
const POLICY_KEY = 'settings:materialsPolicy';
const PARTS_MARK = 'hl-parts:';
export const photoStorageKey = (key: string) => `photo:${key}`.replace(/[^a-zA-Z0-9:._\s#-]/g, '#');

const ENTITY: Record<AtomicOp['kind'], string> = { snag: 'snag', audit: 'audit', record: 'stage_record', rca: 'rca', plan: 'fixplan', payer: 'payer_draft' };
const keyOf = (op: AtomicOp): string => {
  switch (op.kind) {
    case 'snag':
    case 'rca':
    case 'plan':
    case 'payer':
      return op.value.issueKey;
    case 'record':
    case 'audit':
      return op.value.key;
  }
};

export class KvsStore implements Store {
  async getSettings(): Promise<Settings> {
    const raw = await kvs.get<Settings>('settings');
    if (!raw) return { demoMode: true, issueTypeName: 'Task' };
    if (raw.roleMap) raw.roleMap = readRoleMap(raw.roleMap);
    if (!raw.materialsPolicy) return raw;
    // A value from before the policy had its own key: moved there once (it is most of the value's size, and every call reads the settings).
    const { materialsPolicy, ...rest } = raw;
    await kvs.set(POLICY_KEY, materialsPolicy);
    await kvs.set('settings', clean(rest));
    return rest;
  }
  async getMaterialsPolicy() {
    return ((await kvs.get<Settings['materialsPolicy']>(POLICY_KEY)) ?? (await kvs.get<Settings>('settings'))?.materialsPolicy) ?? undefined;
  }
  async putSettings(s: Settings) {
    const { materialsPolicy, ...rest } = s;
    if ('materialsPolicy' in s) await (materialsPolicy ? kvs.set(POLICY_KEY, materialsPolicy) : kvs.delete(POLICY_KEY));
    await kvs.set('settings', clean(rest));
  }
  async getLegal() {
    return (await kvs.get<LegalState>('legal')) ?? { pins: [], flags: [] };
  }
  async putLegal(l: LegalState) {
    await kvs.set('legal', l as any);
  }
  async getPersona(accountId: string) {
    return readRole(await kvs.get<Role>(`persona:${accountId}`)) ?? undefined;
  }
  async setPersona(accountId: string, role: Role) {
    await kvs.set(`persona:${accountId}`, role);
  }

  async getMeta<T = unknown>(key: string) {
    return ((await kvs.get(`meta:${key}`)) ?? undefined) as T | undefined;
  }
  async putMeta(key: string, value: unknown, ttlDays?: number) {
    await kvs.set(`meta:${key}`, value as any, ttlDays ? { ttl: { value: ttlDays, unit: 'DAYS' } } : undefined);
  }
  async claimMeta(key: string, value: unknown, ttlDays?: number) {
    try {
      await kvs.set(`meta:${key}`, value as any, { keyPolicy: 'FAIL_IF_EXISTS', ...(ttlDays ? { ttl: { value: ttlDays, unit: 'DAYS' as const } } : {}) });
      return true;
    } catch (e) {
      // The refusal's error code is not documented, so a key that now exists means someone holds it.
      if ((await kvs.get(`meta:${key}`)) != null) return false;
      throw e;
    }
  }
  async deleteMeta(key: string) {
    await kvs.delete(`meta:${key}`);
  }
  // The query's order is not documented, so the keys are sorted here.
  async listMeta<T = unknown>(prefix: string) {
    const out: { key: string; value: T }[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      let q = kvs.query().where('key', WhereConditions.beginsWith(`meta:${prefix}`)).limit(100);
      if (cursor) q = q.cursor(cursor);
      const res = await q.getMany<T>();
      for (const r of res.results) out.push({ key: r.key.slice('meta:'.length), value: r.value });
      cursor = res.nextCursor;
      if (!cursor) break;
    }
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  async getSecret(key: string) {
    return (await kvs.getSecret<string>(`secret:${key}`)) ?? undefined;
  }
  async putSecret(key: string, value: string) {
    await kvs.setSecret(`secret:${key}`, value);
  }

  async getSnag(k: string) {
    return kvs.entity<Snag>('snag').get(k);
  }
  async putSnag(s: Snag) {
    await kvs.entity<Snag>('snag').set(s.issueKey, clean(s));
  }
  async listSnags() {
    const lists = await Promise.all(STATES.map((st) => all<Snag>('snag', 'by-state', [st])));
    return lists.flat();
  }
  async getRca(k: string) {
    return kvs.entity<Rca>('rca').get(k);
  }
  async putRca(r: Rca) {
    await kvs.entity<Rca>('rca').set(r.issueKey, clean(r));
  }
  async getPlan(k: string) {
    return kvs.entity<FixPlan>('fixplan').get(k);
  }
  async putPlan(p: FixPlan) {
    await kvs.entity<FixPlan>('fixplan').set(p.issueKey, clean(p));
  }
  async listRecords(issueKey: string) {
    return all<StageRecord>('stage_record', 'by-issue', [issueKey]);
  }
  async putRecord(r: StageRecord) {
    await kvs.entity<StageRecord>('stage_record').set(r.key, clean(r));
  }
  async findRecordByPhotoSha(sha: string) {
    const res = await kvs.entity<StageRecord>('stage_record').query().index('by-photo', { partition: [sha] }).limit(1).getMany();
    return res.results[0]?.value;
  }
  async getPayer(k: string) {
    return kvs.entity<PayerDraft>('payer_draft').get(k);
  }
  async putPayer(p: PayerDraft) {
    await kvs.entity<PayerDraft>('payer_draft').set(p.issueKey, clean(p));
  }
  async listAudit(issueKey: string) {
    return all<AuditEntry>('audit', 'by-issue', [issueKey]);
  }
  async addAudit(e: AuditEntry) {
    await kvs.entity<AuditEntry>('audit').set(e.key, clean(e));
  }
  async getProcedureCache(pageId: string) {
    const p = await kvs.entity<Procedure>('procedure_cache').get(pageId);
    return p ? { ...p, version: Number(p.version) } : undefined;
  }
  async putProcedureCache(p: Procedure) {
    await kvs.entity('procedure_cache').set(p.pageId, clean({ ...p, version: String(p.version), fetchedAt: new Date().toISOString() }));
  }
  async listProcedureCache() {
    const list = await all<Procedure>('procedure_cache', 'by-procedure');
    return list.map((p) => ({ ...p, version: Number(p.version) }));
  }
  async getUnit(unitId: string) {
    return kvs.entity<Unit>('unit').get(unitId);
  }
  // Units and contractor scopes are partitioned by building; a property lists its buildings (the demo is "A").
  private async buildingIds(): Promise<string[]> {
    const p = (await this.getSettings()).property;
    return p ? p.buildings.map((b) => b.id) : ['A'];
  }
  async putUnits(units: Unit[]) {
    const chunks: Unit[][] = [];
    for (let i = 0; i < units.length; i += 20) chunks.push(units.slice(i, i + 20));
    for (let i = 0; i < chunks.length; i += 5) {
      await Promise.all(chunks.slice(i, i + 5).map((c) => kvs.batchSet(c.map((u) => ({ key: u.unitId, value: clean(u), entityName: 'unit' })))));
    }
  }
  async listUnits() {
    const lists = await Promise.all((await this.buildingIds()).map((b) => all<Unit>('unit', 'by-floor', [b])));
    return lists.flat();
  }
  async listWorkOrders() {
    const lists = await Promise.all([...(await this.buildingIds()), '*'].map((b) => all<WorkOrder>('workorder', 'by-tower', [b])));
    return lists.flat();
  }
  async deleteUnits(ids: string[]) {
    for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map((id) => kvs.entity('unit').delete(id)));
  }
  async deleteWorkOrders(ids: string[]) {
    await Promise.all(ids.map((id) => kvs.entity('workorder').delete(id)));
  }
  async removeSnag(issueKey: string) {
    await this.clearChain(issueKey);
    await kvs.entity('snag').delete(issueKey);
  }
  async putWorkOrders(w: WorkOrder[]) {
    await kvs.batchSet(w.map((x) => ({ key: x.woId, value: clean(x), entityName: 'workorder' })));
  }
  async getMuster(key: string) {
    return (await kvs.entity<Muster>('muster').get(key)) ?? undefined;
  }
  async putMuster(m: Muster) {
    await kvs.entity<Muster>('muster').set(m.key, clean(m));
  }
  async deleteMuster(key: string) {
    await kvs.entity('muster').delete(key);
  }
  async listMusters(woId: string) {
    return all<Muster>('muster', 'by-wo', [woId]);
  }
  async getRunningBill(key: string) {
    return (await kvs.entity<RaBill>('ra_bill').get(key)) ?? undefined;
  }
  async putRunningBill(b: RaBill) {
    await kvs.entity<RaBill>('ra_bill').set(b.key, clean(b));
  }
  async listRunningBills(woId: string) {
    return (await all<RaBill>('ra_bill', 'by-wo', [woId])).sort((a, b) => Number(a.billNo.slice(3)) - Number(b.billNo.slice(3)));
  }
  async getBillPart(issueKey: string) {
    return (await kvs.entity<BillPart>('bill_part').get(issueKey)) ?? undefined;
  }
  async putBillPart(p: BillPart) {
    await kvs.entity<BillPart>('bill_part').set(p.issueKey, clean(p));
  }
  async deleteBillPart(issueKey: string) {
    await kvs.entity('bill_part').delete(issueKey);
  }
  async listBillParts(woId: string) {
    return all<BillPart>('bill_part', 'by-wo', [woId]);
  }
  // A work order's snapshot is one JSON value; a big one (hundreds of claim rows) is stored in parts, like a photo.
  async getBillSnapshot<T = unknown>(woId: string) {
    const raw = await this.getPhoto(`billsnap/${woId}`);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }
  async putBillSnapshot(woId: string, snap: unknown) {
    await this.putPhoto(`billsnap/${woId}`, JSON.stringify(snap));
  }
  // Forge storage keys allow only letters, digits and : . _ - # and spaces, so the "/" in a photo key is stored as "#".
  // A KVS value holds at most 240 KiB. A larger photo (WhatsApp sends up to about 3.6 MB) is stored in parts, with a
  // marker under its own key; a data URL never starts with the marker.
  async putPhoto(key: string, dataUrl: string) {
    if (dataUrl.length <= PHOTO_CHUNK) return kvs.set(photoStorageKey(key), dataUrl);
    const parts = Math.ceil(dataUrl.length / PHOTO_CHUNK);
    for (let i = 0; i < parts; i += 5) {
      await Promise.all(Array.from({ length: Math.min(5, parts - i) }, (_, j) => kvs.set(photoStorageKey(`${key}/part${i + j}`), dataUrl.slice((i + j) * PHOTO_CHUNK, (i + j + 1) * PHOTO_CHUNK))));
    }
    await kvs.set(photoStorageKey(key), `${PARTS_MARK}${parts}`);
  }
  async getPhoto(key: string) {
    const v = (await kvs.get<string>(photoStorageKey(key))) ?? undefined;
    if (!v?.startsWith(PARTS_MARK)) return v;
    const n = Number(v.slice(PARTS_MARK.length));
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => kvs.get<string>(photoStorageKey(`${key}/part${i}`))));
    return parts.every((p) => typeof p === 'string') ? parts.join('') : undefined;
  }
  async deletePhoto(key: string) {
    const v = (await kvs.get<string>(photoStorageKey(key))) ?? undefined;
    if (v?.startsWith(PARTS_MARK)) await Promise.all(Array.from({ length: Number(v.slice(PARTS_MARK.length)) }, (_, i) => kvs.delete(photoStorageKey(`${key}/part${i}`))));
    await kvs.delete(photoStorageKey(key));
  }
  async clearChain(issueKey: string) {
    await Promise.all([kvs.entity('rca').delete(issueKey), kvs.entity('fixplan').delete(issueKey), kvs.entity('payer_draft').delete(issueKey)]);
    // A seeded item has 20 to 30 audit rows: delete in transactions of 25 (the KVS limit) so Reset stays inside 25 s.
    const [records, audit] = await Promise.all([this.listRecords(issueKey), this.listAudit(issueKey)]);
    const dels = [...records.map((r) => ({ key: r.key, entityName: 'stage_record' })), ...audit.map((a) => ({ key: a.key, entityName: 'audit' }))];
    for (let i = 0; i < dels.length; i += 25) {
      let tx = kvs.transact();
      for (const d of dels.slice(i, i + 25)) tx = tx.delete(d.key, { entityName: d.entityName });
      await tx.execute();
    }
  }
  async atomically(ops: AtomicOp[]) {
    for (let i = 0; i < ops.length; i += 25) {
      let tx = kvs.transact();
      for (const op of ops.slice(i, i + 25)) tx = tx.set(keyOf(op), clean(op.value as object), { entityName: ENTITY[op.kind] });
      await tx.execute();
    }
  }
}
