// Tenant (flat owner) view: one flat, plain words, no internal notes, names or who-pays.
// Demo-mode persona inside the app; a real tenant portal (JSM or external) is post-hackathon.
// The proof leads: the unit plan with a pin per problem, then each problem's photos (what was reported against the
// latest repair photo, on one slider) with its status in one sentence. The words and the history are behind a tap.
import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { TenantView, TenantSnag } from '@app/service/service';
import type { OwnerNext as Next } from '@app/core/ownerNext';
import { fmtDate } from '@app/core/rera';
import { unitWords } from '@app/core/property';
import { call, useAfterWrite } from './api';
import VisitAnswer from './VisitAnswer';
import { preparePhoto } from './photo';
import { Icon } from './icons';
import { ErrorMsg, Skeleton, StatusGlyph } from './ui';
import { ownerState } from './words';
import { MiniRail, railKinds } from './viz';
import { PinPhoto, type Pin } from './LookWatch';
import { pinOnImage, usePlanImage } from './PlanImage';
import { ReplayButton } from './Replay';
import { AiLine, CompareSlider, usePhotoUrl, type PhotoReader } from './BeforeAfter';

// What happens next after a report, and the rights picture, load in their own chunk (the shell is near its size budget).
const OwnerNext = lazy(() => import('./OwnerNext'));
const HomeRights = lazy(() => import('./OwnerNext').then((m) => ({ default: m.HomeRights })));

const isOpen = (s: TenantSnag) => s.status.tone === 'open' || s.status.tone === 'fixing';
// Open problems first, then anything else, then the fixed ones. The service already sorts each group newest first.
const rank = (s: TenantSnag) => (isOpen(s) ? 0 : s.status.tone === 'verified' ? 2 : 1);

/**
 * The status sentence in three parts for layout only: a step count for the rail, the plain sentence, and the date
 * sentence. The words are the service's own; when the sentence has another shape it is shown whole.
 */
function partsOf(detail: string): { lead: string; due?: string; done?: number; total?: number } {
  const d = /^(.*?)\s*((?:Overdue: |Late: |Due by |We aim to fix it by ).*)$/.exec(detail);
  const lead = d ? d[1] : detail;
  const n = /^(\d+) of (\d+) repair steps done\.$/.exec(lead);
  return { lead, ...(d ? { due: d[2] } : {}), ...(n ? { done: Number(n[1]), total: Number(n[2]) } : {}) };
}

const STEP_DONE = 'Repair step done: ';
const REPORT_MAX = 1000;
type HistoryItem = { text: string } | { steps: number };
/**
 * The history laid out for reading: one date per day, and a run of repair steps as one line with their count. Owners
 * never see the procedure's step names (PRODUCT.md). The order and the other words are the service's own.
 */
function historyDays(history: TenantSnag['history'], rules?: TenantView['rules']): { at: string; date: string; items: HistoryItem[] }[] {
  const days: { at: string; date: string; items: HistoryItem[] }[] = [];
  for (const h of history) {
    const date = fmtDate(h.at, rules);
    let day = days[days.length - 1];
    if (!day || day.date !== date) days.push((day = { at: h.at, date, items: [] }));
    const last = day.items[day.items.length - 1];
    if (!h.text.startsWith(STEP_DONE)) day.items.push({ text: h.text });
    else if (last && 'steps' in last) last.steps += 1;
    else day.items.push({ steps: 1 });
  }
  return days;
}

