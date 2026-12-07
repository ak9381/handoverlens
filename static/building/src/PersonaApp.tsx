// Persona shell: Developer / Contractor / Tenant are views on top of the four roles.
// In demo mode one person can switch between them; outside demo mode the persona follows the role.
import { useCallback, useEffect, useState } from 'react';
import type { Persona } from '@app/core/types';
import { call } from './api';
import Building from './Building';
import ContractorQueue from './ContractorQueue';
import TenantHome from './TenantHome';
import { ErrorMsg, Spinner } from './ui';

export type Who = { role: string | null; demoMode: boolean; persona?: Persona; company?: string; unitId?: string };

const PERSONA_LABEL: Record<Persona, string> = { developer: 'Builder', contractor: 'Contractor', tenant: 'Owner' };

export default function PersonaApp() {
  const [who, setWho] = useState<Who | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  // Contractor companies and units come from the property (or the demo), never a fixed list.
  const [companies, setCompanies] = useState<string[]>([]);
  const [flats, setFlats] = useState<{ unitId: string; flat: string }[]>([]);
  useEffect(() => {
    call<{ workorders: { contractorName: string }[]; units: { unitId: string; flat: string; typeId: string }[] }>('getPlanView', {}).then((r) => {
      if (!r.ok) return;
      setCompanies([...new Set(r.data.workorders.map((w) => w.contractorName))]);
      setFlats(r.data.units.filter((u) => u.typeId !== 'common').slice(0, 200).map((u) => ({ unitId: u.unitId, flat: u.flat })));
    });
  }, [epoch]);

  const load = useCallback(async () => {
    const r = await call<Who>('whoami');
    if (r.ok) setWho(r.data);
    else setErr(r.error.message);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const switchTo = async (persona: Persona, extra: { company?: string; unitId?: string } = {}) => {
    setBusy(true);
    const r = await call('setPersonaView', { persona, ...extra });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    await load();
    setEpoch((e) => e + 1);
  };

  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!who) return <Spinner />;
  const persona: Persona = who.persona ?? 'developer';
  return (
    <div className={`hl-shell persona-${persona}`} data-persona={persona}>
      <header className="hl-personabar">
        <div className="hl-brand"><span className="hl-brand-dot" />Holdpoint</div>
        {who.demoMode && (
          <div className="hl-persona-switch" role="group" aria-label="Demo persona">
            {(['developer', 'contractor', 'tenant'] as Persona[]).map((p) => (
              <button key={p} data-testid={`persona-${p}`} aria-pressed={persona === p} disabled={busy} onClick={() => persona !== p && switchTo(p)}>
                {PERSONA_LABEL[p]}
              </button>
            ))}
          </div>
        )}
        <div className="hl-persona-ctx">
          {persona === 'contractor' && who.demoMode && (
            <label>
              <span>Company</span>
              <select className="hl-select" data-testid="company-picker" value={who.company ?? ''} onChange={(e) => switchTo('contractor', { company: e.target.value })}>
                {!who.company && <option value="">Pick a contractor</option>}
                {companies.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          )}
          {persona === 'tenant' && who.demoMode && (
            <label>
              <span>Owner of</span>
              <select className="hl-select" data-testid="flat-picker" value={who.unitId ?? ''} onChange={(e) => switchTo('tenant', { unitId: e.target.value })}>
                {(flats.length ? flats : who.unitId ? [{ unitId: who.unitId, flat: who.unitId.split('-').pop() ?? who.unitId }] : []).map((u) => <option key={u.unitId} value={u.unitId}>{/^\d/.test(u.flat) ? `Unit ${u.flat}` : u.flat}</option>)}
              </select>
            </label>
          )}
          {who.demoMode && <span className="hl-demo-tag">Demo mode</span>}
        </div>
      </header>
      <div className="hl-shell-body" key={`${persona}-${who.company ?? ''}-${who.unitId ?? ''}-${epoch}`}>
        {persona === 'developer' && <Building />}
        {persona === 'contractor' && <ContractorQueue company={who.company} />}
        {persona === 'tenant' && <TenantHome />}
      </div>
    </div>
  );
}
