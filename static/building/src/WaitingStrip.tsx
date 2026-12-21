// "See all waiting on you" as photo tiles docked under the tower (review 6, D3): one tile per item with its photo, the
// unit number on it, the step rail and age as day ticks, grouped by the decision owed. Hover or focus lights the unit on
// the tower; a tap opens the unit at that item. The words show under the focused tile only. The list is "Open as a list" in the title block.
// Lazy: const WaitingStrip = lazy(() => import('./WaitingStrip')).
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import RowThumb, { type RowPhoto } from './Rows';
import { MiniRail, type RailKind } from './viz';
import { Icon, type IconName } from './icons';
import { StatusGlyph } from './ui';
import { dayTicks, waitGroups, type Decision } from './waitingMath';
import { unitNo } from './words';
import { Mark } from './agentMarks';
import './styles/waiting.css';
// The Check tile's look at an outside fixer's photo: its own chunk, with the slider.
const FixerCheck = lazy(() => import('./FixerCheck'));

/** desk: a decision that is not one item's (crew evidence, a pay app, fixers who asked to join): its picture is its icon, a tap goes to its lens. done: an outside fixer's done photo, so the tile is a Check tile with the report and done photos side by side. */
type Item = { issueKey: string; unitId: string; what: string; since: string; proven?: boolean; rail?: RailKind[]; photo?: RowPhoto; phone?: boolean; review?: boolean; desk?: { go: 'review' | 'money' | 'fixers'; icon: IconName; n: number }; done?: RowPhoto };
const ICON: Record<Decision, IconName> = { Review: 'search', 'Hand-back': 'repeat', 'Video check': 'play', Check: 'check', 'Crew evidence': 'crew', Materials: 'list', Sign: 'pen', 'Approve plan': 'doc', Dispute: 'scale', 'Who pays': 'tag', Certify: 'tag', Fixers: 'wrench', 'Fix plan': 'wrench' };

let openCheck: string | null = null;

