// Schedule of values (BOQ internally) + labor. Two parts of a pay application, kept separate and related by SOV code:
// - BoqCards (Bills tab, under the step claims): one line with what is withheld, opening to one card per BOQ item. Done and signed against
//   the contract, labour billed, seen on site and justified at your norm, then what to certify and what to hold.
// - BoqEditor (Settings): the customer's BOQ per work order (code, description, unit, contract quantity, rate, the
//   procedure that proves it, your norm) and the labour tolerance. Only an approver or a Jira admin saves it.
// Numbers come from the server (src/service/billing.ts); nothing here decides or prices.
import { useEffect, useState } from 'react';
import type { BoqStatus, BoqView, RatesView } from '@app/service/service';
import type { BoqItem } from '@app/core/boq';
import { money } from '@app/core/bill';
import { call } from './api';
import { Icon } from './icons';
import { ProgressBar, ReasonChips, Why } from './viz';
import { woLabel } from './Rates';
import { billWords, payApp } from './words';

/** A section folded to one line: its name, its withheld amount, and Show. `testid-show` is the button. */
export function FoldLine({ what, amount, open, onToggle, controls, testid }: { what: string; amount: string; open: boolean; onToggle: () => void; controls: string; testid: string }) {
  return (
    <p className="hl-bill-fold" data-testid={testid}>
      <b>{what}:</b> {amount} <button className="hl-link" onClick={onToggle} aria-expanded={open} aria-controls={controls} data-testid={`${testid}-show`}>{open ? 'Hide' : 'Show'}</button>
    </p>
  );
}

/** "$960 withheld", "nothing withheld" or "no rates entered", for a fold line. */
export const heldWords = (withheld: number, priced: boolean, currency: string) => (!priced ? 'no rates entered' : withheld > 0 ? `${money(withheld, currency)} withheld` : 'nothing withheld');

type Card = BoqStatus['cards'][number];

const trim = (n: number) => String(Number(n.toFixed(2)));

/** One BOQ item: a progress bar (inspected filled, billed outline) on the contract quantity, labour as a second bar, two amounts and the reasons as chips. */
function CardBox({ c, currency }: { c: Card; currency: string }) {
  const reasons = [...(c.boq?.reasons ?? []), ...(c.labour?.reasons ?? [])];
  const billed = c.boq?.billed ?? 0;
  const scale = Math.max(c.contractQty, billed, c.done, 1e-9);
  const lab = c.labour;
  return (
    <div className={`hl-boqcard${c.exception ? ' over' : ''}`} data-testid={`boq-card-${c.code}`}>
      <div className="hl-boqcard-head">
        <b>{c.code} <span>{c.description}</span></b>
        <span className={`hl-tag ${c.exception ? 'open' : 'verified'}`}>{c.exception ? 'Withheld' : 'Clear'}</span>
      </div>
      <span className="hl-sr" data-sr data-testid={`boq-line-${c.code}`}>{c.line.replace(`${c.code} ${c.description}, `, '')}</span>
      <div className="hl-boqbar" aria-hidden="true" title={`Inspected ${trim(c.done)} ${c.unit}${c.boq ? `, billed ${trim(billed)}` : ''}, contract ${trim(c.contractQty)}${c.rate !== undefined ? `, ${money(c.rate, currency)} per ${c.unit}` : ', no rate'}`}>
        <Icon name="ruler" size={15} />
        <ProgressBar fill={c.done} outline={billed} scale={scale} held={billed > c.done} label="" />
        <span className="hl-boqbar-n"><b>{trim(c.done)}</b> of {trim(c.contractQty)} {c.unit} inspected</span>
      </div>
      {lab && (
        <div className="hl-boqbar" aria-hidden="true" title={`Labor billed ${trim(lab.billed)}, seen on site ${trim(lab.seen)}${lab.justified !== undefined ? `, justified ${trim(lab.justified)} at your norm` : ''}, certifiable ${trim(lab.certifiable)} person-days`}>
          <Icon name="crew" size={15} />
          <ProgressBar fill={lab.certifiable} outline={lab.billed} scale={Math.max(lab.billed, lab.seen, 1e-9)} held={lab.certifiable < lab.billed} label="" />
          <span className="hl-boqbar-n"><b>{trim(lab.certifiable)}</b> of {trim(lab.billed)} person-days certifiable</span>
        </div>
      )}
      <span className="hl-sr" data-sr>SOV billed {trim(billed)} {c.unit}, certifiable {trim(c.boq?.certifiable ?? 0)}{lab ? `. Labor billed ${trim(lab.billed)}, certifiable ${trim(lab.certifiable)} person-days` : ''}.</span>
      <div className="hl-boqcard-foot">
        <span data-testid={`boq-amounts-${c.code}`} className="hl-boq-amts">
          <span className="hl-sr" data-sr>{c.amounts}</span>
          {c.amounts.startsWith('Certify') ? (
            <span aria-hidden="true"><b className="ok">{money(c.certifiableAmount, currency)}</b> <small>certifiable</small> <b className="hold">{money(c.holdAmount, currency)}</b> <small>withheld</small></span>
          ) : (
            <small aria-hidden="true">{c.amounts}</small>
          )}
        </span>
        <ReasonChips reasons={reasons} testid={`boq-why-${c.code}`} />
      </div>
    </div>
  );
}

