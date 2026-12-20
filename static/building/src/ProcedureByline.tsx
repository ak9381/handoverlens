// The Confluence byline on a procedure page (hl-procedure): the punch items this procedure fixed, which came back, and
// any change waiting on the approver. Each key opens that item on the tower in Jira.
import { useEffect, useState } from 'react';
import { call, openUrl } from './api';
import { ErrorMsg, Skeleton } from './ui';
import './styles/procedure.css';

type Item = { issueKey: string; unitId: string; state: string; done: boolean; cameBack: boolean; link?: string };
type Data = { procedure: { title: string; version: number } | null; items: Item[]; comebacks: number; pending: number };

// Came back first, then open, then proven fixed.
const rank = (i: Item) => (i.cameBack ? 0 : i.done ? 2 : 1);
const unitNo = (unitId: string) => unitId.split('-')[2] ?? unitId;

export default function ProcedureByline({ pageId }: { pageId?: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void call<Data>('procedurePage', { pageId }).then((r) => (r.ok ? setD(r.data) : setErr(r.error.message)));
  }, [pageId]);
  if (err) return <ErrorMsg message={err} />;
  if (!d) return <div className="hl-proc"><Skeleton width="80%" height={22} /></div>;
  if (!d.procedure) return <p className="hl-proc hl-proc-none">No punch item uses this page yet.</p>;
  const fixed = d.items.filter((i) => i.done).length;
  return (
    <div className="hl-proc" data-testid="procedure-byline">
      <p className="hl-proc-head">
        <b>{d.items.length}</b> punch {d.items.length === 1 ? 'item uses' : 'items use'} this procedure. {fixed} proven fixed
        {d.comebacks ? <>, <b className="back">{d.comebacks} came back</b></> : null}.
      </p>
      {d.pending > 0 && <p className="hl-proc-pending" data-testid="procedure-pending">{d.pending === 1 ? 'A change to this procedure waits' : `${d.pending} changes to this procedure wait`} on the approver.</p>}
      <ul className="hl-proc-items">
        {[...d.items].sort((a, b) => rank(a) - rank(b)).map((i) => (
          <li key={i.issueKey}>
            <i className={`sq ${i.cameBack ? 'back' : i.done ? 'done' : 'open'}`} aria-hidden="true" />
            {i.link ? <button type="button" className="hl-link" onClick={() => void openUrl(i.link!)}>{i.issueKey}</button> : <span>{i.issueKey}</span>}
            <span className="unit">Unit {unitNo(i.unitId)}</span>
            <span className="state">{i.cameBack ? 'Came back' : i.state}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
