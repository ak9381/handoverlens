// Bill check > Pay application (stored as a running bill, RA-1, RA-2): the billing engineer imports the contractor's
// pay application (CSV, parsed here, checked again on the server), SmartSnagFix reconciles each line against what it
// proved, and the engineer certifies the sheet. It is the work order's headline on the Bills tab: three numbers and a
// bar, then the lines with something withheld (the rest fold), each with an Override on tap. A line certified above
// the recommendation needs a reason. State, CSV and Certify sit in one bar at the foot. Certified sheets are read only.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { RunningBillList, RunningBillSheet } from '@app/service/service';
import { billLabel, billNoFromFileName, cumulativeLine, guessMapping, linesFromCsv, parseCsv, RA_FIELDS, sheetCsv, type Cumulative, type RaField, type RaMapping, type ReconLine, withheldLabel } from '@app/core/runningBill';
import { money, type BillRow } from '@app/core/bill';
import { fmtDate } from '@app/core/rera';
import type { RulesPack } from '@app/core/rules';
import { call, openItem } from './api';
import { HoldTag } from './ui';
import './styles/cut.css';
import { download } from './download';
import { billWords, payApp, unitWord } from './words';
import { Icon } from './icons';
import { BigNums, ProgressBar, ReasonChips, StackBar } from './viz';
import { ReadingBar, type DecideProps } from './Decide';
import RowThumb from './Rows';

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
      <label className="hl-link" htmlFor={`ra-file-${woId}`} title="Import a pay app. Excel? Save as CSV from Excel first.">Import CSV</label>
      <input id={`ra-file-${woId}`} className="hl-sr hl-ra-file" type="file" accept=".csv,text/csv" data-testid="ra-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); }} />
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
          <button className="hl-btn primary" data-variant="primary" disabled={busy || !preview.lines.length} onClick={save} data-testid="ra-import-go">Import {payApp(billNo)}</button>
        </div>
      )}
      {err && <div className="hl-msg error">{err}</div>}
    </div>
  );
}

const trim = (n: number) => String(Number(n.toFixed(2)));

/** The claim's readings against the allowance: crew, then material, each only when the step has an allowance. */
type Reading = NonNullable<DecideProps['reading']>;
function claimReadings(r: BillRow): Reading[] {
  const all: (Reading | null)[] = [
    r.crewClaimed !== undefined && r.crewAllowed !== undefined ? { value: r.crewClaimed, limit: r.crewAllowed, op: '<=' as const, unit: r.crewClaimed === 1 ? 'person' : 'crew' } : null,
    r.materialClaimed !== undefined && r.materialAllowed !== undefined ? { value: r.materialClaimed, limit: r.materialAllowed, op: '<=' as const, unit: `${r.materialUnit ?? ''} ${(r.materialName ?? 'material').toLowerCase()}`.trim() } : null,
  ];
  return all.filter((x): x is Reading => !!x);
}

const ASK: Record<'accept' | 'send_back', { label: string; q: string; done: string }> = {
  accept: { label: 'Accept', q: 'Why is the extra fine?', done: 'accepted' },
  send_back: { label: 'Send back', q: 'What should they fix?', done: 'sent back' },
};

/**
 * A claim over the allowance, on its bill line: the step photo, the claim against the allowance as a bar, and, while
 * it waits on an engineer, Accept and Send back for this line only. Either needs a reason (the server checks it, and
 * refuses the person who recorded the step). Certify stays the one primary, at the foot of the sheet.
 */
