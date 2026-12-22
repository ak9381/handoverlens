// "Watch the repair": the 3D replay of one punch item over time, on the whole unit's model. Journeys (panel, the unit
// model: whole unit first, fly to the item, tap a marker, photos on the model, back to the whole unit; play to the end,
// the HL-14 to HL-19 comeback, the VP trail, the crew portal, the owner) and edges (reduced motion, keyboard, no WebGL,
// 390 px, layout shift, timing, three.js only once opened, the scene freed on close, no black frame on a comeback). Run: k6 run e2e/k6/replay.js
// (HL_ONLY=keyboard runs one group).
import { browser } from 'k6/browser';
import { BASE, REST_OPEN, browserScenario, thresholds, openPage, timed, text, count, ok, until, call, shiftSoFar, sideways } from './lib.js';

const ACTIONS = ['replay-open', 'replay-open-4x', 'replay-step'];
const t = thresholds(ACTIONS);
// The opening budgets are the feature's own: 1.5 s on the mock at 1440, 3 s with the CPU slowed 4 times.
t['action_ms{action:replay-open}'] = ['max<1500'];
t['action_ms{action:replay-open-4x}'] = ['max<3000'];
delete t.browser_web_vital_lcp;
export const options = { scenarios: { replay: browserScenario({ maxDuration: '15m' }) }, thresholds: t };

const R = '[data-testid="replay"]';
const PANEL = (key, role = 'qa') => `?mock&reset&view=panel&issue=${key}&role=${role}`;
const NAMES = /Paula|Ray Kim|Morgan|Aaron|Nash|Shaw|Price/;
const BANNED = /[–—·]|\breal\b/i;
const errs = (page) => page.evaluate(() => window.__errs);
const idx = (page) => page.evaluate(() => Number(document.querySelector('[data-testid="replay"]')?.getAttribute('data-index') ?? -1));
const stateOf = (page) => page.evaluate(() => document.querySelector('[data-testid="replay"]')?.getAttribute('data-state'));
const caption = (page) => text(page, '[data-testid="replay-caption"] .text');
const threeLoaded = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /UnitModel3D|Replay3D|Dollhouse|\/three(\.|\/|_)|deps\/three/.test(u)).length);
const room = (page) => page.evaluate(() => ({ ...document.querySelector('[data-testid="replay-room"]')?.dataset }));
const hook = (page, fn, arg) => page.evaluate(fn, arg);
/** The markers the model should show at event k: every item in the unit, less a chain item not raised by then. */
const markersAt = (d, k) => {
  const chain = new Set(d.spots.map((s) => s.issueKey));
  const raised = new Set(d.events.slice(0, k + 1).map((e) => e.issueKey));
  return d.items.filter((i) => !chain.has(i.issueKey) || raised.has(i.issueKey)).length;
};
/** Is the camera's target inside the room of this item (plan metres)? */
const inRoom = (page, key) => page.evaluate((k) => {
  const h = window.__hlUnit3d;
  const b = h && h.roomOf(k);
  const t = h && h.target();
  return !!(b && t && t.x >= b.x0 - 0.05 && t.x <= b.x1 + 0.05 && t.z >= b.z0 - 0.05 && t.z <= b.z1 + 0.05);
}, key);
const replayOf = async (page, key) => {
  const r = await call(page, 'getItemReplay', { issueKey: key });
  return r.ok ? r.data : null;
};

/** Opens the replay from the first "Watch the repair" under `scope` and waits for the room (or the list). */
async function openReplay(page, name = 'replay-open', scope = '') {
  return timed(name, () => page.locator(`${scope} [data-testid="replay-open"]`.trim()).first().click(), () => until(page, () => !!document.querySelector('[data-testid="replay-room"][data-drawn] canvas, [data-testid="replay-room"]:not([data-model]) canvas, [data-testid="replay-list"]'), null, 15000));
}
/** Moves the slider to event k with the keyboard, the way a person would. */
async function goTo(page, k) {
  await page.locator('[data-testid="replay-slider"]').focus();
  await page.keyboard.press('Home');
  for (let n = 0; n < k; n++) await page.keyboard.press('ArrowRight');
}

