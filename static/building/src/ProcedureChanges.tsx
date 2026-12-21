// Procedure changes: the comebacks the rules grouped (photos; the ones left out greyed), what Rovo drafted (an added
// step, or one limit of the failed step going from X to Y) with the step and comebacks it cites, and Approve or Reject
// for the approving engineer. The server checks who may decide and writes the
// Confluence version; this card only shows where things stand.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HandoverService } from '@app/service/service';
import { call } from './api';
import { Icon } from './icons';
import { Notice } from './ui';
import { Why } from './viz';
import PlanRail from './PlanRail';
import { Mark } from './agentMarks';
import type { Step } from '@app/core/types';

export type View = Extract<Awaited<ReturnType<HandoverService['getProcedureChanges']>>, { ok: true }>['data'];
type Group = View['procedures'][number]['groups'][number];
type Comeback = Group['comebacks'][number];

function Shot({ c, out, onOpen }: { c: Comeback; out?: boolean; onOpen: (key: string, unitId: string) => void }) {
  return (
    <li className={`hl-pc-shot${out ? ' out' : ''}`}>
      <button type="button" onClick={() => onOpen(c.issueKey, c.unitId)} title={`${c.issueKey}, ${c.unit}, ${c.ownerWords}`}>
        <span className="hl-illus ai">
          {c.photo ? <img src={c.photo} alt={`Photo: ${c.ownerWords}`} /> : <span className="hl-pc-nophoto"><Icon name="camera" size={16} /></span>}
        </span>
        <b>{c.issueKey}</b>
        <small>{out ? 'left out' : c.unit}</small>
      </button>
    </li>
  );
}

