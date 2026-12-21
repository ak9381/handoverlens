// Settings for your own property: contractors, owners, local rules, procedures. One tab, one job.
// A page over the main area, not a modal: the sidebar stays in reach. Every save reports beside its own button.
import { Suspense, lazy, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { TRADE_NAMES } from '@app/core/scope';
import { rulesFor } from '@app/core/rules';
import { PICK_RULES, pickable } from './rulesPick';
import { DISCIPLINES, type Role } from '@app/core/types';
import type { RolePerson } from '@app/service/service';
import type { Contractor, PropertySummary } from '@app/service/propertySetup';
import { bringDemoBack, call } from './api';
import { preparePlan } from './photo';
import { usePlanImage } from './PlanImage';
import type { Layout } from '@app/core/property';
import Rates from './Rates';
import { BoqSettings } from './BoqCards';
import WhatsAppConnect from './WhatsAppConnect';
import { Icon } from './icons';
import { PropertyBookCard } from './PropertyBook';
import { PunchImport } from './PunchImport';
import Fixers from './Fixers';
import { Notice, Skeleton, type Msg } from './ui';
import SiteRules from './SiteRules';
import type { PinView } from '@app/core/legalTypes';

/** One crew member per line, "Name, +1 555 555 0100". The server checks and normalises each phone. */
const parseCrew = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.lastIndexOf(','); return i < 0 ? { name: '', phone: l } : { name: l.slice(0, i).trim(), phone: l.slice(i + 1).trim() }; });

// The one trade name per discipline, shared with the server (HVAC, never Mechanical).
const TRADE = TRADE_NAMES;
type Tab = 'contractors' | 'layouts' | 'owners' | 'rules' | 'procedures' | 'items' | 'fixers' | 'people';
const TABS: { id: Tab; label: string }[] = [
  { id: 'contractors', label: 'Contractors' },
  { id: 'layouts', label: 'Layouts' },
  { id: 'owners', label: 'Owners' },
  { id: 'rules', label: 'Rules' },
  { id: 'procedures', label: 'Procedures' },
  // QA's way in to a punch list they already have, any time (the ready screen offers it once).
  { id: 'items', label: 'Punch items' },
  // Local fixers who joined through the help center, checked by QA or a Jira admin before they get jobs.
  { id: 'fixers', label: 'Fixers' },
  // Who plays which role; a Jira admin sets it (saveSetup), anyone else sees where that happens.
  { id: 'people', label: 'People' },
];

const People = lazy(() => import('./People'));
/** The role strip for a Jira admin; anyone else is told where roles are given. */
function PeopleTab() {
  const [setup, setSetup] = useState<{ people: RolePerson[]; roleMap: Record<string, Role> } | 'denied' | null>(null);
  const load = async () => {
    const r = await call<{ settings: { roleMap?: Record<string, Role> }; people: RolePerson[] }>('getSetup');
    setSetup(r.ok ? { people: r.data.people, roleMap: r.data.settings.roleMap ?? {} } : 'denied');
  };
  useEffect(() => void load(), []);
  if (setup === null) return <Skeleton height={132} />;
  if (setup === 'denied') return <p className="hl-set-sec first hl-field-help" data-testid="people-admin-only">A Jira admin gives people their roles here.</p>;
  return <Suspense fallback={<Skeleton height={132} />}><People people={setup.people} roleMap={setup.roleMap} onSaved={load} /></Suspense>;
}