export default function WaitingStrip({ items: all, onHover, onOpen, onClose }: { items: Item[]; onHover: (unitId: string | null) => void; onOpen: (a: Item) => void; onClose: () => void }) {
  const [focus, setFocus] = useState<string | null>(null);
  // The open Check, by item: kept across a reload of the waiting rows (the strip can remount while they load).
  // A Check answered here leaves at once; the next read of the rows agrees (api.ts ANSWERS).
  const [looked, setLooked] = useState<string[]>([]);
  const items = all.filter((a) => !(a.done && looked.includes(a.issueKey)));
  const [checkKey, setCheckKey] = useState<string | null>(() => openCheck);
  const setCheck = (a: Item | null) => setCheckKey((openCheck = a?.issueKey ?? null));
  const check = items.find((x) => x.issueKey === checkKey && x.done) ?? null;
  const box = useRef<HTMLElement>(null);
  // On a phone the button that opens it sits below the stage: bring the tiles into view.
  useEffect(() => void box.current?.scrollIntoView?.({ block: 'nearest' }), []);
  const now = Date.now();
  const lit = (a: Item | null) => {
    setFocus(a ? a.issueKey + a.what : null);
    onHover(a?.unitId || check?.unitId || null);
  };
  const tile = (a: Item, n?: number) => {
    const age = dayTicks(a.since, now);
    const id = a.issueKey + a.what;
    if (a.desk) return (
      <li key={id}>
        <button type="button" className="hl-wtile desk" data-testid={`wait-desk-${a.desk.go}${a.issueKey}`} aria-describedby={focus === id ? 'hl-wtile-what' : undefined}
          aria-label={`${a.what}, ${a.desk.n} waiting. Waiting ${age.days} ${age.days === 1 ? 'day' : 'days'}.`}
          onMouseEnter={() => lit(a)} onMouseLeave={() => lit(null)} onFocus={() => lit(a)} onBlur={() => lit(null)} onClick={() => onOpen(a)}>
          <span className="ph"><span className="hl-wdesk" aria-hidden="true"><Icon name={a.desk.icon} size={28} /></span>{a.desk.n > 1 && <b className="n" aria-hidden="true">{a.desk.n}</b>}</span>
          <span className="ticks" aria-hidden="true" title={`${age.days} ${age.days === 1 ? 'day' : 'days'}`}>
            <i className="age" style={{ width: `${Math.min(100, (age.days / 14) * 100)}%` }} /><span>{age.days}d</span>
          </span>
        </button>
        <span id={focus === id ? 'hl-wtile-what' : undefined} className="what" aria-hidden={focus !== id} data-on={focus === id ? '' : undefined}>{a.what}</span>
      </li>
    );
    return (
      <li key={id} className={n ? 'stack' : undefined}>
        <button type="button" className="hl-wtile" data-testid={`wait-tile-${a.issueKey}`} aria-describedby={focus === id ? 'hl-wtile-what' : undefined}
          aria-label={`${n ? `${n} items, first ` : ''}Unit ${unitNo(a.unitId)}, ${a.issueKey}: ${a.what}.${a.phone ? ' Sent from the phone.' : ''}${a.review ? ' Its procedure needs review, Vera says.' : ''} Waiting ${age.days} ${age.days === 1 ? 'day' : 'days'}.`}
          onMouseEnter={() => lit(a)} onMouseLeave={() => lit(null)} onFocus={() => lit(a)} onBlur={() => lit(null)} onClick={() => (a.done ? (setCheck(checkKey === a.issueKey ? null : a), onHover(a.unitId)) : onOpen(a))}>
          <span className="ph">
            <RowThumb photo={a.photo} size={64} />
            <b className="unit" aria-hidden="true">{unitNo(a.unitId)}</b>
            {n ? <b className="n" aria-hidden="true">{n}</b> : null}
            {/* Where it came from and Vera's verdict, as marks on the photo: the same phone and the same Vera everywhere. */}
            {a.phone && <i className="hl-wmark phone" data-testid={`wait-phone-${a.issueKey}`} aria-hidden="true"><Icon name="phone" size={14} /></i>}
            {a.review && <i className="hl-wmark review" data-testid={`wait-review-${a.issueKey}`} aria-hidden="true"><Mark id="vera" size={14} /></i>}
          </span>
          {a.done && <span className="ph hl-wdone" data-testid={`wait-done-${a.issueKey}`} aria-hidden="true"><RowThumb photo={a.done} size={64} /></span>}
          <span className="meta" aria-hidden="true">
            <StatusGlyph shape={a.proven ? 'verified' : a.rail ? 'fixing' : 'open'} />
            {a.rail ? <MiniRail kinds={a.rail} /> : <span className="hl-wnorail" />}
          </span>
          <span className="ticks" aria-hidden="true" title={`${age.days} ${age.days === 1 ? 'day' : 'days'}`}>
            <i className="age" style={{ width: `${Math.min(100, (age.days / 14) * 100)}%` }} /><span>{age.days}d</span>
          </span>
        </button>
        <span id={focus === id ? 'hl-wtile-what' : undefined} className="what" aria-hidden={focus !== id} data-on={focus === id ? '' : undefined}>{a.what}</span>
      </li>
    );
  };
  return (
    <section ref={box} className="hl-wstrip" data-testid="waiting-strip" aria-label={`${items.length} waiting on you`}>
      <div className="hl-wstrip-groups">
        {waitGroups(items).map((g) => (
          <div key={g.word} className="hl-wgroup" role="group" aria-label={`${g.word}, ${g.tiles.length}`}>
            <span className="hl-wgroup-head" aria-hidden="true"><Icon name={ICON[g.word]} size={14} /><b>{g.tiles.length}</b>{g.word}</span>
            <ul>{g.stacked ? tile(g.tiles[0], g.tiles.length) : g.tiles.map((a) => tile(a))}</ul>
          </div>
        ))}
      </div>
      {check && <Suspense fallback={null}><FixerCheck a={check} onOpen={() => onOpen(check)} onDone={() => { setLooked([...looked, check.issueKey]); setCheck(null); }} /></Suspense>}
      <div className="hl-wstrip-foot">
        <button type="button" className="hl-link" data-testid="waiting-close" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
