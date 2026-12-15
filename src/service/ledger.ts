// Back-charge ledger desk (who pays, step 8; src/core/ledger.ts holds the rules). One stored row per punch item whose
// confirmed cause charges a contractor's work order (meta ledger:<issueKey>), kept in step with the who-pays draft on every
// chain write. People act on it: QA or the approver records the notice to cure, drafts a charge once the cure deadline
// passed with no cure, and the billing engineer (an approver or a Jira admin) issues it. Never Rovo: issuing is a person's.
import { fail, ok, type AuditEntry, type PayerDraft, type Result, type Snag } from '../core/types';
import { billRows, type BillRow } from '../core/bill';
import { CHARGEABLE, chargeLine, draftRefusal, ledgerRow, repairAmount, shortDay, type LedgerEntry, type LedgerRow } from '../core/ledger';
import { CURE_NOTICE, type RulesPack } from '../core/rules';
import { siteDay } from '../core/muster';
import type { GateInput } from '../core/gate';
import type { AtomicOp, Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

type Chain = GateInput & { payer?: PayerDraft };
export type LedgerHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  commit: (ops: AtomicOp[]) => Promise<void>;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  rules: (s: Settings) => RulesPack;
};

export const LEDGER = 'ledger:';
/** Audit actions that tell a contractor about an item: routed to its work order at raise or triage, assigned, or a notice to cure. */
const ASSIGNED = new Set(['raised', 'triage_accepted', 'contractor_assigned']);

/** The earliest record that the work order's contractor was told about this item. */
export function noticeFrom(audit: AuditEntry[], woId: string): Pick<LedgerEntry, 'noticeAt' | 'noticeHow'> {
  const hits = audit
    .filter((a) => (a.detail as { woId?: string } | undefined)?.woId === woId && (ASSIGNED.has(a.action) || a.action === 'cure_noticed'))
    .sort((a, b) => a.at.localeCompare(b.at));
  const first = hits[0];
  return first ? { noticeAt: first.at, noticeHow: first.action === 'cure_noticed' ? 'notice' : 'assigned' } : {};
}

const sameEntry = (a: LedgerEntry | undefined, b: LedgerEntry) => JSON.stringify(a ?? null) === JSON.stringify(b);

export class LedgerDesk {
  constructor(private h: LedgerHost) {}
  private get store() {
    return this.h.store;
  }

  private async clock(s?: Settings) {
    const settings = s ?? (await this.store.getSettings());
    const pack = this.h.rules(settings);
    return { today: siteDay(this.h.now(), pack.timeZone), tz: pack.timeZone, cureDays: (pack.cure ?? CURE_NOTICE).workingDays, currency: settings.currency ?? 'USD' };
  }

  /** The row as it stands today, for a stored entry and the item now. */
  async rowOf(e: LedgerEntry, snag: Pick<Snag, 'state' | 'woId'>, s?: Settings): Promise<LedgerRow> {
    const c = await this.clock(s);
    return ledgerRow(e, snag, c.today, c.cureDays, c.tz);
  }

  /** Repair price by the bill check's rule (src/core/bill.ts priceRow) at the fixing work order's rates. */
  private async priced(c: Chain): Promise<{ amount?: number; note?: string }> {
    const rows: BillRow[] = billRows(c, () => 'engineer');
    const wo = (await this.store.listWorkOrders()).find((w) => w.woId === c.snag.woId);
    return repairAmount(rows, wo);
  }

  /**
   * After a chain write: the row follows the who-pays draft. A draft that charges no work order removes a row with no
   * charge; a drafted or issued charge is a money record and stays as it was. Never throws.
   */
  async sync(issueKey: string, chain?: Chain): Promise<void> {
    try {
      const c = chain ?? (await this.h.loadChain(issueKey));
      if (!c) return;
      const key = LEDGER + c.snag.issueKey;
      const prev = await this.store.getMeta<LedgerEntry>(key);
      if (prev?.charge) return;
      const payer = c.payer;
      if (!payer?.payerWoId || !CHARGEABLE.includes(payer.payerKind)) {
        if (prev) await this.store.deleteMeta(key);
        return;
      }
      const s = await this.store.getSettings();
      const wos = await this.store.listWorkOrders();
      const notice = prev && prev.woId === payer.payerWoId && prev.noticeAt ? { noticeAt: prev.noticeAt, noticeHow: prev.noticeHow } : noticeFrom(await this.store.listAudit(c.snag.issueKey), payer.payerWoId);
      const price = await this.priced(c);
      const next: LedgerEntry = {
        issueKey: c.snag.issueKey,
        unitId: c.snag.unitId,
        room: c.snag.room,
        woId: payer.payerWoId,
        contractor: wos.find((w) => w.woId === payer.payerWoId)?.contractorName ?? payer.payerWoId,
        basis: payer.basis,
        payerKind: payer.payerKind,
        ...(notice.noticeAt ? { noticeAt: notice.noticeAt, noticeHow: notice.noticeHow } : {}),
        ...(price.amount !== undefined ? { amount: price.amount } : {}),
        ...(price.note ? { amountNote: price.note } : {}),
        currency: s.currency ?? 'USD',
      };
      if (!sameEntry(prev, next)) await this.store.putMeta(key, next);
    } catch {
      /* the ledger row is derived: the next chain write or a person's action rebuilds it */
    }
  }

  /** The panel's row for one item (site team and the contractors of the item), or undefined. */
  async itemRow(snag: Snag, v: Viewer | undefined): Promise<LedgerRow | undefined> {
    if (!v || v.persona === 'tenant') return undefined;
    const e = await this.store.getMeta<LedgerEntry>(LEDGER + snag.issueKey);
    return e ? this.rowOf(e, snag) : undefined;
  }

