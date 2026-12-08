// One unit: its rooms (the demo's to-scale plan, or a room grid for any property) and its punch items.
// Raising is a walk: pick a room, photo first, a few words, trade, "Raise · next". The room stays picked.
// When the unit's type has a plan image, the walk is on the drawing: tap the spot, then pick the room.
// On a phone a tap opens the camera straight away: tap, photo, room, an optional spoken note, Raise · next.
import { useRef, useState } from 'react';
import { FLAT_TYPES, parseUnitId, FLAT_SLOTS, TOWER, type FlatType } from '@app/core/layout';
import { DISCIPLINES, type Discipline } from '@app/core/types';
import { guessDiscipline } from '@app/core/scope';
import { laneFor } from '@app/core/gate';
import { statusWord } from '@app/core/state';
import { HoldTag } from './ui';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call } from './api';
import { BUCKET_LABEL, type Bucket } from './colors';
import { preparePhoto } from './photo';
import { pinOnImage, usePlanImage } from './PlanImage';

type Props = { unit: PlanUnit; view: PlanView; role?: string; selectedSnag: string | null; onPickSnag: (k: string) => void; onClose: () => void; onCreated: (key: string) => void; onActAsQa?: () => Promise<void> };
const TRADE: Record<string, string> = { plumbing: 'Plumbing', electrical: 'Electrical', architectural: 'Finishes', structural: 'Structure', mechanical: 'HVAC' };

/** A touch screen: a tap on the plan opens the camera in the same gesture (no extra screen). */
const touch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

