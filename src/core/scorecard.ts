// Contractor scorecard: per contractor and trade, counted from stored punch items and bill check rows only.
// No model, no ranking, no estimate. Under five closed items the comeback rate stays a count ("1 of 3").
// Pure, no Forge imports.
import type { Snag, WorkOrder } from './types';
import { money, type BillStatement } from './bill';

export type Scorecard = {
  contractor: string;
  trade: string;
  discipline: string;
  woIds: string[];
  assigned: number;
  closed: number;
  /** Items whose comebackOf points to an item this contractor fixed (wherever the comeback went). */
  comebacks: { issueKey: string; of: string; unitId: string }[];
  /** "1 of 3" under five closed, "20%" from five; empty when nothing is closed. */
  comebackRate: string;
  claimsOver: number;
  claimsAccepted: number;
  claimsSentBack: number;
  claimsWaiting: number;
  /** Sum of withheld amounts on priced rows; absent when the work orders have no priced rows. */
  withheld?: number;
  currency: string;
  medianDaysToClose?: number;
  /** "3 closed, 1 comeback (1 of 3), 1 claim over allowance: 1 waiting" */
  line: string;
  /** "10 assigned, median 4 days to close, $960 withheld" */
  detail: string;
  /** Back-charge ledger rows on these work orders (src/core/ledger.ts), and the contractor's line for Rovo. */
  charges?: import('./ledger').LedgerRow[];
  chargeLine?: string;
};

const DAY = 86_400_000;
export const SMALL_N = 5;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isClosed = (s: Snag) => s.state === 'closed' || s.state === 'signed';

function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const m = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return Math.round(m * 10) / 10;
}

export function comebackRate(comebacks: number, closed: number): string {
  if (!closed) return '';
  return closed < SMALL_N ? `${comebacks} of ${closed}` : `${Math.round((100 * comebacks) / closed)}%`;
}

/** One card per contractor and trade (its work orders together), in work order order. */
export function scorecards(wos: WorkOrder[], snags: Snag[], statements: BillStatement[], currency: string): Scorecard[] {
  const groups = new Map<string, WorkOrder[]>();
  for (const w of wos) {
    const k = `${w.contractorName}|${w.discipline}`;
    groups.set(k, [...(groups.get(k) ?? []), w]);
  }
  const live = snags.filter((s) => s.triage !== 'pending' && s.triage !== 'rejected');
  return [...groups.values()].map((list) => {
    const ids = new Set(list.map((w) => w.woId));
    const mine = live.filter((s) => ids.has(s.woId));
    const done = mine.filter(isClosed);
    const fixed = new Set(done.map((s) => s.issueKey));
    // Wherever QA routed it; one QA found was no defect at triage is not a comeback.
    const comebacks = snags.filter((s) => s.comebackOf && fixed.has(s.comebackOf) && s.triage !== 'rejected').map((s) => ({ issueKey: s.issueKey, of: s.comebackOf!, unitId: s.unitId }));
    const rows = statements.filter((st) => ids.has(st.woId)).flatMap((st) => st.rows);
    const over = rows.filter((r) => r.status !== 'within');
    const priced = statements.filter((st) => ids.has(st.woId)).some((st) => st.amounts.priced > 0);
    const withheld = priced ? Number(statements.filter((st) => ids.has(st.woId)).reduce((n, st) => n + st.amounts.withheld, 0).toFixed(2)) : undefined;
    const days = median(done.filter((s) => s.signedAt).map((s) => (Date.parse(s.signedAt!) - Date.parse(s.raisedAt)) / DAY).filter((d) => d >= 0));
    const sc: Omit<Scorecard, 'line' | 'detail'> = {
      contractor: list[0].contractorName,
      trade: list[0].trade,
      discipline: String(list[0].discipline),
      woIds: list.map((w) => w.woId),
      assigned: mine.length,
      closed: done.length,
      comebacks,
      comebackRate: comebackRate(comebacks.length, done.length),
      claimsOver: over.length,
      claimsAccepted: over.filter((r) => r.status === 'accepted').length,
      claimsSentBack: over.filter((r) => r.status === 'sent_back').length,
      claimsWaiting: over.filter((r) => r.status === 'waiting').length,
      ...(withheld !== undefined ? { withheld } : {}),
      currency,
      ...(days !== undefined ? { medianDaysToClose: days } : {}),
    };
    return { ...sc, line: scoreLine(sc), detail: scoreDetail(sc) };
  });
}

/** "3 closed, 1 comeback (1 of 3), 1 claim over allowance: 1 waiting" */
export function scoreLine(s: Omit<Scorecard, 'line' | 'detail'>): string {
  const cb = s.comebacks.length ? `${plural(s.comebacks.length, 'comeback')}${s.comebackRate ? ` (${s.comebackRate})` : ''}` : '0 comebacks';
  const parts = [s.claimsAccepted && `${s.claimsAccepted} accepted`, s.claimsSentBack && `${s.claimsSentBack} sent back`, s.claimsWaiting && `${s.claimsWaiting} waiting`].filter(Boolean);
  const claims = s.claimsOver ? `${plural(s.claimsOver, 'claim')} over allowance: ${parts.join(', ')}` : 'no claims over allowance';
  return `${s.closed} closed, ${cb}, ${claims}`;
}

/** "10 assigned, median 4 days to close, $960 withheld" */
export function scoreDetail(s: Omit<Scorecard, 'line' | 'detail'>): string {
  return [
    `${s.assigned} assigned`,
    s.medianDaysToClose !== undefined ? (s.medianDaysToClose < 1 ? 'median under a day to close' : `median ${s.medianDaysToClose} ${s.medianDaysToClose === 1 ? 'day' : 'days'} to close`) : '',
    s.withheld !== undefined ? `${money(s.withheld, s.currency)} withheld` : '',
  ].filter(Boolean).join(', ');
}