export default function Settings({ onClose, units, start = 'contractors', onContractor }: { onClose: () => void; units: { unitId: string; flat: string; tower: string; floor: number }[]; start?: Tab; /** A contractor's floors to the Contractors lens with it picked. */ onContractor?: (company: string) => void }) {
  const [tab, setTab] = useState<Tab>(start);
  const [sum, setSum] = useState<PropertySummary | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const page = useRef<HTMLDivElement>(null);
  const load = async () => {
    const r = await call<PropertySummary>('propertySummary');
    if (r.ok) setSum(r.data);
    else setMsg({ kind: 'error', text: r.error.message });
  };
  useEffect(() => {
    load();
    // Focus comes to the page on open and goes back to the control that opened it on close.
    const opener = document.activeElement as HTMLElement | null;
    page.current?.focus();
    return () => opener?.focus?.();
  }, []);
  const tabKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setTab(TABS[to].id);
    e.currentTarget.querySelector<HTMLElement>(`[data-testid="tab-${TABS[to].id}"]`)?.focus();
  };
  return (
    <div className="hl-setpage" role="region" aria-label="Settings" data-testid="settings" tabIndex={-1} ref={page} onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement).closest('input, select, textarea')) onClose(); }}>
      <div className="hl-setpage-in">
        <header className="hl-setpage-head">
          <div>
            <h2>Settings</h2>
            {sum?.property && <p>{sum.property.name}</p>}
          </div>
          <button type="button" className="hl-btn" onClick={onClose}>Close</button>
        </header>
        <div className="hl-setpage-body">
          <div className="hl-tabs" role="tablist" aria-label="Settings" onKeyDown={tabKeys}>
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" id={`settab-${t.id}`} aria-selected={tab === t.id} aria-controls="setpanel" tabIndex={tab === t.id ? 0 : -1} data-testid={`tab-${t.id}`} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>
          <div className="hl-setpanel" role="tabpanel" id="setpanel" aria-labelledby={`settab-${tab}`} aria-busy={!sum}>
            <Notice msg={msg} />
            {!sum && !msg && <div className="hl-set-loading"><Skeleton height={36} /><Skeleton height={36} /><Skeleton height={36} width="70%" /></div>}
            {sum && tab === 'contractors' && <Contractors list={sum.contractors} musters={sum.crewMusters} allowance={sum.defectAllowancePct} buildings={sum.property?.buildings ?? [{ id: 'A', name: 'Tower A', floors: 20, unitsPerFloor: 4 }]} units={units} onSaved={load} onTower={onContractor} />}
            {sum && tab === 'layouts' && <Layouts layouts={sum.property?.layouts} plans={sum.plans} onSaved={load} />}
            {sum && tab === 'owners' && <Owners units={units} onSaved={load} owners={sum.owners} />}
            {sum && tab === 'rules' && <Rules current={sum.rulesPack} serviceTarget={sum.serviceTargetDays} warranty={sum.warranty} onSaved={load} />}
            {sum && tab === 'rules' && <LegalSettings />}
            {sum && tab === 'procedures' && <Procedures list={sum.procedures} onSaved={load} />}
            {sum && tab === 'items' && <div className="hl-set-sec first" data-testid="items"><PunchImport open /></div>}
            {sum && tab === 'fixers' && <Fixers />}
            {sum && tab === 'people' && <PeopleTab />}
            {sum?.property && sum.demoParked && <DemoBack name={sum.property.name} />}
            {sum?.property && <StartOver name={sum.property.name} />}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Maintenance, moved here from the bill check: bills are kept up to date on every write; this reads every chain
 * again, one work order per call.
 */
function BillRecount() {
  const [note, setNote] = useState<string | null>(null);
  const run = async () => {
    const r = await call<{ statements: { woId: string }[] }>('billStatement', {});
    if (!r.ok) return setNote(r.error.message);
    const ids = r.data.statements.map((s) => s.woId);
    for (const [i, woId] of ids.entries()) {
      setNote(`Recalculating ${i + 1} of ${ids.length}…`);
      const x = await call('recalcBills', { woId });
      if (!x.ok) return setNote(x.error.message);
    }
    setNote('Recalculated from every punch item.');
  };
  return (
    <section className="hl-set-sec" aria-labelledby="recount-h">
      <h3 id="recount-h">Pay apps</h3>
      <p className="hl-field-help">Pay apps update on every change. Recount them only if one looks wrong.</p>
      <div className="hl-set-actions">
        <button type="button" className="hl-btn" data-testid="bill-recalc" disabled={!!note?.startsWith('Recalculating')} onClick={run}>Recount the pay apps</button>
        {note && <span className="hl-why" data-testid="bill-recalc-msg" role="status">{note}</span>}
      </div>
    </section>
  );
}

