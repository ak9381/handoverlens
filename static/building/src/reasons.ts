// A hold reason in 1 to 3 words, with an icon, for the reason chips in viz.tsx. Plain TypeScript (no JSX), so the
// root unit tests can check it.

/** The icons a reason chip uses (all of them names in icons.tsx). */
export type ReasonIcon = 'warning' | 'eyeOff' | 'ruler' | 'scale' | 'repeat' | 'tag' | 'crew' | 'lock' | 'camera' | 'clock' | 'check' | 'info';

/** A hold reason in 1 to 3 words, with an icon. The full sentence stays on the chip (title and screen reader text). */
export function reasonShort(text: string): { label: string; icon: ReasonIcon } {
  const t = text.toLowerCase();
  if (t.startsWith('override')) return { label: 'override', icon: 'warning' };
  if (/not seen on site/.test(t)) return { label: 'not seen', icon: 'eyeOff' };
  if (/not inspected/.test(t)) return { label: 'not inspected', icon: 'ruler' };
  if (/needs at your norm|over norm/.test(t)) return { label: 'over norm', icon: 'scale' };
  if (/over allowance/.test(t)) return { label: 'over allowance', icon: 'scale' };
  if (/already (certified|counted|paid)/.test(t)) return { label: 'already paid', icon: 'repeat' };
  if (/no rate/.test(t)) return { label: 'no rate', icon: 'tag' };
  if (/your rate is/.test(t)) return { label: 'over your rate', icon: 'tag' };
  if (/no (muster|headcount|crew count)/.test(t)) return { label: 'no crew count', icon: 'crew' };
  // "came back as HL-19, held until it is proven": a first visit's lump sum held while its comeback is open.
  if (/came back/.test(t)) return { label: 'came back', icon: 'repeat' };
  if (/not verified/.test(t)) return { label: 'not verified', icon: 'lock' };
  if (/no matching proof/.test(t)) return { label: 'no proof', icon: 'camera' };
  if (/over contract/.test(t)) return { label: 'over contract', icon: 'warning' };
  if (/waiting/.test(t)) return { label: 'waiting', icon: 'clock' };
  if (/sent back/.test(t)) return { label: 'sent back', icon: 'repeat' };
  if (/accepted/.test(t)) return { label: 'accepted', icon: 'check' };
  if (/within/.test(t)) return { label: 'within', icon: 'scale' };
  return { label: t.split(/\s+/).slice(0, 3).join(' '), icon: 'info' };
}