/** One card per BOQ item on a work order, held items first. Mount under the running bill on the Bills tab. */
export function BoqCards({ woId, refreshKey }: { woId: string; refreshKey?: number }) {
  const [d, setD] = useState<BoqStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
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
  // Folded to one line naming the items with money withheld: the pay application above is the screen's headline.
  const held = d.cards.filter((c) => c.holdAmount > 0);
  const total = held.reduce((n, c) => n + c.holdAmount, 0);
  const amount = held.length ? `${held.map((c) => c.code).join(', ')} ${money(total, d.currency)} withheld` : 'nothing withheld';
  return (
    <section className="hl-boq" data-testid="boq-cards" aria-label={`Schedule of values items on ${d.woId}`}>
      <FoldLine what="Schedule of values" amount={amount} open={open} onToggle={() => setOpen(!open)} controls={`boq-${d.woId}`} testid="boq-fold" />
      {open && (
        <div id={`boq-${d.woId}`} className="hl-bill-fold-body">
          <p className="hl-bill-relate">
            {d.billNo ? `${payApp(d.billNo)}${d.billStatus === 'certified' ? ' (certified)' : ''}` : 'Not on a pay application yet'}{' '}
            {d.ratesNote && <span className="hl-tag none">{d.ratesNote}</span>}
          </p>
          <div className="hl-boqcards">{d.cards.map((c) => <CardBox key={c.code} c={c} currency={d.currency} />)}</div>
          <p className="hl-bill-note">{billWords(d.note)} Labor tolerance {d.tolerance}.</p>
        </div>
      )}
    </section>
  );
}

type Row = { code: string; description: string; unit: string; contractQty: string; rate: string; procedureId: string; normQty: string };
const toRow = (i: BoqItem): Row => ({ code: i.code, description: i.description, unit: i.unit, contractQty: String(i.contractQty), rate: i.rate === undefined ? '' : String(i.rate), procedureId: i.procedureId ?? '', normQty: i.norm ? String(i.norm.qty) : '' });
const blankRow = (unit = ''): Row => ({ code: '', description: '', unit, contractQty: '', rate: '', procedureId: '', normQty: '' });

/** The customer's BOQ for one work order. Mount in Settings next to Rates; read only unless the server says canEdit. */
export function BoqEditor({ woId, trade, setMsg }: { woId: string; trade?: string; setMsg: (m: { kind: string; text: string } | null) => void }) {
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
    setMsg({ kind: 'success', text: `Schedule of values saved for ${d?.contractor ?? woId}${trade ? `, ${woLabel({ woId, trade })}` : ''}. Pay applications use it now.` });
    load();
  };
  const units = [...new Set(d.procedures.flatMap((p) => p.quantities.map((q) => q.unit)))];
  const ro = !d.canEdit;
  return (
    <div className="hl-boq-editor" data-testid="boq-editor">
      <h4 className="hl-boq-for">{d.contractor}, {trade ? woLabel({ woId: d.woId, trade }) : d.woId} {d.ratesNote && <span className="hl-tag none">{d.ratesNote}</span>}</h4>
      <div className="hl-onboard-note">
        Your own list of priced work items. <Why>Each item names the procedure that proves it; steps with a quantity on that procedure count toward it once they are verified. Your norm is the quantity one person does in a day; labor above what the quantity needs, times your tolerance, is held. Blank rate means no rate.</Why>
      </div>
      {rows.length === 0 && <p className="hl-empty hl-boq-empty" data-testid="boq-empty">No items yet. {ro ? 'An approver or a Jira admin adds them.' : 'Add the first item to check pay applications against it.'}</p>}
      <table className="hl-flats" data-testid="boq-table" hidden={rows.length === 0}>
        <thead>
          <tr><th>Code</th><th>Description</th><th>Unit</th><th>Contract quantity</th><th>Rate ({d.currency})</th><th>Proven by</th><th title="The quantity one person does in a day">Your norm (output per person-day)</th>{!ro && <th />}</tr>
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
        <label htmlFor="boq-tol">Labor tolerance</label>
        <input id="boq-tol" className="hl-input" style={{ width: 80 }} inputMode="decimal" value={tolerance} readOnly={ro} onChange={(e) => setTolerance(e.target.value)} data-testid="boq-tolerance" />
        <small>1.2 holds labor more than 20% over your norm.</small>
      </div>
      {ro ? (
        <p className="hl-onboard-note">An approver or a Jira admin changes the schedule of values.</p>
      ) : (
        <div className="hl-row" style={{ marginTop: 8, gap: 8 }}>
          <button className="hl-btn" data-testid="boq-add" onClick={() => setRows([...rows, blankRow(units[0])])}>Add item</button>
          <button className="hl-btn primary" data-variant="primary" data-testid="boq-save" onClick={save}>Save items</button>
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
    <section data-testid="boq-settings">
      <h3>Schedule of values (SOV)</h3>
      <select className="hl-input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Work order">
        {wos.map((w) => <option key={w.woId} value={w.woId}>{w.contractor}, {woLabel(w)}</option>)}
      </select>
      {pick && <BoqEditor key={pick} woId={pick} trade={wos.find((w) => w.woId === pick)?.trade} setMsg={setMsg} />}
    </section>
  );
}
