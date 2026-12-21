// The Confluence byline on a procedure page (hl-procedure): a rail of the procedure's steps, each cell the open punch
// items waiting at that step and the comebacks on the step they failed. A cell opens its first item on the tower; the
// comeback cell opens the Rework lens. The item keys fold behind "See items". Contractors and owners see nothing.
import { useEffect, useState } from 'react';
import { call, openUrl } from './api';
import { ErrorMsg, Skeleton } from './ui';
import './styles/procedure.css';
import { unitNo } from './words';
import type { ProcedurePageView } from '@app/service/service';

type Item = ProcedurePageView['items'][number];

// Came back first, then open, then proven fixed.
const rank = (i: Item) => (i.cameBack ? 0 : i.done ? 2 : 1);

export default function ProcedureByline({ pageId }: { pageId?: string }) {
  const [d, setD] = useState<ProcedurePageView | null>(null);
  const [err, setErr] = useState<{ code: string; message: string } | null>(null);
  useEffect(() => {
    void call<ProcedurePageView>('procedurePage', { pageId }).then((r) => (r.ok ? setD(r.data) : setErr(r.error)));
  }, [pageId]);
  // A surface for site staff: a contractor or owner gets nothing, not an error box.
  if (err?.code === 'FORBIDDEN_ROLE') return null;
  if (err) return <ErrorMsg message={err.message} />;
  if (!d) return <div className="hl-proc"><Skeleton width="80%" height={22} /></div>;
  if (!d.procedure) return <p className="hl-proc hl-proc-none">No punch item uses this page yet.</p>;
  const fixed = d.items.filter((i) => i.done).length;
  const linkOf = (key?: string) => d.items.find((i) => i.issueKey === key)?.link;
  return (
    <div className="hl-proc" data-testid="procedure-byline">
      <p className="hl-proc-head">
        <b>{d.items.length}</b> punch {d.items.length === 1 ? 'item uses' : 'items use'} this procedure. {fixed} proven fixed
        {d.comebacks ? <>, <b className="back">{d.comebacks} came back</b></> : null}.
      </p>
      {d.steps.length > 0 && (
        <ol className="hl-proc-rail" data-testid="procedure-rail" aria-label="Open items at each step">
          {d.steps.map((s) => {
            const back = s.cameBack > 0;
            // The red cell opens the change waiting on this procedure when there is one, else the Rework lens.
            const to = back ? d.changeLink ?? d.vpLink : linkOf(s.first);
            const label = `Step ${s.n}, ${s.name}: ${s.atStep} open${back ? `, ${s.cameBack} came back` : ''}`;
            const body = (
              <>
                <span className="n">{s.n}</span>
                <b className="count">{s.atStep || ''}</b>
                {back && <span className="back">x{s.cameBack}</span>}
              </>
            );
            return (
              <li key={s.n} className={back ? 'back' : s.atStep ? 'open' : ''} data-testid={`rail-step-${s.n}`}>
                {to ? <button type="button" aria-label={label} title={label} onClick={() => void openUrl(to)}>{body}</button> : <span aria-label={label} title={label}>{body}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {d.pending > 0 && ((words) => (
        <p className="hl-proc-pending" data-testid="procedure-pending">
          {/* The amber cell opens the change's card on the tower, where the approver decides it. */}
          {d.changeLink ? <button type="button" className="hl-link" data-testid="procedure-pending-open" onClick={() => void openUrl(d.changeLink!)}><i className="sq wait" aria-hidden="true" />{words}</button> : <><i className="sq wait" aria-hidden="true" />{words}</>}
        </p>
      ))(`${d.pending === 1 ? 'A change to this procedure waits' : `${d.pending} changes to this procedure wait`} on the approver.`)}
      <details className="hl-proc-more">
        <summary>See items</summary>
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
      </details>
    </div>
  );
}
