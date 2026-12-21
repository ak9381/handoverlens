// Contractor view: my queue for one company, sorted by due date, with the step-recording flow.
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { ContractorQueue as Queue, QueueItem } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { statusWord } from '@app/core/state';
import { call, useAfterWrite } from './api';
// The punch item opens from the queue: its code loads then, not with the queue.
const Chain = lazy(() => import('./Chain'));
import { ErrorMsg, HoldTag, Skeleton } from './ui';
import { MiniRail } from './viz';
import { useSnagUrl } from './snagUrl';
import { Icon } from './icons';
import RowThumb, { overdueWords } from './Rows';
import { ClipRow } from './Clip';
import { ContextTower } from './TowerBoard';
import { DONE_STATES } from '@app/core/state';
import { QueueLaborAsks, useQueueLaborAsks } from './LaborEvidence';
import { JobMoneyLine, useCrewMoney } from './CrewMoney';
import CrewRecord from './CrewRecord';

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
  const m = /^(Record|Redo) (?:stage|step) (\d+)/.exec(next);
  if (m) return `${m[1]} step ${m[2]}`;
  if (/record the cause|returned the cause/i.test(next)) return 'Record the cause';
  if (/^Waiting on the contractor to after photo/.test(next)) return 'Take the after photo';
  return null;
}

/**
 * The server files a quick fix that waits on this crew's after photo under "waiting". It is the crew's move, so it
 * shows under To do: the folded waiting line holds only what waits on the site team.
 */
const sectionOf = (i: QueueItem): QueueItem['bucket'] => (i.bucket === 'waiting' && /^Waiting on the contractor\b/.test(i.next) ? 'todo' : i.bucket);

/**
 * The row's rail: the proven steps in green, then the step this crew records next (ringed) or redoes (red).
 * The queue only knows the count, so the steps in between stay empty.
 */

const unitLabel = (unitId: string) => `Unit ${unitId.split('-')[2] ?? unitId}`;

