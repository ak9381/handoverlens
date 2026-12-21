// The Jira dashboard gadget (hl-vp-gadget): one glance per project for a VP. The estimate is the BOQ, the defect
// allowance a share of it; per trade, rework dollars against its part of the allowance and days to sign-off against
// the service target, as bars with a mark. Then what the pay apps saved. Every number comes from getVpSummary's
// portfolio (src/core/portfolio.ts); nothing here counts. It loads none of the building or 3D code. A trade row opens
// the tower's Contractors lens on its contractor; the rules link opens the Rework lens.
import { openTowerAt } from './api';
import { Skeleton } from './ui';
import { Icon } from './icons';
import { REFUSED, EMPTY, useVpSummary } from './VpView';
import type { ProjectHealth } from '@app/service/vp';

const compact = (n: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
const days = (d: number) => `${d < 10 ? Number(d.toFixed(1)) : Math.round(d)} ${d === 1 ? 'day' : 'days'}`;

/** A bar against a limit: filled to `value`, the limit a tick, the part past it red. The scale leaves room past the tick. */
function MarkBar({ value, limit, label, testid }: { value: number; limit: number; label: string; testid?: string }) {
  const scale = Math.max(value, limit * 1.25, 1e-9);
  const pct = (n: number) => `${Math.min(100, (n / scale) * 100)}%`;
  const over = value > limit;
  return (
    <span className={`hl-pf-bar${over ? ' over' : ''}`} role="img" aria-label={label} data-testid={testid}>
      <i className="fill" style={{ width: pct(over ? limit : value), minWidth: value > 0 ? 2 : 0 }} />
      {over && <i className="past" style={{ left: pct(limit), width: `calc(${pct(value)} - ${pct(limit)})` }} />}
      {limit > 0 && <b className="mark" style={{ left: pct(limit) }} />}
    </span>
  );
}

function Project({ p, currency, found }: { p: ProjectHealth; currency: string; found: number }) {
  const m = (n: number) => compact(n, currency);
  const e = p.estimate;
  return (
    <section className="hl-pf" aria-labelledby={`pf-${p.key}`} data-testid={`vp-pf-${p.key}`}>
      <div className="hl-pf-head">
        <h3 id={`pf-${p.key}`}>{p.name}</h3>
        {e.total > 0 ? (
          <span className="hl-pf-sum" data-testid="vp-pf-estimate">
            <span><b className="mono">{m(e.total)}</b> estimate</span>
            <span><b className="mono">{m(e.allowance)}</b> defect allowance at {e.pct}%</span>
            <span><b className="mono">{m(e.used)}</b> used on rework</span>
          </span>
        ) : (
          <span className="hl-pf-sum">Add a schedule of values to see the estimate.</span>
        )}
      </div>
      {e.total > 0 && <MarkBar value={e.used} limit={e.allowance} testid="vp-pf-used" label={`Rework used ${m(e.used)} of the ${m(e.allowance)} defect allowance`} />}
      <ul className="hl-pf-trades">
        {p.trades.map((t) => {
          const record = t.comebacks ? `${t.comebacks} came back` : t.provenFirstTime ? `${t.provenFirstTime} proven first time` : '';
          return (
            <li key={t.trade}>
              <button type="button" className="hl-pf-row" data-testid={`vp-pf-trade-${t.trade}`} onClick={() => void openTowerAt(t.contractor ? `tab=contractors&pick=${encodeURIComponent(t.contractor)}` : 'tab=contractors')}>
                <span className="trade">{t.trade}</span>
                <span className="cell">
                  <MarkBar value={t.actual} limit={t.allowance} label={`${t.trade} rework ${m(t.actual)} against its ${m(t.allowance)} allowance`} />
                  <span className="mono">{m(t.actual)} of {m(t.allowance)} allowance</span>
                </span>
                <span className="cell">
                  {t.medianDays !== undefined ? (
                    <>
                      <MarkBar value={t.medianDays} limit={t.targetDays} label={`${t.trade} items take ${days(t.medianDays)} to sign-off, target ${days(t.targetDays)}`} />
                      <span className="mono">{days(t.medianDays)}, target {t.targetDays}</span>
                    </>
                  ) : (
                    <span className="none">No items yet</span>
                  )}
                </span>
                <span className={`rec${t.comebacks ? ' back' : ''}`}>{record}</span>
                <Icon name="chevron" size={14} className="go" />
                <span className="hl-sr" data-sr>Show {t.contractor ?? t.trade} on the tower</span>
              </button>
            </li>
          );
        })}
      </ul>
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
        <div aria-busy="true" role="status" aria-label="Loading"><Skeleton height={40} /><Skeleton height={28} lines={5} /></div>
      ) : s.numbers.open.n === 0 && !s.contractors.some((c) => c.items.n > 0) ? (
        <p className="hl-empty">{EMPTY}</p>
      ) : (
        <>
          <p className="hl-vp-gadget-head"><span className="sub">Rework against the defect allowance, by trade</span> <button type="button" className="hl-link" data-testid="vp-gadget-tower" onClick={() => void openTowerAt('')}>Open the tower</button></p>
          {(s.portfolio ?? []).map((p) => <Project key={p.key || p.name} p={p} currency={s.currency} found={s.discrepancies.length} />)}
        </>
      )}
    </div>
  );
}
