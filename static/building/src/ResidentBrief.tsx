// QA's triage of a resident request: the rules' draft with the reason for each field (a rule check, no AI), and
// Rovo's proposed changes, each accepted or rejected by QA. Nothing on the punch item changes until a person accepts.
import { useEffect, useState } from 'react';
import type { ResidentBrief, TriageChange } from '@app/core/residentBrief';
import { TRADE_NAMES } from '@app/core/scope';
import { askAgent, call, isForge } from './api';
import { draftSource } from './words';
import { Icon } from './icons';

type Act = (name: string, p: any, success?: string) => Promise<any>;

const FIELD: Record<TriageChange['field'], string> = { room: 'Room', trade: 'Trade', urgent: 'Urgent' };
const shown = (field: TriageChange['field'], v: string) => (field === 'trade' ? TRADE_NAMES[v] ?? v : field === 'urgent' ? (v === 'yes' ? 'Yes' : 'No') : v || 'Not given');

/**
 * The local preview has no Rovo, so one rule stands in for its reading (water near a light or outlet is urgent) and the
 * draft is labelled as that stand-in. The call is the same propose-triage-change action Rovo makes in Jira.
 */
function standIn(b: ResidentBrief): { field: 'urgent'; value: 'yes'; reason: string } | null {
  if (b.suggestion.urgent.value) return null;
  const m = /\b(water|leak\w*|drip\w*)\b.{0,60}\b(light|outlet|socket|switch|fixture|fitting)\b/i.exec(b.words);
  return m ? { field: 'urgent', value: 'yes', reason: `The owner says "${m[0].slice(0, 120)}": water near an electrical fitting.` } : null;
}

/** Briefs read with the panel, so the triage box opens with its brief in place and nothing below it jumps. */
const loaded = new Map<string, ResidentBrief>();
// The rule rows sit in the decision card, the proposals in the triage box: both follow one copy of the brief.
const listeners = new Set<() => void>();
export async function preloadBrief(issueKey: string): Promise<void> {
  const r = await call<ResidentBrief>('residentBrief', { issueKey });
  if (r.ok) loaded.set(issueKey, r.data);
}

function useBrief(issueKey: string) {
  const [b, setB] = useState<ResidentBrief | null>(() => loaded.get(issueKey) ?? null);
  useEffect(() => {
    const on = () => setB(loaded.get(issueKey) ?? null);
    listeners.add(on);
    on();
    return () => void listeners.delete(on);
  }, [issueKey]);
  return b;
}

/** The rules' reading of the owner's words, one row per field with where it came from (a rule check, no AI). */
export function BriefRules({ issueKey }: { issueKey: string }) {
  const b = useBrief(issueKey);
  if (!b) return null;
  const s = b.suggestion;
  const rows: [string, string, { reason: string; cite?: { title: string; url: string; version: number } }][] = [
    ['Unit', b.unitLabel, s.unit],
    ['Room', s.room.value || 'Not given', s.room],
    ['Trade', TRADE_NAMES[s.trade.value] ?? s.trade.value, s.trade],
    ['Urgent', s.urgent.value ? 'Yes' : 'No', s.urgent],
  ];
  return (
    <div className="hl-agent rules">
      <div className="who">
        <span className="hl-agent-label">Rule check, no AI</span>
        <b>What the rules made of it</b>
      </div>
      <dl className="hl-brief-rows">
        {rows.map(([label, value, f]) => (
          <div key={label} data-testid={`brief-${label.toLowerCase()}`}>
            <dt>{label}</dt>
            <dd>
              <b>{value}</b> <span className="hl-brief-why">{f.reason}</span>
              {f.cite && <a className="hl-cite-tag" href={f.cite.url} target="_blank" rel="noreferrer"><Icon name="doc" size={12} />{f.cite.title} · v{f.cite.version}</a>}
            </dd>
          </div>
        ))}
        <div data-testid="brief-procedure">
          <dt>Procedure</dt>
          <dd>
            {b.procedure.found ? (
              <>
                <a className="hl-cite-tag" href={b.procedure.url} target="_blank" rel="noreferrer"><Icon name="doc" size={12} />{b.procedure.procedureId} · step {b.procedure.step}</a>{' '}
                <span className="hl-brief-why">{b.procedure.stepName}</span>
              </>
            ) : (
              <span className="hl-brief-why">{b.procedure.text}</span>
            )}
          </dd>
        </div>
        <div data-testid="brief-duplicates">
          <dt>Same room</dt>
          <dd>{b.duplicates.length ? b.duplicates.map((d) => <b key={d.issueKey}>{d.issueKey} </b>) : <span className="hl-brief-why">No open item.</span>}</dd>
        </div>
      </dl>
      {b.uncertain.length > 0 && (
        <ul className="hl-brief-doubts" data-testid="brief-uncertain">
          {b.uncertain.map((u) => <li key={u}><Icon name="warning" size={14} />{u}</li>)}
        </ul>
      )}
      <p className="hl-agent-from">{b.note}</p>
    </div>
  );
}

