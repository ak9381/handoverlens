// The QA walk of one unit: the rooms from the property book as a plan that fills as each room is checked, then one
// room per screen with its standard check points. Pass, Fail (a photo, then a punch item raised at that unit, room and
// point) or Not checked. Finish saves who walked it and when on the unit. The tower's colours never change for a walk.
import { useEffect, useRef, useState } from 'react';
import type { WalkMark, WalkRoom } from '@app/core/qaWalk';
import type { WalkView } from '@app/service/qaWalk';
import { call } from './api';
import { preparePhoto } from './photo';
import { Icon } from './icons';
import './styles/walk.css';

type Props = { unitId: string; onClose: () => void; onRaised?: (issueKey: string) => void };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The rooms as tiles that fill from the bottom as their points are checked; a failed point marks the tile red. */
export function WalkPlan({ rooms, at, onPick, small }: { rooms: WalkRoom[]; at?: string; onPick?: (room: string) => void; small?: boolean }) {
  return (
    <div className={`hl-walkplan${small ? ' small' : ''}`} data-testid={small ? 'walk-plan-mini' : 'walk-plan'} role={onPick ? 'group' : 'img'}
      aria-label={`Rooms checked: ${rooms.filter((r) => r.checked === r.points.length).length} of ${rooms.length}`}>
      {rooms.map((r) => {
        const pct = Math.round((r.checked / r.points.length) * 100);
        const body = (
          <>
            <span className="fill" style={{ height: `${pct}%` }} />
            {!small && <span className="name">{r.room}</span>}
            {!small && <span className="n">{r.checked} of {r.points.length}</span>}
            {r.failed > 0 && <span className="bad" aria-hidden="true" />}
          </>
        );
        const cls = `hl-walkroom${r.room === at ? ' at' : ''}${r.failed ? ' failed' : ''}${pct === 100 ? ' full' : ''}`;
        return onPick ? (
          <button key={r.room} type="button" className={cls} data-room={r.room} data-pct={pct} onClick={() => onPick(r.room)}
            aria-label={`${r.room}: ${r.checked} of ${r.points.length} checked${r.failed ? `, ${r.failed} failed` : ''}`}>{body}</button>
        ) : <span key={r.room} className={cls} data-room={r.room} data-pct={pct}>{body}</span>;
      })}
    </div>
  );
}

const MARK_WORD: Record<WalkMark, string> = { pass: 'Pass', fail: 'Fail', none: 'Not checked' };

