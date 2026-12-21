// Lane F, people hand-offs (design-research/viz-21dec/linkage/ROUND-1.md): each feature hands something to the next
// person on screen. One group per gap, clicked as a person would, then 390 px.
// Run: k6 run e2e/k6/handoffs.js (HL_ONLY=jiraKey runs one group; HL_URL for another preview port).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, ok, until, text, count, call, runGroups, sideways } from './lib.js';

const t = thresholds([]);
delete t.browser_web_vital_lcp;
export const options = { scenarios: { handoffs: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

// HL_AFTER=<folder> keeps a picture of each change (F-<name>.png).
const shot = (page, name) => (__ENV.HL_AFTER ? page.screenshot({ path: `${__ENV.HL_AFTER}/F-${name}.png` }) : undefined);
const seen = (page, sel, timeout = 10000) => page.locator(sel).first().waitFor({ timeout }).then(() => true, () => false);

/** F5. The key on the item drawer and the unit card is a link to the Jira work item (the mock opens its panel). */
async function jiraKey() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&snag=HL-3', '[data-testid="chain"]', { name: 'drawer' });
  try {
    ok(await seen(page, '[data-testid="jira-link-HL-3"]'), 'jiraKey: the drawer key is a link');
    const href = await page.evaluate(() => document.querySelector('[data-testid="jira-link-HL-3"]').getAttribute('href'));
    ok(href === '/browse/HL-3', `jiraKey: it points at the Jira work item (${href})`);
    await shot(page, '5-jira-key');
    const name = await page.evaluate(() => document.querySelector('[data-testid="jira-link-HL-3"]').getAttribute('aria-label'));
    ok(name === 'Open HL-3 in Jira', `jiraKey: its name says where it goes (${name})`);
    // Inside Jira's own issue panel the key is not a link to itself.
    await page.goto(BASE + '?mock&view=panel&issue=HL-3', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    ok((await count(page, '[data-testid="jira-link-HL-3"]')) === 0, 'jiraKey: the issue panel keeps a plain tag');
    const e = await errors();
    ok(e.length === 0, `jiraKey: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ jiraKey });
}
