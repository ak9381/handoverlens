// Settings, Fixers: who joined through the help center, waiting for QA or a Jira admin to check the license.
// The machine never checks a license: the row gives the number and the state's lookup; a person approves.
import { useEffect, useState } from 'react';
import type { FixerRow } from '@app/service/fixers';
import { call } from './api';
import { Notice, Skeleton, type Msg } from './ui';

const STATUS: Record<FixerRow['status'], string> = { pending: 'Waiting for a check', approved: 'Approved', declined: 'Not approved' };

export default function Fixers() {
  const [list, setList] = useState<FixerRow[] | null>(null);
  const [note, setNote] = useState<string | undefined>();
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = async () => {
    const r = await call<{ fixers: FixerRow[]; note?: string }>('listFixers');
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setList(r.data.fixers);
    setNote(r.data.note);
  };
  useEffect(() => {
    load();
  }, []);
  const decide = async (f: FixerRow, decision: 'approve' | 'decline') => {
    if (busy) return;
    setBusy(f.id);
    setMsg(null);
    const r = await call<{ fixer: FixerRow }>('decideFixer', { fixerId: f.id, decision });
    setBusy(null);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: 'success', text: `${f.name}: ${STATUS[r.data.fixer.status].toLowerCase()}.` });
    await load();
  };
  const waiting = list?.filter((f) => f.status === 'pending') ?? [];
  return (
    <div className="hl-set-sec first" data-testid="fixers">
      <h3>Fixers</h3>
      <p className="hl-fixer-note">Local fixers join with "Join as a fixer" in your help center. Check each license with the state, then approve. Only approved fixers get job requests.</p>
      {note && <p className="hl-fixer-note" data-testid="fixers-fictional">{note}</p>}
      <Notice msg={msg} testId="fixers-msg" />
      {!list && !msg && <Skeleton height={36} lines={3} />}
      {list && (
        <>
          <h4 className="hl-fixer-h">Waiting for a check ({waiting.length})</h4>
          {!waiting.length && <p className="hl-fixer-none" data-testid="fixers-none-waiting">No one is waiting.</p>}
          <ul className="hl-fixers" data-testid="fixers-waiting">{waiting.map((f) => <Row key={f.id} f={f} busy={busy === f.id} onDecide={decide} />)}</ul>
          <h4 className="hl-fixer-h">In the network ({list.length - waiting.length})</h4>
          <ul className="hl-fixers" data-testid="fixers-checked">{list.filter((f) => f.status !== 'pending').map((f) => <Row key={f.id} f={f} busy={busy === f.id} onDecide={decide} />)}</ul>
        </>
      )}
    </div>
  );
}

function Row({ f, busy, onDecide }: { f: FixerRow; busy: boolean; onDecide: (f: FixerRow, d: 'approve' | 'decline') => void }) {
  return (
    <li className={`hl-fixer ${f.status}`} data-testid={`fixer-${f.id}`}>
      <div className="hl-fixer-main">
        <b>{f.name}</b>
        <span className="hl-fixer-trades">{f.trades.join(', ')}</span>
        <span>From {f.baseZip}, up to {f.radiusMiles} mi</span>
      </div>
      <div className="hl-fixer-lic">
        <span data-testid="fixer-licence">License {f.licence} ({f.licenceState})</span>
        <a href={f.licenseUrl} target="_blank" rel="noreferrer" data-testid="fixer-lookup">Look it up with the state</a>
        <span className="hl-fixer-contact">{f.contact}</span>
      </div>
      <div className="hl-fixer-act">
        <span className="hl-fixer-status" data-testid="fixer-status">{f.fictional ? 'Fictional sample' : STATUS[f.status]}</span>
        {!f.fictional && f.status !== 'approved' && <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="fixer-approve" onClick={() => onDecide(f, 'approve')}>Approve</button>}
        {!f.fictional && f.status !== 'declined' && <button type="button" className="hl-btn" disabled={busy} data-testid="fixer-decline" onClick={() => onDecide(f, 'decline')}>Decline</button>}
      </div>
    </li>
  );
}
