// The dashboard is the 3D tower. Each unit is one of four colors by the rule in src/core/unitTone.ts (white no issues,
// green all fixed, yellow some left, red many open); hover or focus shows one line, a click opens the unit, the ticket
// lists sit behind a List switch that is remembered.
// Journeys: opens on the tower, colors match the rule for the seeded units, the hover line, click opens the unit, List,
// contractor and owner. Edges: reduced motion grid, 390 px, keyboard focus on units, no layout shift, and the
// open budget (1.5 s at 1440, 3 s with a 4x slower CPU).
// The tower is the landing on every new visit; a unit card on a floor slice flies into the whole unit in 3D with its
// items pinned, picking one moves the camera to it and shows its card, Flat plan keeps tap to raise; one dot rule in
// the side list and on the tags; no room name labels and no site around the tower.
// Run: k6 run e2e/k6/tower-dashboard.js (HL_ONLY=<name> runs one). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { Trend } from 'k6/metrics';
import { BASE, REST_OPEN, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, asRole, shiftSoFar, sideways } from './lib.js';

const towerOpenMs = new Trend('tower_open_ms', true);
const ACTIONS = ['tower-open-unit', 'tower-key-open', 'list-toggle', 'grid-open-unit'];
const t = thresholds(ACTIONS);
t['tower_open_ms{at:1440}'] = ['max<1500'];
t['tower_open_ms{at:cpu4x}'] = ['max<3000'];
export const options = { scenarios: { tower: browserScenario({ maxDuration: '8m' }) }, thresholds: t };

const HOME = '?mock&reset';
const READY = '[data-testid="dashboard"][data-view="tower"]';
// A unit opened from the tower: the whole unit as a model (UnitView), a marker for every item.
const UV = '[data-testid="unit-view"] [data-testid="replay"]';
const CANVAS = '[data-testid="tower-canvas"] canvas';
const errs = (page) => page.evaluate(() => window.__errs);
// The scene's four unit colors, read from the page's --scene tokens (styles/tokens.css) at run time: no hex pinned here.
const sceneColors = (page) => page.evaluate(() => {
  const css = getComputedStyle(document.documentElement);
  const v = (n) => css.getPropertyValue(`--scene-${n}`).trim().toUpperCase();
  return { many: v('open'), some: v('fixing'), fixed: v('verified'), clear: v('clear') };
});
// The seeded demo, by the rule: one red (an open hazard), three green, 18 yellow, the rest white.
const SEEDED = { many: ['A-02-0201'], fixed: ['A-03-0302', 'A-05-0504', 'A-20-2004'], some: ['A-12-1204', 'A-15-1503', 'A-13-1302', 'A-07-0701'], clear: ['A-01-0101', 'A-12-1203'] };
const SEEDED_COUNTS = { many: 1, some: 18, fixed: 3, clear: 58 };

/** The rule, written again here from its words (not imported), as the oracle for every seeded unit. */
const DONE = ['signed', 'closed', 'no_defect'];
const OPEN = ['raised', 'rca_recorded', 'rca_confirmed'];
const HAZARD = /\b(spark(s|ed|ing)?|burn(ing|t|ed)?( smell)?|scorch(ed|ing)?|smell(s)? of (gas|burning|smoke)|gas (leak|smell)|smoke(?! (alarm|detector))|smoking)\b/i;
function rule(snags) {
  const items = snags.filter((s) => s.triage !== 'rejected');
  const open = items.filter((s) => !DONE.includes(s.state) && (OPEN.includes(s.state) || s.comeback));
  const proven = items.filter((s) => DONE.includes(s.state)).length;
  if (!items.length) return 'clear';
  if (proven === items.length) return 'fixed';
  const urgent = open.some((s) => s.urgent || (/\b(water|wet|leak(s|ing)?|drip(s|ping)?|flood(ed|ing)?)\b/i.test(s.rawText) && /\b(outlet|socket|switch|light( fitting| fixture)?|lamp|breaker|fuse|wiring|wires?|electric(al)?|power)\b/i.test(s.rawText)) || HAZARD.test(s.rawText));
  return open.length >= 3 || urgent ? 'many' : 'some';
}

async function towerUp(page) {
  await page.locator(READY).waitFor({ state: 'visible', timeout: 15000 });
  return until(page, () => !!document.querySelector('[data-testid="tower-canvas"] canvas'), null, 15000);
}

