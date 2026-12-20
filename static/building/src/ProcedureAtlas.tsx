// "Procedures, live" (Confluence space page hl-procedures-live): each procedure page as a strip of its steps. A step's
// green fill is the share of items that proved it; red marks the comebacks that failed it. Under it, the versions the
// field wrote: an approved procedure change and the comebacks behind it. Tap a step for its name and failed items.
import { useEffect, useState } from 'react';
import { call, openIssue, openUrl } from './api';
import { ErrorMsg, Skeleton } from './ui';
import './styles/procedure.css';

type Step = { no: number; name: string; critical: boolean; proven: number; failed: string[] };
type Change = { status: 'draft' | 'approved' | 'rejected'; fromVersion: number; toVersion?: number; kind: string; stepNo?: number; stepName: string; comebacks: string[]; at: string };
type Proc = { procedureId: string; title: string; url: string; version: number; items: number; done: number; comebacks: number; cited: number; steps: Step[]; history: Change[] };

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function changeLine(c: Change): string {
  const what = c.kind === 'tighten-limit' ? `step ${c.stepNo ?? ''} tightened`.replace('  ', ' ') : `step ${c.stepNo ?? 'added'}${c.stepName ? ` ${c.stepName}` : ''} added`;
  const why = `after ${c.comebacks.join(', ')} came back`;
  if (c.status === 'approved') return `Version ${c.toVersion ?? c.fromVersion + 1}: ${what} ${why}. Approved ${day(c.at)}.`;
  if (c.status === 'draft') return `Proposed: ${what} ${why}. Waits on the approver.`;
  return `Rejected ${day(c.at)}: ${what}.`;
}

function Strip({ p }: { p: Proc }) {
  const [open, setOpen] = useState<number | null>(null);
  const sel = p.steps.find((s) => s.no === open);
  return (
    <>
      <div className="hl-atlas-strip" role="list" aria-label={`${p.procedureId} steps`}>
        {p.steps.map((s) => {
          const share = p.items ? s.proven / p.items : 0;
          return (
            <button
              key={s.no}
              type="button"
              role="listitem"
              className={`hl-atlas-step${s.failed.length ? ' failed' : ''}${open === s.no ? ' on' : ''}`}
              style={{ ['--share' as string]: share }}
              aria-pressed={open === s.no}
              aria-label={`Step ${s.no} ${s.name}: ${s.proven} of ${p.items} proven${s.failed.length ? `, ${s.failed.length} came back` : ''}`}
              onClick={() => setOpen(open === s.no ? null : s.no)}
            >
              {s.failed.length > 0 && <span className="backs" aria-hidden="true">{s.failed.map((k) => <i key={k} />)}</span>}
              <span className="name"><b>{s.no}</b> {s.name}</span>
              {s.critical && <span className="crit">Video check</span>}
            </button>
          );
        })}
      </div>
      {sel && (
        <p className="hl-atlas-sel" data-testid="atlas-step">
          Step {sel.no} {sel.name}: {sel.proven} of {p.items} proven
          {sel.failed.length > 0 && <>, came back on {sel.failed.map((k, i) => <span key={k}>{i ? ', ' : ' '}<button type="button" className="hl-link" onClick={() => void openIssue(k)}>{k}</button></span>)}</>}.
        </p>
      )}
    </>
  );
}

export default function ProcedureAtlas() {
  const [d, setD] = useState<Proc[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void call<{ procedures: Proc[] }>('procedureAtlas').then((r) => (r.ok ? setD(r.data.procedures) : setErr(r.error.message)));
  }, []);
  if (err) return <ErrorMsg message={err} />;
  if (!d) return <div className="hl-atlas"><Skeleton width="60%" height={32} /></div>;
  const used = d.filter((p) => p.items > 0);
  const back = d.reduce((n, p) => n + p.comebacks, 0);
  const versions = d.reduce((n, p) => n + p.history.filter((c) => c.status === 'approved').length, 0);
  return (
    <div className="hl-atlas" data-testid="procedure-atlas">
      <h1 className="hl-atlas-head">
        {used.length} procedures run the repairs. {back} repairs came back{versions ? `, and the field rewrote ${versions === 1 ? 'one version' : `${versions} versions`}` : ''}.
      </h1>
      <ul className="hl-atlas-list">
        {[...used, ...d.filter((p) => !p.items)].map((p) => (
          <li key={p.procedureId} className={p.items ? '' : 'idle'}>
            <div className="hl-atlas-title">
              <button type="button" className="hl-link" onClick={() => void openUrl(p.url)}>{p.title}</button>
              <span className="meta">{p.items ? `${p.done} of ${p.items} proven fixed${p.cited ? `, cited by agents ${p.cited} ${p.cited === 1 ? 'time' : 'times'}` : ''}` : 'Not used yet'}</span>
            </div>
            {p.items > 0 && <Strip p={p} />}
            {p.history.map((c, i) => <p key={i} className={`hl-atlas-change ${c.status}`}>{changeLine(c)}</p>)}
          </li>
        ))}
      </ul>
    </div>
  );
}
