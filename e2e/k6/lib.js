// Shared helpers for the k6 browser scripts. They drive the local preview in mock mode (the real service runs in the
// browser), so every timing here is what a user feels on this machine, with no Forge or network round trip.
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import encoding from 'k6/encoding';

export const BASE = __ENV.HL_URL || 'http://127.0.0.1:5173/';

/** Time from the click (or keypress) to the result being visible on screen, per key action. */
export const actionMs = new Trend('action_ms', true);
/** Time from navigation start to the persona's first screen being usable (its main element visible). */
export const readyMs = new Trend('ready_ms', true);

// 1 s per key action: the mock service runs in the page, so anything slower is the UI itself (render, re-encode a
// photo, save to IndexedDB). On a real site a Forge invoke adds roughly 300 to 800 ms on top, so 1 s here leaves the
// real thing under the 2 s point where a person on site starts to tap again.
export const ACTION_BUDGET_MS = 1000;
// 3 s for the first usable screen: the dev server serves unbundled modules, so a cold load is slower than a build.
export const READY_BUDGET_MS = 3000;

export function browserScenario(extra = {}) {
  return { executor: 'shared-iterations', vus: 1, iterations: 1, maxDuration: '5m', options: { browser: { type: 'chromium' } }, ...extra };
}

/** Thresholds: one line per named action so the summary shows each action's own numbers. */
export function thresholds(actions) {
  const t = { checks: ['rate==1'], ready_ms: [`max<${READY_BUDGET_MS}`], browser_web_vital_lcp: ['p(75)<2500'], browser_web_vital_cls: ['p(75)<0.1'] };
  for (const a of actions) t[`action_ms{action:${a}}`] = [`max<${ACTION_BUDGET_MS}`];
  return t;
}

function inPage() {
  window.__errs = [];
  window.__shifts = [];
  const keep = (m) => {
    if (!/unmount|DevTools|favicon/i.test(m)) window.__errs.push(m);
  };
  const ce = console.error.bind(console);
  console.error = (...a) => {
    keep(a.map(String).join(' '));
    ce(...a);
  };
  window.addEventListener('error', (e) => keep(`error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => keep(`unhandled rejection: ${e.reason && e.reason.message ? e.reason.message : e.reason}`));
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      const n = (e.sources || []).map((x) => x.node).find((x) => x && x.nodeType === 1);
      window.__shifts.push({ value: e.value, at: Math.round(e.startTime), node: n ? n.getAttribute('data-testid') || n.className || n.tagName : '' });
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

/** Opens a query on the preview in a fresh context and waits for the first usable element. */
export async function openPage(browser, query, readySel, { width = 1440, height = 900, name = 'open' } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  // Page errors, console errors and layout shifts, collected in the page from its first line. k6 runs an init script
  // only when it is given as a string, so the function goes in as source.
  await context.addInitScript(`(${inPage.toString()})()`);
  const errors = () => page.evaluate(() => window.__errs);
  const t0 = Date.now();
  await page.goto(BASE + query, { waitUntil: 'load' });
  await page.locator(readySel).first().waitFor({ state: 'visible' });
  readyMs.add(Date.now() - t0, { screen: name });
  return { context, page, errors };
}

/** Runs act(), then waits for the visible result; records click to visible as one action. */
export async function timed(name, act, result) {
  const t0 = Date.now();
  await act();
  await result();
  const ms = Date.now() - t0;
  actionMs.add(ms, { action: name });
  if (__ENV.HL_DEBUG) console.log(`${name} ${ms} ms`);
  return ms;
}

export const visible = (page, sel, timeout = 10000) => () => page.locator(sel).first().waitFor({ state: 'visible', timeout });
export const text = async (page, sel) => {
  try {
    return await page.locator(sel).first().innerText();
  } catch {
    return '';
  }
};
export const count = (page, sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
export const ok = (cond, msg) => check(null, { [msg]: () => !!cond });

/** Gives a file input a picture the way a phone camera would: through the real input and its change event. */
export const pickPhoto = (page, sel, file) => page.setInputFiles(sel, file);

/** A photo from the demo's own AI sample set, read once in the init stage (k6 wants the bytes as base64). */
export function seedPhoto(openFn, kind) {
  return { name: `${kind}.jpg`, mimeType: 'image/jpeg', buffer: encoding.b64encode(openFn(`../../static/building/public/seed/${kind}.jpg`, 'b')) };
}