/** 1. QA opens the dashboard on the tower: no ticket list on screen, a List switch, the legend with four counts. */
async function opensOnTower() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    ok(await towerUp(page), 'the dashboard opens on the 3D tower');
    ok((await count(page, '[data-testid="approvals"], [data-testid="dash-panel"], [data-testid="unit-results"]')) === 0, 'no ticket list or unit table on the tower dashboard');
    // The lists sit behind one text button in the title block that says how many wait on you (DESIGN_SPEC 4).
    const seeAll = (await text(page, '[data-testid="view-list"]')).trim();
    ok(/^(Open as a list|See the lists)$/.test(seeAll), `one text button opens the lists ("${seeAll}")`);
    // The tower opens turned to the unit with the most left to do (wave 2B), so the one red unit never faces away.
    const red = await page.evaluate(() => document.querySelector('[data-testid^="key-"][data-tone="many"]')?.dataset.key ?? null);
    await page.waitForTimeout(1500);
    const turned = await page.evaluate(async (id) => {
      const { turnToFace } = window.__hlTone;
      let y = null;
      window.__hlTower3d.traverse((o) => { if (y === null && o.type === 'Group' && Math.abs(o.rotation.y) > 0.001) y = o.rotation.y; });
      const want = turnToFace(id);
      return { y, want, off: y === null || want === undefined ? 9 : Math.abs(Math.atan2(Math.sin(y - want), Math.cos(y - want))) };
    }, red);
    ok(!!red && turned.off < 0.5, `the tower opens with the red unit (${red}) turned to the camera (turn ${Number(turned.y).toFixed(2)}, wanted ${Number(turned.want).toFixed(2)})`);
    const lensRow = await page.evaluate(() => [...document.querySelectorAll('[data-testid="lenses"] button')].map((b) => b.textContent.trim()).join(' '));
    ok((await page.getByTestId('lens-items').getAttribute('aria-pressed')) === 'true' && lensRow === 'Items Money Rework Rules Agents Schedule Crew Contractors Owners', `one row of lenses along the stage, Items pressed (${lensRow})`);
    // The re-walk in one sentence, from the same items the tower colors (PunchWalk's "7 signed off, 2 still open").
    const rewalk = (await text(page, '[data-testid="rewalk-line"]')).trim();
    const nums = /^(\d+) proven, (\d+) still open, (\d+) needs? a look\.$/.exec(rewalk);
    const plan = await call(page, 'getPlanView', {});
    const items = plan.ok ? plan.data.units.filter((u) => u.typeId !== 'common' && u.floor >= 1).flatMap((u) => u.snags).filter((s) => s.triage !== 'rejected').length : -1;
    ok(!!nums && Number(nums[1]) + Number(nums[2]) + Number(nums[3]) === items,`one re-walk sentence in the title block adds up to every item ("${rewalk}", ${items} items)`);
    ok(!/[–—·!]/.test(rewalk), 'the re-walk sentence has no dashes, middle dots or exclamation marks');
    const legend = (await text(page, '[data-testid="tone-legend"]')).replace(/\s+/g, ' ');
    ok(/Needs attention \d+ In progress \d+ All fixed \d+ No punch items \d+/.test(legend), `the legend names the four colors with counts ("${legend}")`);
    const e = await errs(page);
    ok(e.length === 0, `tower dashboard: no page errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. Every seeded unit is drawn in the color the rule gives, the legend counts agree, and known units are as seeded. */
async function colorsMatchRule() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    await towerUp(page);
    const COLOR = await sceneColors(page);
    const drawn = JSON.parse((await page.locator('[data-testid="tower-canvas"]').getAttribute('data-colors')) || '{}');
    const plan = await call(page, 'getPlanView', {});
    const units = plan.data.units.filter((u) => u.typeId !== 'common' && u.floor >= 1);
    const wrong = units.filter((u) => drawn[u.unitId] !== COLOR[rule(u.snags)]).map((u) => `${u.unitId} drawn ${drawn[u.unitId]}, rule ${rule(u.snags)}`);
    ok(units.length === 80 && wrong.length === 0, `all ${units.length} units are drawn in the rule's color (${wrong.slice(0, 4).join('; ') || 'none wrong'})`);
    for (const [tone, ids] of Object.entries(SEEDED)) {
      const off = ids.filter((id) => drawn[id] !== COLOR[tone]);
      ok(off.length === 0, `seeded ${tone} units are ${COLOR[tone]} (${ids.join(', ')}; off: ${off.join(', ') || 'none'})`);
    }
    for (const [tone, n] of Object.entries(SEEDED_COUNTS)) {
      const shown = Number(await page.locator(`[data-testid="tone-count-${tone}"]`).getAttribute('data-n'));
      ok(shown === n, `legend: ${n} ${tone} units in the seeded demo (shows ${shown})`);
    }
  } finally {
    await context.close();
  }
}

