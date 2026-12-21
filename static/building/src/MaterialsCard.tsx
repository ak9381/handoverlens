// Materials for this repair, as one card: the approved plan's material allowances from the company's own procedure,
// who supplies each one (the company's Materials policy page, else the work order), and where the request stands:
// asked, approved, issued, received, reconciled. Quantities only; an amount shows only where the company's own rate
// exists. Every button calls the server, which decides who may press it from the caller's role and checks every input.
// On the panel it is one summary row that opens on tap, so the gate above it stays the subject. It opens by itself only
// when something waits on this viewer: approve, issue, confirm a receipt or decide a recovery.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { MaterialLine } from '@app/core/materials';
import type { MaterialsView, ReconLineView } from '@app/service/service';
import type { StockItem } from '@app/service/materialsDesk';
import { call } from './api';
import { Icon } from './icons';
import { ProgressBar, Why } from './viz';
import './styles/materials.css';

const keyOf = (l: { name: string; unit: string }) => `${l.name}|${l.unit}`;
const STEPS = ['Asked', 'Approved', 'Issued', 'Received', 'Reconciled'] as const;

/** What is wrong with a typed quantity, in words, or null when it can be sent. */
function problemWith(raw: string, line: MaterialLine): string | null {
  const n = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(n) || n < 0) return `Enter the ${line.name} quantity in ${line.unit}, 0 or more.`;
  if (n > line.max) return `${line.name}: at most ${line.max} ${line.unit}, the procedure's allowance.`;
  return null;
}

/** How many of the five steps are done, from the server's view. */
function stageOf(v: MaterialsView): number {
  if (v.recon) return 5;
  if (!v.request) return 0;
  if (v.approval?.status !== 'approved') return 1;
  if (!v.slips.length) return 2;
  return v.slips.every((s) => s.confirmed) ? 4 : 3;
}

type Retry = { name: string; payload: Record<string, unknown> };

/** An action on the card waits on this viewer: approve, issue, confirm a receipt, approve an extra or decide a recovery. */
const waitsOn = (view: MaterialsView) => view.can.approve || view.can.issue || view.slips.some((s) => s.canConfirm) || view.extras.some((e) => e.approval.canApprove) || !!view.recon?.lines.some((l) => l.canDecide);

