// The builder's dashboard, one job per tab. Site (QA): count the crew, then what waits on your team, then what is late.
// Bills (approver, billing engineer): the bill check and running bills. Overview: counts, records, handover records.
import { useCallback, useEffect, useState } from 'react';
import type { Dashboard as Data } from '@app/service/service';
import type { Role } from '@app/core/types';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { ErrorMsg, HoldTag, Spinner } from './ui';
import RaiseCard from './RaiseCard';
import BillCheck from './BillCheck';
import ContractorsCard from './Scorecards';
import CrewToday from './CrewToday';
import { Icon, type IconName } from './icons';
import { IconCount } from './viz';

export type DashTab = 'site' | 'bills' | 'overview';
const TABS: { id: DashTab; label: string }[] = [{ id: 'site', label: 'Site' }, { id: 'bills', label: 'Bills' }, { id: 'overview', label: 'Overview' }];
const TAB_KEY = 'hl-dash-tab';
/** The tab a role opens on: the approver certifies bills; QA and witnesses work the site. */
export const tabFor = (role?: Role | null): DashTab => (role === 'approver' ? 'bills' : 'site');
/** Fired by the demo pill when the role is switched there: the dashboard opens that role's tab. */
export const TAB_EVENT = 'hl-demo-tab';
const isTab = (x: unknown): x is DashTab => x === 'site' || x === 'bills' || x === 'overview';
function firstTab(role?: Role | null): DashTab {
  const q = new URLSearchParams(location.search).get('tab');
  if (isTab(q)) return q;
  try {
    const saved = sessionStorage.getItem(TAB_KEY);
    if (isTab(saved)) return saved;
  } catch {
    /* storage blocked: use the role's tab */
  }
  return tabFor(role);
}

const ROLE_LABEL: Record<string, string> = { qa: 'QA', approver: 'Approver', witness: 'Witness', contractor: 'Contractor' };

/** Open, fixing and verified as one bar per row on a shared scale, the total at the end, late items as a red count. */
function Bars({ rows, testid }: { rows: Data['byDiscipline']; testid: string }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <div className="hl-bars" data-testid={testid}>
      {rows.map((r) => (
        <div className="hl-bar-row" key={r.key}>
          <span className="name" title={r.key}>{r.key}</span>
          <span className="bar" role="img" aria-label={`${r.key}: ${r.open} open, ${r.fixing} fixing, ${r.verified} verified${r.overdue ? `, ${r.overdue} late` : ''}`}>
            {r.open > 0 && <i className="open" title={`${r.open} open`} style={{ width: `${(r.open / max) * 100}%` }} />}
            {r.fixing > 0 && <i className="fixing" title={`${r.fixing} fixing`} style={{ width: `${(r.fixing / max) * 100}%` }} />}
            {r.verified > 0 && <i className="verified" title={`${r.verified} verified`} style={{ width: `${(r.verified / max) * 100}%` }} />}
          </span>
          <span className="nums" title={`${r.open} open / ${r.fixing} fixing / ${r.verified} verified`}>{r.open + r.fixing + r.verified}</span>
          <span className={`late ${r.overdue ? 'on' : ''}`}>{r.overdue ? <><Icon name="clock" size={12} /> {r.overdue}<span className="hl-sr"> late</span></> : ''}</span>
        </div>
      ))}
    </div>
  );
}

const Legend = () => (
  <span className="hl-legend-dots" aria-hidden="true"><span><i className="hl-dot open" />open</span><span><i className="hl-dot fixing" />being fixed</span><span><i className="hl-dot verified" />proven</span></span>
);

function Kpi({ icon, n, label, tone, testid }: { icon: IconName; n: number; label: string; tone: string; testid: string }) {
  return (
    <div className={`hl-kpi ${tone}`}>
      <Icon name={icon} size={18} className="hl-kpi-ic" />
      <b data-testid={testid}>{n}</b>
      <span>{label}</span>
    </div>
  );
}

