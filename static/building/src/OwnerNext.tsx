// "What happens next" after a homeowner reports a problem, drawn rather than written: the safety line as one icon and
// one sentence, the state's rules as a line of days and a line of years (each citation behind a tap), who comes to fix
// it (the builder's contractor while the warranty covers it, else the fixers near the home on distance rings), and the
// procedure's steps to ask the fixer for as a rail of icons. Every word comes from the service, which reads fixed
// rules (src/core/ownerNext.ts); nothing here is written by a model. Its own chunk and stylesheet (shell budget).
import { useEffect, useId, useState } from 'react';
import type { OwnerNext as Next, RightMark, Rights, AskStep } from '@app/core/ownerNext';
import { rightsOf, RIGHTS_NOTE } from '@app/core/ownerNext';
import type { RulesSummary } from '@app/service/service';
import type { FixerReplies, FixersNear, ItemFixer, JobOfferRow, NoFixers, PickedFixer, SentJob } from '@app/service/fixers';
import { fmtDate } from '@app/core/rera';
import { call, isForge, openUrl } from './api';
import { Icon, type IconName } from './icons';
import { ErrorMsg } from './ui';
import WhoCanFix, { offerRing } from './WhoCanFix';
import { FixerFaces } from './TenantHome';
import './styles/owner.css';

type Dates = Pick<RulesSummary, 'locale' | 'timeZone'>;
const TRADE: Record<string, string> = { plumbing: 'Plumbing', electrical: 'Electrical', mechanical: 'Heating and cooling', architectural: 'Finishes', structural: 'Structure' };
const tradeWord = (t: string) => TRADE[t] ?? t;

/** portal: the owner's request key in the JSM portal. jobId: reopened from the card, with the job already sent. readOnly: staff. */
export default function OwnerNext({ next, rules, words, room, portal, jobId, readOnly, onClose }: { next: Next; rules?: Dates; words?: string; room?: string; portal?: string; jobId?: string; readOnly?: boolean; onClose?: () => void }) {
  const head = useId();
  return (
    <section className="hl-next" data-testid={readOnly ? `owner-next-${next.ref}` : 'owner-next'} aria-labelledby={head}>
      <h2 id={head} className="hl-next-h">{readOnly ? `What the owner of ${next.ref} sees next` : 'What happens next'}</h2>
      {next.safety && (
        <p className={`hl-next-safe ${next.hazard}`} role="alert" data-testid="next-safe">
          <span className="ic" aria-hidden="true"><Icon name="warning" size={22} /></span>
          <span>{next.safety}</span>
        </p>
      )}
      {next.rights && <RightsPicture rights={next.rights} rules={rules} />}
      <WhoComes next={next} portal={portal} words={words} room={room} jobId={jobId} readOnly={readOnly} />
      {next.procedure && next.procedure.steps.length > 0 && <AskRail steps={next.procedure.steps} title={next.procedure.title} url={next.procedure.url} />}
      <footer className="hl-next-foot">
        {next.link && (
          <a className="hl-next-staff" href={next.link} target="_blank" rel="noopener" data-testid="next-jira" onClick={isForge ? (e) => { e.preventDefault(); void openUrl(next.link!); } : undefined}>
            <Icon name="doc" size={14} />{next.ref} in Jira
          </a>
        )}
        {onClose && <button type="button" className="hl-btn" data-testid="next-close" onClick={onClose}>Back to my home</button>}
      </footer>
    </section>
  );
}

/** The owner home's rights picture, from the rules pack summary, the site's fix days and the open item's cover. */
export function HomeRights({ rules, fixDays, cover }: { rules: RulesSummary; fixDays: number; cover?: { kind: string; years: number; ends?: string } }) {
  return <RightsPicture rights={rightsOf(rules, cover, fixDays)} rules={rules} tid="home-rights" />;
}

const FROM: Record<RightMark['from'], string> = { claim: 'after your written claim', offer: 'after the builder offers', acceptance: 'after you accept', handover: 'from handover' };

