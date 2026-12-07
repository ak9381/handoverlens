import { useCallback, useEffect, useState } from 'react';
import type { GateResult, Role, Missing, CauseClass } from '@app/core/types';
import { CAUSE_CLASSES, DISCIPLINES, ROLES } from '@app/core/types';
import { dueWords, fmtDate } from '@app/core/rera';
import { laneReason } from '@app/core/gate';
import { formatLimit } from '@app/core/procedure';
import type { SnagChain } from '@app/service/service';
import { askAgent, call, isForge } from './api';
import { preparePhoto } from './photo';
import { ErrorMsg, Spinner, StageLozenge, StateLozenge, fmtTime } from './ui';
import ContractorActions from './ContractorActions';

type Tab = 'chain' | 'cause' | 'plan' | 'record' | 'audit';
const ROLE_LABEL: Record<Role, string> = { qa: 'QA', contractor: 'Contractor', approver: 'Approver', witness: 'Witness' };
const TRADE: Record<string, string> = { plumbing: 'Plumbing', electrical: 'Electrical', architectural: 'Finishes', structural: 'Structure', mechanical: 'HVAC' };

function Cite({ m }: { m?: Missing['citation'] }) {
  if (!m) return null;
  const text = `${(m.pageTitle.replace('DemoDev ', '').match(/^[A-Z]{2}-[A-Z]{2}-\d+/) ?? [m.pageTitle])[0]} · step ${m.stepNo}`;
  return m.url ? (
    <a href={m.url} target="_blank" rel="noreferrer">
      {text}
    </a>
  ) : (
    <span title="Local copy (Confluence not connected)">{text}</span>
  );
}

function PhotoThumb({ photoKey }: { photoKey?: string }) {
  const [src, setSrc] = useState<string | undefined>();
  useEffect(() => {
    if (!photoKey || photoKey.startsWith('seed/')) return;
    call<{ dataUrl?: string }>('getPhoto', { photoKey }).then((r) => r.ok && setSrc(r.data.dataUrl));
  }, [photoKey]);
  if (!photoKey) return <span className="hl-photo">no photo</span>;
  if (src) return <img className="hl-photo" src={src} alt="Stage evidence" />;
  return <span className="hl-photo">{photoKey.startsWith('seed/') ? 'site photo' : '...'}</span>;
}

function GateBox({ gate, waitingOn, onGoto, onAsk, flash, closed, contractor }: { gate: GateResult; waitingOn: string; onGoto: (seq?: number) => void; onAsk: () => void; flash: boolean; closed?: string; contractor?: boolean }) {
  const first = gate.missing[0];
  const firstSeq = gate.missing.find((m) => m.seq)?.seq;
  const head = closed ?? gate.explanationText.split('\n')[0];
  const nextName = first ? (first.name ?? (first.code === 'RCA_NOT_CONFIRMED' ? (/no root cause/.test(first.why) ? 'Record the cause' : 'Confirm the cause') : first.code === 'PLAN_NOT_APPROVED' ? 'Approve the fix plan' : 'Sign off')) : '';
  return (
    <section className={`hl-gate ${gate.allowed || closed ? 'ok' : ''}`} aria-live="polite" data-testid="gate" style={flash ? { animation: 'hl-in 0.25s' } : undefined}>
      <h3>{head}</h3>
      {!closed && <p className="hl-gate-next">{gate.allowed ? `Next: ${waitingOn}` : first?.code === 'CLAIM_NOT_REVIEWED' ? `Next: check the claim on step ${first.seq} · waiting on QA` : `Next: ${first?.seq && first.stepId !== 'QUICK#1' ? `step ${first.seq}, ` : ''}${nextName.toLowerCase()} · waiting on ${waitingOn.replace(/:.*/, '')}`}</p>}
      {!gate.allowed && !closed && first?.citation && <p className="hl-gate-cite">From <Cite m={first.citation} /></p>}
      {!closed && (
        <div className="hl-row" style={{ marginTop: 8 }}>
          {!gate.allowed && firstSeq && first?.stepId !== 'QUICK#1' && first?.code !== 'CLAIM_NOT_REVIEWED' && !gate.missing.some((m) => m.code === 'PLAN_NOT_APPROVED') && <button className="hl-btn" onClick={() => onGoto(firstSeq)}>Go to step {firstSeq}</button>}
          {!contractor && <button className="hl-btn subtle" onClick={onAsk}>Ask Holdpoint</button>}
        </div>
      )}
    </section>
  );
}

type AgentReply = { title: string; body: React.ReactNode } | null;

