// Billing: the bill check, contractor records, rates and the daily crew muster. HandoverService delegates here
// (same public methods), so service.ts stays about the punch item chain. Every method returns a Result.
// Money comes only from rates and bills the customer entered. Owners never see any of it.
import { fail, ok, type AuditEntry, type FixPlan, type MaterialRate, type Result, type WorkOrder } from '../core/types';
import { BILL_NOTE, BILL_NOTE_MUSTER, billRange, billRows, billStatement as buildBillStatement, type BillRow, type BillStatement } from '../core/bill';
import { scorecards, type Scorecard } from '../core/scorecard';
import { checkMuster, musterKey, siteDay, type Muster } from '../core/muster';
import { roleOf } from '../core/sod';
import type { GateInput } from '../core/gate';
import { DONE_STATES } from '../core/state';
import { photoSha } from '../core/photo';
import type { RulesPack } from '../core/rules';
import type { Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

type Chain = GateInput & { plan?: FixPlan };

/** What billing needs from HandoverService. Built inside the service so its private helpers stay private. */
export type BillingHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
  rules: (s: Settings) => RulesPack;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
};

export type BillStatements = { statements: BillStatement[]; note: string; ratesNote?: string; musters: boolean };
export type RatesView = { currency: string; canEdit: boolean; ratesNote?: string; workorders: { woId: string; contractor: string; trade: string; labourRate?: number; materialRates: MaterialRate[]; materials: { name: string; unit: string }[] }[] };
export type Scorecards = { cards: Scorecard[]; currency: string; note: string; ratesNote?: string };
export type MusterRow = { woId: string; contractor: string; trade: string; work: string; muster?: { headcount: number; names?: string[]; recordedAt: string; by: string; edits: number; photo: boolean } };
export type MusterToday = { day: string; on: boolean; rows: MusterRow[] };

const SCORE_NOTE = 'Counted from punch items and claims stored in Holdpoint. A comeback counts against the contractor who fixed the original item. Under five closed items the comeback rate is a count, not a percentage. Withheld uses only rates entered on the work order.';
const MUSTER_PHOTO_MAX = 230_000;

/** The demo's rates are made up: say so wherever an amount shows. */
export function ratesNote(s: Settings): { ratesNote?: string } {
  return s.seededAt && !s.property ? { ratesNote: 'Fictional demo rates' } : {};
}

/** The reviewer's role for the gate snapshot, which outside agents read: never a person's name. */
export function reviewerRole(actor: string, s: Settings): string {
  const role = roleOf(actor) ?? s.roleMap?.[actor];
  return role === 'qa' ? 'QA' : role === 'approver' ? 'the approver' : 'an engineer';
}

export const musterOn = (s: Settings) => s.crewMusters !== false;

