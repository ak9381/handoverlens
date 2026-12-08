// Bill check: per contractor work order, the crew and material claimed against the allowance and the engineer's
// decision, to hold against the contractor's running bill. Quantities only. CSV is built here in the browser.
import { useEffect, useState } from 'react';
import type { BillStatements } from '@app/service/service';
import { billCsv, billStatusText, billSummary, type BillRow, type BillStatement } from '@app/core/bill';
import { call } from './api';

const num = (n?: number) => (n === undefined ? '' : String(n));
const qty = (claimed?: number, allowed?: number, accepted?: number) => (claimed === undefined ? '' : `${num(claimed)} / ${allowed === undefined ? '-' : num(allowed)} / ${num(accepted)}`);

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

function Table({ s }: { s: BillStatement }) {
  if (!s.rows.length) return <div className="hl-cq-empty">No steps with a crew or material claim yet.</div>;
  const mat = (r: BillRow) => (r.materialClaimed === undefined ? '' : `${qty(r.materialClaimed, r.materialAllowed, r.materialAccepted)} ${r.materialUnit ?? ''}`);
  return (
    <div className="hl-dtable-wrap">
      <table className="hl-dtable" data-testid={`bill-table-${s.woId}`}>
        <thead>
          <tr><th>Punch item</th><th>Unit, room</th><th>Step</th><th>Crew claimed / allowed / accepted</th><th>Material claimed / allowed / accepted</th><th>Status</th><th>Engineer</th></tr>
        </thead>
        <tbody>
          {s.rows.map((r) => (
            <tr key={`${r.issueKey}-${r.seq}`} className={r.status === 'within' || r.status === 'accepted' ? '' : 'hl-bill-over'}>
              <td><b>{r.issueKey}</b></td>
              <td>{r.unitId}, {r.room}</td>
              <td title={r.stepName}>{r.cite ?? `Step ${r.seq}`}</td>
              <td>{qty(r.crewClaimed, r.crewAllowed, r.crewAccepted)}</td>
              <td>{mat(r)} {r.materialName ? <small>{r.materialName.toLowerCase()}</small> : null}</td>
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
  useEffect(() => {
    call<BillStatements>('billStatement', {}).then((r) => (r.ok ? setData(r.data) : setErr(r.error.message)));
  }, [refreshKey]);
  // Work orders with claims to check or sent back come first: that's where the engineer's attention goes.
  const attention = (s: { counts: Record<string, number> }) => (s.counts.waiting ?? 0) * 2 + (s.counts.sent_back ?? 0);
  const list = (data?.statements ?? []).filter((s) => s.rows.length).sort((a, b) => attention(b) - attention(a));
  const shown = list.find((s) => s.woId === open);
  return (
    <section className="hl-dcard wide" data-testid="bill-check">
      <h2>Bill check <small>quantities only, no prices</small></h2>
      {err && <div className="hl-cq-empty">{err}</div>}
      {data && !list.length && <div className="hl-cq-empty">No crew or material claims recorded yet.</div>}
      <ul className="hl-dlist">
        {list.map((s) => (
          <li key={s.woId}>
            <button onClick={() => setOpen(open === s.woId ? null : s.woId)} data-testid={`bill-${s.woId}`} aria-expanded={open === s.woId}>
              <span className="what">{s.contractor} · {s.woId}</span>
              <span className="where">{billSummary(s)}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <div className="hl-bill" data-testid="bill-open">
          <div className="hl-bill-head">
            <span>{shown.contractor} · {shown.woId} · crew over, not accepted: {shown.totals.crewOver}</span>
            <button className="hl-btn subtle" onClick={() => download(shown)} data-testid="bill-csv">Download CSV</button>
          </div>
          <Table s={shown} />
          {data && <p className="hl-bill-note">{data.note}</p>}
        </div>
      )}
    </section>
  );
}
