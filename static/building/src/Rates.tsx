// Settings > Contractors > Rates: the customer's own rates per work order. Labor per person-day (per day, the crew
// claimed capped by the daily headcount) and a rate per unit for each material. Blank means no rate: the bill
// check then says "no rate" instead of guessing. Only an approver or a Jira admin can change them.
import { useEffect, useId, useState } from 'react';
import type { RatesView } from '@app/service/service';
import type { Result } from '@app/core/types';
import { money } from '@app/core/bill';
import { checkSetting } from '@app/core/legal';
import type { Finding, FlagView, RatesLegal } from '@app/core/legalTypes';
import { call } from './api';
import { Why } from './viz';
import { ErrorMsg, Notice, WhyDisabled, type Msg } from './ui';
import { Icon } from './icons';
import LegalLine from './LegalLine';
import LegalFlagCard from './LegalFlagCard';
import { reasonWhy } from './legalMath';

type Wo = RatesView['workorders'][number];
/** getRates with its legal part (the server's ratesLegal). Absent on a server without the legal desk. */
type View = RatesView & { legal?: RatesLegal };

/**
 * One legal flag with Acknowledge for the people the server allows. In the demo one person plays both sides: the
 * server's duty refusal shows first, then a labelled way to continue, as everywhere else in the demo.
 */