export function HeldClaim({ row, onDecided }: { row: BillRow; onDecided: () => void }) {
  const [mode, setMode] = useState<'accept' | 'send_back' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; demo: boolean } | null>(null);
  const id = useId();
  const key = `${row.issueKey}-${row.seq}`;
  const waiting = row.status === 'waiting';
  const short = reason.trim().length < 3;
  const send = async (demoOverride = false) => {
    if (!mode || short || busy) return;
    setBusy(true);
    setErr(null);
    const r = await call<{ status: string }>('reviewClaim', { issueKey: row.issueKey, seq: row.seq, decision: mode, reason: reason.trim(), ...(demoOverride ? { demoOverride: true } : {}) });
    setBusy(false);
    if (!r.ok) return setErr({ text: r.error.message, demo: !!(r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride });
    setMode(null);
    setReason('');
    onDecided();
  };
  return (
    <div className="hl-held-claim" data-testid={`held-claim-${key}`}>
      <RowThumb photo={row.photoKey ? { key: row.photoKey, hint: row.stepName ?? `Step ${row.seq}` } : undefined} />
      <div className="hl-held-body">
        {claimReadings(row).map((x) => <ReadingBar key={x.unit} {...x} />)}
        {waiting && !mode && (
          <div className="hl-held-acts">
            <button type="button" className="hl-btn" data-testid={`claim-accept-${key}`} onClick={() => setMode('accept')}>Accept<span className="hl-sr" data-sr> the claim on {row.issueKey} step {row.seq}</span></button>
            <button type="button" className="hl-btn" data-testid={`claim-sendback-${key}`} onClick={() => setMode('send_back')}>Send back<span className="hl-sr" data-sr> the claim on {row.issueKey} step {row.seq}</span></button>
          </div>
        )}
        {waiting && mode && (
          <form className="hl-held-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <label htmlFor={`${id}-r`}>{ASK[mode].q}</label>
            <input id={`${id}-r`} className="hl-input" autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid={`claim-reason-${key}`} aria-describedby={short ? `${id}-w` : undefined} />
            <div className="hl-held-acts">
              <button type="submit" className="hl-btn" aria-disabled={short || busy ? true : undefined} data-testid={`claim-send-${key}`}>{ASK[mode].label}</button>
              <button type="button" className="hl-btn subtle" onClick={() => { setMode(null); setReason(''); setErr(null); }}>Cancel</button>
              {short && <span id={`${id}-w`} className="hl-why">Say why in a few words.</span>}
            </div>
          </form>
        )}
        {err && (
          <div className="hl-msg error" role="alert" data-testid={`claim-err-${key}`}>
            {err.text}
            {err.demo && <> <button type="button" className="hl-btn" disabled={busy} onClick={() => send(true)} data-testid={`claim-demo-${key}`}>Continue as this role (you hold both roles)</button></>}
          </div>
        )}
      </div>
    </div>
  );
}
const lineReasons = (l: ReconLine) => [...l.reasons.map(billWords), ...(l.noRate ? [`${l.noRate}, not in the totals`] : []), ...(l.override ? [`override: ${l.override.reason}`] : [])];

/** Each line as one compact row: what it is, a mini bar (billed outline, certifiable green, the rest hatched), two amounts, reason chips. */
const KIND_LABEL: Record<string, string> = { boq: 'quantity (SOV)', labour: 'labor', material: 'material' };

/** A line with nothing withheld, no override and a rate: it needs no look, so it folds. */
const lineFull = (l: ReconLine) => !(l.difference > 0) && !l.override && !l.noRate;