export default function TenantHome() {
  const [v, setV] = useState<TenantView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reporting, setReporting] = useState(() => new URLSearchParams(location.search).has('report'));
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [next, setNext] = useState<{ next: Next; words: string; room: string; jobId?: string } | null>(null);
  const openBtn = useRef<HTMLButtonElement>(null);
  const top = useRef<HTMLElement>(null);
  const wasReporting = useRef(reporting);
  // Opened by a tap (not by the ?report link): the form may be off screen, so it is brought into view.
  const [tapped, setTapped] = useState(false);

  const load = useCallback(async () => {
    const r = await call<TenantView>('tenantView');
    if (r.ok) {
      setErr(null);
      setV(r.data);
    } else setErr(r.error.message);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useAfterWrite(load);
  const reopen = useReopenNext(setNext, top);
  // Closing the form goes back to the top, where the thank-you line is, and hands focus to the button that opened it.
  useEffect(() => {
    if (wasReporting.current && !reporting) {
      top.current?.scrollIntoView({ block: 'start' });
      openBtn.current?.focus({ preventScroll: true });
    }
    wasReporting.current = reporting;
  }, [reporting]);

  if (err && !v) {
    return (
      <div className="hl-tenant">
        <div className="hl-tenant-col">
          <ErrorMsg message={err} />
          <button className="hl-btn" onClick={() => { setErr(null); load(); }}>Try again</button>
        </div>
      </div>
    );
  }
  if (!v) {
    return (
      <div className="hl-tenant" aria-busy="true">
        <div className="hl-tenant-col">
          <span className="hl-sr" data-sr role="status">Loading your home</span>
          <Skeleton width={160} height={28} />
          <div className="hl-tcard hl-home-skel"><Skeleton width={120} height={20} /><Skeleton lines={3} /></div>
          <div className="hl-tcard hl-home-skel"><Skeleton width={150} height={20} /><Skeleton lines={2} /></div>
        </div>
      </div>
    );
  }
  const snags = [...v.snags].sort((a, b) => rank(a) - rank(b));
  const open = v.snags.filter(isOpen).length;
  const fixed = v.snags.filter((s) => s.status.tone === 'verified').length;
  return (
    <div className={`hl-tenant${reporting ? '' : ' has-bar'}`} data-testid="tenant-home">
      <div className="hl-tenant-col">
        <header ref={top} className="hl-home-head">
          <div>
            <h1 className="hl-serif-title big">{/^\d/.test(v.unit.flat) ? `Unit ${v.unit.flat}` : v.unit.flat}</h1>
          </div>
          {/* On a phone the plan is a strip beside the unit name, so the photos and the question fit the first screen. */}
          {v.drawing && <UnitPins drawing={v.drawing} snags={snags} />}
          {!reporting && (
            <div className="hl-home-bar">
              <button ref={openBtn} className="hl-btn primary hl-tenant-cta" data-variant="primary" data-testid="tenant-report-open" onClick={() => { setMsg(null); setNext(null); setTapped(true); setReporting(true); }}><Icon name="plus" size={18} />Report a problem</button>
            </div>
          )}
        </header>
        {msg && <div className={`hl-msg ${msg.kind}`} role="status"><Icon name="check" size={14} />{msg.text}</div>}
        {err && <ErrorMsg message={err} />}
        {next && <Suspense fallback={null}><OwnerNext next={next.next} rules={v.rules} words={next.words} room={next.room} jobId={next.jobId} onClose={() => setNext(null)} /></Suspense>}
        {reporting && (
          <ReportForm
            rooms={v.unit.rooms}
            reveal={tapped}
            onCancel={() => setReporting(false)}
            onDone={async (ref, after) => {
              setReporting(false);
              setMsg({ kind: 'success', text: `Thank you, we logged it as ${ref}. The site team will look at it.` });
              if (after) setNext(after);
              await load();
            }}
          />
        )}

        <div className="hl-home-sect">
          <h2 className="hl-tenant-h">Your reports</h2>
          {/* Up to three cards are counted at a glance; the count earns its place from four. */}
          {v.snags.length >= 4 && <span className="hl-home-count">{[open ? `${open} open` : '', fixed ? `${fixed} proven` : ''].filter(Boolean).join(', ')}</span>}
        </div>
        {v.snags.length === 0 && (
          <div className="hl-home-empty">
            <Icon name="home" size={20} />
            <p>No problems reported. If something is wrong at home, tell us.</p>
          </div>
        )}
        {snags.map((s) => <TenantSnagCard key={s.ref} s={s} rules={v.rules} ask={v.ownerStep === 'warranty'} onAnswered={load} onNext={reopen} />)}

        {/* Before closing the owner signs the punch list; after closing (the US way) they answer "Is it fixed?" on each item. */}
        {(v.ownerStep === 'punch_list' || v.ack) && <SignOff v={v} onDone={load} />}
        <Cover v={v} kind={(snags.find(isOpen) ?? snags[0])?.cover?.kind} />
        {v.workHours && <HoursBand h={v.workHours} />}
      </div>
    </div>
  );
}

/** The unit plan with a pin for every problem, in its status color. A tap on a pin brings that problem's photos into view. */
function UnitPins({ drawing, snags }: { drawing: NonNullable<TenantView['drawing']>; snags: TenantSnag[] }) {
  const src = usePlanImage(drawing.typeId, drawing);
  const pins = snags.flatMap((s) => {
    const at = pinOnImage(s, drawing.illustration, drawing.typeId);
    return at ? [{ s, at }] : [];
  });
  if (!src || !pins.length) return null;
  return (
    <figure className="hl-home-plan" data-testid="tenant-plan">
      <span className="hl-planimg">
        <img src={src} alt="Plan of your home" />
        {pins.map(({ s, at }) => (
          <button key={s.ref} type="button" className={`hl-pin ${s.cameBack ? 'open' : s.status.tone}`} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }} aria-label={`${s.room}: show the photos`} data-testid={`tpin-${s.ref}`} onClick={() => document.getElementById(`tsnag-${s.ref}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
        ))}
      </span>
      {drawing.illustration && <figcaption>Plan</figcaption>}
    </figure>
  );
}

/** A problem's one photo, when there is no second one to set it against. */
function OnePhoto({ photo, read }: { photo: NonNullable<TenantSnag['photo']>; read?: PhotoReader }) {
  const { url } = usePhotoUrl(photo.photoKey, photo.hint, read);
  if (!url) return null;
  return (
    <figure className="hl-tproof-one">
      <img src={url} alt={photo.label} />
      <figcaption>{photo.label}</figcaption>
    </figure>
  );
}

/** rules: dates are the property's calendar days (its rules pack's zone), not the reader's. */
/** portal: the owner's request key when the card is drawn in the JSM portal (its own calls answer there); read: its photo reader there. */
export function TenantSnagCard({ s, rules, ask, onAnswered, onNext, portal, read }: { s: TenantSnag; rules?: TenantView['rules']; ask?: boolean; onAnswered?: () => void; onNext?: (ref: string) => void; portal?: string; read?: PhotoReader }) {
  const [openHist, setOpenHist] = useState(false);
  const histId = useId();
  // The chip says the state word staff see; the service's plain sentence under it says what that means here.
  // Said not fixed: the repair is reopened, so the chip says so rather than "Proven" beside "We reopened it".
  const proven = s.status.tone === 'verified' && !s.cameBack;
  // The site team said the fixer's work looks done: one state on the card, the sign step next (the gate still decides).
  const chip = s.cameBack ? { word: 'Came back', shape: 'open' as const, tone: 'open' } : !proven && s.fixer?.check === 'done' ? { word: 'Ready to sign', shape: 'ready' as const, tone: 'fixing' } : ownerState(s.status);
  const p = partsOf(s.status.detail);
  const shown = !!s.beforeAfter || !!s.photo;
  return (
    <article id={`tsnag-${s.ref}`} className={`hl-tcard snag ${s.status.tone}`} data-testid={`tsnag-${s.ref}`}>
      {/* The proof first: what was reported against the latest repair photo. Drag across. */}
      {s.beforeAfter ? (
        <div className="hl-tproof" data-testid={`tproof-${s.ref}`}><CompareSlider before={s.beforeAfter.before} after={s.beforeAfter.after} read={read} testid={`tfixed-slider-${s.ref}`} middle /></div>
      ) : s.photo ? (
        <div className="hl-tproof" data-testid={`tproof-${s.ref}`}><OnePhoto photo={s.photo} read={read} /></div>
      ) : null}
      {/* The words in one box: on a short desktop screen they sit beside the photo, so the step count and the date stay on the first screen. */}
      <div className="hl-ps-body">
      <div className="hl-ps-head">
        <h3 className="room">{s.room}</h3>
        <span className={`hl-tag ${chip.tone}`}><StatusGlyph shape={chip.shape} />{chip.word}</span>
      </div>
      {/* With no photo the words say which problem this is; with photos they wait behind the tap. */}
      {!shown && <p className="desc">{s.description}</p>}
      {proven ? (
        // One plain line: the sign-off and, once given, the owner's own answer. The chip above carries the check.
        <p className="detail hl-ps-signed">{s.status.detail}{s.confirmedAt && <span data-testid={`tfixed-done-${s.ref}`}> You said it is fixed on {fmtDate(s.confirmedAt, rules)}.</span>}</p>
      ) : s.cameBack ? null : (
        <>
          {p.total ? (
            // The steps proven so far, as the bars beside it show: the one place the owner reads the step count.
            <p className="detail hl-ps-rail" data-testid={`tstep-${s.ref}`}><MiniRail kinds={railKinds(p.done ?? 0, p.total)} label={p.lead} /><span aria-hidden="true">{p.done ?? 0} of {p.total} steps done</span></p>
          ) : (
            p.lead && <p className="detail">{p.lead}</p>
          )}
          {/* The date under the step bar, on the first screen (compete review B, beats Buildertrend's portal); red once late. */}
          {p.due && <p className={`detail hl-ps-due${s.overdue ? ' late' : ''}`} data-testid={`tdue-${s.ref}`}><Icon name="clock" size={16} /><span>{p.due}</span></p>}
          {s.nextVisit && <p className="detail hl-ps-due" data-testid={`tvisit-${s.ref}`}><Icon name="clock" size={16} /><span>Next visit: {s.nextVisit}</span></p>}
          {s.nextVisit && <VisitAnswer itemRef={s.ref} reply={s.visitReply} onDone={onAnswered} portal={portal} />}
        </>
      )}
      {ask && <IsItFixed s={s} rules={rules} onAnswered={onAnswered} />}
      <FixerRow s={s} onNext={onNext} read={read} />
      <div className="hl-ps-foot">
        <button className="hl-btn subtle hl-ps-more" onClick={() => setOpenHist(!openHist)} aria-expanded={openHist} aria-controls={histId} data-testid={`tmore-${s.ref}`}>{openHist ? 'Hide history' : 'What happened'}</button>
      </div>
      </div>
      <div id={histId} className="hl-ps-hist" hidden={!openHist}>
        {openHist && (
          <>
            {shown && <p className="desc">{s.description}</p>}
            <p className="hl-ps-meta">{s.reportedBy === 'you' ? 'You reported this' : 'Found at inspection'}, {fmtDate(s.reportedAt, rules)}{s.cover ? `, ${coverWords(s.cover)}` : ''}</p>
            <ol className="hl-timeline">
              {historyDays(s.history, rules).map((d, i) => (
                <li key={i}>
                  <time dateTime={d.at}>{d.date}</time>
                  <ul>
                    {d.items.map((it, j) => <li key={j}>{'steps' in it ? (it.steps === 1 ? '1 repair step, photographed.' : `${it.steps} repair steps, each photographed.`) : it.text}</li>)}
                  </ul>
                </li>
              ))}
            </ol>
            {/* The replay reads staff calls; the portal has none of them. */}
            {!portal && <ReplayButton issueKey={s.ref} />}
          </>
        )}
      </div>
    </article>
  );
}

/** Reopens What happens next for one of the owner's items (the card's offers row), above the list. */
function useReopenNext(set: (n: { next: Next; words: string; room: string; jobId?: string }) => void, top: { current: HTMLElement | null }) {
  return useCallback((ref: string) => {
    void call<{ next: Next; words: string; room: string; jobId?: string }>('tenantNext', { ref }).then((r) => {
      if (!r.ok) return;
      set(r.data);
      top.current?.scrollIntoView({ block: 'start' });
    });
  }, [set, top]);
}

const FACE: Record<string, string> = { sent: 'wait', quoted: 'quoted', chosen: 'yes', done: 'yes', declined: 'no', not_chosen: 'no' };
const CHECK = { done: { tone: 'verified', word: 'The site team says your fixer\'s work looks done. They sign it off next.' }, not: { tone: 'open', word: 'The site team says your fixer\'s work is not done. Your fixer is asked to finish it.' }, wait: { tone: 'fixing', word: 'The site team checks your fixer\'s photo.' } } as const;

/** One numbered face per fixer asked (the number on the rings), the price once in, as quoted: the owner's card and the Owners lens. */
export function FixerFaces({ f }: { f: NonNullable<TenantSnag['fixer']> }) {
  return (
    <span className="hl-fx-faces" aria-hidden="true">
      {f.faces.map((x, i) => <span key={x.fixer} className={`hl-fx-face ${FACE[x.status]}`}>{x.price !== undefined && x.status !== 'not_chosen' ? `$${x.price}` : i + 1}</span>)}
    </span>
  );
}

/**
 * The owner's fixer job on the card: one numbered face per fixer asked (the number on the rings), the price once in,
 * then the fixer's done photo and the site team's look at it. A tap reopens What happens next. An open item the owner
 * reported with no job yet gets the same way back in.
 */
function FixerRow({ s, onNext, read }: { s: TenantSnag; onNext?: (ref: string) => void; read?: PhotoReader }) {
  const f = s.fixer;
  const done = usePhotoUrl(f?.done?.photoKey, s.description, read).url;
  if (!f && !(onNext && s.reportedBy === 'you' && isOpen(s))) return null;
  const check = f?.done ? CHECK[f.check ?? 'wait'] : null;
  const faces = f && <FixerFaces f={f} />;
  const label = f ? (f.picked ? `You picked ${f.picked}. What happens next` : `${f.faces.length} fixers asked for a price. What happens next`) : 'What happens next';
  return (
    <div className="hl-fx-row" data-testid={`tfixer-${s.ref}`}>
      {onNext ? (
        <button type="button" className="hl-fx-open" data-testid={`tnext-${s.ref}`} aria-label={label} onClick={() => onNext(s.ref)}>{faces}<span className="w">{f?.picked ?? 'What happens next'}</span><Icon name="chevron" size={14} /></button>
      ) : faces}
      {f?.done && (
        <span className={`hl-fx-done ${check!.tone}`} data-testid={`tfixer-done-${s.ref}`}>
          {done && <img src={done} alt="Your fixer's photo of the finished work" />}
          <span>{check!.word}</span>
        </span>
      )}
    </div>
  );
}

function ReportForm({ rooms, reveal, onCancel, onDone }: { rooms: string[]; reveal: boolean; onCancel: () => void; onDone: (ref: string, next?: { next: Next; words: string; room: string }) => void }) {
  const [room, setRoom] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ dataUrl: string; sha: string; capturedAt: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The owner's own answer: dangerous right now puts the report in front of QA first (urgent), whatever the words say.
  const [danger, setDanger] = useState<boolean | null>(null);
  const [pin, setPin] = useState<Pin | null>(null);
  const box = useRef<HTMLElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const short = text.trim().length < 10;
  const why = !room ? 'Pick a room first.' : short ? 'Say what you see in a few words.' : '';
  // The form opens above the list: bring it into view and tell a screen reader where it is.
  useEffect(() => {
    if (!reveal) return;
    box.current?.scrollIntoView({ block: 'start' });
    head.current?.focus({ preventScroll: true });
  }, [reveal]);
  return (
    <section ref={box} className="hl-tcard form" data-testid="tenant-report" aria-labelledby="t-report-h">
      <h2 ref={head} id="t-report-h" tabIndex={-1}>Report a problem</h2>
      <span className="hl-label" id="t-room-l">Where is it?</span>
      <div className="hl-chips" role="group" aria-label="Room">
        {rooms.map((r) => (
          <button key={r} type="button" aria-pressed={room === r} onClick={() => setRoom(r)}>{r}</button>
        ))}
      </div>
      <label className="hl-label" htmlFor="t-desc">What do you see?</label>
      <textarea id="t-desc" className="hl-input" rows={3} value={text} maxLength={REPORT_MAX} aria-describedby="t-desc-count" onChange={(e) => setText(e.target.value)} placeholder="For example: water seeps out under the shower screen" />
      {/* Empty until the words are near the server's limit (tenantRaiseSnag keeps 1000). */}
      <small id="t-desc-count" className="hl-home-limit" aria-live="polite">{text.length > REPORT_MAX - 100 ? `${text.length} of ${REPORT_MAX} characters` : ''}</small>
      <span className="hl-label" id="t-danger-l">Is it dangerous right now?</span>
      <div className="hl-chips" role="group" aria-labelledby="t-danger-l" data-testid="tenant-danger">
        <button type="button" aria-pressed={danger === true} onClick={() => setDanger(true)} data-testid="tenant-danger-yes">Yes</button>
        <button type="button" aria-pressed={danger === false} onClick={() => setDanger(false)} data-testid="tenant-danger-no">No</button>
      </div>
      <span className="hl-label" id="t-photo-l">Photo (helps the site team)</span>
      {/* A real button instead of the browser's "Choose File / No file chosen". The preview below shows the photo, so the
          line beside the button says only whether there is one: a camera file name ("IMG_2041.jpg") is noise to an owner. */}
      <input ref={fileIn} id="t-photo" type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        try {
          setErr(null);
          setPhoto({ ...(await preparePhoto(f)), name: f.name });
          setPin(null);
        } catch {
          setErr('That file could not be read as a photo.');
        }
      }} />
      <div className="hl-home-file">
        <button type="button" className="hl-btn" aria-describedby="t-photo-l t-photo-name" onClick={() => fileIn.current?.click()}><Icon name="camera" size={16} />{photo ? 'Change photo' : 'Add a photo'}</button>
        <span id="t-photo-name" className="hl-home-file-name">{photo ? 'Photo added' : 'No photo yet'}</span>
      </div>
      {/* Tap on the photo where the problem is: the ring goes with the report, so the crew sees the spot (LookWatch). */}
      {photo && <PinPhoto src={photo.dataUrl} pin={pin} onPin={setPin} alt="Your photo" imgAlt="Your photo" testid="tenant-photo-pin" />}
      {err && <ErrorMsg message={err} />}
      <div className="hl-home-actions">
        <button className="hl-btn primary" data-variant="primary" data-testid="tenant-report-submit" disabled={busy || !room || short} aria-describedby={why ? 't-report-why' : undefined} onClick={async () => {
          setBusy(true);
          setErr(null);
          const r = await call<{ ref: string; next?: Next }>('tenantRaiseSnag', { room, description: text, ...(danger ? { urgent: true } : {}), ...(photo ? { dataUrl: photo.dataUrl, sha: photo.sha, capturedAt: photo.capturedAt, ...(pin ? { photoPin: pin } : {}) } : {}) });
          setBusy(false);
          if (r.ok) onDone(r.data.ref, r.data.next ? { next: r.data.next, words: text, room } : undefined);
          else setErr(r.error.message);
        }}>Send report</button>
        <button className="hl-btn subtle" type="button" onClick={onCancel}>Cancel</button>
        {why && <small id="t-report-why" className="hl-home-why">{why}</small>}
      </div>
    </section>
  );
}

/**
 * After closing, on a fixed item: "Is it fixed?". Yes is kept with its date; No reopens it as a new item that goes
 * through the full procedure (the server decides: canConfirm, tenantConfirmFixed).
 */
function IsItFixed({ s, rules, onAnswered }: { s: TenantSnag; rules?: TenantView['rules']; onAnswered?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [no, setNo] = useState(false);
  const [note, setNote] = useState('');
  const noteId = useId();
  if (s.confirmedAt) return null; // said in the card's sign-off line;
  if (s.cameBack) return <p className="detail" data-testid={`tfixed-back-${s.ref}`}>You told us it is not fixed. It is back on the list, and every repair step is checked again.</p>;
  if (!s.canConfirm) return null;
  const answer = async (fixed: boolean) => {
    setBusy(true);
    setErr(null);
    const r = await call('tenantConfirmFixed', { ref: s.ref, fixed, ...(fixed ? {} : { note }) });
    setBusy(false);
    if (r.ok) onAnswered?.();
    else setErr(r.error.message);
  };
  return (
    <div className="hl-tfixed" data-testid={`tfixed-${s.ref}`}>
      <b>Is it fixed?</b>
      {/* The photos are at the top of the card. The AI line about them is a suggestion; you decide. */}
      {s.beforeAfter?.compare && (
        <div className="hl-tfixed-ba" data-testid={`tfixed-ba-${s.ref}`}>
          <AiLine compare={s.beforeAfter.compare} />
        </div>
      )}
      {no ? (
        <>
          <label className="hl-label" htmlFor={noteId}>What do you still see?</label>
          <textarea id={noteId} className="hl-input" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          <div className="hl-home-actions">
            <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => answer(false)} data-testid={`tfixed-no-send-${s.ref}`}>Send it back</button>
            <button className="hl-btn subtle" disabled={busy} onClick={() => setNo(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="hl-home-actions">
          <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => answer(true)} data-testid={`tfixed-yes-${s.ref}`}>Yes, it is fixed</button>
          <button className="hl-btn" disabled={busy} onClick={() => setNo(true)} data-testid={`tfixed-no-${s.ref}`}>No, it's not</button>
        </div>
      )}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}

function SignOff({ v, onDone }: { v: TenantView; onDone: () => void }) {
  const [name, setName] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = v.snags.filter(isOpen).length;
  const ready = ok && name.trim().length >= 2;
  return (
    <section className={`hl-tcard signoff${v.ack ? ' signed' : ''}`} data-testid="tenant-signoff" aria-labelledby="t-sign-h">
      <h2 id="t-sign-h">Handover sign-off</h2>
      {v.ack ? (
        <div>
          <p className="detail" data-testid="signoff-done">Signed by <b>{v.ack.name}</b> on {fmtDate(v.ack.at, v.rules)}. {v.ack.openAtSignOff ? `${v.ack.openAtSignOff} item${v.ack.openAtSignOff > 1 ? 's were' : ' was'} still open and stay${v.ack.openAtSignOff > 1 ? '' : 's'} on the builder's list.` : 'Nothing was open.'}</p>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ready || busy) return;
            setBusy(true);
            setErr(null);
            const r = await call('tenantAcknowledge', { name, accept: ok });
            setBusy(false);
            if (r.ok) onDone();
            else setErr(r.error.message);
          }}
        >
          {/* The keys changed hands at closing (the earlier date); this signs off the punch list, so the dates read in order. */}
          <p>{v.possessionDate ? `Handed over at ${v.rules.handoverWord} on ${fmtDate(v.possessionDate, v.rules)}. ` : ''}{open ? `Sign off the punch list. ${open === 1 ? 'The item not yet fixed stays' : `${open} items not yet fixed stay`} on the builder's list.` : 'Sign off the punch list. Every item is fixed.'}</p>
          <label className="hl-label" htmlFor="t-sign-name">Your full name</label>
          <input id="t-sign-name" className="hl-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Your full name" autoComplete="name" />
          <div className="hl-home-check">
            <input id="t-sign-ok" type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            <label htmlFor="t-sign-ok">I confirm the punch list for {unitWords({ ...v.unit, tower: '' }, v.unit.unitId)}.</label>
          </div>
          {err && <ErrorMsg message={err} />}
          <div className="hl-home-actions">
            <button type="submit" className={`hl-btn${ready ? ' primary' : ''}`} data-variant={(ready) ? 'primary' : undefined} data-testid="signoff-submit" disabled={!ready || busy} aria-describedby={ready ? undefined : 't-sign-why'}>Sign handover</button>
            {!ready && <small id="t-sign-why" className="hl-home-why">Add your name and tick the box to sign.</small>}
          </div>
        </form>
      )}
    </section>
  );
}

