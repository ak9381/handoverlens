// The browser's own speech recognition (Web Speech API: Chrome on Android, Safari on iPhone). No point-and-speak in
// Forge: that needs a manifest change. Where the browser has none, the button is not shown and typing stays.
import { useRef, useState } from 'react';

type Speech = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void };

export function speechApi(): (new () => Speech) | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** One spoken sentence handed to onText. Tap again to stop. Nothing at all where the browser cannot listen. */
export function SayButton({ label, onText, testid, className = '' }: { label: string; onText: (t: string) => void; testid: string; className?: string }) {
  const [on, setOn] = useState(false);
  const rec = useRef<Speech | null>(null);
  const Api = speechApi();
  if (!Api) return null;
  const toggle = () => {
    if (on) return rec.current?.stop();
    const r = new Api();
    r.lang = 'en-US';
    r.interimResults = false;
    r.onresult = (e) => onText(Array.from(e.results).map((x) => x[0]?.transcript ?? '').join(' ').trim());
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    rec.current = r;
    setOn(true);
    r.start();
  };
  return (
    <button type="button" className={`hl-btn hl-say${on ? ' primary' : ''} ${className}`} data-testid={testid} aria-pressed={on} onClick={toggle}>
      {on ? 'Listening' : label}
    </button>
  );
}
