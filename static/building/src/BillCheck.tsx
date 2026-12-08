// Bill check: per contractor work order, labour by day against the crew muster, and each step's crew and material
// claimed against the allowance and the engineer's decision, priced only with the rates entered on the work order.
// Totals first, then the rows that need a look (money withheld or a claim waiting). CSV is built here in the browser.
// The contractor's running bill is imported, reconciled and certified below it (RunningBill).
import { useEffect, useState } from 'react';
import type { BillStatements } from '@app/service/service';
import { amountsLine, billCsv, billStatusText, billSummary, money, type BillAmounts, type BillRow, type BillStatement } from '@app/core/bill';
import { labourDayLine, labourDayWhy, type LabourDay } from '@app/core/muster';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { cardFor, useScorecards } from './Scorecards';
import { download } from './download';
import RunningBill from './RunningBill';

const num = (n?: number) => (n === undefined ? '' : String(n));
const qty = (claimed?: number, allowed?: number, accepted?: number) => (claimed === undefined ? '' : `${num(claimed)} / ${allowed === undefined ? '-' : num(allowed)} / ${num(accepted)}`);
const exception = (r: BillRow) => (r.withheldAmount ?? 0) > 0 || r.status === 'waiting' || ((r.crewOver ?? 0) > 0 || (r.materialOver ?? 0) > 0);
const dayException = (d: LabourDay) => d.noMuster || (d.withheldAmount ?? 0) > 0 || d.certified < d.claimed;

/** "Claimed $X · Certified $Y · Withheld $Z · 1 row with no rate", or "No rates entered". */
function Totals({ a, currency, testid }: { a: BillAmounts; currency: string; testid: string }) {
  const line = amountsLine(a, currency);
  const none = a.noRate ? ` · ${a.noRate} ${a.noRate === 1 ? 'row' : 'rows'} with no rate, not in the totals` : '';
  return <div className="hl-bill-totals" data-testid={testid}>{line ? <b>{line}</b> : 'No rates entered for this work order'}{none}</div>;
}

/** Claimed, certified and withheld stacked in one cell, so the table fits without a sideways scroll. */
function Money({ x, currency }: { x: { claimedAmount?: number; certifiedAmount?: number; withheldAmount?: number; noRate?: string }; currency: string }) {
  if (x.noRate) return <span className="hl-bill-norate">{x.noRate}</span>;
  if (x.claimedAmount === undefined) return null;
  return (
    <span className="hl-bill-money">
      <span>Claimed {money(x.claimedAmount, currency)}</span>
      <span>Certified {money(x.certifiedAmount ?? 0, currency)}</span>
      {(x.withheldAmount ?? 0) > 0 && <b>Withheld {money(x.withheldAmount ?? 0, currency)}</b>}
    </span>
  );
}

