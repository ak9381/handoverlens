// The contractor's screen in the JSM portal: one step at a time, phone first. No Jira licence, no training.
// Photo and reading only. Witnessing, approving and signing stay with the builder's staff.
import { useEffect, useRef, useState } from 'react';
import type { PortalView } from '@app/service/service';
import { formatLimit } from '@app/core/procedure';
import { call } from './api';
import { preparePhoto } from './photo';
import { ErrorMsg, Spinner } from './ui';

export default function PortalStep() {
  const [v, setV] = useState<PortalView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [reading, setReading] = useState('');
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
    const r = await call<{ status: string }>('portalRecordStep', { seq: step.seq, dataUrl: photo, reading: reading === '' ? undefined : Number(reading), requestKey: new URLSearchParams(location.search).get('request') ?? undefined });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg(
      r.data.status === 'witness_pending'
        ? { kind: 'success', text: `Step ${step.seq} saved. It's a hold point: waiting on the witness.` }
        : r.data.status === 'rejected'
          ? { kind: 'error', text: `Step ${step.seq} saved but outside the limit. Fix it and record it again.` }
          : { kind: 'success', text: `Step ${step.seq} saved.` },
    );
    setPhoto(null);
    setReading('');
    load();
  };
  return (
    <div className="hl-portal" data-testid="portal-step">
      <div className="hl-kicker">{v.company} · {v.issueKey}</div>
      <h1 className="hl-serif-title">Unit {v.unitId}, {v.room}</h1>
      <div className="hl-portal-progress">{v.done} of {v.total} steps done{v.waitingOnWitness.length ? ` · waiting on the witness for step ${v.waitingOnWitness.join(', ')}` : ''}</div>
      {msg && <div className={`hl-msg ${msg.kind}`} role="status">{msg.text}</div>}
      {!v.planApproved ? (
        <p>The repair plan isn't approved yet. You'll get the steps here once it is.</p>
      ) : !step ? (
        <p>Nothing to record right now. {v.waitingOnWitness.length ? 'The witness checks the hold points next.' : 'All steps are recorded.'}</p>
      ) : (
        <section className="hl-portal-card">
          <div className="hl-label">{step.retry ? 'Record again' : 'Next step'}</div>
          <h2>Step {step.seq}: {step.name}</h2>
          {step.citation && <div className="sub">From {step.citation}</div>}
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
          <button className="hl-btn primary big" data-testid="portal-save" disabled={busy || !photo || (step.kind === 'test' && reading === '')} onClick={save}>Save step {step.seq}</button>
        </section>
      )}
    </div>
  );
}
