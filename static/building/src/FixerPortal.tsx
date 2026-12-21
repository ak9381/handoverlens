// The fixer's screens in the help center: the "Join as a fixer" form, and a job request to reply to with a price and
// an earliest date, or a decline. Phone first, one job per screen. No street address is ever shown here.
import { useEffect, useRef, useState } from 'react';
import type { FixerPortalView } from '@app/service/fixers';
import { call } from './api';
import { CONSENT_LINE } from '@app/core/publicDirectory';
import { ErrorMsg } from './ui';
import { Icon } from './icons';
import { preparePhoto } from './photo';

const requestParam = () => new URLSearchParams(location.search).get('request') ?? undefined;
const TRADE_WORDS: Record<string, string> = { roofer: 'Roofer', plumber: 'Plumber', electrician: 'Electrician', hvac: 'HVAC', 'general-contractor': 'General contractor', 'drywall-painter': 'Drywall and paint', 'mold-water': 'Water damage and mold', 'structural-engineer': 'Structural engineer' };
const today = () => new Date().toISOString().slice(0, 10);

export default function FixerPortal({ v, onChange }: { v: FixerPortalView; onChange: (v: FixerPortalView) => void }) {
  return v.kind === 'join' ? <JoinForm v={v} onChange={onChange} /> : <JobReply v={v} onChange={onChange} />;
}

function JoinForm({ v, onChange }: { v: Extract<FixerPortalView, { kind: 'join' }>; onChange: (v: FixerPortalView) => void }) {
  const f = v.fixer;
  const [form, setForm] = useState({ name: f?.name ?? '', baseZip: f?.baseZip ?? '', radiusMiles: String(f?.radiusMiles ?? 25), licence: f?.licence ?? '', licenceState: f?.licenceState ?? '', contact: f?.contact ?? '' });
  const [trades, setTrades] = useState<string[]>(f?.tradeKeys ?? []);
  // Off until the fixer ticks it: nothing goes to the public directory without this.
  const [publish, setPublish] = useState(f?.publish === true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await call<{ fixer: unknown }>('fixerJoinSave', { requestKey: requestParam(), ...form, radiusMiles: Number(form.radiusMiles), trades, publish });
    if (!r.ok) {
      setBusy(false);
      return setErr(r.error.message);
    }
    const again = await call<FixerPortalView>('fixerPortalView', { requestKey: requestParam() });
    setBusy(false);
    if (again.ok) onChange(again.data);
  };
  if (f && f.status !== 'pending') {
    return (
      <div className="hl-portal" data-testid="fixer-join">
        <h1 className="hl-portal-title">{f.status === 'approved' ? 'You are in the network' : 'Not approved'}</h1>
        <p className="hl-portal-lead" role="status" data-testid="fixer-join-status">{f.status === 'approved' ? 'Job requests near you come to you as new requests here. Reply with a price and your earliest date.' : 'The builder did not approve this application. Reply on this request if something was wrong.'}</p>
      </div>
    );
  }
  return (
    <div className="hl-portal" data-testid="fixer-join">
      <h1 className="hl-portal-title">Join as a fixer</h1>
      <p className="hl-portal-lead" role="status" data-testid="fixer-join-status">{f ? 'Waiting for the builder to check your license. You can still change your details.' : 'Homeowners near you send jobs. The builder checks your license with the state before you get any.'}</p>
      <div className="hl-portal-fields">
        <div className="hl-field"><label htmlFor="fx-name">Business name</label><input id="fx-name" className="hl-input" autoComplete="organization" value={form.name} onChange={set('name')} data-testid="fx-name" /></div>
        <fieldset className="hl-fixer-trades-pick">
          <legend>Trades</legend>
          {v.trades.map((t) => (
            <label key={t} className="hl-fixer-trade">
              <input type="checkbox" checked={trades.includes(t)} data-testid={`fx-trade-${t}`} onChange={(e) => setTrades(e.target.checked ? [...trades, t] : trades.filter((x) => x !== t))} /> {TRADE_WORDS[t] ?? t}
            </label>
          ))}
        </fieldset>
        <div className="hl-fixer-two">
          <div className="hl-field"><label htmlFor="fx-zip">ZIP you work from</label><input id="fx-zip" className="hl-input" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={form.baseZip} onChange={set('baseZip')} data-testid="fx-zip" /></div>
          <div className="hl-field"><label htmlFor="fx-miles">Miles you travel</label><input id="fx-miles" className="hl-input" inputMode="numeric" value={form.radiusMiles} onChange={set('radiusMiles')} data-testid="fx-miles" /></div>
        </div>
        <div className="hl-fixer-two">
          <div className="hl-field"><label htmlFor="fx-lic">License number</label><input id="fx-lic" className="hl-input" value={form.licence} onChange={set('licence')} data-testid="fx-licence" /></div>
          <div className="hl-field"><label htmlFor="fx-state">State</label><input id="fx-state" className="hl-input" maxLength={2} placeholder="TX" value={form.licenceState} onChange={set('licenceState')} data-testid="fx-state" /></div>
        </div>
        <div className="hl-field"><label htmlFor="fx-contact">Phone or email for the homeowner</label><input id="fx-contact" className="hl-input" autoComplete="tel" value={form.contact} onChange={set('contact')} data-testid="fx-contact" /></div>
        <label className="hl-fixer-trade" data-testid="fx-publish-row">
          <input type="checkbox" checked={publish} data-testid="fx-publish" onChange={(e) => setPublish(e.target.checked)} /> {CONSENT_LINE}
        </label>
        <p className="hl-fixer-note">Once the builder approves you, people without a builder login who ask SmartSnagFix about a problem near you see your business name, trades, area, license and contact.</p>
        <button type="button" className="hl-btn primary big" data-variant="primary" disabled={busy} data-testid="fx-save" onClick={save}>{busy ? 'Sending...' : f ? 'Save changes' : 'Send to the builder'}</button>
      </div>
      {err && <ErrorMsg message={err} />}
    </div>
  );
}

