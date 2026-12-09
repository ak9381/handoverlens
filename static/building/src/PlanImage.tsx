// A unit type's plan image: the walk screen (tap to pin), the punch item's thumbnail and the setup preview.
// The demo's drawing is drawn in the browser (labelled Illustration); a builder's own plan comes from storage.
import { useEffect, useState } from 'react';
import { demoPlanPoint, demoPlanUrl } from '@app/seed/demoPlan';
import { call } from './api';

const cache = new Map<string, string>();

/** The image's data URL (undefined while it loads or when there is none), and whether loading it failed. */
export function usePlanLoad(typeId: string | undefined, plan: { at: string; illustration?: boolean } | undefined): { src?: string; failed: boolean } {
  const id = typeId && plan ? `${typeId}@${plan.at}` : '';
  const [src, setSrc] = useState<string | undefined>(() => (plan?.illustration && typeId ? demoPlanUrl(typeId) : cache.get(id)));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!typeId || !plan) return setSrc(undefined);
    // Each demo type has its own drawing (the hero unit 1204 is Type B).
    if (plan.illustration) return setSrc(demoPlanUrl(typeId));
    if (cache.has(id)) return setSrc(cache.get(id));
    let live = true;
    call<{ dataUrl?: string }>('getPlanImage', { typeId }).then((r) => {
      if (r.ok && r.data.dataUrl) cache.set(id, r.data.dataUrl);
      if (!live) return;
      if (!r.ok || !r.data.dataUrl) return setFailed(true);
      setSrc(r.data.dataUrl);
    });
    return () => {
      live = false;
    };
  }, [id]);
  return { src, failed };
}

/** The image's data URL, or undefined while it loads (or when there is none). */
export const usePlanImage = (typeId: string | undefined, plan: { at: string; illustration?: boolean } | undefined): string | undefined => usePlanLoad(typeId, plan).src;

/** Where a punch item's pin sits on the plan image (fractions), or undefined if it was pinned on a room, not the plan. */
export function pinOnImage(s: { pinOnPlan?: boolean; pinX?: number; pinY?: number; room: string }, illustration?: boolean, typeId?: string): { x: number; y: number } | undefined {
  if (s.pinOnPlan && typeof s.pinX === 'number' && typeof s.pinY === 'number') return { x: s.pinX, y: s.pinY };
  // The demo's drawing of that type follows its room boxes, so a room pin can be placed on it.
  if (illustration) return demoPlanPoint(s.room, s.pinX ?? 0.5, s.pinY ?? 0.5, typeId);
  return undefined;
}

/** A small plan with one pin, for the punch item. */
/** tone: the punch item's status colour, so a fixed problem's pin is not drawn red (neutral: ink, for no defect). */
export function PlanThumb({ typeId, plan, pin, label, tone = 'open' }: { typeId: string; plan: { at: string; illustration?: boolean }; pin?: { x: number; y: number }; label: string; tone?: 'open' | 'fixing' | 'verified' | 'neutral' }) {
  const src = usePlanImage(typeId, plan);
  if (!src || !pin) return null;
  return (
    <figure className="hl-planthumb" data-testid="plan-thumb">
      <span className="hl-planimg">
        <img src={src} alt={`Plan: ${label}`} />
        <span className={`hl-pin ${tone}`} style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }} aria-hidden="true" />
      </span>
      <figcaption>{plan.illustration ? 'On the plan (illustration)' : 'On the plan'}</figcaption>
    </figure>
  );
}
