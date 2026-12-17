// Bills: money on the tower. One pay application is unrolled onto the building: every billed dollar sits on the unit
// where the work was done, green when it is proven, hatched amber while it waits for proof, hatched red when the repair
// came back. Beside the tower, the reasons that explain the withheld total with their dollars, and one bar per unit on
// one scale. A tap on a held piece flies to its unit and shows what is missing. One decision: Certify.
// The amounts are the sheet's own (src/core/moneyMap.ts only re-reads what the bill rules produced); nothing is worked
// out here. Certify is the same server call as on the line table, with the same checks. The table is one tap away.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { BillStatements, PlanUnit, RetainageView, RunningBillList, RunningBillSheet } from '@app/service/service';
import { blockerWords, floorWords, type RetainFloor } from '@app/core/retention';
import { money } from '@app/core/bill';
import { shortDay } from '@app/core/laborEvidence';
import { askLine, owedLine } from '@app/core/crewMoney';
import type { MoneyPiece, MoneyReason } from '@app/core/moneyMap';
import { fmtDate } from '@app/core/rera';
import type { Role } from '@app/core/types';
import { call } from './api';
import BillCheck, { billOrder, woClear } from './BillCheck';
import { Icon } from './icons';
import { LaborTrail } from './LaborEvidence';
import RowThumb, { usePhone } from './Rows';
import type { DateRules } from './RunningBill';
import { CanvasWait, preload3D } from './TowerBoard';
import type { MoneyKind, MoneyLens, MoneyPaint } from './Tower3D';
import { MONEY_TURN } from './tone';
import { billWords, payApp, plural } from './words';
import './styles/money.css';

const Tower3D = lazy(preload3D);

