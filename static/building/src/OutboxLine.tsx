// The outbox under a screen: how many sends wait (for signal, or a retry when online), the ones that stopped after
// five tries with no answer (kept; Try again sends them now), and each send the server refused, with its reason.
import { useState } from 'react';
import type { Result } from '@app/core/types';
import { flushNow, online, sendOrKeep, stoppedLine, useOutbox, waitingLine, type Pending } from './outbox';

export default function OutboxLine({ scope, onSent, testid }: { scope: string; onSent?: (p: Pending, r: Result<unknown>) => void; testid: string }) {
  const [refused, setRefused] = useState<{ p: Pending; why: string }[]>([]);
  const answered = (p: Pending, r: Result<unknown>) => {
    setRefused((d) => [...d.filter((x) => x.p.id !== p.id), ...(r.ok ? [] : [{ p, why: r.error.message }])]);
    if (r.ok) onSent?.(p, r);
  };
  const all = useOutbox(scope, answered);
  const going = all.filter((p) => !p.stopped);
  const stopped = all.filter((p) => p.stopped);
  const again = async (p: Pending) => {
    setRefused((d) => d.filter((x) => x.p.id !== p.id));
    const s = await sendOrKeep(p.scope, p.name, p.payload as Pending['payload'] & { clientId: string }, p.label);
    if (!s.kept) answered(p, s.r);
  };
  return (
    <>
      {going.length > 0 && <p className="hl-outbox-line" role="status" data-testid={testid}>{waitingLine(going.length, online())}</p>}
      {stopped.length > 0 && (
        <p className="hl-outbox-line hl-outbox-act" role="status" data-testid={`${testid}-stopped`}>
          <span>{stoppedLine(stopped.length)}</span>
          <button type="button" className="hl-btn" data-testid={`${testid}-stopped-again`} onClick={() => void flushNow(true)}>Try again</button>
        </p>
      )}
      {refused.map(({ p, why }) => (
        <div key={p.id} className="hl-msg error hl-outbox-act" role="alert" data-testid={`${testid}-failed`}>
          <span>{p.label} was not saved: {why}</span>
          <button type="button" className="hl-btn" data-testid={`${testid}-again`} onClick={() => again(p)}>Try again</button>
        </div>
      ))}
    </>
  );
}
