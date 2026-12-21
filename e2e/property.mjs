// End-to-end: a builder sets up their own property (no demo data), adds a contractor, walks a unit raising items,
// and a quick fix goes from after photo to verified. Mock mode, real service code in the browser.
// Needs: npm run dev:ui. Run: CHROME_PATH=... node e2e/property.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { testPhoto } from './testPhoto.mjs';

const BASE = process.env.HL_URL ?? 'http://127.0.0.1:5173/';
const OUT = process.env.HL_SHOTS ?? 'e2e/.shots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
let passed = 0;
let failed = 0;
const errors = [];
const check = (c, m) => {
  console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`);
  c ? passed++ : failed++;
};
const photo = testPhoto;
// A builder's own property shows none of the demo's aids: no pill, no "Demo only" override, no fictional labels or
// drawn illustrations. Door codes and Settings stay.
const DEMO_TEXT = /Demo only|Demo:|demo override|one-person|Fictional|DemoDev|Illustration|illustration|AI sample|sample bill|Sample 3D room|SAMPLE 3D ROOM/;
async function noDemo(page, where) {
  const body = await page.innerText('body');
  const hit = body.match(DEMO_TEXT)?.[0];
  const aids = await page.locator('[data-testid="demo-pill"], [data-testid="demo-override"], [data-testid="illustration"], [data-testid="own-from-demo"], [data-testid$="door-demo-use"]').count();
  check(!hit && aids === 0, `real property, ${where}: no demo aids${hit ? ` (found "${hit}")` : ''}${aids ? ` (${aids} demo elements)` : ''}`);
}
async function go(page, q) {
  await page.goto(BASE + q);
  await page.waitForTimeout(1500);
}
async function open(q) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // The item panel opens folded; these journeys run as a person who opened "Photos, steps and history" once.
  await ctx.addInitScript(() => { try { sessionStorage.setItem('hl-rest', '1'); } catch { /* storage off */ } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/unmount|DevTools/i.test(m.text()) && errors.push(m.text()));
  await page.goto(BASE + q);
  await page.waitForTimeout(1500);
  return page;
}

// ---------- a building ----------
let page = await open('?mock&fresh&reset');
check(await page.getByTestId('start').isVisible(), 'first open: two choices, demo or my property');
await page.screenshot({ path: `${OUT}/p01-start.png` });
await page.getByTestId('setup-own').click();
await page.getByTestId('kind-building').click();
await page.getByTestId('prop-name').fill('Maple Court');
await page.getByTestId('next').click();
await page.getByTestId('floors').fill('3');
await page.getByTestId('per-floor').fill('2');
check(/6 units/.test(await page.getByTestId('preview').innerText()), 'preview counts the units before creating');
check(/^7 rooms\s*Edit/.test(await page.getByTestId('rooms-line').innerText()) && (await page.getByLabel('Add a room').count()) === 0 && !(await page.locator('#hd').isVisible()), 'units step: the 2 bedrooms layout folds its rooms to "7 rooms, Edit"; the handover date is folded');
await page.getByTestId('rooms-edit').click();
check((await page.getByLabel('Add a room').isVisible()) && (await page.locator('.hl-onboard-card .hl-chip').count()) === 7, 'Edit opens the seven room chips and Add a room');
await page.screenshot({ path: `${OUT}/p02-units.png` });
await page.getByTestId('create').click();
await page.getByTestId('setup-done').waitFor();
check(/Maple Court is ready/.test(await page.getByTestId('setup-done').innerText()), 'setup finishes with one next step');
await page.getByTestId('property-book').waitFor();
const doneOrder = await page.evaluate(() => ['.hl-runlist', '[data-testid="first-raise"]', '[data-testid="property-book"]', '[data-testid="punch-import"]'].map((q) => document.querySelector(q)?.getBoundingClientRect().top ?? -1));
check(doneOrder.every((y, i) => y >= 0 && (i === 0 || y > doneOrder[i - 1])) && !/whenever you need them/.test(await page.getByTestId('setup-done').innerText()), `done: run list, then Raise, then the book, then the import line; no Settings tour (${doneOrder.map(Math.round).join(',')})`);
await page.screenshot({ path: `${OUT}/p03-done.png` });
await page.getByTestId('first-raise').click();
await page.getByTestId('flat-plan').waitFor();
check(/Unit 101/.test(await page.getByTestId('flat-plan').innerText()), 'first raise opens the first unit');
await noDemo(page, 'the first unit');
await page.getByRole('button', { name: 'Close', exact: true }).first().click();
check((await page.getByTestId('open-doors').isVisible()) && (await page.getByTestId('open-settings').isVisible()), 'real property: Door codes and Settings stay');

// contractor
await page.getByTestId('open-settings').click();
await page.getByTestId('c-company').fill('Lone Star Finishes');
await page.getByTestId('c-trade-architectural').click();
await page.getByTestId('c-crew').fill('Sam, +1 (555) 555-0123');
await page.getByTestId('c-save').click();
await page.getByTestId('contractors').getByText('Whole property').waitFor();
check(/Lone Star Finishes[\s\S]*Whole property/.test(await page.getByTestId('contractors').innerText()), 'contractor saved with trades and area');
// WhatsApp: the crew phone is kept as digits; an admin makes the shared secret once and sees the Worker commands.
await page.getByTestId('contractors').getByText('Lone Star Finishes').first().click();
check((await page.getByTestId('c-crew').inputValue()) === 'Sam, +15555550123', 'crew phone saved for WhatsApp in E.164 form');
// This test finds the form's Cancel by its word alone: it must stay the only button on the page that says Cancel.
check((await page.getByRole('button', { name: 'Cancel' }).count()) === 1, 'Settings: one Cancel button on the page while a contractor is being edited');
await page.getByRole('button', { name: 'Cancel' }).click();
check(/Contractors can record steps by WhatsApp: not connected/.test(await page.getByTestId('whatsapp-summary').innerText()) && !(await page.getByTestId('whatsapp-generate').isVisible()), 'WhatsApp: a one-line status on top, the developer steps folded away');
await page.getByTestId('whatsapp-dev').locator('summary').click();
await page.getByTestId('whatsapp-generate').click();
await page.getByTestId('whatsapp-secret').waitFor();
check(/^[0-9a-f]{64}$/.test(await page.getByTestId('whatsapp-secret').innerText()) && /HOLDPOINT_HMAC_SECRET[\s\S]*/.test(await page.getByTestId('whatsapp').innerText()) && /HOLDPOINT_WEBTRIGGER_URL/.test(await page.getByTestId('whatsapp').innerText()), 'Connect WhatsApp shows the secret once with the wrangler commands');
check(/: connected/.test(await page.getByTestId('whatsapp-summary').innerText()), 'WhatsApp status reads connected after the secret is made');
// Rates: the customer's own, per work order. Blank means no rate.
// Each contractor's rates fold (calm pass): open the fold, then Edit rates.
await page.locator('[data-testid="rates-fold-C-lone-star-finishes-architectural"] > summary').click();
check(/Labor: no rate/.test(await page.getByTestId('rates').innerText()), 'a new contractor has no rates until someone enters them');
await page.getByTestId('rates-edit-C-lone-star-finishes-architectural').click();
await page.getByTestId('rate-labour').fill('300');
await page.getByTestId('rate-retention').fill('5');
await page.getByTestId('rate-save').click();
await page.getByTestId('rates-C-lone-star-finishes-architectural').getByText('Labor $300 per person-day').waitFor();
check(/Labor \$300 per person-day/.test(await page.getByTestId('rates-C-lone-star-finishes-architectural').innerText()) && !/Fictional/.test(await page.getByTestId('rates').innerText()), 'an admin enters a labour rate for one work order (no demo label on your own property)');
check(/Retainage 5%/.test(await page.getByTestId('rates-C-lone-star-finishes-architectural').innerText()), 'retainage is the customer\'s own percentage on the work order, shown with the rates');
await page.screenshot({ path: `${OUT}/p04-settings-rates.png` });
await page.getByTestId('tab-rules').click();
check(/Tex\. Prop\. Code §27\.004\(b\)/.test(await page.getByTestId('rules').innerText()), 'rules tab shows Texas clocks with sources');
await page.screenshot({ path: `${OUT}/p04-settings-rules.png` });
await noDemo(page, 'Settings');
check((await page.getByTestId('settings').getByRole('button', { name: 'Close' }).count()) === 1, 'Settings: one Close button in the dialog');
await page.getByTestId('settings').getByRole('button', { name: 'Close' }).click();
// Opened again later, the secret is not shown a second time: the only way on is a new secret, and that asks first.
await page.getByTestId('open-settings').click();
await page.getByTestId('whatsapp-dev').locator('summary').click();
const newSecret = page.getByTestId('whatsapp-new-secret');
await newSecret.waitFor();
check((await page.getByTestId('whatsapp-secret').count()) === 0 && (await page.getByTestId('whatsapp-generate').count()) === 0 && /A new secret stops the old one at once\./.test(await page.getByTestId('whatsapp').innerText()), 'WhatsApp, once connected: the secret is not shown again; the button offers a new secret and warns it stops the old one');
await newSecret.click();
check(/Make a new secret\? WhatsApp stops recording until the Worker has the new one\./.test(await page.getByTestId('whatsapp').innerText()) && (await page.getByTestId('whatsapp-generate').evaluate((b) => b === document.activeElement)), 'WhatsApp: a new secret asks first, with focus on the confirm button');
await page.getByTestId('whatsapp').getByRole('button', { name: 'Keep the old one' }).click();
check((await newSecret.isVisible()) && (await page.getByTestId('whatsapp-secret').count()) === 0 && /: connected/.test(await page.getByTestId('whatsapp-summary').innerText()), 'WhatsApp: "Keep the old one" changes nothing');
await page.getByTestId('settings').getByRole('button', { name: 'Close' }).click();

// walk: two items in one room, room stays picked
await page.getByTestId('cell-A-02-201').click();
await page.locator('[data-room="Living"]').click();
await page.getByTestId('walk-file').setInputFiles(await photo(page));
await page.locator('#st').fill('Paint scuff on the wall by the door');
await page.getByTestId('trade-architectural').click();
await page.getByTestId('raise-next').click();
await page.getByTestId('raise-toast').waitFor();
const t1 = await page.getByTestId('raise-toast').innerText();
check(/Lone Star Finishes, quick fix/.test(t1), `quick fix routed to the contractor: "${t1}"`);
await page.locator('#st').fill('Water coming in at the window sill');
await page.getByTestId('trade-plumbing').click();
await page.getByTestId('raise-next').click();
await page.waitForTimeout(400);
const t2 = await page.getByTestId('raise-toast').innerText();
// Lone Star Finishes does finishes only: a leak waits for a plumbing contractor, and the toast says where to add one.
check(/No plumbing contractor yet: add one in Settings\./.test(t2), `a leak with no plumbing contractor says so and where to add one: "${t2}"`);
check(await page.getByTestId('new-snag').isVisible(), 'the room stays picked for the next item');
await page.screenshot({ path: `${OUT}/p05-walk.png` });
// No contractor covers electrical here: it waits for QA to pick one.
await page.locator('#st').fill('Outlet by the window has no power');
await page.getByTestId('trade-electrical').click();
await page.getByTestId('raise-next').click();
await page.waitForTimeout(400);

await noDemo(page, 'walking a unit');
// The dashboard, every tab.
await page.getByRole('button', { name: 'Close', exact: true }).first().click().catch(() => undefined);
// One building: the sheet is it. Escape steps back one level, the unit to its floor, the floor to the sheet at rest.
for (let i = 0; i < 3 && (await page.locator('[data-testid="unit-view"], [data-testid="floor-sentence"]').count()); i++) await page.keyboard.press('Escape');
// The sheet at rest: its lists are behind "See all" in the title block, Money beside them.
await page.getByTestId('view-list').click();
// Site and Overview are lists; Money (dash-tab-bills) is the lens beside List, so it comes last.
for (const t of ['site', 'overview', 'bills']) {
  await page.getByTestId(`dash-tab-${t}`).click();
  await page.waitForTimeout(500);
  await noDemo(page, `dashboard ${t} tab`);
}
await page.screenshot({ path: `${OUT}/p05b-dashboard.png` });

// An electrician joins after the walk, so the outlet raised above waits for QA to assign it. Finishes never take it.
await page.getByTestId('open-settings').click();
await page.getByTestId('add-contractor').click();
await page.getByTestId('c-company').fill('Pecan Electric');
await page.getByTestId('c-trade-electrical').click();
await page.getByTestId('c-save').click();
await page.getByTestId('contractors').getByRole('button', { name: 'Pecan Electric', exact: true }).waitFor();
await page.getByTestId('settings').getByRole('button', { name: 'Close' }).click();

// contractor: after photo. No demo pill on a real property: the contractor is their own login (here a deep link).
await go(page, '?mock&persona=contractor&company=Lone%20Star%20Finishes');
await page.getByTestId('qcard-HL-1').click();
await page.getByTestId('quick-file').setInputFiles(await photo(page));
await page.waitForTimeout(300);
await page.getByTestId('quick-save').click();
await page.waitForTimeout(400);
check(/After photo sent/.test(await page.locator('[role="status"]').first().innerText()), 'contractor saves the after photo');
await noDemo(page, 'the contractor queue');
await page.screenshot({ path: `${OUT}/p06-contractor.png` });

// developer: the fixer can't verify their own work, and a real property offers no demo override.
await go(page, '?mock&persona=developer&role=witness');
await page.getByTestId('cell-A-02-201').click();
await page.getByTestId('pin-HL-1').click();
await page.getByTestId('quick-check').waitFor();
check((await page.locator('.hl-side').getByRole('button', { name: 'Witness' }).count()) === 0, 'the demo role switcher is not in the sidebar');
await page.locator('[data-testid="decide-sign"], [data-testid="close-snag"]').first().click(); // the card holds the close when it offers one (calm pass)
await page.waitForTimeout(400);
check(/A different person has to/.test(await page.locator('.hl-drawer').innerText()) && (await page.getByTestId('demo-override').count()) === 0, 'same person is refused, with no demo override on a real property');
await noDemo(page, 'a punch item refused for the same person');
// A different person verifies.
await go(page, '?mock&as=site-checker&role=witness');
await page.getByTestId('cell-A-02-201').click();
await page.getByTestId('pin-HL-1').click();
await page.getByTestId('quick-check').waitFor();
await page.locator('[data-testid="decide-sign"], [data-testid="close-snag"]').first().click(); // the card holds the close when it offers one (calm pass)
await page.waitForTimeout(500);
check(/closed/i.test(await page.locator('.hl-drawer').innerText()), 'a different person verifies and it closes');
await noDemo(page, 'a closed punch item');
await page.screenshot({ path: `${OUT}/p07-verified.png` });
// QA picks a contractor for the unrouted item, with each contractor's record on its row.
// The issue panel at the width Jira gives it, as in the other panel shots, not on a 1440 canvas.
await page.setViewportSize({ width: 760, height: 900 });
await page.goto(BASE + '?mock&view=panel&issue=HL-3&role=qa');
await page.getByTestId('assign').waitFor();
// One ranked list, one Assign button: the electrician is the only row, and a click on the row picks it.
const pecan = page.getByTestId('nearby-row-pecan-electric');
await pecan.waitFor();
const assignBtns = await page.getByTestId('assign').locator('button', { hasText: /^Assign/ }).count();
check(!/Lone Star Finishes/.test(await page.getByTestId('who-can-fix').innerText()) && (await page.getByTestId('assign').locator('select').count()) === 0 && assignBtns === 1, `the outlet is offered only to the electrician, with one Assign button (${assignBtns})`);
await pecan.click();
check((await page.getByTestId('nearby-assign').innerText()).trim() === 'Assign Pecan Electric' && !(await page.getByTestId('nearby-assign').isDisabled()) && /No closed work here yet/.test(await pecan.innerText()), 'clicking the row picks it, and its record shows on the row');
// Let the pick settle (row and button fade in) before the picture.
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/p07b-assign.png` });
await page.context().close();

