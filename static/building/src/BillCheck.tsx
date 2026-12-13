// Bill check: per contractor work order, the contractor's pay application first (its one headline: Billed,
// Certifiable, Withheld), then the step claims that feed it: labor by day against the daily headcount, and each step's
// crew and material claimed against the allowance and the engineer's decision, priced only with the rates entered on
// the work order. "Certifiable" is what SmartSnagFix recommends; "Certified" only ever means a person signed.
// Pictures first: big totals and a stacked bar, then per day three bars on one scale (claimed, seen on site, allowed)
// with the certified part green and the held part hatched red. Reasons are chips; the full sentence is on the chip.
// Rows with nothing withheld fold into one line. CSV is built here in the browser.
// Materials to recover (issued, over the allowance, never returned) sit in a block of their own under the claims:
// they are never part of claimed, certifiable or withheld, and they are decided on the punch item, not here.
import { useEffect, useState } from 'react';
import type { BillStatements } from '@app/service/service';
import { amountsLine, billCsv, billStatusText, billSummary, money, type BillAmounts, type BillRow, type BillStatement } from '@app/core/bill';
import { labourDayLine, type LabourDay } from '@app/core/muster';
import type { RecoveryLine, RecoveryTotals } from '@app/core/materialsFlow';
import { withheldLabel } from '@app/core/runningBill';
import { fmtDate } from '@app/core/rera';
import { unitWords } from '@app/core/property';
import type { DateRules } from './RunningBill';
import { call, isForge, openIssue } from './api';
import { cardFor, ScoreIcons, useScorecards } from './Scorecards';
import { download } from './download';
import { billWords, payApp, wastageWords } from './words';
import RunningBill from './RunningBill';
import { BoqCards } from './BoqCards';
import { Icon, type IconName } from './icons';
import { BigNums, IconCount, ProgressBar, ReasonChip, ReasonChips, StackBar } from './viz';

const num = (n?: number) => (n === undefined ? '' : String(Number(n.toFixed(2))));
const qty = (claimed?: number, allowed?: number, accepted?: number) => (claimed === undefined ? '' : `${num(claimed)} / ${allowed === undefined ? '-' : num(allowed)} / ${num(accepted)}`);
/** A step row that needs a look: money withheld, a claim waiting or sent back, or over the allowance. */
const exception = (r: BillRow) => (r.withheldAmount ?? 0) > 0 || (r.status !== 'within' && r.status !== 'accepted') || ((r.crewOver ?? 0) > 0 || (r.materialOver ?? 0) > 0);
/** A labor day that needs a look: no headcount, money withheld, or fewer person-days certified than claimed. */
const dayException = (d: LabourDay) => d.noMuster || (d.withheldAmount ?? 0) > 0 || d.certified < d.claimed;
/** A work order with nothing withheld, nothing waiting or sent back and no material excess left to decide. */
const woClear = (s: BillStatement) => !s.recovery?.open && !s.amounts.withheld && !s.counts.waiting && !s.counts.sent_back && !s.labour?.noMuster && !s.rows.some(exception) && !(s.labour?.days ?? []).some(dayException);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayDate = (day: string) => fmtDate(`${day}T12:00:00Z`);
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * "12 rows with nothing withheld · Show": the rows that need nothing, folded into one line. Not "certified": nobody has
 * signed them yet.
 */
function Folded({ n, open, onToggle, testid, what = 'row', rest = 'with nothing withheld' }: { n: number; open: boolean; onToggle: () => void; testid: string; what?: string; rest?: string }) {
  if (!n) return null;
  return (
    <div className="hl-bill-folded" data-testid={testid}>
      {plural(n, what)} {rest} · <button className="hl-link" onClick={onToggle} aria-expanded={open}>{open ? 'Hide' : 'Show'}</button>
    </div>
  );
}