const RATE_CAP = 1_000_000;
const rateOf = (v: unknown): number | undefined | 'bad' => {
  if (v === undefined || v === null || String(v).trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= RATE_CAP ? Number(n.toFixed(2)) : 'bad';
};

/** Checks the rates a person typed. Never fills a missing one. */
export function parseRates(p: { labourRate?: unknown; materialRates?: unknown; currency?: unknown }): { labourRate?: number; materialRates: MaterialRate[]; currency?: string } | { error: string } {
  const labourRate = rateOf(p.labourRate);
  if (labourRate === 'bad') return { error: `Labour rate must be a number from 0 to ${RATE_CAP}.` };
  const list = Array.isArray(p.materialRates) ? p.materialRates.slice(0, 20) : [];
  const materialRates: MaterialRate[] = [];
  for (const m of list as { name?: unknown; unit?: unknown; rate?: unknown }[]) {
    const name = String(m?.name ?? '').trim().slice(0, 40);
    const unit = String(m?.unit ?? '').trim().slice(0, 12);
    const rate = rateOf(m?.rate);
    if (!name || !unit) return { error: 'Each material rate needs a material name and a unit, for example Membrane, gal.' };
    if (rate === undefined || rate === 'bad') return { error: `The rate for ${name} must be a number from 0 to ${RATE_CAP}.` };
    if (materialRates.some((x) => x.name.toLowerCase() === name.toLowerCase() && x.unit.toLowerCase() === unit.toLowerCase())) return { error: `${name} (${unit}) is listed twice.` };
    materialRates.push({ name, unit, rate });
  }
  const cur = String(p.currency ?? '').trim().toUpperCase();
  if (cur && !/^[A-Z]{3}$/.test(cur)) return { error: 'Currency is a three-letter code, for example USD.' };
  return { ...(labourRate !== undefined ? { labourRate } : {}), materialRates, ...(cur ? { currency: cur } : {}) };
}

const withoutCrew = ({ crew: _crew, ...w }: WorkOrder): WorkOrder => w;

export class BillingDesk {
  constructor(private h: BillingHost) {}

  private get store() {
    return this.h.store;
  }

  /** Site staff, a Jira admin, or a contractor (their own work orders only). Owners and witnesses never. */
  async billViewer(caller: Caller, what: string): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no Holdpoint role. Ask a Jira admin to add you in Holdpoint setup.');
    if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', `${what} is for the site team only.`);
    const staff = v.role === 'qa' || v.role === 'approver';
    if (!staff && v.persona !== 'contractor' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', `An engineer (QA or approver) or a Jira admin sees ${what.toLowerCase()}. Switch to QA.`);
    return v;
  }

  async visibleWorkOrders(v: Viewer): Promise<WorkOrder[]> {
    const wos = await this.store.listWorkOrders();
    return v.persona === 'contractor' ? wos.filter((w) => !!v.company && w.contractorName === v.company) : wos;
  }

  /** The site day of an ISO time in the active rules' time zone. */
  dayOf(s: Settings): (iso: string) => string {
    const tz = this.h.rules(s).timeZone;
    return (iso) => siteDay(iso, tz);
  }

  async statementsFor(wos: WorkOrder[], settings: Settings, range: { from?: string; to?: string } = {}): Promise<BillStatement[]> {
    const ids = new Set(wos.map((w) => w.woId));
    const snags = (await this.store.listSnags()).filter((sn) => ids.has(sn.woId) && sn.lane !== 'quick' && sn.triage !== 'pending' && sn.triage !== 'rejected');
    const rowsByWo = new Map<string, BillRow[]>();
    const dayOf = this.dayOf(settings);
    for (const sn of snags) {
      const c = await this.h.loadChain(sn.issueKey);
      if (!c?.plan) continue;
      const rows = billRows(c, (actor) => reviewerRole(actor, settings), range, dayOf);
      rowsByWo.set(sn.woId, [...(rowsByWo.get(sn.woId) ?? []), ...rows]);
    }
    const on = musterOn(settings);
    const inRange = (m: Muster) => (!range.from || m.day >= range.from) && (!range.to || m.day <= range.to);
    return Promise.all(wos.map(async (w) => buildBillStatement(w, rowsByWo.get(w.woId) ?? [], range, settings.currency ?? 'USD', on ? (await this.store.listMusters(w.woId)).filter(inRange) : undefined)));
  }

  /**
   * Bill check, read only: per work order, every recorded step with a crew or material claim, against the allowance
   * and the engineer's decision, and labour per day against the crew muster, priced with the rates the customer
   * entered on the work order (none: "no rate"). QA, approvers and Jira admins see every work order; a contractor
   * sees only their own company's; owners never. The agent may state the totals but decides nothing.
   */
  async billStatement(caller: Caller, p: { woId?: string; contractor?: string; from?: string; to?: string }): Promise<Result<BillStatements>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'The bill check');
      if ('ok' in v) return v;
      const range = billRange(p?.from, p?.to);
      if (!range) return fail('VALIDATION', 'Dates must look like 2026-12-31.');
      const woId = String(p?.woId ?? '').trim().toUpperCase();
      const name = String(p?.contractor ?? '').trim().toLowerCase();
      let wos = await this.visibleWorkOrders(v);
      if (woId) wos = wos.filter((w) => w.woId.toUpperCase() === woId);
      else if (name) wos = wos.filter((w) => w.contractorName.toLowerCase().includes(name));
      if (!wos.length && (woId || name)) return fail('NOT_FOUND', `No work order ${woId || `for "${p.contractor}"`} that you can see.`);
      const settings = await this.store.getSettings();
      const on = musterOn(settings);
      return ok({ statements: await this.statementsFor(wos, settings, range), note: on ? BILL_NOTE_MUSTER : BILL_NOTE, musters: on, ...ratesNote(settings) });
    });
  }

  /**
   * Contractor records, read only: per contractor and trade, counted from stored items and claims. Who sees what is
   * the bill check's rule. The contractor or work order in the input only narrows the list; it never widens it.
   */
  async contractorScorecard(caller: Caller, p: { contractor?: string; woId?: string } = {}): Promise<Result<Scorecards>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'Contractor records');
      if ('ok' in v) return v;
      const all = await this.visibleWorkOrders(v);
      const woId = String(p?.woId ?? '').trim().toUpperCase();
      const name = String(p?.contractor ?? '').trim().toLowerCase();
      // A work order picks its contractor and trade (all of that contractor's work orders in the trade count).
      const picked = woId ? all.find((w) => w.woId.toUpperCase() === woId) : undefined;
      const wos = woId ? all.filter((w) => !!picked && w.contractorName === picked.contractorName && w.discipline === picked.discipline) : name ? all.filter((w) => w.contractorName.toLowerCase().includes(name)) : all;
      if (!wos.length && (woId || name)) return fail('NOT_FOUND', `No contractor ${woId || `"${p.contractor}"`} that you can see.`);
      const settings = await this.store.getSettings();
      const currency = settings.currency ?? 'USD';
      const cards = scorecards(wos, await this.store.listSnags(), await this.statementsFor(wos, settings), currency);
      return ok({ cards, currency, note: SCORE_NOTE, ...ratesNote(settings) });
    });
  }

  /** The rates editor: each work order the caller may see, its rates, and the materials its trade's procedures name. */
  async getRates(caller: Caller): Promise<Result<RatesView>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'Rates');
      if ('ok' in v) return v;
      const settings = await this.store.getSettings();
      const procs = await this.store.listProcedureCache();
      const materialsOf = (discipline: string) => {
        const seen = new Map<string, { name: string; unit: string }>();
        for (const st of procs.filter((pr) => pr.discipline === discipline).flatMap((pr) => pr.steps)) if (st.material) seen.set(`${st.material.name.toLowerCase()}|${st.material.unit}`, { name: st.material.name, unit: st.material.unit });
        return [...seen.values()];
      };
      const canEdit = v.persona === 'developer' && (v.role === 'approver' || (await this.h.deps.jira.isAdmin(caller.accountId)));
      const workorders = (await this.visibleWorkOrders(v)).map((w) => ({
        woId: w.woId,
        contractor: w.contractorName,
        trade: w.trade,
        ...(w.labourRate !== undefined ? { labourRate: w.labourRate } : {}),
        materialRates: w.materialRates ?? [],
        materials: materialsOf(String(w.discipline)),
      }));
      return ok({ currency: settings.currency ?? 'USD', canEdit, workorders, ...ratesNote(settings) });
    });
  }

  /**
   * The customer's own rates on one work order: labour per person-day and a rate per unit for each material, and the
   * property's currency. Only an approver or a Jira admin sets them. Blank removes a rate; nothing is defaulted.
   */
  async saveRates(caller: Caller, p: { woId: string; labourRate?: number | string | null; materialRates?: unknown; currency?: string }): Promise<Result<{ workorder: WorkOrder; currency: string }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona === 'tenant' || v.persona === 'contractor') return fail('FORBIDDEN_ROLE', 'An approver or a Jira admin sets rates.');
      if (v.role !== 'approver' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'An approver or a Jira admin sets rates. Switch to Approver.');
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === String(p?.woId ?? ''));
      if (!wo) return fail('NOT_FOUND', 'Unknown work order.');
      const rates = parseRates(p);
      if ('error' in rates) return fail('VALIDATION', rates.error);
      const s = await this.store.getSettings();
      const currency = rates.currency ?? s.currency ?? 'USD';
      const { labourRate: _l, materialRates: _m, ...rest } = wo;
      const next: WorkOrder = { ...rest, ...(rates.labourRate !== undefined ? { labourRate: rates.labourRate } : {}), ...(rates.materialRates.length ? { materialRates: rates.materialRates } : {}) };
      await this.store.putWorkOrders([next]);
      if (rates.currency && rates.currency !== s.currency) await this.store.putSettings({ ...s, currency: rates.currency });
      return ok({ workorder: withoutCrew(next), currency });
    });
  }

  // ---------- daily crew muster ----------
  /** The developer's site engineer (QA). Never a contractor, never an owner. */
  private async musterRecorder(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no Holdpoint role.');
    if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'The crew muster is for the site team only.');
    if (v.persona === 'contractor' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', "A contractor can't record a crew muster. The site engineer (QA) counts the crew on site.");
    if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer (QA) records the crew muster. Switch to QA.');
    return v;
  }

  /** "Crew on site today": one row per work order with work on site today, and today's muster if there is one. */
  async musterToday(caller: Caller): Promise<Result<MusterToday>> {
    return this.h.safe(async () => {
      const v = await this.musterRecorder(caller);
      if ('ok' in v) return v;
      const s = await this.store.getSettings();
      const day = this.dayOf(s)(this.h.now());
      const wos = await this.store.listWorkOrders();
      const active = new Map<string, number>();
      for (const sn of await this.store.listSnags()) {
        if (sn.triage === 'pending' || sn.triage === 'rejected' || DONE_STATES.includes(sn.state)) continue;
        const working = sn.lane === 'quick' ? sn.state === 'raised' || sn.state === 'in_progress' : sn.state === 'plan_approved' || sn.state === 'in_progress';
        if (working) active.set(sn.woId, (active.get(sn.woId) ?? 0) + 1);
      }
      const rows: MusterRow[] = [];
      for (const w of wos) {
        const m = await this.store.getMuster(musterKey(w.woId, day));
        const n = active.get(w.woId) ?? 0;
        if (!n && !m) continue;
        rows.push({
          woId: w.woId,
          contractor: w.contractorName,
          trade: w.trade,
          work: n ? `${n} punch ${n === 1 ? 'item' : 'items'} in progress` : 'no open work',
          ...(m ? { muster: { headcount: m.headcount, ...(m.names ? { names: m.names } : {}), recordedAt: m.recordedAt, by: this.h.nameOf(m.recordedBy, v), edits: m.edits?.length ?? 0, photo: !!m.photoKey } } : {}),
        });
      }
      return ok({ day, on: musterOn(s), rows });
    });
  }

  /**
   * The site engineer's headcount for one work order today (server time, the site's date). One per work order per
   * day: a second save the same day replaces it and keeps the earlier value in its edits and in the audit log.
   */
  async recordMuster(caller: Caller, p: { woId: string; headcount: number; names?: unknown; dataUrl?: string }): Promise<Result<{ muster: Muster }>> {
    return this.h.safe(async () => {
      const v = await this.musterRecorder(caller);
      if ('ok' in v) return v;
      const s = await this.store.getSettings();
      if (!musterOn(s)) return fail('INVALID_STATE', 'Crew musters are off for this property. Turn them on in Settings.');
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === String(p?.woId ?? ''));
      if (!wo) return fail('NOT_FOUND', 'Unknown work order.');
      const check = checkMuster(p ?? {});
      if (!check.ok) return fail('VALIDATION', check.message);
      const now = this.h.now();
      const day = this.dayOf(s)(now);
      let photoKey: string | undefined;
      if (p.dataUrl !== undefined && p.dataUrl !== '') {
        const dataUrl = String(p.dataUrl);
        if (dataUrl.length > MUSTER_PHOTO_MAX) return fail('VALIDATION', 'Photo is too large after compression (max about 170 KB).');
        if (!(await photoSha(dataUrl))) return fail('VALIDATION', 'Photo must be a JPEG, PNG or WebP image.');
        photoKey = `muster/${wo.woId}/${day}`;
        await this.store.putPhoto(photoKey, dataUrl);
      }
      const key = musterKey(wo.woId, day);
      const before = await this.store.getMuster(key);
      const edits = before ? [...(before.edits ?? []), { headcount: before.headcount, ...(before.names ? { names: before.names } : {}), by: before.recordedBy, at: before.recordedAt }] : undefined;
      const muster: Muster = {
        key,
        woId: wo.woId,
        day,
        headcount: check.headcount,
        ...(check.names ? { names: check.names } : {}),
        ...(photoKey ? { photoKey } : before?.photoKey ? { photoKey: before.photoKey } : {}),
        recordedBy: v.actorId,
        recordedAt: now,
        ...(edits ? { edits } : {}),
      };
      await this.store.putMuster(muster);
      await this.store.addAudit(await this.h.audit(`muster:${wo.woId}`, v.actorId, before ? 'muster_edited' : 'muster_recorded', { day, headcount: check.headcount, ...(before ? { was: before.headcount } : {}) }));
      return ok({ muster });
    });
  }

  /** Musters on or off for the property (Jira admin). Off: labour falls back to one day per recorded step. */
  async setMusters(caller: Caller, p: { on: boolean }): Promise<Result<{ on: boolean }>> {
    return this.h.safe(async () => {
      if (!caller?.accountId || !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'Only a Jira admin can change Holdpoint setup.');
      await this.store.putSettings({ ...(await this.store.getSettings()), crewMusters: p?.on !== false });
      return ok({ on: p?.on !== false });
    });
  }

  /**
   * The demo's musters: for each work order and seeded day, the crew the site engineer counted. Honest except where a
   * seeded claim says fewer were seen (HL-10 step 6: claimed 5, seen 3). Fictional demo data.
   */
  async seedMusters(keys: string[], seen: Map<string, { seq: number; crew: number; seen: number }>, by: string): Promise<number> {
    const s = await this.store.getSettings();
    const dayOf = this.dayOf(s);
    const tally = new Map<string, { woId: string; day: string; crew: number; first: string }>();
    for (const k of keys) {
      const sn = await this.store.getSnag(k);
      if (!sn) continue;
      const variance = seen.get(k);
      for (const r of await this.store.listRecords(k)) {
        if (r.crew === undefined || r.superseded) continue;
        const day = dayOf(r.recordedAt);
        const id = musterKey(sn.woId, day);
        const t = tally.get(id) ?? { woId: sn.woId, day, crew: 0, first: r.recordedAt };
        t.crew += variance && variance.seq === r.seq ? variance.seen : r.crew;
        if (r.recordedAt < t.first) t.first = r.recordedAt;
        tally.set(id, t);
      }
    }
    for (const [key, t] of tally) {
      // Counted at the gate an hour before the day's first step.
      const at = new Date(Date.parse(t.first) - 3600_000).toISOString();
      await this.store.putMuster({ key, woId: t.woId, day: t.day, headcount: t.crew, recordedBy: by, recordedAt: at });
    }
    return tally.size;
  }
}

