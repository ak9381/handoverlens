// Contractor view: my queue for one company, sorted by due date, with the step-recording flow.
import { useCallback, useEffect, useState } from 'react';
import type { ContractorQueue as Queue, QueueItem } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { statusWord } from '@app/core/state';
import { call } from './api';
import Chain from './Chain';
import { ErrorMsg, HoldTag, Skeleton } from './ui';
import { MiniRail, type RailKind } from './viz';
import { useSnagUrl } from './snagUrl';
import { Icon } from './icons';

const SECTIONS: { key: QueueItem['bucket']; title: string; empty: string }[] = [
  { key: 'redo', title: 'Needs redo', empty: 'Nothing sent back. Good.' },
  { key: 'todo', title: 'To do', empty: 'Nothing to record right now.' },
  { key: 'waiting', title: 'Waiting on the site team', empty: 'Nothing waiting on the site team.' },
  { key: 'done', title: 'Done', empty: 'Proven punch items show here.' },
];

/** The server's "stage" wording, in the UI's words. */
const stepWords = (s: string) => s.replace(/\bstage\b/g, 'step').replace(/\bStage\b/g, 'Step');

/** The queue card's one button: "Record step 3", "Redo step 5", "Record the cause". Null when it's not the contractor's move. */
function goLabel(next: string): string | null {
  const m = /^(Record|Redo) stage (\d+)/.exec(next);
  if (m) return `${m[1]} step ${m[2]}`;
  if (/record the cause|returned the cause/i.test(next)) return 'Record the cause';
  return null;
}

/**
 * The row's rail: the proven steps in green, then the step this crew records next (ringed) or redoes (red).
 * The queue only knows the count, so the steps in between stay empty.
 */
function railKinds(i: QueueItem): RailKind[] {
  const m = /^(Record|Redo) stage (\d+)/.exec(i.next);
  const at = m && i.bucket !== 'done' && i.bucket !== 'waiting' ? Number(m[2]) - 1 : -1;
  return Array.from({ length: i.stagesTotal }, (_, n) => (n < i.stagesDone ? 'done' : n === at ? (m![1] === 'Redo' ? 'rejected' : 'next') : 'locked'));
}

const unitLabel = (unitId: string) => `Unit ${unitId.split('-')[2] ?? unitId}`;

/** While the queue loads: the title, the counts and three rows, in the shape they will take. */
function QueueSkeleton() {
  return (
    <div className="hl-cq" data-testid="contractor-queue-loading" aria-busy="true">
      <div className="hl-cq-list">
        <span className="hl-sr" role="status" aria-label="Loading" />
        <Skeleton width="60%" height={28} />
        <Skeleton height={56} className="hl-cq-skel" />
        {[0, 1, 2].map((n) => <Skeleton key={n} height={112} className="hl-cq-skel" />)}
      </div>
    </div>
  );
}

export default function ContractorQueue({ company }: { company?: string }) {
  const [q, setQ] = useState<Queue | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(location.search).get('snag'));
  useSnagUrl(open, setOpen);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    const r = await call<Queue>('contractorQueue');
    if (r.ok) setQ(r.data);
    else setErr(r.error.message);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!q) return <QueueSkeleton />;
  const count = (b: QueueItem['bucket']) => q.items.filter((i) => i.bucket === b).length;
  const overdue = q.items.filter((i) => i.overdue).length;
  const stats: { n: number; word: string; alarm?: boolean }[] = [
    { n: count('redo'), word: 'redo', alarm: true },
    { n: count('todo'), word: 'to do' },
    { n: count('waiting'), word: 'waiting' },
    { n: overdue, word: 'overdue', alarm: true },
  ];
  return (
    <div className="hl-cq" data-testid="contractor-queue">
      <div className="hl-cq-list">
        <h1 className="hl-cq-title">{company || q.company || 'No company'}</h1>
        <dl className="hl-cq-stats" aria-label="My queue">
          {stats.map((s) => (
            <div key={s.word} className={s.alarm && s.n > 0 ? 'alarm' : ''}>
              <dt>{s.word}</dt>
              <dd>{s.n}</dd>
            </div>
          ))}
        </dl>
        {q.items.length === 0 && <p className="hl-cq-empty">No punch items for this company yet. New ones show here as soon as the site team assigns them.</p>}
        {SECTIONS.filter((s) => count(s.key) > 0 && (s.key !== 'done' || showDone)).map((s) => {
          // Crews work unit by unit: group the list by unit, overdue units first.
          const items = q.items.filter((i) => i.bucket === s.key).sort((a, b) => a.unitId.localeCompare(b.unitId) || a.dueAt.localeCompare(b.dueAt));
          const units = [...new Set(items.map((i) => i.unitId))];
          return (
            <section key={s.key} className="hl-cq-section" data-testid={`queue-${s.key}`}>
              <h2>{s.title} <span>{items.length}</span></h2>
              {units.map((u) => (
                <div key={u} className="hl-cq-group">
                  <h3 className="hl-cq-unit">{unitLabel(u)}</h3>
                  {items.filter((i) => i.unitId === u).map((i) => {
                    const go = i.bucket === 'todo' || i.bucket === 'redo' ? goLabel(i.next) : null;
                    return (
                      <button key={i.issueKey} className={`hl-qcard ${i.bucket} ${open === i.issueKey ? 'active' : ''}`} data-testid={`qcard-${i.issueKey}`} onClick={() => setOpen(i.issueKey)}>
                        <span className="hl-qhead">
                          <b>{i.room}</b>
                          <HoldTag issueKey={i.issueKey} proven={i.bucket === 'done'} />
                          <span className={`hl-due ${i.overdue ? 'late' : i.daysLeft <= 7 && i.bucket !== 'done' ? 'soon' : ''}`}>
                            {i.bucket === 'done' ? i.next : i.overdue ? `${-i.daysLeft}d overdue` : `due ${fmtDate(i.dueAt)}`}
                          </span>
                        </span>
                        {(i.bucket === 'waiting' || (i.bucket !== 'done' && (!go || /returned/.test(i.next)))) && <span className="hl-qwait">{stepWords(i.next)}</span>}
                        <span className="hl-qmeta">
                          {i.stagesTotal > 0 && <MiniRail kinds={railKinds(i)} label={`${i.stagesDone} of ${i.stagesTotal} steps proven`} />}
                          <span>{i.stagesTotal ? `${i.stagesDone}/${i.stagesTotal} steps` : statusWord(i.state)}</span>
                          {i.source === 'tenant' && <span className="hl-loz information">Owner report</span>}
                        </span>
                        {go && <span className="hl-qgo">{go} <Icon name="chevron" size={16} /></span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </section>
          );
        })}
        {count('done') > 0 && (
          <button className="hl-btn subtle hl-cq-more" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide done' : `Show done (${count('done')})`}</button>
        )}
      </div>
      {open && (
        <aside className="hl-drawer hl-cq-drawer" aria-label="Fix chain">
          <div className="hl-cq-back">
            <button className="hl-btn subtle" onClick={() => setOpen(null)} data-testid="back-to-queue">‹ Queue</button>
          </div>
          <div className="hl-drawer-body">
            <Chain issueKey={open} onChanged={load} roles={['contractor']} />
          </div>
        </aside>
      )}
    </div>
  );
}
