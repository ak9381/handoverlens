// One unit: its rooms (the demo's to-scale plan, or a room grid for any property) and its punch items.
// Raising is a walk: pick a room, photo first, a few words, trade, "Raise and next". The room stays picked.
// When the unit's type has a plan image, the walk is on the drawing: tap the spot, then pick the room.
// On a phone a tap opens the camera straight away: tap, photo, room, an optional spoken note, Raise and next.
import { useEffect, useRef, useState } from 'react';
import { FLAT_TYPES, parseUnitId, FLAT_SLOTS, TOWER, type FlatType } from '@app/core/layout';
import { DISCIPLINES, type Discipline } from '@app/core/types';
import { roomAt } from '@app/core/property';
import { demoPlanBoxes } from '@app/seed/demoPlan';
import { guessDiscipline, TRADE_NAMES } from '@app/core/scope';
import { laneFor } from '@app/core/gate';
import { statusWord } from '@app/core/state';
import { HoldTag, Skeleton, StatusGlyph, statusShape, type StatusShape } from './ui';
import { spreadPins } from './pinSpread';
import { Icon } from './icons';
import { MiniRail } from './viz';
import RowThumb from './Rows';
import './styles/plantile.css';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call } from './api';
import { BUCKET_LABEL, type Bucket } from './colors';
import { cropAround, preparePhoto } from './photo';
import LookWatch, { PinPhoto, readLook, type Pin } from './LookWatch';
import { newSendId, sendOrKeep } from './outbox';
import OutboxLine from './OutboxLine';
import type { PhotoLook } from '@app/core/look';
import { pinOnImage, usePlanLoad } from './PlanImage';
import QaWalk from './QaWalk';
import { speechApi } from './speech';
import type { WalkView } from '@app/service/qaWalk';

type Draft = { room: string; x: number; y: number; onPlan?: boolean; pick?: boolean };
type Props = { unit: PlanUnit; view: PlanView; role?: string; selectedSnag: string | null; onPickSnag: (k: string) => void; onClose: () => void; onCreated: (key: string) => void; onActAsQa?: () => Promise<void>; onModel?: () => void };

/** One punch item as the plan shows it: a tile of its photo, hold tag, step rail and a status square; the sentence shows on focus or hover. */
export function SnagLines({ s, view }: { s: PlanUnit['snags'][number]; view: PlanView }) {
  const who = s.woId ? view.workorders.find((w) => w.woId === s.woId)?.contractorName : 'Needs a contractor';
  return (
    <>
      <RowThumb photo={s.photo} size={56} />
      <span className="top">
        <HoldTag issueKey={s.issueKey} proven={s.bucket === 'verified'} />
        <StatusGlyph shape={statusShape(s.state)} />
        <span className="hl-sr">{statusWord(s.state)}</span>
      </span>
      {s.rail && <MiniRail kinds={s.rail} label={`${s.rail.filter((k) => k === 'done').length} of ${s.rail.length} steps proven`} />}
      <span className="words"><b>{s.room}:</b> {s.rawText} <span className="who">{who}, {s.bucket === 'verified' ? 'proven' : `waiting on ${s.waitingOn}`}</span></span>
    </>
  );
}
// The one trade name per discipline, shared with the server (HVAC, never Mechanical).
const TRADE = TRADE_NAMES;

/** A touch screen: a tap on the plan opens the camera in the same gesture (no extra screen). */
const touch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

/** "Say it": one spoken sentence goes into the words field. */
function VoiceNote({ onText }: { onText: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const rec = useRef<InstanceType<NonNullable<ReturnType<typeof speechApi>>> | null>(null);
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
    <button type="button" className={`hl-btn hl-plan-voice${on ? ' primary' : ''}`} data-variant={(on) ? 'primary' : undefined} data-testid="walk-voice" aria-pressed={on} aria-label="Say what's wrong" onClick={toggle}>
      {on ? 'Listening…' : 'Say it'}
    </button>
  );
}