/** initial: read with the dashboard, so the card is there on the first paint and the cards under it never move. */
/** only: one procedure's card (the change link, ?change=<procedure id>, opens it over the Rework lens). */
/** onUnits: with only, the units of the change's comebacks, so the tower keeps only those red (round 3, K5). */
export default function ProcedureChanges({ refreshKey, onOpenSnag, ownProperty, initial, only, onUnits }: { refreshKey?: number; onOpenSnag: (key: string, unitId: string) => void; ownProperty?: boolean; initial?: View | null; only?: string; onUnits?: (unitIds: string[] | null) => void }) {
  const [view, setView] = useState<View | null>(initial ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'warning'; text: string; override?: boolean } | null>(null);
  const load = useCallback(async () => {
    const r = await call<View>('getProcedureChanges');
    setView(r.ok ? r.data : null);
  }, []);
  useEffect(() => void load(), [load, refreshKey]);
  // From the procedure page's byline (&change=): once the card is drawn it comes into view with focus, once.
  const card = useRef<HTMLElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current || !card.current || !new URLSearchParams(location.search).has('change')) return;
    shown.current = true;
    card.current.scrollIntoView({ block: 'start' });
    card.current.focus({ preventScroll: true });
  }, [view]);
  // The change's own comebacks: the group the card shows (the change's failed step, else the common one).
  const focusUnits = (() => {
    const pr = only && view ? view.procedures.find((x) => x.procedureId === only) : undefined;
    if (!pr) return null;
    const ch = view!.changes.find((c) => c.pageId === pr.pageId && c.status === 'draft') ?? view!.changes.find((c) => c.pageId === pr.pageId && c.status !== 'rejected');
    const g = pr.groups.find((x) => (ch ? x.stepId === ch.failedStepId : x.common));
    return g ? [...new Set(g.comebacks.map((c) => c.unitId))].sort() : null;
  })();
  const unitsKey = focusUnits?.join(' ') ?? '';
  useEffect(() => {
    if (!onUnits) return;
    onUnits(unitsKey ? unitsKey.split(' ') : null);
    return () => onUnits(null);
  }, [unitsKey, onUnits]);
  if (!view) return null;

  // One change per procedure: the waiting draft, else the latest decided one.
  const latest = new Map<string, View['changes'][number]>();
  for (const c of view.changes) if (c.status !== 'rejected' && (!latest.get(c.pageId) || latest.get(c.pageId)!.status !== 'draft')) latest.set(c.pageId, c);
  const rows = view.procedures.filter((p) => (!only || p.procedureId === only) && (latest.has(p.pageId) || p.groups.some((g) => g.common)));
  if (!rows.length) return null;

  const decide = async (id: string, decision: 'approve' | 'reject', demoOverride = false) => {
    setBusy(true);
    const r = await call<{ status: string; version?: number }>('decideProcedureChange', { id, decision, demoOverride });
    setBusy(false);
    // The demo: the real duty refusal first, then a labelled, logged way to continue. Never on a real property.
    if (r.ok) setMsg({ kind: 'success', text: r.data.status === 'approved' ? `Approved: the page is now version ${r.data.version}.` : 'Rejected, so nothing changed.' });
    else setMsg({ kind: 'error', text: r.error.message, override: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride && !ownProperty });
    await load();
  };

  return (
    <section ref={card} tabIndex={-1} className="hl-dcard hl-pc" data-testid="procedure-changes" aria-labelledby="pc-h">
      <h2 id="pc-h">Procedure changes</h2>
      {rows.map((p) => {
        const change = latest.get(p.pageId);
        const group = p.groups.find((g) => (change ? g.stepId === change.failedStepId : g.common));
        const outliers = p.groups.filter((g) => g !== group).flatMap((g) => g.comebacks);
        const shots = (
          <ul className="hl-pc-shots" aria-label="Comebacks">
            {group?.comebacks.map((c) => <Shot key={c.issueKey} c={c} onOpen={onOpenSnag} />)}
            {outliers.map((c) => <Shot key={c.issueKey} c={c} out onOpen={onOpenSnag} />)}
          </ul>
        );
        return (
          <article key={p.pageId} className="hl-pc-item" data-testid={`procedure-change-${p.procedureId}`}>
            {group && (
              <p className="hl-pc-line">
                <Icon name="repeat" size={16} />
                <span><b>{group.comebacks.length} came back</b> at <a className="hl-link" href={p.url} target="_blank" rel="noreferrer" data-testid="failed-step-cite">{p.procedureId}, step {group.stepNo}</a></span>
              </p>
            )}
            {/* The procedure as its rail: the step the comebacks failed is the red cell, the same rail as the plan. */}
            {group && p.steps?.length ? <div data-testid="pc-rail"><PlanRail steps={p.steps.map((s) => ({ seq: s.seq, name: s.name, step: s as unknown as Step }))} back={{ [group.stepNo]: group.comebacks.length }} /></div> : null}
            {change ? (
              <>
                {shots}
                <div className={`hl-pc-draft ${change.status}`}>
                  <span className="hl-agent-label rovo"><Mark id="vera" size={16} />{change.status === 'approved' ? "Vera's draft, approved" : "Vera's draft"}</span>
                  {change.kind === 'tighten-limit' && change.tighten ? (
                    <p className={`hl-pc-step ${change.status}`} data-testid="proposed-limit" title={change.step.name}>
                      <span className="hl-pc-no">{change.status === 'approved' ? <Icon name="check" size={14} /> : <Icon name="sliders" size={14} />} Step {change.stepNo}</span>
                      <span className="hl-pc-limit">
                        <s data-testid="limit-from">{change.tighten.fromText}</s>
                        <Icon name="chevron" size={14} />
                        <b data-testid="limit-to">{change.tighten.toText}</b>
                      </span>
                    </p>
                  ) : (
                    <p className={`hl-pc-step ${change.status}`} data-testid="proposed-step">
                      <span className="hl-pc-no">{change.status === 'approved' ? <Icon name="check" size={14} /> : <Icon name="plus" size={14} />} Step {change.stepNo}</span>
                      <span>{change.step.name}</span>
                    </p>
                  )}
                  <p className="hl-pc-cites">
                    <span>Cites</span>
                    {change.comebacks.map((k) => <span key={k} className="hl-flag">{k}</span>)}
                    {change.status === 'approved' && <a className="hl-link" href={change.url} target="_blank" rel="noreferrer" data-testid="procedure-version">Version {change.toVersion}</a>}
                  </p>
                  <Why label="Vera's reading">{change.reading} {change.kind === 'tighten-limit' ? 'Rules grouped the comebacks and allow only a stricter limit; Vera picked the number.' : 'Rules grouped the comebacks; Vera wrote these words.'}</Why>
                </div>
                {change.status === 'draft' && view.canDecide && (
                  <div className="hl-set-actions">
                    <button type="button" className="hl-btn primary" data-variant="primary" data-testid="approve-procedure-change" disabled={busy} onClick={() => decide(change.id, 'approve')}>Approve</button>
                    <button type="button" className="hl-btn" data-testid="reject-procedure-change" disabled={busy} onClick={() => decide(change.id, 'reject')}>Reject</button>
                  </div>
                )}
                {change.status === 'draft' && !view.canDecide && <p className="hl-pc-wait">Waiting for the approving engineer.</p>}
                <Notice msg={msg}>
                  {msg?.override && <div className="hl-msg-override"><button type="button" className="hl-btn" data-testid="demo-override" onClick={() => decide(change.id, 'approve', true)}>Continue as the approver (one-person mode)</button></div>}
                </Notice>
              </>
            ) : (
              // Nothing drafted yet, so nothing waits on anyone: the photos stay one tap away.
              <>
                <p className="hl-pc-wait hl-agent-label rovo"><Mark id="vera" size={16} />Ask Vera why they keep coming back.</p>
                <details className="hl-pc-fold">
                  <summary>See the photos</summary>
                  {shots}
                </details>
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
