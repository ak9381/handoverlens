// Setup: what SmartSnagFix has put into Teamwork Graph, in one line, with Sync now. Jira admins only (the server checks).
import { useEffect, useState } from 'react';
import { call } from './api';

type Status = { connected: boolean; items: number; contractors: number; decisions?: number; money?: number; pending: number; lastAt?: string; lastError?: string };

export default function GraphLine() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    call<Status>('graphStatus').then((r) => r.ok && setS(r.data));
  }, []);
  if (!s) return null;
  const sync = async () => {
    setBusy(true);
    const r = await call<{ pushed: number; failed: number; status: Status; removedDeleted?: number }>('syncGraph');
    setBusy(false);
    if (!r.ok) return setNote(r.error.message);
    setS(r.data.status);
    setNote(`${r.data.removedDeleted ? `Removed ${r.data.removedDeleted} items deleted in Jira. ` : ''}${r.data.failed ? `${r.data.failed} items did not go in. They are tried again tomorrow.` : `Synced ${r.data.pushed} items.`}`);
  };
  return (
    <div className="hl-adm-graph" data-testid="graph-line">
      <span className={`hl-loz ${s.connected ? 'success' : 'default'}`}>{s.connected ? 'connected' : 'not connected'}</span>{' '}
      {s.connected ? (
        <b data-testid="graph-counts">
          In Teamwork Graph: {s.items} items, {s.contractors} contractors, {s.decisions ?? 0} decisions
          {s.money !== undefined && `, ${s.money} money records (billing group only)`}
        </b>
      ) : (
        <span>Teamwork Graph: connect SmartSnagFix in Atlassian Administration, Connected apps, Connections.</span>
      )}
      {s.connected && s.pending > 0 && <span className="hl-adm-wait"> {s.pending} waiting to retry.</span>}
      {s.connected && (
        <button type="button" className="hl-btn" data-testid="graph-sync" disabled={busy} onClick={sync}>{busy ? 'Syncing' : 'Sync now'}</button>
      )}
      {note && <p className="hl-field-help" role="status">{note}</p>}
    </div>
  );
}