const STATUS_WORDS: Record<string, string> = { quoted: 'You sent your price.', declined: 'You declined this job.', chosen: 'You were chosen. The person will contact you with the address.', not_chosen: 'You were not chosen: The person picked another fixer.', done: 'Done. Your photo of the finished work is saved.' };

/** One stored photo on the fixer's own job, read through the job (the fixer has no access to the item itself). */
function JobPhoto({ which, alt, testId, not }: { which: 'defect' | 'finished'; alt: string; testId: string; /** QA's Not done, marked on the photo. */ not?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    call<{ dataUrl?: string }>('fixerJobPhoto', { requestKey: requestParam(), which }).then((r) => live && r.ok && r.data.dataUrl && setSrc(r.data.dataUrl));
    return () => {
      live = false;
    };
  }, [which]);
  return (
    <figure className={`hl-fixer-photo${not ? ' not' : ''}`}>
      {src ? <img className="hl-photo big" src={src} alt={alt} data-testid={testId} /> : <span className="hl-photo big" aria-hidden="true" />}
      {not && <i className="hl-fixer-mark" data-testid="job-not-mark" aria-hidden="true"><Icon name="x" size={16} /></i>}
      <figcaption className="hl-fixer-note">{alt}</figcaption>
    </figure>
  );
}

/** After the pick: a photo of the finished work, then Done. The item goes to QA, who checks and signs. */
function FinishJob({ v, onChange }: { v: Extract<FixerPortalView, { kind: 'job' }>; onChange: (v: FixerPortalView) => void }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    setErr(null);
    try {
      setPhoto((await preparePhoto(f)).dataUrl);
    } catch {
      setErr('That file is not a photo this phone can read. Take another.');
    }
  };
  const done = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    // No photo: the server refuses and says why, so the rule lives in one place.
    const r = await call<FixerPortalView>('fixerJobDone', { requestKey: requestParam(), ...(photo ? { dataUrl: photo } : {}) });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onChange(r.data);
  };
  return (
    <div className="hl-fixer-finish" data-testid="job-finish">
      <input ref={file} type="file" accept="image/*" capture="environment" hidden data-testid="job-finished-file" onChange={async (e) => { await pick(e.target.files?.[0]); e.target.value = ''; }} />
      {photo && <img className="hl-photo big" src={photo} alt="Your photo of the finished work" data-testid="job-finished-preview" />}
      <div className="hl-portal-ask">
        <button type="button" className={`hl-btn big${photo ? '' : ' primary'}`} data-variant={(photo) ? undefined : 'primary'} disabled={busy} data-testid="job-finished-add" onClick={() => file.current?.click()}>{photo ? 'Take another photo' : 'Add a photo of the finished work'}</button>
        <button type="button" className={`hl-btn big${photo ? ' primary' : ''}`} data-variant={(photo) ? 'primary' : undefined} disabled={busy} data-testid="job-done" onClick={done}>{busy ? 'Sending...' : 'Done'}</button>
      </div>
      <p className="hl-fixer-note">{v.issueKey ? `The site engineer checks ${v.issueKey} and signs. You do not close it.` : 'The person sees your photo.'}</p>
      {err && <ErrorMsg message={err} />}
    </div>
  );
}

