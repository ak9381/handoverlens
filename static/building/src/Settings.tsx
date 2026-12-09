// Settings for your own property: contractors, owners, local rules, procedures. One tab, one job.
import { useEffect, useState } from 'react';
import { RULES } from '@app/core/rules';
import { DISCIPLINES } from '@app/core/types';
import type { Contractor, PropertySummary } from '@app/service/propertySetup';
import { call } from './api';
import { preparePlan } from './photo';
import { usePlanImage } from './PlanImage';
import type { Layout } from '@app/core/property';
import Rates from './Rates';
import { BoqSettings } from './BoqCards';
import WhatsAppConnect from './WhatsAppConnect';

/** One crew member per line, "Name, +1 555 555 0100". The server checks and normalises each phone. */
const parseCrew = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.lastIndexOf(','); return i < 0 ? { name: '', phone: l } : { name: l.slice(0, i).trim(), phone: l.slice(i + 1).trim() }; });

const TRADE: Record<string, string> = { plumbing: 'Plumbing', electrical: 'Electrical', architectural: 'Finishes', structural: 'Structure', mechanical: 'HVAC' };
type Tab = 'contractors' | 'layouts' | 'owners' | 'rules' | 'procedures';

export default function Settings({ onClose, units, start = 'contractors' }: { onClose: () => void; units: { unitId: string; flat: string; tower: string; floor: number }[]; start?: Tab }) {
  const [tab, setTab] = useState<Tab>(start);
  const [sum, setSum] = useState<PropertySummary | null>(null);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const load = async () => {
    const r = await call<PropertySummary>('propertySummary');
    if (r.ok) setSum(r.data);
    else setMsg({ kind: 'error', text: r.error.message });
  };
  useEffect(() => {
    load();
  }, []);
  return (
    <div className="hl-scrim" onClick={onClose}>
      <div className="hl-settings" role="dialog" aria-label="Settings" data-testid="settings" onClick={(e) => e.stopPropagation()}>
        <div className="hl-spread">
          <h2>Settings{sum?.property ? ` · ${sum.property.name}` : ''}</h2>
          <button className="hl-btn subtle" onClick={onClose}>Close</button>
        </div>
        <div className="hl-tabs" role="tablist">
          {(['contractors', 'layouts', 'owners', 'rules', 'procedures'] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} data-testid={`tab-${t}`} onClick={() => { setTab(t); setMsg(null); }}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        {msg && <div className={`hl-msg ${msg.kind}`}>{msg.text}</div>}
        {sum && tab === 'contractors' && <Contractors list={sum.contractors} musters={sum.crewMusters} buildings={sum.property?.buildings ?? [{ id: 'A', name: 'Tower A', floors: 20, unitsPerFloor: 4 }]} units={units} onSaved={load} setMsg={setMsg} />}
        {sum && tab === 'layouts' && <Layouts layouts={sum.property?.layouts} plans={sum.plans} onSaved={load} setMsg={setMsg} />}
        {sum && tab === 'owners' && <Owners units={units} onSaved={load} setMsg={setMsg} owners={sum.owners} />}
        {sum && tab === 'rules' && <Rules current={sum.rulesPack} serviceTarget={sum.serviceTargetDays} warranty={sum.warranty} onSaved={load} setMsg={setMsg} />}
        {sum && tab === 'procedures' && <Procedures list={sum.procedures} onSaved={load} setMsg={setMsg} />}
        {sum?.property && <StartOver name={sum.property.name} setMsg={setMsg} />}
      </div>
    </div>
  );
}

type SetMsg = (m: { kind: string; text: string } | null) => void;

/** Crew musters on or off (a Jira admin): on, labour on the bill check is capped by the daily count on site. */
function MusterSetting({ on, onSaved, setMsg }: { on: boolean; onSaved: () => void; setMsg: SetMsg }) {
  const flip = async (next: boolean) => {
    const r = await call('setMusters', { on: next });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: next ? 'Crew musters on: labour is certified up to the crew counted on site each day.' : 'Crew musters off: each recorded step counts as one day of its crew.' });
    onSaved();
  };
  return (
    <div className="hl-rates" data-testid="muster-setting">
      <h3>Crew muster</h3>
      <label className="hl-urgent hl-muster-setting" title="The site engineer counts each contractor's crew on site once a day (Site tab). Labour on the bill check is certified up to that count."><input type="checkbox" checked={on} data-testid="muster-on" onChange={(e) => flip(e.target.checked)} /> Count each crew once a day; bills certify up to it.</label>
    </div>
  );
}

