// Room in 3D card on step 1 (Raise): the room in 3D, with the punch item pinned in it. Three ways in: film the
// room (frames go to Meta's VGGT through SmartSnagFix's service), upload a .glb/.ply from a free scanner app, or send an
// iPhone LiDAR scan from the SmartSnagFix Scan app (it arrives on its own; a dollhouse from Apple RoomPlan's layout).
// The 3D view itself is a lazy chunk (RoomViewer), so the panel's first load is not slower.
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { bytesToBase64, joinFrames, MAX_FILE_BYTES, SOURCE_LABEL, toParts, type RoomScan } from '@app/core/roomScan';
import type { RoomScanView } from '@app/service/roomScan';
import { call } from './api';
import { Icon } from './icons';
import { Spinner } from './ui';
import { webglAvailable } from './webgl';
import { videoFrames } from './videoFrames';

const RoomViewer = lazy(() => import('./RoomViewer'));
const FRAMES = 24;
const POLL_MS = 4000;
const POLL_FOR_MS = 3 * 60_000;
const POLL_MAX_MS = 30_000;
/** Resolves at once on a shown tab, else when the tab is shown again. */
const whenShown = () =>
  new Promise<void>((done) => {
    if (!document.hidden) return done();
    const on = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', on);
      done();
    };
    document.addEventListener('visibilitychange', on);
  });
/** A still of the sample room (the dollhouse as the viewer draws it), so the folded card shows the room without loading 3D. */
const SAMPLE_THUMB = 'seed/sample-room-thumb.jpg';

type Busy = { label: string; done?: number; of?: number } | null;

const uploadId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);

/** Big payloads go in parts under Forge's 500 KB request limit; returns what the final call needs. */
async function sendParts(issueKey: string, data: string, onPart: (done: number, of: number) => void): Promise<{ uploadId: string; parts: number } | string> {
  const id = uploadId();
  const parts = toParts(data);
  for (let i = 0; i < parts.length; i++) {
    const r = await call('roomScanPart', { issueKey, uploadId: id, index: i, data: parts[i] });
    if (!r.ok) return r.error.message;
    onPart(i + 1, parts.length);
  }
  return { uploadId: id, parts: parts.length };
}

const DETAIL: Record<RoomScan['source'], string> = {
  sample: 'A generated room that ships with the demo, not a scan of your room.',
  iphone: 'From the SmartSnagFix Scan iPhone app: LiDAR mesh and Apple RoomPlan layout, saved on this work item.',
  video: 'Saved as an attachment on this work item.',
  file: 'Saved as an attachment on this work item.',
};

const fmtSize = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