/** 3. Hover a unit: one line "Unit 1503: 1 open, 1 waiting on you". 4. Click opens the unit. */
async function hoverAndOpen() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    await towerUp(page);
    await page.waitForTimeout(800);
    // The mouse over the middle of the canvas is over the tower: a unit there shows its line.
    const box = await page.locator('[data-testid="tower-canvas"]').boundingBox();
    let line = '';
    for (const dy of [0, 40, -40, 80, -80]) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy);
      if (await until(page, () => !!document.querySelector('[data-testid="hover-card"]'), null, 1500)) {
        line = (await text(page, '[data-testid="hover-card"]')).trim();
        break;
      }
    }
    ok(/^Unit \d{4}: (\d+ (open|being fixed|proven|waiting on you)(, )?)+$|^Unit \d{4}: no punch items$/.test(line), `mouse hover shows one line for the unit ("${line}")`);
    // A unit with no item stays on Building (spec 7): the unit stage opens, the model only for a unit with items.
    await timed('tower-open-unit', () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2), visible(page, '[data-testid="unit-view"]'));
    ok(true, 'a click on a unit opens the whole unit view');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    // Unit 1302 by its key: the whole unit, nothing picked, one marker for each of its punch items.
    const plan = await call(page, 'getPlanView', {});
    const items = plan.data.units.find((u) => u.unitId === 'A-13-1302').snags.filter((x) => x.triage !== 'rejected').map((x) => x.issueKey).sort();
    await page.evaluate(() => document.querySelector('[data-testid="key-A-13-1302"]').focus());
    await page.keyboard.press('Enter');
    await page.locator(UV).waitFor({ timeout: 15000 });
    await until(page, (n) => document.querySelectorAll('[data-testid="unit-view"] [data-testid^="unit-pin-"]').length >= n, items.length, 15000);
    const shown = await page.evaluate(() => ({ mode: document.querySelector('[data-testid="replay"]').dataset.mode, title: document.querySelector('#hl-replay-h').textContent, pins: [...document.querySelectorAll('[data-testid="unit-view"] [data-testid^="unit-pin-"]')].map((b) => b.dataset.testid.slice(9)).sort() }));
    ok(shown.mode === 'unit' && shown.title === 'Unit 1302' && items.length > 0 && JSON.stringify(shown.pins) === JSON.stringify(items), `the unit opens as the whole unit model with a marker per item (${shown.mode}, "${shown.title}", markers ${shown.pins.join(', ')}; items ${items.join(', ')})`);
    // The marker rides the turning model (never stable for a pointer click): its own button press.
    await page.evaluate((k) => document.querySelector(`[data-testid="unit-pin-${k}"]`).click(), items[0]);
    ok(await until(page, (k) => (document.querySelector('#hl-replay-h') || {}).textContent === `Watch the repair of ${k}`, items[0], 10000), `a marker replays that item (${items[0]})`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    ok((await count(page, '[data-testid="unit-view"]')) === 0 && (await page.evaluate(() => document.activeElement && document.activeElement.dataset.key)) === 'A-13-1302', 'Escape closes the unit and focus is back on it');
    // A known unit through its key: the exact line.
    await page.evaluate(() => document.querySelector('[data-testid="key-A-15-1503"]').focus());
    await until(page, () => !!document.querySelector('[data-testid="hover-card"]'), null, 3000);
    const exact = (await text(page, '[data-testid="hover-card"]')).trim();
    ok(exact === 'Unit 1503: 1 open, 1 waiting on you', `unit 1503's line reads "Unit 1503: 1 open, 1 waiting on you" ("${exact}")`);
    const e = await errs(page);
    ok(e.length === 0, `hover and open: no page errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 5. List shows the lists (search, tabs); a reload is a new visit and opens on the tower (owner's rule, 15 Dec). */
async function listToggle() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    await timed('list-toggle', () => page.locator('[data-testid="view-list"]').click(), visible(page, '[data-testid="approvals"]'));
    ok((await page.locator('[data-testid="view-list"]').getAttribute('aria-pressed')) === 'true', 'List is pressed while the lists show');
    ok(await page.locator('[data-testid="find-unit"]').isVisible(), 'the list view keeps the unit search');
    await page.goto(BASE + '?mock', { waitUntil: 'load' });
    ok(await page.locator(READY).waitFor({ timeout: 10000 }).then(() => true, () => false), 'after a reload the dashboard opens on the tower again, not the list');
    await page.goto(BASE + '?mock&tab=bills', { waitUntil: 'load' });
    ok(await page.locator('[data-testid="dash-tab-bills"][aria-pressed="true"]').waitFor({ timeout: 10000 }).then(() => true, () => false), 'a link to Bills (?tab=bills) opens the Money lens');
  } finally {
    await context.close();
  }
}

/** Lane D (D1): the unit plan lists each item as a tile (photo, hold tag, status square, rail); its sentence shows on hover. */
async function planTile() {
  const { context, page } = await openPage(browser, '?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1', '.hl-plan-snag', { name: 'site' });
  try {
    const tile = '.hl-plan-snag';
    ok((await count(page, `${tile} [data-testid="row-thumb"]`)) === 1 && (await count(page, `${tile} .hl-progress`)) === 1, 'plan tile: the item leads with its photo and its rail');
    const shown = () => page.evaluate(() => getComputedStyle(document.querySelector('.hl-plan-snag .words')).display !== 'none');
    ok(!(await shown()), 'plan tile: no sentence until the tile is hovered');
    await page.locator(tile).hover();
    ok(await shown(), 'plan tile: hover shows the item sentence');
  } finally {
    await context.close();
  }
}

/** Lane D (D3): "See all N waiting on you" docks photo tiles under the tower, grouped by the decision owed; the list
 * stays behind "Open as a list". Hover lights the unit, the words show under the focused tile only, a tap opens the unit. */
async function waitingStrip() {
  for (const width of [1440, 390]) {
    const { context, page } = await openPage(browser, HOME, READY, { width, height: width < 500 ? 844 : 900, name: 'site' });
    try {
      await towerUp(page);
      const label = (await text(page, '[data-testid="waiting-open"]')).trim();
      ok(/^See all \d+ waiting on you$/.test(label), `${width}px strip: the title block offers the tiles ("${label}")`);
      await page.getByTestId('waiting-open').click();
      await page.locator('[data-testid="waiting-strip"]').waitFor({ timeout: 10000 });
      const shape = await page.evaluate(() => {
        const s = document.querySelector('[data-testid="waiting-strip"]');
        const heads = [...s.querySelectorAll('.hl-wgroup-head')].map((h) => h.textContent.trim());
        const r = s.getBoundingClientRect();
        return { tiles: s.querySelectorAll('[data-testid^="wait-tile-"]').length, heads, photos: s.querySelectorAll('[data-testid="row-thumb"]').length, words: s.querySelectorAll('.what[data-on]').length, inside: r.left >= 0 && r.right <= document.documentElement.clientWidth };
      });
      ok(shape.tiles >= 3 && shape.heads.length >= 2 && shape.photos >= 1, `${width}px strip: tiles grouped by decision (${shape.tiles} tiles; ${shape.heads.join(', ')}; ${shape.photos} photos)`);
      ok(shape.words === 0 && shape.inside, `${width}px strip: no words until a tile has focus, and the strip is inside the screen`);
      ok(shape.heads.some((h) => /^\d+Fix plan$/.test(h)) ? (await count(page, '.hl-wgroup li.stack')) === 1 : true, `${width}px strip: the fix plan asks are one stacked tile`);
      await page.locator('[data-testid^="wait-tile-"]').first().focus();
      ok((await count(page, '[data-testid="waiting-strip"] .what[data-on]')) === 1, `${width}px strip: the focused tile shows its one sentence`);
      const side = await sideways(page);
      ok(side.scroll <= 0, `${width}px strip: no sideways scroll (${side.scroll}px)`);
      // The film clicks with a real pointer that rests on the tile first: hovering must not move the tile away.
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      const box = await page.evaluate(() => { const r = document.querySelector('[data-testid^="wait-tile-"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(box.x, box.y);
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => { const r = document.querySelector('[data-testid^="wait-tile-"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      ok(Math.abs(after.y - box.y) < 1, `${width}px strip: the tile stays under the pointer on hover (moved ${Math.round(after.y - box.y)}px)`);
      await page.mouse.down();
      await page.mouse.up();
      ok(await page.locator('[data-testid="unit-view"]').waitFor({ timeout: 10000 }).then(() => true, () => false), `${width}px strip: a pointer click on a resting tile opens its unit`);
      await page.goto(BASE + HOME, { waitUntil: 'load' });
      await towerUp(page);
      await page.getByTestId('view-list').click();
      ok(await page.locator('[data-testid="approvals"]').waitFor({ timeout: 10000 }).then(() => true, () => false), `${width}px strip: "Open as a list" still opens the list`);
      const e = await errs(page);
      ok(e.length === 0, `${width}px strip: no page errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

/** 6. The contractor's queue comes before its tower; owners never see it. (The witness home went with the witness role, 18 Dec.) */
async function rolesFirst() {
  const c = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { name: 'contractor' });
  try {
    await c.page.locator('[data-testid="contractor-tower"]').waitFor({ state: 'attached', timeout: 10000 });
    const after = await c.page.evaluate(() => {
      const q = document.querySelector('[data-testid="queue-todo"]');
      const t = document.querySelector('[data-testid="contractor-tower"]');
      return !!q && !!t && !!(q.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    ok(after, 'contractor: the To do list comes first, the tower under it');
    ok((await count(c.page, '[data-testid="tower-board"]')) === 0, 'contractor: the tower is one folded line until asked for, so the queue loads alone');
    await c.page.locator('[data-testid="contractor-tower-show"]').click();
    ok(await c.page.locator('[data-testid="contractor-tower"] [data-testid="tower-board"]').waitFor({ timeout: 10000 }).then(() => true, () => false), 'contractor: Show opens the tower under the queue');
    // A unit on the tower opens this crew's next item there: 1204 holds HL-3.
    await c.page.locator('[data-testid="contractor-tower"] [data-testid="tower-canvas"] canvas').waitFor({ timeout: 15000 });
    await c.page.evaluate(() => document.querySelector('[data-testid="key-A-12-1204"]').click());
    ok(await c.page.locator('[data-testid="record-form"], .hl-cq-drawer').first().waitFor({ timeout: 10000 }).then(() => true, () => false), 'contractor: a unit on the tower opens the crew\'s item there');
  } finally {
    await c.context.close();
  }
  const o = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tenant-home"]', { name: 'owner' });
  try {
    await o.page.waitForTimeout(1500);
    ok((await count(o.page, '[data-testid="tower-board"], [data-testid="tower-canvas"], [data-testid="flat-grid"]')) === 0, 'an owner never sees the tower, only their own unit');
  } finally {
    await o.context.close();
  }
}

/** Edge: reduced motion gets a flat floor-by-unit grid in the same four colors with the same line. */
async function reducedMotionGrid() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(REST_OPEN);
  const page = await context.newPage();
  try {
    await page.goto(BASE + HOME, { waitUntil: 'load' });
    await page.locator('[data-testid="flat-grid"]').waitFor({ timeout: 15000 });
    ok((await count(page, '[data-testid="tower-canvas"]')) === 0, 'reduced motion: no 3D canvas, the grid instead');
    const cells = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="cell-"]')].map((c) => ({ id: c.dataset.testid.slice(5), tone: c.dataset.tone, bg: getComputedStyle(c).backgroundColor, text: c.textContent.trim() })));
    const COLOR = await sceneColors(page);
    const hex = (rgb) => '#' + rgb.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
    const wrong = cells.filter((c) => hex(c.bg) !== COLOR[c.tone]);
    ok(cells.length >= 80 && wrong.length === 0, `grid: each of ${cells.length} cells is filled with its color (${wrong.slice(0, 3).map((c) => `${c.id} ${c.bg}`).join(', ') || 'all match'})`);
    ok(cells.every((c) => /^\d{4}$|^[A-Za-z]/.test(c.text)), 'grid cells carry the unit number only, no status words');
    for (const [tone, ids] of Object.entries(SEEDED)) ok(ids.every((id) => (cells.find((c) => c.id === id) || {}).tone === tone), `grid: seeded ${tone} units match (${ids.join(', ')})`);
    await page.locator('[data-testid="cell-A-15-1503"]').hover();
    await until(page, () => /^Unit 1503/.test((document.querySelector('[data-testid="tower-line"]') || {}).textContent || ''), null, 3000);
    const line = (await text(page, '[data-testid="tower-line"]')).trim();
    ok(line === 'Unit 1503: 1 open, 1 waiting on you', `grid: hover shows the same line ("${line}")`);
    await timed('grid-open-unit', () => page.locator('[data-testid="cell-A-15-1503"]').click(), visible(page, UV));
  } finally {
    await context.close();
  }
}

/** Edge: the GPU drops the tower (a screen recorder and Rovo on a laptop): the grid shows, and Reload the tower draws it again. */
async function contextLost() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    ok(await towerUp(page), 'context lost: the tower is up first');
    // The canvas listener attaches just after the tower draws: send the loss again until the grid shows (up to 5 tries).
    for (let i = 0; i < 5 && !(await count(page, '[data-testid="flat-grid"]')); i++) {
      await page.evaluate(() => document.querySelector('[data-testid="tower-canvas"] canvas')?.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
      await page.waitForTimeout(2000);
    }
    await page.locator('[data-testid="flat-grid"]').waitFor({ timeout: 15000 });
    ok((await count(page, '[data-testid="flat-grid"]')) === 1, 'context lost: the grid shows instead of a blank canvas');
    ok((await count(page, '[data-testid="reload-tower"]')) === 1, 'context lost: Reload the tower is offered');
    await page.getByTestId('reload-tower').click();
    ok(await towerUp(page), 'context lost: Reload the tower draws the 3D tower again');
    ok((await count(page, '[data-testid="reload-tower"]')) === 0, 'context lost: the button goes once the tower is back');
  } finally {
    await context.close();
  }
}

/** Edge: 390 px: the tower, the legend in view, the List switch, no sideways scroll. */
async function narrow() {
  const { context, page } = await openPage(browser, HOME, READY, { width: 390, height: 844, name: 'site' });
  try {
    ok(await towerUp(page), '390px: the dashboard opens on the tower');
    const side = await sideways(page);
    ok(side.scroll <= 0, `390px: no sideways scroll (${side.scroll}px; ${side.wide.join(', ')})`);
    const fits = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="tone-legend"]').getBoundingClientRect();
      return l.left >= 0 && l.right <= document.documentElement.clientWidth;
    });
    ok(fits, '390px: the whole legend is on screen');
    ok(await page.locator('[data-testid="view-list"]').isVisible(), '390px: the List switch is on screen');
  } finally {
    await context.close();
  }
}