/** rulesInCard: the decision card above shows the rule rows, so the box keeps the words, the proposals and Ask. */
export default function ResidentBriefCard({ issueKey, busy, act, rulesInCard }: { issueKey: string; busy: boolean; act: Act; rulesInCard?: boolean }) {
  const b = useBrief(issueKey);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = async () => {
    const r = await call<ResidentBrief>('residentBrief', { issueKey });
    if (r.ok) {
      loaded.set(issueKey, r.data);
      listeners.forEach((f) => f());
    } else setErr(r.error.message);
  };
  useEffect(() => {
    void load();
  }, [issueKey]);

  const ask = async () => {
    const res = await askAgent(`Brief me on this resident request (${issueKey}) and propose any change the owner's words support`);
    if (res === 'opened') return setNote('Opened SmartSnagFix in Rovo chat. Its proposals show here once you refresh.');
    if (res === 'unavailable') return setNote('Rovo is not available on this site. Decide with the rules above.');
    const p = b && standIn(b);
    const saved = p ? await call('proposeTriageChange', { issueKey, ...p }) : null;
    setNote(saved?.ok ? 'Proposal saved.' : 'Local preview: no change to propose.');
    await load();
  };
  const decide = async (field: string, decision: 'accept' | 'reject') => {
    await act('reviewTriageChange', { field, decision }, decision === 'accept' ? `${FIELD[field as TriageChange['field']]} changed. Accept the request when it is right.` : 'Proposal rejected. Nothing changed.');
    await load();
  };

  if (err) return <p className="hl-why">{err}</p>;
  if (!b) return null;
  const source = draftSource(isForge);
  return (
    <div className="hl-brief" data-testid="resident-brief">
      <blockquote className="hl-brief-words" data-testid="brief-words">"{b.words}"</blockquote>
      {!rulesInCard && <BriefRules issueKey={issueKey} />}
      {b.draft.length > 0 && (
        <div className="hl-agent rovo" data-testid="triage-draft">
          <div className="who">
            <span className="hl-agent-label rovo">{source.label}</span>
            <b>Proposed changes</b>
            <span className="hl-agent-from">{source.note}</span>
          </div>
          {b.draft.map((d) => (
            <div key={`${d.field}${d.at}`} className="hl-brief-change" data-testid={`draft-${d.field}`}>
              <span><b>{FIELD[d.field]}: {shown(d.field, d.value)}</b> <span className="hl-brief-why">{d.reason}</span></span>
              {d.status === 'open' ? (
                <span className="hl-row">
                  <button className="hl-btn" disabled={busy} data-testid={`draft-accept-${d.field}`} onClick={() => decide(d.field, 'accept')}>Accept</button>
                  <button className="hl-btn subtle" disabled={busy} data-testid={`draft-reject-${d.field}`} onClick={() => decide(d.field, 'reject')}>Reject</button>
                </span>
              ) : (
                <span className={`hl-loz ${d.status === 'accepted' ? 'information' : 'default'}`}>{d.status}</span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="hl-row">
        <button className="hl-btn" disabled={busy} data-testid="ask-resident" onClick={ask}>Ask SmartSnagFix about this request</button>
        {note && <span className="hl-why" role="status">{note}</span>}
      </div>
    </div>
  );
}
