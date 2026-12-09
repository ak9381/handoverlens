// Materials for this repair: the approved plan's material allowances, from the company's own procedure, as one card.
// Quantities only. QA or the approving engineer may lower a quantity and send the request to purchasing (a Jira work
// item) when the builder supplies the materials; everyone else, and every work order where the contractor supplies,
// reads the same lines. The server decides who may send and checks every quantity again.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { MaterialLine } from '@app/core/materials';
import type { MaterialsView } from '@app/service/service';
import { call } from './api';
import './styles/materials.css';

const keyOf = (l: { name: string; unit: string }) => `${l.name}|${l.unit}`;

/** What is wrong with a typed quantity, in words, or null when it can be sent. */
function problemWith(raw: string, line: MaterialLine): string | null {
  const n = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(n) || n < 0) return `Enter the ${line.name} quantity in ${line.unit}, 0 or more.`;
  if (n > line.max) return `${line.name}: at most ${line.max} ${line.unit}, the procedure's allowance.`;
  return null;
}

export default function MaterialsCard({ issueKey }: { issueKey: string }) {
  const [view, setView] = useState<MaterialsView | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  const id = useId();
  useEffect(() => () => void (live.current = false), []);

  const load = useCallback(async () => {
    const r = await call<MaterialsView>('getMaterials', { issueKey });
    if (!live.current) return;
    // Not approved yet, or not this viewer's punch item: the card stays hidden.
    setView(r.ok ? r.data : null);
    if (r.ok) setQty(Object.fromEntries(r.data.lines.map((l) => [keyOf(l), String(l.max)])));
  }, [issueKey]);
  useEffect(() => {
    live.current = true;
    void load();
  }, [load]);

  if (!view || view.lines.length === 0) return null;
  const { request } = view;
  const editable = view.canSend && !request;
  const problems = editable ? view.lines.map((l) => problemWith(qty[keyOf(l)] ?? '', l)) : [];
  const firstProblem = problems.find((p) => p) ?? null;
  const nothing = editable && !firstProblem && view.lines.every((l) => Number(qty[keyOf(l)]) === 0);

  const send = async () => {
    setBusy(true);
    setErr(null);
    const r = await call('sendMaterialRequest', { issueKey, items: view.lines.map((l) => ({ name: l.name, unit: l.unit, qty: Number(qty[keyOf(l)]) })) });
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) setErr(r.error.message);
    await load();
  };

  const errId = `${id}-err`;
  const shown = (l: MaterialLine) => request?.items.find((i) => keyOf(i) === keyOf(l))?.qty;

  return (
    <section className="hl-card-box hl-mat" data-testid="materials" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="hl-mat-title">Materials for this repair</h3>
      <ul className="hl-mat-lines">
        {view.lines.map((l, i) => {
          const k = keyOf(l);
          const inputId = `${id}-q${i}`;
          const sent = shown(l);
          return (
            <li key={k} className="hl-mat-line" data-testid="material-line">
              <span className="hl-mat-name">{l.name}</span>
              <span className="hl-mat-refs">
                <a className="hl-mat-cite" href={l.url} target="_blank" rel="noreferrer" title={`Opens ${l.procedureId} in Confluence`}>
                  {l.procedureId} · step{l.steps.length > 1 ? 's' : ''} {l.steps.join(', ')}
                </a>
                {l.boqCode && <span className="hl-mat-boq">BOQ {l.boqCode}</span>}
              </span>
              {editable ? (
                <span className="hl-mat-qty">
                  <label className="hl-sr" htmlFor={inputId}>{l.name} quantity in {l.unit}, up to {l.max}</label>
                  <input
                    id={inputId}
                    className="hl-input"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={l.max}
                    step="any"
                    value={qty[k] ?? ''}
                    disabled={busy}
                    aria-invalid={!!problems[i]}
                    aria-describedby={problems[i] ? errId : undefined}
                    onChange={(e) => setQty((q) => ({ ...q, [k]: e.target.value }))}
                  />
                  <span className="hl-mat-unit">of {l.max} {l.unit}</span>
                </span>
              ) : (
                <span className="hl-mat-qty read">
                  {request ? (sent === undefined ? 'Not requested' : `${sent} ${l.unit}`) : `Up to ${l.max} ${l.unit}`}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="hl-mat-foot">
        <p className="hl-mat-note">{view.note}</p>
        {request ? (
          <p className="hl-mat-sent" role="status" data-testid="materials-sent">
            Sent to purchasing as {request.url ? <a href={request.url} target="_blank" rel="noreferrer">{request.issueKey}</a> : request.issueKey}
          </p>
        ) : (
          editable && (
            <button type="button" className="hl-btn" data-testid="send-materials" disabled={busy || !!firstProblem || nothing} onClick={send}>
              {busy ? 'Sending' : 'Send to purchasing'}
            </button>
          )
        )}
      </div>
      {(firstProblem || nothing || err) && (
        <p id={errId} className="hl-mat-error" role="alert">
          {firstProblem ?? (nothing ? 'Every quantity is 0, so there is nothing to send.' : err)}
        </p>
      )}
    </section>
  );
}
