// The fixer job on the punch item (lane H: F6 and round 2 A4), under "Who can fix this". A picked fixer with no work
// order is sent the job from here; the replies come back as the same row of faces the owner sees, each with its price
// and earliest day as chips; the fixer picked sits in the contractor's place with its price as a tag. The prices come
// from the fixers as stored; nothing is added up here.
// Lazy: const ItemFixerJob = lazy(() => import('./ItemFixerJob')).
import { useCallback, useEffect, useState } from 'react';
import type { ItemFixerJob as Job, JobOfferRow, NoFixers, SentJob } from '@app/service/fixers';
import { CompareSlider } from './BeforeAfter';
import { call } from './api';
import { Icon, type IconName } from './icons';
import { ErrorMsg, StatusGlyph } from './ui';
import './styles/owner.css';
import './styles/fixerjob.css';

/** QA's look at the fixer's done photo, as the owner's card says it: the same three states. */
const LOOK = {
  done: { tone: 'verified', shape: 'verified', word: 'The site engineer says it looks done. Sign and close is next.' },
  not: { tone: 'open', shape: 'open', word: 'The site engineer says it is not done. The fixer is asked to finish it.' },
  wait: { tone: 'fixing', shape: 'fixing', word: 'The fixer says it is done. The site engineer checks the photo.' },
} as const;
const OFFER: Record<JobOfferRow['status'], { icon: IconName; tone: string; word: string }> = {
  sent: { icon: 'clock', tone: 'wait', word: 'Waiting' },
  quoted: { icon: 'tag', tone: 'quoted', word: 'Price in' },
  declined: { icon: 'x', tone: 'no', word: 'Declined' },
  chosen: { icon: 'check', tone: 'yes', word: 'Picked' },
  not_chosen: { icon: 'dash', tone: 'no', word: 'Not picked' },
  done: { icon: 'check', tone: 'yes', word: 'Done' },
};
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** pick: the name picked in the list when it has no work order here; fixer: that name joined the fixer network. */
/** onJob: the job's offers once one is out, so the rings above draw the same fixers, numbered. */
export default function ItemFixerJob({ issueKey, pick, fixer, onJob }: { issueKey: string; pick?: string; fixer?: boolean; onJob?: (rows: JobOfferRow[] | null) => void }) {
  const [job, setJob] = useState<Job | null | undefined>(undefined);
  const [none, setNone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await call<Job | null>('itemFixerJob', { issueKey });
    if (r.ok) {
      setJob(r.data);
      onJob?.(r.data?.rows ?? null);
    } else setErr(r.error.message);
  }, [issueKey, onJob]);
  useEffect(() => void load(), [load]);
  const send = async () => {
    setBusy(true);
    setErr(null);
    const r = await call<SentJob | NoFixers>('sendItemJob', { issueKey, fixer: pick });
    if (r.ok && r.data.sent) await load();
    else if (r.ok && !r.data.sent) setNone(r.data.message);
    else if (!r.ok) setErr(r.error.message);
    setBusy(false);
  };
  const choose = async (name: string) => {
    if (!job) return;
    setBusy(true);
    setErr(null);
    const r = await call('pickFixer', { jobId: job.jobId, fixer: name });
    if (r.ok) await load();
    else setErr(r.error.message);
    setBusy(false);
  };
  if (job === undefined && !err) return null;
  const chosen = job?.rows.find((o) => o.fixer === job.picked);
  return (
    <div className="hl-item-fixer" data-testid="item-fixer-job">
      {!job && pick && !none && (
        <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="item-fixer-send" onClick={send}>
          <Icon name="tag" size={16} />{fixer ? `Send ${pick} this job` : 'Ask fixers near the home for a price'}
        </button>
      )}
      {none && <p className="sub" data-testid="item-fixer-none">{none}</p>}
      {job?.picked && (
        <p className="hl-fixer-slot" data-testid="item-fixer-picked" aria-label={`${job.picked} picked to fix this${job.pickedPrice !== undefined ? `, $${job.pickedPrice}` : ''}${chosen?.earliest ? `, from ${day(chosen.earliest)}` : ''}`}>
          <span className="face" aria-hidden="true"><Icon name="check" size={16} /></span>
          <b>{job.picked}</b>
          {job.pickedPrice !== undefined && <span className="hl-fixer-price" aria-hidden="true">${job.pickedPrice}</span>}
          {chosen?.earliest && <span className="hl-fixer-chip" aria-hidden="true"><Icon name="clock" size={12} />{day(chosen.earliest)}</span>}
        </p>
      )}
      {/* The fixer's done photo against the owner's report, and QA's look as one mark under it. */}
      {job?.done && (
        <figure className="hl-item-fixer-done" data-testid="item-fixer-done">
          <CompareSlider before={{ photoKey: job.report, label: 'The owner\'s report' }} after={{ photoKey: job.done.photoKey, label: 'The fixer\'s photo' }} testid={`item-fixer-ba-${issueKey}`} middle />
          <figcaption className={`hl-tag ${LOOK[job.check ?? 'wait'].tone}`} data-testid={`item-fixer-look-${job.check ?? 'wait'}`}><StatusGlyph shape={LOOK[job.check ?? 'wait'].shape} />{LOOK[job.check ?? 'wait'].word}</figcaption>
        </figure>
      )}
      {job && !job.picked && (
        <>
          <ul className="hl-offers" data-testid="item-offers" aria-label="Replies from the fixers">
            {job.rows.map((o, i) => {
              const s = OFFER[o.status];
              return (
                <li key={o.fixer} className={`hl-offer ${s.tone}`} data-testid={`item-offer-${o.status}`} aria-label={`${i + 1}. ${o.fixer}: ${o.price !== undefined ? `$${o.price}` : s.word}${o.earliest ? `, from ${day(o.earliest)}` : ''}`}>
                  {/* The number on the rings above, as on the owner's offers row. */}
                  <span className="face" aria-hidden="true">{i + 1}</span>
                  <span className="name">{o.fixer}</span>
                  <span className="st hl-fixer-chips" aria-hidden="true">
                    {o.price !== undefined ? <span className="hl-fixer-chip"><Icon name="tag" size={12} />${o.price}</span> : s.word}
                    {o.earliest && <span className="hl-fixer-chip"><Icon name="clock" size={12} />{day(o.earliest)}</span>}
                  </span>
                  {o.status === 'quoted' && job.canPick ? <button type="button" className="hl-btn" disabled={busy} onClick={() => choose(o.fixer)}>Pick</button> : <span />}
                </li>
              );
            })}
          </ul>
          <button type="button" className="hl-btn subtle" disabled={busy} data-testid="item-offers-refresh" onClick={load}>See new replies</button>
        </>
      )}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}
