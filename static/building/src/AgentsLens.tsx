// The Agents lens on the tower (design-research/agents-page/v2/SPEC.md 2): lit units keep their state color, each with a
// chain of agent marks that ends in the person it waits on. One read (getAgentsLens) on first open, then again every few
// seconds while the lens is on screen, so a video sent from a phone lights its unit. A chain opens the job card.
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { HopUnit } from '@app/core/hops';
import { call, useAfterWrite } from './api';
import { AGENTS, Glyph, Mark, said } from './agentMarks';
import { clockTime } from './clock';
import './styles/agents.css';

const AgentCard = lazy(() => import('./AgentCard'));
const HowItRuns = lazy(() => import('./HowItRuns'));

/** Seconds between reads while the lens is open; it stops after 3 minutes (long enough for a video sent from a phone). */
const POLL_MS = 5000;
const POLL_FOR_MS = 3 * 60_000;
/** shortcut: the 6 newest units get a chain beside the tower (all of them count in the sentence); more would not fit the stage. */
const CHAINS = 6;
/** A node's width in an opened chain at 1100 px and wider (agents.css .hl-achain.lit .n). */
const NODE_W = 104;
export const unitNo = (unitId: string) => unitId.split('-')[2] ?? unitId;
const narrowNow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 1099px)').matches;

