// The Rework lens: one project at a time, one sentence (how much came back and what it cost) and the tower with the
// rework dollars on it. Behind List: its numbers in one ruled strip, what the rules found out of line with the punch
// items behind it and a question ready for Rovo, then each contractor's row opening its roll-up. Every number is
// counted by the service (getVpSummary); nothing here counts.
import { Fragment, Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Cited, Discrepancy, ProjectOption, Rollup as RollupData, VpSummary } from '@app/core/vpTypes';
import type { VpRetainage } from '@app/service/vp';
import type { Role } from '@app/core/types';
import type { PlanUnit } from '@app/service/service';
import { askAgent, call, openTowerAt } from './api';
import { Mark } from './agentMarks';
import { dayDate } from './clock';
import { Icon } from './icons';
import { Skeleton } from './ui';
import { StackBar } from './viz';
import Rollup from './Rollup';
import { requestThread } from './Trail';
import { causeOf, citedLabel, gateLine, isIssueKey, projectsLine } from './vpMath';

// The rework tower brings the 3D code with it: loaded only where it is drawn, so the VP gadget stays light.
const ReworkTower = lazy(() => import('./ReworkTower'));

export type Summary = VpSummary & { projectName: string; projects: ProjectOption[]; retainage?: VpRetainage; review?: string[] };
export const REFUSED = 'The VP view is for the site team. Ask a Jira admin to add you in SmartSnagFix setup.';
export const EMPTY = 'No punch items yet. Numbers appear when QA raises the first one.';

/** The summary for one project; `refused` when the reader is not site staff (owners, contractors, witnesses). */
/** initial: an answer the page already holds (the sheet keeps the Rework lens's one read): no read until the page asks again. */
export function useVpSummary(project: string | undefined, refreshKey?: unknown, initial?: Summary | null) {
  const [s, setS] = useState<Summary | null>(initial ?? null);
  const held = useRef(!!initial);
  const [err, setErr] = useState<{ code: string; message: string } | null>(null);
  const load = useCallback(async () => {
    const r = await call<Summary>('getVpSummary', project ? { project } : {});
    if (r.ok) {
      setS(r.data);
      setErr(null);
    } else setErr(r.error);
  }, [project]);
  useEffect(() => {
    if (held.current) {
      held.current = false;
      return;
    }
    load();
  }, [load, refreshKey]);
  return { s, err, load };
}

/** Punch item keys as buttons that open the item; pay app sources stay words. */
export function Keys({ keys, onKey }: { keys: string[]; onKey: (k: string) => void }) {
  return (
    <span className="hl-vp-keylist">
      {keys.map((k) =>
        isIssueKey(k) ? (
          <button key={k} type="button" className="hl-link key" onClick={() => onKey(k)} data-testid={`vp-key-${k}`}>{k}</button>
        ) : (
          <span key={k} className="src">{k}</span>
        ),
      )}
    </span>
  );
}

type NumKey = 'open' | 'overdue' | 'provenFirstTime' | 'comebacks' | 'held';
const NUMS: { key: NumKey; label: string }[] = [
  { key: 'open', label: 'open' },
  { key: 'overdue', label: 'overdue' },
  { key: 'provenFirstTime', label: 'proven first time' },
  { key: 'comebacks', label: 'comebacks' },
  { key: 'held', label: 'held on pay apps' },
];

