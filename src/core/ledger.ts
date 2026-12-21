// Back-charge ledger (who pays, step 8): one row per punch item whose confirmed cause puts the cost on a contractor's
// work order. Rules only, no model: the amount is the repair's step claims at the fixing work order's rates (the bill
// check's own price, src/core/bill.ts), and the cure deadline is the rule pack's working days after the notice on record
// (src/core/rules.ts CURE_NOTICE). Hard rule: no charge is drafted without a notice on record and a cure deadline that
// passed without a cure; only the billing engineer issues one (checked in the service). Pure, no Forge imports.
import type { CauseClass, PayerDraft, SnagState, WorkOrder } from './types';
import { money, priceRow, type BillRow } from './bill';
import { siteDay } from './muster';

export type LedgerCharge = { amount: number; draftedBy: string; draftedAt: string; issuedBy?: string; issuedAt?: string };
export type LedgerEntry = {
  issueKey: string;
  unitId: string;
  room: string;
  /** The work order charged (the who-pays draft's payerWoId) and its company. */
  woId: string;
  contractor: string;
  basis: CauseClass;
  payerKind: PayerDraft['payerKind'];
  /** When the charged contractor was told about this item: assigned the repair, or sent a notice to cure. */
  noticeAt?: string;
  noticeHow?: 'assigned' | 'notice';
  /** The repair's step claims at the fixing work order's rates; absent with no priced claim (amountNote says why). */
  amount?: number;
  amountNote?: string;
  currency: string;
  charge?: LedgerCharge;
};
export type LedgerStatus = 'not_noticed' | 'noticed' | 'cure_open' | 'cured' | 'charge_drafted' | 'charge_issued';
export type LedgerRow = LedgerEntry & { status: LedgerStatus; noticeDay?: string; cureBy?: string; line: string };

