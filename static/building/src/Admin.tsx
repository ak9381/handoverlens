import { useEffect, useState } from 'react';
import { call } from './api';
import { ErrorMsg, Spinner } from './ui';

type Setup = { settings: any; checks: { id: string; label: string; ok: boolean; hint: string }[] };

export default function Admin() {
  const [s, setS] = useState<Setup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ projectKey: '', spaceKey: '', issueTypeName: 'Task', demoMode: true, possessionDate: '', companies: '' });
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await call<Setup>('getSetup');
    if (!r.ok) return setErr(r.error.message);
    setS(r.data);
    const st = r.data.settings;
    setForm({
      projectKey: st.projectKey ?? '',
      spaceKey: st.spaceKey ?? '',
      issueTypeName: st.issueTypeName ?? 'Task',
      demoMode: st.demoMode !== false,
      possessionDate: st.possessionDate ? String(st.possessionDate).slice(0, 10) : '',
      companies: Object.entries(st.companyMap ?? {}).map(([id, co]) => `${id} = ${co}`).join('\n'),
    });
  };
  useEffect(() => {
    load();
  }, []);
  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!s) return <Spinner />;
  return (
    <div className="hl-page" data-testid="admin">
      <div className="hl-brand"><span className="hl-brand-dot" />HandoverLens setup</div>
      <h2 style={{ fontFamily: 'var(--hl-serif)', fontStyle: 'italic', fontWeight: 400, fontSize: 34, margin: '8px 0 16px' }}>Get the demo running</h2>
      <section className="hl-card-box">
        <span className="hl-label">Checks</span>
        {s.checks.map((c) => (
          <div className="hl-check" key={c.id}>
            <span className={`hl-dot ${c.ok ? 'verified' : 'open'}`} style={{ marginTop: 5 }} />
            <b>{c.label} <span className={`hl-loz ${c.ok ? 'success' : 'danger'}`}>{c.ok ? 'pass' : 'fail'}</span></b>
            <span style={{ color: 'var(--hl-subtle)' }}>{c.hint}</span>
          </div>
        ))}
      </section>
      <section className="hl-card-box">
        <span className="hl-label">Settings</span>
        <div className="hl-picker" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <div className="hl-field"><label htmlFor="pk">Jira project key</label><input id="pk" className="hl-input" value={form.projectKey} onChange={(e) => setForm({ ...form, projectKey: e.target.value.toUpperCase() })} placeholder="HL" /></div>
          <div className="hl-field"><label htmlFor="sk">Confluence space key</label><input id="sk" className="hl-input" value={form.spaceKey} onChange={(e) => setForm({ ...form, spaceKey: e.target.value })} placeholder="DD" /></div>
          <div className="hl-field"><label htmlFor="it">Issue type for snags</label><input id="it" className="hl-input" value={form.issueTypeName} onChange={(e) => setForm({ ...form, issueTypeName: e.target.value })} /></div>
        </div>
        <div className="hl-picker" style={{ gridTemplateColumns: '1fr 2fr' }}>
          <div className="hl-field"><label htmlFor="pd">Possession date</label><input id="pd" type="date" className="hl-input" value={form.possessionDate} onChange={(e) => setForm({ ...form, possessionDate: e.target.value })} /></div>
          <div className="hl-field">
            <label htmlFor="cm">Contractor companies (one per line: accountId = company on the work order)</label>
            <textarea id="cm" className="hl-input" rows={3} value={form.companies} onChange={(e) => setForm({ ...form, companies: e.target.value })} placeholder="5b10ac8d82e05b22cc7d4ef5 = AquaSeal Contractors" />
          </div>
        </div>
        <label className="hl-row" style={{ marginBottom: 10 }}>
          <input type="checkbox" checked={form.demoMode} onChange={(e) => setForm({ ...form, demoMode: e.target.checked })} />
          Demo mode: one person can play QA, contractor, approver and witness. Separation of duties still holds per role.
        </label>
        <button className="hl-btn primary" disabled={busy} onClick={async () => { setBusy(true); const { companies, possessionDate, ...rest } = form; const companyMap = Object.fromEntries(companies.split('\n').map((l) => l.split('=').map((x) => x.trim())).filter((x) => x.length === 2 && x[0] && x[1])); const r = await call('saveSetup', { ...rest, companyMap, ...(possessionDate ? { possessionDate } : {}) }); setBusy(false); setMsg(r.ok ? { kind: 'success', text: 'Saved.' } : { kind: 'error', text: r.error.message }); load(); }}>Save settings</button>
      </section>
      <section className="hl-card-box">
        <span className="hl-label">Demo data</span>
        <p style={{ marginTop: 0 }}>Loads the fictional DemoDev Skyline Tower A: 80 flats, 8 work orders, method statements MS-WP-03 and MS-EL-02 as Confluence pages, and 20 snags. The third snag created (HL-3 on a fresh project) is the wow snag: plan approved, steps 1 and 2 recorded.</p>
        <button className="hl-btn primary" disabled={busy} onClick={async () => { setBusy(true); setMsg({ kind: 'info', text: 'Loading demo data. This takes about 20 seconds.' }); const r = await call<any>('seedDemo', {}); setBusy(false); setMsg(r.ok ? { kind: 'success', text: r.data.alreadySeeded ? `Already loaded. Wow snag: ${r.data.wowIssueKey}.` : `Loaded ${r.data.snags} snags. Wow snag: ${r.data.wowIssueKey}.` } : { kind: 'error', text: r.error.message }); load(); }}>Load demo data</button>
      </section>
      {msg && <div className={`hl-msg ${msg.kind}`}>{msg.text}</div>}
      <p style={{ fontSize: 12, color: 'var(--hl-subtle)' }}>RERA s.14(3): defects reported within five years of possession are fixed within 30 days. Shown as information, not legal advice.</p>
    </div>
  );
}