/** Rooms laid out as a grid of equal tiles when there is no drawing. */
function autoType(rooms: string[]): FlatType {
  const cols = Math.max(2, Math.ceil(Math.sqrt(rooms.length)));
  const rows = Math.ceil(rooms.length / cols);
  const last = rooms.length - 1;
  return { typeId: 'auto', label: 'Rooms', bhk: '', w: cols * 4, d: rows * 3, carpetSqm: 0, rooms: rooms.map((room, i) => ({ room, x: (i % cols) * 4, y: Math.floor(i / cols) * 3, w: i === last ? (cols - (i % cols)) * 4 : 4, h: 3 })) };
}

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const BUCKETS: Bucket[] = ['open', 'fixing', 'verified'];
const isWet = (room: string) => /bath|kitchen|laundry/i.test(room);

/**
 * Doors and windows on a drawn plan, in plan metres, for any unit type whose geometry has them (src/core/layout.ts or
 * a builder's own layout). A door is a gap in an inner wall at (x, y), along 'h' (a wall running left to right) or 'v',
 * with its swing; a window is a double line on the outer wall. Optional: a type without them draws walls only.
 */
export type PlanDoor = { x: number; y: number; o: 'h' | 'v'; w?: number };
export type PlanWindow = { x: number; y: number; w: number; o?: 'h' | 'v' };
type Openings = { doors?: PlanDoor[]; windows?: PlanWindow[] };

function PlanOpenings({ t }: { t: FlatType & Openings }) {
  if (!t.doors?.length && !t.windows?.length) return null;
  // One stroke width in plan metres: about 1.5 px on a 460 px plan, whatever the unit's size.
  const sw = Math.max(t.w, t.d) / 300;
  return (
    <svg className="hl-plan-openings" viewBox={`0 0 ${t.w} ${t.d}`} aria-hidden="true" focusable="false">
      {(t.doors ?? []).map((d, i) => {
        const len = d.w ?? 0.9;
        return d.o === 'h' ? (
          <g key={`d${i}`}>
            <rect className="gap" x={d.x} y={d.y - sw * 2} width={len} height={sw * 4} />
            <path className="swing" strokeWidth={sw} d={`M${d.x} ${d.y} L${d.x} ${d.y + len} A${len} ${len} 0 0 0 ${d.x + len} ${d.y}`} />
          </g>
        ) : (
          <g key={`d${i}`}>
            <rect className="gap" x={d.x - sw * 2} y={d.y} width={sw * 4} height={len} />
            <path className="swing" strokeWidth={sw} d={`M${d.x} ${d.y} L${d.x + len} ${d.y} A${len} ${len} 0 0 1 ${d.x} ${d.y + len}`} />
          </g>
        );
      })}
      {(t.windows ?? []).map((w, i) => (w.o === 'v' ? (
        <g key={`w${i}`}>
          <rect className="win" strokeWidth={sw} x={w.x - sw * 2.5} y={w.y} width={sw * 5} height={w.w} />
          <line className="win-line" strokeWidth={sw} x1={w.x} y1={w.y} x2={w.x} y2={w.y + w.w} />
        </g>
      ) : (
        <g key={`w${i}`}>
          <rect className="win" strokeWidth={sw} x={w.x} y={w.y - sw * 2.5} width={w.w} height={sw * 5} />
          <line className="win-line" strokeWidth={sw} x1={w.x} y1={w.y} x2={w.x + w.w} y2={w.y} />
        </g>
      )))}
    </svg>
  );
}

/** A pin: the row's number in the state colour, with the shape the status chip uses, so it is never colour alone. */
function PinBody({ n, shape }: { n: number; shape: StatusShape }) {
  return (
    <>
      <span>{n}</span>
      <i className="hl-pin-mark"><StatusGlyph shape={shape} /></i>
    </>
  );
}

