// The QA walk of a unit (M1) and "Something else got damaged" (R4): two ways QA raises a punch item that carries where
// it came from. The walk is a checklist per room from the property book's rooms (src/core/qaWalk.ts); a failed point
// raises an item through the normal raise path (same role rule, routing, frozen words). A finished walk is a fact on
// the unit's details only: it never colours the tower (white stays unchecked or no issues). Damage during a repair
// raises a linked item whose cause draft is the repairing contractor's work order; a person still confirms the cause.
import { fail, ok, type AuditEntry, type Result, type Snag, type StageRecord } from '../core/types';
import { checkPointsFor, failWords, walkCounts, walkRooms, type WalkDone, type WalkMark, type WalkRecord, type WalkRoom } from '../core/qaWalk';
import { unitWords } from '../core/property';
import { DONE_STATES } from '../core/state';
import type { AtomicOp, Caller, Deps, Store } from './ports';
import type { Viewer } from './service';

export type WalkHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<{ snag: Snag; records: StageRecord[] } | undefined>;
  guard: (v: Viewer | undefined, snag: Snag) => Promise<Result<never> | null>;
  commit: (ops: AtomicOp[]) => Promise<void>;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
  /** The service's raise path; extra: the link a damage item carries (never taken from the caller's payload). */
  raise: (caller: Caller, p: { unitId: string; room: string; discipline: string; rawText: string; dataUrl?: string; pinX?: number; pinY?: number }, extra?: Pick<Snag, 'causedBy' | 'lane'>) => Promise<Result<{ issueKey: string; woId: string; contractor?: string }>>;
};

export type WalkView = { unitId: string; label: string; rooms: WalkRoom[]; canWalk: boolean; last?: WalkDone & { byName: string } };