const REASON: Record<MoneyReason, { label: string; kind: MoneyKind }> = {
  proven: { label: 'Proven', kind: 'proven' },
  not_seen: { label: 'Workers not seen', kind: 'held' },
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

/** What the piece is missing (or what proves it), in one or two short sentences. trail: the crew evidence trail under it says where the evidence stands. */
function words(s: Seg, m: (n: number) => string, trail = false): string {
  const p = s.piece;
  const step = p.seq ? `step ${p.seq}` : 'its step';
  const n = p.qty ?? 0;
  switch (s.reason) {
    case 'proven':
      return `${m(s.amount)} is proven on ${p.issueKey ? `${p.issueKey} ${step}` : 'this unit'}.`;
    case 'not_seen':
      return `${plural(n, 'worker')} claimed${p.day ? ` on ${shortDay(p.day)}` : ''} ${n === 1 ? 'was' : 'were'} not counted on site.${trail ? '' : ` ${p.evidence === 'waiting' ? "The contractor's crew evidence waits on QA's review." : p.evidence === 'rejected' ? 'QA rejected the crew evidence, so the contractor can send more.' : 'The contractor has sent no crew evidence yet.'}`}`;
    case 'over_allowance':
      return `${n || 'Some'} claimed on ${step} is over the procedure allowance. An engineer accepts it or sends it back.`;
    case 'came_back':
      return `${p.issueKey} came back as ${p.opens}. It is held until ${p.opens} is proven.`;
    case 'proof_missing':
      return p.issueKey ? `${p.issueKey} ${step} has no proof yet.${p.stepsDone !== undefined ? ` ${plural(p.stepsDone, 'step')} proven so far.` : ''}` : `${n || 'Some'} of the billed quantity is not inspected yet.`;
    default:
      return `${m(s.amount)} is held on line ${p.lineNo}. Lines has the reason.`;
  }
}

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
          <span className={`hl-mgrid-floor${band(f) ? ` retain ${band(f)}` : ''}`} aria-hidden="true" data-testid={band(f) ? `money-grid-retain-${f}` : undefined}>{f === 0 ? 'C' : f}</span>
          {units.filter((u) => u.floor === f).sort((a, b) => a.flat.localeCompare(b.flat)).map((u) => {
            const paid = lens.units[u.unitId];
            if (!paid) return <span key={u.unitId} className="hl-mgrid-cell" title={`Unit ${u.flat}`}>{u.flat}</span>;
            return (
              <button key={u.unitId} type="button" className={`hl-mgrid-cell paid${lens.picked === u.unitId ? ' on' : ''}`} data-testid={`money-cell-${u.flat}`} aria-label={paid.line} title={paid.line} onClick={() => onPick(u.unitId)}>
                <span className="hl-mgrid-band" aria-hidden="true">{paid.parts.map((p, i) => <i key={i} className={p.kind} style={{ flexGrow: p.amount }} />)}</span>
                <b>{u.flat}</b>
                <em>{paid.tag}</em>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = {
  refreshKey: number;
  rules?: DateRules;
  /** The building's units (the tower page already has them). */
  units: PlanUnit[];
  role?: Role | null;
  /** The 3D tower can be drawn: the demo tower, with WebGL, on a device that keeps up. */
  can3d: boolean;
  onOpenSnag: (issueKey: string, unitId: string) => void;
  /** QA: go to the crew evidence review (the Site tab). */
  onReview?: () => void;
};

function MoneyTower({ refreshKey, rules, units, role, can3d, onOpenSnag, onReview, onLines }: Props & { onLines: () => void }) {
  const [st, setSt] = useState<BillStatements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [woPick, setWoPick] = useState<string | null>(null);
  const [list, setList] = useState<RunningBillList | null>(null);
  const [billPick, setBillPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState<RunningBillSheet | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [grid, setGrid] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [kept, setKept] = useState<RetainageView | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ moved: false });
  const rotation = useRef({ target: MONEY_TURN.front as number, idleSince: performance.now() });
  const phone = usePhone();

  useEffect(() => {
    call<BillStatements>('billStatement', {}).then((r) => (r.ok ? setSt(r.data) : setErr(r.error.message)));
    // Retainage is on every floor of the building, whichever work order the lens shows.
    call<RetainageView>('retainage', {}).then((r) => setKept(r.ok ? r.data : null));
  }, [refreshKey, tick]);
  const wos = useMemo(() => billOrder(st?.statements ?? []), [st]);
  // Work orders found to have no pay application: the lens never lands on one while another has money to show.
  const [noBills, setNoBills] = useState<Set<string>>(() => new Set());
  const woId = woPick ?? wos.find((w) => !noBills.has(w.woId))?.woId ?? wos[0]?.woId ?? null;
  const statement = wos.find((s) => s.woId === woId);
  // Work orders seen to have a pay application: one stays on the switch once its step claims are clear (it can still hold money).
  const [hasBills, setHasBills] = useState<Set<string>>(() => new Set());
  // The switch offers the work orders that need a look and every one known to have a pay application; on a work order
  // with none, every other one that may have one.
  const bare = !!list && list.woId === woId && !list.bills.length;
  const offered = wos.filter((w) => w.woId === woId || hasBills.has(w.woId) || ((bare || !woClear(w)) && !noBills.has(w.woId)));
  useEffect(() => {
    if (!st) return;
    if (!woId) return setLoaded(true);
    call<RunningBillList>('runningBills', { woId }).then((r) => {
      if (!r.ok) return setLoaded(true);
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
    call<RunningBillSheet>('runningBillSheet', { woId, billNo: billPick }).then((r) => {
      setSheet(r.ok ? r.data : null);
      if (!r.ok) setErr(r.error.message);
      setLoaded(true);
    });
  }, [woId, billPick, st, tick]);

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
  const heldUnits = bars.filter((b) => b.segs.some((x) => x.reason !== 'proven')).length;
  const lens: MoneyLens = useMemo(() => ({
    max: scale,
    picked: pick?.unit || null,
    floors: retainFloors(kept),
    units: Object.fromEntries(bars.filter((b) => b.unitId).map((b): [string, MoneyPaint] => {
      const held = b.segs.filter((x) => x.reason !== 'proven').reduce((n, x) => n + x.amount, 0);
      const proven = b.total - held;
      return [b.unitId!, { tag: m(b.total), line: `Unit ${b.flat}: ${m(proven)} proven, ${m(held)} held.`, parts: b.segs.map((x) => ({ amount: x.amount, kind: REASON[x.reason].kind })) }];
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [bars, scale, pick?.unit, s?.currency, kept]);
  // The tower turns the side that holds more of the bill toward you (units 01 and 02 share one face, 03 and 04 the other).
  const front = bars.reduce((n, b) => n + (b.unitId ? (/0[12]$/.test(b.unitId) ? b.total : -b.total) : 0), 0) >= 0;
  useEffect(() => {
    rotation.current.target = front ? MONEY_TURN.front : MONEY_TURN.back;
  }, [front, s?.billNo]);
  const picked = pick ? bars.find((b) => (b.unitId ?? '') === pick.unit)?.segs.find((x) => x.reason === pick.reason) : undefined;
  const pickedBar = pick ? bars.find((b) => (b.unitId ?? '') === pick.unit) : undefined;
  // A pay app switch or a reload that no longer has the piece closes it.
  useEffect(() => {
    if (pick && !picked) setPick(null);
  }, [pick, picked]);
  /** A tap on a unit (tower, grid or tag) opens its first held piece, or what proves it when nothing is held. */
  const pickUnit = (unitId: string) => {
    const b = bars.find((x) => x.unitId === unitId);
    const seg = b?.segs.find((x) => x.reason !== 'proven') ?? b?.segs[0];
    if (seg) setPick({ unit: unitId, reason: seg.reason });
  };
  const flat = grid || !can3d || reduced();
  const tower = units.filter((u) => u.typeId !== 'common' && u.floor >= 1);

  const certify = async () => {
    if (!s || !sheet || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    const r = await call<{ pageUrl?: string; pageError?: string }>('certifyRunningBill', { woId: s.woId, billNo: s.billNo, overrides: [], importedAt: sheet.importedAt });
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg(r.data.pageError ? { kind: 'warning', text: `Certified. ${r.data.pageError}` } : { kind: 'success', text: `${payApp(s.billNo)} certified and written to Confluence.` });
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
    setTick((t) => t + 1);
  };
  useEffect(() => {
    if (phone && pick) detailRef.current?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  }, [phone, pick?.unit, pick?.reason]);
  const canAsk = (role === 'qa' || role === 'approver') && picked?.reason === 'proof_missing' && !!picked.piece.issueKey && !!picked.piece.seq;
  const day = picked?.reason === 'not_seen' && picked.piece.day ? statement?.labour?.days.find((d) => d.day === picked.piece.day) : undefined;
  const opens = picked ? picked.piece.opens ?? picked.piece.issueKey : undefined;
  const detail = picked && pickedBar && (
    <div className={`hl-money-detail ${REASON[picked.reason].kind}`} data-testid="money-detail" role="region" aria-label={`${REASON[picked.reason].label}, ${pickedBar.flat ? `unit ${pickedBar.flat}` : 'not tied to a unit'}`}>
      {picked.piece.photoKey
        ? <RowThumb photo={{ key: picked.piece.photoKey, hint: picked.piece.photoHint ?? REASON[picked.reason].label }} size={64} />
        : <span className="hl-money-slot" data-testid="money-slot">{slotWords(picked)}</span>}
      <div className="hl-money-detail-body">
        <b>{m(picked.amount)} <span>{REASON[picked.reason].label}{pickedBar.flat ? `, unit ${pickedBar.flat}` : ''}</span></b>
        <p data-testid="money-detail-words">{words(picked, m, !!day?.evidence?.length)}</p>
        {picked.piece.askedOn && <p className={`hl-money-asked${picked.piece.askLate ? ' late' : ''}`} data-testid="money-asked">{picked.piece.askLate && <Icon name="clock" size={14} />}{askLine({ ...picked.piece, askedOn: picked.piece.askedOn }, s?.contractor.split(' ')[0] ?? 'the contractor')}</p>}
        {day && <LaborTrail d={day} timeZone={rules?.timeZone} testid="money-trail" />}
        <div className="hl-money-detail-acts">
          {picked.reason === 'not_seen' && picked.piece.evidence === 'waiting' && role === 'qa' && onReview && <button type="button" className="hl-btn" data-testid="money-review" onClick={onReview}>Review crew evidence</button>}
          {canAsk && <button type="button" className="hl-btn" data-testid="money-ask" disabled={busy} onClick={() => ask(picked.piece)}>{picked.piece.askedOn ? 'Ask again' : `Ask ${s?.contractor.split(' ')[0] ?? 'the contractor'} for the step ${picked.piece.seq} photo`}</button>}
          {opens && pickedBar.unitId && <button type="button" className="hl-btn" data-testid="money-open" onClick={() => onOpenSnag(opens, pickedBar.unitId!)}>Open {opens}</button>}
          <button type="button" className="hl-btn subtle" data-testid="money-detail-close" onClick={() => setPick(null)}>Close</button>
        </div>
      </div>
    </div>
  );

  const ok = s ? (s.overrides ? s.totals.certified : s.totals.certifiable) : 0;
  const certified = sheet?.status === 'certified';
  return (
    <section className="hl-money" data-testid="money-tower" aria-busy={!loaded || undefined}>
      <header className="hl-money-head">
        <h2 data-testid="money-headline">
          {s && mm ? <>{payApp(s.billNo)} bills {m(mm.billed)}. <b className="proven"><span>{m(ok)}</span> is {sheet?.status === 'certified' ? 'certified' : 'proven'}</b>{mm.hold > 0 ? <> and <b className="held"><span>{m(mm.hold)}</span> is held at {plural(heldUnits, 'unit')}</b> until the proof arrives.</> : '.'}</>
            : loaded ? (err ?? (woId ? `No pay application imported for ${woId} yet.` : 'No pay application to check yet.')) : <span className="hl-sr" data-sr>Working out the bills</span>}
        </h2>
        <div className="hl-money-switch">
          {offered.length > 1 && (
            <select className="hl-select" aria-label="Work order" data-testid="money-wo" value={woId ?? ''} onChange={(e) => { setWoPick(e.target.value); setBillPick(null); setPick(null); setMsg(null); }}>
              {offered.map((w) => <option key={w.woId} value={w.woId}>{w.contractor}, {w.woId}</option>)}
            </select>
          )}
          {(list?.bills.length ?? 0) > 1 && (
            <div className="hl-chips" role="group" aria-label="Pay applications">
              {list!.bills.map((b) => <button key={b.billNo} type="button" aria-pressed={billPick === b.billNo} data-testid={`money-${b.billNo}`} title={b.status === 'certified' ? 'Certified' : 'To certify'} onClick={() => { setBillPick(b.billNo); setPick(null); setMsg(null); }}>{b.status === 'certified' && <Icon name="lock" size={12} />}{payApp(b.billNo)}</button>)}
            </div>
          )}
          <LinesToggle on={false} onClick={onLines} />
        </div>
        <p className="hl-money-sub">{statement ? `${statement.contractor}, ${statement.woId}.` : ''}{sheet?.sample ? ` ${st?.ratesNote ? 'Fictional bill and rates.' : 'Fictional sample bill.'}` : st?.ratesNote ? ` ${st.ratesNote}.` : ''}</p>
      </header>

      <div className="hl-money-body">
        <div className={`hl-money-board${flat ? ' flat' : ''}`} data-testid="money-board" data-view={flat ? 'grid' : '3d'}>
          {flat ? <MoneyGrid units={units} lens={lens} onPick={pickUnit} /> : (
            <Suspense fallback={<CanvasWait />}>
              <Tower3D units={tower} role={role} money={lens} selectedFloor={pickedBar?.floor ?? null} selectedUnit={pickedBar?.unitId ?? null} hoverUnit={hover} onHover={setHover} onPickUnit={pickUnit} onOpenPlan={pickUnit} onSlow={() => setGrid(true)} dragState={dragState} rotation={rotation} />
            </Suspense>
          )}
          <div className="hl-money-key">
            <span><i className="proven" aria-hidden="true" />Proven</span>
            <span><i className="held" aria-hidden="true" />Held until proof</span>
            <span><i className="back" aria-hidden="true" />Held, came back</span>
            {lens.floors && <span data-testid="money-key-retain"><i className="band" aria-hidden="true" />Retainage on the floor</span>}
            {can3d && !reduced() && <button type="button" className="hl-link" data-testid="money-grid-toggle" onClick={() => setGrid(!grid)}>{grid ? '3D view' : 'Grid view'}</button>}
          </div>
        </div>

        <div className="hl-money-side">
          {/* While the bill loads the reasons keep their place, so nothing under them moves when they arrive. */}
          {!loaded && <ul className="hl-money-reasons wait" aria-hidden="true" />}
          {mm && mm.hold > 0 && (
            <ul className="hl-money-reasons" data-testid="money-reasons" aria-label={`Why ${m(mm.hold)} is held`}>
              {HELD.filter((r) => mm.byReason[r] > 0).map((r) => {
                const at = bars.find((b) => b.segs.some((x) => x.reason === r));
                return (
                  <li key={r}>
                    <button type="button" className={REASON[r].kind} data-testid={`money-reason-${r}`} aria-pressed={pick?.reason === r} onClick={() => at && setPick({ unit: at.unitId ?? '', reason: r })}>
                      <i aria-hidden="true" /><b>{m(mm.byReason[r])}</b><span>{REASON[r].label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {bars.map((b) => (
            <section key={b.unitId ?? 'none'} className="hl-money-unit" data-testid={`money-unit-${b.flat || 'none'}`} aria-label={b.flat ? `Unit ${b.flat}` : 'Not tied to a unit'}>
              <h3>{b.flat ? `Unit ${b.flat}` : 'Not tied to a unit'}{b.room && <small>{b.room}</small>}<span>{m(b.total)}</span></h3>
              {/* One scale for every unit: the bar's width is the unit's dollars against the largest unit's. */}
              <div className="hl-money-bar" style={{ width: `${Math.max(30, (b.total / scale) * 100)}%` }}>
                {b.segs.map((x) => (
                  <button key={x.reason} type="button" className={`hl-money-seg ${REASON[x.reason].kind}`} style={{ flexGrow: x.amount }} data-testid={`money-piece-${b.flat || 'none'}-${x.reason}`} aria-pressed={pick?.unit === (b.unitId ?? '') && pick.reason === x.reason}
                    aria-label={`${m(x.amount)} ${x.reason === 'proven' ? 'proven' : `held, ${REASON[x.reason].label.toLowerCase()}`}${b.flat ? `, unit ${b.flat}` : ''}`} onClick={() => setPick({ unit: b.unitId ?? '', reason: x.reason })}>
                    <i aria-hidden="true" />
                    <b>{m(x.amount)}</b>
                    <span>{REASON[x.reason].label}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {/* The tapped piece sits under the unit bars (on a phone too), never over them. */}
          {detail && <div ref={detailRef} className="hl-money-detail-wrap">{detail}</div>}
          {certified && mm && mm.hold > 0 && s && <Owed mm={mm} company={s.contractor.split(' ')[0]} currency={s.currency} />}
          {loaded && kept && <Retainage view={kept} onOpenSnag={onOpenSnag} onDone={() => setTick((t) => t + 1)} />}
        </div>
      </div>

      <footer className={`hl-money-foot${sheet ? '' : ' wait'}`} data-testid="money-foot">
        {msg && <div className={`hl-msg ${msg.kind}`} role="status" data-testid="money-msg">{msg.text}</div>}
        <div className="hl-money-decide">
          {sheet?.canCertify && s && <button type="button" className="hl-btn primary big" data-variant="primary" disabled={busy} data-testid="money-certify" aria-label={`Certify ${m(ok)} on ${payApp(s.billNo)}`} onClick={certify}>Certify {m(ok)}</button>}
          {sheet && s && (
            <span className="hl-money-status" data-testid="money-status">
              {certified ? <><Icon name="lock" size={14} /> Certified by {sheet.certifiedBy} on {fmtDate(sheet.certifiedAt, rules)}.{sheet.pageUrl && <> <a href={sheet.pageUrl} target="_blank" rel="noreferrer" data-testid="money-page">Confluence page</a></>}</>
                : sheet.canCertify ? `You certify ${payApp(s.billNo)}. Held money stays held.` : 'The billing engineer certifies.'}
            </span>
          )}
        </div>
      </footer>
      {sheet && <span className="hl-sr" data-sr data-testid="money-note">{billWords(sheet.note)}</span>}
    </section>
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
      <h3>Still held</h3>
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
                  : <p>Every item proven. The billing engineer releases it.</p>)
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

function LinesToggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" className="hl-viewtoggle" aria-pressed={on} data-testid="bills-lines" title="Every line of the pay application, with overrides and CSV" onClick={onClick}>
      <Icon name="list" size={16} />
      Lines
    </button>
  );
}

/** The Bills tab: the tower with the money on it; Lines is the line table (overrides, import, CSV). ?lines links to it. */
export default function Bills(p: Props) {
  const [lines, setLines] = useState(() => new URLSearchParams(location.search).has('lines'));
  if (!lines) return <MoneyTower {...p} onLines={() => setLines(true)} />;
  return (
    <>
      <div className="hl-money-lines"><LinesToggle on onClick={() => setLines(false)} /></div>
      <BillCheck refreshKey={p.refreshKey} rules={p.rules} />
    </>
  );
}