/** Edge: keyboard: Tab reaches the units, arrows move along a floor and between floors, the line follows, Enter opens. */
async function keyboard() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    await towerUp(page);
    let reached = false;
    for (let i = 0; i < 30 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => !!document.activeElement && document.activeElement.hasAttribute('data-key'));
    }
    ok(reached, 'Tab reaches the units on the tower');
    const first = await page.evaluate(() => document.activeElement.dataset.key);
    await page.keyboard.press('ArrowRight');
    const second = await page.evaluate(() => document.activeElement.dataset.key);
    await page.keyboard.press('ArrowDown');
    const below = await page.evaluate(() => document.activeElement.dataset.key);
    ok(first === 'A-20-2001' && second === 'A-20-2002' && below === 'A-19-1902', `arrows move along the floor and down a floor (${first}, ${second}, ${below})`);
    await until(page, () => /^Unit 1902:/.test((document.querySelector('[data-testid="hover-card"]') || {}).textContent || ''), null, 3000);
    const line = (await text(page, '[data-testid="hover-card"]')).trim();
    ok(line.startsWith('Unit 1902:'), `the focused unit shows its line ("${line}")`);
    const label = await page.evaluate(() => document.activeElement.getAttribute('aria-label'));
    ok(label === line, `a screen reader hears the same line ("${label}")`);
    await timed('tower-key-open', () => page.keyboard.press('Enter'), visible(page, '[data-testid="unit-view"]'));
  } finally {
    await context.close();
  }
}