const KEY = (unitId: string) => `qaWalk:${unitId}`;
const clean = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export class WalkDesk {
  constructor(private h: WalkHost) {}

  /** Site staff read a unit's walk; only QA walks it. */
  private async open(caller: Caller, unitId: unknown, write: boolean) {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    if (v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The site walk is for the site team.');
    if (write && v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer walks a unit. Switch to Site engineer.');
    const unit = await this.h.store.getUnit(String(unitId ?? ''));
    if (!unit) return fail('NOT_FOUND', 'Unknown unit');
    const rec: WalkRecord = (await this.h.store.getMeta<WalkRecord>(KEY(unit.unitId))) ?? { unitId: unit.unitId, marks: {}, walks: [] };
    return { v, unit, rec };
  }

  private async view(v: Viewer, unit: { unitId: string; rooms: string[] }, rec: WalkRecord): Promise<WalkView> {
    const s = await this.h.store.getSettings();
    const last = rec.walks.at(-1);
    return { unitId: unit.unitId, label: unitWords(await this.h.store.getUnit(unit.unitId), unit.unitId, s.property), rooms: walkRooms(unit.rooms, rec), canWalk: v.role === 'qa', ...(last ? { last: { ...last, byName: this.h.nameOf(last.by, v) } } : {}) };
  }

  /** The point by room and id, or the words that say what is wrong with the request. */
  private point(unit: { rooms: string[] }, room: unknown, point: unknown) {
    const r = String(room ?? '');
    if (!unit.rooms.includes(r)) return 'Pick a room in this unit.';
    const cp = checkPointsFor(r).find((x) => x.id === String(point ?? ''));
    return cp ? { room: r, cp } : `Pick a check point in ${r}.`;
  }

  async getQaWalk(caller: Caller, p: { unitId: string }): Promise<Result<WalkView>> {
    return this.h.safe(async () => {
      const o = await this.open(caller, p?.unitId, false);
      if ('ok' in o) return o;
      return ok(await this.view(o.v, o.unit, o.rec));
    });
  }

  /** Pass or Not checked. A fail goes through walkFail, which raises the item with its photo. */
  async markWalkPoint(caller: Caller, p: { unitId: string; room: string; point: string; mark: WalkMark }): Promise<Result<WalkView>> {
    return this.h.safe(async () => {
      const o = await this.open(caller, p?.unitId, true);
      if ('ok' in o) return o;
      const at = this.point(o.unit, p?.room, p?.point);
      if (typeof at === 'string') return fail('VALIDATION', at);
      if (p.mark !== 'pass' && p.mark !== 'none') return fail('VALIDATION', 'Say Pass or Not checked. A fail needs a photo.');
      const was = o.rec.marks[at.room]?.[at.cp.id];
      if (was?.issueKey) return fail('INVALID_STATE', `${was.issueKey} was raised for this point. Its fix clears it.`);
      const now = this.h.now();
      const rec: WalkRecord = { ...o.rec, startedBy: o.rec.startedBy ?? o.v.actorId, startedAt: o.rec.startedAt ?? now, marks: { ...o.rec.marks, [at.room]: { ...(o.rec.marks[at.room] ?? {}), [at.cp.id]: { mark: p.mark, by: o.v.actorId, at: now } } } };
      // shortcut: read then write per unit, last writer wins; one QA walks a unit at a time. Upgrade to a claim if two do.
      await this.h.store.putMeta(KEY(o.unit.unitId), rec);
      return ok(await this.view(o.v, o.unit, rec));
    });
  }

  /** Fail: raises a punch item at the unit, room and point, with the photo QA took (required). */
  async walkFail(caller: Caller, p: { unitId: string; room: string; point: string; words?: string; dataUrl?: string }): Promise<Result<{ issueKey: string; contractor?: string; walk: WalkView }>> {
    return this.h.safe(async () => {
      const o = await this.open(caller, p?.unitId, true);
      if ('ok' in o) return o;
      const at = this.point(o.unit, p?.room, p?.point);
      if (typeof at === 'string') return fail('VALIDATION', at);
      const was = o.rec.marks[at.room]?.[at.cp.id];
      if (was?.issueKey) return fail('INVALID_STATE', `Already raised as ${was.issueKey}.`);
      if (!p.dataUrl) return fail('VALIDATION', 'Take a photo of the problem first.');
      const r = await this.h.raise(caller, { unitId: o.unit.unitId, room: at.room, discipline: at.cp.discipline, rawText: failWords(at.room, at.cp, clean(p.words, 500)), dataUrl: p.dataUrl, pinX: 0.5, pinY: 0.5 });
      if (!r.ok) return r;
      const now = this.h.now();
      // Read again: the raise took a while and another mark may have landed meanwhile.
      const cur = (await this.h.store.getMeta<WalkRecord>(KEY(o.unit.unitId))) ?? o.rec;
      const rec: WalkRecord = { ...cur, startedBy: cur.startedBy ?? o.v.actorId, startedAt: cur.startedAt ?? now, marks: { ...cur.marks, [at.room]: { ...(cur.marks[at.room] ?? {}), [at.cp.id]: { mark: 'fail', by: o.v.actorId, at: now, issueKey: r.data.issueKey } } } };
      await this.h.store.putMeta(KEY(o.unit.unitId), rec);
      return ok({ issueKey: r.data.issueKey, ...(r.data.contractor ? { contractor: r.data.contractor } : {}), walk: await this.view(o.v, o.unit, rec) });
    });
  }

  /** Finish: who and when on the unit's details, with the counts; the next walk starts clean. */
  async finishQaWalk(caller: Caller, p: { unitId: string }): Promise<Result<WalkView>> {
    return this.h.safe(async () => {
      const o = await this.open(caller, p?.unitId, true);
      if ('ok' in o) return o;
      const counts = walkCounts(walkRooms(o.unit.rooms, o.rec));
      if (!counts.pass && !counts.fail) return fail('VALIDATION', 'Check at least one point before you finish the walk.');
      const failed = Object.values(o.rec.marks).flatMap((m) => Object.values(m)).map((m) => m.issueKey).filter((k): k is string => !!k);
      const rec: WalkRecord = { unitId: o.unit.unitId, marks: {}, walks: [...o.rec.walks, { by: o.v.actorId, at: this.h.now(), ...counts, ...(failed.length ? { failed } : {}) }].slice(-20) };
      await this.h.store.putMeta(KEY(o.unit.unitId), rec);
      return ok(await this.view(o.v, o.unit, rec));
    });
  }

  // ---------- Something else got damaged (R4) ----------
  /**
   * QA saw new damage caused by the repair of issueKey (a cracked tile beside the new outlet). The new item is linked
   * both ways; its cause draft is other trade against the repairing work order, so the who pays rule table charges
   * that contractor once a person records and confirms the cause. Always the full procedure: a back charge needs a
   * confirmed cause, which the quick lane has none of. The original item is not changed: it was fixed.
   */
  async raiseDamage(caller: Caller, p: { issueKey: string; room: string; discipline: string; words: string; dataUrl?: string }): Promise<Result<{ issueKey: string; chargedTo: string; contractor?: string }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.h.loadChain(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.h.guard(v, c.snag);
      if (blocked) return blocked;
      if (v.persona !== 'developer' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer raises the damage. Switch to Site engineer.');
      const sn = c.snag;
      if (!sn.woId) return fail('INVALID_STATE', `${sn.issueKey} has no contractor, so no repair to link the damage to.`);
      if (sn.state === 'no_defect') return fail('INVALID_STATE', `${sn.issueKey} was signed off without a repair.`);
      if (!c.records.length && !DONE_STATES.includes(sn.state) && sn.state !== 'signed') return fail('INVALID_STATE', `No repair work is recorded on ${sn.issueKey} yet.`);
      const said = clean(p?.words, 1000);
      if (said.length < 5) return fail('VALIDATION', 'Say what got damaged (5 to 1000 characters).');
      if (!p?.dataUrl) return fail('VALIDATION', 'Take a photo of the damage first.');
      const r = await this.h.raise(caller, { unitId: sn.unitId, room: String(p.room ?? ''), discipline: String(p.discipline ?? ''), rawText: `Damaged during the repair of ${sn.issueKey}: ${said}`, dataUrl: p.dataUrl, pinX: 0.5, pinY: 0.5 }, { causedBy: { issueKey: sn.issueKey, woId: sn.woId }, lane: 'proven' });
      if (!r.ok) return r;
      const key = r.data.issueKey;
      const orig = (await this.h.store.getSnag(sn.issueKey)) ?? sn;
      await this.h.commit([
        { kind: 'snag', value: { ...orig, damaged: [...(orig.damaged ?? []), key] } },
        { kind: 'audit', value: await this.h.audit(sn.issueKey, v.actorId, 'damage_raised', { of: key }) },
        { kind: 'audit', value: await this.h.audit(key, v.actorId, 'damage_linked', { of: sn.issueKey, woId: sn.woId }) },
      ]);
      await this.h.deps.jira.linkIssues(sn.issueKey, key).catch(() => undefined);
      const wo = (await this.h.store.listWorkOrders()).find((w) => w.woId === sn.woId);
      return ok({ issueKey: key, chargedTo: `${sn.woId}${wo ? ` (${wo.contractorName})` : ''}`, ...(r.data.contractor ? { contractor: r.data.contractor } : {}) });
    });
  }
}