function Lines({ lines, currency, edit, certified, overrides, setOverrides, claims = [], trail, onClaimDecided }: { lines: ReconLine[]; currency: string; edit: boolean; certified: boolean; overrides: Record<number, Override>; setOverrides: (o: Record<number, Override>) => void; claims?: BillRow[]; trail?: (day: string) => ReactNode; onClaimDecided?: () => void }) {
  const m = (n: number) => money(n, currency);
  const okWord = certified ? 'certified' : 'ready to certify';
  const [all, setAll] = useState(false);
  // Overrides are the exception: a line's input and its reason open on that line's Override button.
  const [editing, setEditing] = useState<number[]>([]);
  const full = lines.filter(lineFull).length;
  return (
    <>
    <ul className="hl-ra-lines" data-testid="ra-lines">
      {lines.filter((l) => all || !lineFull(l) || editing.includes(l.no)).map((l, i) => {
        const o = overrides[l.no];
        const where = [l.issueKey && `${l.issueKey}${l.seq ? ` step ${l.seq}` : ''}`, l.day && fmtDate(`${l.day}T12:00:00Z`), l.kind && (KIND_LABEL[l.kind] ?? l.kind)].filter(Boolean).join(', ');
        const held = l.difference > 0 || !!l.override;
        // A held line drawn from one step's claim over the allowance: that step's photo and claim, and its decision.
        const claim = held && l.issueKey && l.seq ? claims.find((c) => c.issueKey === l.issueKey && c.seq === l.seq && c.status !== 'within') : undefined;
        return (
          <li key={l.no} className={held ? 'over' : ''} data-testid={`ra-line-${l.no}`}>
            <span className="hl-sr" data-sr>Line {l.no}, {l.description}, {where}: billed {l.quantity} {l.unit} {m(l.amount)}, proven {l.proven}, {okWord} {l.certified}{l.override ? ` (recommended ${l.certifiable})` : ''} {m(l.certifiedAmount)}, held {m(l.holdAmount)}.</span>
            {/* Amount, state and one bar at sight; the claim, the reason chips and Override open on a tap on the line. */}
            <details className="hl-ra-line-more" data-testid={`ra-fold-${l.no}`} open={editing.includes(l.no) || undefined}>
            <summary aria-label={`Line ${l.no}, ${l.description}`}>
            <div className="hl-ra-line-top" aria-hidden="true">
              {/* Counted as shown (folded lines leave no gap); the bill's own line number is in the title and the screen reader line. */}
              <span className="hl-ra-no" data-testid={`ra-no-${l.no}`} title={`Pay app line ${l.no}`}>{i + 1}</span>
              <span className="hl-ra-what" title={`${l.description}${where ? `, ${where}` : ''}`}><b>{l.description}</b><small>{where}</small></span>
              <span className="hl-ra-amts">
                <b className="ok">{m(l.certifiedAmount)}<small> {okWord}</small></b>
                {l.holdAmount > 0 && <b className="hold">{m(l.holdAmount)}<small> held</small></b>}
              </span>
            </div>
            <div className="hl-ra-line-bar" data-testid={`ra-linebar-${l.no}`} aria-hidden="true" title={`Billed ${trim(l.quantity)} ${l.unit} (${m(l.amount)}), proven ${trim(l.proven)}, ready to certify ${trim(l.certified)}`}>
              <ProgressBar fill={l.certified} outline={l.quantity} scale={Math.max(l.quantity, l.certified, 1e-9)} held={l.certified < l.quantity} label="" />
              <span className="hl-boqbar-n"><b>{trim(l.certified)}</b> of {trim(l.quantity)} {unitWord(l.quantity, l.unit)}</span>
            </div>
            </summary>
            {claim && <HeldClaim row={claim} onDecided={() => onClaimDecided?.()} />}
            {/* A labor line's day with crew evidence: the contractor's photos and names and QA's review, as on the labor day. */}
            {l.kind === 'labour' && l.day && trail?.(l.day)}
            <div className="hl-ra-line-foot">
              {/* The punch item behind the line, one tap away (in Jira its work item, where the steps are). */}
              {l.issueKey && <HoldTag issueKey={l.issueKey} onOpen="tower" jira />}
              <ReasonChips reasons={lineReasons(l)} tone={l.noRate && !l.reasons.length ? 'none' : 'hold'} />
              {edit && !editing.includes(l.no) && <button type="button" className="hl-link hl-ra-ov-open" data-testid={`ra-ov-open-${l.no}`} onClick={() => setEditing([...editing, l.no])}>Override<span className="hl-sr" data-sr> line {l.no}</span></button>}
              {edit && editing.includes(l.no) && (
                <span className="hl-ra-override">
                  {/* Opened by a tap on Override: the input takes the focus so the next keystroke lands in it. */}
                  <input className="hl-input" inputMode="decimal" placeholder="Certify instead" aria-label={`Certify line ${l.no} instead`} value={o?.quantity ?? ''} data-testid={`ra-ov-${l.no}`} autoFocus onChange={(e) => setOverrides({ ...overrides, [l.no]: { quantity: e.target.value, reason: o?.reason ?? '' } })} />
                  {o?.quantity && <input className="hl-input" placeholder="Reason" aria-label={`Reason for line ${l.no}`} value={o.reason} data-testid={`ra-ov-why-${l.no}`} onChange={(e) => setOverrides({ ...overrides, [l.no]: { ...o, reason: e.target.value } })} />}
                </span>
              )}
            </div>
            </details>
          </li>
        );
      })}
    </ul>
    {full > 0 && (
      <div className="hl-bill-folded" data-testid="ra-lines-folded">
        {full} {full === 1 ? 'line' : 'lines'} {okWord} in full <button className="hl-link" onClick={() => setAll(!all)} aria-expanded={all}>{all ? 'Hide' : 'Show'}</button>
      </div>
    )}
    </>
  );
}