function Days({ s, all }: { s: BillStatement; all: boolean }) {
  const days = (s.labour?.days ?? []).filter((d) => all || dayException(d));
  if (!s.labour) return null;
  return (
    <>
      <h3 className="hl-bill-sub">Labour by day <small>crew claimed against the crew muster</small></h3>
      {!s.labour.days.length && <div className="hl-cq-empty">No crew claimed yet.</div>}
      {s.labour.days.length > 0 && !days.length && <div className="hl-cq-empty">Every day's crew was seen on site and accepted.</div>}
      {days.length > 0 && (
        <div className="hl-bill-scroll"><table className="hl-dtable hl-bill-table" data-testid={`bill-days-${s.woId}`}>
          <thead><tr><th>Day</th><th>Steps</th><th>Crew</th><th>Not certified</th><th>Amount</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day} className={dayException(d) ? 'hl-bill-over' : ''} data-testid={`bill-day-${d.day}`}>
                <td>{fmtDate(`${d.day}T12:00:00Z`)}</td>
                <td>{d.steps.map((x) => `${x.issueKey} step ${x.seq}`).join(', ')}</td>
                <td>{labourDayLine(d)} · <b>certified {d.certified}</b></td>
                <td>{labourDayWhy(d)}</td>
                <td><Money x={d} currency={s.currency} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </>
  );
}

function Table({ s, all }: { s: BillStatement; all: boolean }) {
  const rows = all ? s.rows : s.rows.filter(exception);
  const byDay = !!s.labour;
  return (
    <>
      {byDay && <h3 className="hl-bill-sub">Steps <small>{s.labour ? 'allowance checks and material' : ''}</small></h3>}
      {!s.rows.length && <div className="hl-cq-empty">No steps with a crew or material claim yet.</div>}
      {s.rows.length > 0 && !rows.length && <div className="hl-cq-empty">Nothing withheld and nothing waiting.</div>}
      {rows.length > 0 && (
        <div className="hl-bill-scroll"><table className="hl-dtable hl-bill-table" data-testid={`bill-table-${s.woId}`}>
          <thead>
            <tr><th>Punch item</th><th>Step</th><th>Crew<small>claimed / allowed / accepted</small></th><th>Material<small>claimed / allowed / accepted</small></th><th>{byDay ? 'Material amount' : 'Amount'}</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.issueKey}-${r.seq}`} className={r.status === 'within' || r.status === 'accepted' ? '' : 'hl-bill-over'}>
                <td><b>{r.issueKey}</b><small className="hl-bill-where">{r.unitId}, {r.room}</small></td>
                <td title={r.stepName}>{r.cite ?? `Step ${r.seq}`}</td>
                <td>{qty(r.crewClaimed, r.crewAllowed, r.crewAccepted)}</td>
                <td>{r.materialClaimed === undefined ? '' : <>{qty(r.materialClaimed, r.materialAllowed, r.materialAccepted)} {r.materialUnit ?? ''} {r.materialName ? <small>{r.materialName.toLowerCase()}</small> : null}</>}</td>
                <td><Money x={r} currency={s.currency} /></td>
                <td>{billStatusText(r.status)}{r.reason ? `: ${r.reason}` : ''}{r.reviewer ? <small className="hl-bill-where">{r.reviewer}</small> : null}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </>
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
  const attention = (s: BillStatement) => (s.counts.waiting ?? 0) * 2 + (s.counts.sent_back ?? 0) + (s.amounts.withheld > 0 ? 1 : 0);
  const list = (data?.statements ?? []).filter((s) => s.rows.length).sort((a, b) => attention(b) - attention(a));
  const shown = list.find((s) => s.woId === open);
  const currency = list[0]?.currency ?? 'USD';
  const add = (a: number, b: number) => Number((a + b).toFixed(2));
  const sum: BillAmounts = list.reduce((t, s) => ({ claimed: add(t.claimed, s.amounts.claimed), certified: add(t.certified, s.amounts.certified), withheld: add(t.withheld, s.amounts.withheld), priced: t.priced + s.amounts.priced, noRate: t.noRate + s.amounts.noRate }), { claimed: 0, certified: 0, withheld: 0, priced: 0, noRate: 0 });
  const card = shown && cardFor(scores, shown.woId);
  const total = shown ? shown.rows.length + (shown.labour?.days.length ?? 0) : 0;
  return (
    <section className="hl-dcard wide" data-testid="bill-check">
      <h2>Bill check <small>{data?.musters ? 'your rates times what was seen on site and accepted' : 'your rates times what an engineer accepted'}</small>{data?.ratesNote && <span className="hl-tag none" data-testid="rates-note">{data.ratesNote}</span>}</h2>
      {err && <div className="hl-cq-empty">{err}</div>}
      {data && !list.length && <div className="hl-cq-empty">No crew or material claims recorded yet.</div>}
      {list.length > 0 && <Totals a={sum} currency={currency} testid="bill-totals" />}
      <ul className="hl-dlist">
        {list.map((s) => (
          <li key={s.woId}>
            <button onClick={() => { setOpen(open === s.woId ? null : s.woId); setAll(false); }} data-testid={`bill-${s.woId}`} aria-expanded={open === s.woId}>
              <span className="what">{s.contractor} · {s.woId}</span>
              <span className="where">{s.amounts.priced ? `Withheld ${money(s.amounts.withheld, s.currency)} · ` : ''}{billSummary(s)}{s.labour?.noMuster ? ` · ${s.labour.noMuster} person-days with no muster` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <div className="hl-bill" data-testid="bill-open">
          <div className="hl-bill-head">
            <span>{shown.contractor} · {shown.woId}{card ? <small className="hl-bill-record" data-testid="bill-record"> · {card.line}</small> : null}</span>
            <button className="hl-btn subtle" onClick={() => download(`bill-check-${shown.woId}.csv`, billCsv(shown))} data-testid="bill-csv">Download CSV</button>
          </div>
          <Totals a={shown.amounts} currency={shown.currency} testid="bill-wo-totals" />
          <Days s={shown} all={all} />
          <Table s={shown} all={all} />
          <button className="hl-btn subtle" onClick={() => setAll(!all)} data-testid="bill-all">{all ? 'Show only withheld and waiting' : `Show all rows (${total})`}</button>
          {data && <p className="hl-bill-note">{data.note}{data.ratesNote ? ` ${data.ratesNote}.` : ''}</p>}
          <RunningBill woId={shown.woId} refreshKey={refreshKey} />
        </div>
      )}
    </section>
  );
}