function Contractors({ list, musters, buildings, units, onSaved, setMsg }: { list: Contractor[]; musters: boolean; buildings: { id: string; name: string; floors: number }[]; units: { unitId: string; flat: string }[]; onSaved: () => void; setMsg: SetMsg }) {
  const blank: Contractor = { company: '', trades: [], area: { kind: 'all' }, emails: [] };
  const [edit, setEdit] = useState<{ c: Contractor; prev?: string } | null>(list.length ? null : { c: blank });
  const [emails, setEmails] = useState('');
  const [crew, setCrew] = useState('');
  const open = (c: Contractor, prev?: string) => {
    setEdit({ c, prev });
    setEmails(c.emails.join(', '));
    setCrew((c.crew ?? []).map((m) => `${m.name ? `${m.name}, ` : ''}+${m.phone}`).join('\n'));
  };
  const save = async () => {
    if (!edit) return;
    const r = await call('saveContractor', { contractor: { ...edit.c, emails: emails.split(/[,\s]+/).filter(Boolean), crew: parseCrew(crew) }, previousCompany: edit.prev });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Saved ${edit.c.company}.` });
    setEdit(null);
    onSaved();
  };
  const areaText = (c: Contractor) => (c.area.kind === 'all' ? 'Whole property' : c.area.kind === 'floors' ? `${buildings.find((b) => b.id === (c.area as any).building)?.name ?? ''} floors ${(c.area as any).from}–${(c.area as any).to}` : `${(c.area as any).units.length} units`);
  return (
    <div data-testid="contractors">
      {!edit && (
        <>
          <table className="hl-flats">
            <tbody>
              {list.map((c) => (
                <tr key={c.company} onClick={() => open(c, c.company)}>
                  <td><b>{c.company}</b></td>
                  <td>{c.trades.map((t) => TRADE[t] ?? t).join(', ')}</td>
                  <td>{areaText(c)}</td>
                  <td>{c.emails.length ? `${c.emails.length} crew` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="hl-btn primary" data-testid="add-contractor" style={{ marginTop: 12 }} onClick={() => open(blank)}>Add contractor</button>
          <Rates key={list.map((c) => c.company).join('|')} setMsg={setMsg} />
          <BoqSettings setMsg={setMsg} />
          <MusterSetting on={musters} onSaved={onSaved} setMsg={setMsg} />
          <WhatsAppConnect setMsg={setMsg} />
        </>
      )}
      {edit && (
        <div className="hl-card-box">
          <div className="hl-field"><label htmlFor="cc">Company</label><input id="cc" data-testid="c-company" className="hl-input" value={edit.c.company} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, company: e.target.value } })} /></div>
          <div className="hl-field">
            <label>Trades</label>
            <div className="hl-trades" role="group" aria-label="Trades">
              {DISCIPLINES.map((d) => (
                <button key={d} type="button" data-testid={`c-trade-${d}`} aria-pressed={edit.c.trades.includes(d)} onClick={() => setEdit({ ...edit, c: { ...edit.c, trades: edit.c.trades.includes(d) ? edit.c.trades.filter((x) => x !== d) : [...edit.c.trades, d] } })}>{TRADE[d]}</button>
              ))}
            </div>
          </div>
          <div className="hl-field">
            <label>Covers</label>
            <div className="hl-trades" role="radiogroup" aria-label="Covers">
              <button type="button" aria-pressed={edit.c.area.kind === 'all'} onClick={() => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'all' } } })}>Everything</button>
              <button type="button" aria-pressed={edit.c.area.kind === 'floors'} onClick={() => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'floors', building: buildings[0].id, from: 1, to: buildings[0].floors } } })}>Floors</button>
              <button type="button" aria-pressed={edit.c.area.kind === 'units'} onClick={() => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'units', units: [] } } })}>Some units</button>
            </div>
            {edit.c.area.kind === 'floors' && (() => {
              const a = edit.c.area;
              return (
                <div className="hl-row" style={{ marginTop: 6 }}>
                  {buildings.length > 1 && <select className="hl-select" style={{ width: 'auto' }} value={a.building} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { ...a, building: e.target.value } } })}>{buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
                  <input type="number" className="hl-input" style={{ width: 80 }} value={a.from} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { ...a, from: Number(e.target.value) } } })} />
                  <span>to</span>
                  <input type="number" className="hl-input" style={{ width: 80 }} value={a.to} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { ...a, to: Number(e.target.value) } } })} />
                </div>
              );
            })()}
            {edit.c.area.kind === 'units' && (() => {
              const a = edit.c.area;
              return (
                <select multiple className="hl-select" style={{ marginTop: 6, height: 120 }} value={a.units} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'units', units: [...e.target.selectedOptions].map((o) => o.value) } } })}>
                  {units.map((u) => <option key={u.unitId} value={u.unitId}>{u.flat}</option>)}
                </select>
              );
            })()}
          </div>
          <div className="hl-field"><label htmlFor="ce">Crew emails (they get the contractor portal)</label><input id="ce" className="hl-input" value={emails} placeholder="lead@company.com, crew@company.com" onChange={(e) => setEmails(e.target.value)} /></div>
          <div className="hl-field"><label htmlFor="cw">Crew phones for WhatsApp (one per line: name, phone with country code)</label><textarea id="cw" data-testid="c-crew" className="hl-input" rows={2} value={crew} placeholder="Sam, +1 555 555 0100" onChange={(e) => setCrew(e.target.value)} /></div>
          <div className="hl-row">
            <button className="hl-btn primary" data-testid="c-save" disabled={!edit.c.company.trim() || !edit.c.trades.length} onClick={save}>Save contractor</button>
            {list.length > 0 && <button className="hl-btn" onClick={() => setEdit(null)}>Cancel</button>}
            {edit.prev && <button className="hl-btn subtle" onClick={async () => { const r = await call('deleteContractor', { company: edit.prev }); if (!r.ok) return setMsg({ kind: 'error', text: r.error.message }); setEdit(null); onSaved(); }}>Remove</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Unit types and their plan images: the drawing becomes the walk screen for every unit of that type. */
function Layouts({ layouts, plans, onSaved, setMsg }: { layouts?: Layout[]; plans: Record<string, string>; onSaved: () => void; setMsg: SetMsg }) {
  const [busy, setBusy] = useState('');
  if (!layouts) return <p className="hl-onboard-note" data-testid="layouts">The demo's Type A units walk on a drawn plan (an illustration). Set up your own property to add your plans.</p>;
  const add = async (l: Layout, f?: File) => {
    if (!f) return;
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return setMsg({ kind: 'warning', text: 'That is a PDF. Open it, export page 1 as a PNG or JPEG, then add that image.' });
    setBusy(l.id);
    const r = await call('savePlanImage', { typeId: l.id, dataUrl: await preparePlan(f) }).finally(() => setBusy(''));
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Plan added. ${l.label} units now walk on it: tap the plan, then pick the room.` });
    onSaved();
  };
  return (
    <div data-testid="layouts" className="hl-layouts-list">
      {layouts.map((l) => (
        <div key={l.id} className="hl-card-box" data-testid={`layout-${l.id}`}>
          <div className="hl-spread"><b>{l.label}</b>{plans[l.id] && <PlanPreview typeId={l.id} at={plans[l.id]} />}</div>
          <p style={{ margin: '4px 0 10px', fontSize: 13, color: 'var(--hl-subtle)' }}>{l.rooms.join(', ')}</p>
          <div className="hl-row">
            <label className="hl-btn">
              {busy === l.id ? 'Adding…' : plans[l.id] ? 'Replace the plan image' : 'Add the plan image'}
              <input type="file" hidden accept="image/png,image/jpeg,application/pdf" data-testid={`plan-file-${l.id}`} onChange={(e) => add(l, e.target.files?.[0])} />
            </label>
            {plans[l.id] && <button className="hl-btn subtle" onClick={async () => { const r = await call('removePlanImage', { typeId: l.id }); if (!r.ok) return setMsg({ kind: 'error', text: r.error.message }); onSaved(); }}>Remove</button>}
          </div>
        </div>
      ))}
      <p className="hl-onboard-note">PNG or JPEG. Have a PDF? Open it and export page 1 as an image, then add that.</p>
    </div>
  );
}

