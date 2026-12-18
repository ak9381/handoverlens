// Redesign, track J2: the lists lead with photos (on a phone), the waiting list is grouped by decision, a held bill
// line shows its step photo and claim and takes Accept or Send back in place. Journeys first, then edges: 390 and
// 2560 px, a 4x slow CPU, layout shift while the thumbs load, keyboard order through a row and the tab row.
// Run: k6 run e2e/k6/redesign-lists.js (HL_ONLY=widths runs one group). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { ACTION_BUDGET_MS, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, shiftSoFar, sideways } from './lib.js';

const SLOW_BUDGET_MS = 2 * ACTION_BUDGET_MS;
const ACTIONS = ['triage-row-open', 'triage-row-open-390', 'queue-record-open', 'held-line-accept', 'cpu4x-triage-row-open'];
const t = thresholds([]);
for (const a of ACTIONS) t[`action_ms{action:${a}}`] = [`max<${a.startsWith('cpu4x') ? SLOW_BUDGET_MS : ACTION_BUDGET_MS}`];
export const options = { scenarios: { lists: browserScenario({ maxDuration: '6m' }) }, thresholds: t };

const SITE = '?mock&reset&tab=site';
const QUEUE = '?mock&reset&persona=contractor&company=AquaSeal%20Contractors';
const BILLS = '?mock&reset&role=approver&tab=bills&lines';
// The decision card once J1 lands (Decide.tsx), the triage card (resident brief) until then: either is the decision.
const CARD = '.hl-drawer [data-testid="decide"], .hl-drawer [data-testid="resident-brief"]';
const TRIAGE_ROW = '[data-testid="wait-group-triage"] [data-testid^="approval-"]';
const errs = (page) => page.evaluate(() => window.__errs);

