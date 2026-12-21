// The Jira dashboard gadget (hl-vp-gadget): a VP's project, layer by layer (owner, 22 Dec). Layer 1 is the project:
// four tiles (allowance used, money at stake, punch items left, came back), then three charts by trade: cost estimate
// against actual, where the actual cost is (a donut), and days to fix against the target. A trade opens layer 2, the
// same charts by its contractors; a contractor opens layer 3, by its work orders, with a link to the tower. The
// estimate is a node's share of the defect allowance (by its BOQ), actual is its rework plus what its pay apps hold.
// Every number comes from getVpSummary's portfolio (src/core/portfolio.ts); the UI only draws them. No 3D code.
import { useState } from 'react';
import { openTowerAt } from './api';
import { Skeleton } from './ui';
import { REFUSED, EMPTY, useVpSummary, type Summary } from './VpView';
import type { ProjectHealth } from '@app/service/vp';
import './styles/gadget.css';

const compact = (n: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
const days = (d: number) => `${d < 10 ? Number(d.toFixed(1)) : Math.round(d)} d`;
/** A share as a percent: one decimal, and "under 0.1%" rather than a 0.0% that reads as nothing. */
const share = (part: number, whole: number) => (part / whole < 0.0005 ? 'under 0.1%' : `${Number(((part / whole) * 100).toFixed(1))}%`);

type Trade = ProjectHealth['trades'][number];
/** Each trade keeps its own hue (tokens --hl-trade-1 to 5) on every chart and layer, whatever its rank. */
const SLOT: Record<string, number> = { Structure: 1, Finishes: 2, Plumbing: 3, Electrical: 4, HVAC: 5 };

/** One bar, slice or row at any layer. */
type Node = { key: string; label: string; slot: number; estimate: number; actual: number; medianDays?: number; targetDays: number; comebacks?: number; provenFirstTime?: number };
const stake = (t: { actual: number; held: number }) => t.actual + t.held;

function tradeNodes(p: ProjectHealth): Node[] {
  return p.trades.map((t) => ({ key: t.trade, label: t.trade, slot: SLOT[t.trade] ?? 0, estimate: t.allowance, actual: stake(t), medianDays: t.medianDays, targetDays: t.targetDays, comebacks: t.comebacks, provenFirstTime: t.provenFirstTime }));
}
function contractorNodes(t: Trade): Node[] {
  return t.contractors.map((c) => ({ key: c.contractor, label: c.contractor, slot: SLOT[t.trade] ?? 0, estimate: c.allowance, actual: stake(c), medianDays: c.medianDays, targetDays: c.targetDays, comebacks: c.comebacks, provenFirstTime: c.provenFirstTime }));
}
function woNodes(t: Trade, contractor: string): Node[] {
  return (t.contractors.find((c) => c.contractor === contractor)?.wos ?? []).map((w) => ({ key: w.woId, label: `${w.woId}, ${w.floors}`, slot: SLOT[t.trade] ?? 0, estimate: w.allowance, actual: stake(w), medianDays: w.medianDays, targetDays: w.targetDays }));
}

/** Estimate against actual per node: two bars each, actual in red past its estimate. */
function CostBars({ nodes, m, by, onPick }: { nodes: Node[]; m: (n: number) => string; by: string; onPick?: (n: Node) => void }) {
  const scale = Math.max(1, ...nodes.flatMap((n) => [n.estimate, n.actual]));
  const w = (v: number) => `${Math.max(v > 0 ? 0.6 : 0, (v / scale) * 100)}%`;
  const summary = `Cost by ${by}, estimate against actual. ${nodes.map((n) => `${n.label}: estimate ${m(n.estimate)}, actual ${m(n.actual)}${n.actual > n.estimate ? `, ${m(n.actual - n.estimate)} over` : ''}`).join('. ')}.`;
  return (
    <section className="hl-gd-panel" aria-label={`Cost by ${by}`} data-testid="vp-gd-cost">
      <h3>Cost by {by}: estimate and actual</h3>
      <p className="hl-gd-key" aria-hidden="true"><i className="est" /> estimate <i className="act" /> actual</p>
      <div role="img" aria-label={summary} className="hl-sr" />
      <ul className="hl-gd-rows">
        {nodes.map((n) => {
          const over = n.actual > n.estimate;
          const row = (
            <>
              <span className="name">{n.label}</span>
              <svg className="bars" aria-hidden="true" width="100%" height="26">
                <rect className="est" x="0" y="1" height="10" rx="2" width={w(n.estimate)} />
                <rect className={over ? 'over' : `t${n.slot}`} x="0" y="15" height="10" rx="2" width={w(n.actual)} />
              </svg>
              <span className="val mono">{m(n.actual)} of {m(n.estimate)}{over && <b className="overtext"> +{m(n.actual - n.estimate)} over</b>}</span>
            </>
          );
          return <li key={n.key}>{onPick ? <button type="button" className="hl-gd-row" data-testid={`vp-gd-cost-${n.key}`} aria-label={`${n.label}: estimate ${m(n.estimate)}, actual ${m(n.actual)}. Open ${n.label}`} onClick={() => onPick(n)}>{row}</button> : <div className="hl-gd-row" data-testid={`vp-gd-cost-${n.key}`}>{row}</div>}</li>;
        })}
      </ul>
    </section>
  );
}

const R = 15.9;
const C = 2 * Math.PI * R;
/** Where the actual cost is: a donut with the total in the centre, each part named with its dollars beside it. */
function CostPie({ nodes, m, by, onPick }: { nodes: Node[]; m: (n: number) => string; by: string; onPick?: (n: Node) => void }) {
  const at = nodes.filter((n) => n.actual > 0);
  const none = nodes.filter((n) => !(n.actual > 0));
  const total = at.reduce((s, n) => s + n.actual, 0);
  const gap = at.length > 1 ? 0.6 : 0;
  let start = 0;
  const label = at.length ? `Actual cost by ${by}, ${m(total)} in all. ${at.map((n) => `${n.label} ${m(n.actual)}, ${share(n.actual, total)}`).join('. ')}.${none.length ? ` Nothing yet: ${none.map((n) => n.label).join(', ')}.` : ''}` : `No actual cost by ${by} yet.`;
  return (
    <section className="hl-gd-panel" aria-label={`Where the cost is, by ${by}`} data-testid="vp-gd-pie">
      <h3>Where the cost is</h3>
      {at.length ? (
        <div className="hl-gd-donut">
          <svg viewBox="0 0 42 42" role="img" aria-label={label}>
            <g transform="rotate(-90 21 21)" fill="none" strokeWidth="6">
              {at.map((n) => {
                const len = (n.actual / total) * C;
                const s0 = start;
                start += len;
                return <circle key={n.key} className={`t${n.slot}`} r={R} cx="21" cy="21" strokeDasharray={`${Math.max(0.2, len - gap)} ${C}`} strokeDashoffset={-s0} onClick={onPick ? () => onPick(n) : undefined} data-testid={`vp-gd-slice-${n.key}`} />;
              })}
            </g>
            <text x="21" y="21" textAnchor="middle" className="sum">{m(total)}</text>
            <text x="21" y="26" textAnchor="middle" className="cap">actual</text>
          </svg>
          <ul className="hl-gd-labels">
            {at.map((n) => {
              const body = <><i className={`sw t${n.slot}`} aria-hidden="true" /><span className="name">{n.label}</span><span className="mono">{m(n.actual)}</span></>;
              return <li key={n.key}>{onPick ? <button type="button" data-testid={`vp-gd-label-${n.key}`} onClick={() => onPick(n)} aria-label={`${n.label} ${m(n.actual)}, ${share(n.actual, total)} of the actual cost. Open ${n.label}`}>{body}</button> : <span data-testid={`vp-gd-label-${n.key}`}>{body}</span>}</li>;
            })}
          </ul>
        </div>
      ) : (
        <p className="hl-gd-none">No actual cost yet.</p>
      )}
      {at.length > 0 && none.length > 0 && <p className="hl-gd-none" data-testid="vp-gd-none">Nothing yet: {none.map((n) => n.label).join(', ')}</p>}
    </section>
  );
}

/** Target days against actual median days per node, two bars each; past the target the actual turns amber. */
function TimeBars({ nodes, by, onPick }: { nodes: Node[]; by: string; onPick?: (n: Node) => void }) {
  const target = nodes[0]?.targetDays ?? 0;
  const scale = Math.max(1, target, ...nodes.map((n) => n.medianDays ?? 0));
  const w = (v: number) => `${Math.max(v > 0 ? 0.6 : 0, (v / scale) * 100)}%`;
  const summary = `Days to fix by ${by}, target ${target} days. ${nodes.map((n) => `${n.label}: ${n.medianDays === undefined ? 'no items yet' : days(n.medianDays)}`).join(', ')}.`;
  return (
    <section className="hl-gd-panel" aria-label={`Days to fix by ${by}`} data-testid="vp-gd-time">
      <h3>Days to fix by {by}: target and actual</h3>
      <p className="hl-gd-key" aria-hidden="true"><i className="est" /> target {target} d <i className="act" /> actual</p>
      <div role="img" aria-label={summary} className="hl-sr" />
      <ul className="hl-gd-rows">
        {nodes.map((n) => {
          const d = n.medianDays;
          const row = (
            <>
              <span className="name">{n.label}</span>
              <svg className="bars" aria-hidden="true" width="100%" height="26">
                <rect className="est" x="0" y="1" height="10" rx="2" width={w(target)} />
                {d !== undefined && <rect className={d > target ? 'late' : `t${n.slot}`} x="0" y="15" height="10" rx="2" width={w(d)} />}
              </svg>
              <span className="val">
                <span className="mono">{d === undefined ? 'no items yet' : days(d)}</span>
                {!!n.comebacks && <span className="back">{n.comebacks} came back</span>}
                {!!n.provenFirstTime && <span className="first">{n.provenFirstTime} proven first time</span>}
              </span>
            </>
          );
          return <li key={n.key}>{onPick ? <button type="button" className="hl-gd-row" data-testid={`vp-gd-time-${n.key}`} aria-label={`${n.label}: ${d === undefined ? 'no items yet' : `${days(d)} to fix, target ${target} d`}${n.comebacks ? `, ${n.comebacks} came back` : ''}${n.provenFirstTime ? `, ${n.provenFirstTime} proven first time` : ''}. Open ${n.label}`} onClick={() => onPick(n)}>{row}</button> : <div className="hl-gd-row" data-testid={`vp-gd-time-${n.key}`}>{row}</div>}</li>;
        })}
      </ul>
    </section>
  );
}

function Charts({ nodes, m, by, onPick }: { nodes: Node[]; m: (n: number) => string; by: string; onPick?: (n: Node) => void }) {
  return (
    <div className="hl-gd-charts">
      <CostBars nodes={nodes} m={m} by={by} onPick={onPick} />
      <CostPie nodes={nodes} m={m} by={by} onPick={onPick} />
      <TimeBars nodes={nodes} by={by} onPick={onPick} />
    </div>
  );
}

function Tiles({ p, s, m }: { p: ProjectHealth; s: Summary; m: (n: number) => string }) {
  const e = p.estimate;
  const atStake = p.trades.reduce((n, t) => n + stake(t), 0);
  return (
    <div className="hl-gd-tiles" data-testid="vp-gd-tiles">
      <div className="hl-gd-tile a1" data-testid="vp-pf-estimate">
        <b>{m(e.used)} <small>of {m(e.allowance)}</small></b>
        <span>{e.allowance > 0 ? `defect allowance used (${share(e.used, e.allowance)}), ${e.pct}% of the ${m(e.total)} estimate` : `rework, with no defect allowance set on the ${m(e.total)} estimate`}</span>
        {e.allowance > 0 && <span className="meter" role="img" aria-label={`${share(e.used, e.allowance)} of the defect allowance used`}><i style={{ width: `${Math.min(100, (e.used / e.allowance) * 100)}%` }} /></span>}
      </div>
      <div className="hl-gd-tile a2" data-testid="vp-gd-stake"><b>{m(atStake)}</b><span>at stake: rework and money held</span></div>
      <div className="hl-gd-tile a3" data-testid="vp-gd-left"><b>{s.numbers.open.n}</b><span>punch items left</span></div>
      <div className="hl-gd-tile a4" data-testid="vp-gd-back"><b className={s.numbers.comebacks.n ? 'back' : ''}>{s.numbers.comebacks.n}</b><span>came back after a fix</span></div>
    </div>
  );
}

function Project({ p, s, first }: { p: ProjectHealth; s: Summary; first: boolean }) {
  const [at, setAt] = useState<{ trade?: string; contractor?: string }>({});
  const m = (n: number) => compact(n, s.currency);
  const trade = at.trade ? p.trades.find((t) => t.trade === at.trade) : undefined;
  const contractor = trade && at.contractor ? trade.contractors.find((c) => c.contractor === at.contractor) : undefined;
  const crumbs = [
    { label: p.name, go: () => setAt({}) },
    ...(trade ? [{ label: trade.trade, go: () => setAt({ trade: trade.trade }) }] : []),
    ...(contractor ? [{ label: contractor.contractor, go: () => undefined }] : []),
  ];
  const link = contractor
    ? <button type="button" className="hl-link hl-gd-tower" data-testid="vp-gd-open-tower" onClick={() => void openTowerAt(`tab=contractors&pick=${encodeURIComponent(contractor.contractor)}`)}>Open on the tower</button>
    : first && !trade ? <button type="button" className="hl-link hl-gd-tower" data-testid="vp-gadget-tower" onClick={() => void openTowerAt('')}>Open the tower</button> : null;
  return (
    <section className="hl-gd" aria-labelledby={`gd-${p.key}`} data-testid={`vp-pf-${p.key}`} data-layer={contractor ? 3 : trade ? 2 : 1}>
      <header className="hl-gd-head">
        <nav aria-label="Where you are" className="hl-gd-crumbs" data-testid="vp-gd-crumbs" id={`gd-${p.key}`}>
          {crumbs.map((c, i) => (i < crumbs.length - 1
            ? <span key={c.label}><button type="button" className="hl-link" data-testid={`vp-gd-crumb-${i}`} onClick={c.go}>{c.label}</button><span className="sep" aria-hidden="true"> / </span></span>
            : <h2 key={c.label} aria-current="page">{c.label}</h2>))}
        </nav>
        {link}
      </header>
      {contractor && trade ? (
        <Charts nodes={woNodes(trade, contractor.contractor)} m={m} by="work order" />
      ) : trade ? (
        <Charts nodes={contractorNodes(trade)} m={m} by="contractor" onPick={(n) => setAt({ trade: trade.trade, contractor: n.key })} />
      ) : (
        <>
          <Tiles p={p} s={s} m={m} />
          <Charts nodes={tradeNodes(p)} m={m} by="trade" onPick={(n) => setAt({ trade: n.key })} />
          <p className="hl-gd-saved" data-testid="vp-pf-saved">
            <span><b className="mono">{m(p.saved.held)}</b> held</span>
            <span><b className="mono">{m(p.saved.retainageKept)}</b> retainage kept</span>
            <span><b className="mono">{m(p.saved.backCharges)}</b> back charges</span>
            {s.discrepancies.length > 0 && <button type="button" className="hl-link rules" data-testid="vp-pf-rules" onClick={() => void openTowerAt('tab=vp')}>{s.discrepancies.length} found by rules</button>}
          </p>
        </>
      )}
    </section>
  );
}

export default function VpGadget() {
  const { s, err } = useVpSummary(undefined);
  return (
    <div className="hl-vp hl-vp-gadget" data-testid="vp-gadget">
      {err && !s ? (
        <p className="hl-empty" data-testid="vp-refused">{err.code === 'FORBIDDEN_ROLE' ? REFUSED : err.message}</p>
      ) : !s ? (
        <div aria-busy="true" role="status" aria-label="Loading"><Skeleton height={40} /><Skeleton height={120} /><Skeleton height={280} /></div>
      ) : s.numbers.open.n === 0 && !s.contractors.some((c) => c.items.n > 0) ? (
        <p className="hl-empty">{EMPTY}</p>
      ) : (
        (s.portfolio ?? []).map((p, i) => <Project key={p.key || p.name} p={p} s={s} first={i === 0} />)
      )}
    </div>
  );
}