const DAY_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAME = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hourOf = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;
/**
 * When crews may work in the home (lane F19): a day of 24 hours with the allowed window lit, and the week's days lit
 * below it. The rule's clause one tap away. From the checked rule the crews' records are held to.
 */
function HoursBand({ h }: { h: NonNullable<TenantView['workHours']> }) {
  const from = hourOf(h.from), to = hourOf(h.to);
  const on = (i: number) => h.days.includes(i + 1) || (i === 6 && h.days.includes(0));
  const words = `Crews work ${h.from} to ${h.to}, ${DAY_NAME.filter((_, i) => on(i)).join(', ')}`;
  return (
    <section className="hl-hours" data-testid="tenant-hours" aria-label={words}>
      <details className="hl-home-more">
        <summary><span><b>Work hours</b> {h.from} to {h.to}</span></summary>
        <p>{words}. {h.cite}.</p>
      </details>
      <div className="hl-hours-day" aria-hidden="true">
        <span className="win" style={{ left: `${(from / 24) * 100}%`, width: `${((to - from) / 24) * 100}%` }} />
        {[0, 6, 12, 18, 24].map((t) => <i key={t} style={{ left: `${(t / 24) * 100}%` }}>{t}</i>)}
      </div>
      <ol className="hl-hours-week" aria-hidden="true">
        {DAY_LETTER.map((d, i) => <li key={i} className={on(i) ? 'on' : ''}>{d}</li>)}
      </ol>
    </section>
  );
}