/**
 * The running account as one line, "To date: $1,274  Show". Show opens the split (previous, this bill, to date) and
 * per BOQ item one bar on the contract quantity, split into previous, this bill and the balance.
 */
function Account({ c, currency }: { c: Cumulative; currency: string }) {
  const m = (n: number) => money(n, currency);
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="hl-ra-account" data-testid="ra-cumulative">
      <span className="hl-sr" data-sr data-testid="ra-cumulative-line">{billWords(cumulativeLine(c, currency))}</span>
      <p className="hl-bill-fold">
        {/* The screen reader line above says it in full. */}
        <span aria-hidden="true"><b>To date:</b> {m(c.toDateAmount)} </span><button className="hl-link" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id} aria-label={`${open ? 'Hide' : 'Show'} the running account`} data-testid="ra-cumulative-show">{open ? 'Hide' : 'Show'}</button>
      </p>
      {open && <div id={id}>
      <div className="hl-bignums small" aria-hidden="true">
        <div className="hl-bignum prev"><b>{m(c.previousAmount)}</b><span>Previous{c.previousBills.length ? ` (${c.previousBills.map(payApp).join(', ')})` : ''}</span></div>
        <div className="hl-bignum ok"><b>{m(c.thisAmount)}</b><span>This pay app</span></div>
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
                <span className="hl-sr" data-sr>{l.code} {l.description}: contract {trim(l.contractQty)} {l.unit}. Previous {trim(l.previousQty)} {l.unit} {m(l.previousAmount)}; This pay app {trim(l.thisQty)} {l.unit} {m(l.thisAmount)}; To date {trim(l.toDateQty)} {l.unit} {m(l.toDateAmount)}; Balance {trim(l.balanceQty)} {l.unit}</span>
                <span className="hl-ra-cum-what" aria-hidden="true" title={l.description}><b>{l.code}</b> <small>{l.description}</small></span>
                <span className="hl-seg" aria-hidden="true">
                  {l.previousQty > 0 && <i className="prev" style={{ width: pct(l.previousQty) }} title={`Previous ${trim(l.previousQty)} ${l.unit}, ${m(l.previousAmount)}`} />}
                  {l.thisQty > 0 && <i className="ok" style={{ width: pct(l.thisQty) }} title={`This pay app ${trim(l.thisQty)} ${l.unit}, ${m(l.thisAmount)}`} />}
                  {l.balanceQty > 0 && <i className="bal" style={{ width: pct(l.balanceQty) }} title={`Balance ${trim(l.balanceQty)} ${l.unit}`} />}
                </span>
                <span className="hl-boqbar-n" aria-hidden="true"><b>{trim(l.toDateQty)}</b> of {trim(l.contractQty)} {l.unit}</span>
              </li>
            );
          })}
        </ul>
      )}
      </div>}
    </div>
  );
}

/**
 * Billed, certifiable (or certified) and withheld as three big numbers, and the bill as one stacked bar: certifiable
 * green, withheld red, no rate grey. The tiles carry the bar's colours, so the bar needs no key. The tile reads
 * "Withheld" under the pay app's own name; screen readers hear "Pay app #1 withheld". The CSV and the Confluence page
 * keep the sheet's own column name, "Hold".
 */