/** One line of days from the claim, one short line for each count that starts later, and one line of years. */
function RightsPicture({ rights, rules, tid = 'rights' }: { rights: Rights; rules?: Dates; tid?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const claim = rights.days.filter((d) => d.from === 'claim');
  const later = rights.days.filter((d) => d.from !== 'claim');
  const maxDay = Math.max(rights.due.at, ...claim.map((d) => d.at), 1);
  const maxYear = Math.max(...rights.years.map((y) => y.at), 1);
  const picked = [...rights.days, ...rights.years].find((m, i) => keyOf(m, i < rights.days.length ? 'd' : 'y') === open);
  const pickedKind = picked && rights.years.includes(picked) ? 'year' : 'day';
  const mark = (m: RightMark, kind: 'd' | 'y', max: number) => {
    const k = keyOf(m, kind);
    const unit = kind === 'd' ? (m.at === 1 ? 'day' : 'days') : m.at === 1 ? 'year' : 'years';
    return (
      <button key={k} type="button" className={`hl-rl-mark${open === k ? ' on' : ''}`} style={{ left: `${(m.at / max) * 100}%` }} aria-expanded={open === k} aria-label={`${m.at} ${unit}: ${m.words}`} data-testid={`${tid}-${k}`} onClick={() => setOpen(open === k ? null : k)}>
        <span className="n">{m.at}</span>
        <span className="s" aria-hidden="true">{m.short}</span>
      </button>
    );
  };
  return (
    <section className="hl-next-part hl-rights" data-testid={`${tid}`} aria-label="Your rights here">
      <h3><Icon name="scale" size={18} />Your rights here<span className="where">{rights.state}</span></h3>
      <div className="hl-rl" data-testid={`${tid}-days`}>
        <span className="hl-rl-cap">Days</span>
        <div className="hl-rl-track">
          <span className="hl-rl-due" style={{ left: `${(rights.due.at / maxDay) * 100}%` }} aria-hidden="true" />
          {claim.map((m) => mark(m, 'd', maxDay))}
        </div>
        <span className="hl-rl-end" data-testid={`${tid}-due`}><Icon name="clock" size={14} />{rights.due.words}: day {rights.due.at}</span>
      </div>
      {later.length > 0 && (
        <ul className="hl-rl-later">
          {later.map((m) => {
            const k = keyOf(m, 'd');
            return (
              <li key={k}>
                <button type="button" className={`hl-rl-seg${open === k ? ' on' : ''}`} aria-expanded={open === k} data-testid={`${tid}-${k}`} onClick={() => setOpen(open === k ? null : k)}>
                  <span className="bar" style={{ width: `${Math.min(100, (m.at / maxDay) * 100)}%` }} aria-hidden="true" />
                  <span className="n">+{m.at}</span>
                  <span className="w">{FROM[m.from]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="hl-rl years" data-testid={`${tid}-years`}>
        <span className="hl-rl-cap">Years</span>
        <div className="hl-rl-track">{rights.years.map((m) => mark(m, 'y', maxYear))}</div>
      </div>
      {picked && (
        <div className="hl-rl-cite" data-testid={`${tid}-cite`}>
          <p>{pickedKind === 'year' ? `${picked.at} ${picked.at === 1 ? 'year' : 'years'}` : `${picked.at} days ${FROM[picked.from]}`}: {picked.words}{picked.ends ? `, to ${fmtDate(picked.ends, rules)}` : ''}.</p>
          {picked.url ? <a href={picked.url} target="_blank" rel="noopener">{picked.cite}</a> : <span className="cite">{picked.cite}</span>}
        </div>
      )}
      <details className="hl-rl-more">
        <summary>{RIGHTS_NOTE}</summary>
        <p>{rights.footer}</p>
      </details>
    </section>
  );
}
const keyOf = (m: RightMark, kind: 'd' | 'y') => `${kind}${m.at}-${m.from}`;

/** Which calls the owner's fixer job uses: the app's, or the portal's own (checked by the request the owner opened). */
type Calls = { near: string; ask: string; replies: string; pick: string; extra: Record<string, string> };
const callsFor = (portal?: string): Calls => (portal
  ? { near: 'ownerFixersNear', ask: 'ownerAskFixers', replies: 'ownerFixerReplies', pick: 'ownerPickFixer', extra: { requestKey: portal } }
  : { near: 'fixersNear', ask: 'sendFixerRequest', replies: 'fixerReplies', pick: 'pickFixer', extra: {} });
/** The one trade word the public page says too ("Plumber"), for the rings. */
const FIXER_WORD: Record<string, string> = { plumbing: 'Plumber', electrical: 'Electrician', mechanical: 'HVAC', architectural: 'General contractor', structural: 'Structural engineer' };

/**
 * Covered: the builder's contractor, first and alone; other fixers behind a tap. Not covered: the fixers near the home.
 * portal: the owner's request key in the JSM portal (the portal's own calls). readOnly: staff, who see it as the owner does.
 */
function WhoComes({ next, portal, words, room, jobId, readOnly }: { next: Next; portal?: string; words?: string; room?: string; jobId?: string; readOnly?: boolean }) {
  const covered = next.covered !== false && !!next.assigned;
  const [more, setMore] = useState(!covered || !!jobId);
  return (
    <section className="hl-next-part" data-testid="who-comes" aria-label="Who comes to fix it">
      <h3><Icon name="crew" size={18} />Who comes</h3>
      {covered && (
        <p className="hl-next-who" data-testid="who-assigned">
          <span className="hl-tag verified">Covered by your warranty</span>
          <b>{next.assigned}</b>
          <span className="sub">Your builder sends them for {tradeWord(next.trade).toLowerCase()}.</span>
        </p>
      )}
      {next.covered === false && <p className="hl-next-who" data-testid="who-outside"><span className="hl-tag fixing">Outside your warranty</span><span className="sub">You pick a fixer near your home.</span></p>}
      {!readOnly && (covered && !more ? (
        <button type="button" className="hl-btn subtle" data-testid="who-more" onClick={() => setMore(true)}><Icon name="pin" size={14} />Other fixers near you</button>
      ) : more ? <NearFixers next={next} words={words} room={room} calls={callsFor(portal)} jobId={jobId} /> : null)}
    </section>
  );
}

type Job = { jobId: string; rows: JobOfferRow[]; picked?: string; pickedFixer?: PickedFixer };

/** The fixers the job goes to, numbered on the distance rings; once asked, the same numbers carry their replies. */
function NearFixers({ next, words, room, calls, jobId }: { next: Next; words?: string; room?: string; calls: Calls; jobId?: string }) {
  const [near, setNear] = useState<FixersNear | null>(null);
  const [err, setErr] = useState<string | undefined>();
  const [job, setJob] = useState<Job | null>(null);
  const load = () => {
    setErr(undefined);
    setNear(null);
    void call<FixersNear>(calls.near, { trade: next.trade, ...calls.extra }).then((r) => (r.ok ? setNear(r.data) : setErr(r.error.message)));
  };
  useEffect(load, [next.trade, next.ref]);
  const items = job ? job.rows.map(offerRing) : near ? near.nearby : null;
  return (
    <WhoCanFix trade={FIXER_WORD[next.trade] ?? tradeWord(next.trade)} homeZip={near?.homeZip} items={items} rule="Nearest first, the same fixers the job goes to." value={job?.picked} onPick={() => undefined} error={err} onRetry={load}>
      {near?.homeZip && (words || jobId) && <AskPrice next={next} zip={near.homeZip} words={words ?? ''} room={room} calls={calls} jobId={jobId} job={job} onJob={setJob} />}
    </WhoCanFix>
  );
}

const OFFER: Record<JobOfferRow['status'], { icon: IconName; tone: string; word: string }> = {
  sent: { icon: 'clock', tone: 'wait', word: 'Waiting' },
  quoted: { icon: 'tag', tone: 'quoted', word: 'Price in' },
  declined: { icon: 'x', tone: 'no', word: 'Declined' },
  chosen: { icon: 'check', tone: 'yes', word: 'Picked' },
  not_chosen: { icon: 'dash', tone: 'no', word: 'Not picked' },
  done: { icon: 'check', tone: 'yes', word: 'Done' },
};

/** One tap sends the job to the fixers on the rings; their replies come back as a row of faces, and the owner picks. */
function AskPrice({ next, zip, words, room, calls, jobId, job, onJob }: { next: Next; zip: string; words: string; room?: string; calls: Calls; jobId?: string; job: Job | null; onJob: (j: Job) => void }) {
  const [none, setNone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const replies = async (id: string) => {
    const r = await call<FixerReplies>(calls.replies, { jobId: id, ...calls.extra });
    if (r.ok) onJob(r.data);
    else setErr(r.error.message);
  };
  // Reopened from the owner's card: the job they sent already, with its replies.
  useEffect(() => void (jobId && replies(jobId)), [jobId]);
  const send = async () => {
    setBusy(true);
    setErr(null);
    const r = await call<SentJob | NoFixers>(calls.ask, { trade: next.trade, zip, defect: words, ...(room ? { area: room } : {}), issueKey: next.ref, ...calls.extra });
    if (r.ok && r.data.sent) await replies(r.data.jobId);
    else if (r.ok && !r.data.sent) setNone(r.data.message);
    else if (!r.ok) setErr(r.error.message);
    setBusy(false);
  };
  const choose = async (fixer: string) => {
    if (!job) return;
    setBusy(true);
    setErr(null);
    const r = await call(calls.pick, { jobId: job.jobId, fixer, ...calls.extra });
    if (r.ok) await replies(job.jobId);
    else setErr(r.error.message);
    setBusy(false);
  };
  const no = (name: string) => (job ? job.rows.findIndex((o) => o.fixer === name) + 1 : 0);
  return (
    <div className="hl-ask-price" data-testid="ask-price">
      {!job && !none && !jobId && <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="ask-price-send" onClick={send}><Icon name="tag" size={16} />Ask them for a price</button>}
      {none && <p className="sub" data-testid="ask-price-none">{none}</p>}
      {job?.pickedFixer && <FixerTile f={job.pickedFixer} n={no(job.pickedFixer.fixer)} />}
      {job && (
        <>
          <ul className="hl-offers" data-testid="offers" aria-label="Replies from the fixers">
            {job.rows.map((o, i) => {
              const s = OFFER[o.status];
              return (
                <li key={o.fixer} className={`hl-offer ${s.tone}`} data-testid={`offer-${o.status}`}>
                  <span className="face" aria-hidden="true">{i + 1}</span>
                  <span className="name">{o.fixer}</span>
                  <span className="st"><Icon name={s.icon} size={14} />{o.price !== undefined ? `$${o.price}` : s.word}</span>
                  {o.status === 'quoted' && !job.picked && <button type="button" className="hl-btn" disabled={busy} onClick={() => choose(o.fixer)}>Pick</button>}
                </li>
              );
            })}
          </ul>
          {!job.picked && <button type="button" className="hl-btn subtle" disabled={busy} data-testid="offers-refresh" onClick={() => replies(job.jobId)}>See new replies</button>}
        </>
      )}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * The picked fixer: their number on the rings, Call and Email, the license mark (the state's lookup behind it) and the
 * earliest day they gave. The license is theirs to prove: SmartSnagFix has not checked it.
 */
function FixerTile({ f, n }: { f: PickedFixer; n: number }) {
  const tel = f.phone?.replace(/[^0-9+]/g, '');
  return (
    <div className={`hl-fixer-tile${f.done ? ' done' : ''}`} data-testid="fixer-tile">
      <span className="no" aria-label={`Number ${n} on the rings`}>{n}</span>
      <b className="name">{f.fixer}</b>
      <span className="chips">
        {(f.done || f.earliest) && <span className="chip" data-testid="fixer-earliest"><Icon name={f.done ? 'check' : 'clock'} size={14} />{f.done ? `Finished ${day(f.done)}` : `From ${day(f.earliest!)}`}</span>}
        {f.price !== undefined && <span className="chip"><Icon name="tag" size={14} />${f.price}</span>}
        {f.licence && <a className="chip lic" href={f.licenseUrl} target="_blank" rel="noopener" data-testid="fixer-licence" aria-label={`License ${f.licenceState} ${f.licence}, check it with the state`} onClick={isForge ? (e) => { e.preventDefault(); void openUrl(f.licenseUrl); } : undefined}><Icon name="doc" size={14} />{f.licenceState} {f.licence}</a>}
      </span>
      <span className="reach">
        {tel && <a className="hl-btn primary" data-variant="primary" href={`tel:${tel}`} data-testid="fixer-call"><Icon name="phone" size={16} />Call</a>}
        {f.email && <a className="hl-btn" href={`mailto:${f.email}`} data-testid="fixer-email"><Icon name="chat" size={16} />Email</a>}
      </span>
    </div>
  );
}

/** Staff on the Owners lens: each open owner report in the unit, drawn as the owner sees it, with nothing to press. */
export function OwnerUnitNext({ unitId }: { unitId: string }) {
  const [items, setItems] = useState<{ issueKey: string; next: Next; fixer?: ItemFixer }[] | null>(null);
  useEffect(() => {
    let live = true;
    setItems(null);
    void call<{ items: { issueKey: string; next: Next; fixer?: ItemFixer }[] }>('ownerNextForUnit', { unitId }).then((r) => live && setItems(r.ok ? r.data.items : []));
    return () => void (live = false);
  }, [unitId]);
  if (!items?.length) return null;
  return (
    <div className="hl-owner-unit" data-testid="owner-unit-next">
      {items.map((it) => (
        <div key={it.issueKey}>
          {/* The owner's fixer job, the same faces as on the owner's card: who was asked, each price as quoted, the pick. */}
          {it.fixer && (
            <div className="hl-fx-row" data-testid={`owner-unit-fixer-${it.issueKey}`} aria-label={`${it.issueKey}: ${it.fixer.picked ? `the owner picked ${it.fixer.picked}` : `${it.fixer.faces.length} fixers asked for a price`}`}>
              <FixerFaces f={it.fixer} /><span className="w">{it.fixer.picked ?? `${it.fixer.faces.length} asked`}</span>
            </div>
          )}
          <OwnerNext next={it.next} readOnly />
        </div>
      ))}
    </div>
  );
}

const STEP_ICON: Record<AskStep['icon'], IconName> = { camera: 'camera', ruler: 'ruler', wrench: 'wrench' };

/** The procedure's steps to ask for, as a rail of icons; what counts as proof is behind a tap on each. */
function AskRail({ steps, title, url }: { steps: AskStep[]; title: string; url: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = steps.find((s) => s.stepNo === open);
  return (
    <section className="hl-next-part" data-testid="ask-fixer" aria-label="Ask the fixer for these">
      <h3><Icon name="list" size={18} />Ask the fixer for these</h3>
      <p className="sub">So you are not charged for a step nobody did.</p>
      <ol className="hl-ask-rail">
        {steps.map((s) => (
          <li key={s.stepNo}>
            <button type="button" className={`hl-ask-step${s.critical ? ' critical' : ''}${open === s.stepNo ? ' on' : ''}`} aria-expanded={open === s.stepNo} data-testid={`ask-step-${s.stepNo}`} onClick={() => setOpen(open === s.stepNo ? null : s.stepNo)}>
              <span className="dot" aria-hidden="true"><Icon name={STEP_ICON[s.icon]} size={18} /></span>
              <span className="w">{s.words}</span>
            </button>
          </li>
        ))}
      </ol>
      {shown && (
        <p className="hl-ask-proof" data-testid="ask-proof">
          <Icon name="camera" size={14} />
          <span>{shown.proof}{shown.critical ? '. The fixer films this step.' : '.'} <a href={url} target="_blank" rel="noopener" onClick={isForge ? (e) => { e.preventDefault(); void openUrl(url); } : undefined}>{title}, step {shown.stepNo}</a></span>
        </p>
      )}
    </section>
  );
}
