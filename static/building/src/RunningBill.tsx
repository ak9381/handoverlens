// Bill check > Pay application (stored as a running bill, RA-1, RA-2): the billing engineer imports the contractor's
// pay application (CSV, parsed here, checked again on the server), SmartSnagFix reconciles each line against what it
// proved, and the engineer certifies the sheet. It is the work order's headline on the Bills tab. A line certified above the recommendation needs a reason. Certified sheets are read only.
import { useEffect, useState } from 'react';
import type { RunningBillList, RunningBillSheet } from '@app/service/service';
import { billLabel, billNoFromFileName, cumulativeLine, guessMapping, linesFromCsv, parseCsv, RA_FIELDS, sheetCsv, type Cumulative, type RaField, type RaMapping, type ReconLine, withheldLabel } from '@app/core/runningBill';
import { money } from '@app/core/bill';
import { fmtDate } from '@app/core/rera';
import type { RulesPack } from '@app/core/rules';
import { call } from './api';
import { download } from './download';
import { billWords, payApp, unitWord } from './words';
import { Icon } from './icons';
import { BigNums, ProgressBar, ReasonChips, StackBar } from './viz';

type Override = { quantity: string; reason: string };

// The import's column names in US words (the field ids stay as the server knows them).
const FIELD_LABEL: Partial<Record<RaField, string>> = { part: 'Part (SOV or labor)', boqCode: 'SOV code' };