export default function RoomScanCard({ issueKey }: { issueKey: string }) {
  const [view, setView] = useState<RoomScanView | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [err, setErr] = useState<string | null>(null);
  const [gl] = useState(webglAvailable);
  // Folded by default: the punch item's proof (gate and steps) comes first; the room opens on a tap.
  const [open, setOpen] = useState(false);
  const videoIn = useRef<HTMLInputElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);

  const load = useCallback(async () => {
    const r = await call<RoomScanView>('getRoomScan', { issueKey });
    if (r.ok && live.current) setView(r.data);
    return r.ok ? r.data : null;
  }, [issueKey]);

  const poll = useCallback(async () => {
    setBusy({ label: 'Building 3D, about a minute' });
    const until = Date.now() + POLL_FOR_MS;
    let late = true;
    // Backs off (4 s, 8 s, 16 s, then every 30 s) and waits while the tab is hidden: each check is a billed read.
    for (let wait = POLL_MS; live.current; wait = Math.min(wait * 2, POLL_MAX_MS)) {
      await new Promise((r) => setTimeout(r, wait));
      await whenShown();
      if (!live.current) return;
      const r = await call<{ state: 'running' } | { state: 'done'; scan: RoomScan }>('roomScanStatus', { issueKey });
      if (!r.ok) {
        setErr(r.error.message);
        late = false;
        break;
      }
      if (r.data.state === 'done') {
        late = false;
        break;
      }
      if (Date.now() >= until) break;
    }
    if (live.current && late) setErr('The room is still building, so open this punch item again in a minute.');
    setBusy(null);
    await load();
  }, [issueKey, load]);

  useEffect(() => {
    setView(null);
    setErr(null);
    load().then((v) => {
      if (v?.scanning) poll();
    });
  }, [load, poll]);

  if (!view) return null;
  const { scan, canEdit } = view;
  // Nothing to show and nothing this person may add: show nothing.
  if (!scan && !canEdit && !view.scanning) return null;

  const onVideo = async (file?: File) => {
    if (!file) return;
    setErr(null);
    setOpen(true);
    try {
      setBusy({ label: 'Reading frames', done: 0, of: FRAMES });
      const frames = await videoFrames(file, FRAMES, (done) => setBusy({ label: 'Reading frames', done, of: FRAMES }));
      setBusy({ label: 'Sending frames', done: 0, of: 1 });
      const sent = await sendParts(issueKey, joinFrames(frames), (done, of) => setBusy({ label: 'Sending frames', done, of }));
      if (typeof sent === 'string') throw new Error(sent);
      const r = await call('startRoomScan', { issueKey, ...sent });
      if (!r.ok) throw new Error(r.error.message);
      await poll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    setErr(null);
    setOpen(true);
    if (!/\.(glb|ply)$/i.test(file.name)) return setErr('Pick a .glb or .ply file.');
    if (file.size > MAX_FILE_BYTES) return setErr(`This file is ${fmtSize(file.size)}; the most is ${fmtSize(MAX_FILE_BYTES)}. Export at a lower quality.`);
    try {
      setBusy({ label: 'Uploading', done: 0, of: 1 });
      const data = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
      const sent = await sendParts(issueKey, data, (done, of) => setBusy({ label: 'Uploading', done, of }));
      if (typeof sent === 'string') throw new Error(sent);
      const r = await call('saveRoomScanFile', { issueKey, ...sent, fileName: file.name });
      if (!r.ok) throw new Error(r.error.message);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
  };

  const pin = async (p: [number, number, number]) => {
    setView((v) => (v?.scan ? { ...v, scan: { ...v.scan, pin: p } } : v));
    const r = await call('setRoomScanPin', { issueKey, pin: p });
    if (!r.ok) setErr(r.error.message);
  };

  const pickers = (
    <>
      <input ref={videoIn} type="file" accept="video/*" capture="environment" hidden data-testid="room3d-video-input" onChange={(e) => { onVideo(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={fileIn} type="file" accept=".glb,.ply" hidden data-testid="room3d-file-input" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </>
  );
  const video = view.videoScan;
  const buttons = (primary: boolean) => (
    <div className="hl-row" style={{ gap: 8, flexWrap: 'wrap' }}>
      {video && (
        <button type="button" className={`hl-btn${primary ? ' primary' : ''}`} data-variant={(primary) ? 'primary' : undefined} disabled={!!busy} onClick={() => videoIn.current?.click()} data-testid="room3d-scan">
          <Icon name="camera" /> Scan the room
        </button>
      )}
      <button type="button" className={`hl-btn${primary && !video ? ' primary' : ''}`} data-variant={(primary && !video) ? 'primary' : undefined} disabled={!!busy} onClick={() => fileIn.current?.click()} data-testid="room3d-upload">
        <Icon name="cube" /> Upload 3D file
      </button>
    </div>
  );

  // No room yet: one line, so it never pushes the punch item's proof down.
  if (!scan && !busy) {
    return (
      <section className="hl-room3d one" data-testid="room3d" aria-label="Room in 3D">
        {pickers}
        <b className="hl-row" style={{ gap: 6 }}><Icon name="cube" /> Room in 3D</b>
        {/* One empty-state sentence everywhere (panel and portal, with or without video scan); the buttons say how. */}
        <span className="hl-room3d-one-text">No 3D view of this room yet.</span>
        {buttons(false)}
        {err && <div className="hl-msg error" role="alert" style={{ flexBasis: '100%' }}>{err}</div>}
        {view.note && <div className="hl-room3d-one-text" data-testid="room3d-note" style={{ flexBasis: '100%' }}>{view.note}</div>}
      </section>
    );
  }

  return (
    <section className="hl-room3d" data-testid="room3d" aria-label="Room in 3D">
      {pickers}
      <div className="hl-spread">
        <b className="hl-row" style={{ gap: 6 }}><Icon name="cube" /> Room in 3D</b>
        {/* Where the room came from is an honesty label: plain words, not a pill. */}
        {scan && <span className="hl-honest" data-testid="room3d-chip">{SOURCE_LABEL[scan.source]}</span>}
      </div>

      {busy ? (
        <div className="hl-room3d-empty" data-testid="room3d-busy" role="status">
          <Spinner />
          <span>{busy.label}{busy.of && busy.of > 1 ? ` ${busy.done ?? 0}/${busy.of}` : ''}</span>
          {busy.of && busy.of > 1 && <progress max={busy.of} value={busy.done ?? 0} />}
        </div>
      ) : scan && !open ? (
        <button type="button" className="hl-room3d-fold" data-testid="room3d-open" onClick={() => setOpen(true)}>
          {scan.source === 'sample' ? <img src={SAMPLE_THUMB} alt="" /> : <span className="hl-room3d-fold-icon"><Icon name="cube" size={26} /></span>}
          <span className="hl-room3d-fold-text">
            <span>{scan.pin ? `${issueKey} is pinned in the room.` : `The room is in 3D. Pin ${issueKey} in it.`}</span>
            <span className="hl-btn">Open 3D room</span>
          </span>
        </button>
      ) : scan ? (
        gl ? (
          <div className="hl-room3d-view">
            <Suspense fallback={<div className="hl-room3d-empty"><Spinner /></div>}>
              <RoomViewer issueKey={issueKey} scan={scan} canPin={canEdit} onPin={pin} />
            </Suspense>
          </div>
        ) : (
          <div className="hl-room3d-empty">3D needs WebGL, which is off in this browser. The file is on the work item: {scan.fileName}.</div>
        )
      ) : (
        <div className="hl-room3d-add">
          <span>{video ? 'Film the room for 10 seconds, or add a 3D file.' : 'Add the room as a 3D file to pin this punch item in it.'}</span>
          {buttons(false)}
        </div>
      )}

      {err && <div className="hl-msg error" role="alert">{err}</div>}
      {scan && open && canEdit && gl && !busy && <div className="hl-room3d-hint"><Icon name="pin" /> {scan.pin ? 'Pinned. Tap to move it.' : `Tap the room to pin ${issueKey}.`}</div>}

      {(open || !scan) && (
      <details className="hl-details" data-testid="room3d-details">
        <summary>{scan ? 'About this file' : 'How it works'}</summary>
        <div className="hl-details-body">
          {scan ? (
            <>
              <div>{scan.fileName}, {fmtSize(scan.bytes)}{scan.frames ? `, ${scan.frames} frames` : ''}{scan.model ? `, ${scan.model}` : ''}{scan.app ? `, ${scan.app}` : ''}</div>
              <div>{DETAIL[scan.source]} The pin shows where; it never changes what can close.</div>
              {view.note && <div data-testid="room3d-note">{view.note}</div>}
              {canEdit && !busy && <div style={{ marginTop: 8 }}>{buttons(false)}</div>}
            </>
          ) : (
            <>
              {video && <div>SmartSnagFix sends about 24 still frames to Meta's VGGT model, never the video, and saves the 3D file on this work item.</div>}
              <div>Free scanner apps export .glb or .ply from a phone video. On a LiDAR iPhone, SmartSnagFix Scan sends the room here.</div>
              {view.note && <div data-testid="room3d-note">{view.note}</div>}
            </>
          )}
        </div>
      </details>
      )}
    </section>
  );
}
