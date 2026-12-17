// "Show the workers": labor is paid per person-day as the lower of the crew claimed and the headcount QA counted.
// When fewer were counted, the contractor shows who worked (LaborAsks: the ask cards and the form, in the portal and
// the Jira app's queue), QA reviews it (LaborReview, on the Site tab) and the billing engineer reads the trail on the
// bill's labor day (LaborTrail). Every rule and every sentence about money comes from the server
// (src/core/laborEvidence.ts, src/service/billing.ts); nothing here decides anything.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { LaborDayView, LaborEvidenceList } from '@app/service/billing';
import { EVIDENCE_NOTE_MAX, EVIDENCE_PHOTOS_MAX, MARK_TEXT, evidenceLine, photoMark, shortDay, type EvidencePhoto, type EvidenceView, type LaborAsk, type PhotoMark } from '@app/core/laborEvidence';
import type { LabourDay } from '@app/core/muster';
import type { Result } from '@app/core/types';
import { exifCapturedAt } from '@app/core/exif';
import { money } from '@app/core/bill';
import { call, useAfterWrite } from './api';
import { preparePhoto } from './photo';
import { dayTime } from './clock';
import { Icon } from './icons';
import { Thumb } from './Decide';
import './styles/labor.css';


const workers = (n: number) => `${n} ${n === 1 ? 'worker' : 'workers'}`;

// ---------- photos ----------
/** A stored evidence photo, or for the seeded demo its AI sample file. */
function usePhoto(key: string): { src?: string; sample: boolean } {
  const seed = key.startsWith('seed/') ? `./seed/${key.split('/').pop()}.jpg` : undefined;
  const [src, setSrc] = useState<string | undefined>(seed);
  useEffect(() => {
    if (seed) return setSrc(seed);
    let live = true;
    call<{ dataUrl?: string }>('getPhoto', { photoKey: key }).then((r) => live && r.ok && setSrc(r.data.dataUrl));
    return () => {
      live = false;
    };
  }, [key]);
  return { src, sample: !!seed };
}

const Mark = ({ mark }: { mark?: PhotoMark }) => (mark ? <figcaption className="hl-lab-mark" data-testid="labor-mark">{MARK_TEXT[mark]}</figcaption> : null);

/** One evidence photo with the server's mark under it. big: wide enough to count the people in it. */
function EvPhoto({ p, alt, testid, big, bare }: { p: EvidencePhoto; alt: string; testid: string; big?: boolean; bare?: boolean }) {
  const { src, sample } = usePhoto(p.key);
  const words = sample ? `AI-generated sample photo: ${alt}` : alt;
  return (
    <figure className={`hl-lab-photo${big ? ' big' : ''}`}>
      <span className="hl-lab-pic">
        {src ? <img className="hl-thumb" src={src} alt={words} data-testid={testid} loading="lazy" /> : <Thumb alt={words} size={56} />}
        {sample && big && <span className="hl-illus-tag" aria-hidden="true">AI sample</span>}
      </span>
      {/* A small square has no room for the tag on the picture: it goes under it. bare: the row's lead picture only. */}
      {sample && !big && !bare && <figcaption className="hl-lab-sample" aria-hidden="true">AI sample</figcaption>}
      {!bare && <Mark mark={p.mark} />}
    </figure>
  );
}

function Photos({ e, testid, big }: { e: EvidenceView; testid: string; big?: boolean }) {
  return (
    <div className="hl-lab-photos">
      {e.photos.map((p, n) => <EvPhoto key={p.key} p={p} alt={`Crew at work, photo ${n + 1}`} testid={testid} big={big} />)}
      {e.sheet && <EvPhoto p={e.sheet} alt="Sign-in sheet or gate log" testid={testid} big={big} />}
    </div>
  );
}

type Shot = { dataUrl: string; capturedAt?: string };
// Up to four photos ride one invoke (500 KB), so each is held to about 100,000 characters.
const SHOT_MAX = 100_000;
async function fit(dataUrl: string): Promise<string> {
  if (dataUrl.length <= SHOT_MAX) return dataUrl;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const c = document.createElement('canvas');
  for (let scale = 0.85; ; scale *= 0.85) {
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', 0.6);
    if (out.length <= SHOT_MAX || scale < 0.3) return out;
  }
}
/** A picked file made ready. The capture time is sent only when the file carries its own (EXIF); else the server marks it. */
async function readShot(f: File): Promise<Shot> {
  let capturedAt: string | undefined;
  try {
    capturedAt = exifCapturedAt(new Uint8Array(await f.slice(0, 256 * 1024).arrayBuffer()));
  } catch {
    capturedAt = undefined;
  }
  const dataUrl = await fit((await preparePhoto(f)).dataUrl);
  return { dataUrl, ...(capturedAt ? { capturedAt } : {}) };
}

