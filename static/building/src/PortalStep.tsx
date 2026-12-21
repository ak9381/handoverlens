// The contractor's screen in the JSM portal: one step at a time, phone first. No Jira licence, no training.
// Photo, reading and a critical step's video. Approving and signing stay with the builder's staff.
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { PortalView, RulesSummary, TenantSnag } from '@app/service/service';
import type { OwnerNext as Next } from '@app/core/ownerNext';
import { TenantSnagCard } from './TenantHome';
import type { PhotoReader } from './BeforeAfter';
// The owner's What happens next: its own chunk, as on the owner home.
const OwnerNext = lazy(() => import('./OwnerNext'));
import type { FixerPortalView } from '@app/service/fixers';
import FixerPortal from './FixerPortal';
import { ReplayButton } from './Replay';
import { formatLimit } from '@app/core/limit';
import { call, isForge, openUrl, portalRequestKey } from './api';
import type { PortalListView } from '@app/service/sendList';
import { RecordList } from './CrewRecord';
import { dueWords, heldWords } from '@app/core/sendList';
import './styles/sendlist.css';
import { preparePhoto } from './photo';
import LookWatch, { PinPhoto, type Pin } from './LookWatch';
import { SayButton } from './speech';
import { newSendId, sendOrKeep, useOutbox } from './outbox';
import OutboxLine from './OutboxLine';
import { parseSpoken, spokenNumber } from '@app/core/spoken';
import type { PhotoLook } from '@app/core/look';
import { ErrorMsg, HoldTag, Skeleton, Spinner, Stepper, WhyDisabled } from './ui';
import ContractorActions from './ContractorActions';
import VisitClock from './VisitClock';
import NextJob from './NextJob';
import { PortalPayer } from './Dispute';
import { Icon } from './icons';
import { RecordVideo } from './Inspection';
import { DoorField, useDoorCode } from './DoorField';
import { StepMoney } from './CrewMoney';
import WallSection, { hasWall } from './WallSection';
import type { JobMoney } from '@app/core/crewMoney';
import { clockTime, dayTime, zoneOf } from './clock';
import { ReadingBar } from './Decide';
import { LaborAsks } from './LaborEvidence';
import type { Finding } from '@app/core/legalTypes';
import LegalLine from './LegalLine';
import { citeShort, closeRefusal, moreSummary, nudgeReading, readingStep, recordedLine } from './portalMath';

type OwnerView = { issueKey: string; room: string; label: string; detail: string; canConfirm: boolean; confirmed: boolean; comeback?: string; look?: PhotoLook; pinPhoto?: string; card?: TenantSnag; comebackCard?: TenantSnag; next?: Next; rules?: RulesSummary };
// The open request, from Forge's context (the portal frame's URL has none), read once before the screen draws.
let openRequest: string | undefined;
const requestParam = () => openRequest;

/** The portal request decides the screen: an owner's own report, or a contractor's repair steps. */
export default function PortalStep() {
  const [owner, setOwner] = useState<OwnerView | null | undefined>(undefined);
  const [fixer, setFixer] = useState<FixerPortalView | null | undefined>(undefined);
  const [list, setList] = useState<CrewList | null>(null);
  useEffect(() => {
    portalRequestKey().catch(() => undefined).then((k) => { openRequest = k; }).then(() => call<OwnerView>('ownerView', { requestKey: requestParam() })).then(async (r) => {
      // Not an owner's report: maybe a fixer's own request (joining, or a job to price), or a contractor's list.
      if (!r.ok) {
        const [f, l] = await Promise.all([call<FixerPortalView>('fixerPortalView', { requestKey: requestParam() }), call<CrewList>('portalListView', { requestKey: requestParam() })]);
        setFixer(f.ok ? f.data : null);
        setList(l.ok ? l.data : null);
      }
      setOwner(r.ok ? r.data : null);
    });
  }, []);
  if (owner === undefined) return <Spinner />;
  if (owner) return <OwnerScreen v={owner} onChange={setOwner} />;
  if (fixer) return <FixerPortal v={fixer} onChange={setFixer} />;
  if (list) return <CrewListScreen v={list} />;
  return <ContractorStep />;
}

type CrewList = PortalListView;

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The contractor's list request: their record on top, then every open item as the job tile they know from the next job
 * (photo, the tower with its floor lit), each opening that item's own step screen in the portal.
 */
