// Severity: QA's pick on a punch item (Cosmetic, Standard, Urgent), and the filter on the tower and unit list. Cosmetic
// only suggests the quick fix; QA confirms it here. A plain segmented control, no pills (owner bans).
import type { Snag } from '@app/core/types';
import { SEVERITIES, SEVERITY_WORDS, severityOf, suggestsQuickFix, type Severity } from '@app/core/severity';
import './styles/severity.css';

type Act = (name: string, p: any, success?: string) => Promise<any>;

/** The three choices on one item. recorded: steps are on record (the lane is fixed then). */
export function SeverityPick({ snag, busy, act, recorded }: { snag: Snag; busy: boolean; act: Act; recorded?: boolean }) {
  const shown = snag.severity ? severityOf(snag) : undefined;
  // An urgent item or a hazard stays Urgent (the server refuses less), so the other two are not offered.
  const locked = severityOf(snag) === 'urgent';
  const suggest = suggestsQuickFix(snag) && !recorded;
  return (
    <div className="hl-sev" data-testid="severity">
      <span className="hl-sev-label" id={`sev-${snag.issueKey}`}>Severity</span>
      <div className="hl-segctl" role="group" aria-labelledby={`sev-${snag.issueKey}`}>
        {SEVERITIES.map((s) => (
          <button key={s} type="button" aria-pressed={shown === s} disabled={busy || (locked && s !== 'urgent')} data-testid={`severity-${s}`} onClick={() => shown !== s && act('setSeverity', { severity: s }, `Severity set to ${SEVERITY_WORDS[s]}.`)}>
            {SEVERITY_WORDS[s]}
          </button>
        ))}
      </div>
      {suggest && (
        <p className="hl-sev-hint" data-testid="quickfix-suggest">
          <span>Cosmetic: a quick fix may do.</span>
          <button type="button" className="hl-btn" disabled={busy} data-testid="quickfix-use" onClick={() => act('setLane', { lane: 'quick', reason: 'Cosmetic: QA chose the quick fix' }, 'Moved to a quick fix.')}>Use the quick fix</button>
        </p>
      )}
    </div>
  );
}

export type SeverityFilterValue = 'all' | Severity;

/** Filter for the tower and the unit list: every item, or one severity. */
export function SeverityFilter({ value, onChange }: { value: SeverityFilterValue; onChange: (v: SeverityFilterValue) => void }) {
  const opts: SeverityFilterValue[] = ['all', ...SEVERITIES];
  return (
    <div className="hl-segctl hl-sev-filter" role="group" aria-label="Show items by severity" data-testid="severity-filter">
      {opts.map((o) => (
        <button key={o} type="button" aria-pressed={value === o} data-testid={`sevf-${o}`} onClick={() => onChange(o)}>
          {o === 'all' ? 'All' : SEVERITY_WORDS[o]}
        </button>
      ))}
    </div>
  );
}

/** Keeps the items of one severity (none set counts as Standard). */
export const severityKeep = (v: SeverityFilterValue) => (s: { severity?: Severity; urgent?: boolean; rawText?: string }) => v === 'all' || severityOf(s) === v;
