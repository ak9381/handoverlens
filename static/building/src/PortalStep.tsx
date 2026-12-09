// The contractor's screen in the JSM portal: one step at a time, phone first. No Jira licence, no training.
// Photo and reading only. Witnessing, approving and signing stay with the builder's staff.
import { useEffect, useRef, useState } from 'react';
import type { PortalView } from '@app/service/service';
import { formatLimit } from '@app/core/procedure';
import { call } from './api';
import { preparePhoto } from './photo';
import { ErrorMsg, Spinner, Stepper, WhyDisabled } from './ui';
import ContractorActions from './ContractorActions';
import { Icon } from './icons';
import { DoorField, useDoorCode } from './DoorField';

type OwnerView = { issueKey: string; room: string; label: string; detail: string; canConfirm: boolean; confirmed: boolean; comeback?: string };
const requestParam = () => new URLSearchParams(location.search).get('request') ?? undefined;

/** The portal request decides the screen: an owner's own report, or a contractor's repair steps. */
export default function PortalStep() {
  const [owner, setOwner] = useState<OwnerView | null | undefined>(undefined);
  useEffect(() => {
    call<OwnerView>('ownerView', { requestKey: requestParam() }).then((r) => setOwner(r.ok ? r.data : null));
  }, []);
  if (owner === undefined) return <Spinner />;
  if (owner) return <OwnerScreen v={owner} onChange={setOwner} />;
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
      <div className="hl-portal-head"><span className="hl-brand-dot" /> {v.room} · {v.issueKey}</div>
      <h2 className="hl-portal-title">{v.label}</h2>
      <p>{v.detail}</p>
      {v.comeback && <div className="hl-msg info">We reopened it as {v.comeback}. Every repair step is checked this time.</div>}
      {v.confirmed && <div className="hl-msg success">Thanks for confirming it's fixed.</div>}
      {v.canConfirm && !no && (
        <div className="hl-row">
          <button className="hl-btn primary big" disabled={busy} data-testid="owner-yes" onClick={() => answer(true)}>Yes, it's fixed</button>
          <button className="hl-btn big" disabled={busy} data-testid="owner-no" onClick={() => setNo(true)}>No, still a problem</button>
        </div>
      )}
      {v.canConfirm && no && (
        <div>
          <textarea className="hl-textarea" rows={3} placeholder="What's still wrong?" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="hl-btn primary big" disabled={busy} onClick={() => answer(false)}>Send</button>
        </div>
      )}
      {err && <ErrorMsg message={err} />}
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
  if (!v) return <Spinner />;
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
  return (
    <div className="hl-portal" data-testid="portal-step">
      <div className="hl-kicker">{v.company} · {v.issueKey}</div>
      <h1 className="hl-serif-title">Unit {v.unitId.split('-')[2] ?? v.unitId}, {v.room}</h1>
      {step && <div className="hl-portal-progress" data-testid="portal-progress">{quick ? 'Quick fix: one after photo' : `Step ${step.seq} of ${v.total}`}</div>}
      {!quick && (
        <div className="hl-portal-bar" role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={v.total} aria-valuenow={v.done}>
          <i style={{ width: `${(v.done / Math.max(1, v.total)) * 100}%` }} />
        </div>
      )}
      {msg && <div className={`hl-msg ${msg.kind}`} role="status">{msg.text}</div>}
      {!v.planApproved ? (
        <p>The repair plan isn't approved yet. You'll get the steps here once it is.</p>
      ) : !step ? (
        <p>Nothing to record right now. {v.waitingOnWitness.length ? 'The witness checks the hold points next.' : 'All steps are recorded.'}</p>
      ) : (
        <section className="hl-portal-card">
          <h2>{step.retry ? 'Again: ' : ''}{step.name}</h2>
          {step.evidence && <div className="hl-helper hl-evidence"><Icon name="camera" size={14} /> <span>{step.evidence}</span></div>}
          {step.citation && <small className="hl-cite-tag">{step.citation}</small>}
          {step.sentBack !== undefined && <div className="hl-msg warning">Claim sent back: {step.sentBack}</div>}
          {numbersOnly ? (
            <div data-testid="portal-kept-photo">
              {step.keptPhoto && <img src={step.keptPhoto} alt="Your photo from the first time" className="hl-portal-thumb" />}
              <div className="hl-helper">Your photo stays. The engineer sent back the numbers only.</div>
            </div>
          ) : (
            <>
              <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { await onFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button className={`hl-btn big ${photo ? '' : 'primary'}`} data-testid="portal-photo" onClick={() => file.current?.click()}><Icon name="camera" size={20} /> {photo ? 'Retake photo' : 'Take photo'}</button>
              {photo && <img src={photo} alt="Your photo for this step" className="hl-portal-thumb" data-testid="portal-thumb" />}
              {photo && capturedAt && <div className="hl-helper">Taken {new Date(capturedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>}
              {perr && <ErrorMsg message={perr} />}
              {/* The photo is the step's one job: the door code comes after it, not in front of it. */}
              {v.doorCodes && <DoorField door={door} demoCode={v.demoDoorCode} idPrefix="p-" />}
            </>
          )}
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
          {over && <div className="hl-msg warning" data-testid="portal-over">Over the allowance: the engineer will check this step.</div>}
          {failed && (
            <div className="hl-msg error" role="alert" data-testid="portal-failed">
              Upload failed: {failed}
              <div style={{ marginTop: 8 }}><button className="hl-btn" disabled={busy} onClick={save}>Retry</button></div>
            </div>
          )}
          <button className={`hl-btn big ${photo || numbersOnly ? 'primary' : ''}`} data-testid="portal-save" disabled={busy || !!why} onClick={save}>{busy ? 'Saving...' : `Save step ${step.seq}`}</button>
          <WhyDisabled why={busy ? undefined : why} />
        </section>
      )}
      {v.claims?.map((c) => (
        <div key={c.seq} className="hl-notice" data-testid={`portal-claim-${c.seq}`}>Step {c.seq} · {c.reason.replace(/, allowance/g, ' · allowance')}. Waiting on the engineer to check your claim.</div>
      ))}
      {v.waitingOnWitness.length > 0 && <div className="hl-helper">{quick ? 'The site team checks it next.' : `Waiting on the witness for step ${v.waitingOnWitness.join(', ')}.`}</div>}
      <ContractorActions
        busy={busy}
        onDispute={async (reason) => { const r = await call('portalDispute', { reason, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: 'Sent back to the site team to re-route.' } : { kind: 'error', text: r.error.message }); }}
        onAccess={async (when) => { const r = await call<{ askedOwner: boolean }>('portalNeedAccess', { when, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: r.data.askedOwner ? 'The owner has been asked.' : 'The site team has been told.' } : { kind: 'error', text: r.error.message }); }}
      />
    </div>
  );
}
