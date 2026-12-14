// The local preview's clock (mock mode only): real time pressed into Texas site hours, the demo property's zone.
// The mock service and the photo capture time share it, so a photo taken in the preview is never "in the future"
// or "before the item was raised" against the service's own clock. Inside Jira the real clock is used.
import { siteClock } from '@app/core/siteTime';

export const PREVIEW_ZONE = 'America/Chicago';
const site = siteClock(PREVIEW_ZONE);
// How far the preview has moved on past real time, as if a hold or cure time had run (the mock keeps it with its data).
let ahead = 0;
export const previewNow = () => new Date(Date.parse(site()) + ahead).toISOString();
export const previewAhead = () => ahead;
/** Mock preview only: the clock moves on by ms (never back), so a step's hold or cure time can run in a test. */
export function setPreviewAhead(ms: number) {
  ahead = Math.max(0, ms);
}
