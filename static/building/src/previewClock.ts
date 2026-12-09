// The local preview's clock (mock mode only): real time pressed into Texas site hours, the demo property's zone.
// The mock service and the photo capture time share it, so a photo taken in the preview is never "in the future"
// or "before the item was raised" against the service's own clock. Inside Jira the real clock is used.
import { siteClock } from '@app/core/siteTime';

export const PREVIEW_ZONE = 'America/Chicago';
export const previewNow = siteClock(PREVIEW_ZONE);
