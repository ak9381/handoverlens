// The item trail: the same read as the decision thread, drawn by item and money. One hand-drawn SVG on a fixed grid
// (no layout engine, no chart library): why each visit was opened, the item, what happened, and money and who pays.
// Under 480 px, and for screen readers, the same facts are a list.
import { useEffect, useRef, useState } from 'react';
import type { ThreadRow, Trail as TrailData, TrailItem } from '@app/core/vpTypes';
import type { SnagState } from '@app/core/types';
import { call } from './api';
import { dayDate } from './clock';
import { Icon, type IconName } from './icons';
import { Skeleton, statusShape, type StatusShape } from './ui';
import Thread, { OWNER_NOTICE, scrollThreadTo } from './Thread';
import { ReplayButton } from './Replay';
import { PAYER_WORDS, causeWord, money, trailLayout, type TrailNode } from './vpMath';

const OPENED: Record<TrailItem['opened']['kind'], string> = { qa: 'Site walk', owner: 'Owner report', field: 'Phone capture', comeback: 'Comeback' };
const TONE: Record<StatusShape, string> = { open: 'var(--hl-open)', fixing: 'var(--hl-fixing-edge)', ready: 'var(--hl-fixing-edge)', verified: 'var(--hl-verified)', none: 'var(--hl-subtle)' };
const WORD: Record<StatusShape, string> = { open: 'open', fixing: 'being fixed', ready: 'ready to sign', verified: 'proven', none: 'no defect' };
const unitWord = (unitId: string) => {
  const flat = unitId.split('-').pop() ?? unitId;
  return /^\d/.test(flat) ? `Unit ${flat}` : flat;
};
const short = (iso: string, tz?: string) => dayDate(iso, tz).replace(/, \d{4}$/, '');
// SVG text does not wrap: a line that would run past its box ends in an ellipsis, the whole line is in the list.
const fit = (s: string, w: number, px = 6.6) => {
  const n = Math.floor((w - 24) / px);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** Each column's lines for one item, the same words the list and the screen reader get. */
function facts(it: TrailItem, currency: string, tz?: string): string[][] {
  const opened = [...(it.opened.kind === 'comeback' ? ['Came back from', it.opened.of ?? 'an earlier item'] : [OPENED[it.opened.kind]]), short(it.opened.at, tz), ...(it.opened.by ? [it.opened.by] : [])];
  const proc = it.procedure ? [`${it.procedure.procedureId} v${it.procedure.version}`, `${it.procedure.proven} of ${it.procedure.total} proven`] : ['no fix plan yet'];
  const item = [`${unitWord(it.unitId)}, ${it.room}`, ...proc];
  if (it.missingOriginal) opened.splice(2, 0, 'first visit not found');
  const cause = it.cause.cause === 'not_recorded' ? 'cause: not recorded' : `cause: ${causeWord(it.cause.cause)}${it.cause.status ? `, ${it.cause.status}` : ''}`;
  const happened = [
    ...(it.failedStep ? [`failed: ${it.failedStep.procedureId} v${it.failedStep.version} step ${it.failedStep.stepNo}`] : []),
    cause,
    `${it.contractor || 'no contractor'}${it.woId ? `, ${it.woId}` : ''}`,
    ...(it.crew.length ? [`crew: ${it.crew.join(', ')}`] : []),
    ...(it.checkers.length ? [`checker: ${it.checkers.join(', ')}`] : []),
  ];
  const money_ = [
    ...it.lines.flatMap((l) => [`${l.label} line ${l.lineNo}`, `${money(l.hold, currency)} held${l.certified ? '' : ' (recommended)'}`]),
    ...(it.lines.length ? [] : ['no pay app line']),
    ...(it.payer ? [`who pays: ${it.payer.status}`, PAYER_WORDS[it.payer.kind] ?? it.payer.kind] : ['who pays: not drafted']),
  ];
  return [opened, item, happened, money_];
}

/** The status mark on an item node, the only state color in the drawing. */
function Glyph({ shape, x, y }: { shape: StatusShape; x: number; y: number }) {
  const c = TONE[shape];
  if (shape === 'verified') return <path d={`M${x - 6} ${y}l4 4 8 -9`} stroke={c} strokeWidth={2} fill="none" />;
  if (shape === 'none') return <path d={`M${x - 5} ${y}h10`} stroke={c} strokeWidth={2} />;
  return (
    <g>
      <circle cx={x} cy={y} r={6.5} stroke={c} strokeWidth={1.5} fill={shape === 'ready' ? c : 'none'} />
      {shape === 'fixing' && <path d={`M${x} ${y - 6.5}a6.5 6.5 0 0 0 0 13z`} fill={c} />}
    </g>
  );
}

/**
 * The graph. `picked` is highlighted; tapping an item node, or its key under the drawing, calls onPick. The keys under
 * the drawing are the keyboard's way in (the drawing itself is one image to a screen reader).
 */
export default function Trail({ data, picked, timeZone, onPick, onOpenSnag }: { data: TrailData; picked?: string; timeZone?: string; onPick: (issueKey: string) => void; onOpenSnag?: (issueKey: string) => void }) {
  const { w, h, nodes, edges } = trailLayout(data.items);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lines = new Map(data.items.map((it) => [it.issueKey, facts(it, data.currency, timeZone)]));
  const item = new Map(data.items.map((it) => [it.issueKey, it]));
  const label = `Trail of ${data.focus}: ${data.items.map((it) => `${it.issueKey} ${WORD[statusShape(it.state as SnagState)]}`).join(', then came back as ')}. Total held ${data.held.text}.`;
  const node = (n: TrailNode) => {
    const it = item.get(n.key)!;
    const text = lines.get(n.key)![n.col];
    const head = n.col === 1;
    return (
      <g key={n.id} className={`node c${n.col}${head && picked === n.key ? ' picked' : ''}`} data-testid={head ? `trail-node-${n.key}` : undefined} onClick={head ? () => onPick(n.key) : undefined}>
        <rect x={n.x} y={n.y} width={n.w} height={n.h} />
        {head && (
          <>
            <text x={n.x + 12} y={n.y + 22} className="key">{n.key}</text>
            <Glyph shape={statusShape(it.state as SnagState)} x={n.x + n.w - 18} y={n.y + 17} />
          </>
        )}
        {text.slice(0, head ? 3 : 5).map((t, i) => (
          <text key={i} x={n.x + 12} y={n.y + (head ? 42 : 20) + i * 16} className={i === 0 && !head ? 'lead' : undefined}>{fit(t, n.w)}</text>
        ))}
      </g>
    );
  };
  const edge = (e: (typeof edges)[number], i: number) => {
    const a = byId.get(e.from)!;
    const b = byId.get(e.to)!;
    if (!e.dashed) return <path key={i} className="edge" d={`M${a.x + a.w} ${a.y + a.h / 2}H${b.x}`} />;
    const cx = a.x + a.w / 2;
    // Next row: straight down. A later row: out to the gap right of the item column, down, and back in.
    const d = b.y - (a.y + a.h) < a.h ? `M${cx} ${a.y + a.h}V${b.y}` : `M${cx} ${a.y + a.h}v12H${a.x + a.w + 20}V${b.y - 12}H${cx}V${b.y}`;
    return (
      <g key={i} className="comeback">
        <path className="edge dashed" d={d} />
        <g transform={`translate(${cx + 8} ${a.y + a.h + 6})`}><Icon name="repeat" size={14} /></g>
        <text x={cx + 26} y={a.y + a.h + 18}>came back</text>
      </g>
    );
  };
  return (
    <figure className="hl-trail" data-testid="trail">
      <div className="hl-trail-cols" aria-hidden="true"><span>Why opened</span><span>Item</span><span>What happened</span><span>Money and who pays</span></div>
      <svg className="hl-trail-svg" viewBox={`0 0 ${w} ${h}`} width={w} role="img" aria-label={label} data-testid="trail-graph">
        {edges.map(edge)}
        {nodes.map(node)}
      </svg>
      <ol className="hl-trail-list" data-testid="trail-list">
        {data.items.map((it) => {
          const [opened, , happened, m] = lines.get(it.issueKey)!;
          return (
            <li key={it.issueKey} className={picked === it.issueKey ? 'picked' : undefined}>
              <span className="head"><b>{it.issueKey}</b> {WORD[statusShape(it.state as SnagState)]}</span>
              <span className="st">{lines.get(it.issueKey)![1].join(', ')}</span>
              <span>{opened.join(', ').replace('Came back from, ', 'Came back from ')}</span>
              <span>{happened.join(', ')}</span>
              <span>{m.join(', ')}</span>
            </li>
          );
        })}
      </ol>
      <figcaption className="hl-trail-foot">
        <span className="keys">
          {data.items.map((it) => (
            <button key={it.issueKey} type="button" className="hl-btn" aria-pressed={picked === it.issueKey} onClick={() => onPick(it.issueKey)} data-testid={`trail-key-${it.issueKey}`}>
              {it.issueKey}<span className="hl-sr" data-sr>: show its rows in the thread</span>
            </button>
          ))}
          {onOpenSnag && <button type="button" className="hl-link" onClick={() => onOpenSnag(data.focus)}>Open {data.focus}</button>}
        </span>
        <span className="total" data-testid="trail-total">Total held on this item: <b>{data.held.text}</b></span>
      </figcaption>
    </figure>
  );
}

// The VP view asks for an item's drawer to open on its thread: a one-shot request the panel takes when it mounts.
const wantThread = new Set<string>();
export const requestThread = (issueKey: string) => void wantThread.add(issueKey);
export const takeThreadRequest = (issueKey: string) => wantThread.delete(issueKey);
/** Whether the request is there, without taking it: a render the panel's lazy code throws away must not use it up. */
export const hasThreadRequest = (issueKey: string) => wantThread.has(issueKey);

type View = 'graph' | 'thread';

/**
 * The "Trail" block in the panel's More: Graph and Thread, two views of one read (getItemTrail). Tapping a node shows
 * the thread at that item's rows; tapping a key in the thread shows the graph with that node picked.
 */
/** `refreshKey`: changes when the item gains an audit row (a decision in the panel), so the thread reads it again. */
export function TrailBlock({ issueKey, timeZone, start = 'graph', refreshKey }: { issueKey: string; timeZone?: string; start?: View; refreshKey?: unknown }) {
  const [d, setD] = useState<{ trail: TrailData; thread: ThreadRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>(start);
  const [picked, setPicked] = useState<string | undefined>();
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    let live = true;
    call<{ trail: TrailData; thread: ThreadRow[] }>('getItemTrail', { issueKey }).then((r) => {
      if (!live) return;
      if (r.ok) setD(r.data);
      else setErr(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [issueKey, refreshKey]);
  // Opened on its thread from the VP view: bring the thread into view once it is there.
  useEffect(() => {
    if (d && start === 'thread' && !shown.current) {
      shown.current = true;
      root.current?.scrollIntoView({ block: 'start' });
    }
  }, [d, start]);
  const pick = (k: string) => {
    setPicked(k);
    setView('thread');
    requestAnimationFrame(() => scrollThreadTo(root.current, k));
  };
  if (err) return <p className="hl-err-inline" role="alert"><Icon name="warning" size={14} />{err}</p>;
  if (!d) return <div className="hl-trail-wait" aria-busy="true"><Skeleton height={20} width={180} /><Skeleton height={140} /></div>;
  return (
    <div className="hl-trail-block" ref={root} data-testid="trail-block" data-view={view}>
      <div className="hl-modes" role="group" aria-label="Trail view">
        <button type="button" aria-pressed={view === 'graph'} onClick={() => setView('graph')} data-testid="trail-view-graph">Graph</button>
        <button type="button" aria-pressed={view === 'thread'} onClick={() => setView('thread')} data-testid="trail-view-thread">Thread</button>
      </div>
      <Bells rows={d.thread} timeZone={timeZone} />
      <FixerMarks rows={d.thread} timeZone={timeZone} />
      {view === 'graph' ? <Trail data={d.trail} picked={picked} timeZone={timeZone} onPick={pick} /> : <Thread rows={d.thread} picked={picked} timeZone={timeZone} onPick={(k) => { setPicked(k); setView('graph'); }} />}
      <ReplayButton key={issueKey} issueKey={issueKey} />
    </div>
  );
}

// The outside fixer's job on the item's trail (round 3, K4): ask, each price as quoted, the pick, Done and QA's look.
const FIXER_MARK: Record<string, IconName> = { fixer_asked: 'wrench', fixer_priced: 'tag', fixer_picked: 'check', fixer_done: 'camera', fixer_checked: 'check' };

/** One mark per step of the fixer job, in time order, a price as its own number; each says what and when. */
function FixerMarks({ rows, timeZone }: { rows: ThreadRow[]; timeZone?: string }) {
  const marks = rows.filter((r) => FIXER_MARK[r.action]);
  if (!marks.length) return null;
  return (
    <ol className="hl-bells hl-fixmarks" data-testid="trail-fixer" aria-label={`The fixer job: ${marks.length} ${marks.length === 1 ? 'step' : 'steps'}`}>
      {marks.map((r) => {
        const words = `${r.words}, ${dayDate(r.at, timeZone)}`;
        const not = r.action === 'fixer_checked' && /not done/.test(r.words);
        const price = r.action === 'fixer_priced' || r.action === 'fixer_picked' ? /\$(\d[\d,.]*)/.exec(r.words)?.[0] : undefined;
        return <li key={r.key} className={`${r.action}${not ? ' not' : ''}${price ? ' priced' : ''}`} data-testid={`trail-fixer-${r.action}`} title={words} aria-label={words}><Icon name={not ? 'x' : FIXER_MARK[r.action]} size={14} />{price && <b aria-hidden="true">{price}</b>}</li>;
      })}
    </ol>
  );
}

/** One bell per notice sent to the owner, in time order; each says what and when on hover and to a screen reader. */
function Bells({ rows, timeZone }: { rows: ThreadRow[]; timeZone?: string }) {
  const bells = rows.filter((r) => OWNER_NOTICE.has(r.action));
  if (!bells.length) return null;
  return (
    <ol className="hl-bells" data-testid="trail-bells" aria-label={`${bells.length} ${bells.length === 1 ? 'notice' : 'notices'} sent to the owner`}>
      {bells.map((r) => {
        const words = `${r.words}, ${dayDate(r.at, timeZone)}`;
        return <li key={r.key} className={r.action === 'owner_nudged' ? 'late' : undefined} title={words} aria-label={words}><Icon name="bell" size={14} /></li>;
      })}
    </ol>
  );
}