/** Journey: from the item panel, one secondary button in the fold "Steps and history" opens the room, the spot red at the start. */
async function fromPanel() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    const btn = page.locator('[data-testid="fold"] > [data-testid="replay-open"]');
    ok((await btn.count()) === 1 && (await btn.innerText()).trim() === 'Watch the repair', 'panel: one "Watch the repair" button sits in the panel');
    ok(!(await btn.getAttribute('class')).includes('primary'), 'panel: the button is secondary, never the primary action');
    const ms = await openReplay(page, 'replay-open', '[data-testid="fold"] >');
    ok(ms < 1500, `panel: the replay opens in ${ms} ms (budget 1500 ms at 1440 px)`);
    ok((await count(page, `${R} [data-testid="replay-room"] canvas`)) === 1, 'panel: the room in 3D is drawn in the replay');
    ok((await stateOf(page)) === 'open' && /HL-14 open/.test(await text(page, '[data-testid="replay-state"]')), `panel: the first event shows the spot as open, in words (${await text(page, '[data-testid="replay-state"]')})`);
    ok(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M\. .+ reported it in the Bath\.$/.test(await caption(page)), `panel: the caption is the date and one sentence ("${await caption(page)}")`);
    ok((await count(page, `${R} [data-testid="replay-room"][data-model="unit"]`)) === 1 && (await count(page, '[data-testid="replay-sample"]')) === 0, 'panel: the unit is drawn from its own plan, so no sample room note');
    // Live 15 Dec: it opened inside the narrow panel. It opens over the page, full width, and Close goes back to the panel.
    const box = await page.locator(R).boundingBox();
    ok(box && box.width >= 1000, `panel: the replay opens full width over the page, not in the panel (${box ? Math.round(box.width) : 0} px at 1440)`);
    ok((await count(page, '[data-testid="chain"] [data-testid="replay"]')) === 0 && (await page.locator('[data-testid="replay-view"]').getAttribute('role')) === 'dialog', 'panel: the replay is a dialog over the page');
    await page.getByTestId('replay-close').click();
    const back = await until(page, () => !document.querySelector('[data-testid="replay"]') && document.activeElement?.getAttribute('data-testid') === 'replay-open' && !!document.activeElement.closest('[data-testid="chain"]'), null, 2000);
    ok(back, 'panel: Close goes back to the panel, focus on "Watch the repair"');
    const e = await errors();
    ok(e.length === 0, `panel: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Journey: the unit model. Whole unit first, then the item; a marker tap flies there; the photo is on the model and swaps. */
async function unitModel() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await openReplay(page);
    const d = await replayOf(page, 'HL-19');
    let r = await room(page);
    await until(page, () => !!window.__hlUnit3d, null, 3000);
    const opening = await hook(page, () => window.__hlUnit3d.target());
    ok(r.model === 'unit' && r.view === 'unit' && !r.selected, `unit: it opens on the whole unit (${r.view}, ${r.selected || 'nothing picked'})`);
    ok(d && d.items.length >= 2 && Number(r.markers) === d.items.length, `unit: every item in the unit is a marker, as it is today (${r.markers} of ${d ? d.items.length : 0})`);
    ok((await count(page, '[data-testid="replay-whole"]')) === 0, 'unit: no "Whole unit" button while the whole unit shows');
    ok((await count(page, '.hl-roomlabel, [data-testid="replay-room"] .hl-u3d-tag:not(.hl-u3d-pin)')) === 0, 'unit: no room name labels on the model, the markers only');
    const pins = await page.evaluate(() => [...document.querySelectorAll("[data-testid^=unit-pin-]")].map((b) => `${b.tagName} ${b.textContent} ${b.getAttribute("aria-label")}`));
    ok(pins.length === d.items.length && pins.every((p) => /^BUTTON HL-\d+ HL-\d+ (open|being fixed|proven), /.test(p)), `unit: each marker is a button with its key and state in words (${pins.join("; ")})`);
    const flew = await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'item', null, 4000);
    ok(flew && (await room(page)).selected === 'HL-14' && (await inRoom(page, 'HL-14')), `unit: then the camera flies into the item's room (${(await room(page)).target})`);
    ok(Number((await room(page)).markers) === markersAt(d, 0), `unit: in the replay, a comeback not raised yet has no marker (${(await room(page)).markers})`);
    // The photo on the model: none before the first photo, then one per step photo, swapping as the replay moves.
    const firstPhoto = d.events.findIndex((e) => e.photoKey);
    const nextPhoto = d.events.findIndex((e, k) => k > firstPhoto && e.photoKey && e.photoKey !== d.events[firstPhoto].photoKey);
    ok(firstPhoto > 0 && nextPhoto > firstPhoto, `unit: the chain has photos at events ${firstPhoto} and ${nextPhoto}`);
    ok(!(await room(page)).photo, 'unit: no photo stands on the model before the first photo');
    await goTo(page, firstPhoto);
    const had = await until(page, () => !!document.querySelector('[data-testid="replay-room"]').dataset.photo, null, 4000);
    const first = (await room(page)).photo;
    ok(had && first, `unit: at a step with a photo, the photo stands on the model (${first})`);
    await goTo(page, nextPhoto);
    const swapped = await until(page, (a) => { const p = document.querySelector('[data-testid="replay-room"]').dataset.photo; return !!p && p !== a; }, first, 4000);
    ok(swapped, `unit: at the next photo step it swaps (${first} then ${(await room(page)).photo})`);
    const at = await hook(page, () => window.__hlUnit3d.photoAt());
    await page.mouse.click(at.x, at.y);
    const big = await until(page, () => !!document.querySelector('[data-testid="replay-photo-big"]'), null, 3000);
    ok(big, 'unit: a tap on the photo on the model opens it full size');
    if (big) await page.keyboard.press('Escape');
    // To the last event, where HL-19 has come back and has its marker.
    await page.locator('[data-testid="replay-slider"]').focus();
    await page.keyboard.press('End');
    // "Whole unit" flies back; a marker tap flies to that item and replays it.
    await page.getByTestId('replay-whole').click();
    const back = await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'unit', null, 3000);
    const c = await hook(page, () => window.__hlUnit3d.target());
    ok(back && Math.abs(c.x - opening.x) < 0.05 && Math.abs(c.z - opening.z) < 0.05, `unit: "Whole unit" flies back to the opening view (target ${c.x.toFixed(2)}, ${c.z.toFixed(2)} and ${opening.x.toFixed(2)}, ${opening.z.toFixed(2)})`);
    const m = await hook(page, (k) => window.__hlUnit3d.project(k), 'HL-19');
    await page.mouse.click(m.x, m.y);
    const zoomed = await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'item', null, 3000);
    ok(zoomed && (await room(page)).selected === 'HL-19' && (await inRoom(page, 'HL-19')), 'unit: a tap on HL-19\'s marker flies into its room');
    const back19 = d.events.findIndex((e) => e.issueKey === 'HL-19');
    ok((await idx(page)) === back19 && /Came back as HL-19/.test(await caption(page)), `unit: and the replay jumps to where HL-19 starts (${await idx(page)} of ${back19})`);
    const e = await errors();
    ok(e.length === 0, `unit: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Journey: Play runs HL-14 event to event, about 1.2 s each, the spot turns green at the sign-off and stays at the end. */
async function playToEnd() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-14'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await openReplay(page);
    const d = await replayOf(page, 'HL-14');
    const n = d ? d.events.length : 0;
    const signAt = d ? d.events.findIndex((e) => e.kind === 'signed' && e.issueKey === 'HL-14') : -1;
    ok(n > 10 && signAt > 0, `play: HL-14's chain has ${n} events with a sign-off at ${signAt}`);
    await page.getByTestId('replay-play').click();
    ok((await page.getByTestId('replay-play').getAttribute('aria-pressed')) === 'true' && (await text(page, '[data-testid="replay-play"]')) === 'Pause', 'play: Play turns into Pause while it plays');
    const t0 = Date.now();
    await until(page, () => Number(document.querySelector('[data-testid="replay"]').getAttribute('data-index')) >= 1, null, 3000);
    const t1 = Date.now();
    await until(page, () => Number(document.querySelector('[data-testid="replay"]').getAttribute('data-index')) >= 2, null, 3000);
    const step = Date.now() - t1;
    ok(step > 900 && step < 1700, `play: one event every ${step} ms (about 1200)`);
    ok(t1 - t0 < 1700, 'play: the first step comes within 1.2 s or so');
    const sawGreen = await until(page, (k) => {
      const r = document.querySelector('[data-testid="replay"]');
      return Number(r.getAttribute('data-index')) === k && r.getAttribute('data-state') === 'proven';
    }, signAt, (signAt + 3) * 1400);
    ok(sawGreen, 'play: the marker turns green at the sign-off');
    ok(/signed it off as proven\.$/.test(await caption(page)), `play: the sign-off caption says so ("${await caption(page)}")`);
    const ended = await until(page, (k) => Number(document.querySelector('[data-testid="replay"]').getAttribute('data-index')) === k, n - 1, (n - signAt + 3) * 1400);
    await page.waitForTimeout(1500);
    ok(ended && (await idx(page)) === n - 1, `play: it plays to the last event and stops there (${await idx(page)} of ${n - 1})`);
    ok((await text(page, '[data-testid="replay-play"]')) === 'Play again', 'play: at the end the button offers Play again');
    const e = await errors();
    ok(e.length === 0, `play: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Journey: HL-19 plays HL-14 to green, then "Came back as HL-19" turns the spot red again. */
async function comeback() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await openReplay(page);
    const d = await replayOf(page, 'HL-19');
    const back = d ? d.events.findIndex((e) => e.kind === 'came_back') : -1;
    ok(back > 0 && d.events[back - 1].state === 'proven', `comeback: HL-14 is proven just before it comes back (event ${back})`);
    await goTo(page, back - 1);
    ok((await stateOf(page)) === 'proven', 'comeback: the marker is green before the comeback');
    await page.keyboard.press('ArrowRight');
    ok((await idx(page)) === back && (await stateOf(page)) === 'open', `comeback: one step on, the marker is red again (${await stateOf(page)})`);
    ok(/Came back as HL-19/.test(await caption(page)) && /HL-19 open/.test(await text(page, '[data-testid="replay-state"]')), `comeback: the caption says it came back as HL-19 ("${await caption(page)}")`);
    await page.keyboard.press('End');
    ok((await stateOf(page)) === 'fixing' && /HL-19 being fixed/.test(await text(page, '[data-testid="replay-state"]')), 'comeback: the last event shows HL-19 being fixed, in amber');
    const labels = d ? d.events.map((e) => e.label) : [];
    ok(labels.every((l) => !BANNED.test(l) && l.split(' ').length > 2), 'comeback: every caption is a whole sentence with no banned marks');
    const e = await errors();
    ok(e.length === 0, `comeback: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * Edge (live 15 Dec, HL-50): no black block over the room while a comeback plays. On the comeback the photo board
 * moved before the camera, and its solid ink back showed for a few frames. Every drawn frame is read and its share
 * of near-black pixels compared with the first frame's.
 */
async function noBlackFrame() {
  const { context, page } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await openReplay(page);
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const cv = document.querySelector('[data-testid="replay-room"] canvas');
      const off = document.createElement('canvas');
      off.width = 96;
      off.height = 60;
      const g = off.getContext('2d', { willReadFrequently: true });
      window.__frames = [];
      // Queued after the model's own frame, so the drawing buffer still holds what was just drawn.
      const tick = () => {
        g.clearRect(0, 0, 96, 60);
        g.drawImage(cv, 0, 0, 96, 60);
        const p = g.getImageData(0, 0, 96, 60).data;
        let dark = 0;
        let blank = 0;
        for (let i = 0; i < p.length; i += 4) {
          if (p[i + 3] < 10) blank++;
          else if (0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2] < 45) dark++;
        }
        window.__frames.push({ at: Number(document.querySelector('[data-testid="replay"]').getAttribute('data-index')), dark: dark / 5760, blank: blank / 5760 });
        if (!window.__framesStop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByTestId('replay-play').click();
    await until(page, () => document.querySelector('[data-testid="replay-play"]').textContent === 'Play again', null, 40000);
    await page.waitForTimeout(1500);
    const f = await page.evaluate(() => {
      window.__framesStop = true;
      return window.__frames;
    });
    const base = f.length ? f[0].dark : 1;
    const worst = f.reduce((a, x) => (x.dark > a.dark ? x : a), { dark: 0, at: -1 });
    ok(f.length > 100 && f.every((x) => x.blank < 0.5), `frames: ${f.length} frames read from the room while HL-19 played`);
    ok(worst.dark - base < 0.08, `frames: no large near-black block over the room (first ${(base * 100).toFixed(1)}%, worst ${(worst.dark * 100).toFixed(1)}% at event ${worst.at})`);
  } finally {
    await context.close();
  }
}

/** Journey (live 15 Dec): after Reset in batches, as the Admin page runs it, HL-14 replays every step and HL-19 comes back after the sign-off. */
async function afterReset() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    let from = 0;
    for (let guard = 0; guard < 40; guard++) {
      const r = await call(page, 'resetDemo', { from, count: 5 });
      ok(r.ok, `reset: batch from ${from} ran (${r.ok ? '' : r.error.message})`);
      if (!r.ok || r.data.next === undefined) break;
      from = r.data.next;
    }
    await call(page, 'setActingRole', { role: 'qa' });
    const d = await replayOf(page, 'HL-19');
    const steps = d ? d.events.filter((e) => e.issueKey === 'HL-14' && e.kind === 'step_recorded').length : 0;
    ok(steps === 8, `reset: HL-14 replays all 8 recorded steps (${steps})`);
    ok(d && ['cause', 'plan_approved', 'witnessed', 'signed'].every((k) => d.events.some((e) => e.issueKey === 'HL-14' && e.kind === k)), 'reset: cause, plan, witness and sign-off are on the timeline');
    const back = d ? d.events.findIndex((e) => e.kind === 'came_back') : -1;
    ok(back > 0 && d.events[back - 1].state === 'proven', `reset: proven, then came back as HL-19 (event ${back})`);
    await page.reload();
    await page.locator('[data-testid="chain"]').waitFor();
    await openReplay(page);
    ok(!(await page.getByTestId('replay-play').isDisabled()), 'reset: Play is on (more than one event)');
    const e = await errors();
    ok(e.length === 0, `reset: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Journey: the VP view's key opens the item's trail; the replay opens from there. */
async function fromVpTrail() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { name: 'vp' });
  try {
    await page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-key-HL-19"]').click();
    await page.locator('.hl-drawer [data-testid="trail-block"]').waitFor();
    ok((await count(page, '.hl-drawer [data-testid="trail-block"] [data-testid="replay-open"]')) === 1, 'vp: the trail the VP opened offers "Watch the repair"');
    await openReplay(page, 'replay-open', '.hl-drawer [data-testid="trail-block"]');
    ok((await count(page, R)) === 1 && /Watch the repair of HL-19/.test(await text(page, `${R} h3`)), 'vp: the replay of HL-19 opens from the trail, over the page');
    const e = await errors();
    ok(e.length === 0, `vp: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Journey: the crew portal plays its own item, read only: no decision or record button inside the replay. */
async function crewPortal() {
  const q = '?mock&reset&view=portal&request=DCP-7&snag=HL-19&role=contractor&company=AquaSeal%20Contractors';
  const { context, page, errors } = await openPage(browser, q, '[data-testid="portal-step"]', { width: 390, height: 844, name: 'portal' });
  try {
    await openReplay(page, 'replay-open', '[data-testid="portal-step"]');
    ok((await count(page, R)) === 1 && /HL-19/.test(await text(page, `${R} h3`)), 'portal: the crew opens the replay of its own item');
    const buttons = await page.evaluate(() => [...document.querySelectorAll('[data-testid="replay"] button')].map((b) => b.getAttribute('data-testid') || b.textContent.trim()));
    ok(buttons.every((b) => /replay-(close|play|photo|whole)|^HL-/.test(b) || b.length > 12), `portal: read only, only play, close and the photo (${buttons.join(', ')})`);
    const other = await call(page, 'portalReplay', { requestKey: 'DCP-404' });
    ok(!other.ok, 'portal: a request not linked to its item reads nothing');
    const e = await errors();
    ok(e.length === 0, `portal: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Journey: the owner of the unit sees the replay in the item's history, with roles and never names. */
async function ownerRoles() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-13-1302', '[data-testid="tenant-home"]', { width: 390, height: 844, name: 'owner' });
  try {
    await page.locator('[data-testid="tsnag-HL-19"] .hl-ps-more').click();
    await openReplay(page, 'replay-open', '[data-testid="tsnag-HL-19"]');
    const d = await replayOf(page, 'HL-19');
    ok(!!d && d.events.length > 5, 'owner: the owner reads the replay of their own item');
    ok(d && !NAMES.test(JSON.stringify(d)), 'owner: no person is named anywhere in the replay');
    ok(d && d.events.every((e) => e.crew === undefined && e.name === undefined && e.reading === undefined), 'owner: no step names, readings or crew claims');
    for (let k = 0; k < 6; k++) {
      await goTo(page, k * 3);
      ok(!NAMES.test(await caption(page)), `owner: caption ${k * 3} uses roles ("${await caption(page)}")`);
    }
    const mine = await call(page, 'getItemReplay', { issueKey: 'HL-10' });
    ok(!mine.ok, 'owner: another home\'s item is refused');
    const e = await errors();
    ok(e.length === 0, `owner: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edge: reduced motion. No playback; the button steps one event per press. */
async function reducedMotion() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(REST_OPEN);
  const page = await context.newPage();
  try {
    await page.goto(BASE + PANEL('HL-19'), { waitUntil: 'load' });
    await page.locator('[data-testid="chain"]').waitFor();
    await openReplay(page);
    ok((await text(page, '[data-testid="replay-play"]')) === 'Next event', `reduced: the button reads Next event (${await text(page, '[data-testid="replay-play"]')})`);
    await page.getByTestId('replay-play').click();
    await page.waitForTimeout(2600);
    ok((await idx(page)) === 1, `reduced: one press moves one event and nothing plays on (${await idx(page)})`);
    await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'item', null, 4000);
    await page.getByTestId('replay-whole').click();
    await page.waitForTimeout(60);
    ok((await room(page)).view === 'unit', `reduced: "Whole unit" cuts back with no flight (${(await room(page)).view})`);
    const m = await page.evaluate(() => window.__hlUnit3d.project('HL-14'));
    await page.mouse.click(m.x, m.y);
    await page.waitForTimeout(60);
    ok((await room(page)).view === 'item', `reduced: a marker tap cuts to the item (${(await room(page)).view})`);
  } finally {
    await context.close();
  }
}

/** Edge: the keyboard alone. Arrows step, Space plays and pauses, Escape closes and gives focus back. */
async function keyboard() {
  const { context, page } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.locator('[data-testid="fold"] > [data-testid="replay-open"]').focus();
    await page.keyboard.press('Enter');
    await until(page, () => !!document.querySelector('[data-testid="replay-slider"]'), null, 15000);
    await page.locator('[data-testid="replay-slider"]').focus();
    await timed('replay-step', () => page.keyboard.press('ArrowRight'), () => until(page, () => document.querySelector('[data-testid="replay"]').getAttribute('data-index') === '1', null, 2000));
    ok((await idx(page)) === 1, 'keys: ArrowRight moves one event');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    ok((await idx(page)) === 1, 'keys: ArrowLeft moves one back');
    const live = await page.evaluate(() => document.querySelector('[data-testid="replay-caption"]').getAttribute('aria-live'));
    ok(live === 'polite', 'keys: the caption is read out as it changes (aria-live polite)');
    const vt = await page.locator('[data-testid="replay-slider"]').getAttribute('aria-valuetext');
    ok(/\. /.test(vt || ''), `keys: the slider says the caption as its value ("${vt}")`);
    await page.keyboard.press(' ');
    ok((await page.getByTestId('replay-play').getAttribute('aria-pressed')) === 'true', 'keys: Space on the slider plays');
    await page.keyboard.press(' ');
    ok((await page.getByTestId('replay-play').getAttribute('aria-pressed')) === 'false', 'keys: Space again pauses');
    await page.keyboard.press('Escape');
    const back = await until(page, () => !document.querySelector('[data-testid="replay"]') && document.activeElement?.getAttribute('data-testid') === 'replay-open', null, 2000);
    ok(back, 'keys: Escape closes the replay and focus is back on its button');
  } finally {
    await context.close();
  }
}

/** Edge: no WebGL. The same events as a list, the current one marked, and no canvas. */
async function noWebgl() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(REST_OPEN);
  await context.addInitScript(`(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); }; })()`);
  const page = await context.newPage();
  try {
    await page.goto(BASE + PANEL('HL-19'), { waitUntil: 'load' });
    await page.locator('[data-testid="chain"]').waitFor();
    await openReplay(page);
    const d = await replayOf(page, 'HL-19');
    ok((await count(page, '[data-testid="replay-list"] li')) === (d ? d.events.length : -1), 'no WebGL: every event is in the list');
    ok((await count(page, `${R} canvas`)) === 0 && (await threeLoaded(page)) === 0, 'no WebGL: no canvas and no three.js loaded');
    await goTo(page, 4);
    ok((await count(page, '[data-testid="replay-list"] li.picked')) === 1 && (await page.evaluate(() => [...document.querySelectorAll('[data-testid="replay-list"] li')].findIndex((l) => l.classList.contains('picked')))) === 4, 'no WebGL: the slider marks the current event in the list');
  } finally {
    await context.close();
  }
}

/** Edge: a 390 px phone. The room fits, nothing scrolls sideways, the button is big enough to tap. */
async function phone() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { width: 390, height: 844, name: 'panel-390' });
  try {
    await openReplay(page);
    ok((await count(page, `${R} canvas`)) === 1, '390: the room in 3D is drawn on a phone');
    const full = await page.locator('[data-testid="replay-view"]').boundingBox();
    ok(full && Math.round(full.width) === 390 && full.x === 0 && full.y === 0, `390: the replay is full screen (${full ? `${Math.round(full.width)} px at ${full.x},${full.y}` : 'none'})`);
    const fit = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="replay-room"] canvas').getBoundingClientRect();
      const p = window.__hlUnit3d.project('HL-14');
      return document.querySelector('[data-testid="replay-room"]').dataset.view === 'unit' && p.x > c.left && p.x < c.right && p.y > c.top && p.y < c.bottom;
    });
    ok(fit, '390: the whole unit fits with its marker on screen');
    const m = await page.evaluate(() => window.__hlUnit3d.project('HL-14'));
    await page.mouse.click(m.x, m.y);
    const zoomed = await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'item', null, 3000);
    ok(zoomed && (await inRoom(page, 'HL-14')), '390: a tap on the marker flies into the room');
    const whole = await page.locator('[data-testid="replay-whole"]').boundingBox();
    ok(whole && whole.height >= 44, `390: "Whole unit" is at least 44 px tall (${whole ? Math.round(whole.height) : 0})`);
    const s = await sideways(page);
    ok(s.scroll <= 0, `390: nothing scrolls sideways (${s.scroll} px${s.wide.length ? `: ${s.wide.join(', ')}` : ''})`);
    const play = await page.locator('[data-testid="replay-play"]').boundingBox();
    ok(play && play.height >= 44, `390: Play is at least 44 px tall (${play ? Math.round(play.height) : 0})`);
    await page.getByTestId('replay-play').click();
    const before = (await shiftSoFar(page)).total;
    await page.waitForTimeout(6200);
    const after = await shiftSoFar(page);
    ok(after.total - before < 0.0001, `390: no layout shift while five captions play (${(after.total - before).toFixed(4)}${after.big ? `: ${after.big}` : ''})`);
    const e = await errors();
    ok(e.length === 0, `390: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edge: no layout shift from opening to playing a few events; the stage, caption and slider keep their places. */
async function noShift() {
  const { context, page } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.waitForTimeout(1500);
    const before = (await shiftSoFar(page)).total;
    await openReplay(page);
    const top = () => page.evaluate(() => document.querySelector('[data-testid="replay-slider"]').getBoundingClientRect().top);
    // Play first (the click scrolls it into view), then watch the slider while four captions change.
    await page.getByTestId('replay-play').click();
    const t1 = await top();
    await page.waitForTimeout(5200);
    const t2 = await top();
    const after = await shiftSoFar(page);
    ok(after.total - before < 0.0001, `CLS: no layout shift while the replay opens and plays (${(after.total - before).toFixed(4)}${after.big ? `: ${after.big}` : ''})`);
    ok(Math.abs(t2 - t1) < 1, `CLS: the slider stays put while the captions change (${t1} then ${t2})`);
  } finally {
    await context.close();
  }
}

/** Edge: three.js is not loaded until a replay opens, opens within 3 s at 4x CPU, and is freed on close. */
async function timing() {
  const { context, page } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.waitForTimeout(1000);
    ok((await threeLoaded(page)) === 0, `lazy: no three.js or room code before the replay opens (${await threeLoaded(page)})`);
    await page.throttleCPU({ rate: 4 });
    const ms = await openReplay(page, 'replay-open-4x');
    ok(ms < 3000, `lazy: opens in ${ms} ms with the CPU 4 times slower (budget 3000)`);
    ok((await threeLoaded(page)) > 0, 'lazy: the room code loads once the replay opens');
    await page.throttleCPU({ rate: 1 });
    await page.getByTestId('replay-close').click();
    ok((await count(page, 'canvas')) === 0 && (await count(page, R)) === 0, 'close: the room and its canvas are gone after Close');
    await openReplay(page);
    ok((await count(page, `${R} canvas:not([data-testid="replay-wall"] canvas)`)) === 1, 'close: it opens again after closing');
  } finally {
    await context.close();
  }
}

/**
 * Live 16 Dec (HL-37 in the Jira panel): the view was a gray blur, the camera too close. For each seeded unit type (HL-10
 * in a Type B unit, HL-19 in a Type A) at the Jira panel's width and at 1440: the first frame and the item's frame
 * are not one flat shade (the spread of brightness, the share of the most common shade), the canvas draws at the size
 * it is shown, and the first frame shows the unit with the item's marker on it.
 */
async function frames() {
  for (const [key, width, height] of [['HL-10', 470, 780], ['HL-19', 470, 780], ['HL-10', 1440, 900], ['HL-19', 1440, 900]]) {
    const { context, page, errors } = await openPage(browser, PANEL(key), '[data-testid="chain"]', { name: 'panel', width, height });
    const at = `${key} at ${width}`;
    try {
      await openReplay(page);
      await until(page, () => !!window.__hlUnit3d, null, 3000);
      const look = async (name) => {
        const f = await hook(page, () => window.__hlUnit3d.frame());
        ok(f.sd > 15 && f.flat < 0.8, `frames: ${name} at ${at} is not a flat gray (spread ${f.sd.toFixed(1)}, most common shade ${(f.flat * 100).toFixed(0)}%)`);
        ok(f.buffer[0] >= f.css[0] * 0.9 && f.buffer[1] >= f.css[1] * 0.9, `frames: ${name} at ${at} draws at its shown size (${f.buffer.join('x')} for ${f.css.map(Math.round).join('x')})`);
      };
      await look('the first frame');
      const r = await room(page);
      const box = await page.locator('[data-testid="replay-room"]').boundingBox();
      const pin = await hook(page, (k) => window.__hlUnit3d.project(k), key);
      ok(r.view === 'unit' && pin && box && pin.x > box.x && pin.x < box.x + box.width && pin.y > box.y && pin.y < box.y + box.height, `frames: the first frame at ${at} is the whole unit with ${key}'s marker on it (${r.view})`);
      await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'item', null, 6000);
      await look('the item view');
      const e = await errors();
      ok(e.length === 0, `frames: no console errors at ${at} (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/**
 * Visual pass 21 Dec, lane C: the wall taken apart beside the room. Each step's panel slides into the wall as the replay
 * plays it; a critical step waits for its video check. Without WebGL the same wall is the drawing in section.
 */
async function wallLayers() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await openReplay(page, 'replay-open', '[data-testid="fold"] >');
    await page.locator('[data-testid="replay-wall"]').waitFor({ timeout: 10000 });
    const at = () => page.evaluate(() => { const w = document.querySelector('[data-testid="replay-wall"]'); return { mode: w.dataset.mode, current: w.dataset.current, proven: w.dataset.proven, canvas: !!w.querySelector('canvas') }; });
    const d = await replayOf(page, 'HL-19');
    const k5 = d.events.findIndex((e) => e.issueKey === 'HL-19' && e.kind === 'step_recorded' && e.stepNo === 5);
    await goTo(page, k5);
    const before = await at();
    await goTo(page, k5 + 1);
    const after = await at();
    ok(before.mode === '3d' && before.canvas, `wall: the panels are drawn in 3D beside the room (${JSON.stringify(before)})`);
    ok(before.current === '5' && before.proven === '1,2,3,4' && after.proven === '1,2,3,4,5' && after.current === '6', `wall: step 5 waits for its video check, then slides in (${before.proven} to ${after.proven})`);
    const e = await errors();
    ok(e.length === 0, `wall: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
  // No WebGL: the drawing in section stands in, with the same state.
  const context2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context2.addInitScript(REST_OPEN);
  await context2.addInitScript(`(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); }; })()`);
  const page2 = await context2.newPage();
  try {
    await page2.goto(BASE + PANEL('HL-19'), { waitUntil: 'load' });
    await page2.locator('[data-testid="chain"]').waitFor();
    await openReplay(page2);
    ok(await until(page2, () => !!document.querySelector('[data-testid="replay-wall"] [data-testid="wall-section"]')), 'wall: without WebGL the wall is the drawing in section');
  } finally {
    await context2.close();
  }
}

const GROUPS = { wallLayers, frames, fromPanel, unitModel, playToEnd, comeback, noBlackFrame, afterReset, fromVpTrail, crewPortal, ownerRoles, reducedMotion, keyboard, noWebgl, phone, noShift, timing };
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
