// Bill check: per contractor work order, labour by day against the crew muster, and each step's crew and material
// claimed against the allowance and the engineer's decision, priced only with the rates entered on the work order.
// Totals first, then only what needs a look; rows certified in full fold into one line. CSV is built here in the browser.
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
import { BoqCards } from './BoqCards';

const num = (n?: number) => (n === undefined ? '' : String(n));
const qty = (claimed?: number, allowed?: number, accepted?: number) => (claimed === undefined ? '' : `${num(claimed)} / ${allowed === undefined ? '-' : num(allowed)} / ${num(accepted)}`);
/** A step row that needs a look: money withheld, a claim waiting or sent back, or over the allowance. */
const exception = (r: BillRow) => (r.withheldAmount ?? 0) > 0 || (r.status !== 'within' && r.status !== 'accepted') || ((r.crewOver ?? 0) > 0 || (r.materialOver ?? 0) > 0);
/** A labour day that needs a look: no muster, money withheld, or fewer person-days certified than claimed. */
const dayException = (d: LabourDay) => d.noMuster || (d.withheldAmount ?? 0) > 0 || d.certified < d.claimed;
/** A work order with nothing withheld and nothing waiting or sent back. */
const woClear = (s: BillStatement) => !s.amounts.withheld && !s.counts.waiting && !s.counts.sent_back && !s.labour?.noMuster && !s.rows.some(exception) && !(s.labour?.days ?? []).some(dayException);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "12 rows certified in full · Show": the rows that need nothing, folded into one line. */
function Folded({ n, open, onToggle, testid, what = 'row' }: { n: number; open: boolean; onToggle: () => void; testid: string; what?: string }) {
  if (!n) return null;
  return (
    <div className="hl-bill-folded" data-testid={testid}>
      {plural(n, what)} certified in full · <button className="hl-link" onClick={onToggle} aria-expanded={open}>{open ? 'Hide' : 'Show'}</button>
    </div>
  );
}

