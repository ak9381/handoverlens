// The video check on a critical step (docs/superpowers/specs/2026-12-18-site-engineer-inspection-design.md).
// The contractor records up to 30 s and says what he did; the phone keeps 6 frames and the words, never the video.
// The AI check marks it Green or Suspicious. The site engineer approves, visits within 24 hours, or rejects.
import { useEffect, useRef, useState } from 'react';
import type { Inspection as Ins } from '@app/core/types';
import { FRAME_PX, FRAMES, MAX_FINDING_PHOTOS, NOTE_MAX, TRANSCRIPT_MAX, VIDEO_MAX_S, clockWords, markLine, reasonFrame, videoIn, visitClock } from '@app/core/inspection';
import type { SnagChain } from '@app/service/service';
import { call } from './api';
import { usePhotoUrl } from './BeforeAfter';
import { Icon } from './icons';
import { preparePhoto } from './photo';
import { previewNow } from './previewClock';
import { SayButton } from './speech';
import { ErrorMsg } from './ui';
import { shortTime, zoneOf } from './clock';
import { videoFrames } from './videoFrames';

const VIDEO_MAX_AGE_MS = 24 * 3600_000;
import './styles/inspect.css';

/** 170 KB of JPEG as a data URL. */
const FRAME_CHARS = 230_000;
type Stage = SnagChain['stages'][number];
type Act = (name: string, p: unknown, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string })) => Promise<any>;

/**
 * The contractor's side, in the panel, the web walk and the portal: record, say what he did, send. send gets the
 * frames as JPEG data URLs and the words, and resolves true once saved. Sent: he waits.
 */
