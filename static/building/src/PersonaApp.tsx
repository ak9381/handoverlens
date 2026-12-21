// Persona shell: Developer / Contractor / Tenant are views on top of the four roles.
// In demo mode one person can switch between them; outside demo mode the persona follows the role.
import { useCallback, useEffect, useState } from 'react';
import type { Persona, Result, Role } from '@app/core/types';
import { call } from './api';
import Building, { BUILDING_EVENT, PROPERTY_EVENT, TAB_EVENT } from './Building';
import { SheetLoading } from './Sheet';
import ContractorQueue from './ContractorQueue';
import TenantHome from './TenantHome';
import { ErrorMsg } from './ui';
import { DemoPill, ROLE_LABEL, actAs, useDemoRole, useRoleNote } from './DemoPill';

export type Who = { role: string | null; demoMode: boolean; ownProperty?: boolean; persona?: Persona; company?: string; unitId?: string };

const PERSONA_LABEL: Record<Persona, string> = { developer: 'Builder', contractor: 'Contractor', tenant: 'Owner' };
/** Roles the developer's people play. The contractor role lives in the Contractor view. The VP only reads. */
const DEV_ROLES: Role[] = ['qa', 'approver', 'vp'];
const flatLabel = (unitId?: string, flat = unitId?.split('-').pop() ?? '') => (/^\d/.test(flat) ? `Unit ${flat}` : flat || 'a unit');

export default function PersonaApp() {
  const [who, setWho] = useState<Who | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  // Contractor companies and units come from the property (or the demo), never a fixed list.
  const [companies, setCompanies] = useState<string[]>([]);
  const [flats, setFlats] = useState<{ unitId: string; flat: string }[]>([]);
  type Plan = { workorders: { contractorName: string }[]; units: { unitId: string; flat: string; typeId: string }[] };
  const takePlan = useCallback((r: Result<Plan>) => {
    if (!r.ok) return;
    setCompanies([...new Set(r.data.workorders.map((w) => w.contractorName))]);
    setFlats(r.data.units.filter((u) => u.typeId !== 'common').slice(0, 200).map((u) => ({ unitId: u.unitId, flat: u.flat })));
  }, []);
  useEffect(() => {
    if (epoch) call<Plan>('getPlanView', {}).then(takePlan);
  }, [epoch, takePlan]);

  const takeWho = useCallback((r: Result<Who>) => (r.ok ? setWho(r.data) : setErr(r.error.message)), []);
  const load = useCallback(async () => takeWho(await call<Who>('whoami')), [takeWho]);
  // The first paint reads the tower page in one call (KVS reads are billed by size): the building under it takes its
  // parts from the same answer. Try again sends the same call.
  const open = useCallback(() => {
    setErr(null);
    void call<{ whoami: Result<Who>; plan: Result<Plan> }>('getHome').then((h) => {
      if (!h.ok) return setErr(h.error.message);
      takeWho(h.data.whoami);
      takePlan(h.data.plan);
    });
  }, [takeWho, takePlan]);
  useEffect(() => {
    open();
    // A builder's own property was just set up: reload who we are, so the demo pill goes.
    window.addEventListener(PROPERTY_EVENT, load);
    return () => window.removeEventListener(PROPERTY_EVENT, load);
  }, [load, open]);
  // The builder's view starts on the first choice (demo or my property) or the setup: no demo pill until a building is up.
  const [buildingShown, setBuildingShown] = useState(false);
  useEffect(() => {
    const h = (e: Event) => setBuildingShown((e as CustomEvent<boolean>).detail);
    window.addEventListener(BUILDING_EVENT, h);
    return () => window.removeEventListener(BUILDING_EVENT, h);
  }, []);
  // The building or a punch item switched the demo role (opening an approval, tapping a room as QA).
  useDemoRole((r) => setWho((w) => (w ? { ...w, role: r } : w)));
  const roleNote = useRoleNote();

  const switchTo = async (persona: Persona, extra: { company?: string; unitId?: string } = {}) => {
    setBusy(true);
    const r = await call('setPersonaView', { persona, ...extra });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    await load();
    setEpoch((e) => e + 1);
  };

  if (err) return <div className="hl-page hl-loaderr" data-testid="open-error"><ErrorMsg message={err} /><button type="button" className="hl-btn" onClick={open}>Try again</button></div>;
  // The building in outline and one sentence while the opening call runs (DESIGN_SPEC 3).
  if (!who) return <div className="hl-shell"><SheetLoading /></div>;
  const persona: Persona = who.persona ?? 'developer';
  return (
    <div className={`hl-shell persona-${persona}`} data-persona={persona}>
      <header className="hl-personabar">
        <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
        {who.demoMode && !who.ownProperty && (persona !== 'developer' || buildingShown) && (
          <DemoPill
            corner="inline"
            note={persona === 'developer' ? roleNote : null}
            label={persona === 'developer' ? `Acting as ${who.role && who.role !== 'contractor' ? ROLE_LABEL[who.role as Role] : 'Site engineer'}` : persona === 'contractor' ? `Acting as ${who.company ?? 'contractor'}` : `Acting as owner of ${flatLabel(who.unitId)}`}
            roles={persona === 'developer' ? DEV_ROLES : undefined}
            role={who.role as Role | null}
            onRole={async (r) => {
              if (!(await actAs(r))) return;
              setWho((w) => (w ? { ...w, role: r } : w));
              window.dispatchEvent(new CustomEvent<Role>(TAB_EVENT, { detail: r }));
            }}
          >
            <div className="hl-demo-group" role="group" aria-label="View as">
              <span>View</span>
              {(['developer', 'contractor', 'tenant'] as Persona[]).map((p) => (
                <button key={p} type="button" data-testid={`persona-${p}`} aria-pressed={persona === p} disabled={busy} onClick={() => persona !== p && switchTo(p)}>
                  {PERSONA_LABEL[p]}
                </button>
              ))}
            </div>
            {persona === 'contractor' && (
              <label className="hl-demo-group">
                <span>Company</span>
                <select className="hl-select" data-testid="company-picker" value={who.company ?? ''} onChange={(e) => switchTo('contractor', { company: e.target.value })}>
                  {!who.company && <option value="">Pick a contractor</option>}
                  {companies.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            )}
            {persona === 'tenant' && (
              <label className="hl-demo-group">
                <span>Owner of</span>
                <select className="hl-select" data-testid="flat-picker" value={who.unitId ?? ''} onChange={(e) => switchTo('tenant', { unitId: e.target.value })}>
                  {(flats.length ? flats : who.unitId ? [{ unitId: who.unitId, flat: who.unitId.split('-').pop() ?? who.unitId }] : []).map((u) => <option key={u.unitId} value={u.unitId}>{flatLabel(u.unitId, u.flat)}</option>)}
                </select>
              </label>
            )}
          </DemoPill>
        )}
      </header>
      <div className="hl-shell-body" key={`${persona}-${who.company ?? ''}-${who.unitId ?? ''}-${epoch}`}>
        {persona === 'developer' && <Building />}
        {persona === 'contractor' && <ContractorQueue company={who.company} />}
        {persona === 'tenant' && <TenantHome />}
      </div>
    </div>
  );
}