/** onMapping: the column check is open, so the sheet below (and its Certify bar) steps aside for the bill being imported. */
function Import({ woId, next, onDone, onMapping }: { woId: string; next: string; onDone: (billNo: string) => void; onMapping?: (open: boolean) => void }) {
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
    if (!/\.csv$/i.test(f.name)) return setErr('SmartSnagFix reads CSV. In Excel: File, Save As, CSV, then pick that file.');
    const parsed = parseCsv(await f.text());
    if (parsed.length < 2) return setErr('That file has no lines under the header.');
    setFile(f.name);
    // The number the file names ("aquaseal-ra3.csv" is RA-3), else the next free one at the time of this import.
    setBillNo(billNoFromFileName(f.name) ?? next);
    setRows(parsed);
    setMap(guessMapping(parsed[0]));
  };
  useEffect(() => {
    onMapping?.(!!rows);
  }, [rows, onMapping]);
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
      <label className="hl-btn" htmlFor={`ra-file-${woId}`} title="Excel? Save as CSV from Excel first.">Import pay app (CSV)</label>
      <input id={`ra-file-${woId}`} type="file" accept=".csv,text/csv" hidden data-testid="ra-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); }} />
      {rows && preview && (
        <div className="hl-card-box" data-testid="ra-mapping">
          <b>{file}</b>: check which column is which.
          <div className="hl-ra-map">
            {RA_FIELDS.map((f) => (
              <label key={f.field}>
                {FIELD_LABEL[f.field] ?? f.label}{f.required ? '' : ' (optional)'}
                <select className="hl-select" data-testid={`ra-map-${f.field}`} value={map[f.field] ?? ''} onChange={(e) => setMap({ ...map, [f.field]: e.target.value === '' ? undefined : Number(e.target.value) } as Record<RaField, number | undefined>)}>
                  <option value="">{f.required ? 'Pick a column' : 'None'}</option>
                  {rows[0].map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="hl-ra-map">
            <label>Pay app number<input className="hl-input" inputMode="numeric" value={billNo.replace(/^RA-?/i, '')} data-testid="ra-billno" onChange={(e) => setBillNo(`RA-${e.target.value.replace(/\D/g, '')}`)} /></label>
            <label>Period from (optional)<input className="hl-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>to (optional)<input className="hl-input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <p className="hl-ra-note" data-testid="ra-preview">{preview.lines.length} {preview.lines.length === 1 ? 'line' : 'lines'} read{preview.problems.length ? `. ${preview.problems.join(' ')}` : '.'}</p>
          <button className="hl-btn primary" disabled={busy || !preview.lines.length} onClick={save} data-testid="ra-import-go">Import {payApp(billNo)}</button>
        </div>
      )}
      {err && <div className="hl-msg error">{err}</div>}
    </div>
  );
}

const trim = (n: number) => String(Number(n.toFixed(2)));
const lineReasons = (l: ReconLine) => [...l.reasons.map(billWords), ...(l.noRate ? [`${l.noRate}, not in the totals`] : []), ...(l.override ? [`override: ${l.override.reason}`] : [])];

/** Each line as one compact row: what it is, a mini bar (billed outline, certifiable green, the rest hatched), two amounts, reason chips. */
const KIND_LABEL: Record<string, string> = { boq: 'quantity (SOV)', labour: 'labor', material: 'material' };

function Lines({ lines, currency, edit, certified, overrides, setOverrides }: { lines: ReconLine[]; currency: string; edit: boolean; certified: boolean; overrides: Record<number, Override>; setOverrides: (o: Record<number, Override>) => void }) {
  const m = (n: number) => money(n, currency);
  const okWord = certified ? 'certified' : 'certifiable';
  return (
    <ul className="hl-ra-lines" data-testid="ra-lines">
      {lines.map((l) => {
        const o = overrides[l.no];
        const where = [l.issueKey && `${l.issueKey}${l.seq ? ` step ${l.seq}` : ''}`, l.day && fmtDate(`${l.day}T12:00:00Z`), l.kind && (KIND_LABEL[l.kind] ?? l.kind)].filter(Boolean).join(' · ');
        const held = l.difference > 0 || !!l.override;
        return (
          <li key={l.no} className={held ? 'over' : ''} data-testid={`ra-line-${l.no}`}>
            <span className="hl-sr">Line {l.no}, {l.description}, {where}: billed {l.quantity} {l.unit} {m(l.amount)}, proven {l.proven}, {okWord} {l.certified}{l.override ? ` (recommended ${l.certifiable})` : ''} {m(l.certifiedAmount)}, withheld {m(l.holdAmount)}.</span>
            <div className="hl-ra-line-top" aria-hidden="true">
              <span className="hl-ra-no">{l.no}</span>
              <span className="hl-ra-what" title={`${l.description}${where ? ` · ${where}` : ''}`}><b>{l.description}</b><small>{where}</small></span>
              <span className="hl-ra-amts">
                <b className="ok">{m(l.certifiedAmount)}<small> {okWord}</small></b>
                {l.holdAmount > 0 && <b className="hold">{m(l.holdAmount)}<small> withheld</small></b>}
              </span>
            </div>
            <div className="hl-ra-line-bar" aria-hidden="true" title={`Billed ${trim(l.quantity)} ${l.unit} (${m(l.amount)}) · proven ${trim(l.proven)} · certifiable ${trim(l.certified)}`}>
              <ProgressBar fill={l.certified} outline={l.quantity} scale={Math.max(l.quantity, l.certified, 1e-9)} held={l.certified < l.quantity} label="" />
              <span className="hl-boqbar-n"><b>{trim(l.certified)}</b> of {trim(l.quantity)} {unitWord(l.quantity, l.unit)}</span>
            </div>
            <div className="hl-ra-line-foot">
              <ReasonChips reasons={lineReasons(l)} tone={l.noRate && !l.reasons.length ? 'none' : 'hold'} />
              {edit && (
                <span className="hl-ra-override">
                  <input className="hl-input" inputMode="decimal" placeholder="Certify instead" aria-label={`Certify line ${l.no} instead`} value={o?.quantity ?? ''} data-testid={`ra-ov-${l.no}`} onChange={(e) => setOverrides({ ...overrides, [l.no]: { quantity: e.target.value, reason: o?.reason ?? '' } })} />
                  {o?.quantity && <input className="hl-input" placeholder="Reason" aria-label={`Reason for line ${l.no}`} value={o.reason} data-testid={`ra-ov-why-${l.no}`} onChange={(e) => setOverrides({ ...overrides, [l.no]: { ...o, reason: e.target.value } })} />}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The running account: per BOQ item one bar on the contract quantity, split into previous, this bill and the balance. */
function Account({ c, currency }: { c: Cumulative; currency: string }) {
  const m = (n: number) => money(n, currency);
  return (
    <div className="hl-ra-account" data-testid="ra-cumulative">
      <span className="hl-sr" data-testid="ra-cumulative-line">{billWords(cumulativeLine(c, currency))}</span>
      <div className="hl-bignums small" aria-hidden="true">
        <div className="hl-bignum prev"><b>{m(c.previousAmount)}</b><span>Previous{c.previousBills.length ? ` (${c.previousBills.map(payApp).join(', ')})` : ''}</span></div>
        <div className="hl-bignum ok"><b>{m(c.thisAmount)}</b><span>This bill</span></div>
        <div className="hl-bignum"><b>{m(c.toDateAmount)}</b><span>To date</span></div>
        {c.retentionPct > 0 && <div className="hl-bignum"><b>{m(c.net)}</b><span>Net after {trim(c.retentionPct)}% retainage</span></div>}
      </div>
      {c.lines.length > 0 && (
        <ul className="hl-ra-cum" data-testid="ra-cumulative-table">
          {c.lines.map((l) => {
            const scale = Math.max(l.contractQty, l.toDateQty, 1e-9);
            const pct = (n: number) => `${Math.max(0, (n / scale) * 100)}%`;
            return (
              <li key={l.code} data-testid={`ra-cum-${l.code}`}>
                <span className="hl-sr">{l.code} {l.description}: contract {trim(l.contractQty)} {l.unit}. Previous {trim(l.previousQty)} {l.unit} {m(l.previousAmount)} · This bill {trim(l.thisQty)} {l.unit} {m(l.thisAmount)} · To date {trim(l.toDateQty)} {l.unit} {m(l.toDateAmount)} · Balance {trim(l.balanceQty)} {l.unit}</span>
                <span className="hl-ra-cum-what" aria-hidden="true" title={l.description}><b>{l.code}</b> <small>{l.description}</small></span>
                <span className="hl-seg" aria-hidden="true">
                  {l.previousQty > 0 && <i className="prev" style={{ width: pct(l.previousQty) }} title={`Previous ${trim(l.previousQty)} ${l.unit}, ${m(l.previousAmount)}`} />}
                  {l.thisQty > 0 && <i className="ok" style={{ width: pct(l.thisQty) }} title={`This bill ${trim(l.thisQty)} ${l.unit}, ${m(l.thisAmount)}`} />}
                  {l.balanceQty > 0 && <i className="bal" style={{ width: pct(l.balanceQty) }} title={`Balance ${trim(l.balanceQty)} ${l.unit}`} />}
                </span>
                <span className="hl-boqbar-n" aria-hidden="true"><b>{trim(l.toDateQty)}</b> of {trim(l.contractQty)} {l.unit}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Billed, certifiable (or certified) and withheld as three big numbers, and the bill as one stacked bar: certifiable
 * green, withheld red, no rate grey. The withheld total names its pay application ("Pay app #1 withheld"), so it never
 * reads as the step claims' withheld total under it; the CSV and the Confluence page keep the sheet's own column
 * name, "Hold".
 */
function Header({ s, certified }: { s: RunningBillSheet['sheet']; certified: boolean }) {
  const m = (n: number) => money(n, s.currency);
  const noRateAmount = s.lines.filter((l) => l.noRate).reduce((n, l) => n + l.amount, 0);
  const ok = s.overrides ? s.totals.certified : s.totals.certifiable;
  // One word per meaning: "Certifiable" is SmartSnagFix's recommendation, "Certified" is a person's signature.
  const okLabel = certified || s.overrides ? 'Certified' : 'Certifiable';
  const held = withheldLabel(billLabel(s.billNo));
  const extra = `${s.noRate ? ` · ${s.noRate} ${s.noRate === 1 ? 'line' : 'lines'} with no rate, not in the totals` : ''}${s.overrides ? ` · ${s.overrides} ${s.overrides === 1 ? 'line' : 'lines'} certified above the recommendation, with a reason` : ''}`;
  return (
    <div className="hl-bill-strip hl-ra-head">
      <BigNums
        testid="ra-totals"
        sentence={`Billed ${m(s.totals.billed)} · ${okLabel} ${m(ok)} · ${held} ${m(s.totals.hold)}${extra}`}
        items={[
          { label: 'Billed', value: m(s.totals.billed), testid: 'ra-big-billed' },
          { label: okLabel, value: m(ok), tone: 'ok', testid: 'ra-big-ok' },
          { label: held, value: m(s.totals.hold), tone: s.totals.hold ? 'hold' : 'plain', testid: 'ra-big-hold' },
        ]}
      />
      <StackBar
        testid="ra-stack"
        label={`${okLabel} ${m(ok)}, withheld ${m(s.totals.hold)}${noRateAmount ? `, no rate ${m(noRateAmount)} billed` : ''}`}
        segs={[
          { value: ok, tone: 'ok', label: `${okLabel} ${m(ok)}` },
          { value: s.totals.hold, tone: 'hold', label: `${held} ${m(s.totals.hold)}` },
          { value: noRateAmount, tone: 'none', label: `No rate: ${m(noRateAmount)} billed, not in the totals` },
        ]}
      />
      <div className="hl-stack-key" aria-hidden="true"><span><i className="ok" />{okLabel.toLowerCase()}</span><span><i className="hold" />withheld</span>{noRateAmount > 0 && <span><i className="none" />no rate</span>}{s.overrides ? <span><Icon name="warning" size={12} /> {s.overrides} override{s.overrides === 1 ? '' : 's'}</span> : null}</div>
    </div>
  );
}

/** The rules pack fields a date needs: dates read in the property's zone. */
export type DateRules = Pick<RulesPack, 'locale' | 'timeZone'>;

/** onShown: which bill is on screen, so the bill check above can name it. onReady: the list and the open bill have
 * loaded (or failed), so what the bill check puts under this card can appear without being pushed down. */
export default function RunningBill({ woId, refreshKey, onChanged, onShown, onReady, rules }: { woId: string; refreshKey: number; onChanged?: () => void; onShown?: (billNo: string | null) => void; onReady?: () => void; rules?: DateRules }) {
  const [list, setList] = useState<RunningBillList | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState<RunningBillSheet | null>(null);
  const [overrides, setOverrides] = useState<Record<number, Override>>({});
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mapping, setMapping] = useState(false);
  const [listDone, setListDone] = useState(false);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  useEffect(() => {
    call<RunningBillList>('runningBills', { woId }).then((r) => {
      setListDone(true);
      if (!r.ok) return setList(null);
      setList(r.data);
      // The open pay application leads: the first not yet certified (the one Certify acts on), else the latest.
      setPick((p) => p ?? r.data.bills.find((b) => b.status !== 'certified')?.billNo ?? r.data.bills[r.data.bills.length - 1]?.billNo ?? null);
    });
  }, [woId, refreshKey, tick]);
  useEffect(() => {
    if (!pick) return setSheet(null);
    call<RunningBillSheet>('runningBillSheet', { woId, billNo: pick }).then((r) => {
      setSheet(r.ok ? r.data : null);
      setSheetFor(pick);
    });
    setOverrides({});
  }, [woId, pick, refreshKey, tick]);
  // While a new bill's columns are being checked, no sheet is on screen: the Certify bar never names another bill.
  const shownNo = mapping ? null : sheet?.sheet.billNo ?? null;
  useEffect(() => {
    onShown?.(shownNo);
  }, [shownNo, onShown]);
  const ready = listDone && (!pick || sheetFor === pick);
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);
  if (!list) return null;
  const certify = async () => {
    if (!sheet) return;
    setBusy(true);
    setMsg(null);
    const ov = Object.entries(overrides).filter(([, o]) => o.quantity.trim() !== '').map(([no, o]) => ({ no: Number(no), quantity: o.quantity, reason: o.reason }));
    const r = await call<{ pageUrl?: string; pageError?: string }>('certifyRunningBill', { woId, billNo: sheet.sheet.billNo, overrides: ov, importedAt: sheet.importedAt });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg(r.data.pageError ? { kind: 'warning', text: `Certified. ${r.data.pageError}` } : { kind: 'success', text: `${payApp(sheet.sheet.billNo)} certified and written to Confluence.` });
    setTick((t) => t + 1);
    // A certified bill changes what later bills may certify: the BOQ cards beside it reload too.
    onChanged?.();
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
      <h3 className="hl-bill-sub" title="The contractor's bill, line by line, against what SmartSnagFix proved"><Icon name="scale" size={15} /> Pay application <small>the contractor's bill, checked line by line</small></h3>
      {list.bills.length > 0 && (
        <div className="hl-chips" role="group" aria-label="Pay applications">
          {list.bills.map((b) => <button key={b.billNo} aria-pressed={pick === b.billNo} data-testid={`ra-${b.billNo}`} onClick={() => setPick(b.billNo)}>{payApp(b.billNo)} · {b.status === 'certified' ? 'certified' : 'to certify'}</button>)}
        </div>
      )}
      {!list.bills.length && <div className="hl-cq-empty">No pay application imported for {woId} yet.</div>}
      {list.canImport && <Import woId={woId} next={list.nextBillNo} onMapping={setMapping} onDone={(no) => { setPick(no); setTick((t) => t + 1); onChanged?.(); }} />}
      {s && sheet && !mapping && (
        <div className="hl-ra-sheet" data-testid="ra-sheet">
          <div className="hl-bill-head">
            <span>{payApp(s.billNo)}{s.from || s.to ? <small className="hl-bill-record"> · {s.from ? fmtDate(`${s.from}T12:00:00Z`) : ''} to {s.to ? fmtDate(`${s.to}T12:00:00Z`) : ''}</small> : null}{sheet.sample && <span className="hl-tag none" data-testid="ra-sample">Fictional sample bill</span>}</span>
            <button className="hl-link" data-testid="ra-csv" onClick={() => download(`${s.billNo}-certification-${s.woId}.csv`, sheetCsv(s))}>Download CSV</button>
          </div>
          <Header s={s} certified={sheet.status === 'certified'} />
          {s.cumulative && <Account c={s.cumulative} currency={s.currency} />}
          <p className="hl-ra-note hl-ra-status" data-testid="ra-status">
            {sheet.status === 'certified' ? <><Icon name="lock" size={14} /> Certified by {sheet.certifiedBy} on {fmtDate(sheet.certifiedAt, rules)}. Read only.{' '}{sheet.pageUrl ? <a href={sheet.pageUrl} target="_blank" rel="noreferrer" data-testid="ra-page">Confluence page</a> : <button className="hl-btn subtle" onClick={writePage}>Write the Confluence page</button>}</> : <><Icon name="clock" size={14} /> Not certified yet <small title={`Imported by ${sheet.importedBy} on ${fmtDate(sheet.importedAt, rules)}`}>· imported by {sheet.importedBy}, {fmtDate(sheet.importedAt, rules)}</small></>}
          </p>
          <Lines lines={s.lines} currency={s.currency} edit={sheet.canCertify} certified={sheet.status === 'certified'} overrides={overrides} setOverrides={setOverrides} />
          {sheet.canCertify && (
            <div className="hl-ra-certify">
              <button className="hl-btn primary big" disabled={busy} onClick={certify} data-testid="ra-certify"><Icon name="check" size={18} /> Certify {payApp(s.billNo)}</button>
              <span className="hl-ra-note" title="SmartSnagFix recommends; you certify. A line certified above the recommendation needs a reason.">You certify. Overrides need a reason.</span>
            </div>
          )}
          {msg && <div className={`hl-msg ${msg.kind}`} data-testid="ra-msg">{msg.text}</div>}
          <details className="hl-bill-how"><summary>How this is worked out</summary><p className="hl-bill-note">{billWords(sheet.note)}</p></details>
        </div>
      )}
    </div>
  );
}