export default function Chain({ issueKey, onChanged, compact, roles = ROLES, defaultTab = 'chain', hideRoles }: { issueKey: string; onChanged?: () => void; compact?: boolean; roles?: Role[]; defaultTab?: Tab; hideRoles?: boolean }) {
  const [data, setData] = useState<SnagChain | null>(null);
  const [err, setErr] = useState<string | null>(null);
  type Override = { name: string; payload: any; success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string }) };
  const [msg, setMsg] = useState<{ kind: 'error' | 'success' | 'info' | 'warning'; text: string; override?: Override } | null>(null);
  const [tab, setTab] = useState<Tab>(defaultTab);
  useEffect(() => {
    if (data?.snag.lane === 'quick') setTab('audit');
  }, [data?.snag.lane]);
  const [busy, setBusy] = useState(false);
  const [agent, setAgent] = useState<AgentReply>(null);
  const [flash, setFlash] = useState(false);

  const load = useCallback(async () => {
    const r = await call<SnagChain>('getSnagChain', { issueKey });
    if (r.ok) {
      setData(r.data);
      setErr(null);
    } else setErr(r.error.message);
  }, [issueKey]);
  useEffect(() => {
    setData(null);
    setAgent(null);
    setMsg(null);
    load();
  }, [load]);

  const act = async (name: string, payload: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string })) => {
    setBusy(true);
    setMsg(null);
    const r = await call<any>(name, { issueKey, ...payload });
    setBusy(false);
    if (!r.ok) {
      // Demo mode: the real duty refusal first, then a labelled, logged way to continue as one person.
      const demo = (r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride;
      setMsg({ kind: 'error', text: r.error.message, ...(demo ? { override: { name, payload, success } } : {}) });
      if ((r.error.details as GateResult | undefined)?.missing) setFlash(true);
      await load();
      return null;
    }
    if (typeof success === 'function') setMsg(success(r.data));
    else if (success) setMsg({ kind: 'success', text: success });
    await load();
    onChanged?.();
    return r.data;
  };

  const setRole = async (role: Role) => {
    await call('setActingRole', { role, issueKey });
    setMsg(null);
    await load();
    onChanged?.();
  };

  if (err) return <ErrorMsg message={err} />;
  if (!data) return <Spinner />;
  const { snag, gate, viewer, plan, rca, stages, procedure, workorder } = data;
  const role = viewer?.role === 'tenant' ? undefined : viewer?.role;
  const done = snag.state === 'closed' || snag.state === 'signed' || snag.state === 'no_defect';

  const runAgent = async (job: 'propose' | 'explain' | 'payer' | 'report') => {
    const prompts = { propose: 'Propose a fix plan for this punch item', explain: "Why can't this punch item close?", payer: 'Who pays for this punch item?', report: 'Create the handover record for this punch item' };
    const res = await askAgent(`${prompts[job]} (${issueKey})`);
    if (res === 'opened') {
      setMsg({ kind: 'info', text: 'Opened Holdpoint in Rovo chat. Refresh this panel after it saves a proposal.' });
      return;
    }
    if (res === 'unavailable' && job === 'propose') {
      setMsg({ kind: 'warning', text: 'Rovo is not available on this site. Use "Load steps from method statement" instead.' });
      return;
    }
    // Mock mode (or Rovo off for explain): the same actions the agent calls, rendered as its reply.
    if (job === 'explain') {
      const r = await call<GateResult>(isForge ? 'requestClose' : 'explainBlock', { issueKey });
      if (r.ok)
        setAgent({
          title: "Why can't this punch item close?",
          body: (
            <>
              <p style={{ whiteSpace: 'pre-wrap' }}>{r.data.explanationText.split('\n')[0]}</p>
              <ol>
                {r.data.missing.filter((m) => m.seq).slice(0, 8).map((m, i) => (
                  <li key={i} value={m.seq}>
                    {m.name}: {m.why}. <Cite m={m.citation} />
                  </li>
                ))}
              </ol>
              <p>Next: the contractor records the next open step in the Record tab. Hold points need the QA witness.</p>
            </>
          ),
        });
      return;
    }
    if (job === 'propose') {
      setBusy(true);
      const found = await call<any>('findProcedure', { query: `${snag.rawText} ${snag.room}`, discipline: snag.discipline });
      const best = found.ok ? found.data.candidates[0] : undefined;
      if (!best) {
        setBusy(false);
        setAgent({ title: 'Propose a fix plan', body: <p>I couldn't find a DemoDev procedure for this defect. Ask the approving engineer to add a method statement page labelled punchwalk-procedure.</p> });
        return;
      }
      const proc = await call<any>('getProcedure', { pageId: best.pageId });
      const steps = proc.ok ? proc.data.procedure.steps : [];
      const cause: CauseClass = snag.discipline === 'electrical' ? 'design' : 'workmanship';
      const saved = await call<any>('saveProposal', { issueKey, pageId: best.pageId, stepIds: steps.filter((s: any) => s.required).map((s: any) => s.stepId).join(','), causeClass: cause, causeNote: `"${snag.rawText.slice(0, 80)}" matches ${best.procedureId} defect types (${best.defectTypes.slice(0, 2).join(', ')}).` });
      setBusy(false);
      setAgent({
        title: 'Propose a fix plan',
        body: (
          <>
            <p><b>Fit:</b> the punch item matches {best.title} defect types: {best.defectTypes.slice(0, 3).join('; ')}.</p>
            <p><b>Proposed cause:</b> {cause.replace('_', ' ')}. Collect first: {steps[0]?.evidence?.toLowerCase()}.</p>
            <p><b>Steps:</b></p>
            <ol>
              {steps.map((s: any) => (
                <li key={s.stepId}>
                  {s.name}{s.limit ? `, ${formatLimit(s.limit)}` : ''}{' '}
                  <Cite m={{ pageId: best.pageId, pageTitle: best.title, pageVersion: best.version, url: best.url, stepNo: s.stepNo, quote: s.name }} />
                </li>
              ))}
            </ol>
            <p>{saved.ok ? 'Saved as a proposal. The approving engineer must approve it.' : `Not saved: ${saved.error.message}`}</p>
          </>
        ),
      });
      await load();
      onChanged?.();
      return;
    }
    if (job === 'payer') {
      const r = await call<any>('draftPayer', { issueKey });
      setAgent({ title: 'Who pays?', body: r.ok ? <p>Basis: {r.data.basis}. Payer: {r.data.payer}. Rule: {r.data.explanation} This is a draft the approving engineer confirms. Indicative, not legal advice.</p> : <p>{r.error.message}</p> });
      await load();
    }
  };

  const nextStage = stages.find((s) => s.status === 'open' || s.status === 'rejected');
  const pending = stages.filter((s) => s.status === 'witness_pending');
  const conf = rca && rca.status === 'recorded' && viewer && rca.recordedBy === viewer.actorId;
  const proposedByMe = plan && viewer && plan.proposedBy === viewer.actorId;

  return (
    <div className="hl-chain" data-testid="chain">
      <div className="hl-spread">
        <div>
          <div className="hl-row">
            <h2>{snag.issueKey}</h2>
            <StateLozenge state={snag.state} />
            {snag.urgent && !done && <span className="hl-loz danger">Urgent</span>}

          </div>
          <div className="sub">
            {data.unit?.flat ? (/^\d/.test(data.unit.flat) ? `Unit ${data.unit.flat}` : data.unit.flat) : snag.unitId} · {snag.room} · {workorder ? workorder.contractorName : 'no contractor yet'}
            {' · '}<span className="hl-lane" data-testid="lane" title={snag.lane !== 'quick' && laneReason(String(snag.discipline), snag.rawText) ? `Proven because: “${laneReason(String(snag.discipline), snag.rawText)}”` : undefined}>{snag.lane === 'quick' ? 'Quick fix' : 'Proven repair'}</span>
            {(role === 'qa' || role === 'approver') && snag.state === 'raised' && !data.quickRecord && <LaneSwitch to={snag.lane === 'quick' ? 'proven' : 'quick'} busy={busy} act={act} />}
          </div>
          {data.due.stage === 'warranty' && data.cover.inside !== null && !done && (
            <div className={`sub ${data.cover.inside ? '' : 'hl-overdue'}`} data-testid="cover">
              {data.cover.inside ? `Inside ${data.cover.kind} cover (${data.cover.years} yr, to ${fmtDate(data.cover.ends, data.rules)})` : `Outside ${data.cover.kind} cover: it ended ${fmtDate(data.cover.ends, data.rules)}`}
            </div>
          )}
          {!done && (
            <div className={`sub ${data.due.overdue ? 'hl-overdue' : ''}`} data-testid="due" title={data.due.next ? `${data.due.next.label} (${data.due.next.source}). ${dueWords(data.due, data.rules)} ${fmtDate(data.due.dueAt, data.rules)}.` : undefined}>
              {data.due.overdue
                ? `Overdue ${-data.due.daysLeft} days`
                : data.due.next
                  ? `${data.due.next.label.replace(/ \(.*\)/, '')} by ${fmtDate(data.due.next.at, data.rules)} · ${data.due.next.source}`
                  : `${dueWords(data.due, data.rules)} ${fmtDate(data.due.dueAt, data.rules)}`}
            </div>
          )}
          {snag.source === 'tenant' && <span className="hl-loz information" style={{ marginTop: 4 }}>Reported by owner</span>}
        </div>
      </div>
      {viewer?.demoMode && roles.length > 1 && !hideRoles && (
        <div className="hl-row" style={{ marginTop: 10 }}>
          <span style={{ fontSize: 12, color: 'var(--hl-subtle)' }} title="Demo: one person plays every role. On a real site these are different people, and the same person is refused.">Demo · acting as</span>
          <div className="hl-roles" role="group" aria-label="Demo role">
            {roles.map((r) => (
              <button key={r} aria-pressed={role === r} onClick={() => setRole(r)}>
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="raw">{snag.rawText}</div>
      {(() => {
        const after = data.quickRecord?.photoKey ?? [...stages].reverse().find((x) => x.record?.photoKey)?.record?.photoKey;
        return snag.photoKey || after ? (
          <div className="hl-beforeafter" data-testid="before-after">
            {snag.photoKey && <figure><PhotoThumb photoKey={snag.photoKey} /><figcaption>Before</figcaption></figure>}
            {after && <figure><PhotoThumb photoKey={after} /><figcaption>{done ? 'After' : 'Latest'}</figcaption></figure>}
          </div>
        ) : null;
      })()}
      {snag.triage === 'pending' && <TriageBox data={data} role={role} busy={busy} act={act} />}
      {!snag.woId && !done && <AssignBox data={data} role={role} busy={busy} act={act} />}
      {data.due.stage === 'warranty' && !done && (snag.source === 'tenant' || snag.noticeAt) && (role === 'qa' || role === 'approver') && <NoticeBox data={data} role={role} busy={busy} act={act} />}
      {snag.accessRequest && !done && <div className="hl-notice">Access requested: {snag.accessRequest}</div>}
      {role === 'contractor' && !done && snag.woId && snag.state !== 'chain_complete' && (
        <ContractorActions busy={busy} onDispute={(reason) => act('disputeItem', { reason }, 'Sent back to the site team to re-route.')} onAccess={(when) => act('needAccess', { when }, 'Access requested.')} />
      )}
      {data.pageChanged && <div className="hl-msg warning">The method statement page changed since this plan was approved.</div>}

      <GateBox gate={gate} waitingOn={data.waitingOn} flash={flash} contractor={role === 'contractor'} closed={done ? `Closed${snag.signedAt ? ` ${new Date(snag.signedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}: verified by ${data.names[snag.signedBy ?? ''] ?? 'someone who did no work on it'}` : undefined} onAsk={() => runAgent(gate.allowed || done ? 'payer' : plan ? 'explain' : 'propose')} onGoto={() => setTab('record')} />
      {msg && (
        <div className={`hl-msg ${msg.kind}`} role="status">
          {msg.text}
          {msg.override && (
            <div style={{ marginTop: 8 }}>
              <button className="hl-btn" data-testid="demo-override" disabled={busy} onClick={() => act(msg.override!.name, { ...msg.override!.payload, demoOverride: true }, msg.override!.success)}>
                Demo only: continue as the {role ? ROLE_LABEL[role].toLowerCase() : 'next role'}
              </button>
              <div style={{ fontSize: 12, marginTop: 4 }}>Logged as a demo override. On a real site this needs a different person.</div>
            </div>
          )}
        </div>
      )}
      {agent && (
        <div className="hl-agent" data-testid="agent-reply">
          <div className="who"><i />Holdpoint agent <span style={{ fontWeight: 400, color: 'var(--hl-subtle)' }}>· {agent.title}{!isForge ? ' (local preview)' : ''}</span></div>
          {agent.body}
        </div>
      )}

      {(role === 'qa' || role === 'approver') && !done && stages.filter((x) => x.status === 'claim_pending').map((x) => <ClaimCard key={x.seq} stage={x} busy={busy} act={act} />)}
      {snag.lane === 'quick' && !done && <QuickFix data={data} role={role} busy={busy} act={act} />}
      {!done && (snag.state === 'chain_complete' || pending.length > 0) && <Checkers issueKey={snag.issueKey} />}
      <div className="hl-tabs" role="tablist">
        {(snag.lane === 'quick' ? (['audit'] as Tab[]) : (['chain', 'cause', 'plan', 'record', 'audit'] as Tab[])).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === 'chain' ? 'Steps' : t === 'audit' ? 'History' : t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      <div className="hl-tabpanel" role="tabpanel">
        {tab === 'chain' && (
          plan ? (
            <table className="hl-steps">
              <tbody>
                {stages.map((s) => (
                  <tr key={s.seq} className={nextStage?.seq === s.seq ? 'current' : ''}>
                    <td className="n">{s.seq}</td>
                    <td>
                      <div>{s.step?.name ?? s.stepId}</div>
                      <div className="hl-step-meta">
                        {s.step?.witness && <span className="hl-flag">Witness</span>}
                        {s.record ? <>{s.recordedByName} · {fmtTime(s.record.recordedAt)}</> : null}
                        {s.record?.reading !== undefined ? <> · {s.record.reading} {s.step?.limit?.unit ?? ''}</> : s.step?.limit ? <> · {formatLimit(s.step.limit)}</> : null}
                      </div>
                    </td>
                    <td className="st"><StageLozenge status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="hl-empty">No fix plan yet. Ask Holdpoint to propose one from the method statement (Plan tab).</div>
          )
        )}

        {tab === 'cause' && <CauseTab data={data} role={role} busy={busy} act={act} conf={!!conf} />}
        {tab === 'plan' && <PlanTab data={data} role={role} busy={busy} act={act} proposedByMe={!!proposedByMe} onAgent={() => runAgent('propose')} />}
        {tab === 'record' && <RecordTab data={data} role={role} busy={busy} act={act} nextStage={nextStage} pending={pending} />}
        {tab === 'audit' && (
          <div className="hl-audit">
            {data.audit.map((a) => (
              <div key={a.key}>
                <time>{fmtTime(a.at)}</time>
                <span>{(data.names[a.actor] ?? a.actor).replace(/ \((\w+)\)$/, (_m, r) => ` as ${r === 'qa' ? 'QA' : r[0].toUpperCase() + r.slice(1)}`)} · {a.action === 'demo_override' ? 'demo: played a second role (a real site refuses the same person)' : a.action.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {snag.lane !== 'quick' && (snag.state === 'closed' || data.payer) && (
        <div className="hl-card-box" style={{ marginTop: 14 }} data-testid="payer">
          <div className="hl-spread">
            <b>Who pays</b>
            {data.payer && <span className={`hl-loz ${data.payer.status === 'confirmed' ? 'success' : 'information'}`}>{data.payer.status}</span>}
          </div>
          {data.payer ? (
            <p style={{ margin: '6px 0' }}>
              {data.payer.payer} · {data.payer.payerKind.replace(/_/g, ' ')}. {data.payer.explanation} <span style={{ color: 'var(--hl-subtle)' }}>Indicative, not legal advice.</span>
            </p>
          ) : (
            <p style={{ margin: '6px 0' }}>No draft yet.</p>
          )}
          {data.payer?.status === 'draft' && role === 'approver' && (
            <button className="hl-btn primary" disabled={busy} onClick={() => act('reviewPayer', { decision: 'confirm' }, 'Who pays confirmed.')}>Confirm who pays</button>
          )}
        </div>
      )}

      <div className="hl-row" style={{ marginTop: 16, position: compact ? 'static' : 'sticky', bottom: 0, background: 'var(--hl-surface)', padding: '10px 0', borderTop: '1px solid var(--hl-border)' }}>
        {!done && role !== 'contractor' && (
          <button
            className={`hl-btn ${gate.allowed && role === 'witness' ? 'primary' : ''}`}
            disabled={busy || !gate.allowed || role !== 'witness'}
            data-testid="close-snag"
            title={!gate.allowed ? gate.explanationText.split('\n')[0] : role !== 'witness' ? 'Someone who did none of the work signs it off.' : undefined}
            onClick={() => act('signAndClose', {}, (d: { jiraMoved?: boolean; reportUrl?: string }) => ({ kind: 'success', text: `Signed and closed.${d.jiraMoved ? ' Jira moved to Done.' : ''}${d.reportUrl ? ' Handover record written to Confluence.' : ''}` }))}
          >
            {gate.allowed ? (role === 'witness' ? (snag.lane === 'quick' ? 'Verify and close' : 'Sign and close') : 'Ready for sign-off') : 'Close'}
          </button>
        )}
        {snag.state === 'closed' && <HandoverLink issueKey={issueKey} />}

      </div>
    </div>
  );
}

function HandoverLink({ issueKey }: { issueKey: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [m, setM] = useState<string | null>(null);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="hl-btn">Open handover record</a>
  ) : (
    <>
      <button
        className="hl-btn"
        onClick={async () => {
          const r = await call<any>('createHandoverReport', { issueKey });
          if (r.ok) setUrl(r.data.url);
          else setM(r.error.message);
        }}
      >
        Handover record
      </button>
      {m && <span style={{ fontSize: 12, color: 'var(--hl-open-text)' }}>{m}</span>}
    </>
  );
}

function TriageBox({ data, role, busy, act }: TabProps) {
  const { snag, unit } = data;
  const [discipline, setDiscipline] = useState(String(snag.discipline));
  const [room, setRoom] = useState(snag.room);
  const [reason, setReason] = useState('');
  return (
    <section className="hl-card-box hl-triage" data-testid="triage">
      <div className="hl-spread">
        <b>Owner report · check it</b>
      </div>
      {snag.photoKey && <div style={{ margin: '8px 0' }}><PhotoThumb photoKey={snag.photoKey} /></div>}
      {role === 'qa' ? (
        <>
          <div className="hl-picker">
            <div className="hl-field">
              <label htmlFor="tri-d">Trade</label>
              <select id="tri-d" className="hl-select" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
                {DISCIPLINES.map((d) => <option key={d} value={d}>{TRADE[d]}</option>)}
              </select>
            </div>
            <div className="hl-field">
              <label htmlFor="tri-r">Room</label>
              <select id="tri-r" className="hl-select" value={room} onChange={(e) => setRoom(e.target.value)}>
                {!room && <option value="">Owner didn't say</option>}
                {(unit?.rooms ?? [snag.room]).map((r) => <option key={r}>{r}</option>)}
              </select>
            </div>
          </div>
          <div className="hl-row">
            <button className="hl-btn primary" disabled={busy || !room} onClick={() => act('triageSnag', { decision: 'accept', discipline, room }, 'Accepted.')}>Accept</button>
            <input className="hl-input" style={{ flex: 1, minWidth: 160 }} placeholder="Reason (the owner sees it)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for rejecting" list="hl-reject-reasons" />
            <datalist id="hl-reject-reasons">
              <option value="Homeowner maintenance, not a defect in the work." />
              <option value="Outside the warranty period for this kind of work." />
              <option value="Damage after handover, not covered." />
              <option value="Checked on site: no defect found." />
            </datalist>
            <button className="hl-btn" disabled={busy} onClick={() => act('triageSnag', { decision: 'reject', reason }, 'Marked as not a defect. The owner sees your reason.')}>Not a defect</button>
          </div>
        </>
      ) : (
        <div className="hl-empty" style={{ padding: 8 }}>QA triages owner reports. Switch to QA.</div>
      )}
    </section>
  );
}

type TabProps = { data: SnagChain; role?: Role; busy: boolean; act: (name: string, p: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string })) => Promise<any> };

function usePhoto(issueKey: string) {
  const [photo, setPhoto] = useState<{ photoKey: string; sha: string; preview: string } | null>(null);
  const [perr, setPerr] = useState<string | null>(null);
  const onFile = async (f?: File | null) => {
    setPerr(null);
    if (!f) return;
    try {
      const p = await preparePhoto(f);
      const r = await call<{ photoKey: string; sha: string }>('uploadPhoto', { issueKey, dataUrl: p.dataUrl, sha: p.sha });
      if (r.ok) setPhoto({ photoKey: r.data.photoKey, sha: r.data.sha, preview: p.dataUrl });
      else setPerr(r.error.message);
    } catch (e) {
      setPerr('That file could not be read as a photo.');
    }
  };
  return { photo, setPhoto, perr, onFile };
}

function CauseTab({ data, role, busy, act, conf }: TabProps & { conf: boolean }) {
  const { snag, rca } = data;
  const [method, setMethod] = useState('moisture reading');
  const [cause, setCause] = useState<CauseClass>('workmanship');
  const [wo, setWo] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const { photo, perr, onFile } = usePhoto(snag.issueKey);
  const canRecord = role === 'contractor' && snag.state === 'raised';
  return (
    <div>
      {rca && rca.status !== 'returned' && (
        <div className="hl-card-box">
          <div className="hl-spread"><b>Root cause: {rca.causeClass.replace('_', ' ')}</b><span className={`hl-loz ${rca.status === 'confirmed' ? 'success' : 'default'}`}>{rca.status}</span></div>
          <p style={{ margin: '6px 0' }}>{rca.note}</p>
          <div style={{ fontSize: 12, color: 'var(--hl-subtle)' }}>
            Method: {rca.method} · recorded by {data.names[rca.recordedBy]} {rca.confirmedBy ? `· confirmed by ${data.names[rca.confirmedBy]}` : ''}
          </div>
          {rca.status === 'recorded' && (
            <div className="hl-row" style={{ marginTop: 10 }}>
              {role === 'qa' && (
                <>
                  <button className="hl-btn primary" disabled={busy} onClick={() => act('reviewRca', { decision: 'confirm' }, 'Cause confirmed.')}>Confirm cause</button>
                  <input className="hl-input" style={{ maxWidth: 220 }} placeholder="Reason to return" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <button className="hl-btn" disabled={busy} onClick={() => act('reviewRca', { decision: 'return', reason }, 'Returned to the contractor.')}>Return</button>
                </>
              )}
              {conf && (
                <>
                  <button className="hl-btn" disabled onClick={() => act('reviewRca', { decision: 'confirm' })}>Confirm cause</button>
                  <span style={{ fontSize: 12, color: 'var(--hl-open-text)' }}>You recorded this cause, so someone else has to confirm it.</span>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {rca?.status === 'returned' && <div className="hl-msg warning">Cause returned: {rca.returnReason}</div>}
      {canRecord ? (
        <div className="hl-card-box">
          <b>Record root cause</b>
          <div className="hl-field" style={{ marginTop: 8 }}>
            <label htmlFor="m">How you found it</label>
            <input id="m" className="hl-input" value={method} onChange={(e) => setMethod(e.target.value)} />
          </div>
          <div className="hl-field">
            <label htmlFor="c">Cause class</label>
            <select id="c" className="hl-select" value={cause} onChange={(e) => setCause(e.target.value as CauseClass)}>
              {CAUSE_CLASSES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
            </select>
          </div>
          {cause === 'other_trade' && (
            <div className="hl-field">
              <label htmlFor="wo">Work order that caused it</label>
              <select id="wo" className="hl-select" value={wo} onChange={(e) => setWo(e.target.value)}>
                <option value="">Pick a work order</option>
                {data.workorders.map((w) => <option key={w.woId} value={w.woId}>{w.woId} {w.contractorName} ({w.trade})</option>)}
              </select>
            </div>
          )}
          <div className="hl-field">
            <label htmlFor="n">Note</label>
            <textarea id="n" className="hl-textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you found and where" />
          </div>
          <div className="hl-field">
            <label className="hl-btn" style={{ justifySelf: 'start' }}>
              {photo ? 'Retake photo' : 'Take photo'}
              <input id="ph" type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {photo && <img className="hl-photo" src={photo.preview} alt="Evidence" />}
            {perr && <ErrorMsg message={perr} />}
          </div>
          <button className="hl-btn primary" disabled={busy} onClick={() => act('recordRca', { method, causeClass: cause, causedByWo: wo || undefined, note, photoKey: photo?.photoKey, photoSha: photo?.sha }, 'Cause recorded. QA confirms it next.')}>Record cause</button>
        </div>
      ) : (
        !rca && <div className="hl-empty">{role === 'contractor' ? 'The cause can be recorded while the punch item is raised.' : "The contractor's engineer records the root cause here."}</div>
      )}
    </div>
  );
}

function PlanTab({ data, role, busy, act, proposedByMe, onAgent }: TabProps & { proposedByMe: boolean; onAgent: () => void }) {
  const { plan, procedure } = data;
  const [removals, setRemovals] = useState<Record<number, string>>({});
  if (!plan || plan.status === 'returned') {
    return (
      <div className="hl-empty">
        <p>{plan?.status === 'returned' ? 'The plan was returned. Propose a new one.' : 'No fix plan yet.'}</p>
        <div className="hl-row" style={{ justifyContent: 'center' }}>
          <button className="hl-btn primary" disabled={busy} onClick={onAgent}>Ask Holdpoint to propose</button>
          <button className="hl-btn" disabled={busy} onClick={() => act('proposeFromProcedure', {}, 'Plan loaded from the method statement as a proposal.')}>Load steps from method statement</button>
        </div>
      </div>
    );
  }
  const steps = new Map((procedure?.steps ?? []).map((s) => [s.stepId, s]));
  return (
    <div>
      <div className="hl-card-box">
        <div className="hl-spread">
          <b>
            {procedure?.url ? <a href={procedure.url} target="_blank" rel="noreferrer">{procedure.title}</a> : procedure?.title ?? plan.procedureId}
          </b>
          <span className={`hl-loz ${plan.status === 'approved' ? 'success' : 'information'}`}>{plan.status === 'approved' ? 'Approved' : 'Proposed'}</span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--hl-subtle)', marginTop: 4 }}>
          Page version {plan.pageVersion} · proposed by {data.names[plan.proposedBy]}
          {plan.proposalSource === 'agent' ? ' via Holdpoint agent' : ''}
          {plan.approvedBy ? ` · approved by ${data.names[plan.approvedBy]}` : ''}
          {plan.proposedCause ? ` · proposed cause ${plan.proposedCause.replace('_', ' ')}` : ''}
        </div>
        {plan.agentNote && <p style={{ margin: '6px 0 0' }}>{plan.agentNote}</p>}
      </div>
      <table className="hl-steps">
        <thead><tr><th>#</th><th>Step</th><th>Limit</th>{plan.status === 'proposed' && role === 'approver' && <th>Remove</th>}</tr></thead>
        <tbody>
          {plan.stages.map((st) => {
            const s = steps.get(st.stepId);
            return (
              <tr key={st.seq} style={st.removed ? { opacity: 0.5 } : undefined}>
                <td>{st.seq}</td>
                <td>
                  {s?.name ?? st.stepId}
                  <div>
                    {s?.required && <span className="hl-flag">Required</span>}
                    {s?.beforeClosing && <span className="hl-flag">Before closing</span>}
                    {s?.witness && <span className="hl-flag">Witness</span>}
                    <span className="hl-flag">{st.stepId}</span>
                  </div>
                </td>
                <td>{s?.limit ? formatLimit(s.limit) : ''}</td>
                {plan.status === 'proposed' && role === 'approver' && (
                  <td>
                    <input type="checkbox" aria-label={`Remove step ${st.seq}`} checked={removals[st.seq] !== undefined} onChange={(e) => setRemovals((r) => { const n = { ...r }; if (e.target.checked) n[st.seq] = 'not needed for this punch item'; else delete n[st.seq]; return n; })} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {plan.status === 'proposed' && (
        <div className="hl-row" style={{ marginTop: 12 }}>
          {role === 'approver' && !proposedByMe && (
            <>
              <button className="hl-btn primary" disabled={busy} onClick={() => act('reviewPlan', { decision: 'approve', removals: Object.entries(removals).map(([seq, reason]) => ({ seq: Number(seq), reason })) }, 'Plan approved. Step 1 is open for the contractor.')}>
                {Object.keys(removals).length ? `Approve without ${Object.keys(removals).length} step(s)` : 'Approve plan'}
              </button>
              <button className="hl-btn" disabled={busy} onClick={() => act('reviewPlan', { decision: 'return' }, 'Plan returned.')}>Return</button>
            </>
          )}
          {proposedByMe && (
            <>
              <button className="hl-btn" disabled>Approve plan</button>
              <span style={{ fontSize: 12, color: 'var(--hl-open-text)' }}>You proposed this plan, so a different engineer has to approve it.</span>
            </>
          )}
          {data.snag.state !== 'rca_confirmed' && <span style={{ fontSize: 12, color: 'var(--hl-subtle)' }}>Approval needs a confirmed root cause first.</span>}
        </div>
      )}
    </div>
  );
}

/** "Claimed 5 crew, allowance 2" -> "Claimed 5 crew · allowance 2" */
const claimLine = (reason?: string) => (reason ?? '').replace(/, allowance/g, ' · allowance');

/** One flagged claim for the engineer: the step photo, a reason, accept or send back. */
function ClaimCard({ stage, busy, act }: { stage: SnagChain['stages'][number]; busy: boolean; act: TabProps['act'] }) {
  const [reason, setReason] = useState('');
  const short = reason.trim().length < 3;
  return (
    <section className="hl-card-box" data-testid={`claim-${stage.seq}`} style={{ marginTop: 10 }}>
      <b>Step {stage.seq} · {claimLine(stage.record?.claimReason)}</b>
      <div className="hl-row" style={{ margin: '8px 0' }}>
        <PhotoThumb photoKey={stage.record?.photoKey} />
        <input className="hl-input" style={{ flex: 1, minWidth: 160 }} placeholder="Reason" aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="hl-row">
        <button className="hl-btn primary" disabled={busy || short} onClick={() => act('reviewClaim', { seq: stage.seq, decision: 'accept', reason }, `Claim on step ${stage.seq} accepted.`)}>Accept</button>
        <button className="hl-btn" disabled={busy || short} onClick={() => act('reviewClaim', { seq: stage.seq, decision: 'send_back', reason }, `Step ${stage.seq} sent back to the contractor.`)}>Send back</button>
      </div>
    </section>
  );
}

function RecordTab({ data, role, busy, act, nextStage, pending }: TabProps & { nextStage?: SnagChain['stages'][number]; pending: SnagChain['stages'] }) {
  const { snag } = data;
  const [reading, setReading] = useState('');
  const [room, setRoom] = useState(snag.room);
  const [note, setNote] = useState('');
  const { photo, setPhoto, perr, onFile } = usePhoto(snag.issueKey);
  const [reason, setReason] = useState('');
  const [crew, setCrew] = useState('');
  const [mat, setMat] = useState('');
  const rooms = data.unit?.rooms ?? [snag.room];
  const recorded = data.stages.filter((s) => s.record);
  const claims = data.stages.filter((s) => s.status === 'claim_pending');
  const allow = nextStage?.step;
  const needs = (allow?.crewMax !== undefined && crew === '') || (!!allow?.material && mat === '');
  return (
    <div>
      {role === 'contractor' && nextStage && (
        <div className="hl-card-box" data-testid="record-form">
          <div className="hl-spread">
            <b>Stage {nextStage.seq}: {nextStage.step?.name}</b>
            <StageLozenge status={nextStage.status} />
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--hl-subtle)', margin: '4px 0 10px' }}>
            Evidence: {nextStage.step?.evidence}
            {nextStage.step?.limit ? ` · limit ${formatLimit(nextStage.step.limit)}` : ''}
            {nextStage.step?.witness ? ' · hold point: the QA witness signs it' : ''}
          </div>
          <div className="hl-field">
            <label className="hl-btn" style={{ justifySelf: 'start' }}>
              {photo ? 'Retake photo' : 'Take photo'}
              <input id="sp" type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {photo && <img className="hl-photo" src={photo.preview} alt="Step photo" />}
            {perr && <ErrorMsg message={perr} />}
          </div>
          <div className="hl-field">
            <label htmlFor="pr">Photo taken in</label>
            <select id="pr" className="hl-select" value={room} onChange={(e) => setRoom(e.target.value)}>
              {rooms.map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          {nextStage.record?.claimDecision === 'sent_back' && <div className="hl-msg warning">Claim sent back: {nextStage.record.claimNote}</div>}
          {allow?.crewMax !== undefined && (
            <div className="hl-field">
              <label htmlFor="crew">Crew on this step</label>
              <input id="crew" className="hl-input" inputMode="numeric" value={crew} onChange={(e) => setCrew(e.target.value)} aria-describedby="crew-h" />
              <span id="crew-h" className="hl-helper">allowance {allow.crewMax}</span>
            </div>
          )}
          {allow?.material && (
            <div className="hl-field">
              <label htmlFor="mat">{allow.material.name} used ({allow.material.unit})</label>
              <input id="mat" className="hl-input" inputMode="decimal" value={mat} onChange={(e) => setMat(e.target.value)} aria-describedby="mat-h" />
              <span id="mat-h" className="hl-helper">allowance {allow.material.max} {allow.material.unit}</span>
            </div>
          )}
          {nextStage.step?.kind === 'test' && (
            <div className="hl-field">
              <label htmlFor="rd">Reading ({nextStage.step.limit?.unit})</label>
              <input id="rd" className="hl-input" inputMode="decimal" value={reading} onChange={(e) => setReading(e.target.value)} placeholder={nextStage.step.limit ? formatLimit(nextStage.step.limit) : ''} />
            </div>
          )}
          <div className="hl-field">
            <label htmlFor="nt">Note (optional)</label>
            <input id="nt" className="hl-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button
            className="hl-btn primary"
            disabled={busy || !photo || needs}
            onClick={async () => {
              const seq = nextStage.seq;
              const lim = nextStage.step?.limit ? formatLimit(nextStage.step.limit) : '';
              const claim = { ...(crew !== '' ? { crew: Number(crew) } : {}), ...(mat !== '' ? { materialQty: Number(mat) } : {}) };
              const r = await act('recordStage', { seq, photoKey: photo?.photoKey, photoSha: photo?.sha, pinRoom: room, reading: reading === '' ? undefined : Number(reading), note: note || undefined, ...claim }, (d: { status: string; claim?: string }) =>
                d.claim
                  ? { kind: 'warning', text: `Step ${seq} recorded. ${claimLine(d.claim)}: waiting on the engineer to check your claim.` }
                  : d.status === 'rejected'
                  ? { kind: 'error', text: room !== snag.room ? `Step ${seq} rejected: the photo was taken in ${room}, not ${snag.room}. Record it again.` : `Step ${seq} rejected: reading ${reading} is outside the limit ${lim}. Fix it and record again.` }
                  : d.status === 'witness_pending'
                    ? { kind: 'success', text: `Step ${seq} recorded. It is a hold point, so it now waits for the witness.` }
                    : { kind: 'success', text: `Step ${seq} recorded and checked.` },
              );
              if (r) {
                setPhoto(null);
                setReading('');
                setNote('');
                setCrew('');
                setMat('');
              }
            }}
          >
            Record step
          </button>
        </div>
      )}
      {role === 'contractor' && claims.map((c) => (
        <div key={c.seq} className="hl-notice" data-testid={`my-claim-${c.seq}`}>Step {c.seq} · {claimLine(c.record?.claimReason)}. Waiting on the engineer to check your claim.</div>
      ))}
      {role === 'contractor' && !nextStage && <div className="hl-empty">{data.plan?.status === 'approved' ? 'Every stage is recorded. Hold points wait for the witness.' : 'Stages unlock once the plan is approved.'}</div>}
      {role === 'witness' && (
        pending.length ? (
          pending.map((s) => (
            <div className="hl-card-box" key={s.seq} data-testid={`witness-${s.seq}`}>
              <div className="hl-spread"><b>Stage {s.seq}: {s.step?.name}</b><StageLozenge status={s.status} /></div>
              <div className="hl-row" style={{ margin: '8px 0' }}>
                <PhotoThumb photoKey={s.record?.photoKey} />
                <span style={{ fontSize: 12.5 }}>
                  Recorded by {s.recordedByName} · reading {s.record?.reading} {s.step?.limit?.unit} (limit {formatLimit(s.step?.limit ?? null)})
                </span>
              </div>
              <div className="hl-row">
                <button className="hl-btn primary" disabled={busy} onClick={() => act('witnessStage', { seq: s.seq, decision: 'witnessed' }, `Step ${s.seq} witnessed.`)}>Witness</button>
                <input className="hl-input" style={{ maxWidth: 200 }} placeholder="Reason to reject" value={reason} onChange={(e) => setReason(e.target.value)} />
                <button className="hl-btn" disabled={busy} onClick={() => act('witnessStage', { seq: s.seq, decision: 'rejected', reason }, `Step ${s.seq} rejected.`)}>Reject</button>
              </div>
            </div>
          ))
        ) : (
          <div className="hl-empty">No hold points waiting for you.</div>
        )
      )}
      {(role === 'qa' || role === 'approver') && <div className="hl-empty">The contractor records stages and the witness signs hold points. Switch role to try it.</div>}
      {recorded.length > 0 && (
        <>
          <span className="hl-label">Recorded</span>
          {recorded.map((s) => (
            <div key={s.seq} className="hl-row" style={{ padding: '6px 0', borderBottom: '1px solid var(--hl-border)' }}>
              <PhotoThumb photoKey={s.record?.photoKey} />
              <span style={{ flex: 1 }}>{s.seq}. {s.step?.name}</span>
              <StageLozenge status={s.status} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/** Quick fix: the contractor's after photo; then someone who didn't take it verifies (Sign) or sends it back. */
function QuickFix({ data, role, busy, act }: TabProps) {
  const { snag } = data;
  const { photo, setPhoto, perr, onFile } = usePhoto(snag.issueKey);
  const [reason, setReason] = useState('');
  const r = data.quickRecord;
  if (snag.state === 'chain_complete') {
    return (
      <div className="hl-card-box" data-testid="quick-check">
        <b>After photo</b>
        <div style={{ margin: '8px 0' }}><PhotoThumb photoKey={r?.photoKey} /></div>
        {role === 'qa' || role === 'witness' ? (
          <>
            <p className="hl-hint">Looks fixed? Verify and close below. Not fixed? Say why and send it back.</p>
            <div className="hl-row">
              <input className="hl-input" style={{ flex: 1 }} placeholder="Why it's not fixed" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="hl-btn" data-testid="quick-reject" disabled={busy || reason.trim().length < 3} onClick={() => act('rejectQuickFix', { reason }, (d: { lane: string }) => ({ kind: 'warning', text: d.lane === 'proven' ? 'Sent back as a proven repair: your procedure applies now.' : 'Sent back to the contractor with your reason.' }))}>Send back</button>
            </div>
          </>
        ) : null}
      </div>
    );
  }
  return (
    <div className="hl-card-box" data-testid="quick-fix">
      <b>After photo</b>
      {r?.witnessDecision === 'rejected' && <div className="hl-msg warning">Sent back: {r.note}</div>}
      {role === 'contractor' ? (
        <>
          <div className="hl-row" style={{ margin: '8px 0' }}>
            <label className="hl-btn">
              {photo ? 'Retake photo' : 'Take photo'}
              <input type="file" accept="image/*" capture="environment" hidden data-testid="quick-file" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            {photo && <img className="hl-photo" src={photo.preview} alt="After" />}
          </div>
          {perr && <div className="hl-msg error">{perr}</div>}
          <button className="hl-btn primary" data-testid="quick-save" disabled={busy || !photo} onClick={async () => { const d = await act('recordStage', { seq: 1, photoKey: photo!.photoKey }, 'After photo sent. QA checks it next.'); if (d) setPhoto(null); }}>Save after photo</button>
        </>
      ) : (
        <p className="hl-hint">The contractor takes an after photo when it's fixed.</p>
      )}
    </div>
  );
}

function AssignBox({ data, role, busy, act }: TabProps) {
  const [wo, setWo] = useState('');
  const options = data.workorders.filter((w) => w.discipline === data.snag.discipline);
  const list = options.length ? options : data.workorders;
  return (
    <div className="hl-card-box" data-testid="assign">
      <b>No contractor covers this yet</b>
      {role === 'qa' || role === 'approver' ? (
        list.length ? (
          <div className="hl-row" style={{ marginTop: 8 }}>
            <select className="hl-select" style={{ flex: 1 }} value={wo} onChange={(e) => setWo(e.target.value)}>
              <option value="">Pick a contractor</option>
              {list.map((w) => <option key={w.woId} value={w.woId}>{w.contractorName} · {w.trade}</option>)}
            </select>
            <button className="hl-btn primary" disabled={busy || !wo} onClick={() => act('assignContractor', { woId: wo }, 'Contractor assigned.')}>Assign</button>
          </div>
        ) : (
          <p className="hl-hint">Add contractors in Settings first.</p>
        )
      ) : (
        <p className="hl-hint">QA picks one.</p>
      )}
    </div>
  );
}

/** An owner's report is not a statutory notice. QA records the formal notice, the offer and the acceptance. */
function NoticeBox({ data, busy, act }: TabProps) {
  const { snag } = data;
  const [date, setDate] = useState('');
  const step: { field: 'notice' | 'offer' | 'accepted'; label: string } | null = !snag.noticeAt
    ? { field: 'notice', label: 'Formal notice received on' }
    : !snag.offerAt
      ? { field: 'offer', label: 'Written offer sent on' }
      : !snag.acceptedAt
        ? { field: 'accepted', label: 'Owner accepted on' }
        : null;
  const done = [snag.noticeAt && `Notice received ${fmtDate(snag.noticeAt, data.rules)}`, snag.offerAt && `offer ${fmtDate(snag.offerAt, data.rules)}`, snag.acceptedAt && `accepted ${fmtDate(snag.acceptedAt, data.rules)}`].filter(Boolean).join(' · ');
  return (
    <div className="hl-row hl-notice" data-testid="notice">
      {done && <span>{done}</span>}
      {step && (
        <>
          <span>{step.label}</span>
          <input type="date" className="hl-input" style={{ width: 150 }} value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="hl-btn" disabled={busy || !date} onClick={async () => { await act('setNotice', { date, field: step.field }, 'Saved.'); setDate(''); }}>Save</button>
        </>
      )}
    </div>
  );
}

/** People who could check it and did none of the work (Teamwork Graph teammates, then the project). A suggestion only. */
function Checkers({ issueKey }: { issueKey: string }) {
  const [list, setList] = useState<{ accountId: string; name: string; why: string }[]>([]);
  useEffect(() => {
    call<{ people: { accountId: string; name: string; why: string }[] }>('suggestChecker', { issueKey }).then((r) => r.ok && setList(r.data.people));
  }, [issueKey]);
  if (!list.length) return null;
  return <div className="hl-notice" data-testid="checkers">Who can check it: {list.map((p) => `${p.name} (${p.why})`).join(', ')}. Not anyone who worked on it.</div>;
}

function LaneSwitch({ to, busy, act }: { to: 'quick' | 'proven'; busy: boolean; act: TabProps['act'] }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  if (!open) return <button className="hl-btn subtle" data-testid="lane-switch" onClick={() => setOpen(true)}>Make it a {to === 'quick' ? 'quick fix' : 'proven repair'}</button>;
  return (
    <span className="hl-row" style={{ display: 'inline-flex', marginLeft: 6 }}>
      <input className="hl-input" style={{ width: 180 }} autoFocus placeholder="Why?" value={why} onChange={(e) => setWhy(e.target.value)} />
      <button className="hl-btn" disabled={busy || why.trim().length < 3} onClick={async () => { await act('setLane', { lane: to, reason: why }, 'Lane changed.'); setOpen(false); }}>Save</button>
    </span>
  );
}