const KIND_WORD: Record<string, string> = { workmanship: 'Workmanship', systems: 'Systems', structural: 'Structure' };
const yearWord = (n: number) => `${n} ${n === 1 ? 'year' : 'years'}`;
/** One punch item's warranty in a few words: "Systems warranty, 2 years". */
const coverWords = (c: { kind: string; years: number; inside?: boolean | null }) => `${KIND_WORD[c.kind] ?? c.kind} warranty, ${yearWord(c.years)}${c.inside === false ? ', reported after it ended' : ''}`;

/**
 * The builder's warranty in one line, naming the cover for the open problem (else the first one listed); "All dates" opens the
 * warranty by kind of work and the limit to sue, in the rules pack's own words. Information, never a promise.
 */
function Cover({ v, kind }: { v: TenantView; kind?: string }) {
  const classes = v.warranty ?? [];
  if (!v.liabilityEnds && !classes.length) return null;
  const f = (iso?: string) => fmtDate(iso, v.rules);
  const lead = classes.find((w) => w.kind === kind && w.ends);
  return (
    <section className="hl-cover-line" data-testid="tenant-cover" aria-label="Warranty">
      <details className="hl-home-more">
        <summary><span><b>Warranty</b>{lead ? `: ${(KIND_WORD[lead.kind] ?? lead.kind).toLowerCase()} covered to ${f(lead.ends)}` : ''}</span><span className="hl-cover-all">All dates</span></summary>
        {classes.length > 0 && (
          <ul className="hl-warranty" data-testid="tenant-warranty">
            {classes.map((w) => (
              <li key={w.kind}><b>{KIND_WORD[w.kind] ?? w.kind}</b> <span>{w.trades.join(', ')}</span> <span>{yearWord(w.years)}{w.ends ? `, to ${f(w.ends)}` : ''}</span></li>
            ))}
          </ul>
        )}
        <p>{v.possessionDate ? `Counted from ${v.rules.handoverWord} on ${f(v.possessionDate)}.` : ''}{v.liabilityEnds ? ` Limit to sue ends ${f(v.liabilityEnds)}.` : ''}</p>
        <p>The limit to sue is {v.rules.coverLabel}. Repair dates on this page come from the same rules pack.</p>
        {/* The state's rules as a line of days (the site's fix days) and years, each citation behind a tap. */}
        <Suspense fallback={null}><HomeRights rules={v.rules} fixDays={v.fixDays} cover={lead ? { kind: lead.kind, years: lead.years, ends: lead.ends } : undefined} /></Suspense>
        <small>From the {v.rules.label} rules pack, for information only.</small>
      </details>
    </section>
  );
}
