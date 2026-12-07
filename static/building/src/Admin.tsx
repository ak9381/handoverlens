import { useEffect, useState } from 'react';
import { call } from './api';
import { ErrorMsg, Spinner } from './ui';
import { RULES, rulesFor } from '@app/core/rules';

type Setup = { settings: any; checks: { id: string; label: string; ok: boolean; hint: string }[] };

export default function Admin() {
  const [s, setS] = useState<Setup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ projectKey: '', spaceKey: '', issueTypeName: 'Task', demoMode: true, possessionDate: '', companies: '', rulesPack: 'US-TX' });
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [country, setCountry] = useState('India');
  const [rulesMsg, setRulesMsg] = useState<{ kind: string; text: string; url?: string; override?: boolean } | null>(null);
  const draftRules = async () => {
    setBusy(true);
    const r = await call<{ url: string; title: string; fromLibrary: boolean; problems: string[] }>('draftLocalRules', { country });
    setBusy(false);
    setRulesMsg(r.ok ? { kind: r.data.problems.length ? 'warning' : 'success', text: `Drafted "${r.data.title}"${r.data.fromLibrary ? ' from the cited library' : ''}.${r.data.problems.length ? ` Still to fill: ${r.data.problems.join('; ')}.` : ' The approving engineer approves it next.'}`, url: r.data.url } : { kind: 'error', text: r.error.message });
    load();
  };
  const approveRules = async (demoOverride = false) => {
    setBusy(true);
    const r = await call<{ label: string; dueDays: number }>('approveLocalRules', { demoOverride });
    setBusy(false);
    setRulesMsg(r.ok ? { kind: 'success', text: `Approved. Due dates now follow ${r.data.label} (${r.data.dueDays} days).` } : { kind: 'error', text: r.error.message, override: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride });
    load();
  };
  const [steps, setSteps] = useState<{ label: string; ok: boolean; detail: string }[] | null>(null);
  const setup = async () => {
    setBusy(true);
    setSteps(null);
    setMsg({ kind: 'info', text: 'Setting up DemoDev: project, procedures space, the Done validator, then the demo data. About a minute.' });
    const r = await call<{ steps: { label: string; ok: boolean; detail: string }[]; wowIssueKey?: string }>('setupDemoDev', { projectKey: form.projectKey || 'HL', spaceKey: form.spaceKey || 'DD' });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setSteps(r.data.steps);
    setMsg(r.data.steps.every((x) => x.ok) ? { kind: 'success', text: `Ready. Open ${r.data.wowIssueKey} and try to move it to Done.` } : { kind: 'warning', text: 'Mostly ready. One step needs doing by hand (below).' });
    load();
  };
  const reset = async () => {
    setBusy(true);
    setMsg({ kind: 'info', text: 'Putting the 20 DemoDev items back to their starting state.' });
    const r = await call<{ reset: number; wowIssueKey?: string }>('resetDemo', {});
    setBusy(false);
    setMsg(r.ok ? { kind: 'success', text: `Reset ${r.data.reset} items. ${r.data.wowIssueKey} is back to steps 1 and 2 recorded.` } : { kind: 'error', text: r.error.message });
    load();
  };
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
      rulesPack: st.rulesPack ?? 'US-TX',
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
      <section className="hl-card-box" data-testid="setup-demodev">
        <span className="hl-label">One click</span>
        <p style={{ marginTop: 0 }}>
          Creates the HL project and the DD procedures space if they're missing, puts the "Fix chain complete and signed" validator on every
          transition into Done, and loads the fictional DemoDev Skyline data. Needs a Jira admin; that's why HandoverLens asks for the
          "manage Jira configuration" permission, and only this button uses it.
        </p>
        <div className="hl-row">
          <button className="hl-btn primary" data-testid="setup-btn" disabled={busy} onClick={setup}>Set up DemoDev</button>
          <button className="hl-btn" data-testid="reset-btn" disabled={busy || !s.settings.seededAt} onClick={reset}>Reset DemoDev</button>
        </div>
        {steps && (
          <ul className="hl-steps" data-testid="setup-steps">
            {steps.map((x) => (
              <li key={x.label}><span className={`hl-loz ${x.ok ? 'success' : 'danger'}`}>{x.ok ? 'done' : 'by hand'}</span> <b>{x.label}</b>: {x.detail}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="hl-card-box" data-testid="local-rules">
        <span className="hl-label">Other countries</span>
        <p style={{ marginTop: 0 }}>
          Active rules: <b>{s.settings.rulesPack === 'custom' ? `${s.settings.rulesApproval?.label} (approved Local rules page)` : rulesFor(s.settings.rulesPack).label}</b>.
          The HandoverLens agent (or this button) drafts a Local rules page in Confluence with a source for every value; nothing changes until the approving engineer approves it.
        </p>
        <div className="hl-row">
          <input className="hl-input" style={{ maxWidth: 220 }} value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country or state" />
          <button className="hl-btn" disabled={busy || country.trim().length < 2} onClick={draftRules}>Draft local rules</button>
          {s.settings.rulesDraft && <button className="hl-btn primary" disabled={busy} onClick={() => approveRules()}>Approve "{s.settings.rulesDraft.label}"</button>}
        </div>
        {s.settings.rulesDraft && <p style={{ fontSize: 13 }}>Draft waiting: <a href={s.settings.rulesDraft.url} target="_blank" rel="noreferrer">{s.settings.rulesDraft.label}</a></p>}
        {rulesMsg && (
          <div className={`hl-msg ${rulesMsg.kind}`}>
            {rulesMsg.text} {rulesMsg.url && <a href={rulesMsg.url} target="_blank" rel="noreferrer">Open the page</a>}
            {rulesMsg.override && <div style={{ marginTop: 6 }}><button className="hl-btn" onClick={() => approveRules(true)}>Demo only: continue as the approver</button></div>}
          </div>
        )}
      </section>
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
          <div className="hl-field"><label htmlFor="it">Issue type for punch items</label><input id="it" className="hl-input" value={form.issueTypeName} onChange={(e) => setForm({ ...form, issueTypeName: e.target.value })} /></div>
        </div>
        <div className="hl-picker" style={{ gridTemplateColumns: '1fr 1fr 2fr' }}>
          <div className="hl-field">
            <label htmlFor="rp">Local rules</label>
            <select id="rp" className="hl-input" value={form.rulesPack} onChange={(e) => setForm({ ...form, rulesPack: e.target.value })}>
              {Object.values(RULES).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </div>
          <div className="hl-field"><label htmlFor="pd">{rulesFor(form.rulesPack).handoverWord === 'closing' ? 'Closing date' : 'Possession date'}</label><input id="pd" type="date" className="hl-input" value={form.possessionDate} onChange={(e) => setForm({ ...form, possessionDate: e.target.value })} /></div>
          <div className="hl-field">
            <label htmlFor="cm">Contractor companies (one per line: accountId = company on the work order)</label>
            <textarea id="cm" className="hl-input" rows={3} value={form.companies} onChange={(e) => setForm({ ...form, companies: e.target.value })} placeholder="5b10ac8d82e05b22cc7d4ef5 = AquaSeal Contractors" />
          </div>
        </div>
        <label className="hl-row" style={{ marginBottom: 10 }}>
          <input type="checkbox" checked={form.demoMode} onChange={(e) => setForm({ ...form, demoMode: e.target.checked })} />
          Demo mode: one person can play QA, contractor, approver and witness. The duty check still refuses the same person; a logged "Demo only" button lets one judge continue.
        </label>
        <button className="hl-btn primary" disabled={busy} onClick={async () => { setBusy(true); const { companies, possessionDate, ...rest } = form; const companyMap = Object.fromEntries(companies.split('\n').map((l) => l.split('=').map((x) => x.trim())).filter((x) => x.length === 2 && x[0] && x[1])); const r = await call('saveSetup', { ...rest, companyMap, ...(possessionDate ? { possessionDate } : {}) }); setBusy(false); setMsg(r.ok ? { kind: 'success', text: 'Saved.' } : { kind: 'error', text: r.error.message }); load(); }}>Save settings</button>
      </section>
      <section className="hl-card-box">
        <span className="hl-label">Demo data only</span>
        <p style={{ marginTop: 0 }}>Loads the fictional DemoDev Skyline Tower A, a condo tower in Austin, Texas: 80 units, 8 work orders, repair procedures MS-WP-03 and MS-EL-02 as Confluence pages, and 20 punch items. The third one created (HL-3 on a fresh project) is the wow item: plan approved, steps 1 and 2 recorded.</p>
        <button className="hl-btn primary" disabled={busy} onClick={async () => { setBusy(true); setMsg({ kind: 'info', text: 'Loading demo data. This takes about 20 seconds.' }); const r = await call<any>('seedDemo', {}); setBusy(false); setMsg(r.ok ? { kind: 'success', text: r.data.alreadySeeded ? `Already loaded. Wow item: ${r.data.wowIssueKey}.` : `Loaded ${r.data.snags} punch items. Wow item: ${r.data.wowIssueKey}.` } : { kind: 'error', text: r.error.message }); load(); }}>Load demo data</button>
      </section>
      {msg && <div className={`hl-msg ${msg.kind}`}>{msg.text}</div>}
      <p style={{ fontSize: 12, color: 'var(--hl-subtle)' }}>{rulesFor(form.rulesPack).footer}</p>
    </div>
  );
}
