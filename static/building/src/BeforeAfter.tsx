// Before and after: two photos of one spot stacked, with a handle the person drags left and right (or moves with the
// arrow keys) to show more of either. Photos line up by the pointed spot when both have one. Under it, the phase strip
// steps through the item's photos in order (raise, each step, re-checks); a step with no photo is an empty stop.
// The AI line above it is a suggestion only: QA or the owner decides, and the gate never reads it.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Phase, PhotoCompare, Spot } from '@app/core/compare';
import { alignTarget, placement, verdictWords } from '@app/core/compare';
import { illustrationUrl, isSeedPhoto, seedSampleUrl } from '@app/seed/illustrations';
import { call } from './api';
import './styles/beforeafter.css';

/** Reads a stored photo by its key; the crew portal passes its own reader. */
export type PhotoReader = (photoKey: string) => Promise<string | null>;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const readStored: PhotoReader = (photoKey) => call<{ dataUrl?: string }>('getPhoto', { photoKey }).then((r) => (r.ok && r.data.dataUrl ? r.data.dataUrl : null));

/** A photo's URL: the demo's AI sample (or its drawing) for a seeded key, else the stored photo. null: none. */
export function usePhotoUrl(photoKey: string | undefined, hint?: string, read: PhotoReader = readStored): { url: string | null | undefined; sample: boolean } {
  const [stored, setStored] = useState<{ key: string; url: string | null }>();
  const seed = photoKey && isSeedPhoto(photoKey) ? seedSampleUrl(photoKey, hint) ?? illustrationUrl(hint) : undefined;
  useEffect(() => {
    if (!photoKey || seed) return;
    let live = true;
    read(photoKey).then((url) => live && setStored({ key: photoKey, url }));
    return () => {
      live = false;
    };
  }, [photoKey, seed]);
  if (!photoKey) return { url: null, sample: false };
  if (seed) return { url: seed, sample: true };
  return { url: stored?.key === photoKey ? stored.url : undefined, sample: false };
}

/** One half: a stored or seeded photo by its key, or a photo just taken (src, not saved yet). */
export type Side = { photoKey?: string; src?: string; hint?: string; label: string; spot?: Spot };

function Layer({ side, to, which, read, ring }: { side: Side; to?: Spot; which: 'before' | 'after'; read?: PhotoReader; ring: boolean }) {
  const got = usePhotoUrl(side.src ? undefined : side.photoKey, side.hint, read);
  const url = side.src ?? got.url;
  const sample = !side.src && got.sample;
  const p = placement(side.spot, to);
  return (
    <div className={`hl-ba-layer ${which}`} data-testid={`ba-${which}`} data-sample={sample || undefined}>
      {url ? (
        <img src={url} alt={`${which === 'before' ? 'Before' : 'After'}: ${side.label}`} draggable={false} style={p.scale === 1 ? undefined : { transform: `translate(${p.tx * 100}%, ${p.ty * 100}%) scale(${p.scale})` }} />
      ) : (
        <span className={`hl-ba-none${side.photoKey || side.src ? '' : ' gap'}`} role="img" aria-label={side.photoKey ? 'Loading photo' : side.label}>{side.photoKey ? '' : side.label}</span>
      )}
      {ring && url && p.ring && <span className="hl-ba-ring" aria-hidden="true" style={{ left: `${p.ring.x * 100}%`, top: `${p.ring.y * 100}%` }} />}
    </div>
  );
}

/**
 * The slider. Drag anywhere on the photo (mouse or touch), or focus the handle and use the arrow keys (Home, End,
 * Page Up and Page Down too). split: how much of the frame shows the before photo, 0..100.
 */
/** A label's edge to the handle's middle: the frame inset (8 px), half the handle (22 px) and a little air. */
const TAG_CLEAR = 34;

