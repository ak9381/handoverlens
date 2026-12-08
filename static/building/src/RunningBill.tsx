// Bill check > Running bill: the billing engineer imports the contractor's running account bill (CSV, parsed here,
// checked again on the server), Holdpoint reconciles each line against what it proved, and the engineer certifies
// the sheet. A line certified above the recommendation needs a reason. Certified sheets are read only.
import { useEffect, useState } from 'react';
import type { RunningBillList, RunningBillSheet } from '@app/service/service';
import { cumulativeLine, guessMapping, linesFromCsv, parseCsv, RA_FIELDS, sheetCsv, sheetTotalsLine, type Cumulative, type RaField, type RaMapping, type ReconLine } from '@app/core/runningBill';
import { money } from '@app/core/bill';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { download } from './download';

type Override = { quantity: string; reason: string };

function Import({ woId, next, onDone }: { woId: string; next: string; onDone: (billNo: string) => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [file, setFile] = useState('');
  const [map, setMap] = useState<RaMapping>({});
  const [billNo, setBillNo] = useState(next);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async (f: File) => {
    setErr(null);
    if (!/\.csv$/i.test(f.name)) return setErr('Holdpoint reads CSV. In Excel: File, Save As, CSV, then pick that file.');
    const parsed = parseCsv(await f.text());
    if (parsed.length < 2) return setErr('That file has no lines under the header.');
    setFile(f.name);
    // The next free number at the time of this import (the list moves on after each import).
    setBillNo(next);
    setRows(parsed);
    setMap(guessMapping(parsed[0]));
  };
  const preview = rows ? linesFromCsv(rows, map) : null;
  const save = async () => {
    if (!preview) return;
    setBusy(true);
    const r = await call<{ billNo: string; lines: number }>('importRunningBill', { woId, billNo, from, to, fileName: file, lines: preview.lines });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setRows(null);
    onDone(r.data.billNo);
  };
  return (
    <div className="hl-ra-import" data-testid="ra-import">
      <label className="hl-btn" htmlFor={`ra-file-${woId}`}>Import the contractor's bill (CSV)</label>
      <input id={`ra-file-${woId}`} type="file" accept=".csv,text/csv" hidden data-testid="ra-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); }} />
      <span className="hl-ra-note"> Excel? Save as CSV from Excel first.</span>
      {rows && preview && (
        <div className="hl-card-box" data-testid="ra-mapping">
          <b>{file}</b>: check which column is which.
          <div className="hl-ra-map">
            {RA_FIELDS.map((f) => (
              <label key={f.field}>
                {f.label}{f.required ? '' : ' (optional)'}
                <select className="hl-select" data-testid={`ra-map-${f.field}`} value={map[f.field] ?? ''} onChange={(e) => setMap({ ...map, [f.field]: e.target.value === '' ? undefined : Number(e.target.value) } as Record<RaField, number | undefined>)}>
                  <option value="">{f.required ? 'Pick a column' : 'None'}</option>
                  {rows[0].map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="hl-ra-map">
            <label>Bill number<input className="hl-input" value={billNo} data-testid="ra-billno" onChange={(e) => setBillNo(e.target.value.toUpperCase())} /></label>
            <label>Period from (optional)<input className="hl-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>to (optional)<input className="hl-input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <p className="hl-ra-note" data-testid="ra-preview">{preview.lines.length} {preview.lines.length === 1 ? 'line' : 'lines'} read{preview.problems.length ? `. ${preview.problems.join(' ')}` : '.'}</p>
          <button className="hl-btn primary" disabled={busy || !preview.lines.length} onClick={save} data-testid="ra-import-go">Import {billNo}</button>
        </div>
      )}
      {err && <div className="hl-msg error">{err}</div>}
    </div>
  );
}

function Lines({ lines, currency, edit, overrides, setOverrides }: { lines: ReconLine[]; currency: string; edit: boolean; overrides: Record<number, Override>; setOverrides: (o: Record<number, Override>) => void }) {
  const m = (n: number) => money(n, currency);
  return (
    <table className="hl-dtable hl-bill-table" data-testid="ra-lines">
      <thead><tr><th>Line</th><th>Billed</th><th>Proven</th><th>Certifiable</th><th>Hold, why</th>{edit && <th>Certify instead (optional)</th>}</tr></thead>
      <tbody>
        {lines.map((l) => {
          const o = overrides[l.no];
          return (
            <tr key={l.no} className={l.difference > 0 || l.override ? 'hl-bill-over' : ''} data-testid={`ra-line-${l.no}`}>
              <td data-label="Line"><b>{l.no}. {l.description}</b><small className="hl-bill-where">{[l.issueKey && `${l.issueKey}${l.seq ? ` step ${l.seq}` : ''}`, l.day && fmtDate(`${l.day}T12:00:00Z`), l.kind].filter(Boolean).join(' · ')}</small></td>
              <td data-label="Billed" className="hl-nowrap">{l.quantity} {l.unit}<small className="hl-bill-where">{m(l.amount)}</small></td>
              <td data-label="Proven">{l.proven}</td>
              <td data-label="Certifiable">{l.certified}{l.override ? <small className="hl-bill-where">recommended {l.certifiable}</small> : null}<small className="hl-bill-where">{m(l.certifiedAmount)}</small></td>
              <td data-label="Hold, why">{l.holdAmount > 0 ? <b>{m(l.holdAmount)}</b> : '-'}<small className="hl-bill-where">{[...l.reasons, ...(l.noRate ? [`${l.noRate}, not in the totals`] : []), ...(l.override ? [`override: ${l.override.reason}`] : [])].join('; ')}</small></td>
              {edit && (
                <td data-label="Certify instead" className="hl-ra-override">
                  <input className="hl-input" inputMode="decimal" aria-label={`Certify line ${l.no} instead`} value={o?.quantity ?? ''} data-testid={`ra-ov-${l.no}`} onChange={(e) => setOverrides({ ...overrides, [l.no]: { quantity: e.target.value, reason: o?.reason ?? '' } })} />
                  {o?.quantity && <input className="hl-input" placeholder="Reason" aria-label={`Reason for line ${l.no}`} value={o.reason} data-testid={`ra-ov-why-${l.no}`} onChange={(e) => setOverrides({ ...overrides, [l.no]: { ...o, reason: e.target.value } })} />}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The running account: previous certified, this bill and to date per BOQ item, and the balance left on the BOQ. */
function Account({ c, currency }: { c: Cumulative; currency: string }) {
  return (
    <div className="hl-ra-account" data-testid="ra-cumulative">
      <div className="hl-bill-totals"><b data-testid="ra-cumulative-line">{cumulativeLine(c, currency)}</b>{c.previousBills.length ? <small className="hl-bill-where">previous: {c.previousBills.join(', ')}</small> : null}</div>
      {c.lines.length > 0 && (
        <div className="hl-bill-scroll"><table className="hl-dtable hl-bill-table hl-ra-cum" data-testid="ra-cumulative-table">
          <thead><tr><th>BOQ item</th><th>Contract</th><th>Previous</th><th>This bill</th><th>To date</th><th>Balance</th></tr></thead>
          <tbody>
            {c.lines.map((l) => (
              <tr key={l.code} data-testid={`ra-cum-${l.code}`}>
                <td data-label="BOQ item"><b>{l.code}</b><small className="hl-bill-where">{l.description}</small></td>
                <td data-label="Contract" className="hl-nowrap">{l.contractQty} {l.unit}</td>
                <td data-label="Previous">{l.previousQty}<small className="hl-bill-where">{money(l.previousAmount, currency)}</small></td>
                <td data-label="This bill">{l.thisQty}<small className="hl-bill-where">{money(l.thisAmount, currency)}</small></td>
                <td data-label="To date">{l.toDateQty}<small className="hl-bill-where">{money(l.toDateAmount, currency)}</small></td>
                <td data-label="Balance" className="hl-nowrap">{l.balanceQty} {l.unit}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

export default function RunningBill({ woId, refreshKey }: { woId: string; refreshKey: number }) {
  const [list, setList] = useState<RunningBillList | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState<RunningBillSheet | null>(null);
  const [overrides, setOverrides] = useState<Record<number, Override>>({});
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call<RunningBillList>('runningBills', { woId }).then((r) => {
      if (!r.ok) return setList(null);
      setList(r.data);
      setPick((p) => p ?? r.data.bills[r.data.bills.length - 1]?.billNo ?? null);
    });
  }, [woId, refreshKey, tick]);
  useEffect(() => {
    if (!pick) return setSheet(null);
    call<RunningBillSheet>('runningBillSheet', { woId, billNo: pick }).then((r) => setSheet(r.ok ? r.data : null));
    setOverrides({});
  }, [woId, pick, refreshKey, tick]);
  if (!list) return null;
  const certify = async () => {
    if (!sheet) return;
    setBusy(true);
    setMsg(null);
    const ov = Object.entries(overrides).filter(([, o]) => o.quantity.trim() !== '').map(([no, o]) => ({ no: Number(no), quantity: o.quantity, reason: o.reason }));
    const r = await call<{ pageUrl?: string; pageError?: string }>('certifyRunningBill', { woId, billNo: sheet.sheet.billNo, overrides: ov, importedAt: sheet.importedAt });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg(r.data.pageError ? { kind: 'warning', text: `Certified. ${r.data.pageError}` } : { kind: 'success', text: `${sheet.sheet.billNo} certified and written to Confluence.` });
    setTick((t) => t + 1);
  };
  const writePage = async () => {
    if (!sheet) return;
    const r = await call<{ pageUrl?: string; pageError?: string }>('writeCertificationPage', { woId, billNo: sheet.sheet.billNo });
    setMsg(!r.ok ? { kind: 'error', text: r.error.message } : r.data.pageError ? { kind: 'warning', text: r.data.pageError } : { kind: 'success', text: 'Written to Confluence.' });
    setTick((t) => t + 1);
  };
  const s = sheet?.sheet;
  return (
    <div className="hl-ra" data-testid="running-bill">
      <h3 className="hl-bill-sub">Running bill <small>the contractor's bill, line by line, against what Holdpoint proved</small></h3>
      {list.bills.length > 0 && (
        <div className="hl-chips" role="group" aria-label="Running bills">
          {list.bills.map((b) => <button key={b.billNo} aria-pressed={pick === b.billNo} data-testid={`ra-${b.billNo}`} onClick={() => setPick(b.billNo)}>{b.billNo} · {b.status === 'certified' ? 'certified' : 'to certify'}</button>)}
        </div>
      )}
      {!list.bills.length && <div className="hl-cq-empty">No running bill imported for {woId} yet.</div>}
      {list.canImport && <Import woId={woId} next={list.nextBillNo} onDone={(no) => { setPick(no); setTick((t) => t + 1); }} />}
      {s && sheet && (
        <div className="hl-ra-sheet" data-testid="ra-sheet">
          <div className="hl-bill-head">
            <span>{s.billNo} · {s.contractor} {s.woId}{s.from || s.to ? <small className="hl-bill-record"> · {s.from ? fmtDate(`${s.from}T12:00:00Z`) : ''} to {s.to ? fmtDate(`${s.to}T12:00:00Z`) : ''}</small> : null}{sheet.sample && <span className="hl-tag none" data-testid="ra-sample">Fictional sample bill</span>}</span>
            <button className="hl-btn subtle" data-testid="ra-csv" onClick={() => download(`${s.billNo}-certification-${s.woId}.csv`, sheetCsv(s))}>Download CSV</button>
          </div>
          <div className="hl-bill-totals" data-testid="ra-totals"><b>{sheetTotalsLine(s)}</b>{s.noRate ? ` · ${s.noRate} ${s.noRate === 1 ? 'line' : 'lines'} with no rate, not in the totals` : ''}{s.overrides ? ` · ${s.overrides} ${s.overrides === 1 ? 'line' : 'lines'} certified above the recommendation, with a reason` : ''}</div>
          {s.cumulative && <Account c={s.cumulative} currency={s.currency} />}
          <p className="hl-ra-note" data-testid="ra-status">
            {sheet.status === 'certified' ? <>Certified by {sheet.certifiedBy} on {fmtDate(sheet.certifiedAt)}. Read only.{' '}{sheet.pageUrl ? <a href={sheet.pageUrl} target="_blank" rel="noreferrer" data-testid="ra-page">Confluence page</a> : <button className="hl-btn subtle" onClick={writePage}>Write the Confluence page</button>}</> : `Imported by ${sheet.importedBy} on ${fmtDate(sheet.importedAt)}. Not certified yet.`}
          </p>
          <Lines lines={s.lines} currency={s.currency} edit={sheet.canCertify} overrides={overrides} setOverrides={setOverrides} />
          {sheet.canCertify && (
            <div className="hl-row" style={{ marginTop: 8 }}>
              <button className="hl-btn primary" disabled={busy} onClick={certify} data-testid="ra-certify">Certify {s.billNo}</button>
              <span className="hl-ra-note">Holdpoint recommends; you certify. A line above the recommendation needs a reason.</span>
            </div>
          )}
          {msg && <div className={`hl-msg ${msg.kind}`} data-testid="ra-msg">{msg.text}</div>}
          <details className="hl-bill-how"><summary>How this is worked out</summary><p className="hl-bill-note">{sheet.note}</p></details>
        </div>
      )}
    </div>
  );
}
