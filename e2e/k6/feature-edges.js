// Edge cases on the features built after 13 Dec (see features.js): double taps, bad or empty input, a reload in the
// middle, the back button, 390 px and 2560 px screens, a phone CPU 4x slower, and layout shift. Each check states what
// the user should see; a failed check is a bug to write up. Run: k6 run e2e/k6/feature-edges.js (HL_ONLY=badInput).
import { browser } from 'k6/browser';
import { BASE, ACTION_BUDGET_MS, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, asRole, shiftSoFar, sideways } from './lib.js';
import { JOIN, ROOF_JOB, fillJoin, CSV_GOOD, csvFile, toUnits, toDone, editTypePage, ownerReports, showWaiting, ownerSaysNotFixed, toHold, openTrail, threadRows, loaded3d, WALK, walkRows } from './features.js';

const SLOW_BUDGET_MS = 2 * ACTION_BUDGET_MS;
const ACTIONS = ['cpu4x-book-ask', 'cpu4x-csv-import', 'cpu4x-brief-ask', 'cpu4x-procedure-approve', 'cpu4x-tab-agent', 'cpu4x-override-open', 'cpu4x-room-nudge', 'cpu4x-vp-tab', 'cpu4x-vp-rollup', 'cpu4x-trail-open', 'cpu4x-trail-pick'];
const t = thresholds([]);
for (const a of ACTIONS) t[`action_ms{action:${a}}`] = [`max<${SLOW_BUDGET_MS}`];
// The edge runs throw on purpose (bad files, odd widths): the vitals of those pages are not the budget here.
delete t.browser_web_vital_lcp;
export const options = { scenarios: { featureEdges: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const errs = (page) => page.evaluate(() => window.__errs);
const STEP = { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19,HL-23,HL-24', reading: 'All three came back where the tile meets the tub or shower: the grout at that joint cracked.' };
const CARD = '[data-testid="procedure-change-MS-WP-03"]';

async function doubleTaps() {
  // Run, Ask Rovo and Import on the setup screens: each double tap does the work once.
  const { context, page } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  await toUnits(page);
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').click();
  await page.getByTestId('room-boxes').waitFor();
  await page.getByTestId('create').dblclick();
  await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  const sum = await call(page, 'propertySummary');
  const plan = await call(page, 'getPlanView');
  ok(sum.ok && (sum.data.book ?? []).length === 4 && plan.ok && plan.data.units.filter((u) => u.typeId !== 'common').length === 6 && (await count(page, '.hl-runlist li.fail')) === 0, `double tap on Run makes one property: 6 units, 4 book pages, no failed line (${plan.ok ? plan.data.units.filter((u) => u.typeId !== 'common').length : '?'} units, ${sum.ok ? (sum.data.book ?? []).length : '?'} pages)`);
  await page.getByTestId('book-ask').dblclick();
  await page.getByTestId('book-answer').waitFor();
  await page.waitForTimeout(600);
  ok((await count(page, '[data-testid="book-answer"]')) === 1 && (await count(page, '[data-testid="book-answer"] a.hl-cite-tag')) === 1, 'double tap on Ask Rovo shows one answer with one citation');
  await page.getByTestId('punch-import-open').click();
  await page.setInputFiles('[data-testid="punch-csv"]', csvFile(CSV_GOOD));
  await page.getByTestId('punch-import-go').dblclick();
  await page.getByTestId('punch-result').waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  const said = (await text(page, '[data-testid="punch-result"]')).trim();
  const dash = await call(page, 'getDashboard');
  const open = dash.ok ? dash.data.stats.open + dash.data.stats.fixing : -1;
  ok(said === '3 punch items added.' && open === 3, `double tap on Import adds the 3 rows once ("${said}", ${open} punch items on the site)`);
  await context.close();

  // Ask SmartSnagFix about an owner's request: a double tap saves one proposal.
  const b = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  const ref = await ownerReports(b.page);
  await b.page.goto(BASE + `?mock&view=panel&issue=${ref}&role=qa`, { waitUntil: 'load' });
  await b.page.getByTestId('ask-resident').waitFor();
  await b.page.getByTestId('ask-resident').dblclick();
  await b.page.getByTestId('draft-urgent').waitFor();
  await b.page.waitForTimeout(800);
  ok((await count(b.page, '[data-testid="draft-urgent"]')) === 1, `double tap on Ask SmartSnagFix saves one proposed change (${await count(b.page, '[data-testid="draft-urgent"]')} shown)`);
  // Accept, as the proposer: a double tap is refused once, in one line.
  await b.page.getByTestId('draft-accept-urgent').dblclick();
  await b.page.waitForTimeout(800);
  ok((await count(b.page, '.hl-drawer .hl-msg.error, [data-testid="resident-brief"] ~ .hl-msg.error')) <= 1 && /^Urgent\s*No/.test(await text(b.page, '[data-testid="brief-urgent"]')), 'double tap on Accept by the proposer: refused once, nothing changes');
  await b.context.close();

  // Approve a procedure change: a double tap by a different approver makes one new version.
  const p = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  await asRole(p.page, undefined, 'qa', 'proposeProcedureChange', STEP);
  await p.page.goto(BASE + '?mock&as=sam-approver&role=approver&tab=site', { waitUntil: 'load' });
  await p.page.locator(CARD).waitFor();
  await p.page.locator(CARD).getByTestId('approve-procedure-change').dblclick();
  await p.page.locator(`${CARD} [data-testid="procedure-version"]`).waitFor();
  await p.page.waitForTimeout(800);
  const ch = await call(p.page, 'getProcedureChanges');
  const approved = ch.ok ? JSON.stringify(ch.data).match(/"status":"approved"/g)?.length ?? 0 : -1;
  ok(approved === 1 && (await count(p.page, `${CARD} .hl-msg.error`)) === 0, `double tap on Approve approves the change once, with no error (${approved} approved)`);
  await p.context.close();

  // Mark the failed step on a comeback: a double tap saves one mark.
  const c = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  const cb = await ownerSaysNotFixed(c.page, 'A-05-0504', 'HL-8', 'The outlet is dead again');
  await c.page.goto(BASE + `?mock&view=panel&issue=${cb}&role=qa`, { waitUntil: 'load' });
  await c.page.getByTestId('failed-step').waitFor();
  await c.page.getByTestId('failed-step-pick').selectOption('MS-EL-02#4');
  await c.page.getByTestId('failed-step-why').fill('Insulation test read low; the box was wet');
  await c.page.getByTestId('triage-accept').dblclick();
  await c.page.getByTestId('comeback-mark').waitFor();
  await c.page.waitForTimeout(800);
  const pat = await asRole(c.page, undefined, 'qa', 'comebackPatterns', { procedure: 'MS-EL-02' });
  const g = pat.ok ? pat.data.procedures[0].groups.find((x) => x.stepNo === 4) : undefined;
  const mine = g ? g.comebacks.filter((x) => x.issueKey === cb).length : -1;
  ok(mine === 1 && (await count(c.page, '.hl-drawer .hl-msg.error')) === 0, `double tap on Accept with the failed step marks it once, no error (${mine} marks for ${cb})`);
  await c.context.close();
}

/** A CSV the person picked, imported on the done screen; returns what the card said. */
async function importSays(page, file) {
  await page.setInputFiles('[data-testid="punch-csv"]', file);
  await page.getByTestId('punch-import-go').click();
  await page.waitForTimeout(700);
  return {
    result: (await text(page, '[data-testid="punch-result"]')).trim(),
    error: (await text(page, '[data-testid="punch-import"] .hl-msg.error')).trim(),
    bad: await page.evaluate(() => [...document.querySelectorAll('[data-testid="punch-bad"] li')].map((l) => l.innerText)),
    retry: (await count(page, '[data-testid="punch-import-retry"]')) > 0,
  };
}

async function badInput() {
  const { context, page } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  // Rooms: a name another room has is refused; an empty name adds nothing.
  await toUnits(page);
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').click();
  await page.getByTestId('room-boxes').waitFor();
  const name = page.getByLabel('Name of Balcony');
  await name.fill('Kitchen');
  await name.press('Enter');
  ok(/Use a name no other room has/.test(await text(page, '[data-testid="room-boxes"]')), 'rooms: a name another room has is refused in words');
  await name.fill('Balcony');
  await name.press('Enter');
  const boxes = await count(page, '[data-testid^="room-box-"]');
  await page.getByLabel('Add a room').fill('   ');
  await page.getByLabel('Add a room').press('Enter');
  ok((await count(page, '[data-testid^="room-box-"], [data-testid^="room-place-"]')) === boxes, 'rooms: a room name of only spaces adds nothing');
  await page.getByTestId('create').click();
  await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
  await page.getByTestId('punch-import-open').click();

  // CSV files a person could pick by mistake: each is refused in words, and none offers to "try the rest again".
  const cases = [
    ['an empty file', csvFile('', 'empty.csv'), /CSV/],
    ['a header and no rows', csvFile('unit,room,trade,description\n', 'header.csv'), /header but no punch items/],
    ['the wrong columns', csvFile('flat,issue\n101,Leak\n', 'wrong.csv'), /The header needs these columns/],
    ['a photo renamed .csv', { name: 'photo.csv', mimeType: 'text/csv', buffer: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }, /header|CSV/],
  ];
  for (const [what, file, want] of cases) {
    const r = await importSays(page, file);
    ok(want.test(r.error) && !r.result, `csv, ${what}: refused in words ("${r.error}")`);
    ok(!r.retry, `csv, ${what}: no "Try the rest again" for a file that can never import (offered: ${r.retry})`);
  }
  // Every row bad: nothing is added and each row says why.
  const long = 'Leak '.repeat(401);
  const r = await importSays(page, csvFile(`unit,room,trade,description\n999,Bath,plumbing,Leak under the sink\n101,Garage,plumbing,Leak under the sink\n101,Bath,roofing,Leak under the sink\n101,Bath,plumbing,ab\n101,Bath,plumbing,${long}\n`, 'allbad.csv'));
  ok(/^No punch items added\./.test(r.result) && r.bad.length === 5, `csv, every row bad: nothing added, five rows listed (${r.result} | ${r.bad.join(' | ')})`);
  ok(r.bad.some((b) => /Row 2: .*999/.test(b)) && r.bad.some((b) => /Row 3: .*Garage/.test(b)) && r.bad.some((b) => /Row 5: Describe the problem/.test(b)) && r.bad.some((b) => /Row 6: Describe the problem/.test(b)), 'csv, every row bad: unknown unit, unknown room, too short and too long each say why');
  const e = await errs(page);
  ok(e.length === 0, `bad input: no page errors (${e.join(' | ')})`);

  // A person deletes the Rooms table on the Type A page: Check page changes says what is wrong, Apply waits.
  const edited = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('handoverlens-mock', 1);
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction('kv').objectStore('kv').get('state-v3');
      get.onsuccess = () => {
        const v = get.result;
        const p = v.confluence.pages.find(([, x]) => x.title === 'Maple Court: Type A')[1];
        p.body = p.body.replace(/<h2>Rooms<\/h2><table>[\s\S]*<\/table>$/, '<p>Rooms moved to the drawing.</p>');
        p.version += 1;
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, 'state-v3');
        tx.oncomplete = () => resolve('ok');
      };
    };
  }));
  await page.goto(BASE + '?mock', { waitUntil: 'load' });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('tab-layouts').click();
  await page.getByTestId('book-check').click();
  await page.getByTestId('book-diff').waitFor().catch(() => null);
  const diff = await text(page, '[data-testid="book-diff"]');
  ok(edited === 'ok' && /The page has no Rooms table\./.test(diff) && /Fix the page first\./.test(diff) && (await page.getByTestId('book-apply').isDisabled()), `book: a page with its Rooms table removed says so and Apply waits (${diff.replace(/\s+/g, ' ').slice(0, 160)})`);
  await context.close();

  // Correcting a comeback's step needs a reason of 5 or more characters.
  const c = await openPage(browser, '?mock&reset&view=panel&issue=HL-25&role=qa', '[data-testid="comeback-correct"]', { width: 760, height: 900, name: 'panel' });
  await c.page.getByTestId('comeback-correct').click();
  await c.page.getByTestId('comeback-correct-pick').selectOption('MS-WP-03#8');
  await c.page.getByTestId('comeback-correct-why').fill('    ');
  const spaces = await c.page.getByTestId('comeback-correct-save').isDisabled();
  await c.page.getByTestId('comeback-correct-why').fill('wet');
  ok(spaces && (await c.page.getByTestId('comeback-correct-save').isDisabled()), 'comeback: Save stays off with only spaces or a 3 letter reason');
  await c.context.close();
}

