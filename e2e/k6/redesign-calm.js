// The calm pass (15 Dec): fewer things on each screen, one decision and one primary action per screen per persona.
// For each screen it counts the visible controls and text blocks at 390 and 1440 px against a budget (the before
// numbers from 9dbd012 sit beside each budget in e2e/k6/calm/*.js), opens every new fold with the keyboard and checks
// it shows what it hides, and checks no layout shift. Run: k6 run e2e/k6/redesign-calm.js (HL_ONLY=<group> runs one).
import { browserScenario, thresholds } from './lib.js';
import { groups as panel } from './calm/panel.js';
import { groups as lists } from './calm/lists.js';
import { groups as dashboard } from './calm/dashboard.js';

const t = thresholds([]);
// Reloads and resets are part of the run; the vitals budget belongs to the journey suites.
delete t.browser_web_vital_lcp;
export const options = { scenarios: { calm: browserScenario({ maxDuration: '20m' }) }, thresholds: t };

const ALL = { ...panel, ...lists, ...dashboard };

export default async function () {
  for (const [name, run] of Object.entries(ALL)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    await run();
  }
}