export default function Dashboard({ onOpenSnag, onOpenFlat, refreshKey, role }: { onOpenSnag: (issueKey: string, unitId: string, role?: Role) => void; onOpenFlat: (unitId: string) => void; refreshKey: number; role?: Role | null }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, { url: string; title: string } | string>>({});
  const [tab, setTab] = useState<DashTab>(() => firstTab(role));
  // The tab you are on is kept for a reload in this browser tab.
  useEffect(() => {
    try {
      sessionStorage.setItem(TAB_KEY, tab);
    } catch {
      /* storage blocked: the tab still switches */
    }
  }, [tab]);
  // Demo: switching the role in the pill opens that role's tab.
  useEffect(() => {
    const h = (e: Event) => setTab(tabFor((e as CustomEvent<Role>).detail));
    window.addEventListener(TAB_EVENT, h);
    return () => window.removeEventListener(TAB_EVENT, h);
  }, []);
  const load = useCallback(async () => {
    const r = await call<Data>('getDashboard');
    if (r.ok) setD(r.data);
    else setErr(r.error.message);
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  if (err) return <div className="hl-dash"><ErrorMsg message={err} /></div>;
  if (!d) return <div className="hl-dash"><Spinner /></div>;
  const makeReport = async (unitId: string) => {
    setReports((m) => ({ ...m, [unitId]: 'working' }));
    const r = await call<{ url: string; title: string }>('createFlatReport', { unitId });
    setReports((m) => ({ ...m, [unitId]: r.ok ? r.data : `error:${r.error.message}` }));
    if (r.ok) load();
  };
  // Derived from the team's queue: one entry per step whose claim waits on an engineer.
  const claimsToCheck = d.approvals.filter((a) => a.what.startsWith('Check the claim')).length;
  return (
    <div className="hl-dash" data-testid="dashboard" data-tab={tab}>
      <div className="hl-dash-inner">
        <header className="hl-dash-head">
          <h1 className="hl-dash-title">{d.projectName}</h1>
          <div className="hl-dash-sub">{d.flatsTotal} units · rules: {d.rules.label}</div>
        </header>
        <div className="hl-dash-tabs" role="tablist" aria-label="Dashboard">
          {TABS.map((t) => (
            <button key={t.id} role="tab" id={`dash-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="dash-panel" data-testid={`dash-tab-${t.id}`} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'site' && d.approvals.length + d.overdue.length > 0 && <span className="hl-dash-count">{d.approvals.length + d.overdue.length}</span>}
              {t.id === 'bills' && claimsToCheck > 0 && <span className="hl-dash-count claim">{claimsToCheck}</span>}
            </button>
          ))}
        </div>

        <div id="dash-panel" role="tabpanel" aria-labelledby={`dash-tab-${tab}`}>
        {tab === 'site' && (<>
          <CrewToday refreshKey={refreshKey} onSaved={() => undefined} />
          <div className="hl-dash-grid stack">
          <section className="hl-dcard" data-testid="approvals">
            <h2>Waiting on your team <span>{d.approvals.length}</span></h2>
            {d.approvals.length === 0 && <div className="hl-cq-empty">Nothing waiting on QA, approvers or witnesses.</div>}
            <ul className="hl-dlist">
              {d.approvals.slice(0, 12).map((a, i) => (
                <li key={`${a.issueKey}-${i}`}>
                  <button onClick={() => onOpenSnag(a.issueKey, a.unitId, a.role)} data-testid={`approval-${a.issueKey}`}>
                    <span className={`hl-rolechip ${a.role}`}>{ROLE_LABEL[a.role]}</span>
                    <span className="what">{a.what.replace(/\bstage\b/g, 'step')}</span>
                    <span className="where"><HoldTag issueKey={a.issueKey} proven={a.proven} /> Unit {a.unitId.split('-')[2]}, {a.room}</span>
                    <span className="when">since {fmtDate(a.since)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="hl-dcard" data-testid="overdue">
            <h2>Overdue <span className={d.overdue.length ? 'late' : ''}>{d.overdue.length}</span></h2>
            {d.overdue.length === 0 && <div className="hl-cq-empty">Nothing overdue.</div>}
            <ul className="hl-dlist">
              {d.overdue.map((o) => (
                <li key={o.issueKey}>
                  <button onClick={() => onOpenSnag(o.issueKey, o.unitId)}>
                    <span className="hl-due late">{o.daysLate}d late</span>
                    <span className="what">Unit {o.unitId.split('-')[2]}, {o.room} · {o.discipline}</span>
                    <span className="where">{o.issueKey} · {o.contractor}</span>
                    <span className="when">waiting on {o.waitingOn}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          </div>
          <RaiseCard units={d.flats.map((f) => f.unitId)} onRaised={(key, unitId) => { load(); onOpenSnag(key, unitId, 'qa'); }} />
        </>)}

        {tab === 'bills' && <BillCheck refreshKey={refreshKey} />}

        {tab === 'overview' && (<>
        <div className="hl-kpis" data-testid="kpis">
          <Kpi icon="pin" n={d.stats.open} label="Open" tone="open" testid="kpi-open" />
          <Kpi icon="wrench" n={d.stats.fixing} label="Being fixed" tone="fixing" testid="kpi-fixing" />
          <Kpi icon="check" n={d.stats.verified} label="Proven" tone="verified" testid="kpi-verified" />
          <Kpi icon="clock" n={d.stats.overdue} label="Overdue" tone={d.stats.overdue ? 'late' : ''} testid="kpi-overdue" />
          <Kpi icon="chat" n={d.stats.tenantReports} label="Owner reports" tone="info" testid="kpi-tenant" />
          <Kpi icon="scale" n={claimsToCheck} label="Claims to check" tone={claimsToCheck ? 'claim' : ''} testid="kpi-claims" />
        </div>
        <div className="hl-dash-grid">
          <section className="hl-dcard">
            <h2>By trade <Legend /></h2>
            <Bars rows={d.byDiscipline.map((r) => ({ ...r, key: ({ plumbing: 'Plumbing', electrical: 'Electrical', architectural: 'Finishes', structural: 'Structure', mechanical: 'HVAC' } as Record<string, string>)[r.key] ?? r.key }))} testid="by-trade" />
          </section>
          <section className="hl-dcard">
            <h2>By contractor <Legend /></h2>
            <Bars rows={d.byContractor} testid="by-contractor" />
          </section>
        </div>

        <ContractorsCard refreshKey={refreshKey} onOpenSnag={(k, u) => onOpenSnag(k, u)} />

        <section className="hl-dcard wide" data-testid="flats">
          <h2>Units <span>{d.flats.length}</span></h2>
          <ul className="hl-flatlist">
            {d.flats.map((f) => {
              const rep = reports[f.unitId];
              const link = typeof rep === 'object' ? rep : f.report;
              return (
                <li key={f.unitId} data-testid={`flat-row-${f.unitId}`}>
                  <b className="u">{f.unitId}</b>
                  <span className="c">
                    {f.open > 0 && <IconCount icon="pin" n={f.open} what="open" tone="hold" />}
                    {f.fixing > 0 && <IconCount icon="wrench" n={f.fixing} what="fixing" tone="wait" />}
                    {f.verified > 0 && <IconCount icon="check" n={f.verified} what="verified" tone="ok" />}
                  </span>
                  <span className="s">{f.ack ? <span className="hl-tag verified" title="Owner sign-off">Signed {fmtDate(f.ack.at)}</span> : <span className="hl-tag none" title="Owner sign-off">Not signed</span>}</span>
                  <span className="r">
                    {link && <a href={link.url} target="_blank" rel="noreferrer" data-testid={`report-link-${f.unitId}`} title={link.title}>Handover record</a>}
                    {typeof rep === 'string' && rep.startsWith('error:') && <span className="hl-err-inline">{rep.slice(6)}</span>}
                    <button className="hl-btn subtle" disabled={rep === 'working'} onClick={() => makeReport(f.unitId)} data-testid={`make-report-${f.unitId}`} title="Handover record in Confluence">{link ? 'Regenerate' : 'Create record'}</button>
                    <button className="hl-btn subtle" onClick={() => onOpenFlat(f.unitId)} aria-label={`View ${f.unitId} in tower`} title="View in tower"><Icon name="pin" size={15} /></button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        </>)}
        </div>
      </div>
    </div>
  );
}
