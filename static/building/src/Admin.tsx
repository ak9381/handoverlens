import { useEffect, useId, useState } from 'react';
import type { Finding } from '@app/core/legalTypes';
import LegalLine from './LegalLine';
import { reasonWhy } from './legalMath';
import { call, loadDemoInParts, openTowerAt, resetDemoInBatches } from './api';
import { startTipAgain } from './StartHere';
import { ErrorMsg, Notice, Skeleton, type Msg } from './ui';
import WhatsAppConnect from './WhatsAppConnect';
import GraphLine from './GraphLine';
import MaterialsPolicyCard from './MaterialsPolicyCard';
import People from './People';
import type { RolePerson } from '@app/service/service';
import { RULES, rulesFor } from '@app/core/rules';
import type { Result } from '@app/core/types';
import { OWNER_CONFIRM_UNIT, SEED_SNAGS } from '@app/seed/demodev';

/** The video story's buttons: each puts the one item the demo video follows into a known state. */
const STORY = [
  { id: 'raised', label: '1. Just raised' },
  { id: 'two_steps', label: '2. Plan approved, 2 steps in' },
  { id: 'claim', label: '3. All steps in, claim waiting' },
  { id: 'normal', label: '4. Back to the starting state' },
] as const;
const STORY_INDEX = SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined);

/** The setup checklist in this page's own words; the server sends which lines are done. */
const CHECKS: Record<string, { label: string; done: (st: any, items?: number) => string; todo: (st: any) => string }> = {
  project: { label: 'Jira project', done: (st) => `${st.projectKey} is in place.`, todo: () => 'Set up Skyline makes it.' },
  company: { label: 'Gate on Done', done: () => 'Jira can refuse Done until the repair is proven.', todo: () => 'Needs a company-managed project. The panel still holds the item.' },
  issuetype: { label: 'Work type', done: (st) => `Punch items use the ${st.issueTypeName || 'Task'} work type.`, todo: (st) => `The project has no ${st.issueTypeName || 'Task'} work type yet.` },
  space: { label: 'Confluence space', done: () => 'The space for the repair procedures is ready.', todo: () => 'Install SmartSnagFix in Confluence too.' },
  procedures: { label: 'Repair procedures', done: () => 'The procedure pages are in place.', todo: () => 'Set up Skyline adds two pages.' },
  seed: { label: 'Skyline', done: (_st, items = SEED_SNAGS.length) => `${items} punch ${items === 1 ? 'item' : 'items'} here now.`, todo: (st) => (st.seededAt || st.seedDraft ? 'Not finished: some punch items have no fix chain yet. Press Run setup again to finish.' : 'Not loaded yet.') },
};

/** The Local rules rows the legal check names, in plain words. */
const ROW_NAME: Record<string, string> = { dueDays: 'Repair offer days', coverYears: 'Cover years', retainagePct: 'Retainage', retainageReleaseDays: 'Retainage release days', cureDays: 'Cure days', proofAskDays: 'Proof request days' };
const rowName = (key: string) => ROW_NAME[key] ?? (key.startsWith('clock:') ? key.slice(6) : key);
/** approveLocalRules refused for rows off a checked rule: which rows, and the findings behind them. */
export type RowsAsk = { rows: string[]; legal: Finding[] };
const keyOf = (f: Finding) => (f.rule.target.kind === 'setting' ? f.rule.target.key : '');

/**
 * One reason box per Local rules row that is off a checked rule, each under its rule line. The approver's reasons go
 * with the approval; the server stores those rows as flags the approver acknowledged.
 */
export function RowReasons({ ask, reasons, onChange }: { ask: RowsAsk; reasons: Record<string, string>; onChange: (key: string, v: string) => void }) {
  const id = useId();
  return (
    <div className="hl-adm-reasons" data-testid="rules-reasons">
      {ask.rows.map((key, i) => (
        <div className="hl-field" key={key}>
          <label htmlFor={`${id}-${i}`}>{rowName(key)}: why this number</label>
          <LegalLine findings={ask.legal.filter((f) => keyOf(f) === key)} />
          <textarea id={`${id}-${i}`} className="hl-textarea" rows={2} maxLength={400} data-testid={`rules-reason-${key}`} value={reasons[key] ?? ''} onChange={(e) => onChange(key, e.target.value)} />
        </div>
      ))}
    </div>
  );
}
/** Why the approval with reasons cannot go yet: the first row whose reason is short or long. */
export const reasonsWhy = (ask: RowsAsk, reasons: Record<string, string>) => {
  const key = ask.rows.find((k) => reasonWhy(reasons[k] ?? ''));
  return key ? `${rowName(key)}: ${reasonWhy(reasons[key] ?? '')}` : undefined;
};

