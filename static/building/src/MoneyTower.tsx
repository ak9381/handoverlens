// The Money lens (docs/DESIGN_SPEC.md 5): one pay app on the sheet's own tower. The building carries the dollars (each
// unit in its money color with a dollar tag); the title block says what is held of what was billed, one bar splits
// it by reason, and the one decision is Certify. A tap on a unit or a bar segment puts that held piece in the title
// block: the proof photo or the empty slot it waits for, one sentence, who was asked, and the one action. Every line
// of the pay app, its CSV and retainage by floor are in the drawer behind "Pay app lines".
// The amounts are the sheet's own (src/core/moneyMap.ts only re-reads what the bill rules produced); nothing is worked
// out here. Certify is the same server call as on the line table, with the same checks.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BillStatements, PlanUnit, RetainageView, RunningBillList, RunningBillSheet } from '@app/service/service';
import { blockerWords, floorWords, type RetainFloor } from '@app/core/retention';
import { money } from '@app/core/bill';
import { shortDay } from '@app/core/laborEvidence';
import { askLine, owedLine } from '@app/core/crewMoney';
import type { MoneyPiece, MoneyReason } from '@app/core/moneyMap';
import { fmtDate } from '@app/core/rera';
import { fixerQuoteWords } from '@app/core/fixerNetwork';
import type { Role } from '@app/core/types';
import { call, openItem } from './api';
import BillCheck, { billOrder, woClear } from './BillCheck';
import type { DateRules } from './RunningBill';
import { Icon } from './icons';
import { LaborTrail } from './LaborEvidence';
import RowThumb from './Rows';
import { Drawer } from './Prims';
import { HoldTag, Skeleton } from './ui';
import type { MoneyKind, MoneyLens, MoneyPaint } from './Tower3D';
import { billWords, payApp, plural } from './words';
import './styles/money.css';
import './styles/cut.css';


const REASON: Record<MoneyReason, { label: string; kind: MoneyKind }> = {
  proven: { label: 'Proven', kind: 'proven' },
  not_seen: { label: 'Crew not seen', kind: 'held' },
  over_allowance: { label: 'Over allowance', kind: 'held' },
  came_back: { label: 'Came back', kind: 'back' },
  proof_missing: { label: 'Proof missing', kind: 'held' },
  other: { label: 'Other holds', kind: 'held' },
};
/** The reasons money is held, in the order they are always shown. */
const HELD: MoneyReason[] = ['not_seen', 'over_allowance', 'came_back', 'proof_missing', 'other'];
const ORDER: MoneyReason[] = ['proven', ...HELD];

/** A unit's pieces of one reason, drawn as one segment: its dollars summed, its first piece the one a tap explains. */
type Seg = { reason: MoneyReason; amount: number; piece: MoneyPiece };
type UnitBar = { unitId?: string; flat: string; room?: string; floor?: number; total: number; segs: Seg[] };
type Pick = { unit: string; reason: MoneyReason };

const flatOf = (unitId: string | undefined, units: Map<string, PlanUnit>) => (unitId ? units.get(unitId)?.flat ?? unitId.split('-').pop() ?? unitId : '');

/** The dashed empty slot names the proof that is owed. */
const slotWords = (s: Seg) => (s.reason === 'came_back' ? `${s.piece.opens} proof` : s.reason === 'not_seen' ? 'Crew evidence' : s.piece.seq ? `Step ${s.piece.seq} photo` : 'Proof');