/** Charges only land on a work order: the contractor's own cost (workmanship) or a back-charge (another trade). */
export const CHARGEABLE: PayerDraft['payerKind'][] = ['fixer_own_cost', 'back_charge'];
const CURED_STATES: SnagState[] = ['chain_complete', 'signed', 'closed'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day n working days (Monday to Friday) after day. shortcut: public holidays count as working days; add a holiday list to the rule pack when a customer needs it. */
export function addWorkingDays(day: string, n: number): string {
  if (!DAY.test(day)) throw new Error('day must be YYYY-MM-DD');
  const d = new Date(`${day}T12:00:00Z`);
  let left = Math.max(0, Math.floor(n));
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

/** "Dec 9" for a site day. */
export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * The repair's price by the bill check's rule: certified step claims at the fixing work order's rates. As on the bill
 * check, a claim with no rate is left out of the total and named in the note; nothing priced at all gives no amount.
 */
export function repairAmount(rows: BillRow[], wo: Pick<WorkOrder, 'labourRate' | 'materialRates'> | undefined): { amount?: number; note?: string } {
  if (!wo) return { note: 'No work order for the repair.' };
  let sum = 0;
  let priced = 0;
  const missing = new Set<string>();
  for (const r of rows) {
    const p = priceRow(r, wo, true);
    if (p.noRate) p.noRate.replace(/^no rate for /, '').split(', ').forEach((m) => missing.add(m));
    else if (p.certifiedAmount !== undefined) {
      sum += p.certifiedAmount;
      priced++;
    }
  }
  const note = missing.size ? `No rate for ${[...missing].join(', ')}: left out.` : undefined;
  if (!priced || !(sum > 0)) return { note: note ?? 'Nothing priced yet: no crew or material claimed on the repair.' };
  return { amount: Number(sum.toFixed(2)), ...(note ? { note } : {}) };
}

/** Where the row stands today (a site day). item: the punch item now (its work order and state). */
export function ledgerStatus(e: LedgerEntry, item: { state: SnagState; woId: string }, today: string, cureDays: number, timeZone: string): { status: LedgerStatus; noticeDay?: string; cureBy?: string } {
  const noticeDay = e.noticeAt ? siteDay(e.noticeAt, timeZone) : undefined;
  const cureBy = noticeDay ? addWorkingDays(noticeDay, cureDays) : undefined;
  const at = { ...(noticeDay ? { noticeDay } : {}), ...(cureBy ? { cureBy } : {}) };
  if (e.charge?.issuedAt) return { status: 'charge_issued', ...at };
  if (e.charge) return { status: 'charge_drafted', ...at };
  // Cured: the charged contractor's own work order did the repair and it is proven.
  if (item.woId === e.woId && CURED_STATES.includes(item.state)) return { status: 'cured', ...at };
  if (!noticeDay || !cureBy) return { status: 'not_noticed' };
  return { status: today > cureBy ? 'cure_open' : 'noticed', ...at };
}

const STATUS_WORDS = (r: Omit<LedgerRow, 'line'>, currency: string): string => {
  const due = r.cureBy ? shortDay(r.cureBy) : '';
  switch (r.status) {
    case 'not_noticed': return 'no notice on record';
    case 'noticed': return `noticed ${shortDay(r.noticeDay!)}, cure by ${due}`;
    case 'cure_open': return `noticed ${shortDay(r.noticeDay!)}, not cured by ${due}`;
    case 'cured': return 'cured by the contractor';
    case 'charge_drafted': return `charge drafted, ${money(r.charge!.amount, currency)}`;
    case 'charge_issued': return `charge issued, ${money(r.charge!.amount, currency)}`;
  }
};
const CAUSE_WORDS: Record<CauseClass, string> = { workmanship: 'workmanship', other_trade: 'another trade', design: 'design', material: 'material', no_defect: 'no defect' };

/** One row with its status and one short line: "HL-21, caused by another trade, $1,220: noticed Nov 13, not cured by Nov 20". */
export function ledgerRow(e: LedgerEntry, item: { state: SnagState; woId: string }, today: string, cureDays: number, timeZone: string): LedgerRow {
  const s = ledgerStatus(e, item, today, cureDays, timeZone);
  const row = { ...e, ...s };
  const amount = e.charge?.amount ?? e.amount;
  const line = `${e.issueKey}, caused by ${CAUSE_WORDS[e.basis]}${amount !== undefined && !e.charge ? `, ${money(amount, e.currency)}` : ''}: ${STATUS_WORDS(row, e.currency)}`;
  return { ...row, line };
}

/** The hard rule for drafting a charge, or why not (the person's next step). */
export function draftRefusal(r: LedgerRow): string | undefined {
  if (r.status === 'charge_drafted' || r.status === 'charge_issued') return `A charge is already ${r.status === 'charge_issued' ? 'issued' : 'drafted'} for ${r.issueKey}.`;
  if (r.status === 'cured') return `${r.contractor} cured ${r.issueKey}: nothing to charge.`;
  if (r.status === 'not_noticed') return `No notice on record for ${r.contractor}. Send a notice to cure first.`;
  if (r.status === 'noticed') return `${r.contractor} has until ${shortDay(r.cureBy!)} to cure ${r.issueKey}. A charge can be drafted after that.`;
  if (r.amount === undefined) return r.amountNote ?? 'Nothing priced on the repair yet.';
  return undefined;
}

/**
 * The Rovo line for one contractor: "AquaSeal Contractors: 2 back-charges drafted, $2,440, both noticed and past cure."
 * Issued and cured rows follow as counts. Every drafted row passed the rule (notice on record, past cure), so it says so.
 */
export function chargeLine(contractor: string, rows: LedgerRow[], currency: string): string {
  const drafted = rows.filter((r) => r.status === 'charge_drafted');
  const issued = rows.filter((r) => r.status === 'charge_issued');
  const sum = (xs: LedgerRow[]) => money(xs.reduce((n, r) => n + (r.charge?.amount ?? 0), 0), currency);
  const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (drafted.length) parts.push(`${n(drafted.length, 'back-charge')} drafted, ${sum(drafted)}, ${drafted.length === 1 ? '' : drafted.length === 2 ? 'both ' : 'all '}noticed and past cure`);
  if (issued.length) parts.push(`${issued.length} issued, ${sum(issued)}`);
  const open = rows.filter((r) => r.status === 'cure_open').length;
  const waiting = rows.filter((r) => r.status === 'noticed').length;
  const cured = rows.filter((r) => r.status === 'cured').length;
  if (open) parts.push(`${open} past cure with no charge yet`);
  if (waiting) parts.push(`${waiting} in the cure period`);
  if (cured) parts.push(`${cured} cured by the contractor`);
  if (!drafted.length && !issued.length) parts.unshift('no back-charges');
  return `${contractor}: ${parts.join('; ')}.`;
}

/** The issued back-charges on a work order, as a read-only cut on its pay app bar (lane H F10). */
export type BillCut = { items: { issueKey: string; amount: number }[]; total: number; /** What is left of the certifiable after the cut, never below 0. */ net: number };
/**
 * Issued charges only (a draft takes nothing): those charged to this work order, against the amount the pay app
 * certifies (or recommends). None issued: undefined. The cut is shown, never applied to the sheet's own numbers.
 */
export function billCut(entries: LedgerEntry[], woId: string, certifiable: number): BillCut | undefined {
  const items = entries.filter((e) => e.woId === woId && e.charge?.issuedAt && e.charge.amount > 0).map((e) => ({ issueKey: e.issueKey, amount: e.charge!.amount })).sort((a, b) => a.issueKey.localeCompare(b.issueKey));
  if (!items.length) return undefined;
  const total = Number(items.reduce((n, x) => n + x.amount, 0).toFixed(2));
  return { items, total, net: Number(Math.max(0, certifiable - total).toFixed(2)) };
}
