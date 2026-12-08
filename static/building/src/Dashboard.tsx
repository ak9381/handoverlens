// Developer overview: the whole building at a glance, what is late against the local rules,
// who it is waiting on, and the handover record per flat.
import { useCallback, useEffect, useState } from 'react';
import type { Dashboard as Data } from '@app/service/service';
import type { Role } from '@app/core/types';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { ErrorMsg, Spinner } from './ui';
import RaiseCard from './RaiseCard';
import BillCheck from './BillCheck';
import ContractorsCard from './Scorecards';
import CrewToday from './CrewToday';

const ROLE_LABEL: Record<string, string> = { qa: 'QA', approver: 'Approver', witness: 'Witness', contractor: 'Contractor' };

function Bars({ rows, testid }: { rows: Data['byDiscipline']; testid: string }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <div className="hl-bars" data-testid={testid}>
      {rows.map((r) => (
        <div className="hl-bar-row" key={r.key}>
          <span className="name" title={r.key}>{r.key}</span>
          <span className="bar" aria-label={`${r.open} open, ${r.fixing} fixing, ${r.verified} verified`}>
            {r.open > 0 && <i className="open" style={{ width: `${(r.open / max) * 100}%` }} />}
            {r.fixing > 0 && <i className="fixing" style={{ width: `${(r.fixing / max) * 100}%` }} />}
            {r.verified > 0 && <i className="verified" style={{ width: `${(r.verified / max) * 100}%` }} />}
          </span>
          <span className="nums">{r.open}/{r.fixing}/{r.verified}</span>
          <span className={`late ${r.overdue ? 'on' : ''}`}>{r.overdue ? `${r.overdue} late` : ''}</span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard({ onOpenSnag, onOpenFlat, refreshKey }: { onOpenSnag: (issueKey: string, unitId: string, role?: Role) => void; onOpenFlat: (unitId: string) => void; refreshKey: number }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, { url: string; title: string } | string>>({});
  // A saved crew muster changes the bill check below it.
  const [mustered, setMustered] = useState(0);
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
    <div className="hl-dash" data-testid="dashboard">
      <div className="hl-dash-inner">
        <div className="hl-kicker">Overview</div>
        <h1 className="hl-serif-title big">{d.projectName}</h1>
        <RaiseCard units={d.flats.map((f) => f.unitId)} onRaised={(key, unitId) => { load(); onOpenSnag(key, unitId, 'qa'); }} />
        <div className="hl-dash-sub">
          {d.flatsTotal} units · rules: {d.rules.label}
        </div>

        <div className="hl-kpis" data-testid="kpis">
          <div className="hl-kpi open"><b data-testid="kpi-open">{d.stats.open}</b><span>Open</span></div>
          <div className="hl-kpi fixing"><b data-testid="kpi-fixing">{d.stats.fixing}</b><span>Fix in progress</span></div>
          <div className="hl-kpi verified"><b data-testid="kpi-verified">{d.stats.verified}</b><span>Verified</span></div>
          <div className={`hl-kpi ${d.stats.overdue ? 'late' : ''}`}><b data-testid="kpi-overdue">{d.stats.overdue}</b><span>Overdue</span></div>
          <div className="hl-kpi info"><b data-testid="kpi-tenant">{d.stats.tenantReports}</b><span>Owner reports to triage</span></div>
          <div className={`hl-kpi ${claimsToCheck ? 'claim' : ''}`}><b data-testid="kpi-claims">{claimsToCheck}</b><span>Claims over allowance</span></div>
        </div>

        <CrewToday refreshKey={refreshKey} onSaved={() => setMustered((n) => n + 1)} />

        <div className="hl-dash-grid">
          <section className="hl-dcard" data-testid="approvals">
            <h2>Waiting on your team <span>{d.approvals.length}</span></h2>
            {d.approvals.length === 0 && <div className="hl-cq-empty">Nothing waiting on QA, approvers or witnesses.</div>}
            <ul className="hl-dlist">
              {d.approvals.slice(0, 12).map((a, i) => (
                <li key={`${a.issueKey}-${i}`}>
                  <button onClick={() => onOpenSnag(a.issueKey, a.unitId, a.role)} data-testid={`approval-${a.issueKey}`}>
                    <span className={`hl-rolechip ${a.role}`}>{ROLE_LABEL[a.role]}</span>
                    <span className="what">{a.what.replace(/\bstage\b/g, 'step')}</span>
                    <span className="where">{a.issueKey} · Unit {a.unitId.split('-')[2]}, {a.room}</span>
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

          <section className="hl-dcard">
            <h2>By trade <small>open / fixing / verified</small></h2>
            <Bars rows={d.byDiscipline.map((r) => ({ ...r, key: ({ plumbing: 'Plumbing', electrical: 'Electrical', architectural: 'Finishes', structural: 'Structure', mechanical: 'HVAC' } as Record<string, string>)[r.key] ?? r.key }))} testid="by-trade" />
          </section>
          <section className="hl-dcard">
            <h2>By contractor <small>open / fixing / verified</small></h2>
            <Bars rows={d.byContractor} testid="by-contractor" />
          </section>
        </div>

        <ContractorsCard refreshKey={refreshKey} onOpenSnag={(k, u) => onOpenSnag(k, u)} />

        <BillCheck refreshKey={refreshKey + mustered} />

        <section className="hl-dcard wide" data-testid="flats">
          <h2>Units and handover records <span>{d.flats.length}</span></h2>
          <div className="hl-dtable-wrap">
            <table className="hl-dtable">
              <thead>
                <tr><th>Unit</th><th>Open</th><th>Fixing</th><th>Verified</th><th>Owner sign-off</th><th>Handover record (Confluence)</th><th /></tr>
              </thead>
              <tbody>
                {d.flats.map((f) => {
                  const rep = reports[f.unitId];
                  const link = typeof rep === 'object' ? rep : f.report;
                  return (
                    <tr key={f.unitId} data-testid={`flat-row-${f.unitId}`}>
                      <td><b>{f.unitId}</b></td>
                      <td>{f.open || ''}</td>
                      <td>{f.fixing || ''}</td>
                      <td>{f.verified || ''}</td>
                      <td>{f.ack ? <span className="hl-tag verified">Signed {fmtDate(f.ack.at)}</span> : <span className="hl-tag none">Not yet</span>}</td>
                      <td>
                        {link && <a href={link.url} target="_blank" rel="noreferrer" data-testid={`report-link-${f.unitId}`}>{link.title}</a>}
                        {typeof rep === 'string' && rep.startsWith('error:') && <span className="hl-err-inline">{rep.slice(6)}</span>}
                        <button className="hl-btn subtle" disabled={rep === 'working'} onClick={() => makeReport(f.unitId)} data-testid={`make-report-${f.unitId}`}>{link ? 'Regenerate' : 'Create'}</button>
                      </td>
                      <td><button className="hl-btn subtle" onClick={() => onOpenFlat(f.unitId)}>View in tower</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
