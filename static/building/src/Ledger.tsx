// The back-charge ledger row on the who-pays card (who pays, step 8): notice, cure period, charge as three marks, one
// sentence, and the one action the role has next. The server checks every rule again; the button is only offered.
import type { Role } from '@app/core/types';
import { shortDay, type LedgerRow } from '@app/core/ledger';
import { money } from '@app/core/bill';
import { CURE_NOTICE } from '@app/core/rules';
import './styles/ledger.css';

type Act = (name: string, p: any, success?: string) => Promise<any>;

function sentence(r: LedgerRow): string {
  const amount = r.charge?.amount ?? r.amount;
  switch (r.status) {
    case 'not_noticed': return `No notice to cure on record for ${r.contractor}.`;
    case 'noticed': return `${r.contractor} has until ${shortDay(r.cureBy!)} to cure it.`;
    case 'cure_open': return `Not cured by ${shortDay(r.cureBy!)}${amount !== undefined ? `: ${money(amount, r.currency)} to charge` : ''}.`;
    case 'cured': return `Cured by ${r.contractor}.`;
    case 'charge_drafted': return `Charge drafted: ${money(r.charge!.amount, r.currency)} to ${r.contractor}.`;
    case 'charge_issued': return `Charge issued: ${money(r.charge!.amount, r.currency)} to ${r.contractor}.`;
  }
}

/** Which of the three marks are done: notice, cure period over, charge. */
const marks = (r: LedgerRow): [boolean, boolean, boolean] => [!!r.noticeDay, r.status === 'cure_open' || !!r.charge, !!r.charge];

export function LedgerLine({ row, role, busy, act }: { row: LedgerRow; role?: Role; busy: boolean; act: Act }) {
  const staff = role === 'qa' || role === 'approver';
  const [n, c, ch] = marks(row);
  const steps = [
    { done: n, label: row.noticeDay ? `Notice ${shortDay(row.noticeDay)}` : 'Notice' },
    { done: c, label: row.cureBy ? `Cure by ${shortDay(row.cureBy)}` : 'Cure period' },
    { done: ch, label: row.charge?.issuedAt ? 'Issued' : 'Charge' },
  ];
  return (
    <div className="hl-ledger" data-testid="ledger" data-status={row.status}>
      {row.status !== 'cured' && (
        <ol className="hl-ledger-steps" data-testid="ledger-steps" aria-label="Back-charge steps">
          {steps.map((s) => <li key={s.label} data-done={s.done}>{s.label}</li>)}
        </ol>
      )}
      <p className="hl-ledger-line" data-testid="ledger-line">{sentence(row)}</p>
      {staff && row.status === 'not_noticed' && <button type="button" className="hl-btn" disabled={busy} data-testid="ledger-notice" onClick={() => act('recordCureNotice', {}, 'Notice to cure recorded.')}>Record the notice to cure</button>}
      {staff && row.status === 'cure_open' && row.amount !== undefined && <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="ledger-draft" onClick={() => act('draftCharge', {}, 'Charge drafted. The billing engineer issues it.')}>Draft the charge</button>}
      {role === 'approver' && row.status === 'charge_drafted' && <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="ledger-issue" onClick={() => act('issueCharge', {}, 'Charge issued.')}>Issue the charge</button>}
      <details className="hl-ledger-how">
        <summary>How it is worked out</summary>
        <p>The amount is the repair's step claims at the work order's rates.{row.amountNote ? ` ${row.amountNote}` : ''} The contractor has {CURE_NOTICE.workingDays} working days after the notice to cure it. {CURE_NOTICE.source} No charge is drafted without a notice on record and a passed cure date; the billing engineer issues it.</p>
      </details>
    </div>
  );
}