/** Floors as rows, units as cells: the same colors and dollars as the 3D tower, for reduced motion, no WebGL and Grid view. */
export function MoneyGrid({ units, lens, onPick }: { units: PlanUnit[]; lens: MoneyLens; onPick: (unitId: string) => void }) {
  const band = (f: number) => lens.floors?.[f];
  const floors = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a);
  const cols = Math.max(1, ...floors.map((f) => units.filter((u) => u.floor === f).length));
  return (
    // A floor with money is a taller row (the phone's thin strip keeps its unit and dollars readable); the board's height never changes.
    <div className="hl-mgrid" data-testid="money-grid" style={{ gridTemplateColumns: `24px repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: floors.map((f) => (units.some((u) => u.floor === f && lens.units[u.unitId]) ? 'var(--hl-paid-row, 1.5fr)' : '1fr')).join(' ') }}>
      {floors.map((f) => (
        <div key={f} style={{ display: 'contents' }}>
          <span className={`hl-mgrid-floor${band(f) ? ` retain ${band(f)}` : ''}`} aria-hidden="true" data-testid={band(f) ? `money-grid-retain-${f}` : undefined} data-retain={band(f) || undefined}>{f === 0 ? 'C' : f}</span>
          {units.filter((u) => u.floor === f).sort((a, b) => a.flat.localeCompare(b.flat)).map((u) => {
            const paid = lens.units[u.unitId];
            if (!paid) return <span key={u.unitId} className="hl-mgrid-cell" data-testid={`money-cell-${u.flat}`} title={`Unit ${u.flat}`}>{u.flat}</span>;
            return (
              <button key={u.unitId} type="button" className={`hl-mgrid-cell paid${lens.picked === u.unitId ? ' on' : ''}`} data-testid={`money-cell-${u.flat}`} aria-label={paid.line} title={paid.line} onClick={() => onPick(u.unitId)}>
                <span className="hl-mgrid-band" aria-hidden="true">{paid.parts.map((p, i) => <i key={i} className={p.kind} data-kind={p.kind} style={{ flexGrow: p.amount }} />)}</span>
                <b>{u.flat}</b>
                <em>{paid.tag}</em>
                {paid.disputed && <i className="hl-mdisp" data-testid={`money-disputed-${u.flat}`} aria-hidden="true"><Icon name="scale" size={12} /></i>}
                {paid.quote && <i className="hl-mquote" data-testid={`money-quote-${u.flat}`} aria-hidden="true"><Icon name="tag" size={12} />{paid.quote}</i>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** "pay app 1" inside a sentence (the switch and the line table say "Pay app #1"). */
/** The statement the lens read last: the lines drawer opens on it instead of reading it again. */
let lastStatements: BillStatements | null = null;
let lastBill: { list: RunningBillList; sheet: RunningBillSheet | null } | null = null;
/**
 * The lens's reads, kept while the page's data is the same (its refreshKey): the lens opened again after another
 * lens, a unit or a floor, or the drawer opened, reads nothing new (Forge allowance). A write clears them.
 */
let memo = { key: NaN, reads: new Map<string, ReturnType<typeof call>>() };
function read<T>(key: number, name: string, payload: object = {}) {
  if (memo.key !== key) memo = { key, reads: new Map() };
  const k = `${name} ${JSON.stringify(payload)}`;
  let p = memo.reads.get(k);
  if (!p) {
    p = call<T>(name, payload);
    memo.reads.set(k, p);
    // A failed read is asked again next time.
    void p.then((r) => !r.ok && memo.reads.delete(k));
  }
  return p as ReturnType<typeof call<T>>;
}
/** After a write: the next open reads again, and the drawer does not open on what the lens read before it. */
function forget() {
  memo.reads.clear();
  lastStatements = null;
  lastBill = null;
}
// Any write on the page (a step recorded, a claim decided, in any persona) makes the kept reads stale.
// shortcut: api.ts's WROTE_EVENT by value; importing the name grows the entry chunk. Keep the two in step.
if (typeof window !== 'undefined') window.addEventListener('hl-wrote', forget);
const payAppIn = (billNo: string) => payApp(billNo).replace(/^Pay app #/, 'pay app ');

/** The held piece in one sentence, then one short line of what stands behind it. */
function pieceWords(s: Seg, m: (n: number) => string, flat: string): [string, string] {
  const p = s.piece;
  const on = flat ? ` on Unit ${flat}` : '';
  const step = p.seq ? `step ${p.seq}` : 'its step';
  const n = p.qty ?? 0;
  switch (s.reason) {
    case 'proven':
      return [`${m(s.amount)} is proven${on}.`, p.issueKey ? `${p.issueKey} ${step} has its photo.` : ''];
    case 'not_seen':
      return [`${m(s.amount)} is held${on}: ${n} crew claimed${p.day ? ` on ${shortDay(p.day)}` : ''} ${n === 1 ? 'was' : 'were'} not counted on site.`,
        p.evidence === 'waiting' ? "The contractor's crew evidence waits on the site engineer's review." : p.evidence === 'rejected' ? 'The site engineer rejected the crew evidence, so the contractor can send more.' : 'The contractor has sent no crew evidence yet.'];
    case 'over_allowance':
      return [`${m(s.amount)} is held${on}: ${n ? `${n} crew` : 'some crew'} claimed on ${step} ${n === 1 ? 'is' : 'are'} over the allowance.`, 'An engineer accepts it or sends it back.'];
    case 'came_back':
      return [`${m(s.amount)} is held${on} until ${p.opens} is proven.`, `${p.issueKey} came back as ${p.opens}.`];
    case 'proof_missing':
      return p.issueKey
        ? [`${m(s.amount)} is held${on} until ${p.issueKey} ${step} has a photo.`, p.stepsDone !== undefined ? `${plural(p.stepsDone, 'step')} proven so far.` : '']
        : [`${m(s.amount)} is held${on} until the billed quantity is inspected.`, ''];
    default:
      return [`${m(s.amount)} is held on line ${p.lineNo}.`, 'Pay app lines has the reason.'];
  }
}

export type MoneyBlockProps = {
  refreshKey: number;
  rules?: DateRules;
  /** The building's units (the sheet already has them). */
  units: PlanUnit[];
  role?: Role | null;
  /** The sheet calls it with a unit tapped on the tower. */
  tap: { current?: (unitId: string) => void };
  /** The tower's coloring and tags for this pay app, or null while it loads. */
  onPaint: (lens: MoneyLens | null) => void;
  /** The link to the lists, under the pay app at rest. */
  lists?: React.ReactNode;
  /** No 3D: the stage's slot where the money grid stands. */
  grid?: HTMLElement | null;
  onOpenSnag: (issueKey: string, unitId: string) => void;
  /** QA: go to the crew evidence review (the Site list). */
  onReview?: () => void;
  /** Open every line of the pay app in the drawer. */
  onLines: () => void;
};

/** The Money lens's title block: the pay app at rest, or one held piece. */
export default function MoneyBlock({ refreshKey, units, role, tap, onPaint, onOpenSnag, onReview, onLines, grid, lists }: MoneyBlockProps) {
  const [st, setSt] = useState<BillStatements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [woPick, setWoPick] = useState<string | null>(null);
  const [list, setList] = useState<RunningBillList | null>(null);
  const [billPick, setBillPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState<RunningBillSheet | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [kept, setKept] = useState<RetainageView | null>(null);
  // What opened a piece, by its test id: the rest view is drawn again on Close, so the element itself is gone.
  const restFocus = useRef<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    read<BillStatements>(refreshKey, 'billStatement').then((r) => {
      if (!r.ok) {
        setErr(r.error.message);
        return setLoaded(true);
      }
      setErr(null);
      lastStatements = r.data;
      setSt(r.data);
    });
    // Retainage is on every floor of the building, whichever work order the lens shows: its bands go on the tower.
    read<RetainageView>(refreshKey, 'retainage').then((r) => setKept(r.ok ? r.data : null));
  }, [refreshKey, tick]);
  const wos = useMemo(() => billOrder(st?.statements ?? []), [st]);
  // Work orders found to have no pay application: the lens never lands on one while another has money to show.
  const [noBills, setNoBills] = useState<Set<string>>(() => new Set());
  const woId = woPick ?? wos.find((w) => !noBills.has(w.woId))?.woId ?? wos[0]?.woId ?? null;
  const statement = wos.find((s) => s.woId === woId);
  const [hasBills, setHasBills] = useState<Set<string>>(() => new Set());
  const bare = !!list && list.woId === woId && !list.bills.length;
  const offered = wos.filter((w) => w.woId === woId || hasBills.has(w.woId) || ((bare || !woClear(w)) && !noBills.has(w.woId)));
  useEffect(() => {
    if (!st) return;
    if (!woId) return setLoaded(true);
    read<RunningBillList>(refreshKey, 'runningBills', { woId }).then((r) => {
      if (!r.ok) {
        setErr(r.error.message);
        return setLoaded(true);
      }
      // No pay application here: on to the next work order, unless the person picked this one.
      if (!r.data.bills.length && !woPick && wos.some((w) => w.woId !== woId && !noBills.has(w.woId))) {
        setNoBills((n) => new Set(n).add(woId));
        return;
      }
      if (r.data.bills.length) setHasBills((h) => (h.has(woId) ? h : new Set(h).add(woId)));
      setList(r.data);
      // The pay application that still needs the decision leads, as on the line table.
      const first = r.data.bills.find((b) => b.status !== 'certified')?.billNo ?? r.data.bills[r.data.bills.length - 1]?.billNo ?? null;
      setBillPick((p) => (p && r.data.bills.some((b) => b.billNo === p) ? p : first));
      if (!first) setLoaded(true);
    });
  }, [st, woId, tick]);
  useEffect(() => {
    if (!woId || !billPick) return setSheet(null);
    read<RunningBillSheet>(refreshKey, 'runningBillSheet', { woId, billNo: billPick }).then((r) => {
      setSheet(r.ok ? r.data : null);
      if (!r.ok) setErr(r.error.message);
      setLoaded(true);
    });
  }, [woId, billPick, st, tick]);

  // The drawer opens on what the lens has read (the first pay app of the work order the line table leads with).
  useEffect(() => {
    if (list && (!sheet || sheet.sheet.woId === list.woId)) lastBill = { list, sheet };
  }, [list, sheet]);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const s = sheet?.sheet;
  const mm = sheet?.money;
  const m = (n: number) => money(n, s?.currency);
  const bars: UnitBar[] = useMemo(() => (mm?.units ?? []).map((u) => {
    const segs = ORDER.flatMap((reason): Seg[] => {
      const mine = u.pieces.filter((p) => p.reason === reason);
      return mine.length ? [{ reason, amount: Number(mine.reduce((n, p) => n + p.amount, 0).toFixed(2)), piece: mine[0] }] : [];
    });
    return { ...(u.unitId ? { unitId: u.unitId } : {}), flat: flatOf(u.unitId, byId), room: u.pieces.find((p) => p.room)?.room, floor: u.unitId ? byId.get(u.unitId)?.floor : undefined, total: u.proven + u.held, segs };
  }), [mm, byId]);
  const scale = Math.max(1, ...bars.map((b) => b.total));
  // The units with an item whose who pays the contractor disputes (the server's list, lane H F12).
  const cut = sheet?.backCharge;
  const disputedUnits = useMemo(() => new Set((sheet?.disputed ?? []).map((d) => d.unitId)), [sheet]);
  // An outside fixer's price on an item of the unit, as quoted: its own tagged cell, never in the unit's dollars.
  const quoteOf = useMemo(() => new Map((sheet?.quotes ?? []).map((q) => [q.unitId, q])), [sheet]);
  // inPlace: the sheet's tower keeps its camera; the units take their colors where they stand.
  const lens: MoneyLens | null = useMemo(() => (!mm ? null : {
    inPlace: true,
    max: scale,
    picked: pick?.unit || null,
    floors: retainFloors(kept),
    units: Object.fromEntries([...[...quoteOf.values()].filter((q) => !bars.some((b) => b.unitId === q.unitId)).map((q): [string, MoneyPaint] => {
      // A unit with a fixer's price and nothing on this pay app: only the tagged cell, no money color.
      const flat = flatOf(q.unitId, byId);
      return [q.unitId, { tag: '', line: `Unit ${flat}: nothing billed on this pay app. ${fixerQuoteWords(q)}, outside this pay app.`, parts: [], quote: `${q.from ? 'from ' : ''}$${q.amount}` }];
    }), ...bars.filter((b) => b.unitId).map((b): [string, MoneyPaint] => {
      const held = b.segs.filter((x) => x.reason !== 'proven').reduce((n, x) => n + x.amount, 0);
      const disputed = disputedUnits.has(b.unitId!);
      const q = quoteOf.get(b.unitId!);
      return [b.unitId!, { tag: held > 0 ? `${m(held)} held` : `${m(b.total)} proven`, line: `Unit ${b.flat}: ${m(b.total - held)} proven, ${m(held)} held.${disputed ? ' The contractor disputes who pays.' : ''}${q ? ` ${fixerQuoteWords(q)}, outside this pay app.` : ''}`, parts: b.segs.map((x) => ({ amount: x.amount, kind: REASON[x.reason].kind })), ...(disputed ? { disputed: true as const } : {}), ...(q ? { quote: `${q.from ? 'from ' : ''}$${q.amount}` } : {}) }];
    })]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [mm, bars, scale, pick?.unit, s?.currency, kept, disputedUnits, quoteOf]);
  useEffect(() => onPaint(lens), [lens]);
  useEffect(() => () => onPaint(null), []);

  const picked = pick ? bars.find((b) => (b.unitId ?? '') === pick.unit)?.segs.find((x) => x.reason === pick.reason) : undefined;
  const pickedBar = pick ? bars.find((b) => (b.unitId ?? '') === pick.unit) : undefined;
  // A pay app switch or a reload that no longer has the piece closes it.
  useEffect(() => {
    if (pick && !picked) setPick(null);
  }, [pick, picked]);
  /** Open a piece; focus goes to it, and Close brings focus back to what opened it. */
  const open = (p: Pick) => {
    if (!pick) restFocus.current = (document.activeElement as HTMLElement | null)?.dataset?.testid ?? null;
    setPick(p);
    setMsg(null);
  };
  const close = () => {
    setPick(null);
    setMsg(null);
    const back = restFocus.current;
    setTimeout(() => (document.querySelector<HTMLElement>(`.hl-money [data-testid="${back}"], [data-testid="${back}"]`) ?? document.querySelector<HTMLElement>('[data-testid="money-headline"]'))?.focus?.({ preventScroll: true }), 0);
  };
  useEffect(() => {
    if (pick) detailRef.current?.focus({ preventScroll: true });
  }, [pick?.unit, pick?.reason]);
  // A tap on a unit (tower, grid or tag) opens the piece a person can act on first (the missing photo), else its first
  // held piece, else what proves it.
  const pickUnit = (unitId: string) => {
    const b = bars.find((x) => x.unitId === unitId);
    const seg = b?.segs.find((x) => x.reason === 'proof_missing') ?? b?.segs.find((x) => x.reason !== 'proven') ?? b?.segs[0];
    if (seg) open({ unit: unitId, reason: seg.reason });
  };
  tap.current = pickUnit;
  // Escape puts the piece away (the sheet's own Escape is for a unit or a floor).
  useEffect(() => {
    if (!pick) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('dialog, .hl-drawer, .hl-demo-pill')) return;
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });

  const certify = async () => {
    if (!s || !sheet || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    const r = await call<{ pageUrl?: string; pageError?: string }>('certifyRunningBill', { woId: s.woId, billNo: s.billNo, overrides: [], importedAt: sheet.importedAt });
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg(r.data.pageError ? { kind: 'warning', text: `${payApp(s.billNo)} is certified. ${r.data.pageError}` } : { kind: 'success', text: `${payApp(s.billNo)} certified and written to Confluence.` });
    forget();
    setTick((t) => t + 1);
  };
  // Held money ends in an action: ask the contractor for the missing step photo (once a day; no money moves).
  const ask = async (p: MoneyPiece) => {
    if (!s || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    const r = await call<{ askedOn: string; sent: boolean }>('askForProof', { woId: s.woId, billNo: s.billNo, issueKey: p.issueKey, seq: p.seq });
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: r.data.sent ? `Asked ${s.contractor} for the step ${p.seq} photo. No money moved.` : `${s.contractor} was already asked today.` });
    forget();
    setTick((t) => t + 1);
  };

  const company = s?.contractor.split(' ')[0] ?? 'the contractor';
  const certified = sheet?.status === 'certified';
  const ok = s ? (s.overrides ? s.totals.certified : s.totals.certifiable) : 0;
  const note = msg && <div className={`hl-msg ${msg.kind}`} role="status" data-testid="money-msg">{msg.text}</div>;
  const segTitle = (r: MoneyReason, amount: number) => (r === 'proven' ? `${m(amount)} proven` : `${m(amount)} held, ${REASON[r].label.toLowerCase()}`);

  const gridEl = grid && lens ? createPortal(<MoneyGrid units={units.filter((u) => u.typeId !== 'common' && u.floor >= 1)} lens={lens} onPick={pickUnit} />, grid) : null;

  if (picked && pickedBar) {
    const [said, behind] = pieceWords(picked, m, pickedBar.flat);
    const canAsk = (role === 'qa' || role === 'approver') && picked.reason === 'proof_missing' && !!picked.piece.issueKey && !!picked.piece.seq;
    const day = picked.reason === 'not_seen' && picked.piece.day ? statement?.labour?.days.find((d) => d.day === picked.piece.day) : undefined;
    const opens = picked.piece.opens ?? picked.piece.issueKey;
    const review = picked.reason === 'not_seen' && picked.piece.evidence === 'waiting' && role === 'qa' && !!onReview;
    // One filled button: the ask, else the crew review, else opening the item that owes the proof.
    const lead = canAsk ? 'ask' : review ? 'review' : opens && pickedBar.unitId ? 'open' : null;
    const openBtn = opens && pickedBar.unitId && <button type="button" className={lead === 'open' ? 'hl-btn primary' : 'hl-link'} data-variant={lead === 'open' ? 'primary' : undefined} data-testid="money-open" onClick={() => onOpenSnag(opens, pickedBar.unitId!)}>Open {opens}</button>;
    return (
      <section className="hl-money" data-testid="money-tower" data-state="piece">
        {gridEl}
        <div ref={detailRef} tabIndex={-1} className={`hl-money-detail ${REASON[picked.reason].kind}`} data-testid="money-detail" data-reason={picked.reason} role="region" aria-label={`${REASON[picked.reason].label}, ${pickedBar.flat ? `unit ${pickedBar.flat}` : 'not tied to a unit'}`}>
          <button type="button" className="hl-link hl-money-close" data-testid="money-detail-close" onClick={close}>Close</button>
          <div className="hl-money-proof">
            {picked.piece.photoKey
              ? <RowThumb photo={{ key: picked.piece.photoKey, hint: picked.piece.photoHint ?? REASON[picked.reason].label }} size={64} />
              : <span className="hl-money-slot" data-testid="money-slot" data-empty="true">{slotWords(picked)}</span>}
          </div>
          <h2 className="hl-sentence hl-money-said" data-testid="money-detail-words">{said}</h2>
          {behind && <p className="hl-support">{behind}</p>}
          {picked.piece.askedOn && <p className="hl-money-asked" data-testid="money-asked" data-late={picked.piece.askLate || undefined}><i className="hl-sq" aria-hidden="true" />{askLine({ ...picked.piece, askedOn: picked.piece.askedOn }, company)}</p>}
          {day && <LaborTrail d={day} timeZone={undefined} testid="money-trail" />}
          {pickedBar.segs.length > 1 && (
            <div className="hl-money-bar small" role="group" aria-label={`Unit ${pickedBar.flat || 'none'}, ${m(pickedBar.total)}`}>
              {pickedBar.segs.map((x) => (
                <button key={x.reason} type="button" className={`hl-money-seg ${REASON[x.reason].kind}`} style={{ flexGrow: x.amount }} data-testid={`money-piece-${pickedBar.flat || 'none'}-${x.reason}`} data-reason={x.reason}
                  aria-pressed={picked.reason === x.reason} aria-label={`${segTitle(x.reason, x.amount)}${pickedBar.flat ? `, unit ${pickedBar.flat}` : ''}`} title={segTitle(x.reason, x.amount)} onClick={() => open({ unit: pickedBar.unitId ?? '', reason: x.reason })}>
                  <i aria-hidden="true" /><b aria-hidden="true">{m(x.amount)}</b>
                </button>
              ))}
            </div>
          )}
          {note}
          <div className="hl-money-act" data-testid="money-foot">
            {lead === 'ask' && <button type="button" className="hl-btn primary" data-variant="primary" data-testid="money-ask" disabled={busy} onClick={() => ask(picked.piece)}>{picked.piece.askedOn ? 'Ask again' : `Ask ${company} for the step ${picked.piece.seq} photo`}</button>}
            {lead === 'review' && <button type="button" className="hl-btn primary" data-variant="primary" data-testid="money-review" onClick={onReview}>Review crew evidence</button>}
            {openBtn}
          </div>
        </div>
      </section>
    );
  }

  const nBill = s ? payAppIn(s.billNo) : '';
  const head = s && mm
    ? certified ? `${m(s.totals.certified)} of ${m(mm.billed)} is certified on ${nBill}.`
      : mm.hold > 0 ? `${m(mm.hold)} is held of ${m(mm.billed)} billed on ${nBill}.` : `${m(mm.billed)} billed on ${nBill} is proven.`
    : loaded ? (err ?? (woId ? `No pay application imported for ${woId} yet.` : 'No pay application to check yet.')) : ' ';
  const total = mm ? Math.max(1, mm.billed) : 1;
  return (
    <section className="hl-money" data-testid="money-tower" data-state="rest" aria-busy={!loaded || undefined}>
      {gridEl}
      <h1 className="hl-sentence" data-testid="money-headline" tabIndex={-1}>{head === ' ' ? <Skeleton width="80%" height={28} /> : head}</h1>
      {err && loaded && <button type="button" className="hl-link hl-money-retry" data-testid="money-retry" onClick={() => { setErr(null); setLoaded(false); setTick((t) => t + 1); }}>Try again</button>}
      {/* The retainage bands on the tower, in words for a screen reader (the drawer has the floors in full). */}
      {kept && <span className="hl-sr" data-sr>{kept.workorders.flatMap((w) => w.floors.filter((f) => f.state !== 'released').map((f) => `Retainage on ${floorWords(f.floor)}: ${m(f.held)} ${f.state === 'releasable' ? 'can be released' : 'is held'}.`)).join(' ')}</span>}
      {/* One bar for the pay app: proven solid, each held reason hatched. A segment is a button to its first piece. */}
      {mm ? (
        <div className="hl-money-bar" data-testid="money-reasons" role="group" aria-label={`${m(ok)} proven, ${m(mm.hold)} held`}>
          {ORDER.filter((r) => mm.byReason[r] > 0).map((r) => {
            const at = bars.find((b) => b.segs.some((x) => x.reason === r));
            return (
              <button key={r} type="button" className={`hl-money-seg ${REASON[r].kind}`} style={{ flexGrow: mm.byReason[r] / total }} data-testid={`money-reason-${r}`} data-reason={r} data-amount={mm.byReason[r]}
                aria-label={segTitle(r, mm.byReason[r])} title={segTitle(r, mm.byReason[r])} onClick={() => at && open({ unit: at.unitId ?? '', reason: r })}>
                {/* An issued back-charge, cut from the proven end (lane H F10): drawn only, the sheet's numbers stay. */}
                <i aria-hidden="true">{r === 'proven' && cut && <s className="hl-money-cut" data-testid="money-cut-mark" style={{ width: `${Math.min(100, (cut.total / mm.byReason.proven) * 100)}%` }} />}</i>
              </button>
            );
          })}
        </div>
      ) : <div className="hl-money-bar wait" aria-hidden="true" />}
      {cut && s && (
        <p className="hl-ra-cut" data-testid="money-cut">
          <i className="sw" aria-hidden="true" />
          <span className="hl-sr">Back-charges issued, {m(cut.total)}, cut from this pay app:</span>
          {cut.items.map((c) => <span key={c.issueKey} className="hl-ra-cut-item"><HoldTag issueKey={c.issueKey} onOpen={openItem} /><b>{m(c.amount)}</b></span>)}
        </p>
      )}
      {certified && mm && mm.hold > 0 && s && <Owed mm={mm} company={company} currency={s.currency} />}
      {note}
      {loaded && <div className="hl-money-act" data-testid="money-foot">
        {sheet?.canCertify && s && <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="money-certify" aria-label={`Certify ${m(ok)} on ${payApp(s.billNo)}`} onClick={certify}>Certify {m(ok)}</button>}
        <button type="button" className="hl-link" data-testid="bills-lines" onClick={onLines}>Pay app lines</button>
      </div>}
      {sheet && s && (certified || !sheet.canCertify) && (
        <p className="hl-money-status" data-testid="money-status">
          {certified ? <>Certified by {sheet.certifiedBy} on {fmtDate(sheet.certifiedAt)}.{sheet.pageUrl && <> <a href={sheet.pageUrl} target="_blank" rel="noreferrer" data-testid="money-page">Confluence page</a></>}</> : 'The approver certifies.'}
        </p>
      )}
      {/* With the sheet, not before it: the sentence above it grows when the sheet arrives. */}
      {mm && (offered.length > 1 || (list?.bills.length ?? 0) > 1) && (
        <div className="hl-money-switch">
          {offered.length > 1 && (
            <select className="hl-select" aria-label="Work order" data-testid="money-wo" value={woId ?? ''} onChange={(e) => { setWoPick(e.target.value); setBillPick(null); setPick(null); setMsg(null); }}>
              {offered.map((w) => <option key={w.woId} value={w.woId}>{w.contractor}, {w.woId}</option>)}
            </select>
          )}
          {(list?.bills.length ?? 0) > 1 && (
            <select className="hl-select" aria-label="Pay app" data-testid="money-bill" value={billPick ?? ''} onChange={(e) => { setBillPick(e.target.value); setPick(null); setMsg(null); }}>
              {list!.bills.map((b) => <option key={b.billNo} value={b.billNo} data-testid={`money-${b.billNo}`}>{payAppIn(b.billNo).replace(/^p/, 'P')}{b.status === 'certified' ? ', certified' : ''}</option>)}
            </select>
          )}
        </div>
      )}
      {loaded && lists}
      {sheet && <span className="hl-sr" data-sr data-testid="money-note">{statement ? `${statement.contractor}, ${statement.woId}. ` : ''}{billWords(sheet.note)}</span>}
    </section>
  );
}

/**
 * The drawer behind "Pay app lines": every line of the pay app with overrides, import and CSV, then retainage by floor.
 * Close and Escape put it away and focus goes back to the link that opened it.
 */
export function MoneyLines({ refreshKey, rules, onOpenSnag, onClose }: { refreshKey: number; rules?: DateRules; onOpenSnag: (issueKey: string, unitId: string) => void; /** changed: something was written in the drawer, so the lens reads again. */ onClose: (changed: boolean) => void }) {
  const changed = useRef(false);
  const close = () => {
    onClose(changed.current);
    setTimeout(() => document.querySelector<HTMLElement>('[data-testid="bills-lines"]')?.focus(), 0);
  };
  // Focus goes into the drawer, and the sheet under it leaves the tab order until it closes.
  useEffect(() => {
    document.querySelector<HTMLElement>('[data-testid="drawer-close"]')?.focus();
    const sheet = document.querySelector<HTMLElement>('.hl-sheet');
    if (sheet) sheet.inert = true;
    return () => void (sheet && (sheet.inert = false));
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      // In a field Escape is the field's (a typed reason or a CSV mapping is never thrown away by it).
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });
  const wrote = () => {
    changed.current = true;
    forget();
  };
  const [kept, setKept] = useState<RetainageView | null>(null);
  const [tick, setTick] = useState(0);
  // Retainage sits under the lines: it shows once they are in, so nothing above it pushes it down.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    read<RetainageView>(refreshKey, 'retainage').then((r) => setKept(r.ok ? r.data : null));
  }, [refreshKey, tick]);
  return (
    <Drawer label="Pay app lines" onClose={close} close="Close">
    <div className="hl-money-lines">
      <BillCheck refreshKey={refreshKey + tick} rules={rules} initial={tick ? null : lastStatements} seed={tick ? null : lastBill} onReady={() => setReady(true)} onChanged={wrote} />
      {kept && ready && <Retainage view={kept} onOpenSnag={onOpenSnag} onDone={() => { wrote(); setTick((t) => t + 1); }} />}
    </div>
    </Drawer>
  );
}

/** The lens's floors: green where retainage can be released, amber where an item holds it (held wins on a shared floor). */
function retainFloors(v: RetainageView | null): MoneyLens['floors'] {
  const out: NonNullable<MoneyLens['floors']> = {};
  for (const f of (v?.workorders ?? []).flatMap((w) => w.floors)) {
    if (f.state === 'released') continue;
    out[f.level] = out[f.level] === 'held' || f.state === 'held' ? 'held' : 'release';
  }
  return Object.keys(out).length ? out : undefined;
}

/** After Certify: what frees each held dollar, who owes it and when it is due. One line per held piece. */
function Owed({ mm, company, currency }: { mm: NonNullable<RunningBillSheet['money']>; company: string; currency: string }) {
  const held = mm.units.flatMap((u) => u.pieces).filter((p) => p.reason !== 'proven' && p.amount > 0);
  return (
    <section className="hl-money-owed" data-testid="money-owed" aria-label="What frees the held money">
      <ul>{held.map((p, i) => <li key={i} data-testid={`money-owed-${p.issueKey ?? `line-${p.lineNo}`}`} className={p.askLate ? 'late' : undefined}>{owedLine(p, company, currency)}</li>)}</ul>
    </section>
  );
}

/**
 * Retainage by floor: a floor whose items are all proven shows the one decision, release its dollars (the billing
 * engineer; the server checks the role and the floor again). A held floor names the items that hold it, each a tap
 * away. Indicative, not legal advice: the note and the statute link come from the rule pack.
 */
function Retainage({ view, onOpenSnag, onDone }: { view: RetainageView; onOpenSnag: (issueKey: string, unitId: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const rows = view.workorders.flatMap((w) => w.floors.filter((f) => f.state !== 'released').map((f) => ({ w, f })));
  const total = view.workorders.reduce((n, w) => n + w.held, 0);
  if (!view.workorders.length) return null;
  const cur = view.workorders[0].currency;
  const m = (n: number) => money(n, cur);
  const release = async (woId: string, f: RetainFloor) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await call<{ amount: number; already: boolean }>('releaseRetainage', { woId, floor: f.floor });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: r.data.already ? `${floorWords(f.floor)} was already released.` : `${m(r.data.amount)} released on ${floorWords(f.floor)}. Recorded with the proven items.` });
    onDone();
  };
  return (
    <section className="hl-money-retain" data-testid="retainage" aria-label="Retainage by floor">
      <h3>Retainage<span>{m(total)}</span></h3>
      <ul>
        {rows.map(({ w, f }) => (
          <li key={`${w.woId}-${f.floor}`} className={f.state === 'releasable' ? 'proven' : 'held'} data-testid={`retain-${f.floor}`}>
            <i aria-hidden="true" />
            <div>
              <b>{floorWords(f.floor).replace(/^f/, 'F')}<span>{w.contractor.split(' ')[0]}, {w.woId}</span><em>{m(f.held)}</em></b>
              {f.state === 'releasable'
                ? (view.canRelease
                  ? <button type="button" className="hl-btn hl-retain-btn" disabled={busy} data-testid={`retain-release-${f.level}`} onClick={() => release(w.woId, f)}>Release {m(f.held)} on {floorWords(f.floor)}</button>
                  : <p>Every item proven. The approver releases it.</p>)
                : <p data-testid={`retain-blockers-${f.level}`}>Held: {f.blockers.map((b, i) => (
                  <span key={b.issueKey}>{i ? '; ' : ''}<button type="button" className="hl-link" data-testid={`retain-open-${b.issueKey}`} onClick={() => onOpenSnag(b.issueKey, b.unitId ?? '')}>{b.issueKey}</button>{blockerWords([b]).slice(b.issueKey.length)}</span>
                ))}.</p>}
            </div>
          </li>
        ))}
        {!rows.length && <li className="proven"><i aria-hidden="true" /><div><p>Every floor's retainage is released.</p></div></li>}
      </ul>
      {msg && <div className={`hl-msg ${msg.kind}`} role="status" data-testid="retain-msg">{msg.text}</div>}
      <p className="hl-money-retain-note">{view.note} {view.url && <a href={view.url} target="_blank" rel="noreferrer" data-testid="retain-source">{view.source?.split(/[;(]/)[0].trim()}</a>}</p>
    </section>
  );
}