export function RecordVideo({ seq, sent, why, send }: { seq: number; sent: boolean; why?: string; send: (frames: string[], said: string) => Promise<boolean> }) {
  const input = useRef<HTMLInputElement>(null);
  const [frames, setFrames] = useState<string[]>([]);
  const [said, setSaid] = useState('');
  const [reading, setReading] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (sent) {
    return (
      <p className="hl-inspect-wait" data-testid={`inspect-wait-${seq}`} role="status">
        <Icon name="clock" size={16} />
        <span>Wait for the site engineer to check step {seq}.</span>
      </p>
    );
  }
  const onFile = async (f?: File | null) => {
    setErr(null);
    if (!f) return;
    // A library video (say, from hands-free glasses) must be fresh: older than a day is not proof of today's step.
    if (f.lastModified && Date.now() - f.lastModified > VIDEO_MAX_AGE_MS) {
      setErr('This video is more than a day old. Record the step again.');
      return;
    }
    setReading(0);
    try {
      const got = await videoFrames(f, FRAMES, setReading, { longSide: FRAME_PX, maxSeconds: VIDEO_MAX_S, frameChars: FRAME_CHARS });
      // The server takes 6 different frames: a still video gives the same picture six times.
      if (new Set(got).size < FRAMES) throw new Error('The frames are all the same. Record the video again, moving along the work.');
      setFrames(got);
    } catch (e) {
      setFrames([]);
      setErr(e instanceof Error ? e.message : 'This video could not be read.');
    } finally {
      setReading(null);
    }
  };
  const ready = frames.length > 0 && said.trim().length >= 3;
  return (
    <div className="hl-card-box hl-inspect-rec" data-testid={`record-video-${seq}`}>
      <p className="hl-inspect-lead">{why ?? `Step ${seq} is hard to check once covered.`} Record a 30 second video and say what you did.</p>
      {/* No capture attribute: the phone offers the camera or its library, so a video from hands-free glasses can be picked. */}
      <input ref={input} type="file" accept="video/*" hidden data-testid={`video-input-${seq}`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      {frames.length > 0 && (
        <ol className="hl-inspect-frames" aria-label="Frames kept from the video">
          {frames.map((f, i) => <li key={i}><img src={f} alt={`Frame ${i + 1}`} /></li>)}
        </ol>
      )}
      {err && <ErrorMsg message={err} />}
      {frames.length > 0 && (
        <>
          <button type="button" className="hl-btn subtle" disabled={reading !== null || busy} data-testid={`video-pick-${seq}`} onClick={() => input.current?.click()}>Record again</button>
          <div className="hl-field">
            <label htmlFor={`said-${seq}`}>What you did</label>
            <textarea id={`said-${seq}`} className="hl-input" rows={2} maxLength={TRANSCRIPT_MAX} value={said} data-testid={`video-said-${seq}`} onChange={(e) => setSaid(e.target.value)} />
            <SayButton label="Say it" testid={`video-say-${seq}`} onText={(t) => setSaid((x) => `${x ? `${x} ` : ''}${t}`.slice(0, TRANSCRIPT_MAX))} />
          </div>
        </>
      )}
      {/* The pinned bar's one live action: Record the video, then Send video once the frames and his words are in. */}
      <div className="hl-savebar">
        {frames.length === 0 ? (
          <button type="button" className="hl-btn big primary hl-camera-btn" data-variant="primary" disabled={reading !== null || busy} data-testid={`video-pick-${seq}`} onClick={() => input.current?.click()}>
            <Icon name="camera" size={20} /> {reading !== null ? `Reading frame ${reading} of ${FRAMES}` : `Record the video of step ${seq}`}
          </button>
        ) : (
          <button
            type="button"
            className="hl-btn big primary"
            data-variant="primary"
            disabled={!ready || busy}
            data-testid={`video-send-${seq}`}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                if (await send(frames, said.trim())) setFrames([]);
              } catch (e) {
                setErr(e instanceof Error ? e.message : 'The video was not sent.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Sending' : 'Send video'}
          </button>
        )}
      </div>
    </div>
  );
}

/** The panel's send: each frame through uploadPhoto (as step photos), then the video with its words. */
export function panelVideo(issueKey: string, seq: number, act: Act) {
  return async (frames: string[], said: string) => {
    const keys: string[] = [];
    for (const f of frames) {
      const r = await call<{ photoKey: string }>('uploadPhoto', { issueKey, dataUrl: f });
      if (!r.ok) throw new Error(r.error.message);
      keys.push(r.data.photoKey);
    }
    return !!(await act('inspectVideo', { seq, frames: keys, transcript: said }, `Video of step ${seq} sent.`));
  };
}

function Frame({ photoKey, n, mark, onOpen, open, testid }: { photoKey: string; n: number; mark: boolean; onOpen: () => void; open: boolean; testid: string }) {
  const { url } = usePhotoUrl(photoKey);
  return (
    <li>
      <button type="button" className={`hl-inspect-frame${mark ? ' marked' : ''}${open ? ' open' : ''}`} aria-label={`Frame ${n}${mark ? ', the video check names it' : ''}`} aria-pressed={open} onClick={onOpen} data-testid={testid}>
        {url ? <img src={url} alt="" /> : <span className="hl-inspect-ph" />}
        <span className="hl-inspect-n">{n}</span>
      </button>
    </li>
  );
}

function BigFrame({ photoKey, n }: { photoKey: string; n: number }) {
  const { url } = usePhotoUrl(photoKey);
  const img = useRef<HTMLImageElement>(null);
  // A tap on a reason lower down jumps here: the moment comes into view.
  useEffect(() => { img.current?.scrollIntoView?.({ block: 'nearest' }); }, [n, url]);
  return url ? <img ref={img} className="hl-photo big hl-inspect-big" src={url} alt={`Frame ${n} of the video`} data-testid="inspect-big" data-frame={n} /> : null;
}

/** The video's frames in a row, the ones the AI check names marked; a tap opens one large under the row. */
export function FrameStrip({ frames, named, testid, at, onAt }: { frames: string[]; named?: { frame?: number }[]; testid?: string; /** The open frame, when the caller holds it. */ at?: number | null; onAt?: (n: number | null) => void }) {
  const [own, setOwn] = useState<number | null>(null);
  const open = at !== undefined ? at : own;
  const setOpen = onAt ?? setOwn;
  const marked = new Set((named ?? []).map((x) => x.frame).filter((x): x is number => !!x));
  return (
    <>
      <ol className={`hl-inspect-frames${testid ? ' in-card' : ''}`} aria-label="Frames of the video" data-testid={testid}>
        {frames.map((k, i) => <Frame key={k} photoKey={k} n={i + 1} mark={marked.has(i + 1)} open={open === i + 1} onOpen={() => setOpen(open === i + 1 ? null : i + 1)} testid={testid ? `${testid}-${i + 1}` : `inspect-frame-${i + 1}`} />)}
      </ol>
      {open !== null && frames[open - 1] && <BigFrame photoKey={frames[open - 1]} n={open} />}
    </>
  );
}

/**
 * The site engineer's side: the note (the mark and one reason), the frames, then what he said and the reasons behind a
 * tap. He approves, visits within 24 hours, or rejects; decide is the approve and reject form, with its crew count.
 */
export function CheckVideo({ data, stage: s, act, busy, decide }: { data: SnagChain; stage: Stage; act: Act; busy: boolean; decide: (visit: React.ReactNode) => React.ReactNode }) {
  const ins = s.record?.inspection as Ins | undefined;
  const [at, setAt] = useState<number | null>(null);
  if (!videoIn(ins)) {
    return (
      <div className="hl-card-box" data-testid={`inspect-${s.seq}`}>
        <p className="hl-inspect-lead">Step {s.seq} waits for the contractor's video.</p>
      </div>
    );
  }
  const frames = ins!.frames!;
  const r = ins!.report;
  const tone = r?.status === 'ready' ? r.mark : 'none';
  const clock = visitClock(ins, previewNow());
  return (
    <div className="hl-card-box hl-inspect" data-testid={`inspect-${s.seq}`} data-mark={tone}>
      <p className="hl-inspect-mark" data-testid={`inspect-mark-${s.seq}`}>
        <span className="hl-inspect-dot" aria-hidden="true" />
        {markLine(ins)}
      </p>
      <FrameStrip frames={frames} named={r?.reasons} at={at} onAt={setAt} />
      <details className="hl-inspect-more" data-testid={`inspect-more-${s.seq}`}>
        <summary>What he said and why</summary>
        <p className="hl-inspect-said">"{ins!.transcript}"</p>
        {!!r?.reasons.length && (
          <ul className="hl-inspect-reasons">
            {r.reasons.map((x, i) => {
              // Play this moment: the reason's frame opens large above, where the video showed it.
              const n = reasonFrame(x, frames.length);
              return <li key={i}>{n ? <button type="button" className="hl-link hl-inspect-moment" data-testid={`inspect-moment-${n}`} aria-label={`Show frame ${n}`} onClick={() => setAt(n)}><b>Frame {n}.</b></button> : x.quote ? <b>"{x.quote}" </b> : null}{n ? ' ' : ''}{x.text}</li>;
            })}
          </ul>
        )}
        {r?.look && <p>Look at: {r.look}</p>}
      </details>
      {r?.status === 'error' && (
        <button type="button" className="hl-btn" disabled={busy} data-testid={`inspect-again-${s.seq}`} onClick={() => act('inspectRead', { seq: s.seq }, 'Video check ran again.')}>Run the video check again</button>
      )}
      {clock && (
        <p className={`hl-inspect-clock${clock.late ? ' late' : ''}`} data-testid={`inspect-clock-${s.seq}`} role="status">
          <Icon name="clock" size={16} />
          {clockWords(clock, previewNow())}
        </p>
      )}
      {ins!.visit && !ins!.findings ? (
        <VisitFindings issueKey={data.snag.issueKey} seq={s.seq} act={act} busy={busy} zone={zoneOf(data.rules)} />
      ) : (
        <>
          {ins!.findings && <p className="hl-inspect-said" data-testid={`inspect-findings-${s.seq}`}>On site: {ins!.findings.note || `${ins!.findings.photos.length} photos`}</p>}
          {decide(ins!.visit ? null : (
            <button type="button" className="hl-btn" disabled={busy} data-testid={`inspect-visit-${s.seq}`} onClick={() => act('inspectVisit', { seq: s.seq }, `You visit step ${s.seq} within 24 hours.`)}>
              Visit within 24 hours
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/** After the visit: app camera photos (stamped like step photos) and one line. Then Approve or Reject. */
function VisitFindings({ issueKey, seq, act, busy, zone }: { issueKey: string; seq: number; act: Act; busy: boolean; zone?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<{ photoKey: string; preview: string; capturedAt: string }[]>([]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const onFile = async (f?: File | null) => {
    setErr(null);
    if (!f) return;
    try {
      const p = await preparePhoto(f);
      const r = await call<{ photoKey: string }>('uploadPhoto', { issueKey, dataUrl: p.dataUrl });
      if (r.ok) setPhotos((x) => [...x, { photoKey: r.data.photoKey, preview: p.dataUrl, capturedAt: p.capturedAt }].slice(0, MAX_FINDING_PHOTOS));
      else setErr(r.error.message);
    } catch {
      setErr('That file could not be read as a photo.');
    }
  };
  return (
    <div className="hl-inspect-visit" data-testid={`inspect-findings-form-${seq}`}>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden data-testid={`inspect-photo-input-${seq}`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      {photos.length > 0 && (
        <ol className="hl-inspect-frames">
          {photos.map((p, i) => <li key={p.photoKey} className="hl-inspect-shot"><img src={p.preview} alt={`Visit photo ${i + 1}`} /><span className="hl-inspect-n" data-testid={`inspect-photo-stamp-${i + 1}`}>{shortTime(p.capturedAt, zone)}</span></li>)}
        </ol>
      )}
      {photos.length < MAX_FINDING_PHOTOS && (
        <button type="button" className={`hl-btn big ${photos.length ? '' : 'primary'}`} data-variant={photos.length ? undefined : 'primary'} data-testid={`inspect-photo-${seq}`} onClick={() => input.current?.click()}>
          <Icon name="camera" size={20} /> {photos.length ? 'Add photo' : 'Take photo'}
        </button>
      )}
      {err && <ErrorMsg message={err} />}
      <div className="hl-field">
        <label htmlFor={`visit-note-${seq}`}>What you saw</label>
        <input id={`visit-note-${seq}`} className="hl-input" maxLength={NOTE_MAX} value={note} data-testid={`inspect-note-${seq}`} onChange={(e) => setNote(e.target.value)} />
      </div>
      <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy || !photos.length} data-testid={`inspect-save-${seq}`} onClick={() => act('inspectFindings', { seq, photos: photos.map((p) => p.photoKey), capturedAt: photos.map((p) => p.capturedAt), note }, `Visit to step ${seq} saved.`)}>
        Save visit
      </button>
    </div>
  );
}