/** The defect-correction allowance (a Jira admin): a share of the project estimate, the VP gadget's mark per trade. */
function AllowanceSetting({ pct, onSaved }: { pct: number; onSaved: () => void }) {
  const [v, setV] = useState(String(pct));
  const [msg, setMsg] = useState<Msg>(null);
  const n = Number(v);
  const bad = v.trim() === '' || !(n >= 0 && n <= 25);
  const save = async () => {
    const r = await call('saveSetup', { defectAllowancePct: n });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Defect allowance set to ${n}% of the estimate.` });
    onSaved();
  };
  return (
    <section className="hl-set-sec" data-testid="allowance-setting" aria-labelledby="allow-h">
      <h3 id="allow-h">Defect allowance</h3>
      <div className="hl-field">
        <label htmlFor="allow-pct">Share of the project estimate kept for defect repairs (%)</label>
        <input id="allow-pct" data-testid="allowance-pct" type="number" min={0} max={25} step={0.5} className="hl-input" value={v} aria-invalid={bad} aria-describedby={bad ? 'allow-err' : 'allow-help'} onChange={(e) => setV(e.target.value)} />
        {bad ? <span className="hl-field-err" id="allow-err">Enter 0 to 25 percent.</span> : <span className="hl-field-help" id="allow-help">The estimate is every work order's schedule of values. Each trade gets its share.</span>}
      </div>
      <div className="hl-set-actions">
        <button type="button" className="hl-btn" data-testid="allowance-save" disabled={bad || n === pct} onClick={save}>Save allowance</button>
      </div>
      <Notice msg={msg} />
    </section>
  );
}

/** The daily headcount on or off (a Jira admin): on, labor on the bill check is capped by the crew counted on site each day. */
function MusterSetting({ on, onSaved }: { on: boolean; onSaved: () => void }) {
  const [msg, setMsg] = useState<Msg>(null);
  const flip = async (next: boolean) => {
    const r = await call('setMusters', { on: next });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: next ? 'Daily crew count on: labor is ready to certify up to the crew counted on site each day.' : 'Daily crew count off: each recorded step counts as one day of its crew.' });
    onSaved();
  };
  return (
    <section className="hl-set-sec" data-testid="muster-setting" aria-labelledby="muster-h">
      <h3 id="muster-h">Daily crew count</h3>
      <label className="hl-set-check hl-muster-setting"><input type="checkbox" checked={on} data-testid="muster-on" aria-describedby="muster-help" onChange={(e) => flip(e.target.checked)} /> Count each crew once a day; pay apps certify up to it.</label>
      <p className="hl-field-help" id="muster-help">The site engineer counts each contractor's crew on site once a day, on the Site tab.</p>
      <Notice msg={msg} />
    </section>
  );
}

function Contractors({ list, musters, allowance, buildings, units, onSaved, onTower }: { list: Contractor[]; musters: boolean; allowance: number; buildings: { id: string; name: string; floors: number }[]; units: { unitId: string; flat: string }[]; onSaved: () => void; onTower?: (company: string) => void }) {
  const blank: Contractor = { company: '', trades: [], area: { kind: 'all' }, emails: [] };
  const [edit, setEdit] = useState<{ c: Contractor; prev?: string } | null>(list.length ? null : { c: blank });
  const [emails, setEmails] = useState('');
  const [crew, setCrew] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [boqMsg, setBoqMsg] = useState<Msg>(null);
  const [waMsg, setWaMsg] = useState<Msg>(null);
  const [removing, setRemoving] = useState(false);
  const open = (c: Contractor, prev?: string) => {
    setEdit({ c, prev });
    setEmails(c.emails.join(', '));
    setCrew((c.crew ?? []).map((m) => `${m.name ? `${m.name}, ` : ''}+${m.phone}`).join('\n'));
    setMsg(null);
    setRemoving(false);
  };
  const save = async () => {
    if (!edit) return;
    const r = await call('saveContractor', { contractor: { ...edit.c, emails: emails.split(/[,\s]+/).filter(Boolean), crew: parseCrew(crew) }, previousCompany: edit.prev });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Saved ${edit.c.company}.` });
    setEdit(null);
    onSaved();
  };
  const remove = async () => {
    if (!edit?.prev) return;
    const r = await call('deleteContractor', { company: edit.prev });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Removed ${edit.prev}.` });
    setEdit(null);
    onSaved();
  };
  const areaText = (c: Contractor) => (c.area.kind === 'all' ? 'Whole property' : c.area.kind === 'floors' ? `${buildings.find((b) => b.id === (c.area as any).building)?.name ?? ''} floors ${(c.area as any).from} to ${(c.area as any).to}` : `${(c.area as any).units.length} units`);
  const reach = (c: Contractor) => [c.emails.length ? `${c.emails.length} ${c.emails.length === 1 ? 'email' : 'emails'}` : '', c.crew?.length ? `${c.crew.length} ${c.crew.length === 1 ? 'phone' : 'phones'}` : ''].filter(Boolean).join(', ');
  const whyNoSave = edit && (!edit.c.company.trim() ? 'Add the company name.' : !edit.c.trades.length ? 'Pick at least one trade.' : undefined);
  return (
    <div data-testid="contractors">
      {!edit && (
        <>
          <section className="hl-set-sec first" aria-labelledby="con-h">
            <div className="hl-set-sechead">
              <h3 id="con-h">Contractors</h3>
              <button type="button" className="hl-btn primary" data-variant="primary" data-testid="add-contractor" onClick={() => open(blank)}>Add contractor</button>
            </div>
            <p className="hl-field-help">A punch item goes to the contractor whose trade and area match.</p>
            {list.length > 0 && (
              <div className="hl-set-tablewrap">
                <table className="hl-flats hl-set-table">
                  <thead><tr><th scope="col">Company</th><th scope="col">Trades</th><th scope="col">Covers</th><th scope="col">Crew</th></tr></thead>
                  <tbody>
                    {list.map((c) => (
                      <tr key={c.company} onClick={() => open(c, c.company)}>
                        <td><button type="button" className="hl-set-rowbtn" onClick={(e) => { e.stopPropagation(); open(c, c.company); }}>{c.company}</button></td>
                        <td>{c.trades.map((t) => TRADE[t] ?? t).join(', ')}</td>
                        <td>{onTower ? <button type="button" className="hl-link" data-testid={`con-tower-${c.company}`} onClick={(e) => { e.stopPropagation(); onTower(c.company); }}>{areaText(c)}</button> : areaText(c)}</td>
                        <td>{reach(c)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Notice msg={msg} />
          </section>
          <Rates key={list.map((c) => c.company).join('|')} />
          <div className="hl-set-boq">
            <BoqSettings setMsg={setBoqMsg} />
            <Notice msg={boqMsg} />
          </div>
          <BillRecount />
          <AllowanceSetting pct={allowance} onSaved={onSaved} />
          <MusterSetting on={musters} onSaved={onSaved} />
          <WhatsAppConnect setMsg={setWaMsg} />
          <Notice msg={waMsg} />
        </>
      )}
      {edit && (
        <section className="hl-set-sec first hl-set-form" aria-labelledby="conf-h">
          <h3 id="conf-h">{edit.prev ? edit.prev : list.length ? 'Add a contractor' : 'Add your first contractor'}</h3>
          {!edit.prev && <p className="hl-field-help">A punch item goes to the contractor whose trade and area match.</p>}
          <div className="hl-field"><label htmlFor="cc">Company</label><input id="cc" data-testid="c-company" className="hl-input" autoComplete="organization" value={edit.c.company} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, company: e.target.value } })} /></div>
          <div className="hl-field">
            <span className="hl-field-label" id="ct-label">Trades</span>
            <div className="hl-trades" role="group" aria-labelledby="ct-label">
              {DISCIPLINES.map((d) => (
                <button key={d} type="button" data-testid={`c-trade-${d}`} aria-pressed={edit.c.trades.includes(d)} onClick={() => setEdit({ ...edit, c: { ...edit.c, trades: edit.c.trades.includes(d) ? edit.c.trades.filter((x) => x !== d) : [...edit.c.trades, d] } })}><Icon name="check" size={12} />{TRADE[d]}</button>
              ))}
            </div>
          </div>
          <div className="hl-field">
            <span className="hl-field-label" id="cv-label">Covers</span>
            <div className="hl-pick" role="group" aria-labelledby="cv-label">
              <button type="button" aria-pressed={edit.c.area.kind === 'all'} onClick={() => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'all' } } })}>Everything</button>
              <button type="button" aria-pressed={edit.c.area.kind === 'floors'} onClick={() => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'floors', building: buildings[0].id, from: 1, to: buildings[0].floors } } })}>Floors</button>
              <button type="button" aria-pressed={edit.c.area.kind === 'units'} onClick={() => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'units', units: [] } } })}>Some units</button>
            </div>
            {edit.c.area.kind === 'floors' && (() => {
              const a = edit.c.area;
              const bad = !(a.from >= 1 && a.to >= a.from);
              return (
                <>
                  <div className="hl-row hl-set-range">
                    {buildings.length > 1 && <select className="hl-select" aria-label="Building" value={a.building} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { ...a, building: e.target.value } } })}>{buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
                    <input type="number" min={1} className="hl-input" aria-label="From floor" aria-invalid={bad} aria-describedby={bad ? 'cv-err' : undefined} value={a.from} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { ...a, from: Number(e.target.value) } } })} />
                    <span>to</span>
                    <input type="number" min={1} className="hl-input" aria-label="To floor" aria-invalid={bad} aria-describedby={bad ? 'cv-err' : undefined} value={a.to} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { ...a, to: Number(e.target.value) } } })} />
                  </div>
                  {bad && <span className="hl-field-err" id="cv-err">The first floor comes before the last.</span>}
                </>
              );
            })()}
            {edit.c.area.kind === 'units' && (() => {
              const a = edit.c.area;
              return (
                <>
                  <select multiple className="hl-select hl-set-units" aria-label="Units covered" aria-describedby="cu-help" value={a.units} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, area: { kind: 'units', units: [...e.target.selectedOptions].map((o) => o.value) } } })}>
                    {units.map((u) => <option key={u.unitId} value={u.unitId}>{u.flat}</option>)}
                  </select>
                  <span className="hl-field-help" id="cu-help">{a.units.length} picked. Hold Ctrl or Cmd to pick more than one.</span>
                </>
              );
            })()}
          </div>
          <div className="hl-field"><label htmlFor="ce">Crew emails (they get the contractor portal)</label><input id="ce" className="hl-input" value={emails} placeholder="lead@company.com, crew@company.com" onChange={(e) => setEmails(e.target.value)} /></div>
          <div className="hl-field"><label htmlFor="cw">Crew phones for WhatsApp (one per line: name, phone with country code)</label><textarea id="cw" data-testid="c-crew" className="hl-input" rows={2} value={crew} placeholder="Sam, +1 555 555 0100" onChange={(e) => setCrew(e.target.value)} /></div>
          <div className="hl-set-actions">
            <button type="button" className="hl-btn primary" data-variant="primary" data-testid="c-save" disabled={!!whyNoSave} aria-describedby={whyNoSave ? 'c-why' : undefined} onClick={save}>Save contractor</button>
            {list.length > 0 && <button type="button" className="hl-btn" onClick={() => setEdit(null)}>Cancel</button>}
            {whyNoSave && <span className="hl-why" id="c-why">{whyNoSave}</span>}
          </div>
          <Notice msg={msg} />
          {edit.prev && (
            <div className="hl-set-danger inline">
              {!removing ? (
                <button type="button" className="hl-btn subtle danger-text" onClick={() => setRemoving(true)}>Remove this contractor</button>
              ) : (
                <div className="hl-set-confirm" role="group" aria-label={`Remove ${edit.prev}`}>
                  <p>Remove {edit.prev}? Punch items already sent to them stay as they are.</p>
                  <div className="hl-row">
                    <button type="button" className="hl-btn danger" autoFocus onClick={remove}>Remove</button>
                    <button type="button" className="hl-btn" onClick={() => setRemoving(false)}>Keep</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** Unit types and their plan images: the drawing becomes the walk screen for every unit of that type. */
function Layouts({ layouts, plans, onSaved }: { layouts?: Layout[]; plans: Record<string, string>; onSaved: () => void }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<(NonNullable<Msg> & { id: string }) | null>(null);
  if (!layouts) return <section className="hl-set-sec first" data-testid="layouts"><h3>Layouts</h3><p className="hl-field-help">Skyline's Type A units walk on a drawn plan. Set up your own property to add your plans.</p></section>;
  const add = async (l: Layout, f?: File) => {
    if (!f) return;
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return setMsg({ id: l.id, kind: 'warning', text: 'That is a PDF. Open it, export page 1 as a PNG or JPEG, then add that image.' });
    setBusy(l.id);
    const r = await call('savePlanImage', { typeId: l.id, dataUrl: await preparePlan(f) }).finally(() => setBusy(''));
    if (!r.ok) return setMsg({ id: l.id, kind: 'error', text: r.error.message });
    setMsg({ id: l.id, kind: 'success', text: `The plan is added: ${l.label} units now walk on it, so tap the plan, then pick the room.` });
    onSaved();
  };
  return (
    <section data-testid="layouts" className="hl-set-sec first" aria-labelledby="lay-h">
      <h3 id="lay-h">Layouts</h3>
      <p className="hl-field-help">Add the plan image for a unit type and every unit of that type walks on it. PNG or JPEG. Have a PDF? Open it and export page 1 as an image, then add that.</p>
      <ul className="hl-layouts-list">
        {layouts.map((l) => (
          <li key={l.id} data-testid={`layout-${l.id}`}>
            <div className="hl-layout-text">
              <b>{l.label}</b>
              <p>{l.rooms.join(', ')}</p>
              <div className="hl-row">
                <label className="hl-btn hl-filebtn">
                  {busy === l.id ? 'Adding…' : plans[l.id] ? 'Replace the plan image' : 'Add the plan image'}
                  <input type="file" className="hl-sr" data-sr accept="image/png,image/jpeg,application/pdf" data-testid={`plan-file-${l.id}`} onChange={(e) => add(l, e.target.files?.[0])} />
                </label>
                {plans[l.id] && <button type="button" className="hl-btn subtle" onClick={async () => { const r = await call('removePlanImage', { typeId: l.id }); if (!r.ok) return setMsg({ id: l.id, kind: 'error', text: r.error.message }); setMsg(null); onSaved(); }}>Remove the image</button>}
              </div>
              {msg?.id === l.id && <Notice msg={msg} />}
            </div>
            {plans[l.id] && <PlanPreview typeId={l.id} at={plans[l.id]} label={l.label} />}
          </li>
        ))}
      </ul>
      <PropertyBookCard manage />
    </section>
  );
}

function PlanPreview({ typeId, at, label }: { typeId: string; at: string; label: string }) {
  const src = usePlanImage(typeId, { at });
  return src ? <span className="hl-planimg"><img src={src} alt={`Plan image for ${label}`} /></span> : null;
}

function Owners({ units, owners, onSaved }: { units: { unitId: string; flat: string }[]; owners: number; onSaved: () => void }) {
  const [unitId, setUnitId] = useState('');
  const [email, setEmail] = useState('');
  const [date, setDate] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const emailBad = email.trim() !== '' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const save = async () => {
    const r = await call('saveOwners', { owners: [{ unitId, email, handoverDate: date || undefined }] });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: 'Saved. The owner can report problems from the portal.' });
    setEmail('');
    onSaved();
  };
  return (
    <section data-testid="owners" className="hl-set-sec first" aria-labelledby="own-h">
      <h3 id="own-h">Owners</h3>
      <p className="hl-field-help">{owners} {owners === 1 ? 'unit has' : 'units have'} an owner. An owner reports problems from the portal.</p>
      <div className="hl-set-grid owners">
        <div className="hl-field">
          <label htmlFor="ow-unit">Unit</label>
          <select id="ow-unit" className="hl-select" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Pick a unit</option>
            {units.map((u) => <option key={u.unitId} value={u.unitId}>{u.flat}</option>)}
          </select>
        </div>
        <div className="hl-field">
          <label htmlFor="ow-email">Owner email</label>
          <input id="ow-email" className="hl-input" type="email" autoComplete="off" spellCheck={false} placeholder="owner@email.com" value={email} aria-invalid={emailBad} aria-describedby={emailBad ? 'ow-err' : undefined} onChange={(e) => setEmail(e.target.value)} />
          {emailBad && <span className="hl-field-err" id="ow-err">That does not look like an email.</span>}
        </div>
        <div className="hl-field">
          <label htmlFor="ow-date">Handover date (optional)</label>
          <input id="ow-date" className="hl-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="hl-set-actions">
        <button type="button" className="hl-btn primary" data-variant="primary" disabled={!unitId || emailBad} aria-describedby={!unitId ? 'ow-why' : undefined} onClick={save}>Save owner</button>
        {!unitId && <span className="hl-why" id="ow-why">Pick a unit first.</span>}
      </div>
      <Notice msg={msg} />
    </section>
  );
}

function Rules({ current, serviceTarget, warranty, onSaved }: { current?: string; serviceTarget: number; warranty?: { workmanship: number; systems: number; structural: number }; onSaved: () => void }) {
  const [pack, setPack] = useState(pickable(current));
  const [days, setDays] = useState(serviceTarget);
  const [w, setW] = useState(warranty ?? { workmanship: 1, systems: 2, structural: 10 });
  const [msg, setMsg] = useState<Msg>(null);
  const r = rulesFor(pack);
  const daysBad = !(Number.isInteger(days) && days >= 1 && days <= 365);
  const save = async () => {
    const res = await call('saveSetup', { rulesPack: pack, serviceTargetDays: days, warranty: w });
    if (!res.ok) return setMsg({ kind: 'error', text: res.error.message });
    setMsg({ kind: 'success', text: `Rules: ${r.label}. Open items show their new dates.` });
    onSaved();
  };
  return (
    <section data-testid="rules" className="hl-set-sec first" aria-labelledby="rules-h">
      <h3 id="rules-h">Rules</h3>
      <p className="hl-field-help">Due dates come from these rules, never from a guess.</p>
      <div className="hl-set-grid two">
        <div className="hl-field"><label htmlFor="rp2">Where the property is</label>
          <select id="rp2" className="hl-select" value={pack} onChange={(e) => setPack(e.target.value)}>{PICK_RULES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        </div>
        <div className="hl-field">
          <label htmlFor="st2">Your service target (days)</label>
          <input id="st2" type="number" min={1} max={365} className="hl-input" value={days} aria-invalid={daysBad} aria-describedby={daysBad ? 'st2-err' : undefined} onChange={(e) => setDays(Number(e.target.value))} />
          {daysBad && <span className="hl-field-err" id="st2-err">Enter 1 to 365 days.</span>}
        </div>
      </div>
      <div className="hl-set-tablewrap">
        <table className="hl-flats hl-set-table plain">
          <thead><tr><th scope="col">When</th><th scope="col">Deadline</th><th scope="col">Source</th></tr></thead>
          <tbody>
            <tr><td>Before handover</td><td>Due by the unit's handover date</td><td>Your schedule</td></tr>
            <tr><td>Owner reports a problem</td><td>{days} days</td><td>Your service target</td></tr>
            {r.clocks.map((c) => <tr key={c.label}><td>{/* Each clock says what starts it: the formal notice, the builder's offer, or the owner's acceptance. */}{c.afterAcceptance ? 'Owner accepts offer' : c.afterOffer ? 'Builder makes an offer' : 'Formal notice'}: {c.label.replace(/,? after .*| \(.*\)/, '').toLowerCase()}</td><td>{c.atDay ?? c.days} days</td><td>{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</td></tr>)}
          </tbody>
        </table>
      </div>
      <div className="hl-set-grid three">
        {(['workmanship', 'systems', 'structural'] as const).map((k) => (
          <div className="hl-field" key={k}><label htmlFor={`w-${k}`}>Your warranty: {k} (years)</label><input id={`w-${k}`} type="number" min={0} max={30} className="hl-input" value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} /></div>
        ))}
      </div>
      <p className="hl-field-help">Information only, not legal advice. For another place, ask SmartSnagFix in Rovo.</p>
      <div className="hl-set-actions">
        <button type="button" className="hl-btn primary" data-variant="primary" disabled={daysBad} onClick={save}>Save rules</button>
      </div>
      <Notice msg={msg} />
    </section>
  );
}

/**
 * Site rules (HOA, subcontract, owner pages in Confluence) under the Rules, and the legal register page. Shown when the
 * server answers getLegal (staff only); the server refuses a pin by the drafter and anyone who may not pin.
 */
function LegalSettings() {
  const [pins, setPins] = useState<PinView[] | null>(null);
  const [demoPin, setDemoPin] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [reg, setReg] = useState<{ url: string } | 'working' | null>(null);
  const load = async () => {
    const r = await call<{ pins: PinView[] }>('getLegal');
    setPins(r.ok ? r.data.pins : null);
  };
  useEffect(() => void load(), []);
  if (!pins) return null;
  const pin = async (pageId: string, demoOverride = false) => {
    const r = await call('pinSiteRules', { pageId, ...(demoOverride ? { demoOverride: true } : {}) });
    if (!r.ok) {
      setDemoPin((r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride ? pageId : null);
      throw new Error(r.error.message);
    }
    setDemoPin(null);
    await load();
  };
  const draft = async (kind: string) => {
    const r = await call('draftSiteRules', { kind });
    if (!r.ok) throw new Error(r.error.message);
    await load();
  };
  const write = async () => {
    setReg('working');
    setMsg(null);
    const r = await call<{ url: string }>('writeLegalRegister');
    setReg(r.ok ? r.data : null);
    if (!r.ok) setMsg({ kind: 'error', text: r.error.message });
  };
  return (
    <>
      <SiteRules pins={pins} onDraft={draft} onPin={(id) => pin(id)} />
      <div className="hl-set-actions">
        {demoPin && <button type="button" className="hl-btn" data-testid="site-rules-pin-demo" onClick={() => void pin(demoPin, true).catch((e: Error) => setMsg({ kind: 'error', text: e.message }))}>Pin as a second person (you hold both roles)</button>}
        <button type="button" className="hl-btn" data-testid="legal-register" disabled={reg === 'working'} onClick={() => void write()}><Icon name="doc" size={14} />{reg === 'working' ? 'Writing' : 'Write the legal register'}</button>
        {reg && reg !== 'working' && <a className="hl-link" href={reg.url} target="_blank" rel="noreferrer" data-testid="legal-register-link">Open the legal register</a>}
      </div>
      <Notice msg={msg} />
    </>
  );
}

function Procedures({ list, onSaved }: { list: { title: string; url: string }[]; onSaved: () => void }) {
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <section data-testid="procedures" className="hl-set-sec first" aria-labelledby="proc-h">
      <h3 id="proc-h">Procedures</h3>
      <p className="hl-field-help">Full procedure repairs follow these pages. Edit them in Confluence.</p>
      {list.length > 0 ? (
        <ul className="hl-set-doclist">{list.map((p) => <li key={p.title}><Icon name="doc" size={16} />{p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a> : <span>{p.title}</span>}</li>)}</ul>
      ) : (
        <p className="hl-set-none">No procedure pages yet. The starter set gives you two to edit.</p>
      )}
      <div className="hl-set-actions">
        <button type="button" className={`hl-btn${list.length ? '' : ' primary'}`} data-variant={(list.length) ? undefined : 'primary'} onClick={async () => { const r = await call<{ created: number }>('createStarterProcedures'); setMsg(r.ok ? { kind: 'success', text: `${r.data.created} starter pages added.` } : { kind: 'error', text: r.error.message }); onSaved(); }}>Add the starter procedures</button>
      </div>
      <Notice msg={msg} />
    </section>
  );
}

/** The demo this property put away: one confirm, then the property is forgotten and the demo loads on the same issues. */
export function DemoBack({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const go = async () => {
    setBusy(true);
    const e = await bringDemoBack(name, (text) => setMsg({ kind: 'info', text: `${text}.` }));
    setBusy(false);
    if (e) return setMsg({ kind: 'error', text: `${e} Open SmartSnagFix again and press Set up Skyline: it carries on where it stopped.` });
    location.reload();
  };
  return (
    <section className="hl-startover" aria-labelledby="demo-back-h" data-testid="demo-back">
      <h3 id="demo-back-h">Bring Skyline back</h3>
      <p className="hl-field-help">Skyline's punch items are put away while {name} is set up. Bringing it back forgets {name}; Jira issues stay.</p>
      {!open ? (
        <button type="button" className="hl-btn" data-testid="demo-back-open" onClick={() => setOpen(true)}>Bring Skyline back…</button>
      ) : (
        <div className="hl-row">
          <button type="button" className="hl-btn primary" data-variant="primary" data-testid="demo-back-go" disabled={busy} onClick={go}>{busy ? 'Loading Skyline…' : `Forget ${name}, bring Skyline back`}</button>
          <button type="button" className="hl-btn" disabled={busy} onClick={() => setOpen(false)}>Keep {name}</button>
        </div>
      )}
      <Notice msg={msg} />
    </section>
  );
}

/** Deleting the property: kept apart at the foot of every tab, and only after the name is typed. */
function StartOver({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <section className="hl-startover hl-set-danger" aria-labelledby="del-h">
      <h3 id="del-h">Delete this property</h3>
      <p className="hl-field-help">SmartSnagFix forgets {name}, its units, contractors and punch items. Jira issues and Confluence pages stay.</p>
      {!open ? (
        <button type="button" className="hl-btn" onClick={() => setOpen(true)}>Delete this property…</button>
      ) : (
        <div className="hl-set-confirm">
          <div className="hl-field">
            <label htmlFor="del-name">Type {name} to confirm</label>
            <input id="del-name" className="hl-input" autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); setTyped(''); } }} />
          </div>
          <div className="hl-row">
            <button type="button" className="hl-btn danger" disabled={typed.trim() !== name} onClick={async () => { const r = await call('clearProperty', { confirmName: typed }); if (!r.ok) return setMsg({ kind: 'error', text: r.error.message }); location.reload(); }}>Delete</button>
            <button type="button" className="hl-btn" onClick={() => { setOpen(false); setTyped(''); }}>Keep it</button>
          </div>
          <Notice msg={msg} />
        </div>
      )}
    </section>
  );
}
