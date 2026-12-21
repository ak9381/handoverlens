// "Watch the repair": one punch item played back over its unit. The timeline comes from the server (getItemReplay,
// or portalReplay in the crew portal); this file holds the controls and the caption only. The model is UnitModel3D
// (the unit's plan, with the item's photos on it) or, for a unit with no plan, Replay3D (the item's room). Each is
// its own lazy chunk, so no screen loads three.js until someone opens a replay.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Replay as ReplayData, ReplayEvent, ReplayState } from '@app/core/replay';
import { parseUnitId, typeFor } from '@app/core/layout';
import { illustrationUrl, isSeedPhoto, seedSampleUrl } from '@app/seed/illustrations';
import { call, useAfterWrite } from './api';
import { dayTime } from './clock';
import { Icon } from './icons';
import { Skeleton, StatusGlyph } from './ui';
import { webglAvailable } from './webgl';
import { PhaseJourney } from './BeforeAfter';
import type { Phase } from '@app/core/compare';
import './styles/replay.css';
import WallSection from './WallSection';
import { hasWall, layerStates, replayWall, wallSteps, wallWords } from './wallLayers';

const Replay3D = lazy(() => import('./Replay3D'));
const WallLayers3D = lazy(() => import('./Replay3D').then((m) => ({ default: m.WallLayers3D })));
const UnitModel3D = lazy(() => import('./UnitModel3D'));

/** One step of the playback, about the time it takes to read the caption once. */
export const REPLAY_STEP_MS = 1200;
const WORD: Record<ReplayState, string> = { open: 'open', fixing: 'being fixed', proven: 'proven' };
const SHAPE = { open: 'open', fixing: 'fixing', proven: 'verified' } as const;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// Under this width the room is too small to read: the replay is a list instead.
const tooNarrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 319px)').matches;

/** One item's replay (by its key, or the crew portal's request), or a whole unit with no item picked yet. */
type Source = { issueKey: string; requestKey?: undefined; unitId?: undefined } | { requestKey: string; issueKey?: undefined; unitId?: undefined } | { unitId: string; issueKey?: string; requestKey?: undefined };

/**
 * The button that opens the replay over the whole page (full screen on a phone), never inside the narrow panel it
 * sits in. Closing it removes the room (and with it the WebGL context) and gives focus back to the button.
 */
export function ReplayButton(props: Source) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => btn.current?.focus());
  };
  return (
    <>
      <button ref={btn} type="button" className="hl-btn hl-replay-open" onClick={() => setOpen(true)} data-testid="replay-open">
        <Icon name="cube" size={16} />Watch the repair
      </button>
      {open &&
        createPortal(
          // Clicks and keys stop here: the portal still bubbles through the panel's React tree (cards, drawers).
          <div className="hl-scrim hl-replay-scrim" onClick={close} onKeyDown={(e) => e.stopPropagation()}>
            <div className="hl-replay-full" role="dialog" aria-modal="true" aria-labelledby="hl-replay-h" onClick={(e) => e.stopPropagation()} data-testid="replay-view">
              <Replay {...props} onClose={close} />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function photoOf(ev: ReplayEvent | undefined): { key: string; src?: string } | undefined {
  if (!ev?.photoKey) return undefined;
  if (!isSeedPhoto(ev.photoKey)) return { key: ev.photoKey };
  return { key: ev.photoKey, src: seedSampleUrl(ev.photoKey, ev.name) ?? illustrationUrl(ev.name) };
}

type Shown = { src: string; alt: string };

/** The photo of an event: a stored photo read once per key, or the demo's labelled sample. requestKey: the crew portal's replay, which reads through its own call. */
export function usePhoto(ev: ReplayEvent | undefined, requestKey?: string): Shown | undefined {
  const p = photoOf(ev);
  const [stored, setStored] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!p || p.src || p.key in stored) return;
    let live = true;
    (requestKey !== undefined ? call<{ dataUrl?: string }>('portalPhoto', { photoKey: p.key, requestKey }) : call<{ dataUrl?: string }>('getPhoto', { photoKey: p.key })).then((r) => live && setStored((s) => ({ ...s, [p.key]: r.ok && r.data.dataUrl ? r.data.dataUrl : null })));
    return () => {
      live = false;
    };
  }, [p?.key]);
  const src = p?.src ?? (p ? stored[p.key] : undefined);
  if (!p || !src) return undefined;
  const alt = `Photo of ${ev?.stepNo ? `step ${ev.stepNo}` : ev?.issueKey ?? ''}${ev?.name ? `: ${ev.name}` : ''}`.trim();
  return { src, alt };
}