/** The daily headcount's crew photo for a labor day, loaded when asked for. */
function MusterPhoto({ photoKey, day }: { photoKey: string; day: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const toggle = async () => {
    if (!open && !src) {
      const r = await call<{ dataUrl?: string }>('getPhoto', { photoKey });
      if (r.ok && r.data.dataUrl) setSrc(r.data.dataUrl);
    }
    setOpen(!open);
  };
  return (
    <>
      <button className="hl-link hl-iconlink" onClick={toggle} aria-expanded={open} data-testid={`muster-photo-${day}`}><Icon name="camera" size={14} /> Crew count photo</button>
      {open && src && <img className="hl-bill-photo" src={src} alt={`Daily headcount photo, ${dayDate(day)}`} />}
    </>
  );
}

/**
 * Claimed, certifiable and withheld as three big numbers and one bar. The sentence is the text alternative. These are
 * the step claims, so the withheld total says so ("Step claims withheld") and never reads as the pay application's.
 */
function Totals({ a, currency, testid, small }: { a: BillAmounts; currency: string; testid: string; small?: boolean }) {
  // The same sentence as the server's, in the screen's word for an amount nobody has signed yet.
  const line = amountsLine(a, currency) && `Step claims: Claimed ${money(a.claimed, currency)} · Certifiable ${money(a.certified, currency)} · Withheld ${money(a.withheld, currency)}`;
  const held = withheldLabel('Step claims');
  const none = a.noRate ? ` · ${a.noRate} ${a.noRate === 1 ? 'row' : 'rows'} with no rate, not in the totals` : '';
  if (!line) return <div className="hl-bill-totals" data-testid={testid}>No rates entered for this work order{none}</div>;
  return (
    <div className="hl-bill-strip">
      <BigNums
        testid={testid}
        small={small}
        sentence={`${line}${none}`}
        items={[
          { label: 'Claimed', value: money(a.claimed, currency) },
          { label: 'Certifiable', value: money(a.certified, currency), tone: 'ok' },
          { label: held, value: money(a.withheld, currency), tone: a.withheld ? 'hold' : 'plain' },
        ]}
      />
      <StackBar label={line} segs={[{ value: a.certified, tone: 'ok', label: `Certifiable ${money(a.certified, currency)}` }, { value: a.withheld, tone: 'hold', label: `${held} ${money(a.withheld, currency)}` }]} />
      {a.noRate > 0 && <ReasonChip tone="none" text={`${a.noRate} ${a.noRate === 1 ? 'row' : 'rows'} with no rate, not in the totals`} />}
    </div>
  );
}

/**
 * Certifiable in green and withheld in red, or "no rate". With `words` each amount says what it is ("$640 certifiable",
 * "$960 withheld"), so a day reads the same whichever way the engineer decided.
 */
function Money({ x, currency, words }: { x: { claimedAmount?: number; certifiedAmount?: number; withheldAmount?: number; noRate?: string }; currency: string; words?: boolean }) {
  if (x.noRate) return <span className="hl-bill-norate"><ReasonChip tone="none" text={x.noRate} /></span>;
  if (x.claimedAmount === undefined) return null;
  const held = x.withheldAmount ?? 0;
  return (
    <span className="hl-bill-money">
      <span className="hl-sr">Claimed {money(x.claimedAmount, currency)} · Certifiable {money(x.certifiedAmount ?? 0, currency)}{held > 0 ? ` · Withheld ${money(held, currency)}` : ''}</span>
      <b className="ok" aria-hidden="true" title={words ? undefined : 'Certifiable'}>{money(x.certifiedAmount ?? 0, currency)}{words && <small> certifiable</small>}</b>
      {held > 0 && <b className="hold" aria-hidden="true">{money(held, currency)}<small> withheld</small></b>}
    </span>
  );
}

/** One horizontal bar: a small label, the bar on the shared scale, the number at the end. */
function HBar({ k, parts, max, v }: { k: string; parts: { n: number; cls: string }[]; max: number; v: string }) {
  return (
    <div className="hl-hb">
      <span className="k">{k}</span>
      <span className="track">{parts.filter((p) => p.n > 0).map((p) => <i key={p.cls} className={p.cls} style={{ width: `${(p.n / Math.max(1, max)) * 100}%` }} />)}</span>
      <span className="v">{v}</span>
    </div>
  );
}

/** Why some of a day's person-days are not certified, one reason per chip. */
const dayReasons = (d: LabourDay) => (d.noMuster ? ['no headcount that day, not certifiable'] : [d.notSeen ? `${d.notSeen} not seen on site` : '', d.overAllowance ? `${d.overAllowance} over allowance not accepted` : ''].filter(Boolean));

function Day({ d, max, currency }: { d: LabourDay; max: number; currency: string }) {
  const steps = d.steps.map((x) => `${x.issueKey} step ${x.seq}`).join(', ');
  // A day with nothing withheld has nothing to compare: one line, no bars.
  if (!dayException(d)) {
    return (
      <li className="hl-day full" data-testid={`bill-day-${d.day}`}>
        <span className="hl-sr">{dayDate(d.day)} · {steps} · {labourDayLine(d)} · certified {d.certified}</span>
        <div className="hl-day-head" aria-hidden="true">
          <span><b>{shortDay(d.day)}</b> <small>{steps}</small></span>
          <small className="hl-day-counts">{d.claimed} claimed · {d.seen ?? 0} seen on site{d.allowed !== undefined ? ` · ${d.allowed} allowed` : ''}</small>
          <Money x={d} currency={currency} words />
        </div>
        {d.musterPhoto && <div className="hl-day-foot"><MusterPhoto photoKey={d.musterPhoto} day={d.day} /></div>}
      </li>
    );
  }
  return (
    <li className={`hl-day${dayException(d) ? ' over' : ''}`} data-testid={`bill-day-${d.day}`}>
      <span className="hl-sr">{dayDate(d.day)} · {steps} · {labourDayLine(d)} · certified {d.certified}</span>
      <div className="hl-day-head">
        <span aria-hidden="true"><b>{shortDay(d.day)}</b> <small>{steps}</small></span>
        <Money x={d} currency={currency} words />
      </div>
      <div className="hl-hbars" aria-hidden="true">
        <HBar k="Claimed" max={max} v={String(d.claimed)} parts={[{ n: d.certified, cls: 'ok' }, { n: d.claimed - d.certified, cls: 'held' }]} />
        <HBar k="Seen on site" max={max} v={d.noMuster ? 'none' : String(d.seen ?? 0)} parts={[{ n: d.seen ?? 0, cls: 'seen' }]} />
        {d.allowed !== undefined && <HBar k="Allowed" max={max} v={String(d.allowed)} parts={[{ n: d.allowed, cls: 'allow' }]} />}
      </div>
      {(dayReasons(d).length > 0 || d.musterPhoto) && (
        <div className="hl-day-foot">
          <ReasonChips reasons={dayReasons(d)} />
          {d.musterPhoto && <MusterPhoto photoKey={d.musterPhoto} day={d.day} />}
        </div>
      )}
    </li>
  );
}

function Days({ s }: { s: BillStatement }) {
  const [all, setAll] = useState(false);
  if (!s.labour) return null;
  const list = s.labour.days;
  // Days that need a look always come first; the days with nothing withheld follow when asked for.
  const days = [...list.filter(dayException), ...(all ? list.filter((d) => !dayException(d)) : [])];
  // What is held comes first, in one sentence: how much, on which days, and why when it is one day.
  const held = list.filter(dayException);
  const heldMoney = held.reduce((t, d) => t + (d.withheldAmount ?? 0), 0);
  const what = heldMoney > 0 ? `${money(heldMoney, s.currency)} withheld` : 'Not certifiable';
  const heldLine = held.length === 1
    ? `${what} on ${shortDay(held[0].day)}${dayReasons(held[0]).length ? `: ${dayReasons(held[0]).join(' and ')}` : ''}.`
    : `${what} on ${plural(held.length, 'day')}: ${held.map((d) => shortDay(d.day)).join(', ')}.`;
  // One scale for every day shown, so a long bar means more people on any day.
  const max = Math.max(1, ...held.flatMap((d) => [d.claimed, d.seen ?? 0, d.allowed ?? 0]));
  return (
    <>
      <h4 className="hl-bill-sub"><Icon name="crew" size={15} /> Labor by day <small>in person-days</small></h4>
      {!list.length && <div className="hl-cq-empty">No crew claimed yet.</div>}
      {held.length > 0 && <p className="hl-bill-lead" data-testid={`bill-held-${s.woId}`}>{heldLine}</p>}
      {days.length > 0 && (
        <ul className="hl-days" data-testid={`bill-days-${s.woId}`}>
          {days.map((d) => <Day key={d.day} d={d} max={max} currency={s.currency} />)}
        </ul>
      )}
      <Folded n={list.filter((d) => !dayException(d)).length} what="day" open={all} onToggle={() => setAll(!all)} testid={`bill-days-folded-${s.woId}`} />
    </>
  );
}

const STATUS_TONE = { within: 'ok', accepted: 'ok', waiting: 'wait', sent_back: 'hold' } as const;

/** Claimed against allowed as a small bar: outline to the claim, green to what was accepted, the rest hatched. */
function Claim({ icon, claimed, allowed, accepted, unit, what }: { icon: 'crew' | 'tag'; claimed?: number; allowed?: number; accepted?: number; unit?: string; what: string }) {
  if (claimed === undefined) return <span className="hl-claimbar empty" />;
  const scale = Math.max(claimed, allowed ?? 0, 1e-9);
  return (
    <span className="hl-claimbar" title={`${what}: claimed ${num(claimed)}, allowed ${allowed === undefined ? 'no limit' : num(allowed)}, accepted ${num(accepted)}${unit ? ` ${unit}` : ''}`}>
      <Icon name={icon} size={14} />
      <ProgressBar fill={accepted ?? 0} outline={claimed} scale={scale} held={(accepted ?? 0) < claimed} label={`${what} ${num(claimed)} claimed, ${num(accepted)} accepted`} />
      <b>{num(claimed)}</b>
      <small>{allowed === undefined ? '' : `/${num(allowed)}`}{unit ? ` ${unit}` : ''}</small>
    </span>
  );
}

function Table({ s }: { s: BillStatement }) {
  const [all, setAll] = useState(false);
  const rows = all ? s.rows : s.rows.filter(exception);
  return (
    <>
      <h4 className="hl-bill-sub"><Icon name="scale" size={15} /> Claims by step <small>crew and material against the procedure's allowance</small></h4>
      {!s.rows.length && <div className="hl-cq-empty">No steps with a crew or material claim yet.</div>}
      {rows.length > 0 && (
        <ul className="hl-bill-steps" data-testid={`bill-table-${s.woId}`}>
          {rows.map((r) => (
            <li key={`${r.issueKey}-${r.seq}`} className={r.status === 'within' || r.status === 'accepted' ? '' : 'over'} data-testid={`bill-step-${r.issueKey}-${r.seq}`}>
              <span className="hl-sr">{r.issueKey} step {r.seq} · {unitWords(undefined, r.unitId)}, {r.room} · {r.cite ?? ''} · crew claimed / allowed / accepted: {qty(r.crewClaimed, r.crewAllowed, r.crewAccepted)}{r.materialClaimed !== undefined ? ` · ${(r.materialName ?? 'material').toLowerCase()} claimed / allowed / accepted: ${qty(r.materialClaimed, r.materialAllowed, r.materialAccepted)} ${r.materialUnit ?? ''}` : ''}</span>
              <span className="who" aria-hidden="true" title={`${unitWords(undefined, r.unitId)}, ${r.room} · ${r.cite ?? `step ${r.seq}`}${r.stepName ? ` · ${r.stepName}` : ''}`}><b>{r.issueKey}</b> <small>step {r.seq}</small></span>
              <span className="c-crew" aria-hidden="true"><Claim icon="crew" what="Crew" claimed={r.crewClaimed} allowed={r.crewAllowed} accepted={r.crewAccepted} /></span>
              <span className="c-mat" aria-hidden="true"><Claim icon="tag" what={r.materialName ?? 'Material'} claimed={r.materialClaimed} allowed={r.materialAllowed} accepted={r.materialAccepted} unit={r.materialUnit} /></span>
              <Money x={r} currency={s.currency} />
              <span className="st">
                <ReasonChip tone={STATUS_TONE[r.status]} text={`${billStatusText(r.status)}${r.reason ? `: ${r.reason}` : ''}${r.reviewer ? ` (${r.reviewer})` : ''}`} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <Folded n={s.rows.filter((r) => !exception(r)).length} open={all} onToggle={() => setAll(!all)} testid={`bill-rows-folded-${s.woId}`} />
    </>
  );
}

/** The four states of an excess, each with a word and an icon. Amber waits on a person, red is a charge, grey is settled. */
const RECOVERY_CHIP: Record<RecoveryLine['status'], { label: string; cls: string; icon: IconName }> = {
  open: { label: 'To decide', cls: 'fixing', icon: 'clock' },
  waiting_second: { label: 'Waiting for second approver', cls: 'fixing', icon: 'clock' },
  recover: { label: 'Recover', cls: 'open', icon: 'repeat' },
  accepted: { label: 'Accepted', cls: 'none', icon: 'check' },
};

/** In Jira the key opens the work item; in the mock it opens the punch item's panel, where the Materials card decides. */
const openItem = (issueKey: string) => (isForge ? openIssue(issueKey) : window.open(`${location.pathname}?mock&view=panel&issue=${issueKey}`, '_blank'));

/**
 * Materials to recover on one work order: one row per material that went out, is over the allowance and never came
 * back. Read only: the costing decision is taken on the punch item's Materials card. Its money is the company's own
 * rate times the excess, shown on its own line and never added into claimed, certifiable or withheld.
 */
function Recovery({ r, woId, currency }: { r: RecoveryTotals; woId: string; currency: string }) {
  const toRecover = r.lines.filter((l) => l.status === 'recover').length;
  return (
    <section className="hl-recovery" data-testid={`bill-recovery-${woId}`} aria-label={`Materials to recover on ${woId}`}>
      <h4 className="hl-bill-sub">
        <Icon name="tag" size={15} /> Materials to recover <small data-testid={`bill-recovery-count-${woId}`}>{r.open} to decide · {toRecover} to recover</small>
      </h4>
      <p className="hl-recovery-lead" data-testid={`bill-recovery-total-${woId}`}>
        {r.toRecover > 0 && <><b>{money(r.toRecover, currency)}</b> to recover at your rates. </>}
        {r.noRate > 0 && <>{plural(r.noRate, 'line')} to recover with no rate. </>}
        Not part of claimed, certifiable or withheld.
      </p>
      <ul className="hl-recovery-lines">
        {r.lines.map((l) => {
          const chip = RECOVERY_CHIP[l.status];
          const facts = [l.reasonLabel, `Recover from ${l.recoverFrom}`, l.noticeDays > 0 ? `${plural(l.noticeDays, 'day')} notice` : ''].filter(Boolean);
          return (
            <li key={`${l.issueKey}-${l.name}-${l.unit}`} className={l.status} data-testid={`recovery-${l.issueKey}-${l.name}`}>
              <div className="hl-recovery-top">
                <span className="what"><b>{l.name}</b> <small>{num(l.excess)} {l.unit} over the allowance</small></span>
                <span className="where">
                  <button type="button" className="hl-link" onClick={() => openItem(l.issueKey)} title={`Open ${l.issueKey}: the decision is on its Materials card`}>{l.issueKey}</button> <small>{unitWords(undefined, l.unitId)}, {l.room}</small>
                </span>
                <span className={`hl-tag ${chip.cls}`} data-testid={`recovery-status-${l.issueKey}-${l.name}`}><Icon name={chip.icon} size={12} />{chip.label}</span>
                <span className="amt">{l.amount === undefined ? <span className="hl-tag none">no rate</span> : <b>{money(l.amount, currency)}</b>}</span>
              </div>
              <div className="hl-recovery-bar" aria-hidden="true">
                <ProgressBar fill={Math.min(l.allowed, l.netIssued)} outline={l.netIssued} scale={Math.max(l.netIssued, l.allowed, 1e-9)} held label="" />
                <span className="hl-boqbar-n"><b>{num(l.netIssued)}</b> of {num(l.allowed)} {l.unit} allowed{wastageWords(l.allowance, l.wastagePct, num)}</span>
              </div>
              <p className="hl-recovery-words">{l.words}</p>
              <div className="hl-recovery-foot">
                <span className="facts">{facts.join(' · ')}</span>
                <details className="hl-bill-how">
                  <summary>Policy and procedure</summary>
                  <p className="hl-recovery-cites">
                    {l.policyCite ? <span className="hl-cite-tag"><Icon name="doc" size={12} />{l.policyCite}</span> : <span className="hl-tag none">Not on an approved policy</span>}
                    <span className="hl-cite-tag"><Icon name="doc" size={12} />{l.procedureCite}</span>
                    {l.decidedBy && <small>Decided by {l.decidedBy}{l.note ? `: ${l.note}` : ''}</small>}
                  </p>
                </details>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** rules: the property's locale and zone, for the dates the running bill shows. */
export default function BillCheck({ refreshKey, rules }: { refreshKey: number; rules?: DateRules }) {
  const [data, setData] = useState<BillStatements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // undefined until someone picks: the first work order (the one that needs most attention) opens by itself, so the
  // tab never opens on a bare list. null: closed on purpose.
  const [picked, setOpen] = useState<string | null | undefined>(undefined);
  const [allWos, setAllWos] = useState(false);
  const scores = useScorecards(refreshKey);
  const [tick, setTick] = useState(0);
  const [recalc, setRecalc] = useState<string | null>(null);
  // The pay application on screen above the step claims (stored as RA-1, RA-2...), so their lead line can name it.
  const [raShown, setRaShown] = useState<string | null>(null);
  // Certifying or importing a pay application changes the schedule of values cards: they reload with it.
  const [billBump, setBillBump] = useState(0);
  // The work order whose pay application has loaded: the step claims and BOQ wait for it, so they are never pushed down.
  const [raReady, setRaReady] = useState<string | null>(null);
  useEffect(() => {
    call<BillStatements>('billStatement', {}).then((r) => (r.ok ? setData(r.data) : setErr(r.error.message)));
  }, [refreshKey, tick]);
  // Bills are kept up to date on every write; Recalculate reads every chain again, one work order per call.
  const recalculate = async () => {
    const ids = (data?.statements ?? []).map((s) => s.woId);
    for (const [i, woId] of ids.entries()) {
      setRecalc(`Recalculating ${i + 1} of ${ids.length}…`);
      const r = await call('recalcBills', { woId });
      if (!r.ok) return setRecalc(r.error.message);
    }
    setRecalc('Recalculated from every punch item.');
    setTick((t) => t + 1);
  };
  // Work orders with claims to check or sent back come first: that's where the engineer's attention goes.
  const attention = (s: BillStatement) => (s.counts.waiting ?? 0) * 2 + (s.counts.sent_back ?? 0) + (s.amounts.withheld > 0 ? 1 : 0);
  const list = (data?.statements ?? []).filter((s) => s.rows.length).sort((a, b) => attention(b) - attention(a));
  const open = picked === undefined ? list[0]?.woId ?? null : picked;
  const shown = list.find((s) => s.woId === open);
  const currency = list[0]?.currency ?? 'USD';
  const add = (a: number, b: number) => Number((a + b).toFixed(2));
  const sum: BillAmounts = list.reduce((t, s) => ({ claimed: add(t.claimed, s.amounts.claimed), certified: add(t.certified, s.amounts.certified), withheld: add(t.withheld, s.amounts.withheld), priced: t.priced + s.amounts.priced, noRate: t.noRate + s.amounts.noRate }), { claimed: 0, certified: 0, withheld: 0, priced: 0, noRate: 0 });
  const card = shown && cardFor(scores, shown.woId);
  const needs = list.filter((s) => !woClear(s));
  const clear = list.length - needs.length;
  return (
    <section className="hl-dcard wide" data-testid="bill-check">
      <h2 title={data?.musters ? 'Your rates times what was seen on site and accepted' : 'Your rates times what an engineer accepted'}>Bill check {data?.ratesNote && <span className="hl-tag none" data-testid="rates-note">{data.ratesNote}</span>}</h2>
      {list.length > 0 && <p className="hl-bill-relate">Step claims on every work order, at your rates.</p>}
      {err && <div className="hl-cq-empty">{err}</div>}
      {!data && !err && <div className="hl-cq-empty" data-testid="bill-loading">Working out the bills…</div>}
      {data && !list.length && <div className="hl-cq-empty">No crew or material claims recorded yet.</div>}
      {list.length > 0 && <Totals a={sum} currency={currency} testid="bill-totals" />}
      {data && (
        <div className="hl-bill-recalc">
          <button className="hl-link" onClick={recalculate} disabled={!!recalc && recalc.startsWith('Recalculating')} data-testid="bill-recalc">Count the bills again</button>
          {recalc && <small data-testid="bill-recalc-msg">{recalc}</small>}
        </div>
      )}
      <ul className="hl-dlist hl-bill-wos">
        {list.filter((s) => allWos || !woClear(s) || s.woId === open).map((s) => (
          <li key={s.woId}>
            <button onClick={() => setOpen(open === s.woId ? null : s.woId)} data-testid={`bill-${s.woId}`} aria-expanded={open === s.woId}>
              <span className="what">{s.contractor} · {s.woId}</span>
              <span className="where">
                <span className="hl-sr">{s.amounts.priced ? `Withheld ${money(s.amounts.withheld, s.currency)} · ` : ''}{billSummary(s)}{s.labour?.noMuster ? ` · ${s.labour.noMuster} person-days with no daily headcount` : ''}</span>
                <span className="hl-score-icons-row" aria-hidden="true">
                  {s.amounts.priced > 0 && <IconCount icon="warning" n={money(s.amounts.withheld, s.currency)} what="withheld" tone={s.amounts.withheld ? 'hold' : 'plain'} />}
                  <IconCount icon="clock" n={s.counts.waiting} what="waiting" tone={s.counts.waiting ? 'wait' : 'plain'} />
                  {s.counts.sent_back > 0 && <IconCount icon="repeat" n={s.counts.sent_back} what="sent back" tone="hold" />}
                  {(s.labour?.noMuster ?? 0) > 0 && <IconCount icon="crew" n={s.labour?.noMuster ?? 0} what="person-days with no daily headcount" tone="hold" />}
                  {(s.recovery?.open ?? 0) > 0 && <IconCount icon="tag" n={s.recovery?.open ?? 0} what="materials to decide" tone="wait" />}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Folded n={clear} what="work order" rest="with nothing to check" open={allWos} onToggle={() => setAllWos(!allWos)} testid="bill-wos-folded" />
      {shown && (
        <div className="hl-bill" data-testid="bill-open">
          <div className="hl-bill-head">
            <span>{shown.contractor} · work order {shown.woId}{card ? <small className="hl-bill-record" data-testid="bill-record"> <ScoreIcons c={card} /></small> : null}</span>
          </div>
          {/* One headline per work order: the contractor's pay application. The step claims below feed it. */}
          <RunningBill key={`r-${shown.woId}`} woId={shown.woId} refreshKey={refreshKey} rules={rules} onShown={setRaShown} onReady={() => setRaReady(shown.woId)} onChanged={() => setBillBump((n) => n + 1)} />
          {raReady === shown.woId && (<>
          <section className="hl-bill-claims" aria-labelledby={`claims-h-${shown.woId}`} data-testid="bill-claims">
            <div className="hl-bill-head">
              <h3 className="hl-bill-sub" id={`claims-h-${shown.woId}`}><Icon name="crew" size={15} /> Step claims on punch items</h3>
              <button className="hl-link" onClick={() => download(`bill-check-${shown.woId}.csv`, billCsv(shown))} data-testid="bill-csv">Download CSV</button>
            </div>
            <p className="hl-bill-relate" data-testid="bill-relate">{raShown ? `They feed ${payApp(raShown)} above: crew and material claimed on each step, at your rates.` : 'Crew and material claimed on each step, at your rates.'}</p>
            <Totals a={shown.amounts} currency={shown.currency} testid="bill-wo-totals" small />
            <Days key={`d-${shown.woId}`} s={shown} />
            <Table key={`t-${shown.woId}`} s={shown} />
            {shown.recovery && <Recovery r={shown.recovery} woId={shown.woId} currency={shown.currency} />}
            {data && <details className="hl-bill-how"><summary>How this is worked out</summary><p className="hl-bill-note">{billWords(data.note)}{data.ratesNote ? ` ${data.ratesNote}.` : ''}</p></details>}
          </section>
          <BoqCards woId={shown.woId} refreshKey={refreshKey + billBump} />
          </>)}
        </div>
      )}
    </section>
  );
}
