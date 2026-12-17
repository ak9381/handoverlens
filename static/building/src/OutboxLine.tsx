// The outbox under a screen: how many sends wait (for signal, or a retry when online), and each send the server
// refused or that failed five times, with the server's reason and "Try again".
import { useState } from 'react';
import type { Result } from '@app/core/types';
import { online as isOnline, sendOrKeep, useOutbox, waitingLine, type Pending } from './outbox';

export default function OutboxLine({ scope, onSent, testid }: { scope: string; onSent?: (p: Pending, r: Result<unknown>) => void; testid: string }) {
  const [dropped, setDropped] = useState<{ p: Pending; why: string }[]>([]);
  const answered = (p: Pending, r: Result<unknown>) => {
    setDropped((d) => [...d.filter((x) => x.p.id !== p.id), ...(r.ok ? [] : [{ p, why: r.error.message }])]);
    if (r.ok) onSent?.(p, r);
  };
  const waiting = useOutbox(scope, answered);
  const again = async (p: Pending) => {
    setDropped((d) => d.filter((x) => x.p.id !== p.id));
    const s = await sendOrKeep(p.scope, p.name, p.payload as Pending['payload'] & { clientId: string }, p.label);
    if (!s.kept) answered(p, s.r);
  };
  return (
    <>
      {waiting.length > 0 && <p className="hl-outbox-line" role="status" data-testid={testid}>{waitingLine(waiting.length, isOnline())}</p>}
      {dropped.map(({ p, why }) => (
        <div key={p.id} className="hl-msg error" role="alert" data-testid={`${testid}-failed`}>
          <span>{p.label} was not saved: {why}</span>{' '}
          <button type="button" className="hl-btn" data-testid={`${testid}-again`} onClick={() => again(p)}>Try again</button>
        </div>
      ))}
    </>
  );
}