function PlanPreview({ typeId, at }: { typeId: string; at: string }) {
  const src = usePlanImage(typeId, { at });
  return src ? <span className="hl-planimg"><img src={src} alt="Plan image" /></span> : null;
}

function Owners({ units, owners, onSaved, setMsg }: { units: { unitId: string; flat: string }[]; owners: number; onSaved: () => void; setMsg: SetMsg }) {
  const [unitId, setUnitId] = useState('');
  const [email, setEmail] = useState('');
  const [date, setDate] = useState('');
  const save = async () => {
    const r = await call('saveOwners', { owners: [{ unitId, email, handoverDate: date || undefined }] });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: 'Saved. The owner can report problems from the portal.' });
    setEmail('');
    onSaved();
  };
  return (
    <div data-testid="owners">
      <p className="hl-onboard-note">{owners} {owners === 1 ? 'unit has' : 'units have'} an owner.</p>
      <div className="hl-picker" style={{ gridTemplateColumns: '1fr 2fr 1fr' }}>
        <select className="hl-select" aria-label="Unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          <option value="">Unit</option>
          {units.map((u) => <option key={u.unitId} value={u.unitId}>{u.flat}</option>)}
        </select>
        <input className="hl-input" aria-label="Owner email" placeholder="owner@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="hl-input" aria-label="Handover date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <button className="hl-btn primary" style={{ marginTop: 10 }} disabled={!unitId} onClick={save}>Save owner</button>
    </div>
  );
}

