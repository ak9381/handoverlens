// What a phone capture adds to a photo wherever it shows: the ring where the person pointed, and Play for the
// point-and-speak clip (the item's clip.mp4 attachment), played in place.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { call } from './api';
import { Icon } from './icons';
import { coverSpot, type Spot } from './spot';
import type { Region } from '@app/core/look';
import './styles/clip.css';

/**
 * Wraps one photo: with a spot, the "pointed here" ring is drawn on it, following the photo's crop. With a region (a
 * photo read's box that passed lookRegion), a thin outline is drawn around the defect the same way.
 */
export function Ringed({ spot, region, children, className = '' }: { spot?: Spot; region?: Region; children: ReactNode; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<Spot | null>(null);
  const [out, setOut] = useState<{ a: Spot; b: Spot } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || (!spot && !region)) return (setAt(null), setOut(null));
    const place = () => {
      const img = el.querySelector('img');
      if (!img?.naturalWidth) return;
      const r = img.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) return;
      const map = (s: Spot) => {
        const p = coverSpot({ w: img.naturalWidth, h: img.naturalHeight }, { w: r.width, h: r.height }, s);
        return { x: (r.left - b.left + p.x * r.width) / b.width, y: (r.top - b.top + p.y * r.height) / b.height };
      };
      if (spot) setAt(map(spot));
      setOut(region ? { a: map(region), b: map({ x: region.x + region.w, y: region.y + region.h }) } : null);
    };
    place();
    // A photo's load event does not bubble: it is caught on the way down.
    el.addEventListener('load', place, true);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('load', place, true);
      ro?.disconnect();
    };
  }, [spot?.x, spot?.y, region?.x, region?.y, region?.w, region?.h]);
  if (!spot && !region) return <>{children}</>;
  return (
    <span className={`hl-ringed ${className}`} ref={box} data-testid="ringed">
      {children}
      {spot && at && <i className="hl-ring" data-testid="spot-ring" title="Pointed here" style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }} />}
      {out && <i className="hl-region" data-testid="look-region" title="The photo read's outline" style={{ left: `${out.a.x * 100}%`, top: `${out.a.y * 100}%`, width: `${(out.b.x - out.a.x) * 100}%`, height: `${(out.b.y - out.a.y) * 100}%` }} />}
      {spot && <span className="hl-sr" data-sr>The ring marks where the person pointed.</span>}
      {region && <span className="hl-sr" data-sr>The outline marks the defect the photo read found.</span>}
    </span>
  );
}

type Got = { dataUrl?: string; tooBig?: boolean; sampleUrl?: string };

/**
 * The clip as a blob: URL the page can play. The live app's content policy already plays blob: video (the room scan
 * reads its frames that way); a data: URL as a video source is not something it is known to allow.
 */
function blobUrl(dataUrl: string): string | null {
  const m = /^data:(video\/mp4);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: m[1] }));
  } catch {
    return null;
  }
}

/**
 * Play for an item's clip. A tap reads the clip and plays it in place of the button; a clip too large to send, or one
 * that cannot be read, becomes a link to the Jira attachment (url) when there is one. row: the small round button on a
 * list row, where the clip opens under the row.
 */
export function ClipPlay({ issueKey, url, row }: { issueKey: string; url?: string; row?: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [src, setSrc] = useState<string | null>(null);
  // The blob is given back when the clip closes or the row goes away.
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  const play = async () => {
    setState('busy');
    const r = await call<Got>('getClip', { issueKey });
    // The demo's sample clip ships with the UI: read as a blob, like a clip from Jira.
    const sample = r.ok && r.data.sampleUrl ? await fetch(r.data.sampleUrl).then((x) => (x.ok ? x.blob() : null)).catch(() => null) : null;
    const url = sample ? URL.createObjectURL(new Blob([sample], { type: 'video/mp4' })) : r.ok && r.data.dataUrl ? blobUrl(r.data.dataUrl) : null;
    if (url) setSrc(url);
    setState(url ? 'idle' : 'failed');
  };
  if (src) {
    return (
      <span className={`hl-clip${row ? ' row' : ''}`} data-testid={`clip-video-${issueKey}`}>
        {/* A phone clip has speech and no caption file: the words are the item's own text beside it. */}
        <video src={src} controls autoPlay playsInline aria-label={`Clip for ${issueKey}`} onEnded={() => row && setSrc(null)} onError={() => { setSrc(null); setState('failed'); }} />
        <button type="button" className="hl-link" onClick={() => setSrc(null)} data-testid={`clip-close-${issueKey}`}>Close the clip</button>
      </span>
    );
  }
  if (state === 'failed') {
    return url
      ? <a className={`hl-cliplink${row ? ' row' : ''}`} href={url} target="_blank" rel="noreferrer" data-testid="clip-link">Open the clip in Jira</a>
      : <span className={`hl-clip-none${row ? ' row' : ''}`} role="status" data-testid={`clip-failed-${issueKey}`}>The clip could not be played.</span>;
  }
  return (
    <button type="button" className={`hl-clipplay${row ? ' row' : ''}`} disabled={state === 'busy'} onClick={play} data-testid={`clip-play-${issueKey}`} aria-label={`Play the clip for ${issueKey}`} title="Play the clip">
      <Icon name="play" size={row ? 14 : 16} />
      {!row && <span>Play the clip</span>}
    </button>
  );
}

/** A list row with a clip: the row and, beside it, its Play (a button cannot sit inside the row's own button). */
export function ClipRow({ issueKey, clip, children }: { issueKey: string; clip?: boolean; children: ReactNode }) {
  if (!clip) return <>{children}</>;
  return (
    <div className="hl-cliprow">
      {children}
      <ClipPlay issueKey={issueKey} row />
    </div>
  );
}