/** While the queue loads: the title and three rows, in the shape they will take. */
function QueueSkeleton() {
  return (
    <div className="hl-cq" data-testid="contractor-queue-loading" aria-busy="true">
      <div className="hl-cq-list">
        <span className="hl-sr" data-sr role="status" aria-label="Loading" />
        <Skeleton width="60%" height={28} />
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
  // Waiting and Done have nothing to do: each folds to one line until asked for.
  const [shown, setShown] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const r = await call<Queue>('contractorQueue');
    if (r.ok) setQ(r.data);
    else setErr(r.error.message);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useAfterWrite(load);
  // Held money sits on its job: read after the queue (it never holds the list up), again whenever the queue reloads.
  const jobs = useCrewMoney(q);
  // Crew evidence asks sit on their job too (the first job of that day in this queue), not in a box under the list.
  const labor = useQueueLaborAsks(q);

  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!q) return <QueueSkeleton />;
  const count = (b: QueueItem['bucket']) => q.items.filter((i) => sectionOf(i) === b).length;
  const keys = new Set(q.items.map((i) => i.issueKey));
  const openAsks = (labor.days ?? []).filter((a) => a.state !== 'clear');
  const askJob = (a: (typeof openAsks)[number]) => a.issueKeys.find((k) => keys.has(k));
  const asksOn = (k: string) => openAsks.filter((a) => askJob(a) === k);
  // Held money is never folded away: a job that holds money shows in its section even while the section is folded.
  const holds = (i: QueueItem) => !!jobs?.[i.issueKey] || asksOn(i.issueKey).length > 0;
  // One filled button: the most overdue job the crew can act on (urgent first). The rest stay outlined.
  const lead = q.items
    .filter((i) => (sectionOf(i) === 'todo' || i.bucket === 'redo') && goLabel(i.next))
    .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.daysLeft - b.daysLeft)[0]?.issueKey;
  return (
    <div className="hl-cq" data-testid="contractor-queue">
      <div className="hl-cq-list">
        <h1 className="hl-cq-title">{company || q.company || 'No company'}</h1>
        <CrewRecord />
        {q.items.length === 0 && <p className="hl-cq-empty">No punch items for this company yet. New ones show here as soon as the site team assigns them.</p>}
        {SECTIONS.filter((s) => count(s.key) > 0).map((s) => {
          // Crews work unit by unit: group the list by unit, overdue units first.
          const items = q.items.filter((i) => sectionOf(i) === s.key).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.unitId.localeCompare(b.unitId) || a.dueAt.localeCompare(b.dueAt));
          const units = [...new Set(items.map((i) => i.unitId))];
          const fold = s.key === 'waiting' || s.key === 'done';
          return (
            <section key={s.key} className="hl-cq-section" data-testid={`queue-${s.key}`}>
              {fold ? (
                <h2 className="hl-cq-fold">
                  <button type="button" aria-expanded={!!shown[s.key]} data-testid={`queue-${s.key}-show`} onClick={() => setShown({ ...shown, [s.key]: !shown[s.key] })}>
                    {s.title}: <span>{items.length}</span> <em>{shown[s.key] ? 'Hide' : 'Show'}</em>
                  </button>
                </h2>
              ) : (
                <h2>{s.title} <span>{items.length}</span></h2>
              )}
              {units.filter((u) => !fold || shown[s.key] || items.some((i) => i.unitId === u && holds(i))).map((u) => (
                <div key={u} className="hl-cq-group">
                  {items.filter((i) => i.unitId === u && (!fold || shown[s.key] || holds(i))).map((i) => {
                    const go = sectionOf(i) === 'todo' || i.bucket === 'redo' ? goLabel(i.next) : null;
                    return (
                      <ClipRow key={i.issueKey} issueKey={i.issueKey} clip={i.clip}>
                      <button className={`hl-qcard hl-qrow ${sectionOf(i)} ${open === i.issueKey ? 'active' : ''}`} data-testid={`qcard-${i.issueKey}`} onClick={() => setOpen(i.issueKey)}>
                        <span className="hl-qthumb"><RowThumb photo={i.photo} phoneOnly /></span>
                        <span className="hl-qhead">
                          <b>{unitLabel(u)}, {i.room}</b>
                          <HoldTag issueKey={i.issueKey} proven={i.bucket === 'done'} />
                          {i.urgent && <span className="hl-danger-mark" data-testid="danger-mark">Urgent</span>}
                          <span className={`hl-due ${i.overdue ? 'late' : i.daysLeft <= 7 && i.bucket !== 'done' ? 'soon' : ''}`}>
                            {i.bucket === 'done' ? i.next : i.overdue ? overdueWords(-i.daysLeft) : `due ${fmtDate(i.dueAt)}`}
                          </span>
                        </span>
                        {(sectionOf(i) === 'waiting' || (i.bucket !== 'done' && (!go || /returned/.test(i.next)))) && <span className="hl-qwait">{stepWords(i.next)}</span>}
                        <span className="hl-qmeta">
                          {/* Held money sits under the rail, cell for cell: the amber cell is the step the money waits on. */}
                          {i.stagesTotal > 0 && (
                            <span className="hl-qrails">
                              <MiniRail kinds={i.rail} label={`${i.stagesDone} of ${i.stagesTotal} steps proven${i.stagesHeld ? `, ${i.stagesHeld} photographed and waiting on a claim check` : ''}`} />
                              <JobMoneyLine job={jobs?.[i.issueKey]} issueKey={i.issueKey} kinds={i.rail} />
                            </span>
                          )}
                          {!i.stagesTotal && <><span>{statusWord(i.state)}</span><JobMoneyLine job={jobs?.[i.issueKey]} issueKey={i.issueKey} kinds={[]} /></>}
                        </span>
                        {go && <span className={`hl-qgo${i.issueKey === lead ? ' primary' : ''}`} data-testid={i.issueKey === lead ? 'queue-lead' : undefined}>{go}</span>}
                      </button>
                      {/* The crew's evidence ask on its own job; while QA has it, the job's money line says so. */}
                      {asksOn(i.issueKey).filter((a) => !(jobs?.[i.issueKey] && a.state === 'waiting')).length > 0 && (
                        <QueueLaborAsks asks={asksOn(i.issueKey).filter((a) => !(jobs?.[i.issueKey] && a.state === 'waiting'))} noMoney={!!jobs?.[i.issueKey]} onSent={labor.reload} />
                      )}
                      </ClipRow>
                    );
                  })}
                </div>
              ))}
            </section>
          );
        })}
        {/* The decisions first; the building under them, folded like Waiting and Done: one line until asked for, so the
            3D never slows the queue. A unit opens this crew's next item there. */}
        {q.items.length > 0 && (
          <section className="hl-cq-section hl-cq-tower" data-testid="contractor-tower">
            <h2 className="hl-cq-fold">
              <button type="button" aria-expanded={!!shown.tower} data-testid="contractor-tower-show" onClick={() => setShown({ ...shown, tower: !shown.tower })}>
                Your units on the tower <em>{shown.tower ? 'Hide' : 'Show'}</em>
              </button>
            </h2>
            {shown.tower && !open && <ContextTower role="contractor" onOpenUnit={(u) => { const next = u.snags.find((s) => !DONE_STATES.includes(s.state)) ?? u.snags[0]; if (next) setOpen(next.issueKey); }} />}
          </section>
        )}
        {/* Under the jobs: it loads after them and never pushes them down. */}
        {openAsks.some((a) => !askJob(a)) && <QueueLaborAsks asks={openAsks.filter((a) => !askJob(a))} onSent={labor.reload} />}
      </div>
      {open && (
        <aside className="hl-drawer hl-cq-drawer" aria-label="Repair steps">
          <div className="hl-cq-back">
            <button className="hl-btn subtle" onClick={() => setOpen(null)} data-testid="back-to-queue">Back to queue</button>
          </div>
          <div className="hl-drawer-body">
            <Suspense fallback={<Skeleton lines={6} />}>
              <Chain issueKey={open} onChanged={load} roles={['contractor']} />
            </Suspense>
          </div>
        </aside>
      )}
    </div>
  );
}