function Rules({ current, serviceTarget, warranty, onSaved, setMsg }: { current?: string; serviceTarget: number; warranty?: { workmanship: number; systems: number; structural: number }; onSaved: () => void; setMsg: SetMsg }) {
  const [pack, setPack] = useState(current && current in RULES ? current : 'US-TX');
  const [days, setDays] = useState(serviceTarget);
  const [w, setW] = useState(warranty ?? { workmanship: 1, systems: 2, structural: 10 });
  const r = RULES[pack as keyof typeof RULES];
  const save = async () => {
    const res = await call('saveSetup', { rulesPack: pack, serviceTargetDays: days, warranty: w });
    if (!res.ok) return setMsg({ kind: 'error', text: res.error.message });
    setMsg({ kind: 'success', text: `Rules: ${r.label}. Open items show their new dates.` });
    onSaved();
  };
  return (
    <div data-testid="rules">
      <div className="hl-picker" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <div className="hl-field"><label htmlFor="rp2">Where the property is</label>
          <select id="rp2" className="hl-select" value={pack} onChange={(e) => setPack(e.target.value)}>{Object.values(RULES).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        </div>
        <div className="hl-field"><label htmlFor="st2">Your service target (days)</label><input id="st2" type="number" min={1} max={365} className="hl-input" value={days} onChange={(e) => setDays(Number(e.target.value))} /></div>
      </div>
      <table className="hl-flats">
        <thead><tr><th>When</th><th>Deadline</th><th>Source</th></tr></thead>
        <tbody>
          <tr><td>Before handover</td><td>Due by the unit's handover date</td><td>Your schedule</td></tr>
          <tr><td>Owner reports a problem</td><td>{days} days</td><td>Your service target</td></tr>
          {r.clocks.map((c) => <tr key={c.label}><td>{c.afterAcceptance ? 'Owner accepts offer' : 'Formal notice'}: {c.label.replace(/,? after .*| \(.*\)/, '').toLowerCase()}</td><td>{c.atDay ?? c.days} days</td><td>{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</td></tr>)}
        </tbody>
      </table>
      <div className="hl-picker" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginTop: 12 }}>
        {(['workmanship', 'systems', 'structural'] as const).map((k) => (
          <div className="hl-field" key={k}><label htmlFor={`w-${k}`}>Your warranty: {k} (years)</label><input id={`w-${k}`} type="number" min={0} max={30} className="hl-input" value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} /></div>
        ))}
      </div>
      <p className="hl-onboard-note">Information only, not legal advice. Elsewhere? Ask SmartSnagFix in Rovo.</p>
      <button className="hl-btn primary" onClick={save}>Save rules</button>
    </div>
  );
}

function Procedures({ list, onSaved, setMsg }: { list: { title: string; url: string }[]; onSaved: () => void; setMsg: SetMsg }) {
  return (
    <div data-testid="procedures">
      <p className="hl-onboard-note">Full procedure repairs follow these pages. Edit them in Confluence.</p>
      <ul className="hl-runlist">{list.map((p) => <li key={p.title} className="ok"><i /><span>{p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a> : p.title}</span></li>)}</ul>
      <button className="hl-btn" onClick={async () => { const r = await call<{ created: number }>('createStarterProcedures'); setMsg(r.ok ? { kind: 'success', text: `${r.data.created} starter pages added.` } : { kind: 'error', text: r.error.message }); onSaved(); }}>Add the starter procedures</button>
    </div>
  );
}

function StartOver({ name, setMsg }: { name: string; setMsg: SetMsg }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  if (!open) return <div className="hl-startover"><button className="hl-btn subtle" onClick={() => setOpen(true)}>Delete this property…</button></div>;
  return (
    <div className="hl-startover hl-card-box">
      <p title={`SmartSnagFix forgets ${name}, its units, contractors and punch items. Jira issues and Confluence pages stay.`}>SmartSnagFix forgets {name}; Jira and Confluence stay. Type the name to confirm.</p>
      <div className="hl-row">
        <input className="hl-input" style={{ flex: 1 }} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} />
        <button className="hl-btn danger" disabled={typed.trim() !== name} onClick={async () => { const r = await call('clearProperty', { confirmName: typed }); if (!r.ok) return setMsg({ kind: 'error', text: r.error.message }); location.reload(); }}>Delete</button>
        <button className="hl-btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
