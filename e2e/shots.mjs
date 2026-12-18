// End-to-end journey + screenshots for the Custom UI in mock mode (the real service runs in the browser).
// Needs the dev server: npm run dev:ui (http://127.0.0.1:5173). Run: node e2e/shots.mjs
// Covers all three personas, the cross-persona loop, negative paths, mobile, grid fallback and reload persistence.
import { chromium } from '@playwright/test';
import { mkdirSync, copyFileSync } from 'node:fs';
import { testPhoto, WET_AREA_STEP_KIND } from './testPhoto.mjs';

const BASE = process.env.HL_URL ?? 'http://127.0.0.1:5173/';
// docs/screenshots (tracked) only when asked, so a normal test run leaves the repo clean.
const OUT = [process.env.HL_SHOTS ?? 'e2e/.shots', ...(process.env.HL_UPDATE_SHOTS === '1' ? ['docs/screenshots'] : [])];
OUT.forEach((d) => mkdirSync(d, { recursive: true }));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const ONLY = process.env.HL_ONLY; // optional: run one section ("start", "loop", "bill", "views", "nearby", "materials", "dark", "negative", "wave2b")

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let failed = 0;
let passed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (cond) passed++;
  else failed++;
};

async function open(q, { w = 1440, h = 900, wait = 2500, list = false, folded = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  // The item panel opens folded; a tab that opened "Photos, steps and history" once keeps it open. The journeys here
  // run as that person (folded: true opens the panel as a first visit does).
  if (!folded) await ctx.addInitScript(() => { try { sessionStorage.setItem('hl-rest', '1'); } catch { /* storage off */ } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/unmount|DevTools/i.test(m.text())) errors.push(`${q}: console: ${m.text()}`);
  });
  // A loading skeleton comes and goes before a test can look: remember each one that was ever on the page.
  await ctx.addInitScript(() => {
    window.__seenLoading = [];
    new MutationObserver(() => {
      for (const e of document.querySelectorAll('[data-testid$="-loading"]')) {
        const t = e.getAttribute('data-testid');
        if (!window.__seenLoading.includes(t)) window.__seenLoading.push(t);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(BASE + q);
  await page.waitForTimeout(wait);
  // The dashboard opens on the tower; a check of its lists opens them with List, as a person does.
  if (list) await showList(page, wait);
  return page;
}
/** List on the tower dashboard, then the same settle time as a load: the lists fill in their own cards. */
async function showList(page, wait = 1500) {
  const sw = page.locator('[data-testid="dashboard"][data-view="tower"] [data-testid="view-list"]');
  if (!(await sw.waitFor({ timeout: 15000 }).then(() => true, () => false))) return;
  // Software WebGL on a busy machine can hold the first input while the tower compiles: a longer wait for this one click.
  await sw.click({ timeout: 30000 });
  await page.locator('#dash-panel').waitFor();
  await page.waitForTimeout(wait);
}
const sawLoading = (page, id) => page.evaluate((id) => window.__seenLoading.includes(id), id);
/**
 * WCAG contrast of an element's text against what is painted behind it (its own background, or the nearest
 * ancestor's, blended where one is see-through). Colours are read through a canvas, so any CSS colour form works.
 */
async function contrast(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const g = c.getContext('2d', { willReadFrequently: true });
    const rgba = (css) => {
      g.clearRect(0, 0, 1, 1);
      g.fillStyle = '#000';
      g.fillStyle = css;
      g.fillRect(0, 0, 1, 1);
      const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
      // The canvas stores colour times alpha: divide it back out.
      return a ? [r, gr, b].map((v) => Math.min(255, (v * 255) / a)).concat(a / 255) : [0, 0, 0, 0];
    };
    const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
    const layers = [];
    for (let n = el; n; n = n.parentElement) layers.push(rgba(getComputedStyle(n).backgroundColor));
    let bg = [255, 255, 255, 1];
    for (const l of layers.reverse()) if (l[3] > 0) bg = over(l, bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (x) => {
      const [r, gr, b] = x.slice(0, 3).map((v) => { const u = v / 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    };
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  });
}
/** The band's words (title, next line, the hold tag) are readable: 4.5 to 1 or better. Returns the ratios for the message. */
async function bandContrast(page) {
  const out = {};
  for (const [name, sel] of [['title', '[data-testid="gate"] h3'], ['next', '[data-testid="gate"] .hl-gate-next'], ['closed', '[data-testid="closed-sentence"]'], ['rule', '[data-testid="gate-rules"] li .hl-gate-text'], ['who', '[data-testid="gate-rules"] .hl-gate-who'], ['tag', '[data-testid="gate"] .hl-holdtag']]) {
    if (await page.locator(sel).count()) out[name] = await contrast(page, sel);
  }
  return out;
}
/** Mock mode: call the service as one demo role, taking the labelled demo override when the same person played an earlier role. */
async function asRole(page, issueKey, role, name, payload = {}) {
  return page.evaluate(async ({ issueKey, role, name, payload }) => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    await call('setActingRole', { role, issueKey });
    let r = await call(name, { issueKey, ...payload });
    if (!r.ok && r.error.code === 'SOD_VIOLATION') r = await call(name, { issueKey, ...payload, demoOverride: true });
    return r;
  }, { issueKey, role, name, payload });
}
/** Mock mode: the owner of a unit answers "Is it fixed? No" on a closed item; returns the comeback's key. */
async function ownerSaysNotFixed(page, unitId, ref, note) {
  return page.evaluate(async ({ unitId, ref, note }) => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    await call('setPersonaView', { persona: 'tenant', unitId });
    const r = await call('tenantConfirmFixed', { ref, fixed: false, note });
    await call('setPersonaView', { persona: 'developer' });
    return r.ok ? r.data.comeback : JSON.stringify(r);
  }, { unitId, ref, note });
}
/**
 * Mock mode: the contractor records steps through the service as the app does (a distinct photo each, its capture time,
 * the unit's door code). Returns a spare photo for a root cause and each step's result ("ok" or the refusal).
 */
async function recordSteps(page, issueKey, steps) {
  return page.evaluate(async ({ issueKey, steps }) => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    await call('setActingRole', { role: 'contractor', issueKey });
    const upload = async (n) => {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const g = c.getContext('2d');
      g.fillStyle = `rgb(${(n * 37) % 255},${(n * 91) % 255},${Date.now() % 255})`;
      g.fillRect(0, 0, 3 + (n % 12), 4);
      const up = await call('uploadPhoto', { issueKey, dataUrl: c.toDataURL('image/png') });
      return up.ok ? up.data.photoKey : '';
    };
    // The preview's clock (the mock service's own), so a capture time is never in its future.
    const { previewNow } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/previewClock\.ts(\?|$)/.test(n)) ?? '/src/previewClock.ts');
    const rcaPhoto = await upload(99);
    const door = (await call('getSnagChain', { issueKey })).data?.demoDoorCode;
    const results = [];
    for (const s of steps) {
      const r = await call('recordStage', { issueKey, ...s, photoKey: await upload(s.seq), capturedAt: previewNow(), ...(door ? { doorCode: door } : {}) });
      results.push(r.ok ? 'ok' : `${s.seq}: ${r.error.message}`);
      // A critical step: its video (6 frames and a line), then a site engineer approves it so the next step opens.
      if (r.ok && r.data.status === 'witness_pending') {
        const frames = [];
        for (let f = 0; f < 6; f++) {
          const c = document.createElement('canvas');
          c.width = c.height = 32;
          const g = c.getContext('2d');
          g.fillStyle = `rgb(${(s.seq * 40 + f * 30) % 255},${(Date.now() + f * 17) % 255},${(f * 61) % 255})`;
          g.fillRect(0, 0, 32, 32);
          const up = await call('uploadPhoto', { issueKey, dataUrl: c.toDataURL('image/jpeg', 0.9) });
          if (up.ok) frames.push(up.data.photoKey);
        }
        await call('inspectVideo', { issueKey, seq: s.seq, frames, transcript: 'Done as the procedure says.' });
        await call('setActingRole', { role: 'qa', issueKey });
        await call('witnessStage', { issueKey, seq: s.seq, decision: 'witnessed', ...(s.crew !== undefined ? { crewSeen: s.crew } : {}), demoOverride: true });
        await call('setActingRole', { role: 'contractor', issueKey });
      }
    }
    return { rcaPhoto, results };
  }, { issueKey, steps });
}
/** Mock preview only: moves the preview's clock on by ms, as if a hold or cure time had run. */
async function previewWait(page, ms) {
  return page.evaluate(async (ms) => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    return call('previewWait', { ms });
  }, ms);
}
/** True when the page really is in dark mode: the flag is set and the page background is dark. */
async function isDark(page) {
  return page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const g = c.getContext('2d');
    const lightest = [document.documentElement, document.body].map((n) => {
      g.clearRect(0, 0, 1, 1);
      g.fillStyle = getComputedStyle(n).backgroundColor;
      g.fillRect(0, 0, 1, 1);
      const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
      return a ? Math.max(r, gr, b) : -1;
    }).filter((v) => v >= 0);
    return document.documentElement.dataset.colorMode === 'dark' && lightest.length > 0 && lightest.every((v) => v < 80);
  });
}
const readable = (ratios) => Object.keys(ratios).length > 0 && Object.values(ratios).every((r) => r >= 4.5);
/** A screenshot of the viewport, or of one element when opts.el is given. */
async function shot(page, name, opts = {}) {
  const p = `${OUT[0]}/${name}.png`;
  const { el, ...rest } = opts;
  await (el ?? page).screenshot({ path: p, ...rest });
  for (const d of OUT.slice(1)) copyFileSync(p, `${d}/${name}.png`);
}
/** Site tab: the same job on three or more punch items is one row that opens. Open every such row, so each item's own row is there to click. */
async function showWaiting(page) {
  await page.locator('[data-testid="dashboard"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  if (await page.locator('[data-testid="dashboard"][data-view="tower"]').count()) await showList(page, 400);
  await page.getByTestId('approvals').waitFor();
  for (const g of await page.locator('[data-testid="approval-group"][aria-expanded="false"]').all()) await g.click();
}
const photo = testPhoto;
const text = async (page, sel) => (await page.locator(sel).first().innerText().catch(() => ''));
/** Opens every pay app line's fold (amount and bar at sight; reasons, claim and Override behind a tap on the line). */
const openLines = (page) => page.evaluate(() => document.querySelectorAll('[data-testid^="ra-fold-"]:not([open]) > summary').forEach((x) => x.click()));
const num = async (page, id) => Number(await page.getByTestId(id).innerText());
/** A dashboard count the overview no longer shows as a cell (owner reports to triage), read from the mock service. */
const dashStat = (page, k) => page.evaluate(async (k) => {
  const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
  const r = await call('getDashboard');
  return r.ok ? r.data.stats[k] : NaN;
}, k);
/** Demo mode: the floating "Demo: acting as ..." pill holds the views, the role, the company and the owner's unit. */
async function demoMenu(page) {
  if (!(await page.getByTestId('demo-pill-open').first().getAttribute('aria-expanded').then((x) => x === 'true'))) await page.getByTestId('demo-pill-open').first().click();
}
async function persona(page, p) {
  await demoMenu(page);
  await page.getByTestId(`persona-${p}`).click();
  await page.waitForTimeout(900);
}
async function company(page, name) {
  await demoMenu(page);
  await page.getByTestId('company-picker').selectOption(name);
  await page.waitForTimeout(900);
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 300);
}
async function demoRole(page, r) {
  await demoMenu(page);
  await page.getByTestId(`demo-role-${r}`).click();
  await page.waitForTimeout(900);
}
/** The punch item's "More" (cause, plan, history): open it if it isn't. */
async function more(page) {
  // Slice 2 fix: More is a row of links in the fold, not a fold of its own; open the fold.
  if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').first().click();
  await page.waitForTimeout(200);
}
/** One part of More (the cause, the plan, the history) is its own fold: open it if it isn't (the calm pass, 15 Dec). */
async function fold(page, id) {
  const d = page.getByTestId(id).first();
  if ((await d.getAttribute('open')) === null) await d.locator(':scope > summary').click();
  await page.waitForTimeout(200);
}
/** The door code: the first time a wrong one (refused by the server), after that the demo's code for this door. */
let doorWrongTried = false;
let doorRefused = false;
async function door(page, prefix = '') {
  const input = page.getByTestId(`${prefix}door-code`);
  if (!(await input.count())) return;
  if (!doorWrongTried) {
    doorWrongTried = true;
    await input.fill('ZZZZZZ');
    return 'wrong';
  }
  await page.getByTestId(`${prefix}door-demo-use`).click();
}
/** The builder dashboard's tabs: Site (QA), Bills (approver), Overview. */
async function tab(page, t) {
  // Money is a lens (slice 3): its line table is the drawer behind Pay app lines.
  if (t === 'bills') {
    await page.getByTestId('dash-tab-bills').click();
    await page.getByTestId('bills-lines').click({ timeout: 20000 });
    await page.getByTestId('bill-check').waitFor();
    return;
  }
  // The lines drawer over the Money lens closes first.
  if (await page.getByTestId('drawer').count()) await page.getByTestId('drawer-close').click();
  // Every load opens on the tower (owner's rule, 15 Dec): a reload in between puts the lists one List tap away again.
  await page.locator('[data-testid="dashboard"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  if (await page.locator('[data-testid="dashboard"][data-view="tower"]').count()) await showList(page, 400);
  // Money and Rework are lenses (wave 2B): from one of them, the lists (Site, Overview, Agent activity) are behind List.
  if (!(await page.getByTestId(`dash-tab-${t}`).count())) await page.getByTestId('view-list').click();
  await page.getByTestId(`dash-tab-${t}`).click();
  await page.waitForTimeout(400);
}
async function waitFor(page, sel, ms = 6000) {
  try {
    await page.locator(sel).first().waitFor({ state: 'visible', timeout: ms });
    return true;
  } catch {
    return false;
  }
}
/** Demo mode: the real duty refusal shows first with a labelled override. Click it like a judge would. */
let demoOverrides = 0;
/** A critical step's video as the phone sends it (6 frames and a line), then a site engineer approves it (service calls). */
async function passVideo(page, key, seq) {
  return page.evaluate(async ([k, n]) => {
    const api = window.__hlTest;
    await api.call('setActingRole', { role: 'contractor', issueKey: k });
    const frames = [];
    for (let f = 0; f < 6; f++) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 48;
      const g = c.getContext('2d');
      g.fillStyle = `rgb(${(n * 40 + f * 30) % 255},${(Date.now() + f * 17) % 255},${(f * 61) % 255})`;
      g.fillRect(0, 0, 64, 48);
      const up = await api.call('uploadPhoto', { issueKey: k, dataUrl: c.toDataURL('image/jpeg', 0.9) });
      if (up.ok) frames.push(up.data.photoKey);
    }
    await api.call('inspectVideo', { issueKey: k, seq: n, frames, transcript: 'Done as the procedure says.' });
    await api.call('setActingRole', { role: 'qa', issueKey: k });
    const r = await api.call('witnessStage', { issueKey: k, seq: n, decision: 'witnessed', demoOverride: true });
    await api.call('setActingRole', { role: 'contractor', issueKey: k });
    return r.ok;
  }, [key, seq]);
}
async function override(page) {
  const b = page.getByTestId('demo-override');
  if (await b.count()) {
    demoOverrides++;
    await b.click();
    await page.waitForTimeout(800);
  }
}
async function closeDrawer(page) {
  const btn = page.locator('.hl-drawer button', { hasText: /^Close$|^Back to queue$/ }).first();
  if (await btn.count()) await btn.click();
  await page.waitForTimeout(300);
}

// ---------------------------------------------------------------------------------------------
// 0. A first-time visitor on a demo site: one line says where to start, opens it, and can be hidden for good.
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'start') {
  const page = await open('?mock&reset', { wait: 3000 });
  const line = page.getByTestId('start-here');
  check(await line.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false), 'a demo site shows the start line');
  check(/^Try to close HL-3 and watch Jira refuse it\.$/.test((await line.locator('span').first().innerText()).trim()) && (await text(page, '[data-testid="start-open"]')) === 'Open HL-3' && (await text(page, '[data-testid="start-open-then"]')) === 'Then HL-10', 'one sentence, then the refused item first (HL-3) and the claim (HL-10), in the README order');
  await shot(page, 'p00-start-here');
  await page.getByTestId('start-open').click();
  await page.waitForTimeout(1500);
  check(/HL-3/.test(await page.locator('.hl-drawer h2').first().innerText().catch(() => '')) && (await page.getByTestId('start-here').count()) === 0, '"Open HL-3" opens that punch item and the tip goes away once the first item is open');
  await page.reload();
  await page.waitForTimeout(3000);
  check((await page.getByTestId('start-here').count()) === 0, 'and stays away after a reload');
  await page.context().close();
  // Until an item is opened it shows on every visit; "Then HL-10" opens the claim instead.
  const p1 = await open('?mock&reset', { wait: 3000 });
  await p1.getByTestId('start-here').waitFor({ timeout: 15000 }).catch(() => {});
  await p1.reload();
  await p1.waitForTimeout(3000);
  check((await p1.getByTestId('start-here').count()) === 1, 'the tip shows again on the next visit while no item has been opened');
  await p1.getByTestId('start-open-then').click();
  await p1.waitForTimeout(1500);
  // Under the claim card the band is not drawn: the item's key rides in the line over the decision block.
  check(/^HL-10, /.test(await p1.locator('.hl-drawer [data-testid="item-meta"]').first().innerText().catch(() => '')) && (await p1.getByTestId('start-here').count()) === 0, '"Then HL-10" opens the claim, and the tip goes');
  await p1.context().close();
  // Dismissed with the cross: gone too.
  const p2 = await open('?mock&reset', { wait: 3000 });
  await p2.getByTestId('start-here').waitFor({ timeout: 15000 }).catch(() => {});
  await p2.getByTestId('start-hide').click();
  check((await p2.getByTestId('start-here').count()) === 0, 'the cross hides the tip');
  await p2.context().close();
}

