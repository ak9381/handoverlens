// The decision thread: every event and decision on a punch item (and its first visit) in time order, who in what
// role, what they looked at and why. Rows come from the audit log through the service; nothing here is made up.
import type { ThreadRow } from '@app/core/vpTypes';
import { dayTime } from './clock';
import { Icon } from './icons';
import { Mark } from './agentMarks';
import type { AgentId } from '@app/core/hops';
import { groupThread } from './vpMath';
import { Snap } from './Recheck';

/** A notice sent to the owner on their portal request (a status, or the overdue reminder): the bell mark. */
export const OWNER_NOTICE = new Set(['owner_told', 'owner_nudged']);
/** Rows an agent wrote: its mark beside the words, as everywhere an agent is named (round 3, K8). */
const AGENT_ROW: Record<string, AgentId> = { plan_proposed_by_agent: 'penn', payer_drafted: 'penn' };

const ROLE: Record<string, string> = { qa: 'site engineer', approver: 'approver', witness: 'site engineer', contractor: 'contractor', owner: 'owner', app: 'SmartSnagFix' };
// "Paula Nash (site engineer)" from the service already names the role: do not say it twice.
const who = (r: ThreadRow) => (r.role && r.role !== 'app' && !/\(.*\)$/.test(r.actor) ? `${r.actor} (${ROLE[r.role] ?? r.role})` : r.actor);

/** What the person looked at, one short line per kind, in the code face where it was copied from a document. */
function Evidence({ r }: { r: ThreadRow }) {
  const e = r.evidence;
  if (!e.photoKey && !e.reading && !e.crew && !e.cite && !e.ownerWords && !r.reason) return null;
  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
  // A re-check: the proof it was compared with and the new photo, side by side, labelled by date.
  if (e.beforeKey && e.photoKey) {
    return (
      <span className="ev">
        <span className="hl-recheck-pair" data-testid="thread-recheck-pair">
          <Snap photoKey={e.beforeKey} hint={e.beforeHint} caption={`Proof, ${day(e.beforeAt)}`} />
          <Snap photoKey={e.photoKey} caption={`Re-checked ${day(r.at)}`} />
        </span>
        {r.reason && <span className="why">Why: {r.reason}</span>}
      </span>
    );
  }
  return (
    <span className="ev">
      {e.ownerWords && <q className="owner">{e.ownerWords}</q>}
      {e.photoKey && <span className="chip"><Icon name="camera" size={12} />{r.seq ? `step ${r.seq} photo` : 'photo'}</span>}
      {e.reading && <span className="chip mono"><Icon name="ruler" size={12} />{e.reading}</span>}
      {e.crew && <span className="chip"><Icon name="crew" size={12} />{e.crew}</span>}
      {e.cite && <span className="chip mono"><Icon name="doc" size={12} />{e.cite}</span>}
      {r.reason && <span className="why">Why: {r.reason}</span>}
    </span>
  );
}

/**
 * `picked`: the item whose rows are highlighted (a node tapped on the graph). With a chain of two or more items every
 * row starts with its item's key, and tapping it calls onPick.
 */
export default function Thread({ rows, picked, timeZone, onPick }: { rows: ThreadRow[]; picked?: string; timeZone?: string; onPick?: (issueKey: string) => void }) {
  const groups = groupThread(rows, timeZone);
  const many = new Set(groups.map((g) => g.item)).size > 1;
  if (!groups.length) return <p className="hl-empty hl-thread-empty">Nothing is recorded on this punch item yet.</p>;
  return (
    <ol className="hl-thread" data-testid="thread">
      {groups.map((g) => {
        const r = g.rows[g.rows.length - 1];
        return (
          <li key={g.id} data-item={g.item} data-action={g.rows[0].action} className={picked === g.item ? 'picked' : undefined}>
            <time dateTime={g.rows[0].at}>{dayTime(g.rows[0].at, timeZone)}</time>
            <span className="who">{who(r)}</span>
            <span className="what">
              {many && (onPick ? <button type="button" className="hl-link key" onClick={() => onPick(g.item)} data-testid={`thread-key-${g.item}`}>{g.item}</button> : <span className="key">{g.item}</span>)}
              {OWNER_NOTICE.has(g.rows[0].action) && <i className="hl-bell" data-testid="thread-bell" aria-hidden="true"><Icon name="bell" size={14} /></i>}
              {AGENT_ROW[g.rows[0].action] && <i className="hl-bell" data-testid="thread-agent" aria-hidden="true"><Mark id={AGENT_ROW[g.rows[0].action]} size={14} /></i>}
              {g.words}
              {g.rows.some((x) => x.demo) && <span className="hl-thread-demo">One person</span>}
            </span>
            {g.rows.map((x) => <Evidence key={x.key} r={x} />)}
          </li>
        );
      })}
    </ol>
  );
}

/** Brings an item's first row into view inside the thread (a node tapped on the graph). */
export function scrollThreadTo(root: HTMLElement | null, issueKey: string) {
  const row = root?.querySelector<HTMLElement>(`.hl-thread li[data-item="${CSS.escape(issueKey)}"]`);
  row?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return !!row;
}
