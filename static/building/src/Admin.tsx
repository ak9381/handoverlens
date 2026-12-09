import { useEffect, useState } from 'react';
import { call, resetDemoInBatches } from './api';
import { ErrorMsg, Spinner } from './ui';
import WhatsAppConnect from './WhatsAppConnect';
import MaterialsPolicyCard from './MaterialsPolicyCard';
import { RULES, rulesFor } from '@app/core/rules';
import type { Result } from '@app/core/types';
import { SEED_SNAGS } from '@app/seed/demodev';

/** The video story's buttons: each puts the one item the demo video follows into a known state. */
const STORY = [
  { id: 'raised', label: '1. Just raised' },
  { id: 'two_steps', label: '2. Plan approved, 2 steps in' },
  { id: 'claim', label: '3. All steps in, claim waiting' },
  { id: 'normal', label: '4. Back to the normal demo' },
] as const;
const STORY_INDEX = SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined);

type Setup = { settings: any; checks: { id: string; label: string; ok: boolean; hint: string }[] };

export default function Admin() {
  const [s, setS] = useState<Setup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ projectKey: '', spaceKey: '', issueTypeName: 'Task', demoMode: true, possessionDate: '', companies: '', rulesPack: 'US-TX' });
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [country, setCountry] = useState('');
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
    setRulesMsg(r.ok ? { kind: 'success', text: `Approved. Due dates now follow ${r.data.label} (${r.data.dueDays} days).` } : { kind: 'error', text: r.error.message, override: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride && !s?.settings.property });
    load();
  };
  const [steps, setSteps] = useState<{ label: string; ok: boolean; detail: string }[] | null>(null);
  const setup = async () => {
    setBusy(true);
    setSteps(null);
    setMsg({ kind: 'info', text: 'Setting up DemoDev: project, procedures space, the Done validator, then the demo data. About a minute.' });
    const r = await call<{ steps: { label: string; ok: boolean; detail: string }[]; wowIssueKey?: string; chainsPending?: boolean }>('setupDemoDev', { projectKey: form.projectKey || 'HL', spaceKey: form.spaceKey || 'DD', deferChains: true });
    if (r.ok && r.data.chainsPending) {
      const e = await resetDemoInBatches((d, t) => setMsg({ kind: 'info', text: `Building the demo items: ${d} of ${t}.` }));
      if (e) { setBusy(false); return setMsg({ kind: 'error', text: e }); }
    }
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setSteps(r.data.steps);
    setMsg(r.data.steps.every((x) => x.ok) ? { kind: 'success', text: `Ready. Open ${r.data.wowIssueKey} and try to move it to Done.` } : { kind: 'warning', text: 'Mostly ready. One step needs doing by hand (below).' });
    load();
  };
  const reset = async () => {
    setBusy(true);
    setMsg({ kind: 'info', text: 'Putting the 20 DemoDev items back to their starting state.' });
    const e = await resetDemoInBatches((d, t) => setMsg({ kind: 'info', text: `Resetting: ${d} of ${t}.` }));
    setBusy(false);
    setMsg(e ? { kind: 'error', text: e } : { kind: 'success', text: `Reset done. HL-3 is back to steps 1 and 2 recorded.` });
    load();
  };
  const [storyMsg, setStoryMsg] = useState<{ kind: string; text: string } | null>(null);
  const videoStory = async (story: string) => {
    setBusy(true);
    setStoryMsg({ kind: 'info', text: 'Working on it.' });
    let part: number | undefined = 0;
    let text = '';
    while (part !== undefined) {
      const r: Result<{ next?: number; filmNext: string }> = await call<{ next?: number; filmNext: string }>('videoStory', { story, part });
      if (!r.ok) { setBusy(false); return setStoryMsg({ kind: 'error', text: r.error.message }); }
      part = r.data.next;
      text = r.data.filmNext;
    }
    setBusy(false);
    setStoryMsg({ kind: 'success', text });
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
    <div className="hl-page hl-admin" data-testid="admin">
      <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix setup</div>
      <h2 className="hl-admin-title">SmartSnagFix setup</h2>
      <section className="hl-card-box" data-testid="setup-demodev">
        <div className="hl-row">
          <button className="hl-btn primary" data-testid="setup-btn" disabled={busy} onClick={setup}>Set up the demo</button>
          <button className="hl-btn" data-testid="reset-btn" disabled={busy || !s.settings.seededAt} onClick={reset}>Reset the demo</button>
          <span className="hl-helper">Your own property: Apps → SmartSnagFix → Set up my property.</span>
        </div>
        {steps && (
          <ul className="hl-steps" data-testid="setup-steps">
            {steps.map((x) => (
              <li key={x.label}><span className={`hl-loz ${x.ok ? 'success' : 'danger'}`}>{x.ok ? 'done' : 'by hand'}</span> <b>{x.label}</b>: {x.detail}</li>
            ))}
          </ul>
        )}
        {msg && <div className={`hl-msg ${msg.kind}`}>{msg.text}</div>}
      </section>
      {s.settings.demoMode !== false && s.settings.seededAt && (
        <section className="hl-card-box" data-testid="video-story">
          <div className="hl-label">Video story ({s.settings.seedKeys?.[STORY_INDEX] ?? 'HL-10'})</div>
          <p className="hl-helper" title="Each button puts only this item, its bills and its crew counts into one state.">For recording the demo video.</p>
          <div className="hl-row">
            {STORY.map((x) => <button key={x.id} className="hl-btn" data-testid={`video-story-${x.id}`} disabled={busy} onClick={() => videoStory(x.id)}>{x.label}</button>)}
          </div>
          {storyMsg && <div className={`hl-msg ${storyMsg.kind}`} data-testid="video-story-msg">{storyMsg.text}</div>}
        </section>
      )}
      <section className="hl-card-box" data-testid="local-rules">
        <span className="hl-label">Rules: {s.settings.rulesPack === 'custom' ? s.settings.rulesApproval?.label : rulesFor(s.settings.rulesPack).label}</span>
        <div className="hl-row">
          <input className="hl-input" style={{ maxWidth: 320 }} value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Draft rules for another place" placeholder="Draft rules for another place, e.g. Oregon" />
          <button className="hl-btn" disabled={busy || country.trim().length < 2} onClick={draftRules}>Draft its rules</button>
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
      <MaterialsPolicyCard ownProperty={!!s.settings.property} />
      <section className="hl-card-box">
        <div className="hl-label">WhatsApp for contractors</div>
        <WhatsAppConnect setMsg={setMsg} />
      </section>
      <details className="hl-card-box">
        <summary className="hl-label">Advanced settings</summary>
        {s.checks.map((c) => (
          <div className="hl-check" key={c.id}>
            <span className={`hl-dot ${c.ok ? 'verified' : 'open'}`} style={{ marginTop: 5 }} />
            <b>{c.label}</b>
            <span style={{ color: 'var(--hl-subtle)' }}>{c.hint}</span>
          </div>
        ))}
        <div className="hl-picker" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginTop: 12 }}>
          <div className="hl-field"><label htmlFor="pk">Jira project key</label><input id="pk" className="hl-input" value={form.projectKey} onChange={(e) => setForm({ ...form, projectKey: e.target.value.toUpperCase() })} placeholder="HL" /></div>
          <div className="hl-field"><label htmlFor="sk">Confluence space key</label><input id="sk" className="hl-input" value={form.spaceKey} onChange={(e) => setForm({ ...form, spaceKey: e.target.value })} placeholder="DD" /></div>
          <div className="hl-field"><label htmlFor="it">Work type</label><input id="it" className="hl-input" value={form.issueTypeName} onChange={(e) => setForm({ ...form, issueTypeName: e.target.value })} /></div>
        </div>
        <div className="hl-field">
          <label htmlFor="cm">Portal contractors (accountId = company)</label>
          <textarea id="cm" className="hl-input" rows={2} value={form.companies} onChange={(e) => setForm({ ...form, companies: e.target.value })} placeholder="5b10ac8d82e05b22cc7d4ef5 = AquaSeal Contractors" />
        </div>
        <label className="hl-row" style={{ marginBottom: 10 }}>
          <input type="checkbox" checked={form.demoMode} onChange={(e) => setForm({ ...form, demoMode: e.target.checked })} />
          Demo mode (one person plays every role; the real refusal still shows first)
        </label>
        <button className="hl-btn" disabled={busy} onClick={async () => { setBusy(true); const { companies, possessionDate, ...rest } = form; const companyMap = Object.fromEntries(companies.split('\n').map((l) => l.split('=').map((x) => x.trim())).filter((x) => x.length === 2 && x[0] && x[1])); const r = await call('saveSetup', { ...rest, companyMap, ...(possessionDate ? { possessionDate } : {}) }); setBusy(false); setMsg(r.ok ? { kind: 'success', text: 'Saved.' } : { kind: 'error', text: r.error.message }); load(); }}>Save</button>
      </details>
    </div>
  );
}
