// List rows: the photo slot every row leads with (waiting list, contractor queue, bill lines) and the words rows share.
// The square keeps its size while the photo loads, so a row never moves; no photo is the drawn camera in a dashed square.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { illustrationUrl, isSeedPhoto, seedSampleUrl } from '@app/seed/illustrations';
import { call } from './api';
import { Icon } from './icons';
import { Thumb } from './Decide';
import { Ringed } from './Clip';

export type RowPhoto = { key: string; hint: string; /** Where the person pointed on the photo (0..1): the ring is drawn there. */ spot?: { x: number; y: number } };

/** The decision a waiting row asks for, in one word: rows are grouped under it, in this order. */
export const DECISIONS = ['Triage', 'Video check', 'Check', 'Sign', 'Approve plan', 'Who pays', 'Fix plan'] as const;
export type Decision = (typeof DECISIONS)[number];
export function decisionOf(what: string): Decision {
  if (/^Triage/i.test(what)) return 'Triage';
  if (/^Check the video/i.test(what)) return 'Video check';
  if (/^Sign/i.test(what)) return 'Sign';
  if (/^Approve the fix plan/i.test(what)) return 'Approve plan';
  if (/who pays/i.test(what)) return 'Who pays';
  if (/fix plan/i.test(what)) return 'Fix plan';
  return 'Check'; // the claim, the crew on a step, the root cause
}
/** A capture from the Capture app (the server sends source; older data says so in the job's words). */
export const fromPhone = (a: { what: string; source?: string }) => a.source === 'field' || /phone/i.test(a.what);
/** The waiting rows grouped by decision, in DECISIONS order; empty groups left out. */
export function byDecision<A extends { what: string }>(approvals: A[]): { word: Decision; items: A[] }[] {
  return DECISIONS.map((word) => ({ word, items: approvals.filter((a) => decisionOf(a.what) === word) })).filter((g) => g.items.length);
}

/** "1 day overdue", "12 days overdue": one format for every list (never "12d"). */
export const overdueWords = (days: number) => `${days} ${days === 1 ? 'day' : 'days'} overdue`;

/** What a key shows: a stored photo (read from the server), or for seeded demo evidence its AI sample or drawing. */
export function seedPicture(p: RowPhoto): { src: string; sample: boolean; alt: string } | null {
  if (!isSeedPhoto(p.key)) return null;
  const sample = seedSampleUrl(p.key, p.hint);
  return { src: sample ?? illustrationUrl(p.hint), sample: !!sample, alt: `${sample ? 'AI-generated sample photo' : 'Illustration'}: ${p.hint}` };
}

const PHONE = '(max-width: 760px)';
const subscribe = (fn: () => void) => {
  const m = matchMedia(PHONE);
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
};
/** True on a phone-width screen, following a resize or rotation. */
export const usePhone = () => useSyncExternalStore(subscribe, () => matchMedia(PHONE).matches, () => false);

/**
 * size: the square on a desktop row; under 760 px the CSS makes it 64. phoneOnly: the list rows show photos on a
 * phone only (plan cut 4, 16 Dec): on a desktop nothing renders and no photo is read.
 */
export default function RowThumb({ photo, size = 56, phoneOnly }: { photo?: RowPhoto; size?: 40 | 56 | 64; phoneOnly?: boolean }) {
  const phone = usePhone();
  const off = phoneOnly && !phone;
  const seeded = photo ? seedPicture(photo) : null;
  // undefined while a stored photo loads; null when the store has none for the key (or the read failed).
  const [src, setSrc] = useState<string | null | undefined>();
  useEffect(() => {
    setSrc(undefined);
    if (off || !photo || isSeedPhoto(photo.key)) return;
    let live = true;
    call<{ dataUrl?: string }>('getPhoto', { photoKey: photo.key }).then((r) => live && setSrc(r.ok && r.data.dataUrl ? r.data.dataUrl : null));
    return () => {
      live = false;
    };
  }, [photo?.key, off]);
  if (off) return null;
  if (seeded) {
    return (
      <span className="hl-rowthumb" data-testid="row-thumb" title={seeded.alt}>
        <Ringed spot={seeded.sample ? photo!.spot : undefined} className="fill"><Thumb src={seeded.src} alt={seeded.alt} size={size} /></Ringed>
        {seeded.sample && <span className="hl-rowthumb-tag" aria-hidden="true" style={photo!.spot && photo!.spot.y > 0.5 ? { top: 1, bottom: 'auto' } : undefined}>AI sample</span>}
      </span>
    );
  }
  if (photo && src) return <span className="hl-rowthumb" data-testid="row-thumb"><Ringed spot={photo.spot} className="fill"><Thumb src={src} alt={`Photo: ${photo.hint}`} size={size} /></Ringed></span>;
  if (photo && src === undefined) return <span className="hl-rowthumb wait" data-testid="row-thumb" role="img" aria-label="Loading photo" />;
  return (
    <span className="hl-rowthumb none" data-testid="row-thumb-none" role="img" aria-label="No photo">
      <Icon name="camera" size={18} />
      <span aria-hidden="true">No photo</span>
    </span>
  );
}