// ---------------------------------------------------------------------------------------------
// 1. Cross-persona loop, one browser profile, persona switcher only
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'loop') {
  // &lines: the Bills tab's line table (the tower with the money on it has its own section, 'money').
  const page = await open('?mock&reset&lines', { wait: 3000, list: true });
  // The first load after a server start can take longer than the fixed wait: wait for the element itself.
  check(await page.getByTestId('dashboard').waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false), 'developer persona opens on the dashboard');
  // One job per tab: QA opens on Site (what waits on the team, what is late, then the daily headcount), with nothing about money.
  check((await page.getByTestId('dash-tab-site').getAttribute('aria-selected')) === 'true' && (await page.getByTestId('crew-today').isVisible()) && (await page.getByTestId('approvals').isVisible()) && (await page.getByTestId('overdue').isVisible()), 'QA opens on the Site tab: waiting on your team, overdue, daily headcount');
  const siteOrder = await page.locator('#dash-panel [data-testid]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((t) => ['crew-today', 'approvals', 'overdue'].includes(t)));
  check(siteOrder.join(',') === 'approvals,overdue,crew-today', `Site reads in order: waiting, overdue, crew (${siteOrder.join(',')})`);
  check((await page.getByTestId('bill-check').count()) === 0 && (await page.getByTestId('kpis').count()) === 0 && !/\$\d/.test(await page.locator('#dash-panel').innerText()), 'the Site tab shows no bill check, no counts and no money');
  // Daily headcount: one line until Count, then one compact row per contractor (stepper, photo, names), one Save.
  check(/^Daily headcount, .*: not counted yet Count$/.test((await text(page, '[data-testid="crew-today"] h2')).trim()) && !(await page.getByTestId('muster-WO-113').isVisible()), `the daily headcount is one line until Count (${(await text(page, '[data-testid="crew-today"] h2')).trim()})`);
  check(!(await page.getByTestId('overdue').locator('ul').isVisible()) && /^2 overdue Show$/.test((await text(page, '.hl-overdue-line')).trim()), `overdue is one red line inside the waiting card (${(await text(page, '.hl-overdue-line')).trim()})`);
  await page.getByTestId('crew-today-open').click();
  const crewRow = page.getByTestId('muster-WO-113');
  check((await crewRow.isVisible()) && /AquaSeal Contractors/.test(await crewRow.innerText()) && !/claimed/i.test(await crewRow.innerText()), 'QA sees the daily headcount with a row for AquaSeal WO-113, without the claim');
  check((await page.getByTestId('crew-today').locator('[data-testid="muster-save"]').count()) === 1 && (await page.getByTestId('crew-today').getByRole('button', { name: 'Save' }).count()) === 1, 'the daily headcount has one Save for every contractor');
  await page.getByTestId('muster-WO-113-count').fill('0');
  for (let i = 0; i < 3; i++) await crewRow.getByRole('button', { name: /^More: crew/ }).click();
  await page.getByTestId('muster-WO-113-file').setInputFiles(await photo(page, 'muster'));
  await page.getByTestId('muster-WO-113-shot').waitFor();
  await page.getByTestId('muster-WO-114-file').setInputFiles(await photo(page, 'muster2'));
  await page.getByTestId('muster-WO-114-shot').waitFor();
  await page.getByTestId('muster-save').click();
  const saved = await waitFor(page, '[data-testid="muster-WO-113-saved"]');
  check(saved && /^Saved \d{1,2}:\d{2} [AP]M by Paula Nash, photo$/.test(await text(page, '[data-testid="muster-WO-113-saved"]')) && (await page.getByTestId('muster-WO-113-count').inputValue()) === '3', `the muster saves with the server time, who counted and the crew photo (${await text(page, '[data-testid="muster-WO-113-saved"]')})`);
  check(await waitFor(page, '[data-testid="muster-WO-114-saved"]') && /, photo$/.test(await text(page, '[data-testid="muster-WO-114-saved"]')), 'one Save stored both changed rows (WO-113 and WO-114, each with its photo)');
  await page.getByTestId('crew-today').scrollIntoViewIfNeeded();
  await shot(page, '44-crew-today');
  // Raise a punch item in a few taps (the room scan's last step): unit, room, one-tap trade, words.
  await page.getByTestId('raise-open').click();
  await page.selectOption('#ru', 'A-19-1901');
  await page.waitForTimeout(400);
  await page.selectOption('#rr', { index: 1 });
  await page.getByTestId('trade-plumbing').click();
  await page.fill('#rt', 'Damp patch on the wall below the window');
  await page.getByTestId('raise-submit').click();
  await page.waitForTimeout(1200);
  check(/Raised HL-\d+/.test(await page.innerText('body')), 'raise form creates a punch item from unit, room, one-tap trade and words');
  await closeDrawer(page);

  // Overview: the counts, the breakdowns, contractor records and the handover records.
  await tab(page, 'overview');
  const v0 = await num(page, 'kpi-verified');
  const t0 = await dashStat(page, 'tenantReports');
  const over0 = await num(page, 'kpi-overdue');
  check((await page.getByTestId('kpis').locator('b').count()) === 4 && (await page.locator('#dash-panel .hl-kpi').count()) === 0 && (await page.getByTestId('kpi-claims').count()) === 0 && (await page.getByTestId('kpi-tenant').count()) === 0, 'overview has four counts: open, being fixed, proven, overdue');
  // The sheet carries no count badge (spec 3): the claim over the allowance is read inside Money, below.
  check((await page.getByTestId('dash-tab-bills').locator('.hl-dash-count').count()) === 0, 'the Money lens carries no count badge');
  check(over0 >= 2, `dashboard shows overdue punch items against the repair offer date (${over0})`);
  check(/rules: Texas/.test(await text(page, '.hl-dash-sub')) && !/six years/i.test(await page.innerText('body')), 'dashboard states the active rules (Texas), never six years');
  check((await page.getByTestId('bill-check').count()) === 0 && (await page.getByTestId('crew-today').count()) === 0 && (await page.getByTestId('flats').isVisible()), 'the Overview tab holds counts and records, not the bill check or the muster');
  // Contractors: one line each, counted from stored items; the seeded comeback counts against AquaSeal (1 of 3 closed).
  const score = await text(page, '[data-testid="score-WO-114"]');
  check(/AquaSeal Contractors, Plumbing\b/.test(score) && /5 closed, 4 comebacks \(80%\), 1 claim over allowance: 1 waiting/.test(score), `contractors card: AquaSeal's record as counts (${score.replace(/\n/g, ' ')})`);
  await page.getByTestId('score-WO-114').click();
  check(/HL-19 came back after HL-14/.test(await text(page, '[data-testid="score-open"]')) && /withheld \(fictional demo rates\)/.test(await text(page, '[data-testid="score-open"]')), 'contractor record names the comeback and labels the demo rates');
  // One chart: the contractor's record opens under its bar, so the contractors are listed once.
  await shot(page, '34-contractors', { el: page.getByTestId('breakdown') });
  check((await page.getByTestId('by-contractor').innerText()).includes('AquaSeal Contractors') && (await page.getByTestId('by-trade').count()) === 0, 'one chart: by contractor first, by trade behind its switch');
  await page.getByTestId('by-trade-tab').click();
  check((await page.getByTestId('by-trade').innerText()).includes('HVAC') && (await page.getByTestId('by-contractor').count()) === 0, 'breakdown by trade lists all five trades');
  await page.getByTestId('by-contractor-tab').click();
  const ready = await page.getByTestId('flats').locator('[data-testid^="flat-row-"]').count();
  check(/^Ready for a handover record/.test(await text(page, '[data-testid="flats"] h2')) && ready > 0 && (await page.getByTestId('flat-row-A-12-1204').count()) === 0, `the units list keeps only the units with every item proven (${ready})`);
  await page.locator('#dash-panel').evaluate(() => document.querySelector('.hl-dash')?.scrollTo(0, 0));
  await shot(page, '20-developer-overview');

  // Bills: the bill check and running bills, nothing else. Totals first (the demo's fictional rates, labelled).
  await tab(page, 'bills');
  check((await page.getByTestId('bill-check').isVisible()) && (await page.getByTestId('crew-today').count()) === 0 && (await page.getByTestId('approvals').count()) === 0 && (await page.getByTestId('kpis').count()) === 0, 'the Bills tab holds only the bill check');
  await page.getByTestId('ra-sheet').waitFor();
  check((await page.getByTestId('bill-totals').count()) === 0 && (await page.getByTestId('bill-check').getByTestId('bill-recalc').count()) === 0 && (await text(page, '[data-testid="rates-note"]')) === 'Fictional bill and rates', `one money headline: no all work orders totals line; one honesty tag on the pay app (${await text(page, '[data-testid="rates-note"]')})`);
  const billLine = await text(page, '[data-testid="bill-WO-113"]');
  check(/AquaSeal Contractors, WO-113/.test(billLine) && /1 claim over allowance waiting, 0 sent back/.test(billLine), `bill check lists AquaSeal WO-113 with the waiting claim (${billLine.replace(/\n/g, ' ')})`);
  // Work orders with nothing withheld or waiting fold into one line.
  const woFold = await text(page, '[data-testid="bill-wos-folded"]');
  check(/^\d+ work orders? with nothing to check Show$/.test(woFold) && (await page.locator('[data-testid^="bill-WO-"]').count()) === 1, `work orders with nothing to check fold into one line (${woFold})`);
  await page.getByTestId('bill-wos-folded').getByRole('button', { name: 'Show' }).click();
  check((await page.locator('[data-testid^="bill-WO-"]').count()) > 1, 'Show lists the folded work orders');
  // The work order that needs most attention opens by itself: the tab never opens on a bare list.
  check((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) === 'true', 'the first work order (AquaSeal WO-113) is open when the Bills tab opens');
  // The step claims fold into one line under the pay application; Show opens them.
  check(/^Step claims: \$960 withheld Show$/.test((await text(page, '[data-testid="bill-wo-totals"]')).trim()) && (await page.getByTestId('bill-days-WO-113').count()) === 0, `WO-113's step claims are one line until Show (${await text(page, '[data-testid="bill-wo-totals"]')})`);
  check((await page.locator('[data-testid="bill-open"] .hl-bignums:not(.small)').count()) === 1, 'one set of Claimed, Certifiable and Withheld tiles on the open work order (the pay application)');
  await page.getByTestId('bill-wo-totals-show').click();
  // Labour by day: the HL-10 step 6 day tells the story, claimed 5, seen on site 3, the procedure allows 2.
  const dayRow = page.getByTestId('bill-days-WO-113').locator('[data-testid^="bill-day-"]', { hasText: 'HL-10 step 6' });
  const dayText = (await dayRow.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(/claimed 5, seen on site 3, procedure allows 2, certified 2/.test(dayText) && /2 not seen on site/.test(dayText) && /1 over allowance not accepted/.test(dayText) && /Withheld \$960/.test(dayText) && (await dayRow.locator('.hl-hb').count()) === 3 && (await dayRow.locator('.hl-hb .track i.held').count()) === 1, `labour by day: three bars (claimed, seen, allowed), claimed 5, seen on site 3, allows 2, certified 2 ($960 held hatched) (${dayText})`);
  const billRow = page.getByTestId('bill-table-WO-113').getByTestId('bill-step-HL-10-6');
  check((await billRow.count()) === 1 && /5 \/ 2 \/ 2/.test(await billRow.innerText()) && /waiting on an engineer/.test(await billRow.innerText()), 'step table shows HL-10 step 6: 5 crew claimed, 2 allowed, 2 accepted, waiting');
  check(/\$960 withheld/.test(await text(page, '[data-testid="bill-wo-totals"]')), 'work order totals hold $960 (3 person-days at $320)');
  check(/^Claimed \$[\d,]+; Certifiable \$[\d,]+; Withheld \$960/.test(await text(page, '[data-testid="bill-wo-amounts"]')) && (await page.getByTestId('bill-record').count()) === 0, 'the step claims open to their full line; the contractor record stays on the Overview');
  // Exceptions first: rows certified in full fold into one line per table.
  const rowsIn = async () => (await page.getByTestId('bill-table-WO-113').locator('[data-testid^="bill-step-"]').count()) + (await page.getByTestId('bill-days-WO-113').locator('[data-testid^="bill-day-"]').count());
  const exceptions = await rowsIn();
  const stepFold = await text(page, '[data-testid="bill-rows-folded-WO-113"]');
  const dayFold = await text(page, '[data-testid="bill-days-folded-WO-113"]');
  check(exceptions === 2 && /^\d+ rows? with nothing withheld Show$/.test(stepFold) && /^\d+ days? with nothing withheld Show$/.test(dayFold) && !/no rate for thinset/.test(await text(page, '[data-testid="bill-table-WO-113"]')), `exceptions only (${exceptions}); rows with nothing withheld fold: "${stepFold}", "${dayFold}"`);
  const folded = Number(stepFold.split(' ')[0]) + Number(dayFold.split(' ')[0]);
  await page.getByTestId('bill-rows-folded-WO-113').getByRole('button', { name: 'Show' }).click();
  await page.getByTestId('bill-days-folded-WO-113').getByRole('button', { name: 'Show' }).click();
  const allRows = await rowsIn();
  check(allRows === exceptions + folded && /no rate for thinset \(bag\)/.test(await text(page, '[data-testid="bill-table-WO-113"]')), `Show opens the ${folded} folded rows (${allRows} in all), with the full "no rate for thinset (bag)"`);
  // BOQ + labour: the costing engineer's view of the membrane item (fictional demo bill RA-2), one line until Show.
  check(/^Schedule of values: WP-02 \$[\d,]+ withheld Show$/.test((await text(page, '[data-testid="boq-fold"]')).trim()) && (await page.getByTestId('boq-card-WP-02').count()) === 0, `the schedule of values is one line until Show (${(await text(page, '[data-testid="boq-fold"]')).trim()})`);
  await page.getByTestId('boq-fold-show').click();
  const boq = await waitFor(page, '[data-testid="boq-card-WP-02"]');
  const boqText = boq ? await text(page, '[data-testid="boq-card-WP-02"]') : '';
  check(boq && /40 of 120 sq ft/.test(boqText) && /not inspected/.test(boqText) && /not seen on site/.test(boqText), `BOQ card WP-02: done 40 of 120 sq ft, with the held reasons (${boqText.slice(0, 120)})`);
  check(/Hide/.test(await text(page, '[data-testid="bill-rows-folded-WO-113"]')), 'the fold line then reads Hide');
  // Nothing clipped: the table fits the card, and the "no rate" note is shown whole.
  const fit = await page.getByTestId('bill-table-WO-113').evaluate((t) => ({ table: t.getBoundingClientRect().right, card: t.closest('[data-testid="bill-check"]').getBoundingClientRect().right, wide: t.scrollWidth - t.clientWidth }));
  const nr = await page.locator('.hl-bill-norate').first().evaluate((e) => e.scrollWidth - e.clientWidth);
  check(fit.table <= fit.card + 1 && fit.wide <= 1 && nr <= 1, `bill table fits its card with no clipped column (${JSON.stringify(fit)}, note overflow ${nr})`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('bill-csv').click()]);
  const csv = await dl.createReadStream().then((s) => new Promise((res) => { let b = ''; s.on('data', (d) => (b += d)); s.on('end', () => res(b)); }));
  check(dl.suggestedFilename() === 'bill-check-WO-113.csv' && /^Work order,Contractor,Punch item/.test(csv) && /Currency,Claimed amount,Certified amount,Withheld amount,Rate note/.test(csv) && /Labor day,.*HL-10 step 6.*,USD,1600,640,960,/.test(csv) && !/saving/i.test(csv), 'bill check CSV carries labour by day, currency and amount columns');
  const lead = await page.getByTestId('bill-held-WO-113').innerText().catch(() => '');
  // The seed's dates follow today, so the day itself is not fixed.
  check(/^\$960 withheld on [A-Z][a-z]{2} \d{1,2}: 2 not seen on site and 1 over allowance not accepted\.$/.test(lead), `the bill leads with what is held, in one sentence (${lead})`);
  // The open work order from its top: its one headline, the pay application.
  await page.getByTestId('bill-open').evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await shot(page, '35-bill-check');
  await tab(page, 'site');

  // Tenant raises a snag
  await persona(page, 'tenant');
  check(await page.getByTestId('tenant-home').isVisible(), 'tenant persona shows the flat owner view');
  const tenantText0 = await page.innerText('body');
  check(!/AquaSeal|WO-1\d\d|Ray Kim|Paula Nash|Megan Shaw|Aaron Price|payer|back charge/i.test(tenantText0), 'tenant view hides contractor names, work orders, people and who-pays');
  const before = await page.locator('[data-testid^="tsnag-"]').count();
  await page.getByTestId('tenant-report-open').click();
  await page.locator('.hl-chips button', { hasText: 'Hall bath' }).click();
  await page.fill('#t-desc', 'Water drips from the ceiling light by the shower, baseboard outside damp');
  await page.locator('#t-photo').setInputFiles(await photo(page, 'damp'));
  await page.waitForTimeout(600);
  await shot(page, '21-tenant-report-form');
  await page.getByTestId('tenant-report-submit').click();
  await page.waitForTimeout(900);
  const okMsg = await text(page, '.hl-msg.success');
  const ref = (okMsg.match(/HL-\d+/) || [])[0];
  check(!!ref, `tenant report logged with a reference (${ref})`);
  check((await page.locator('[data-testid^="tsnag-"]').count()) === before + 1, 'new report appears in the tenant list');
  check(/Open[\s\S]*The site team will inspect it/.test(await text(page, `[data-testid="tsnag-${ref}"]`)), 'tenant sees the staff state word "Open" with a plain sentence under it');

  // Contractor can't see it before triage
  await persona(page, 'contractor');
  check(await page.getByTestId('contractor-queue').isVisible(), 'contractor persona shows my queue');
  check((await page.getByTestId(`qcard-${ref}`).count()) === 0, 'contractor does not see an untriaged owner report');

  // Developer / QA triage from the approvals list
  await persona(page, 'developer');
  await tab(page, 'overview');
  check((await dashStat(page, 'tenantReports')) === t0 + 1, 'dashboard counts the owner report waiting for triage');
  await tab(page, 'site');
  await showWaiting(page);
  await page.getByTestId(`approval-${ref}`).first().click();
  check(await waitFor(page, '[data-testid="triage"]'), 'approval opens the chain with the triage box (role switched to QA)');
  // The owner's photo loads after the box: the picture shows the photo, not its loading state.
  check(await page.locator('[data-testid="triage"] img').first().waitFor().then(() => true, () => false), "the triage box shows the owner's photo");
  await shot(page, '22-qa-triage');
  // The resident brief: the owner's words quoted, where each field came from, the procedure cited. Rovo only proposes.
  check(await waitFor(page, '[data-testid="resident-brief"]'), 'QA sees the resident brief in the triage box');
  check((await text(page, '[data-testid="brief-words"]')).includes('Water drips from the ceiling light by the shower'), "the brief quotes the owner's words unchanged");
  check(/The owner picked Hall bath/.test(await text(page, '[data-testid="brief-room"]')) && /"water"/.test(await text(page, '[data-testid="brief-trade"]')), 'each field says where it came from');
  check(/MS-WP-03, step 1/.test(await text(page, '[data-testid="brief-procedure"]')), 'the brief cites the procedure page and step');
  check(/^Urgent\s*No/.test(await text(page, '[data-testid="brief-urgent"]')), 'the rules did not mark it urgent');
  await page.getByTestId('ask-resident').click();
  check(await waitFor(page, '[data-testid="draft-urgent"]'), 'Ask SmartSnagFix about this request: the proposed change waits as a Rovo draft (mock runs the same action)');
  check(/^Local preview stand-in, not Rovo/.test(await text(page, '[data-testid="triage-draft"] .hl-agent-label')), 'the local preview labels the proposal as its stand-in, not Rovo');
  check(/^Urgent\s*No/.test(await text(page, '[data-testid="brief-urgent"]')), 'nothing changes until a person accepts');
  await shot(page, '22b-resident-brief', { el: page.getByTestId('resident-brief') });
  await page.getByTestId('draft-accept-urgent').click();
  await page.waitForTimeout(500);
  check(/a different QA has to accept it/.test(await text(page, '.hl-msg.error')), 'the person who asked Rovo cannot accept its proposal');
  await page.getByTestId('demo-override').click();
  await page.waitForTimeout(800);
  check(/^Urgent\s*Yes[\s\S]*QA accepted a proposed change/.test(await text(page, '[data-testid="brief-urgent"]')) && /accepted/.test(await text(page, '[data-testid="draft-urgent"]')), 'QA accepts the one field; the brief says why it changed');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await page.waitForTimeout(700);
  check((await page.getByTestId('triage').count()) === 0, 'QA accepted the report');
  // Rovo-style proposal (mock agent runs the same actions). With no plan yet the band's box offers it once (calm pass).
  if (await page.getByTestId('no-steps-propose').count()) await page.getByTestId('no-steps-propose').click();
  else await page.getByRole('button', { name: 'Ask SmartSnagFix', exact: true }).first().click();
  check(await waitFor(page, '[data-testid="agent-reply"]'), 'agent reply shown');
  check(/Saved as a proposal|MS-WP-03/.test(await text(page, '[data-testid="agent-reply"]')), 'the plan was built from the cited procedure as soon as QA accepted it');
  check(/MS-WP-03|waterproofing/i.test(await text(page, '[data-testid="agent-reply"]')), 'proposal cites the method statement');
  await shot(page, '23-agent-proposal');
  await closeDrawer(page);

  // Contractor of another company can't see it; AquaSeal can
  await persona(page, 'contractor');
  await company(page, 'VoltLine Electric');
  check((await page.getByTestId(`qcard-${ref}`).count()) === 0, "another contractor company can't see the snag");
  check(!(await page.innerText('body')).includes('HL-3 '), 'VoltLine queue does not list AquaSeal snags');
  await company(page, 'AquaSeal Contractors');
  check(await waitFor(page, `[data-testid="qcard-${ref}"]`), 'AquaSeal sees the accepted snag in its queue');
  check(/record the cause/i.test(await text(page, `[data-testid="qcard-${ref}"]`)), 'queue says what to do next');
  await shot(page, '24-contractor-queue');
  await page.getByTestId(`qcard-${ref}`).click();
  await page.waitForTimeout(800);
  check((await page.locator('.hl-drawer [data-testid="demo-pill"]').count()) === 0 && (await page.locator('.hl-drawer [role="tab"]').count()) === 0, 'contractor persona: no role switcher and no tabs in the punch item');
  await more(page);
  await page.fill('#n', 'Grout cracked at the shower corner; water tracks under the baseboard.');
  await page.locator('#ph').setInputFiles(await photo(page, 'pipe'));
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Record cause' }).click();
  await page.waitForTimeout(700);
  check(/someone else has to confirm/.test(await page.locator('.hl-drawer').innerText()), 'separation of duties: the contractor cannot confirm their own cause');
  await closeDrawer(page);

  // QA confirms, approver approves (both from the dashboard approvals)
  await persona(page, 'developer');
  await showWaiting(page);
  await page.locator(`[data-testid="approval-${ref}"]`, { hasText: 'Confirm the root cause' }).click();
  await page.waitForTimeout(800);
  await more(page);
  await fold(page, 'more-cause');
  await page.getByRole('button', { name: 'Confirm cause' }).click();
  await page.waitForTimeout(700);
  await override(page);
  check(/cause is confirmed/.test(await page.locator('.hl-drawer').innerText()), 'QA confirmed the cause');
  await closeDrawer(page);
  await page.waitForTimeout(500);
  await showWaiting(page);
  await page.locator(`[data-testid="approval-${ref}"]`, { hasText: 'Approve the fix plan' }).click();
  await page.waitForTimeout(800);
  await more(page);
  await fold(page, 'more-plan');
  await page.getByRole('button', { name: 'Approve plan' }).click();
  await page.waitForTimeout(700);
  await override(page);
  check(/plan is approved/.test(await page.locator('.hl-drawer').innerText()), 'approver approved the plan');
  await closeDrawer(page);

  // Contractor records every stage: a failed reading, a redo, a reused photo
  await persona(page, 'contractor');
  await page.getByTestId(`qcard-${ref}`).click();
  await page.waitForTimeout(800);
  let usedPhoto = null;
  let rejectedSeen = false;
  let reuseRefused = false;
  const holdsSeen = [];
  let videosSent = 0;
  for (let i = 0; i < 16; i++) {
    const form = page.getByTestId('record-form');
    // A critical step (5, 7): the contractor records its video from the pinned bar and says what he did; a site
    // engineer (another person, a service call) approves it so the next step opens.
    const video = page.locator('[data-testid^="record-video-"]').first();
    if (!(await form.count()) && (await video.count()) && (await page.locator('[data-testid^="video-pick-"]').count())) {
      const vseq = Number(((await video.getAttribute('data-testid')) ?? '').split('-').pop());
      if (!videosSent) {
        // The first through the screen (the sample clip); later ones as the phone would send them (the clip's frames
        // can be used once on an item).
        await page.locator(`[data-testid="video-input-${vseq}"]`).setInputFiles('static/building/public/seed/clip-sample.mp4');
        await page.waitForFunction((n) => document.querySelectorAll(`[data-testid="record-video-${n}"] .hl-inspect-frames img`).length === 6, vseq, { timeout: 10000 });
        await page.getByTestId(`video-said-${vseq}`).fill('Gauge held at 100 psi with no drop.');
        await page.getByTestId(`video-send-${vseq}`).click();
        await page.getByTestId(`inspect-wait-${vseq}`).waitFor({ timeout: 15000 });
        await shot(page, '26a-contractor-video-sent');
      } else {
        await page.evaluate(async ([k, n]) => {
          const api = window.__hlTest;
          const frames = [];
          for (let f = 0; f < 6; f++) {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 48;
            const g = c.getContext('2d');
            g.fillStyle = `rgb(${(n * 40 + f * 30) % 255},${(Date.now() + f * 17) % 255},${(f * 61) % 255})`;
            g.fillRect(0, 0, 64, 48);
            const up = await api.call('uploadPhoto', { issueKey: k, dataUrl: c.toDataURL('image/jpeg', 0.9) });
            if (up.ok) frames.push(up.data.photoKey);
          }
          await api.call('inspectVideo', { issueKey: k, seq: n, frames, transcript: 'Done as the procedure says.' });
        }, [ref, vseq]);
      }
      videosSent++;
      await page.evaluate(async ([k, n]) => {
        const api = window.__hlTest;
        await api.call('setActingRole', { role: 'qa', issueKey: k });
        await api.call('witnessStage', { issueKey: k, seq: n, decision: 'witnessed', crewSeen: 1, demoOverride: true });
        await api.call('setActingRole', { role: 'contractor', issueKey: k });
      }, [ref, vseq]);
      await closeDrawer(page);
      await page.getByTestId(`qcard-${ref}`).click();
      await page.waitForTimeout(800);
      continue;
    }
    if (!(await form.count())) break;
    const head = (await page.getByTestId('step-detail').getAttribute('aria-label')) ?? '';
    const seq = Number((head.match(/Step (\d+)/) || [])[1]);
    // Steps with a crew or material allowance ask for the claim; stay within it here.
    const claim = async () => {
      if (await page.locator('#crew').count()) await page.fill('#crew', '1');
      if (await page.locator('#mat').count()) await page.fill('#mat', '0.5');
    };
    if (seq === 2 && usedPhoto && !reuseRefused) {
      await page.locator('#sp').setInputFiles(usedPhoto);
      await page.waitForTimeout(500);
      await claim();
      await page.getByTestId('record-form').getByRole('button', { name: 'Record step' }).click();
      await page.waitForTimeout(600);
      reuseRefused = /already used/.test(await page.locator('.hl-drawer').innerText());
      continue;
    }
    // Each step gets the owner report's own AI sample photo (set e), ending on the finished tile at step 8.
    const pic = await photo(page, WET_AREA_STEP_KIND[seq]);
    if (seq === 1) usedPhoto = pic;
    const wrongDoor = (await door(page)) === 'wrong';
    await page.locator('#sp').setInputFiles(pic);
    await page.waitForTimeout(500);
    if (wrongDoor) {
      await claim();
      await page.getByTestId('record-form').getByRole('button', { name: 'Record step' }).click();
      await page.waitForTimeout(600);
      doorRefused = /door code doesn't match this unit/.test(await page.locator('.hl-drawer').innerText());
      await door(page);
      const again = await photo(page, WET_AREA_STEP_KIND[seq]);
      if (seq === 1) usedPhoto = again;
      await page.locator('#sp').setInputFiles(again);
      await page.waitForTimeout(500);
    }
    if (await page.locator('#rd').count()) {
      const ph = await page.locator('#rd').getAttribute('placeholder');
      const bad = /psi/.test(ph ?? '') && !rejectedSeen;
      await page.fill('#rd', bad ? '3' : /psi/.test(ph ?? '') ? '0.5' : /in/.test(ph ?? '') ? '0.02' : '5');
    }
    await claim();
    await page.getByTestId('record-form').getByRole('button', { name: 'Record step' }).click();
    await page.waitForTimeout(700);
    // The step after a held test (the 15 min pressure test, the 24 h ponding test) opens only when that time has run:
    // the preview's clock moves on by the time left, and the step is recorded again.
    const hold = /opens when step \d+'s .+ hold has run: (\d+(?:\.\d+)?) (min|h) left/.exec(await text(page, '.hl-drawer .hl-msg'));
    if (hold) {
      holdsSeen.push(`${seq}`);
      await previewWait(page, Number(hold[1]) * (hold[2] === 'h' ? 3_600_000 : 60_000) + 60_000);
      continue;
    }
    if (!rejectedSeen && /rejected|outside|limit/i.test(await text(page, '.hl-drawer .hl-msg'))) {
      rejectedSeen = true;
      await closeDrawer(page);
      check(await waitFor(page, `[data-testid="queue-redo"] [data-testid="qcard-${ref}"]`), 'a reading over the limit puts the snag in "Needs redo"');
      await shot(page, '25-contractor-redo');
      await page.getByTestId(`qcard-${ref}`).click();
      await page.waitForTimeout(800);
    }
  }
  check(doorRefused, "a wrong door code is refused: \"That door code doesn't match this unit\"");
  check(reuseRefused, 'reusing the stage 1 photo is refused');
  check(rejectedSeen, 'pressure test above 1.5 psi was rejected and redone');
  check(holdsSeen.join(',') === '6,8', `steps 6 and 8 wait for the hold before them (the 15 min pressure test, the 24 h ponding test), then record (${holdsSeen.join(',')})`);
  check(videosSent >= 2, `the contractor sent the video of each critical step (${videosSent})`);
  check((await page.getByTestId('close-snag').count()) === 0, 'contractor gets no Close button (only the site engineer can sign)');
  await shot(page, '26-contractor-recorded');
  await closeDrawer(page);
  // The same photo on a different punch item is refused too, naming where it was used.
  await page.getByTestId('qcard-HL-3').click();
  await page.waitForTimeout(800);
  await door(page);
  await page.locator('#sp').setInputFiles(usedPhoto);
  await page.waitForTimeout(500);
  if (await page.locator('#crew').count()) await page.fill('#crew', '1');
  if (await page.locator('#mat').count()) await page.fill('#mat', '0.5');
  await page.getByTestId('record-form').getByRole('button', { name: 'Record step' }).click();
  await page.waitForTimeout(600);
  check(new RegExp(`already used on ${ref} step 1\\. Take a new one\\.`).test(await page.locator('.hl-drawer').innerText()), 'a photo already used on another punch item is refused, naming the item and step');
  await closeDrawer(page);
  // Folded, except a job that holds money (compete review 17 Dec): held money is never folded away.
  check(await waitFor(page, '[data-testid="queue-waiting-show"]') && /^Waiting on the site team: \d+ Show$/.test((await page.getByTestId('queue-waiting-show').innerText()).replace(/\s+/g, ' ')) && (await page.locator('[data-testid="queue-waiting"] [data-testid^="qcard-"]:not(:has([data-testid^="qmoney-"]))').count()) === 0, 'queue: waiting on the site team is one line, folded (only jobs holding money stay out)');
  await page.getByTestId('queue-waiting-show').click();
  check(await waitFor(page, `[data-testid="queue-waiting"] [data-testid="qcard-${ref}"]`), 'after recording, the snag waits on the site team (Show opens the rows)');
  const queueText = await page.getByTestId('contractor-queue').innerText();
  check((await page.locator('.hl-cq-stats').count()) === 0 && !/\d+\/\d+ steps|Owner report/.test(queueText), 'queue: no stats strip, no "n/8 steps" beside the rail, no Owner report chip');

  // The site engineer: both video checks are approved, so the item waits on the sign-off
  await persona(page, 'developer');
  await showWaiting(page);
  await page.locator(`[data-testid="approval-${ref}"]`).first().click();
  await page.waitForTimeout(900);
  check((await page.locator('[data-testid="decide-sign"], [data-testid^="crew-seen-"], input[id^="crew-seen-"]').count()) > 0, 'with both video checks approved, the item waits on the sign-off (or a crew count first)');
  await shot(page, '27-site-engineer-sign');
  // Demo personas by name: the step was recorded as the contractor, so it reads "Ray Kim", never "You".
  // The calm pass: the step's photo shows once, on the decision card when one waits on the site engineer.
  const who27 = await text(page, (await page.locator('.hl-drawer [data-testid="photo-stamp"]').count()) ? '.hl-drawer [data-testid="photo-stamp"]' : '.hl-drawer [data-testid="decide"] .hl-stamp');
  check(/Ray Kim \(contractor\)/.test(who27) && !/\bYou\b/.test(who27), `the photo stamp names who recorded the step by the demo persona, not "You" (${who27.replace(/\s+/g, ' ')})`);
  const proof1 = await page.getByTestId('proof-1').first().textContent();
  check(/photo in app, time from the phone, \d/.test(proof1) && /door checked/.test(proof1), `each step shows its proof marks: photo in app, the time and where it came from, door checked (${proof1})`);
  for (let i = 0; i < 4; i++) {
    const w = page.locator('[data-testid^="witness-"] button', { hasText: /^Approve step \d+$/ }).first();
    if (!(await w.count())) break;
    await w.click();
    await page.waitForTimeout(700);
    await override(page);
  }
  // A step picked at random for a headcount (1 in 5, by the item's key) waits for someone to count the crew.
  for (let i = 0; i < 4; i++) {
    const seen = page.locator('.hl-drawer input[id^="crew-seen-"]').first();
    if (!(await seen.count())) break;
    await seen.fill('1');
    await page.locator('.hl-drawer [data-testid^="crew-"] button', { hasText: 'Confirm crew' }).first().click();
    await page.waitForTimeout(700);
    await override(page);
  }
  // Before signing: one green strip of facts from the chain. In the demo one person recorded and signs, so it must
  // not claim "you recorded none of them".
  // The calm pass: under the sign card the strip sits behind the card's "Why and what else".
  if (await page.locator('[data-testid="decide"] details.hl-decide-more').count()) await page.locator('[data-testid="decide"] details.hl-decide-more > summary').click();
  const strip = await page.getByTestId('proof-strip').innerText().catch(() => '');
  check(/8 of 8 step photos/.test(strip) && /Procedure MS-WP-03/.test(strip) && !/recorded none/.test(strip), `the signer sees the proof strip, true to the chain (${strip.replace(/\s+/g, ' ')})`);
  await page.getByTestId('proof-strip').scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, '27b-proof-strip');
  // The card holds the one close; the band keeps none while the card offers it.
  await page.locator('[data-testid="decide-sign"], [data-testid="close-snag"]').first().click();
  await page.waitForTimeout(1200);
  await override(page);
  check(demoOverrides >= 1, `demo mode shows the real duty refusal first, then a logged override (${demoOverrides} used)`);
  const signed = await page.locator('.hl-drawer').innerText();
  check(/Signed and closed/.test(signed), 'the site engineer signs and the gate allows the close');
  check(/Jira moved to Done/.test(signed), 'Jira issue moved to Done through the validator');
  const sealed = await page.getByTestId('closed-sentence').innerText().catch(() => '');
  check(/^Signed by Paula Nash \(QA\)\. 8 of 8 steps proven\./.test(sealed) && !/recorded no step/.test(sealed) && /^Proven and closed, /.test(await text(page, '[data-testid="gate"] h3')), `the closed card says what was proven and who signed, in one true sentence (${sealed})`);
  check(!/\bby You\b|You \((qa|contractor|approver|witness)\)/.test(signed), 'the closed punch item names the demo personas (Ray Kim recorded, Paula Nash signed), never "You"');
  // The step photos are the demo's AI sample photos where one suits the step, each with its label in the picture.
  await page.waitForFunction(() => document.querySelectorAll('.hl-drawer [data-testid="steps"] .hl-tile-pic img').length === 8, null, { timeout: 6000 }).catch(() => {});
  const tilePics = await page.locator('.hl-drawer [data-testid="steps"] .hl-tile-pic img').evaluateAll((imgs) => imgs.map((i) => { let h = 0; for (let k = 0; k < i.src.length; k++) h = (h * 31 + i.src.charCodeAt(k)) | 0; return h; }));
  check(tilePics.length === 8 && new Set(tilePics).size === 8, `the closed item shows eight different step photos (${tilePics.length} photos, ${new Set(tilePics).size} different)`);
  const closedOrder = await page.evaluate(() => ['before-after', 'steps'].map((t) => document.querySelector(`.hl-drawer [data-testid="${t}"]`)?.getBoundingClientRect().top ?? -1));
  check(closedOrder[0] >= 0 && closedOrder[0] < closedOrder[1], 'a closed item leads with its before and after photos');
  const provenRatios = await bandContrast(page);
  check(/\bok\b/.test((await page.getByTestId('gate').getAttribute('class')) ?? '') && readable(provenRatios), `proven band: every line is readable, 4.5 to 1 or better (${JSON.stringify(provenRatios)})`);
  await shot(page, '28-signed-closed');
  await closeDrawer(page);

  // Tenant sees it fixed, signs handover
  await persona(page, 'tenant');
  const card = await text(page, `[data-testid="tsnag-${ref}"]`);
  check(card.includes('Proven') && !/Fixed and checked|Being repaired/.test(card), 'tenant sees the punch item as Proven, the same word staff see');
  await page.locator(`[data-testid="tsnag-${ref}"] button`, { hasText: 'What happened' }).click();
  const hist = await text(page, `[data-testid="tsnag-${ref}"]`);
  check(hist.includes('You reported this problem.') && hist.includes('signed it off'), 'tenant history is in plain words');
  check(/\d+ repair steps, each photographed\./.test(hist) && !/Repair step done|Open up|membrane|coupling|Flood test/i.test(hist), 'owner history counts the repair steps and never names them (PRODUCT.md)');
  check(!/Waste coupling|AquaSeal|Paula Nash|Aaron Price|payer/i.test(await page.innerText('body')), 'tenant never sees internal notes, names or who-pays');
  // After closing (the US way) the owner answers "Is it fixed?" on the proven item; no punch list signature is asked.
  check((await page.getByTestId('tenant-signoff').count()) === 0, 'after closing the owner is not asked to sign the punch list');
  await page.getByTestId(`tfixed-yes-${ref}`).click();
  check(await waitFor(page, `[data-testid="tfixed-done-${ref}"]`), 'the owner answers "Is it fixed?" with Yes, and the day is kept');
  const signLine = page.getByTestId(`tsnag-${ref}`).locator('.hl-ps-signed');
  check((await signLine.count()) === 1 && /signed off[\s\S]*You said it is fixed on [A-Z][a-z]{2} \d{1,2}, \d{4}\./.test(await signLine.innerText()) && (await page.getByTestId(`tsnag-${ref}`).locator('.hl-ps-proof, .hl-msg').count()) === 0, 'proven card: one plain line for the sign-off and the owner\'s answer, no green banners');
  await page.getByTestId(`tsnag-${ref}`).scrollIntoViewIfNeeded();
  await page.evaluate((r) => document.querySelector(`[data-testid="tsnag-${r}"]`)?.scrollIntoView({ block: 'start' }), ref);
  await shot(page, '29-tenant-fixed-signed');

  // Developer: counts updated, flat handover record
  await persona(page, 'developer');
  await tab(page, 'overview');
  check((await num(page, 'kpi-verified')) === v0 + 1, `dashboard verified count went up by one (${v0} → ${await num(page, 'kpi-verified')})`);
  check((await dashStat(page, 'tenantReports')) === t0, 'owner-report triage count back to where it started');
  check(await page.getByTestId('flat-row-A-20-2004').isVisible(), 'a unit with every item proven is listed for its handover record');
  await page.getByTestId('make-report-A-20-2004').click();
  check(await waitFor(page, '[data-testid="report-link-A-20-2004"]'), 'flat handover record created in Confluence (fake in mock mode)');
  await page.getByTestId('flats').scrollIntoViewIfNeeded();
  await shot(page, '30-developer-after-loop');
  // Today's steps were recorded with a crew: their labour day on the bill check links the muster photo.
  await tab(page, 'bills');
  let musterPhoto = false;
  for (const wo of ['WO-113', 'WO-114']) {
    const line = page.getByTestId(`bill-${wo}`);
    if (!(await line.count())) await page.getByTestId('bill-wos-folded').getByRole('button', { name: 'Show' }).click().catch(() => undefined);
    if (!(await line.count())) continue;
    if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
    await page.waitForTimeout(400);
    if ((await page.getByTestId('bill-wo-totals-show').getAttribute('aria-expanded').catch(() => null)) === 'false') await page.getByTestId('bill-wo-totals-show').click();
    const fold = page.getByTestId(`bill-days-folded-${wo}`).getByRole('button', { name: 'Show' });
    if (await fold.count()) await fold.click();
    const link = page.locator(`[data-testid="bill-days-${wo}"] [data-testid^="muster-photo-"]`);
    if (await link.count()) {
      await link.first().click();
      musterPhoto = await page.locator(`[data-testid="bill-days-${wo}"] img.hl-bill-photo`).first().waitFor().then(() => true, () => false);
      break;
    }
  }
  check(musterPhoto, 'the bill check day with a crew photo links "muster photo" and shows it');
  await tab(page, 'site');

  // Reload persistence (drop ?reset, which would wipe the demo)
  await page.goto(BASE + '?mock&tab=overview');
  await page.waitForTimeout(2500);
  check((await num(page, 'kpi-verified')) === v0 + 1, 'reload keeps the mock state (IndexedDB)');
  check(await page.getByTestId('report-link-A-20-2004').isVisible(), 'reload keeps the flat report link');
  await persona(page, 'tenant');
  check(await page.getByTestId(`tfixed-done-${ref}`).isVisible(), 'reload keeps the owner\'s "it is fixed"');
  // Walk on a drawing, in the same run as the loop so its new item gets the next free key (no other shot shows a
  // different item under the same key). The demo's Type A units have a drawn plan, labelled Illustration.
  await page.goto(BASE + '?mock&persona=developer&role=qa&floor=12&flat=A-12-1202');
  await page.waitForTimeout(6000);
  // The deep link lands on the unit stage (slice 1); raising on the drawing is on its Unit plan.
  // Software WebGL compiles the unit model on the first frame: wait for it to settle before the next tap.
  await page.waitForFunction(() => document.querySelector('[data-testid="replay-room"]')?.dataset.view === 'unit', null, { timeout: 20000 }).catch(() => {});
  await page.getByTestId('unit-flat-plan').click();
  const planImg = page.getByTestId('plan-image');
  await planImg.waitFor();
  check(/>Illustration of the DemoDev Type A plan/.test(decodeURIComponent((await planImg.getAttribute('src')) ?? '')) && (await page.getByTestId('pin-HL-5').isVisible()), 'a Type A unit walks on the drawn plan (labelled Illustration), with its punch item pinned on it');
  const pbox = await planImg.boundingBox();
  await page.mouse.click(pbox.x + pbox.width * 0.25, pbox.y + pbox.height * 0.75);
  await page.getByTestId('plan-rooms').waitFor();
  // The tap lands in a room of the drawing, so that room is picked (live 15 Dec a Kitchen tap picked none); a tap can be corrected.
  const pickedRoom = await page.getByTestId('plan-rooms').locator('[aria-pressed="true"]').allInnerTexts();
  check(pickedRoom.length === 1 && (await page.getByTestId('plan-draft-pin').isVisible()), `a tap on the drawing drops a pin and picks the room under it (${pickedRoom.join(', ')})`);
  await page.getByTestId('plan-rooms').getByRole('button', { name: 'Bedroom 1' }).click();
  await page.fill('#st', 'Outlet cover cracked beside the bed');
  await page.getByTestId('trade-electrical').click();
  await page.getByTestId('raise-next').click();
  await page.getByTestId('raise-toast').waitFor();
  const planKey = (/HL-\d+/.exec(await page.getByTestId('raise-toast').innerText()) ?? [''])[0];
  await page.getByTestId('new-snag').getByRole('button', { name: 'Done here' }).click();
  const newPin = page.getByTestId(`pin-${planKey}`);
  await newPin.waitFor();
  const [nx, ny] = await newPin.evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top)]);
  check(!!planKey && Math.abs(nx - 25) < 3 && Math.abs(ny - 75) < 3, `the raised item keeps pinX/pinY where it was dropped on the drawing (${planKey} at ${nx.toFixed(1)}%, ${ny.toFixed(1)}%)`);
  await shot(page, '40-walk-on-plan');
  await newPin.click();
  await page.getByTestId('plan-thumb').waitFor();
  await page.waitForTimeout(700);
  check(/On the plan \(illustration\)/.test(await page.getByTestId('plan-thumb').innerText()), 'the punch item shows the plan thumbnail with its pin');
  await shot(page, '41-plan-thumb');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2. Views and screenshots (fresh profile each)
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'views' || ONLY === 'money') {
  // Bills is the tower with the money on it: the pay app's dollars on their units, the four reasons with dollars, one
  // decision (Certify $694), a held piece shows what is missing, and the line table one tap away under Lines.
  const usd = (t) => Number(String(t).replace(/[^0-9.]/g, ''));
  const inView = (page, id) => page.getByTestId(id).evaluate((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; });
  let page = await open('?mock&reset&role=approver&tab=bills', { wait: 3000 });
  await page.getByTestId('money-certify').waitFor({ timeout: 20000 });
  check((await page.getByTestId('money-tower').isVisible()) && (await page.getByTestId('bill-check').count()) === 0, 'money: Bills opens on the tower with money on it, not the table');
  check(/\$2,060 is withheld of \$2,754 billed on pay app 1\./.test((await text(page, '[data-testid="money-headline"]')).replace(/\s+/g, ' ')), 'money: the sentence says withheld of billed');
  const reasons = await page.locator('[data-testid="money-reasons"] [data-reason]').evaluateAll((l) => l.filter((b) => b.dataset.reason !== 'proven').map((b) => b.getAttribute('aria-label')));
  check(JSON.stringify(reasons) === JSON.stringify(['$640 held, workers not seen', '$320 held, over allowance', '$450 held, came back', '$650 held, proof missing']) && reasons.reduce((n, r) => n + usd(r.split(' ')[0]), 0) === 2060, `money: the bar's four held reasons with dollars sum to $2,060 (${reasons.join(', ')})`);
  check((await text(page, '[data-testid="money-certify"]')).trim() === 'Certify $694' && (await inView(page, 'money-certify')), 'money: Certify $694 is in view at 1440');
  await page.waitForTimeout(2500);
  await shot(page, '48-bills-money-tower');
  await page.getByTestId('money-reason-proof_missing').click();
  check(/until HL-19 step 6 has a photo/.test(await text(page, '[data-testid="money-detail"]')) && (await text(page, '[data-testid="money-slot"]')).replace(/\s+/g, ' ').trim() === 'Step 6 photo', 'money: a tap on a held piece shows the step that owes the proof and an empty slot for its photo');
  await page.waitForTimeout(2500);
  await shot(page, '48b-bills-money-piece');
  await page.getByTestId('money-detail-close').click();
  await page.getByTestId('bills-lines').click();
  check(await page.locator('[data-testid="drawer"] [data-testid="ra-lines"]').waitFor({ timeout: 8000 }).then(() => true, () => false), 'money: Pay app lines shows the line table in the drawer');
  await page.close();
  page = await open('?mock&reset&role=approver&tab=bills', { w: 390, h: 844, wait: 3000 });
  await page.getByTestId('money-certify').waitFor({ timeout: 20000 });
  check((await inView(page, 'money-certify')) && (await page.getByTestId('money-foot').evaluate((e) => getComputedStyle(e).position)) === 'fixed', 'money: at 390 the decision is pinned to the bottom edge, in view');
  check(await page.evaluate(() => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth), 'money: no sideways scroll at 390');
  await page.waitForTimeout(2000);
  await shot(page, '48c-mobile-bills-money-tower');
  await page.close();
}

