// Agent activity (a Dashboard tab): every call the SmartSnagFix agent made in Rovo, newest first. Each row says what
// came back, on which punch item, the page it cited, and the human step that followed (an engineer approves or not).
import { useEffect, useState } from 'react';
import type { ActivityRow } from '@app/service/service';
import { call } from './api';
import { Icon, type IconName } from './icons';
import { HoldTag, Skeleton } from './ui';

const KIND: Record<ActivityRow['kind'], { tone: string; icon: IconName; word: string }> = {
  ok: { tone: 'none', icon: 'chat', word: 'Answered' },
  refused: { tone: 'open', icon: 'x', word: 'Refused' },
  error: { tone: 'open', icon: 'warning', word: 'Error' },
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
const when = (at: string) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function AgentActivity({ refreshKey, onOpenSnag }: { refreshKey: number; onOpenSnag: (issueKey: string, unitId: string) => void }) {
  const [d, setD] = useState<{ rows: ActivityRow[]; max: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    call<{ rows: ActivityRow[]; max: number }>('agentActivity').then((r) => (r.ok ? (setD(r.data), setErr(null)) : setErr(r.error.message)));
  }, [refreshKey]);
  if (err) return <p className="hl-err-inline" role="alert"><Icon name="warning" size={14} /> {err}</p>;
  if (!d) return <Skeleton height={20} width="80%" />;
  return (
    <section className="hl-dcard hl-activity" data-testid="agent-activity">
      <h2>Agent activity <span>{d.rows.length}</span></h2>
      <p className="hl-activity-note">Each call the SmartSnagFix agent made in Rovo, newest first. The last {d.max} are kept.</p>
      {d.rows.length === 0 && <p className="hl-empty"><Icon name="chat" size={14} /> Nothing yet. When someone asks the SmartSnagFix agent in Rovo, each call shows here.</p>}
      <ul className="hl-activity-list">
        {d.rows.map((r, i) => {
          const k = KIND[r.kind];
          const c = r.checkpoint ? CHECK[r.checkpoint.state] : undefined;
          return (
            <li key={`${r.at}-${i}`} className={r.kind} data-testid="activity-row" data-kind={r.kind}>
              {/* The action and who and when at sight; what came back, the item, the page and the checkpoint on a tap. */}
              <details className="hl-activity-more">
                <summary>
                  <span className={`hl-tag ${k.tone} kind`}><Icon name={k.icon} size={12} />{k.word}</span>
                  <code className="act">{r.action}</code>
                  <span className="who">{r.byName}, {when(r.at)}</span>
                </summary>
                <div className="hl-activity-body">
                  <span className="what">{r.summary}</span>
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