/** Edge: no layout shift while the tower and the legend come up on the dashboard. */
async function noShift() {
  for (const [q, name] of [[HOME, 'qa']]) {
    const { context, page } = await openPage(browser, q, READY, { name: 'site' });
    try {
      await towerUp(page);
      await page.waitForTimeout(2500);
      const s = await shiftSoFar(page);
      ok(s.total === 0, `${name}: layout shift is 0 (${s.total.toFixed(4)}; ${s.big})`);
    } finally {
      await context.close();
    }
  }
}

/** Edge: the open budget, navigation to the drawn tower: 1.5 s at 1440, 3 s with a 4x slower CPU (warm cache). */
async function openBudget() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    await towerUp(page);
    for (const [at, rate] of [['1440', 1], ['cpu4x', 4]]) {
      if (rate > 1) await page.throttleCPU({ rate });
      const t0 = Date.now();
      await page.goto(BASE + '?mock', { waitUntil: 'domcontentloaded' });
      const up = await towerUp(page);
      const ms = Date.now() - t0;
      towerOpenMs.add(ms, { at });
      ok(up && ms < (rate > 1 ? 3000 : 1500), `${at}: the tower is drawn in ${ms} ms (budget ${rate > 1 ? 3000 : 1500} ms)`);
    }
  } finally {
    await context.close();
  }
}

// The floor slice (a link with &flat= opens the unit itself, checked in sliceOpensUnit3D).
const SLICE = '?mock&reset&floor=12';
const ROOM = '[data-testid="unit-view"] [data-testid="replay-room"]';
/** The items the unit's model should pin: every punch item but a turned-down owner report. */
async function itemsOf(page, unitId) {
  const plan = await call(page, 'getPlanView', {});
  return plan.data.units.find((u) => u.unitId === unitId).snags.filter((x) => x.triage !== 'rejected').map((x) => x.issueKey).sort();
}
const pinsShown = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="unit-view"] [data-testid^="unit-pin-"]')].map((b) => b.dataset.testid.slice(9)).sort());

/** 7. A new visit opens on the tower even when List was picked in an earlier visit (it is kept for that visit only). */
async function landingIsTower() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'site' });
  try {
    ok(await towerUp(page), 'landing: the app opens on the 3D tower');
    await page.locator('[data-testid="view-list"]').click();
    await page.locator('[data-testid="approvals"]').waitFor({ timeout: 10000 });
    // A second tab is a new visit: its own session, the same browser storage.
    const again = await context.newPage();
    await again.goto(BASE + '?mock', { waitUntil: 'load' });
    ok(await again.locator(READY).waitFor({ timeout: 15000 }).then(() => true, () => false), 'landing: a new visit opens on the tower, not on the lists picked before');
    ok((await count(again, '[data-testid="approvals"], [data-testid="unit-results"]')) === 0, 'landing: no ticket list or unit table on the landing tower');
    ok((await again.locator('[data-testid="lens-items"]').getAttribute('aria-pressed')) === 'true' && (await count(again, '[data-testid="mode-tower"]')) === 0, 'landing: one tower, on its Items lens, with no second Tower tab');
  } finally {
    await context.close();
  }
}