/** The muster's crew photo for a labour day, loaded when asked for. */
function MusterPhoto({ photoKey, day }: { photoKey: string; day: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const toggle = async () => {
    if (!open && !src) {
      const r = await call<{ dataUrl?: string }>('getPhoto', { photoKey });
      if (r.ok && r.data.dataUrl) setSrc(r.data.dataUrl);
    }
    setOpen(!open);
  };
  return (
    <>
      {' · '}<button className="hl-link" onClick={toggle} aria-expanded={open} data-testid={`muster-photo-${day}`}>muster photo</button>
      {open && src && <img className="hl-bill-photo" src={src} alt={`Crew muster photo, ${fmtDate(`${day}T12:00:00Z`)}`} />}
    </>
  );
}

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

function Days({ s }: { s: BillStatement }) {
  const [all, setAll] = useState(false);
  if (!s.labour) return null;
  const list = s.labour.days;
  const days = list.filter((d) => all || dayException(d));
  return (
    <>
      <h3 className="hl-bill-sub">Labour by day <small>crew claimed against the crew muster</small></h3>
      {!list.length && <div className="hl-cq-empty">No crew claimed yet.</div>}
      {days.length > 0 && (
        <div className="hl-bill-scroll"><table className="hl-dtable hl-bill-table" data-testid={`bill-days-${s.woId}`}>
          <thead><tr><th>Day</th><th>Steps</th><th>Crew</th><th>Not certified</th><th>Amount</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day} className={dayException(d) ? 'hl-bill-over' : ''} data-testid={`bill-day-${d.day}`}>
                <td data-label="Day">{fmtDate(`${d.day}T12:00:00Z`)}</td>
                <td data-label="Steps">{d.steps.map((x) => `${x.issueKey} step ${x.seq}`).join(', ')}</td>
                <td data-label="Crew">{labourDayLine(d)} · <b>certified {d.certified}</b>{d.musterPhoto && <MusterPhoto photoKey={d.musterPhoto} day={d.day} />}</td>
                <td data-label="Not certified">{labourDayWhy(d)}</td>
                <td data-label="Amount"><Money x={d} currency={s.currency} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <Folded n={list.filter((d) => !dayException(d)).length} what="day" open={all} onToggle={() => setAll(!all)} testid={`bill-days-folded-${s.woId}`} />
    </>
  );
}

function Table({ s }: { s: BillStatement }) {
  const [all, setAll] = useState(false);
  const rows = all ? s.rows : s.rows.filter(exception);
  const byDay = !!s.labour;
  return (
    <>
      {byDay && <h3 className="hl-bill-sub">Steps <small>{s.labour ? 'allowance checks and material' : ''}</small></h3>}
      {!s.rows.length && <div className="hl-cq-empty">No steps with a crew or material claim yet.</div>}
      {rows.length > 0 && (
        <div className="hl-bill-scroll"><table className="hl-dtable hl-bill-table" data-testid={`bill-table-${s.woId}`}>
          <thead>
            <tr><th>Punch item</th><th>Step</th><th>Crew<small>claimed / allowed / accepted</small></th><th>Material<small>claimed / allowed / accepted</small></th><th>{byDay ? 'Material amount' : 'Amount'}</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.issueKey}-${r.seq}`} className={r.status === 'within' || r.status === 'accepted' ? '' : 'hl-bill-over'}>
                <td data-label="Punch item"><b>{r.issueKey}</b><small className="hl-bill-where">{r.unitId}, {r.room}</small></td>
                <td data-label="Step" title={r.stepName}>{r.cite ?? `Step ${r.seq}`}</td>
                <td className="hl-stack" data-label="Crew claimed / allowed / accepted">{qty(r.crewClaimed, r.crewAllowed, r.crewAccepted)}</td>
                <td className="hl-stack" data-label="Material claimed / allowed / accepted">{r.materialClaimed === undefined ? '' : <>{qty(r.materialClaimed, r.materialAllowed, r.materialAccepted)} {r.materialUnit ?? ''} {r.materialName ? <small>{r.materialName.toLowerCase()}</small> : null}</>}</td>
                <td data-label={byDay ? 'Material amount' : 'Amount'}><Money x={r} currency={s.currency} /></td>
                <td data-label="Status">{billStatusText(r.status)}{r.reason ? `: ${r.reason}` : ''}{r.reviewer ? <small className="hl-bill-where">{r.reviewer}</small> : null}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <Folded n={s.rows.filter((r) => !exception(r)).length} open={all} onToggle={() => setAll(!all)} testid={`bill-rows-folded-${s.woId}`} />
    </>
  );
}

export default function BillCheck({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<BillStatements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [allWos, setAllWos] = useState(false);
  const scores = useScorecards(refreshKey);
  const [tick, setTick] = useState(0);
  const [recalc, setRecalc] = useState<string | null>(null);
  useEffect(() => {
    call<BillStatements>('billStatement', {}).then((r) => (r.ok ? setData(r.data) : setErr(r.error.message)));
  }, [refreshKey, tick]);
  // Bills are kept up to date on every write; Recalculate reads every chain again, one work order per call.
  const recalculate = async () => {
    const ids = (data?.statements ?? []).map((s) => s.woId);
    for (const [i, woId] of ids.entries()) {
      setRecalc(`Recalculating ${i + 1} of ${ids.length}…`);
      const r = await call('recalcBills', { woId });
      if (!r.ok) return setRecalc(r.error.message);
    }
    setRecalc('Recalculated from every punch item.');
    setTick((t) => t + 1);
  };
  // Work orders with claims to check or sent back come first: that's where the engineer's attention goes.
  const attention = (s: BillStatement) => (s.counts.waiting ?? 0) * 2 + (s.counts.sent_back ?? 0) + (s.amounts.withheld > 0 ? 1 : 0);
  const list = (data?.statements ?? []).filter((s) => s.rows.length).sort((a, b) => attention(b) - attention(a));
  const shown = list.find((s) => s.woId === open);
  const currency = list[0]?.currency ?? 'USD';
  const add = (a: number, b: number) => Number((a + b).toFixed(2));
  const sum: BillAmounts = list.reduce((t, s) => ({ claimed: add(t.claimed, s.amounts.claimed), certified: add(t.certified, s.amounts.certified), withheld: add(t.withheld, s.amounts.withheld), priced: t.priced + s.amounts.priced, noRate: t.noRate + s.amounts.noRate }), { claimed: 0, certified: 0, withheld: 0, priced: 0, noRate: 0 });
  const card = shown && cardFor(scores, shown.woId);
  const needs = list.filter((s) => !woClear(s));
  const clear = list.length - needs.length;
  return (
    <section className="hl-dcard wide" data-testid="bill-check">
      <h2>Bill check <small>{data?.musters ? 'your rates times what was seen on site and accepted' : 'your rates times what an engineer accepted'}</small>{data?.ratesNote && <span className="hl-tag none" data-testid="rates-note">{data.ratesNote}</span>}</h2>
      {err && <div className="hl-cq-empty">{err}</div>}
      {!data && !err && <div className="hl-cq-empty" data-testid="bill-loading">Working out the bills…</div>}
      {data && !list.length && <div className="hl-cq-empty">No crew or material claims recorded yet.</div>}
      {list.length > 0 && <Totals a={sum} currency={currency} testid="bill-totals" />}
      {data && (
        <div className="hl-bill-recalc">
          <button className="hl-link" onClick={recalculate} disabled={!!recalc && recalc.startsWith('Recalculating')} data-testid="bill-recalc">Recalculate</button>
          {recalc && <small data-testid="bill-recalc-msg">{recalc}</small>}
        </div>
      )}
      <ul className="hl-dlist hl-bill-wos">
        {list.filter((s) => allWos || !woClear(s) || s.woId === open).map((s) => (
          <li key={s.woId}>
            <button onClick={() => setOpen(open === s.woId ? null : s.woId)} data-testid={`bill-${s.woId}`} aria-expanded={open === s.woId}>
              <span className="what">{s.contractor} · {s.woId}</span>
              <span className="where">{s.amounts.priced ? `Withheld ${money(s.amounts.withheld, s.currency)} · ` : ''}{billSummary(s)}{s.labour?.noMuster ? ` · ${s.labour.noMuster} person-days with no muster` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      <Folded n={clear} what="work order" open={allWos} onToggle={() => setAllWos(!allWos)} testid="bill-wos-folded" />
      {shown && (
        <div className="hl-bill" data-testid="bill-open">
          <div className="hl-bill-head">
            <span>{shown.contractor} · {shown.woId}{card ? <small className="hl-bill-record" data-testid="bill-record"> · {card.line}</small> : null}</span>
            <button className="hl-btn subtle" onClick={() => download(`bill-check-${shown.woId}.csv`, billCsv(shown))} data-testid="bill-csv">Download CSV</button>
          </div>
          <Totals a={shown.amounts} currency={shown.currency} testid="bill-wo-totals" />
          <Days key={`d-${shown.woId}`} s={shown} />
          <Table key={`t-${shown.woId}`} s={shown} />
          {data && <details className="hl-bill-how"><summary>How this is worked out</summary><p className="hl-bill-note">{data.note}{data.ratesNote ? ` ${data.ratesNote}.` : ''}</p></details>}
          <BoqCards woId={shown.woId} refreshKey={refreshKey} />
          <RunningBill woId={shown.woId} refreshKey={refreshKey} />
        </div>
      )}
    </section>
  );
}
