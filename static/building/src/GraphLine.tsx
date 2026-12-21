// Setup: what SmartSnagFix has put into Teamwork Graph, drawn (review 6, D2): the building as its 4 by 20 unit grid with
// a dot on each unit that has an item in the graph, the contractors on the right with one line to each floor their
// items sit on, and the decisions as a strip of ticks. Every number and position comes from graphStatus; nothing is
// laid out by guess. Not connected: the same shapes in dashed outline and the one sentence on how to connect. Jira
// admins only (the server checks).
import { useEffect, useState } from 'react';
import { call } from './api';
import { FLAT_SLOTS, TOWER } from '@app/core/layout';
import type { GraphSyncStatus } from '@app/service/graphSync';
import { Mark } from './agentMarks';
import './styles/graph.css';

type Status = GraphSyncStatus;

// The drawing's fixed grid: one floor is 12 px high, a unit cell 14 by 10.
const FLOOR = 12;
const CELL = 16;
const GX = 28;
const GY = 8;
const NX = 380;
const STRIP_Y = GY + TOWER.floors * FLOOR + 30;
const W = 620;
const H = STRIP_Y + 34;
const yOf = (floor: number) => GY + (TOWER.floors - floor) * FLOOR + FLOOR / 2;

/** The drawing: the unit grid, its dots, the contractor nodes and their floor lines, the decision ticks. filled: how many dots are filled while a sync runs. */
function GraphPicture({ s, filled }: { s: Status; filled?: number }) {
  const off = !s.connected;
  const units = Object.entries(s.units ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const links = s.links ?? [];
  const step = links.length > 1 ? (TOWER.floors * FLOOR - 24) / (links.length - 1) : 0;
  const nodeY = (i: number) => GY + 12 + i * step;
  const decisions = s.decisions ?? 0;
  const tick = decisions ? Math.max(1, (W - GX - 8) / decisions) : 0;
  const gridR = GX + FLAT_SLOTS.length * CELL;
  const label = off
    ? 'Teamwork Graph is not connected: the building, the contractors and the decisions are drawn empty.'
    : `In Teamwork Graph: ${s.items} items on ${units.length} units, ${s.contractors} contractors linked to their floors, ${decisions} decisions.`;
  return (
    <svg className={`hl-graph-pic${off ? ' off' : ''}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} data-testid="graph-picture">
      {[5, 10, 15, 20].map((f) => <text key={f} x={GX - 6} y={yOf(f) + 4} className="fl" textAnchor="end">{f}</text>)}
      {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).flatMap((f) =>
        Array.from({ length: FLAT_SLOTS.length }, (_, u) => <rect key={`${f}-${u}`} x={GX + u * CELL} y={yOf(f) - 5} width={CELL - 2} height={10} className="cell" />))}
      {links.map((l, i) => (
        <g key={l.contractor} className="link" data-testid="graph-contractor">
          {l.floors.map((f) => <path key={f} d={`M${NX - 6},${nodeY(i)} C${NX - 120},${nodeY(i)} ${gridR + 80},${yOf(f)} ${gridR + 4},${yOf(f)}`} />)}
          <rect x={NX - 6} y={nodeY(i) - 5} width={10} height={10} className="node" />
          <text x={NX + 12} y={nodeY(i) + 4}>{l.contractor}</text>
        </g>
      ))}
      {units.map(([id, n], i) => {
        const f = Number(id.split('-')[1]);
        const u = (Number(id.slice(-2)) || 1) - 1;
        const hollow = filled !== undefined && i >= filled;
        return <circle key={id} cx={GX + u * CELL + (CELL - 2) / 2} cy={yOf(f)} r={n > 1 ? 4 : 3} className={`dot${hollow ? ' hollow' : ''}`} data-testid="graph-dot" />;
      })}
      <text x={GX} y={GY + TOWER.floors * FLOOR + 16} className="count"><tspan className="n">{s.items}</tspan> items</text>
      <text x={NX - 6} y={GY + TOWER.floors * FLOOR + 16} className="count"><tspan className="n">{s.contractors}</tspan> contractors</text>
      <rect x={GX} y={STRIP_Y} width={W - GX - 8} height={12} className="strip" />
      {Array.from({ length: decisions }, (_, i) => <rect key={i} x={GX + i * tick} y={STRIP_Y} width={1} height={12} className="tick" />)}
      <text x={GX} y={STRIP_Y + 28} className="count"><tspan className="n">{decisions}</tspan> decisions</text>
      {s.money !== undefined && <text x={NX - 6} y={STRIP_Y + 28} className="count"><tspan className="n">{s.money}</tspan> money records, billing group only</text>}
    </svg>
  );
}

/**
 * The Agents lens's view of the same picture (B9): beside Archie's mark, what he filed in Teamwork Graph, read only.
 * Admins only, as on the setup page (graphStatus refuses anyone else): anyone else sees nothing, never an error.
 */
export function GraphGlance() {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    let live = true;
    call<Status>('graphStatus').then((r) => live && r.ok && setS(r.data));
    return () => {
      live = false;
    };
  }, []);
  if (!s) return null;
  return (
    <figure className="hl-graph-glance" data-testid="agents-graph">
      <figcaption><Mark id="archie" size={18} /><b>Archie</b> files each record in Teamwork Graph</figcaption>
      <GraphPicture s={s} />
    </figure>
  );
}

export default function GraphLine() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filled, setFilled] = useState<number | undefined>();
  const [note, setNote] = useState('');
  useEffect(() => {
    call<Status>('graphStatus').then((r) => r.ok && setS(r.data));
  }, []);
  if (!s) return null;
  // Each call pushes what fits in Forge's time limit and says where to carry on; the button keeps going until the end.
  const sync = async () => {
    setBusy('Syncing');
    setNote('');
    const dots = Object.keys(s.units ?? {}).length;
    setFilled(0);
    let from = 0;
    let pushed = 0;
    let failed = 0;
    let removed = 0;
    for (;;) {
      const r = await call<{ pushed: number; failed: number; status: Status; removedDeleted?: number; next?: number; total?: number }>('syncGraph', from ? { from } : {});
      if (!r.ok) {
        setBusy(null);
        setFilled(undefined);
        return setNote(pushed ? `Synced ${pushed} items, then stopped: ${r.error.message} Press Sync now to carry on.` : r.error.message);
      }
      pushed += r.data.pushed;
      failed += r.data.failed;
      removed += r.data.removedDeleted ?? 0;
      setS(r.data.status);
      if (r.data.next === undefined) break;
      from = r.data.next;
      // The dots fill in step with the items pushed so far: a change of state, so it is the one motion here.
      setFilled(Math.round((from / Math.max(1, r.data.total ?? 1)) * dots));
      setBusy(`Syncing ${from} of ${r.data.total}`);
    }
    setBusy(null);
    setFilled(undefined);
    setNote(`${removed ? `Removed ${removed} items deleted in Jira. ` : ''}${failed ? `${failed} items did not go in. They are tried again tomorrow.` : `Synced ${pushed} items.`}`);
  };
  // Money status records (billing group only): the owner's switch, off until turned on. The picture counts them once on.
  const money = async (on: boolean) => {
    setBusy(on ? 'Turning money on' : 'Turning money off');
    setNote('');
    const r = await call<Status>('setGraphMoney', { on });
    setBusy(null);
    if (r.ok) setS(r.data);
    else setNote(r.error.message);
  };
  return (
    <div className="hl-adm-graph" data-testid="graph-line">
      <div className="hl-graph-head">
        <span className={`hl-loz ${s.connected ? 'success' : 'default'}`}>{s.connected ? 'connected' : 'not connected'}</span>
        {s.connected ? (
          <span className="hl-sr" data-testid="graph-counts">
            In Teamwork Graph: {s.items} items, {s.contractors} contractors, {s.decisions ?? 0} decisions
            {s.money !== undefined && `, ${s.money} money records (billing group only)`}
          </span>
        ) : (
          <span>Teamwork Graph: connect SmartSnagFix in Atlassian Administration, Connected apps, Connections.</span>
        )}
        {s.connected && s.pending > 0 && <span className="hl-adm-wait"> {s.pending} waiting to retry.</span>}
        {s.connected && (
          <button type="button" className="hl-btn" data-testid="graph-sync" disabled={!!busy} onClick={sync}>{busy ?? 'Sync now'}</button>
        )}
        {s.connected && (
          <label className="hl-graph-money" data-testid="graph-money">
            <input type="checkbox" checked={s.money !== undefined} disabled={!!busy} onChange={(e) => void money(e.currentTarget.checked)} />
            Money records for the billing group
          </label>
        )}
      </div>
      <GraphPicture s={s} filled={filled} />
      {note && <p className="hl-field-help" role="status">{note}</p>}
    </div>
  );
}