function CrewListScreen({ v }: { v: CrewList }) {
  // In the preview the portal is this page, so a row opens the item's request here.
  const href = (i: CrewList['items'][number]) => (isForge ? i.link : i.requestKey ? `?mock&view=portal&request=${i.requestKey}` : undefined);
  return (
    <div className="hl-portal" data-testid="crew-list">
      <h1 className="hl-portal-title">{v.company}: {v.items.length} open {v.items.length === 1 ? 'item' : 'items'}</h1>
      {v.sent && <p className="hl-portal-lead" data-testid="crew-list-sent">{v.sent}</p>}
      <RecordList rows={v.record ?? []} />
      <ul className="hl-plist hl-jobtiles">
        {v.items.map((i) => (
          <li key={i.issueKey} data-testid={`crew-list-${i.issueKey}`}>
            {i.tile ? (
              <NextJob job={{ ...i.tile, ...(i.link ? { link: i.link } : {}) }} label={i.next} testid={`crew-job-${i.issueKey}`}>
                <span className="hl-plist-what">{i.wrong}</span>
                {i.due && <span className={`hl-plist-due${i.due < v.day ? ' late' : ''}`}>{upper(dueWords(i.due, v.day))}</span>}
                {!!i.held && <span className="hl-plist-due held">{heldWords(i)}</span>}
              </NextJob>
            ) : (
            <a href={href(i)} onClick={isForge && i.link ? (e) => { e.preventDefault(); void openUrl(i.link!); } : undefined}>
              <span className="hl-plist-where"><HoldTag issueKey={i.issueKey} /> {i.unit}, {i.room}</span>
              <span className="hl-plist-what">{i.wrong}</span>
              <span className="hl-plist-next">{i.next}</span>
              {i.due && <span className={`hl-plist-due${i.due < v.day ? ' late' : ''}`}>{upper(dueWords(i.due, v.day))}</span>}
              {!!i.held && <span className="hl-plist-due held">{heldWords(i)}</span>}
            </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The owner card's photos: getPhoto is staff only, so the portal reads them through the owner's own request. */
const ownerRead: PhotoReader = (photoKey) => call<{ dataUrl?: string }>('ownerCardPhoto', { requestKey: requestParam(), photoKey }).then((r) => (r.ok && r.data.dataUrl ? r.data.dataUrl : null));

function OwnerScreen({ v, onChange }: { v: OwnerView; onChange: (v: OwnerView) => void }) {
  const [note, setNote] = useState('');
  const [no, setNo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const answer = async (fixed: boolean) => {
    setBusy(true);
    setErr(null);
    const r = await call<{ comeback?: string }>('ownerConfirm', { requestKey: requestParam(), fixed, note });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    const again = await call<OwnerView>('ownerView', { requestKey: requestParam() });
    if (again.ok) onChange(again.data);
  };
  return (
    <div className="hl-portal" data-testid="owner-portal">
      <h1 className="hl-portal-title"><HoldTag issueKey={v.issueKey} proven={v.confirmed} /> {v.room}: {v.label}</h1>
      {/* One plain line: where it stands, and the owner's own answer once given. No banner. */}
      <p className="hl-portal-lead" role="status" data-testid="owner-detail">{v.detail}{v.confirmed ? ' You said it is fixed.' : ''}</p>
      {v.comeback && <div className="hl-msg info">We reopened it as {v.comebackCard ? <a href={`#tsnag-${v.comebackCard.ref}`} data-testid="owner-comeback-link" onClick={(e) => { e.preventDefault(); document.getElementById(`tsnag-${v.comebackCard!.ref}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{v.comeback}</a> : v.comeback}. Every repair step is checked this time.</div>}
      {v.canConfirm && !no && (
        <fieldset className="hl-portal-ask">
          <legend>Is it fixed?</legend>
          <button className="hl-btn primary big" data-variant="primary" disabled={busy} data-testid="owner-yes" onClick={() => answer(true)}>Yes, it is fixed</button>
          <button className="hl-btn big" disabled={busy} data-testid="owner-no" onClick={() => setNo(true)}>No, not fixed</button>
        </fieldset>
      )}
      {v.canConfirm && no && (
        <div className="hl-portal-fields">
          <div className="hl-field">
            <label htmlFor="o-note">What is still wrong?</label>
            <textarea id="o-note" className="hl-textarea" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="hl-portal-ask">
            <button className="hl-btn primary big" data-variant="primary" disabled={busy} onClick={() => answer(false)}>{busy ? 'Sending...' : 'Send'}</button>
            <button className="hl-btn big" disabled={busy} onClick={() => setNo(false)}>Back</button>
          </div>
        </div>
      )}
      {/* A first tap, or one more after a read that failed or was lost (the server sends the photo only while a try is left). */}
      {v.pinPhoto && <OwnerPin photo={v.pinPhoto} onLook={(look) => onChange({ ...v, look, pinPhoto: look.status === 'error' && (look.tries ?? 1) < 2 ? v.pinPhoto : undefined })} />}
      {v.look && <LookWatch initial={v.look} answer={(a) => call<{ look: PhotoLook }>('ownerLookAnswer', { requestKey: requestParam(), answer: a })} failText="The photo could not be read. The site team reads your words." />}
      {err && <ErrorMsg message={err} />}
      {/* The same pictures as the owner home: the photos, the step rail, the due date, then what happens next. */}
      {v.card && <div className="hl-tenant hl-portal-card"><TenantSnagCard s={v.card} rules={v.rules} portal={requestParam() ?? v.issueKey} read={ownerRead} /></div>}
      {/* The comeback, as its own card: the repair checked step by step this time, with its rail and its date. */}
      {v.comebackCard && <div className="hl-tenant hl-portal-card" data-testid="owner-comeback-card"><TenantSnagCard s={v.comebackCard} rules={v.rules} portal={requestParam() ?? v.issueKey} read={ownerRead} /></div>}
      {/* The portal's own fixer calls, scoped to this request: the rings, Ask for a price, the replies and the pick. */}
      {v.next && <Suspense fallback={null}><OwnerNext next={v.next} rules={v.rules} portal={requestParam() ?? v.issueKey} words={v.card?.description} room={v.room} jobId={v.card?.fixer?.jobId} /></Suspense>}
    </div>
  );
}

/** The resident's own report photo: a tap where the problem is, then the photo read (a suggestion for the site team). */
function OwnerPin({ photo, onLook }: { photo: string; onLook: (l: PhotoLook) => void }) {
  const [spot, setSpot] = useState<Pin | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const read = async () => {
    if (!spot) return;
    setBusy(true);
    setErr(null);
    // The pin only: the server cuts the square from the stored photo, never from a picture this page sends.
    const r = await call<{ look: PhotoLook }>('ownerPinLook', { requestKey: requestParam(), pointX: spot.x, pointY: spot.y });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onLook(r.data.look);
  };
  return (
    <section className="hl-portal-fields" data-testid="owner-pin" aria-labelledby="o-pin">
      <h2 id="o-pin" className="hl-helper">Tap your photo where the problem is.</h2>
      <PinPhoto src={photo} pin={spot} onPin={setSpot} alt="Your photo of the problem" testid="owner-pin-photo" />
      <button type="button" className="hl-btn primary big" data-testid="owner-pin-read" disabled={busy || !spot} onClick={read}>{busy ? 'Reading the photo' : 'Read my photo'}</button>
      {err && <ErrorMsg message={err} />}
    </section>
  );
}

type Cell = 'done' | 'wait' | 'next' | 'rejected' | 'locked';
const CELL_ICON = { done: 'check', wait: 'clock', next: 'camera', rejected: 'camera', locked: 'lock' } as const;

/**
 * The proof rail built from the counts the portal has: green for the proven steps, amber for a step saved and
 * waiting on someone else, a ring on the step to record now, locks after it. Never more green than the server counted.
 */
function railCells(v: PortalView): Cell[] {
  const pending = new Set([...v.waitingOnWitness, ...(v.claims ?? []).map((c) => c.seq)]);
  let green = v.done;
  return Array.from({ length: v.total }, (_, n) => {
    const seq = n + 1;
    if (v.next && seq === v.next.seq) return v.next.retry ? 'rejected' : 'next';
    if (pending.has(seq)) return 'wait';
    if (v.next && seq > v.next.seq) return 'locked';
    if (green > 0) {
      green -= 1;
      return 'done';
    }
    return v.planApproved && v.next ? 'wait' : 'locked';
  });
}

function PortalRail({ v }: { v: PortalView }) {
  const cells = railCells(v);
  return (
    <div className="hl-prail" data-testid="portal-rail" style={{ ['--cols' as string]: v.total }} role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={v.total} aria-valuenow={v.done} aria-valuetext={`${v.done} of ${v.total} steps proven`}>
      {cells.map((k, n) => (
        <span key={n} className={k} style={{ ['--i' as string]: n }} aria-hidden="true">
          <i><Icon name={CELL_ICON[k]} size={16} /></i>
          <b>{n + 1}</b>
        </span>
      ))}
    </div>
  );
}

/** While the step loads: the head, the rail and the camera frame, in the shape they will take. */
function PortalSkeleton() {
  return (
    <div className="hl-portal" aria-busy="true">
      <span className="hl-sr" data-sr role="status" aria-label="Loading" />
      <Skeleton width="45%" height={20} />
      <Skeleton width="70%" height={28} />
      <Skeleton height={38} />
      <Skeleton width="80%" height={24} />
      <Skeleton className="hl-pframe-skel" height={80} />
    </div>
  );
}

/** A reading the step asks for: a stepper the thumb can hit, the number typed if needed, and the bar against its limit. */
function ReadingField({ value, onChange, limit }: { value: string; onChange: (v: string) => void; limit: NonNullable<PortalView['next']>['limit'] }) {
  const [heard, setHeard] = useState<string | null>(null);
  const by = readingStep(limit);
  const said = (t: string) => {
    const n = spokenNumber(t);
    setHeard(n === undefined ? `We heard "${t}" but no number, so type the reading in the box.` : null);
    if (n !== undefined) onChange(String(n));
  };
  const n = Number(value);
  const typed = value !== '' && Number.isFinite(n);
  return (
    <div className="hl-field hl-preading">
      <label htmlFor="p-reading">Reading{limit ? ` (${limit.unit})` : ''}</label>
      <div className="hl-stepper">
        <button type="button" className="hl-btn" aria-label="Lower: reading" disabled={!typed || n <= 0} onClick={() => onChange(nudgeReading(value, -by))}>−</button>
        <input id="p-reading" className="hl-input" data-testid="portal-reading" inputMode="decimal" value={value} placeholder="0" aria-describedby="p-reading-h" onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} />
        <button type="button" className="hl-btn" aria-label="Higher: reading" onClick={() => onChange(nudgeReading(value, by))}>+</button>
      </div>
      <SayButton label="Say the reading" testid="portal-reading-say" onText={said} />
      {heard && <span className="hl-helper" role="status" data-testid="portal-reading-heard">{heard}</span>}
      {limit && typed ? (
        <div id="p-reading-h"><ReadingBar value={n} unit={limit.unit} limit={limit.value} op={limit.op} /></div>
      ) : (
        <span id="p-reading-h" className="hl-helper">{limit ? `Limit ${formatLimit(limit)}` : 'Type what the gauge shows.'}</span>
      )}
    </div>
  );
}

type Recorded = { seq: number; at: string; line: string };

function ContractorStep() {
  const [v, setV] = useState<PortalView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<string | undefined>(undefined);
  const [perr, setPerr] = useState<string | null>(null);
  const [reading, setReading] = useState('');
  const [crew, setCrew] = useState('');
  const [mat, setMat] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // a double tap lands before React re-renders; the ref stops the second upload
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  // After Record: the step and time, who was told, and the way on to the next step.
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [more, setMore] = useState(false);
  // A failed upload keeps the photo and the numbers, so Retry sends the same thing again.
  const [failed, setFailed] = useState<string | null>(null);
  // Receipts: the slip being confirmed, and a refusal shown under its own button.
  const [slipBusy, setSlipBusy] = useState<string | null>(null);
  const [slipErr, setSlipErr] = useState<{ slipId: string; text: string; demo?: boolean } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const takeBtn = useRef<HTMLButtonElement>(null);
  const door = useDoorCode(`portal-${requestParam() ?? ''}`);
  // What this job holds on its open pay app: null when nothing, undefined until read (or when the read failed).
  const [job, setJob] = useState<JobMoney | null | undefined>(undefined);
  // "Say materials and labor": what was heard, and anything said that is not on this step's list (shown, never counted).
  const [heard, setHeard] = useState<string | null>(null);
  // Steps kept on this phone until there is signal (Android's Outbox): sent again on load and when back online.
  const scope = `portal:${requestParam() ?? ''}`;
  const waiting = useOutbox(scope);
  const load = async () => {
    const requestKey = requestParam();
    // Side by side: the step paints once with its money line, so the photo and the fold below never jump.
    const [r, m] = await Promise.all([call<PortalView>('portalView', { requestKey }), call<{ job?: JobMoney }>('portalMoney', { requestKey })]);
    if (r.ok) {
      setJob(m.ok ? m.data.job ?? null : undefined);
      setV(r.data);
    } else setErr(r.error.message);
  };
  useEffect(() => {
    load();
  }, []);
  const step = v?.next ?? null;
  // portalView's step carries legal (the server's stepLine, contractor rules only) once the legal desk is there.
  const stepLegal = (step as { legal?: Finding[] } | null)?.legal;
  // The crew starts at the allowance; the contractor changes it only when more people were needed.
  useEffect(() => {
    setCrew(step?.crewMax !== undefined ? String(step.crewMax) : '');
  }, [step?.seq, step?.crewMax]);
  if (err) return <div className="hl-portal"><ErrorMsg message={err} /></div>;
  if (!v) return <PortalSkeleton />;
  const onFile = async (f?: File) => {
    setPerr(null);
    if (!f) return;
    try {
      const p = await preparePhoto(f);
      setPhoto(p.dataUrl);
      setCapturedAt(p.capturedAt);
    } catch {
      setPerr('That file could not be read as a photo. Take it again.');
    }
  };
  // A claim sent back keeps its photo and reading: only the numbers are entered again.
  const numbersOnly = !!step?.numbersOnly;
  const save = async () => {
    if (!step || (!photo && !numbersOnly) || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    setFailed(null);
    const claim = { ...(crew !== '' ? { crew: Number(crew) } : {}), ...(mat !== '' ? { materialQty: Number(mat) } : {}) };
    const evidence = numbersOnly ? { dataUrl: '' } : { dataUrl: photo, reading: reading === '' ? undefined : Number(reading), capturedAt, ...(v?.doorCodes ? { doorCode: door.code } : {}) };
    // notified: the person the loop told, when the server names one (optional, so a server without it still reads).
    const sent = await sendOrKeep<{ status: string; claim?: string; notified?: string }>(scope, 'portalRecordStep', { seq: step.seq, ...evidence, ...claim, requestKey: requestParam(), clientId: newSendId() }, `Step ${step.seq}`);
    busyRef.current = false;
    setBusy(false);
    // Kept: the photo stays on screen and the outbox line below says, once, that it waits.
    if (sent.kept) return;
    const r = sent.r;
    if (!r.ok) return setFailed(r.error.message);
    if (v?.doorCodes && !numbersOnly) door.keep(door.code);
    // A rejection (reading out of limit) stays on the step: the contractor fixes it and records it again.
    if (r.data.status === 'rejected') setMsg({ kind: 'error', text: `Step ${step.seq} saved but outside the limit. Fix it and record it again.` });
    else setRecorded({ seq: step.seq, at: new Date().toISOString(), line: recordedLine(r.data.status, r.data.claim, r.data.notified) });
    setPhoto(null);
    setReading('');
    setMat('');
    setMore(false);
    load();
  };
  const next = () => {
    setRecorded(null);
    requestAnimationFrame(() => takeBtn.current?.focus());
  };
  const received = async (sl: NonNullable<PortalView['materialsToConfirm']>[number], demoOverride = false) => {
    setSlipBusy(sl.slipId);
    setSlipErr(null);
    const r = await call<{ slipId: string }>('portalConfirmReceipt', { slipId: sl.slipId, requestKey: requestParam(), ...(demoOverride ? { demoOverride: true } : {}) });
    setSlipBusy(null);
    // In demo mode one person plays the store and the crew: the server says so, and offers the demo-only path.
    if (!r.ok) return setSlipErr({ slipId: sl.slipId, text: r.error.message, demo: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride });
    setMsg({ kind: 'success', text: `Receipt confirmed: ${sl.qty} ${sl.unit} ${sl.name}.` });
    load();
  };
  const slips = v.materialsToConfirm ?? [];
  const quick = v.total === 1;
  // The wall in section for a waterproofing procedure: drawn only once the server sends the procedure and its proven steps.
  const wv = v as PortalView & { procedureId?: string; proven?: number[] };
  const wall = wv.procedureId && wv.proven && hasWall(wv.procedureId) ? { procedureId: wv.procedureId, proven: wv.proven } : null;
  const zone = zoneOf(v.rules);
  const over = !!step && ((step.crewMax !== undefined && crew !== '' && Number(crew) > step.crewMax) || (!!step.material && mat !== '' && Number(Number(mat).toFixed(2)) > step.material.max));
  const needDoor = !!v.doorCodes && !v.doorToday && !numbersOnly && door.code.trim().length < 6;
  const waitingStep = step ? waiting.find((p) => p.payload.seq === step.seq) : undefined;
  const queued = !!waitingStep;
  // The step's photo while it waits, also after a reload (it is in the outbox).
  const shown = photo ?? (typeof waitingStep?.payload.dataUrl === 'string' && waitingStep.payload.dataUrl ? waitingStep.payload.dataUrl : null);
  // A kept step: Record waits, and the outbox line in the save sheet is the one thing said about it.
  const why = !step || queued
    ? undefined
    : !photo && !numbersOnly
      ? 'Take a photo first'
      : needDoor
        ? 'Enter the door code'
      : step.kind === 'test' && !numbersOnly && (reading === '' || !Number.isFinite(Number(reading)))
        ? 'Add the reading'
        : step.crewMax !== undefined && crew === ''
          ? 'Add the crew'
          : step.material && mat === ''
            ? `Add the ${step.material.name.toLowerCase()} used`
            : undefined;
  // Door code, crew and material fold under one line. The fold opens itself when one of them is still needed
  // (the site's door code, a material amount) or over its allowance, so Record never waits on a hidden field.
  const hasMore = !!step && ((!!v.doorCodes && !v.doorToday && !numbersOnly) || step.crewMax !== undefined || !!step.material);
  // Not the crew: it starts at the allowance, and an emptied crew field is one the user already has open.
  const mustOpen = !!step && (needDoor || (!!step.material && mat === '') || over);
  const stamp = photo && capturedAt ? clockTime(capturedAt, zone) : null;
  const refusal = recorded || !step ? null : closeRefusal(v);
  return (
    <div className="hl-portal" data-testid="portal-step">
      <h1 className="hl-portal-title"><HoldTag issueKey={v.issueKey} /> Unit {v.unitId.split('-')[2] ?? v.unitId}, {v.room}</h1>
      {!quick && v.total > 0 && (
        <div className="hl-pprog">
          {/* The visible count; portal-progress below says the same to a screen reader, next to the step name. */}
          {/* It stays while the recorded line shows (naming that step), so the rail never jumps up and back. */}
          {(recorded || step) && <p className="hl-pstepof" aria-hidden="true" data-testid="portal-stepof">Step {recorded?.seq ?? step?.seq} of {v.total}</p>}
          <PortalRail v={v} />
        </div>
      )}
      {msg && <div className={`hl-msg ${msg.kind}`} role="status">{msg.text}</div>}
      {slips.length > 0 && (
        <section className="hl-receipts" aria-labelledby="p-receipts" data-testid="portal-receipts">
          <h2 id="p-receipts">Materials from the store</h2>
          <p className="hl-helper">Tap each one once it is in your hands.</p>
          {slips.map((sl) => (
            <div key={sl.slipId}>
              <button type="button" className="hl-btn big hl-receipt" data-testid={`portal-receipt-${sl.slipId}`} disabled={slipBusy !== null} onClick={() => received(sl)}>
                <Icon name="tag" size={20} />
                <span>
                  <b>{slipBusy === sl.slipId ? 'Confirming...' : `Received ${sl.qty} ${sl.unit} ${sl.name}`}</b>
                  <small>Issued {dayTime(sl.at, zone)}</small>
                </span>
              </button>
              {slipErr?.slipId === sl.slipId && <ErrorMsg message={slipErr.text} />}
              {slipErr?.slipId === sl.slipId && slipErr.demo && <button type="button" className="hl-btn" data-testid={`portal-receipt-demo-${sl.slipId}`} disabled={slipBusy === sl.slipId} onClick={() => received(sl, true)}>Continue as the crew (one-person mode)</button>}
            </div>
          ))}
        </section>
      )}
      {/* A critical step: its video, or the wait for the site engineer. The frames go one by one, then the words. */}
      {(v.inspect ?? []).map((x) => (
        <RecordVideo key={x.seq} seq={x.seq} sent={x.sent} send={async (frames, said) => {
          const keys: string[] = [];
          for (const f of frames) {
            const r = await call<{ photoKey: string }>('portalInspectFrame', { dataUrl: f, requestKey: requestParam() });
            if (!r.ok) throw new Error(r.error.message);
            keys.push(r.data.photoKey);
          }
          const r = await call('portalInspectVideo', { seq: x.seq, frames: keys, transcript: said, requestKey: requestParam() });
          if (!r.ok) throw new Error(r.error.message);
          setMsg({ kind: 'success', text: `Video of step ${x.seq} sent.` });
          await load();
          return true;
        }} />
      ))}
      {recorded ? (
        <section className="hl-precorded" aria-labelledby="p-recorded" data-testid="portal-recorded">
          <h2 id="p-recorded" role="status"><Icon name="check" size={20} /> Step {recorded.seq} recorded {clockTime(recorded.at, zone)}</h2>
          <p data-testid="portal-recorded-who">{recorded.line}</p>
          {step ? (
            <button type="button" className="hl-btn primary big" data-variant="primary" data-testid="portal-next" onClick={next}>Next: step {step.seq}</button>
          ) : (
            <>
              <p className="hl-helper">{v.waitingOnWitness.length ? 'Nothing else to record until then.' : 'All steps are recorded.'}</p>
              {v.nextJob && <NextJob job={v.nextJob} />}
            </>
          )}
        </section>
      ) : !v.planApproved ? (
        <>
          {v.cameBackFrom ? (
            <p className="hl-portal-lead" data-testid="portal-cameback">This came back from {v.cameBackFrom.of}.{v.cameBackFrom.stepNo ? ` Step ${v.cameBackFrom.stepNo} failed.` : ''}</p>
          ) : (
            <p className="hl-portal-lead">The repair plan isn't approved yet. You'll get the steps here once it is.</p>
          )}
          {v.nextJob && <NextJob job={v.nextJob} />}
        </>
      ) : !step ? (
        <>
          <p className="hl-portal-lead">Nothing to record right now.{v.waitingOnWitness.length ? '' : ' All steps are recorded.'}</p>
          {v.nextJob && <NextJob job={v.nextJob} />}
        </>
      ) : (
        <section className="hl-portal-card" aria-labelledby="p-step">
          {/* The visible count sits on the rail above; the words stay here for a screen reader. A quick fix has no rail. */}
          <div className={quick ? 'hl-portal-progress' : 'hl-sr'} data-sr={quick ? undefined : true} data-testid="portal-progress">{quick ? 'Quick fix: one after photo' : `Step ${step.seq} of ${v.total}`}</div>
          <h2 id="p-step">{step.retry ? 'Again: ' : ''}{step.name}</h2>
          {/* With the wall drawing under the camera, the drawing names the step: the citation line goes. */}
          {step.citation && !wall && <small className="hl-cite-tag" title={step.citation}><Icon name="doc" size={12} /><span>{citeShort(step.citation)}</span></small>}
          {/* The rules that bind the crew on this step, in the same call as the step: nothing moves when it paints. */}
          {stepLegal && <LegalLine findings={stepLegal} />}
          {step.evidence && <div className="hl-helper hl-evidence"><Icon name="camera" size={14} /> <span>{step.evidence}</span></div>}
          <StepMoney job={job} seq={step.seq} kinds={railCells(v)} testid="portal-step-money" />
          {step.sentBack !== undefined && <div className="hl-msg warning">Claim sent back: {step.sentBack}</div>}
          {step.rejectedWhy && <div className="hl-msg warning" data-testid="portal-rejected-why">Site engineer: {step.rejectedWhy}</div>}
          {numbersOnly ? (
            <div data-testid="portal-kept-photo" className="hl-portal-kept">
              {step.keptPhoto && <div className="hl-pframe has"><img src={step.keptPhoto} alt="Your photo from the first time" className="hl-portal-thumb" /></div>}
              <div className="hl-helper">Your photo stays. The engineer sent back the numbers only.</div>
            </div>
          ) : (
            <>
              <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { await onFile(e.target.files?.[0]); e.target.value = ''; }} />
              {/* The frame is where the photo will appear: empty it holds the one button, then the photo fills it. */}
              <div className={`hl-pframe${shown ? ' has' : ''}`}>
                {shown && <img src={shown} alt="Your photo for this step" className="hl-portal-thumb" data-testid="portal-thumb" />}
                <button ref={takeBtn} className={`hl-btn big hl-pframe-btn ${photo ? '' : 'primary'}`} data-variant={(photo) ? undefined : 'primary'} data-testid="portal-photo" onClick={() => file.current?.click()}><Icon name="camera" size={20} /> {photo ? 'Retake photo' : 'Take photo'}</button>
                {stamp && <span className="hl-pframe-stamp">Taken {stamp}</span>}
              </div>
              {perr && <ErrorMsg message={perr} />}
            </>
          )}
          {step.kind === 'test' && !numbersOnly && <ReadingField value={reading} onChange={setReading} limit={step.limit} />}
          {hasMore && (
            <details className="hl-pmore" data-testid="portal-more" open={more || mustOpen} onToggle={(e) => setMore(e.currentTarget.open)}>
              <summary>{moreSummary({ door: !!v.doorCodes && !v.doorToday && !numbersOnly, crew, crewMax: step.crewMax, material: step.material?.name })}</summary>
              <div className="hl-portal-fields">
                {(step.crewMax !== undefined || !!step.material) && (
                  <SayButton label="Say materials and labor" testid="portal-say" onText={(t) => {
                    const sp = parseSpoken(t, { crewMax: step.crewMax, material: step.material });
                    if (sp.crew !== undefined) setCrew(String(sp.crew));
                    if (sp.materialQty !== undefined) setMat(String(sp.materialQty));
                    const others = sp.lines.filter((l) => l.kind === 'other').map((l) => `${l.value} ${l.unit}`);
                    setHeard(`Heard: ${t}${others.length ? `. Not on this step's list, so not counted: ${others.join(', ')}.` : ''}`);
                  }} />
                )}
                {heard && <span className="hl-helper" role="status" data-testid="portal-heard">{heard}</span>}
                {/* The photo is the step's one job: the door code comes after it, not in front of it. */}
                {v.doorCodes && !v.doorToday && !numbersOnly && <DoorField door={door} demoCode={v.demoDoorCode} idPrefix="p-" />}
                {step.crewMax !== undefined && (
                  <div className="hl-field">
                    <label htmlFor="p-crew">Crew on this step</label>
                    <Stepper id="p-crew" label="crew" value={crew} onChange={setCrew} min={1} describedBy="p-crew-h" testId="portal-crew" />
                    <span id="p-crew-h" className="hl-helper">Procedure allows {step.crewMax}</span>
                  </div>
                )}
                {step.material && (
                  <div className="hl-field">
                    <label htmlFor="p-mat">{step.material.name} used ({step.material.unit})</label>
                    <input id="p-mat" className="hl-input" data-testid="portal-mat" inputMode="decimal" value={mat} onChange={(e) => setMat(e.target.value)} aria-describedby="p-mat-h" />
                    <span id="p-mat-h" className="hl-helper">Procedure allows {step.material.max} {step.material.unit}</span>
                  </div>
                )}
              </div>
            </details>
          )}
          {over && <div className="hl-msg warning" data-testid="portal-over">Over the allowance: the engineer will check this step.</div>}
          {failed && <div className="hl-msg error" role="alert" data-testid="portal-failed">Upload failed: {failed}</div>}
          {/* Under the step's fields, so the door code the save needs stays on the first screen at 390 px. */}
          {wall && <WallSection procedureId={wall.procedureId} current={step.seq} proven={wall.proven} />}
        </section>
      )}
      {refusal && (
        // The gate's refusal before anyone tries: how many steps have no proof, and the first one's citation.
        <details className="hl-pclose" data-testid="portal-refused">
          <summary>{refusal.sentence}</summary>
          <p><span className="hl-cite-tag"><Icon name="doc" size={12} />{refusal.cite}</span> {refusal.needs}.</p>
          <p className="hl-helper" data-testid="portal-refused-why">Ask SmartSnagFix why: the company's procedure needs proof of every step, and a different person checks it before the item closes. A photo of each step is that proof.</p>
        </details>
      )}
      {v.claims?.map((c) => (
        <div key={c.seq} className="hl-notice" data-testid={`portal-claim-${c.seq}`}>Step {c.seq}: {c.reason}. Waiting on the engineer to check your claim.</div>
      ))}
      {v.payer && (
        <PortalPayer payer={v.payer} onDispute={async (reason) => {
          const r = await call('portalDisputePayer', { reason, requestKey: requestParam() });
          setMsg(r.ok ? { kind: 'success', text: 'Your dispute is sent. The approving engineer decides with a reason.' } : { kind: 'error', text: r.error.message });
          if (r.ok) await load();
          return r.ok;
        }} />
      )}
      {v.visit && <div className="hl-notice" data-testid="portal-visit"><VisitClock at={v.visit.at} when={v.visit.when} hours={v.workHours} reply={v.visit.reply} showReply /></div>}
      {v.charge && <p className="hl-portal-charge" data-testid="portal-charge"><Icon name="clock" size={14} /> <span>{v.charge}</span></p>}
      {v.laborAsks && <LaborAsks asks={v.laborAsks} timeZone={zone} onSent={load} send={(_a, body) => call('portalLaborEvidence', { requestKey: requestParam(), ...body })} />}
      {quick && v.waitingOnWitness.length > 0 && <div className="hl-helper">The site engineer checks it next.</div>}
      {/* Save stays in reach at the bottom, with the reason it is disabled right above it; the two ways out sit under it. */}
      <div className="hl-psave">
        {/* What waits, stopped or was refused sits with Record, in the save sheet. */}
        <OutboxLine scope={scope} testid="portal-waiting" onSent={(p) => { setMsg({ kind: 'success', text: `${p.label} sent.` }); setPhoto(null); setReading(''); setMat(''); load(); }} />
        {step && v.planApproved && !recorded && (
          <>
            <span id="p-why" className="hl-psave-why"><WhyDisabled why={busy ? undefined : why} /></span>
            <button className={`hl-btn big ${photo || numbersOnly ? 'primary' : ''}`} data-variant={(photo || numbersOnly) ? 'primary' : undefined} data-testid="portal-save" disabled={busy || !!why || queued} aria-describedby="p-why" onClick={save}>{busy ? 'Saving...' : failed ? 'Try again' : `Record step ${step.seq}`}</button>
          </>
        )}
        <ContractorActions
          busy={busy}
          onDispute={async (reason) => { const r = await call('portalDispute', { reason, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: 'Sent back to the site team to re-route.' } : { kind: 'error', text: r.error.message }); }}
          hours={v.workHours}
          onAccess={async (when, at) => { const r = await call<{ askedOwner: boolean }>('portalNeedAccess', { when, at, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: r.data.askedOwner ? 'The owner has been asked.' : 'The site team has been told.' } : { kind: 'error', text: r.error.message }); if (r.ok) await load(); }}
        />
      </div>
      <ReplayButton requestKey={requestParam() ?? ''} />
    </div>
  );
}
