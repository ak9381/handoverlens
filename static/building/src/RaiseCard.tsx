// Raise a punch item in a few taps: unit, room, trade (5 buttons), words, one-tap photo.
// When the SmartSnagFix agent has just looked at a photo in Rovo chat, its read is offered here as a draft.
import { useEffect, useRef, useState } from 'react';
import { TRADE_NAMES } from '@app/core/scope';
import { unitWords } from '@app/core/property';
import type { ScanDraft, ScanResult } from '@app/service/service';
import { DISCIPLINES } from '@app/core/types';
import { call } from './api';
import { cropAround, preparePhoto } from './photo';
import LookWatch, { PinPhoto, readLook, type Pin } from './LookWatch';
import { newSendId, sendOrKeep } from './outbox';
import OutboxLine from './OutboxLine';
import type { PhotoLook } from '@app/core/look';
import WhoCanFix from './WhoCanFix';
import AskWalk from './AskWalk';

// The one trade name per discipline, shared with the server (HVAC, never Mechanical).
const TRADE_LABEL = TRADE_NAMES;
const TEXT_MAX = 2000;

/** onTower: Raise starts from the building (tower, unit, spot, photo); this card's unit list stays as "Search units". */
export default function RaiseCard({ units, onRaised, onTower }: { units: string[]; onRaised: (issueKey: string, unitId: string) => void; onTower?: () => void }) {
  const [draft, setDraft] = useState<ScanDraft | null>(null);
  const [open, setOpen] = useState(false);
  const [unitId, setUnitId] = useState('');
  const [rooms, setRooms] = useState<string[]>([]);
  const [room, setRoom] = useState('');
  const [trade, setTrade] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ dataUrl: string; file: File } | null>(null);
  const [spot, setSpot] = useState<Pin | null>(null);
  const [look, setLook] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [raised, setRaised] = useState('');
  const file = useRef<HTMLInputElement>(null);
  // Who can fix this: the ranked contractors for the trade Rovo read from the photo. The person's pick is `pick`.
  type Near = { nearby: NonNullable<ScanResult['nearby']>; homeZip?: string; fictional?: string; scopeContractor?: string };
  const [near, setNear] = useState<{ data?: Near; error?: string } | null>(null);
  const [pick, setPick] = useState('');
  const [why, setWhy] = useState('');

  useEffect(() => {
    call<ScanDraft | null>('getScanDraft').then((r) => {
      if (r.ok && r.data) {
        setDraft(r.data);
        setTrade(r.data.trade ?? '');
        setText(r.data.defect);
      }
    });
  }, []);
  // Read only: it follows the trade the person has picked and never touches Rovo's draft.
  const findNearby = async () => {
    setNear(null);
    const r = await call<Near>('nearbyContractors', { trade, ...(unitId ? { unitId } : {}) });
    setNear(r.ok ? { data: r.data } : { error: r.error.message });
  };
  useEffect(() => {
    setPick('');
    setWhy('');
    if (draft && trade) findNearby();
  }, [draft, trade, unitId]);
  // Passing over the floor's work order contractor needs a reason (the server checks it too).
  const needsWhy = !!pick && pick !== near?.data?.scopeContractor;
  useEffect(() => {
    if (!unitId) return setRooms([]);
    call<{ rooms: { room: string }[] }>('getUnit', { unitId }).then((r) => {
      const list = r.ok ? r.data.rooms.map((x) => x.room) : [];
      setRooms(list);
      const want = draft?.room?.toLowerCase();
      setRoom(list.find((x) => want && x.toLowerCase().includes(want)) ?? '');
    });
  }, [unitId, draft]);

  const takePhoto = async (f?: File) => {
    if (!f) return;
    try {
      setMsg(null);
      setPhoto({ dataUrl: (await preparePhoto(f)).dataUrl, file: f });
      setSpot(null);
    } catch {
      setMsg({ kind: 'error', text: 'That file could not be read as a photo.' });
    }
  };
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    setRaised('');
    const at = spot ?? { x: 0.5, y: 0.5 };
    const crop = photo ? await cropAround(photo.file, at.x, at.y) : undefined;
    const sent = await sendOrKeep<{ issueKey: string; contractor?: string; look?: boolean }>('walk-card', 'raiseCapture', { unitId, room, discipline: trade, rawText: text, ...(photo ? { dataUrl: photo.dataUrl, pointX: at.x, pointY: at.y } : {}), ...(crop ? { cropDataUrl: crop } : {}), ...(pick ? { picked: pick, ...(needsWhy ? { pickReason: why } : {}) } : {}), clientId: newSendId() }, `${room}, ${text.slice(0, 40)}`);
    setBusy(false);
    // Kept: the outbox line says once that it waits.
    if (sent.kept) {
      setOpen(false);
      return setMsg(null);
    }
    const r = sent.r;
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setLook(r.data.look ? r.data.issueKey : '');
    await call('clearScanDraft');
    setDraft(null);
    setOpen(false);
    setMsg({ kind: 'success', text: pick && needsWhy ? `Raised ${r.data.issueKey}. ${r.data.contractor ? `It goes to ${r.data.contractor}, as you picked.` : `It waits for a work order with ${pick}, as you picked.`}` : `Raised ${r.data.issueKey}. It's routed to the contractor on that floor's work order.` });
    setRaised(r.data.issueKey);
    onRaised(r.data.issueKey, unitId);
  };

  // No Rovo photo scan waiting: just the button, no card.
  if (!draft && !open) return (
    <div className="hl-raise-bare">
      {onTower && <button className="hl-btn primary" data-variant="primary" data-testid="raise-tower" onClick={onTower}>Raise a punch item</button>}
      <button className={onTower ? 'hl-link' : 'hl-btn primary'} data-variant={onTower ? undefined : 'primary'} data-testid="raise-open" onClick={() => setOpen(true)}>{onTower ? 'Search units' : 'Raise a punch item'}</button>
      {msg && <span className={`hl-msg ${msg.kind}`} role="status">{msg.text}</span>}
      <OutboxLine scope="walk-card" testid="raise-waiting" onSent={(_p, r) => {
        if (!r.ok) return;
        const d = r.data as { issueKey: string; look?: boolean };
        if (d.look) setLook(d.issueKey);
        onRaised(d.issueKey, unitId);
      }} />
      {look && <LookWatch key={look} read={readLook(look)} answer={(a) => call<{ look: PhotoLook }>('answerPhotoRead', { issueKey: look, answer: a })} failText="The photo could not be read. Triage it from the words." />}
      {raised && <AskWalk issueKey={raised} />}
    </div>
  );
  return (
    <section className="hl-raise" data-testid="raise-card">
      {!open ? (
        <div className="hl-row" style={{ justifyContent: 'space-between' }}>
          <div>
            {draft ? (
              <span data-testid="scan-draft">
                <b>From your Rovo photo scan:</b> {draft.trade ? TRADE_LABEL[draft.trade] : 'trade not sure'}, “{draft.defect}”
              </span>
            ) : (
              <span />
            )}
          </div>
          <button className="hl-btn primary" data-variant="primary" data-testid="raise-open" onClick={() => setOpen(true)}>{draft ? 'Raise it' : 'Raise a punch item'}</button>
        </div>
      ) : (
        <div className="hl-raise-form">
          {draft && <div className="hl-msg info">Rovo's read is a suggestion. Check the trade.</div>}
          <div className="hl-picker" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="hl-field">
              <label htmlFor="ru">Unit</label>
              <select id="ru" className="hl-input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">Pick a unit</option>
                {/* People read Unit 1204; the stored id stays the value. */}
                {units.map((u) => <option key={u} value={u}>{unitWords(undefined, u)}</option>)}
              </select>
            </div>
            <div className="hl-field">
              <label htmlFor="rr">Room</label>
              <select id="rr" className="hl-input" value={room} onChange={(e) => setRoom(e.target.value)} disabled={!rooms.length}>
                <option value="">Pick a room</option>
                {rooms.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
          </div>
          <div className="hl-field">
            <label>Trade</label>
            <div className="hl-trades" role="group" aria-label="Trade">
              {DISCIPLINES.map((d) => (
                <button key={d} type="button" aria-pressed={trade === d} data-testid={`trade-${d}`} onClick={() => setTrade(d)}>{TRADE_LABEL[d]}</button>
              ))}
            </div>
          </div>
          {draft && trade && (near === null || near.error || near.data?.nearby) && (
            <WhoCanFix
              trade={TRADE_LABEL[trade]}
              homeZip={near?.data?.homeZip}
              items={near?.data?.nearby ?? null}
              value={pick}
              onPick={setPick}
              readFrom={trade === draft.trade ? 'rovo' : undefined}
              error={near?.error}
              onRetry={findNearby}
              note={near?.data?.fictional}
            >
              {pick && !needsWhy && <p className="hl-nearby-pick" role="status" data-testid="nearby-pick"><b>{pick}</b> has the work order for this floor.</p>}
              {needsWhy && (
                <div className="hl-field" data-testid="nearby-pick">
                  <label htmlFor="pick-why">{near?.data?.scopeContractor ? `${near.data.scopeContractor} has this floor's work order. Why ${pick} instead?` : `Why ${pick}?`}</label>
                  <input id="pick-why" className="hl-input" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder="Closer, and free this week" />
                </div>
              )}
            </WhoCanFix>
          )}
          <div className="hl-field">
            <label htmlFor="rt">What's wrong</label>
            <textarea id="rt" className="hl-input" rows={2} value={text} maxLength={TEXT_MAX} aria-describedby="rt-count" onChange={(e) => setText(e.target.value)} placeholder="Damp patch on the wall below the window" />
            {/* Empty until the words are near the server's limit (createSnag keeps 2000). */}
            <small id="rt-count" className="hl-helper" aria-live="polite">{text.length > TEXT_MAX - 200 ? `${text.length} of ${TEXT_MAX} characters` : ''}</small>
          </div>
          <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; takePhoto(f); }} data-testid="raise-file" />
          <div className="hl-row">
            <button type="button" className="hl-btn" data-testid="raise-photo" onClick={() => file.current?.click()}>{photo ? 'Photo added, tap to change' : 'Add photo'}</button>
            {photo && <PinPhoto src={photo.dataUrl} pin={spot} onPin={setSpot} alt="Your photo" testid="raise-pin" />}
            <span style={{ flex: 1 }} />
            <button className="hl-btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className="hl-btn primary" data-variant="primary" data-testid="raise-submit" disabled={busy || !unitId || !room || !trade || text.trim().length < 5 || (needsWhy && why.trim().length < 3)} onClick={submit}>Raise punch item</button>
          </div>
        </div>
      )}
      {msg && <div className={`hl-msg ${msg.kind}`} role="status" style={{ marginTop: 8 }}>{msg.text}</div>}
    </section>
  );
}