/** middle: open near the middle so both photos show (the owner's card); only as far right as the ringed defect needs. */
export function CompareSlider({ before, after, read, testid = 'ba-slider', middle }: { before: Side; after: Side; read?: PhotoReader; testid?: string; middle?: boolean }) {
  // A ringed spot on the before photo alone opens the slider on it, so the defect shows first.
  const [split, setSplit] = useState(() => (before.spot && !after.spot ? clamp(Math.round(before.spot.x * 100) + (middle ? 10 : 15), 50, middle ? 70 : 85) : 50));
  const sample = [before, after].some((x) => !x.src && isSeedPhoto(x.photoKey));
  const frame = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const to = before.spot && after.spot ? { x: alignTarget(before.spot.x, after.spot.x), y: alignTarget(before.spot.y, after.spot.y) } : undefined;
  const at = (clientX: number) => {
    const r = frame.current?.getBoundingClientRect();
    if (r && r.width) setSplit(Math.round(clamp(((clientX - r.left) / r.width) * 100, 0, 100)));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    frame.current?.setPointerCapture?.(e.pointerId);
    at(e.clientX);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -20, PageUp: 20 }[e.key];
    if (step !== undefined) setSplit((s) => clamp(s + step, 0, 100));
    else if (e.key === 'Home') setSplit(0);
    else if (e.key === 'End') setSplit(100);
    else return;
    e.preventDefault();
  };
  return (
    <>
    <div
      ref={frame}
      className="hl-ba"
      data-testid={testid}
      data-split={split}
      data-aligned={!!to || undefined}
      onPointerDown={down}
      onPointerMove={(e) => dragging.current && at(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      <Layer side={after} to={to} which="after" read={read} ring={false} />
      {/* The before photo on top, cut at the handle: left of it is before, right of it is after. */}
      <div className="hl-ba-clip" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
        <Layer side={before} to={to} which="before" read={read} ring />
      </div>
      {/* Each label stays on its own side of the handle (live 17 Dec: the divider ran through "Work in progress"). */}
      <span className="hl-ba-tag before" aria-hidden="true" style={{ maxWidth: `calc(${split}% - ${TAG_CLEAR}px)` }} hidden={split < 22}>{before.label}</span>
      <span className="hl-ba-tag after" aria-hidden="true" style={{ maxWidth: `calc(${100 - split}% - ${TAG_CLEAR}px)` }} hidden={split > 78}>{after.label}</span>
      <div
        className="hl-ba-handle"
        role="slider"
        tabIndex={0}
        aria-label="Before and after"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={split}
        aria-valuetext={`${split} percent before, ${100 - split} percent after`}
        aria-orientation="horizontal"
        style={{ left: `${split}%` }}
        onKeyDown={key}
        data-testid={`${testid}-handle`}
      >
        <span className="hl-ba-grip" aria-hidden="true" />
      </div>
    </div>
    {sample && <p className="hl-ba-note" data-testid={`${testid}-sample`}>AI sample photos stand in for site photos in this demo.</p>}
    </>
  );
}

/** The AI check above the slider: always labelled a suggestion; "cannot tell" is said as it is. */
/** Who checked, in one sentence: said under the line, or behind the panel's photos fold (brief). */
export const aiSource = (compare?: PhotoCompare) => (compare?.status !== 'ready' ? '' : compare.sample || compare.model.startsWith('sample') ? 'A stored sample with no model run, and the decision is yours.' : 'Gemma 4 compared the two photos, and the decision is yours.');

export function AiLine({ compare, onCheck, busy, error, brief }: { compare?: PhotoCompare; onCheck?: () => void; busy?: boolean; error?: string | null; /** The label and the sentence only: the caller shows aiSource elsewhere. */ brief?: boolean }) {
  const sample = !!compare && (compare.sample || compare.model.startsWith('sample'));
  const body = !compare
    ? null
    : compare.status === 'pending'
      ? <p data-testid="ba-ai-pending">Checking the photos</p>
      : compare.status === 'error' || !compare.verdict
        ? <p data-testid="ba-ai-error">The AI check could not run. Compare the photos yourself.</p>
        : (
          <p data-testid="ba-ai-line" data-verdict={compare.verdict}>
            <b>{compare.verdict === 'cannot_tell' ? 'Cannot tell' : verdictWords(compare.verdict)}:</b> {compare.sentence}
          </p>
        );
  if (!body && !onCheck) return null;
  return (
    <div className="hl-ba-ai" data-testid="ba-ai" aria-live="polite">
      <span className="hl-ba-ai-label">{sample ? 'AI suggestion, sample' : 'AI suggestion'}</span>
      {body}
      {!brief && compare?.status === 'ready' && <p className="sub">{aiSource(compare)}</p>}
      {error && <p className="sub hl-ba-ai-err" role="alert">{error}</p>}
      {onCheck && <button type="button" className="hl-link" disabled={busy} onClick={onCheck} data-testid="ba-ai-check">{compare?.status === 'ready' ? 'Check again with AI' : 'Check with AI'}</button>}
    </div>
  );
}

const sideOf = (p: Phase): Side => ({ photoKey: p.photoKey, hint: p.hint, label: p.label, ...(p.spot ? { spot: p.spot } : {}) });

/**
 * The journey: the slider on two neighbouring phases, and the strip of stops under it. A stop picks the pair that
 * ends there; the arrow keys on the strip (or a swipe on it) move both sides one phase. "Raise and final" jumps to the
 * first and the last photo. pick: the stop the pair ends at when it opens (default: the last photo).
 */
export function PhaseJourney({ phases, read, pick, startEnds, onPair, testid = 'ba-journey', fold, more }: { phases: Phase[]; read?: PhotoReader; pick?: number; startEnds?: boolean; onPair?: (before: Phase, after: Phase) => void; testid?: string; /** The item panel: the slider alone at first sight; the strip of every photo opens on a tap. */ fold?: boolean; /** Shown with the strip (the panel's note on who checked). */ more?: ReactNode }) {
  const lastShot = phases.reduce((k, p, i) => (p.photoKey ? i : k), phases.length - 1);
  const firstShot = Math.max(0, phases.findIndex((p) => p.photoKey));
  const [end, setEnd] = useState(() => clamp(pick ?? lastShot, 1, Math.max(1, phases.length - 1)));
  const [ends, setEnds] = useState(!!startEnds && firstShot !== lastShot);
  useEffect(() => setEnd(clamp(pick ?? lastShot, 1, Math.max(1, phases.length - 1))), [pick, phases.length]);
  const swipe = useRef<number | null>(null);
  const strip = useRef<HTMLOListElement>(null);
  const before = ends ? phases[firstShot] : phases[end - 1];
  const after = ends ? phases[lastShot] : phases[end];
  useEffect(() => {
    if (before && after) onPair?.(before, after);
  }, [before?.id, after?.id]);
  if (phases.length < 2 || !before || !after) return null;
  const go = (k: number, focus = false) => {
    const n = clamp(k, 1, phases.length - 1);
    setEnds(false);
    setEnd(n);
    if (focus) strip.current?.querySelectorAll<HTMLButtonElement>('button')[n]?.focus();
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    go((ends ? lastShot : end) + d, true);
  };
  const strip_ = (
    <>
      <div className="hl-ba-row">
        <p className="hl-ba-pair" data-testid="ba-pair">{ends ? 'Raise and final photo' : `${end} of ${phases.length - 1}: ${after.label}`}</p>
        {firstShot !== lastShot && <button type="button" className="hl-link" aria-pressed={ends} onClick={() => {
          if (ends) return go(end);
          setEnds(true);
        }} data-testid="ba-ends">Raise and final</button>}
      </div>
      <ol
        ref={strip}
        className="hl-ba-stops"
        aria-label="Photos in order"
        onKeyDown={key}
        onTouchStart={(e) => (swipe.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const x0 = swipe.current;
          const x1 = e.changedTouches[0]?.clientX;
          swipe.current = null;
          if (x0 !== null && x1 !== undefined && Math.abs(x1 - x0) > 40) go(end + (x1 < x0 ? 1 : -1));
        }}
      >
        {phases.map((p, i) => {
          const on = ends ? i === firstShot || i === lastShot : i === end - 1 || i === end;
          return (
            <li key={p.id}>
              <button
                type="button"
                className={`hl-ba-stop${p.photoKey ? '' : ' gap'}${on ? ' on' : ''}`}
                title={p.label}
                aria-label={`${i + 1}. ${p.label}`}
                aria-current={!ends && i === end ? 'step' : undefined}
                tabIndex={i === (ends ? lastShot : end) ? 0 : -1}
                onClick={() => go(Math.max(1, i))}
                data-testid={`ba-stop-${i}`}
              >
                {i + 1}
              </button>
            </li>
          );
        })}
      </ol>
      {more}
    </>
  );
  return (
    <div className="hl-ba-journey" data-testid={testid} data-end={ends ? 'ends' : end}>
      <CompareSlider key={`${before.id}|${after.id}`} before={sideOf(before)} after={sideOf(after)} read={read} />
      {fold ? <details className="hl-ba-all" data-testid="ba-all"><summary>All {phases.filter((p) => p.photoKey).length} photos</summary>{strip_}</details> : strip_}
    </div>
  );
}

type ItemData = { snag: { issueKey: string; state: string }; phases?: Phase[]; compare?: PhotoCompare; viewer?: { persona?: string } | null };

/**
 * The item panel's journey card, with the AI line for the site team. When the latest photo is the final step's or a
 * re-check's and the stored check is about older photos, it asks once (the server runs it once per pair of photos).
 * QA and a witness can ask for the pair on screen; a pair other than raise and final is answered, not stored.
 */
export function ItemBeforeAfter({ data, role }: { data: ItemData; role?: string }) {
  // Where the defect sits: the phone's own spot, else the one stored with the AI check for the same photo.
  const spots = data.compare?.spots;
  const phases = (data.phases ?? []).map((p) => (p.spot ? p : p.photoKey === data.compare?.before && spots?.before ? { ...p, spot: spots.before } : p.photoKey === data.compare?.after && spots?.after ? { ...p, spot: spots.after } : p));
  const shots = phases.filter((p) => p.photoKey);
  const team = data.viewer?.persona === 'developer';
  const first = shots[0];
  const last = shots.at(-1);
  const latest = first && last && first !== last && first.kind === 'raised' ? { before: first, after: last } : undefined;
  const fits = (c?: PhotoCompare) => !!c && !!latest && c.before === latest.before.photoKey && c.after === latest.after.photoKey;
  const id = (x?: { before: Phase; after: Phase }) => (x ? `${x.before.id}|${x.after.id}` : '');
  // The stored check answers raise and final; a check QA asked for on another pair is kept here only.
  const [asked1, setAsked1] = useState<Record<string, PhotoCompare>>({});
  const [pair, setPair] = useState<{ before: Phase; after: Phase } | undefined>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const asked = useRef('');
  const shown = pair ?? latest;
  const compare = asked1[id(shown)] ?? (id(shown) === id(latest) && fits(data.compare) ? data.compare : undefined);
  const run = async (trigger: 'qa' | 'final_step' | 'recheck', which = latest) => {
    if (!which) return;
    setBusy(true);
    setErr(null);
    const own = id(which) !== id(latest);
    const r = await call<PhotoCompare>('compareRepair', { issueKey: data.snag.issueKey, trigger, ...(own ? { before: which.before.id, after: which.after.id } : {}) });
    setBusy(false);
    if (r.ok) setAsked1((m) => ({ ...m, [id(which)]: r.data }));
    else if (trigger === 'qa') setErr(r.error.message);
  };
  // A repair photo arrived (the final step, or a re-check): ask once for this pair; the server never runs it twice.
  useEffect(() => {
    if (!team || !latest || fits(data.compare) || asked1[id(latest)]) return;
    const trigger = latest.after.kind === 'recheck' ? 'recheck' : data.snag.state === 'chain_complete' || data.snag.state === 'signed' || data.snag.state === 'closed' ? 'final_step' : undefined;
    if (!trigger || asked.current === id(latest)) return;
    asked.current = id(latest);
    void run(trigger);
  }, [team, id(latest), data.compare?.at]);
  if (shots.length < 2) return null;
  // The demo's AI sample photos are never sent to the model, so there is nothing to ask for them.
  const canAsk = team && (role === 'qa' || role === 'witness') && !!shown?.before.photoKey && !!shown.after.photoKey && !isSeedPhoto(shown.before.photoKey) && !isSeedPhoto(shown.after.photoKey);
  return (
    <section className="hl-card-box hl-ba-card" data-testid="ba-card" aria-label="Before and after">
      {/* The slider's own tags say before and after: the heading is for screen readers. */}
      <h3 className="hl-sr">Before and after</h3>
      {team && <AiLine brief compare={compare} busy={busy} error={err} onCheck={canAsk ? () => run('qa', shown) : undefined} />}
      <PhaseJourney fold phases={phases} startEnds={!!latest} onPair={(b, a) => { setPair({ before: b, after: a }); setErr(null); }} more={team && aiSource(compare) ? <p className="hl-ba-note" data-testid="ba-ai-source">{aiSource(compare)}</p> : null} />
    </section>
  );
}
