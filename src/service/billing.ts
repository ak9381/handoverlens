// Billing: the bill check, contractor records, rates and the daily crew muster. HandoverService delegates here
// (same public methods), so service.ts stays about the punch item chain. Every method returns a Result.
// Money comes only from rates and bills the customer entered. Owners never see any of it.
import { fail, ok, type AuditEntry, type FixPlan, type MaterialRate, type Result, type Snag, type WorkOrder } from '../core/types';
import { billCut, type BillCut, type LedgerEntry, type LedgerRow } from '../core/ledger';
import { BILL_NOTE, BILL_NOTE_MUSTER, billRange, billStatement as buildBillStatement, type BillStatement } from '../core/bill';
import { scorecards, type Scorecard } from '../core/scorecard';
import { checkMuster, checkRosterAdd, mergeRoster, musterKey, siteDay, type Muster } from '../core/muster';
import { roleOf } from '../core/sod';
import type { GateInput } from '../core/gate';
import { applyOverrides, billLabel, billNoFromFileName, buildSheet, canonBillNo, cumulative, previousSheets, certPage, certPageTitle, checkLines, guessMapping, linesFromCsv, parseCsv, priorFrom, raKey, reconcile, sheetSummary, type CertSheet, type Prior, type Proof, type RaBill } from '../core/runningBill';
import { DONE_STATES } from '../core/state';
import { boqCards, checkBoqItems, DEFAULT_TOLERANCE, labourSeenDays, normArea, quantityLedger, seenAfterPrior, type BoqCard, type Counted, type BoqItem, type BoqProof, type QtyRecord } from '../core/boq';
import { photoBytes, photoSha, sha256Hex } from '../core/photo';
import { exifCapturedAt } from '../core/exif';
import { addEvidence, checkEvidence, decideEvidence, evidenceLine, laborAsks, photoMark, reviewProblem, type EvidencePhoto, type EvidenceView, type LaborAsk, type LaborEvidence } from '../core/laborEvidence';
import { SEED_ACTORS } from '../seed/demodev';
import { billPart, type BillPart } from '../core/billPart';
import { PROOF_ASK, type RulesPack } from '../core/rules';
import type { RatesLegal } from '../core/legalTypes';
import type { LegalDesk } from './legalDesk';
import type { HeldLine } from '../core/vpTypes';
import { moneyMap, type MoneyMap } from '../core/moneyMap';
import { jobQuote, type FixerJob } from '../core/fixerNetwork';
import { releaseCheck, retainageLine, retainagePct, woRetention, type RetainItem, type RetainRelease, type WoRetention } from '../core/retention';
import { askDueDay, jobsMoney, proofAskText, type CrewMoney } from '../core/crewMoney';
import { unitWords } from '../core/property';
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
  /** A work order's evidence requests changed: the phone job cards of the items on those days carry them. */
  laborChanged?: (asks: LaborAsk[], before: LaborAsk[]) => Promise<void>;
  /** Crew evidence or a pay app changed: the work order's Teamwork Graph record follows. Never throws. */
  woChanged?: (woId: string) => Promise<void>;
  /** The back-charge ledger rows of these work orders, and each contractor's line (src/service/ledger.ts). */
  ledger?: (woIds: Set<string>, snags: Map<string, Snag>, s: Settings) => Promise<{ rows: LedgerRow[]; lines: Record<string, string> }>;
  /** The legal desk: the retainage check before a save, and the holds on release and certify (src/service/legalDesk.ts). */
  legal: Pick<LegalDesk, 'guardSetting' | 'commitFlags' | 'held' | 'ratesLegal'>;
};

/** One labor day with workers not seen on site or crew evidence, as the evidence list shows it. */
export type LaborDayView = { woId: string; contractor: string; day: string; claimed: number; seen: number; notSeen: number; withheld?: number; currency: string; state: LaborAsk['state'] | 'clear'; reason?: string; text: string; line: string; issueKeys: string[]; evidence: EvidenceView[] };
export type LaborEvidenceList = { days: LaborDayView[]; canReview: boolean; canSend: boolean};
/** A photo the contractor sends with crew evidence: the bytes as a data URL and the capture time the device read. */
export type EvidenceUpload = { dataUrl?: unknown; capturedAt?: unknown };
export type EvidenceInput = { woId?: unknown; day?: unknown; photos?: unknown; sheet?: unknown; names?: unknown; note?: unknown };
const EVIDENCE_PHOTO_MAX = 230_000;

/** A work order's bill check, precomputed on every write that changes it (the Bills tab reads one per work order). */
export type BillSnapshot = { v: number; woId: string; at: string; statement: BillStatement; boq?: BoqStatus };
/** Bump when the snapshot's shape or its sums change: an older snapshot is then rebuilt from the chains. */
// 2: bill parts carry comebackOf, so a first visit's lump sum is held while its comeback is open.
// 3: comebacks on any work order (the comeback index), so one QA routed elsewhere still holds the first visit.
// 4 (17 Dec): parts carry their unit, so retainage finds each item's floor; older parts are built again from the chains.
export const SNAPSHOT_VERSION = 4;
/** Equal apart from one field (a time stamp): what decides whether a value is written again. */
const sameBut = <T extends object>(a: T, b: T, field: keyof T) => canon({ ...a, [field]: null }) === canon({ ...b, [field]: null });
/** Key order and empty attributes (dropped by the Forge store on write) do not count. */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined && y !== null && y !== '').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
const samePart = (p: BillPart, before?: BillPart) => !!before && sameBut(p, before, 'at');
/**
 * Comebacks by the item they came back after, wherever QA routed them: done once the comeback is proven or found to be
 * no defect. Kept up to date on every chain write and rebuilt from every item on a recalculation.
 */
export type ComebackIndex = Record<string, { issueKey: string; done: boolean }[]>;
const COMEBACKS = 'billComebacks';
/** One work order's stored inputs for its bills: each item's part, the musters, the running bills and the comebacks. */
type WoData = { wo: WorkOrder; s: Settings; parts: BillPart[]; musters: Muster[]; bills: RaBill[]; comebacks: ComebackIndex };
const inDays = (day: string, r: { from?: string; to?: string }) => (!r.from || day >= r.from) && (!r.to || day <= r.to);
const ranged = (r: { from?: string; to?: string }) => !!(r.from || r.to);

export type BillStatements = { statements: BillStatement[]; note: string; musters: boolean; boq?: BoqStatus[] };
export type BoqView = { woId: string; contractor: string; currency: string; items: BoqItem[]; tolerance: number; canEdit: boolean; procedures: { procedureId: string; quantities: { name: string; unit: string }[] }[]};
export type BoqStatus = { woId: string; contractor: string; currency: string; tolerance: number; billNo?: string; billStatus?: RaBill['status']; from?: string; to?: string; cards: BoqCard[]; note: string};
export type RatesView = { currency: string; canEdit: boolean; /** The rule pack's default retainage, when it claims one. */ retainageDefault?: number; /** The setting rules and work order flags (the page runs the same check as the number is typed). */ legal?: RatesLegal; workorders: { woId: string; contractor: string; trade: string; labourRate?: number; retentionPct?: number; materialRates: MaterialRate[]; materials: { name: string; unit: string }[] }[] };
export type Scorecards = { cards: Scorecard[]; currency: string; note: string};
export type MusterRow = { woId: string; contractor: string; trade: string; work: string; /** The roster's names to tick (never the phones). */ roster: string[]; /** Pre-fill for the count: today's saved count, else the last count before today, else the crew claimed today, else 0. */ suggest: number; muster?: { headcount: number; names?: string[]; recordedAt: string; by: string; edits: number; photo: boolean; /** The crew photo's stored key, for the card's thumbnail (QA only gets rows). */ photoKey?: string } };
export type MusterToday = { day: string; on: boolean; rows: MusterRow[] };
export type RetainageView = { workorders: (WoRetention & { line: string })[]; canRelease: boolean; note: string; source?: string; url?: string};
const RELEASES = 'retainage:';
const RETAIN_NOTE = 'Indicative, not legal advice. Retainage is held from each certified pay application at the percentage on the work order. The approver releases a floor once every punch item there is proven.';
export type RunningBillList = { woId: string; canImport: boolean; nextBillNo: string; bills: { billNo: string; status: RaBill['status']; importedAt: string; certifiedAt?: string; certifiedBy?: string; from?: string; to?: string; lines: number; sample?: boolean }[] };
export type RunningBillSheet = { /** An outside fixer's price on an item, as quoted (jobQuote): a tagged cell on its unit, never added to the sheet. */ quotes?: { issueKey: string; unitId: string; fixer: string; amount: number; picked: boolean; from?: true }[]; /** Items on this pay app whose who pays the contractor disputes, waiting on the approver (lane H F12): a mark on the unit. */ disputed?: { issueKey: string; unitId: string }[]; /** Issued back-charges on this work order, shown as a cut on the bar of its open pay app (lane H F10). Read only. */ backCharge?: BillCut; sheet: CertSheet; status: RaBill['status']; fileName?: string; importedAt: string; importedBy: string; certifiedBy?: string; certifiedAt?: string; pageUrl?: string; canCertify: boolean; sample?: boolean; note: string; /** The sheet by unit and reason, for the tower (src/core/moneyMap.ts). Read only. */ money: MoneyMap };

const SHEET_NOTE = 'SmartSnagFix recommends what is ready to certify from the daily crew count, the procedure allowances and the punch item states. The approver certifies; a line certified above the recommendation carries a reason. Labor and material are priced at the rates on the work order (none: no rate, left out of the totals); the contractor\'s billed amount is shown for comparison. What another certified pay application of this work order already certified is held.';
const SCORE_NOTE = 'Counted from punch items and claims stored in SmartSnagFix. A comeback counts against the contractor who fixed the original item. Under five closed items the comeback rate is a count, not a percentage. Held uses only rates entered on the work order.';
const MUSTER_PHOTO_MAX = 230_000;
const BOQ_NOTE = 'Done counts quantities on proven steps only; where the site engineer measured the quantity, the measure wins. Labor seen is the daily crew count on the days the item was worked. Justified is the quantity done over your norm, times your tolerance; SmartSnagFix certifies labor in half person-days, rounded down. Amounts use your schedule of values rates and the work order labor rate only. The approver certifies.';


/** The reviewer's role for the gate snapshot, which outside agents read: never a person's name. */
export function reviewerRole(actor: string, s: Settings): string {
  const role = roleOf(actor) ?? s.roleMap?.[actor];
  return role === 'qa' ? 'the site engineer' : role === 'approver' ? 'the approver' : 'an engineer';
}

export const musterOn = (s: Settings) => s.crewMusters !== false;

