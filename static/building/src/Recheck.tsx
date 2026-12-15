// Re-check in the panel: QA or a witness goes back to an item marked Proven or Ready to sign and says, with a new
// photo of the same spot, whether it is still fixed. One decision per screen: the photo (the old proof photo small
// beside it), Not fixed or Still fixed, what is still wrong, and whether it is dangerous right now. The server decides
// what happens (a linked comeback, or the step sent back in place). Also the triage field cases: the same as another
// item, the wrong place, and the phone's clip.
import { useEffect, useRef, useState } from 'react';
import type { Role } from '@app/core/types';
import type { SnagChain } from '@app/service/service';
import { call } from './api';
import { preparePhoto } from './photo';
import { Icon } from './icons';
import { illustrationUrl, isSeedPhoto, seedSampleUrl } from '@app/seed/illustrations';
import './styles/recheck.css';
import { DamageCard } from './Damage';
import { CompareSlider } from './BeforeAfter';

type Act = (name: string, p: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string })) => Promise<any>;
type Props = { data: SnagChain; role?: Role; busy: boolean; act: Act };

/** A stored photo or the demo's labelled sample, small, with its caption under it. */
export function Snap({ photoKey, hint, caption, testid }: { photoKey?: string; hint?: string; caption: string; testid?: string }) {
  const [src, setSrc] = useState<string | null | undefined>();
  useEffect(() => {
    setSrc(undefined);
    if (!photoKey || isSeedPhoto(photoKey)) return;
    let live = true;
    call<{ dataUrl?: string }>('getPhoto', { photoKey }).then((r) => { if (live) setSrc(r.ok && r.data.dataUrl ? r.data.dataUrl : null); });
    return () => { live = false; };
  }, [photoKey]);
  const seed = photoKey && isSeedPhoto(photoKey) ? seedSampleUrl(photoKey, hint) ?? illustrationUrl(hint) : undefined;
  const url = seed ?? src;
  return (
    <figure className="hl-snap" data-testid={testid}>
      {/* The frame keeps its 4:3 place while the photo loads, so nothing below moves. */}
      {url ? <img src={url} alt={caption} /> : <span className="hl-snap-none" role="img" aria-label={src === null ? 'No photo' : 'Loading photo'} />}
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');

/** The last proof photo of the work being re-checked: the latest step photo, or the quick fix's after photo. */
function lastProof(data: SnagChain): { photoKey?: string; hint?: string; caption: string } {
  const st = [...data.stages].reverse().find((s) => s.record?.photoKey);
  const key = data.quickRecord?.photoKey ?? st?.record?.photoKey ?? data.snag.photoKey;
  const signed = data.snag.signedAt ? `Signed ${day(data.snag.signedAt)}` : st ? `Step ${st.seq}, ${day(st.record?.recordedAt)}` : 'Before';
  return { photoKey: key, hint: st?.step?.name ?? data.snag.rawText, caption: signed };
}

type Screen = 'closed' | 'photo' | 'verdict' | 'words' | 'danger' | 'damage';

/** The Re-check action on a Proven or Ready to sign item, and the "Re-check it?" card for an item reopened in Jira. */
export function RecheckCard({ data, role, busy, act }: Props) {
  const { snag } = data;
  const [screen, setScreen] = useState<Screen>('closed');
  const [shot, setShot] = useState<{ dataUrl: string; capturedAt: string } | null>(null);
  const [words, setWords] = useState('');
  const [step, setStep] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (screen !== 'closed') head.current?.focus(); }, [screen]);
  const done = snag.state === 'signed' || snag.state === 'closed';
  if (role !== 'qa' && role !== 'witness') return null;
  if (data.viewer?.persona !== 'developer') return null;
  // A comeback already open is where the next re-check goes.
  if (!(done || snag.state === 'chain_complete') || data.cameBackAs) return null;
  const before = lastProof(data);
  // The slider's before half is what was reported (the raise photo); with none, the last proof photo stands in.
  const raisePhase = data.phases?.[0]?.photoKey ? data.phases[0] : undefined;
  const raise = raisePhase ? { photoKey: raisePhase.photoKey, hint: raisePhase.hint, label: 'Reported', spot: raisePhase.spot } : { photoKey: before.photoKey, hint: before.hint, label: before.caption, spot: undefined };
  const steps = snag.lane === 'quick' ? [] : data.stages.filter((s) => s.record);
  const reset = () => { setScreen('closed'); setShot(null); setWords(''); setStep(''); setErr(null); };

  const send = async (verdict: 'not_fixed' | 'still_fixed', urgent?: boolean) => {
    if (!shot || sending) return;
    setSending(true);
    setErr(null);
    const up = await call<{ photoKey: string }>('uploadPhoto', { issueKey: snag.issueKey, dataUrl: shot.dataUrl });
    if (!up.ok) {
      setSending(false);
      setErr(up.error.message);
      return;
    }
    const out = await act('recheckItem', { verdict, photoKey: up.data.photoKey, capturedAt: shot.capturedAt, ...(verdict === 'not_fixed' ? { note: words, ...(step ? { failedStep: Number(step) } : {}), urgent: !!urgent } : {}) }, (d: { branch: string; comeback?: string; seq?: number; told?: { contractor: boolean; signer: boolean } }) => {
      // Only the people the server actually told are named.
      const told = d.told?.contractor && d.told.signer ? ' The contractor and the signer are told.' : d.told?.contractor ? ' The contractor is told.' : d.told?.signer ? ' The signer is told.' : '';
      const safe = urgent ? ' Make it safe now and call your site lead.' : '';
      return {
        kind: 'success',
        text: d.branch === 'comeback' ? `${snag.issueKey} came back as ${d.comeback}.${told} Someone else signs the fix.${safe}`
          : d.branch === 'reopened' ? `${snag.issueKey} is back to Being fixed. Step ${d.seq} needs a new photo.${told}${safe}`
          : 'Saved on the trail: it is still fixed.',
      };
    });
    setSending(false);
    if (out) {
      reset();
      // The AI before and after check of the re-check photo: a suggestion, run once on the server; never awaited here.
      void call('compareRepair', { issueKey: snag.issueKey, trigger: 'recheck' });
    }
  };

  // The repair was fine but broke something next to it (R4): a linked item; this one stays as it is.
  if (screen === 'damage') return <DamageCard data={data} role={role} busy={busy} act={act} open onCancel={reset} />;
  if (screen === 'closed') {
    const moved = snag.reopenedInJira;
    if (moved && role === 'qa') {
      return (
        <section className="hl-card-box hl-recheck-ask" data-testid="recheck-ask">
          <p><Icon name="warning" size={14} />Jira says {snag.issueKey} is open again (moved by {data.names[moved.by] ?? 'someone in Jira'}). Re-check it?</p>
          <button type="button" className="hl-btn primary" onClick={() => setScreen('photo')} data-testid="recheck-open">Re-check</button>
        </section>
      );
    }
    return (
      <div className="hl-row hl-recheck-entry">
        <button type="button" className="hl-link" disabled={busy} onClick={() => setScreen('photo')} data-testid="recheck-open">Re-check this fix</button>
      </div>
    );
  }

  const title = screen === 'photo' ? 'Take a new photo of the same spot.' : screen === 'verdict' ? 'Is it fixed?' : screen === 'words' ? 'What is still wrong?' : 'Is it dangerous right now?';
  return (
    <section className="hl-card-box hl-recheck" data-testid="recheck" data-screen={screen} aria-busy={sending || undefined}>
      <h3 ref={head} tabIndex={-1} className="hl-recheck-title">{title}</h3>
      {screen === 'photo' && (
        <>
          {!shot && (
            <div className="hl-recheck-pair">
              <Snap photoKey={before.photoKey} hint={before.hint} caption={before.caption} testid="recheck-before" />
              <span className="hl-snap hl-snap-slot" aria-hidden="true"><span className="hl-snap-none" /><span className="hl-snap-cap">New photo</span></span>
            </div>
          )}
          {/* With the new photo: the raise photo (its pointed ring) against it on the slider, to drag across. */}
          {shot && (
            <div data-testid="recheck-new">
              <CompareSlider before={{ photoKey: raise.photoKey, hint: raise.hint, label: raise.label, ...(raise.spot ? { spot: raise.spot } : {}) }} after={{ src: shot.dataUrl, label: 'New photo' }} testid="recheck-slider" />
            </div>
          )}
          <input ref={fileIn} type="file" accept="image/*" capture="environment" hidden data-testid="recheck-file" onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const p = await preparePhoto(f);
              setShot({ dataUrl: p.dataUrl, capturedAt: p.capturedAt });
              setErr(null);
            } catch {
              setErr('That file is not a photo. Take a photo of the spot.');
            }
          }} />
          <div className="hl-recheck-actions">
            {shot
              ? <button type="button" className="hl-btn primary" onClick={() => setScreen('verdict')} data-testid="recheck-next">Next</button>
              : <button type="button" className="hl-btn primary" onClick={() => fileIn.current?.click()} data-testid="recheck-take"><Icon name="camera" size={14} />Take photo</button>}
            {shot && <button type="button" className="hl-btn" onClick={() => fileIn.current?.click()}>Take it again</button>}
            <button type="button" className="hl-link" disabled={busy} data-testid="recheck-noaccess" onClick={async () => {
              const ok = await act('recheckNoAccess', {}, (d: { askedOwner: boolean }) => ({ kind: 'success', text: d.askedOwner ? 'Saved on the trail. The owner is asked for a time.' : 'Saved on the trail: you could not get in.' }));
              if (ok) reset();
            }}>Couldn't get in</button>
            <button type="button" className="hl-link" onClick={reset}>Cancel</button>
          </div>
        </>
      )}
      {screen === 'verdict' && (
        <div className="hl-recheck-big">
          <button type="button" className="hl-btn danger" onClick={() => setScreen('words')} data-testid="recheck-notfixed">Not fixed</button>
          <button type="button" className="hl-btn" disabled={sending || busy} onClick={() => send('still_fixed')} data-testid="recheck-stillfixed">Still fixed</button>
          {role === 'qa' && <button type="button" className="hl-link" onClick={() => setScreen('damage')} data-testid="recheck-damage">Something else got damaged</button>}
          <button type="button" className="hl-link" onClick={() => setScreen('photo')}>Back to the photo</button>
        </div>
      )}
      {screen === 'words' && (
        <>
          <label className="hl-label" htmlFor="rc-w">Say it so the crew can find it.</label>
          <textarea id="rc-w" className="hl-input" rows={3} maxLength={1000} value={words} onChange={(e) => setWords(e.target.value)} placeholder="For example: half the joint by the shower is still open" data-testid="recheck-words" />
          {steps.length > 0 && (
            <>
              <label className="hl-label" htmlFor="rc-s">Which step has to be done again?</label>
              <select id="rc-s" className="hl-select" value={step} onChange={(e) => setStep(e.target.value)} data-testid="recheck-step">
                <option value="">Pick a step</option>
                {steps.map((s) => <option key={s.seq} value={s.seq}>{s.seq}. {s.step?.name ?? `Step ${s.seq}`}</option>)}
              </select>
            </>
          )}
          <div className="hl-recheck-actions">
            <button type="button" className="hl-btn primary" disabled={words.trim().length < 5 || (steps.length > 0 && !step)} onClick={() => setScreen('danger')} data-testid="recheck-words-next">Next</button>
            <button type="button" className="hl-link" onClick={() => setScreen('verdict')}>Back</button>
          </div>
        </>
      )}
      {screen === 'danger' && (
        <>
          <p className="hl-recheck-hint">Water running, sparks or a smell of gas.</p>
          <div className="hl-recheck-big">
            <button type="button" className="hl-btn danger" disabled={sending || busy} onClick={() => send('not_fixed', true)} data-testid="recheck-danger-yes">Yes, it is dangerous</button>
            <button type="button" className="hl-btn primary" disabled={sending || busy} onClick={() => send('not_fixed', false)} data-testid="recheck-danger-no">No, send it back</button>
          </div>
        </>
      )}
      {err && <p className="hl-msg error" role="alert">{err}</p>}
    </section>
  );
}