/** 8. On the floor slice, a unit card flies into the whole unit in 3D with its items pinned; Flat plan keeps tap to raise. */
async function sliceOpensUnit3D() {
  const { context, page } = await openPage(browser, SLICE, '[data-flat="A-12-1204"]', { name: 'slice' });
  try {
    await page.evaluate(() => document.querySelector('[data-flat="A-12-1204"]').click());
    ok(await page.locator(ROOM).waitFor({ timeout: 15000 }).then(() => true, () => false), 'slice: tapping unit 1204 opens the unit view, not the flat plan');
    ok((await count(page, '[data-testid="flat-plan"]')) === 0 && (await count(page, `${ROOM} canvas`)) === 1, 'slice: the unit view is a 3D canvas');
    const items = await itemsOf(page, 'A-12-1204');
    await until(page, (n) => document.querySelectorAll('[data-testid="unit-view"] [data-testid^="unit-pin-"]').length >= n, items.length, 15000);
    const pins = await pinsShown(page);
    ok(items.length > 0 && JSON.stringify(pins) === JSON.stringify(items), `slice: every item of 1204 is pinned in its room (${pins.join(', ')}; items ${items.join(', ')})`);
    ok(await until(page, () => document.querySelector('[data-testid="replay-room"]').dataset.view === 'unit', null, 8000), 'slice: the camera flies in and settles on the whole unit');
    ok((await count(page, '.hl-roomlabel')) === 0 && (await count(page, '[data-testid="unit-view"] .hl-u3d-tag:not(.hl-u3d-pin)')) === 0, 'slice: no room name labels on the unit model');
    await page.locator('[data-testid="unit-flat-plan"]').click();
    await page.locator('[data-testid="flat-plan"]').waitFor({ timeout: 10000 });
    ok((await page.locator('[data-testid="plan-raise"]').isVisible()) && (await count(page, '[data-testid="unit-view"]')) === 0, 'slice: Flat plan shows the 2D plan with Raise a punch item');
    await page.locator('[data-testid="plan-3d"]').click();
    ok(await page.locator(ROOM).waitFor({ timeout: 10000 }).then(() => true, () => false), 'slice: 3D view on the flat plan goes back to the unit model');
    // A link to the unit (?flat=, without &plan) opens the unit on the sheet, not only its floor.
    await page.goto(BASE + '?mock&floor=12&flat=A-12-1204', { waitUntil: 'load' });
    ok(await until(page, () => /1204/.test(document.querySelector('[data-testid="unit-view"]')?.getAttribute('aria-label') ?? ''), null, 15000), 'link: &flat=A-12-1204 opens unit 1204');
    const e = await errs(page);
    ok(e.length === 0, `slice to unit: no page errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 9. Picking an item on the unit model moves the camera to its pin and shows its card; the card opens the punch item. */
async function itemZooms() {
  const { context, page } = await openPage(browser, SLICE, '[data-flat="A-12-1204"]', { name: 'item' });
  try {
    await page.evaluate(() => document.querySelector('[data-flat="A-12-1204"]').click());
    await page.locator(ROOM).waitFor({ timeout: 15000 });
    await until(page, () => (document.querySelector('[data-testid="replay-room"]') || {}).dataset?.view === 'unit' && !!window.__hlUnit3d, null, 10000);
    const before = await page.evaluate(() => window.__hlUnit3d.target());
    await page.evaluate(() => document.querySelector('[data-testid="unit-pin-HL-3"]').click());
    ok(await until(page, () => { const r = document.querySelector('[data-testid="replay-room"]').dataset; return r.view === 'item' && r.selected === 'HL-3'; }, null, 8000), 'item: the camera flies to HL-3');
    const after = await page.evaluate(() => window.__hlUnit3d.target());
    const room = await page.evaluate(() => window.__hlUnit3d.roomOf('HL-3'));
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    const inRoom = room && after.x >= room.x0 - 0.6 && after.x <= room.x1 + 0.6 && after.z >= room.z0 - 0.6 && after.z <= room.z1 + 0.6;
    ok(moved > 0.5 && inRoom, `item: the camera now looks into HL-3's room (moved ${moved.toFixed(2)} m to ${after.x.toFixed(2)}, ${after.z.toFixed(2)})`);
    ok(await page.locator('[data-testid="unit-card-HL-3"]').waitFor({ timeout: 5000 }).then(() => true, () => false), 'item: its card shows under the model');
    const card = (await text(page, '[data-testid="unit-card-HL-3"]')).replace(/\s+/g, ' ');
    ok(/Master bath:/.test(card) && /HL-3/.test(card), `item: the card names the room and the item ("${card.slice(0, 90)}")`);
    await page.locator('[data-testid="unit-card-open"]').click();
    ok(await page.locator('[data-testid="gate"]').waitFor({ timeout: 10000 }).then(() => true, () => false), 'item: Open punch item opens its fix chain');
  } finally {
    await context.close();
  }
}

/** 10. 390 px: the unit view is full screen, the model and its pins on it, no sideways scroll. */
async function unitPhone() {
  const { context, page } = await openPage(browser, SLICE, '[data-flat="A-12-1204"]', { width: 390, height: 844, name: 'unit-390' });
  try {
    await page.evaluate(() => document.querySelector('[data-flat="A-12-1204"]').click());
    await page.locator(ROOM).waitFor({ timeout: 15000 });
    await until(page, () => document.querySelectorAll('[data-testid="unit-view"] [data-testid^="unit-pin-"]').length > 0, null, 15000);
    const box = await page.evaluate(() => { const r = document.querySelector('[data-testid="unit-view"]').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
    ok(box.l <= 0.5 && box.t <= 0.5 && box.w >= 389 && box.h >= 843, `390px: the unit view fills the screen (${JSON.stringify(box)})`);
    const top = await page.evaluate(() => { const r = document.querySelector('[data-testid="unit-view"]').getBoundingClientRect(); return document.elementFromPoint(r.left + 20, r.top + 10)?.closest('[data-testid="unit-view"]') !== null; });
    ok(top, '390px: nothing of the app sits over the unit view');
    const side = await sideways(page);
    ok(side.scroll <= 0, `390px: no sideways scroll in the unit view (${side.scroll}px)`);
    await page.evaluate(() => document.querySelector('[data-testid="unit-pin-HL-3"]').click());
    ok(await page.locator('[data-testid="unit-card-HL-3"]').waitFor({ timeout: 8000 }).then(() => true, () => false), '390px: picking a pin shows its card');
  } finally {
    await context.close();
  }
}

/** 11. One dot rule everywhere: the side list, the unit tags on the slice and the tower colors all follow the legend. */
async function dotRule() {
  const { context, page } = await openPage(browser, SLICE, '[data-flat="A-12-1204"]', { name: 'dots' });
  try {
    await until(page, () => document.querySelectorAll('[data-testid^="unit-tag-"]').length === 4, null, 10000);
    const plan = await call(page, 'getPlanView', {});
    const want = Object.fromEntries(plan.data.units.filter((u) => u.floor === 12).map((u) => [u.unitId, rule(u.snags)]));
    // The unit finder lists on demand (wave 2B): floor 12's units by their first digits.
    ok((await count(page, '[data-testid="unit-results"]')) === 0, 'floor slice: no unit list beside the tower until a search');
    await page.locator('[data-testid="find-unit"]').fill('12');
    await page.waitForTimeout(300);
    const seen = await page.evaluate(() => ({
      tags: Object.fromEntries([...document.querySelectorAll('[data-testid^="unit-tag-"]')].map((m) => [m.dataset.flat, m.querySelector('[data-testid="tone-dot"]').dataset.tone])),
      rows: Object.fromEntries([...document.querySelectorAll('[data-testid^="unit-row-"]')].map((r) => [r.querySelector('button').textContent.trim(), r.querySelector('[data-testid^="unit-tone-"]').dataset.tone])),
      words: [...document.querySelectorAll('[data-testid^="unit-tone-"]')].map((t) => t.textContent.trim()),
    }));
    const bad = Object.entries(want).filter(([id, t]) => seen.tags[id] !== t || seen.rows[id.slice(-4)] !== t).map(([id, t]) => `${id} rule ${t}, tag ${seen.tags[id]}, list ${seen.rows[id.slice(-4)]}`);
    ok(Object.keys(want).length === 4 && bad.length === 0, `floor 12: the list and the unit tags follow the legend rule (${bad.join('; ') || 'all agree'})`);
    ok(want['A-12-1201'] === 'some' && seen.rows['1201'] === 'some', `1201 has one open item: In progress (yellow) in the list and on its tag (${seen.rows['1201']})`);
    ok(seen.words.every((w) => /^(Needs attention|In progress|All fixed|No punch items)$/.test(w)), `the list says the legend's words (${[...new Set(seen.words)].join(', ')})`);
    ok((await count(page, '.hl-roomlabel')) === 0, 'floor slice: no room name labels');
  } finally {
    await context.close();
  }
}

/** 12. The tower stands alone: no neighbour blocks, trees, roads or ground disc in the scene, a plain backdrop. */
async function towerAlone() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'alone' });
  try {
    await towerUp(page);
    ok(await until(page, () => !!window.__hlTower3d, null, 10000), 'the tower scene is up');
    const far = await page.evaluate(() => {
      const out = [];
      window.__hlTower3d.updateMatrixWorld(true);
      window.__hlTower3d.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const e = o.matrixWorld.elements;
        const p = o.geometry.parameters || {};
        const r = (o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere)).radius * Math.max(...o.scale.toArray());
        // A tree crown (r 1.6), a ground disc, a road strip or a block off the tower's plate is context.
        if (Math.hypot(e[12], e[14]) > 30 || r > 60 || (o.geometry.type === 'SphereGeometry' && p.radius > 1) || o.geometry.type === 'CircleGeometry') out.push(`${o.geometry.type}@${e[12].toFixed(0)},${e[14].toFixed(0)}`);
      });
      return out;
    });
    ok(far.length === 0, `no context buildings, trees, roads or ground in the tower scene (${far.slice(0, 5).join(', ') || 'none'})`);
  } finally {
    await context.close();
  }
}

