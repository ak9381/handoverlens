// "Watch the repair": one punch item played back over its room. The timeline comes from the server (getItemReplay,
// or portalReplay in the crew portal); this file holds the controls and the caption only. The room itself is
// Replay3D, its own lazy chunk, so no screen loads three.js until someone opens a replay.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Replay as ReplayData, ReplayEvent, ReplayState } from '@app/core/replay';
import { illustrationUrl, isSeedPhoto, seedSampleUrl } from '@app/seed/illustrations';
import { call } from './api';
import { dayTime } from './clock';
import { Icon } from './icons';
import { Skeleton, StatusGlyph } from './ui';
import { webglAvailable } from './webgl';
import './styles/replay.css';

const Replay3D = lazy(() => import('./Replay3D'));

/** One step of the playback, about the time it takes to read the caption once. */
export const REPLAY_STEP_MS = 1200;
const WORD: Record<ReplayState, string> = { open: 'open', fixing: 'being fixed', proven: 'proven' };
const SHAPE = { open: 'open', fixing: 'fixing', proven: 'verified' } as const;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// Under this width the room is too small to read: the replay is a list instead.
const tooNarrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 319px)').matches;

type Source = { issueKey: string; requestKey?: undefined } | { requestKey: string; issueKey?: undefined };

/**
 * The button that opens the replay in place, full width of the screen it sits on. Closing it removes the room
 * (and with it the WebGL context) and gives focus back to the button.
 */
export function ReplayButton(props: Source) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => btn.current?.focus());
  };
  if (open) return <Replay {...props} onClose={close} />;
  return (
    <button ref={btn} type="button" className="hl-btn hl-replay-open" onClick={() => setOpen(true)} data-testid="replay-open">
      <Icon name="cube" size={16} />Watch the repair
    </button>
  );
}

function photoOf(ev: ReplayEvent | undefined): { key: string; src?: string; sample: boolean } | undefined {
  if (!ev?.photoKey) return undefined;
  if (!isSeedPhoto(ev.photoKey)) return { key: ev.photoKey, sample: false };
  const sample = seedSampleUrl(ev.photoKey, ev.name);
  return { key: ev.photoKey, src: sample ?? illustrationUrl(ev.name), sample: !!sample };
}

/** The step photo beside the room: a stored photo read once per key, or the demo's labelled sample. */
function Photo({ ev }: { ev: ReplayEvent | undefined }) {
  const p = photoOf(ev);
  const [stored, setStored] = useState<Record<string, string | null>>({});
  const [big, setBig] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!p || p.src || p.key in stored) return;
    let live = true;
    call<{ dataUrl?: string }>('getPhoto', { photoKey: p.key }).then((r) => live && setStored((s) => ({ ...s, [p.key]: r.ok && r.data.dataUrl ? r.data.dataUrl : null })));
    return () => {
      live = false;
    };
  }, [p?.key]);
  useEffect(() => {
    if (big) dlg.current?.showModal?.();
  }, [big]);
  const src = p?.src ?? (p ? stored[p.key] : undefined);
  if (!p || !src) return null;
  const alt = `Photo of step ${ev?.stepNo ?? ''}${ev?.name ? `: ${ev.name}` : ''}`.trim();
  return (
    <>
      <button type="button" className="hl-replay-photo" onClick={() => setBig(true)} data-testid="replay-photo" aria-label={`Open the ${alt.toLowerCase()}`}>
        <img src={src} alt="" />
        {p.sample && <span className="hl-replay-sample">AI sample photo</span>}
      </button>
      {big && (
        <dialog ref={dlg} className="hl-replay-dialog" onClose={() => setBig(false)} data-testid="replay-photo-big">
          <img src={src} alt={alt} />
          {p.sample && <p>An AI sample photo stands in for the site photo in this demo.</p>}
          <button type="button" className="hl-btn" onClick={() => dlg.current?.close()} autoFocus>Close the photo</button>
        </dialog>
      )}
    </>
  );
}