// ---------- the contractor: ask cards and the form ----------
export type Ask = Pick<LaborAsk, 'woId' | 'day' | 'notSeen' | 'withheld' | 'currency' | 'reason' | 'text'> & { state: LaborAsk['state'] | 'clear' };
export type EvidenceBody = { day: string; photos: Shot[]; sheet?: Shot; names: string; note: string };
type Sent = { marked: number; text: string };
type Sender = (a: Ask, body: EvidenceBody) => Promise<Result<Sent>>;

function Form({ a, send, timeZone, onClose, onSent }: { a: Ask; send: Sender; timeZone?: string; onClose: () => void; onSent: () => void }) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const sheetFile = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Shot[]>([]);
  const [sheet, setSheet] = useState<Shot | null>(null);
  const [names, setNames] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // a double tap lands before React re-renders; the ref stops the second upload
  const [sent, setSent] = useState<Sent | null>(null);
  useEffect(() => {
    box.current?.showModal();
  }, []);
  const read = async (files: FileList | null, put: (shots: Shot[]) => void) => {
    setErr(null);
    try {
      const shots: Shot[] = [];
      for (const f of [...(files ?? [])].slice(0, EVIDENCE_PHOTOS_MAX)) shots.push(await readShot(f));
      put(shots);
    } catch {
      setErr('That file could not be read as a photo. Try another.');
    }
  };
  const addPhotos = (files: FileList | null) => read(files, (shots) => setPhotos((p) => [...p, ...shots].slice(0, EVIDENCE_PHOTOS_MAX)));
  // What the server will mark, said before Send: no capture time always; another day only when the site's zone is known.
  const markOf = (s: Shot): PhotoMark | undefined => (!s.capturedAt ? 'no_date' : timeZone ? photoMark(s.capturedAt, a.day, timeZone) : undefined);
  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErr(null);
    const r = await send(a, { day: a.day, photos, ...(sheet ? { sheet } : {}), names, note });
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setSent(r.data);
    onSent();
  };
  const full = photos.length >= EVIDENCE_PHOTOS_MAX;
  return (
    <dialog ref={box} className="hl-lab-dialog" aria-labelledby={`${id}-t`} onClose={onClose}>
      {sent ? (
        <div className="hl-lab-form">
          <h2 id={`${id}-t`} role="status" data-testid="labor-sent"><Icon name="check" size={20} /> {sent.text}</h2>
          {sent.marked > 0 && <p className="hl-lab-mark" data-testid="labor-mark">{sent.marked === 1 ? '1 photo was not dated that day, so it is marked.' : `${sent.marked} photos were not dated that day, so they are marked.`}</p>}
          <button type="button" className="hl-btn primary big" data-variant="primary" autoFocus onClick={() => box.current?.close()}>Done</button>
        </div>
      ) : (
        <div className="hl-lab-form" data-testid="labor-form">
          <h2 id={`${id}-t`}>Show who worked</h2>
          <p className="hl-lab-lead">{a.text.replace(/ Show who worked\.$/, '')}</p>
          <fieldset className="hl-lab-set">
            <legend>Photos of the crew at work that day</legend>
            {photos.length > 0 && (
              <div className="hl-lab-photos">
                {photos.map((s, n) => (
                  <figure key={n} className="hl-lab-photo big">
                    <span className="hl-lab-pic">
                      <img className="hl-thumb" src={s.dataUrl} alt={`Your crew photo ${n + 1}`} />
                      <button type="button" className="hl-lab-drop" aria-label={`Remove crew photo ${n + 1}`} onClick={() => setPhotos(photos.filter((_, i) => i !== n))}><Icon name="x" size={14} /></button>
                    </span>
                    <Mark mark={markOf(s)} />
                  </figure>
                ))}
              </div>
            )}
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Take a photo of the crew" onChange={async (e) => { await addPhotos(e.target.files); e.target.value = ''; }} />
            <input ref={gallery} type="file" accept="image/*" multiple hidden aria-label="Choose crew photos from the gallery" data-testid="labor-photo-file" onChange={async (e) => { await addPhotos(e.target.files); e.target.value = ''; }} />
            {!full && (
              <div className="hl-lab-pick">
                <button type="button" className={`hl-btn big${photos.length ? '' : ' primary'}`} data-variant={(photos.length) ? undefined : 'primary'} onClick={() => camera.current?.click()}><Icon name="camera" size={20} /> Take photo</button>
                <button type="button" className="hl-btn big" onClick={() => gallery.current?.click()}>Choose from gallery</button>
              </div>
            )}
            <span className="hl-helper">{full ? `${EVIDENCE_PHOTOS_MAX} photos added, the most one request takes.` : `Up to ${EVIDENCE_PHOTOS_MAX} photos.`}</span>
          </fieldset>
          <div className="hl-field">
            <label htmlFor={`${id}-names`}>Names of the workers</label>
            <input id={`${id}-names`} className="hl-input" data-testid="labor-names" value={names} autoComplete="off" aria-describedby={`${id}-names-h`} onChange={(e) => setNames(e.target.value)} />
            <span id={`${id}-names-h`} className="hl-helper">Commas between names.</span>
          </div>
          <fieldset className="hl-lab-set">
            <legend>Sign-in sheet or gate log (optional)</legend>
            <input ref={sheetFile} type="file" accept="image/*" hidden aria-label="Photo of the sign-in sheet or gate log" data-testid="labor-sheet-file" onChange={async (e) => { await read(e.target.files, (shots) => setSheet(shots[0] ?? null)); e.target.value = ''; }} />
            {sheet && (
              <figure className="hl-lab-photo big">
                <span className="hl-lab-pic">
                  <img className="hl-thumb" src={sheet.dataUrl} alt="Your photo of the sign-in sheet or gate log" />
                  <button type="button" className="hl-lab-drop" aria-label="Remove the sheet photo" onClick={() => setSheet(null)}><Icon name="x" size={14} /></button>
                </span>
                <Mark mark={markOf(sheet)} />
              </figure>
            )}
            {!sheet && <button type="button" className="hl-btn" onClick={() => sheetFile.current?.click()}><Icon name="doc" size={16} /> Add a photo of the sheet</button>}
          </fieldset>
          <div className="hl-field">
            <label htmlFor={`${id}-note`}>Note (optional)</label>
            <textarea id={`${id}-note`} className="hl-textarea" rows={2} maxLength={EVIDENCE_NOTE_MAX} data-testid="labor-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {err && <div className="hl-msg error" role="alert" data-testid="labor-error">{err}</div>}
          <div className="hl-lab-acts">
            <button type="button" className="hl-btn primary big" data-variant="primary" data-testid="labor-send" disabled={busy} onClick={submit}>{busy ? 'Sending...' : 'Send'}</button>
            <button type="button" className="hl-btn big" disabled={busy} onClick={() => box.current?.close()}>Back</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** One card per day with workers not seen on site: the ask, the amount, where it stands. A tap opens the form. */
export function LaborAsks({ asks, send, onSent, timeZone, noMoney }: { asks: Ask[]; send: Sender; onSent: () => void; timeZone?: string; /** The job's money line already says the dollars. */ noMoney?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const list = asks.filter((a) => a.state !== 'clear');
  if (!list.length) return null;
  const idOf = (a: Ask) => `${a.woId}|${a.day}`;
  const many = new Set(list.map((a) => a.woId)).size > 1;
  const cur = list.find((a) => idOf(a) === open);
  return (
    <section className="hl-lab-asks" aria-label="Workers not seen on site">
      {list.map((a) => {
        const body = (
          <>
            <Icon name="crew" size={20} />
            <span className="hl-lab-ask-text">
              <b>{a.text}</b>
              {((a.withheld !== undefined && !noMoney) || many) && <span>{a.withheld !== undefined && !noMoney ? `${money(a.withheld, a.currency)} withheld.` : ''}{many ? ` ${a.woId}` : ''}</span>}
              {a.state === 'waiting' && <span className="wait"><Icon name="clock" size={14} /> Your evidence is with the site engineer for review.</span>}
              {a.state === 'rejected' && <span className="refused" data-testid="labor-reason">Not accepted: {a.reason}</span>}
            </span>
            {a.state !== 'waiting' && <span className="hl-btn hl-lab-go"><Icon name="camera" size={16} /> Add crew photos</span>}
          </>
        );
        return a.state === 'waiting' ? (
          <div key={idOf(a)} className="hl-lab-ask waiting" data-testid={`labor-ask-${a.day}`}>{body}</div>
        ) : (
          <button key={idOf(a)} type="button" className={`hl-lab-ask ${a.state}`} data-testid={`labor-ask-${a.day}`} onClick={() => setOpen(idOf(a))}>{body}</button>
        );
      })}
      {cur && <Form key={idOf(cur)} a={cur} send={send} timeZone={timeZone} onClose={() => setOpen(null)} onSent={onSent} />}
    </section>
  );
}

/** The Jira app's contractor view: the company's crew evidence days (null until read, or when it may not send). */
export function useQueueLaborAsks(refresh?: unknown): { days: LaborDayView[] | null; reload: () => void } {
  const [d, setD] = useState<LaborEvidenceList | null>(null);
  const load = useCallback(() => {
    call<LaborEvidenceList>('laborEvidence').then((r) => setD(r.ok ? r.data : null));
  }, []);
  useEffect(load, [load, refresh]);
  return { days: d?.canSend ? d.days : null, reload: load };
}

/** Crew evidence cards in the Jira app's queue: on their own job, or (no job in the queue) under the jobs. */
export function QueueLaborAsks({ asks, onSent, noMoney }: { asks: LaborDayView[]; onSent: () => void; noMoney?: boolean }) {
  return <LaborAsks asks={asks} noMoney={noMoney} send={(a, body) => call<Sent>('submitLaborEvidence', { woId: a.woId, ...body })} onSent={onSent} />;
}

// ---------- QA: the review ----------
function ReviewRow({ d, timeZone, onDone }: { d: LaborDayView; timeZone?: string; onDone: (text: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(String(d.notSeen));
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const ev = [...d.evidence].reverse().find((e) => e.status === 'waiting');
  if (!ev) return null;
  const decide = async (decision: 'accept' | 'reject') => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErr(null);
    const r = await call<{ status: string; headcount: number; accepted?: number }>('reviewLaborEvidence', { woId: d.woId, day: d.day, evidenceId: ev.id, decision, ...(decision === 'accept' && count !== '' ? { accepted: Number(count) } : {}), reason });
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onDone(decision === 'accept'
      ? `${r.data.accepted} more ${r.data.accepted === 1 ? 'worker' : 'workers'} accepted. The headcount for ${shortDay(d.day)} is now ${r.data.headcount}.`
      : `Evidence for ${shortDay(d.day)} rejected. ${d.contractor} reads your reason and can send more.`);
  };
  return (
    <li className="hl-lab-row">
      <button type="button" className="hl-lab-rowhead" aria-expanded={open} aria-controls={`${id}-p`} data-testid={`labor-review-${d.woId}-${d.day}`} onClick={() => setOpen(!open)}>
        <EvPhoto p={ev.photos[0]} alt="Crew at work" testid="labor-review-thumb" bare />
        <span className="hl-lab-ask-text">
          <b>{d.contractor} says {d.claimed} worked on {shortDay(d.day)}. You counted {d.seen}.</b>
          {/* The Site tab carries no money (owner): QA decides who was on site, the bill prices it. */}
          <span>{d.woId}</span>
        </span>
        <Icon name={open ? 'caretDown' : 'chevron'} size={16} />
      </button>
      {open && (
        <div id={`${id}-p`} className="hl-lab-panel">
          <Photos e={ev} testid="labor-ev-photo" big />
          <p className="hl-lab-fact"><Icon name="crew" size={16} /> <span>{ev.names.join(', ')}</span></p>
          {ev.note && <p className="hl-lab-fact"><Icon name="chat" size={16} /> <span>{ev.note}</span></p>}
          <p className="hl-helper">Sent {dayTime(ev.at, timeZone)}</p>
          <div className="hl-lab-decide">
            <div className="hl-field">
              <label htmlFor={`${id}-n`}>More workers the photos show</label>
              <input id={`${id}-n`} className="hl-input" type="number" inputMode="numeric" min={1} max={d.notSeen} step={1} data-testid="labor-accept-count" value={count} aria-describedby={`${id}-nh`} onChange={(e) => setCount(e.target.value === '' ? '' : String(Math.min(d.notSeen, Number(e.target.value))))} />
              <span id={`${id}-nh`} className="hl-helper">At most {d.notSeen}, the {d.notSeen === 1 ? 'one' : 'ones'} not seen.</span>
            </div>
            <div className="hl-field">
              <label htmlFor={`${id}-r`}>Reason</label>
              <input id={`${id}-r`} className="hl-input" data-testid="labor-review-reason" value={reason} maxLength={EVIDENCE_NOTE_MAX} aria-describedby={`${id}-rh`} onChange={(e) => { setReason(e.target.value); setErr(null); }} />
              <span id={`${id}-rh`} className="hl-helper">Needed to reject. The contractor reads it.</span>
            </div>
          </div>
          {err && <div className="hl-msg error" role="alert" data-testid="labor-review-error">{err}</div>}
          <div className="hl-lab-acts">
            <button type="button" className="hl-btn primary" data-variant="primary" data-testid="labor-accept" disabled={busy} onClick={() => decide('accept')}>Accept</button>
            <button type="button" className="hl-btn" data-testid="labor-reject" disabled={busy} onClick={() => decide('reject')}>Reject</button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Site tab, under the daily headcount: the days whose crew evidence waits on QA. Nothing waiting: nothing shown. */
export function LaborReview({ refreshKey, timeZone }: { refreshKey?: number; timeZone?: string }) {
  const [d, setD] = useState<LaborEvidenceList | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const load = useCallback(() => {
    call<LaborEvidenceList>('laborEvidence').then((r) => setD(r.ok ? r.data : null));
  }, []);
  useEffect(load, [load, refreshKey]);
  useAfterWrite(load);
  if (!d?.canReview) return null;
  const waiting = d.days.filter((x) => x.state === 'waiting');
  if (!waiting.length && !done) return null;
  return (
    <section className="hl-dcard wide hl-lab-review" data-testid="labor-review">
      <h2><Icon name="crew" size={16} /> Crew evidence to review{/* One row needs no count beside it. */}{waiting.length > 1 && <> <span>{waiting.length}</span></>}</h2>
      {done && <p className="hl-msg success" role="status" data-testid="labor-review-done">{done}</p>}
      <ul className="hl-lab-rows">
        {waiting.map((x) => <ReviewRow key={`${x.woId}|${x.day}`} d={x} timeZone={timeZone} onDone={(text) => { setDone(text); load(); }} />)}
      </ul>
    </section>
  );
}

// ---------- the billing engineer: the trail on the bill's labor day ----------
const verdict = (e: EvidenceView, timeZone?: string) =>
  e.status === 'waiting' || !e.review
    ? "Waiting on QA's review."
    : e.status === 'accepted'
      ? `QA accepted ${workers(e.review.accepted ?? 0)}, ${dayTime(e.review.at, timeZone)}: ${e.review.reason}`
      : `QA rejected it, ${dayTime(e.review.at, timeZone)}: ${e.review.reason}`;

/** testid: the pay application's labor line names its own, so the labor day's stays one of a kind on the page. */
export function LaborTrail({ d, timeZone, testid = `labor-trail-${d.day}` }: { d: Pick<LabourDay, 'day' | 'notSeen' | 'evidence'>; timeZone?: string; testid?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const list = d.evidence ?? [];
  if (!list.length) return null;
  return (
    <div className="hl-lab-trail">
      <button type="button" className="hl-link hl-iconlink" aria-expanded={open} aria-controls={id} data-testid={testid} onClick={() => setOpen(!open)}>
        <Icon name="crew" size={14} /> <span data-testid="labor-trail-line">{evidenceLine(d) || 'Crew evidence from the contractor.'}</span>
      </button>
      {open && (
        <ol id={id} className="hl-lab-subs">
          {list.map((e) => (
            <li key={e.id}>
              <Photos e={e} testid="labor-trail-photo" />
              <p>{e.names.length} {e.names.length === 1 ? 'name' : 'names'}, sent {dayTime(e.at, timeZone)}{e.note ? `. Note: ${e.note}` : ''}</p>
              <p className={`hl-lab-verdict ${e.status}`}>{verdict(e, timeZone)}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
