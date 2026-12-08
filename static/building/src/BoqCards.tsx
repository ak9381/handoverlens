// BOQ + labour. Two parts of a running bill, kept separate and related by BOQ code:
// - BoqCards (Bills tab, under the running bill): one card per BOQ item, held items first. Done and signed against
//   the contract, labour billed, seen on site and justified at your norm, then what to certify and what to hold.
// - BoqEditor (Settings): the customer's BOQ per work order (code, description, unit, contract quantity, rate, the
//   procedure that proves it, your norm) and the labour tolerance. Only an approver or a Jira admin saves it.
// Numbers come from the server (src/service/billing.ts); nothing here decides or prices.
import { useEffect, useState } from 'react';
import type { BoqStatus, BoqView, RatesView } from '@app/service/service';
import type { BoqItem } from '@app/core/boq';
import { money } from '@app/core/bill';
import { call } from './api';

type Card = BoqStatus['cards'][number];

function CardBox({ c, currency }: { c: Card; currency: string }) {
  const reasons = [...(c.boq?.reasons ?? []), ...(c.labour?.reasons ?? [])];
  return (
    <div className="hl-card-box" data-testid={`boq-card-${c.code}`} style={c.exception ? { borderColor: 'var(--hl-open-text)' } : undefined}>
      <div className="hl-row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <b>{c.code} {c.description}</b>
        <span className={`hl-tag ${c.exception ? 'open' : 'verified'}`}>{c.exception ? 'Hold' : 'Clear'}</span>
      </div>
      <div data-testid={`boq-line-${c.code}`} style={{ marginTop: 4 }}>{c.line.replace(`${c.code} ${c.description} · `, '')}</div>
      {c.boq && (
        <div style={{ marginTop: 4 }}>
          BOQ billed {c.boq.billed} {c.unit} · certifiable {c.boq.certifiable} {c.unit}
          {c.rate !== undefined ? ` at ${money(c.rate, currency)} per ${c.unit}` : ' · no rate'}
        </div>
      )}
      {c.labour && (
        <div style={{ marginTop: 2 }}>
          Labour billed {c.labour.billed} · certifiable {c.labour.certifiable} person-days{c.labour.noRate ? ' · no rate' : ''}
        </div>
      )}
      <div style={{ marginTop: 6 }} data-testid={`boq-amounts-${c.code}`}><b>{c.amounts}</b></div>
      {reasons.length > 0 && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }} data-testid={`boq-why-${c.code}`}>
          {reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
    </div>
  );
}

