// One contractor's roll-up under its row on the VP tab: counts, comebacks by failed step, causes, who pays and money
// held, every part with its punch items. Counted by the service; this only draws it. Never a rank or a verdict.
import type { Rollup as Data } from '@app/core/vpTypes';
import { PAYER_WORDS, barPct, causeWord } from './vpMath';
import { Keys } from './VpView';

export default function Rollup({ r, id, onKey }: { r: Data; id?: string; onKey: (issueKey: string) => void }) {
  const max = Math.max(0, ...r.byStep.map((s) => s.keys.length));
  return (
    <div className="hl-rollup" id={id} data-testid={`rollup-${r.woIds[0]}`}>
      <p className="hl-rollup-head">{r.contractor}, {r.trade}, <span className="mono">{r.woIds.join(', ')}</span></p>
      {/* One rail across buildings: a segment per building as long as its items, its comebacks in red at the end. */}
      {r.buildings && r.buildings.length > 0 && (
        <div className="hl-rollup-bldgs" role="img" data-testid={`rollup-buildings-${r.woIds[0]}`}
          aria-label={`Across buildings: ${r.buildings.map((b) => `building ${b.building}, ${b.items.length} items, ${b.comebacks.length} came back`).join('; ')}`}>
          {r.buildings.map((b) => (
            <span key={b.building} className="seg" style={{ flexGrow: Math.max(1, b.items.length) }} aria-hidden="true">
              <i className="bar"><i className="back" style={{ width: `${barPct(b.comebacks.length, Math.max(b.items.length, b.comebacks.length))}%` }} /></i>
              <b>Building {b.building}</b><span className="mono">{b.items.length}{b.comebacks.length > 0 && <>, <span className="n-back">{b.comebacks.length} back</span></>}</span>
            </span>
          ))}
        </div>
      )}
      <div className="hl-kpis strip hl-vp-strip small">
        <div className="hl-kpi"><b>{r.items.text}</b><span>items</span></div>
        <div className="hl-kpi"><b>{r.closed.text}</b><span>closed</span></div>
        <div className="hl-kpi"><b>{r.provenFirstTime.text}</b><span>proven first time</span></div>
        <div className="hl-kpi"><b>{r.comebacks.text}</b><span>comebacks</span></div>
        <div className="hl-kpi"><b>{r.held.text}</b><span>held on pay apps{r.held.recommended ? ' (recommended)' : ''}</span></div>
      </div>
      <h4>Comebacks by failed step</h4>
      {r.byStep.length ? (
        <ul className="hl-rollup-steps">
          {r.byStep.map((s) => (
            <li key={`${s.procedureId}-${s.stepNo}`} data-testid={`rollup-step-${s.procedureId}-${s.stepNo}`}>
              <span className="step mono">{s.procedureId} step {s.stepNo}</span>
              <span className="name">{s.stepName}</span>
              <span className="bar" role="img" aria-label={`${s.keys.length} came back at this step`}><i style={{ width: `${barPct(s.keys.length, max)}%` }} /></span>
              <Keys keys={s.keys} onKey={onKey} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="hl-rollup-none">No comebacks so far.</p>
      )}
      <dl className="hl-rollup-facts">
        <dt>Cause</dt>
        <dd>
          {r.causes.length
            ? r.causes.map((c, i) => (
                <span key={c.cause}>
                  {i > 0 && ', '}
                  {causeWord(c.cause)} {c.keys.length}
                  {c.keys.length <= 2 && <> <Keys keys={c.keys} onKey={onKey} /></>}
                </span>
              ))
            : 'none recorded'}
        </dd>
        <dt>Who pays</dt>
        <dd>
          {r.payers.length
            ? r.payers.map((p) => (
                <span key={`${p.kind}-${p.status}`} className="hl-rollup-payer">
                  {PAYER_WORDS[p.kind] ?? p.kind}, {p.status} <Keys keys={p.keys} onKey={onKey} />
                </span>
              ))
            : 'nothing drafted'}
        </dd>
        <dt>Held</dt>
        <dd>
          <b className="mono">{r.held.text}</b>
          {r.held.recommended ? ' recommended' : ''}
          {r.held.sources.length > 0 && <span className="src">, {r.held.sources.join(', ')}</span>}
        </dd>
      </dl>
    </div>
  );
}