/** 17. A returning visit in the same browser tab opens on the tower, even after List and the VP tab (live 15 Dec it
 * opened on the VP list); a ?tab= link still opens that list. */
async function returnVisitTower() {
  const { context, page } = await openPage(browser, HOME, READY, { name: 'return' });
  try {
    await page.locator('[data-testid="view-list"]').click();
    await page.getByTestId('dash-tab-vp').click();
    await page.locator('[data-testid="vp-headline"]').waitFor();
    // The same tab, its session kept: how Jira reloads the app's frame when the person comes back to it.
    await page.goto(BASE + '?mock', { waitUntil: 'load' });
    ok(await page.locator(READY).waitFor({ timeout: 15000 }).then(() => true, () => false), 'return: coming back in the same tab opens on the tower, not the VP list');
    ok((await count(page, '[data-testid="vp-headline"], [data-testid="approvals"]')) === 0, 'return: no list on the landing tower');
    await page.goto(BASE + '?mock&tab=vp', { waitUntil: 'load' });
    ok(await page.locator('[data-testid="vp-headline"]').waitFor({ timeout: 15000 }).then(() => true, () => false), 'return: a ?tab=vp link still opens the Rework lens');
  } finally {
    await context.close();
  }
}

const PLAN = '?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1';
/** 18. A punch item opened from the unit's plan takes the plan's place (live 15 Dec both stayed open, one over the
 * other); its Back button brings the plan back. The same from the unit model: Back brings the model and its card. */
