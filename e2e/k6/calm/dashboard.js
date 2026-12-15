// Calm pass, dashboard slice: the Site tab (Raise first, one index for the waiting list), the sidebar (the tip shown
// once, the unit list as search plus the units with work), a witness's own decisions first, the VP tab without the
// unit list, one "open" count everywhere, and Raise from the building (tower, unit, spot, photo, send) with the
// "Search units" list as the fallback.
import { browser } from 'k6/browser';
import encoding from 'k6/encoding';
import { BASE, openPage, ok, text, count, until, pickPhoto } from '../lib.js';
import { WIDTHS, openScreen, withinBudget, foldOpens, noShift, onePrimary } from './kit.js';

// The demo's own AI sample photo; open() reads relative to this file.
const PHOTO = { name: 'damp-e.jpg', mimeType: 'image/jpeg', buffer: encoding.b64encode(open('../../../static/building/public/seed/damp-e.jpg', 'b')) };

// Before: 9dbd012 (production 5.16.0), measured with measure.js, [controls, text blocks]. The Site tab and the
// dashboard are the same screen for QA. At 390 the one added control is "Search units", the unit list kept as the
// fallback when Raise moved to the building; the text blocks drop by 4 (the group headings under the strip). At 1440
// the unit table lists only units with work.
const BEFORE = {
  site: { 390: [23, 21], 1440: [50, 69] },
  dashboard: { 390: [23, 21], 1440: [50, 69] },
  'witness-home': { 390: [21, 19], 1440: [48, 67] },
};
const BUDGET = {
  // +1 control on each list screen since 15 Dec: the List switch (the dashboard opens on the tower; List shows these lists).
  site: { 390: [25, 18], 1440: [49, 63] },
  dashboard: { 390: [25, 18], 1440: [49, 63] },
  'witness-home': { 390: [14, 12], 1440: [38, 57] },
};

const num = async (page, sel) => Number(((await text(page, sel)) || '').replace(/\D+/g, '') || NaN);
const drawn = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().height > 1), sel);

/** The Site tab: within budget, one primary (Raise), the strip is the one index and still jumps to its group by keyboard. */
async function calmSite() {
  for (const name of ['site', 'dashboard']) {
    for (const w of WIDTHS) {
      const { context, page, counts } = await openScreen(name, w);
      try {
        withinBudget(name, w, counts, BUDGET[name], BEFORE[name]);
        await noShift(page, `${w}px ${name}`);
        await onePrimary(page, `${w}px ${name}`, '#dash-panel');
        const raiseTop = await page.evaluate(() => {
          const r = document.querySelector('[data-testid="raise-tower"]');
          const list = document.querySelector('[data-testid="approvals"]');
          return !!r && !!list && r.getBoundingClientRect().top < list.getBoundingClientRect().top && r.getBoundingClientRect().top < innerHeight;
        });
        ok(raiseTop, `${w}px ${name}: Raise sits at the top of the Site tab, on the first screen`);
        const strip = await drawn(page, '[data-testid="wait-strip"]');
        const headsDrawn = await page.evaluate(() => [...document.querySelectorAll('.hl-wait-grp > h3')].filter((h) => h.getBoundingClientRect().height > 1).length);
        ok(strip && headsDrawn === 0, `${w}px ${name}: one index for the waiting list (strip ${strip}, group headings drawn ${headsDrawn})`);
        if (name === 'site') {
          // Keyboard: Tab reaches a strip cell, Enter jumps to its group (focus on the quiet heading, the rows right under it).
          await page.evaluate(() => document.querySelector('[data-testid^="wait-strip-"]')?.focus());
          await page.keyboard.press('Enter');
          const jumped = await until(page, () => document.activeElement?.tagName === 'H3' && !!document.activeElement.closest('[data-testid^="wait-group-"]'), null, 3000);
          ok(jumped, `${w}px site: the strip jumps to its group by keyboard`);
        }
      } finally {
        await context.close();
      }
    }
  }
}

