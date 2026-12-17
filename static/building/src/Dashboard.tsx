// The builder's dashboard, one job per tab. Site (QA): what waits on your team, what is late as one line, then the
// daily headcount as one line. Bills (approver, billing engineer): the bill check. Overview: four counts, one chart
// (by contractor, or by trade) whose rows open the contractor's record, and the units ready for a handover record.
import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { TRADE_NAMES } from '@app/core/scope';
import type { Dashboard as Data, MusterToday, PlanUnit } from '@app/service/service';
import type { Role } from '@app/core/types';
import { fmtDate } from '@app/core/rera';
import { zoneOf } from './clock';
import { call, useAfterWrite } from './api';
import { HoldTag, Skeleton, StatusGlyph, type StatusShape } from './ui';
import RaiseCard from './RaiseCard';
export const loadBills = () => import('./MoneyTower');
const Bills = lazy(loadBills);
import { ContractorRecord, cardsOf, useScorecards } from './Scorecards';
import CrewToday from './CrewToday';
import AgentActivity from './AgentActivity';
import ProcedureChanges, { type View as ProcedureView } from './ProcedureChanges';
import { Icon, type IconName } from './icons';
import { MiniRail } from './viz';
import RowThumb, { byDecision, fromPhone, overdueWords, type Decision } from './Rows';
import { ClipRow } from './Clip';
import type { FlagView } from '@app/core/legalTypes';
import { LensRow, type SheetLens } from './Sheet';

export type DashTab = 'site' | 'bills' | 'overview' | 'agent';
/** getHome's legal part with the floors each work order covers, for the Rules lens. Absent: no lens. */
export type HomeLegal = { flags: FlagView[]; woFloors: Record<string, { from: number; to: number }> };
// The lists behind "See all". Money is a lens (the pay app page); Rework, Rules and the rest are on the sheet.
const TABS: { id: DashTab; label: string }[] = [{ id: 'site', label: 'Site' }, { id: 'overview', label: 'Overview' }, { id: 'agent', label: 'Agent activity' }];
const isListTab = (t: DashTab) => t !== 'bills';

// The one trade name per discipline, shared with the server (HVAC, never Mechanical).
const TRADE_LABEL = TRADE_NAMES;
const DAY = 24 * 60 * 60 * 1000;

/** A unit ready for its handover record: it has punch items and every one is proven. */
const ready = (f: Data['flats'][number]) => f.open + f.fixing === 0 && f.verified > 0;

const GLYPH_TONE: Record<string, string> = { open: 'hold', fixing: 'wait', verified: 'ok' };
/** A count beside its square status mark. The word is there for screen readers. */
function GlyphCount({ shape, n, what }: { shape: 'open' | 'fixing' | 'verified'; n: number; what: string }) {
  return (
    <span className={`hl-icount ${GLYPH_TONE[shape]}`} title={`${n} ${what}`}>
      <StatusGlyph shape={shape} />
      <b>{n}</b>
      <span className="hl-sr" data-sr> {what}</span>
    </span>
  );
}

/** How long a row has waited: short for the column, in full for the tooltip and for screen readers. */
function waited(since: string): { short: string; long: string } {
  const days = Math.floor((Date.now() - Date.parse(since)) / DAY);
  const long = `since ${fmtDate(since)}`;
  if (!Number.isFinite(days) || days < 0) return { short: fmtDate(since), long };
  return { short: days === 0 ? 'today' : `${days} d`, long: days === 0 ? `waiting ${long}` : `waiting ${days} ${days === 1 ? 'day' : 'days'}, ${long}` };
}

type Approval = Data['approvals'][number];
type WaitRow = { kind: 'one'; a: Approval } | { kind: 'group'; id: string; role: Approval['role']; what: string; items: Approval[] };
const stepWords = (what: string) => what.replace(/\bstage\b/g, 'step');
const unitNo = (unitId: string) => unitId.split('-')[2];

/**
 * The waiting list, with the same job on three or more punch items folded into one row ("Ask the agent for a fix
 * plan, 6 punch items") that opens to the items. Jobs keep the service's order: a group sits where its first item was.
 */
