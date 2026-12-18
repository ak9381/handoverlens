/** The canvas pixel ratio: capped at 1.75, and 1.5 on a screen under 600 px wide. */
export const dprCap = (): [number, number] => [1, typeof innerWidth === 'number' && innerWidth < 600 ? 1.5 : 1.75];

/** The middle value: on-demand frames come in bursts, and the first frame of each burst carries the idle gap before it. */
export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