/** The lens's data: the units agents touched, the error in the service's own words, and the unit that just arrived. */
export function useAgentsLens(on: boolean) {
  const [units, setUnits] = useState<HopUnit[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const newest = useRef<string | null>(null);
  const read = useCallback(async () => {
    const r = await call<{ units: HopUnit[] }>('getAgentsLens');
    if (!r.ok) return setErr(r.error.message);
    setErr(null);
    const top = r.data.units[0];
    // A hop newer than any seen on this screen: that unit lights and its chain draws.
    if (newest.current !== null && top && top.at > newest.current) {
      setArrived(top.issueKey);
      // Lit for a while, then the lens is at rest again.
      window.setTimeout(() => setArrived((k) => (k === top.issueKey ? null : k)), 20_000);
    }
    newest.current = top?.at ?? newest.current ?? '';
    setUnits(r.data.units);
  }, []);
  useEffect(() => {
    if (!on) return;
    void read();
    const t = window.setInterval(() => void (!document.hidden && read()), POLL_MS);
    const stop = window.setTimeout(() => clearInterval(t), POLL_FOR_MS);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, [on, read]);
  useAfterWrite(() => void (on && read()));
  return { units, err, arrived, retry: read };
}

/** "Unit 0701, HL-2: Carter, Jira trigger; Iris, photo check; then Paula Nash, site engineer". */
const chainWords = (u: HopUnit) => `Unit ${unitNo(u.unitId)}, ${u.issueKey}: ${u.chain.map(said).join('; ')}; then ${u.who.name}, ${u.who.role}`;
const Square = ({ state }: { state: string }) => <i className={`hl-asq ${state}`} aria-hidden="true" />;

type Pt = { x: number; y: number } | null;
/**
 * The chains beside the tower, each joined to its unit by a leader. place() runs on every drawn frame of the tower with
 * each unit's centre (or from the grid's keys when the tower is drawn flat) and writes positions straight to the DOM.
 */
export function AgentChains({ units, lit, arrived, onLit, onOpen, flat, setPlacer }: { units: HopUnit[]; lit: string | null; arrived: string | null; onLit: (k: string | null) => void; onOpen: (u: HopUnit) => void; flat: boolean; setPlacer: (f: (pts: Record<string, Pt>, canvas?: boolean) => void) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<Record<string, Pt>>({});
  const shown = units.slice(0, CHAINS);
  const place = useCallback((raw: Record<string, Pt>, canvas = true) => {
    last.current = raw;
    const el = box.current;
    if (!el) return;
    // The tower's canvas can sit moved inside the stage (the lens shifts it left): its pixels move with it.
    const cv = canvas ? el.parentElement?.querySelector('canvas')?.getBoundingClientRect() : undefined;
    const o = el.getBoundingClientRect();
    const dx = cv ? cv.left - o.left : 0;
    const dy = cv ? cv.top - o.top : 0;
    const pts = Object.fromEntries(Object.entries(raw).map(([k, p]) => [k, p ? { x: p.x + dx, y: p.y + dy } : null]));
    const W = el.clientWidth;
    const H = el.clientHeight;
    const narrow = narrowNow();
    const chains = [...el.querySelectorAll<HTMLElement>('[data-chain]')];
    // Top to bottom by where each unit stands, pushed apart so no two chains touch.
    const rows = chains.map((c) => ({ c, p: pts[c.dataset.chain!] ?? null })).sort((a, b) => (a.p?.y ?? 1e6) - (b.p?.y ?? 1e6));
    const right = Math.max(0, ...rows.map((r) => r.p?.x ?? 0));
    // One column for every chain, wide enough for the longest one opened, so a chain never moves sideways as it opens.
    const widest = narrow ? 220 : Math.max(0, ...rows.map((r) => Number(r.c.dataset.len ?? 0))) * NODE_W + 24;
    const x = Math.max(16, Math.min(W - widest - 16, narrow ? right + 28 : Math.max(right + 48, W * 0.5)));
    let y = narrow ? 44 : 56;
    const out = rows.map((r) => {
      // The head row sits level with its unit; a chain that opens grows downward, so it never moves under the pointer.
      // Laid out at the closed height: an opened chain lies over the ones under it, so nothing moves under the pointer.
      const top = Math.max(y, (r.p?.y ?? 0) - (narrow ? 16 : 22));
      y = top + (narrow ? 32 : 44) + (narrow ? 6 : 12);
      return { ...r, top };
    });
    // Over the bottom edge (the lens row): the whole column moves up.
    const over = y - (H - (narrow ? 56 : 84));
    for (const r of out) {
      const top = over > 0 ? Math.max(narrow ? 44 : 56, r.top - over) : r.top;
      r.c.style.transform = `translate(${Math.round(x)}px, ${Math.round(top)}px)`;
      r.c.style.visibility = 'visible';
      const line = el.querySelector<SVGPolylineElement>(`[data-lead="${r.c.dataset.chain}"]`);
      if (!line) continue;
      if (!r.p) {
        line.setAttribute('visibility', 'hidden');
        continue;
      }
      const mid = top + (narrow ? 16 : 22);
      const bend = x - (narrow ? 10 : 24);
      line.setAttribute('points', [[r.p.x, r.p.y], [bend, r.p.y], [bend, mid], [x - 4, mid]].map((q) => q.map((v) => Math.round(v) + 0.5).join(',')).join(' '));
      line.setAttribute('visibility', 'visible');
    }
  }, []);
  useEffect(() => setPlacer(place), [place, setPlacer]);
  // A chain that opens (lit) or closes changes its height: place again with the last positions.
  useLayoutEffect(() => place(last.current, !flat), [lit, units, place, flat]);
  // The tower drawn flat: each unit's key on the grid is where the leader starts.
  useLayoutEffect(() => {
    if (!flat) return;
    const at = () => {
      const el = box.current;
      if (!el) return;
      const o = el.getBoundingClientRect();
      place(Object.fromEntries(shown.map((u) => {
        const k = document.querySelector(`[data-key="${u.unitId}"]`)?.getBoundingClientRect();
        return [u.issueKey, k && k.width ? { x: k.left - o.left + k.width / 2, y: k.top - o.top + k.height / 2 } : null];
      })), false);
    };
    at();
    window.addEventListener('resize', at);
    return () => window.removeEventListener('resize', at);
  });
  return (
    <div ref={box} className="hl-achains" data-testid="agents-chains">
      <svg aria-hidden="true">{shown.map((u) => <polyline key={u.issueKey} data-lead={u.issueKey} className={lit === u.issueKey ? 'lit' : undefined} visibility="hidden" />)}</svg>
      {shown.map((u) => {
        const on = lit === u.issueKey;
        return (
          <button key={u.issueKey} type="button" data-chain={u.issueKey} data-len={u.chain.length + 1} className={`hl-achain${on ? ' lit' : ''}${lit && !on ? ' dim' : ''}`} data-lit={on || undefined} data-arrived={(on && arrived === u.issueKey) || undefined}
            data-testid={`agents-chain-${u.unitId}`} aria-label={chainWords(u)} style={{ visibility: 'hidden' }}
            onMouseEnter={() => onLit(u.issueKey)} onMouseLeave={() => onLit(null)} onFocus={() => onLit(u.issueKey)} onBlur={() => onLit(null)} onClick={() => onOpen(u)}>
            {on ? (
              <>
                <span className="head mono"><Square state={u.state} />{u.issueKey}, Unit {unitNo(u.unitId)}{u.sample ? ', a sample' : ''}</span>
                <span className="row">
                  {u.chain.map((a, i) => (
                    <span key={a} className="n" style={{ ['--i' as string]: i }}>
                      <i className="ln" /><Mark id={a} /><b>{AGENTS[a].name}</b><span className="tag">{AGENTS[a].tag}</span>
                      {u.times?.[i] && <span className="mono">{a === 'iris' && u.mark && <i className={`hl-asq out ${u.mark}`} />}{clockTime(u.times[i])}</span>}
                    </span>
                  ))}
                  <span className="n who" style={{ ['--i' as string]: u.chain.length }}><Glyph g="person" /><b>{u.who.name}</b><span className="tag">{u.who.role}</span></span>
                </span>
              </>
            ) : (
              <>
                <Square state={u.state} /><span className="mono">{unitNo(u.unitId)}</span>
                {u.chain.map((a) => <span key={a} className="n"><Mark id={a} /></span>)}
                <span className="n"><Glyph g="person" /></span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The title block's sentence for the lens: a count at rest, or the lit unit and who it waits on. */
export function lensSentence(units: HopUnit[], lit: HopUnit | undefined): string {
  if (lit) return `${lit.step ? `Step ${lit.step} in ` : ''}Unit ${unitNo(lit.unitId)} waits on ${lit.who.name}.`;
  if (!units.length) return 'No agent has worked on a unit today.';
  return `Agents handed ${units.length} ${units.length === 1 ? 'unit' : 'units'} to a person today.`;
}

/**
 * The job card or How it runs, over the whole sheet (stage and title block), with the tower paused under it so the
 * canvas is never remounted. Escape goes back one level.
 */
export function AgentsSheet({ view, units, onView, onOpenItem, foot, demo }: { view: { card: string } | { how: true }; units: HopUnit[]; onView: (v: { card: string } | { how: true } | null) => void; onOpenItem: (issueKey: string, unitId: string) => void; foot?: ReactNode; demo: boolean }) {
  useEffect(() => {
    // On a phone the sheet covers the app bar: its role menu leaves the tab order until the sheet closes.
    const bar = document.querySelector<HTMLElement>('.hl-personabar');
    if (!bar || !narrowNow()) return;
    bar.inert = true;
    return () => void (bar.inert = false);
  }, []);
  const card = 'card' in view;
  return (
    <div className={`hl-asheet${card ? ' card' : ' how'}`} data-testid={card ? 'agent-card' : 'agents-how-view'} role="region" aria-label={card ? `Job card ${view.card}` : 'How it runs'}>
      <Suspense fallback={<div className="hl-asheet-wait" role="status">Reading the job card.</div>}>
        {card ? <AgentCard key={view.card} issueKey={view.card} onBack={() => onView(null)} onOpenItem={onOpenItem} foot={foot} demo={demo} /> : <HowItRuns open={units[0]} onBack={() => onView(null)} onOpen={(k) => onView({ card: k })} foot={foot} />}
      </Suspense>
    </div>
  );
}
