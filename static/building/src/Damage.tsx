// "Something else got damaged" (R4): QA saw new damage the repair of this item caused (a cracked tile beside the new
// outlet). One decision per screen: which room, then the photo, the words and the trade. The server raises a linked
// item whose cause draft charges this item's work order; a person still records and confirms the cause.
import { useEffect, useRef, useState } from 'react';
import { DISCIPLINES, type Discipline, type Role } from '@app/core/types';
import { guessDiscipline, TRADE_NAMES } from '@app/core/scope';
import type { SnagChain } from '@app/service/service';
import { call, openItem } from './api';
import { HoldTag } from './ui';
import { preparePhoto } from './photo';
import { Icon } from './icons';
import './styles/walk.css';

type Act = (name: string, p: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string })) => Promise<any>;
type Props = { data: SnagChain; role?: Role; busy: boolean; act: Act };

/** Both ends of a damage link: on the new item, the repair it came from; on the repaired item, what it damaged. */
export function DamageLinks({ data }: { data: SnagChain }) {
  const { snag } = data;
  if (!snag.causedBy && !snag.damaged?.length) return null;
  return (
    <>
      {snag.causedBy && <p className="hl-linked" data-testid="damage-from"><Icon name="wrench" size={14} /><span>Damaged during the repair of <HoldTag issueKey={snag.causedBy.issueKey} onOpen={openItem} /></span></p>}
      {!!snag.damaged?.length && <p className="hl-linked" data-testid="damage-to"><Icon name="warning" size={14} /><span>Its repair damaged something else: {snag.damaged.map((k) => <HoldTag key={k} issueKey={k} onOpen={openItem} />)}</span></p>}
    </>
  );
}

/** QA only, once repair work is recorded on the item (or it is closed). */
export function canReportDamage(data: SnagChain, role?: Role): boolean {
  const { snag } = data;
  if (role !== 'qa' || data.viewer?.persona !== 'developer' || !snag.woId || snag.state === 'no_defect') return false;
  return ['signed', 'closed'].includes(snag.state) || data.stages.some((s) => s.record) || !!data.quickRecord;
}

export function DamageCard({ data, role, busy, act, open: startOpen = false, onCancel }: Props & { open?: boolean; onCancel?: () => void }) {
  const { snag } = data;
  const [screen, setScreen] = useState<'closed' | 'room' | 'what'>(startOpen ? 'room' : 'closed');
  const [rooms, setRooms] = useState<string[] | null>(null);
  const [room, setRoom] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [trade, setTrade] = useState<Discipline | ''>('');
  const [err, setErr] = useState<string | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (screen !== 'closed') head.current?.focus(); }, [screen]);
  useEffect(() => {
    if (screen === 'closed' || rooms) return;
    call<{ rooms: { room: string }[] }>('getUnit', { unitId: snag.unitId }).then((r) => setRooms(r.ok ? r.data.rooms.map((x) => x.room) : [snag.room]));
  }, [screen, rooms, snag.unitId, snag.room]);
  if (!canReportDamage(data, role)) return null;
  const reset = () => { setScreen('closed'); setRoom(''); setShot(null); setWords(''); setTrade(''); setErr(null); onCancel?.(); };

  if (screen === 'closed') {
    return (
      <div className="hl-row">
        <button type="button" className="hl-link" disabled={busy} onClick={() => setScreen('room')} data-testid="damage-open">Something else got damaged?</button>
      </div>
    );
  }
  const missing = !shot ? 'Take a photo of the damage.' : words.trim().length < 5 ? 'Say what got damaged.' : !trade ? 'Pick the trade that repairs it.' : '';
  return (
    <section className="hl-card-box hl-damage" data-testid="damage" data-screen={screen}>
      <h3 ref={head} tabIndex={-1} className="hl-recheck-title">{screen === 'room' ? 'Where is the damage?' : `What got damaged in ${room}?`}</h3>
      {screen === 'room' && (
        <>
          <div className="hl-chips" role="group" aria-label="Room" data-testid="damage-rooms">
            {(rooms ?? [snag.room]).map((r) => <button key={r} type="button" aria-pressed={room === r} onClick={() => setRoom(r)}>{r}</button>)}
          </div>
          <div className="hl-recheck-actions">
            <button type="button" className="hl-btn primary" data-variant="primary" disabled={!room} onClick={() => setScreen('what')} data-testid="damage-room-next">Next</button>
            <button type="button" className="hl-link" onClick={reset}>Cancel</button>
          </div>
        </>
      )}
      {screen === 'what' && (
        <>
          <input ref={fileIn} type="file" accept="image/*" capture="environment" hidden data-testid="damage-file" onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              setShot((await preparePhoto(f)).dataUrl);
              setErr(null);
            } catch {
              setErr('That file is not a photo. Take a photo of the damage.');
            }
          }} />
          {shot && <img className="hl-walkfail-shot" src={shot} alt="Photo of the damage" />}
          <button type="button" className={`hl-btn${shot ? '' : ' primary'}`} data-variant={(shot) ? undefined : 'primary'} style={{ justifySelf: 'start' }} onClick={() => fileIn.current?.click()} data-testid="damage-photo"><Icon name="camera" size={14} />{shot ? 'Take it again' : 'Take photo'}</button>
          <label className="hl-label" htmlFor="dm-w">Say what got damaged.</label>
          <textarea id="dm-w" className="hl-input" rows={2} maxLength={1000} value={words} onChange={(e) => { setWords(e.target.value); if (!trade && e.target.value.length > 4) setTrade(guessDiscipline(e.target.value)); }} placeholder="For example: cracked the floor tile next to the new outlet" data-testid="damage-words" />
          <div className="hl-trades" role="group" aria-label="Trade that repairs it">
            {DISCIPLINES.map((d) => <button key={d} type="button" aria-pressed={trade === d} data-testid={`damage-trade-${d}`} onClick={() => setTrade(d)}>{TRADE_NAMES[d]}</button>)}
          </div>
          <p className="hl-recheck-hint">The draft charges the repair to {snag.woId}. A person confirms the cause.</p>
          <div className="hl-recheck-actions">
            <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy || !!missing} aria-describedby={missing ? 'dm-why' : undefined} data-testid="damage-send" onClick={async () => {
              const out = await act('raiseDamage', { room, discipline: trade, words, dataUrl: shot }, (d: { issueKey: string; chargedTo: string }) => ({ kind: 'success', text: `${d.issueKey} raised and linked to ${snag.issueKey}. The cause draft charges ${d.chargedTo}.` }));
              if (out) reset();
            }}>Raise a linked item</button>
            <button type="button" className="hl-link" onClick={() => setScreen('room')}>Back</button>
            {missing && <span id="dm-why" className="hl-helper">{missing}</span>}
          </div>
        </>
      )}
      {err && <p className="hl-msg error" role="alert">{err}</p>}
    </section>
  );
}