function waitRows(approvals: Approval[]): WaitRow[] {
  const rows: WaitRow[] = [];
  const groups = new Map<string, Extract<WaitRow, { kind: 'group' }>>();
  for (const a of approvals) {
    const id = `${a.role}|${a.what}`;
    const g = groups.get(id);
    if (g) g.items.push(a);
    else {
      const made = { kind: 'group' as const, id, role: a.role, what: stepWords(a.what), items: [a] };
      groups.set(id, made);
      rows.push(made);
    }
  }
  // Two of a kind are still told apart at a glance, and folding them would only add a tap: they stay as rows.
  return rows.flatMap((r): WaitRow[] => (r.kind === 'group' && r.items.length < GROUP_FROM ? r.items.map((a) => ({ kind: 'one', a })) : [r]));
}
const GROUP_FROM = 3;

const slug = (w: Decision) => w.replace(/\s+/g, '-').toLowerCase();

/** One punch item waiting on the team: photo, what, hold tag, place, rail, age. In a group the job is already said, so the row leads with the place. */
function WaitItem({ a, sub, onOpen }: { a: Approval; sub?: boolean; onOpen: (a: Approval) => void }) {
  const age = waited(a.since);
  const done = a.rail?.filter((k) => k === 'done').length ?? 0;
  const place = `Unit ${unitNo(a.unitId)}, ${a.room}`;
  return (
    <button className={`hl-wait-row${sub ? ' sub' : ''}`} onClick={() => onOpen(a)} data-testid={`approval-${a.issueKey}`}>
      <span className="thumb"><RowThumb photo={a.photo} phoneOnly /></span>
      <span className="what">
        {sub ? <><span className="hl-sr" data-sr>{stepWords(a.what)}: </span>{place}</> : stepWords(a.what)}
        {fromPhone(a) && <span className="hl-tag none hl-wait-phone" data-testid={`phone-${a.issueKey}`}>phone</span>}
      </span>
      <span className="tag"><HoldTag issueKey={a.issueKey} proven={a.proven} /></span>
      {!sub && <span className="where">{place}</span>}
      <span className="rail">{a.rail && <MiniRail kinds={a.rail} label={`${done} of ${a.rail.length} steps proven`} />}</span>
      <span className="when" title={age.long}><span aria-hidden="true">{age.short}</span><span className="hl-sr" data-sr>{age.long}</span></span>
    </button>
  );
}

/** Several punch items that need the same thing: one row with the count, opening to one row per item. */
function WaitGroup({ g, onOpen }: { g: Extract<WaitRow, { kind: 'group' }>; onOpen: (a: Approval) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  // The longest wait in the group: the service lists the oldest first, but this does not lean on that.
  const oldest = g.items.reduce((x, a) => (a.since < x.since ? a : x));
  const age = waited(oldest.since);
  return (
    <>
      <button className="group hl-wait-row" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} data-testid="approval-group">
        <span className="thumb"><span className="hl-rowthumb count" aria-hidden="true"><b>{g.items.length}</b></span></span>
        <span className="what">{g.what}</span>
        <span className="tag n">{g.items.length} punch items</span>
        <span className="where"><Icon name="chevron" size={14} className="chev" />{open ? 'Hide' : 'Show'}</span>
        <span className="when" title={`Longest ${age.long}`}><span aria-hidden="true">{age.short}</span><span className="hl-sr" data-sr>longest {age.long}</span></span>
      </button>
      <ul id={id} className="hl-wait-sub" hidden={!open}>
        {open && g.items.map((a) => <li key={a.issueKey}><ClipRow issueKey={a.issueKey} clip={a.clip}><WaitItem a={a} sub onOpen={onOpen} /></ClipRow></li>)}
      </ul>
    </>
  );
}

/**
 * Waiting on your team: the count per decision as one ruled strip (each jumps to its group), then the groups, each a
 * heading over photo rows. The same job on three or more items folds into one row inside its group.
 */
