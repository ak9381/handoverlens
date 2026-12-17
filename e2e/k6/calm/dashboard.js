// Calm pass, dashboard slice: the Site tab (Raise first, one index for the waiting list), the sidebar (the tip shown
// once, the unit finder: a search box, results on demand), the lenses (Items, Money, Rework, List), a witness's own
// decisions first, Rework without the unit finder, one "open" count everywhere, and Raise from the building (tower, unit, spot, photo, send) with the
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
  // Wave 2B: at 390 the budget of 25 and 18 holds again (26 and 19 on 5d908ba: crew evidence to review had added a row
  // and a count). The lens row replaced Dashboard, Tower and two of the five tabs, and one row needs no count beside it.
  // At 1440 the unit list beside the lists is gone (a search box, results on demand): 30 and 22, from 50 and 64.
  site: { 390: [25, 18], 1440: [30, 22] },
  dashboard: { 390: [25, 18], 1440: [30, 22] },
  'witness-home': { 390: [12, 11], 1440: [17, 15] },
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
    // The Rework lens keeps its numbers behind Rework list.
    await page.getByTestId('vp-list').click();
    await page.locator('[data-testid="vp-num-open"]').waitFor();
    const vp = await num(page, '[data-testid="vp-num-open"] b');
    // The tower's own sentence carries the open count as its baseline ("13 punch items wait on you, of N open").
    await page.goto(BASE + '?mock&role=qa', { waitUntil: 'load' });
    await page.locator('[data-testid="tower-open"]').waitFor();
    const tower = await num(page, '[data-testid="tower-open"]');
    ok(overview === vp && vp === tower && overview > 0, `counts: one "open" count (Overview ${overview}, VP ${vp}, tower ${tower})`);
  } finally {
    await context.close();
  }
}

/**
 * The start tip: shown on each visit until an item is opened, the cross hides it for good. The unit finder (wave 2B):
 * beside the tower a search box only, no unit list until the person asks; a search lists the units that match in the
 * tower's words; a result opens the tower on that unit, and Dashboard goes back. Rework has no finder beside it.
 */
async function calmSidebar() {
  const a = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { name: 'tip' });
  try {
    await a.page.waitForTimeout(800);
    const first = await count(a.page, '[data-testid="start-here"]');
    // No ticket list beside the building: the tower says which units have work.
    ok((await count(a.page, '[data-testid="find-unit"]')) === 1 && (await count(a.page, '[data-testid="unit-results"]')) === 0, `sidebar: beside the tower a search box and no unit list (${await count(a.page, '[data-testid^="unit-row-"]')} rows)`);
    ok((await count(a.page, '[data-testid="mode-tower"]')) === 0 && (await count(a.page, '[data-testid="mode-overview"]')) === 0, 'sidebar: no Dashboard and Tower switch beside the one tower');
    await a.page.evaluate(() => document.querySelector('[data-testid="find-unit"]')?.focus());
    await a.page.keyboard.type('19');
    await a.page.waitForTimeout(300);
    const found = await a.page.evaluate(() => [...document.querySelectorAll('[data-testid^="unit-row-"] button')].map((b) => b.textContent));
    ok(found.length === 4 && found.every((f) => /^19/.test(f)) && found.includes('1902'), `sidebar: typing 19 in Find a unit lists floor 19's units, the quiet ones too (${found.join(', ')})`);
    const states = await a.page.evaluate(() => [...document.querySelectorAll('[data-testid^="unit-tone-"]')].map((t) => t.textContent.trim()));
    ok(states.length === 4 && states.every((t) => /^(Many open|Some open|All fixed|No punch items)$/.test(t)), `sidebar: each result says its state in the tower's words (${states.join(', ')})`);
    await a.page.keyboard.type('9');
    await a.page.waitForTimeout(300);
    ok(/No units match/.test(await text(a.page, '[data-testid="unit-results"]')), 'sidebar: a search with no match says so');
    for (let i = 0; i < 3; i++) await a.page.keyboard.press('Backspace');
    await a.page.waitForTimeout(300);
    ok((await count(a.page, '[data-testid="unit-results"]')) === 0, 'sidebar: clearing the search takes the list away again');
    // A result opens that unit on the sheet (keyboard: the result is a button), and Escape goes back to the tower.
    await a.page.keyboard.type('1901');
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => document.querySelector('[data-testid^="unit-row-"] button')?.focus());
    await a.page.keyboard.press('Enter');
    ok(await until(a.page, () => /1901/.test(document.querySelector('[data-testid="unit-view"]')?.getAttribute('aria-label') ?? ''), null, 8000), 'sidebar: a result opens that unit on the sheet');
    await a.page.keyboard.press('Escape');
    ok(await until(a.page, () => !document.querySelector('[data-testid="unit-view"]') && !!document.querySelector('[data-testid="dashboard"][data-view="tower"]'), null, 5000), 'sidebar: Escape goes back to the tower at rest');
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
    await a.page.getByTestId('dash-tab-vp').click();
    await a.page.locator('[data-testid="vp-headline"]').waitFor();
    ok((await count(a.page, '[data-testid="find-unit"]')) === 0 && (await count(a.page, '[data-testid="unit-results"]')) === 0, 'sidebar: Rework has no unit finder beside it');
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

