// "Watch the repair": the 3D replay of one punch item over time. Journeys (panel, play to the end, the HL-14 to HL-19
// comeback, the VP trail, the crew portal, the owner) and edges (reduced motion, keyboard, no WebGL, 390 px, layout
// shift, timing, three.js only once opened, the scene freed on close). Run: k6 run e2e/k6/replay.js
// (HL_ONLY=keyboard runs one group).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, text, count, ok, until, call, shiftSoFar, sideways } from './lib.js';

const ACTIONS = ['replay-open', 'replay-open-4x', 'replay-step'];
const t = thresholds(ACTIONS);
// The opening budgets are the feature's own: 1.5 s on the mock at 1440, 3 s with the CPU slowed 4 times.
t['action_ms{action:replay-open}'] = ['max<1500'];
t['action_ms{action:replay-open-4x}'] = ['max<3000'];
delete t.browser_web_vital_lcp;
export const options = { scenarios: { replay: browserScenario({ maxDuration: '15m' }) }, thresholds: t };

const R = '[data-testid="replay"]';
const PANEL = (key, role = 'qa') => `?mock&reset&view=panel&issue=${key}&role=${role}`;
const NAMES = /Paula|Ray Kim|Megan|Aaron|Nash|Shaw|Price/;
const BANNED = /[–—·]|\breal\b/i;
const errs = (page) => page.evaluate(() => window.__errs);
const idx = (page) => page.evaluate(() => Number(document.querySelector('[data-testid="replay"]')?.getAttribute('data-index') ?? -1));
const stateOf = (page) => page.evaluate(() => document.querySelector('[data-testid="replay"]')?.getAttribute('data-state'));
const caption = (page) => text(page, '[data-testid="replay-caption"] .text');
const threeLoaded = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /Replay3D|Dollhouse|\/three(\.|\/|_)|deps\/three/.test(u)).length);
const replayOf = async (page, key) => {
  const r = await call(page, 'getItemReplay', { issueKey: key });
  return r.ok ? r.data : null;
};

/** Opens the replay from the first "Watch the repair" under `scope` and waits for the room (or the list). */
async function openReplay(page, name = 'replay-open', scope = '') {
  return timed(name, () => page.locator(`${scope} [data-testid="replay-open"]`.trim()).first().click(), () => until(page, () => !!document.querySelector('[data-testid="replay-room"] canvas, [data-testid="replay-list"]'), null, 15000));
}
/** Moves the slider to event k with the keyboard, the way a person would. */
async function goTo(page, k) {
  await page.locator('[data-testid="replay-slider"]').focus();
  await page.keyboard.press('Home');
  for (let n = 0; n < k; n++) await page.keyboard.press('ArrowRight');
}

/** Journey: from the item panel, one secondary button under the job card opens the room, the spot red at the start. */
async function fromPanel() {
  const { context, page, errors } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    const btn = page.locator('[data-testid="chain"] > [data-testid="replay-open"]');
    ok((await btn.count()) === 1 && (await btn.innerText()).trim() === 'Watch the repair', 'panel: one "Watch the repair" button sits in the panel');
    ok(!(await btn.getAttribute('class')).includes('primary'), 'panel: the button is secondary, never the primary action');
    const ms = await openReplay(page, 'replay-open', '[data-testid="chain"] >');
    ok(ms < 1500, `panel: the replay opens in ${ms} ms (budget 1500 ms at 1440 px)`);
    ok((await count(page, `${R} [data-testid="replay-room"] canvas`)) === 1, 'panel: the room in 3D is drawn in the replay');
    ok((await stateOf(page)) === 'open' && /HL-14 open/.test(await text(page, '[data-testid="replay-state"]')), `panel: the first event shows the spot as open, in words (${await text(page, '[data-testid="replay-state"]')})`);
    ok(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M\. .+ reported it in the Bath\.$/.test(await caption(page)), `panel: the caption is the date and one sentence ("${await caption(page)}")`);
    ok((await count(page, '[data-testid="replay-sample"]')) === 1, 'panel: a sample room says it is a sample, not a scan of this home');
    const box = await page.locator(R).boundingBox();
    const panel = await page.locator('[data-testid="chain"]').boundingBox();
    ok(box && panel && Math.abs(box.width - panel.width) < 2, `panel: the replay is full width of the panel (${box ? Math.round(box.width) : 0} of ${panel ? Math.round(panel.width) : 0} px)`);
    const e = await errors();
    ok(e.length === 0, `panel: no console errors (${e.join(' | ')})`);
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

/** Journey: the VP view's key opens the item's trail; the replay opens from there. */
async function fromVpTrail() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=vp', '[data-testid="vp-strip"]', { name: 'vp' });
  try {
    await page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-key-HL-19"]').click();
    await page.locator('.hl-drawer [data-testid="trail-block"]').waitFor();
    ok((await count(page, '.hl-drawer [data-testid="trail-block"] [data-testid="replay-open"]')) === 1, 'vp: the trail the VP opened offers "Watch the repair"');
    await openReplay(page, 'replay-open', '.hl-drawer [data-testid="trail-block"]');
    ok((await count(page, `.hl-drawer [data-testid="trail-block"] ${R}`)) === 1 && /Watch the repair of HL-19/.test(await text(page, `.hl-drawer ${R} h3`)), 'vp: the replay of HL-19 opens inside the trail');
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
    ok(buttons.every((b) => /replay-(close|play|photo)|^HL-/.test(b) || b.length > 12), `portal: read only, only play, close and the photo (${buttons.join(', ')})`);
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
  const page = await context.newPage();
  try {
    await page.goto(BASE + PANEL('HL-19'), { waitUntil: 'load' });
    await page.locator('[data-testid="chain"]').waitFor();
    await openReplay(page);
    ok((await text(page, '[data-testid="replay-play"]')) === 'Next event', `reduced: the button reads Next event (${await text(page, '[data-testid="replay-play"]')})`);
    await page.getByTestId('replay-play').click();
    await page.waitForTimeout(2600);
    ok((await idx(page)) === 1, `reduced: one press moves one event and nothing plays on (${await idx(page)})`);
  } finally {
    await context.close();
  }
}

/** Edge: the keyboard alone. Arrows step, Space plays and pauses, Escape closes and gives focus back. */
async function keyboard() {
  const { context, page } = await openPage(browser, PANEL('HL-19'), '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.locator('[data-testid="chain"] > [data-testid="replay-open"]').focus();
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
    ok((await count(page, `${R} canvas`)) === 1, 'close: it opens again after closing');
  } finally {
    await context.close();
  }
}

const GROUPS = { fromPanel, playToEnd, comeback, fromVpTrail, crewPortal, ownerRoles, reducedMotion, keyboard, noWebgl, phone, noShift, timing };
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