function Waiting({ approvals, onOpen }: { approvals: Approval[]; onOpen: (a: Approval) => void }) {
  const base = useId();
  const groups = byDecision(approvals);
  // The strip counts what a person decides; asking the agent for a plan is one folded row, not a decision.
  const decide = groups.filter((g) => g.word !== 'Fix plan');
  const gid = (w: Decision) => `${base}-${slug(w)}`;
  const jump = (w: Decision) => {
    const h = document.getElementById(gid(w));
    h?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    h?.focus({ preventScroll: true });
  };
  return (
    <>
      {decide.length > 1 && (
        <ul className="hl-wait-strip" aria-label="Waiting, by decision" data-testid="wait-strip">
          {decide.map((g) => (
            <li key={g.word}>
              {/* In-page links, not buttons: each goes to its group; the page's buttons stay the decisions. */}
              <a href={`#${gid(g.word)}`} onClick={(e) => { e.preventDefault(); jump(g.word); }} data-testid={`wait-strip-${slug(g.word)}`}>
                <b>{g.items.length}</b> {g.word}
              </a>
            </li>
          ))}
        </ul>
      )}
      {groups.map((g) => (
        // With the strip on screen it is the one index: the group headings stay as jump targets, drawn as a rule only.
        <div key={g.word} className={`hl-wait-grp${decide.length > 1 ? ' quiet' : ''}`} data-testid={`wait-group-${slug(g.word)}`}>
          <h3 id={gid(g.word)} tabIndex={-1}>{g.word} <span>{g.items.length}</span></h3>
          <ul className="hl-dlist hl-wait">
            {waitRows(g.items).map((r) => (
              <li key={r.kind === 'one' ? `${r.a.issueKey}|${r.a.role}|${r.a.what}` : r.id}>
                {r.kind === 'one' ? <ClipRow issueKey={r.a.issueKey} clip={r.a.clip}><WaitItem a={r.a} onOpen={onOpen} /></ClipRow> : <WaitGroup g={r} onOpen={onOpen} />}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/**
 * Open, being fixed and proven as one stacked bar per row. Every bar in both charts is drawn on the same scale
 * (`max`), so a longer bar always means more punch items. The count sits at the end; late items are a red count.
 */
function Bars({ rows, max, testid, row }: { rows: Data['byDiscipline']; max: number; testid: string; row?: (key: string, bar: ReactElement) => ReactElement }) {
  return (
    <div className="hl-bars" data-testid={testid}>
      {rows.map((r) => {
        const total = r.open + r.fixing + r.verified;
        const bar = (
          <span className="hl-bar-row" key={r.key}>
            <span className="name" title={r.key}>{r.key}</span>
            <span className="bar" role="img" aria-label={`${r.key}: ${r.open} open, ${r.fixing} being fixed, ${r.verified} proven${r.overdue ? `, ${r.overdue} overdue` : ''}`}>
              <span className="fill" style={{ width: `${(total / max) * 100}%` }}>
                {r.open > 0 && <i className="open" title={`${r.open} open`} style={{ flexGrow: r.open }} />}
                {r.fixing > 0 && <i className="fixing" title={`${r.fixing} being fixed`} style={{ flexGrow: r.fixing }} />}
                {r.verified > 0 && <i className="verified" title={`${r.verified} proven`} style={{ flexGrow: r.verified }} />}
              </span>
            </span>
            <span className="nums" title={`${r.open} open, ${r.fixing} being fixed, ${r.verified} proven`}>{total}</span>
            <span className={`late ${r.overdue ? 'on' : ''}`}>{r.overdue ? <><Icon name="clock" size={12} /> {r.overdue}<span className="hl-sr" data-sr> overdue</span></> : ''}</span>
          </span>
        );
        return row ? row(r.key, bar) : bar;
      })}
    </div>
  );
}

/** The chart's key. Hidden from screen readers: each bar says its own counts. */
const Legend = () => (
  <p className="hl-legend-dots" aria-hidden="true">
    <span><i className="hl-swatch open" />Open</span>
    <span><i className="hl-swatch fixing" />Being fixed</span>
    <span><i className="hl-swatch verified" />Proven</span>
    <span className="late"><Icon name="clock" size={12} />Overdue</span>
  </p>
);

/** A count inside the overview's sentence. The test id stays on the number. */
const N = ({ n, testid }: { n: number; testid: string }) => <b data-testid={testid}>{n}</b>;

/** What is late, as one red line at the foot of the waiting card. Late items wait on contractors, not on the team,
 * so they need a glance: Show opens the same rows. */
function Overdue({ rows, onOpen }: { rows: Data['overdue']; onOpen: (issueKey: string, unitId: string) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!rows.length) return null;
  return (
    <div className="hl-overdue" data-testid="overdue">
      <p className="hl-overdue-line">
        <b>{rows.length} overdue</b> <button className="hl-link" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>
      </p>
      <ul id={id} className="hl-dlist hl-wait late" hidden={!open}>
        {rows.map((o) => (
          <li key={o.issueKey}>
            <button onClick={() => onOpen(o.issueKey, o.unitId)}>
              <span className="hl-due late">{overdueWords(o.daysLate)}</span>
              <span className="what">Unit {unitNo(o.unitId)}, {o.room}, {TRADE_LABEL[o.discipline] ?? o.discipline}</span>
              <span className="tag"><HoldTag issueKey={o.issueKey} /></span>
              <span className="where">{o.contractor}</span>
              <span className="when">waiting on {o.waitingOn}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type By = 'contractor' | 'trade';
const BY: { id: By; label: string }[] = [{ id: 'contractor', label: 'By contractor' }, { id: 'trade', label: 'By trade' }];

/**
 * The overview's one chart: by contractor (default) or by trade, one scale for both. A contractor's row opens that
 * contractor's record under it (closed, comebacks, claims, withheld), so the contractors are listed once.
 */
function Breakdown({ byTrade, byContractor, refreshKey, onOpenSnag }: { byTrade: Data['byDiscipline']; byContractor: Data['byContractor']; refreshKey: number; onOpenSnag: (issueKey: string, unitId: string) => void }) {
  const [by, setBy] = useState<By>('contractor');
  const [open, setOpen] = useState<string | null>(null);
  const scores = useScorecards(refreshKey);
  const max = Math.max(1, ...byTrade.map((r) => r.total), ...byContractor.map((r) => r.total));
  const record = (key: string, bar: ReactElement) => {
    const cards = scores ? cardsOf(scores, key) : [];
    if (!scores || !cards.length) return bar;
    const id = `score-more-${cards[0].woIds[0]}`;
    return (
      <div className="hl-bar-pick" key={key}>
        <button type="button" aria-expanded={open === key} aria-controls={open === key ? id : undefined} onClick={() => setOpen(open === key ? null : key)} data-testid={`score-${cards[0].woIds[0]}`}>
          <Icon name="chevron" size={14} className="chev" />
          {bar}
          <span className="hl-sr" data-sr>{cards.map((c) => `${c.contractor}, ${c.trade}: ${c.line}`).join('. ')}</span>
        </button>
        {open === key && <ContractorRecord id={id} cards={cards} d={scores} onOpenSnag={onOpenSnag} />}
      </div>
    );
  };
  return (
    <section className="hl-dcard hl-breakdown" data-testid="breakdown">
      <div className="hl-breakdown-head">
        <div className="hl-modes" role="tablist" aria-label="Chart">
          {BY.map((b) => <button key={b.id} type="button" role="tab" id={`by-${b.id}-tab`} aria-selected={by === b.id} aria-controls="by-panel" data-testid={`by-${b.id}-tab`} onClick={() => setBy(b.id)}>{b.label}</button>)}
        </div>
        <Legend />
      </div>
      <div id="by-panel" role="tabpanel" aria-labelledby={`by-${by}-tab`}>
        {by === 'contractor' ? <Bars rows={byContractor} max={max} testid="by-contractor" row={record} /> : <Bars rows={byTrade} max={max} testid="by-trade" />}
      </div>
      {by === 'contractor' && scores?.note && (
        <details className="hl-score-how">
          <summary>How this is counted</summary>
          <p className="hl-score-note">{scores.note}</p>
        </details>
      )}
    </section>
  );
}

/** The dashboard while it loads: the shape of the title and the list, no spinner in the content. */
function Loading() {
  return (
    <div className="hl-dash" aria-busy="true">
      <div className="hl-dash-inner" role="status" aria-label="Loading">
        <Skeleton width={220} height={28} />
        <div className="hl-dash-skel">
          {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={20} width={`${92 - i * 9}%`} />)}
        </div>
      </div>
    </div>
  );
}

/**
 * The lists behind "See all" (and the Money page, until it joins the sheet in slice 3): Site, Overview and Agent
 * activity as tabs, with the sheet's lens row over them so any lens is one tap back to the building.
 * `onRaised`: a punch item was raised here, so the tower's units reload too.
 */
export default function Dashboard({ onOpenSnag, onOpenFlat, onRaised, onRaiseFromTower, tab, onTab, onLens, onTower, refreshKey, role, title, units = [], can3d = false, find }: { onOpenSnag: (issueKey: string, unitId: string, role?: Role) => void; onOpenFlat: (unitId: string) => void; onRaised?: () => void; onRaiseFromTower?: () => void; tab: DashTab; onTab: (t: DashTab) => void; lens: null; onLens: (l: SheetLens) => void; onTower: () => void; refreshKey: number; role?: Role | null; title?: string; units?: PlanUnit[]; can3d?: boolean; legal?: HomeLegal; find?: ReactNode }) {
  const [d, setD] = useState<Data | null>(null);
  const [crew, setCrew] = useState<MusterToday | null>(null);
  const [changes, setChanges] = useState<ProcedureView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, { url: string; title: string } | string>>({});
  const setTab = onTab;
  const root = useRef<HTMLDivElement>(null);
  const tabRow = useRef<HTMLDivElement>(null);
  const tabs = TABS;
  // "See all" opens the list last looked at (Site at first); Money is a lens, never behind it.
  const lastList = useRef<DashTab>(isListTab(tab) ? tab : 'site');
  if (isListTab(tab)) lastList.current = tab;
  const lenses = () => (
    <div className="hl-listbar">
      {/* Over the lists only the way back to the building and the two pages the lists sit beside; the other lenses are on the tower. */}
      <LensRow lens={tab === 'bills' ? 'money' : null} money={role !== 'witness'} roles={{ rework: role !== 'witness', rules: false, schedule: false, crew: false }} tower={false} onLens={onLens} onMoney={() => setTab('bills')} />
      <button type="button" className="hl-link hl-seeall" aria-pressed={isListTab(tab)} data-testid="view-list" onClick={() => (isListTab(tab) ? onTower() : setTab(lastList.current))}>{isListTab(tab) ? 'Back to the tower' : 'See the lists'}</button>
    </div>
  );
  // On a phone the tab row scrolls inside itself: the selected tab is always brought fully into it (the row only,
  // never the page), so "Agent activity" is never left cut off when it is the one open.
  useEffect(() => {
    const row = tabRow.current;
    const sel = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !sel || row.scrollWidth <= row.clientWidth) return;
    const r = row.getBoundingClientRect();
    const s = sel.getBoundingClientRect();
    if (s.left < r.left) row.scrollLeft += s.left - r.left - 12;
    else if (s.right > r.right) row.scrollLeft += s.right - r.right + 12;
  }, [tab, d]);
  // A new tab starts at its top. The desktop dashboard scrolls inside itself; on a phone the page scrolls.
  const shownTab = useRef(tab);
  useEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    const el = root.current;
    if (!el) return;
    el.scrollTo?.(0, 0);
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView();
  }, [tab]);
  const load = useCallback(async () => {
    // The crew card sits above the waiting list on a phone: it arrives with the dashboard so the list never moves down.
    // So do the procedure changes above the crew card: a card that arrived later would push it down.
    const [r, m, pc] = await Promise.all([call<Data>('getDashboard'), call<MusterToday>('musterToday'), call<ProcedureView>('getProcedureChanges')]);
    setErr(r.ok ? null : r.error.message);
    if (m.ok) setCrew(m.data);
    setChanges(pc.ok ? pc.data : null);
    if (r.ok) setD(r.data);
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  useAfterWrite(load);
  if (err && !d) {
    return (
      <div className="hl-dash">
        <div className="hl-dash-inner">
          <p className="hl-dash-error" role="alert">
            <span className="hl-err-inline"><Icon name="warning" size={14} /> {err}</span>
            <button type="button" className="hl-btn" onClick={load}>Try again</button>
          </p>
        </div>
      </div>
    );
  }
  if (!d) return <Loading />;
  const makeReport = async (unitId: string) => {
    setReports((m) => ({ ...m, [unitId]: 'working' }));
    const r = await call<{ url: string; title: string }>('createFlatReport', { unitId });
    setReports((m) => ({ ...m, [unitId]: r.ok ? r.data : `error:${r.error.message}` }));
    if (r.ok) load();
  };
  const openApproval = (a: Approval) => onOpenSnag(a.issueKey, a.unitId, a.role);
  // A witness lands on their own decisions; the team's list is one tap away. QA runs the team list, so it stays open for QA.
  const mine = role === 'witness' ? d.approvals.filter((a) => a.role === 'witness') : null;
  const byTrade = d.byDiscipline.map((r) => ({ ...r, key: TRADE_LABEL[r.key] ?? r.key }));
  const readyUnits = d.flats.filter(ready);
  // The property closed: owners are past the punch list signature (the owner view asks "Is it fixed?" instead).
  const afterClosing = !!d.possessionDate && new Date().toISOString().slice(0, 10) >= d.possessionDate.slice(0, 10);
  return (
    <div className="hl-dash" data-testid="dashboard" data-tab={tab} ref={root}>
      <div className="hl-dash-inner">
        <header className="hl-dash-head">
          <h1 className="hl-dash-title">{d.projectName}</h1>
          <div className="hl-dash-sub">rules: {d.rules.label}</div>
          {lenses()}
          {find}
        </header>
        {/* A lens has no tabs: the empty row keeps the head beside it and the page under it in place. Its name is for
            screen readers only: the pressed lens button already says it, and a small heading read as an eyebrow (live 17 Dec). */}
        {!isListTab(tab) ? <div className="hl-dash-tabs lens"><h2 className="hl-sr" data-sr>Money</h2></div> : <div className="hl-dash-tabs" role="tablist" aria-label="Lists" data-testid="list-tabs" data-scroll-x ref={tabRow} onKeyDown={(e) => {
          // Arrow keys move along the tabs (one tab stop for the row), as a tab list does.
          const i = tabs.findIndex((t) => t.id === tab);
          const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
          if (to === null) return;
          e.preventDefault();
          const next = tabs[(to + tabs.length) % tabs.length].id;
          setTab(next);
          tabRow.current?.querySelector<HTMLElement>(`#dash-tab-${next}`)?.focus();
        }}>
          {tabs.map((t) => (
            <button key={t.id} role="tab" id={`dash-tab-${t.id}`} aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} aria-controls="dash-panel" data-testid={`dash-tab-${t.id}`} onClick={() => setTab(t.id)}>
              {t.label}
              {/* The same number as "Waiting on your team": late items wait on contractors and have their own line. */}
              {t.id === 'site' && (mine ?? d.approvals).length > 0 && <span className="hl-dash-count">{(mine ?? d.approvals).length}</span>}
            </button>
          ))}
        </div>}

        <div id="dash-panel" role="tabpanel" aria-labelledby={`dash-tab-${tab}`}>
        {tab === 'site' && (<>
          {/* Raise first, where a thumb finds it on a phone: it starts from the building; Search units is the list fallback. */}
          {/* Only QA raises punch items: a witness's Site tab has their checks, not a Raise button. */}
          {role !== 'witness' && <RaiseCard units={d.flats.map((f) => f.unitId)} onTower={onRaiseFromTower} onRaised={(key, unitId) => { load(); onRaised?.(); onOpenSnag(key, unitId, 'qa'); }} />}
          {mine && (
            <section className="hl-dcard hl-waitcard" data-testid="approvals-mine">
              <h2>Waiting on you <span>{mine.length}</span></h2>
              {mine.length === 0 ? <p className="hl-empty hl-wait-empty"><span>Nothing is waiting on you.</span></p> : <Waiting approvals={mine} onOpen={openApproval} />}
            </section>
          )}
          {mine ? (
            <details className="hl-dcard hl-waitcard hl-wait-team" data-testid="approvals">
              <summary><Icon name="chevron" size={14} className="chev" /><h2>Waiting on your team <span>{d.approvals.length}</span></h2></summary>
              <Waiting approvals={d.approvals} onOpen={openApproval} />
              <Overdue rows={d.overdue} onOpen={(k, u) => onOpenSnag(k, u)} />
            </details>
          ) : (
          <section className="hl-dcard hl-waitcard" data-testid="approvals">
            <h2>Waiting on your team <span>{d.approvals.length}</span></h2>
            {d.approvals.length === 0 && <p className="hl-empty hl-wait-empty"><span>Nothing is waiting on your team.</span></p>}
            <Waiting approvals={d.approvals} onOpen={openApproval} />
            <Overdue rows={d.overdue} onOpen={(k, u) => onOpenSnag(k, u)} />
          </section>
          )}

          <ProcedureChanges refreshKey={refreshKey} initial={changes} onOpenSnag={(k, u) => onOpenSnag(k, u)} />

          {/* The work first; the daily headcount is one line under it that opens to the counters. */}
          <CrewToday refreshKey={refreshKey} initial={crew} timeZone={zoneOf(d.rules)} onSaved={() => undefined} />
        </>)}

        <Suspense fallback={<Skeleton lines={6} />}>
        {tab === 'bills' && <Bills refreshKey={refreshKey} rules={d.rules} units={units} role={role} can3d={can3d} onOpenSnag={(k, u) => onOpenSnag(k, u)} onReview={() => setTab('site')} />}

        </Suspense>

        {tab === 'agent' && <AgentActivity refreshKey={refreshKey} onOpenSnag={(k, u) => onOpenSnag(k, u)} />}

        {tab === 'overview' && (<>
        {/* One sentence, no stat boxes (live 17 Dec): the tower is the picture of these counts, one tap away. */}
        <p className="hl-overview-line" data-testid="kpis">
          <N n={d.stats.open} testid="kpi-open" /> open, <N n={d.stats.fixing} testid="kpi-fixing" /> being fixed and <N n={d.stats.verified} testid="kpi-verified" /> proven{d.stats.overdue ? <>, <span className="late"><N n={d.stats.overdue} testid="kpi-overdue" /> overdue</span></> : <span className="hl-sr" data-sr>, <N n={0} testid="kpi-overdue" /> overdue</span>}.
          <> <button type="button" className="hl-link" data-testid="overview-tower" onClick={onTower}>See them on the tower</button></>
        </p>
        <Breakdown byTrade={byTrade} byContractor={d.byContractor} refreshKey={refreshKey} onOpenSnag={(k, u) => onOpenSnag(k, u)} />

        <section className="hl-dcard wide" data-testid="flats">
          <h2>Ready for a handover record <span>{readyUnits.length}</span></h2>
          {!readyUnits.length && <p className="hl-empty hl-wait-empty"><span>No unit has every punch item proven yet.</span></p>}
          <ul className="hl-flatlist">
            {readyUnits.map((f) => {
              const rep = reports[f.unitId];
              const link = typeof rep === 'object' ? rep : f.report;
              return (
                <li key={f.unitId} data-testid={`flat-row-${f.unitId}`}>
                  {/* The server's plain label ("Unit 201") when it sends one, else the unit id. */}
                  <b className="u">{(f as { label?: string }).label ?? f.unitId}</b>
                  <span className="c">
                    {/* The tower's status marks (ring, half ring, tick), the same set as every other units list. */}
                    {f.open > 0 && <GlyphCount shape="open" n={f.open} what="open" />}
                    {f.fixing > 0 && <GlyphCount shape="fixing" n={f.fixing} what="being fixed" />}
                    {f.verified > 0 && <GlyphCount shape="verified" n={f.verified} what="proven" />}
                  </span>
                  {/* After closing the owner answers "Is it fixed?" per item and signs no punch list, so a missing signature is not news. */}
                  <span className="s">{f.ack ? <span className="hl-ack done"><Icon name="check" size={14} />Owner signed {fmtDate(f.ack.at, d.rules)}</span> : afterClosing ? null : <span className="hl-ack">Owner has not signed</span>}</span>
                  <span className="r">
                    {link && <a className="hl-link" href={link.url} target="_blank" rel="noreferrer" data-testid={`report-link-${f.unitId}`} title={link.title}>Handover record</a>}
                    {typeof rep === 'string' && rep.startsWith('error:') && <span className="hl-err-inline">{rep.slice(6)}</span>}
                    <button className="hl-link" disabled={rep === 'working'} onClick={() => makeReport(f.unitId)} data-testid={`make-report-${f.unitId}`} title="Handover record in Confluence">{link ? 'Regenerate' : 'Create record'}</button>
                    <button className="hl-btn subtle" onClick={() => onOpenFlat(f.unitId)} aria-label={`View ${f.unitId} in tower`} title="View in tower"><Icon name="pin" size={15} /></button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        </>)}
        </div>
      </div>
    </div>
  );
}