/** One card per BOQ item on a work order, held items first. Mount under the running bill on the Bills tab. */
export function BoqCards({ woId, refreshKey }: { woId: string; refreshKey?: number }) {
  const [d, setD] = useState<BoqStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    call<BoqStatus>('boqStatus', { woId }).then((r) => {
      if (!live) return;
      if (r.ok) {
        setD(r.data);
        setErr(null);
      } else setErr(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [woId, refreshKey]);
  if (err) return <div className="hl-msg error" role="alert">{err}</div>;
  if (!d || !d.cards.length) return null;
  return (
    <section className="hl-boq" data-testid="boq-cards" aria-label={`BOQ items on ${d.woId}`}>
      <h3>
        BOQ and labour {d.billNo ? `· ${d.billNo}${d.billStatus === 'certified' ? ' (certified)' : ''}` : '· no bill with a BOQ part yet'}{' '}
        {d.ratesNote && <span className="hl-tag none">{d.ratesNote}</span>}
      </h3>
      {d.cards.map((c) => <CardBox key={c.code} c={c} currency={d.currency} />)}
      <p className="hl-onboard-note">{d.note} Labour tolerance {d.tolerance}.</p>
    </section>
  );
}

type Row = { code: string; description: string; unit: string; contractQty: string; rate: string; procedureId: string; normQty: string };
const toRow = (i: BoqItem): Row => ({ code: i.code, description: i.description, unit: i.unit, contractQty: String(i.contractQty), rate: i.rate === undefined ? '' : String(i.rate), procedureId: i.procedureId ?? '', normQty: i.norm ? String(i.norm.qty) : '' });
const blankRow = (unit = ''): Row => ({ code: '', description: '', unit, contractQty: '', rate: '', procedureId: '', normQty: '' });

/** The customer's BOQ for one work order. Mount in Settings next to Rates; read only unless the server says canEdit. */
export function BoqEditor({ woId, setMsg }: { woId: string; setMsg: (m: { kind: string; text: string } | null) => void }) {
  const [d, setD] = useState<BoqView | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [tolerance, setTolerance] = useState('1.2');
  const load = () =>
    call<BoqView>('boqItems', { woId }).then((r) => {
      if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
      setD(r.data);
      setRows(r.data.items.map(toRow));
      setTolerance(String(r.data.tolerance));
    });
  useEffect(() => {
    load();
  }, [woId]);
  if (!d) return null;
  const set = (i: number, k: keyof Row, v: string) => setRows(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    const items = rows
      .filter((r) => r.code.trim() || r.description.trim())
      .map((r) => ({ code: r.code, description: r.description, unit: r.unit, contractQty: r.contractQty, rate: r.rate, procedureId: r.procedureId, ...(r.normQty.trim() ? { norm: { qty: r.normQty, unit: r.unit } } : {}) }));
    const r = await call('saveBoqItems', { woId, items, tolerance });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `BOQ saved for ${woId}. The running bill uses it now.` });
    load();
  };
  const units = [...new Set(d.procedures.flatMap((p) => p.quantities.map((q) => q.unit)))];
  const ro = !d.canEdit;
  return (
    <div className="hl-boq-editor" data-testid="boq-editor">
      <h3>BOQ for {d.woId} · {d.contractor} {d.ratesNote && <span className="hl-tag none">{d.ratesNote}</span>}</h3>
      <p className="hl-onboard-note">
        Your own bill of quantities. Each item names the procedure that proves it; steps with a quantity on that procedure count toward it once they are verified. Your norm is the quantity one person does in a day; labour above what the quantity needs, times your tolerance, is held. Blank rate means no rate.
      </p>
      <table className="hl-flats" data-testid="boq-table">
        <thead>
          <tr><th>Code</th><th>Description</th><th>Unit</th><th>Contract qty</th><th>Rate ({d.currency})</th><th>Proven by</th><th>Your norm per person-day</th>{!ro && <th />}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} data-testid={`boq-row-${i}`}>
              <td><input className="hl-input" aria-label="Code" value={r.code} readOnly={ro} onChange={(e) => set(i, 'code', e.target.value)} /></td>
              <td><input className="hl-input" aria-label="Description" value={r.description} readOnly={ro} onChange={(e) => set(i, 'description', e.target.value)} /></td>
              <td><input className="hl-input" aria-label="Unit" list="boq-units" value={r.unit} readOnly={ro} onChange={(e) => set(i, 'unit', e.target.value)} /></td>
              <td><input className="hl-input" aria-label="Contract quantity" inputMode="decimal" value={r.contractQty} readOnly={ro} onChange={(e) => set(i, 'contractQty', e.target.value)} /></td>
              <td><input className="hl-input" aria-label="Rate" inputMode="decimal" value={r.rate} readOnly={ro} onChange={(e) => set(i, 'rate', e.target.value)} /></td>
              <td>
                <select className="hl-select" aria-label="Proven by" value={r.procedureId} disabled={ro} onChange={(e) => set(i, 'procedureId', e.target.value)}>
                  <option value="">No procedure</option>
                  {[...new Set([r.procedureId, ...d.procedures.map((p) => p.procedureId)])].filter(Boolean).map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </td>
              <td><input className="hl-input" aria-label="Your norm per person-day" inputMode="decimal" value={r.normQty} readOnly={ro} placeholder={r.unit ? `${r.unit} per person-day` : ''} onChange={(e) => set(i, 'normQty', e.target.value)} /></td>
              {!ro && <td><button className="hl-btn subtle" aria-label={`Remove ${r.code || 'row'}`} onClick={() => setRows(rows.filter((_, n) => n !== i))}>Remove</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <datalist id="boq-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="hl-row" style={{ marginTop: 8, gap: 8, alignItems: 'center' }}>
        <label htmlFor="boq-tol">Labour tolerance</label>
        <input id="boq-tol" className="hl-input" style={{ width: 80 }} inputMode="decimal" value={tolerance} readOnly={ro} onChange={(e) => setTolerance(e.target.value)} data-testid="boq-tolerance" />
        <small>1.2 holds labour more than 20% over your norm.</small>
      </div>
      {ro ? (
        <p className="hl-onboard-note">An approver or a Jira admin changes the BOQ.</p>
      ) : (
        <div className="hl-row" style={{ marginTop: 8, gap: 8 }}>
          <button className="hl-btn" data-testid="boq-add" onClick={() => setRows([...rows, blankRow(units[0])])}>Add item</button>
          <button className="hl-btn primary" data-testid="boq-save" onClick={save}>Save BOQ</button>
        </div>
      )}
    </div>
  );
}


/** Settings: pick a work order, then edit its BOQ items. Uses the same work order list as Rates. */
export function BoqSettings({ setMsg }: { setMsg: (m: { kind: string; text: string } | null) => void }) {
  const [wos, setWos] = useState<{ woId: string; contractor: string; trade: string }[]>([]);
  const [pick, setPick] = useState('');
  useEffect(() => {
    call<RatesView>('getRates').then((r) => {
      if (!r.ok) return;
      setWos(r.data.workorders);
      setPick((p) => p || r.data.workorders[0]?.woId || '');
    });
  }, []);
  if (!wos.length) return null;
  return (
    <section style={{ marginTop: 18 }} data-testid="boq-settings">
      <h3 className="hl-label">BOQ items</h3>
      <select className="hl-input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Work order">
        {wos.map((w) => <option key={w.woId} value={w.woId}>{w.contractor} · {w.woId} · {w.trade}</option>)}
      </select>
      {pick && <BoqEditor key={pick} woId={pick} setMsg={setMsg} />}
    </section>
  );
}
