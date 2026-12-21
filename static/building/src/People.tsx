// Setup, People (lane F1): each person a face on a strip of roles. Tap a face, then the lane it belongs in (or drag it
// there); the server's saveSetup keeps the rule (Jira admins only, and demo mode never goes off without your own role).
import { useState, type DragEvent } from 'react';
import type { Role } from '@app/core/types';
import type { RolePerson } from '@app/service/service';
import { call, isForge } from './api';
import { ROLE_LABEL } from './DemoPill';
import { Icon, type IconName } from './icons';
import { Notice, type Msg } from './ui';
import './styles/people.css';

type Lane = Role | 'none';
const LANES: { id: Lane; icon: IconName }[] = [
  { id: 'none', icon: 'dash' },
  { id: 'qa', icon: 'check' },
  { id: 'approver', icon: 'scale' },
  { id: 'contractor', icon: 'wrench' },
  { id: 'vp', icon: 'home' },
];
// The approver also checks crew claims and bills, the costing engineer's work (F8 lands them on the Money lens).
const LANE_WORD: Record<Lane, string> = { none: 'No role', ...ROLE_LABEL, approver: 'Approver and costing' };
const initials = (name: string) => name.split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** Jira's own people search, as the signed-in admin (read:jira-user): people only, no apps or bots. */
async function searchJira(q: string): Promise<RolePerson[]> {
  const { requestJira } = await import('@forge/bridge');
  const r = await requestJira(`/rest/api/3/user/search?query=${encodeURIComponent(q)}&maxResults=20`, { headers: { Accept: 'application/json' } });
  if (!r.ok) return [];
  const list = (await r.json()) as { accountId: string; displayName?: string; accountType?: string; active?: boolean }[];
  return list.filter((u) => u.accountType === 'atlassian' && u.active !== false && u.displayName).slice(0, 8).map((u) => ({ accountId: u.accountId, name: u.displayName! }));
}

export default function People({ people, roleMap, onSaved }: { people: RolePerson[]; roleMap: Record<string, Role>; onSaved: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [found, setFound] = useState<RolePerson[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const known = new Set(people.map((p) => p.accountId));
  const all = [...people, ...found.filter((p) => !known.has(p.accountId))];
  const nameOf = (id: string) => all.find((p) => p.accountId === id)?.name ?? id;

  const move = async (id: string, lane: Lane) => {
    setPicked(null);
    if ((roleMap[id] ?? 'none') === lane) return;
    const next = { ...roleMap };
    if (lane === 'none') delete next[id];
    else next[id] = lane;
    setBusy(true);
    const r = await call('saveSetup', { roleMap: next });
    setBusy(false);
    setMsg(r.ok ? { kind: 'success', text: `${nameOf(id)} is now ${lane === 'none' ? 'without a role' : LANE_WORD[lane]}.` } : { kind: 'error', text: r.error.message });
    if (r.ok) onSaved();
  };
  const find = async () => {
    if (q.trim().length < 2) return;
    setFound(await searchJira(q.trim()).catch(() => []));
  };
  const drop = (lane: Lane) => (e: DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    if (id) void move(id, lane);
  };

  return (
    <section className="hl-set-sec first hl-people" data-testid="people" aria-labelledby="people-h">
      <h2 id="people-h">People</h2>
      <div className="hl-people-strip" role="group" aria-label="Roles">
        {LANES.map((l) => {
          const here = all.filter((p) => (roleMap[p.accountId] ?? 'none') === l.id);
          return (
            <div key={l.id} className={`hl-people-lane${picked ? ' target' : ''}`} data-testid={`people-lane-${l.id}`} onDragOver={(e) => e.preventDefault()} onDrop={drop(l.id)}>
              {picked ? (
                <button type="button" className="hl-people-head" data-testid={`people-to-${l.id}`} disabled={busy} onClick={() => void move(picked, l.id)} aria-label={`Move ${nameOf(picked)} to ${LANE_WORD[l.id]}`}>
                  <Icon name={l.icon} size={14} />{LANE_WORD[l.id]}
                </button>
              ) : (
                <span className="hl-people-head"><Icon name={l.icon} size={14} />{LANE_WORD[l.id]}</span>
              )}
              <ul>
                {here.map((p) => (
                  <li key={p.accountId}>
                    <button type="button" className="hl-face" draggable data-testid={`face-${p.accountId}`} aria-pressed={picked === p.accountId} disabled={busy}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', p.accountId)} onClick={() => setPicked(picked === p.accountId ? null : p.accountId)}>
                      <span className="hl-face-dot" aria-hidden="true">{initials(p.name)}</span>
                      <span className="hl-face-name">{p.you ? `${p.name} (you)` : p.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {isForge && (
        <form className="hl-people-find" onSubmit={(e) => { e.preventDefault(); void find(); }}>
          <input className="hl-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a person by name" aria-label="Add a person by name" data-testid="people-find" />
          <button type="submit" className="hl-btn" disabled={q.trim().length < 2}><Icon name="search" size={14} />Find</button>
        </form>
      )}
      <Notice msg={msg} testId="people-msg" />
    </section>
  );
}
