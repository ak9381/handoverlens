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

/**
 * The item panel opens folded (16 Dec): the next step, the one action and the job card, with the rest behind "Photos,
 * steps and history". The tab remembers the fold once a person opens it (sessionStorage hl-rest), so the journeys here
 * run as that person and still reach every part of the panel. `folded: true` opens it as a first visit does.
 */
export const REST_OPEN = "try { sessionStorage.setItem('hl-rest', '1'); } catch (e) {}";

/** Opens a query on the preview in a fresh context and waits for the first usable element. */
export async function openPage(browser, query, readySel, { width = 1440, height = 900, name = 'open', list = false, folded = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  if (!folded) await context.addInitScript(REST_OPEN);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  // Page errors, console errors and layout shifts, collected in the page from its first line. k6 runs an init script
  // only when it is given as a string, so the function goes in as source.
  await context.addInitScript(`(${inPage.toString()})()`);
  const errors = () => page.evaluate(() => window.__errs);
  const t0 = Date.now();
  try {
    await page.goto(BASE + query, { waitUntil: 'load' });
    await page.locator(readySel).first().waitFor({ state: 'visible' });
  } catch (e) {
    // k6 allows one context at a time: a screen that never gets ready must not take the next groups down with it.
    await context.close();
    throw e;
  }
  readyMs.add(Date.now() - t0, { screen: name });
  // The dashboard opens on the tower on every visit; a test of the lists opens them with List, as a person does. A
  // later load opens on the tower again: a test that needs the lists after it links a tab (?tab=site) or calls showList.
  if (list) await showList(page);
  return { context, page, errors };
}

/** Opens the dashboard's lists from the tower with the List switch (each load opens on the tower again). */
export async function showList(page) {
  const sw = page.locator('[data-testid="view-list"][aria-pressed="false"]');
  if (!(await sw.waitFor({ timeout: 5000 }).then(() => true, () => false))) return;
  if (!(await page.locator('[data-testid="dashboard"][data-view="tower"]').count())) return;
  await sw.click();
  await page.locator('#dash-panel').waitFor();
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

/** waitForFunction as a yes or no, so a check can say what it saw instead of throwing. */
export const until = (page, fn, arg, timeout = 10000) => page.waitForFunction(fn, { timeout }, arg).then(() => true, () => false);
/**
 * The page's mock-mode hook (window.__hlTest, static/building/src/mock.ts): the service as the UI calls it, on the dev
 * server and on a production preview alike. Waits for the hook (the mock starts with the page's first call); no
 * import from /src, which a preview does not serve.
 */
export const testHook = (page) => page.waitForFunction(() => !!window.__hlTest, { timeout: 20000 });
/** Calls the service the way the UI does (mock mode), as whoever the page is acting as. */
export const call = async (page, name, payload = {}) => {
  await testHook(page);
  return page.evaluate(([n, p]) => window.__hlTest.call(n, p), [name, payload]);
};
/**
 * The crew's video of a critical step (6 sample frames and a line), as a service call: only when the step waits for it.
 * Approving the step needs it; asRole sends it first when it approves one.
 */
export const sendVideo = async (page, issueKey, seq) => {
  await testHook(page);
  return page.evaluate(async ([k, n]) => {
    const api = window.__hlTest;
    const c = await api.call('getSnagChain', { issueKey: k });
    const st = c.ok ? c.data.stages.find((s) => s.seq === n) : undefined;
    if (!st || st.status !== 'witness_pending' || (st.record && st.record.inspection && st.record.inspection.frames && st.record.inspection.frames.length)) return null;
    await api.call('setActingRole', { role: 'contractor', issueKey: k });
    // Six different JPEG frames, new to the item (a redo after a reject needs a new video).
    const frames = [];
    for (let i = 0; i < 6; i++) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 48;
      const g = c.getContext('2d');
      g.fillStyle = `rgb(${(n * 40 + i * 30) % 255},${(Date.now() + i * 17) % 255},${(i * 61) % 255})`;
      g.fillRect(0, 0, 64, 48);
      g.fillStyle = '#fff';
      g.fillRect(i * 8, 0, 8, 48);
      const up = await api.call('uploadPhoto', { issueKey: k, dataUrl: c.toDataURL('image/jpeg', 0.9) });
      if (!up.ok) return up;
      frames.push(up.data.photoKey);
    }
    return api.call('inspectVideo', { issueKey: k, seq: n, frames, transcript: 'Done as the procedure says.' });
  }, [issueKey, seq]);
};
/** Calls the service as one demo role, taking the labelled demo override when the same person played an earlier role (as e2e/shots.mjs does). */
export const asRole = async (page, issueKey, role, name, payload = {}) => {
  await testHook(page);
  if (name === 'witnessStage' && payload.decision === 'witnessed') await sendVideo(page, issueKey, payload.seq);
  return page.evaluate(async ([k, r, n, p]) => {
    const api = window.__hlTest;
    await api.call('setActingRole', { role: r, issueKey: k });
    let out = await api.call(n, { issueKey: k, ...p });
    if (!out.ok && out.error.code === 'SOD_VIOLATION') out = await api.call(n, { issueKey: k, ...p, demoOverride: true });
    return out;
  }, [issueKey, role, name, payload]);
};
/** Mock preview only: moves the preview's clock on by ms, as if a hold or cure time had run. */
export const previewWait = (page, ms) => call(page, 'previewWait', { ms });
/** Layout shift so far on this page, with its larger entries named, from the observer openPage installs. */
export async function shiftSoFar(page) {
  const s = await page.evaluate(() => window.__shifts);
  return { total: s.reduce((a, x) => a + x.value, 0), big: s.filter((x) => x.value > 0.005).map((x) => `${x.value.toFixed(3)} ${x.node} at ${x.at} ms`).join(', ') };
}
/** How far the page scrolls sideways, and the first elements past the right edge. */
export const sideways = (page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => {
      const b = e.getBoundingClientRect();
      return b.width > 0 && b.right > vw + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="overflow"], [data-scroll-x], table, canvas');
    }).slice(0, 3).map((e) => `${e.getAttribute('data-testid') || e.className || e.tagName} right ${Math.round(e.getBoundingClientRect().right)}`);
    return { scroll: document.scrollingElement.scrollWidth - vw, wide };
  });