/** The phone's short clip next to the raise photo: a link to its Jira attachment. */
export function ClipLink({ url }: { url?: string }) {
  if (!url) return null;
  return <a className="hl-cliplink" href={url} target="_blank" rel="noreferrer" data-testid="clip-link"><Icon name="camera" size={12} />Watch the clip</a>;
}

/** QA's triage cases beside the decision: the same defect as another item, or the wrong unit or room. */
export function FieldFixes({ data, role, busy, act }: Props) {
  const { snag } = data;
  const [open, setOpen] = useState<'same' | 'move' | null>(null);
  const [of, setOf] = useState(data.walk?.sameAs ?? '');
  const [units, setUnits] = useState<{ unitId: string; label: string; rooms: string[] }[] | null>(null);
  const [unitId, setUnitId] = useState(snag.unitId);
  const [room, setRoom] = useState('');
  useEffect(() => {
    if (open !== 'move' || units) return;
    call<{ units: { unitId: string; label: string; rooms: string[] }[] }>('moveOptions', { issueKey: snag.issueKey }).then((r) => setUnits(r.ok ? r.data.units : []));
  }, [open, units, snag.issueKey]);
  if (role !== 'qa' || data.viewer?.persona !== 'developer') return null;
  const done = ['signed', 'closed', 'no_defect'].includes(snag.state);
  const recorded = data.stages.some((s) => s.record) || !!data.quickRecord;
  const canSame = snag.triage === 'pending';
  const canMove = !done && !recorded;
  if (!canSame && !canMove) return null;
  if (!open) {
    return (
      <div className="hl-row hl-fieldfix-links">
        {canSame && <button type="button" className="hl-link" onClick={() => setOpen('same')} data-testid="same-open">Same as another item?</button>}
        {canMove && <button type="button" className="hl-link" onClick={() => setOpen('move')} data-testid="move-open">Wrong unit or room?</button>}
      </div>
    );
  }
  if (open === 'same') {
    const key = of.trim().toUpperCase();
    return (
      <section className="hl-card-box hl-fieldfix" data-testid="same">
        <label className="hl-label" htmlFor="ff-of">Which item is it the same as?</label>
        <input id="ff-of" className="hl-input" value={of} onChange={(e) => setOf(e.target.value)} placeholder="HL-3" data-testid="same-of" />
        <div className="hl-recheck-actions">
          <button type="button" className="hl-btn primary" disabled={busy || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)} onClick={async () => {
            if (await act('markDuplicate', { of: key }, `Closed as the same as ${key}. Its photo and words are on ${key}'s trail.`)) setOpen(null);
          }} data-testid="same-send">Close as the same</button>
          <button type="button" className="hl-link" onClick={() => setOpen(null)}>Cancel</button>
        </div>
      </section>
    );
  }
  const unit = units?.find((u) => u.unitId === unitId);
  return (
    <section className="hl-card-box hl-fieldfix" data-testid="move">
      <label className="hl-label" htmlFor="ff-u">Where is it really?</label>
      <select id="ff-u" className="hl-select" value={unitId} onChange={(e) => { setUnitId(e.target.value); setRoom(''); }} data-testid="move-unit" disabled={!units}>
        {(units ?? []).map((u) => <option key={u.unitId} value={u.unitId}>{u.label}</option>)}
      </select>
      <select className="hl-select" aria-label="Room" value={room} onChange={(e) => setRoom(e.target.value)} data-testid="move-room">
        <option value="">Pick a room</option>
        {(unit?.rooms ?? []).map((r) => <option key={r}>{r}</option>)}
      </select>
      <div className="hl-recheck-actions">
        <button type="button" className="hl-btn primary" disabled={busy || !room || (unitId === snag.unitId && room === snag.room)} onClick={async () => {
          if (await act('moveItem', { unitId, room, reason: 'Wrong place at triage' }, `Moved to ${unit?.label ?? unitId}, ${room}. The words stay as raised.`)) setOpen(null);
        }} data-testid="move-send">Move it</button>
        <button type="button" className="hl-link" onClick={() => setOpen(null)}>Cancel</button>
      </div>
    </section>
  );
}
