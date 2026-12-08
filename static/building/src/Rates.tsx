// Settings > Contractors > Rates: the customer's own rates per work order. Labour per person-day (per day, the crew
// claimed capped by the crew muster) and a rate per unit for each material. Blank means no rate: the bill
// check then says "no rate" instead of guessing. Only an approver or a Jira admin can change them.
import { useEffect, useState } from 'react';
import type { RatesView } from '@app/service/service';
import { money } from '@app/core/bill';
import { call } from './api';
import { Why } from './viz';

type Wo = RatesView['workorders'][number];
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'INR'];
const key = (m: { name: string; unit: string }) => `${m.name.toLowerCase()}|${m.unit.toLowerCase()}`;

/** Materials the procedures name plus any already priced, each once. */
function materialsOf(w: Wo) {
  const all = new Map<string, { name: string; unit: string }>();
  for (const m of [...w.materials, ...w.materialRates]) if (!all.has(key(m))) all.set(key(m), { name: m.name, unit: m.unit });
  return [...all.values()];
}

function summary(w: Wo, currency: string): string {
  const labour = w.labourRate !== undefined ? `Labour ${money(w.labourRate, currency)} per person-day` : 'Labour: no rate';
  const mats = materialsOf(w).map((m) => {
    const r = w.materialRates.find((x) => key(x) === key(m));
    return r ? `${m.name} ${money(r.rate, currency)}/${m.unit}` : `${m.name}: no rate`;
  });
  return [labour, ...mats, ...(w.retentionPct ? [`Retention ${w.retentionPct}%`] : [])].join(' · ');
}

export default function Rates({ setMsg }: { setMsg: (m: { kind: string; text: string } | null) => void }) {
  const [d, setD] = useState<RatesView | null>(null);
  const [edit, setEdit] = useState<{ woId: string; labour: string; retention: string; mats: Record<string, string> } | null>(null);
  const [currency, setCurrency] = useState('USD');
  const load = () =>
    call<RatesView>('getRates').then((r) => {
      if (!r.ok) return;
      setD(r.data);
      setCurrency(r.data.currency);
    });
  useEffect(() => {
    load();
  }, []);
  if (!d || !d.workorders.length) return null;
  const open = (w: Wo) => setEdit({ woId: w.woId, labour: w.labourRate === undefined ? '' : String(w.labourRate), retention: w.retentionPct ? String(w.retentionPct) : '', mats: Object.fromEntries(materialsOf(w).map((m) => [key(m), String(w.materialRates.find((x) => key(x) === key(m))?.rate ?? '')])) });
  const save = async (w: Wo) => {
    if (!edit) return;
    const materialRates = materialsOf(w).filter((m) => edit.mats[key(m)]?.trim()).map((m) => ({ ...m, rate: edit.mats[key(m)] }));
    const r = await call('saveRates', { woId: w.woId, labourRate: edit.labour, materialRates, currency, retentionPct: edit.retention });
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `Rates saved for ${w.woId}. The bill check uses them now.` });
    setEdit(null);
    load();
  };
  return (
    <div className="hl-rates" data-testid="rates">
      <h3>Rates {d.ratesNote && <span className="hl-tag none">{d.ratesNote}</span>}</h3>
      <div className="hl-onboard-note">Your own rates. Blank means no rate. <Why>Labour is per person-day: each day, the crew claimed up to the crew counted on site at the muster. Material is per unit. Rows with no rate stay out of the bill check totals.</Why></div>
      {d.canEdit && (
        <div className="hl-row" style={{ marginBottom: 8 }}>
          <label htmlFor="rate-cur">Currency</label>
          <select id="rate-cur" className="hl-select" style={{ width: 'auto' }} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([d.currency, ...CURRENCIES])].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}
      <table className="hl-flats">
        <tbody>
          {d.workorders.map((w) => (
            <tr key={w.woId} data-testid={`rates-${w.woId}`}>
              <td><b>{w.contractor}</b><br /><small>{w.woId} · {w.trade}</small></td>
              {edit?.woId === w.woId ? (
                <td colSpan={2}>
                  <div className="hl-rate-fields">
                    <label>Labour per person-day<input className="hl-input" inputMode="decimal" value={edit.labour} data-testid="rate-labour" onChange={(e) => setEdit({ ...edit, labour: e.target.value })} /></label>
                    {materialsOf(w).map((m) => (
                      <label key={key(m)}>{m.name} per {m.unit}<input className="hl-input" inputMode="decimal" value={edit.mats[key(m)] ?? ''} onChange={(e) => setEdit({ ...edit, mats: { ...edit.mats, [key(m)]: e.target.value } })} /></label>
                    ))}
                    <label>Retention % on each bill (optional)<input className="hl-input" inputMode="decimal" placeholder="0" value={edit.retention} data-testid="rate-retention" onChange={(e) => setEdit({ ...edit, retention: e.target.value })} /></label>
                  </div>
                  <div className="hl-row">
                    <button className="hl-btn primary" data-testid="rate-save" onClick={() => save(w)}>Save rates</button>
                    <button className="hl-btn" onClick={() => setEdit(null)}>Cancel</button>
                  </div>
                </td>
              ) : (
                <>
                  <td>{summary(w, d.currency)}</td>
                  <td>{d.canEdit && <button className="hl-btn subtle" data-testid={`rates-edit-${w.woId}`} onClick={() => open(w)}>Edit rates</button>}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!d.canEdit && <p className="hl-onboard-note">An approver or a Jira admin changes rates.</p>}
    </div>
  );
}