function JobReply({ v, onChange }: { v: Extract<FixerPortalView, { kind: 'job' }>; onChange: (v: FixerPortalView) => void }) {
  const [price, setPrice] = useState('');
  // Uncontrolled: a date picker that sets the value without an input event (some phones, test drivers) still counts.
  const date = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const reply = async (decline: boolean) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await call<FixerPortalView>('fixerJobReply', { requestKey: requestParam(), ...(decline ? { decline: true } : { price: Number(price), earliest: date.current?.value ?? '' }) });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onChange(r.data);
  };
  return (
    <div className="hl-portal" data-testid="fixer-job">
      <div className="hl-portal-head"><span>{v.fixer}</span></div>
      <h1 className="hl-portal-title">{v.trade.charAt(0).toUpperCase() + v.trade.slice(1)} job near {v.zip}</h1>
      <dl className="hl-fixer-job">
        {v.area && <><dt>Where</dt><dd data-testid="job-area">{v.area}</dd></>}
        <dt>What they say</dt><dd data-testid="job-defect">{v.defect}</dd>
        {v.answers && <><dt>Their answers</dt><dd className="hl-fixer-answers">{v.answers}</dd></>}
        {v.photoRead && <><dt>Photo read (a suggestion)</dt><dd>{v.photoRead}</dd></>}
      </dl>
      {/* QA said not done: the report and the fixer's photo side by side, the photo marked, and Done open again. */}
      {v.check === 'not' ? (
        <div className="hl-fixer-pair" data-testid="job-not-done">
          {v.photo && <JobPhoto which="defect" alt="The problem, from the person's report" testId="job-photo" />}
          <JobPhoto key={v.doneAt} which="finished" alt="Your photo: the site team says it is not done" testId="job-finished-photo" not />
        </div>
      ) : v.photo && <JobPhoto which="defect" alt="The problem, from the person's report" testId="job-photo" />}
      {v.status !== 'sent' && <p className="hl-portal-lead" role="status" data-testid="job-status">{v.check === 'not' ? 'The site team says the work is not done. Fix it, then add a new photo and tap Done.' : v.status === 'done' && v.issueKey ? `Done. The site engineer checks ${v.issueKey} and signs.` : STATUS_WORDS[v.status]}{v.price !== undefined ? ` $${v.price}, from ${v.earliest}.` : ''}</p>}
      {v.status === 'chosen' && <FinishJob v={v} onChange={onChange} />}
      {v.finishedPhoto && v.check !== 'not' && <JobPhoto key={v.doneAt} which="finished" alt="Your photo of the finished work" testId="job-finished-photo" />}
      {v.status === 'sent' && (
        <div className="hl-portal-fields">
          <div className="hl-fixer-two">
            <div className="hl-field"><label htmlFor="job-price">Your price in dollars</label><input id="job-price" className="hl-input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-testid="job-price" /></div>
            <div className="hl-field"><label htmlFor="job-date">Earliest start</label><input id="job-date" className="hl-input" type="date" min={today()} ref={date} data-testid="job-date" /></div>
          </div>
          <div className="hl-portal-ask">
            <button type="button" className="hl-btn primary big" data-variant="primary" disabled={busy} data-testid="job-send" onClick={() => reply(false)}>{busy ? 'Sending...' : 'Send my price'}</button>
            <button type="button" className="hl-btn big" disabled={busy} data-testid="job-decline" onClick={() => reply(true)}>Decline</button>
          </div>
        </div>
      )}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}