/** `onWaiting` tells the panel when an action waits on the viewer, so it can lift the card above More. */
export default function MaterialsCard({ issueKey, onWaiting }: { issueKey: string; onWaiting?: (waiting: boolean) => void }) {
  const [view, setView] = useState<MaterialsView | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [retry, setRetry] = useState<Retry | null>(null);
  const [ownProperty, setOwnProperty] = useState(true);
  // Small forms: which material, how much, and the reason, for issue, return, extra and the recovery decision.
  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [backWhy, setBackWhy] = useState('');
  // null until the viewer taps the row: until then the card follows whether an action waits on them.
  const [openBy, setOpenBy] = useState<boolean | null>(null);
  const live = useRef(true);
  const id = useId();
  useEffect(() => () => void (live.current = false), []);

  const load = useCallback(async () => {
    const r = await call<MaterialsView>('getMaterials', { issueKey });
    if (!live.current) return;
    // Not approved yet, or not this viewer's punch item: the card stays hidden.
    setView(r.ok ? r.data : null);
    if (r.ok) setQty((q) => (Object.keys(q).length ? q : Object.fromEntries(r.data.lines.map((l) => [keyOf(l), String(l.max)]))));
  }, [issueKey]);
  useEffect(() => {
    live.current = true;
    void load();
    void call<{ ownProperty?: boolean }>('whoami').then((r) => live.current && setOwnProperty(!r.ok || !!r.data.ownProperty));
  }, [load]);
  // The site store's level for the builder's own materials (getStock, site staff only; anyone else gets no bar).
  const [stock, setStock] = useState<StockItem[]>([]);
  useEffect(() => {
    void call<{ items: StockItem[] }>('getStock').then((r) => live.current && setStock(r.ok ? r.data.items : []));
  }, [view?.request?.issueKey]);

  const waiting = !!view && view.lines.length > 0 && waitsOn(view);
  useEffect(() => {
    onWaiting?.(waiting);
  }, [waiting, onWaiting]);

  if (!view || view.lines.length === 0) return null;
  const { request, approval, can } = view;
  const builder = view.lines.filter((_, i) => view.supply[i]?.by === 'builder');
  const editable = view.canSend;
  const problems = editable ? builder.map((l) => problemWith(qty[keyOf(l)] ?? '', l)) : [];
  const firstProblem = problems.find((p) => p) ?? null;
  const nothing = editable && !firstProblem && builder.every((l) => Number(qty[keyOf(l)]) === 0);
  const stage = stageOf(view);
  const open = openBy ?? waiting;
  const count = `${view.lines.length} ${view.lines.length === 1 ? 'material' : 'materials'}`;
  const where = view.suppliedBy !== 'builder' ? '' : stage === 0 ? 'Not asked yet' : STEPS[stage - 1];

  const act = async (name: string, payload: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    setRetry(null);
    const r = await call(name, { issueKey, ...payload });
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) {
      setErr(r.error.message);
      // The demo: the real duty refusal first, then a labelled, logged way to continue as one person. Never on a real property.
      if ((r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride && !ownProperty) setRetry({ name, payload });
    } else {
      setAmount('');
      setReason('');
      setBackWhy('');
    }
    await load();
  };

  const send = () => act('sendMaterialRequest', { items: builder.map((l) => ({ name: l.name, unit: l.unit, qty: Number(qty[keyOf(l)]) })) });
  const picked = builder.find((l) => keyOf(l) === pick) ?? builder[0];
  const item = () => ({ name: picked?.name, unit: picked?.unit, qty: Number(amount) });
  const amountOk = amount.trim() !== '' && Number(amount) > 0;
  const errId = `${id}-err`;
  const sentQty = (l: MaterialLine) => request?.items.find((i) => keyOf(i) === keyOf(l))?.qty;
  const money = (n: number) => `${view.currency} ${n}`;

  /** Material and quantity, shared by issue, return and extra. */
  const pickRow = (what: string) => (
    <span className="hl-mat-form">
      {builder.length > 1 && (
        <>
          <label className="hl-sr" data-sr htmlFor={`${id}-${what}-m`}>Material to {what}</label>
          <select id={`${id}-${what}-m`} className="hl-select" value={picked ? keyOf(picked) : ''} disabled={busy} onChange={(e) => setPick(e.target.value)}>
            {builder.map((l) => <option key={keyOf(l)} value={keyOf(l)}>{l.name}</option>)}
          </select>
        </>
      )}
      <label className="hl-sr" data-sr htmlFor={`${id}-${what}-q`}>{picked?.name} quantity to {what}, in {picked?.unit}</label>
      <input id={`${id}-${what}-q`} className="hl-input" type="number" inputMode="decimal" min={0} step="any" placeholder="0" value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value)} />
      <span className="hl-mat-unit">{picked?.unit}</span>
    </span>
  );
  const reasonSelect = (what: string) => (
    <>
      <label className="hl-sr" data-sr htmlFor={`${id}-${what}-r`}>Reason</label>
      <select id={`${id}-${what}-r`} className="hl-select" value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} data-testid={`materials-reason-${what}`}>
        <option value="">Reason</option>
        {view.reasonCodes.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
      </select>
    </>
  );
  const decide = (l: ReconLineView, action: 'recover' | 'accept') => act('decideRecovery', { name: l.name, unit: l.unit, action, reason });

  return (
    <section className="hl-card-box hl-mat" data-testid="materials" data-stage={stage} aria-labelledby={`${id}-title`}>
      <details className="hl-mat-fold" open={open} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open) setOpenBy(o); }}>
      <summary className="hl-mat-head" data-testid="materials-toggle">
        <h3 id={`${id}-title`} className="hl-mat-title">Materials for this repair</h3>
        <span className="hl-mat-sum" data-testid="materials-summary">{count}{where ? `, ${where}` : ''}{waiting ? ', Needs you' : ''}</span>
        <Icon name="chevron" size={16} />
      </summary>

      {view.suppliedBy === 'builder' && (
        <ol className="hl-mat-steps" aria-label={`Step ${Math.min(stage + 1, 5)} of 5`} data-testid="materials-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i < stage ? 'done' : i === stage ? 'now' : ''} aria-current={i === stage ? 'step' : undefined}>
              {i <= stage ? <Icon name={i < stage ? 'check' : 'clock'} size={14} /> : <i className="dot" aria-hidden="true" />}
              <span>{s}</span>
            </li>
          ))}
        </ol>
      )}

      <ul className="hl-mat-lines">
        {view.lines.map((l, i) => {
          const k = keyOf(l);
          const inputId = `${id}-q${i}`;
          const sent = sentQty(l);
          const sp = view.supply[i];
          const mine = sp?.by === 'builder';
          const out = sp ? sp.issued - sp.returned : 0;
          const p = editable && mine ? problems[builder.indexOf(l)] : null;
          return (
            <li key={k} className="hl-mat-line" data-testid="material-line">
              <span className="hl-mat-name">{l.name}</span>
              <span className="hl-mat-refs">
                <a className="hl-mat-cite" href={l.url} target="_blank" rel="noreferrer" title={`Opens ${l.procedureId} in Confluence`}>
                  {l.procedureId}, step{l.steps.length > 1 ? 's' : ''} {l.steps.join(', ')}
                </a>
                {(l.boqCode || sp) && (
                  <span className="hl-mat-by" title={sp ? (sp.from === 'policy' ? sp.cite : 'Not on the Materials policy: from the work order') : undefined}>
                    {[l.boqCode && `SOV ${l.boqCode}`, sp && `${sp.by === 'builder' ? 'Builder' : sp.by === 'owner' ? 'Owner' : 'Contractor'}${sp.source ? `, ${sp.source}` : ''}`].filter(Boolean).join(', ')}
                  </span>
                )}
              </span>
              {editable && mine ? (
                <span className="hl-mat-qty">
                  <label className="hl-sr" data-sr htmlFor={inputId}>{l.name} quantity in {l.unit}, up to {l.max}</label>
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
                    aria-invalid={!!p}
                    aria-describedby={p ? errId : undefined}
                    onChange={(e) => setQty((q) => ({ ...q, [k]: e.target.value }))}
                  />
                  <span className="hl-mat-unit">of {l.max} {l.unit}</span>
                </span>
              ) : (
                <span className="hl-mat-qty read">
                  {request && mine ? (sent === undefined ? 'Not requested' : `${sent} ${l.unit}`) : `Up to ${l.max} ${l.unit}`}
                </span>
              )}
              {mine && ((st) => st && st.onHand !== undefined && (
                // The store's level: what is on hand of what was received; amber when it holds less than this repair needs.
                <span className="hl-mat-bar hl-mat-stock" data-testid="material-stock">
                  <ProgressBar fill={Math.max(0, st.onHand)} outline={st.received} scale={Math.max(st.received, 1e-9)} held={st.onHand < l.max} label={`${l.name}: ${st.onHand} ${l.unit} in the store`} />
                  <span className={st.onHand < l.max ? 'short' : ''}><Icon name="tag" size={12} /> {st.onHand} {l.unit} in the store</span>
                </span>
              ))(stock.find((x) => x.name === l.name && x.unit === l.unit))}
              {sp && sp.issued > 0 && (
                <span className="hl-mat-bar" data-testid="material-bar">
                  <ProgressBar fill={Math.min(out, sp.allowed)} outline={out} scale={Math.max(out, sp.allowed)} held={out > sp.allowed} label={`${l.name}: ${out} ${l.unit} out, ${sp.allowed} allowed`} />
                  <span className={out > sp.allowed ? 'over' : ''}>{out} out, {sp.allowed} allowed{sp.used ? `, ${sp.used} used` : ''}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {/* The line under it names the request, so the sentence here does not repeat it. */}
      <p className="hl-mat-next" role="status" data-testid="materials-next">{request ? view.next.replace(`Sent to purchasing as ${request.issueKey}. `, '') : view.next}</p>

      {request && (
        <p className="hl-mat-sent" data-testid="materials-sent">
          Sent to purchasing as {request.url ? <a href={request.url} target="_blank" rel="noreferrer">{request.issueKey}</a> : request.issueKey}
          {approval?.amount !== undefined && <span className="hl-mat-amount">, {money(approval.amount)}</span>}
        </p>
      )}

      {can.approve && (
        <div className="hl-mat-act" data-testid="materials-approve-row">
          <button type="button" className="hl-btn primary" data-variant="primary" data-testid="approve-materials" disabled={busy} onClick={() => act('reviewMaterialRequest', { decision: 'approve' })}>Approve</button>
          <label className="hl-sr" data-sr htmlFor={`${id}-back`}>Why it is sent back</label>
          <input id={`${id}-back`} className="hl-input" placeholder="Why send it back?" value={backWhy} disabled={busy} onChange={(e) => setBackWhy(e.target.value)} />
          <button type="button" className="hl-btn" data-testid="send-back-materials" disabled={busy || backWhy.trim().length < 3} onClick={() => act('reviewMaterialRequest', { decision: 'send_back', reason: backWhy })}>Send back</button>
        </div>
      )}
      {approval && approval.status !== 'approved' && <Why label="Who approves?">{approval.why}</Why>}

      {view.extras.map((e) => (
        <div key={e.id} className="hl-mat-extra" data-testid="materials-extra">
          <span><b>Extra</b> {e.items.map((i) => `${i.name} ${i.qty} ${i.unit}`).join(', ')}, {e.reasonLabel}, {e.approval.status === 'approved' ? 'approved' : `waiting for ${e.approval.status === 'waiting_second' ? e.approval.second : e.approval.needs}`}</span>
          {e.approval.canApprove && <button type="button" className="hl-btn" data-testid="approve-extra" disabled={busy} onClick={() => act('reviewMaterialRequest', { decision: 'approve', extraId: e.id })}>Approve</button>}
        </div>
      ))}

      {view.slips.filter((s) => s.canConfirm).map((s) => (
        <button key={s.id} type="button" className="hl-btn primary hl-mat-confirm" data-variant="primary" data-testid="confirm-receipt" disabled={busy} onClick={() => act('confirmMaterialReceipt', { slipId: s.id })}>
          <Icon name="check" /> Received {s.qty} {s.unit} {s.name}
        </button>
      ))}

      {can.issue && (
        <div className="hl-mat-act" data-testid="materials-issue-row">
          {pickRow('issue')}
          <button type="button" className="hl-btn primary" data-variant="primary" data-testid="issue-materials" disabled={busy || !amountOk} onClick={() => act('issueMaterials', item())}>Record issue</button>
        </div>
      )}
      {(can.return || can.extra) && (
        <details className="hl-mat-more">
          <summary>More</summary>
          {!can.issue && <div className="hl-mat-act">{pickRow('return')}</div>}
          <div className="hl-mat-act">
            {can.return && <button type="button" className="hl-btn" data-testid="return-materials" disabled={busy || !amountOk} onClick={() => act('returnMaterials', item())}>Record return</button>}
            {can.extra && (
              <>
                {reasonSelect('extra')}
                <button type="button" className="hl-btn" data-testid="extra-materials" disabled={busy || !amountOk || !reason} onClick={() => act('requestExtraMaterials', { items: [item()], reason })}>Ask for extra</button>
              </>
            )}
          </div>
        </details>
      )}

      {view.recon?.lines.filter((l) => l.excess > 0).map((l) => (
        <div key={keyOf(l)} className={`hl-mat-recon ${l.status}`} data-testid="materials-recon">
          <p><Icon name={l.status === 'accepted' || l.status === 'recover' ? 'check' : 'scale'} /> {l.words}{l.amount !== undefined ? ` ${money(l.amount)}.` : ''}</p>
          {l.canDecide && (
            <div className="hl-mat-act">
              {reasonSelect('decide')}
              <button type="button" className="hl-btn primary" data-variant="primary" data-testid="recover-materials" disabled={busy || !reason} onClick={() => decide(l, 'recover')}>Recover</button>
              <button type="button" className="hl-btn" data-testid="accept-materials" disabled={busy || !reason} onClick={() => decide(l, 'accept')}>Accept</button>
            </div>
          )}
          <Why>{[l.policyCite ?? 'Not on the Materials policy: no wastage added', l.procedureCite, l.needs ? `${l.needs} decides` : ''].filter(Boolean).join('. ')}</Why>
        </div>
      ))}

      <div className="hl-mat-foot">
        {/* The small print in one place: where the limits come from, the policy page and the tax line. */}
        <Why label="About these numbers">
          <span className="hl-mat-about">
            <span>{view.note}{view.policy ? '' : ` ${view.policyNote}`}</span>
            {view.taxNote && <span>{view.taxNote}</span>}
            {view.policy ? (
              view.policy.url ? <a className="hl-mat-cite" href={view.policy.url} target="_blank" rel="noreferrer" data-testid="materials-policy" title={`Opens ${view.policy.title} in Confluence`}>{view.policy.cite}</a> : <span className="hl-mat-boq" data-testid="materials-policy">{view.policy.cite}</span>
            ) : (
              <span className="hl-mat-boq" data-testid="materials-policy">No Materials policy</span>
            )}
          </span>
        </Why>
        {editable && (
          <button type="button" className="hl-btn" data-testid="send-materials" disabled={busy || !!firstProblem || nothing} onClick={send}>
            {busy ? 'Sending' : 'Send to purchasing'}
          </button>
        )}
      </div>
      {(firstProblem || nothing || err) && (
        <p id={errId} className="hl-mat-error" role="alert">
          {firstProblem ?? (nothing ? 'Every quantity is 0, so there is nothing to send.' : err)}
        </p>
      )}
      {retry && (
        <div className="hl-mat-act">
          <button type="button" className="hl-btn" data-testid="materials-demo-override" disabled={busy} onClick={() => act(retry.name, { ...retry.payload, demoOverride: true })}>Continue as this role (you hold both roles)</button>
          <span className="hl-mat-note">Logged as a one-person override. With one-person mode off this needs a different person.</span>
        </div>
      )}
      </details>
    </section>
  );
}