export default function Replay({ onClose, ...src }: Source & { onClose: () => void }) {
  const [d, setD] = useState<ReplayData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [room, setRoom] = useState<{ sample: boolean } | null>(null);
  const [three] = useState(() => webglAvailable() && !tooNarrow());
  const [reduced] = useState(reducedMotion);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    const r = src.requestKey !== undefined ? call<ReplayData>('portalReplay', { requestKey: src.requestKey }) : call<ReplayData>('getItemReplay', { issueKey: src.issueKey });
    r.then((x) => {
      if (!live) return;
      if (x.ok) setD(x.data);
      else setErr(x.error.message);
    });
    root.current?.focus({ preventScroll: true });
    return () => {
      live = false;
    };
  }, [src.issueKey, src.requestKey]);

  const n = d?.events.length ?? 0;
  // Play: one event every REPLAY_STEP_MS until the last, then stop there.
  useEffect(() => {
    if (!playing) return;
    if (i >= n - 1) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setI((k) => Math.min(k + 1, n - 1)), REPLAY_STEP_MS);
    return () => clearTimeout(t);
  }, [playing, i, n]);

  const toggle = () => {
    if (!n) return;
    // Reduced motion: no playback, one event per press.
    if (reduced) return setI((k) => (k >= n - 1 ? 0 : k + 1));
    if (playing) return setPlaying(false);
    if (i >= n - 1) setI(0);
    setPlaying(true);
  };
  const go = (k: number) => {
    setPlaying(false);
    setI(Math.max(0, Math.min(n - 1, k)));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Escape' && !t.closest('dialog')) return onClose();
    if (e.key !== ' ' || t.tagName === 'BUTTON' || t.closest('dialog')) return;
    e.preventDefault();
    toggle();
  };

  const ev = d?.events[i];
  const spot = d && ev ? d.spots.find((s) => s.issueKey === ev.issueKey) ?? d.spots[0] : undefined;
  const caption = ev ? `${dayTime(ev.at, d?.timeZone)}. ${ev.label}` : '';
  const playWord = reduced ? 'Next event' : playing ? 'Pause' : i >= n - 1 && n > 1 ? 'Play again' : 'Play';

  return (
    <section ref={root} tabIndex={-1} className="hl-replay" aria-labelledby="hl-replay-h" onKeyDown={onKey} data-testid="replay" data-state={ev?.state ?? 'open'} data-index={i} data-mode={three ? '3d' : 'list'}>
      <div className="hl-replay-head">
        <h3 id="hl-replay-h">Watch the repair{d ? ` of ${d.focus}` : ''}</h3>
        <button type="button" className="hl-btn subtle" onClick={onClose} data-testid="replay-close">Close</button>
      </div>
      {err ? (
        <p className="hl-err-inline" role="alert"><Icon name="warning" size={14} />{err}</p>
      ) : (
        <>
          <div className="hl-replay-stage">
            {!d ? (
              <Skeleton className="hl-replay-wait" height="100%" />
            ) : three ? (
              <Suspense fallback={<Skeleton className="hl-replay-wait" height="100%" />}>
                <Replay3D focus={d.focus} spot={spot!} issueKey={ev?.issueKey ?? d.focus} state={ev?.state ?? 'open'} crew={ev?.kind === 'step_recorded' ? ev.crew ?? 1 : 0} onRoom={setRoom} />
              </Suspense>
            ) : (
              <ol className="hl-thread hl-replay-list" data-testid="replay-list">
                {d.events.map((e, k) => (
                  <li key={k} className={k === i ? 'picked' : undefined} aria-current={k === i ? 'step' : undefined}>
                    <time dateTime={e.at}>{dayTime(e.at, d.timeZone)}</time>
                    <span className="who"><StatusGlyph shape={SHAPE[e.state]} />{e.issueKey}</span>
                    <span className="what"><button type="button" className="hl-link" onClick={() => go(k)}>{e.label}</button></span>
                  </li>
                ))}
              </ol>
            )}
            {three && <Photo ev={ev} />}
            {/* Inside the stage, over the room's floor line: it appears with the room without moving anything below. */}
            {room?.sample && three && <p className="hl-replay-note" data-testid="replay-sample">Sample room layout, drawn for the demo. It is not a scan of this home.</p>}
          </div>
          <p className="hl-replay-caption" aria-live="polite" data-testid="replay-caption">
            {ev && (
              <span className={`hl-replay-state ${ev.state}`} data-testid="replay-state">
                <StatusGlyph shape={SHAPE[ev.state]} />{ev.issueKey} {WORD[ev.state]}
              </span>
            )}
            <span className="text">{d ? caption || 'Nothing is recorded on this punch item yet.' : ''}</span>
          </p>
          <div className="hl-replay-controls">
            <button type="button" className="hl-btn" onClick={toggle} disabled={n < 2} aria-pressed={reduced ? undefined : playing} data-testid="replay-play">{playWord}</button>
            <div className="hl-replay-track">
              <input
                type="range"
                min={0}
                max={Math.max(0, n - 1)}
                step={1}
                value={i}
                disabled={n < 2}
                onChange={(e) => go(Number(e.target.value))}
                aria-label="Time in the repair"
                aria-valuetext={caption}
                data-testid="replay-slider"
              />
              <div className="hl-replay-ticks" aria-hidden="true">
                {d?.events.map((e, k) => <span key={k} className={`${e.state}${k <= i ? ' done' : ''}`} style={{ left: `${n > 1 ? (k / (n - 1)) * 100 : 0}%` }} />)}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