/** En and em dashes and the middle dot: never in visible words (owner's rule). */
export const BANNED_MARKS = /[–—·]/;
/** Each place a banned mark shows in the page's visible text, with a few words around it. */
export const bannedMarks = (page) =>
  page.evaluate((src) => {
    const re = new RegExp(src, 'g');
    const t = document.body.innerText;
    return [...t.matchAll(re)].slice(0, 5).map((m) => t.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' '));
  }, BANNED_MARKS.source);
/** A full page screenshot to HL_SHOTS (a folder), when set; never throws. */
export async function snap(page, name) {
  if (!__ENV.HL_SHOTS) return;
  try {
    await page.screenshot({ path: `${__ENV.HL_SHOTS}/${name.replace(/[^a-z0-9-]+/gi, '-').slice(0, 80)}.png`, fullPage: true });
  } catch {
    // A closed page or a canvas that will not draw: the check itself still says what failed.
  }
}

// ---------- Shared by the persona day-in-the-life files (persona-*.js) ----------

/** A check that leaves a screenshot in HL_SHOTS when it fails. */
export async function chk(page, cond, msg) {
  ok(cond, msg);
  if (!cond) await snap(page, `fail-${msg}`);
  return !!cond;
}
/**
 * A bug the journey found and cannot get past without changing app code: a check named "FINDING <who>: <what>", so the
 * summary lists it apart, with a screenshot (finding-<who>.png) kept whether HL_SHOTS is set or not (HL_FINDINGS folder).
 */