function Header({ s, certified, cut }: { s: RunningBillSheet['sheet']; certified: boolean; cut?: RunningBillSheet['backCharge'] }) {
  const m = (n: number) => money(n, s.currency);
  const noRateAmount = s.lines.filter((l) => l.noRate).reduce((n, l) => n + l.amount, 0);
  const ok = s.overrides ? s.totals.certified : s.totals.certifiable;
  // One word per meaning: "Certifiable" is SmartSnagFix's recommendation, "Certified" is a person's signature.
  const okLabel = certified || s.overrides ? 'Certified' : 'Ready to certify';
  const held = withheldLabel(billLabel(s.billNo));
  const extra = `${s.noRate ? `; ${s.noRate} ${s.noRate === 1 ? 'line' : 'lines'} with no rate, not in the totals` : ''}${s.overrides ? `; ${s.overrides} ${s.overrides === 1 ? 'line' : 'lines'} certified above the recommendation, with a reason` : ''}`;
  return (
    <div className="hl-bill-strip hl-ra-head">
      <BigNums
        testid="ra-totals"
        sentence={`Billed ${m(s.totals.billed)}; ${okLabel} ${m(ok)}; ${held} ${m(s.totals.hold)}${extra}`}
        items={[
          { label: 'Billed', value: m(s.totals.billed), testid: 'ra-big-billed' },
          { label: okLabel, value: m(ok), tone: 'ok', testid: 'ra-big-ok' },
          { label: 'Held', value: m(s.totals.hold), tone: s.totals.hold ? 'hold' : 'plain', testid: 'ra-big-hold' },
        ]}
      />
      <StackBar
        testid="ra-stack"
        label={`${okLabel} ${m(ok)}, held ${m(s.totals.hold)}${noRateAmount ? `, no rate ${m(noRateAmount)} billed` : ''}`}
        segs={[
          // An issued back-charge (the ledger) is cut from the certifiable end: read only, the sheet's numbers stay.
          ...(cut ? [{ value: cut.net, tone: 'ok' as const, label: `${okLabel} ${m(ok)}, ${m(cut.net)} after the back-charge` }, { value: ok - cut.net, tone: 'cut' as const, label: `Back-charge issued ${m(cut.total)}` }] : [{ value: ok, tone: 'ok' as const, label: `${okLabel} ${m(ok)}` }]),
          { value: s.totals.hold, tone: 'hold', label: `${held} ${m(s.totals.hold)}` },
          { value: noRateAmount, tone: 'none', label: `No rate: ${m(noRateAmount)} billed, not in the totals` },
        ]}
      />
      {cut && (
        <p className="hl-ra-cut" data-testid="ra-cut">
          <i className="sw" aria-hidden="true" />
          <span className="hl-sr">Back-charges issued, {m(cut.total)}, cut from this pay app:</span>
          {cut.items.map((c) => <span key={c.issueKey} className="hl-ra-cut-item"><HoldTag issueKey={c.issueKey} onOpen={openItem} /><b>{m(c.amount)}</b></span>)}
        </p>
      )}
    </div>
  );
}

/** The rules pack fields a date needs: dates read in the property's zone. */
export type DateRules = Pick<RulesPack, 'locale' | 'timeZone'>;

/** onShown: which bill is on screen, so the bill check above can name it. onReady: the list and the open bill have
 * loaded (or failed), so what the bill check puts under this card can appear without being pushed down. */
/** onNote: how the sheet is worked out,
 * said once at the foot of the bill check. */
export type BillSeed = { list: RunningBillList; sheet: RunningBillSheet | null };