// ---------- one home: straight to its rooms ----------
page = await open('?mock&fresh&reset');
await page.getByTestId('setup-own').click();
await page.getByTestId('kind-home').click();
await page.getByTestId('prop-name').fill('12 Elm St, Apt 4');
await page.getByTestId('next').click();
await page.getByTestId('create').click();
await page.getByTestId('setup-done').waitFor();
await page.getByTestId('first-raise').click();
await page.getByTestId('flat-plan').waitFor();
check(/12 Elm St, Apt 4/.test(await page.getByTestId('flat-plan').innerText()), 'one home opens straight on its rooms');
await page.screenshot({ path: `${OUT}/p08-home.png` });

// ---------- a drawing: Rovo proposes the unit types, a person confirms; the plan image becomes the walk ----------
page = await open('?mock&fresh&reset');
await page.getByTestId('setup-own').click();
await page.getByTestId('kind-building').click();
await page.getByTestId('prop-name').fill('Cedar Row');
await page.getByTestId('next').click();
await page.getByTestId('floors').fill('1');
await page.getByTestId('per-floor').fill('2');
// Local preview: the button runs the same action Rovo calls (propose-layouts); on Jira it opens Rovo chat.
await page.getByTestId('read-drawing').click();
await page.getByTestId('layout-draft').waitFor();
const draftText = await page.getByTestId('layout-draft').innerText();
check(/From your drawing \(Rovo\)/.test(draftText) && /Type A: Balcony, Kitchen, Living, Bath, Bedroom 1, Bedroom 2/.test(draftText) && /Type B:/.test(draftText), 'a drawing Rovo read shows as one draft card with its unit types and rooms');
await page.screenshot({ path: `${OUT}/p09-drawing-draft.png` });
await page.getByTestId('draft-use').click();
const typesText = await page.getByTestId('unit-types').innerText();
check(/Type A/.test(typesText) && /Type B/.test(typesText) && (await page.getByTestId('layout-draft').count()) === 0, '"Use these" puts the drawing\'s unit types into setup, still editable');
check(/2 units, 14 rooms/.test(await page.getByTestId('preview').innerText()), 'the preview counts each unit with its own type\'s rooms (6 + 8)');
await page.screenshot({ path: `${OUT}/p10-drawing-used.png` });
await page.getByTestId('create').click();
await page.getByTestId('setup-done').waitFor();
await page.getByTestId('first-raise').click();
await page.getByTestId('flat-plan').waitFor();
check(/Balcony[\s\S]*Bedroom 2/.test(await page.getByTestId('flat-plan').innerText()), 'unit 101 has the Type A rooms from the drawing');
check((await page.getByTestId('generated-plan').isVisible()) && /Generated from your room list/.test(await page.getByTestId('generated-plan-caption').innerText()) && (await page.getByTestId('generated-plan').locator('.hl-room').count()) >= 3, 'no plan image yet: a clean plan generated from the room list, labelled as such');
await page.getByRole('button', { name: 'Close', exact: true }).first().click();
// The plan image for Type A, in Settings > Layouts. A PDF is refused with what to do instead.
await page.getByTestId('open-settings').click();
await page.getByTestId('tab-layouts').click();
await page.getByTestId('plan-file-typea').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
check(/export page 1 as a PNG or JPEG/.test(await page.getByTestId('settings').innerText()), 'a PDF plan is refused with a plain next step');
const planPng = await page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 600;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 900, 600);
  g.strokeStyle = '#222';
  g.lineWidth = 8;
  g.strokeRect(20, 20, 860, 560);
  g.strokeRect(20, 20, 500, 300);
  g.strokeRect(520, 20, 360, 300);
  g.strokeRect(20, 320, 500, 260);
  g.font = '32px sans-serif';
  g.fillStyle = '#222';
  // Room names in each room's top left corner, as on a drawn plan, so a pin dropped mid-room never covers one.
  g.fillText('Living', 44, 68);
  g.fillText('Kitchen', 544, 68);
  g.fillText('Bedroom 1', 44, 368);
  g.fillText('Bedroom 2', 544, 368);
  return c.toDataURL('image/png').split(',')[1];
});
await page.getByTestId('plan-file-typea').setInputFiles({ name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from(planPng, 'base64') });
await page.getByTestId('layout-typea').locator('img').waitFor();
check(/plan is added/.test(await page.getByTestId('settings').innerText()), 'a PNG plan is downscaled in the browser and saved for Type A');
await page.screenshot({ path: `${OUT}/p11-layouts.png` });
await page.getByTestId('settings').getByRole('button', { name: 'Close' }).click();
// Walk on the plan: tap a spot, pick the room, raise. The pin stays where it was dropped.
await page.getByTestId('cell-A-01-101').click();
await page.getByTestId('plan-image').waitFor();
const img = await page.getByTestId('plan-image').boundingBox();
await page.mouse.click(img.x + img.width * 0.3, img.y + img.height * 0.4);
check(await page.getByTestId('plan-rooms').isVisible() && (await page.getByTestId('plan-rooms').locator('[aria-pressed="true"]').count()) === 0, 'a tap on the plan drops a pin and asks for the room (none picked)');
await page.locator('#st').fill('Paint scuff on the wall by the door');
await page.getByTestId('trade-architectural').click();
check(await page.getByTestId('raise-next').isDisabled(), 'no room, no raise');
await page.getByTestId('plan-rooms').getByRole('button', { name: 'Living' }).click();
await page.getByTestId('raise-next').click();
await page.getByTestId('raise-toast').waitFor();
await page.getByTestId('new-snag').getByRole('button', { name: 'Done here' }).click();
const pin = page.getByTestId('pin-HL-1');
await pin.waitFor();
const [px, py] = await pin.evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top)]);
check(Math.abs(px - 30) < 3 && Math.abs(py - 40) < 3, `the punch item keeps the pin where it was dropped on the plan (${px.toFixed(1)}%, ${py.toFixed(1)}%)`);
await page.screenshot({ path: `${OUT}/p12-walk-on-plan.png` });
await pin.click();
await page.getByTestId('plan-thumb').waitFor();
check(/On the plan/.test(await page.getByTestId('plan-thumb').innerText()) && !/illustration/i.test(await page.getByTestId('plan-thumb').innerText()), 'the punch item shows a plan thumbnail with its pin (your plan, not an illustration)');
await noDemo(page, 'a punch item on your own plan');
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/p13-plan-thumb.png` });
await page.context().close();

// ---------- a Jira-only site (no Confluence) in a short laptop window, as the judge walked it ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1367, height: 713 } });
  // The item panel opens folded; these journeys run as a person who opened "Photos, steps and history" once.
  await ctx.addInitScript(() => { try { sessionStorage.setItem('hl-rest', '1'); } catch { /* storage off */ } });
  page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  await go(page, '?mock&fresh&reset&noconfluence');
  await page.getByTestId('setup-own').click();
  await page.getByTestId('kind-building').click();
  await page.getByTestId('prop-name').fill('Judge Test Tower');
  await page.getByTestId('next').click();
  const create = page.getByTestId('create');
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(400);
  const b = await create.boundingBox();
  check(b.y + b.height <= 713, `short window: Create is in reach, scrolling the wizard if needed (${Math.round(b.y)})`);
  await create.click();
  await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
  const head = await page.getByTestId('setup-done').locator('h2').innerText();
  check(!/ready/.test(head) && /2 of 4 parts did not finish/.test(head), `no Confluence: the done screen never says ready ("${head}")`);
  const todo = await page.getByTestId('setup-todo').innerText();
  check(/Working now: Units and rooms, Jira: closing needs proof/.test(todo) && /site admin adds Confluence/.test(todo) && (await page.getByTestId('setup-retry').isVisible()), 'no Confluence: says what works, what to do, and offers Try again');
  check(/Needs Confluence/.test(await page.locator('.hl-runlist li.fail').first().innerText()), 'no Confluence: the failed rows say they need Confluence');
  await page.screenshot({ path: `${OUT}/p14-no-confluence.png`, fullPage: true });
  // "Done here" with words typed raises the item first: leaving never drops it without a word.
  await page.getByTestId('first-raise').click();
  await page.getByTestId('plan-raise').click();
  await page.getByTestId('plan-rooms').getByRole('button', { name: 'Bath 1' }).click();
  await page.locator('#st').fill('Cracked tile by the tub');
  await page.getByTestId('trade-architectural').click();
  await page.getByTestId('raise-done').click();
  await page.getByTestId('raise-toast').waitFor();
  check(/HL-\d+ raised|HL-\d+ →/.test(await page.getByTestId('raise-toast').innerText()) && (await page.getByTestId('new-snag').count()) === 0, 'Done here with words typed raises the item, says so, and closes the card');
  await page.getByTestId('plan-raise').click();
  await page.locator('#st').fill('Scuff');
  await page.getByTestId('raise-done').click();
  check(/Pick the room to raise this one/.test(await page.getByTestId('new-snag').innerText()), 'Done here with an unfinished item says what is missing instead of dropping it');
  await page.screenshot({ path: `${OUT}/p15-done-here.png` });
  await ctx.close();
}

await browser.close();
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