/**
 * The lenses (slice 1): one row along the stage, Items to Owners, one pressed. Money and Rework keep the ids of the tabs
 * they replaced and ?tab= still links to them; "See all" holds three lists, not five; the keyboard reaches each.
 */
async function lenses() {
  for (const w of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"][data-view="tower"]', { width: w, height: w === 390 ? 844 : 900, name: 'lenses' });
    try {
      await page.waitForTimeout(800);
      const row = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="lenses"] button')].map((b) => `${b.textContent.trim().replace(/\d.*$/, '')}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join(' '));
      ok((await row()) === 'Items* Money Rework Rules Schedule Crew Owners', `${w}px lenses: the tower opens on Items (${await row()})`);
      ok((await count(page, '[data-testid="list-tabs"] [role="tab"]')) === 0, `${w}px lenses: no tab row over the tower`);
      await page.evaluate(() => document.querySelector('[data-testid="dash-tab-bills"]')?.focus());
      await page.keyboard.press('Enter');
      ok(await until(page, () => !!document.querySelector('[data-testid="money-tower"]'), null, 10000) && /Money\*/.test(await row()), `${w}px lenses: Money (keyboard) puts the pay app on the tower (${await row()})`);
      ok((await count(page, '[data-testid="list-tabs"] [role="tab"]')) === 0, `${w}px lenses: Money has no tab row`);
      await page.getByTestId('dash-tab-vp').click();
      ok(await until(page, () => !!document.querySelector('[data-testid="vp-headline"]'), null, 10000) && /Rework\*/.test(await row()), `${w}px lenses: Rework shows the VP headline (${await row()})`);
      await page.getByTestId('view-list').click();
      await page.locator('[data-testid="approvals"]').waitFor();
      const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-testid="list-tabs"] [role="tab"]')].map((t) => t.textContent.trim().replace(/\s*\d+$/, '')));
      ok(tabs.join(', ') === 'Site, Overview, Agent activity' && (await page.getByTestId('view-list').getAttribute('aria-pressed')) === 'true', `${w}px lenses: the lists hold three, Site first (${tabs.join(', ')})`);
      await page.getByTestId('dash-tab-overview').click();
      await page.locator('[data-testid="kpi-open"]').waitFor();
      await page.getByTestId('dash-tab-bills').click();
      await page.locator('[data-testid="money-tower"]').waitFor();
      await page.getByTestId('view-list').click();
      ok(await until(page, () => document.querySelector('[data-testid="dash-tab-overview"]')?.getAttribute('aria-selected') === 'true', null, 5000), `${w}px lenses: List opens the list looked at last (Overview)`);
      await page.getByTestId('view-list').click();
      ok(await until(page, () => !!document.querySelector('[data-testid="dashboard"][data-view="tower"]'), null, 5000), `${w}px lenses: a second tap on List goes back to the tower`);
      await page.getByTestId('view-list').click();
      await page.locator('#dash-panel').waitFor();
      // Over the lists the one way back to the building is "Back to the tower"; Items waits on the tower's own row.
      ok((await text(page, '[data-testid="view-list"]')).trim() === 'Back to the tower' && (await count(page, '[data-testid="lens-items"]')) === 0, `${w}px lenses: the lists name their way back to the tower`);
      await page.getByTestId('view-list').click();
      ok(await until(page, () => !!document.querySelector('[data-testid="dashboard"][data-view="tower"]') && document.querySelector('[data-testid="lens-items"]')?.getAttribute('aria-pressed') === 'true', null, 5000), `${w}px lenses: Back to the tower lands on Items`);
      const side = await page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
      ok(side <= 1, `${w}px lenses: no sideways scroll (${side})`);
      const e = await errors();
      ok(e.length === 0, `${w}px lenses: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
  // Deep links keep working: each ?tab= opens its lens or its list.
  const want = { bills: '[data-testid="money-tower"], [data-testid="bill-check"]', vp: '[data-testid="vp-headline"]', site: '[data-testid="approvals"]', overview: '[data-testid="kpi-open"]', agent: '[data-testid="agent-activity"], [data-testid="activity-row"]' };
  for (const [tab, sel] of Object.entries(want)) {
    const { context, page } = await openPage(browser, `?mock&role=${tab === 'bills' ? 'approver' : 'qa'}&tab=${tab}`, '[data-testid="dashboard"]', { name: 'deeplink' });
    try {
      const shown = await until(page, (s) => !!document.querySelector(s), sel, 10000);
      const marked = await page.evaluate((t) => document.querySelector(`[data-testid="dash-tab-${t}"]`)?.getAttribute(t === 'bills' || t === 'vp' ? 'aria-pressed' : 'aria-selected'), tab);
      ok(shown && marked === 'true' && (await page.getByTestId('dashboard').getAttribute('data-tab')) === tab, `deep link: ?tab=${tab} opens it (shown ${shown}, marked ${marked})`);
    } finally {
      await context.close();
    }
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
        // Floor numbers on the stage's edge on a wide sheet; a floor menu under the drawing on a phone.
        if (w < 1100) await page.selectOption('[data-testid="floor-select"]', '19');
        else await page.getByTestId('floor-19').click();
        await page.locator('[data-testid="unit-tag-A-19-1901"]').waitFor({ state: 'attached' });
        await page.waitForTimeout(1200);
        await page.locator('[data-testid="unit-tag-A-19-1901"]').click({ force: true });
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

/**
 * Live 17 Dec (spatial, not dashboards: Procore and Fieldwire open on stat tiles): the Overview has no stat boxes. One
 * sentence carries the four counts, and its link opens the tower, which shows the same counts on the units.
 */
async function overviewLine() {
  for (const [w, h] of [[390, 844], [1470, 703]]) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=overview', '[data-testid="kpis"]', { width: w, height: h, name: 'overview' });
    try {
      await page.waitForTimeout(600);
      const r = await page.evaluate(() => {
        const line = document.querySelector('[data-testid="kpis"]');
        const cs = getComputedStyle(line);
        const first = [...document.querySelector('#dash-panel').children].filter((e) => e.getClientRects().length)[0];
        return {
          boxes: document.querySelectorAll('#dash-panel .hl-kpi, #dash-panel .hl-kpis').length, tag: line.tagName, text: line.innerText.replace(/\s+/g, ' ').trim(),
          plain: cs.borderTopWidth === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor), first: first === line,
          fits: line.getBoundingClientRect().right <= innerWidth && line.getBoundingClientRect().bottom <= innerHeight, sideways: document.scrollingElement.scrollWidth - innerWidth,
        };
      });
      ok(r.boxes === 0 && r.tag === 'P' && r.plain, `${w}px overview: no stat boxes, the counts are one plain line (${r.boxes} boxes, <${r.tag}>)`);
      ok(/^\d+ open, \d+ being fixed and \d+ proven(, \d+ overdue)?\. See them on the tower$/.test(r.text), `${w}px overview: one sentence with the four counts and the way to the tower ("${r.text}")`);
      ok(r.first && r.fits && r.sideways <= 0, `${w}px overview: the sentence leads the tab on the first screen, nothing sideways (${JSON.stringify(r)})`);
      await page.evaluate(() => document.querySelector('[data-testid="overview-tower"]').focus());
      await page.keyboard.press('Enter');
      ok(await until(page, () => document.querySelector('[data-testid="dashboard"]')?.getAttribute('data-view') === 'tower'), `${w}px overview: Enter on "See them on the tower" opens the tower`);
      const e = await errors();
      ok(e.length === 0, `${w}px overview: no console errors (${e.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
}

export const groups = { calmSite, oneOpenCount, calmSidebar, lenses, calmWitness, raiseFromTower, raiseSearch, overviewLine };
