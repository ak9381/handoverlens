/** The canvas pixel ratio: capped at 1.75, and 1.5 on a screen under 600 px wide. */
export const dprCap = (): [number, number] => [1, typeof innerWidth === 'number' && innerWidth < 600 ? 1.5 : 1.75];

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
