// End-to-end journey + screenshots for the Custom UI in mock mode (the real service runs in the browser).
// Needs the dev server: npm run dev:ui (http://127.0.0.1:5173). Run: node e2e/shots.mjs
// Covers all three personas, the cross-persona loop, negative paths, mobile, grid fallback and reload persistence.
import { chromium } from '@playwright/test';
import { mkdirSync, copyFileSync } from 'node:fs';
import { testPhoto } from './testPhoto.mjs';

const BASE = process.env.HL_URL ?? 'http://127.0.0.1:5173/';
// docs/screenshots (tracked) only when asked, so a normal test run leaves the repo clean.
const OUT = [process.env.HL_SHOTS ?? 'e2e/.shots', ...(process.env.HL_UPDATE_SHOTS === '1' ? ['docs/screenshots'] : [])];
OUT.forEach((d) => mkdirSync(d, { recursive: true }));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const ONLY = process.env.HL_ONLY; // optional: run one section ("loop", "views", "negative")

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let failed = 0;
let passed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (cond) passed++;
  else failed++;
};

async function open(q, { w = 1440, h = 900, wait = 2500 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/unmount|DevTools/i.test(m.text())) errors.push(`${q}: console: ${m.text()}`);
  });
  await page.goto(BASE + q);
  await page.waitForTimeout(wait);
  return page;
}
async function shot(page, name, opts = {}) {
  const p = `${OUT[0]}/${name}.png`;
  await page.screenshot({ path: p, ...opts });
  for (const d of OUT.slice(1)) copyFileSync(p, `${d}/${name}.png`);
}
const photo = testPhoto;
const text = async (page, sel) => (await page.locator(sel).first().innerText().catch(() => ''));
const num = async (page, id) => Number(await page.getByTestId(id).innerText());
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
  const d = page.getByTestId('more').first();
  if ((await d.getAttribute('open')) === null) await d.locator('summary').click();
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
async function override(page) {
  const b = page.getByTestId('demo-override');
  if (await b.count()) {
    demoOverrides++;
    await b.click();
    await page.waitForTimeout(800);
  }
}
async function closeDrawer(page) {
  const btn = page.locator('.hl-drawer button', { hasText: /^Close$|‹ Queue/ }).first();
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
  check(/Start with HL-10\./.test(await line.innerText()) && /Earlier stage: HL-3/.test(await line.innerText()), 'it names the video item (HL-10) and the earlier stage (HL-3)');
  await shot(page, 'p00-start-here');
  await page.getByTestId('start-open').click();
  await page.waitForTimeout(1500);
  check(/HL-10/.test(await page.locator('.hl-drawer h2').first().innerText().catch(() => '')), '"Open HL-10" opens that punch item');
  check((await page.getByTestId('start-here').count()) === 0, 'the tip goes away once it has done its job');
  await page.reload();
  await page.waitForTimeout(3000);
  check((await page.getByTestId('start-here').count()) === 0, 'and stays away after a reload');
  await page.context().close();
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
  const page = await open('?mock&reset', { wait: 3000 });
  // The first load after a server start can take longer than the fixed wait: wait for the element itself.
  check(await page.getByTestId('dashboard').waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false), 'developer persona opens on the dashboard');
  // One job per tab: QA opens on Site (crew, then what waits on the team, then what is late), with nothing about money.
  check((await page.getByTestId('dash-tab-site').getAttribute('aria-selected')) === 'true' && (await page.getByTestId('crew-today').isVisible()) && (await page.getByTestId('approvals').isVisible()) && (await page.getByTestId('overdue').isVisible()), 'QA opens on the Site tab: crew on site today, waiting on your team, overdue');
  const siteOrder = await page.locator('#dash-panel [data-testid]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((t) => ['crew-today', 'approvals', 'overdue'].includes(t)));
  check(siteOrder.join(',') === 'crew-today,approvals,overdue', `Site reads in order: crew, waiting, overdue (${siteOrder.join(',')})`);
  check((await page.getByTestId('bill-check').count()) === 0 && (await page.getByTestId('kpis').count()) === 0 && !/\$\d/.test(await page.locator('#dash-panel').innerText()), 'the Site tab shows no bill check, no counts and no money');
  // Crew on site today: QA counts each contractor's crew, a stepper and Save, one tap per contractor.
  const crewRow = page.getByTestId('muster-WO-113');
  check((await crewRow.isVisible()) && /AquaSeal Contractors/.test(await crewRow.innerText()) && !/claimed/i.test(await crewRow.innerText()), 'QA sees Crew on site today with a card for AquaSeal WO-113, without the claim');
  await page.getByTestId('muster-WO-113-count').fill('0');
  for (let i = 0; i < 3; i++) await crewRow.getByRole('button', { name: /^More: crew/ }).click();
  await page.getByTestId('muster-WO-113-file').setInputFiles(await photo(page));
  await page.getByTestId('muster-WO-113-shot').waitFor();
  await page.getByTestId('muster-WO-113-save').click();
  const saved = await waitFor(page, '[data-testid="muster-WO-113-saved"]');
  check(saved && /^Saved \d{1,2}:\d{2} [AP]M by You · photo$/.test(await text(page, '[data-testid="muster-WO-113-saved"]')) && (await page.getByTestId('muster-WO-113-count').inputValue()) === '3', `the muster saves with the server time, who counted and the crew photo (${await text(page, '[data-testid="muster-WO-113-saved"]')})`);
  await page.getByTestId('muster-WO-114-file').setInputFiles(await photo(page));
  await page.getByTestId('muster-WO-114-shot').waitFor();
  await page.getByTestId('muster-WO-114-save').click();
  await waitFor(page, '[data-testid="muster-WO-114-saved"]');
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
  const t0 = await num(page, 'kpi-tenant');
  const over0 = await num(page, 'kpi-overdue');
  check((await num(page, 'kpi-claims')) === 1, 'overview counts the one claim over allowance (HL-10 step 6)');
  check(over0 >= 2, `dashboard shows overdue punch items against the repair offer date (${over0})`);
  check(/rules: Texas/.test(await text(page, '.hl-dash-sub')) && !/six years/i.test(await page.innerText('body')), 'dashboard states the active rules (Texas), never six years');
  check((await page.getByTestId('bill-check').count()) === 0 && (await page.getByTestId('crew-today').count()) === 0 && (await page.getByTestId('flats').isVisible()), 'the Overview tab holds counts and records, not the bill check or the muster');
  // Contractors: one line each, counted from stored items; the seeded comeback counts against AquaSeal (1 of 3 closed).
  const score = await text(page, '[data-testid="score-WO-114"]');
  check(/AquaSeal Contractors · Plumbing and waterproofing/.test(score) && /3 closed · 1 comeback \(1 of 3\) · 1 claim over allowance: 1 waiting/.test(score), `contractors card: AquaSeal's record as counts (${score.replace(/\n/g, ' ')})`);
  await page.getByTestId('score-WO-114').click();
  check(/HL-19 came back after HL-14/.test(await text(page, '[data-testid="score-open"]')) && /withheld \(fictional demo rates\)/.test(await text(page, '[data-testid="score-open"]')), 'contractor record names the comeback and labels the demo rates');
  await page.getByTestId('scorecards').scrollIntoViewIfNeeded();
  await shot(page, '34-contractors');
  check((await page.getByTestId('by-trade').innerText()).includes('HVAC'), 'breakdown by trade lists all five trades');
  check((await page.getByTestId('by-contractor').innerText()).includes('AquaSeal Contractors'), 'breakdown by contractor');
  await page.locator('#dash-panel').evaluate(() => document.querySelector('.hl-dash')?.scrollTo(0, 0));
  await shot(page, '20-developer-overview');

  // Bills: the bill check and running bills, nothing else. Totals first (the demo's fictional rates, labelled).
  await tab(page, 'bills');
  check((await page.getByTestId('bill-check').isVisible()) && (await page.getByTestId('crew-today').count()) === 0 && (await page.getByTestId('approvals').count()) === 0 && (await page.getByTestId('kpis').count()) === 0, 'the Bills tab holds only the bill check');
  const totals = await text(page, '[data-testid="bill-totals"]');
  check(/^Claimed \$[\d,]+ · Certified \$[\d,]+ · Withheld \$[\d,]+/.test(totals) && (await text(page, '[data-testid="rates-note"]')) === 'Fictional demo rates', `bill check totals line first, demo rates labelled (${totals})`);
  const billLine = await text(page, '[data-testid="bill-WO-113"]');
  check(/AquaSeal Contractors · WO-113/.test(billLine) && /1 claim over allowance waiting · 0 sent back/.test(billLine), `bill check lists AquaSeal WO-113 with the waiting claim (${billLine.replace(/\n/g, ' ')})`);
  // Work orders with nothing withheld or waiting fold into one line.
  const woFold = await text(page, '[data-testid="bill-wos-folded"]');
  check(/^\d+ work orders? certified in full · Show$/.test(woFold) && (await page.locator('[data-testid^="bill-WO-"]').count()) === 1, `work orders certified in full fold into one line (${woFold})`);
  await page.getByTestId('bill-wos-folded').getByRole('button', { name: 'Show' }).click();
  check((await page.locator('[data-testid^="bill-WO-"]').count()) > 1, 'Show lists the folded work orders');
  await page.getByTestId('bill-WO-113').click();
  // Labour by day: the HL-10 step 6 day tells the story, claimed 5, seen on site 3, the procedure allows 2.
  const dayRow = page.getByTestId('bill-days-WO-113').locator('[data-testid^="bill-day-"]', { hasText: 'HL-10 step 6' });
  const dayText = (await dayRow.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(/claimed 5 · seen on site 3 · procedure allows 2 · certified 2/.test(dayText) && /2 not seen on site/.test(dayText) && /1 over allowance not accepted/.test(dayText) && /Withheld \$960/.test(dayText) && (await dayRow.locator('.hl-hb').count()) === 3 && (await dayRow.locator('.hl-hb .track i.held').count()) === 1, `labour by day: three bars (claimed, seen, allowed), claimed 5, seen on site 3, allows 2, certified 2 ($960 held hatched) (${dayText})`);
  const billRow = page.getByTestId('bill-table-WO-113').getByTestId('bill-step-HL-10-6');
  check((await billRow.count()) === 1 && /5 \/ 2 \/ 2/.test(await billRow.innerText()) && /waiting on an engineer/.test(await billRow.innerText()), 'step table shows HL-10 step 6: 5 crew claimed, 2 allowed, 2 accepted, waiting');
  check(/Withheld \$960/.test(await text(page, '[data-testid="bill-wo-totals"]')), 'work order totals hold $960 (3 person-days at $320)');
  check(/1 closed|3 closed/.test(await text(page, '[data-testid="bill-record"]')), 'the work order header carries the contractor record');
  // Exceptions first: rows certified in full fold into one line per table.
  const rowsIn = async () => (await page.getByTestId('bill-table-WO-113').locator('[data-testid^="bill-step-"]').count()) + (await page.getByTestId('bill-days-WO-113').locator('[data-testid^="bill-day-"]').count());
  const exceptions = await rowsIn();
  const stepFold = await text(page, '[data-testid="bill-rows-folded-WO-113"]');
  const dayFold = await text(page, '[data-testid="bill-days-folded-WO-113"]');
  check(exceptions === 2 && /^\d+ rows? certified in full · Show$/.test(stepFold) && /^\d+ days? certified in full · Show$/.test(dayFold) && !/no rate for thinset/.test(await text(page, '[data-testid="bill-table-WO-113"]')), `exceptions only (${exceptions}); certified rows fold: "${stepFold}", "${dayFold}"`);
  const folded = Number(stepFold.split(' ')[0]) + Number(dayFold.split(' ')[0]);
  await page.getByTestId('bill-rows-folded-WO-113').getByRole('button', { name: 'Show' }).click();
  await page.getByTestId('bill-days-folded-WO-113').getByRole('button', { name: 'Show' }).click();
  const allRows = await rowsIn();
  check(allRows === exceptions + folded && /no rate for thinset \(bag\)/.test(await text(page, '[data-testid="bill-table-WO-113"]')), `Show opens the ${folded} folded rows (${allRows} in all), with the full "no rate for thinset (bag)"`);
  // BOQ + labour: the costing engineer's view of the membrane item (fictional demo bill RA-2).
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
  check(dl.suggestedFilename() === 'bill-check-WO-113.csv' && /^Work order,Contractor,Punch item/.test(csv) && /Currency,Claimed amount,Certified amount,Withheld amount,Rate note/.test(csv) && /Labour day,.*HL-10 step 6.*,USD,1600,640,960,/.test(csv) && !/saving/i.test(csv), 'bill check CSV carries labour by day, currency and amount columns');
  const lead = await page.getByTestId('bill-held-WO-113').innerText().catch(() => '');
  // The seed's dates follow today, so the day itself is not fixed.
  check(/^\$960 withheld on [A-Z][a-z]{2} \d{1,2}: 2 not seen on site and 1 over allowance not accepted\.$/.test(lead), `the bill leads with what is held, in one sentence (${lead})`);
  await page.getByTestId('bill-open').scrollIntoViewIfNeeded();
  await shot(page, '35-bill-check');
  await tab(page, 'site');

  // Tenant raises a snag
  await persona(page, 'tenant');
  check(await page.getByTestId('tenant-home').isVisible(), 'tenant persona shows the flat owner view');
  const tenantText0 = await page.innerText('body');
  check(!/AquaSeal|WO-1\d\d|Ravi|Priya|Meera|Arun|payer|back charge/i.test(tenantText0), 'tenant view hides contractor names, work orders, people and who-pays');
  const before = await page.locator('[data-testid^="tsnag-"]').count();
  await page.getByTestId('tenant-report-open').click();
  await page.locator('.hl-chips button', { hasText: 'Kitchen' }).click();
  await page.fill('#t-desc', 'Water drips under the kitchen sink when the tap runs');
  await page.locator('#t-photo').setInputFiles(await photo(page));
  await page.waitForTimeout(600);
  await shot(page, '21-tenant-report-form');
  await page.getByTestId('tenant-report-submit').click();
  await page.waitForTimeout(900);
  const okMsg = await text(page, '.hl-msg.success');
  const ref = (okMsg.match(/HL-\d+/) || [])[0];
  check(!!ref, `tenant report logged with a reference (${ref})`);
  check((await page.locator('[data-testid^="tsnag-"]').count()) === before + 1, 'new report appears in the tenant list');
  check((await text(page, `[data-testid="tsnag-${ref}"]`)).includes('Reported'), 'tenant sees plain status "Reported"');

  // Contractor can't see it before triage
  await persona(page, 'contractor');
  check(await page.getByTestId('contractor-queue').isVisible(), 'contractor persona shows my queue');
  check((await page.getByTestId(`qcard-${ref}`).count()) === 0, 'contractor does not see an untriaged owner report');

  // Developer / QA triage from the approvals list
  await persona(page, 'developer');
  await tab(page, 'overview');
  check((await num(page, 'kpi-tenant')) === t0 + 1, 'dashboard counts the owner report waiting for triage');
  await tab(page, 'site');
  await page.getByTestId(`approval-${ref}`).first().click();
  check(await waitFor(page, '[data-testid="triage"]'), 'approval opens the chain with the triage box (role switched to QA)');
  await shot(page, '22-qa-triage');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await page.waitForTimeout(700);
  check((await page.getByTestId('triage').count()) === 0, 'QA accepted the report');
  // Rovo-style proposal (mock agent runs the same actions)
  await page.getByRole('button', { name: 'Ask SmartSnagFix' }).first().click();
  check(await waitFor(page, '[data-testid="agent-reply"]'), 'agent reply shown');
  check(/Saved as a proposal|MS-WP-03/.test(await text(page, '[data-testid="agent-reply"]')), 'the plan was built from the cited procedure as soon as QA accepted it');
  check(/MS-WP-03|waterproofing/i.test(await text(page, '[data-testid="agent-reply"]')), 'proposal cites the method statement');
  await shot(page, '23-agent-proposal');
  await closeDrawer(page);

  // Contractor of another company can't see it; AquaSeal can
  await persona(page, 'contractor');
  await company(page, 'VoltLine Electricals');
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
  await page.fill('#n', 'Waste coupling under the sink is loose; water tracks along the cabinet base.');
  await page.locator('#ph').setInputFiles(await photo(page));
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Record cause' }).click();
  await page.waitForTimeout(700);
  check(/someone else has to confirm/.test(await page.locator('.hl-drawer').innerText()), 'separation of duties: the contractor cannot confirm their own cause');
  await closeDrawer(page);

  // QA confirms, approver approves (both from the dashboard approvals)
  await persona(page, 'developer');
  await page.locator(`[data-testid="approval-${ref}"]`, { hasText: 'Confirm the root cause' }).click();
  await page.waitForTimeout(800);
  await more(page);
  await page.getByRole('button', { name: 'Confirm cause' }).click();
  await page.waitForTimeout(700);
  await override(page);
  check(/Cause confirmed/.test(await page.locator('.hl-drawer').innerText()), 'QA confirmed the cause');
  await closeDrawer(page);
  await page.waitForTimeout(500);
  await page.locator(`[data-testid="approval-${ref}"]`, { hasText: 'Approve the fix plan' }).click();
  await page.waitForTimeout(800);
  await more(page);
  await page.getByRole('button', { name: 'Approve plan' }).click();
  await page.waitForTimeout(700);
  await override(page);
  check(/Plan approved/.test(await page.locator('.hl-drawer').innerText()), 'approver approved the plan');
  await closeDrawer(page);

  // Contractor records every stage: a failed reading, a redo, a reused photo
  await persona(page, 'contractor');
  await page.getByTestId(`qcard-${ref}`).click();
  await page.waitForTimeout(800);
  let usedPhoto = null;
  let rejectedSeen = false;
  let reuseRefused = false;
  for (let i = 0; i < 14; i++) {
    const form = page.getByTestId('record-form');
    if (!(await form.count())) break;
    const head = await form.locator('.hl-step-count').first().innerText();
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
    const pic = await photo(page);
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
      const again = await photo(page);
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
  check((await page.getByTestId('close-snag').count()) === 0, 'contractor gets no Close button (only the witness can sign)');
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
  check(await waitFor(page, `[data-testid="queue-waiting"] [data-testid="qcard-${ref}"]`), 'after recording, the snag waits on the site team');

  // Witness: gate refuses first, then witness the hold points and sign
  await persona(page, 'developer');
  await page.locator(`[data-testid="approval-${ref}"]`).first().click();
  await page.waitForTimeout(900);
  check((await page.getByTestId('close-snag').isDisabled()) && /witness|left/i.test(await page.getByTestId('gate').innerText()), 'close is disabled while hold points wait for the witness; the gate says why');
  await shot(page, '27-gate-refusal-witness');
  const proof1 = await text(page, '[data-testid="proof-1"]');
  check(/photo in app · time from the phone · \d/.test(proof1) && /door ✓/.test(proof1), `each step shows its proof marks: photo in app, the time and where it came from, door checked (${proof1})`);
  for (let i = 0; i < 4; i++) {
    const w = page.locator('[data-testid^="witness-"] button', { hasText: /^Witness$/ }).first();
    if (!(await w.count())) break;
    await w.click();
    await page.waitForTimeout(700);
    await override(page);
  }
  // Before signing: one green strip of facts from the chain. In the demo one person recorded and signs, so it must
  // not claim "you recorded none of them".
  const strip = await page.getByTestId('proof-strip').innerText().catch(() => '');
  check(/8 of 8 step photos/.test(strip) && /Procedure MS-WP-03/.test(strip) && !/recorded none/.test(strip), `the signer sees the proof strip, true to the chain (${strip.replace(/\s+/g, ' ')})`);
  await page.getByTestId('proof-strip').scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, '27b-proof-strip');
  await page.getByTestId('close-snag').click();
  await page.waitForTimeout(1200);
  await override(page);
  check(demoOverrides >= 1, `demo mode shows the real duty refusal first, then a logged override (${demoOverrides} used)`);
  const signed = await page.locator('.hl-drawer').innerText();
  check(/Signed and closed/.test(signed), 'witness signs and the gate allows the close');
  check(/Jira moved to Done/.test(signed), 'Jira issue moved to Done through the validator');
  const sealed = await page.getByTestId('closed-sentence').innerText().catch(() => '');
  check(/^8 of 8 steps proven\. Signed by .+\.$/.test(sealed) && !/recorded none/.test(sealed) && (await page.getByTestId('proof-bar').getAttribute('aria-label')) === '8 of 8 steps proven', `the closed card says what was proven and who signed, in one true sentence (${sealed})`);
  const closedOrder = await page.evaluate(() => ['before-after', 'steps'].map((t) => document.querySelector(`.hl-drawer [data-testid="${t}"]`)?.getBoundingClientRect().top ?? -1));
  check(closedOrder[0] >= 0 && closedOrder[0] < closedOrder[1], 'a closed item leads with its before and after photos');
  await shot(page, '28-signed-closed');
  await closeDrawer(page);

  // Tenant sees it fixed, signs handover
  await persona(page, 'tenant');
  const card = await text(page, `[data-testid="tsnag-${ref}"]`);
  check(card.includes('Fixed and checked'), 'tenant sees the snag as fixed and checked');
  await page.locator(`[data-testid="tsnag-${ref}"] button`, { hasText: 'What happened' }).click();
  const hist = await text(page, `[data-testid="tsnag-${ref}"]`);
  check(hist.includes('You reported this problem.') && hist.includes('signed it off'), 'tenant history is in plain words');
  check(!/Waste coupling|AquaSeal|Priya|Arun|payer/i.test(await page.innerText('body')), 'tenant never sees internal notes, names or who-pays');
  await page.fill('[aria-label="Your full name"]', 'Asha Rao');
  await page.locator('[data-testid="tenant-signoff"] input[type="checkbox"]').check();
  await page.getByTestId('signoff-submit').click();
  check(await waitFor(page, '[data-testid="signoff-done"]'), 'tenant signs the handover');
  await page.getByTestId(`tsnag-${ref}`).scrollIntoViewIfNeeded();
  await page.evaluate((r) => document.querySelector(`[data-testid="tsnag-${r}"]`)?.scrollIntoView({ block: 'start' }), ref);
  await shot(page, '29-tenant-fixed-signed');

  // Developer: counts updated, flat handover record
  await persona(page, 'developer');
  await tab(page, 'overview');
  check((await num(page, 'kpi-verified')) === v0 + 1, `dashboard verified count went up by one (${v0} → ${await num(page, 'kpi-verified')})`);
  check((await num(page, 'kpi-tenant')) === t0, 'owner-report triage count back to where it started');
  check((await text(page, '[data-testid="flat-row-A-12-1204"]')).includes('Signed'), 'flat row shows the owner sign-off');
  await page.getByTestId('make-report-A-12-1204').click();
  check(await waitFor(page, '[data-testid="report-link-A-12-1204"]'), 'flat handover record created in Confluence (fake in mock mode)');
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
  check(await page.getByTestId('report-link-A-12-1204').isVisible(), 'reload keeps the flat report link');
  await persona(page, 'tenant');
  check((await text(page, '[data-testid="signoff-done"]')).includes('Asha Rao'), 'reload keeps the tenant sign-off');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 2. Views and screenshots (fresh profile each)
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'views' || ONLY === 'bill') {
  // The contractor's running bill: the billing engineer (approver) reads the demo RA-1 sheet, imports RA-3 from a CSV
  // with a column mapping, then certifies RA-1 with one override that needs a reason. The sheet is then read only.
  let page = await open('?mock&reset&role=approver', { wait: 3000 });
  check((await page.getByTestId('dash-tab-bills').getAttribute('aria-selected')) === 'true' && (await page.getByTestId('bill-check').isVisible()), 'the approver (billing engineer) opens on the Bills tab');
  await demoRole(page, 'qa');
  check((await page.getByTestId('dash-tab-site').getAttribute('aria-selected')) === 'true' && (await page.getByTestId('crew-today').isVisible()), 'switching the demo pill to QA opens the Site tab');
  await demoRole(page, 'approver');
  check((await page.getByTestId('dash-tab-bills').getAttribute('aria-selected')) === 'true', 'switching back to Approver opens the Bills tab');
  await page.goto(BASE + '?mock&tab=overview');
  await page.getByTestId('kpis').waitFor();
  check((await page.getByTestId('dash-tab-overview').getAttribute('aria-selected')) === 'true', 'a deep link (?tab=overview) opens that tab');
  await page.goto(BASE + '?mock');
  await page.getByTestId('kpis').waitFor();
  check((await page.getByTestId('dash-tab-overview').getAttribute('aria-selected')) === 'true', 'the picked tab is kept on reload');
  await tab(page, 'bills');
  await page.getByTestId('bill-WO-113').click();
  await page.getByTestId('ra-sheet').waitFor();
  // The demo also has RA-2 (its two-part BOQ and labour bill), which opens first: pick RA-1.
  await page.getByTestId('ra-RA-1').click();
  await page.waitForFunction(() => /2,754/.test(document.querySelector('[data-testid="ra-totals"]')?.textContent ?? ''));
  check(/Billed \$2,754 · Certifiable \$1,144 · Hold \$1,610/.test(await text(page, '[data-testid="ra-totals"]')) && (await page.getByTestId('ra-sample').isVisible()), `the demo RA-1 (fictional sample) reads Billed, Certifiable, Hold (${await text(page, '[data-testid="ra-totals"]')})`);
  const l1 = (await text(page, '[data-testid="ra-line-1"]')).replace(/\s+/g, ' ');
  check(/2 not seen on site/.test(l1) && /1 over allowance not accepted/.test(l1) && /\$960/.test(l1), `RA-1 line 1 (5 person-days billed) holds $960: 2 not seen on site, 1 over allowance (${l1})`);
  check(/step not verified/.test(await text(page, '[data-testid="ra-line-4"]')), 'RA-1 line 4 (a punch item still open) is held: step not verified');
  const firstRows = await page.getByTestId('ra-lines').locator('[data-testid^="ra-line-"]').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-testid')));
  check(firstRows[0] === 'ra-line-1' && firstRows[1] === 'ra-line-4', `lines with a difference come first (${firstRows.join(',')})`);
  const bigs = await page.getByTestId('ra-totals').locator('.hl-bignum').allInnerTexts();
  const segs = await page.getByTestId('ra-stack').locator('i').evaluateAll((is) => is.map((i) => [i.className, Math.round(parseFloat(i.style.width))]));
  check(bigs.length === 3 && /\$2,754\s*Billed/.test(bigs[0]) && /\$1,144\s*Certifiable/.test(bigs[1]) && /\$1,610\s*Hold/.test(bigs[2]) && segs.length >= 2 && segs[0][0] === 'ok' && segs[1][0] === 'hold' && segs[0][1] > 0 && segs[1][1] > 0 && /hold/.test(await page.getByTestId('ra-stack').getAttribute('aria-label')), `the sheet opens on three big numbers (Billed, Certifiable, Hold) and one stacked bar of the bill (${JSON.stringify(segs)})`);
  const chip = page.getByTestId('ra-line-1').locator('.hl-rchip button').first();
  const chipShort = (await chip.locator('span[aria-hidden="true"]').innerText()).trim();
  check(chipShort.split(/\s+/).length <= 3 && /not seen on site/.test(await chip.getAttribute('title')), `a hold reason is a short chip ("${chipShort}") with the full reason on hover`);
  await page.getByTestId('ra-sheet').scrollIntoViewIfNeeded();
  await shot(page, '45-running-bill-sheet');
  // Import RA-3 from a CSV with its own column names.
  const csv = 'Item,Description,Quantity,UOM,Unit price,Total\r\n1,"Labour, tiling crew",2,person-day,$320.00,$640.00\r\n\r\n2,"Thinset, 50 lb",1,bags,$30.00,$30.00\r\n';
  await page.getByTestId('ra-file').setInputFiles({ name: 'aquaseal-ra2.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByTestId('ra-mapping').waitFor();
  check((await page.getByTestId('ra-map-unit').inputValue()) === '3' && (await page.getByTestId('ra-map-rate').inputValue()) === '4' && /^2 lines read\.$/.test(await text(page, '[data-testid="ra-preview"]')) && (await page.getByTestId('ra-billno').inputValue()) === 'RA-3', 'the CSV columns are guessed for a person to check; 2 lines read; the next number is RA-3');
  await shot(page, '46-running-bill-import');
  await page.getByTestId('ra-import-go').click();
  await page.getByTestId('ra-RA-3').waitFor();
  // Priced at your rates only: the thinset line has no rate on this work order, so it is named but kept out of the totals.
  check(/Billed \$640/.test(await text(page, '[data-testid="ra-totals"]')) && /1 line with no rate, not in the totals/.test(await text(page, '[data-testid="ra-totals"]')), `RA-3 imported and reconciled at your rates (${await text(page, '[data-testid="ra-totals"]')})`);
  // Certify RA-1: line 1 certified at 3 (above the 2 recommended) needs a reason.
  await page.getByTestId('ra-RA-1').click();
  await page.waitForTimeout(500);
  await page.getByTestId('ra-ov-1').fill('3');
  await page.getByTestId('ra-certify').click();
  await page.waitForTimeout(500);
  check(/say why you certify 3/.test(await text(page, '[data-testid="ra-msg"]')), 'certifying a line above the recommendation without a reason is refused');
  await page.getByTestId('ra-ov-why-1').fill('Third man signed in late at the gate');
  await page.getByTestId('ra-certify').click();
  await page.getByTestId('ra-page').waitFor();
  const status = await text(page, '[data-testid="ra-status"]');
  check(/Certified by You \(approver\) on .*Read only\./.test(status) && (await page.getByTestId('ra-certify').count()) === 0 && (await page.getByTestId('ra-ov-1').count()) === 0, `certified: who and when, read only, a Confluence page link (${status})`);
  check(/Certified \$1,464 · Hold \$1,290/.test(await text(page, '[data-testid="ra-totals"]')) && /override: Third man signed in late/.test(await text(page, '[data-testid="ra-line-1"]')), 'the override and its reason show on the certified sheet');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('ra-csv').click()]);
  check(dl.suggestedFilename() === 'RA-1-certification-WO-113.csv', 'the certification sheet downloads as CSV');
  const fit = await page.getByTestId('ra-lines').evaluate((t) => ({ table: t.getBoundingClientRect().right, card: t.closest('[data-testid="bill-check"]').getBoundingClientRect().right }));
  check(fit.table <= fit.card + 1, `the certification sheet fits its card (${JSON.stringify(fit)})`);
  await page.getByTestId('ra-sheet').scrollIntoViewIfNeeded();
  await shot(page, '47-running-bill-certified');
  // The running account: RA-2 carries RA-1's certified amount as previous, its own as this bill, and the BOQ balance.
  await page.getByTestId('ra-RA-2').click();
  await page.waitForFunction(() => /Previous certified \$1,464/.test(document.querySelector('[data-testid="ra-cumulative-line"]')?.textContent ?? ''));
  const cum = await text(page, '[data-testid="ra-cumulative-line"]');
  const wp = (await text(page, '[data-testid="ra-cum-WP-02"]')).replace(/\s+/g, ' ');
  // RA-1 certified 3 person-days on the membrane day, so RA-2's labour for it is held as already certified on RA-1.
  check(/^Previous certified \$1,464 · This bill \$260 · To date \$1,724$/.test(cum) && /120 sq ft/.test(wp) && /Previous 0 sq ft \$0 · This bill 40 sq ft \$260 · To date 40 sq ft \$260 · Balance 80 sq ft/.test(wp) && (await page.getByTestId('ra-cum-WP-02').locator('.hl-seg i').count()) === 2, `RA-2 chains on RA-1: previous, this bill, to date, and WP-02 balance 80 of 120 sq ft (${cum}; ${wp})`);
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
  const dup = (await text(page, '[data-testid="ra-line-1"]')).replace(/\s+/g, ' ');
  check(/40 sq ft already counted on RA-2/.test(dup) && /\$260/.test(dup), `the same membrane billed again is held: already counted on RA-2 (${dup})`);
  check(/Previous certified \$1,724 · This bill \$0/.test(await text(page, '[data-testid="ra-cumulative-line"]')), 'RA-4 starts from RA-1 and RA-2 certified to date');
  await page.context().close();
  // The same sheet on a phone: the account table scrolls inside its card, nothing spills.
  page = await open('?mock&reset&role=approver', { w: 390, h: 844, wait: 3000 });
  await page.getByTestId('bill-WO-113').click();
  await page.getByTestId('ra-RA-2').click();
  await page.getByTestId('ra-cumulative').waitFor();
  const phoneOver = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(phoneOver <= 1 && /Previous certified \$0 · This bill \$420 · To date \$420/.test(await text(page, '[data-testid="ra-cumulative-line"]')), `phone: RA-2's running account fits (${phoneOver}px over)`);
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
  page = await open('?mock&reset&floor=12&flat=A-12-1204', { wait: 6000 });
  check(await page.locator('[data-flat="A-12-1204"]').isVisible(), 'floor slice shows per-flat card for 1204');
  await shot(page, '03-floor-slice');
  await page.locator('[data-flat="A-12-1204"]').click();
  await page.waitForTimeout(800);
  check(await page.getByTestId('flat-plan').isVisible(), 'tapping a flat card opens the plan');
  await shot(page, '04-flat-plan');
  await page.getByTestId('pin-HL-3').click();
  await page.waitForTimeout(1200);
  check(await page.getByTestId('gate').isVisible(), 'pin opens fix chain with gate box');
  // Proof first: the gate's bar agrees with the tiles, and the steps come before the description and the 3D room.
  const barText = await page.getByTestId('proof-bar').getAttribute('aria-label').catch(() => '');
  const tilesDone = await page.locator('[data-testid="steps"] .hl-tile.done').count();
  const tilesAll = await page.locator('[data-testid="steps"] .hl-tile').count();
  check(barText === `${tilesDone} of ${tilesAll} steps proven` && (await page.locator('[data-testid="proof-bar"] i').count()) === tilesAll, `the gate's bar matches the step tiles (${barText})`);
  check((await page.getByTestId('proof-bar-text').count()) === 0 && /held/.test(await page.getByTestId('gate').getAttribute('class')), 'while held: amber gate, and one count on screen (the title), not a second one on the bar');
  await page.locator('.hl-drawer [data-testid="room3d"]').waitFor({ timeout: 8000 }).catch(() => {});
  const order = await page.evaluate(() => ['gate', 'steps', 'room3d'].map((t) => document.querySelector(`.hl-drawer [data-testid="${t}"]`)?.getBoundingClientRect().top ?? -1));
  check(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], `proof first: gate, then the steps, then the room in 3D (${order.map(Math.round).join(', ')})`);
  const tileTop = await page.locator('[data-testid="steps"] .hl-tile').first().boundingBox();
  check(!!tileTop && tileTop.y + tileTop.height <= 900, 'the first row of step tiles is on screen without scrolling (1440 x 900)');
  await shot(page, '05-fix-chain');
  // The person who signs (the witness) tries to close: the button is there but refused, with the cited reason.
  check((await page.locator('.hl-side').innerText()).match(/acting as/i) === null && /Demo: acting as QA/.test(await page.getByTestId('demo-pill').innerText()), 'the demo role switcher is a small "Demo: acting as QA" pill, not in the sidebar');
  await demoRole(page, 'witness');
  const gateText = await page.getByTestId('gate').innerText();
  check(/Can't close HL-3/.test(gateText) && /MS-WP-03/.test(gateText) && (await page.getByTestId('close-snag').isDisabled()), 'close is disabled; the gate gives the reason, cited, under "Why"');
  await page.getByTestId('close-snag').hover({ force: true });
  await shot(page, '06-gate-refusal');
  await page.context().close();

  // Walk on a drawing: the demo's Type A units have a drawn plan, labelled Illustration. Tap, pick the room, raise.
  page = await open('?mock&reset&floor=12&flat=A-12-1202', { wait: 6000 });
  await page.locator('[data-flat="A-12-1202"]').click();
  const planImg = page.getByTestId('plan-image');
  await planImg.waitFor();
  check(/ILLUSTRATION/.test(decodeURIComponent((await planImg.getAttribute('src')) ?? '')) && (await page.getByTestId('pin-HL-5').isVisible()), 'a Type A unit walks on the drawn plan (labelled Illustration), with its punch item pinned on it');
  const pbox = await planImg.boundingBox();
  await page.mouse.click(pbox.x + pbox.width * 0.25, pbox.y + pbox.height * 0.75);
  await page.getByTestId('plan-rooms').waitFor();
  check((await page.getByTestId('plan-rooms').locator('[aria-pressed="true"]').count()) === 0 && (await page.getByTestId('plan-draft-pin').isVisible()), 'a tap on the drawing drops a pin and asks for the room, none picked');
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

  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors&snag=HL-3', { wait: 3000 });
  check(await page.getByTestId('record-form').isVisible(), 'contractor opens HL-3 straight on the record form');
  // The step card starts at the current step's row (its name), with the steps already done folded into one line above.
  const formTop = (await page.locator('.hl-step-row.current').boundingBox())?.y ?? 9999;
  check((await page.getByTestId('gate').count()) === 0 && formTop < 260, `contractor's step card comes first: no gate box repeated above the form (form at ${Math.round(formTop)} px)`);
  await shot(page, '07-record-step');
  await page.context().close();

  // Claimed vs proven: the seeded variance (HL-10, 5 crew against an allowance of 2) waits on QA
  page = await open('?mock&reset&view=panel&issue=HL-10&role=qa', { w: 760, h: 900, wait: 2500 });
  const card = page.getByTestId('claim-6');
  const cardText = await card.innerText();
  check((await card.isVisible()) && /Step 6/.test(cardText) && /Claimed\s*5 crew/.test(cardText) && /Procedure allows\s*2/.test(cardText) && /\+3 over/.test(cardText) && /MS-WP-03 · step 6/.test(cardText), 'QA sees the claim card on the seeded variance: claimed 5 against 2 allowed, cited');
  check(/Check the claim on step 6/.test(await page.getByTestId('gate').innerText()), 'the gate says the next thing is the claim check, for QA');
  const crew6 = await text(page, '[data-testid="crew-line-6"]');
  check(crew6 === 'claimed 5 · muster 3 · confirmed by QA 3' && !/crew seen|seen 5/.test(await text(page, '[data-testid="proof-6"]')) && /Muster that day: 3 crew/.test(cardText), `HL-10 step 6 keeps the crew numbers apart, by source (${crew6})`);
  await shot(page, '11-claim-check');
  const accept = card.getByRole('button', { name: 'Accept with reason' });
  const wasDisabled = (await accept.isDisabled()) && /Add a reason/.test(cardText);
  await card.getByRole('button', { name: 'Extra area opened' }).click();
  check(wasDisabled && (await card.getByPlaceholder('Reason').inputValue()) === 'Extra area opened' && !(await accept.isDisabled()), 'accept needs a reason; one tap on a reason chip fills it');
  await card.getByPlaceholder('Reason').fill('Extra hand needed to carry tiles');
  await card.getByRole('button', { name: 'Accept' }).click();
  await page.waitForTimeout(700);
  await override(page);
  check((await page.getByTestId('claim-6').count()) === 0 && /can close/.test(await page.getByTestId('gate').innerText()), 'accepting with a reason clears the claim and the gate opens');
  await page.context().close();

  // Proof that's hard to fake: no capture time is refused; an over-allowance crew claim waits for a headcount on site.
  page = await open('?mock&reset&view=panel&issue=HL-3&role=contractor', { w: 760, h: 1000, wait: 2500 });
  const noTime = await page.evaluate(async () => {
    const { call } = await import('/src/api.ts');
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
    if (await page.getByTestId('door-code').count()) await page.getByTestId('door-demo-use').click();
    await page.locator('#sp').setInputFiles(await photo(page));
    await page.waitForTimeout(500);
    for (const [sel, v] of Object.entries(fill)) await page.fill(sel, v);
    await page.getByTestId('record-form').getByRole('button', { name: 'Record step' }).click();
    await page.waitForTimeout(700);
    if (seq === 6) check(/Someone on site confirms the crew next/.test(await text(page, '.hl-msg')), 'an over-allowance crew claim waits for someone on site to confirm the crew');
  }
  await demoRole(page, 'qa');
  check(/Confirm the crew on step 6/.test(await page.getByTestId('gate').innerText()) && (await page.getByTestId('crew-6').isVisible()), 'QA: the gate says "Confirm the crew on step 6" and the step opens the count inline');
  await page.getByTestId('crew-6').scrollIntoViewIfNeeded();
  await shot(page, '43-crew-confirm');
  await page.fill('#crew-seen-6', '5');
  await page.getByTestId('crew-6').getByRole('button', { name: 'Confirm crew' }).click();
  await page.waitForTimeout(700);
  await override(page);
  const crewHl3 = await text(page, '[data-testid="crew-line-6"]');
  check((await page.getByTestId('claim-6').isVisible()) && /^claimed 5 · (no muster|muster \d+) · confirmed by QA 5$/.test(crewHl3), `after the headcount the claim goes to the engineer; the step reads claimed and confirmed apart (${crewHl3})`);
  await page.context().close();

  page = await open('?mock&reset&grid', { wait: 2500 });
  check(await page.getByTestId('flat-grid').isVisible(), 'flat grid fallback renders');
  await shot(page, '08-grid-fallback');
  await page.context().close();
  page = await open('?mock&reset&view=panel&issue=HL-3', { w: 760, h: 900, wait: 2500 });
  check(await page.getByTestId('gate').isVisible(), 'issue panel shows the chain');
  await shot(page, '09-issue-panel');
  check(/photo in app · [\s\S]*door ✓/.test(await text(page, '[data-testid="proof-1"]')), 'a recorded step shows when its photo was taken in the app, and the door check');
  check((await page.locator('[role="tab"]').count()) === 0 && (await page.getByTestId('steps').isVisible()) && (await page.getByTestId('more').getAttribute('open')) === null, 'one view: gate box, the steps list, cause, plan and history under More (no tabs)');
  const strip = page.getByTestId('steps');
  const tiles = await strip.locator('.hl-tile').evaluateAll((ts) => ts.map((t) => [t.className.split(' ').find((c) => ['done', 'wait', 'rejected', 'next', 'locked'].includes(c)), !!t.querySelector('.hl-tile-pic img')]));
  check(tiles.length === 8 && tiles.filter(([k, img]) => k === 'done' && img).length >= 2 && tiles.filter(([k]) => k === 'next').length === 1 && tiles.filter(([k, img]) => k === 'locked' && !img).length >= 1, `the steps are a strip of photo tiles: recorded steps show their picture, the next a camera, later ones a lock (${tiles.map(([k, i]) => `${k}${i ? '+photo' : ''}`).join(',')})`);
  await strip.locator('.hl-tile').first().locator('button').click();
  const det = await text(page, '[data-testid="step-detail"]');
  check(/^Step 1 · Photograph stain/.test(det) && (await page.getByTestId('step-detail').locator('[data-testid="illustration"]').count()) === 1 && /photo in app/.test(det), 'tapping a tile opens its detail: the step, its picture (labelled illustration) and the proof line');
  await more(page);
  check((await page.getByTestId('more-cause').isVisible()) && (await page.getByTestId('more-plan').isVisible()) && (await page.getByTestId('more-history').isVisible()), 'More holds the cause, the plan and the history');
  await page.context().close();
  // An issue made straight in Jira (no chain): the panel offers to bring it in, and the close gate refuses it meanwhile.
  page = await open('?mock&reset&view=panel&issue=HL-999', { w: 760, h: 900, wait: 2500 });
  check(/not in SmartSnagFix yet/.test(await text(page, '[data-testid="bring-in"]')) && (await page.getByTestId('bring-in-go').isVisible()), 'issue panel offers Bring into SmartSnagFix for an issue with no chain');
  await page.context().close();
  page = await open('?mock&reset&view=admin', { wait: 2500 });
  check(await page.getByTestId('admin').isVisible(), 'admin page renders');
  await shot(page, '10-admin');
  // Video story (demo mode): 1. Just raised, then 2. Plan approved, 2 steps in; HL-10's Done is then refused 6 of 8.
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

  // The muster on a phone: Site opens on Crew on site today; big minus and plus, one Save per card, a crew photo.
  page = await open('?mock&reset', { w: 390, h: 844, wait: 2500 });
  const firstCard = await page.locator('#dash-panel > *').first().getAttribute('data-testid');
  const crewTop = await page.getByTestId('crew-today').boundingBox();
  check(firstCard === 'crew-today' && crewTop && crewTop.y < 260, `phone: the Site tab opens on Crew on site today (first: ${firstCard}, top ${crewTop?.y?.toFixed(0)} px)`);
  const mcard = page.getByTestId('muster-WO-113');
  const sizes = await mcard.locator('.hl-stepper .hl-btn, [data-testid="muster-WO-113-save"]').evaluateAll((bs) => bs.map((b) => [Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]));
  check(sizes.length === 3 && sizes.every(([w, h]) => w >= 56 && h >= 56), `phone: minus, plus and Save are at least 56 px (${JSON.stringify(sizes)})`);
  const prefill = await page.getByTestId('muster-WO-113-count').inputValue();
  check(/^\d+$/.test(prefill), `phone: the count is pre-filled (${prefill})`);
  await mcard.getByRole('button', { name: /^More: crew/ }).click();
  await page.getByTestId('muster-WO-113-file').setInputFiles(await photo(page));
  await page.getByTestId('muster-WO-113-shot').waitFor();
  await shot(page, '48-mobile-muster');
  await page.getByTestId('muster-WO-113-save').click();
  check(await waitFor(page, '[data-testid="muster-WO-113-saved"]') && /^Saved \d{1,2}:\d{2} [AP]M by You · photo$/.test(await text(page, '[data-testid="muster-WO-113-saved"]')) && (await page.getByTestId('muster-WO-113-count').inputValue()) === String(Number(prefill) + 1), `phone: one tap and Save; "${await text(page, '[data-testid="muster-WO-113-saved"]')}"`);
  check((await page.locator('#dash-panel').innerText()).split(/\s+/).filter(Boolean).length < 400 && !/[\u2013\u2014]/.test(await page.locator('#dash-panel').innerText()), 'phone: the Site tab stays short, with no long dashes');
  await shot(page, '49-mobile-muster-saved');
  // Named roster: names typed once become the roster; the next save is one tap per name and the count follows.
  await page.getByTestId('muster-WO-113-more').locator('summary').click();
  for (const name of ['Sam', 'Lee', 'Ana']) {
    await page.getByTestId('muster-WO-113-new-name').fill(name);
    if (name === 'Sam') await page.getByTestId('muster-WO-113-new-phone').fill('+1 555 0100');
    await page.getByTestId('muster-WO-113-add-name').click();
  }
  await page.getByTestId('muster-WO-113-save').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="muster-WO-113-name-Sam"]')?.getAttribute('aria-pressed') === 'true');
  await page.getByTestId('muster-WO-113-name-Ana').click();
  const named = await text(page, '[data-testid="muster-WO-113-roster"]');
  const tap = await page.getByTestId('muster-WO-113-name-Lee').boundingBox();
  check((await page.getByTestId('muster-WO-113-count').inputValue()) === '2' && /2 named/.test(named) && tap && tap.height >= 44 && !/555/.test(await page.locator('#dash-panel').innerText()), `phone: the roster ticks one name per tap, the count follows (2), no phone shown (${named.replace(/\s+/g, ' ')})`);
  await page.getByTestId('muster-WO-113-save').click();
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
  // A witness can't save a muster: the server refuses it (the card is not even listed for them).
  page = await open('?mock&reset&role=witness', { wait: 2500 });
  check((await page.getByTestId('crew-today').count()) === 0, 'a witness sees no muster cards (QA only, checked on the server)');
  await page.context().close();

  // Persona views: desktop and phone
  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors', { wait: 2500 });
  await shot(page, '31-contractor-queue-desktop');
  await page.context().close();
  page = await open('?mock&reset&persona=tenant&unit=A-12-1204', { wait: 2500 });
  await shot(page, '32-tenant-desktop');
  await page.context().close();
  for (const [name, q] of [
    ['11-mobile-developer-tower', '?mock&reset&tower'],
    ['33-mobile-developer-overview', '?mock&reset'],
    ['33b-mobile-developer-bills', '?mock&reset&role=approver'],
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
      check(extra === 0 && (await page.locator('.hl-dash-title').count()) === 1, `${name}: the tab shows only its own content on a phone (no unit list or second header under it)`);
    }
    await shot(page, name);
    await page.context().close();
  }
  page = await open('?mock&reset&persona=contractor&company=AquaSeal%20Contractors&snag=HL-3', { w: 390, h: 844, wait: 2500 });
  check(await page.getByTestId('record-form').isVisible(), 'phone: contractor record form visible');
  await shot(page, '37-mobile-contractor-record');
  await page.context().close();

  // Contractor portal on a phone (mock deep link links request DCP-1 to HL-19, next step 6 with a crew allowance)
  page = await open('?mock&reset&view=portal&request=DCP-1&snag=HL-19', { w: 390, h: 844, wait: 2500 });
  const take = await page.getByTestId('portal-photo').boundingBox();
  check(!!take && take.height >= 56 && take.y + take.height <= 844 && /Step 6 of 8/.test(await page.getByTestId('portal-progress').innerText()), 'portal: "Step 6 of 8" and a big Take photo button on the first screen');
  check((await page.getByTestId('portal-crew').inputValue()) === '2' && (await page.getByTestId('portal-save').isDisabled()) && /Take a photo first/.test(await page.getByTestId('portal-step').innerText()), 'portal: crew starts at the allowance; Save says why it is disabled');
  await page.getByRole('button', { name: 'More: crew' }).click();
  check(await page.getByTestId('portal-over').isVisible(), 'portal: over the allowance warns that the engineer will check the step');
  await page.getByRole('button', { name: 'Fewer: crew' }).click();
  await shot(page, '38-mobile-portal-step');
  await page.context().close();
}

// ---------------------------------------------------------------------------------------------
// 3. Negative paths at the UI boundary
// ---------------------------------------------------------------------------------------------
if (!ONLY || ONLY === 'negative') {
  let page = await open('?mock&reset&persona=tenant&unit=A-12-1204&view=panel&issue=HL-3', { wait: 2500 });
  check(/tenant view/i.test(await page.innerText('body')) && !(await page.getByTestId('gate').count()), 'tenant cannot open an internal fix chain (panel refused)');
  await page.context().close();
  page = await open('?mock&reset&persona=contractor&company=VoltLine%20Electricals&view=panel&issue=HL-3', { wait: 2500 });
  check(/not in your queue/.test(await page.innerText('body')), "contractor can't open another company's snag");
  await page.context().close();
  page = await open('?mock&reset&persona=tenant&unit=A-03-0302', { wait: 2500 });
  const refs = await page.locator('[data-testid^="tsnag-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  check(refs.length === 1 && refs[0] === 'tsnag-HL-1', `tenant of A-03-0302 sees only that flat's snag (${refs.join(',')})`);
  await page.getByTestId('tsnag-HL-1').getByRole('button', { name: 'What happened' }).click();
  await page.getByTestId('tsnag-HL-1').getByTestId('plan-thumb').waitFor();
  check(!/AquaSeal|claim|crew|allowance/i.test(await page.getByTestId('tsnag-HL-1').innerText()), 'the owner sees where the item is on their own unit\'s plan, and no claims');
  await shot(page, '42-owner-plan-pin');
  await page.getByTestId('tenant-report-open').click();
  check(await page.getByTestId('tenant-report-submit').isDisabled(), 'tenant report needs a room and a description');
  await page.context().close();
  page = await open('?mock&reset&floor=12&flat=A-12-1204&snag=HL-3&role=witness', { wait: 3500 });
  await page.getByTestId('gate').waitFor({ timeout: 20000 }).catch(() => {});
  check(/Can't close HL-3/.test(await page.getByTestId('gate').innerText()) && (await page.getByTestId('close-snag').isDisabled()), 'witness cannot close while steps are missing');
  await page.context().close();
}

await browser.close();
check(errors.length === 0, `no page or console errors${errors.length ? ': ' + errors.slice(0, 6).join(' | ') : ''}`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