export default function QaWalk({ unitId, onClose, onRaised }: Props) {
  const [view, setView] = useState<WalkView | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [failing, setFailing] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    call<WalkView>('getQaWalk', { unitId }).then((r) => { if (live) r.ok ? setView(r.data) : setMsg({ kind: 'error', text: r.error.message }); });
    return () => { live = false; };
  }, [unitId]);
  useEffect(() => { head.current?.focus(); }, [room]);

  const run = async <T,>(name: string, payload: object, after: (d: T) => void) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await call<T>(name, { unitId, ...payload });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    after(r.data);
  };
  const mark = (point: string, m: WalkMark) => {
    if (m === 'fail') {
      setFailing(point);
      setShot(null);
      setWords('');
      return;
    }
    setFailing(null);
    void run<WalkView>('markWalkPoint', { room, point, mark: m }, setView);
  };
  const raise = (point: string, name: string) => run<{ issueKey: string; contractor?: string; walk: WalkView }>('walkFail', { room, point, words, dataUrl: shot }, (d) => {
    setView(d.walk);
    setFailing(null);
    setMsg({ kind: 'success', text: `${d.issueKey} raised for ${name.toLowerCase()} in ${room}${d.contractor ? ` and sent to ${d.contractor}` : ''}.` });
    onRaised?.(d.issueKey);
  });

  if (!view) {
    return (
      <section className="hl-walk" data-testid="qa-walk" aria-busy="true">
        {msg ? <p className="hl-msg error" role="alert">{msg.text}</p> : <p className="hl-walk-sub">Loading the rooms of this unit.</p>}
        <button type="button" className="hl-link" onClick={onClose}>Close</button>
      </section>
    );
  }
  const total = view.rooms.reduce((n, r) => n + r.points.length, 0);
  const checked = view.rooms.reduce((n, r) => n + r.checked, 0);
  const msgLine = msg && <p className={`hl-msg ${msg.kind}`} role={msg.kind === 'error' ? 'alert' : 'status'} data-testid="walk-msg">{msg.text}</p>;

  if (!room) {
    const next = view.rooms.find((r) => r.checked < r.points.length) ?? view.rooms[0];
    const last = view.last;
    return (
      <section className="hl-walk" data-testid="qa-walk" data-screen="plan">
        <h2 ref={head} tabIndex={-1} className="hl-walk-title">Walk {view.label}</h2>
        <p className="hl-walk-sub">{checked ? `${checked} of ${total} points checked so far.` : 'Tap a room, or start with the first one.'}</p>
        <WalkPlan rooms={view.rooms} onPick={(r) => { setRoom(r); setMsg(null); }} />
        {last && (
          <p className="hl-walk-last" data-testid="walk-last"><Icon name="check" size={14} />Walked {day(last.at)} by {last.byName}: {last.pass} passed, {last.fail} failed.</p>
        )}
        {msgLine}
        <div className="hl-walk-actions">
          {view.canWalk && <button type="button" className="hl-btn primary" data-variant="primary" onClick={() => setRoom(next.room)} data-testid="walk-start">{checked ? `Go on in ${next.room}` : `Start in ${next.room}`}</button>}
          {view.canWalk && checked > 0 && (
            <button type="button" className="hl-btn" disabled={busy} data-testid="walk-finish" onClick={() => run<WalkView>('finishQaWalk', {}, setView)}>Finish the walk</button>
          )}
          <button type="button" className="hl-link" onClick={onClose} data-testid="walk-close">Close the walk</button>
        </div>
        {!view.canWalk && <p className="hl-walk-sub">Only the site engineer walks a unit.</p>}
      </section>
    );
  }

  const idx = view.rooms.findIndex((r) => r.room === room);
  const cur = view.rooms[idx];
  const after = view.rooms[idx + 1];
  return (
    <section className="hl-walk" data-testid="qa-walk" data-screen="room" data-room={room} aria-busy={busy || undefined}>
      <WalkPlan rooms={view.rooms} at={room} small />
      <h2 ref={head} tabIndex={-1} className="hl-walk-title">{room}</h2>
      <p className="hl-walk-sub">Room {idx + 1} of {view.rooms.length}. {cur.checked} of {cur.points.length} checked.</p>
      <ul className="hl-walkpoints" aria-label={`Check points in ${room}`}>
        {cur.points.map((pt) => (
          <li key={pt.id} className={`hl-walkpoint${pt.mark ? ` ${pt.mark}` : ''}`} data-testid={`point-${pt.id}`} data-mark={pt.mark ?? ''}>
            <span className="name">{pt.name}{pt.issueKey && <span className="key" data-testid={`point-${pt.id}-key`}>{pt.issueKey}</span>}</span>
            <span className="marks" role="group" aria-label={pt.name}>
              {(['pass', 'fail', 'none'] as WalkMark[]).map((m) => (
                <button key={m} type="button" className={`hl-mark ${m}`} aria-pressed={(failing === pt.id ? 'fail' : pt.mark) === m}
                  disabled={busy || (!!pt.issueKey && m !== 'fail')} data-testid={`point-${pt.id}-${m}`} onClick={() => mark(pt.id, m)}>
                  {m === 'pass' && <Icon name="check" size={14} />}{m === 'fail' && <Icon name="x" size={14} />}{MARK_WORD[m]}
                </button>
              ))}
            </span>
            {failing === pt.id && !pt.issueKey && (
              <div className="hl-walkfail" data-testid="walk-fail">
                <input ref={fileIn} type="file" accept="image/*" capture="environment" hidden data-testid="walk-fail-file" onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    setShot((await preparePhoto(f)).dataUrl);
                  } catch {
                    setMsg({ kind: 'error', text: 'That file is not a photo. Take a photo of the problem.' });
                  }
                }} />
                {/* The frame keeps its 4:3 place before the photo, so the points below do not move when it lands. */}
                {shot ? <img className="hl-walkfail-shot" src={shot} alt={`Photo of ${pt.name.toLowerCase()}`} /> : <span className="hl-walkfail-shot empty" aria-hidden="true" />}
                <button type="button" className={`hl-btn${shot ? '' : ' primary'}`} data-variant={(shot) ? undefined : 'primary'} onClick={() => fileIn.current?.click()} data-testid="walk-fail-photo"><Icon name="camera" size={14} />{shot ? 'Take it again' : 'Take photo'}</button>
                <label className="hl-label" htmlFor={`wf-${pt.id}`}>What is wrong (optional)</label>
                <input id={`wf-${pt.id}`} className="hl-input" maxLength={500} value={words} onChange={(e) => setWords(e.target.value)} placeholder="For example: door rubs on the frame" data-testid="walk-fail-words" />
                <div className="hl-walk-actions">
                  <button type="button" className="hl-btn primary" data-variant="primary" disabled={!shot || busy} aria-describedby={shot ? undefined : `wf-why-${pt.id}`} onClick={() => raise(pt.id, pt.name)} data-testid="walk-fail-raise">Raise a punch item</button>
                  <button type="button" className="hl-link" onClick={() => setFailing(null)}>Cancel</button>
                  {!shot && <span id={`wf-why-${pt.id}`} className="hl-helper">A fail needs a photo.</span>}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {msgLine}
      <div className="hl-walk-actions">
        {after
          ? <button type="button" className="hl-btn primary" data-variant="primary" onClick={() => { setRoom(after.room); setFailing(null); setMsg(null); }} data-testid="walk-next">Next room: {after.room}</button>
          : <button type="button" className="hl-btn primary" data-variant="primary" onClick={() => { setRoom(null); setFailing(null); }} data-testid="walk-next">Back to the plan to finish</button>}
        <button type="button" className="hl-link" onClick={() => { setRoom(null); setFailing(null); setMsg(null); }} data-testid="walk-back">Back to the plan</button>
      </div>
    </section>
  );
}