export async function finding(page, cond, who, what) {
  ok(cond, `FINDING ${who}: ${what}`);
  if (!cond) {
    const dir = __ENV.HL_FINDINGS || __ENV.HL_SHOTS;
    if (dir) {
      try {
        await page.screenshot({ path: `${dir}/finding-${`${who}-${what}`.replace(/[^a-z0-9-]+/gi, '-').slice(0, 90)}.png`, fullPage: true });
      } catch {
        // A closed page: the check still names the finding.
      }
    }
  }
  return !!cond;
}
export const go = (page, query) => page.goto(BASE + query, { waitUntil: 'load' });
/** The punch item as the service returns it (getSnagChain), or undefined. */
export const chainOf = async (page, key) => {
  const r = await call(page, 'getSnagChain', { issueKey: key });
  return r.ok ? r.data : undefined;
};
export const dataUrl = (p) => `data:image/jpeg;base64,${p.buffer}`;
/** The preview's own clock (it can run ahead of this machine's), for a photo's capture time. */
export const previewNow = async (page) => {
  await testHook(page);
  return page.evaluate(() => window.__hlTest.previewNow());
};
/**
 * The end of every screen in a persona journey: no dash or middle dot in the words, no console errors, no sideways
 * scroll, and (main screens, shift: true) layout shift under Google's 0.1.
 */
export async function screenOk(page, errors, who, { shift = false } = {}) {
  const marks = await bannedMarks(page);
  await chk(page, marks.length === 0, `${who}: no dash or middle dot in the visible words (${marks.join(' | ')})`);
  const e = (await errors()) ?? [];
  await chk(page, e.length === 0, `${who}: no console errors (${e.join(' | ').slice(0, 300)})`);
  const side = await sideways(page);
  await chk(page, side.scroll <= 0, `${who}: no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
  if (shift) {
    const s = await shiftSoFar(page);
    await chk(page, s.total < 0.1, `${who}: the screen does not jump (layout shift ${s.total.toFixed(3)}${s.big ? `: ${s.big}` : ''})`);
  }
}
/** Every resolver call this page made so far, by name (the mock keeps window.__hlCalls). */
export const callsMade = (page) => page.evaluate(() => window.__hlCalls ?? []);
/** The server's own surface rule (src/service/surfaces.ts), loaded in the page: may this call run from this context? */
export const surfaceRule = async (page, name, ctx) => {
  await testHook(page);
  return page.evaluate(([n, c]) => ({ may: window.__hlTest.mayCall(n, c), portalCalls: window.__hlTest.portalCalls }), [name, ctx]);
};
/** Runs a journey group and turns a throw into one failed check that names it, so the next group still runs. */
export async function runGroups(groups) {
  for (const [name, fn] of Object.entries(groups)) {
    if (__ENV.HL_ONLY && !__ENV.HL_ONLY.split(',').includes(name)) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e && e.message ? e.message : e).slice(0, 300)})`);
    }
  }
}

/**
 * Accepting a claim above the allowance needs a reason. The item panel asks for it after the tap on Accept, in the same
 * block (DESIGN_SPEC 3, slice 2); an older screen showed the reason box first with Accept off. Either way this leaves the
 * reason box (decide-claim-why) on screen, and says whether Accept went out without a reason (it never may).
 */
export async function claimReason(page) {
  const shown = () => page.evaluate(() => !!document.querySelector('[data-testid="decide-claim-why"]')?.getClientRects().length);
  if (await shown()) return { askedAfterTap: false, sentEarly: false };
  const before = await page.evaluate(() => document.body.innerText.includes('accepted'));
  await page.getByTestId('decide-claim').click();
  const asked = await until(page, () => !!document.querySelector('[data-testid="decide-claim-why"]')?.getClientRects().length, null, 3000);
  const after = await page.evaluate(() => /Claim on step \d+ accepted/.test(document.body.innerText));
  return { askedAfterTap: asked, sentEarly: !before && after };
}
/** Accept's label: what it pays. What stays held is said on the button (older) or in the line beside it (slice 2). */
export const claimWords = (page) => page.evaluate(() => {
  const b = document.querySelector('[data-testid="decide-claim"]');
  const box = b?.closest('[data-testid="decide"]') ?? b?.parentElement;
  return { label: (b?.textContent ?? '').trim(), block: (box?.innerText ?? '').replace(/\s+/g, ' ') };
});