/** G9: one count of "open": the Overview's Open tile, the tower's Open count and the VP's open number agree; the Site badge is the waiting count. */
async function oneOpenCount() {
  const { context, page } = await openPage(browser, '?mock&reset&role=qa&tab=site', '[data-testid="dashboard"]', { name: 'counts' });
  try {
    await page.waitForTimeout(800);
    const badge = await num(page, '[data-testid="dash-tab-site"] .hl-dash-count');
    const waiting = await num(page, '[data-testid="approvals"] h2 span');
    ok(badge === waiting && badge > 0, `counts: the Site badge is the waiting count (${badge} and ${waiting})`);
    await page.getByTestId('dash-tab-overview').click();
    await page.locator('[data-testid="kpi-open"]').waitFor();
    const overview = await num(page, '[data-testid="kpi-open"]');
    await page.getByTestId('dash-tab-vp').click();
    await page.locator('[data-testid="vp-num-open"]').waitFor();
    const vp = await num(page, '[data-testid="vp-num-open"] b');
    await page.getByTestId('mode-tower').click();
    await page.locator('.hl-stat.open b').waitFor();
    const tower = await num(page, '.hl-stat.open b');
    ok(overview === vp && vp === tower && overview > 0, `counts: one "open" count (Overview ${overview}, VP ${vp}, tower ${tower})`);
  } finally {
    await context.close();
  }
}

/** The start tip: shown on each visit until an item is opened, the cross hides it for good. The VP tab shows no tip and no unit list. */
async function calmSidebar() {
  const a = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'tip' });
  try {
    await a.page.waitForTimeout(800);
    const first = await count(a.page, '[data-testid="start-here"]');
    await a.page.goto(BASE + '?mock&role=qa', { waitUntil: 'load' });
    await a.page.locator('[data-testid="dashboard"]').waitFor();
    await a.page.waitForTimeout(800);
    const again = await count(a.page, '[data-testid="start-here"]');
    await a.page.getByTestId('start-open').click();
    await a.page.waitForTimeout(800);
    await a.page.goto(BASE + '?mock&role=qa', { waitUntil: 'load' });
    await a.page.locator('[data-testid="dashboard"]').waitFor();
    await a.page.waitForTimeout(800);
    ok(first === 1 && again === 1 && (await count(a.page, '[data-testid="start-here"]')) === 0, `sidebar: the tip shows on each visit until an item is opened (${first}, ${again}), then not again`);
    // The unit list: search plus the units with work; a search shows every unit that matches.
    const states = await a.page.evaluate(() => [...document.querySelectorAll('table.hl-flats tbody tr:not(.note) .hl-unit-tone')].map((t) => t.textContent.trim()));
    ok(states.length > 0 && states.every((t) => /^(Many open|Some open)$/.test(t)), `sidebar: the unit list shows only units with work left, in the tower's words (${states.length} rows)`);
    await a.page.evaluate(() => document.querySelector('[data-testid="find-unit"]')?.focus());
    await a.page.keyboard.type('19');
    await a.page.waitForTimeout(300);
    const found = await a.page.evaluate(() => [...document.querySelectorAll('table.hl-flats tbody .hl-unit')].map((b) => b.textContent));
    ok(found.length === 4 && found.every((f) => /^19/.test(f)) && found.includes('1902'), `sidebar: typing 19 in Find a unit lists floor 19's units, the quiet ones too (${found.join(', ')})`);
    await a.page.getByTestId('dash-tab-vp').click();
    await a.page.locator('[data-testid="vp-num-open"]').waitFor();
    ok((await count(a.page, '[data-testid="find-unit"]')) === 0 && (await count(a.page, 'table.hl-flats')) === 0, 'sidebar: the VP tab has no unit list beside it');
  } finally {
    await a.context.close();
  }
  const b = await openPage(browser, '?mock&reset&role=qa', '[data-testid="start-here"]', { name: 'tip-hide' });
  try {
    await b.page.evaluate(() => document.querySelector('[data-testid="start-hide"]')?.focus());
    await b.page.keyboard.press('Enter');
    await b.page.waitForTimeout(300);
    const gone = (await count(b.page, '[data-testid="start-here"]')) === 0;
    await b.page.reload({ waitUntil: 'load' });
    await b.page.locator('[data-testid="dashboard"]').waitFor();
    await b.page.waitForTimeout(600);
    ok(gone && (await count(b.page, '[data-testid="start-here"]')) === 0, 'sidebar: the cross (by keyboard) hides the tip, and it stays hidden after a reload');
  } finally {
    await b.context.close();
  }
}