/** 1. QA opens the first Triage row and lands on its decision, on a desktop and on a phone. */
async function triageJourney() {
  for (const [w, h, name] of [[1440, 900, 'triage-row-open'], [390, 844, 'triage-row-open-390']]) {
    const { context, page } = await openPage(browser, SITE, '[data-testid="approvals"]', { width: w, height: h, name: 'site' });
    try {
      const strip = (await text(page, '[data-testid="wait-strip"]')).replace(/\s+/g, ' ');
      ok(/\d+ Triage/.test(strip), `${w}px: the waiting list opens with one strip of counts per decision ("${strip}")`);
      const row = (await text(page, TRIAGE_ROW)).replace(/\s+/g, ' ');
      ok(/triage/i.test(row) && /Unit \d+/.test(row), `${w}px: the Triage group lists its rows with the place ("${row}")`);
      const thumbs = await count(page, `${TRIAGE_ROW} [data-testid^="row-thumb"]`);
      ok(w < 761 ? thumbs > 0 : thumbs === 0, `${w}px: photo slots in the rows ${w < 761 ? 'on a phone' : 'are left out on a desktop (cut 4)'} (${thumbs})`);
      await timed(name, () => page.locator(TRIAGE_ROW).first().click(), visible(page, CARD));
      ok(true, `${w}px: the first Triage row opens on its decision`);
      const e = await errs(page);
      ok(e.length === 0, `${w}px triage: no page errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** 2. The contractor's queue row "Record step n" opens that step's record form. */
async function queueJourney() {
  const { context, page } = await openPage(browser, QUEUE, '[data-testid="contractor-queue"]', { width: 390, height: 844, name: 'contractor' });
  try {
    const go = page.locator('.hl-qrow .hl-qgo', { hasText: /^Record step \d+/ }).first();
    const label = (await go.innerText()).trim();
    const n = (label.match(/Record step (\d+)/) || [])[1];
    ok(!!n, `queue: a row carries its step button inline ("${label}")`);
    const thumbs = await count(page, '.hl-qrow [data-testid^="row-thumb"]');
    ok(thumbs > 0, `queue 390px: every card leads with a photo slot (${thumbs})`);
    // The accent is ink (spec 2): the lead row's button is the screen's one filled button; every other row is outlined.
    const filled = await page.evaluate(() => [...document.querySelectorAll('.hl-qrow .hl-qgo:not([data-testid="queue-lead"])')].filter((b) => getComputedStyle(b).backgroundColor === getComputedStyle(document.body).color).length);
    ok(filled === 0, `queue: the step buttons are outlined, not a stack of ink buttons (${filled} filled besides the lead)`);
    await timed('queue-record-open', () => go.click(), visible(page, '[data-testid="record-form"]'));
    // The pinned bar holds Take photo until a photo is in, so the step at hand is read from the step's title line.
    const btn = await page.evaluate(() => ((document.querySelector('[data-testid="chain"]')?.innerText ?? '').match(/^Step \d+: .*$/m) ?? [''])[0]);
    ok(btn.startsWith(`Step ${n}: `), `queue: the row's step opens (row said step ${n}, the form says "${btn}")`);
  } finally {
    await context.close();
  }
}

/** Accepts the first held claim on the page with a reason; takes the labelled demo override when the demo needs it. */
async function acceptFirst(page, reason) {
  const btn = page.locator('[data-testid^="claim-accept-"]').first();
  const key = ((await btn.getAttribute('data-testid')) || '').replace('claim-accept-', '');
  await btn.click();
  await page.getByTestId(`claim-reason-${key}`).fill(reason);
  await page.getByTestId(`claim-send-${key}`).click();
  const gone = () => until(page, (k) => !document.querySelector(`[data-testid="claim-accept-${k}"]`) && !document.querySelector(`[data-testid="claim-send-${k}"]`), key, 4000);
  if (!(await gone()) && (await count(page, `[data-testid="claim-demo-${key}"]`))) await page.getByTestId(`claim-demo-${key}`).click();
  return key;
}

/** 3. The approver accepts a held line in place: photo, claim bar, Accept with a reason; Certify stays the one primary. */
async function billJourney() {
  const { context, page } = await openPage(browser, BILLS, '[data-testid="running-bill"]', { width: 1440, height: 900, name: 'bills' });
  try {
    // The claim sits behind a tap on its pay app line (calm pass): open the held lines, as the approver would.
    await page.locator('[data-testid^="ra-fold-"] > summary').first().waitFor({ timeout: 10000 });
    await page.evaluate(() => document.querySelectorAll('[data-testid^="ra-fold-"]:not([open]) > summary').forEach((x) => x.click()));
    await page.locator('[data-testid^="held-claim-"]').first().waitFor({ timeout: 10000 });
    ok((await count(page, '[data-testid="ra-lines"] [data-testid^="held-claim-"] [data-testid="reading-bar"]')) > 0, 'bills: a held line shows the claim against the allowance as a bar');
    ok((await count(page, '[data-testid="ra-lines"] [data-testid^="held-claim-"] [data-testid^="row-thumb"]')) > 0, 'bills: a held line shows its step photo slot');
    const primaries = await count(page, '[data-testid="running-bill"] [data-variant="primary"]');
    ok(primaries <= 1, `bills: Certify stays the one primary (${primaries})`);
    // Send back needs a reason: the send stays refused while it is empty.
    const sb = page.locator('[data-testid^="claim-sendback-"]').first();
    const k0 = ((await sb.getAttribute('data-testid')) || '').replace('claim-sendback-', '');
    await sb.click();
    await page.getByTestId(`claim-send-${k0}`).click();
    ok((await count(page, `[data-testid="claim-send-${k0}"][aria-disabled="true"]`)) === 1 && (await count(page, `[data-testid="held-claim-${k0}"] .hl-why`)) === 1, 'bills: Send back with no reason is refused and says why');
    await page.locator(`[data-testid="held-claim-${k0}"] button`, { hasText: 'Cancel' }).click();
    let key = '';
    await timed('held-line-accept', async () => { key = await acceptFirst(page, 'Fourth man was the supervisor'); }, () => page.waitForFunction((k) => !document.querySelector(`[data-testid="claim-accept-${k}"]`) && !document.querySelector(`[data-testid="claim-reason-${k}"]`), { timeout: 10000 }, key));
    const err = await text(page, `[data-testid="claim-err-${key}"]`);
    ok(!err, `bills: the held line is accepted (${err || key})`);
    const e = await errs(page);
    ok(e.length === 0, `bills: no page errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edge: 390 and 2560 px on the three lists: no sideways scroll, nothing jumps, thumbs only on the phone. */
async function widths() {
  const pages = [['site', SITE, '[data-testid="approvals"]'], ['queue', QUEUE, '[data-testid="contractor-queue"]'], ['bills', BILLS, '[data-testid="running-bill"]']];
  for (const [w, h] of [[390, 844], [2560, 1440]]) {
    for (const [name, q, sel] of pages) {
      const { context, page } = await openPage(browser, q, sel, { width: w, height: h, name });
      try {
        await page.waitForTimeout(1200);
        const r = await sideways(page);
        ok(r.scroll <= 0, `${w}px ${name}: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
        const s = await shiftSoFar(page);
        ok(s.total < 0.1, `${w}px ${name}: layout shift ${s.total.toFixed(3)} under 0.1${s.big ? ` (${s.big})` : ''}`);
        if (name !== 'bills') {
          const n = await count(page, '.hl-wait-row [data-testid^="row-thumb"], .hl-qrow [data-testid^="row-thumb"]');
          ok(w < 761 ? n > 0 : n === 0, `${w}px ${name}: list photos ${w < 761 ? 'shown' : 'left out (cut 4)'} (${n})`);
        }
      } finally {
        await context.close();
      }
    }
  }
}

/** Edge: the thumbs hold their square while they load: every slot is 64 by 64 at 390 px and the page does not jump. */
async function thumbShift() {
  const { context, page } = await openPage(browser, SITE, '[data-testid="approvals"]', { width: 390, height: 844, name: 'site' });
  try {
    await page.waitForTimeout(1500);
    const sizes = await page.evaluate(() => [...document.querySelectorAll('.hl-wait-row .hl-rowthumb')].map((e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.width)}x${Math.round(b.height)}`; }));
    ok(sizes.length > 0 && sizes.every((s) => s === '64x64'), `thumbs: every photo slot is 64 x 64 on a phone (${[...new Set(sizes)].join(', ')})`);
    const s = await shiftSoFar(page);
    ok(s.total < 0.1, `thumbs: layout shift while photos load ${s.total.toFixed(3)} under 0.1${s.big ? ` (${s.big})` : ''}`);
    const labelled = await page.evaluate(() => [...document.querySelectorAll('.hl-wait-row [data-testid="row-thumb"] img')].every((i) => /^(AI-generated sample photo|Illustration|Photo): /.test(i.alt)));
    ok(labelled, 'thumbs: every photo says what it is (sample, illustration or photo)');
    const none = await page.evaluate(() => [...document.querySelectorAll('[data-testid="row-thumb-none"]')].every((e) => /No photo/.test(e.textContent ?? '') && getComputedStyle(e).borderStyle === 'dashed'));
    ok(none, 'thumbs: a row without a photo shows the dashed square and the words No photo');
  } finally {
    await context.close();
  }
}

/** Edge: a 4x slower CPU (a mid-range phone): the Triage row still opens inside 2 s. */
async function slowPhone() {
  const { context, page } = await openPage(browser, SITE, '[data-testid="approvals"]', { width: 390, height: 844, name: 'site' });
  try {
    await page.throttleCPU({ rate: 4 });
    await timed('cpu4x-triage-row-open', () => page.locator(TRIAGE_ROW).first().click(), visible(page, CARD));
    ok(true, 'cpu 4x: the Triage row opens on its decision');
  } finally {
    await context.close();
  }
}

/** Edge: keyboard. The tab row is one stop moved by the arrows; the strip jumps to a group; Tab walks rows in reading order; Enter opens one. */
async function keyboard() {
  const { context, page } = await openPage(browser, SITE, '[data-testid="approvals"]', { width: 1440, height: 900, name: 'site' });
  try {
    await page.getByTestId('dash-tab-site').focus();
    await page.keyboard.press('ArrowRight');
    const moved = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'dash-tab-overview' && document.activeElement?.getAttribute('aria-selected') === 'true');
    ok(moved, 'keys: ArrowRight moves to the Overview tab and opens it');
    await page.keyboard.press('Home');
    ok(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'dash-tab-site'), 'keys: Home goes back to Site');
    await page.getByTestId('approvals').waitFor();
    const stops = await page.evaluate(() => [...document.querySelectorAll('[data-testid="dash-tab-site"], [data-testid="dash-tab-overview"]')].map((b) => b.tabIndex));
    ok(stops.join(',') === '0,-1', `keys: the tab row is one tab stop (${stops.join(',')})`);
    // The strip: Enter on a count moves focus to that group's heading.
    const cell = page.locator('[data-testid^="wait-strip-"]').nth(1);
    const word = ((await cell.getAttribute('data-testid')) || '').replace('wait-strip-', '');
    await cell.focus();
    await page.keyboard.press('Enter');
    ok(await until(page, (w) => document.activeElement?.closest(`[data-testid="wait-group-${w}"]`) && document.activeElement.tagName === 'H3', word, 3000), `keys: the strip's "${word}" jumps to its group`);
    // Tab from the first row: each next stop is the next row down (reading order), and every row shows a focus ring.
    await page.locator('.hl-wait-row').first().focus();
    const walk = [];
    for (let i = 0; i < 4; i++) {
      walk.push(await page.evaluate(() => { const a = document.activeElement; const b = a.getBoundingClientRect(); const s = getComputedStyle(a); return { id: a.getAttribute('data-testid') || a.className, top: Math.round(b.top + scrollY), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }; }));
      await page.keyboard.press('Tab');
    }
    const rows = walk.filter((x) => /^approval-/.test(x.id));
    ok(rows.length >= 2 && rows.every((x, i) => i === 0 || x.top >= rows[i - 1].top), `keys: Tab walks the rows top to bottom (${walk.map((x) => `${x.id}@${x.top}`).join(' > ')})`);
    ok(walk.every((x) => x.ring), 'keys: every row shows a 2 px focus ring');
    await page.locator(TRIAGE_ROW).first().focus();
    await page.keyboard.press('Enter');
    ok(await until(page, (s) => !!document.querySelector(s), CARD, 5000), 'keys: Enter on a row opens it');
  } finally {
    await context.close();
  }
}

/** Edge: the tab row at 390 px scrolls inside itself, and the open tab is always fully inside it. */
async function tabRow() {
  const { context, page } = await openPage(browser, '?mock&reset&tab=agent', '[data-testid="dashboard"]', { width: 390, height: 844, name: 'site' });
  try {
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => {
      const row = document.querySelector('.hl-dash-tabs').getBoundingClientRect();
      const sel = document.querySelector('[data-testid="dash-tab-agent"]').getBoundingClientRect();
      return { inside: sel.left >= row.left - 1 && sel.right <= row.right + 1, page: document.scrollingElement.scrollWidth - document.documentElement.clientWidth };
    });
    ok(r.inside, 'tab row 390px: the open tab (Agent activity) is scrolled fully into the row');
    ok(r.page <= 0, `tab row 390px: the page itself does not scroll sideways (${r.page})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { triageJourney, queueJourney, billJourney, widths, thumbShift, slowPhone, keyboard, tabRow };
export default async function () {
  for (const [name, fn] of Object.entries(GROUPS)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}