type Speech = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void };
/** The browser's own speech recognition (Web Speech API) where it has one; nothing otherwise, and the button stays hidden. */
function speechApi(): (new () => Speech) | undefined {
  const w = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** "Say it": one spoken sentence goes into the words field. */
function VoiceNote({ onText }: { onText: (t: string) => void }) {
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
    <button type="button" style={{ whiteSpace: 'nowrap' }} className={`hl-btn${on ? ' primary' : ''}`} data-testid="walk-voice" aria-pressed={on} aria-label="Say what's wrong" onClick={toggle}>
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

export default function FlatPlan({ unit, view, role, selectedSnag, onPickSnag, onClose, onCreated, onActAsQa }: Props) {
  const p = !view.property ? parseUnitId(unit.unitId) : null;
  const slot = p && FLAT_SLOTS.find((s) => s.suffix === p.suffix);
  const demoType = slot ? FLAT_TYPES[slot.typeId] : undefined;
  const t = demoType ?? autoType(unit.rooms);
  const planRef = view.plans?.[unit.typeId];
  const planSrc = usePlanImage(unit.typeId, planRef);
  const [draft, setDraft] = useState<{ room: string; x: number; y: number; onPlan?: boolean } | null>(null);
  const [text, setText] = useState('');
  const [disc, setDisc] = useState<Discipline | ''>('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [urgent, setUrgent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [walked, setWalked] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const contractor = (woId: string) => view.workorders.find((w) => w.woId === woId)?.contractorName;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const building = view.property?.buildings.find((b) => b.id === unit.tower)?.name ?? TOWER.name;
  const inRoom = draft?.room ? unit.snags.filter((s) => s.room === draft.room && s.bucket !== 'verified') : [];
  const lane = disc ? laneFor(disc, text) : undefined;

  const raise = async () => {
    if (!draft?.room || !disc) return;
    setBusy(true);
    setErr(null);
    const r = await call<{ issueKey: string; woId: string; lane: string; contractor?: string; due?: string; planFrom?: string }>('createSnag', { unitId: unit.unitId, room: draft.room, discipline: disc, rawText: text, pinX: draft.x, pinY: draft.y, ...(draft.onPlan ? { onPlan: true } : {}), urgent, ...(photo ? { dataUrl: photo } : {}) });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    setWalked((n) => n + 1);
    setToast(r.data.contractor ? `${r.data.issueKey} → ${r.data.contractor} · ${r.data.lane === 'quick' ? 'quick fix' : r.data.planFrom ? `plan ready from ${r.data.planFrom}` : 'full procedure'}${r.data.due ? ` · ${r.data.due}` : ''}` : `${r.data.issueKey} raised. No ${TRADE[disc].toLowerCase()} contractor yet: add one in Settings.`);
    // Stay in the room for the next photo; the next pin goes beside this one, not on top of it.
    const step = draft.onPlan ? 0.04 : 0.15;
    setDraft({ ...draft, x: draft.x + step > 0.9 ? step : draft.x + step, y: draft.x + step > 0.9 ? Math.min(0.85, draft.y + (draft.onPlan ? 0.04 : 0.2)) : draft.y });
    setText('');
    setPhoto(null);
    setDisc('');
    setUrgent(false);
    onCreated(r.data.issueKey);
  };

  /** A tap on a room or on the drawing starts a new punch item there (QA only; demo mode offers to play QA). */
  const startAt = (at: { room: string; x: number; y: number; onPlan?: boolean }) => {
    if (role !== 'qa') {
      if (!onActAsQa) return setHint('Only QA raises punch items.');
      return void onActAsQa().then(() => { setHint(null); setDraft(at); });
    }
    setHint(null);
    setToast(null);
    setDraft(at);
    // Phone: the camera opens in the same tap, so the walk is tap, photo, room, Raise · next.
    if (touch() && !photo) file.current?.click();
  };
  const onWords = (v: string) => {
    setText(v);
    if (v.length > 4) setDisc(guessDiscipline(v));
  };

  return (
    <div className="hl-plan" role="dialog" aria-label={`Unit ${unit.flat}`} data-testid="flat-plan" onClick={(e) => e.stopPropagation()}>
      <button className="close" onClick={onClose} aria-label="Close">×</button>
      {demoType && <div className="kicker"><i />{t.label} · {t.bhk}</div>}
      <h1>{unit.typeId === 'common' ? unit.flat : view.property?.kind === 'home' || view.property?.kind === 'homes' ? unit.flat : `Unit ${unit.flat}`}</h1>
      <div className="meta">
        {view.property?.kind === 'home' ? '' : `${building} · ${unit.floor === 0 ? 'Common areas' : `Floor ${unit.floor}`}`}{unit.openSnags + unit.fixingSnags ? ` · ${unit.openSnags + unit.fixingSnags} open` : ''}
      </div>
      {planRef ? (
        <div className="hl-planwrap" data-testid="plan-walk">
          {planSrc ? (
            <span className={`hl-planimg tap${draft ? ' small' : ''}`}>
              <img
                src={planSrc}
                alt={`Plan of unit ${unit.flat}`}
                data-testid="plan-image"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  startAt({ room: draft?.onPlan ? draft.room : '', x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height, onPlan: true });
                }}
              />
              {unit.snags.map((s, i) => {
                const at = pinOnImage(s, planRef.illustration);
                if (!at) return null;
                return (
                  <button key={s.issueKey} className={`hl-pin ${s.bucket}`} aria-pressed={selectedSnag === s.issueKey} aria-label={`${s.issueKey} ${s.stateLabel}`} title={`${s.issueKey}: ${s.rawText}`} data-testid={`pin-${s.issueKey}`} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }} onClick={(e) => { e.stopPropagation(); onPickSnag(s.issueKey); }}>
                    <span>{i + 1}</span>
                  </button>
                );
              })}
              {draft?.onPlan && <span className="hl-pin draft" data-testid="plan-draft-pin" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}><span>+</span></span>}
            </span>
          ) : (
            <p className="hl-onboard-note">Loading the plan…</p>
          )}
        </div>
      ) : (
      <figure className="hl-planfig">
      <div className="hl-planbox" data-testid={demoType ? 'demo-plan' : 'generated-plan'} style={{ aspectRatio: `${t.w} / ${t.d}`, width: `min(100%, calc(${draft ? 24 : 46}vh * ${t.w / t.d}))` }}>
        {t.rooms.map((r) => (
          <div
            key={r.room}
            className={`hl-room ${r.room === 'Balcony' ? 'balcony' : /bath|kitchen|laundry/i.test(r.room) ? 'wet' : 'dry'}`}
            style={{ left: pct(r.x, t.w), top: pct(r.y, t.d), width: pct(r.w, t.w), height: pct(r.h, t.d) }}
            data-room={r.room}
            aria-pressed={draft?.room === r.room}
            onClick={(e) => {
              const box = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              startAt({ room: r.room, x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
            }}
          >
            <span className="name">
              {r.room}
              {demoType && <span className="dim">{(r.w * 3.281).toFixed(0)} × {(r.h * 3.281).toFixed(0)} ft</span>}
            </span>
          </div>
        ))}
        {unit.snags.map((s, i) => {
          const r = t.rooms.find((x) => x.room === s.room);
          if (!r) return null;
          return (
            <button key={s.issueKey} className={`hl-pin ${s.bucket}`} aria-pressed={selectedSnag === s.issueKey} aria-label={`${s.issueKey} ${s.stateLabel}`} title={`${s.issueKey}: ${s.rawText}`} data-testid={`pin-${s.issueKey}`} style={{ left: pct(r.x + r.w * (s.pinX ?? 0.5), t.w), top: pct(r.y + r.h * (s.pinY ?? 0.5), t.d) }} onClick={(e) => { e.stopPropagation(); onPickSnag(s.issueKey); }}>
              <span>{i + 1}</span>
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
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setPhoto((await preparePhoto(f)).dataUrl); }} data-testid="walk-file" />
      {!draft && <div className="foot"><span /><span>{planRef ? 'Tap the plan to raise · tap a pin to open it' : 'Tap a room to raise · tap a pin to open it'}</span></div>}
      {hint && <div className="hl-msg info">{hint}</div>}
      {toast && <div className="hl-msg success" role="status" data-testid="raise-toast">{toast}</div>}
      {draft && (
        <div className="hl-card-box" style={{ marginTop: 14 }} data-testid="new-snag">
          <div className="hl-spread"><b>{draft.room || 'Which room?'}</b>{inRoom.length > 0 && <span className="hl-hint">{inRoom.length} open in this room: {inRoom.map((s) => s.issueKey).join(', ')}</span>}</div>
          <div className="hl-row" style={{ margin: '8px 0' }}>
            <button type="button" className={`hl-btn${photo ? '' : ' primary'}`} data-testid="walk-photo" onClick={() => file.current?.click()}>{photo ? 'Retake photo' : 'Take photo'}</button>
            {photo && <img src={photo} alt="" style={{ height: 44, borderRadius: 4 }} />}
          </div>
          {draft.onPlan && (
            <div className="hl-chips" role="group" aria-label="Room" data-testid="plan-rooms" style={{ marginBottom: 8 }}>
              {unit.rooms.map((r) => <button key={r} type="button" aria-pressed={draft.room === r} onClick={() => setDraft({ ...draft, room: r })}>{r}</button>)}
            </div>
          )}
          <div className="hl-field">
            <label htmlFor="st">What's wrong</label>
            <div className="hl-row" style={{ flexWrap: 'nowrap' }}>
              <input id="st" className="hl-input" value={text} onChange={(e) => onWords(e.target.value)} placeholder="Water stain below the shower, damp to touch" />
              <VoiceNote onText={(t) => onWords(text ? `${text} ${t}` : t)} />
            </div>
          </div>
          <div className="hl-trades" role="group" aria-label="Trade">
            {DISCIPLINES.map((d) => <button key={d} type="button" aria-pressed={disc === d} data-testid={`trade-${d}`} onClick={() => setDisc(d)}>{TRADE[d]}</button>)}
          </div>
          <label className="hl-urgent"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent</label>
          {lane && <p className="hl-hint" style={{ margin: '8px 0 0' }}>{lane === 'quick' ? 'Quick fix: an after photo, checked by someone else.' : 'Full procedure: every step of your procedure, with photos.'}</p>}
          {err && <div className="hl-msg error">{err}</div>}
          <div className="hl-row" style={{ marginTop: 10 }}>
            <button className="hl-btn primary" data-testid="raise-next" disabled={busy || !draft.room || !disc || text.trim().length < 5} onClick={raise}>Raise · next</button>
            {(!draft.room || text.trim().length < 5 || !disc) && <span className="hl-helper">{!draft.room ? 'Pick the room' : text.trim().length < 5 ? 'Add a few words' : 'Pick a trade'}</span>}
            <button className="hl-btn" onClick={() => setDraft(null)}>{draft.onPlan ? 'Done here' : 'Done in this room'}</button>
          </div>
        </div>
      )}
      <div className="hl-plan-snags">
        {unit.snags.map((s, i) => (
          <button key={s.issueKey} className="hl-plan-snag" onClick={() => onPickSnag(s.issueKey)} aria-pressed={selectedSnag === s.issueKey}>
            <b>{i + 1}. <HoldTag issueKey={s.issueKey} proven={s.bucket === 'verified'} /></b>
            <span>
              {s.room}: {s.rawText}
              <span style={{ display: 'block', fontSize: 12, color: 'var(--hl-subtle)' }}>
                {s.woId ? contractor(s.woId) : 'Needs a contractor'} · {s.bucket === 'verified' ? 'verified' : `waiting on ${s.waitingOn}`}
              </span>
            </span>
            <span className={`hl-tag ${s.bucket}`}>{statusWord(s.state)}</span>
          </button>
        ))}

      </div>

    </div>
  );
}