/** seed: the pay app list and sheet the Money lens already read for this work order: shown at once, not read again. */
export default function RunningBill({ woId, refreshKey, onChanged, onShown, onReady, onNote, rules, claims, trail, onClaimDecided, seed }: { seed?: BillSeed | null; woId: string; refreshKey: number; onChanged?: () => void; onShown?: (billNo: string | null) => void; onReady?: () => void; onNote?: (note: string | null) => void; rules?: DateRules; claims?: BillRow[]; trail?: (day: string) => ReactNode; onClaimDecided?: () => void }) {
  const seeded = seed && seed.list.woId === woId ? seed : null;
  const [list, setList] = useState<RunningBillList | null>(seeded?.list ?? null);
  const [pick, setPick] = useState<string | null>(seeded?.sheet?.sheet.billNo ?? null);
  const [sheet, setSheet] = useState<RunningBillSheet | null>(seeded?.sheet ?? null);
  const skipList = useRef(!!seeded);
  const skipSheet = useRef(!!seeded?.sheet);
  const [overrides, setOverrides] = useState<Record<number, Override>>({});
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mapping, setMapping] = useState(false);
  const [listDone, setListDone] = useState(!!seeded);
  const [sheetFor, setSheetFor] = useState<string | null>(seeded?.sheet?.sheet.billNo ?? null);
  useEffect(() => {
    if (skipList.current) return void (skipList.current = false);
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
    if (skipSheet.current) return void (skipSheet.current = false);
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
  const note = sheet && !mapping ? billWords(sheet.note) : null;
  useEffect(() => {
    onNote?.(note);
  }, [note, onNote]);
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
      {/* The pay applications as plain words (the open one in weight 800 with an ink rule), Import as a text link at its end. */}
      <div className="hl-ra-tabs">
        {list.bills.length > 0 && (
          <div className="hl-ra-switch" role="group" aria-label="Pay applications">
            {list.bills.map((b) => <button key={b.billNo} aria-pressed={pick === b.billNo} data-testid={`ra-${b.billNo}`} onClick={() => setPick(b.billNo)}>{payApp(b.billNo)}, {b.status === 'certified' ? 'certified' : 'to certify'}</button>)}
          </div>
        )}
        {!list.bills.length && <span className="hl-cq-empty">No pay application imported for {woId} yet.</span>}
        {list.canImport && <Import woId={woId} next={list.nextBillNo} onMapping={setMapping} onDone={(no) => { setPick(no); setTick((t) => t + 1); onChanged?.(); }} />}
      </div>
      {s && sheet && !mapping && (
        <div className="hl-ra-sheet" data-testid="ra-sheet">
          <div className="hl-bill-head">
            <span>{payApp(s.billNo)}{s.from || s.to ? <small className="hl-bill-record">, {s.from ? fmtDate(`${s.from}T12:00:00Z`) : ''} to {s.to ? fmtDate(`${s.to}T12:00:00Z`) : ''}</small> : null}</span>
          </div>
          <Header s={s} certified={sheet.status === 'certified'} cut={sheet.backCharge} />
          {s.cumulative && <Account c={s.cumulative} currency={s.currency} />}
          <Lines lines={s.lines} currency={s.currency} edit={sheet.canCertify} certified={sheet.status === 'certified'} overrides={overrides} setOverrides={setOverrides} claims={claims} trail={trail} onClaimDecided={() => { setTick((t) => t + 1); onClaimDecided?.(); }} />
          {msg && <div className={`hl-msg ${msg.kind}`} data-testid="ra-msg">{msg.text}</div>}
          {/* One bar: the decision, the sheet's state and its CSV. It sticks to the foot while there is a decision to take. */}
          <div className={`hl-ra-certify${sheet.canCertify ? '' : ' done'}`}>
            {sheet.canCertify && <button className="hl-btn primary big" data-variant="primary" disabled={busy} onClick={certify} data-testid="ra-certify">{Object.keys(overrides).length ? `Certify ${payApp(s.billNo)} with overrides` : `Certify ${money(s.totals.certifiable, s.currency)}`}</button>}
            <span className="hl-ra-bar-text">
              <span className="hl-ra-note hl-ra-status" data-testid="ra-status">
                {sheet.status === 'certified' ? <><Icon name="lock" size={14} /> Certified by {sheet.certifiedBy} on {fmtDate(sheet.certifiedAt, rules)}. Read only.{' '}{sheet.pageUrl ? <a href={sheet.pageUrl} target="_blank" rel="noreferrer" data-testid="ra-page">Confluence page</a> : <button className="hl-btn subtle" onClick={writePage}>Write the Confluence page</button>}</> : <>Not certified,<small title={`Imported by ${sheet.importedBy} on ${fmtDate(sheet.importedAt, rules)}`}>imported by {sheet.importedBy}, {fmtDate(sheet.importedAt, rules)}</small></>}
                <span aria-hidden="true"> </span><button className="hl-link" data-testid="ra-csv" onClick={() => download(`${s.billNo}-certification-${s.woId}.csv`, sheetCsv(s))}>Download CSV</button>
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
