// Bill check: per contractor work order, the crew and material claimed against the allowance and the engineer's
// decision, priced only with the rates entered on the work order. Totals first, then the rows that need a look
// (money withheld or a claim waiting). CSV is built here in the browser.
import { useEffect, useState } from 'react';
import type { BillStatements } from '@app/service/service';
import { amountsLine, billCsv, billStatusText, billSummary, money, type BillAmounts, type BillRow, type BillStatement } from '@app/core/bill';
import { call } from './api';
import { cardFor, useScorecards } from './Scorecards';

const num = (n?: number) => (n === undefined ? '' : String(n));
const qty = (claimed?: number, allowed?: number, accepted?: number) => (claimed === undefined ? '' : `${num(claimed)} / ${allowed === undefined ? '-' : num(allowed)} / ${num(accepted)}`);
const exception = (r: BillRow) => (r.withheldAmount ?? 0) > 0 || r.status === 'waiting' || ((r.crewOver ?? 0) > 0 || (r.materialOver ?? 0) > 0);

function download(s: BillStatement) {
  const blob = new Blob([billCsv(s)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bill-check-${s.woId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** "Claimed $X · Certified $Y · Withheld $Z · 1 row with no rate", or "No rates entered". */
function Totals({ a, currency, testid }: { a: BillAmounts; currency: string; testid: string }) {
  const line = amountsLine(a, currency);
  const none = a.noRate ? ` · ${a.noRate} ${a.noRate === 1 ? 'row' : 'rows'} with no rate, not in the totals` : '';
  return <div className="hl-bill-totals" data-testid={testid}>{line ? <b>{line}</b> : 'No rates entered for this work order'}{none}</div>;
}

function Table({ s, all }: { s: BillStatement; all: boolean }) {
  const rows = all ? s.rows : s.rows.filter(exception);
  if (!s.rows.length) return <div className="hl-cq-empty">No steps with a crew or material claim yet.</div>;
  if (!rows.length) return <div className="hl-cq-empty">Nothing withheld and nothing waiting.</div>;
  const mat = (r: BillRow) => (r.materialClaimed === undefined ? '' : `${qty(r.materialClaimed, r.materialAllowed, r.materialAccepted)} ${r.materialUnit ?? ''}`);
  const amt = (n?: number) => (n === undefined ? '' : money(n, s.currency));
  return (
    <div className="hl-dtable-wrap">
      <table className="hl-dtable" data-testid={`bill-table-${s.woId}`}>
        <thead>
          <tr><th>Punch item</th><th>Unit, room</th><th>Step</th><th>Crew claimed / allowed / accepted</th><th>Material claimed / allowed / accepted</th><th>Claimed</th><th>Certified</th><th>Withheld</th><th>Status</th><th>Engineer</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.issueKey}-${r.seq}`} className={r.status === 'within' || r.status === 'accepted' ? '' : 'hl-bill-over'}>
              <td><b>{r.issueKey}</b></td>
              <td>{r.unitId}, {r.room}</td>
              <td title={r.stepName}>{r.cite ?? `Step ${r.seq}`}</td>
              <td>{qty(r.crewClaimed, r.crewAllowed, r.crewAccepted)}</td>
              <td>{mat(r)} {r.materialName ? <small>{r.materialName.toLowerCase()}</small> : null}</td>
              {r.noRate ? <td colSpan={3} className="hl-bill-norate">{r.noRate}</td> : <><td>{amt(r.claimedAmount)}</td><td>{amt(r.certifiedAmount)}</td><td>{amt(r.withheldAmount)}</td></>}
              <td>{billStatusText(r.status)}{r.reason ? `: ${r.reason}` : ''}</td>
              <td>{r.reviewer ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function BillCheck({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<BillStatements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const scores = useScorecards(refreshKey);
  useEffect(() => {
    call<BillStatements>('billStatement', {}).then((r) => (r.ok ? setData(r.data) : setErr(r.error.message)));
  }, [refreshKey]);
  // Work orders with claims to check or sent back come first: that's where the engineer's attention goes.
  const attention = (s: { counts: Record<string, number> }) => (s.counts.waiting ?? 0) * 2 + (s.counts.sent_back ?? 0);
  const list = (data?.statements ?? []).filter((s) => s.rows.length).sort((a, b) => attention(b) - attention(a));
  const shown = list.find((s) => s.woId === open);
  const currency = list[0]?.currency ?? 'USD';
  const add = (a: number, b: number) => Number((a + b).toFixed(2));
  const sum: BillAmounts = list.reduce((t, s) => ({ claimed: add(t.claimed, s.amounts.claimed), certified: add(t.certified, s.amounts.certified), withheld: add(t.withheld, s.amounts.withheld), priced: t.priced + s.amounts.priced, noRate: t.noRate + s.amounts.noRate }), { claimed: 0, certified: 0, withheld: 0, priced: 0, noRate: 0 });
  const card = shown && cardFor(scores, shown.woId);
  return (
    <section className="hl-dcard wide" data-testid="bill-check">
      <h2>Bill check <small>your rates times what an engineer accepted</small>{data?.ratesNote && <span className="hl-tag none" data-testid="rates-note">{data.ratesNote}</span>}</h2>
      {err && <div className="hl-cq-empty">{err}</div>}
      {data && !list.length && <div className="hl-cq-empty">No crew or material claims recorded yet.</div>}
      {list.length > 0 && <Totals a={sum} currency={currency} testid="bill-totals" />}
      <ul className="hl-dlist">
        {list.map((s) => (
          <li key={s.woId}>
            <button onClick={() => { setOpen(open === s.woId ? null : s.woId); setAll(false); }} data-testid={`bill-${s.woId}`} aria-expanded={open === s.woId}>
              <span className="what">{s.contractor} · {s.woId}</span>
              <span className="where">{s.amounts.priced ? `Withheld ${money(s.amounts.withheld, s.currency)} · ` : ''}{billSummary(s)}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <div className="hl-bill" data-testid="bill-open">
          <div className="hl-bill-head">
            <span>{shown.contractor} · {shown.woId}{card ? <small className="hl-bill-record" data-testid="bill-record"> · {card.line}</small> : null}</span>
            <button className="hl-btn subtle" onClick={() => download(shown)} data-testid="bill-csv">Download CSV</button>
          </div>
          <Totals a={shown.amounts} currency={shown.currency} testid="bill-wo-totals" />
          <Table s={shown} all={all} />
          <button className="hl-btn subtle" onClick={() => setAll(!all)} data-testid="bill-all">{all ? 'Show only withheld and waiting' : `Show all rows (${shown.rows.length})`}</button>
          {data && <p className="hl-bill-note">{data.note}{data.ratesNote ? ` ${data.ratesNote}.` : ''}</p>}
        </div>
      )}
    </section>
  );
}
