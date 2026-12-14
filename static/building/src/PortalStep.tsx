// The contractor's screen in the JSM portal: one step at a time, phone first. No Jira licence, no training.
// Photo and reading only. Witnessing, approving and signing stay with the builder's staff.
import { useEffect, useRef, useState } from 'react';
import type { PortalView } from '@app/service/service';
import type { FixerPortalView } from '@app/service/fixers';
import FixerPortal from './FixerPortal';
import { formatLimit } from '@app/core/procedure';
import { call } from './api';
import { preparePhoto } from './photo';
import { ErrorMsg, HoldTag, Skeleton, Spinner, Stepper, WhyDisabled } from './ui';
import ContractorActions from './ContractorActions';
import { Icon } from './icons';
import { DoorField, useDoorCode } from './DoorField';
import { clockTime, dayTime, zoneOf } from './clock';

type OwnerView = { issueKey: string; room: string; label: string; detail: string; canConfirm: boolean; confirmed: boolean; comeback?: string };
const requestParam = () => new URLSearchParams(location.search).get('request') ?? undefined;

/** The portal request decides the screen: an owner's own report, or a contractor's repair steps. */
export default function PortalStep() {
  const [owner, setOwner] = useState<OwnerView | null | undefined>(undefined);
  const [fixer, setFixer] = useState<FixerPortalView | null | undefined>(undefined);
  useEffect(() => {
    call<OwnerView>('ownerView', { requestKey: requestParam() }).then(async (r) => {
      // Not an owner's report: maybe a fixer's own request (joining, or a job to price).
      if (!r.ok) {
        const f = await call<FixerPortalView>('fixerPortalView', { requestKey: requestParam() });
        setFixer(f.ok ? f.data : null);
      }
      setOwner(r.ok ? r.data : null);
    });
  }, []);
  if (owner === undefined) return <Spinner />;
  if (owner) return <OwnerScreen v={owner} onChange={setOwner} />;
  if (fixer) return <FixerPortal v={fixer} onChange={setFixer} />;
  return <ContractorStep />;
}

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
      <div className="hl-portal-head"><HoldTag issueKey={v.issueKey} proven={v.confirmed} /> <span>{v.room}</span></div>
      <h1 className="hl-portal-title">{v.label}</h1>
      {/* One plain line: where it stands, and the owner's own answer once given. No banner. */}
      <p className="hl-portal-lead" role="status" data-testid="owner-detail">{v.detail}{v.confirmed ? ' You said it is fixed.' : ''}</p>
      {v.comeback && <div className="hl-msg info">We reopened it as {v.comeback}. Every repair step is checked this time.</div>}
      {v.canConfirm && !no && (
        <fieldset className="hl-portal-ask">
          <legend>Is it fixed?</legend>
          <button className="hl-btn primary big" disabled={busy} data-testid="owner-yes" onClick={() => answer(true)}>Yes, it is fixed</button>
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
            <button className="hl-btn primary big" disabled={busy} onClick={() => answer(false)}>{busy ? 'Sending...' : 'Send'}</button>
            <button className="hl-btn big" disabled={busy} onClick={() => setNo(false)}>Back</button>
          </div>
        </div>
      )}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}

/** "DemoDev MS-WP-03 Bathroom waterproofing repair, step 6" as the chip the panel shows: "MS-WP-03 · step 6". */
const citeShort = (c: string) => {
  const m = /([A-Z]{2}-[A-Z]{2}-\d+).*, step (\w+)$/.exec(c);
  return m ? `${m[1]} · step ${m[2]}` : c;
};

type Cell = 'done' | 'wait' | 'next' | 'rejected' | 'locked';
const CELL_ICON = { done: 'check', wait: 'clock', next: 'camera', rejected: 'camera', locked: 'lock' } as const;

/**
 * The proof rail built from the counts the portal has: green for the proven steps, amber for a step saved and
 * waiting on someone else, a ring on the step to record now, locks after it. Never more green than the server counted.
 */
