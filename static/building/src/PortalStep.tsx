// The contractor's screen in the JSM portal: one step at a time, phone first. No Jira licence, no training.
// Photo and reading only. Witnessing, approving and signing stay with the builder's staff.
import { useEffect, useRef, useState } from 'react';
import type { PortalView } from '@app/service/service';
import { formatLimit } from '@app/core/procedure';
import { call } from './api';
import { preparePhoto } from './photo';
import { ErrorMsg, Spinner } from './ui';
import ContractorActions from './ContractorActions';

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
  const [reading, setReading] = useState('');
  const [crew, setCrew] = useState('');
  const [mat, setMat] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = async () => {
    const r = await call<PortalView>('portalView', { requestKey: new URLSearchParams(location.search).get('request') ?? undefined });
    if (r.ok) setV(r.data);
    else setErr(r.error.message);
  };
  useEffect(() => {
    load();
  }, []);
  if (err) return <div className="hl-portal"><ErrorMsg message={err} /></div>;
  if (!v) return <Spinner />;
  const step = v.next;
  const save = async () => {
    if (!step || !photo) return;
    setBusy(true);
    setMsg(null);
    const claim = { ...(crew !== '' ? { crew: Number(crew) } : {}), ...(mat !== '' ? { materialQty: Number(mat) } : {}) };
    const r = await call<{ status: string; claim?: string }>('portalRecordStep', { seq: step.seq, dataUrl: photo, reading: reading === '' ? undefined : Number(reading), ...claim, requestKey: new URLSearchParams(location.search).get('request') ?? undefined });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg(
      r.data.claim
        ? { kind: 'warning', text: `Step ${step.seq} saved. Waiting on the engineer to check your claim.` }
        : r.data.status === 'witness_pending'
        ? { kind: 'success', text: `Step ${step.seq} saved. It's a hold point: waiting on the witness.` }
        : r.data.status === 'rejected'
          ? { kind: 'error', text: `Step ${step.seq} saved but outside the limit. Fix it and record it again.` }
          : { kind: 'success', text: `Step ${step.seq} saved.` },
    );
    setPhoto(null);
    setReading('');
    setCrew('');
    setMat('');
    load();
  };
  return (
    <div className="hl-portal" data-testid="portal-step">
      <div className="hl-kicker">{v.company} · {v.issueKey}</div>
      <h1 className="hl-serif-title">Unit {v.unitId}, {v.room}</h1>
      <div className="hl-portal-progress">{v.total === 1 ? (v.done ? 'After photo saved' : 'Quick fix: one after photo') : `${v.done} of ${v.total} steps done`}{v.waitingOnWitness.length ? (v.total === 1 ? ' · the site team checks it next' : ` · waiting on the witness for step ${v.waitingOnWitness.join(', ')}`) : ''}</div>
      {msg && <div className={`hl-msg ${msg.kind}`} role="status">{msg.text}</div>}
      {v.claims?.map((c) => (
        <div key={c.seq} className="hl-notice" data-testid={`portal-claim-${c.seq}`}>Step {c.seq} · {c.reason.replace(/, allowance/g, ' · allowance')}. Waiting on the engineer to check your claim.</div>
      ))}
      {!v.planApproved ? (
        <p>The repair plan isn't approved yet. You'll get the steps here once it is.</p>
      ) : !step ? (
        <p>Nothing to record right now. {v.waitingOnWitness.length ? 'The witness checks the hold points next.' : 'All steps are recorded.'}</p>
      ) : (
        <section className="hl-portal-card">
          <div className="hl-label">{step.retry ? 'Record again' : 'Next step'}</div>
          <h2>Step {step.seq}: {step.name}</h2>
          {step.citation && <div className="sub">From {step.citation}</div>}
          {step.sentBack !== undefined && <div className="hl-msg warning">Claim sent back: {step.sentBack}</div>}
          {step.evidence && <p>Photo: {step.evidence}</p>}
          <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto((await preparePhoto(f)).dataUrl); }} />
          <button className="hl-btn big" data-testid="portal-photo" onClick={() => file.current?.click()}>{photo ? 'Photo added ✓ (tap to retake)' : 'Take photo'}</button>
          {photo && <img src={photo} alt="Step photo" className="hl-portal-thumb" />}
          {step.kind === 'test' && (
            <label className="hl-field">
              Reading{step.limit ? ` (limit ${formatLimit(step.limit)})` : ''}
              <input className="hl-input" inputMode="decimal" value={reading} onChange={(e) => setReading(e.target.value)} />
            </label>
          )}
          {step.crewMax !== undefined && (
            <label className="hl-field">
              Crew on this step
              <input className="hl-input" data-testid="portal-crew" inputMode="numeric" value={crew} onChange={(e) => setCrew(e.target.value)} />
              <span className="hl-helper">allowance {step.crewMax}</span>
            </label>
          )}
          {step.material && (
            <label className="hl-field">
              {step.material.name} used ({step.material.unit})
              <input className="hl-input" data-testid="portal-mat" inputMode="decimal" value={mat} onChange={(e) => setMat(e.target.value)} />
              <span className="hl-helper">allowance {step.material.max} {step.material.unit}</span>
            </label>
          )}
          <button className="hl-btn primary big" data-testid="portal-save" disabled={busy || !photo || (step.kind === 'test' && reading === '') || (step.crewMax !== undefined && crew === '') || (!!step.material && mat === '')} onClick={save}>Save step {step.seq}</button>
        </section>
      )}
      <ContractorActions
        busy={busy}
        onDispute={async (reason) => { const r = await call('portalDispute', { reason, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: 'Sent back to the site team to re-route.' } : { kind: 'error', text: r.error.message }); }}
        onAccess={async (when) => { const r = await call<{ askedOwner: boolean }>('portalNeedAccess', { when, requestKey: requestParam() }); setMsg(r.ok ? { kind: 'success', text: r.data.askedOwner ? 'The owner has been asked.' : 'The site team has been told.' } : { kind: 'error', text: r.error.message }); }}
      />
    </div>
  );
}