/** The one ruled strip. A cell with items behind it opens them under the strip. Overdue is red only when not zero. */
export function VpStrip({ s, onKey }: { s: Summary; onKey: (k: string) => void }) {
  const [open, setOpen] = useState<NumKey | 'retainage' | null>(null);
  const id = useId();
  const shown = open && open !== 'retainage' ? NUMS.find((n) => n.key === open)! : null;
  return (
    <>
      <div className="hl-kpis strip hl-vp-strip" data-testid="vp-strip">
        {NUMS.map(({ key, label }) => {
          const c: Cited = s.numbers[key];
          const sub = key === 'held' && s.numbers.held.recommended ? `${label} (recommended)` : label;
          const tone = key === 'overdue' && c.n > 0 ? 'late' : '';
          const body = (
            <>
              <b className={key === 'held' ? 'mono' : undefined}>{c.text}</b>
              <span>{sub}</span>
            </>
          );
          return c.sources.length ? (
            <button key={key} type="button" className={`hl-kpi ${tone}`} aria-expanded={open === key} aria-controls={id} onClick={() => setOpen(open === key ? null : key)} data-testid={`vp-num-${key}`}>
              {body}
            </button>
          ) : (
            <div key={key} className={`hl-kpi ${tone}`} data-testid={`vp-num-${key}`}>{body}</div>
          );
        })}
        {/* Retainage from certified pay apps, read only: the billing engineer releases it on the Money lens. */}
        {s.retainage && (
          <button type="button" className="hl-kpi" aria-expanded={open === 'retainage'} aria-controls={id} onClick={() => setOpen(open === 'retainage' ? null : 'retainage')} data-testid="vp-num-retainage" title={s.retainage.lines.join(' ')}>
            <b className="mono">{s.retainage.text}</b>
            <span>retainage, {s.retainage.releasableText} can be released</span>
          </button>
        )}
      </div>
      {open === 'retainage' && s.retainage && (
        <p id={id} className="hl-vp-open" data-testid="vp-retainage">
          {s.retainage.lines.join(' ')} {s.retainage.sources.length > 0 && <Keys keys={s.retainage.sources} onKey={onKey} />}
        </p>
      )}
      <p id={open === 'retainage' ? undefined : id} className="hl-vp-open" hidden={!shown} data-testid="vp-num-items">
        {shown && (
          <>
            <span>{citedLabel({ ...s.numbers[shown.key], sources: [] }, shown.label)}:</span> <Keys keys={s.numbers[shown.key].sources} onKey={onKey} />
          </>
        )}
      </p>
    </>
  );
}

/**
 * The VP's top line: how much of the closed work came back, and what the rework cost per trade. One sentence, the two
 * numbers large. Where the dollars come from is said under "How this is counted".
 */
export function VpHeadline({ s }: { s: Summary }) {
  const r = s.rework;
  // Did the gate check every step when these closed? Read from each item's history, so a comeback never reads as the gate failing unseen.
  const split = r.reopened.n ? gateLine(r.gate, (iso) => dayDate(iso, s.timeZone)) : null;
  // One sentence at display size; the gate split and rework cost sit below at body size.
  return (
    <div data-testid="vp-headline">
      <p className="hl-vp-headline">
        <b data-testid="vp-reopen">{r.rate}</b> {r.closed ? <>{/%$/.test(r.rate) ? <>of closed items came back ({r.reopened.text}).</> : <>closed items came back so far.</>}</> : <>so no reopen rate yet.</>}
      </p>
      {(split || r.byTrade.length > 0) && ' '}
      {(split || r.byTrade.length > 0) && (
        <p className="hl-vp-sub">
          {split && <span data-testid="vp-gate-split">{split}</span>}
          {r.byTrade.length > 0 && <>{split && ' '}Rework cost {r.byTrade.map((t, i) => <Fragment key={t.trade}>{i > 0 && (i === r.byTrade.length - 1 ? ' and ' : ', ')}<b data-testid={`vp-rework-${t.trade}`}>{t.text}</b> in {t.trade}</Fragment>)}.</>}
        </p>
      )}
    </div>
  );
}

/** The cause line and its one action: Ask Rovo now (in Jira it opens Rovo chat and sends the question; here it shows it to copy). */
function VpCause({ s }: { s: Summary }) {
  const c = causeOf(s);
  const [shown, setShown] = useState<'mock' | 'unavailable' | null>(null);
  const [copied, setCopied] = useState(false);
  if (!c) return null;
  const ask = async () => {
    const r = await askAgent(c.ask, 'vera');
    setShown(r === 'opened' ? null : r);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(c.ask);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="hl-vp-cause" data-testid="vp-cause">
      <p>{c.text}{c.proof && <> <span data-testid="vp-cause-proof">{c.proof}</span></>} <button type="button" className="hl-link" onClick={ask} data-testid="vp-cause-ask">{c.button}</button></p>
      {shown && (
        <div className="hl-agent rules hl-vp-reply" role="status" data-testid="vp-cause-reply">
          <p>{shown === 'mock' ? 'In Jira this opens Rovo chat and asks this question at once. Copy it:' : 'Rovo is not on for this site. Ask the SmartSnagFix agent:'}</p>
          <q data-testid="vp-cause-prompt">{c.ask}</q>
          <button type="button" className="hl-btn subtle" onClick={copy} data-testid="vp-cause-copy">{copied ? 'Copied' : 'Copy the question'}</button>
        </div>
      )}
    </div>
  );
}