/** The photo full size, over the page. */
function PhotoDialog({ photo, onClose }: { photo: Shown; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dlg.current?.showModal?.();
  }, []);
  return (
    <dialog ref={dlg} className="hl-replay-dialog" onClose={onClose} data-testid="replay-photo-big">
      <img src={photo.src} alt={photo.alt} />
      <button type="button" className="hl-btn" onClick={() => dlg.current?.close()} autoFocus>Close the photo</button>
    </dialog>
  );
}

/** The step photo beside the room (the room replay, when the unit has no plan). */
function Photo({ ev, requestKey }: { ev: ReplayEvent | undefined; requestKey?: string }) {
  const p = usePhoto(ev, requestKey);
  const [big, setBig] = useState(false);
  if (!p) return null;
  return (
    <>
      <button type="button" className="hl-replay-photo" onClick={() => setBig(true)} data-testid="replay-photo" aria-label={`Open the ${p.alt.toLowerCase()}`}>
        <img src={p.src} alt="" />
      </button>
      {big && <PhotoDialog photo={p} onClose={() => setBig(false)} />}
    </>
  );
}

/**
 * The chain's photos in order as phases (raise, steps, re-checks, a comeback's raise), for the before and after slider.
 * An owner's events carry no step names, so their labels stay roles and numbers.
 */
export function replayPhases(events: ReplayEvent[]): { phases: Phase[]; at: number[] } {
  const phases: Phase[] = [];
  const at: number[] = [];
  events.forEach((e, k) => {
    // A recorded step with no photo is an empty stop: the gap shows, it is never skipped.
    if (!e.photoKey && e.kind !== 'step_recorded') return;
    const label = !e.photoKey ? `No photo for ${e.issueKey} step ${e.stepNo}` : e.stepNo ? `${e.issueKey} step ${e.stepNo}${e.name ? `: ${e.name}` : ''}` : e.kind === 'came_back' ? `${e.issueKey} came back` : e.kind === 'rechecked' ? `${e.issueKey} re-check` : `${e.issueKey} reported`;
    phases.push({ id: `ev-${k}`, kind: e.kind === 'rechecked' ? 'recheck' : e.stepNo ? 'step' : 'raised', label, ...(e.photoKey ? { photoKey: e.photoKey } : {}), at: e.at, ...(e.name ? { hint: e.name } : {}), ...(e.stepNo ? { stepNo: e.stepNo } : {}) });
    at.push(k);
  });
  return { phases, at };
}

/** The before and after journey over the replay, opened on the pair that ends at the event on screen. */
function BeforeAfterDialog({ events, i, onClose, requestKey }: { events: ReplayEvent[]; i: number; onClose: () => void; requestKey?: string }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dlg.current?.showModal?.();
  }, []);
  const { phases, at } = replayPhases(events);
  const upTo = at.filter((k) => k <= i).length - 1;
  return (
    <dialog ref={dlg} className="hl-ba-dialog" onClose={onClose} aria-labelledby="hl-ba-h" data-testid="replay-ba">
      <h3 id="hl-ba-h">Before and after</h3>
      <PhaseJourney phases={phases} pick={Math.max(1, upTo)} read={requestKey !== undefined ? (photoKey) => call<{ dataUrl?: string }>('portalPhoto', { photoKey, requestKey }).then((r) => (r.ok && r.data.dataUrl ? r.data.dataUrl : null)) : undefined} />
      <button type="button" className="hl-btn" onClick={() => dlg.current?.close()} autoFocus>Close</button>
    </dialog>
  );
}

/** The unit view's extras: buttons beside Close, a card under the caption, and which item is picked. */
export type ReplayExtras = { actions?: ReactNode; card?: ReactNode; onItem?: (issueKey: string | undefined) => void; /** The sheet's proof strip: the item's events, the one on screen, and a way to move there. */ onTimeline?: (t: Timeline | null) => void };
export type Timeline = { events: ReplayEvent[]; i: number; go: (k: number) => void };

