// The Jira dashboard gadget (hl-vp-gadget): one glance per project for a VP. One sentence says how much of the defect
// allowance (a share of the BOQ estimate) rework has used. Left, a donut of money at stake by trade (rework plus what
// the trade's pay apps hold), each slice labelled beside it. Right, one bar per trade for the median days to sign-off,
// with the target as a line, amber past it, and each trade's came back and proven first time counts. Every number comes
// from getVpSummary's portfolio (src/core/portfolio.ts); the UI only draws them. No building or 3D code is loaded.
// A slice, its label or a bar opens the tower's Contractors lens on that trade's contractor.
import type { CSSProperties, ReactNode } from 'react';
import { openTowerAt } from './api';
import { Skeleton } from './ui';
import { REFUSED, EMPTY, useVpSummary } from './VpView';
import './styles/gadget.css';
import type { ProjectHealth } from '@app/service/vp';

const compact = (n: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
const days = (d: number) => `${d < 10 ? Number(d.toFixed(1)) : Math.round(d)} d`;
/** A share as a percent: one decimal, and "under 0.1%" rather than a 0.0% that reads as nothing. */
const share = (part: number, whole: number) => (part / whole < 0.0005 ? 'under 0.1%' : `${Number(((part / whole) * 100).toFixed(1))}%`);

type Trade = ProjectHealth['trades'][number];
/** Each trade keeps its own hue (tokens --hl-trade-1 to 5) and its place on the ring, whatever its rank. */
const SLOT: Record<string, number> = { Structure: 1, Finishes: 2, Plumbing: 3, Electrical: 4, HVAC: 5 };
const slot = (t: Trade) => SLOT[t.trade] ?? 0;
const open = (t: Trade) => void openTowerAt(t.contractor ? `tab=contractors&pick=${encodeURIComponent(t.contractor)}` : 'tab=contractors');

// The donut's drawing box: wider than tall so the labels beside the ring have room.
const W = 320;
const H = 200;
const R = 62;
const RING = 22;
const C = 2 * Math.PI * R;

/** Money at stake by trade: a donut, one slice per trade with money, labelled beside it; the rest named under it. */
function StakePie({ trades, m }: { trades: Trade[]; m: (n: number) => string }) {
  const at = trades.filter((t) => t.actual + t.held > 0).sort((a, b) => slot(a) - slot(b));
  const none = trades.filter((t) => !(t.actual + t.held > 0));
  const total = at.reduce((n, t) => n + t.actual + t.held, 0);
  const gap = at.length > 1 ? 2 : 0;
  let start = 0;
  const slices = at.map((t) => {
    const len = ((t.actual + t.held) / total) * C;
    const mid = ((start + len / 2) / C) * 2 * Math.PI - Math.PI / 2;
    const s = { t, len, start, mid };
    start += len;
    return s;
  });
  // Each label sits beside the ring on its slice's side, at the slice's height, pushed apart so none overlap.
  const labels = (['left', 'right'] as const).flatMap((side) => {
    const mine = slices.filter((x) => (Math.cos(x.mid) >= 0 ? 'right' : 'left') === side).map((x) => ({ t: x.t, side, y: H / 2 + Math.sin(x.mid) * R })).sort((a, b) => a.y - b.y);
    if (slices.length === 1 && mine[0]) mine[0].y = H / 2;
    for (let i = 1; i < mine.length; i++) mine[i].y = Math.max(mine[i].y, mine[i - 1].y + 40);
    const over = (mine.at(-1)?.y ?? 0) - (H - 20);
    for (const l of mine) l.y = Math.max(20, l.y - Math.max(0, over));
    return mine;
  });
  const words = (t: Trade) => `${t.trade} ${m(t.actual + t.held)}: ${m(t.actual)} rework, ${m(t.held)} held${t.actual > t.allowance ? `, ${m(t.actual - t.allowance)} over its allowance` : ''}`;
  const label = at.length ? `Money at stake by trade, ${m(total)} in all. ${at.map(words).join('. ')}.${none.length ? ` Nothing at stake: ${none.map((t) => t.trade).join(', ')}.` : ''}` : 'Nothing at stake in any trade.';
  return (
    <figure className="hl-pf-pie" data-testid="vp-pf-pie">
      {at.length > 0 ? (
        <div className="hl-pf-pie-box">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
            {slices.map(({ t, len, start: s0 }) => (
              <circle key={t.trade} className={`t${slot(t)}`} cx={W / 2} cy={H / 2} r={R} fill="none" strokeWidth={RING}
                strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`} strokeDashoffset={-s0} transform={`rotate(-90 ${W / 2} ${H / 2})`}
                onClick={() => open(t)} data-testid={`vp-pf-slice-${t.trade}`} />
            ))}
            <text x={W / 2} y={H / 2 - 2} textAnchor="middle" className="sum">{m(total)}</text>
            <text x={W / 2} y={H / 2 + 16} textAnchor="middle" className="cap">at stake</text>
          </svg>
          {labels.map(({ t, side, y }) => (
            <button key={t.trade} type="button" className={`hl-pf-pie-label ${side}`} data-testid={`vp-pf-trade-${t.trade}`} aria-label={`${words(t)}. Show ${t.contractor ?? t.trade} on the tower`}
              style={{ left: `${((W / 2 + (side === 'right' ? 1 : -1) * (R + RING / 2 + 10)) / W) * 100}%`, top: `${(y / H) * 100}%` }} onClick={() => open(t)}>
              <b>{t.trade}</b>
              <span className="mono">{m(t.actual + t.held)}</span>
              {t.actual > t.allowance && <span className="over">+{m(t.actual - t.allowance)} over</span>}
            </button>
          ))}
        </div>
      ) : null}
      {none.length > 0 && <figcaption className="hl-pf-none" data-testid="vp-pf-none">Nothing at stake: {none.map((t) => t.trade).join(', ')}</figcaption>}
    </figure>
  );
}

/** Median days to sign-off, one bar per trade, the target a line; past the target the bar turns amber. */
function DaysBars({ trades }: { trades: Trade[] }) {
  const target = trades[0]?.targetDays ?? 0;
  const scale = Math.max(target, ...trades.map((t) => t.medianDays ?? 0)) * 1.15 || 1;
  const n = (d: number) => Math.min(100, (d / scale) * 100);
  const x = (d: number) => `${n(d)}%`;
  const summary = `Median days to sign-off by trade, target ${target} days. ${trades.map((t) => (t.medianDays === undefined ? `${t.trade} no items yet` : `${t.trade} ${days(t.medianDays)}`)).join(', ')}.`;
  return (
    <div className="hl-pf-days" data-testid="vp-pf-days" role="group" aria-label={summary}>
      <div className="hl-pf-days-head" aria-hidden="true"><span /><span className="plot"><span className="tlabel" style={{ left: x(target) }}>target {target} d</span></span></div>
      <ul style={{ '--t': n(target) / 100 } as CSSProperties}>
        <li className="tline" aria-hidden="true" />
        {trades.map((t) => {
          const d = t.medianDays;
          return (
            <li key={t.trade}>
              <button type="button" className="hl-pf-dayrow" data-testid={`vp-pf-days-${t.trade}`} onClick={() => open(t)}
                aria-label={`${t.trade}: ${d === undefined ? 'no items yet' : `${days(d)} to sign-off, target ${target} d`}${t.comebacks ? `, ${t.comebacks} came back` : ''}${t.provenFirstTime ? `, ${t.provenFirstTime} proven first time` : ''}. Show ${t.contractor ?? t.trade} on the tower`}>
                <span className="trade">{t.trade}</span>
                <span className="plot">
                  <svg width="100%" height="12" aria-hidden="true">
                    {d !== undefined && <rect x="0" y="0" height="12" rx="2" width={x(Math.min(d, target))} className="in" />}
                    {d !== undefined && d > target && <rect x={x(target)} y="0" height="12" width={`${n(d) - n(target)}%`} className="late" />}
                  </svg>
                  <span className="val mono" style={{ left: `calc(${x(d ?? 0)} + 6px)` }}>{d === undefined ? 'no items yet' : days(d)}</span>
                </span>
                <span className="rec">
                  {t.comebacks > 0 && <span className="back">{t.comebacks} came back</span>}
                  {t.provenFirstTime > 0 && <span className="first">{t.provenFirstTime} proven first time</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Project({ p, currency, found, tower }: { p: ProjectHealth; currency: string; found: number; /** Open the tower, beside the first project's sentence. */ tower?: ReactNode }) {
  const m = (n: number) => compact(n, currency);
  const e = p.estimate;
  return (
    <section className="hl-pf" aria-labelledby={`pf-${p.key}`} data-testid={`vp-pf-${p.key}`}>
      <div className="hl-pf-head">
        <p className="hl-pf-lead" id={`pf-${p.key}`} data-testid="vp-pf-estimate">
          {!(e.total > 0)
            ? `${p.name} has no schedule of values yet, so there is no estimate to measure against.`
            : e.allowance > 0
              ? `${p.name} has used ${m(e.used)} of its ${m(e.allowance)} defect allowance (${share(e.used, e.allowance)}), set at ${e.pct}% of the ${m(e.total)} estimate.`
              : `${p.name} has used ${m(e.used)} on rework, with no defect allowance set against the ${m(e.total)} estimate.`}
        </p>
        {tower}
      </div>
      <div className="hl-pf-charts">
        <StakePie trades={p.trades} m={m} />
        <DaysBars trades={p.trades} />
      </div>
      <p className="hl-pf-saved" data-testid="vp-pf-saved">
        <span className="lead">Saved</span>
        <span><b className="mono">{m(p.saved.held)}</b> held</span>
        <span><b className="mono">{m(p.saved.retainageKept)}</b> retainage kept</span>
        <span><b className="mono">{m(p.saved.backCharges)}</b> back charges</span>
        {found > 0 && <button type="button" className="hl-link rules" data-testid="vp-pf-rules" onClick={() => void openTowerAt('tab=vp')}>{found} found by rules</button>}
      </p>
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
        <div aria-busy="true" role="status" aria-label="Loading"><Skeleton height={40} /><Skeleton height={240} /></div>
      ) : s.numbers.open.n === 0 && !s.contractors.some((c) => c.items.n > 0) ? (
        <p className="hl-empty">{EMPTY}</p>
      ) : (
        (s.portfolio ?? []).map((p, i) => (
          <Project key={p.key || p.name} p={p} currency={s.currency} found={s.discrepancies.length}
            tower={i === 0 ? <button type="button" className="hl-link hl-pf-tower" data-testid="vp-gadget-tower" onClick={() => void openTowerAt('')}>Open the tower</button> : undefined} />
        ))
      )}
    </div>
  );
}