const RULE: Record<Discrepancy['rule'], string> = {
  comebacks_at_step: 'Comebacks at one step',
  held_grew: 'Held money grew',
  first_time_dropped: 'Proven first time dropped',
  crew_above_headcount: 'Crew above headcount',
  waiting_review: 'Waiting on a reviewer',
};

type Reply = { kind: 'mock' | 'unavailable'; ask: string };
/** More than two sources that are not punch items: a list long enough to fold. */
const longSrc = (sources: string[]) => sources.filter((k) => !isIssueKey(k)).length > 2;

/** What the rules found, in rule order. "Ask the agent" opens Rovo with the question written; the preview says so. */
export function Discrepancies({ list, onKey, onNoRovo }: { list: Discrepancy[]; onKey: (k: string) => void; onNoRovo?: () => void }) {
  const [reply, setReply] = useState<Partial<Record<Discrepancy['rule'], Reply>>>({});
  const ask = async (d: Discrepancy) => {
    const r = await askAgent(d.ask, d.rule === 'comebacks_at_step' ? 'vera' : 'penn');
    if (r === 'unavailable' && onNoRovo) return onNoRovo();
    setReply((m) => ({ ...m, [d.rule]: r === 'opened' ? undefined : { kind: r, ask: d.ask } }));
  };
  return (
    <section className="hl-vp-disc" aria-labelledby="vp-disc-h" data-testid="vp-discrepancies">
      <h3 id="vp-disc-h">Out of line, found by rules <span className="n">{list.length}</span></h3>
      {!list.length && <p className="hl-empty">Nothing out of line by the rules this week.</p>}
      <ul>
        {list.map((d) => {
          const r = reply[d.rule];
          return (
            <li key={d.rule} data-testid={`vp-disc-${d.rule}`}>
              <Icon name="warning" size={16} className="warn" />
              <b className="rule">{RULE[d.rule]}</b>
              <span className="text">{d.text}</span>
              <span className="hl-vp-src">
                {/* Punch items stay one tap away; a long list of pay app lines folds behind its count. */}
                <Keys keys={d.sources.filter((k) => isIssueKey(k) || !longSrc(d.sources))} onKey={onKey} />
                {longSrc(d.sources) && (
                  <details className="hl-vp-srcfold" data-testid={`vp-src-${d.rule}`}>
                    <summary>{d.sources.filter((k) => !isIssueKey(k)).length} sources</summary>
                    <Keys keys={d.sources.filter((k) => !isIssueKey(k))} onKey={onKey} />
                  </details>
                )}
              </span>
              <button type="button" className="hl-link ask" onClick={() => ask(d)} data-testid={`vp-ask-${d.rule}`}>Ask the agent about this</button>
              {r && (
                <div className="hl-agent rules hl-vp-reply" role="status" data-testid="vp-agent-reply">
                  <div className="who"><span className="hl-agent-label">{r.kind === 'mock' ? 'Rovo in Jira' : 'Rovo is not on'}</span></div>
                  <p>{r.kind === 'mock' ? 'In Jira this opens the SmartSnagFix agent in Rovo with the question written:' : 'Rovo is not on for this site. Ask the SmartSnagFix agent:'}</p>
                  <q>{r.ask}</q>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "4, step 8 x3": the count, and the one step most of them came back at when more than one did. */
const comebackWords = (r: RollupData) => (r.byStep[0] && r.byStep[0].keys.length > 1 ? `${r.comebacks.text}, step ${r.byStep[0].stepNo} x${r.byStep[0].keys.length}` : r.comebacks.text);

/** One row per contractor and trade, in work order order. With onKey and `rollups`, a row opens its roll-up; with onRow, a row is a link (the gadget: to the tower). */
export function ContractorRows({ list, onKey, rollups, onRow }: { list: RollupData[]; onKey: (k: string) => void; rollups?: boolean; onRow?: (r: RollupData) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <section className="hl-vp-by" aria-labelledby="vp-by-h">
      <h3 id="vp-by-h">By contractor</h3>
      <div className="hl-vp-rows" role="list">
        <div className="hl-vp-row head" aria-hidden="true"><span className="who">Contractor</span><span>items</span><span>proven first</span><span>comebacks</span><span>held</span><span /></div>
        {list.map((r) => {
          const wo = r.woIds[0];
          const isOpen = open === wo;
          const cells = (
            <>
              <span className="who">
                {r.contractor}, {r.trade}
                {/* The items as one bar: proven the first time, came back, still open. The service counts them. */}
                <StackBar label={`${r.items.text} items: ${r.provenFirstTime.n} proven the first time, ${r.comebacks.n} came back, ${Math.max(0, r.items.n - r.closed.n)} open`} total={r.items.n}
                  segs={[{ value: r.provenFirstTime.n, tone: 'ok', label: 'proven the first time' }, { value: r.comebacks.n, tone: 'hold', label: 'came back' }, { value: r.items.n - r.closed.n, tone: 'wait', label: 'open' }]} />
              </span>
              <span className="n"><span className="hl-sr" data-sr>items </span>{r.items.text}</span>
              <span className="n"><span className="hl-sr" data-sr>proven first time </span>{r.provenFirstTime.text}</span>
              <span className="n"><span className="hl-sr" data-sr>comebacks </span>{comebackWords(r)}</span>
              <span className="n"><span className="hl-sr" data-sr>held </span>{r.held.n || r.held.sources.length ? r.held.text : 'no pay app'}</span>
            </>
          );
          return (
            <div role="listitem" key={wo}>
              {rollups ? (
                <button type="button" className="hl-vp-row" aria-expanded={isOpen} aria-controls={isOpen ? `rollup-${wo}` : undefined} onClick={() => setOpen(isOpen ? null : wo)} data-testid={`vp-row-${wo}`}>
                  {cells}
                  <span className="go"><Icon name="chevron" size={14} className="chev" /><span className="hl-sr" data-sr>{isOpen ? 'Hide' : 'Show'} the roll-up</span></span>
                </button>
              ) : onRow ? (
                <button type="button" className="hl-vp-row" data-testid={`vp-row-${wo}`} onClick={() => onRow(r)}>{cells}<span className="go"><Icon name="chevron" size={14} /><span className="hl-sr" data-sr>Show on the tower</span></span></button>
              ) : (
                <div className="hl-vp-row" data-testid={`vp-row-${wo}`}>{cells}<span /></div>
              )}
              {rollups && isOpen && <Rollup r={r} id={`rollup-${wo}`} onKey={onKey} />}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Loading() {
  return (
    <div className="hl-vp" aria-busy="true" role="status" aria-label="Loading">
      <Skeleton height={32} width={320} />
      <Skeleton height={76} />
      <Skeleton height={20} lines={4} />
    </div>
  );
}

export default function VpView({ refreshKey, role, units = [], can3d = false, onOpenSnag, rules, onSummary, initial }: { refreshKey: number; role?: Role | null; /** The building's units, for the rework tower. */ units?: PlanUnit[]; can3d?: boolean; onOpenSnag: (issueKey: string, unitId: string) => void; /** The Rules lens sentence, read only (the lens beside Rework has the cards). */ rules?: string; /** The sheet draws the rework on its own tower: the one read is handed up. */ onSummary?: (s: Summary) => void; initial?: Summary | null }) {
  const [project, setProject] = useState<string | undefined>();
  const { s, err, load } = useVpSummary(project, refreshKey, project ? null : initial);
  // Before paint: the sheet draws See the lists above the project menu once it has the summary, so a later frame moved the menu.
  useLayoutEffect(() => void (s && s !== initial && onSummary?.(s)), [s]);
  const [report, setReport] = useState<{ url: string; title: string } | string | null>(null);
  const selectId = useId();
  const listId = useId();
  const [list, setListOpen] = useState(() => new URLSearchParams(location.search).has('list'));
  // Kept in the address (?list), like the tab: closing a punch item or a reload comes back to the list as it was.
  const setList = (open: boolean) => {
    const q = new URLSearchParams(location.search);
    if (open) q.set('list', '1');
    else q.delete('list');
    history.replaceState(history.state, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`.replace(/=(&|$)/g, '$1'));
    setListOpen(open);
  };
  // A key opens its drawer on the item's decision thread.
  const onKey = (k: string) => {
    requestThread(k);
    onOpenSnag(k, '');
  };
  if (err && !s) {
    return (
      <div className="hl-vp" data-testid="vp-view">
        {err.code === 'FORBIDDEN_ROLE' ? <p className="hl-empty">{REFUSED}</p> : (
          <p className="hl-dash-error" role="alert">
            <span className="hl-err-inline"><Icon name="warning" size={14} /> {err.message}</span>
            <button type="button" className="hl-btn" onClick={load}>Try again</button>
          </p>
        )}
      </div>
    );
  }
  if (!s) return <Loading />;
  const write = async () => {
    setReport('working');
    const r = await call<{ url: string; title: string }>('writeVpReport', {});
    setReport(r.ok ? r.data : `error:${r.error.message}`);
  };
  const empty = s.numbers.open.n === 0 && !s.contractors.some((c) => c.items.n > 0);
  const canWrite = role === 'qa' || role === 'approver';
  return (
    <div className="hl-vp" data-testid="vp-view" data-list={list || undefined}>
      <div className="hl-vp-head">
        <label htmlFor={selectId}>Project</label>
        <select id={selectId} className="hl-select" value={project ?? s.projects[0]?.key ?? ''} onChange={(e) => setProject(e.target.value)} data-testid="vp-project">
          {s.projects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}
        </select>
        <span className="sub asof">as of {dayDate(s.asOf, s.timeZone)}</span>
      </div>
      {empty ? (
        <p className="hl-empty" data-testid="vp-empty">{EMPTY}</p>
      ) : (
        <>
          <VpHeadline s={s} />
          <VpCause s={s} />
          {/* Vera's verdict, the same mark as on the waiting tiles: a tap opens the procedure changes it waits on. */}
          {s.review?.map((id) => (
            <button key={id} type="button" className="hl-vera-review" data-testid={`vp-review-${id}`} onClick={() => void openTowerAt(`tab=site&change=${encodeURIComponent(id)}`)}>
              <Mark id="vera" size={18} /><span><b>{id}</b> needs review, Vera says</span>
            </button>
          ))}
          {s.rework.units.length > 0 && units.length > 0 && (
            // The board's own frame holds its place while the code arrives, so nothing under it moves.
            <Suspense fallback={<div className="hl-money-board hl-vp-tower" aria-busy="true" />}>
              <ReworkTower s={s} units={units} can3d={can3d} onKey={onKey} />
            </Suspense>
          )}
        </>
      )}
      {/* The lens is the sentence and the tower. The numbers, what the rules found, each contractor's row, the weekly
          report and how it is counted are one tap away (?list links to them). */}
      <div className="hl-vp-more">
        <button type="button" className="hl-viewtoggle" aria-pressed={list} aria-controls={listId} data-testid="vp-list" onClick={() => setList(!list)}><Icon name="list" size={14} />Rework list</button>
      </div>
      <div id={listId} className="hl-vp-list" hidden={!list} data-testid="vp-list-body">
        {list && (
          <>
            {!empty && (
              <>
                {rules && <p className="hl-legal-sentence" data-testid="vp-rules"><Icon name="scale" size={16} /><span>{rules}</span></p>}
                <VpStrip s={s} onKey={onKey} />
                <Discrepancies list={s.discrepancies} onKey={onKey} />
                <ContractorRows list={s.contractors} onKey={onKey} rollups />
              </>
            )}
            <div className="hl-vp-report">
              {canWrite && (
                <button type="button" className="hl-btn" disabled={report === 'working'} onClick={write} data-testid="vp-write-report">
                  <Icon name="doc" size={14} />Write this week's report
                </button>
              )}
              {report && typeof report === 'object' && <a className="hl-link" href={report.url} target="_blank" rel="noreferrer" data-testid="vp-report-link">{report.title}</a>}
              {typeof report === 'string' && report.startsWith('error:') && <span className="hl-err-inline" role="alert">{report.slice(6)}</span>}
            </div>
            <details className="hl-score-how hl-vp-how">
              <summary>How this is counted</summary>
              <p className="hl-score-note">{projectsLine(s.projects.length)}. {s.note} {s.rework.basis}</p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