export function AckFlag({ flag, onDone, floors }: { flag: FlagView; onDone: () => void; floors?: { from: number; to: number } }) {
  const [kept, setKept] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ack = async (reason: string, demoOverride = false) => {
    const r = await call('legalAcknowledge', { flagId: flag.id, reason, ...(demoOverride ? { demoOverride: true } : {}) });
    if (!r.ok) {
      setKept((r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride ? reason : null);
      throw new Error(r.error.message);
    }
    setKept(null);
    onDone();
  };
  const demo = async () => {
    setBusy(true);
    setErr(null);
    try { await ack(kept!, true); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <LegalFlagCard flag={flag} onAck={ack} floors={floors} />
      {kept && <button type="button" className="hl-btn" data-testid="legal-ack-demo" disabled={busy} onClick={() => void demo()}>Acknowledge as a second person (you hold both roles)</button>}
      {err && <ErrorMsg message={err} />}
    </>
  );
}

type Refusal = { needsReason?: boolean; legal?: Finding[] };
/**
 * The save row of a work order's rates, with the rule line for the typed retainage. A deviating number asks for a
 * reason before it saves; a refusal from the server (its check is the one that counts) asks the same.
 */
export function RateSave({ result, findings, changed = false, reason, onReason, invalid, onSave, onCancel }: { result: Result<unknown> | null; findings?: Finding[]; changed?: boolean; reason: string; onReason: (v: string) => void; invalid?: boolean; onSave: () => void; onCancel: () => void }) {
  const id = useId();
  const refused = result && !result.ok ? (result.error.details as Refusal | undefined) : undefined;
  const shown = refused?.needsReason && refused.legal ? refused.legal : findings;
  const asks = !!refused?.needsReason || (changed && !!findings?.some((f) => f.status === 'deviates'));
  const why = asks ? reasonWhy(reason) : undefined;
  return (
    <>
      {shown && <LegalLine findings={shown} />}
      {asks && (
        <div className="hl-field">
          <label htmlFor={id}>Why this number</label>
          <textarea id={id} className="hl-textarea" rows={2} maxLength={400} data-testid="legal-reason" value={reason} aria-describedby={`${id}-why`} onChange={(e) => onReason(e.target.value)} />
        </div>
      )}
      <div className="hl-set-actions">
        <button type="button" className="hl-btn primary" data-variant="primary" data-testid="rate-save" disabled={invalid || !!why} onClick={onSave}>{asks ? 'Save with a reason' : 'Save rates'}</button>
        <button type="button" className="hl-btn" onClick={onCancel}>Cancel</button>
        <span id={`${id}-why`} aria-live="polite"><WhyDisabled why={why} /></span>
      </div>
    </>
  );
}
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD'];
const key = (m: { name: string; unit: string }) => `${m.name.toLowerCase()}|${m.unit.toLowerCase()}`;

/**
 * How a work order is named on screen. A builder's own property has no work order numbers: its ids are made from
 * the company and trade ("C-lone-star-finishes-plumbing"), so the trade alone says which one it is.
 */
export const woLabel = (w: { woId: string; trade: string }) => (w.woId.startsWith('C-') ? w.trade : `${w.woId}, ${w.trade}`);

/** Materials the procedures name plus any already priced, each once. */
function materialsOf(w: Wo) {
  const all = new Map<string, { name: string; unit: string }>();
  for (const m of [...w.materials, ...w.materialRates]) if (!all.has(key(m))) all.set(key(m), { name: m.name, unit: m.unit });
  return [...all.values()];
}

function summary(w: Wo, currency: string, def?: number): string {
  const labour = w.labourRate !== undefined ? `Labor ${money(w.labourRate, currency)} per person-day` : 'Labor: no rate';
  const mats = materialsOf(w).map((m) => {
    const r = w.materialRates.find((x) => key(x) === key(m));
    return r ? `${m.name} ${money(r.rate, currency)}/${m.unit}` : `${m.name}: no rate`;
  });
  // Blank: the rule pack's default applies (Texas: 10%); 0 is the customer's choice of none.
  const ret = w.retentionPct !== undefined ? (w.retentionPct ? [`Retainage ${w.retentionPct}%`] : ['No retainage']) : def ? [`Retainage ${def}% (default)`] : [];
  return [labour, ...mats, ...ret].join(', ');
}

/** A rate is a plain number, or blank for no rate. The server checks again. */
const badNumber = (v: string | undefined) => !!v?.trim() && !/^\d+(\.\d+)?$/.test(v.trim());

export default function Rates() {
  const [msg, setMsg] = useState<Msg>(null);
  const [d, setD] = useState<View | null>(null);
  // The server's refusal of the last save (kept so its findings and the reason box stay on screen), and the reason typed.
  const [refusal, setRefusal] = useState<Result<unknown> | null>(null);
  const [reason, setReason] = useState('');
  const [edit, setEdit] = useState<{ woId: string; labour: string; retention: string; mats: Record<string, string> } | null>(null);
  const [currency, setCurrency] = useState('USD');
  const load = () =>
    call<View>('getRates').then((r) => {
      if (!r.ok) return;
      setD(r.data);
      setCurrency(r.data.currency);
    });
  useEffect(() => {
    load();
  }, []);
  if (!d || !d.workorders.length) return null;
  const open = (w: Wo) => { setMsg(null); setRefusal(null); setReason(''); setEdit({ woId: w.woId, labour: w.labourRate === undefined ? '' : String(w.labourRate), retention: w.retentionPct !== undefined ? String(w.retentionPct) : '', mats: Object.fromEntries(materialsOf(w).map((m) => [key(m), String(w.materialRates.find((x) => key(x) === key(m))?.rate ?? '')])) }); };
  const invalid = !!edit && (badNumber(edit.labour) || badNumber(edit.retention) || Object.values(edit.mats).some(badNumber));
  const save = async (w: Wo) => {
    if (!edit) return;
    const materialRates = materialsOf(w).filter((m) => edit.mats[key(m)]?.trim()).map((m) => ({ ...m, rate: edit.mats[key(m)] }));
    const r = await call('saveRates', { woId: w.woId, labourRate: edit.labour, materialRates, currency, retentionPct: edit.retention, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    if (!r.ok && (r.error.details as Refusal | undefined)?.needsReason) return setRefusal(r);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setRefusal(null);
    setMsg({ kind: 'success', text: `Rates saved for ${w.contractor}, ${woLabel(w)}. The pay app check uses them now.` });
    setEdit(null);
    load();
  };
  // The rule line under the retainage field: the core check run in the page as the number is typed.
  const legal = d.legal;
  const retained = (typed: string) => (typed.trim() === '' ? d.retainageDefault : Number(typed));
  const findingsFor = (w: Wo, typed: string) => {
    const v = retained(typed);
    return legal && v !== undefined && !badNumber(typed) ? checkSetting('retainagePct', v, legal.rules, { stories: legal.stories, from: w.retentionPct ?? d.retainageDefault }) : undefined;
  };
  const flagsOf = (w: Wo) => (legal?.flags ?? []).filter((f) => f.scope.kind === 'wo' && f.scope.woId === w.woId && !f.closed);
  const field = (id: string, label: string, value: string, onChange: (v: string) => void, extra?: { testId?: string; placeholder?: string }) => (
    <div className="hl-field" key={id}>
      <label htmlFor={id}>{label}</label>
      <input id={id} className="hl-input" inputMode="decimal" autoComplete="off" value={value} placeholder={extra?.placeholder} data-testid={extra?.testId} aria-invalid={badNumber(value)} aria-describedby={badNumber(value) ? `${id}-err` : undefined} onChange={(e) => onChange(e.target.value)} />
      {badNumber(value) && <span className="hl-field-err" id={`${id}-err`}>Use a number, like 300.</span>}
    </div>
  );
  return (
    <section className="hl-set-sec hl-rates" data-testid="rates" aria-labelledby="rates-h">
      <div className="hl-set-sechead">
        <h3 id="rates-h">Rates</h3>
        {d.canEdit && (
          <div className="hl-rate-cur">
            <label htmlFor="rate-cur">Currency</label>
            <select id="rate-cur" className="hl-select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {[...new Set([d.currency, ...CURRENCIES])].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="hl-field-help">Your own rates. Blank means no rate. <Why>Labor is per person-day: each day, the crew claimed up to the crew counted on site that day (the daily crew count). Material is per unit. Rows with no rate stay out of the bill check totals.</Why></div>
      <ul className="hl-rate-list">
        {d.workorders.map((w) => (
          <li key={w.woId} data-testid={`rates-${w.woId}`} className={edit?.woId === w.woId ? 'editing' : undefined}>
            {/* One contractor per fold: the name at sight, its rates and Edit on a tap. */}
            <details className="hl-rate-fold" data-testid={`rates-fold-${w.woId}`}>
            <summary className="hl-rate-who"><b>{w.contractor}</b><small>{woLabel(w)}</small>{flagsOf(w).length > 0 && <span className="hl-rate-flag" title="A legal flag is on this work order"><Icon name="scale" size={14} /><span className="hl-sr" data-sr>A legal flag is on this work order</span></span>}</summary>
            {edit?.woId === w.woId ? (
              <div className="hl-rate-edit">
                <div className="hl-rate-fields">
                  {field(`rl-${w.woId}`, 'Labor per person-day', edit.labour, (v) => setEdit({ ...edit, labour: v }), { testId: 'rate-labour' })}
                  {materialsOf(w).map((m, i) => field(`rm-${w.woId}-${i}`, `${m.name} per ${m.unit}`, edit.mats[key(m)] ?? '', (v) => setEdit({ ...edit, mats: { ...edit.mats, [key(m)]: v } })))}
                  {field(`rr-${w.woId}`, 'Retainage % on each pay application (optional)', edit.retention, (v) => { setRefusal(null); setEdit({ ...edit, retention: v }); }, { testId: 'rate-retention', placeholder: d.retainageDefault !== undefined ? `${d.retainageDefault} (default)` : '0' })}
                </div>
                <RateSave result={refusal} findings={findingsFor(w, edit.retention)} changed={retained(edit.retention) !== (w.retentionPct ?? d.retainageDefault)} reason={reason} onReason={setReason} invalid={invalid} onSave={() => save(w)} onCancel={() => setEdit(null)} />
                <Notice msg={msg?.kind === 'error' ? msg : null} />
              </div>
            ) : (
              <>
                <span className="hl-rate-sum" data-testid="rate-sum">{summary(w, d.currency, d.retainageDefault)}</span>
                {d.canEdit && <button type="button" className="hl-btn subtle" data-testid={`rates-edit-${w.woId}`} aria-label={`Edit rates for ${w.contractor}, ${w.trade}`} onClick={() => open(w)}>Edit rates</button>}
                {flagsOf(w).map((f) => <AckFlag key={f.id} flag={f} onDone={load} />)}
              </>
            )}
            </details>
          </li>
        ))}
      </ul>
      {!edit && <Notice msg={msg} />}
      {!d.canEdit && <p className="hl-field-help">An approver or a Jira admin changes rates.</p>}
    </section>
  );
}