function PortalRail({ v }: { v: PortalView }) {
  const pending = new Set([...v.waitingOnWitness, ...(v.claims ?? []).map((c) => c.seq)]);
  let green = v.done;
  const cells: Cell[] = Array.from({ length: v.total }, (_, n) => {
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
  return (
    <div className="hl-prail" style={{ ['--cols' as string]: v.total }} role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={v.total} aria-valuenow={v.done} aria-valuetext={`${v.done} of ${v.total} steps proven`}>
      {cells.map((k, n) => (
        <span key={n} className={k} aria-hidden="true">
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
      <span className="hl-sr" role="status" aria-label="Loading" />
      <Skeleton width="45%" height={20} />
      <Skeleton width="70%" height={28} />
      <Skeleton height={38} />
      <Skeleton width="80%" height={24} />
      <Skeleton className="hl-pframe-skel" height={80} />
    </div>
  );
}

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
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  // A failed upload keeps the photo and the numbers, so Retry sends the same thing again.
  const [failed, setFailed] = useState<string | null>(null);
  // Receipts: the slip being confirmed, and a refusal shown under its own button.
  const [slipBusy, setSlipBusy] = useState<string | null>(null);
  const [slipErr, setSlipErr] = useState<{ slipId: string; text: string; demo?: boolean } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const door = useDoorCode(`portal-${requestParam() ?? ''}`);
  const load = async () => {
    const r = await call<PortalView>('portalView', { requestKey: new URLSearchParams(location.search).get('request') ?? undefined });
    if (r.ok) setV(r.data);
    else setErr(r.error.message);
  };
  useEffect(() => {
    load();
  }, []);
  const step = v?.next ?? null;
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
    if (!step || (!photo && !numbersOnly)) return;
    setBusy(true);
    setMsg(null);
    setFailed(null);
    const claim = { ...(crew !== '' ? { crew: Number(crew) } : {}), ...(mat !== '' ? { materialQty: Number(mat) } : {}) };
    const evidence = numbersOnly ? { dataUrl: '' } : { dataUrl: photo, reading: reading === '' ? undefined : Number(reading), capturedAt, ...(v?.doorCodes ? { doorCode: door.code } : {}) };
    const r = await call<{ status: string; claim?: string }>('portalRecordStep', { seq: step.seq, ...evidence, ...claim, requestKey: new URLSearchParams(location.search).get('request') ?? undefined });
    setBusy(false);
    if (!r.ok) return setFailed(r.error.message);
    if (v?.doorCodes && !numbersOnly) door.keep(door.code);
    // A rejection (reading out of limit) comes first: a claim on a rejected step is not what holds it.
    setMsg(
      r.data.status === 'rejected'
        ? { kind: 'error', text: `Step ${step.seq} saved but outside the limit. Fix it and record it again.` }
        : r.data.status === 'headcount_pending'
        ? { kind: 'warning', text: `Step ${step.seq} saved. Someone on site confirms the crew next.` }
        : r.data.claim
        ? { kind: 'warning', text: `Step ${step.seq} saved. Waiting on the engineer to check your claim.` }
        : r.data.status === 'witness_pending'
          ? { kind: 'success', text: `Step ${step.seq} saved. It's a hold point: waiting on the witness.` }
          : { kind: 'success', text: `Step ${step.seq} saved.` },
    );
    setPhoto(null);
    setReading('');
    setMat('');
    load();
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
  const over = !!step && ((step.crewMax !== undefined && crew !== '' && Number(crew) > step.crewMax) || (!!step.material && mat !== '' && Number(Number(mat).toFixed(2)) > step.material.max));
  const why = !step
    ? undefined
    : !photo && !numbersOnly
      ? 'Take a photo first'
      : v.doorCodes && !numbersOnly && door.code.trim().length < 6
        ? 'Enter the door code'
      : step.kind === 'test' && reading === '' && !numbersOnly
        ? 'Add the reading'
        : step.crewMax !== undefined && crew === ''
          ? 'Add the crew'
          : step.material && mat === ''
            ? `Add the ${step.material.name.toLowerCase()} used`
            : undefined;
  const stamp = photo && capturedAt ? clockTime(capturedAt, zoneOf(v.rules)) : null;
  return (
    <div className="hl-portal" data-testid="portal-step">
      <div className="hl-portal-head"><HoldTag issueKey={v.issueKey} /> <span>{v.company}</span></div>
      <h1 className="hl-portal-title">Unit {v.unitId.split('-')[2] ?? v.unitId}, {v.room}</h1>
      {!quick && v.total > 0 && <PortalRail v={v} />}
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
                  <small>Issued {dayTime(sl.at, zoneOf(v.rules))}</small>
                </span>
              </button>
              {slipErr?.slipId === sl.slipId && <ErrorMsg message={slipErr.text} />}
              {slipErr?.slipId === sl.slipId && slipErr.demo && <button type="button" className="hl-btn" data-testid={`portal-receipt-demo-${sl.slipId}`} disabled={slipBusy === sl.slipId} onClick={() => received(sl, true)}>Demo only: continue as the crew</button>}
            </div>
          ))}
        </section>
      )}
      {!v.planApproved ? (
        <p className="hl-portal-lead">The repair plan isn't approved yet. You'll get the steps here once it is.</p>
      ) : !step ? (
        <p className="hl-portal-lead">Nothing to record right now. {v.waitingOnWitness.length ? 'The witness checks the hold points next.' : 'All steps are recorded.'}</p>
      ) : (
        <section className="hl-portal-card" aria-labelledby="p-step">
          {/* The rail above shows which step this is; the words stay for a screen reader. A quick fix has no rail. */}
          <div className={quick ? 'hl-portal-progress' : 'hl-sr'} data-testid="portal-progress">{quick ? 'Quick fix: one after photo' : `Step ${step.seq} of ${v.total}`}</div>
          <h2 id="p-step">{step.retry ? 'Again: ' : ''}{step.name}</h2>
          {step.citation && <small className="hl-cite-tag" title={step.citation}><Icon name="doc" size={12} /><span>{citeShort(step.citation)}</span></small>}
          {step.evidence && <div className="hl-helper hl-evidence"><Icon name="camera" size={14} /> <span>{step.evidence}</span></div>}
          {step.sentBack !== undefined && <div className="hl-msg warning">Claim sent back: {step.sentBack}</div>}
          {numbersOnly ? (
            <div data-testid="portal-kept-photo" className="hl-portal-kept">
              {step.keptPhoto && <div className="hl-pframe has"><img src={step.keptPhoto} alt="Your photo from the first time" className="hl-portal-thumb" /></div>}
              <div className="hl-helper">Your photo stays. The engineer sent back the numbers only.</div>
            </div>
          ) : (
            <>
              <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { await onFile(e.target.files?.[0]); e.target.value = ''; }} />
              {/* The frame is where the photo will appear: empty it holds the one button, then the photo fills it. */}
              <div className={`hl-pframe${photo ? ' has' : ''}`}>
                {photo && <img src={photo} alt="Your photo for this step" className="hl-portal-thumb" data-testid="portal-thumb" />}
                <button className={`hl-btn big hl-pframe-btn ${photo ? '' : 'primary'}`} data-testid="portal-photo" onClick={() => file.current?.click()}><Icon name="camera" size={20} /> {photo ? 'Retake photo' : 'Take photo'}</button>
                {stamp && <span className="hl-pframe-stamp">Taken {stamp}</span>}
              </div>
              {perr && <ErrorMsg message={perr} />}
              {/* The photo is the step's one job: the door code comes after it, not in front of it. */}
              {v.doorCodes && <DoorField door={door} demoCode={v.demoDoorCode} idPrefix="p-" />}
            </>
          )}
          <div className="hl-portal-fields">
            {step.kind === 'test' && !numbersOnly && (
              <div className="hl-field">
                <label htmlFor="p-reading">Reading{step.limit ? ` (limit ${formatLimit(step.limit)})` : ''}</label>
                <input id="p-reading" className="hl-input" inputMode="decimal" value={reading} onChange={(e) => setReading(e.target.value)} />
              </div>
            )}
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
          {over && <div className="hl-msg warning" data-testid="portal-over">Over the allowance: the engineer will check this step.</div>}
          {failed && <div className="hl-msg error" role="alert" data-testid="portal-failed">Upload failed: {failed}</div>}
        </section>
      )}
      {v.claims?.map((c) => (
        <div key={c.seq} className="hl-notice" data-testid={`portal-claim-${c.seq}`}>Step {c.seq} · {c.reason.replace(/, allowance/g, ' · allowance')}. Waiting on the engineer to check your claim.</div>
      ))}
      {v.waitingOnWitness.length > 0 && <div className="hl-helper">{quick ? 'QA or a witness checks it next.' : `Waiting on the witness for step ${v.waitingOnWitness.join(', ')}.`}</div>}
      {/* Save stays in reach at the bottom, with the reason it is disabled right above it; the two ways out sit under it. */}
      <div className="hl-psave">
        {step && v.planApproved && (
          <>
            <span id="p-why" className="hl-psave-why"><WhyDisabled why={busy ? undefined : why} /></span>
            <button className={`hl-btn big ${photo || numbersOnly ? 'primary' : ''}`} data-testid="portal-save" disabled={busy || !!why} aria-describedby="p-why" onClick={save}>{busy ? 'Saving...' : failed ? 'Try again' : `Record step ${step.seq}`}</button>
          </>
        )}
        <ContractorActions
          busy={busy}
          onDispute={async (reason) => { const r = await call('portalDispute', { reason, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: 'Sent back to the site team to re-route.' } : { kind: 'error', text: r.error.message }); }}
          onAccess={async (when) => { const r = await call<{ askedOwner: boolean }>('portalNeedAccess', { when, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: r.data.askedOwner ? 'The owner has been asked.' : 'The site team has been told.' } : { kind: 'error', text: r.error.message }); }}
        />
      </div>
    </div>
  );
}