if (!ONLY || ONLY === 'views' || ONLY === 'bill') {
  // The contractor's running bill: the billing engineer (approver) reads the demo RA-1 sheet, imports RA-3 from a CSV
  // with a column mapping, then certifies RA-1 with one override that needs a reason. The sheet is then read only.
  let page = await open('?mock&reset&role=approver&lines', { wait: 3000 });
  // Every visit opens on the tower; the Money lens is one tap from it.
  await page.getByTestId('dash-tab-bills').click({ timeout: 30000 });
  await page.getByTestId('money-certify').waitFor({ timeout: 20000 });
  check((await page.getByTestId('dash-tab-bills').getAttribute('aria-pressed')) === 'true' && (await page.getByTestId('money-headline').isVisible()), 'the approver (billing engineer) opens Money from the tower in one tap');
  await showList(page, 400);
  await demoRole(page, 'qa');
  check((await page.getByTestId('dash-tab-site').getAttribute('aria-selected')) === 'true' && (await page.getByTestId('crew-today').isVisible()), 'switching the demo pill to QA on the lists opens the Site tab');
  await demoRole(page, 'approver');
  await page.goto(BASE + '?mock&tab=overview&lines');
  await page.getByTestId('kpis').waitFor();
  check((await page.getByTestId('dash-tab-overview').getAttribute('aria-selected')) === 'true', 'a deep link (?tab=overview) opens that tab');
  // A reload is a new visit: the tower first (owner's rule, 15 Dec); List then opens on the tab picked before.
  await page.goto(BASE + '?mock&lines');
  await showList(page, 400);
  await page.getByTestId('kpis').waitFor();
  check((await page.getByTestId('dash-tab-overview').getAttribute('aria-selected')) === 'true', 'after a reload the tower comes first, and List opens the tab picked before');
  // Agent activity: the seed's sample Rovo calls, newest first, a refusal among them and the engineer's confirmation after a draft.
  await tab(page, 'agent');
  await page.getByTestId('agent-activity').waitFor();
  const kinds = await page.getByTestId('activity-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-kind')));
  // A row's summary, item, page and checkpoint sit behind a tap on the row (calm pass): open them, as a person would.
  await page.evaluate(() => document.querySelectorAll('[data-testid="activity-row"] details:not([open]) > summary').forEach((x) => x.click()));
  check(kinds.length >= 5 && kinds.includes('refused') && (await page.getByTestId('activity-checkpoint').first().innerText()).startsWith('Confirmed by'), `Agent activity lists the sample Rovo calls with a refusal and a human checkpoint (${kinds.join(', ')})`);
  check(await page.locator('[data-testid="agent-activity"] a.hl-cite-tag[href^="https://"]').count() > 0, 'Agent activity rows link the page they cited');
  await tab(page, 'bills');
  if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
  await page.getByTestId('ra-sheet').waitFor();
  // The open pay application (RA-1, the first not certified) opens first; the demo also has RA-2. Pick RA-1 by name.
  check((await page.getByTestId('ra-RA-1').getAttribute('aria-pressed')) === 'true', 'the work order opens on its open pay application, Pay app #1');
  await page.getByTestId('ra-RA-1').click();
  await page.waitForFunction(() => /2,754/.test(document.querySelector('[data-testid="ra-totals"]')?.textContent ?? ''));
  check(/Billed \$2,754; Certifiable \$694; (Pay app #1 )?[Ww]ithheld \$2,060/.test(await text(page, '[data-testid="ra-totals"]')) && (await page.getByTestId('ra-sample').isVisible()), `the demo RA-1 (fictional sample) reads Billed, Certifiable, Withheld (${await text(page, '[data-testid="ra-totals"]')})`);
  // A line's reasons, claim and Override sit behind a tap on the line (calm pass): open every line, as a person would.
  await openLines(page);
  const l1 = (await text(page, '[data-testid="ra-line-1"]')).replace(/\s+/g, ' ');
  check(/2 not seen on site/.test(l1) && /1 over allowance not accepted/.test(l1) && /\$960/.test(l1), `RA-1 line 1 (5 person-days billed) holds $960: 2 not seen on site, 1 over allowance (${l1})`);
  check(/step not verified/.test(await text(page, '[data-testid="ra-line-4"]')), 'RA-1 line 4 (a punch item still open) is held: step not verified');
  const firstRows = await page.getByTestId('ra-lines').locator('[data-testid^="ra-line-"]').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-testid')));
  const lineFold = (await text(page, '[data-testid="ra-lines-folded"]')).trim();
  check(firstRows.join(',') === 'ra-line-1,ra-line-3,ra-line-4' && /^1 line certifiable in full Show$/.test(lineFold) && (await page.getByTestId('ra-ov-1').count()) === 0 && (await page.getByTestId('ra-ov-open-1').isVisible()), `held lines first, the line certifiable in full folds ("${lineFold}"), overrides behind a tap (${firstRows.join(',')})`);
  await page.getByTestId('ra-lines-folded').getByRole('button', { name: 'Show' }).click();
  const allLines = await page.getByTestId('ra-lines').locator('[data-testid^="ra-line-"]').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-testid')));
  check(allLines.join(',') === 'ra-line-1,ra-line-2,ra-line-3,ra-line-4', `Show: every line in the bill's own order, 1 to 4 (${allLines.join(',')})`);
  check((await page.getByTestId('ra-stack').locator('xpath=following-sibling::*[contains(@class,"hl-stack-key")]').count()) === 0 && (await text(page, '[data-testid="ra-big-hold"]')).includes('Withheld') && !(await text(page, '[data-testid="ra-big-hold"]')).includes('Pay app'), 'the bar has no legend and the tile says Withheld');
  const bigs = await page.getByTestId('ra-totals').locator('.hl-bignum').allInnerTexts();
  const segs = await page.getByTestId('ra-stack').locator('i').evaluateAll((is) => is.map((i) => [i.className, Math.round(parseFloat(i.style.width))]));
  check(bigs.length === 3 && /\$2,754\s*Billed/.test(bigs[0]) && /\$694\s*Certifiable/.test(bigs[1]) && /\$2,060\s*(Pay app #1 )?[Ww]ithheld/.test(bigs[2]) && segs.length >= 2 && segs[0][0] === 'ok' && segs[1][0] === 'hold' && segs[0][1] > 0 && segs[1][1] > 0 && /withheld/.test(await page.getByTestId('ra-stack').getAttribute('aria-label')), `the sheet opens on three big numbers (Billed, Certifiable, Withheld) and one stacked bar of the bill (${JSON.stringify(segs)})`);
  const chip = page.getByTestId('ra-line-1').locator('.hl-rchip button').first();
  const chipShort = (await chip.locator('span[aria-hidden="true"]').innerText()).trim();
  check(chipShort.split(/\s+/).length <= 3 && /not seen on site/.test(await chip.getAttribute('title')), `a hold reason is a short chip ("${chipShort}") with the full reason on hover`);
  await page.getByTestId('ra-sheet').scrollIntoViewIfNeeded();
  await shot(page, '45-running-bill-sheet');
  // Import RA-3 from a CSV with its own column names.
  const csv = 'Item,Description,Quantity,UOM,Unit price,Total\r\n1,"Labour, tiling crew",2,person-day,$320.00,$640.00\r\n\r\n2,"Thinset, 50 lb",1,bags,$30.00,$30.00\r\n';
  await page.getByTestId('ra-file').setInputFiles({ name: 'aquaseal-ra3.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByTestId('ra-mapping').waitFor();
  check((await page.getByTestId('ra-map-unit').inputValue()) === '3' && (await page.getByTestId('ra-map-rate').inputValue()) === '4' && /^2 lines read\.$/.test(await text(page, '[data-testid="ra-preview"]')) && (await page.getByTestId('ra-billno').inputValue()) === '3' && /Import Pay app #3/.test(await text(page, '[data-testid="ra-import-go"]')) && (await page.getByTestId('ra-certify').count()) === 0, 'the CSV columns are guessed for a person to check; 2 lines read; the next number is Pay app #3, and no Certify bar shows while it is checked');
  await page.getByTestId('ra-mapping').scrollIntoViewIfNeeded();
  await shot(page, '46-running-bill-import');
  await page.getByTestId('ra-import-go').click();
  await page.getByTestId('ra-RA-3').waitFor();
  // Priced at your rates only: the thinset line has no rate on this work order, so it is named but kept out of the totals.
  check(/Billed \$640/.test(await text(page, '[data-testid="ra-totals"]')) && /1 line with no rate, not in the totals/.test(await text(page, '[data-testid="ra-totals"]')), `RA-3 imported and reconciled at your rates (${await text(page, '[data-testid="ra-totals"]')})`);
  // Certify RA-1: line 1 certified at 3 (above the 2 recommended) needs a reason.
  await page.getByTestId('ra-RA-1').click();
  await page.waitForTimeout(500);
  await openLines(page);
  await page.getByTestId('ra-ov-open-1').click();
  await page.getByTestId('ra-ov-1').fill('3');
  await page.getByTestId('ra-certify').click();
  await page.waitForTimeout(500);
  check(/say why you certify 3/.test(await text(page, '[data-testid="ra-msg"]')), 'certifying a line above the recommendation without a reason is refused');
  await page.getByTestId('ra-ov-why-1').fill('Third man signed in late at the gate');
  await page.getByTestId('ra-certify').click();
  await page.getByTestId('ra-page').waitFor();
  const status = await text(page, '[data-testid="ra-status"]');
  check(/Certified by Megan Shaw \(approver\) on .*Read only\./.test(status) && (await page.getByTestId('ra-certify').count()) === 0 && (await page.getByTestId('ra-ov-1').count()) === 0, `certified: who and when, read only, a Confluence page link (${status})`);
  await openLines(page);
  check(/Certified \$1,014; (Pay app #1 )?[Ww]ithheld \$1,740/.test(await text(page, '[data-testid="ra-totals"]')) && /override: Third man signed in late/.test(await text(page, '[data-testid="ra-line-1"]')), 'the override and its reason show on the certified sheet');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('ra-csv').click()]);
  check(dl.suggestedFilename() === 'RA-1-certification-WO-113.csv', 'the certification sheet downloads as CSV');
  const fit = await page.getByTestId('ra-lines').evaluate((t) => ({ table: t.getBoundingClientRect().right, card: t.closest('[data-testid="bill-check"]').getBoundingClientRect().right }));
  check(fit.table <= fit.card + 1, `the certification sheet fits its card (${JSON.stringify(fit)})`);
  await page.getByTestId('ra-sheet').scrollIntoViewIfNeeded();
  await shot(page, '47-running-bill-certified');
  // The running account: RA-2 carries RA-1's certified amount as previous, its own as this bill, and the BOQ balance.
  await page.getByTestId('ra-RA-2').click();
  await page.waitForFunction(() => /Previous certified \$1,014/.test(document.querySelector('[data-testid="ra-cumulative-line"]')?.textContent ?? ''));
  const cum = await text(page, '[data-testid="ra-cumulative-line"]');
  check((await page.getByTestId('ra-cumulative-table').count()) === 0 && /^To date: \$1,274 Show$/.test((await text(page, '[data-testid="ra-cumulative"] .hl-bill-fold')).trim()), `the running account is one line, "To date", until Show (${(await text(page, '[data-testid="ra-cumulative"] .hl-bill-fold')).trim()})`);
  await page.getByTestId('ra-cumulative-show').click();
  const wp = (await text(page, '[data-testid="ra-cum-WP-02"]')).replace(/\s+/g, ' ');
  // RA-1 certified 3 person-days on the membrane day, so RA-2's labour for it is held as already certified on RA-1.
  // Retainage is the Texas pack's 10% default (src/core/rules.ts TX_RETAINAGE): 10% of the $260 this bill certifies.
  check(/^Previous certified \$1,014; This bill \$260; To date \$1,274; Retainage 10% \$26; Net this bill \$234$/.test(cum) && /120 sq ft/.test(wp) && /Previous 0 sq ft \$0; This bill 40 sq ft \$260; To date 40 sq ft \$260; Balance 80 sq ft/.test(wp) && (await page.getByTestId('ra-cum-WP-02').locator('.hl-seg i').count()) === 2, `RA-2 chains on RA-1: previous, this bill, to date, and WP-02 balance 80 of 120 sq ft (${cum}; ${wp})`);
  // The BOQ card beside it reloads after the certification: one bill, one answer ($260, not the $420 from before RA-1).
  if ((await page.getByTestId('boq-fold-show').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('boq-fold-show').click();
  await page.waitForFunction(() => /\$260/.test(document.querySelector('[data-testid="boq-amounts-WP-02"]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {});
  const boqAmts = (await text(page, '[data-testid="boq-amounts-WP-02"]')).replace(/\s+/g, ' ');
  check(/\$260/.test(boqAmts) && !/\$420/.test(boqAmts), `the BOQ card agrees with the running bill after RA-1 is certified (${boqAmts})`);
  await page.getByTestId('ra-cumulative').scrollIntoViewIfNeeded();
  await shot(page, '47b-running-bill-cumulative');
  await page.getByTestId('ra-certify').click();
  await page.getByTestId('ra-page').waitFor();
  // No double billing: a later bill for the same membrane is held as already counted on RA-2.
  const boqCsv = 'Part,BOQ code,Description,Quantity,Unit,Rate,Amount\r\nboq,WP-02,Membrane again,40,sq ft,6.5,260\r\n';
  await page.getByTestId('ra-file').setInputFiles({ name: 'aquaseal-ra4.csv', mimeType: 'text/csv', buffer: Buffer.from(boqCsv) });
  await page.getByTestId('ra-mapping').waitFor();
  await page.getByTestId('ra-import-go').click();
  await page.getByTestId('ra-RA-4').waitFor();
  await page.waitForFunction(() => /already counted/.test(document.querySelector('[data-testid="ra-line-1"]')?.textContent ?? ''));
  await openLines(page);
  const dup = (await text(page, '[data-testid="ra-line-1"]')).replace(/\s+/g, ' ');
  check(/40 sq ft already counted on Pay app #2/.test(dup) && /\$260/.test(dup), `the same membrane billed again is held: already counted on Pay app #2 (${dup})`);
  check(/Previous certified \$1,274; This bill \$0/.test(await text(page, '[data-testid="ra-cumulative-line"]')), 'RA-4 starts from RA-1 and RA-2 certified to date');
  await page.context().close();
  // The same sheet on a phone: the account table scrolls inside its card, nothing spills.
  // Money is a lens beside List since wave 2B: its link (?tab=bills) opens it.
  page = await open('?mock&reset&role=approver&tab=bills&lines', { w: 390, h: 844, wait: 3000 });
  if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
  await page.getByTestId('ra-RA-2').click();
  await page.getByTestId('ra-cumulative').waitFor();
  // The work order opens on Pay app #1 (the open one): wait for Pay app #2's own account, not the one it replaces.
  await page.waitForFunction(() => /This bill \$420/.test(document.querySelector('[data-testid="ra-cumulative-line"]')?.textContent ?? '')).catch(() => {});
  const phoneOver = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(phoneOver <= 1 && /Previous certified \$0; This bill \$420; To date \$420/.test(await text(page, '[data-testid="ra-cumulative-line"]')), `phone: RA-2's running account fits (${phoneOver}px over)`);
  await page.getByTestId('ra-cumulative').scrollIntoViewIfNeeded();
  await shot(page, '47c-mobile-running-bill-cumulative');
  await page.context().close();
}

if (!ONLY || ONLY === 'views') {
  let page = await open('?mock&reset&tower', { wait: 6000 });
  check(await page.getByTestId('tower-canvas').isVisible(), 'tower canvas renders');
  await shot(page, '01-tower');
  await page.context().close();
  page = await open('?mock&reset&hover=A-15-1503', { wait: 6000 });
  check(await page.getByTestId('hover-card').isVisible(), 'hover card shows flat status');
  await shot(page, '02-tower-hover');
  await page.context().close();
  // ?flat= now lands on the unit stage (slice 1): the floor's own link shows its unit tags.
  page = await open('?mock&reset&floor=12', { wait: 6000 });
  check(await page.locator('[data-flat="A-12-1204"]').isVisible(), 'floor slice shows per-flat card for 1204');
  await shot(page, '03-floor-slice');
  await page.locator('[data-flat="A-12-1204"]').click();
  await page.locator('[data-testid="unit-view"] [data-testid="unit-pin-HL-3"]').waitFor({ state: 'attached' });
  // The camera flies in from above the building, then settles on the whole unit.
  await page.waitForFunction(() => document.querySelector('[data-testid="replay-room"]')?.dataset.view === 'unit', null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  // One unit model over the stage; the tower's canvas stays under it (spec 7), so the unit's canvas is counted in its room.
  check((await page.getByTestId('flat-plan').count()) === 0 && (await page.locator('[data-testid="unit-view"] [data-testid="replay-room"] canvas').count()) === 1, 'tapping a unit card flies into the whole unit in 3D, its items pinned');
  await shot(page, '04a-unit-3d');
  await page.evaluate(() => document.querySelector('[data-testid="unit-pin-HL-3"]').click());
  await page.getByTestId('unit-card-HL-3').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="replay-room"]')?.dataset.view === 'item').catch(() => {});
  check(await page.getByTestId('unit-card-HL-3').isVisible(), 'a pin in 3D flies to the item and shows its card');
  await shot(page, '04b-unit-item');
  // Software WebGL compiles the unit model on the first frame: wait for it to settle before the next tap.
  await page.waitForFunction(() => document.querySelector('[data-testid="replay-room"]')?.dataset.view === 'unit', null, { timeout: 20000 }).catch(() => {});
  await page.getByTestId('unit-flat-plan').click();
  await page.getByTestId('flat-plan').waitFor();
  await page.waitForTimeout(800);
  check(await page.getByTestId('flat-plan').isVisible(), 'Flat plan opens the 2D plan with tap to raise');
  await shot(page, '04-flat-plan');
  await page.getByTestId('pin-HL-3').click();
  await page.waitForTimeout(1200);
  check(await page.getByTestId('gate').isVisible(), 'pin opens fix chain with gate box');
  // Proof first: the line over the decision block and the gate's step rail agree with the tiles, and the steps come
  // before the description and the 3D room.
  const barText = ((await text(page, '.hl-drawer [data-testid="item-meta"]')).match(/\d+ of \d+ steps proven/) ?? [''])[0];
  const tilesDone = await page.locator('[data-testid="steps"] .hl-tile.done').count();
  const tilesAll = await page.locator('[data-testid="steps"] .hl-tile').count();
  check(barText === `${tilesDone} of ${tilesAll} steps proven` && (await page.locator('[data-testid="gate-rail"] li').count()) === tilesAll, `the gate's step rail and its count match the step tiles (${barText})`);
  check((await page.getByTestId('proof-bar-text').count()) === 0 && /held/.test(await page.getByTestId('gate').getAttribute('class')), 'while held: amber gate, and one count on screen (the title), not a second one on the bar');
  const order = await page.evaluate(() => ['gate', 'steps'].map((t) => document.querySelector(`.hl-drawer [data-testid="${t}"]`)?.getBoundingClientRect().top ?? -1));
  await page.locator('.hl-drawer [data-testid="more"] [data-testid="room3d"]').waitFor({ state: 'attached', timeout: 8000 }).catch(() => {});
  const room3dFolded = await page.locator('.hl-drawer [data-testid="more"] [data-testid="room3d"]').count() === 1 && !(await page.locator('.hl-drawer [data-testid="room3d"]').isVisible());
  check(order[0] >= 0 && order[0] < order[1] && room3dFolded, `proof first: gate, then the steps; the room in 3D waits under More (${order.map(Math.round).join(', ')})`);
  const tileTop = await page.locator('[data-testid="gate-rail"] li').first().boundingBox();
  check(!!tileTop && tileTop.y + tileTop.height <= 900, 'the step rail is on screen without scrolling (1440 x 900)');
  await shot(page, '05-fix-chain');
  // The person who signs (the site engineer) tries to close: the button is there but refused, with the cited reason.
  // The sidebar is gone (slice 1): the switcher is the one demo menu, and nothing else on the page says "acting as".
  check((await page.getByText(/acting as/i).count()) === 1 && /Demo: acting as Site engineer/.test(await page.getByTestId('demo-pill').innerText()), 'the demo role switcher is a small "Demo: acting as Site engineer" menu, said once on the page');
  const gateText = await page.getByTestId('gate').innerText();
  check(/Can't close HL-3/.test(gateText) && /MS-WP-03/.test(gateText) && (await page.getByTestId('close-snag').isDisabled()), 'close is disabled; the gate gives the reason, cited, under "Why"');
  await page.getByTestId('close-snag').hover({ force: true });
  await shot(page, '06-gate-refusal');
  // The refused moment: the held button stays reachable (aria-disabled), and pressing it is the refused close.
  // The band turns red and lists each rule the close broke with who has to act; a click elsewhere takes it back to held.
  const closeBtn = page.getByTestId('close-snag');
  check((await closeBtn.getAttribute('aria-disabled')) === 'true' && (await closeBtn.getAttribute('disabled')) === null && (await page.getByTestId('gate-rules').count()) === 0, 'while held the close button is aria-disabled (still reachable), and no rule list shows yet');
  await closeBtn.click({ force: true });
  const rulesShown = await page.getByTestId('gate-rules').waitFor().then(() => true, () => false);
  const gateClass = (await page.getByTestId('gate').getAttribute('class')) ?? '';
  const tagClass = (await page.locator('.hl-drawer h2 [data-testid="hold-tag-HL-3"]').getAttribute('class').catch(() => '')) ?? '';
  check(rulesShown && /\brefused\b/.test(gateClass) && !/\bheld\b/.test(gateClass) && /\brefused\b/.test(tagClass), `a pressed close is refused: the band and the hold tag turn to the refused state (gate "${gateClass}", tag "${tagClass}")`);
  const rules = (await page.getByTestId('gate-rules').locator('li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  // Slice 2: the missing photos are the step rail's empty frames and one line; the other unmet rules are listed.
  const photos = (await text(page, '[data-testid="gate-photos"]')).trim();
  check(rules.length === 1 && rules[0] === 'Sign-off by someone who recorded no step. Site engineer' && photos === 'Steps 3 to 8 need a photo from AquaSeal Contractors.' && (await page.locator('[data-testid="gate-rail"] li.missing').count()) === 6 && /Can't close HL-3: 6 of 8 steps left/.test(await page.getByTestId('gate').innerText()), `the refused band lists each unmet rule and who acts on it (${rules.join(' | ')}; ${photos})`);
  // The rows come in one after another and the band changes colour: let both finish before the picture and the contrast read.
  await page.waitForTimeout(1500);
  const refusedRatios = await bandContrast(page);
  check(readable(refusedRatios), `refused band: every line is readable, 4.5 to 1 or better (${JSON.stringify(refusedRatios)})`);
  await shot(page, '06b-gate-refused');
  await page.getByTestId('steps').locator('.hl-tile').first().locator('button').click();
  check(/\bheld\b/.test((await page.getByTestId('gate').getAttribute('class')) ?? '') && (await page.getByTestId('gate-rules').count()) === 0, 'a click elsewhere in the panel takes the refused band back to held');
  await page.context().close();
  // The same moment in the Jira issue panel, where only the site engineer has the close button (the README's picture).
  page = await open('?mock&reset&view=panel&issue=HL-3&role=qa', { w: 760, h: 900, wait: 2500 });
  await page.getByTestId('close-snag').click({ force: true });
  await page.getByTestId('gate-rules').waitFor();
  await page.waitForTimeout(1500);
  const jobCard = page.locator('.hl-jobcard').first();
  check((await jobCard.getAttribute('data-state')) === 'refused' && (await page.getByTestId('gate-rules').locator('li').count()) === 1 && (await page.locator('[data-testid="gate-rail"] li.missing').count()) === 6, 'issue panel: the site engineer presses the held close and the whole job card goes to the refused state');
  await shot(page, '06c-panel-refused', { el: jobCard });
  await page.context().close();


  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors&snag=HL-3', { wait: 3000 });
  check(await page.getByTestId('record-form').isVisible(), 'contractor opens HL-3 straight on the record form');
  // The step card starts at the current step's row (its name), with the steps already done folded into one line above.
  const formTop = (await page.locator('.hl-step-row.current').boundingBox())?.y ?? 9999;
  check((await page.getByTestId('gate').count()) === 0 && formTop < 260, `contractor's step card comes first: no gate box repeated above the form (form at ${Math.round(formTop)} px)`);
  // Slice 2: the pinned bar holds the one live action, Take photo, until there is a photo; then the frame and Record step.
  const frame = page.locator('.hl-camframe');
  const bar = page.locator('.hl-savebar');
  check((await frame.count()) === 0 && (await bar.getByTestId('record-photo').isVisible()) && /Take photo/.test(await bar.innerText()) && (await bar.getByRole('button', { name: /^Record step/ }).count()) === 0, 'record form: the pinned bar holds Take photo and no Record step until there is a photo');
  check(await sawLoading(page, 'contractor-queue-loading'), 'the contractor queue shows its skeleton while it loads');
  await shot(page, '07-record-step');
  await page.getByTestId('door-demo-use').click().catch(() => {});
  await page.locator('#sp').setInputFiles(await photo(page, WET_AREA_STEP_KIND[3]));
  await page.locator('.hl-camframe.has img').waitFor();
  check(/Retake photo/.test(await frame.innerText()) && /^Taken /.test(await frame.getByTestId('photo-stamp').innerText()) && !(await bar.getByRole('button', { name: 'Record step' }).isDisabled()), 'with a photo the frame shows it with its capture time and Retake photo, and the save bar opens');
  await shot(page, '07b-record-step-photo');
  await page.context().close();

  // Claimed vs proven: the seeded variance (HL-10, 5 crew against an allowance of 2) waits on QA
  page = await open('?mock&reset&view=panel&issue=HL-10&role=qa', { w: 760, h: 900, wait: 2500 });
  const card = page.getByTestId('claim-6');
  const cardText = await card.innerText();
  const barRows = (await card.locator('.hl-claim-bars .hl-hb').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  check((await card.isVisible()) && barRows.length === 3 && /^Claimed 5 crew 3 over$/.test(barRows[0]) && /^Seen on site 3 crew/.test(barRows[1]) && /^Allowed 2 crew$/.test(barRows[2]) && !/Step 6 claim|MS-WP-03/.test(cardText) && (await card.locator('.hl-claim-bars .track i.held').count()) === 1, `QA sees the claim as three bars on one scale: claimed 5 (3 over, hatched), seen on site 3, allowed 2 (${barRows.join(' | ')})`);
  // Slice 2: under the claim card the band is not drawn; the line over the block carries the key and the count.
  check((await page.getByTestId('gate').count()) === 0 && /^HL-10, .* 7 of 8 steps proven\.$/.test(await text(page, '[data-testid="item-meta"]')) && (await page.locator('[data-testid="step-detail"] .hl-cite-tag').count()) === 0, `under the claim card no band repeats it; the line above carries the key and the count, and the stage repeats no citation (${await page.getByTestId('gate').count()} band, "${await text(page, '[data-testid="item-meta"]')}", ${await page.locator('[data-testid="step-detail"] .hl-cite-tag').count()} cite)`);
  // The calm pass: the band stays quiet under a decision card; the card says what is next.
  check(/Check the claim on step 6/.test(await text(page, '[data-testid="decide"]')), 'the decision card says the next thing is the claim check, for QA');
  check((await card.locator('[data-testid="illustration"]').count()) === 0 && (await card.locator('img').count()) === 0, 'the claim card holds numbers only: no illustration or photo inside it');
  // The proof marks sit behind "How this photo is proven"; textContent reads them folded.
  const crew6 = (await page.locator('[data-testid="step-detail"] [data-testid="crew-line-6"]').textContent()) ?? '';
  check(crew6 === 'claimed 5, headcount 3, confirmed by QA 3' && !/crew seen|seen 5/.test(await page.locator('[data-testid="step-detail"] [data-testid="proof-6"]').textContent()) && /^Seen on site 3 crew/.test((await text(page, '[data-testid="muster-count-6"]')).replace(/\s+/g, ' ')) && (await text(page, '[data-testid="witness-count-6"]')) === 'confirmed by QA', `HL-10 step 6 keeps the crew numbers apart, by source (${crew6})`);
  check((await page.locator('[data-testid="step-detail"] details.hl-proof-more').getAttribute('open')) === null, 'the proof marks are one tap away: "How this photo is proven" starts closed');
  await shot(page, '11-claim-check');
  await card.scrollIntoViewIfNeeded();
  // The claim card has no box of its own any more, so the picture keeps a little air around it.
  const cardBox = await card.boundingBox();
  await shot(page, '11b-claim-card', { clip: { x: Math.max(0, cardBox.x - 16), y: Math.max(0, cardBox.y - 12), width: Math.min(760, cardBox.width + 32), height: cardBox.height + 24 } });
  // Compete review 17 Dec: Accept names its dollars and, above the allowance, waits for a reason; Send back asks for its own.
  const accept = card.getByRole('button', { name: /^Accept: pays / });
  // Slice 2: the button names what it pays and the money line beside it what stays held; the reason is asked after the tap.
  check(/^Accept: pays 3 seen, \$320 over allowance$/.test((await accept.innerText()).trim()) && /\$640 for crew not seen/.test(await card.innerText()) && (await card.getByRole('button', { name: 'Send back' }).isEnabled()), `the claim check: Accept says what it releases and the line beside it what stays held ("${await accept.innerText()}")`);
  await card.getByRole('button', { name: 'Send back' }).click();
  const sendBack = card.getByRole('button', { name: 'Send back' });
  check((await sendBack.isDisabled()) && (await card.locator('#claim-reason-6').count()) === 1, 'Send back asks for the reason first and stays off until there is one');
  await card.getByRole('button', { name: 'Not justified' }).click();
  check(!(await sendBack.isDisabled()), 'a reason chip fills the reason and Send back turns on');
  await shot(page, '11c-claim-send-back');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await accept.click();
  check((await page.getByTestId('decide-claim-why').isVisible()) && !/Claim on step 6 accepted/.test(await page.locator('body').innerText()), 'above the allowance a tap on Accept asks for the reason first and accepts nothing yet');
  await card.getByRole('button', { name: 'Extra area opened' }).click();
  check(!(await accept.isDisabled()), 'one tap on a reason chip turns Accept on');
  await shot(page, '11d-claim-accepted-reason');
  await accept.click();
  await page.waitForTimeout(700);
  await override(page);
  await page.waitForTimeout(500);
  check(/accepted: Extra area opened/.test(await page.locator('.hl-msg').first().innerText()), 'the reason chip is saved on the record with the accept');
  // The site engineer signs, so the sign card takes the band's place once the claim is accepted.
  check((await page.getByTestId('claim-6').count()) === 0 && ((await page.getByTestId('decide-sign').count()) === 1 || /can close/.test(await text(page, '[data-testid="gate"]'))), 'accepting clears the claim and the item is ready to sign');
  await page.context().close();

  // Proof that's hard to fake: no capture time is refused; an over-allowance crew claim waits for a headcount on site.
  page = await open('?mock&reset&view=panel&issue=HL-3&role=contractor', { w: 760, h: 1000, wait: 2500 });
  const noTime = await page.evaluate(async () => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    const c = document.createElement('canvas');
    c.width = 12;
    c.height = 12;
    c.getContext('2d').fillRect(0, 0, 6, 6);
    const up = await call('uploadPhoto', { issueKey: 'HL-3', dataUrl: c.toDataURL('image/png') });
    if (!up.ok) return up.error.message;
    const r = await call('recordStage', { issueKey: 'HL-3', seq: 3, photoKey: up.data.photoKey });
    return r.ok ? 'saved' : r.error.message;
  });
  check(noTime === 'Take the photo in SmartSnagFix so its time is recorded.', `a step photo without the app's capture time is refused (${noTime})`);
  for (const [seq, fill] of [[3, {}], [4, {}], [5, { '#rd': '0.5' }], [6, { '#crew': '5', '#mat': '1' }]]) {
    await page.getByTestId('record-form').waitFor();
    // Step 6 opens once the 15 min pressure test of step 5 has run.
    if (seq === 6) await previewWait(page, 16 * 60_000);
    if (await page.getByTestId('door-code').count()) await page.getByTestId('door-demo-use').click();
    await page.locator('#sp').setInputFiles(await photo(page, WET_AREA_STEP_KIND[seq]));
    await page.waitForTimeout(500);
    for (const [sel, v] of Object.entries(fill)) await page.fill(sel, v);
    await page.getByTestId('record-form').getByRole('button', { name: 'Record step' }).click();
    await page.waitForTimeout(700);
    if (seq === 6) check(/Someone on site confirms the crew next/.test(await text(page, '.hl-msg')), 'an over-allowance crew claim waits for someone on site to confirm the crew');
    // Step 5 is critical: its video, then a site engineer approves it, so step 6 opens.
    if (seq === 5) {
      check(await passVideo(page, 'HL-3', 5), 'the site engineer approves step 5 after its video');
      await page.goto(`${BASE}?mock&view=panel&issue=HL-3&role=contractor`, { waitUntil: 'load' });
      await page.waitForTimeout(1500);
    }
  }
  await demoRole(page, 'qa');
  check(/(Confirm|Count) the crew on step 6/.test(`${await text(page, '[data-testid="gate"]')} ${await text(page, '[data-testid="decide"]')}`) && (await page.getByTestId('crew-6').isVisible()), 'QA: the decision card says "Count the crew on step 6" and the step opens the count inline');
  await page.getByTestId('crew-6').scrollIntoViewIfNeeded();
  await shot(page, '43-crew-confirm');
  await page.fill('#crew-seen-6', '5');
  await page.getByTestId('crew-6').getByRole('button', { name: 'Confirm crew' }).click();
  await page.waitForTimeout(700);
  await override(page);
  const crewHl3 = (await page.locator('[data-testid="step-detail"] [data-testid="crew-line-6"]').textContent()) ?? '';
  check((await page.getByTestId('claim-6').isVisible()) && /^claimed 5, (no headcount|headcount \d+), confirmed by QA 5$/.test(crewHl3), `after the headcount the claim goes to the engineer; the step reads claimed and confirmed apart (${crewHl3})`);
  await page.context().close();

  page = await open('?mock&reset&grid', { wait: 2500 });
  check(await page.getByTestId('flat-grid').isVisible(), 'flat grid fallback renders');
  await shot(page, '08-grid-fallback');
  // The unit by keyboard: Enter on a unit opens it in 3D, Escape closes it back to the unit. Then Flat plan: its
  // raise button opens the raise card, Escape closes the card first and then the plan, focus back each time.
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
  await page.getByTestId('cell-A-12-1204').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="unit-view"] [data-testid="replay"]').waitFor();
  await page.waitForFunction(() => !!document.activeElement?.closest('[data-testid="unit-view"]'), null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="unit-view"]')), 'unit: Enter on a unit opens it in 3D and focus moves into it');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await page.getByTestId('unit-view').count()) === 0 && (await focused()) === 'cell-A-12-1204', 'unit: Escape closes it and focus returns to the unit');
  await page.keyboard.press('Enter');
  await page.getByTestId('unit-flat-plan').waitFor();
  await page.getByTestId('unit-flat-plan').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('flat-plan').waitFor();
  check((await focused()) === 'flat-plan' && (await page.getByTestId('plan-raise').isVisible()), 'plan: Flat plan moves focus into the plan, which has a Raise a punch item button');
  await page.getByTestId('plan-raise').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('new-snag').waitFor();
  check((await focused()) === 'new-snag' && (await page.getByTestId('plan-rooms').isVisible()), 'plan: the raise button opens the raise card by keyboard (no tap on the drawing needed) and focus moves into it');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await page.getByTestId('new-snag').count()) === 0 && (await page.getByTestId('flat-plan').isVisible()) && (await focused()) === 'plan-raise', 'plan: Escape closes the raise card first, the plan stays, focus returns to the raise button');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await page.getByTestId('flat-plan').count()) === 0 && (await focused()) === 'cell-A-12-1204', 'plan: a second Escape closes the plan and focus returns to the unit it was opened from');
  await page.context().close();
  page = await open('?mock&reset&view=panel&issue=HL-3', { w: 760, h: 900, wait: 2500 });
  check(await page.getByTestId('gate').isVisible(), 'issue panel shows the chain');
  check((await sawLoading(page, 'chain-loading')) && (await page.getByTestId('chain-loading').count()) === 0, 'the panel shows its skeleton while it loads, then the chain');
  // The stage opens on the next step to record: an empty frame that says what it needs and who records it.
  const stageEmpty = await text(page, '.hl-stage-empty');
  const stageBox = await page.locator('.hl-stage-empty').boundingBox();
  check(stageEmpty.trim() === 'Needs a photo.' && !!stageBox && stageBox.height <= 56 && (await page.locator('.hl-who-row').count()) === 0 && /^AquaSeal Contractors owes the next step: record step 3\.$/.test(await text(page, '[data-testid="next-step"]')) && (await page.locator('.hl-gate-next').count()) === 0, `a step with no photo yet is one line, "Needs a photo."; the first line names who records it, once (${stageEmpty.replace(/\s+/g, ' ')})`);
  check((await page.locator('[data-testid="step-detail"] .hl-cite-tag').count()) === 0 && (await page.locator('[data-testid="step-detail"] .hl-loz').count()) === 0 && (await page.locator('[data-testid="details"] [data-testid="lane"]').count()) === 1 && !/AquaSeal/.test(await text(page, '[data-testid="meta"]')), 'the stage repeats no citation or status; the lane sits in Details and the meta line says only where');
  const heldRatios = await bandContrast(page);
  check(readable(heldRatios), `held band: every line is readable, 4.5 to 1 or better (${JSON.stringify(heldRatios)})`);
  await shot(page, '09-issue-panel');
  check(/photo in app, [\s\S]*door checked/.test(await page.getByTestId('proof-1').first().textContent()), 'a recorded step shows when its photo was taken in the app, and the door check');
  check((await page.locator('[role="tab"]').count()) === 0 && (await page.getByTestId('steps').isVisible()) && (await page.getByTestId('more').getAttribute('open')) === null, 'one view: gate box, the steps list, cause, plan and history under More (no tabs)');
  const strip = page.getByTestId('steps');
  const tiles = await strip.locator('.hl-tile').evaluateAll((ts) => ts.map((t) => [t.className.split(' ').find((c) => ['done', 'wait', 'rejected', 'next', 'locked'].includes(c)), !!t.querySelector('.hl-tile-pic img')]));
  check(tiles.length === 8 && tiles.filter(([k, img]) => k === 'done' && img).length >= 2 && tiles.filter(([k]) => k === 'next').length === 1 && tiles.filter(([k, img]) => k === 'locked' && !img).length >= 1, `the steps are a strip of photo tiles: recorded steps show their picture, the next a camera, later ones a lock (${tiles.map(([k, i]) => `${k}${i ? '+photo' : ''}`).join(',')})`);
  await strip.locator('.hl-tile').first().locator('button').click();
  await page.getByTestId('step-detail').locator('details.hl-proof-more > summary').click();
  const det = await text(page, '[data-testid="step-detail"]');
  check(/^Step 1: Photograph stain/.test(det) && (await page.getByTestId('step-detail').locator('[data-testid="illustration"]').count()) === 1 && /How this photo is proven/.test(det) && /photo in app/.test(det), 'tapping a tile opens its detail: the step, its picture (labelled illustration) and, one tap on, the proof line');
  const stamp1 = (await text(page, '[data-testid="step-detail"] [data-testid="photo-stamp"]')).replace(/\s+/g, ' ');
  check(/Ray Kim \(contractor\)/.test(stamp1) && !/Recorded by/.test(det) && (await page.locator('.hl-stage-empty').count()) === 0, `a recorded step names who recorded it once, on the photo stamp (${stamp1})`);
  await more(page);
  check((await page.getByTestId('more-cause').isVisible()) && (await page.getByTestId('more-plan').isVisible()) && (await page.getByTestId('more-history').isVisible()) && (await page.getByTestId('more-room3d').isVisible()) && (await page.locator('[data-testid="more"] [data-testid="materials"]').isVisible()), 'More holds the cause, the plan, the history, the materials and the room in 3D');
  await page.context().close();
  // An issue made straight in Jira (no chain): the panel offers to bring it in, and the close gate refuses it meanwhile.
  page = await open('?mock&reset&view=panel&issue=HL-999', { w: 760, h: 900, wait: 2500 });
  check(/not in SmartSnagFix yet/.test(await text(page, '[data-testid="bring-in"]')) && (await page.getByTestId('bring-in-go').isVisible()), 'issue panel offers Bring into SmartSnagFix for an issue with no chain');
  await page.context().close();
  page = await open('?mock&reset&view=admin', { wait: 2500 });
  check(await page.getByTestId('admin').isVisible() && (await page.getByTestId('video-story').count()) === 0, 'admin page renders, with no demo tools unless the site turns them on');
  await shot(page, '10-admin');
  // Reset the demo asks first, in place, and says what will be removed.
  await page.getByTestId('reset-btn').click();
  const ask = await text(page, '[data-testid="reset-confirm"]');
  check(/Reset the demo\? The \d+ demo punch items go back to their starting state\./.test(ask) && (await page.getByTestId('reset-yes').evaluate((b) => b === document.activeElement)) && (await page.getByTestId('reset-btn').getAttribute('aria-expanded')) === 'true', `admin: Reset the demo asks first and focus lands on the confirm button (${ask.replace(/\s+/g, ' ').slice(0, 90)})`);
  await page.getByTestId('reset-confirm').getByRole('button', { name: 'Keep it as it is' }).click();
  check((await page.getByTestId('reset-confirm').count()) === 0 && (await page.getByTestId('reset-btn').isVisible()), 'admin: "Keep it as it is" closes the question and nothing is reset');
  // Video story (demo mode, HL_DEMO_TOOLS on; ?demotools in the mock): 1. Just raised, then 2. Plan approved, 2 steps in; HL-10's Done is then refused 6 of 8.
  await page.goto(BASE + '?mock&view=admin&demotools');
  await page.getByTestId('video-story').waitFor();
  const storyText = await text(page, '[data-testid="video-story"]');
  check(/For recording the demo video/.test(storyText) && !/stage|snag|[\u2013\u2014]/i.test(storyText), 'admin: the video story is labelled for recording, in plain words');
  for (const [id, said] of [['raised', 'HL-10 is raised and sent to AquaSeal WO-113. Film next'], ['two_steps', 'HL-10 has an approved plan and 2 of 8 steps in. Film next']]) {
    await page.getByTestId(`video-story-${id}`).click();
    check(await page.getByTestId('video-story-msg').filter({ hasText: said }).waitFor().then(() => true, () => false), `admin: video story ${id} says what to film next`);
  }
  await page.goto(BASE + '?mock&view=panel&issue=HL-10');
  await page.getByTestId('gate').waitFor();
  check(/Can't close HL-10: 6 of 8 steps left/.test(await text(page, '[data-testid="gate"]')), "video story: Just raised then Plan approved, 2 steps in gives \"Can't close HL-10: 6 of 8 steps left\"");
  await page.context().close();

  // The muster on a phone: Site opens on what waits on the team; the headcount rows below have big minus and plus, a crew photo, one Save.
  page = await open('?mock&reset', { w: 390, h: 844, wait: 2500, list: true });
  // Raise sits on top (one button, the calm pass G8); the first card under it is what waits on the team.
  const firstCard = await page.locator('#dash-panel > [data-testid]').first().getAttribute('data-testid');
  const raiseFirst = await page.evaluate(() => document.querySelector('#dash-panel > *')?.querySelector('[data-testid="raise-tower"]') !== null);
  check(firstCard === 'approvals' && raiseFirst && (await page.getByTestId('crew-today').count()) === 1, `phone: the Site tab opens on Raise, then Waiting on your team (first card: ${firstCard})`);
  await page.getByTestId('crew-today').scrollIntoViewIfNeeded();
  await page.getByTestId('crew-today-open').click();
  const mcard = page.getByTestId('muster-WO-113');
  const sizes = await page.locator('[data-testid="muster-WO-113"] .hl-stepper .hl-btn, [data-testid="muster-save"]').evaluateAll((bs) => bs.map((b) => [Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]));
  check(sizes.length === 3 && sizes.every(([w, h]) => w >= 56 && h >= 56), `phone: minus, plus and Save are at least 56 px (${JSON.stringify(sizes)})`);
  const prefill = await page.getByTestId('muster-WO-113-count').inputValue();
  check(/^\d+$/.test(prefill), `phone: the count is pre-filled (${prefill})`);
  await mcard.getByRole('button', { name: /^More: crew/ }).click();
  await page.getByTestId('muster-WO-113-file').setInputFiles(await photo(page, 'muster'));
  await page.getByTestId('muster-WO-113-shot').waitFor();
  // The one Save turns live when a row changes: let its color settle before the shot.
  await page.waitForFunction(() => document.querySelector('[data-testid="muster-save"]')?.disabled === false);
  await page.waitForTimeout(400);
  await shot(page, '48-mobile-muster');
  await page.getByTestId('muster-save').click();
  check(await waitFor(page, '[data-testid="muster-WO-113-saved"]') && /^Saved \d{1,2}:\d{2} [AP]M by Paula Nash, photo$/.test(await text(page, '[data-testid="muster-WO-113-saved"]')) && (await page.getByTestId('muster-WO-113-count').inputValue()) === String(Number(prefill) + 1), `phone: one tap and Save; "${await text(page, '[data-testid="muster-WO-113-saved"]')}"`);
  check((await page.locator('#dash-panel').innerText()).split(/\s+/).filter(Boolean).length < 400 && !/[\u2013\u2014]/.test(await page.locator('#dash-panel').innerText()), 'phone: the Site tab stays short, with no long dashes');
  await shot(page, '49-mobile-muster-saved');
  // Named roster: names typed once become the roster; the next save is one tap per name and the count follows.
  await page.getByTestId('muster-WO-113-more').click();
  for (const name of ['Sam', 'Lee', 'Ana']) {
    await page.getByTestId('muster-WO-113-new-name').fill(name);
    if (name === 'Sam') await page.getByTestId('muster-WO-113-new-phone').fill('+1 555 0100');
    await page.getByTestId('muster-WO-113-add-name').click();
  }
  await page.getByTestId('muster-save').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="muster-WO-113-name-Sam"]')?.getAttribute('aria-pressed') === 'true');
  await page.getByTestId('muster-WO-113-name-Ana').click();
  const named = await text(page, '[data-testid="muster-WO-113-roster"]');
  const tap = await page.getByTestId('muster-WO-113-name-Lee').boundingBox();
  check((await page.getByTestId('muster-WO-113-count').inputValue()) === '2' && /2 named/.test(named) && tap && tap.height >= 44 && !/555/.test(await page.locator('#dash-panel').innerText()), `phone: the roster ticks one name per tap, the count follows (2), no phone shown (${named.replace(/\s+/g, ' ')})`);
  await page.getByTestId('muster-save').click();
  // Wait for the save itself (the roster reloads from the server with Ana unticked), not a fixed time.
  await page.waitForFunction(() => document.querySelector('[data-testid="muster-WO-113-name-Ana"]')?.getAttribute('aria-pressed') === 'false', null, { timeout: 8000 }).catch(() => {});
  const savedCount = await page.getByTestId('muster-WO-113-count').inputValue();
  const anaOn = await page.getByTestId('muster-WO-113-name-Ana').getAttribute('aria-pressed');
  check(savedCount === '2' && anaOn === 'false', `phone: the ticked roster saves as the count (count ${savedCount}, Ana ${anaOn})`);
  // The card re-renders after the save: wait for it to settle before scrolling.
  await page.getByTestId('muster-WO-113').scrollIntoViewIfNeeded().catch(async () => {
    await page.waitForTimeout(800);
    await page.getByTestId('muster-WO-113').scrollIntoViewIfNeeded();
  });
  await shot(page, '49b-mobile-muster-roster');
  await page.context().close();

  // Persona views: desktop and phone
  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors', { wait: 2500 });
  await shot(page, '31-contractor-queue-desktop');
  await page.context().close();
  page = await open('?mock&reset&persona=tenant&unit=A-12-1204', { wait: 2500 });
  const coverLine = (await text(page, '[data-testid="tenant-cover"] summary')).replace(/\s+/g, ' ');
  const home = await page.getByTestId('tenant-home').innerText();
  check(/^Warranty: systems covered to [A-Z][a-z]{2} \d{1,2}, \d{4} ?All dates$/.test(coverLine) && !(await page.getByTestId('tenant-warranty').isVisible()) && !/Your home|\b1 open\b/.test(home) && /\b2 of 8 steps done\b/.test(home) && !/You reported this/.test(home), `owner: warranty is one line naming the open problem's cover; no "Your home", no "1 open"; "2 of 8 steps done" by the rail; report date behind What happened (${coverLine})`);
  await page.getByTestId('tenant-cover').locator('summary').click();
  const cover = (await text(page, '[data-testid="tenant-cover"]')).replace(/\s+/g, ' ');
  check(/^Warranty/.test(cover) && /Systems Plumbing, Electrical, HVAC 2 years, to [A-Z][a-z]{2} \d{1,2}, \d{4}/.test(cover) && /Counted from closing on [A-Z][a-z]{2} \d{1,2}, \d{4}\. Limit to sue ends [A-Z][a-z]{2} \d{1,2}, \d{4}\./.test(cover) && /From the Texas, USA rules pack, for information only\./.test(cover) && !/six years/i.test(cover), `owner: the warranty by class and the limit to sue come from the rules pack, in its words (${cover.slice(0, 110)})`);
  await shot(page, '32-tenant-desktop');
  await page.context().close();
  for (const [name, q] of [
    ['11-mobile-developer-tower', '?mock&reset&tower'],
    ['33-mobile-developer-overview', '?mock&reset'],
    ['33b-mobile-developer-bills', '?mock&reset&role=approver&tab=bills'],
    ['33c-mobile-developer-overview-tab', '?mock&reset&tab=overview'],
    ['34-mobile-contractor', '?mock&reset&persona=contractor&company=AquaSeal%20Contractors'],
    ['35-mobile-tenant', '?mock&reset&persona=tenant&unit=A-12-1204'],
    ['36-mobile-tenant-report', '?mock&reset&persona=tenant&unit=A-12-1204&report'],
  ]) {
    page = await open(q, { w: 390, h: 844, wait: name.includes('tower') ? 6000 : 2500 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, `${name}: no horizontal overflow on a 390 px phone (${overflow}px)`);
    if (name.startsWith('33')) {
      const extra = await page.evaluate(() => [...document.querySelectorAll('.hl-side-section, .hl-table-wrap, .hl-project')].filter((e) => e.getBoundingClientRect().height > 0).length);
      // The sheet at rest heads with its sentence, a list with its title (slice 1): one of them, never both.
      check(extra === 0 && (await page.locator('.hl-dash-title, [data-testid="sheet-sentence"], [data-testid="money-headline"]').count()) === 1, `${name}: the tab shows only its own content on a phone (no unit list or second header under it)`);
    }
    if (name === '35-mobile-tenant') {
      // The report button sits in a bar fixed to the bottom of the phone screen (so shots here are the viewport, never the full page).
      const btn = await page.getByTestId('tenant-report-open').boundingBox();
      const fixed = await page.getByTestId('tenant-report-open').evaluate((e) => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return true; return false; });
      check(fixed && !!btn && btn.y + btn.height <= 844 && btn.y > 844 - 120 && btn.height >= 44, `${name}: Report a problem sits in a bar fixed to the bottom of the screen (${JSON.stringify(btn)})`);
    }
    await shot(page, name);
    await page.context().close();
  }
  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors&snag=HL-3', { w: 390, h: 844, wait: 2500 });
  check(await page.getByTestId('record-form').isVisible(), 'phone: contractor record form visible');
  const sticky = await page.locator('.hl-savebar').evaluate((e) => ({ position: getComputedStyle(e).position, bottom: Math.round(e.getBoundingClientRect().bottom) }));
  // Slice 2: with no photo yet the pinned bar holds Take photo (no empty camera frame), stuck on the first screen.
  check(sticky.position === 'sticky' && sticky.bottom <= 844 && (await page.locator('.hl-savebar [data-testid="record-photo"]').isVisible()), `phone: the save bar is sticky and on the first screen, holding Take photo (${JSON.stringify(sticky)})`);
  await shot(page, '37-mobile-contractor-record');
  await page.context().close();

  // Contractor portal on a phone (mock deep link links request DCP-1 to HL-19, next step 6 with a crew allowance)
  page = await open('?mock&reset&view=portal&request=DCP-1&snag=HL-19', { w: 390, h: 844, wait: 2500 });
  const take = await page.getByTestId('portal-photo').boundingBox();
  check(!!take && take.height >= 56 && take.y + take.height <= 844 && /Step 6 of 8/.test(await page.getByTestId('portal-progress').textContent()) && (await page.getByTestId('portal-progress').evaluate((e) => e.classList.contains('hl-sr'))), 'portal: "Step 6 of 8" for a screen reader (the rail shows it) and a big Take photo button on the first screen');
  check((await page.getByTestId('portal-crew').inputValue()) === '2' && (await page.getByTestId('portal-save').isDisabled()) && /Take a photo first/.test(await page.getByTestId('portal-step').innerText()), 'portal: crew starts at the allowance; Save says why it is disabled');
  await page.getByRole('button', { name: 'More: crew' }).click();
  check(await page.getByTestId('portal-over').isVisible(), 'portal: over the allowance warns that the engineer will check the step');
  await page.getByRole('button', { name: 'Fewer: crew' }).click();
  // A phone has no hover: move the pointer off the stepper so the shot does not keep minus in its hover grey.
  await page.mouse.move(0, 0);
  await shot(page, '38-mobile-portal-step');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2b. Who can fix this: the ranked list and drawn map in the raise card, and the assign card
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'nearby') {
  // ?scan=plumbing (mock only) stands in for Rovo having read a photo. 600 px is the Jira panel, 390 px a phone.
  for (const [w, name] of [[600, '50-who-can-fix'], [390, '50b-mobile-who-can-fix']]) {
    const page = await open('?mock&reset&scan=plumbing', { w, h: 900, wait: 2500, list: true });
    check(/From your Rovo photo scan:/.test(await text(page, '[data-testid="scan-draft"]')), `${w} px: the raise card shows what Rovo read from the photo`);
    await page.getByTestId('raise-open').click();
    await page.selectOption('#ru', 'A-12-1204');
    const card = page.getByTestId('who-can-fix');
    // Picking the unit asks for the list again (the floor decides whose work order it is): wait for that answer.
    await page.waitForTimeout(400);
    await page.waitForFunction(() => { const c = document.querySelector('[data-testid="who-can-fix"]'); return !!c && !c.getAttribute('aria-busy') && !!c.querySelector('[data-testid^="nearby-row-"]'); });
    const order = (prefix) => card.locator(`[data-testid^="${prefix}"]`).evaluateAll((els, prefix) => els.map((e) => e.getAttribute('data-testid').slice(prefix.length)), prefix);
    const rows = await order('nearby-row-');
    const dots = await order('nearby-dot-');
    const cardText = await card.innerText();
    check(rows.length >= 3 && rows[0] === 'aquaseal-contractors' && dots.join() === rows.join() && (await page.getByTestId('nearby-map').isVisible()) && /Ranked by work proven first time, then distance\./.test(cardText) && /trade named by Rovo/.test(cardText) && !/Rovo draft/.test(cardText), `${w} px: who can fix this is a ranked list with a dot on the distance rings for each row (${rows.join(', ')})`);
    const top = (await page.getByTestId('nearby-row-aquaseal-contractors').innerText()).replace(/\s+/g, ' ');
    check(/^1 AquaSeal Contractors On your work order \d+\.\d mi 20% proven first time/.test(top) && /Distance rings, straight line from the home\./.test(cardText) && /DemoDev contractors are fictional\./.test(cardText), `${w} px: the first row is the floor's own contractor with its record and distance; the rings and the data are labelled (${top})`);
    await page.getByTestId('nearby-row-aquaseal-contractors').click();
    check((await text(page, '[data-testid="nearby-pick"]')) === 'AquaSeal Contractors has the work order for this floor.' && (await page.locator('#pick-why').count()) === 0, `${w} px: picking the floor's contractor needs no reason`);
    // Passing over the floor's contractor, here through its dot on the map, asks why; the raise waits for the reason.
    await page.getByTestId('nearby-dot-bluebonnet-pipeworks').click();
    await page.locator('#pick-why').waitFor();
    const why = await text(page, '[data-testid="nearby-pick"] label');
    if (!(await page.locator('#rr').inputValue())) await page.selectOption('#rr', { index: 1 });
    check(/\bpicked\b/.test(await page.getByTestId('nearby-row-bluebonnet-pipeworks').getAttribute('class')) && (await page.getByTestId('nearby-dot-bluebonnet-pipeworks').getAttribute('aria-pressed')) === 'true' && why === "AquaSeal Contractors has this floor's work order. Why Bluebonnet Pipeworks instead?" && (await page.getByTestId('raise-submit').isDisabled()), `${w} px: a pick on the map marks its row; passing over the floor's contractor asks why and holds the raise (${why})`);
    await page.fill('#pick-why', 'Closer, and free this week');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(!(await page.getByTestId('raise-submit').isDisabled()) && overflow <= 1, `${w} px: with a reason the raise opens; nothing spills sideways (${overflow}px)`);
    await card.scrollIntoViewIfNeeded();
    await shot(page, name);
    if (w === 600) {
      await page.getByTestId('raise-submit').click();
      const said = await waitFor(page, '.hl-msg.success');
      check(said && /Raised HL-\d+\. It waits for a work order with Bluebonnet Pipeworks, as you picked\./.test(await page.innerText('body')), 'the pick drives the assignment: the item waits for a work order with the picked contractor');
    }
    await page.context().close();
  }
  // The assign card: the floor's contractor says "Not our work" on HL-3, and QA picks who gets it from the same list.
  const page = await open('?mock&reset&view=panel&issue=HL-3&role=contractor', { w: 600, h: 900, wait: 2500 });
  check((await page.getByTestId('not-ours').count()) === 0, 'the two rare actions sit behind one "Problem with this item?" link');
  await page.getByTestId('item-problem').click();
  await page.getByTestId('not-ours').click();
  await page.locator('input[placeholder^="Whose work"]').fill('The window installer left this, not plumbing');
  await page.getByTestId('caction-send').click();
  await waitFor(page, '.hl-msg.success');
  await page.goto(BASE + '?mock&view=panel&issue=HL-3&role=qa');
  const assign = page.getByTestId('assign');
  await assign.waitFor();
  await page.getByTestId('nearby-row-aquaseal-contractors').waitFor();
  check((await assign.getByTestId('who-can-fix').isVisible()) && (await page.getByTestId('nearby-assign').isDisabled()) && /Pick a contractor\./.test(await assign.innerText()), 'assign card: who can fix this is the control; Assign waits for a pick and says so');
  // The contractor who handed it back is not ranked: it sits last, under its own "Handed back" label, with no number.
  const backRows = await assign.locator('[data-testid="nearby-handed-back"] ~ [data-testid^="nearby-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  check(backRows.join() === 'nearby-row-aquaseal-contractors' && (await assign.locator('[data-testid="nearby-row-aquaseal-contractors"] .rank').innerText()).trim() === '' && (await assign.locator('button', { hasText: /^Assign/ }).count()) === 1, `assign card: AquaSeal sits under "Handed back", unranked, and there is one Assign button (${backRows.join()})`);
  await page.getByTestId('nearby-row-bluebonnet-pipeworks').click();
  check((await text(page, '[data-testid="nearby-no-wo"]')) === 'No work order with them yet. Bluebonnet Pipeworks cannot be assigned from here.' && (await page.getByTestId('nearby-assign').isDisabled()), 'assign card: a contractor with no work order cannot be assigned, and the card says why');
  await page.getByTestId('nearby-row-aquaseal-contractors').click();
  // The floor's contractor handed the item back, so this pick needs no second reason.
  check((await page.getByTestId('nearby-reason').count()) === 0 && (await page.getByTestId('nearby-assign').innerText()).trim() === 'Assign AquaSeal Contractors' && !(await page.getByTestId('nearby-assign').isDisabled()), 'assign card: a contractor with a work order can be assigned by name (no reason asked after a hand-back)');
  await assign.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, '51-assign-who-can-fix');
  await page.getByTestId('nearby-assign').click();
  const assigned = await page.getByTestId('assign').waitFor({ state: 'detached' }).then(() => true, () => false);
  const assignedMsg = (await page.locator('.hl-msg').allInnerTexts()).join(' | ');
  check(assigned && /contractor is assigned\./.test(assignedMsg), `assign card: Assign sends the item to the picked contractor and the card goes away (${assignedMsg})`);
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2c. Materials: a receipt in the crew portal, and materials to recover on the bill check
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'materials') {
  const MEMBRANE = { name: 'Membrane', unit: 'gal' };
  // The store issues membrane for HL-19: QA sends the request, the approver approves it, QA records the issue.
  let page = await open('?mock&reset&view=panel&issue=HL-19&role=qa', { w: 390, h: 844, wait: 2500 });
  const sent = await asRole(page, 'HL-19', 'qa', 'sendMaterialRequest');
  const approved = await asRole(page, 'HL-19', 'approver', 'reviewMaterialRequest', { decision: 'approve' });
  const issued = await asRole(page, 'HL-19', 'qa', 'issueMaterials', { ...MEMBRANE, qty: 1 });
  const slipId = issued.ok ? issued.data.slip.id : '';
  check(sent.ok && approved.ok && !!slipId, `materials: request sent, approved and 1 gal issued (${[sent, approved, issued].map((r) => (r.ok ? 'ok' : r.error.message)).join(', ')})`);
  // The crew's phone (no ?reset: the slip must still be there).
  await page.goto(BASE + '?mock&view=portal&request=DCP-1&snag=HL-19');
  const receipt = page.getByTestId(`portal-receipt-${slipId}`);
  await receipt.waitFor();
  const rbox = await receipt.boundingBox();
  const receipts = (await text(page, '[data-testid="portal-receipts"]')).replace(/\s+/g, ' ');
  check(/^Materials from the store Tap each one once it is in your hands\. Received 1 gal Membrane Issued /.test(receipts) && !!rbox && rbox.height >= 56 && (await page.getByTestId('portal-photo').count()) === 1, `portal: an issued material shows as one large Received button above the step (${receipts.slice(0, 100)}; ${Math.round(rbox?.height ?? 0)} px tall)`);
  await page.getByTestId('portal-receipts').scrollIntoViewIfNeeded();
  await shot(page, '38b-mobile-portal-receipts');
  // In the demo one person plays the store and the crew: the real refusal first, then the labelled demo-only path.
  await receipt.click();
  const demoBtn = page.getByTestId(`portal-receipt-demo-${slipId}`);
  check((await demoBtn.waitFor().then(() => true, () => false)) && (await demoBtn.innerText()) === 'Demo only: continue as the crew' && /different person/i.test(await text(page, '[data-testid="portal-receipts"]')), 'portal: the person who issued the material cannot confirm it; the demo offers a labelled demo-only path');
  await demoBtn.click();
  await page.getByTestId('portal-receipts').waitFor({ state: 'detached' }).catch(() => {});
  check((await page.getByTestId('portal-receipts').count()) === 0 && /Receipt confirmed: 1 gal Membrane\./.test(await page.getByTestId('portal-step').innerText()), 'portal: once confirmed the receipt is gone and the page says so');
  await page.context().close();

  // Materials to recover: 3 gal of membrane go out on HL-10 against 1.65 allowed, the item is signed off, and the
  // excess shows on the bill check in a block of its own, never inside claimed, certified or withheld.
  page = await open('?mock&reset&view=panel&issue=HL-10&role=qa', { w: 1440, h: 900, wait: 2500 });
  const steps = [];
  const go = async (role, name, payload) => { const r = await asRole(page, 'HL-10', role, name, payload); steps.push(`${name} ${r.ok ? 'ok' : r.error.message}`); return r; };
  await go('qa', 'sendMaterialRequest');
  await go('approver', 'reviewMaterialRequest', { decision: 'approve' });
  const first = await go('qa', 'issueMaterials', { ...MEMBRANE, qty: 1.5 });
  await go('contractor', 'confirmMaterialReceipt', { slipId: first.ok ? first.data.slip.id : '' });
  const extra = await go('qa', 'requestExtraMaterials', { items: [{ ...MEMBRANE, qty: 1.5 }], reason: 'damage_by_trade' });
  await go('approver', 'reviewMaterialRequest', { decision: 'approve', extraId: extra.ok ? extra.data.extra.id : '' });
  const second = await go('qa', 'issueMaterials', { ...MEMBRANE, qty: 1.5 });
  await go('contractor', 'confirmMaterialReceipt', { slipId: second.ok ? second.data.slip.id : '' });
  await go('qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Counted on site' });
  await go('qa', 'signAndClose');
  check(steps.every((x) => / ok$/.test(x)), `materials: two issues received and HL-10 signed off (${steps.filter((x) => !/ ok$/.test(x)).join('; ') || 'all ok'})`);
  const openBill = async () => {
    // Money is a lens beside List since wave 2B: its link (?tab=bills) opens it.
    await page.goto(BASE + '?mock&role=approver&tab=bills&lines');
    await page.getByTestId('bill-check').waitFor();
    if ((await page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await page.getByTestId('bill-WO-113').click();
    await page.getByTestId('bill-recovery-WO-113').waitFor();
    return { all: await text(page, '[data-testid="ra-totals"]'), wo: await text(page, '[data-testid="bill-wo-totals"]') };
  };
  const before = await openBill();
  const line = (await text(page, '[data-testid="recovery-HL-10-Membrane"]')).replace(/\s+/g, ' ');
  check((await text(page, '[data-testid="bill-recovery-count-WO-113"]')) === '1 to decide, 0 to recover' && (await text(page, '[data-testid="bill-recovery-total-WO-113"]')).trim() === 'Not part of claimed, certifiable or withheld.' && (await text(page, '[data-testid="recovery-status-HL-10-Membrane"]')).trim() === 'To decide', 'bill check: materials to recover is a block of its own, 1 to decide, with no money counted until someone decides');
  check(/^Membrane 1\.35 gal over the allowance HL-10 /.test(line) && /3 of 1\.65 gal allowed/.test(line) && /issued 3 gal, allowed 1\.65 \(1\.5 \+ 10% wastage\), used 1\.2, none returned: 1\.35 gal over the allowance/.test(line) && /Recover from pay application, 7 days notice/.test(line), `bill check: the line says what went out, what was allowed and what never came back (${line.slice(0, 150)})`);
  const foldLine = await page.locator('.hl-bill-folded').first().evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), border: getComputedStyle(e).borderTopWidth, bg: getComputedStyle(e).backgroundColor }));
  check(foldLine.h <= 40 && foldLine.border === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(foldLine.bg), `bill check: a folded line stays a line of text, not a card (${JSON.stringify(foldLine)})`);
  await page.getByTestId('bill-recovery-WO-113').scrollIntoViewIfNeeded();
  await shot(page, '35b-bill-recovery');
  // The approving engineer decides to recover it (on the punch item's Materials card; here through the same call).
  const decided = await asRole(page, 'HL-10', 'approver', 'decideRecovery', { ...MEMBRANE, action: 'recover', reason: 'damage_by_trade' });
  const after = await openBill();
  const total = (await text(page, '[data-testid="bill-recovery-total-WO-113"]')).trim();
  check(decided.ok && (await text(page, '[data-testid="bill-recovery-count-WO-113"]')) === '0 to decide, 1 to recover' && (await text(page, '[data-testid="recovery-status-HL-10-Membrane"]')).trim() === 'Recover' && /^\$[\d,.]+ to recover at your rates\. Not part of claimed, certifiable or withheld\.$/.test(total), `bill check: once decided the line reads Recover and the block totals it (${total})`);
  check(after.all === before.all && after.wo === before.wo && /^Step claims: /.test(after.wo), `bill check: the money to recover is never added into claimed, certified or withheld (${after.wo.split('\n')[0]})`);
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2d. Dark mode (?theme=dark in mock mode): the panel, the global page, the plan and the phone step
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'dark') {
  // The panel: held, then refused. Every line of the band must stay readable on its dark tint.
  let page = await open('?mock&reset&view=panel&issue=HL-3&role=qa&theme=dark', { w: 760, h: 900, wait: 2500 });
  await page.getByTestId('gate').waitFor();
  const held = await bandContrast(page);
  check((await isDark(page)) && /\bheld\b/.test(await page.getByTestId('gate').getAttribute('class')) && readable(held), `dark: the held band is readable, 4.5 to 1 or better (${JSON.stringify(held)})`);
  await shot(page, 'd09-issue-panel-dark');
  await page.getByTestId('close-snag').click({ force: true });
  await page.getByTestId('gate-rules').waitFor();
  await page.waitForTimeout(1500);
  const refused = await bandContrast(page);
  check(/\brefused\b/.test(await page.getByTestId('gate').getAttribute('class')) && 'rule' in refused && 'who' in refused && readable(refused), `dark: the refused band and its rule list are readable, 4.5 to 1 or better (${JSON.stringify(refused)})`);
  await shot(page, 'd06b-gate-refused-dark');
  await page.context().close();
  // A proven item that never came back (HL-14 came back as HL-19: its closed card takes the comeback colour).
  page = await open('?mock&reset&view=panel&issue=HL-18&role=qa&theme=dark', { w: 760, h: 900, wait: 2500 });
  await page.getByTestId('gate').waitFor();
  const proven = await bandContrast(page);
  check((await isDark(page)) && /\bok\b/.test(await page.getByTestId('gate').getAttribute('class')) && readable(proven), `dark: the proven band is readable, 4.5 to 1 or better (${JSON.stringify(proven)})`);
  await shot(page, 'd28-proven-dark');
  await page.context().close();
  // The global page: tower, sidebar and unit table.
  page = await open('?mock&reset&tower&theme=dark', { wait: 6000 });
  // The unit finder lists on demand (wave 2B): floor 12 by its first digits.
  await page.getByTestId('find-unit').fill('12');
  await page.waitForTimeout(300);
  // The finder's matches are a list of units with their state word (slice 1); the sentence heads the title block.
  const side = { unit: await contrast(page, '[data-testid="unit-results"] .hl-unit'), head: await contrast(page, '[data-testid="sheet-sentence"]'), status: await contrast(page, '[data-testid="unit-results"] .hl-unit-tone') };
  check((await isDark(page)) && (await page.getByTestId('tower-canvas').isVisible()) && readable(side), `dark: the tower renders and the unit finder is readable (${JSON.stringify(side)})`);
  await shot(page, 'd01-tower-dark');
  await page.context().close();
  // The unit plan with a punch item open beside it.
  // ?flat= lands on the unit stage (slice 1).
  page = await open('?mock&reset&floor=12&flat=A-12-1204&theme=dark', { wait: 6000 });
  // Software WebGL compiles the unit model on the first frame: wait for it to settle before the next tap.
  await page.waitForFunction(() => document.querySelector('[data-testid="replay-room"]')?.dataset.view === 'unit', null, { timeout: 20000 }).catch(() => {});
  await page.getByTestId('unit-flat-plan').click();
  await page.getByTestId('flat-plan').waitFor();
  await page.waitForTimeout(600);
  // Unit 1204 is Type B, which has its own drawing: the room names are drawn on it, so the text checked is the title
  // and the punch item list beside it.
  const plan = { title: await contrast(page, '[data-testid="flat-plan"] h1'), item: await contrast(page, '.hl-plan-snag .words') };
  check((await isDark(page)) && (await page.getByTestId('plan-image').isVisible()) && (await page.getByTestId('pin-HL-3').isVisible()) && readable(plan), `dark: the unit plan (its Type B drawing) and its punch item list are readable (${JSON.stringify(plan)})`);
  await shot(page, 'd04-flat-plan-dark');
  await page.getByTestId('pin-HL-3').click();
  await page.getByTestId('gate').waitFor();
  await page.waitForTimeout(1200);
  await shot(page, 'd05-fix-chain-dark');
  await page.context().close();
  // The contractor's step on a phone.
  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors&snag=HL-3&theme=dark', { w: 390, h: 844, wait: 2500 });
  await page.getByTestId('record-form').waitFor();
  // Slice 2: Take photo sits in the pinned bar; the reason Record waits on shows there once the photo is in.
  const camera = await contrast(page, '.hl-savebar .hl-camera-btn');
  await page.locator('#sp').setInputFiles(await photo(page, WET_AREA_STEP_KIND[3]));
  await page.locator('.hl-camframe.has img').waitFor();
  const phone = { step: await contrast(page, '.hl-step-row.current'), camera, why: await contrast(page, '.hl-savebar #record-why') };
  const phoneOver = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check((await isDark(page)) && readable(phone) && phoneOver <= 1, `dark: the phone step, its camera button and the save bar are readable, with no overflow (${JSON.stringify(phone)}, ${phoneOver}px over)`);
  await shot(page, 'd37-mobile-contractor-record-dark');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 3. Negative paths at the UI boundary
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'negative') {
  let page = await open('?mock&reset&persona=tenant&unit=A-12-1204&view=panel&issue=HL-3', { wait: 2500 });
  check(/owner view/i.test(await page.innerText('body')) && !(await page.getByTestId('gate').count()), 'tenant cannot open an internal fix chain (panel refused)');
  await page.context().close();
  page = await open('?mock&reset&persona=contractor&company=VoltLine%20Electric&view=panel&issue=HL-3', { wait: 2500 });
  check(/not in your queue/.test(await page.innerText('body')), "contractor can't open another company's snag");
  const errCard = page.getByTestId('chain-error');
  check((await errCard.isVisible()) && /HL-3 is not in your queue\./.test(await errCard.innerText()) && (await errCard.getByRole('button', { name: 'Try again' }).isVisible()) && (await page.getByTestId('gate').count()) === 0, 'a refused panel is an error card with the reason and Try again, and no chain');
  await page.context().close();
  page = await open('?mock&reset&persona=tenant&unit=A-03-0302', { wait: 2500 });
  const refs = await page.locator('[data-testid^="tsnag-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  check(refs.length === 1 && refs[0] === 'tsnag-HL-1', `tenant of A-03-0302 sees only that flat's snag (${refs.join(',')})`);
  await page.getByTestId('tsnag-HL-1').getByRole('button', { name: 'What happened' }).click();
  // The plan leads the home now, with the item's pin on it (the small plan in the history is gone).
  await page.getByTestId('tpin-HL-1').waitFor();
  check(!/AquaSeal|claim|crew|allowance/i.test(await page.getByTestId('tsnag-HL-1').innerText()), 'the owner sees where the item is on their own unit\'s plan, and no claims');
  await shot(page, '42-owner-plan-pin');
  await page.getByTestId('tenant-report-open').click();
  check(await page.getByTestId('tenant-report-submit').isDisabled(), 'tenant report needs a room and a description');
  await page.context().close();
  page = await open('?mock&reset&floor=12&flat=A-12-1204&snag=HL-3&role=qa', { wait: 3500 });
  await page.getByTestId('gate').waitFor({ timeout: 20000 }).catch(() => {});
  check(/Can't close HL-3/.test(await page.getByTestId('gate').innerText()) && (await page.getByTestId('close-snag').isDisabled()), 'the site engineer cannot close while steps are missing');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2c. Procedure change from comebacks: Rovo's draft, a second person approves, the next item gets the step
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'procedure') {
  let page = await open('?mock&reset&role=qa', { wait: 3000 });
  // What Rovo sends after comeback-patterns (the fictional shower wall joint group): its words, the group's keys.
  const words = { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19,HL-23,HL-24', reading: 'All three came back where the tile meets the tub or shower: the grout at that joint cracked.' };
  const decoy = await asRole(page, undefined, 'qa', 'proposeProcedureChange', { ...words, comebackKeys: 'HL-19,HL-23,HL-24,HL-25' });
  check(!decoy.ok && /HL-25/.test(decoy.error.message), 'a procedure change citing the decoy comeback is refused');
  const none = await asRole(page, undefined, 'qa', 'proposeProcedureChange', { ...words, procedureId: 'MS-EL-02', comebackKeys: 'HL-26' });
  check(!none.ok && /No common cause found/.test(none.error.message), 'MS-EL-02: "No common cause found", nothing saved');
  const draft = await asRole(page, undefined, 'qa', 'proposeProcedureChange', words);
  check(draft.ok && draft.data.status === 'draft' && draft.data.stepNo === 9, 'Rovo saves the new step as a draft only');
  await page.goto(BASE + '?mock&role=approver&tab=site');
  const card = page.getByTestId('procedure-change-MS-WP-03');
  check(await waitFor(page, '[data-testid="procedure-change-MS-WP-03"]'), 'the approver sees the Procedure changes card on the Site tab');
  const shots = await card.locator('.hl-pc-shot').count();
  const out = await card.locator('.hl-pc-shot.out').count();
  check(shots === 4 && out === 1, `3 comebacks in the pattern with photos, the decoy greyed (${shots} shown, ${out} left out)`);
  check(/Seal the shower wall joint/.test(await card.getByTestId('proposed-step').innerText()) && /HL-19[\s\S]*HL-23[\s\S]*HL-24/.test(await card.locator('.hl-pc-cites').innerText()), 'the proposed step shows with the comebacks it cites');
  await shot(page, '60-procedure-change', { el: page.getByTestId('procedure-changes') });
  await card.getByTestId('approve-procedure-change').click();
  await page.waitForTimeout(800);
  // Mock mode is one person: Rovo's draft was saved as QA, so the real refusal shows before the labelled override.
  check(/proposed this change/.test(await card.innerText()), 'the proposer cannot approve: the server refuses first');
  await override(page);
  check(await waitFor(page, '[data-testid="procedure-version"]'), 'approved: the card links the new Confluence version');
  await shot(page, '61-procedure-change-approved', { el: page.getByTestId('procedure-changes') });
  const made = await asRole(page, undefined, 'qa', 'createSnag', { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath' });
  const key = made.ok ? made.data.issueKey : 'HL-0';
  const skip = await asRole(page, key, 'qa', 'saveProposal', { pageId: (await asRole(page, key, 'qa', 'getSnagChain')).data?.plan?.pageId, stepIds: '1,2,3,4,5,6,7,8', causeClass: 'workmanship', causeNote: 'Grout at the joint.' });
  check(!skip.ok && /MS-WP-03#9/.test(skip.error.message), `a new item's plan without the new step is refused (${key})`);
  // The cause and the plan approved (each by its own role), so the steps unlock.
  const evidence = await page.evaluate(async (issueKey) => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    await call('setActingRole', { role: 'contractor', issueKey });
    const c = document.createElement('canvas');
    c.width = c.height = 12;
    c.getContext('2d').fillRect(0, 0, 7, 5);
    const up = await call('uploadPhoto', { issueKey, dataUrl: c.toDataURL('image/png') });
    return up.ok ? up.data.photoKey : '';
  }, key);
  const rca = await asRole(page, key, 'contractor', 'recordRca', { method: 'opened the joint', causeClass: 'workmanship', note: 'Grout cracked at the shower wall joint', photoKey: evidence });
  const conf = await asRole(page, key, 'qa', 'reviewRca', { decision: 'confirm' });
  const appr = await asRole(page, key, 'approver', 'reviewPlan', { decision: 'approve' });
  check(rca.ok && conf.ok && appr.ok, `the new item's cause is confirmed and its 9-step plan approved (${[rca, conf, appr].map((r) => r.ok || r.error.message).join(' / ')})`);
  const close = await asRole(page, key, 'qa', 'requestClose');
  const missing = (await asRole(page, key, 'qa', 'getSnagChain')).data?.gate?.missing ?? [];
  check(close.ok && !close.data.allowed && missing.some((m) => m.stepId === 'MS-WP-03#9' && /Seal the shower wall joint/.test(m.name)), 'Done is refused on the new item until the new step has its proof');
  // Same browser context: the mock keeps its state in this context's storage.
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`);
  await page.getByTestId('steps').waitFor().catch(() => {});
  check((await page.locator('[data-testid^="step-row-"]').count()) === 9 && (await page.getByTestId('added-after-9').count()) === 1, 'the new item has 9 steps; step 9 is marked added after 3 comebacks');
  await page.getByTestId('step-row-9').locator('button').click();
  check(/Added after 3 comebacks/.test(await page.getByTestId('added-after').innerText()), 'the step detail says "Added after 3 comebacks"');
  await shot(page, '62-step-added-after-comebacks');
  await page.goto(BASE + '?mock&view=panel&issue=HL-3&role=qa');
  await page.getByTestId('steps').waitFor().catch(() => {});
  await page.waitForTimeout(800);
  check((await page.locator('[data-testid^="step-row-"]').count()) === 8, 'HL-3 keeps the 8 steps of the version its plan pinned');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2d. A comeback on the real path: the owner says "not fixed", QA marks the failed step at triage
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'comeback') {
  const page = await open('?mock&reset&role=qa', { wait: 3000 });
  const key = await ownerSaysNotFixed(page, 'A-05-0504', 'HL-8', 'The outlet is dead again');
  check(/^HL-\d+$/.test(key), `the owner's "not fixed" on HL-8 opens a comeback (${key})`);
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`);
  const box = page.getByTestId('failed-step');
  check(await waitFor(page, '[data-testid="failed-step"]'), 'QA triages the comeback: a step picker from the procedure HL-8 followed');
  check((await box.locator('option').count()) === 8 && (await page.getByTestId('triage-accept').isDisabled()), 'Accept waits until QA picks the step that failed and says why');
  await page.getByTestId('failed-step-pick').selectOption('MS-EL-02#4');
  await page.getByTestId('failed-step-why').fill('Insulation test read low; the box was wet');
  await shot(page, '63-comeback-mark-step');
  await page.getByTestId('triage-accept').click();
  check(await waitFor(page, '[data-testid="comeback-mark"]'), 'accepted: the comeback shows the step QA marked');
  check(/step 4 failed/.test(await page.getByTestId('comeback-mark').innerText()), 'the mark names step 4');
  const pat = await asRole(page, undefined, 'qa', 'comebackPatterns', { procedure: 'MS-EL-02' });
  const g = pat.ok ? pat.data.procedures[0].groups.find((x) => x.stepNo === 4) : undefined;
  check(!!g && g.comebacks.some((c) => c.issueKey === key && /dead again/.test(c.ownerWords)), 'the grouping rules read the mark, with the owner words as they were said');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2d2. QA corrects a failed-step mark after triage: the decoy HL-25 (marked step 3) moves to step 8 with a reason; the
// old mark stays in its history, the groups follow, and nothing about the item changes
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'correct') {
  const page = await open('?mock&reset&role=qa', { wait: 3000 });
  const groupsNow = async () => {
    const pat = await asRole(page, undefined, 'qa', 'comebackPatterns', { procedure: 'MS-WP-03' });
    return pat.ok ? pat.data.procedures[0].groups.map((g) => `${g.stepNo}:${g.comebacks.map((c) => c.issueKey).join(',')}`).join(' ') : '';
  };
  check((await groupsNow()) === '8:HL-19,HL-23,HL-24 3:HL-25', 'before: three at step 8, the decoy HL-25 alone at step 3');
  const itemBefore = JSON.stringify((await asRole(page, 'HL-25', 'qa', 'getSnagChain')).data?.snag);
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto(BASE + '?mock&view=panel&issue=HL-25&role=qa');
  check(await waitFor(page, '[data-testid="comeback-correct"]'), 'QA sees the marked step on the comeback, with Correct the step');
  check(/step 3 failed/.test(await page.getByTestId('comeback-mark').innerText()), 'the mark says step 3');
  await page.getByTestId('comeback-correct').click();
  check((await page.getByTestId('comeback-correct-save').isDisabled()), 'Save waits for a step and a reason');
  await page.getByTestId('comeback-correct-pick').selectOption('MS-WP-03#8');
  await page.getByTestId('comeback-correct-why').fill('Opened again: the grout at the joint had cracked; the AC pan above was dry');
  await shot(page, '63b-comeback-correct', { el: page.getByTestId('comeback-mark-box') });
  await page.getByTestId('comeback-correct-save').click();
  check(await waitFor(page, '[data-testid="comeback-was"]'), 'saved: the old mark stays, struck through, with who changed it and why');
  check(/step 8 failed/.test(await page.getByTestId('comeback-mark').innerText()) && /Step 3/.test(await page.getByTestId('comeback-was').innerText()) && /AC pan above was dry/.test(await page.getByTestId('comeback-was').innerText()), 'the mark now says step 8; the history keeps step 3 and the reason');
  await shot(page, '63c-comeback-corrected', { el: page.getByTestId('comeback-mark-box') });
  check((await groupsNow()) === '8:HL-19,HL-23,HL-24,HL-25', 'the grouping rules read the new mark: four at step 8, no decoy left');
  check(JSON.stringify((await asRole(page, 'HL-25', 'qa', 'getSnagChain')).data?.snag) === itemBefore, 'the punch item itself is unchanged, so the contractor is not told again');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2e. Tighten a limit: three comebacks at one step, Rovo's stricter number, a second person approves, the gate enforces
// it on a new item while an older item keeps its limit
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'tighten') {
  let page = await open('?mock&reset&role=qa', { wait: 3000 });
  // The seeded decoy HL-26 failed at MS-EL-02 step 5 (the patch); two owners say "not fixed" and QA marks step 5 too.
  for (const [unitId, ref] of [['A-05-0504', 'HL-8'], ['A-20-2004', 'HL-18']]) {
    const key = await ownerSaysNotFixed(page, unitId, ref, 'The patch around the outlet cracked again');
    const t = await asRole(page, key, 'qa', 'triageSnag', { decision: 'accept', discipline: 'electrical', failedStep: '5', failedReason: 'Patch laid thick in one coat; it cracked as it dried' });
    check(t.ok, `QA marks step 5 on the comeback of ${ref} (${key})`);
  }
  const pat = await asRole(page, undefined, 'qa', 'comebackPatterns', { procedure: 'MS-EL-02' });
  const group = pat.ok ? pat.data.procedures[0].groups.find((g) => g.common) : undefined;
  check(group?.stepNo === 5 && group.limits.some((l) => l.kind === 'material' && l.value === 5 && l.stricter === 'lower'), 'the rules make a common group at step 5, with its material allowance and which way is stricter');
  const words = { kind: 'tighten-limit', procedureId: 'MS-EL-02', limit: 'material', comebackKeys: (group?.comebacks ?? []).map((c) => c.issueKey).join(','), reading: 'All three patches went on thick in one coat and cracked as they dried.' };
  const loose = await asRole(page, undefined, 'qa', 'proposeProcedureChange', { ...words, to: '6' });
  check(!loose.ok && /loosen/.test(loose.error.message), 'a looser allowance is refused, nothing saved');
  const draft = await asRole(page, undefined, 'qa', 'proposeProcedureChange', { ...words, to: '3' });
  check(draft.ok && draft.data.kind === 'tighten-limit' && draft.data.stepNo === 5, 'Rovo saves the stricter allowance as a draft, same step number');
  await page.goto(BASE + '?mock&role=approver&tab=site');
  const card = page.getByTestId('procedure-change-MS-EL-02');
  check(await waitFor(page, '[data-testid="procedure-change-MS-EL-02"]'), 'the approver sees the change on the Procedure changes card');
  check((await card.getByTestId('limit-from').innerText()) === 'Patching plaster 5 lb' && (await card.getByTestId('limit-to').innerText()) === 'Patching plaster 3 lb', 'the card shows the limit going from 5 lb to 3 lb');
  check(/MS-EL-02, step 5/.test(await card.getByTestId('failed-step-cite').innerText()) && (await card.locator('.hl-pc-cites .hl-flag').count()) === 3, 'with the step it cites and the three comebacks');
  await shot(page, '64-procedure-change-tighten', { el: page.getByTestId('procedure-changes') });
  await card.getByTestId('approve-procedure-change').click();
  await page.waitForTimeout(800);
  check(/proposed this change/.test(await card.innerText()), 'the proposer cannot approve: the server refuses first');
  await override(page);
  check(await waitFor(page, '[data-testid="procedure-version"]'), 'approved: the card links the new Confluence version');
  // HL-7 pinned the old version (5 lb): 4 lb is within it. A new item pins the new one (3 lb): 4 lb waits on the engineer.
  const made = await asRole(page, undefined, 'qa', 'createSnag', { unitId: 'A-12-1201', room: 'Master bedroom', discipline: 'electrical', rawText: 'Dead outlet in the master bedroom after it was moved to the new wall' });
  const key = made.ok ? made.data.issueKey : 'HL-0';
  const evidence = await recordSteps(page, key, []);
  const rca = await asRole(page, key, 'contractor', 'recordRca', { method: 'opened the box', causeClass: 'workmanship', note: 'Loose neutral at the moved outlet', photoKey: evidence.rcaPhoto });
  const conf = await asRole(page, key, 'qa', 'reviewRca', { decision: 'confirm' });
  const appr = await asRole(page, key, 'approver', 'reviewPlan', { decision: 'approve' });
  check(rca.ok && conf.ok && appr.ok, `the new item's plan is approved on the new version (${[rca, conf, appr].map((r) => r.ok || r.error.message).join(' / ')})`);
  const steps = [1, 2, 3, 4, 5].map((seq) => ({ seq, reading: seq === 4 ? 5 : undefined, crew: 1, materialQty: seq === 5 ? 4 : 1 }));
  const fresh = await recordSteps(page, key, steps);
  const old = await recordSteps(page, 'HL-7', steps);
  check(fresh.results.every((r) => r === 'ok') && old.results.every((r) => r === 'ok'), `steps 1 to 5 recorded on both items (${[...fresh.results, ...old.results].join(',')})`);
  const newChain = (await asRole(page, key, 'qa', 'getSnagChain')).data;
  const oldChain = (await asRole(page, 'HL-7', 'qa', 'getSnagChain')).data;
  check(newChain?.stages[4]?.record?.claimFlag === 'over' && newChain.gate.missing.some((m) => m.code === 'CLAIM_NOT_REVIEWED' && m.stepId === 'MS-EL-02#5'), 'the new item: 4 lb is over the new 3 lb allowance, so Done waits on the engineer');
  check(!oldChain?.stages[4]?.record?.claimFlag && !oldChain.gate.missing.some((m) => m.code === 'CLAIM_NOT_REVIEWED'), 'HL-7 keeps the version it pinned: 4 lb is within 5 lb');
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`);
  check(await waitFor(page, '[data-testid="tightened-5"]'), 'the new item marks step 5 as tightened');
  await page.getByTestId('step-row-5').locator('button').click();
  check(/Patching plaster 5 lb to Patching plaster 3 lb after 3 comebacks/.test(await page.getByTestId('tightened').innerText()), 'the step detail says from what to what, after 3 comebacks');
  await shot(page, '65-step-tightened');
  await page.goto(BASE + '?mock&view=panel&issue=HL-7&role=qa');
  await page.getByTestId('steps').waitFor().catch(() => {});
  await page.waitForTimeout(800);
  check((await page.getByTestId('tightened-5').count()) === 0, 'HL-7 shows no tightened step');
  await page.context().close();
}

if (!ONLY || ONLY === 'wave2b') {
  // Wave 2B, visibility and tower cleanup: the lens row over the tower with the red unit turned to the camera, the
  // unit finder (a search box, results on demand), Rework (the VP headline over the building), and a phone capture's
  // ring, question thread and clip on the item and on its list row.
  const page = await open('?mock&reset&role=qa', { wait: 4000 });
  check((await page.getByTestId('lens-items').getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-testid="lenses"] button').count()) === 8, 'wave 2B: one row of lenses along the stage, Items pressed');
  check((await page.locator('table.hl-flats').count()) === 0 && (await page.getByTestId('find-unit').isVisible()), 'wave 2B: a unit finder beside the tower, no ticket list');
  await shot(page, '70-tower-lenses');
  await page.getByTestId('find-unit').fill('13');
  await page.waitForTimeout(300);
  check((await page.locator('[data-testid="unit-results"] [data-testid^="unit-row-"]').count()) === 4, 'wave 2B: typing 13 lists floor 13 on demand');
  await shot(page, '71-unit-finder');
  await page.getByTestId('find-unit').fill('');
  await page.getByTestId('dash-tab-vp').click();
  await page.getByTestId('vp-headline').waitFor();
  await page.waitForTimeout(3000);
  check(/5 of 8 closed items came back so far\. All 5 were closed with every step proven\. Rework cost \$1,100 in Plumbing\./.test((await page.getByTestId('vp-headline').innerText()).replace(/\s+/g, ' ')), 'wave 2B: the VP headline reads the reopen rate and the rework dollars by trade');
  await shot(page, '72-rework-lens');
  // A phone capture with a pointed spot, a clip and one answered question.
  // The phone sends a JPEG data URL: the demo's own AI sample (set e), with "AI sample" written into the picture as
  // testPhoto does, because an uploaded photo gets no label from the UI.
  const photo = await page.evaluate(async () => {
    const bmp = await createImageBitmap(await (await fetch('seed/damp-e.jpg')).blob());
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 360;
    const g = c.getContext('2d');
    const k = Math.max(c.width / bmp.width, c.height / bmp.height);
    g.drawImage(bmp, (c.width - bmp.width * k) / 2, (c.height - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    g.font = '600 15px sans-serif';
    const w = Math.ceil(g.measureText('AI sample').width) + 16;
    g.fillStyle = 'rgba(0,0,0,0.66)';
    g.fillRect(Math.round((c.width - w) / 2), 0, w, 26);
    g.fillStyle = '#fff';
    g.fillText('AI sample', Math.round((c.width - w) / 2) + 8, 17);
    return c.toDataURL('image/jpeg', 0.8);
  });
  const cap = await page.evaluate(async (dataUrl) => {
    const { call } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/src\/api\.ts(\?|$)/.test(n)) ?? '/src/api.ts');
    const made = await call('phoneCapture', { unitId: 'A-12-1204', room: 'Master bath', text: 'Stain on the ceiling by the window', pointX: 0.4, pointY: 0.3, pointFound: true, clip: true, dataUrl, cropDataUrl: dataUrl });
    if (made.ok) await call('lookAnswer', { issueKey: made.data.issueKey, answer: 'yes, damp to the touch' });
    return made.ok ? made.data.issueKey : made.error.message;
  }, photo);
  check(/^HL-\d+$/.test(cap), `wave 2B: the phone capture is saved (${cap})`);
  await page.goto(BASE + `?mock&role=qa&view=panel&issue=${cap}`);
  await page.getByTestId('look-thread').waitFor();
  await page.waitForTimeout(800);
  const onItem = { ring: await page.locator('[data-testid="decide"] [data-testid="spot-ring"]').count(), line: await page.getByTestId('look-qa-0').isVisible(), play: await page.getByTestId(`clip-play-${cap}`).count() };
  check(onItem.ring === 1 && onItem.line && onItem.play === 1, `wave 2B: the item shows the ring, the question and answer under the raise photo, and Play for the clip (${JSON.stringify(onItem)})`);
  await shot(page, '73-capture-ring-thread', { fullPage: true });
  await page.getByTestId(`clip-play-${cap}`).click();
  check(await waitFor(page, `[data-testid="clip-video-${cap}"] video`), 'wave 2B: the clip plays in the panel');
  // The same browser context keeps the preview's data: the phone width is this page made narrow.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '?mock&role=qa&tab=site');
  await page.getByTestId(`approval-${cap}`).waitFor();
  await page.waitForTimeout(1200);
  const onRow = { ring: await page.locator(`[data-testid="approval-${cap}"] [data-testid="spot-ring"]`).count(), play: await page.getByTestId(`clip-play-${cap}`).count() };
  check(onRow.ring === 1 && onRow.play === 1, `wave 2B: at 390 px the capture row carries the ring on its photo and Play beside it (${JSON.stringify(onRow)})`);
  await shot(page, '74-row-ring-play-390', { fullPage: true });
  await page.context().close();
}

await browser.close();
check(errors.length === 0, `no page or console errors${errors.length ? ': ' + errors.slice(0, 6).join(' | ') : ''}`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
