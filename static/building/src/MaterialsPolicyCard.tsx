// Settings: the company's Materials policy page. A person puts the Confluence page up, the approving engineer approves
// it, and from then on every materials decision cites that version. The server checks the role and reads the page;
// this card only shows where things stand.
import { useCallback, useEffect, useState } from 'react';
import type { PolicyView } from '@app/service/service';
import { call } from './api';
import { Why } from './viz';
import { Icon } from './icons';
import { Notice } from './WhatsAppConnect';

export default function MaterialsPolicyCard({ ownProperty }: { ownProperty: boolean }) {
  const [view, setView] = useState<PolicyView | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'warning'; text: string; override?: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await call<PolicyView>('getMaterialsPolicy');
    setView(r.ok ? r.data : null);
  }, []);
  useEffect(() => void load(), [load]);

  const draft = async () => {
    setBusy(true);
    const r = await call<{ title: string; created: boolean; problems: string[] }>('draftMaterialsPolicy');
    setBusy(false);
    setMsg(r.ok ? { kind: r.data.problems.length ? 'warning' : 'success', text: `${r.data.created ? 'Drafted' : 'Read'} "${r.data.title}". ${r.data.problems.length ? 'Fix the page, then approve.' : 'Ready for the approving engineer.'}` } : { kind: 'error', text: r.error.message });
    await load();
  };
  const approve = async (demoOverride = false) => {
    setBusy(true);
    const r = await call<{ cite: string }>('approveMaterialsPolicy', { demoOverride });
    setBusy(false);
    // The demo: the real duty refusal first, then a labelled, logged way to continue. Never on a real property.
    setMsg(r.ok ? { kind: 'success', text: `Approved. Materials now follow ${r.data.cite}.` } : { kind: 'error', text: r.error.message, override: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride && !ownProperty });
    await load();
  };

  if (!view) return null;
  const { approved, draft: waiting, newer } = view;
  return (
    <section className="hl-adm-sec" data-testid="materials-policy-card" aria-labelledby="matpol-h">
      <h2 id="matpol-h">Materials policy</h2>
      <p className="hl-adm-state">
        <span className={`hl-wa-dot ${approved ? 'on' : 'off'}`} aria-hidden="true">{approved && <Icon name="check" size={12} />}</span>
        <span>
          {approved ? <>Approved: {approved.url ? <a href={approved.url} target="_blank" rel="noreferrer">v{approved.version}</a> : `v${approved.version}`}</> : 'No policy approved yet.'}
          {newer && ` (the page is now v${newer.version})`}
        </span>
      </p>
      {waiting && (
        <p className="hl-adm-wait">
          Waiting for approval: <a href={waiting.url} target="_blank" rel="noreferrer">{waiting.title}</a>
          {waiting.problems.length > 0 && `. ${waiting.problems.length} to fix on the page`}
        </p>
      )}
      {waiting && waiting.problems.length > 0 && <Why label="What to fix?"><ul className="hl-adm-fixlist">{waiting.problems.map((p) => <li key={p}>{p}</li>)}</ul></Why>}
      <div className="hl-set-actions">
        {waiting && <button type="button" className="hl-btn primary" data-testid="approve-materials-policy" disabled={busy || waiting.problems.length > 0} onClick={() => approve()}>Approve</button>}
        <button type="button" className="hl-btn" data-testid="draft-materials-policy" disabled={busy || !view.canDraft} onClick={draft}>{approved || waiting ? 'Read the page again' : 'Draft the page'}</button>
      </div>
      <Notice msg={msg}>
        {msg?.override && <div className="hl-msg-override"><button type="button" className="hl-btn" onClick={() => approve(true)}>Demo only: continue as the approver</button></div>}
      </Notice>
      <Why label="What is this?">{view.note} The page says who supplies each material, who approves and up to what amount, the wastage allowed and how an excess is recovered. No page: each work order decides who supplies.</Why>
    </section>
  );
}
