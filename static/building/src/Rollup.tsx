// One contractor's roll-up under its row on the Rework list. The row above already draws the record (RecordBar), so
// this adds only what the row cannot: the buildings rail, each failed step as a red rail cell with the items that came
// back there, and the causes and who pays as chips. Counted by the service; this only draws it. Never a rank.
import type { Rollup as Data } from '@app/core/vpTypes';
import { Icon } from './icons';
import { PAYER_WORDS, barPct, causeWord } from './vpMath';
import { Keys } from './VpView';
import './styles/planrail.css';

export default function Rollup({ r, id, onKey }: { r: Data; id?: string; onKey: (issueKey: string) => void }) {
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
      {/* Each failed step as the procedure rail's red cell: its number, how many came back, the items under it. */}
      {r.byStep.length > 0 && (
        <ol className="hl-planrail-cells hl-rollup-rail" aria-label="Came back by failed step">
          {r.byStep.map((s) => (
            <li key={`${s.procedureId}-${s.stepNo}`} className="back" data-testid={`rollup-step-${s.procedureId}-${s.stepNo}`} aria-label={`${s.procedureId} step ${s.stepNo}, ${s.stepName}: ${s.keys.length} came back`}>
              <span className="cell" aria-hidden="true"><b>{s.stepNo}</b><Icon name="repeat" size={20} /><span className="came">x{s.keys.length}</span></span>
              <span className="name" aria-hidden="true">{s.procedureId}, {s.stepName}</span>
              <Keys keys={s.keys} onKey={onKey} />
            </li>
          ))}
        </ol>
      )}
      {(r.causes.length > 0 || r.payers.length > 0) && (
        <p className="hl-rollup-chips">
          {r.causes.map((c) => <span key={c.cause} className="hl-flag" title={c.keys.join(', ')}>{causeWord(c.cause)} {c.keys.length}</span>)}
          {/* Who pays: confirmed is decided (green), a draft waits on the billing engineer (ochre). */}
          {r.payers.map((p) => (
            <span key={`${p.kind}-${p.status}`} className={`hl-flag hl-payer-chip ${p.status === 'confirmed' ? 'done' : 'wait'}`} title={p.keys.join(', ')}>
              {PAYER_WORDS[p.kind] ?? p.kind}, {p.status} {p.keys.length}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
