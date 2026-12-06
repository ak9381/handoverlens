// Contractor view: my queue for one company, sorted by due date, with the step-recording flow.
import { useCallback, useEffect, useState } from 'react';
import type { ContractorQueue as Queue, QueueItem } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import Chain from './Chain';
import { ErrorMsg, Spinner } from './ui';

const SECTIONS: { key: QueueItem['bucket']; title: string; empty: string }[] = [
  { key: 'redo', title: 'Needs redo', empty: 'Nothing rejected. Good work.' },
  { key: 'todo', title: 'To do', empty: 'Nothing waiting on you right now.' },
  { key: 'waiting', title: 'Waiting on the site team', empty: 'Nothing waiting on others.' },
  { key: 'done', title: 'Done', empty: 'Nothing signed off yet.' },
];

export default function ContractorQueue({ company }: { company?: string }) {
  const [q, setQ] = useState<Queue | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(location.search).get('snag'));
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
  if (!q) return <Spinner />;
  const count = (b: QueueItem['bucket']) => q.items.filter((i) => i.bucket === b).length;
  const overdue = q.items.filter((i) => i.overdue).length;
  return (
    <div className="hl-cq" data-testid="contractor-queue">
      <div className="hl-cq-list">
        <div className="hl-kicker">My queue</div>
        <h1 className="hl-serif-title">{company || q.company || 'No company'}</h1>
        <div className="hl-cq-sub">Only punch items on your work orders are shown. Record each step with a photo; the repair procedure step is cited on every card.</div>
        <div className="hl-kpis small">
          <div className="hl-kpi open"><b>{count('redo')}</b><span>Needs redo</span></div>
          <div className="hl-kpi fixing"><b>{count('todo')}</b><span>To do</span></div>
          <div className="hl-kpi"><b>{count('waiting')}</b><span>Waiting</span></div>
          <div className={`hl-kpi ${overdue ? 'open' : ''}`}><b>{overdue}</b><span>Overdue</span></div>
        </div>
        {SECTIONS.filter((s) => s.key !== 'done' || showDone || count('done') === 0).map((s) => {
          const items = q.items.filter((i) => i.bucket === s.key);
          return (
            <section key={s.key} className="hl-cq-section" data-testid={`queue-${s.key}`}>
              <h2>{s.title} <span>{items.length}</span></h2>
              {items.length === 0 && <div className="hl-cq-empty">{s.empty}</div>}
              {items.map((i) => (
                <button key={i.issueKey} className={`hl-qcard ${i.bucket} ${open === i.issueKey ? 'active' : ''}`} data-testid={`qcard-${i.issueKey}`} onClick={() => setOpen(i.issueKey)}>
                  <div className="hl-spread">
                    <b>{i.issueKey} · flat {i.unitId.split('-')[2]}, {i.room}</b>
                    <span className={`hl-due ${i.overdue ? 'late' : i.daysLeft <= 7 && i.bucket !== 'done' ? 'soon' : ''}`}>
                      {i.bucket === 'done' ? i.next : i.overdue ? `${-i.daysLeft}d overdue` : `due ${fmtDate(i.dueAt)}`}
                    </span>
                  </div>
                  <div className="raw">{i.rawText}</div>
                  {i.bucket !== 'done' && <div className="next">{i.next}</div>}
                  <div className="meta">
                    {i.stagesTotal > 0 && (
                      <span className="hl-progress" aria-label={`${i.stagesDone} of ${i.stagesTotal} steps verified`}>
                        <i style={{ width: `${(i.stagesDone / i.stagesTotal) * 100}%` }} />
                      </span>
                    )}
                    <span>{i.stagesTotal ? `${i.stagesDone}/${i.stagesTotal} steps` : i.stateLabel}</span>
                    {i.citation && <span>· {i.citation}</span>}
                    {i.source === 'tenant' && <span className="hl-loz information">Owner report</span>}
                  </div>
                </button>
              ))}
            </section>
          );
        })}
        {count('done') > 0 && (
          <button className="hl-btn subtle" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide done' : `Show done (${count('done')})`}</button>
        )}
      </div>
      {open && (
        <aside className="hl-drawer hl-cq-drawer" aria-label="Fix chain">
          <div className="hl-spread" style={{ padding: '12px 20px', borderBottom: '1px solid var(--hl-border)' }}>
            <button className="hl-btn subtle" onClick={() => setOpen(null)} data-testid="back-to-queue">‹ Queue</button>
            <span className="hl-label" style={{ margin: 0 }}>Fix chain</span>
          </div>
          <div className="hl-drawer-body">
            <Chain issueKey={open} onChanged={load} roles={['contractor']} defaultTab="record" />
          </div>
        </aside>
      )}
    </div>
  );
}
