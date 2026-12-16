// Agent activity (a Dashboard tab): every call the SmartSnagFix agent made in Rovo and every photo the photo reader
// read, newest first. One line each: the item, what the agent did, what came of it, how long it took and what it cost.
// Who asked, the page it cited and the human step that followed are on a tap.
import { useEffect, useState } from 'react';
import type { ActivityRow } from '@app/service/service';
import { costWords, totalsLine, type ActivityTotals } from '@app/core/activity';
import { call } from './api';
import { Icon, type IconName } from './icons';
import { HoldTag, Skeleton } from './ui';

/** What the agent did, in plain words, per action. An action not listed here reads "Answered a question". */
const DID: Record<string, string> = {
  'explain-block': 'Checked if it can close',
  'save-proposal': 'Proposed a fix plan',
  'draft-payer': 'Checked who pays',
  'find-procedure': 'Looked for the procedure',
  'get-procedure': 'Read the procedure',
  'get-snag': 'Read the item',
  'find-contractors': 'Looked for contractors',
  'list-claims': 'Listed the claims to check',
  'bill-statement': 'Read the bill',
  'contractor-scorecard': 'Read the contractor records',
  'draft-local-rules': 'Drafted the local rules',
  'propose-layouts': 'Drafted the unit layouts',
  'read-property-book': 'Read the property book',
  'draft-material-request': 'Drafted a material request',
  'explain-materials': 'Explained the materials',
  'materials-policy': 'Read the materials policy',
  'create-handover-report': 'Wrote the handover record',
  'send-fixer-request': 'Asked fixers for a price',
  'fixer-replies': 'Read the fixer replies',
  'pick-fixer': 'Recorded the fixer picked',
  'comeback-patterns': 'Looked for comeback patterns',
  'graph-patterns': 'Looked for patterns in the decisions',
  'item-thread': 'Read the decision thread',
  'photo-read': 'Read the stored photo reading',
  'photo-look': 'Read the photo',
  'resident-brief': 'Read the resident requests',
  'propose-procedure-change': 'Proposed a procedure change',
  'propose-triage-change': 'Proposed a triage change',
  'vp-brief': 'Wrote the weekly brief',
  'walk-answers': 'Saved the site walk answers',
};
/** "1.4 s"; a call under a tenth of a second says so. Rows kept from before calls were timed have no time. */
export const took = (ms: number | undefined) => (ms === undefined ? '' : ms < 100 ? 'under 0.1 s' : `${(ms / 1000).toFixed(1)} s`);
/** Rules cost nothing; a photo read costs Workers AI neurons (an estimate per call, remote-agent/README.md). */
export const cost = costWords;
/** The outcome leads with the word when the answer was a no or a failure; the summary is the server's own sentence. */
const KIND: Record<ActivityRow['kind'], { tone: string; word: string }> = {
  ok: { tone: '', word: '' },
  refused: { tone: 'open', word: 'Refused: ' },
  error: { tone: 'open', word: 'Failed: ' },
};
const CHECK: Record<NonNullable<ActivityRow['checkpoint']>['state'], { tone: string; icon: IconName }> = {
  approved: { tone: 'verified', icon: 'check' },
  rejected: { tone: 'open', icon: 'x' },
  waiting: { tone: 'fixing', icon: 'clock' },
};
/** The citation chip's face, as on the panel: "MS-WP-03, step 3". The full page title is in the tooltip. */
const chip = (label: string) => {
  const code = /\b[A-Z]{2,}-[A-Z]{2,}-\d+\b/.exec(label)?.[0];
  const step = /, step (\d+)$/.exec(label)?.[1];
  return code ? (step ? `${code}, step ${step}` : code) : label;
};
/** "10 times today", or "4 times since Dec 12" when the oldest of them was before today. */
export const times = (n: number | undefined, since: string | undefined, now = new Date()) =>
  !n || n < 2 ? '' : since && new Date(since).toDateString() !== now.toDateString() ? `${n} times since ${new Date(since).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : `${n} times today`;
const when = (at: string) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function AgentActivity({ refreshKey, onOpenSnag }: { refreshKey: number; onOpenSnag: (issueKey: string, unitId: string) => void }) {
  const [d, setD] = useState<{ rows: ActivityRow[]; max: number; totals?: ActivityTotals } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    call<{ rows: ActivityRow[]; max: number; totals?: ActivityTotals }>('agentActivity').then((r) => (r.ok ? (setD(r.data), setErr(null)) : setErr(r.error.message)));
  }, [refreshKey]);
  if (err) return <p className="hl-err-inline" role="alert"><Icon name="warning" size={14} /> {err}</p>;
  if (!d) return <Skeleton height={20} width="80%" />;
  return (
    <section className="hl-dcard hl-activity" data-testid="agent-activity">
      <h2>Agent activity <span>{d.rows.length}</span></h2>
      {/* The period's totals take the note's place (one block, the calm budget): the kept count is in its tooltip. */}
      {d.totals && d.totals.calls > 0
        ? <p className="hl-activity-total" data-testid="activity-total" title={`Newest first. The last ${d.max} are kept.`}>{totalsLine(d.totals)}</p>
        : <p className="hl-activity-note">What the agent and the photo reader did, newest first. The last {d.max} are kept.</p>}
      {d.rows.length === 0 && <p className="hl-empty"><Icon name="chat" size={14} /> Nothing yet. When someone asks the SmartSnagFix agent in Rovo, each call shows here.</p>}
      <ul className="hl-activity-list">
        {d.rows.map((r, i) => {
          const k = KIND[r.kind];
          const c = r.checkpoint ? CHECK[r.checkpoint.state] : undefined;
          const did = DID[r.action] ?? 'Answered a question';
          return (
            <li key={`${r.at}-${i}`} className={r.kind} data-testid="activity-row" data-kind={r.kind}>
              {/* One line: the item, what the agent did, what came of it, the time and the cost. The rest on a tap. */}
              <details className="hl-activity-more">
                <summary>
                  <span className="key">{r.issueKey ?? 'Site'}</span>
                  <span className="line"><b className="did">{did}.</b> <span className={`out ${k.tone}`} data-testid="activity-outcome">{k.word}{r.summary}</span></span>
                  <span className="meter" data-testid="activity-cost" title={r.sample ? 'A sample time, written when the demo was reset' : undefined}>{[times(r.times, r.since), r.sample && r.ms !== undefined ? `${took(r.ms)} (sample)` : took(r.ms), cost(r.neurons)].filter(Boolean).join(', ')}</span>
                </summary>
                <div className="hl-activity-body">
                  <span className="who">{r.byName}, {when(r.at)}</span>
                  <span className="item">
                    {r.issueKey && r.unitId ? (
                      <button type="button" className="hl-link" onClick={() => onOpenSnag(r.issueKey!, r.unitId!)} aria-label={`Open ${r.issueKey}`}><HoldTag issueKey={r.issueKey} /></button>
                    ) : r.issueKey ? <HoldTag issueKey={r.issueKey} /> : null}
                    {r.citations[0] && (
                      <a className="hl-cite-tag" href={r.citations[0].url} target="_blank" rel="noreferrer" title={r.citations.map((x) => x.label).join('\n')}>
                        <Icon name="doc" size={12} /><span>{chip(r.citations[0].label)}</span>{r.citations.length > 1 && <span className="more">+{r.citations.length - 1}</span>}
                      </a>
                    )}
                  </span>
                  {r.checkpoint && c ? <span className={`hl-tag ${c.tone} check`} data-testid="activity-checkpoint"><Icon name={c.icon} size={12} />{r.checkpoint.text}</span> : null}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