async function reloadMidFlow() {
  // Reload on the Place the rooms step: no half-made property, no error.
  const { context, page } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  await toUnits(page);
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').click();
  await page.getByTestId('room-boxes').waitFor();
  await page.goto(BASE + '?mock&fresh', { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const sum = await call(page, 'propertySummary');
  ok(sum.ok && !(sum.data.book ?? []).length && (await count(page, '[data-testid="start"], [data-testid="setup-units"], [data-testid="room-boxes"]')) > 0, `reload while placing rooms: nothing was created and setup is still there (${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 100)})`);
  const e = await errs(page);
  ok(e.length === 0, `reload while placing rooms: no page errors (${e.join(' | ')})`);
  // Through to the book, then a reload between Check page changes and Apply: nothing was applied, the edits show again.
  await page.goto(BASE + '?mock&fresh&reset', { waitUntil: 'load' });
  await page.getByTestId('start').waitFor();
  await toDone(page);
  await editTypePage(page, 'Maple Court: Type A', 'Study', 'Balcony');
  await page.goto(BASE + '?mock', { waitUntil: 'load' });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('tab-layouts').click();
  await page.getByTestId('book-check').click();
  await page.getByTestId('book-diff').waitFor();
  await page.locator('[data-testid="book-change"]', { hasText: 'Added Study' }).getByRole('button', { name: 'Accept' }).click();
  await page.reload({ waitUntil: 'load' });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('tab-layouts').click();
  await page.getByTestId('book-check').click();
  await page.getByTestId('book-diff').waitFor();
  ok((await count(page, '[data-testid="book-change"]')) === 2 && (await page.getByTestId('book-apply').isDisabled()), 'reload before Apply: both page edits are still waiting, nothing was applied');
  await context.close();

  // Reload mid-triage, after Rovo proposed a change: the proposal waits, the field is unchanged.
  const b = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  const ref = await ownerReports(b.page);
  await b.page.goto(BASE + `?mock&view=panel&issue=${ref}&role=qa`, { waitUntil: 'load' });
  await b.page.getByTestId('ask-resident').click();
  await b.page.getByTestId('draft-urgent').waitFor();
  await b.page.reload({ waitUntil: 'load' });
  const back = await b.page.getByTestId('draft-urgent').waitFor().then(() => true, () => false);
  ok(back && /^Urgent\s*No/.test(await text(b.page, '[data-testid="brief-urgent"]')) && (await count(b.page, '[data-testid="draft-accept-urgent"]')) === 1, 'reload mid-triage: the proposed change still waits for a person, Urgent still No');
  await b.context.close();

  // Agent activity: a row the agent made is still listed after a reload.
  const a = await openPage(browser, '?mock&reset&tab=agent', '[data-testid="activity-row"]', { name: 'agent' });
  const n0 = await count(a.page, '[data-testid="activity-row"]');
  await call(a.page, 'explainBlock', { issueKey: 'HL-3' });
  await a.page.goto(BASE + '?mock&tab=agent', { waitUntil: 'load' });
  await a.page.getByTestId('activity-row').first().waitFor();
  const n1 = await count(a.page, '[data-testid="activity-row"]');
  ok(n1 === n0 + 1, `reload: an agent call (explain-block on HL-3) is still in Agent activity after a reload (${n0} rows before the call, ${n1} after the reload)`);
  await a.context.close();
}

async function backButton() {
  // Back from the Place the rooms step stays in the app.
  const { context, page } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  await toUnits(page);
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').click();
  await page.getByTestId('room-boxes').waitFor();
  await page.goBack({ waitUntil: 'load' }).catch(() => null);
  await page.waitForTimeout(800);
  ok(/mock/.test(page.url()), `back in the setup wizard stays in the app (now at "${page.url()}")`);
  await context.close();
  // Back from the resident brief in an open punch item stays in the app.
  const b = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  const ref = await ownerReports(b.page);
  await b.page.goto(BASE + '?mock&tab=site', { waitUntil: 'load' });
  await showWaiting(b.page);
  await b.page.getByTestId(`approval-${ref}`).first().click();
  await b.page.getByTestId('resident-brief').waitFor();
  await b.page.goBack({ waitUntil: 'load' }).catch(() => null);
  await b.page.waitForTimeout(800);
  ok(/mock/.test(b.page.url()) && (await count(b.page, '[data-testid="dashboard"]')) === 1, `back from the resident brief stays on the dashboard (now at "${b.page.url()}")`);
  // Back after switching to the Agent activity tab stays in the app.
  await b.page.getByTestId('dash-tab-agent').click();
  await b.page.getByTestId('agent-activity').waitFor();
  await b.page.goBack({ waitUntil: 'load' }).catch(() => null);
  await b.page.waitForTimeout(800);
  ok(/mock/.test(b.page.url()), `back from the Agent activity tab stays in the app (now at "${b.page.url()}")`);
  await b.context.close();
}

async function widths() {
  for (const [w, h] of [[390, 844], [2560, 1440]]) {
    // The setup done screen with the book card and the CSV import open.
    const s = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { width: w, height: h, name: 'setup' });
    await toUnits(s.page);
    await s.page.getByTestId('sample-drawings').click();
    await s.page.getByTestId('next-rooms').click();
    await s.page.getByTestId('room-boxes').waitFor();
    let r = await sideways(s.page);
    ok(r.scroll <= 0, `${w}px place the rooms: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    await s.page.getByTestId('create').click();
    await s.page.getByTestId('setup-done').waitFor({ timeout: 20000 });
    await s.page.getByTestId('punch-import-open').click();
    await s.page.getByTestId('book-ask').click();
    await s.page.getByTestId('book-answer').waitFor();
    r = await sideways(s.page);
    ok(r.scroll <= 0, `${w}px setup done, book answer and import: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    await s.context.close();

    // Procedure changes card, Agent activity, the resident brief, the claim card: no sideways scroll, no jump on load.
    const p = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, width: w, height: h, name: 'site' });
    await asRole(p.page, undefined, 'qa', 'proposeProcedureChange', STEP);
    const ref = await ownerReports(p.page);
    const pages = [
      ['procedure changes', '?mock&role=approver&tab=site', CARD],
      ['agent activity', '?mock&tab=agent', '[data-testid="activity-row"]'],
      ['resident brief', `?mock&view=panel&issue=${ref}&role=qa`, '[data-testid="resident-brief"]'],
      ['claim card', '?mock&view=panel&issue=HL-10&role=qa', '[data-testid="claim-6"]'],
    ];
    for (const [name, q, sel] of pages) {
      await p.page.goto(BASE + q, { waitUntil: 'load' });
      await p.page.locator(sel).first().waitFor();
      await p.page.waitForTimeout(1000);
      r = await sideways(p.page);
      const cls = await shiftSoFar(p.page);
      ok(r.scroll <= 0, `${w}px ${name}: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
      ok(cls.total < 0.1, `${w}px ${name}: the page does not jump while it loads (layout shift ${cls.total.toFixed(3)}${cls.big ? `: ${cls.big}` : ''})`);
    }
    await p.context.close();
  }
}

/** Throttles the page's CPU 4x and checks the throttle took. */
async function slow(page, where) {
  const spin = () => page.evaluate(() => {
    const t0 = performance.now();
    let x = 0;
    for (let i = 0; i < 3e7; i++) x += i % 7;
    return performance.now() - t0 + (x < 0 ? 1 : 0);
  });
  const fast = await spin();
  await page.throttleCPU({ rate: 4 });
  const s = await spin();
  ok(s > 2 * fast, `cpu 4x ${where}: the throttle is in effect (${Math.round(fast)} ms, then ${Math.round(s)} ms)`);
}

async function slowPhone() {
  const { context, page } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  await toUnits(page);
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').click();
  await page.getByTestId('room-boxes').waitFor();
  await slow(page, 'setup');
  const top = await page.evaluate(() => parseFloat(document.querySelector('[data-testid="room-box-Balcony"]').style.top));
  await page.getByTestId('room-box-Balcony').focus();
  await timed('cpu4x-room-nudge', () => page.keyboard.press('ArrowDown'), () => page.waitForFunction((t) => parseFloat(document.querySelector('[data-testid="room-box-Balcony"]').style.top) > t, { timeout: 5000 }, top));
  await page.getByTestId('create').click();
  await page.getByTestId('setup-done').waitFor({ timeout: 30000 });
  await timed('cpu4x-book-ask', () => page.getByTestId('book-ask').click(), visible(page, '[data-testid="book-answer"]'));
  await page.getByTestId('punch-import-open').click();
  await page.setInputFiles('[data-testid="punch-csv"]', csvFile(CSV_GOOD));
  await timed('cpu4x-csv-import', () => page.getByTestId('punch-import-go').click(), visible(page, '[data-testid="punch-result"]', 20000));
  ok(true, 'cpu 4x: the property book answers and the CSV imports');
  await context.close();

  const b = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  const ref = await ownerReports(b.page);
  await asRole(b.page, undefined, 'qa', 'proposeProcedureChange', STEP);
  await b.page.goto(BASE + `?mock&view=panel&issue=${ref}&role=qa`, { waitUntil: 'load' });
  await b.page.getByTestId('ask-resident').waitFor();
  await slow(b.page, 'triage');
  await timed('cpu4x-brief-ask', () => b.page.getByTestId('ask-resident').click(), visible(b.page, '[data-testid="draft-urgent"]'));
  await b.page.goto(BASE + '?mock&as=sam-approver&role=approver&tab=site', { waitUntil: 'load' });
  await b.page.locator(CARD).waitFor();
  await timed('cpu4x-procedure-approve', () => b.page.locator(CARD).getByTestId('approve-procedure-change').click(), visible(b.page, `${CARD} [data-testid="procedure-version"]`));
  await timed('cpu4x-tab-agent', () => b.page.getByTestId('dash-tab-agent').click(), visible(b.page, '[data-testid="activity-row"]'));
  await b.page.goto(BASE + '?mock&role=approver&tab=bills&lines', { waitUntil: 'load' });
  await b.page.getByTestId('bill-WO-113').waitFor();
  if ((await b.page.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await b.page.getByTestId('bill-WO-113').click();
  await b.page.getByTestId('ra-RA-1').click();
  // Override sits behind a tap on its line (calm pass).
  await b.page.locator('[data-testid="ra-fold-1"] > summary').click();
  await b.page.getByTestId('ra-ov-open-1').waitFor();
  await timed('cpu4x-override-open', () => b.page.getByTestId('ra-ov-open-1').click(), visible(b.page, '[data-testid="ra-ov-1"]'));
  ok(true, 'cpu 4x: triage, approval, the agent tab and an override open');
  await b.context.close();
}

async function layoutShift() {
  // The new screens opened straight from a link: none jumps as its parts load (CLS under 0.1).
  const links = [
    ['Agent activity', '?mock&reset&tab=agent', '[data-testid="activity-row"]'],
    ['Site tab', '?mock&reset&tab=site', '[data-testid="approvals"]'],
    ['claim card (panel)', '?mock&reset&view=panel&issue=HL-10&role=qa', '[data-testid="claim-6"]'],
  ];
  for (const [name, q, sel] of links) {
    const { context, page } = await openPage(browser, q, sel, { name });
    await page.waitForTimeout(2000);
    const s = await shiftSoFar(page);
    ok(s.total < 0.1, `${name} from a link: layout shift ${s.total.toFixed(3)} under 0.1${s.big ? ` (${s.big})` : ''}`);
    await context.close();
  }
}

/** Presses Tab until each of these test ids has had the focus; returns the ones it never reached. */
async function tabUntil(page, ids, max = 120) {
  const got = new Set();
  for (let i = 0; i < max && got.size < ids.length; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid') ?? '');
    if (ids.includes(id)) got.add(id);
  }
  return ids.filter((x) => !got.has(x));
}

/**
 * The VP tab, the gadget, the trail and the thread at their edges: double taps on Write report and Witness, 390 px
 * and 2560 px, a reload with the thread open, Close back to the VP tab, a phone CPU 4x slower, the keyboard, a
 * contractor on the gadget, and the gadget opened from a link.
 */
async function vpEdges() {
  // Double tap on Write this week's report: one page, one link, the same title.
  const a = await openPage(browser, '?mock&reset&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { name: 'vp' });
  await a.page.getByTestId('vp-write-report').dblclick();
  await a.page.getByTestId('vp-report-link').waitFor();
  await a.page.waitForTimeout(500);
  ok((await count(a.page, '[data-testid="vp-report-link"]')) === 1 && /week of/.test(await text(a.page, '[data-testid="vp-report-link"]')), `double tap on Write this week's report shows one link (${await text(a.page, '[data-testid="vp-report-link"]')})`);
  // Double tap on Approve: one decision, at most one notice.
  await toHold(a.page);
  await a.page.goto(BASE + '?mock&as=aaron-witness&role=qa&view=panel&issue=HL-3', { waitUntil: 'load' });
  const witness = a.page.locator('.hl-step-detail button.hl-btn.primary', { hasText: /^Approve step 5$/ }).first();
  await witness.waitFor();
  await witness.dblclick();
  await a.page.waitForTimeout(1200);
  const audit = (await call(a.page, 'getSnagChain', { issueKey: 'HL-3' })).data?.audit ?? [];
  const witnessed = audit.filter((x) => x.action === 'stage_witnessed').length;
  const notices = audit.filter((x) => x.action === 'reviewer_notified').length;
  ok(witnessed === 1 && notices <= 1, `double tap on Approve records one decision and at most one notice (${witnessed} approved, ${notices} notified)`);
  // A reload with the thread open: the panel comes back, the trail opens again on its thread.
  await a.page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-19', { waitUntil: 'load' });
  await a.page.getByTestId('chain').waitFor();
  await openTrail(a.page, 'trail-open-reload-before');
  await a.page.getByTestId('trail-view-thread').click();
  await a.page.getByTestId('thread').waitFor();
  await a.page.reload({ waitUntil: 'load' });
  await a.page.getByTestId('chain').waitFor();
  await openTrail(a.page, 'trail-open-reload');
  await a.page.getByTestId('trail-view-thread').click();
  ok(await a.page.getByTestId('thread').waitFor().then(() => true, () => false), 'reload with the thread open: the panel and its thread come back');
  const e1 = await errs(a.page);
  ok(e1.length === 0, `vp edges: no console errors (${e1.join(' | ')})`);
  await a.context.close();

  // Close from the drawer is back on the VP tab, on the same tab after a reload too.
  const b = await openPage(browser, '?mock&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { name: 'vp' });
  await b.page.locator('[data-testid="vp-disc-crew_above_headcount"] [data-testid="vp-key-HL-10"]').click();
  await b.page.locator('.hl-drawer [data-testid="thread"]').waitFor();
  await b.page.locator('.hl-drawer-head button').click();
  ok(await until(b.page, () => !document.querySelector('.hl-drawer') && !!document.querySelector('[data-testid="vp-strip"]') && !/[?&]snag=/.test(location.search)), `Close from the drawer: back on the VP tab, the link no longer names the item (${await b.page.evaluate(() => location.search)})`);
  // The browser's Back from the drawer: the drawer closes, the VP tab is still there.
  await b.page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-key-HL-19"]').click();
  await b.page.locator('.hl-drawer [data-testid="thread"]').waitFor();
  await b.page.goBack();
  ok(await until(b.page, () => !document.querySelector('.hl-drawer') && !!document.querySelector('[data-testid="vp-strip"]')), 'Back from the drawer: back on the VP tab');
  await b.page.reload({ waitUntil: 'load' });
  const back = await b.page.getByTestId('vp-strip').waitFor().then(() => true, () => false);
  ok(back, `Close and reload: still on the VP tab (${back ? 'vp' : await b.page.evaluate(() => `${location.search} ${document.querySelector('[data-testid=dashboard]')?.dataset.tab} ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)}`)})`);
  // Keyboard: Tab reaches every discrepancy key and every Ask button.
  const want = await b.page.evaluate(() => [...document.querySelectorAll('[data-testid^="vp-disc-"] [data-testid^="vp-key-"], [data-testid^="vp-ask-"]')].map((e) => e.getAttribute('data-testid')));
  await b.page.locator('[data-testid="vp-project"]').focus();
  const missed = await tabUntil(b.page, want);
  ok(want.length >= 5 && missed.length === 0, `keyboard: Tab reaches every discrepancy key and Ask button (${want.length} stops${missed.length ? `, missed ${missed.join(', ')}` : ''})`);
  await b.page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-19', { waitUntil: 'load' });
  await b.page.getByTestId('chain').waitFor();
  await openTrail(b.page, 'trail-open');
  await b.page.locator('[data-testid="trail-view-graph"]').focus();
  const missedKeys = await tabUntil(b.page, ['trail-key-HL-14', 'trail-key-HL-19'], 20);
  ok(missedKeys.length === 0, `keyboard: Tab reaches each trail key (${missedKeys.join(', ') || 'both'})`);
  await b.page.keyboard.press('Enter');
  ok(await until(b.page, () => !!document.querySelector('[data-testid="thread"] > li.picked')), 'keyboard: Enter on a trail key shows its rows in the thread');
  await b.context.close();

  // 390 px and 2560 px: no sideways scroll on the VP tab (roll-up open), the gadget and the trail; the trail is a list at 390.
  for (const [w, h] of [[390, 844], [2560, 1440]]) {
    const p = await openPage(browser, '?mock&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { width: w, height: h, name: 'vp' });
    await p.page.locator('[data-testid^="vp-row-"]', { hasText: 'AquaSeal' }).click();
    await p.page.locator('[data-testid^="rollup-WO-"]').waitFor();
    let r = await sideways(p.page);
    ok(r.scroll <= 0, `${w}px VP tab with a roll-up open: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    await p.page.goto(BASE + '?mock&role=qa&view=gadget', { waitUntil: 'load' });
    await p.page.getByTestId('vp-strip').waitFor();
    r = await sideways(p.page);
    ok(r.scroll <= 0, `${w}px gadget: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    await p.page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-19', { waitUntil: 'load' });
    await p.page.getByTestId('chain').waitFor();
    await openTrail(p.page, 'trail-open');
    r = await sideways(p.page);
    const asList = await p.page.evaluate(() => getComputedStyle(document.querySelector('.hl-trail-svg')).display === 'none' && document.querySelector('[data-testid="trail-list"]').getBoundingClientRect().height > 40);
    ok(r.scroll <= 0 && (w > 480 || asList), `${w}px trail${w <= 480 ? ' as a list' : ''}: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''}${w <= 480 ? `, list ${asList}` : ''})`);
    await p.context.close();
  }

  // A phone CPU 4x slower: the VP tab, a roll-up, the trail and a node tap stay within 2 s.
  const s = await openPage(browser, '?mock&role=qa&tab=site', '[data-testid="dashboard"]', { name: 'site' });
  await s.page.throttleCPU({ rate: 4 });
  await timed('cpu4x-vp-tab', () => s.page.getByTestId('dash-tab-vp').click(), visible(s.page, '[data-testid="vp-headline"]'));
  // The contractor rows are behind Rework list.
  await s.page.getByTestId('vp-list').click();
  await s.page.getByTestId('vp-strip').waitFor();
  await timed('cpu4x-vp-rollup', () => s.page.locator('[data-testid^="vp-row-"]', { hasText: 'AquaSeal' }).click(), visible(s.page, '[data-testid^="rollup-WO-"]'));
  await s.page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-19', { waitUntil: 'load' });
  await s.page.getByTestId('chain').waitFor({ timeout: 20000 });
  await openTrail(s.page, 'cpu4x-trail-open');
  await timed('cpu4x-trail-pick', () => s.page.getByTestId('trail-node-HL-14').click(), visible(s.page, '[data-testid="thread"] > li.picked'));
  ok(true, 'cpu 4x: the VP tab, a roll-up, the trail and a node tap open');
  await s.context.close();

  // A contractor: the gadget says who it is for, and there is no VP tab in the contractor's view.
  const c = await openPage(browser, '?mock&persona=contractor&company=AquaSeal%20Contractors&view=gadget', '[data-testid="vp-gadget"]', { name: 'gadget' });
  ok(await until(c.page, () => /The VP view is for the site team\. Ask a Jira admin to add you in SmartSnagFix setup\./.test(document.querySelector('[data-testid="vp-refused"]')?.innerText ?? '')), `contractor on the gadget: the one refusal sentence (${await text(c.page, '[data-testid="vp-gadget"]')})`);
  await c.page.goto(BASE + '?mock&persona=contractor&company=AquaSeal%20Contractors', { waitUntil: 'load' });
  await c.page.waitForTimeout(1500);
  ok((await count(c.page, '[data-testid="dash-tab-vp"]')) === 0, 'contractor view: no VP tab');
  await c.context.close();

  // The gadget from a link: nothing moves as it loads, and no 3D code.
  const g = await openPage(browser, '?mock&role=qa&view=gadget', '[data-testid="vp-strip"]', { name: 'gadget' });
  await g.page.waitForTimeout(1500);
  const sh = await shiftSoFar(g.page);
  ok(sh.total < 0.001, `gadget from a link: layout shift ${sh.total.toFixed(4)}${sh.big ? ` (${sh.big})` : ''}`);
  ok((await loaded3d(g.page)).length === 0, 'gadget from a link: no 3D code loaded');
  await g.context.close();
}

/** Site walk: a double tap on Ask, bad answers refused with nothing saved, 390 px, and no jump when the walk card loads. */
async function walkEdges() {
  const a = await openPage(browser, '?mock&reset&view=panel&issue=HL-27&role=qa', '[data-testid="ask-walk"]', { width: 390, height: 844, name: 'panel' });
  await a.page.getByTestId('ask-walk').dblclick();
  await a.page.getByTestId('ask-walk-note').waitFor();
  ok((await count(a.page, '[data-testid="ask-walk-note"]')) === 1, 'walk: a double tap on Ask shows one note');
  let r = await sideways(a.page);
  ok(r.scroll <= 0, `390px panel with Ask: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
  const n = (await walkRows(a.page)).length;
  const bad = await call(a.page, 'walkAnswers', { ...WALK, wetOrHazard: 'maybe', qa: 'no questions here' });
  ok(!bad.ok && bad.error.code === 'VALIDATION' && /Nothing was saved/.test(bad.error.message) && (await walkRows(a.page)).length === n, `walk: bad answers are refused and nothing is saved (${bad.ok ? 'saved' : bad.error.message})`);
  // Live retest 15 Dec HL-52 (G3): "no \u2014 damp to the touch" and "Same as: none".
  const dash = await call(a.page, 'walkAnswers', { ...WALK, wetOrHazard: 'no \u2014 damp to the touch' });
  ok(!dash.ok && /never a dash/.test(dash.error.message) && (await walkRows(a.page)).length === n, `walk: a dash in a card field is refused (${dash.ok ? 'saved' : dash.error.message})`);
  const saved = await call(a.page, 'walkAnswers', { ...WALK, sameAs: 'none' });
  ok(saved.ok && saved.data.suggestion.sameAs === undefined, `walk: good answers save, and sameAs "none" is saved blank (${saved.ok ? JSON.stringify(saved.data.suggestion) : saved.error.message})`);
  // From a link, with the walk saved (same browser context, so the mock keeps it): the walk card and the prefilled
  // triage are there on first paint, no jump. The init script runs again on each load, so shifts count from zero.
  for (const w of [390, 2560]) {
    await a.page.setViewportSize({ width: w, height: 900 });
    await a.page.goto(BASE + '?mock&view=panel&issue=HL-27&role=qa', { waitUntil: 'load' });
    await a.page.getByTestId('walk-card').waitFor();
    await a.page.waitForTimeout(1500);
    r = await sideways(a.page);
    const sh = await shiftSoFar(a.page);
    ok(r.scroll <= 0, `${w}px triage with the walk card: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    ok(sh.total < 0.001, `${w}px triage with the walk card from a link: layout shift ${sh.total.toFixed(4)}${sh.big ? ` (${sh.big})` : ''}`);
    const e = await errs(a.page);
    ok(e.length === 0, `${w}px walk card: no console errors (${e.join(' | ')})`);
  }
  await a.context.close();
}

/** Site walk on a done item: refused, nothing saved, and the panel offers no Ask. */
async function walkDoneEdge() {
  const a = await openPage(browser, '?mock&reset&view=panel&issue=HL-27&role=qa', '[data-testid="ask-walk"]', { width: 760, height: 900, name: 'panel' });
  try {
    let key;
    for (let i = 1; i <= 40 && !key; i++) {
      const c = await call(a.page, 'getSnagChain', { issueKey: `HL-${i}` });
      if (c.ok && c.data.snag.state === 'closed') key = `HL-${i}`;
    }
    ok(!!key, `walk done: the demo has a closed item (${key})`);
    const n = (await call(a.page, 'getItemThread', { issueKey: key })).data?.rows?.length ?? -1;
    const r = await call(a.page, 'walkAnswers', { ...WALK, issueKey: key });
    const after = (await call(a.page, 'getItemThread', { issueKey: key })).data?.rows?.length ?? -2;
    ok(!r.ok && r.error.code === 'INVALID_STATE' && r.error.message === `${key} is done. Nothing was saved.` && after === n, `walk done: refused and nothing saved (${r.ok ? r.data.status : r.error.message}, ${n} to ${after} rows)`);
    await a.page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`, { waitUntil: 'load' });
    await a.page.getByTestId('more').waitFor();
    ok((await count(a.page, '[data-testid="ask-walk"]')) === 0 && (await count(a.page, '[data-testid="more-walk"]')) === 0, 'walk done: no Ask and no walk card on a done item');
    const e = await errs(a.page);
    ok(e.length === 0, `walk done: no console errors (${e.join(' | ')})`);
  } finally {
    await a.context.close();
  }
}

/** Find a fixer: bad ZIPs and an unknown trade are refused in words; a double call gives the same links. */
async function fixerEdges() {
  const a = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    for (const zip of ['7870', '78701-1234', 'abcde', '78701&q=x']) {
      const r = await call(a.page, 'findContractors', { trade: 'plumbing', defect: 'wet wall', zip });
      ok(!r.ok && r.error.code === 'VALIDATION' && /5 digit US ZIP/.test(r.error.message), `fixer: ZIP "${zip}" is refused in words (${r.ok ? 'accepted' : r.error.message})`);
    }
    const odd = await call(a.page, 'findContractors', { trade: 'astrologer', defect: 'wet wall', zip: '10001' });
    ok(odd.ok && !odd.data.publicSearch, 'fixer: a trade outside the list gets no Maps link');
    const [x, y] = await Promise.all([1, 2].map(() => call(a.page, 'findContractors', { trade: 'hvac', defect: 'no air', zip: '10001' })));
    ok(x.ok && y.ok && x.data.publicSearch.mapsUrl === y.data.publicSearch.mapsUrl, 'fixer: a double call gives the same link');
    ok(x.ok && /^\[[^\]]+\]\(https:\/\/[^\s()]+\)$/.test(x.data.publicSearch.mapsLine), 'fixer: the Maps line is Markdown with no space between ] and (');
    // G2 (live retest 15 Dec A06, A09): a license link only for a licensed trade, from that trade's board; none outside TX, CA and FL.
    ok(x.ok && x.data.publicSearch.licenceLine === undefined, 'fixer: no license board on file for New York, so no license line');
    const board = async (trade) => (await call(a.page, 'findContractors', { trade, defect: 'wet wall', zip: '78701' })).data?.publicSearch?.licenceLine;
    const lines = { paint: await board('drywall-painter'), gc: await board('general-contractor'), eng: await board('structural-engineer'), plumber: await board('plumber'), hvac: await board('hvac') };
    ok(!lines.paint && !lines.gc && lines.eng === '[Check the license](https://pels.texas.gov/roster/pesearch.html)' && lines.plumber === '[Check the license](https://tsbpe.texas.gov/find-a-licenseregistration/)' && lines.hvac === '[Check the license](https://www.tdlr.texas.gov/verify.htm)', `fixer: Texas license lines per trade (${JSON.stringify(lines)})`);
    const e = await errs(a.page);
    ok(e.length === 0, `fixer edges: no console errors (${e.join(' | ')})`);
  } finally {
    await a.context.close();
  }
}

/** Fixer network screens: bad input refused in words with nothing saved, double taps, a reload, 390 px and 2560 px. */
async function fixerNetworkEdges() {
  const a = await openPage(browser, '?mock&reset&view=portal&request=DCP-902&fixerjoin', '[data-testid="fixer-join"]', { width: 390, height: 844, name: 'portal' });
  try {
    const page = a.page;
    let r = await sideways(page);
    ok(r.scroll <= 0, `390px join form: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    ok(!(await page.getByTestId('fx-publish').isChecked()), 'fixer join: the consent box for the public phone mode starts unticked');
    await fillJoin(page, { ...JOIN, zip: '7872' });
    await page.getByTestId('fx-save').click();
    await page.locator('.hl-msg.error').waitFor();
    const pending = async () => ((await call(page, 'listFixers')).data?.fixers ?? []).filter((f) => f.status === 'pending').length;
    ok(/5 digit ZIP/.test(await text(page, '.hl-msg.error')) && (await pending()) === 0, 'fixer join: a bad ZIP is refused in words and nothing is saved');
    await page.getByTestId('fx-zip').fill(JOIN.zip);
    await page.getByTestId('fx-save').dblclick();
    await page.waitForTimeout(800);
    ok((await pending()) === 1 && (await count(page, '.hl-msg.error')) === 0, `fixer join: a double tap saves one application (${await pending()} waiting)`);
    // Reload without ?reset (which would wipe the preview): the same request opened again.
    await page.goto(BASE + '?mock&view=portal&request=DCP-902&fixerjoin', { waitUntil: 'load' });
    await page.getByTestId('fixer-join-status').waitFor();
    ok(/Waiting for the builder/.test(await text(page, '[data-testid="fixer-join-status"]')) && (await page.getByTestId('fx-licence').inputValue()) === JOIN.licence, 'fixer join: after a reload the form keeps the details and still waits');
    ok(!(await page.getByTestId('fx-publish').isChecked()) && !((await call(page, 'listFixers')).data?.fixers ?? []).some((f) => f.id === 'f-DCP-902' && f.publish), 'fixer join: not ticked, not published, after a reload too');

    // Settings, Fixers: 390 px and a double tap on Approve, as a different person.
    await page.goto(BASE + '?mock&as=checker', { waitUntil: 'load' });
    await page.getByTestId('open-settings').first().click();
    await page.getByTestId('tab-fixers').click();
    await page.getByTestId('fixer-f-DCP-902').waitFor();
    r = await sideways(page);
    ok(r.scroll <= 0, `390px Fixers tab: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    await page.locator('[data-testid="fixer-f-DCP-902"] [data-testid="fixer-approve"]').dblclick();
    await page.waitForTimeout(800);
    ok((await text(page, '[data-testid="fixer-f-DCP-902"] [data-testid="fixer-status"]')) === 'Approved' && (await count(page, '.hl-msg.error')) === 0, 'Fixers tab: a double tap on Approve approves once, no error');

    // A job: a bad price refused in words, a double tap on Send gives one reply, a decline on another offer.
    const sent = await call(page, 'sendFixerRequest', ROOF_JOB);
    ok(sent.ok && sent.data.sent, 'fixer edges: the job is sent');
    const names = sent.ok && sent.data.sent ? sent.data.sentTo.map((x) => x.fixer) : [];
    const key = `${sent.data.jobId}-${names.indexOf('Northgate Roof Care') + 1}`;
    await page.goto(BASE + `?mock&view=portal&request=${key}`, { waitUntil: 'load' });
    await page.getByTestId('fixer-job').waitFor();
    await page.waitForTimeout(1200);
    const sh = await shiftSoFar(page);
    ok(sh.total < 0.1, `fixer job from a link: layout shift ${sh.total.toFixed(4)}${sh.big ? ` (${sh.big})` : ''}`);
    await page.getByTestId('job-price').fill('abc');
    await page.getByTestId('job-date').fill('2030-01-05');
    await page.getByTestId('job-send').click();
    await page.locator('.hl-msg.error').waitFor();
    ok(/price in dollars/.test(await text(page, '.hl-msg.error')), 'fixer job: a price that is not a number is refused in words');
    await page.getByTestId('job-price').fill('450');
    await page.getByTestId('job-send').dblclick();
    await page.getByTestId('job-status').waitFor();
    await page.waitForTimeout(600);
    ok((await count(page, '.hl-msg.error')) === 0 && /You sent your price/.test(await text(page, '[data-testid="job-status"]')), 'fixer job: a double tap on Send sends one price');
    const other = `${sent.data.jobId}-${names.findIndex((n) => n !== 'Northgate Roof Care') + 1}`;
    for (const w of [390, 2560]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(BASE + `?mock&view=portal&request=${other}`, { waitUntil: 'load' });
      await page.getByTestId('fixer-job').waitFor();
      r = await sideways(page);
      ok(r.scroll <= 0, `${w}px fixer job: no sideways scroll (${r.scroll}px${r.wide.length ? `: ${r.wide.join(', ')}` : ''})`);
    }
    ok((await count(page, '[data-testid="fixer-demo"]')) === 0, 'fixer job: no demo-reply label on a demo fixer\'s request');
    await page.getByTestId('job-decline').click();
    await page.getByTestId('job-status').waitFor();
    ok(/You declined this job/.test(await text(page, '[data-testid="job-status"]')), 'fixer job: decline is recorded');
    const e = await errs(page);
    ok(e.length === 0, `fixer network edges: no console errors (${e.join(' | ')})`);
  } finally {
    await a.context.close();
  }
}

/**
 * The VP tab with a punch item open beside it, at the width of the live Jira page (1480 px, 15 Dec): the tab row's
 * last tab and the rules line never draw over each other, and no number in the strip breaks inside itself
 * ("5 (56%" over ")", "$4,18" over "0" on the live site).
 */
async function vpPanelOpen() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=vp&list', '[data-testid="vp-strip"]', { width: 1480, height: 900, name: 'vp-panel' });
  try {
    await page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid^="vp-key-"]').first().click();
    await page.locator('.hl-drawer [data-testid="trail-block"]').waitFor();
    await page.waitForTimeout(400);
    // Rework is a lens on the sheet (slice 1): no tab row over it. Its headline and strip sit clear of the lens row and See all.
    const hit = await page.evaluate(() => {
      const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const own = [...document.querySelectorAll('[data-testid="vp-headline"], [data-testid="vp-strip"]')].map((e) => e.getBoundingClientRect());
      if (own.length < 2) return ['no headline or strip'];
      return [...document.querySelectorAll('[data-testid="lenses"] button, [data-testid="view-list"]')].filter((t) => own.some((r) => meet(t.getBoundingClientRect(), r))).map((t) => t.textContent.trim());
    });
    ok(hit.length === 0, `vp with the panel open: the headline and strip sit clear of the lens row and See all (${hit.join(', ') || 'none touch'})`);
    const broken = await page.evaluate(() => {
      const bad = [];
      for (const b of document.querySelectorAll('[data-testid="vp-strip"] .hl-kpi b')) {
        const t = b.firstChild;
        if (!t || t.nodeType !== 3) continue;
        let at = 0;
        for (const w of t.textContent.split(' ')) {
          const r = document.createRange();
          r.setStart(t, at);
          r.setEnd(t, at + w.length);
          if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) bad.push(w);
          at += w.length + 1;
        }
        if (b.scrollWidth > b.clientWidth + 1) bad.push(`${t.textContent} runs out of its cell`);
      }
      return bad;
    });
    ok(broken.length === 0, `vp with the panel open: no number breaks inside itself or runs out of its cell (${broken.join(', ') || 'none'})`);
    const e = await errors();
    ok(e.length === 0, `vp with the panel open: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * A punch item deleted in Jira before SmartSnagFix listened (the preview's Jira loses HL-12): Sync now and Run setup
 * again forget it once and say so; the tower, the lists, the bills and the VP stop showing it; a second press says nothing.
 */
async function deletedInJira() {
  const { context, page } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  const before = JSON.stringify(await Promise.all(['getPlanView', 'getDashboard', 'getVpSummary', 'billStatement'].map((n) => call(page, n))));
  const dropped = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('handoverlens-mock', 1);
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction('kv').objectStore('kv').get('state-v3');
      get.onsuccess = () => {
        const v = get.result;
        const n = v.jira.issues.length;
        v.jira.issues = v.jira.issues.filter(([k]) => k !== 'HL-12');
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, 'state-v3');
        tx.oncomplete = () => resolve(n - v.jira.issues.length);
      };
    };
  }));
  await page.goto(BASE + '?mock', { waitUntil: 'load' });
  await page.locator('[data-testid="dashboard"]').waitFor();
  const sync = await call(page, 'syncGraph');
  ok(dropped === 1 && before.includes('"HL-12"') && sync.ok && sync.data.removedDeleted === 1, `Sync now forgets the one item deleted in Jira (${dropped} dropped, ${sync.ok ? sync.data.removedDeleted : JSON.stringify(sync).slice(0, 120)} removed)`);
  const after = JSON.stringify(await Promise.all(['getPlanView', 'getDashboard', 'getVpSummary', 'billStatement'].map((n) => call(page, n))));
  ok(!after.includes('"HL-12"'), 'the tower, the lists, the bills and the VP no longer show HL-12');
  const again = await call(page, 'syncGraph');
  const setup = await call(page, 'setupDemoDev', { phase: 'phone' });
  ok(again.ok && !again.data.removedDeleted && setup.ok && !setup.data.steps.some((x) => x.label === 'Deleted in Jira'), 'a second Sync now and Run setup again remove nothing more and say nothing');
  const e = await errs(page);
  ok(e.length === 0, `deleted in Jira: no page errors (${e.join(' | ')})`);
  await context.close();
}

/**
 * The Contractors lens: the default pick is the contractor most waited on, the floor counts add up to its sentence,
 * picking another moves the counts, ?pick= links to one, reduced motion draws the riser at once, and the flat grid
 * (no 3D) carries the same colors and counts.
 */
async function contractors() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="lens-contractors"]', { name: 'contractors' });
  const state = () => page.evaluate(() => ({
    rows: [...document.querySelectorAll('[data-testid="contractor-row"]')].map((r) => ({ name: r.dataset.name, waiting: Number(r.dataset.waiting), on: r.getAttribute('aria-pressed') === 'true' })),
    sentence: document.querySelector('[data-testid="sheet-sentence"]')?.textContent ?? '',
    sum: [...document.querySelectorAll('[data-testid^="floor-"][data-n]')].reduce((n, b) => n + Number(b.dataset.n), 0),
    painted: Number(document.querySelector('[data-testid="dashboard"]')?.dataset.painted ?? -1),
  }));
  try {
    await page.getByTestId('lens-contractors').click();
    ok(await until(page, () => document.querySelectorAll('[data-testid="contractor-row"]').length > 0), 'contractors: the lens shows a column per contractor');
    let s = await state();
    const top = s.rows[0];
    const said = Number(/(\d+) items? waits? on it/.exec(s.sentence)?.[1] ?? -1);
    ok(top.on && s.rows.every((r) => r.waiting <= top.waiting), `contractors: the default pick is the one most waited on (${top.name}, ${top.waiting})`);
    ok(said === top.waiting && s.sum === said && s.painted > 0, `contractors: the floor counts add up to the sentence ("${s.sentence}", rail ${s.sum}, ${s.painted} units painted)`);
    ok(new RegExp(`^${top.name} holds floors`).test(s.sentence) && !/[–—·!]/.test(s.sentence), `contractors: one plain sentence names who holds the floors ("${s.sentence}")`);
    const volt = s.rows.find((r) => r.name === 'VoltLine Electric');
    await page.locator('[data-testid="contractor-row"][data-name="VoltLine Electric"]').click();
    ok(await until(page, () => /^VoltLine Electric/.test(document.querySelector('[data-testid="sheet-sentence"]')?.textContent ?? '')), 'contractors: picking VoltLine says VoltLine');
    s = await state();
    ok(s.sum === volt.waiting && s.rows.find((r) => r.name === 'VoltLine Electric').on, `contractors: the rail counts move to VoltLine's (${s.sum}, wanted ${volt.waiting})`);
    ok(await page.getByTestId('sheet-open').isVisible(), 'contractors: one button opens the unit waiting longest');
    ok((await errors()).length === 0, `contractors: no page errors (${(await errors()).join(' | ')})`);
  } finally {
    await context.close();
  }
  // A link to one contractor, with reduced motion: the riser stands at full height at once, on the flat grid.
  const b = await openPage(browser, '?mock&reset&role=qa&tab=contractors&pick=AirFlow%20MEP', '[data-testid="contractor-row"]', { name: 'contractors-link' });
  try {
    await b.page.emulateMedia({ reducedMotion: 'reduce' });
    await b.page.reload({ waitUntil: 'load' });
    await b.page.locator('[data-testid="contractor-row"]').first().waitFor();
    const on = await b.page.evaluate(() => {
      const r = document.querySelector('[data-testid="contractor-row"][aria-pressed="true"]');
      const bar = r?.querySelector('.hl-riser-bar');
      return { name: r?.dataset.name, anims: bar ? bar.getAnimations().length : -1, grid: !!document.querySelector('[data-testid="flat-grid"]'), cells: document.querySelectorAll('[data-testid^="cell-"][data-tone="some"], [data-testid^="cell-"][data-tone="many"]').length, waiting: Number(r?.dataset.waiting ?? -1) };
    });
    ok(on.name === 'AirFlow MEP', `contractors: ?pick= opens on that contractor (${on.name})`);
    ok(on.anims === 0, `contractors: reduced motion draws the riser at once (${on.anims} animations)`);
    ok(on.grid && (on.waiting === 0 ? on.cells === 0 : on.cells > 0), `contractors: the flat grid takes the lens colors (${on.cells} units colored, ${on.waiting} waiting)`);
  } finally {
    await b.context.close();
  }
}

/** Every screen leads back to the tower (21 Dec): Overview and Settings contractor rows, door codes, the headcount, Admin. */
async function towerLinks() {
  const picked = (page) => page.evaluate(() => document.querySelector('[data-testid="contractor-row"][aria-pressed="true"]')?.dataset.name ?? '');
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=overview', '[data-testid="breakdown"]', { name: 'links-overview' });
  try {
    await page.locator('[data-testid="score-WO-114"]').click();
    await page.locator('[data-testid="score-tower"]').click();
    ok(await until(page, () => !!document.querySelector('[data-testid="contractor-row"][aria-pressed="true"]')) && /AquaSeal/.test(await picked(page)), `links: an Overview contractor opens the Contractors lens on it (${await picked(page)})`);
    await page.goto(`${BASE}?mock&role=qa&tab=site`, { waitUntil: 'load' });
    // The Crew lens link sits with the counters (calm budget 21 Dec): Count opens them.
    await page.locator('[data-testid="crew-today-open"]').click();
    await page.locator('[data-testid="crew-today-tower"]').click();
    ok(await until(page, () => document.querySelector('[data-testid="lens-crew"]')?.getAttribute('aria-pressed') === 'true'), 'links: the daily headcount opens the Crew lens');
    await page.goto(`${BASE}?mock&role=qa&doors`, { waitUntil: 'load' });
    await page.locator('[data-testid="door-open-A-14-1401"]').click();
    ok(await until(page, () => !!document.querySelector('[data-testid="unit-view"]')), 'links: a unit on the door code sheet opens it on the tower');
    await page.goto(`${BASE}?mock&role=qa&settings`, { waitUntil: 'load' });
    await page.locator('[data-testid="con-tower-AquaSeal Contractors"]').click();
    ok(await until(page, () => !!document.querySelector('[data-testid="contractor-row"][aria-pressed="true"]')) && /AquaSeal/.test(await picked(page)), `links: a Settings contractor's floors open the Contractors lens on it (${await picked(page)})`);
    await page.goto(`${BASE}?mock&view=admin`, { waitUntil: 'load' });
    await page.locator('[data-testid="admin-tower"]').click();
    ok(await until(page, () => !/view=admin/.test(location.search) && !!document.querySelector('[data-testid="dashboard"]'), null, 15000), 'links: Admin opens the tower with one button');
    ok((await errors()).length === 0, `links: no page errors (${(await errors()).join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { contractors, towerLinks, deletedInJira, vpPanelOpen, doubleTaps, badInput, reloadMidFlow, backButton, widths, slowPhone, layoutShift, vpEdges, walkEdges, walkDoneEdge, fixerEdges, fixerNetworkEdges };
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