/** G3: a witness lands on their own decisions; the team's list is one keyboard tap away; no Raise for a witness. */
async function calmWitness() {
  for (const w of WIDTHS) {
    const { context, page, counts } = await openScreen('witness-home', w);
    try {
      withinBudget('witness-home', w, counts, BUDGET['witness-home'], BEFORE['witness-home']);
      await noShift(page, `${w}px witness-home`);
      const mineTop = await page.evaluate(() => {
        const m = document.querySelector('[data-testid="approvals-mine"]');
        const t = document.querySelector('[data-testid="approvals"]');
        return !!m && !!t && m.getBoundingClientRect().top < t.getBoundingClientRect().top;
      });
      ok(mineTop && (await count(page, '[data-testid="raise-tower"]')) === 0, `${w}px witness-home: their own decisions first, no Raise button`);
      await foldOpens(page, `${w}px witness-home team list`, '[data-testid="approvals"] > summary', '[data-testid="approval-HL-10"]');
    } finally {
      await context.close();
    }
  }
  // A witness decision lands in "Waiting on you": HL-3's hold points after the contractor records steps 3 to 5 are in features.js;
  // here the sample's Sign and close row (none at reset) is left to that suite.
}

/** Raise from the building: tower, a unit, the spot on its plan, photo, words, send. At 1440 and 390, no layout shift. */
async function raiseFromTower() {
  for (const w of WIDTHS) {
    const { context, page } = await openPage(browser, '?mock&reset&role=qa&tab=site', '[data-testid="raise-tower"]', { width: w, height: w === 390 ? 844 : 900, name: 'raise-tower' });
    try {
      await page.waitForTimeout(800);
      await noShift(page, `${w}px raise: the Site tab`);
      await page.getByTestId('raise-tower').click();
      const tower = await until(page, () => !!document.querySelector('[data-testid="tower-canvas"], [data-testid="flat-grid"]'), null, 15000);
      ok(tower, `${w}px raise: Raise opens the building`);
      if (await count(page, '[data-testid="tower-canvas"]')) {
        await page.locator('.hl-pill button[aria-label^="Floor 19:"]').click();
        await page.locator('.hl-mini[data-flat="A-19-1901"]').waitFor({ state: 'attached' });
        await page.waitForTimeout(1200);
        await page.locator('.hl-mini[data-flat="A-19-1901"]').click({ force: true });
      } else {
        await page.getByTestId('cell-A-19-1901').click();
      }
      await page.getByTestId('flat-plan').waitFor();
      ok(true, `${w}px raise: a tap on unit 1901 opens its plan`);
      await page.getByTestId('plan-image').waitFor();
      await page.evaluate(() => document.querySelector('[data-testid="plan-image"]').scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(400);
      await page.locator('[data-testid="plan-image"]').click();
      await page.getByTestId('new-snag').waitFor();
      if (await count(page, '[data-testid="plan-rooms"] button[aria-pressed="false"]')) await page.locator('[data-testid="plan-rooms"] button').first().click();
      await pickPhoto(page, '[data-testid="walk-file"]', PHOTO);
      await page.locator('#st').fill('Crack in the plaster by the window');
      await page.getByTestId('trade-architectural').click();
      await page.getByTestId('raise-next').click();
      const sent = await until(page, () => /^HL-\d+ /.test(document.querySelector('[data-testid="raise-toast"]')?.textContent ?? ''), null, 10000);
      ok(sent, `${w}px raise: the spot, a photo and a few words raise the item (${await text(page, '[data-testid="raise-toast"]')})`);
      await noShift(page, `${w}px raise: tower to sent`);
    } finally {
      await context.close();
    }
  }
}

/** The fallback: Search units opens the unit and room lists (keyboard reaches it), and raises from there. */
async function raiseSearch() {
  const { context, page } = await openPage(browser, '?mock&reset&role=qa&tab=site', '[data-testid="raise-open"]', { width: 390, height: 844, name: 'raise-search' });
  try {
    await foldOpens(page, '390px raise: Search units', '[data-testid="raise-open"]', '#ru');
    await page.selectOption('#ru', 'A-19-1901');
    await until(page, () => (document.querySelector('#rr')?.options.length ?? 0) > 1, null, 5000);
    await page.selectOption('#rr', await page.evaluate(() => document.querySelector('#rr').options[1].value));
    await page.getByTestId('trade-plumbing').click();
    await page.locator('#rt').fill('Drip under the kitchen sink trap');
    await page.getByTestId('raise-submit').click();
    ok(await until(page, () => /Raised HL-\d+/.test(document.body.innerText), null, 10000), '390px raise: Search units raises an item from the lists');
  } finally {
    await context.close();
  }
}

export const groups = { calmSite, oneOpenCount, calmSidebar, calmWitness, raiseFromTower, raiseSearch };
