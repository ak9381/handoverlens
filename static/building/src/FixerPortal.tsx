// The fixer's screens in the help center: the "Join as a fixer" form, and a job request to reply to with a price and
// an earliest date, or a decline. Phone first, one job per screen. No street address is ever shown here.
import { useRef, useState } from 'react';
import type { FixerPortalView } from '@app/service/fixers';
import { call } from './api';
import { CONSENT_LINE } from '@app/core/publicDirectory';
import { ErrorMsg } from './ui';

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
        <button type="button" className="hl-btn primary big" disabled={busy} data-testid="fx-save" onClick={save}>{busy ? 'Sending...' : f ? 'Save changes' : 'Send to the builder'}</button>
      </div>
      {err && <ErrorMsg message={err} />}
    </div>
  );
}

const STATUS_WORDS: Record<string, string> = { quoted: 'You sent your price.', declined: 'You declined this job.', chosen: 'You were chosen. The person will contact you with the address.', not_chosen: 'You were not chosen: The person picked another fixer.' };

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
      {v.demoReply && <p className="hl-fixer-note" data-testid="fixer-demo">Demo: you reply for a fictional DemoDev fixer.</p>}
      <dl className="hl-fixer-job">
        {v.area && <><dt>Where</dt><dd data-testid="job-area">{v.area}</dd></>}
        <dt>What they say</dt><dd data-testid="job-defect">{v.defect}</dd>
        {v.answers && <><dt>Their answers</dt><dd className="hl-fixer-answers">{v.answers}</dd></>}
        {v.photoRead && <><dt>Photo read (a suggestion)</dt><dd>{v.photoRead}</dd></>}
      </dl>
      {v.status !== 'sent' && <p className="hl-portal-lead" role="status" data-testid="job-status">{STATUS_WORDS[v.status]}{v.price !== undefined ? ` $${v.price}, from ${v.earliest}.` : ''}</p>}
      {v.status === 'sent' && (
        <div className="hl-portal-fields">
          <div className="hl-fixer-two">
            <div className="hl-field"><label htmlFor="job-price">Your price in dollars</label><input id="job-price" className="hl-input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-testid="job-price" /></div>
            <div className="hl-field"><label htmlFor="job-date">Earliest start</label><input id="job-date" className="hl-input" type="date" min={today()} ref={date} data-testid="job-date" /></div>
          </div>
          <div className="hl-portal-ask">
            <button type="button" className="hl-btn primary big" disabled={busy} data-testid="job-send" onClick={() => reply(false)}>{busy ? 'Sending...' : 'Send my price'}</button>
            <button type="button" className="hl-btn big" disabled={busy} data-testid="job-decline" onClick={() => reply(true)}>Decline</button>
          </div>
        </div>
      )}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}
