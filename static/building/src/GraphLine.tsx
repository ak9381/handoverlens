// Setup: what SmartSnagFix has put into Teamwork Graph, in one line, with Sync now. Jira admins only (the server checks).
import { useEffect, useState } from 'react';
import { call } from './api';

type Status = { connected: boolean; items: number; contractors: number; decisions?: number; money?: number; pending: number; lastAt?: string; lastError?: string };

export default function GraphLine() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    call<Status>('graphStatus').then((r) => r.ok && setS(r.data));
  }, []);
  if (!s) return null;
  // Each call pushes what fits in Forge's time limit and says where to carry on; the button keeps going until the end.
  const sync = async () => {
    setBusy('Syncing');
    setNote('');
    let from = 0;
    let pushed = 0;
    let failed = 0;
    let removed = 0;
    for (;;) {
      const r = await call<{ pushed: number; failed: number; status: Status; removedDeleted?: number; next?: number; total?: number }>('syncGraph', from ? { from } : {});
      if (!r.ok) {
        setBusy(null);
        return setNote(pushed ? `Synced ${pushed} items, then stopped: ${r.error.message} Press Sync now to carry on.` : r.error.message);
      }
      pushed += r.data.pushed;
      failed += r.data.failed;
      removed += r.data.removedDeleted ?? 0;
      setS(r.data.status);
      if (r.data.next === undefined) break;
      from = r.data.next;
      setBusy(`Syncing ${from} of ${r.data.total}`);
    }
    setBusy(null);
    setNote(`${removed ? `Removed ${removed} items deleted in Jira. ` : ''}${failed ? `${failed} items did not go in. They are tried again tomorrow.` : `Synced ${pushed} items.`}`);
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
        <button type="button" className="hl-btn" data-testid="graph-sync" disabled={!!busy} onClick={sync}>{busy ?? 'Sync now'}</button>
      )}
      {note && <p className="hl-field-help" role="status">{note}</p>}
    </div>
  );
}
