// "Send AquaSeal their list": under a contractor's record, every open item as one message, read exactly as it goes out,
// then one Send (a comment on the contractor's list in the JSM portal). A CSV of the same list. Server: src/service/sendList.ts.
import { useEffect, useState } from 'react';
import type { ContractorListView } from '@app/service/sendList';
import { call } from './api';
import { download } from './download';
import { ErrorMsg } from './ui';
import './styles/sendlist.css';

const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

export function SendList({ company }: { company: string }) {
  const [v, setV] = useState<ContractorListView | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sentNow, setSentNow] = useState(false);
  useEffect(() => {
    let live = true;
    // Only QA and the billing engineer get a list; anyone else sees no button.
    call<ContractorListView>('getContractorList', { company }).then((r) => live && setV(r.ok ? r.data : null));
    return () => {
      live = false;
    };
  }, [company]);
  if (!v || !v.items.length) return null;
  const noLink = v.items.filter((i) => !i.link).length;
  const send = async () => {
    setBusy(true);
    setErr(null);
    const r = await call<ContractorListView>('sendContractorList', { company, sig: v.sig });
    setBusy(false);
    if (!r.ok) {
      setErr(r.error.message);
      // A changed list or a send from someone else: show the list as it is now.
      const again = await call<ContractorListView>('getContractorList', { company });
      if (again.ok) setV(again.data);
      return;
    }
    setV(r.data);
    setSentNow(true);
  };
  return (
    <div className="hl-sendlist" data-testid="sendlist">
      {!open ? (
        <button type="button" className="hl-btn" data-testid="sendlist-open" onClick={() => setOpen(true)}>Send {v.short} their list ({items(v.items.length)})</button>
      ) : (
        <div data-testid="sendlist-preview">
          <p className="hl-sendlist-to">To {v.company}, on their list in the portal. JSM emails it to their crew.</p>
          <div className="hl-sendlist-msg" data-testid="sendlist-message">{v.message}</div>
          {noLink > 0 && !v.noPortal && <p className="hl-sendlist-note" data-testid="sendlist-nolink">{items(noLink)} get their own portal link when you send.</p>}
          {v.noPortal && <p className="hl-sendlist-note">Sending needs the contractor portal (run Setup). The CSV works without it.</p>}
          <div className="hl-sendlist-acts">
            {sentNow ? (
              <p className="hl-sendlist-done" role="status" data-testid="sendlist-done">Sent to {v.short}.</p>
            ) : (
              <button type="button" className="hl-btn primary" data-variant="primary" data-testid="sendlist-send" disabled={busy || !!v.sentToday || !!v.noPortal} onClick={send}>
                {busy ? 'Sending...' : `Send to ${v.short}`}
              </button>
            )}
            <button type="button" className="hl-btn subtle" data-testid="sendlist-csv" onClick={() => download(`${v.short.toLowerCase()}-open-items.csv`, v.csv)}>Download CSV</button>
            <button type="button" className="hl-btn subtle" onClick={() => setOpen(false)}>Close</button>
          </div>
          {v.sentToday && !sentNow && <p className="hl-sendlist-note" data-testid="sendlist-blocked">Already sent today. It can go again once the list changes.</p>}
          {err && <ErrorMsg message={err} />}
        </div>
      )}
      {v.sent && <p className="hl-sendlist-sent" data-testid="sendlist-sent">{v.sent}</p>}
    </div>
  );
}