export default function Replay({ onClose, actions, card, onItem, onTimeline, ...src }: Source & ReplayExtras & { onClose: () => void }) {
  const [d, setD] = useState<ReplayData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [room, setRoom] = useState<{ sample: boolean } | null>(null);
  const [three] = useState(() => webglAvailable() && !tooNarrow());
  // A phone keeps one WebGL context: the wall beside the room is the drawing in section there, not a second canvas.
  const [wall3d] = useState(() => three && !(typeof matchMedia === 'function' && matchMedia('(max-width: 520px)').matches));
  const [reduced] = useState(reducedMotion);
  // The item being replayed: the one it opened on, or the marker tapped on the unit model.
  const [pick, setPick] = useState(src.issueKey);
  useEffect(() => setPick(src.issueKey), [src.issueKey]);
  useEffect(() => onItem?.(pick), [pick]);
  const root = useRef<HTMLElement>(null);
  // The whole unit's markers read again after a write on this page (a punch item raised on its plan).
  const [reread, setReread] = useState(0);
  useAfterWrite(() => !pick && src.unitId && setReread((n) => n + 1));

  useEffect(() => {
    let live = true;
    const r =
      src.requestKey !== undefined
        ? call<ReplayData>('portalReplay', { requestKey: src.requestKey })
        : pick
          ? call<ReplayData>('getItemReplay', { issueKey: pick })
          : call<{ unitId: string; items: ReplayData['items'] }>('getUnitItems', { unitId: src.unitId }).then((x) => (x.ok ? { ok: true as const, data: { focus: '', unitId: x.data.unitId, room: '', spots: [], events: [], items: x.data.items } } : x));
    r.then((x) => {
      if (!live) return;
      if (x.ok) {
        setD(x.data);
        // A closed item opens at its latest event (signed); an open one at its start, ready to play.
        setI(x.data.focus && x.data.events.at(-1)?.kind === 'signed' ? x.data.events.length - 1 : 0);
        setPlaying(false);
      } else setErr(x.error.message);
    });
    return () => {
      live = false;
    };
  }, [pick, src.requestKey, src.unitId, reread]);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    // The model's code loads while the timeline is read, not after it.
    if (three) void import('./UnitModel3D');
  }, []);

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
  useEffect(() => onTimeline?.(d && d.focus ? { events: d.events, i, go } : null), [d, i]);
  const onKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Escape' && !t.closest('dialog')) return onClose();
    if (e.key !== ' ' || t.tagName === 'BUTTON' || t.closest('dialog')) return;
    e.preventDefault();
    toggle();
  };

  const ev = d?.events[i];
  // The unit's own plan as a model when it has one; else the item's room (its scan, or the labelled sample room).
  const plan = d?.items && three ? typeFor(d.unitId) : undefined;
  // Each item on the chain as it stood at this moment (not raised yet: no marker), and the last photo up to now.
  const states = useMemo(() => {
    const out: Record<string, ReplayState | null> = {};
    for (const s of d?.spots ?? []) out[s.issueKey] = null;
    d?.events.slice(0, i + 1).forEach((e) => (out[e.issueKey] = e.state));
    return out;
  }, [d, i]);
  const photoEv = d?.events.slice(0, i + 1).reverse().find((e) => e.photoKey);
  const modelPhoto = usePhoto(plan ? photoEv : undefined, src.requestKey);
  const [big, setBig] = useState(false);
  const [ba, setBa] = useState(false);
  // The comeback and the end of the story (signed, or the last event) offer the photos side by side.
  const shots = d ? d.events.filter((e) => e.photoKey).length : 0;
  const baHere = !!ev && shots >= 2 && (ev.kind === 'came_back' || ev.kind === 'signed' || i === n - 1);
  const spot = d && ev ? d.spots.find((s) => s.issueKey === ev.issueKey) ?? d.spots[0] : undefined;
  const caption = ev ? `${dayTime(ev.at, d?.timeZone)}. ${ev.label}` : '';
  // A tapped item on this chain jumps the replay to where that item starts (a comeback to "Came back as").
  // Any other item is replayed in its place, except in the crew portal, which replays its own item only.
  const onPick = (k: string) => {
    const at = d?.events.findIndex((e) => e.issueKey === k) ?? -1;
    if (at >= 0) go(at);
    else if (src.requestKey === undefined) setPick(k);
  };
  // The item's procedure, read once: a waterproofing repair plays its wall coming back together beside the room. The
  // crew portal and an owner read no procedure, so they get no wall.
  const [proc, setProc] = useState<string | undefined>();
  useEffect(() => {
    setProc(undefined);
    if (!d?.focus || src.requestKey !== undefined) return;
    let live = true;
    call<{ procedure?: { procedureId: string } }>('getSnagChain', { issueKey: d.focus }).then((r) => live && setProc(r.ok ? r.data.procedure?.procedureId : undefined));
    return () => {
      live = false;
    };
  }, [d?.focus, src.requestKey]);
  const wallKey = proc && hasWall(proc) && d?.focus ? (ev?.issueKey ?? d.focus) : undefined;
  const wall = useMemo(() => (wallKey && d ? replayWall(d.events, i, wallKey) : null), [d, i, wallKey]);
  const flat = parseUnitId(d?.unitId ?? src.unitId ?? '')?.flat;
  const playWord = reduced ? 'Next event' : playing ? 'Pause' : i >= n - 1 && n > 1 ? 'Play again' : 'Play';

  return (
    <section ref={root} tabIndex={-1} className="hl-replay" aria-labelledby="hl-replay-h" onKeyDown={onKey} data-testid="replay" data-state={ev?.state ?? 'open'} data-index={i} data-mode={plan ? 'unit' : three ? '3d' : 'list'}>
      <div className="hl-replay-head">
        <h3 id="hl-replay-h">{d && !d.focus ? `Unit ${flat ?? d.unitId}` : `Watch the repair${d ? ` of ${d.focus}` : ''}`}</h3>
        {actions}
        <button type="button" className="hl-btn subtle" onClick={onClose} data-testid="replay-close">Close</button>
      </div>
      {err ? (
        <p className="hl-err-inline" role="alert"><Icon name="warning" size={14} />{err}</p>
      ) : (
        <>
          <div className="hl-replay-stage">
            {!d ? (
              <Skeleton className="hl-replay-wait" height="100%" />
            ) : plan ? (
              <Suspense fallback={<Skeleton className="hl-replay-wait" height="100%" />}>
                <UnitModel3D type={plan} items={d.items!} states={states} current={ev?.issueKey ?? d.focus} crew={ev?.kind === 'step_recorded' ? ev.crew ?? 1 : 0} photo={modelPhoto} playing={playing} reduced={reduced} onPhoto={() => setBig(true)} onPick={onPick} started={i > 0 || playing} />
              </Suspense>
            ) : !d.focus ? (
              <ul className="hl-replay-pick" data-testid="replay-pick">
                {(d.items ?? []).map((it) => (
                  <li key={it.issueKey}>
                    <button type="button" className="hl-link" onClick={() => setPick(it.issueKey)}><StatusGlyph shape={SHAPE[it.state]} />{it.issueKey}, {it.room}</button>
                  </li>
                ))}
              </ul>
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
            {three && !plan && <Photo ev={ev} requestKey={src.requestKey} />}
            {plan && modelPhoto && (
              <button type="button" className="hl-btn hl-replay-photo-key" onClick={() => setBig(true)} data-testid="replay-photo" aria-label={`Open the ${modelPhoto.alt.charAt(0).toLowerCase()}${modelPhoto.alt.slice(1)}`}>
                Open the photo
              </button>
            )}
            {big && modelPhoto && <PhotoDialog photo={modelPhoto} onClose={() => setBig(false)} />}
            {/* The wall taken apart beside the room: each proven step slides back in as the replay plays it. */}
            {wall && proc && (
              <div className="hl-replay-wall" data-testid="replay-wall" data-current={wall.current} data-proven={wall.proven.join(',')} data-mode={wall3d ? '3d' : 'drawing'}>
                {wall3d ? (
                  <div role="img" aria-label={`The wall in section. ${wallWords(layerStates(proc, wall.current, wall.proven))}`} className="hl-replay-wall-3d">
                    <Suspense fallback={null}>
                      {/* shortcut: only the demo's seeded photos texture a frame; a photo taken on site shows the frame proven without it. Upgrade by reading getPhoto per step. */}
                      <WallLayers3D steps={wallSteps(proc)} current={wall.current} proven={wall.proven} photos={Object.fromEntries(Object.entries(wall.photos).map(([n, e]) => [n, photoOf(e)?.src]))} reduced={reduced} />
                    </Suspense>
                  </div>
                ) : (
                  <WallSection procedureId={proc} current={wall.current} proven={wall.proven} />
                )}
              </div>
            )}
            {/* Inside the stage, over the room's floor line: it appears with the room without moving anything below. */}
          </div>
          <p className="hl-replay-caption" aria-live="polite" data-testid="replay-caption">
            {ev && (
              <span className={`hl-replay-state ${ev.state}`} data-testid="replay-state">
                <StatusGlyph shape={SHAPE[ev.state]} />{ev.issueKey} {WORD[ev.state]}
              </span>
            )}
            <span className="text">{d ? caption || (d.focus ? 'Nothing is recorded on this punch item yet.' : d.items?.length ? (plan ? 'Tap a marker to watch its repair.' : 'Pick a punch item to watch its repair.') : 'No punch items in this unit yet.') : ''}</span>
          </p>
          {/* The row keeps its place for the whole replay, so the button showing at the end moves nothing. */}
          {shots >= 2 && (
            <div className="hl-row hl-replay-ba" style={baHere ? undefined : { visibility: 'hidden' }} aria-hidden={baHere ? undefined : true}>
              <button type="button" className="hl-btn" tabIndex={baHere ? undefined : -1} onClick={() => { setPlaying(false); setBa(true); }} data-testid="replay-ba-open">Before and after</button>
            </div>
          )}
          {ba && d && <BeforeAfterDialog events={d.events} i={i} onClose={() => setBa(false)} requestKey={src.requestKey} />}
          {card}
          {/* The whole unit with nothing picked has nothing to play: the controls come with a picked item. */}
          <div className="hl-replay-controls" hidden={!!d && !d.focus}>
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
