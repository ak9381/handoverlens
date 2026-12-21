// "What we see (a suggestion)": the photo read on a phone browser, as the Android app shows it after a capture. The
// reading, its question and the answer box; each answer runs the next round (at most 3). It never decides anything:
// QA confirms the trade at triage.
import { useEffect, useRef, useState } from 'react';
import type { PhotoLook } from '@app/core/look';
import { lookTradeWords } from '@app/core/look';
import type { Result } from '@app/core/types';
import { lookDelay, lookState } from './phoneMath';
import { SayButton } from './speech';
import { call, isForge } from './api';
import './styles/clip.css';

type Props = {
  /** Reads the look again (the staff page polls); absent when the look comes whole from the call that ran it. */
  read?: () => Promise<PhotoLook | null | undefined>;
  initial?: PhotoLook | null;
  answer: (a: string) => Promise<Result<{ look: PhotoLook }>>;
  failText: string;
};

export default function LookWatch({ read, initial = null, answer, failText }: Props) {
  const [look, setLook] = useState<PhotoLook | null>(initial);
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // How long this page has seen the read waiting, on its own clock.
  const state = lookState(look, now - since);
  const reader = useRef(read);
  reader.current = read;
  useEffect(() => {
    // The clock ticks with no reader too (the portal's read comes whole), so a lost read still ends in failText.
    if (state !== 'pending') return;
    const wait = lookDelay(Date.now() - since);
    // Past the cap: one last tick so the state turns to error and failText shows.
    if (wait < 0) return void setNow(Date.now());
    const t = setTimeout(async () => {
      const l = reader.current ? await reader.current() : null;
      if (l) setLook(l);
      setNow(Date.now());
    }, wait);
    return () => clearTimeout(t);
  }, [state, since, now]);
  const send = async () => {
    setBusy(true);
    setErr(null);
    const r = await answer(said.trim());
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setSaid('');
    setLook(r.data.look);
    setSince(Date.now());
    setNow(Date.now());
  };
  const open = state === 'ready' && look?.question ? look.question : null;
  const trade = look && state === 'ready' ? lookTradeWords(look.trade) : '';
  return (
    <section className="hl-agent hl-look hl-look-watch" data-testid="look-watch" data-status={state} aria-live="polite">
      <h3 className="hl-agent-label">What we see (a suggestion)</h3>
      {state === 'pending' && !look?.seen && <p data-testid="look-watch-pending">Reading the photo</p>}
      {state === 'error' && <p data-testid="look-watch-error">{failText}</p>}
      {look?.seen && <p data-testid="look-watch-seen">{look.seen}</p>}
      {trade && <p className="sub" data-testid="look-watch-trade">Looks like work for {trade}.</p>}
      {look?.hazard && state === 'ready' && <p className="hl-msg warning" data-testid="look-watch-hazard">Make it safe first. Turn off the water or power if you can.</p>}
      {state === 'pending' && look?.seen && <p className="sub">Reading your answer</p>}
      {!!look?.answers.length && (
        <ul className="hl-qa" aria-label="Questions at the photo">
          {look.answers.map((x, i) => <li key={i}><p className="hl-qa-line" data-testid={`look-watch-qa-${i}`}><span className="q">{x.q}</span> <b className="a">{x.a}</b></p></li>)}
        </ul>
      )}
      {open && (
        <div className="hl-field" data-testid="look-watch-ask">
          <label htmlFor="look-a">{open}</label>
          <div className="hl-look-answer">
            <input id="look-a" className="hl-input" data-testid="look-watch-answer" value={said} maxLength={600} onChange={(e) => setSaid(e.target.value)} />
            <SayButton label="Say the answer" testid="look-watch-say" onText={(t) => setSaid(t)} />
            <button type="button" className="hl-btn primary" data-testid="look-watch-send" disabled={busy || !said.trim()} onClick={send}>{busy ? 'Sending' : 'Send answer'}</button>
          </div>
        </div>
      )}
      {err && <p className="hl-msg error" role="alert">{err}</p>}
    </section>
  );
}

export type Pin = { x: number; y: number };

/** The photo to tap where the problem is: a ring marks the spot. Enter on the keyboard puts it in the middle. */
export function PinPhoto({ src, pin, onPin, alt, testid, imgAlt = '' }: { src: string; pin: Pin | null; onPin: (p: Pin) => void; alt: string; testid: string; /** The photo's own alt, where a page already names it. */ imgAlt?: string }) {
  return (
    <button type="button" className="hl-pinphoto" data-testid={testid} aria-label={`${alt}. Tap where the problem is.`} onClick={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const at = (v: number) => Math.max(0, Math.min(1, v));
      onPin(e.detail === 0 || !r.width ? { x: 0.5, y: 0.5 } : { x: at((e.clientX - r.left) / r.width), y: at((e.clientY - r.top) / r.height) });
    }}>
      <span className="hl-ringed fill">
        <img className="hl-photo" src={src} alt={imgAlt} />
        {pin && <span className="hl-ring" data-testid={`${testid}-ring`} style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }} />}
      </span>
    </button>
  );
}

/**
 * One read of the photo read for the staff page. In Jira it reads the handoverlens.look property straight from the
 * browser with requestJira, as the signed-in person (read:jira-work, no new scope): no Forge function runs, so a poll
 * runs no function invocation. Forge's limits page counts requestJira among the app's network requests, apart from
 * function invocations:
 * https://developer.atlassian.com/platform/forge/limits-invocation/ and
 * https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestJira/ . 404: not written yet.
 * The getPhotoRead resolver stays only where requestJira cannot reach it (the preview, or Jira refusing the read).
 */
export const readLook = (issueKey: string) => async (): Promise<PhotoLook | null> => {
  if (isForge) {
    try {
      const { requestJira } = await import('@forge/bridge');
      const r = await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/properties/handoverlens.look`, { headers: { Accept: 'application/json' } });
      if (r.status === 404) return null;
      if (r.ok) {
        const v = ((await r.json()) as { value?: PhotoLook }).value;
        return v && typeof v.status === 'string' ? v : null;
      }
    } catch {
      // Falls through to the resolver.
    }
  }
  const r = await call<{ look?: PhotoLook }>('getPhotoRead', { issueKey });
  return r.ok ? r.data.look ?? null : null;
};