const RATE_CAP = 1_000_000;
const rateOf = (v: unknown): number | undefined | 'bad' => {
  if (v === undefined || v === null || String(v).trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= RATE_CAP ? Number(n.toFixed(2)) : 'bad';
};

/** Checks the rates a person typed. Never fills a missing one. */
export const RETENTION_MAX = 50;
export function parseRates(p: { labourRate?: unknown; materialRates?: unknown; currency?: unknown; retentionPct?: unknown }): { labourRate?: number; materialRates: MaterialRate[]; currency?: string; retentionPct?: number } | { error: string } {
  const labourRate = rateOf(p.labourRate);
  if (labourRate === 'bad') return { error: `Labor rate must be a number from 0 to ${RATE_CAP}.` };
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
  const ret = rateOf(p.retentionPct);
  if (ret === 'bad' || (ret !== undefined && ret > RETENTION_MAX)) return { error: `Retainage is a percentage from 0 to ${RETENTION_MAX}.` };
  // Blank: the rule pack's default applies. 0 is a choice: no retainage on this work order.
  return { ...(labourRate !== undefined ? { labourRate } : {}), materialRates, ...(cur ? { currency: cur } : {}), ...(ret !== undefined ? { retentionPct: ret } : {}) };
}

const withoutCrew = ({ crew: _crew, roster: _roster, ...w }: WorkOrder): WorkOrder => w;

/** What a running bill write is conditional on: its status, when it was imported and when certified. */
/** The step photos asked for on one pay application, by `${issueKey}#${seq}`: the site day and who asked. */
type ProofAsks = Record<string, { day: string; by: string }>;
const proofAsksKey = (bill: RaBill) => `proofAsks:${bill.key}`;
const billMark = (b: RaBill | undefined) => (b ? `${b.status}|${b.importedAt}|${b.certifiedAt ?? ''}|${b.lines.length}` : 'none');
const CHANGED = 'This pay app changed, reload.';

export class BillingDesk {
  constructor(private h: BillingHost) {}

  private get store() {
    return this.h.store;
  }

  /** Site staff, a Jira admin, or a contractor (their own work orders only). Owners and witnesses never. */
  async billViewer(caller: Caller, what: string): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role. Ask a Jira admin to add you in SmartSnagFix setup.');
    if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', `${what} is for the site team only.`);
    // The demo's VP reads the money; every write here asks for an approver or a Jira admin, and the VP is neither.
    const staff = v.role === 'qa' || v.role === 'approver' || v.role === 'vp';
    if (!staff && v.persona !== 'contractor' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', `An engineer (the site engineer or approver) or a Jira admin sees ${what.toLowerCase()}. Switch to Site engineer.`);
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

  /** Statements for these work orders: the snapshots for all dates, else each work order's parts for the period. */
  async statementsFor(wos: WorkOrder[], settings: Settings, range: { from?: string; to?: string } = {}): Promise<BillStatement[]> {
    if (!ranged(range)) return (await Promise.all(wos.map((w) => this.snapshotFor(w, settings)))).map((x, i) => ({ ...x.statement, contractor: wos[i].contractorName, trade: wos[i].trade }));
    return Promise.all(wos.map(async (w) => this.statementFrom(await this.dataFor(w, settings), range)));
  }

  // ---------- parts and snapshots ----------
  private partOf(c: Chain, s: Settings): BillPart {
    return billPart(c, (actor) => reviewerRole(actor, s), this.dayOf(s), this.h.now());
  }

  /** After every write to a chain: the item's part, then the snapshot of its work order (and of one it left). */
  async chainChanged(c: Chain, o: { snapshots?: boolean } = {}): Promise<void> {
    const [s, before, wos] = await Promise.all([this.store.getSettings(), this.store.getBillPart(c.snag.issueKey), this.store.listWorkOrders()]);
    const part = c.snag.woId ? this.partOf(c, s) : undefined;
    // The part and the comeback note touch different keys; both are saved before a snapshot reads them.
    const [, firstWo] = await Promise.all([
      part ? (samePart(part, before) ? undefined : this.store.putBillPart(part)) : before ? this.store.deleteBillPart(c.snag.issueKey) : undefined,
      // A comeback holds the item it came back after, on that item's own work order: note it and refresh that one too.
      c.snag.comebackOf ? this.noteComeback(c.snag.issueKey, c.snag.comebackOf, DONE_STATES.includes(c.snag.state)) : undefined,
    ]);
    // A demo build computes every snapshot once at its end (refreshAll).
    if (o.snapshots === false) return;
    const ids = [...new Set([before?.woId, part?.woId, firstWo].filter((x): x is string => !!x))];
    for (const id of ids) {
      const wo = wos.find((w) => w.woId === id);
      if (wo) await this.refreshSnapshot(wo, s);
    }
  }

  /** A punch item deleted in Jira: its part and its comeback rows go, and these work orders' snapshots are summed again. */
  async itemGone(issueKey: string, woIds: string[]): Promise<void> {
    const [s, wos, index] = await Promise.all([this.store.getSettings(), this.store.listWorkOrders(), this.store.getMeta<ComebackIndex>(COMEBACKS)]);
    const next: ComebackIndex = {};
    for (const [of, list] of Object.entries(index ?? {})) {
      const rest = list.filter((x) => x.issueKey !== issueKey);
      if (of !== issueKey && rest.length) next[of] = rest;
    }
    await Promise.all([this.store.deleteBillPart(issueKey), index && JSON.stringify(next) !== JSON.stringify(index) ? this.store.putMeta(COMEBACKS, next) : undefined]);
    for (const id of new Set(woIds)) {
      const wo = wos.find((w) => w.woId === id);
      if (wo) await this.refreshSnapshot(wo, s);
    }
  }

  /** Records a comeback's state in the index; returns the work order of the item it came back after. */
  private async noteComeback(issueKey: string, of: string, done: boolean): Promise<string | undefined> {
    const index = (await this.store.getMeta<ComebackIndex>(COMEBACKS)) ?? {};
    const list = (index[of] ?? []).filter((x) => x.issueKey !== issueKey);
    const next = { ...index, [of]: [...list, { issueKey, done }] };
    if (JSON.stringify(next) !== JSON.stringify(index)) await this.store.putMeta(COMEBACKS, next);
    return (await this.store.getBillPart(of))?.woId ?? (await this.store.getSnag(of))?.woId;
  }

  /** Recomputes a work order's snapshot from its stored parts (one built from the chains when there is none yet). */
  async refreshSnapshot(wo: WorkOrder, s: Settings): Promise<BillSnapshot> {
    // Read together: the inputs are only wasted when the snapshot is from an older version (then rebuilt).
    const [snap, data] = await Promise.all([this.store.getBillSnapshot<BillSnapshot>(wo.woId), this.loadData(wo, s)]);
    if (snap?.v !== SNAPSHOT_VERSION) return (await this.rebuild([wo], s))[0].snap;
    return this.saveSnapshot(data);
  }

  /** Every work order's snapshot again (musters turned on or off, the demo seeded or reset). */
  async refreshAll(): Promise<void> {
    const s = await this.store.getSettings();
    // Side by side: each work order's snapshot is its own.
    await Promise.all((await this.store.listWorkOrders()).map((wo) => this.refreshSnapshot(wo, s)));
  }

  /** The snapshot to read: the stored one, or built now when it is missing or from an older version. */
  private async snapshotFor(wo: WorkOrder, s: Settings): Promise<BillSnapshot> {
    const snap = await this.store.getBillSnapshot<BillSnapshot>(wo.woId);
    return snap?.v === SNAPSHOT_VERSION ? snap : (await this.rebuild([wo], s))[0].snap;
  }

  private async loadData(wo: WorkOrder, s: Settings): Promise<WoData> {
    const [parts, musters, bills, comebacks] = await Promise.all([this.store.listBillParts(wo.woId), musterOn(s) ? this.store.listMusters(wo.woId) : Promise.resolve([] as Muster[]), this.store.listRunningBills(wo.woId), this.store.getMeta<ComebackIndex>(COMEBACKS)]);
    return { wo, s, parts, musters, bills, comebacks: comebacks ?? {} };
  }

  /** A work order's stored inputs; its parts are built from the chains first if they never were. */
  private async dataFor(wo: WorkOrder, s: Settings): Promise<WoData> {
    const snap = await this.store.getBillSnapshot<BillSnapshot>(wo.woId);
    if (snap?.v !== SNAPSHOT_VERSION) return (await this.rebuild([wo], s))[0].data;
    return this.loadData(wo, s);
  }

  private async saveSnapshot(d: WoData): Promise<BillSnapshot> {
    const snap: BillSnapshot = { v: SNAPSHOT_VERSION, woId: d.wo.woId, at: this.h.now(), statement: this.statementFrom(d, {}), ...(d.wo.boq?.length ? { boq: this.boqStatusFrom(d, {}) } : {}) };
    // KVS writes are billed by size: the same sums are not written again (the stored one keeps its time).
    const prev = await this.store.getBillSnapshot<BillSnapshot>(d.wo.woId);
    if (prev && sameBut(prev, snap, 'at')) return prev;
    await this.store.putBillSnapshot(d.wo.woId, snap);
    // The phone's job cards carry the evidence requests: told only when they changed.
    const asks = this.asksFrom(d.wo, snap.statement);
    const before = prev?.statement ? this.asksFrom(d.wo, prev.statement) : [];
    if (this.h.laborChanged && JSON.stringify(asks) !== JSON.stringify(before)) await this.h.laborChanged(asks, before).catch(() => undefined);
    return snap;
  }

  /**
   * Recalculate: each punch item's part on these work orders, read again from its chain, then their snapshots. The
   * fallback when a snapshot is missing, from an older version, or a person asks for it.
   */
  async rebuild(wos: WorkOrder[], s: Settings): Promise<{ snap: BillSnapshot; data: WoData }[]> {
    const ids = new Set(wos.map((w) => w.woId));
    const all = await this.store.listSnags();
    const snags = all.filter((sn) => ids.has(sn.woId));
    // The comeback index again from every item, so a missed write never holds (or frees) a first visit for good.
    const index: ComebackIndex = {};
    for (const sn of all) if (sn.comebackOf) (index[sn.comebackOf] ??= []).push({ issueKey: sn.issueKey, done: DONE_STATES.includes(sn.state) });
    if (JSON.stringify(index) !== JSON.stringify((await this.store.getMeta<ComebackIndex>(COMEBACKS)) ?? null)) await this.store.putMeta(COMEBACKS, index);
    const parts: BillPart[] = [];
    // Ten chains at a time: fast, without a burst of hundreds of reads at once.
    for (let i = 0; i < snags.length; i += 10) {
      const batch = await Promise.all(snags.slice(i, i + 10).map(async (sn) => {
        const c = await this.h.loadChain(sn.issueKey);
        return c ? this.partOf(c, s) : undefined;
      }));
      for (const p of batch) if (p) parts.push(p);
    }
    // Only parts that changed are written again (the ones stored are read first, by work order).
    const stored = new Map((await Promise.all([...new Set(parts.map((p) => p.woId))].map((w) => this.store.listBillParts(w)))).flat().map((p) => [p.issueKey, p]));
    const changed = parts.filter((p) => !samePart(p, stored.get(p.issueKey)));
    for (let i = 0; i < changed.length; i += 10) await Promise.all(changed.slice(i, i + 10).map((p) => this.store.putBillPart(p)));
    const out: { snap: BillSnapshot; data: WoData }[] = [];
    for (const wo of wos) {
      const mine = parts.filter((p) => p.woId === wo.woId);
      const keep = new Set(mine.map((p) => p.issueKey));
      const loaded = await this.loadData(wo, s);
      await Promise.all(loaded.parts.filter((p) => !keep.has(p.issueKey)).map((p) => this.store.deleteBillPart(p.issueKey)));
      const data = { ...loaded, parts: mine, comebacks: index };
      out.push({ snap: await this.saveSnapshot(data), data });
    }
    return out;
  }

  /** Recalculate button: the caller's work orders (or one), rebuilt from their chains. Site staff and Jira admins. */
  async recalcBills(caller: Caller, p: { woId?: string } = {}): Promise<Result<{ workorders: number; items: number; at: string }>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'The bill check');
      if ('ok' in v) return v;
      const id = String(p?.woId ?? '').trim().toUpperCase();
      const wos = (await this.visibleWorkOrders(v)).filter((w) => !id || w.woId.toUpperCase() === id);
      if (id && !wos.length) return fail('NOT_FOUND', `No work order ${id} that you can see.`);
      const out = await this.rebuild(wos, await this.store.getSettings());
      return ok({ workorders: out.length, items: out.reduce((n, x) => n + x.data.parts.length, 0), at: this.h.now() });
    });
  }

  // ---------- the sums, from a work order's stored inputs (no reads) ----------
  private statementFrom(d: WoData, range: { from?: string; to?: string }): BillStatement {
    const rows = d.parts.filter((p) => p.billable).flatMap((p) => p.rows).filter((r) => inDays(r.day ?? r.recordedAt.slice(0, 10), range));
    const recovery = d.parts.filter((p) => p.billable).flatMap((p) => p.recovery ?? []).filter((l) => inDays(l.day, range));
    return buildBillStatement(d.wo, rows, range, d.s.currency ?? 'USD', musterOn(d.s) ? d.musters.filter((m) => inDays(m.day, range)) : undefined, recovery);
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
      let statements: BillStatement[];
      let boq: BoqStatus[];
      if (!ranged(range)) {
        // The Bills tab: one snapshot read per work order.
        const snaps = await Promise.all(wos.map((w) => this.snapshotFor(w, settings)));
        statements = snaps.map((x, i) => ({ ...x.statement, contractor: wos[i].contractorName, trade: wos[i].trade }));
        boq = snaps.flatMap((x, i) => (wos[i].boq?.length && x.boq ? [x.boq] : []));
      } else {
        const data = await Promise.all(wos.map((w) => this.dataFor(w, settings)));
        statements = data.map((d) => this.statementFrom(d, range));
        boq = data.filter((d) => d.wo.boq?.length).map((d) => this.boqStatusFrom(d, range));
      }
      return ok({ statements, note: on ? BILL_NOTE_MUSTER : BILL_NOTE, musters: on, ...(boq.length ? { boq } : {}) });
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
      const snags = await this.store.listSnags();
      const base = scorecards(wos, snags, await this.statementsFor(wos, settings), currency);
      // Each card's back-charge rows (who pays, step 8) and its contractor's line, for the card and for Rovo.
      const led = this.h.ledger ? await this.h.ledger(new Set(wos.map((w) => w.woId)), new Map(snags.map((x) => [x.issueKey, x])), settings) : undefined;
      const cards = base.map((c) => {
        const charges = led?.rows.filter((r) => c.woIds.includes(r.woId)) ?? [];
        return charges.length ? { ...c, charges, chargeLine: led!.lines[c.contractor] } : c;
      });
      return ok({ cards, currency, note: SCORE_NOTE });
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
        ...(w.retentionPct !== undefined ? { retentionPct: w.retentionPct } : {}),
        materialRates: w.materialRates ?? [],
        materials: materialsOf(String(w.discipline)),
      }));
      const def = this.h.rules(settings).retainage?.pct;
      return ok({ currency: settings.currency ?? 'USD', canEdit, workorders, ...(def !== undefined ? { retainageDefault: def } : {}), legal: await this.h.legal.ratesLegal(v) });
    });
  }

  /**
   * The customer's own rates on one work order: labour per person-day and a rate per unit for each material, and the
   * property's currency. Only an approver or a Jira admin sets them. Blank removes a rate; nothing is defaulted.
   */
  async saveRates(caller: Caller, p: { woId: string; labourRate?: number | string | null; materialRates?: unknown; currency?: string; retentionPct?: number | string | null; /** Why a retainage off a checked rule is kept (10 to 300 characters). */ reason?: unknown }): Promise<Result<{ workorder: WorkOrder; currency: string }>> {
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
      const { labourRate: _l, materialRates: _m, retentionPct: _r, ...rest } = wo;
      const next: WorkOrder = { ...rest, ...(rates.labourRate !== undefined ? { labourRate: rates.labourRate } : {}), ...(rates.materialRates.length ? { materialRates: rates.materialRates } : {}), ...(rates.retentionPct !== undefined ? { retentionPct: rates.retentionPct } : {}) };
      // A changed retainage against the checked rules: off one, it needs a reason and opens a flag (nothing is written otherwise).
      const def = this.h.rules(s).retainage?.pct;
      const [from, to] = [wo.retentionPct ?? def, next.retentionPct ?? def];
      const legal = to !== undefined && to !== from ? await this.h.legal.guardSetting(v, { kind: 'wo', woId: wo.woId }, 'retainagePct', from, to, p?.reason) : undefined;
      if (legal && 'ok' in legal) return legal;
      await this.store.putWorkOrders([next]);
      if (legal) await this.h.legal.commitFlags(legal);
      if (rates.currency && rates.currency !== s.currency) await this.store.putSettings({ ...s, currency: rates.currency });
      await this.refreshSnapshot(next, { ...s, currency });
      return ok({ workorder: withoutCrew(next), currency });
    });
  }

  // ---------- daily crew muster ----------
  /** The developer's site engineer (QA). Never a contractor, never an owner. */
  private async musterRecorder(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'The daily crew count is for the site team only.');
    if (v.persona === 'contractor' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', "A contractor can't record the daily crew count. The site engineer counts the crew on site.");
    if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer records the daily crew count. Switch to Site engineer.');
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
      // Side by side: one round trip for every work order's count instead of one each.
      const listed = (await Promise.all(wos.map(async (w) => ({ w, m: await this.store.getMuster(musterKey(w.woId, day)), n: active.get(w.woId) ?? 0 })))).filter((x) => x.n || x.m);
      // Crew claimed on today's steps, only for work orders with no count yet today or yesterday.
      const need: WorkOrder[] = [];
      const before = new Map<string, number>();
      // The last count before today (yesterday, or Friday after a weekend).
      const last = await Promise.all(listed.map(async ({ w, m }) => (m ? undefined : (await this.store.listMusters(w.woId)).filter((x) => x.day < day).sort((a, b) => b.day.localeCompare(a.day))[0])));
      listed.forEach(({ w, m }, i) => {
        if (m) return;
        const y = last[i];
        if (y) before.set(w.woId, y.headcount);
        else need.push(w);
      });
      const claimed = new Map<string, number>();
      if (need.length) for (const st of await this.statementsFor(need, s, { from: day, to: day })) claimed.set(st.woId, st.rows.reduce((t, r) => t + (r.day === day ? r.crewClaimed ?? 0 : 0), 0));
      const rows: MusterRow[] = [];
      for (const { w, m, n } of listed) {
        rows.push({
          woId: w.woId,
          contractor: w.contractorName,
          trade: w.trade,
          work: n ? `${n} punch ${n === 1 ? 'item' : 'items'} in progress` : 'no open work',
          roster: (w.roster ?? []).map((x) => x.name),
          suggest: m?.headcount ?? before.get(w.woId) ?? claimed.get(w.woId) ?? 0,
          ...(m ? { muster: { headcount: m.headcount, ...(m.names ? { names: m.names } : {}), recordedAt: m.recordedAt, by: this.h.nameOf(m.recordedBy, v), edits: m.edits?.length ?? 0, photo: !!m.photoKey, ...(m.photoKey ? { photoKey: m.photoKey } : {}) } } : {}),
        });
      }
      return ok({ day, on: musterOn(s), rows });
    });
  }

  /**
   * The site engineer's headcount for one work order today (server time, the site's date). One per work order per
   * day: a second save the same day replaces it and keeps the earlier value in its edits and in the audit log.
   */
  async recordMuster(caller: Caller, p: { woId: string; headcount: number; names?: unknown; add?: unknown; dataUrl?: string }): Promise<Result<{ muster: Muster }>> {
    return this.h.safe(async () => {
      const v = await this.musterRecorder(caller);
      if ('ok' in v) return v;
      const s = await this.store.getSettings();
      if (!musterOn(s)) return fail('INVALID_STATE', 'Daily crew counts are off for this property. Turn them on in Settings.');
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === String(p?.woId ?? ''));
      if (!wo) return fail('NOT_FOUND', 'Unknown work order.');
      const check = checkMuster(p ?? {});
      if (!check.ok) return fail('VALIDATION', check.message);
      const adding = checkRosterAdd(p?.add);
      if (!adding.ok) return fail('VALIDATION', adding.message);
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
      const edits = before ? [...(before.edits ?? []), { headcount: before.headcount, ...(before.names ? { names: before.names } : {}), by: before.recordedBy, at: before.recordedAt, ...(before.evidenceIds ? { evidenceIds: before.evidenceIds } : {}), ...(before.reason ? { reason: before.reason } : {}) }] : undefined;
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
        // The contractor's crew evidence and QA's reviews stay with the day whoever counts again.
        ...(before?.evidence ? { evidence: before.evidence } : {}),
      };
      await this.store.putMuster(muster);
      // Names typed once become the work order's roster, ticked with one tap the next day.
      const roster = mergeRoster(wo.roster, adding.add, check.names);
      const next = JSON.stringify(roster) === JSON.stringify(wo.roster ?? []) ? wo : { ...wo, roster };
      if (next !== wo) await this.store.putWorkOrders([next]);
      await this.refreshSnapshot(next, s);
      await this.store.addAudit(await this.h.audit(`muster:${wo.woId}`, v.actorId, before ? 'muster_edited' : 'muster_recorded', { day, headcount: check.headcount, ...(before ? { was: before.headcount } : {}) }));
      return ok({ muster });
    });
  }

  // ---------- crew evidence: "show the workers" (src/core/laborEvidence.ts) ----------
  private asksFrom(wo: WorkOrder, st: BillStatement): LaborAsk[] {
    return laborAsks(wo.woId, st.labour?.days ?? [], wo.labourRate, st.currency);
  }

  /** A work order's evidence requests now (its snapshot, all dates): what the portal and the phone ask for. */
  async laborAsksFor(wo: WorkOrder, s: Settings): Promise<LaborAsk[]> {
    if (!musterOn(s)) return [];
    return this.asksFrom(wo, (await this.snapshotFor(wo, s)).statement);
  }

  /**
   * Days with workers not seen on site or with crew evidence, on the work orders the caller sees (a contractor: their
   * own). Each carries its trail. QA reviews; the billing engineer reads it before certifying. Read only.
   */
  async laborEvidence(caller: Caller, p: { woId?: string } = {}): Promise<Result<LaborEvidenceList>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'Crew evidence');
      if ('ok' in v) return v;
      const id = String(p?.woId ?? '').trim().toUpperCase();
      const wos = (await this.visibleWorkOrders(v)).filter((w) => !id || w.woId.toUpperCase() === id);
      const s = await this.store.getSettings();
      const days: LaborDayView[] = [];
      if (musterOn(s)) {
        for (const w of wos) {
          const st = (await this.snapshotFor(w, s)).statement;
          const asks = this.asksFrom(w, st);
          for (const d of st.labour?.days ?? []) {
            if (d.noMuster || (!d.notSeen && !d.evidence?.length)) continue;
            const a = asks.find((x) => x.day === d.day);
            days.push({ woId: w.woId, contractor: w.contractorName, day: d.day, claimed: d.claimed, seen: d.seen ?? 0, notSeen: d.notSeen, ...(d.notSeenAmount !== undefined ? { withheld: d.notSeenAmount } : {}), currency: st.currency, state: a?.state ?? 'clear', ...(a?.reason ? { reason: a.reason } : {}), text: a?.text ?? '', line: evidenceLine(d), issueKeys: [...new Set(d.steps.map((x) => x.issueKey))], evidence: d.evidence ?? [] });
          }
        }
      }
      return ok({ days, canReview: v.persona === 'developer' && v.role === 'qa', canSend: v.persona === 'contractor' });
    });
  }

  /** One photo sent with crew evidence: size and type checked, the server's fingerprint, its capture time and mark. */
  private async evidencePhoto(raw: EvidenceUpload | undefined, wo: WorkOrder, day: string, tz: string): Promise<EvidencePhoto | string> {
    const dataUrl = String(raw?.dataUrl ?? '');
    if (dataUrl.length > EVIDENCE_PHOTO_MAX) return 'A photo is too large after compression (max about 170 KB).';
    const bytes = photoBytes(dataUrl);
    if (!bytes) return 'Each photo must be a JPEG, PNG or WebP image.';
    const sha = await sha256Hex(bytes);
    // The photo's own EXIF time when its bytes still carry it; else the time the device read before re-encoding.
    const sent = String(raw?.capturedAt ?? '').trim();
    const capturedAt = exifCapturedAt(bytes) ?? (sent && !Number.isNaN(Date.parse(sent)) ? new Date(sent).toISOString() : undefined);
    const key = `labor/${wo.woId}/${day}/${sha.slice(0, 16)}`;
    await this.store.putPhoto(key, dataUrl);
    const mark = photoMark(capturedAt, day, tz);
    return { key, sha, ...(capturedAt ? { capturedAt } : {}), ...(mark ? { mark } : {}) };
  }

  /**
   * The contractor's crew evidence for one labor day of their work order: up to 3 crew photos (camera or gallery),
   * the workers' names, an optional sign-in sheet or gate log photo, one note. The person is checked by the caller
   * (the app, the portal or the phone); here the day must have workers not seen on site and nothing waiting.
   */
  async submitEvidenceFor(v: Viewer, wo: WorkOrder, p: EvidenceInput, channel: LaborEvidence['channel']): Promise<Result<{ evidenceId: string; day: string; marked: number; text: string }>> {
    if (v.persona !== 'contractor' || v.company !== wo.contractorName) return fail('FORBIDDEN_ROLE', "Only the contractor's crew on this work order sends crew evidence.");
    const s = await this.store.getSettings();
    if (!musterOn(s)) return fail('INVALID_STATE', 'Daily crew counts are off for this property, so nothing is held for crew not seen.');
    const day = String(p?.day ?? '').trim();
    if (!billRange(day, day) || !day) return fail('VALIDATION', 'The day must look like 2026-12-08.');
    const ask = (await this.laborAsksFor(wo, s)).find((a) => a.day === day);
    const photos = Array.isArray(p?.photos) ? (p.photos as EvidenceUpload[]) : [];
    const sheetIn = p?.sheet && typeof p.sheet === 'object' && (p.sheet as EvidenceUpload).dataUrl ? (p.sheet as EvidenceUpload) : undefined;
    const check = checkEvidence({ names: p?.names, note: p?.note, photos: photos.length, sheet: !!sheetIn }, { notSeen: ask?.notSeen ?? 0, claimed: ask?.claimed ?? 0, waiting: ask?.state === 'waiting' });
    if (!check.ok) return fail(ask?.state === 'waiting' || !ask ? 'INVALID_STATE' : 'VALIDATION', check.message);
    const tz = this.h.rules(s).timeZone;
    const stored: EvidencePhoto[] = [];
    for (const raw of photos) {
      const ph = await this.evidencePhoto(raw, wo, day, tz);
      if (typeof ph === 'string') return fail('VALIDATION', ph);
      if (!stored.some((x) => x.sha === ph.sha)) stored.push(ph);
    }
    const sheet = sheetIn ? await this.evidencePhoto(sheetIn, wo, day, tz) : undefined;
    if (typeof sheet === 'string') return fail('VALIDATION', sheet);
    const m = await this.store.getMuster(musterKey(wo.woId, day));
    if (!m) return fail('INVALID_STATE', 'That day has no crew count.');
    const now = this.h.now();
    const evidenceId = (await sha256Hex(new TextEncoder().encode(`${wo.woId}|${day}|${now}|${stored.map((x) => x.sha).join(',')}`))).slice(0, 12);
    const ev: LaborEvidence = { id: evidenceId, notSeen: ask!.notSeen, photos: stored, ...(sheet ? { sheet } : {}), names: check.names, ...(check.note ? { note: check.note } : {}), by: v.actorId, at: now, channel, status: 'waiting' };
    await this.store.putMuster(addEvidence(m, ev));
    const marked = [...stored, ...(sheet ? [sheet] : [])].filter((x) => x.mark).length;
    await this.store.addAudit(await this.h.audit(`muster:${wo.woId}`, v.actorId, 'labor_evidence_sent', { day, evidenceId, photos: stored.length, sheet: !!sheet, names: check.names.length, marked, channel }));
    await this.refreshSnapshot(wo, s);
    await this.h.woChanged?.(wo.woId);
    return ok({ evidenceId, day, marked, text: 'Your evidence is with the site engineer for review.' });
  }

  /** Crew evidence from the Jira app's contractor view (the portal and the phone check the person their own way). */
  async submitLaborEvidence(caller: Caller, p: EvidenceInput): Promise<Result<{ evidenceId: string; day: string; marked: number; text: string }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona !== 'contractor') return fail('FORBIDDEN_ROLE', "Only the contractor's crew sends crew evidence.");
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      return this.submitEvidenceFor(v, wo, p, 'app');
    });
  }

  /**
   * QA reviews one submission. Accept raises the day's headcount by the number accepted (at most the crew claimed)
   * as an edit of the muster, with the evidence id, the reviewer and the reason; the bills recompute from it. Reject
   * needs a reason the contractor reads; the money stays withheld. Never the contractor, never someone who recorded a
   * step with crew that day, never the sender: the person comes from the call's context, never from the payload.
   */
  async reviewLaborEvidence(caller: Caller, p: { woId?: unknown; day?: unknown; evidenceId?: unknown; decision?: unknown; accepted?: unknown; reason?: unknown }): Promise<Result<{ status: string; headcount: number; accepted?: number; notSeen: number }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'Crew evidence is for the site team only.');
      const id = String(p?.woId ?? '').trim().toUpperCase();
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId.toUpperCase() === id);
      if (!wo) return fail('NOT_FOUND', `No work order ${id || '(none given)'}.`);
      const day = String(p?.day ?? '').trim();
      const m = await this.store.getMuster(musterKey(wo.woId, day));
      const ev = m?.evidence?.find((e) => e.id === String(p?.evidenceId ?? ''));
      if (!m || !ev) return fail('NOT_FOUND', 'No such crew evidence for that day.');
      const s = await this.store.getSettings();
      const labour = (await this.snapshotFor(wo, s)).statement.labour?.days.find((d) => d.day === day);
      // Everyone who recorded a step with crew on that day for this work order.
      const dayOf = this.dayOf(s);
      const keys = [...new Set((labour?.steps ?? []).map((x) => x.issueKey))];
      const recorders = (await Promise.all(keys.map((k) => this.store.listRecords(k)))).flat().filter((r) => !r.superseded && r.crew !== undefined && dayOf(r.recordedAt) === day).map((r) => r.recordedBy);
      const denied = reviewProblem(v, recorders, ev);
      if (denied) return fail('FORBIDDEN_ROLE', denied);
      const out = decideEvidence(m, ev.id, { decision: p?.decision, accepted: p?.accepted, reason: p?.reason, by: v.actorId, at: this.h.now() }, labour?.claimed ?? m.headcount);
      if (!out.ok) return fail(out.code, out.message);
      await this.store.putMuster(out.muster);
      await this.store.addAudit(await this.h.audit(`muster:${wo.woId}`, v.actorId, p?.decision === 'accept' ? 'labor_evidence_accepted' : 'labor_evidence_rejected', { day, evidenceId: ev.id, ...(out.accepted !== undefined ? { accepted: out.accepted, headcount: out.muster.headcount, was: m.headcount } : {}), reason: out.muster.evidence!.find((e) => e.id === ev.id)!.review!.reason }));
      await this.refreshSnapshot(wo, s);
      await this.h.woChanged?.(wo.woId);
      return ok({ status: p?.decision === 'accept' ? 'accepted' : 'rejected', headcount: out.muster.headcount, ...(out.accepted !== undefined ? { accepted: out.accepted } : {}), notSeen: Math.max(0, (labour?.claimed ?? 0) - out.muster.headcount) });
    });
  }

  /** Musters on or off for the property (Jira admin). Off: labour falls back to one day per recorded step. */
  async setMusters(caller: Caller, p: { on: boolean }): Promise<Result<{ on: boolean }>> {
    return this.h.safe(async () => {
      if (!caller?.accountId || !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'Only a Jira admin can change SmartSnagFix setup.');
      await this.store.putSettings({ ...(await this.store.getSettings()), crewMusters: p?.on !== false });
      await this.refreshAll();
      return ok({ on: p?.on !== false });
    });
  }

  // ---------- running bill: import, reconcile, certify ----------
  /** The billing engineer: an approver or a Jira admin, in the developer view. Never a contractor, never an owner. */
  private async billingEngineer(caller: Caller, what: string): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'Pay applications are for the site team only.');
    if (v.persona === 'contractor' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', `A contractor can't ${what} their own pay app. The approver does.`);
    if (v.role !== 'approver' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', `The approver or a Jira admin can ${what} a pay application. Switch to Approver.`);
    return v;
  }

  /** A work order's running bill by its number in any spelling (RA-01 is RA-1). */
  private async findBill(woId: string, raw: unknown): Promise<RaBill | undefined> {
    const billNo = canonBillNo(raw);
    if (!billNo) return undefined;
    return (await this.store.getRunningBill(raKey(woId, billNo))) ?? (await this.store.listRunningBills(woId)).find((b) => canonBillNo(b.billNo) === billNo);
  }

  /** A work order the caller may see (contractors: their own), or NOT_FOUND. */
  private async seeWorkOrder(v: Viewer, woId: unknown): Promise<WorkOrder | Result<never>> {
    const id = String(woId ?? '').trim().toUpperCase();
    const wo = (await this.visibleWorkOrders(v)).find((w) => w.woId.toUpperCase() === id);
    return wo ?? fail('NOT_FOUND', `No work order ${id || '(none given)'} that you can see.`);
  }

  /** The certified sheets of this work order other than billNo: what they certified is never certified again. */
  private priorOf(d: WoData, billNo?: string): Prior {
    return priorFrom(d.bills.filter((b) => b.billNo !== billNo && b.status === 'certified' && b.sheet).map((b) => b.sheet!));
  }

  /**
   * What SmartSnagFix proved for one work order in the bill period: labour per day, accepted material per day, item
   * states; the customer's rates; and what the work order's other certified bills already certified.
   */
  private proofFrom(d: WoData, range: { from?: string; to?: string }, billNo?: string): Proof {
    const st = this.statementFrom(d, range);
    // Musters off: each step is a day of its crew (the fallback), within the allowance unless accepted.
    const days = st.labour?.days ?? st.rows.filter((r) => r.crewClaimed !== undefined).map((r) => ({ day: r.day ?? r.recordedAt.slice(0, 10), steps: [{ issueKey: r.issueKey, seq: r.seq }], claimed: r.crewClaimed ?? 0, certified: r.crewAccepted ?? 0, notSeen: 0, overAllowance: r.crewOver ?? 0, noMuster: false }));
    const items: Proof['items'] = {};
    // Comebacks on any work order: one QA routed to another contractor still holds this first visit until it is proven.
    for (const p of d.parts) {
      const comebacks = d.comebacks[p.issueKey] ?? [];
      items[p.issueKey] = { state: p.state, verified: p.verified, stepDays: p.stepDays as unknown as Record<number, string>, ...(comebacks.length ? { comebacks } : {}) };
    }
    const mats = new Map<string, Proof['materials'][number]>();
    for (const r of st.rows) {
      if (r.materialClaimed === undefined) continue;
      const name = r.materialName ?? 'Material';
      const unit = r.materialUnit ?? '';
      const day = r.day ?? r.recordedAt.slice(0, 10);
      const k = `${name.toLowerCase()}|${unit}|${day}`;
      const t = mats.get(k) ?? { name, unit, claimed: 0, accepted: 0, day };
      t.claimed = Number((t.claimed + r.materialClaimed).toFixed(2));
      t.accepted = Number((t.accepted + (r.materialAccepted ?? 0)).toFixed(2));
      mats.set(k, t);
    }
    const materials = [...mats.values()].sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''));
    return { days, materials, items, rates: { ...(d.wo.labourRate !== undefined ? { labourRate: d.wo.labourRate } : {}), materialRates: d.wo.materialRates ?? [] }, prior: this.priorOf(d, billNo) };
  }

  /** A bill's sheet: the frozen copy once certified, else live against the proof (the work order's data read only then). */
  private async sheetOf(bill: RaBill, data: () => Promise<WoData>): Promise<CertSheet> {
    return bill.status === 'certified' && bill.sheet ? bill.sheet : this.liveSheetFrom(await data(), bill);
  }

  /**
   * Every line of these work orders' pay applications with its hold, in bill and line order: the VP's money held. A
   * bill not yet certified holds what SmartSnagFix recommends (certified: false).
   */
  async heldLines(wos: WorkOrder[], settings: Settings, loaded?: WoData[]): Promise<HeldLine[]> {
    const out: HeldLine[] = [];
    const num = (b: RaBill) => Number(canonBillNo(b.billNo)?.slice(3) ?? 0);
    // Every work order's stored inputs side by side (one round trip, not one per work order).
    const all = loaded ?? (await Promise.all(wos.map((wo) => this.dataFor(wo, settings))));
    for (const [i, wo] of wos.entries()) {
      const d = all[i];
      for (const bill of [...d.bills].sort((a, b) => num(a) - num(b))) {
        const sheet = await this.sheetOf(bill, async () => d);
        const certified = bill.status === 'certified';
        for (const l of [...sheet.lines].sort((a, b) => a.no - b.no)) out.push({ woId: wo.woId, billNo: bill.billNo, label: billLabel(bill.billNo), lineNo: l.no, ...(l.issueKey ? { issueKey: l.issueKey } : {}), ...(l.seq !== undefined ? { seq: l.seq } : {}), amount: l.amount, hold: l.holdAmount, reasons: l.reasons, certified });
      }
    }
    return out;
  }

  /** The VP's money: held lines and retainage from one read of each work order's inputs. */
  async moneyAll(wos: WorkOrder[], settings: Settings): Promise<{ lines: HeldLine[]; retainage: WoRetention[] }> {
    const all = await Promise.all(wos.map((wo) => this.dataFor(wo, settings)));
    const [lines, retainage] = await Promise.all([this.heldLines(wos, settings, all), this.retentionFor(wos, settings, all)]);
    return { lines, retainage };
  }

  /**
   * Retainage to date per work order and floor (src/core/retention.ts): certified pay applications only, less what the
   * billing engineer released. Work orders that never retained anything are left out. Read only.
   */
  async retentionFor(wos: WorkOrder[], settings: Settings, loaded?: WoData[]): Promise<WoRetention[]> {
    const [all, rows] = await Promise.all([loaded ?? Promise.all(wos.map((wo) => this.dataFor(wo, settings))), this.store.listMeta<RetainRelease[]>(RELEASES)]);
    const releases = new Map(rows.map((r) => [r.key.slice(RELEASES.length), r.value ?? []]));
    return all.map((d) => this.retentionOf(d, releases.get(d.wo.woId) ?? [])).filter((r) => r.retained > 0);
  }

  private retentionOf(d: WoData, releases: RetainRelease[]): WoRetention {
    const num = (b: RaBill) => Number(canonBillNo(b.billNo)?.slice(3) ?? 0);
    const sheets = d.bills.filter((b) => b.status === 'certified' && b.sheet).sort((a, b) => num(a) - num(b)).map((b) => b.sheet!);
    const items: RetainItem[] = d.parts.map((p) => ({ issueKey: p.issueKey, ...(p.unitId ? { unitId: p.unitId } : {}), state: p.state, ...(d.comebacks[p.issueKey]?.length ? { comebacks: d.comebacks[p.issueKey] } : {}) }));
    return woRetention({ woId: d.wo.woId, contractor: d.wo.contractorName, trade: d.wo.trade }, sheets, items, releases, sheets[0]?.currency ?? d.s.currency ?? 'USD');
  }

  /** The Money lens's retainage: every work order the caller sees, by floor, and whether this person may release. */
  async retainage(caller: Caller): Promise<Result<RetainageView>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'Retainage');
      if ('ok' in v) return v;
      const s = await this.store.getSettings();
      const [wos, canRelease] = await Promise.all([this.visibleWorkOrders(v), v.persona === 'developer' && v.role !== 'contractor' && (v.role === 'approver' || this.h.deps.jira.isAdmin(caller.accountId))]);
      const rule = this.h.rules(s).retainage;
      const list = await this.retentionFor(wos, s);
      return ok({ workorders: list.map((r) => ({ ...r, line: retainageLine(r) })), canRelease: !!canRelease, note: rule?.note ?? RETAIN_NOTE, ...(rule ? { source: rule.source, ...(rule.url ? { url: rule.url } : {}) } : {}) });
    });
  }

  /**
   * The billing engineer releases one floor's retainage on one work order: only when every punch item of that work
   * order on the floor is proven and none came back, worked out here again (never from the payload). Once released,
   * asking again moves nothing (already: true). No payment is made here: the release is recorded and audited.
   */
  async releaseRetainage(caller: Caller, p: { woId?: unknown; floor?: unknown }): Promise<Result<{ woId: string; floor: string; amount: number; already: boolean; items: string[] }>> {
    return this.h.safe(async () => {
      const v = await this.billingEngineer(caller, 'release retainage on');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const held = await this.h.legal.held({ kind: 'wo', woId: wo.woId });
      if (held) return fail('GATE_BLOCKED', `Retainage on ${wo.woId} is held: ${held}`);
      const floor = String(p?.floor ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{1,8}-\d{1,3}$/.test(floor)) return fail('VALIDATION', 'The floor looks like A-12.');
      const s = await this.store.getSettings();
      const key = `${RELEASES}${wo.woId}`;
      const [d, before] = await Promise.all([this.dataFor(wo, s), this.store.getMeta<RetainRelease[]>(key)]);
      const check = releaseCheck(this.retentionOf(d, before ?? []), floor);
      if (!check.ok) return fail(check.code, check.message);
      if (check.already) return ok({ woId: wo.woId, floor, amount: 0, already: true, items: check.items });
      // Read again just before the write: a release made meanwhile is never made twice.
      const now = await this.store.getMeta<RetainRelease[]>(key);
      if (JSON.stringify(now ?? []) !== JSON.stringify(before ?? [])) return fail('CONFLICT', 'Retainage on this floor changed, reload.');
      const release: RetainRelease = { floor, amount: check.amount, by: v.actorId, at: this.h.now(), items: check.items };
      await this.store.putMeta(key, [...(before ?? []), release]);
      await this.store.addAudit(await this.h.audit(`bill:${wo.woId}`, v.actorId, 'retainage_released', { floor, amount: check.amount, items: check.items }));
      await this.h.woChanged?.(wo.woId);
      return ok({ woId: wo.woId, floor, amount: check.amount, already: false, items: check.items });
    });
  }

  private liveSheetFrom(d: WoData, bill: RaBill): CertSheet {
    const range = { ...(bill.from ? { from: bill.from } : {}), ...(bill.to ? { to: bill.to } : {}) };
    const proof = this.proofFrom(d, range, bill.billNo);
    // BOQ quantities are measured to date, as a running account bill is: proof up to the bill's end, less what earlier
    // certified bills already paid (boqProofFrom counts those out). Bill periods never overlap, so this is the only
    // way a measure taken before this bill's start reaches "this bill".
    if (bill.lines.some((l) => l.part)) proof.boq = this.boqProofFrom(d, range.to ? { to: range.to } : {}, bill.billNo);
    return this.withCumulative(d, buildSheet({ woId: d.wo.woId, contractor: d.wo.contractorName, billNo: bill.billNo, ...range, currency: bill.currency }, reconcile(bill.lines, proof)));
  }

  /** Previous certified, this bill and to date (per BOQ item and in total), and the customer's retention. */
  private withCumulative(d: WoData, sheet: CertSheet): CertSheet {
    return { ...sheet, cumulative: cumulative(sheet, previousSheets(d.bills, sheet.billNo), d.wo.boq ?? [], retainagePct(d.wo.retentionPct, this.h.rules(d.s).retainage?.pct)) };
  }

  /**
   * The billing engineer imports the contractor's running bill (parsed in the browser from CSV, checked again here),
   * one per work order per bill number. A bill not yet certified can be imported again; a certified one never changes.
   */
  async importRunningBill(caller: Caller, p: { woId: string; billNo: string; from?: string; to?: string; fileName?: string; lines: unknown }): Promise<Result<{ billNo: string; lines: number }>> {
    return this.h.safe(async () => {
      const v = await this.billingEngineer(caller, 'import');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const billNo = canonBillNo(p?.billNo);
      if (!billNo) return fail('VALIDATION', 'The pay application number looks like Pay app #1.');
      // RA-01 and RA-1 are one bill: one stored under another spelling is never imported a second time.
      const clash = (await this.store.listRunningBills(wo.woId)).find((b) => b.billNo !== billNo && canonBillNo(b.billNo) === billNo);
      if (clash) return fail('CONFLICT', `${billLabel(clash.billNo)} is already on ${wo.woId}; it is the same pay application as ${billLabel(billNo)}.`);
      const range = billRange(p?.from, p?.to);
      if (!range) return fail('VALIDATION', 'Dates must look like 2026-12-31.');
      if (range.from && range.to && range.from > range.to) return fail('VALIDATION', 'The pay app period ends before it starts.');
      const checked = checkLines(p?.lines);
      if (!checked.ok) return fail('VALIDATION', checked.message);
      const before = await this.store.getRunningBill(raKey(wo.woId, billNo));
      if (before?.status === 'certified') return fail('CONFLICT', `${billLabel(billNo)} is certified and can't change. Import the next pay application as a new number.`);
      const s = await this.store.getSettings();
      const now = this.h.now();
      const fileName = String(p?.fileName ?? '').trim().slice(0, 80);
      // One number per bill: a file named for RA-2 never lands as RA-3 (or over RA-2 by mistake under another name).
      const named = billNoFromFileName(fileName);
      if (named && named !== billNo) return fail('VALIDATION', `The file is named for ${billLabel(named)}, not ${billLabel(billNo)}. Import it as ${billLabel(named)}, or rename the file.`);
      // Read again just before the write: a bill certified or imported meanwhile is never overwritten.
      if (billMark(await this.store.getRunningBill(raKey(wo.woId, billNo))) !== billMark(before)) return fail('CONFLICT', CHANGED);
      await this.store.putRunningBill({ key: raKey(wo.woId, billNo), woId: wo.woId, billNo, ...range, ...(fileName ? { fileName } : {}), currency: s.currency ?? 'USD', lines: checked.lines, importedBy: v.actorId, importedAt: now, status: 'imported' });
      await this.store.addAudit(await this.h.audit(`bill:${wo.woId}`, v.actorId, before ? 'running_bill_reimported' : 'running_bill_imported', { billNo, lines: checked.lines.length }));
      await this.refreshSnapshot(wo, s);
      await this.h.woChanged?.(wo.woId);
      return ok({ billNo, lines: checked.lines.length });
    });
  }

  /** The running bills on one work order. Site staff and admins; a contractor sees their own, read only. */
  async runningBills(caller: Caller, p: { woId: string }): Promise<Result<RunningBillList>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'Pay applications');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const bills = await this.store.listRunningBills(wo.woId);
      const top = bills.reduce((n, b) => Math.max(n, Number(b.billNo.slice(3))), 0);
      const canImport = v.persona === 'developer' && v.role !== 'contractor' && (v.role === 'approver' || (await this.h.deps.jira.isAdmin(caller.accountId)));
      return ok({
        woId: wo.woId,
        canImport,
        nextBillNo: `RA-${top + 1}`,
        bills: bills.map((b) => ({ billNo: b.billNo, status: b.status, importedAt: b.importedAt, ...(b.certifiedAt ? { certifiedAt: b.certifiedAt, certifiedBy: this.h.nameOf(b.certifiedBy, v) } : {}), ...(b.from ? { from: b.from } : {}), ...(b.to ? { to: b.to } : {}), lines: b.lines.length, ...(b.sample ? { sample: true } : {}) })),
      });
    });
  }

  /** The certification sheet: live against the proof until certified, then the frozen copy. */
  async runningBillSheet(caller: Caller, p: { woId: string; billNo: string }): Promise<Result<RunningBillSheet>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'Pay applications');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const s = await this.store.getSettings();
      // The bill, its work order's stored inputs and the admin check side by side (one round trip, not three).
      const mayCertify = v.persona === 'developer' && v.role !== 'contractor';
      const [bill, data, admin] = await Promise.all([this.findBill(wo.woId, p?.billNo), this.dataFor(wo, s), mayCertify && v.role !== 'approver' ? this.h.deps.jira.isAdmin(caller.accountId) : mayCertify]);
      if (!bill) return fail('NOT_FOUND', `No pay application ${String(p?.billNo ?? '')} on ${wo.woId}.`);
      const sheet = await this.sheetOf(bill, async () => data);
      const canCertify = bill.status !== 'certified' && admin;
      // The cut sits on the bill the charge comes off: the one not yet certified, else the newest (never on two at once).
      const open = data.bills.find((b) => b.status !== 'certified') ?? [...data.bills].sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0];
      const cut = open?.billNo === bill.billNo ? billCut((await this.store.listMeta<LedgerEntry>('ledger:')).map((m) => m.value), wo.woId, sheet.overrides ? sheet.totals.certified : sheet.totals.certifiable) : undefined;
      const [disputed, quotes] = await Promise.all([this.disputedOn(sheet), this.quotesOn()]);
      return ok({
        ...(quotes.length ? { quotes } : {}),
        ...(cut ? { backCharge: cut } : {}),
        ...(disputed.length ? { disputed } : {}),
        sheet,
        status: bill.status,
        ...(bill.fileName ? { fileName: bill.fileName } : {}),
        importedAt: bill.importedAt,
        importedBy: this.h.nameOf(bill.importedBy, v),
        ...(bill.certifiedAt ? { certifiedAt: bill.certifiedAt, certifiedBy: this.h.nameOf(bill.certifiedBy, v) } : {}),
        ...(bill.pageUrl ? { pageUrl: bill.pageUrl } : {}),
        canCertify,
        ...(bill.sample ? { sample: true } : {}),
        note: SHEET_NOTE,
        money: await this.moneyOf(data, bill, sheet, v),
      });
    });
  }

  /**
   * The items with an outside fixer's price: the newest job per item, its one price as quoted. Outside every pay app
   * (an owner's fixer is paid by the owner or by who pays), so the Money lens tags the unit beside its dollars.
   */
  private async quotesOn(): Promise<NonNullable<RunningBillSheet['quotes']>> {
    const jobs = (await this.store.listMeta<FixerJob>('fixerjob:')).map((m) => m.value).filter((j) => j.issueKey).sort((a, b) => b.at.localeCompare(a.at));
    const out: NonNullable<RunningBillSheet['quotes']> = [];
    for (const j of jobs) {
      const q = jobQuote(j);
      if (!q || out.some((x) => x.issueKey === j.issueKey)) continue;
      const sn = await this.store.getSnag(j.issueKey!);
      if (sn) out.push({ issueKey: sn.issueKey, unitId: sn.unitId, ...q });
    }
    return out;
  }

  /** The sheet's items whose who pays is disputed and not yet decided: one payer read per item on the sheet. */
  private async disputedOn(sheet: CertSheet): Promise<{ issueKey: string; unitId: string }[]> {
    const keys = [...new Set(sheet.lines.map((l) => l.issueKey).filter((k): k is string => !!k))];
    const out = await Promise.all(keys.map(async (k) => {
      const pd = await this.store.getPayer(k);
      if (!pd?.dispute || pd.dispute.decision) return undefined;
      const sn = await this.store.getSnag(k);
      return sn ? { issueKey: k, unitId: sn.unitId } : undefined;
    }));
    return out.filter((x): x is { issueKey: string; unitId: string } => !!x);
  }

  /** The sheet's dollars by unit and reason. Only reads: the amounts are the sheet's own. */
  private async moneyOf(d: WoData, bill: RaBill, sheet: CertSheet, v?: Viewer): Promise<MoneyMap> {
    const range = { ...(bill.from ? { from: bill.from } : {}), ...(bill.to ? { to: bill.to } : {}) };
    // Every date: a schedule of values line is measured to date, so its day may sit before this bill's period.
    const st = this.statementFrom(d, {});
    const items = this.proofFrom(d, range, bill.billNo).items;
    // A lump sum's item may carry no step claim in the period: its unit comes from the item itself.
    const where: Record<string, { unitId: string; room?: string }> = {};
    const known = new Set(st.rows.map((r) => r.issueKey));
    for (const k of new Set(sheet.lines.map((l) => l.issueKey).filter((x): x is string => !!x && !known.has(x)))) {
      const sn = await this.store.getSnag(k);
      if (sn) where[k] = { unitId: sn.unitId, room: sn.room };
    }
    const mm = moneyMap(sheet, { days: st.labour?.days ?? [], rows: st.rows, items, where });
    // The day each missing step photo was last asked for (askForProof): shown on the piece, never an amount.
    // Who asked, and the day the photo is due by the PROOF_ASK rule (src/core/rules.ts): red once it has passed.
    const asks = await this.store.getMeta<ProofAsks>(proofAsksKey(bill));
    const pack = asks ? this.h.rules(await this.store.getSettings()) : undefined;
    const today = pack ? siteDay(this.h.now(), pack.timeZone) : '';
    for (const p of asks ? mm.units.flatMap((u) => u.pieces) : []) {
      const a = p.reason === 'proof_missing' && p.issueKey && p.seq ? asks![`${p.issueKey}#${p.seq}`] : undefined;
      if (!a) continue;
      const due = askDueDay(a.day, (pack?.proofAsk ?? PROOF_ASK).workingDays);
      Object.assign(p, { askedOn: a.day, askDue: due, ...(today > due ? { askLate: true } : {}), ...(a.by ? { askedBy: this.h.nameOf(a.by, v) } : {}) });
    }
    return mm;
  }

  /**
   * What the crew's jobs hold on each work order's open pay application (the lowest number not certified yet): the
   * sheet's own held pieces by punch item, as the money map reads them. Read only; the caller checks the person.
   */
  async crewMoneyFor(wos: WorkOrder[], s: Settings): Promise<CrewMoney> {
    const jobs: CrewMoney['jobs'] = {};
    const num = (b: RaBill) => Number(canonBillNo(b.billNo)?.slice(3) ?? 0);
    for (const wo of wos) {
      const d = await this.dataFor(wo, s);
      const open = d.bills.filter((b) => b.status !== 'certified').sort((a, b) => num(a) - num(b))[0];
      if (!open) continue;
      const sheet = this.liveSheetFrom(d, open);
      Object.assign(jobs, jobsMoney(await this.moneyOf(d, open, sheet), billLabel(open.billNo), sheet.currency));
    }
    return { jobs };
  }

  /** The contractor's queue: what each of their jobs holds on the open pay application. Their own work orders only. */
  async crewMoney(caller: Caller): Promise<Result<CrewMoney>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona !== 'contractor') return fail('FORBIDDEN_ROLE', 'Switch persona to Contractor to see what your jobs hold.');
      if (!v.company) return ok({ jobs: {} });
      return ok(await this.crewMoneyFor(await this.visibleWorkOrders(v), await this.store.getSettings()));
    });
  }

  /**
   * Held money ends in an action: the billing engineer or QA asks the contractor for a missing step photo on a pay
   * application. The piece is read from the sheet here (never from the payload), the ask goes out once per site day
   * (the crew's portal request, else a Jira comment to the crew) and lands on the item's thread. No money moves.
   */
  async askForProof(caller: Caller, p: { woId?: unknown; billNo?: unknown; issueKey?: unknown; seq?: unknown }): Promise<Result<{ askedOn: string; sent: boolean; channel?: 'portal' | 'jira' }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona !== 'developer' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', 'The approver or the site engineer asks the contractor for proof.');
      if (v.role !== 'qa' && v.role !== 'approver' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'The approver or the site engineer asks for proof. Switch to Site engineer or Approver.');
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const bill = await this.findBill(wo.woId, p?.billNo);
      if (!bill) return fail('NOT_FOUND', `No pay application ${String(p?.billNo ?? '')} on ${wo.woId}.`);
      const issueKey = String(p?.issueKey ?? '').trim().toUpperCase();
      const seq = Number(p?.seq);
      const s = await this.store.getSettings();
      const d = await this.dataFor(wo, s);
      const sheet = await this.sheetOf(bill, async () => d);
      const piece = (await this.moneyOf(d, bill, sheet)).units.flatMap((u) => u.pieces).find((x) => x.reason === 'proof_missing' && x.issueKey === issueKey && x.seq === seq);
      if (!piece) return fail('INVALID_STATE', `${billLabel(bill.billNo)} holds nothing on ${issueKey || 'that item'} for a step ${Number.isFinite(seq) ? seq : ''} photo.`);
      const today = siteDay(this.h.now(), this.h.rules(s).timeZone);
      const key = proofAsksKey(bill);
      const asks = (await this.store.getMeta<ProofAsks>(key)) ?? {};
      const at = `${issueKey}#${seq}`;
      if (asks[at]?.day === today) return ok({ askedOn: today, sent: false });
      const sn = await this.store.getSnag(issueKey);
      if (!sn) return fail('NOT_FOUND', `${issueKey} is not a SmartSnagFix punch item.`);
      const place = `${unitWords(await this.store.getUnit(sn.unitId), sn.unitId, s.property)}, ${sn.room}`;
      const text = proofAskText({ company: wo.contractorName, issueKey, place, seq, amount: piece.amount, label: billLabel(bill.billNo), currency: sheet.currency });
      // The crew's own channel: their portal request (JSM emails it), else a Jira comment that mentions the crew.
      const crew = Object.entries({ ...(s.companyMap ?? {}), ...(s.portalCompanyMap ?? {}) }).filter(([, co]) => co === wo.contractorName).map(([id]) => id);
      const channel = sn.portalRequestKey ? 'portal' : 'jira';
      if (sn.portalRequestKey) await this.h.deps.jira.commentOnRequest(sn.portalRequestKey, text);
      else await this.h.deps.jira.commentOnIssue(issueKey, text, crew);
      await this.store.putMeta(key, { ...asks, [at]: { day: today, by: v.actorId } });
      await this.store.addAudit(await this.h.audit(issueKey, v.actorId, 'proof_asked', { seq, woId: wo.woId, company: wo.contractorName, amount: piece.amount, channel }));
      return ok({ askedOn: today, sent: true, channel });
    });
  }

  /**
   * The billing engineer certifies the sheet: SmartSnagFix's recommendation per line, or an override with a reason.
   * The sheet is then frozen (who, when) and written to Confluence. The machine recommends; a person signs.
   */
  async certifyRunningBill(caller: Caller, p: { woId: string; billNo: string; overrides?: unknown; importedAt?: string }): Promise<Result<{ sheet: CertSheet; pageUrl?: string; pageError?: string }>> {
    return this.h.safe(async () => {
      const v = await this.billingEngineer(caller, 'certify');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const bill = await this.findBill(wo.woId, p?.billNo);
      if (!bill) return fail('NOT_FOUND', `No pay application ${String(p?.billNo ?? '')} on ${wo.woId}.`);
      const held = await this.h.legal.held({ kind: 'wo', woId: wo.woId });
      if (held) return fail('GATE_BLOCKED', `Can't certify ${wo.woId} yet: ${held}`);
      if (bill.status === 'certified') return fail('INVALID_STATE', `${billLabel(bill.billNo)} was certified on ${this.dayOf(await this.store.getSettings())(bill.certifiedAt ?? this.h.now())} and can't change.`);
      // The engineer certifies the import they read: one imported again since then is refused.
      if (p?.importedAt !== undefined && String(p.importedAt) !== bill.importedAt) return fail('CONFLICT', CHANGED);
      // The running account goes in order: each bill builds on every lower-numbered one, certified first.
      const num = (b: RaBill) => Number(canonBillNo(b.billNo)?.slice(3) ?? 0);
      const [bills, s] = await Promise.all([this.store.listRunningBills(wo.woId), this.store.getSettings()]);
      const waiting = bills.filter((b) => b.status !== 'certified' && num(b) < num(bill)).sort((a, b) => num(a) - num(b))[0];
      if (waiting) return fail('INVALID_STATE', `Certify ${billLabel(waiting.billNo)} first.`);
      // The proof again from every chain on this work order: a part a failed earlier write left stale is never certified.
      const [{ data }] = await this.rebuild([wo], s);
      const live = this.liveSheetFrom(data, bill);
      const applied = applyOverrides(live.lines, p?.overrides, this.h.nameOf(v.actorId));
      if (!applied.ok) return fail('VALIDATION', applied.message);
      const sheet = this.withCumulative(data, buildSheet({ woId: live.woId, contractor: live.contractor, billNo: live.billNo, ...(live.from ? { from: live.from } : {}), ...(live.to ? { to: live.to } : {}), currency: live.currency }, applied.lines));
      const now = this.h.now();
      const certified: RaBill = { ...bill, status: 'certified', certifiedBy: v.actorId, certifiedAt: now, sheet };
      // Read again just before the write: imported again or certified meanwhile, this sheet is not what is stored.
      if (billMark(await this.store.getRunningBill(bill.key)) !== billMark(bill)) return fail('CONFLICT', CHANGED);
      await this.store.putRunningBill(certified);
      const entry = await this.h.audit(`bill:${wo.woId}`, v.actorId, 'running_bill_certified', { billNo: bill.billNo, certified: sheet.totals.certified, hold: sheet.totals.hold, overrides: sheet.overrides });
      const [, page] = await Promise.all([this.store.addAudit(entry), this.writePage(certified, v)]);
      await this.refreshSnapshot(wo, s);
      await this.h.woChanged?.(wo.woId);
      return ok({ sheet, ...page });
    });
  }

  /** The Confluence page for a certified sheet, in the procedures space (the handover record's pattern). */
  private async writePage(bill: RaBill, v: Viewer): Promise<{ pageUrl?: string; pageError?: string }> {
    const s = await this.store.getSettings();
    if (!s.spaceKey) return { pageError: 'Set a Confluence space key on the setup page to write the certification page.' };
    if (!bill.sheet) return { pageError: 'Certify the pay app first.' };
    try {
      const title = certPageTitle(bill.sheet);
      const link = await this.h.deps.towerUrl?.('tab=bills').catch(() => undefined);
      const body = certPage(bill.sheet, this.h.nameOf(bill.certifiedBy, v).replace(/^You \((\w+)\)$/, 'the $1'), this.dayOf(s)(bill.certifiedAt ?? this.h.now()), undefined, link);
      // A page written before 14 Dec 2026 has the " · " title: update it in place under the new title.
      // Both titles at once: a first certification finds neither.
      const older = this.h.deps.confluence.findPageByTitle(s.spaceKey, certPageTitle(bill.sheet, ' · ')).then((page) => ({ page }), (e: unknown) => ({ e }));
      const current = await this.h.deps.confluence.findPageByTitle(s.spaceKey, title);
      const o = current ? undefined : await older;
      if (o && 'e' in o) throw o.e;
      const existing = current ?? o?.page;
      let page = existing;
      if (existing) {
        await this.h.deps.confluence.updatePage(existing.pageId, title, body);
      } else {
        const made = await this.h.deps.confluence.createPage(s.spaceKey, title, body, 'holdpoint-certification');
        if ('conflict' in made) return { pageError: 'A page with this title already exists.' };
        page = made;
      }
      const url = page!.url;
      // Full width, so the line table never wraps a word letter by letter. Best effort.
      for (const key of ['content-appearance-published', 'content-appearance-draft']) await this.h.deps.confluence.setPageProperty(page!.pageId, key, 'full-width').catch(() => undefined);
      await this.store.putRunningBill({ ...bill, pageUrl: url, pageTitle: title });
      return { pageUrl: url };
    } catch (e) {
      return { pageError: `Confluence page not written: ${e instanceof Error ? e.message : 'try again'}` };
    }
  }

  /** Writes the Confluence page again for a certified bill (when Confluence was down at certification). */
  async writeCertificationPage(caller: Caller, p: { woId: string; billNo: string }): Promise<Result<{ pageUrl?: string; pageError?: string }>> {
    return this.h.safe(async () => {
      const v = await this.billingEngineer(caller, 'certify');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const bill = await this.findBill(wo.woId, p?.billNo);
      if (!bill || bill.status !== 'certified') return fail('INVALID_STATE', 'Certify the pay app first.');
      return ok(await this.writePage(bill, v));
    });
  }

  /** Rovo, read only: one line summarising a running bill's sheet. Decides nothing. */
  async certificationSummary(caller: Caller, p: { woId: string; billNo: string }): Promise<Result<{ summary: string; sheet: CertSheet; status: RaBill['status']; note: string }>> {
    const r = await this.runningBillSheet(caller, p);
    if (!r.ok) return r;
    return ok({ summary: sheetSummary(r.data.sheet, r.data.status === 'certified' ? `certified by ${r.data.certifiedBy} on ${this.dayOf(await this.store.getSettings())(r.data.certifiedAt ?? this.h.now())}` : 'not certified yet'), sheet: r.data.sheet, status: r.data.status, note: r.data.note });
  }

  // ---------- BOQ + labour ----------
  /** The customer's BOQ on a work order, with the quantities its procedures' steps carry (for the editor). */
  async boqItems(caller: Caller, p: { woId: string }): Promise<Result<BoqView>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'The schedule of values');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const s = await this.store.getSettings();
      const procedures = (await this.store.listProcedureCache())
        .filter((pr) => pr.discipline === wo.discipline)
        .map((pr) => ({ procedureId: pr.procedureId, quantities: pr.steps.filter((st) => st.quantity).map((st) => st.quantity!).filter((q, i, a) => a.findIndex((x) => x.unit === q.unit) === i) }));
      return ok({ woId: wo.woId, contractor: wo.contractorName, currency: s.currency ?? 'USD', items: wo.boq ?? [], tolerance: wo.boqTolerance ?? DEFAULT_TOLERANCE, canEdit: await this.canEditBoq(caller, v), procedures });
    });
  }

  private async canEditBoq(caller: Caller, v: Viewer): Promise<boolean> {
    return v.persona === 'developer' && v.role !== 'contractor' && (v.role === 'approver' || (await this.h.deps.jira.isAdmin(caller.accountId)));
  }

  /** The customer's BOQ: items, rates, the procedure that proves each, your norm and the labour tolerance. Approver or Jira admin. */
  async saveBoqItems(caller: Caller, p: { woId: string; items: unknown; tolerance?: unknown }): Promise<Result<{ woId: string; items: BoqItem[]; tolerance: number }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona === 'tenant' || v.persona === 'contractor' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', 'An approver or a Jira admin sets the schedule of values.');
      if (v.role !== 'approver' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'An approver or a Jira admin sets the schedule of values. Switch to Approver.');
      const id = String(p?.woId ?? '').trim().toUpperCase();
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId.toUpperCase() === id);
      if (!wo) return fail('NOT_FOUND', 'Unknown work order.');
      const checked = checkBoqItems(p?.items, p?.tolerance);
      if (!checked.ok) return fail('VALIDATION', checked.message);
      // A code on a certified sheet is part of the running account: renaming or removing it would lose what it paid.
      const kept = new Set(checked.items.map((i) => i.code));
      for (const b of await this.store.listRunningBills(wo.woId)) {
        if (b.status !== 'certified' || !b.sheet) continue;
        const gone = b.sheet.lines.find((l) => l.part && l.boqCode && !kept.has(l.boqCode));
        if (gone) return fail('VALIDATION', `${gone.boqCode} is on certified ${billLabel(b.billNo)}; add a new line instead.`);
      }
      const { boq: _b, boqTolerance: _t, ...rest } = wo;
      const tolerance = checked.tolerance ?? wo.boqTolerance;
      const next: WorkOrder = { ...rest, ...(checked.items.length ? { boq: checked.items } : {}), ...(tolerance !== undefined ? { boqTolerance: tolerance } : {}) };
      await this.store.putWorkOrders([next]);
      await this.refreshSnapshot(next, await this.store.getSettings());
      await this.store.addAudit(await this.h.audit(`boq:${wo.woId}`, v.actorId, 'boq_saved', { items: checked.items.length, ...(tolerance !== undefined ? { tolerance } : {}) }));
      return ok({ woId: wo.woId, items: checked.items, tolerance: tolerance ?? DEFAULT_TOLERANCE });
    });
  }

  /**
   * One card per BOQ item: done X of Y, labour billed, seen and justified, certifiable and hold, against the latest
   * running bill with a BOQ part (live until certified, then frozen). Read only. Who sees it is the bill check's rule.
   */
  async boqStatus(caller: Caller, p: { woId: string; from?: string; to?: string }): Promise<Result<BoqStatus>> {
    return this.h.safe(async () => {
      const v = await this.billViewer(caller, 'The schedule of values');
      if ('ok' in v) return v;
      const wo = await this.seeWorkOrder(v, p?.woId);
      if ('ok' in wo) return wo;
      const range = billRange(p?.from, p?.to);
      if (!range) return fail('VALIDATION', 'Dates must look like 2026-12-31.');
      const s = await this.store.getSettings();
      if (!ranged(range) && wo.boq?.length) {
        const snap = await this.snapshotFor(wo, s);
        if (snap.boq) return ok(snap.boq);
      }
      return ok(this.boqStatusFrom(await this.dataFor(wo, s), range));
    });
  }

  private boqStatusFrom(d: WoData, range: { from?: string; to?: string }): BoqStatus {
    const { wo, s } = d;
    const bills = d.bills.filter((b) => b.lines.some((l) => l.part)).sort((a, b) => Number(a.billNo.slice(3)) - Number(b.billNo.slice(3)));
    const bill = bills[bills.length - 1];
    const period = ranged(range) ? range : { ...(bill?.from ? { from: bill.from } : {}), ...(bill?.to ? { to: bill.to } : {}) };
    // The bill's BOQ proof is to date (liveSheetFrom), so the cards measure the same way.
    const proof = this.boqProofFrom(d, ranged(range) ? range : bill?.to ? { to: bill.to } : {}, bill?.billNo);
    const lines = !bill ? [] : bill.status === 'certified' && bill.sheet ? bill.sheet.lines : this.liveSheetFrom(d, bill).lines;
    const currency = bill?.currency ?? s.currency ?? 'USD';
    return { woId: wo.woId, contractor: wo.contractorName, currency, tolerance: proof.tolerance, ...(bill ? { billNo: bill.billNo, billStatus: bill.status } : {}), ...period, cards: boqCards(proof, lines, currency), note: BOQ_NOTE };
  }

  /** What SmartSnagFix proved for a work order's BOQ in a period: quantity done and signed, and labour seen, per item. */
  private boqProofFrom(d: WoData, range: { from?: string; to?: string }, billNo?: string): BoqProof {
    const { wo, s } = d;
    const items = wo.boq ?? [];
    // A punch item an earlier bill of this work order charges as a lump sum (a line naming the item, no step) is paid
    // there in full: its work is not counted again toward a BOQ item here.
    const num = (n?: string) => Number(canonBillNo(n)?.slice(3) ?? 0);
    const lumpSums = new Set(d.bills.filter((b) => b.billNo !== billNo && (!billNo || num(b.billNo) < num(billNo))).flatMap((b) => b.lines.filter((l) => l.issueKey && l.seq === undefined && !l.part).map((l) => l.issueKey!)));
    const records: QtyRecord[] = items.length ? d.parts.filter((p) => p.billable && !lumpSums.has(p.issueKey)).flatMap((p) => p.qty) : [];
    const on = musterOn(s);
    const certifiedBefore: Record<string, number> = {};
    // The areas earlier certified bills paid for (up to what was certified on each line): never counted again.
    const counted: Counted = {};
    for (const b of d.bills) {
      if (b.billNo === billNo || b.status !== 'certified' || !b.sheet) continue;
      for (const l of b.sheet.lines) {
        if (l.part !== 'boq' || !l.boqCode) continue;
        certifiedBefore[l.boqCode] = (certifiedBefore[l.boqCode] ?? 0) + l.certified;
        let left = l.certified;
        for (const c of l.counted ?? []) {
          const q = Number(Math.min(c.qty, left).toFixed(2));
          if (q <= 0) break;
          left -= q;
          // An area key from before tags were normalised ("bath-floor") is the same area ("bath floor").
          const parts = c.key.split('|');
          const k = parts.length === 4 && parts[1] !== 'item' ? [...parts.slice(0, 3), normArea(parts[3])].join('|') : c.key;
          const was = counted[k];
          counted[k] = { qty: Number(((was?.qty ?? 0) + q).toFixed(2)), on: !was ? billLabel(b.billNo) : was.on.split(', ').includes(billLabel(b.billNo)) ? was.on : `${was.on}, ${billLabel(b.billNo)}` };
        }
      }
    }
    const ledger = quantityLedger(items, records, range, counted);
    // Person-days earlier certified bills paid on a day (labour or BOQ labour lines) are not seen again.
    const labour = seenAfterPrior(labourSeenDays(items, records, on ? d.musters : [], range, on), this.priorOf(d, billNo).labour);
    return {
      items,
      done: ledger.done,
      shares: ledger.shares,
      dupes: ledger.dupes,
      seen: labour.seen,
      seenDays: labour.seenDays,
      already: labour.already,
      tolerance: wo.boqTolerance ?? DEFAULT_TOLERANCE,
      ...(wo.labourRate !== undefined ? { labourRate: wo.labourRate } : {}),
      certifiedBefore,
    };
  }

  /** The demo's fictional RA-1 for AquaSeal WO-113, imported (not certified), so the sheet shows a hold with reasons. */
  async seedRunningBill(csv: string, woId: string, from: string, to: string, by: string, importedAt = this.h.now()): Promise<void> {
    const rows = parseCsv(csv);
    const { lines } = linesFromCsv(rows, guessMapping(rows[0]));
    const s = await this.store.getSettings();
    await this.store.putRunningBill({ key: raKey(woId, 'RA-1'), woId, billNo: 'RA-1', from, to, fileName: 'AquaSeal pay app 1.csv', currency: s.currency ?? 'USD', lines, importedBy: by, importedAt, status: 'imported', sample: true });
  }

  /**
   * The demo's one late ask (fictional): the billing engineer asked for the first missing step photo on this pay app at
   * `at`, and its due day (the PROOF_ASK rule) has passed, so the held piece shows red. No money moves; the item's
   * thread keeps the ask like a live one.
   */
  async seedLateAsk(p: { woId: string; company: string; billNo: string; issueKey: string; seq: number; by: string; at: string; day: string }): Promise<void> {
    // The seed knows the piece (no sheet is read: the demo load stays inside its KVS read budget, tests/kvsBudget.test.ts).
    await this.store.putMeta(`proofAsks:${raKey(p.woId, p.billNo)}`, { [`${p.issueKey}#${p.seq}`]: { day: p.day, by: p.by } });
    await this.store.addAudit({ key: `${p.issueKey}#${p.at}#seedask`, issueKey: p.issueKey, at: p.at, actor: p.by, action: 'proof_asked', detail: { seq: p.seq, woId: p.woId, company: p.company } });
  }

  /**
   * A demo pay application certified on an earlier day (fictional sample): imported, checked against the proof and
   * frozen with who and when, as certifyRunningBill does. It was certified before any of its items came back, so the
   * sheet is built without the comebacks (a comeback raised later never changes a frozen sheet). Every earlier
   * retainage release is cleared, so the demo always opens with one floor to release.
   */
  async seedCertifiedBill(csv: string, woId: string, from: string, to: string, by: string, certifiedAt: string, fileName: string): Promise<void> {
    const rows = parseCsv(csv);
    const { lines } = linesFromCsv(rows, guessMapping(rows[0]));
    const s = await this.store.getSettings();
    const wo = (await this.store.listWorkOrders()).find((w) => w.woId === woId);
    const old = await this.store.listMeta(RELEASES);
    await Promise.all(old.map((r) => this.store.deleteMeta(r.key)));
    if (!wo) return;
    const bill: RaBill = { key: raKey(woId, 'RA-1'), woId, billNo: 'RA-1', from, to, fileName, currency: s.currency ?? 'USD', lines, importedBy: by, importedAt: certifiedAt, status: 'imported', sample: true };
    const d = await this.loadData(wo, s);
    const sheet = this.liveSheetFrom({ ...d, bills: [], comebacks: {} }, bill);
    await this.store.putRunningBill({ ...bill, status: 'certified', certifiedBy: by, certifiedAt, sheet });
  }

  /** The demo's fictional RA-2 for WO-113: a BOQ part and a labour part for WP-02 (imported, not certified). */
  async seedBoqBill(csv: string, woId: string, from: string, to: string, by: string): Promise<void> {
    const rows = parseCsv(csv);
    const { lines } = linesFromCsv(rows, guessMapping(rows[0]));
    const s = await this.store.getSettings();
    await this.store.putRunningBill({ key: raKey(woId, 'RA-2'), woId, billNo: 'RA-2', from, to, fileName: 'AquaSeal pay app 2 SOV and labor.csv', currency: s.currency ?? 'USD', lines, importedBy: by, importedAt: this.h.now(), status: 'imported', sample: true });
  }

  /**
   * The demo's musters: for each work order and seeded day, the crew the site engineer counted. Honest except where a
   * seeded claim says fewer were seen (HL-10 step 6: claimed 5, seen 3). Fictional demo data. only: just these days
   * of one work order (the video story puts back one item's days).
   */
  async seedMusters(keys: string[], seen: Map<string, { seq: number; crew: number; seen: number }>, by: string, only?: { woId: string; days: Set<string> }): Promise<number> {
    const s = await this.store.getSettings();
    const dayOf = this.dayOf(s);
    const tally = new Map<string, { woId: string; day: string; crew: number; first: string; short: number }>();
    // Every item and its records read side by side, then counted in order.
    const items = await Promise.all(keys.map(async (k) => {
      const sn = await this.store.getSnag(k);
      return { k, sn, records: sn && !(only && sn.woId !== only.woId) ? await this.store.listRecords(k) : [] };
    }));
    for (const { k, sn, records } of items) {
      if (!sn || (only && sn.woId !== only.woId)) continue;
      const variance = seen.get(k);
      for (const r of records) {
        if (r.crew === undefined || r.superseded) continue;
        const day = dayOf(r.recordedAt);
        if (only && !only.days.has(day)) continue;
        const id = musterKey(sn.woId, day);
        const t = tally.get(id) ?? { woId: sn.woId, day, crew: 0, first: r.recordedAt, short: 0 };
        t.crew += variance && variance.seq === r.seq ? variance.seen : r.crew;
        if (variance && variance.seq === r.seq) t.short += variance.crew - variance.seen;
        if (r.recordedAt < t.first) t.first = r.recordedAt;
        tally.set(id, t);
      }
    }
    await Promise.all([...tally].map(([key, t]) => {
      // Counted at the gate an hour before the day's first step.
      const at = new Date(Date.parse(t.first) - 3600_000).toISOString();
      // The story's day: the crew sent evidence of the two not counted at the gate, and it waits on QA's review.
      const evidence = t.short ? [seedEvidence(t.woId, t.day, t.short, t.first)] : undefined;
      return this.store.putMuster({ key, woId: t.woId, day: t.day, headcount: t.crew, recordedBy: by, recordedAt: at, ...(evidence ? { evidence } : {}) });
    }));
    // Only those days (the video story): a day no seeded item worked any more has no seeded muster either.
    for (const day of only?.days ?? []) if (!tally.has(musterKey(only!.woId, day))) await this.store.deleteMuster(musterKey(only!.woId, day));
    return tally.size;
  }
}

/**
 * The demo's crew evidence (fictional, AI sample photos): two photos of the crew at work that day (the second has no
 * capture date, so it is marked), five names and a note. Sent the evening of the day, waiting on QA.
 */
function seedEvidence(woId: string, day: string, notSeen: number, firstStep: string): LaborEvidence {
  const at = new Date(Date.parse(firstStep) + 6 * 3600_000).toISOString();
  const photo = (name: string, capturedAt?: string): EvidencePhoto => ({ key: `seed/labor/${name}`, sha: `seed-${name}`, ...(capturedAt ? { capturedAt } : { mark: 'no_date' as const }) });
  return {
    id: `seed${woId.replace(/\W/g, '').toLowerCase()}${day.replace(/-/g, '')}`,
    notSeen,
    photos: [photo('muster-e', new Date(Date.parse(firstStep) + 2 * 3600_000).toISOString()), photo('muster2-e')],
    names: ['Luis Ortega', 'Sam Patel', 'Ana Ruiz', 'Ben Cole', 'Joe Kim'],
    note: 'Ben and Joe came at 11 to carry tile, after the gate count.',
    by: SEED_ACTORS.contractor,
    at,
    channel: 'portal',
    status: 'waiting',
  };
}