type Setup = { settings: any; checks: { id: string; label: string; ok: boolean; hint: string }[]; demoTools?: boolean; demoToolsAllowed?: boolean; items?: number; demoItems?: number; people?: RolePerson[] };

export default function Admin() {
  const [s, setS] = useState<Setup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ projectKey: '', spaceKey: '', issueTypeName: 'Task', demoMode: true, demoTools: false, possessionDate: '', companies: '', rulesPack: 'US-TX' });
  const [msg, setMsg] = useState<Msg>(null);
  const [advMsg, setAdvMsg] = useState<Msg>(null);
  const [waMsg, setWaMsg] = useState<Msg>(null);
  const [resetAsk, setResetAsk] = useState(false);
  const [graphKey, setGraphKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [country, setCountry] = useState('');
  const [rulesMsg, setRulesMsg] = useState<{ kind: string; text: string; url?: string; override?: boolean } | null>(null);
  // Rows the legal check refused without a reason, and the approver's reasons for them.
  const [rowsAsk, setRowsAsk] = useState<RowsAsk | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const draftRules = async () => {
    setBusy(true);
    const r = await call<{ url: string; title: string; fromLibrary: boolean; problems: string[] }>('draftLocalRules', { country });
    setBusy(false);
    setRulesMsg(r.ok ? { kind: r.data.problems.length ? 'warning' : 'success', text: `Drafted "${r.data.title}"${r.data.fromLibrary ? ' from the cited library' : ''}.${r.data.problems.length ? ` Still to fill: ${r.data.problems.join('; ')}.` : ' The approving engineer approves it next.'}`, url: r.data.url } : { kind: 'error', text: r.error.message });
    load();
  };
  const approveRules = async (demoOverride = false) => {
    setBusy(true);
    const given = rowsAsk ? Object.fromEntries(rowsAsk.rows.map((k) => [k, (reasons[k] ?? '').trim()])) : undefined;
    const r = await call<{ label: string; dueDays: number }>('approveLocalRules', { demoOverride, ...(given ? { reasons: given } : {}) });
    setBusy(false);
    const d = r.ok ? undefined : (r.error.details as { needsReason?: boolean; rows?: string[]; legal?: Finding[] } | undefined);
    setRowsAsk(d?.needsReason && d.rows?.length ? { rows: d.rows, legal: d.legal ?? [] } : r.ok ? null : rowsAsk);
    if (r.ok) setReasons({});
    setRulesMsg(r.ok ? { kind: 'success', text: `Approved. Due dates now follow ${r.data.label} (${r.data.dueDays} days).` } : { kind: 'error', text: r.error.message, override: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride && !s?.settings.property });
    load();
  };
  const [steps, setSteps] = useState<{ label: string; ok: boolean; detail: string }[] | null>(null);
  const setup = async () => {
    setBusy(true);
    setSteps(null);
    // One part a call, each named here while it runs, so a slow new site never passes Forge's 25 s.
    const r = await loadDemoInParts((text) => setMsg({ kind: 'info', text: `${text}.` }), { projectKey: form.projectKey || 'HL', spaceKey: form.spaceKey || 'DD' });
    setBusy(false);
    setSteps(r.steps);
    if (r.error) { load(); return setMsg({ kind: 'error', text: `${r.error} Press Set up again: it carries on where it stopped.` }); }
    setMsg(r.steps.every((x) => x.ok) ? { kind: 'success', text: `Ready: open ${r.wowIssueKey} and try to move it to Done.` } : { kind: 'warning', text: 'Almost ready: one step needs doing by hand (below).' });
    load();
  };
  const reset = async () => {
    setResetAsk(false);
    setBusy(true);
    setMsg({ kind: 'info', text: 'Putting the Skyline items back to their starting state.' });
    let removed = 0;
    const e = await resetDemoInBatches((d, t) => setMsg({ kind: 'info', text: d >= t ? 'Resetting: the bills and the property book.' : `Resetting: ${d} of ${t} punch items.` }), undefined, (n) => (removed += n));
    setBusy(false);
    // A reset demo is a new run: the dashboard's start tip shows again in this browser.
    if (!e) startTipAgain();
    // The Teamwork Graph line reads its count again: items deleted in Jira left the graph with the reset.
    setGraphKey((k) => k + 1);
    const gone = removed ? `Removed ${removed} ${removed === 1 ? 'item' : 'items'} deleted in Jira. ` : '';
    setMsg(e ? { kind: 'error', text: `${gone}${e}` } : { kind: 'success', text: `${gone}Skyline is back to its start: ${s?.settings.wowIssueKey ?? 'the first item'} is back to steps 1 and 2 recorded. To see "Is it fixed?", switch View as to the owner of Unit ${OWNER_CONFIRM_UNIT.slice(-4)}.` });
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
      demoTools: st.demoTools === true,
      rulesPack: st.rulesPack ?? 'US-TX',
      possessionDate: st.possessionDate ? String(st.possessionDate).slice(0, 10) : '',
      companies: Object.entries(st.companyMap ?? {}).map(([id, co]) => `${id} = ${co}`).join('\n'),
    });
  };
  useEffect(() => {
    load();
  }, []);
  if (err) return <div className="hl-page hl-admin"><ErrorMsg message={err} /></div>;
  // The page's frame and the Teamwork Graph line show at once; the checks fill in when getSetup answers (live: 10 to 13 s
  // of spinner before anything showed). The rest of the page waits for the settings it is built from.
  const st = s?.settings ?? {};
  const done = s ? s.checks.filter((c) => c.ok).length : 0;
  const keyBad = form.projectKey !== '' && !/^[A-Z][A-Z0-9]{1,9}$/.test(form.projectKey);
  const badLine = form.companies.split('\n').findIndex((l) => l.trim() !== '' && !/^[^=]+=[^=]+$/.test(l));
  const saveAdvanced = async () => {
    setBusy(true);
    const { companies, possessionDate, ...rest } = form;
    const companyMap = Object.fromEntries(companies.split('\n').map((l) => l.split('=').map((x) => x.trim())).filter((x) => x.length === 2 && x[0] && x[1]));
    const r = await call('saveSetup', { ...rest, companyMap, ...(possessionDate ? { possessionDate } : {}) });
    setBusy(false);
    setAdvMsg(r.ok ? { kind: 'success', text: 'Saved.' } : { kind: 'error', text: r.error.message });
    load();
  };
  return (
    <div className="hl-page hl-admin" data-testid={s ? 'admin' : 'admin-shell'} aria-busy={!s}>
      <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
      <h1 className="hl-admin-title">SmartSnagFix setup</h1>

      <section className="hl-adm-sec first" data-testid="setup-demodev" aria-labelledby="adm-demo-h">
        <h2 id="adm-demo-h">{!s ? <Skeleton width={220} height={22} /> : st.seededAt ? 'Skyline is set up' : 'Start with Skyline'}</h2>
        <p className="hl-adm-lead">
          {!s ? <Skeleton lines={2} /> : st.seededAt
            ? 'A tip on the tower says where to start. On any punch item, open SmartSnagFix in the right column under the fields.'
            : `One button builds a tower with ${SEED_SNAGS.length} punch items on this site: a Jira project, the procedure pages and the gate on Done. A few minutes on a new site, each part named as it runs.`}
        </p>
        {s ? (
          <div className="hl-set-actions">
            {st.seededAt && <button type="button" className="hl-btn primary" data-variant="primary" data-testid="admin-tower" onClick={() => void openTowerAt('')}>Open the tower</button>}
            <button type="button" className={`hl-btn${st.seededAt ? '' : ' primary'}`} data-variant={(st.seededAt) ? undefined : 'primary'} data-testid="setup-btn" disabled={busy} onClick={setup}>{st.seededAt || st.seedDraft ? 'Run setup again' : 'Set up Skyline'}</button>
            <button type="button" className="hl-btn" data-testid="reset-btn" disabled={busy || !st.seededAt || resetAsk} aria-expanded={resetAsk} onClick={() => setResetAsk(true)}>Start over</button>
          </div>
        ) : <Skeleton width={300} height={36} />}
        {resetAsk && (
          <div className="hl-set-confirm" role="group" aria-label="Start over" data-testid="reset-confirm">
            <p data-testid="reset-ask">Start over? The {s?.demoItems || SEED_SNAGS.length} Skyline punch items go back to their starting state. Steps, photos and sign-offs recorded on them since are removed.</p>
            <div className="hl-row">
              <button type="button" className="hl-btn danger" data-testid="reset-yes" autoFocus onClick={reset}>Start over</button>
              <button type="button" className="hl-btn" onClick={() => setResetAsk(false)}>Keep it as it is</button>
            </div>
          </div>
        )}
        <Notice msg={msg} />
        {steps && (
          <ul className="hl-steps" data-testid="setup-steps">
            {steps.map((x) => (
              <li key={x.label}><span className={`hl-loz ${x.ok ? 'success' : 'danger'}`}>{x.ok ? 'done' : 'by hand'}</span> <b>{x.label}</b>: {x.detail}</li>
            ))}
          </ul>
        )}
        {!s ? <Skeleton lines={6} height={20} /> : <>
        <h3 className="hl-adm-sub" id="adm-checks-h">{done === s.checks.length ? 'What setup made' : `${done} of ${s.checks.length} ready`}</h3>
        <ul className="hl-adm-checks" aria-labelledby="adm-checks-h">
          {s.checks.map((c) => {
            const mine = CHECKS[c.id];
            return (
              <li key={c.id} className={c.ok ? 'ok' : 'todo'} title={mine ? (c.ok ? mine.done(st, s.items) : mine.todo(st)) : c.hint}>
                <span className="mark" aria-hidden="true" />
                <b>{mine?.label ?? c.label}</b>
                <span className="hl-sr" data-sr>{c.ok ? ', ready. ' : ', not ready. '}</span>
                <span className="hint">{mine ? (c.ok ? mine.done(st, s.items) : mine.todo(st)) : c.hint}</span>
              </li>
            );
          })}
        </ul>
        </>}
        <GraphLine key={graphKey} />
        <p className="hl-adm-own">Your own property: in Apps, open SmartSnagFix and press Set up my own property.</p>
      </section>

      {s && <>
      <section className="hl-adm-sec" data-testid="local-rules" aria-labelledby="adm-rules-h">
        <h2 id="adm-rules-h">Rules</h2>
        <p className="hl-adm-state"><span>Rules: {st.rulesPack === 'custom' ? st.rulesApproval?.label : rulesFor(st.rulesPack).label}</span></p>
        {st.rulesDraft && <p className="hl-adm-wait">Draft waiting: <a href={st.rulesDraft.url} target="_blank" rel="noreferrer">{st.rulesDraft.label}</a></p>}
        <div className="hl-field hl-adm-draft">
          <label htmlFor="adm-country">Draft rules for another place</label>
          <div className="hl-row">
            <input id="adm-country" className="hl-input" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Oregon" aria-describedby="adm-country-help" />
            <button type="button" className="hl-btn" disabled={busy || country.trim().length < 2} onClick={draftRules}>Draft its rules</button>
            {st.rulesDraft && <button type="button" className="hl-btn primary" data-variant="primary" data-testid="rules-approve" disabled={busy || (!!rowsAsk && !!reasonsWhy(rowsAsk, reasons))} onClick={() => approveRules()}>{rowsAsk ? 'Approve with these reasons' : `Approve "${st.rulesDraft.label}"`}</button>}
          </div>
          {st.rulesDraft && rowsAsk && <RowReasons ask={rowsAsk} reasons={reasons} onChange={(k, v) => setReasons({ ...reasons, [k]: v })} />}
          {st.rulesDraft && rowsAsk && reasonsWhy(rowsAsk, reasons) && <span className="hl-why">{reasonsWhy(rowsAsk, reasons)}</span>}
          <span className="hl-field-help" id="adm-country-help">The draft is a cited Confluence page. The approving engineer approves it before any due date changes.</span>
        </div>
        <Notice msg={rulesMsg}>
          {rulesMsg?.url && <> <a href={rulesMsg.url} target="_blank" rel="noreferrer">Open the page</a></>}
          {rulesMsg?.override && <div className="hl-msg-override"><button type="button" className="hl-btn" onClick={() => approveRules(true)}>Continue as the approver (one-person mode)</button></div>}
        </Notice>
      </section>

      {s && <People people={s.people ?? []} roleMap={st.roleMap ?? {}} onSaved={load} />}
      <MaterialsPolicyCard ownProperty={!!st.property} />

      {/* Plumbing a judge or a new admin does not need on day one: folded under one plain heading. */}
      <details className="hl-adm-sec hl-adm-fold" data-testid="connections">
        <summary><h2>Connections</h2></summary>
        <WhatsAppConnect setMsg={setWaMsg} title="WhatsApp for contractors" level={3} />
        <Notice msg={waMsg} />
      </details>

      <details className="hl-adm-sec hl-adm-fold">
        <summary><h2>Advanced settings</h2></summary>
        <div className="hl-set-grid three">
          <div className="hl-field">
            <label htmlFor="pk">Jira project key</label>
            <input id="pk" className="hl-input" value={form.projectKey} aria-invalid={keyBad} aria-describedby={keyBad ? 'pk-err' : undefined} onChange={(e) => setForm({ ...form, projectKey: e.target.value.toUpperCase() })} placeholder="HL" />
            {keyBad && <span className="hl-field-err" id="pk-err">Letters and digits, starting with a letter, like HL.</span>}
          </div>
          <div className="hl-field"><label htmlFor="sk">Confluence space key</label><input id="sk" className="hl-input" value={form.spaceKey} onChange={(e) => setForm({ ...form, spaceKey: e.target.value })} placeholder="DD" /></div>
          <div className="hl-field"><label htmlFor="it">Work type</label><input id="it" className="hl-input" value={form.issueTypeName} onChange={(e) => setForm({ ...form, issueTypeName: e.target.value })} /></div>
        </div>
        <div className="hl-field">
          <label htmlFor="cm">Portal contractors (accountId = company)</label>
          <textarea id="cm" className="hl-input" rows={2} value={form.companies} aria-invalid={badLine >= 0} aria-describedby={badLine >= 0 ? 'cm-err' : undefined} onChange={(e) => setForm({ ...form, companies: e.target.value })} placeholder="5b10ac8d82e05b22cc7d4ef5 = AquaSeal Contractors" />
          {badLine >= 0 && <span className="hl-field-err" id="cm-err">Line {badLine + 1} needs the form accountId = company.</span>}
        </div>
        <label className="hl-set-check">
          <input type="checkbox" checked={form.demoMode} onChange={(e) => setForm({ ...form, demoMode: e.target.checked })} />
          One-person mode (one person plays every role; the duty refusal still shows first)
        </label>
        {s.demoToolsAllowed !== false && form.demoMode && (
          <label className="hl-set-check">
            <input type="checkbox" data-testid="demo-tools-on" checked={form.demoTools} onChange={(e) => setForm({ ...form, demoTools: e.target.checked })} />
            Walkthrough tools on this site (buttons that put one item into each state of the walkthrough)
          </label>
        )}
        <div className="hl-set-actions">
          <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy || keyBad || badLine >= 0} onClick={saveAdvanced}>Save</button>
        </div>
        <Notice msg={advMsg} />
      </details>

      {s.demoTools && st.demoMode !== false && st.seededAt && (
        <details className="hl-adm-sec hl-adm-fold" data-testid="video-story" open>
          <summary><h2>Walkthrough tools</h2></summary>
          <h3 className="hl-adm-sub">Video story ({st.seedKeys?.[STORY_INDEX] ?? 'HL-10'})</h3>
          <p className="hl-adm-lead" id="story-help">For recording the walkthrough. Each button puts only this item, its bills and its crew counts into one state.</p>
          <div className="hl-adm-story" role="group" aria-describedby="story-help">
            {STORY.map((x) => <button key={x.id} type="button" className="hl-btn" data-testid={`video-story-${x.id}`} disabled={busy} onClick={() => videoStory(x.id)}>{x.label}</button>)}
          </div>
          <Notice msg={storyMsg} testId="video-story-msg" />
        </details>
      )}
      </>}
    </div>
  );
}