  /** Every row of these work orders, with each contractor's Rovo line. snags: the items now, by key. */
  async rowsFor(woIds: Set<string>, snags: Map<string, Snag>, s: Settings): Promise<{ rows: LedgerRow[]; lines: Record<string, string> }> {
    const entries = (await this.store.listMeta<LedgerEntry>(LEDGER)).map((m) => m.value).filter((e) => woIds.has(e.woId) && snags.has(e.issueKey));
    const rows = await Promise.all(entries.map((e) => this.rowOf(e, snags.get(e.issueKey)!, s)));
    const lines: Record<string, string> = {};
    const currency = s.currency ?? 'USD';
    for (const name of new Set(rows.map((r) => r.contractor))) lines[name] = chargeLine(name, rows.filter((r) => r.contractor === name), currency);
    return { rows, lines };
  }

  private async staff(caller: Caller, what: string): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    if (v.persona !== 'developer' || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', `QA or the approving engineer ${what}. Switch to QA.`);
    return v;
  }

  private async entryFor(issueKey: unknown): Promise<{ c: Chain; e: LedgerEntry } | Result<never>> {
    const key = String(issueKey ?? '').trim().toUpperCase();
    const c = await this.h.loadChain(key);
    if (!c) return fail('NOT_FOUND', 'Unknown punch item');
    await this.sync(key, c);
    const e = await this.store.getMeta<LedgerEntry>(LEDGER + key);
    if (!e) return fail('INVALID_STATE', `${key} charges no contractor: who pays is not drafted, or it puts the cost elsewhere.`);
    return { c, e };
  }

  /** Records the day the builder sent the charged contractor its written notice to cure. Once. */
  async recordNotice(caller: Caller, p: { issueKey: string }): Promise<Result<{ row: LedgerRow }>> {
    return this.h.safe(async () => {
      const v = await this.staff(caller, 'record a notice to cure');
      if ('ok' in v) return v;
      const x = await this.entryFor(p?.issueKey);
      if ('ok' in x) return x;
      const { c, e } = x;
      if (e.charge) return fail('INVALID_STATE', 'A charge is already drafted.');
      const row = await this.rowOf(e, c.snag);
      if (row.status === 'cured') return fail('INVALID_STATE', `${e.contractor} cured ${e.issueKey}: no notice is needed.`);
      if (e.noticeAt) return fail('INVALID_STATE', `A notice to ${e.contractor} is already on record (${shortDay(row.noticeDay!)}).`);
      const now = this.h.now();
      const next: LedgerEntry = { ...e, noticeAt: now, noticeHow: 'notice' };
      await this.store.putMeta(LEDGER + e.issueKey, next);
      await this.store.addAudit(await this.h.audit(e.issueKey, v.actorId, 'cure_noticed', { woId: e.woId }));
      return ok({ row: await this.rowOf(next, c.snag) });
    });
  }

  /** Drafts the charge: only with a notice on record and the cure deadline passed with no cure (server-checked). */
  async draftCharge(caller: Caller, p: { issueKey: string }): Promise<Result<{ row: LedgerRow }>> {
    return this.h.safe(async () => {
      const v = await this.staff(caller, 'draft a back-charge');
      if ('ok' in v) return v;
      const x = await this.entryFor(p?.issueKey);
      if ('ok' in x) return x;
      const { c, e } = x;
      if (c.payer?.status !== 'confirmed') return fail('INVALID_STATE', 'The approving engineer confirms who pays before a charge is drafted.');
      const row = await this.rowOf(e, c.snag);
      const why = draftRefusal(row);
      if (why) return fail('INVALID_STATE', why);
      const now = this.h.now();
      const next: LedgerEntry = { ...e, charge: { amount: e.amount!, draftedBy: v.actorId, draftedAt: now } };
      await this.store.putMeta(LEDGER + e.issueKey, next);
      await this.store.addAudit(await this.h.audit(e.issueKey, v.actorId, 'charge_drafted', { woId: e.woId, amount: e.amount }));
      return ok({ row: await this.rowOf(next, c.snag) });
    });
  }

  /** The billing engineer issues a drafted charge. A person only: no Rovo action calls this. */
  async issueCharge(caller: Caller, p: { issueKey: string }): Promise<Result<{ row: LedgerRow }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona !== 'developer' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', "A contractor can't issue a charge. The billing engineer does.");
      if (v.role !== 'approver' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'The billing engineer (an approver or a Jira admin) issues a charge. Switch to Approver.');
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const c = await this.h.loadChain(key);
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const e = await this.store.getMeta<LedgerEntry>(LEDGER + key);
      if (!e?.charge) return fail('INVALID_STATE', 'No charge is drafted for this item.');
      if (e.charge.issuedAt) return fail('INVALID_STATE', 'This charge is already issued.');
      // The rule again, on today's clock: a notice on record and its cure deadline passed before the charge was drafted.
      const { status, cureBy } = await this.rowOf({ ...e, charge: undefined }, { ...c.snag, woId: '' });
      if (status !== 'cure_open' || !cureBy || siteDay(e.charge.draftedAt, (await this.clock()).tz) <= cureBy) return fail('INVALID_STATE', 'No notice on record, or the cure deadline had not passed when this was drafted.');
      const now = this.h.now();
      const next: LedgerEntry = { ...e, charge: { ...e.charge, issuedBy: v.actorId, issuedAt: now } };
      await this.store.putMeta(LEDGER + key, next);
      await this.store.addAudit(await this.h.audit(key, v.actorId, 'charge_issued', { woId: e.woId, amount: e.charge.amount }));
      return ok({ row: await this.rowOf(next, c.snag) });
    });
  }
}