async function itemReplacesPlan() {
  const { context, page, errors } = await openPage(browser, PLAN, '[data-testid="flat-plan"]', { width: 1480, height: 900, name: 'plan-item' });
  try {
    await page.getByTestId('pin-HL-3').click();
    await page.locator('.hl-drawer [data-testid="chain"]').waitFor();
    await page.waitForTimeout(300);
    ok((await count(page, '[data-testid="flat-plan"]')) === 0, 'plan to item: the plan window closes when the item opens, nothing stays behind the panel');
    const back = (await text(page, '[data-testid="drawer-close"]')).trim();
    ok(back === 'Back to unit 1204', `plan to item: the panel's button says where it goes ("${back}")`);
    await page.getByTestId('drawer-close').click();
    ok(await page.locator('[data-testid="flat-plan"]').waitFor({ timeout: 5000 }).then(() => true, () => false) && (await count(page, '.hl-drawer')) === 0, 'plan to item: Back returns to the unit plan and closes the item');
    // From the unit model: its card's Open punch item, then Back.
    await page.getByTestId('plan-3d').click();
    await page.locator(ROOM).waitFor({ timeout: 15000 });
    await until(page, () => !!document.querySelector('[data-testid="unit-pin-HL-3"]'), null, 15000);
    await page.evaluate(() => document.querySelector('[data-testid="unit-pin-HL-3"]').click());
    await page.locator('[data-testid="unit-card-open"]').waitFor({ timeout: 8000 });
    await page.locator('[data-testid="unit-card-open"]').click();
    await page.locator('.hl-drawer [data-testid="chain"]').waitFor();
    ok((await count(page, '[data-testid="unit-view"]')) === 0, 'model to item: the unit model closes when the item opens');
    await page.getByTestId('drawer-close').click();
    ok(await page.locator('[data-testid="unit-card-HL-3"]').waitFor({ timeout: 10000 }).then(() => true, () => false), 'model to item: Back returns to the unit model with the item\'s card');
    const e = await errors();
    ok(e.length === 0, `plan to item: no page errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 19. A tap on the drawing inside a room picks that room for the new item (live 15 Dec a tap in the Kitchen picked none). */
async function planTapPicksRoom() {
  const { context, page } = await openPage(browser, PLAN, '[data-testid="plan-image"]', { name: 'plan-tap' });
  try {
    const img = page.getByTestId('plan-image');
    const b = await img.boundingBox();
    // Type B's drawing: the Kitchen is the top right room.
    await page.mouse.click(b.x + b.width * 0.85, b.y + b.height * 0.2);
    await page.getByTestId('new-snag').waitFor();
    const picked = await page.evaluate(() => [...document.querySelectorAll('[data-testid="plan-rooms"] button[aria-pressed="true"]')].map((x) => x.textContent));
    ok(picked.length === 1 && picked[0] === 'Kitchen', `plan tap: a tap in the Kitchen picks the Kitchen button (${picked.join(', ') || 'none'})`);
  } finally {
    await context.close();
  }
}

/**
 * KVS reads are billed by size: the tower page reads through one getHome and the issue panel through one getIssuePanel
 * (window.__hlCalls counts every resolver call the preview's api.ts sends). A write's rereads are one getHome each, and
 * the 5 s one is skipped when the 1.5 s one already shows the write.
 */
async function oneCallReads() {
  const HOME_PARTS = ['whoami', 'getPlanView', 'getDashboard', 'getProcedureChanges', 'musterToday', 'agentActivity', 'contractorScorecard', 'graphStatus'];
  const PANEL_PARTS = ['whoami', 'getSnagChain', 'getItemTrail', 'waitingFor', 'getMaterials', 'getRoomScan'];
  const calls = (page) => page.evaluate(() => window.__hlCalls || []);
  const n = (list, name) => list.filter((x) => x === name).length;
  const { context, page } = await openPage(browser, `${HOME}&role=qa`, READY, { name: 'site' });
  try {
    await towerUp(page);
    await page.waitForTimeout(2500);
    let c = await calls(page);
    ok(n(c, 'getHome') === 1 && !c.some((x) => HOME_PARTS.includes(x)), `tower load: one getHome and none of its 8 parts on their own (${c.join(', ')})`);
    await page.evaluate(() => (window.__hlCalls = []));
    const acc = await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry the tiles up' });
    await page.waitForTimeout(6500);
    c = await calls(page);
    ok(acc.ok && n(c, 'getHome') === 1 && !c.some((x) => HOME_PARTS.includes(x)), `after a write: one getHome reread, the 5 s one skipped as the first shows it (${c.join(', ')})`);
    await page.goto(BASE + '?mock&role=qa&indexlag=3000', { waitUntil: 'load' });
    await page.locator(READY).waitFor({ timeout: 15000 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => (window.__hlCalls = []));
    const signed = await asRole(page, 'HL-10', 'qa', 'signAndClose', {});
    await page.waitForTimeout(6500);
    c = await calls(page);
    ok(signed.ok && n(c, 'getHome') === 2, `a write the lists still trail (?indexlag=3000): getHome at 1.5 s and again at 5 s (${c.join(', ')})`);
    await page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-3', { waitUntil: 'load' });
    await page.locator('[data-testid="chain"]').waitFor({ timeout: 15000 });
    await page.waitForTimeout(2500);
    c = await calls(page);
    ok(n(c, 'getIssuePanel') === 1 && !c.some((x) => PANEL_PARTS.includes(x)), `panel open: one getIssuePanel and none of its parts on their own (${c.join(', ')})`);
  } finally {
    await context.close();
  }
}

export default async function () {
  for (const [name, fn] of Object.entries({ oneCallReads, returnVisitTower, itemReplacesPlan, planTapPicksRoom, opensOnTower, colorsMatchRule, hoverAndOpen, listToggle, planTile, waitingStrip, rolesFirst, reducedMotionGrid, contextLost, narrow, keyboard, noShift, openBudget, landingIsTower, sliceOpensUnit3D, itemZooms, unitPhone, dotRule, towerAlone })) {
    if (__ENV.HL_ONLY && !__ENV.HL_ONLY.split(',').includes(name)) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).replace(/::/g, ':').slice(0, 300)})`);
    }
  }
}