export default function FlatPlan({ unit, view, role, selectedSnag, onPickSnag, onClose, onCreated, onActAsQa, onModel }: Props) {
  const p = !view.property ? parseUnitId(unit.unitId) : null;
  const slot = p && FLAT_SLOTS.find((s) => s.suffix === p.suffix);
  const demoType = slot ? FLAT_TYPES[slot.typeId] : undefined;
  const t = demoType ?? autoType(unit.rooms);
  const planRef = view.plans?.[unit.typeId];
  const plan = usePlanLoad(unit.typeId, planRef);
  // A plan image that will not load falls back to the rooms, so the unit can still be walked.
  const onImage = planRef && !plan.failed ? planRef : undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState('');
  const [disc, setDisc] = useState<Discipline | ''>('');
  const [photo, setPhoto] = useState<string | null>(null);
  // The full photo for crop.jpg (the 640 px one is the raise photo), and where it was tapped.
  const [orig, setOrig] = useState<File | null>(null);
  const [spot, setSpot] = useState<Pin | null>(null);
  // The last raise whose photo is being read: "What we see" under the toast.
  const [watch, setWatch] = useState<string | null>(null);
  const [urgent, setUrgent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastWarn, setToastWarn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const raiseCard = useRef<HTMLElement>(null);
  const raiseBtn = useRef<HTMLButtonElement>(null);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const building = view.property?.buildings.find((b) => b.id === unit.tower)?.name ?? TOWER.name;
  const inRoom = draft?.room ? unit.snags.filter((s) => s.room === draft.room && s.bucket !== 'verified') : [];
  const lane = disc ? laneFor(disc, text) : undefined;
  const home = view.property?.kind === 'home';
  const title = unit.typeId === 'common' || home || view.property?.kind === 'homes' ? unit.flat : `Unit ${unit.flat}`;
  const where = [demoType ? `${t.label}, ${t.bhk}` : '', home ? '' : building, home ? '' : unit.floor === 0 ? 'Common areas' : `Floor ${unit.floor}`].filter(Boolean).join(', ');
  const drafting = !!draft;
  // The QA walk (M1): its last finish on the unit's details, and the walk itself in place of the plan while it runs.
  const [walking, setWalking] = useState(false);
  const [walked, setWalked] = useState<WalkView['last']>();
  useEffect(() => {
    let live = true;
    if (!walking) call<WalkView>('getQaWalk', { unitId: unit.unitId }).then((r) => { if (live && r.ok) setWalked(r.data.last); });
    return () => { live = false; };
  }, [unit.unitId, walking]);

  // Focus moves into the plan when it opens and goes back to where it came from (or the unit's row) when it closes.
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      const back = from && from !== document.body && from.isConnected ? from : document.querySelector<HTMLElement>("table.hl-flats tr[aria-selected='true'] .hl-unit");
      back?.focus({ preventScroll: true });
    };
  }, []);

  // Escape closes the raise card first, then the plan. Keys pressed in another dialog or menu are left alone.
  const esc = useRef<() => void>(() => {});
  esc.current = () => (draft ? setDraft(null) : onClose());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const at = e.target as HTMLElement | null;
      if (at && at !== document.body && !dialog.current?.contains(at)) return;
      e.preventDefault();
      esc.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // The raise card takes focus when it opens; the raise button takes it back when the card closes.
  const wasDrafting = useRef(false);
  useEffect(() => {
    if (drafting && !wasDrafting.current) raiseCard.current?.focus({ preventScroll: true });
    if (!drafting && wasDrafting.current && (document.activeElement === document.body || dialog.current?.contains(document.activeElement))) raiseBtn.current?.focus({ preventScroll: true });
    wasDrafting.current = drafting;
  }, [drafting]);

  /** Tab stays inside the plan while it is the only thing open. With a punch item open beside it, Tab can reach the drawer. */
  const trap = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || selectedSnag) return;
    const stops = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === e.currentTarget)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const raise = async () => {
    if (!draft?.room || !disc) return false;
    setBusy(true);
    setErr(null);
    const at = spot ?? { x: 0.5, y: 0.5 };
    const crop = photo ? await cropAround(orig ?? photo, at.x, at.y) : undefined;
    const payload = { unitId: unit.unitId, room: draft.room, discipline: disc, rawText: text, pinX: draft.x, pinY: draft.y, ...(draft.onPlan ? { onPlan: true } : {}), urgent, ...(photo ? { dataUrl: photo, pointX: at.x, pointY: at.y } : {}), ...(crop ? { cropDataUrl: crop } : {}), clientId: newSendId() };
    const sent = await sendOrKeep<{ issueKey: string; woId: string; lane: string; contractor?: string; due?: string; planFrom?: string; look?: boolean }>('walk-plan', 'raiseCapture', payload, `${draft.room}, ${text.slice(0, 40)}`);
    setBusy(false);
    // Kept: no toast; the outbox line under the card says once that it waits.
    if (sent.kept) setToast(null);
    const r = sent.kept ? ({ ok: true, data: null } as const) : sent.r;
    if (!r.ok) {
      setErr(r.error.message);
      return false;
    }
    // No contractor yet is a job for the user, so it reads as a warning, not a success.
    if (r.data) setWatch(r.data.look ? r.data.issueKey : null);
    if (r.data) setToastWarn(!r.data.contractor);
    if (r.data) setToast(r.data.contractor ? `${r.data.issueKey} went to ${r.data.contractor}, ${r.data.lane === 'quick' ? 'quick fix' : r.data.planFrom ? `plan ready from ${(r.data as { planName?: string }).planName ?? r.data.planFrom}` : 'full procedure'}${r.data.due ? `, ${r.data.due}` : ''}` : `${r.data.issueKey} raised. No ${TRADE[disc].toLowerCase()} contractor yet: add one in Settings.`);
    // Stay in the room for the next photo; the next pin goes beside this one, not on top of it.
    const step = draft.onPlan ? 0.06 : 0.25;
    setDraft({ ...draft, x: draft.x + step > 0.9 ? step : draft.x + step, y: draft.x + step > 0.9 ? Math.min(0.85, draft.y + (draft.onPlan ? 0.04 : 0.2)) : draft.y });
    setText('');
    setPhoto(null);
    setOrig(null);
    setSpot(null);
    setDisc('');
    setUrgent(false);
    if (r.data) onCreated(r.data.issueKey);
    return true;
  };
  // Done with words or a photo still in the card raises it first: leaving never drops a punch item without a word.
  const done = async () => {
    if (text.trim() || photo) {
      if (missing) return setErr(`${missing} to raise this one, or clear the words to leave without raising it.`);
      if (!(await raise())) return;
    }
    setDraft(null);
  };

  /** A tap on a room or on the drawing starts a new punch item there (QA only; demo mode offers to play QA). */
  const startAt = (at: Draft) => {
    if (role !== 'qa') {
      if (!onActAsQa) return setHint('Only the site engineer raises punch items.');
      return void onActAsQa().then(() => { setHint(null); setDraft(at); });
    }
    setHint(null);
    setToast(null);
    setDraft(at);
    // Phone: the camera opens in the same tap, so the walk is tap, photo, room, Raise and next.
    if (touch() && !photo) file.current?.click();
  };
  const onWords = (v: string) => {
    setText(v);
    if (v.length > 4) setDisc(guessDiscipline(v));
  };
  const missing = !draft?.room ? 'Pick the room' : text.trim().length < 5 ? 'Add a few words' : !disc ? 'Pick a trade' : '';
  const pinProps = (s: PlanUnit['snags'][number]) => ({
    className: `hl-pin ${s.bucket}${hot === s.issueKey ? ' hot' : ''}`,
    'aria-pressed': selectedSnag === s.issueKey,
    'aria-label': `${s.issueKey} ${statusWord(s.state)}`,
    title: `${s.issueKey}: ${s.rawText}`,
    'data-testid': `pin-${s.issueKey}`,
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); onPickSnag(s.issueKey); },
    onMouseEnter: () => setHot(s.issueKey),
    onMouseLeave: () => setHot(null),
  });

  return (
    <div ref={dialog} tabIndex={-1} className={`hl-plan${drafting ? ' drafting' : ''}`} role="dialog" aria-modal={selectedSnag ? undefined : true} aria-label={`Unit ${unit.flat}`} data-testid="flat-plan" onClick={(e) => e.stopPropagation()} onKeyDown={trap}>
      <header className="hl-plan-head">
        <h1>{title}</h1>
        {where && <p className="meta">{where}</p>}
        <p className="hl-plan-counts">{unit.openSnags} open, {unit.fixingSnags} being fixed, {unit.verifiedSnags} proven</p>
        {walked && <p className="hl-plan-walked" data-testid="unit-walked">The site engineer walked it {new Date(walked.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, {walked.byName}: {walked.pass} passed, {walked.fail} failed.</p>}
        {onModel && <button type="button" className="hl-btn hl-plan-3d" onClick={onModel} data-testid="plan-3d">3D view</button>}
        <button type="button" className="close" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>
      </header>
      {walking ? (
        <div className="hl-plan-body hl-plan-walking"><QaWalk unitId={unit.unitId} onClose={() => setWalking(false)} onRaised={onCreated} /></div>
      ) : (
      <div className="hl-plan-body">
        <div className="hl-plan-stage">
          {plan.failed && <div className="hl-msg warning" role="status">The plan image did not load. These are the rooms from your room list.</div>}
          {onImage ? (
            <div className="hl-planwrap" data-testid="plan-walk">
              {plan.src ? (
                <span className="hl-planimg tap">
                  <img
                    src={plan.src}
                    alt={`Plan of unit ${unit.flat}`}
                    data-testid="plan-image"
                    onClick={(e) => {
                      const box = e.currentTarget.getBoundingClientRect();
                      const x = (e.clientX - box.left) / box.width;
                      const y = (e.clientY - box.top) / box.height;
                      // The room whose box is under the tap: the rooms placed on this plan, or the demo drawing's own rooms.
                      const boxes = view.property?.layouts.find((l) => l.id === unit.typeId)?.boxes ?? (onImage.illustration ? demoPlanBoxes(unit.typeId as 'A' | 'B') : undefined);
                      startAt({ room: roomAt(boxes, x, y) ?? (draft?.onPlan ? draft.room : ''), x, y, onPlan: true });
                    }}
                  />
                  {(() => {
                    // Close pins are drawn apart; the stored positions stay as dropped.
                    const at = unit.snags.map((s) => pinOnImage(s, onImage.illustration, unit.typeId) ?? null);
                    const box = { x0: 0.02, y0: 0.02, x1: 0.98, y1: 0.98 };
                    const spread = spreadPins(at.filter((p) => p !== null).map((p) => ({ ...p, box })), 0.09);
                    let k = 0;
                    return at.map((p) => (p ? spread[k++] : null));
                  })().map((at, i) => {
                    const s = unit.snags[i];
                    if (!at) return null;
                    return (
                      <button key={s.issueKey} type="button" {...pinProps(s)} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
                        <PinBody n={i + 1} shape={statusShape(s.state)} />
                      </button>
                    );
                  })}
                  {draft?.onPlan && <span className="hl-pin draft" data-testid="plan-draft-pin" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}><span>+</span></span>}
                </span>
              ) : (
                <div className="hl-plan-wait" role="status" aria-label="Loading the plan"><Skeleton height="100%" /></div>
              )}
            </div>
          ) : (
            <figure className="hl-planfig">
              <div className="hl-planbox" data-testid={demoType ? 'demo-plan' : 'generated-plan'} style={{ aspectRatio: `${t.w} / ${t.d}`, width: `min(100%, calc(var(--hl-plan-h) * ${(t.w / t.d).toFixed(4)}))` }}>
                {t.rooms.map((r) => (
                  <div
                    key={r.room}
                    className={`hl-room ${r.room === 'Balcony' ? 'balcony' : isWet(r.room) ? 'wet' : 'dry'}`}
                    style={{ left: pct(r.x, t.w), top: pct(r.y, t.d), width: pct(r.w, t.w), height: pct(r.h, t.d) }}
                    data-room={r.room}
                    role="button"
                    tabIndex={0}
                    aria-pressed={draft?.room === r.room}
                    onClick={(e) => {
                      const box = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                      startAt({ room: r.room, x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      startAt({ room: r.room, x: 0.5, y: 0.5 });
                    }}
                  >
                    <span className="name">
                      {r.room}
                      {demoType && <span className="dim">{(r.w * 3.281).toFixed(0)} × {(r.h * 3.281).toFixed(0)} ft</span>}
                    </span>
                  </div>
                ))}
                <PlanOpenings t={t as FlatType & Openings} />
                {(() => {
                  // Close pins are drawn apart (each kept in its room); the stored positions stay as dropped.
                  const at = unit.snags.map((s) => {
                    const r = t.rooms.find((x) => x.room === s.room);
                    if (!r) return null;
                    const m = Math.min(r.w, r.h) * 0.08;
                    return { x: r.x + r.w * (s.pinX ?? 0.5), y: r.y + r.h * (s.pinY ?? 0.5), box: { x0: r.x + m, y0: r.y + m, x1: r.x + r.w - m, y1: r.y + r.h - m } };
                  });
                  const spread = spreadPins(at.filter((p) => p !== null), 0.1 * Math.max(t.w, t.d));
                  let k = 0;
                  return at.map((p) => (p ? spread[k++] : null));
                })().map((p, i) => {
                  const s = unit.snags[i];
                  if (!p) return null;
                  return (
                    <button key={s.issueKey} type="button" {...pinProps(s)} style={{ left: pct(p.x, t.w), top: pct(p.y, t.d) }}>
                      <PinBody n={i + 1} shape={statusShape(s.state)} />
                    </button>
                  );
                })}
                {draft && (() => {
                  const r = !draft.onPlan && t.rooms.find((x) => x.room === draft.room);
                  if (!r) return null;
                  return <span className="hl-pin draft" style={{ left: pct(r.x + r.w * draft.x, t.w), top: pct(r.y + r.h * draft.y, t.d) }}><span>+</span></span>;
                })()}
              </div>
              {!demoType && <figcaption className="hl-plan-caption" data-testid="generated-plan-caption">Generated from your room list. Add your plan in Settings, Layouts.</figcaption>}
            </figure>
          )}
          {(unit.snags.length > 0 || (!onImage && t.rooms.some((r) => isWet(r.room)))) && (
            <ul className="hl-plan-key" aria-label="Plan key">
              {unit.snags.length > 0 && BUCKETS.map((b) => <li key={b} className={b}><StatusGlyph shape={b} />{BUCKET_LABEL[b]}</li>)}
              {!onImage && t.rooms.some((r) => isWet(r.room)) && <li><i className="wet" aria-hidden="true" />Wet area</li>}
            </ul>
          )}
        </div>
        <div className="hl-plan-side">
          <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setPhoto((await preparePhoto(f)).dataUrl); setOrig(f); setSpot(null); } }} data-testid="walk-file" />
          {hint && <div className="hl-msg info" role="status">{hint}</div>}
          {toast && <div className={`hl-msg ${toastWarn ? 'warning' : 'success'}`} role="status" data-testid="raise-toast">{toast}</div>}
          <OutboxLine scope="walk-plan" testid="walk-waiting" onSent={(_p, r) => {
            if (!r.ok) return;
            // A raise sent later: its read shows here too.
            const d = r.data as { issueKey: string; look?: boolean };
            if (d.look) setWatch(d.issueKey);
            onCreated(d.issueKey);
          }} />
          {watch && <LookWatch key={watch} read={readLook(watch)} answer={(a) => call<{ look: PhotoLook }>('answerPhotoRead', { issueKey: watch, answer: a })} failText="The photo could not be read. Review it from the words." />}
          {draft ? (
            <section ref={raiseCard} tabIndex={-1} className="hl-card-box hl-plan-raise" aria-label="New punch item" data-testid="new-snag">
              <div className="hl-plan-raise-head">
                <b>{draft.room || 'Which room?'}</b>
                {inRoom.length > 0 && <span className="hl-plan-note">{inRoom.length} open in this room: {inRoom.map((s) => s.issueKey).join(', ')}</span>}
              </div>
              <div className="hl-plan-shot">
                <button type="button" className={`hl-btn${photo ? '' : ' primary'}`} data-variant={(photo) ? undefined : 'primary'} data-testid="walk-photo" onClick={() => file.current?.click()}><Icon name="camera" size={16} />{photo ? 'Retake photo' : 'Take photo'}</button>
                {photo && <PinPhoto src={photo} pin={spot} onPin={setSpot} alt="The photo for this punch item" testid="walk-pin" />}
                {photo && <span className="hl-helper">{spot ? 'The photo read looks here.' : 'Tap the photo where the problem is.'}</span>}
              </div>
              {(draft.onPlan || draft.pick) && (
                <div className="hl-chips" role="group" aria-label="Room" data-testid="plan-rooms">
                  {unit.rooms.map((r) => <button key={r} type="button" aria-pressed={draft.room === r} onClick={() => setDraft({ ...draft, room: r })}>{r}</button>)}
                </div>
              )}
              <div className="hl-field">
                <label htmlFor="st">What's wrong</label>
                <div className="hl-plan-words">
                  <input id="st" className="hl-input" value={text} onChange={(e) => onWords(e.target.value)} placeholder="Water stain below the shower" />
                  <VoiceNote onText={(t) => onWords(text ? `${text} ${t}` : t)} />
                </div>
              </div>
              <div className="hl-trades" role="group" aria-label="Trade">
                {DISCIPLINES.map((d) => <button key={d} type="button" aria-pressed={disc === d} data-testid={`trade-${d}`} onClick={() => setDisc(d)}>{TRADE[d]}</button>)}
              </div>
              <label className="hl-urgent"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent</label>
              {lane && <p className="hl-plan-note">{lane === 'quick' ? 'Quick fix: an after photo, checked by someone else.' : 'Full procedure: every step of your procedure, with photos.'}</p>}
              {err && <div className="hl-msg error" role="alert">{err}</div>}
              <div className="hl-plan-raise-foot">
                <button type="button" className="hl-btn primary" data-variant="primary" data-testid="raise-next" disabled={busy || !!missing} aria-describedby={missing ? 'hl-raise-why' : undefined} onClick={raise}>Raise and next</button>
                <button type="button" className="hl-btn" data-testid="raise-done" disabled={busy} onClick={done}>{draft.onPlan ? 'Done here' : 'Done in this room'}</button>
                {missing && <span className="hl-helper" id="hl-raise-why">{missing}</span>}
              </div>
            </section>
          ) : (
            <>
              <button ref={raiseBtn} type="button" className="hl-btn hl-plan-new primary" data-variant="primary" data-testid="plan-raise" onClick={() => startAt({ room: '', x: 0.5, y: 0.5, pick: true })}>Raise a punch item</button>
              {/* The QA walk: a checklist room by room. Demo mode offers to play QA, as the raise does. */}
              {(role === 'qa' || onActAsQa) && (
                <button type="button" className="hl-btn hl-plan-new" data-testid="walk-open" onClick={() => (role === 'qa' ? setWalking(true) : void onActAsQa!().then(() => setWalking(true)))}>Walk {title}</button>
              )}
            </>
          )}
          <section className="hl-plan-list" aria-labelledby="hl-plan-list-h">
            <h2 id="hl-plan-list-h">Punch items <span className="n">{unit.snags.length}</span></h2>
            {unit.snags.length === 0 ? (
              <p className="hl-empty hl-plan-empty"><Icon name="pin" size={16} /><span>No punch items in this unit yet.</span></p>
            ) : (
              <ul className="hl-plan-snags">
                {unit.snags.map((s, i) => (
                  <li key={s.issueKey}>
                    <button type="button" className={`hl-plan-snag${hot === s.issueKey ? ' hot' : ''}`} onClick={() => onPickSnag(s.issueKey)} aria-pressed={selectedSnag === s.issueKey} onMouseEnter={() => setHot(s.issueKey)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(s.issueKey)} onBlur={() => setHot(null)}>
                      <span className={`hl-plan-n ${s.bucket}`}>{i + 1}</span>
                      <SnagLines s={s} view={view} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
      )}
      <footer className="foot">
        <span>{walking ? 'Check each point, then finish the walk on the plan.' : onImage ? 'Tap the plan to raise a punch item.' : 'Tap a room to raise a punch item.'}</span>
      </footer>
    </div>
  );
}
