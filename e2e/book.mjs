// End-to-end: a judge's own building from sample drawings. Place the rooms on the plan (mouse, keyboard and touch),
// Run writes the property book, the book card shows its pages, Rovo answers from it, punch items come in from a CSV, a tap
// on the plan picks the room under it, and an imported item is refused at Done until its fix is proven. Mock mode, real service code in the browser.
// Needs: npm run dev:ui. Run: CHROME_PATH=... node e2e/book.mjs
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
async function open(q, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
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
/** A box's place on the plan, in percent of the image, read from its style. */
const boxAt = (page, room) =>
  page.getByTestId(`room-box-${room}`).evaluate((el) => Object.fromEntries(['left', 'top', 'width', 'height'].map((k) => [k, parseFloat(el.style[k])])));
/** Focus moves after the next frame: wait for it, briefly. */
const focused = (page, id) => page.waitForFunction((t) => document.activeElement?.dataset.testid === t, id, { timeout: 1000 }).then(() => true, () => false);
const inside = (b) => b.left >= 0 && b.top >= 0 && b.left + b.width <= 100.01 && b.top + b.height <= 100.01;

async function toRooms(page) {
  await page.getByTestId('setup-own').click();
  await page.getByTestId('kind-building').click();
  await page.getByTestId('prop-name').fill('Maple Court');
  await page.getByTestId('next').click();
  await page.getByTestId('floors').fill('3');
  await page.getByTestId('per-floor').fill('2');
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').waitFor();
}

// ---------- sample drawings, place the rooms ----------
let page = await open('?mock&fresh&reset');
await toRooms(page);
const types = await page.getByTestId('unit-types').innerText();
check(/Type A/.test(types) && /Type B/.test(types), 'sample drawings: Type A and Type B');
check(/Sample drawings \(labelled Illustration\) for Type A, Type B\./.test(await page.getByTestId('setup-units').innerText()) && (await page.getByTestId('type-name').count()) === 0 && (await page.getByTestId('type-order').getAttribute('open')) === null, 'units: one drawings line says the samples are labelled; rename and the position grid are folded');
await page.getByTestId('type-rename').click();
check((await page.getByTestId('type-name').inputValue()) === 'Type A', 'Rename opens the selected type\'s name');
await page.screenshot({ path: `${OUT}/b01-units.png` });
await page.getByTestId('next-rooms').click();
await page.getByTestId('room-boxes').waitFor();
check((await page.locator('[data-testid^="room-box-"]').count()) === 6, 'Place the rooms: 6 boxes on the Type A drawing');
await page.screenshot({ path: `${OUT}/b02-rooms.png` });

// mouse: drag a box, then drag its corner
const before = await boxAt(page, 'Balcony');
const bb = await page.getByTestId('room-box-Balcony').boundingBox();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width / 2 + 30, bb.y + bb.height / 2 + 20, { steps: 5 });
await page.mouse.up();
const dragged = await boxAt(page, 'Balcony');
check(dragged.left > before.left && dragged.top > before.top && inside(dragged), 'mouse: a box drags and stays inside the drawing');
const corner = await page.getByTestId('room-box-Balcony').locator('.hl-rbox-size').boundingBox();
await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
await page.mouse.down();
await page.mouse.move(corner.x + 25, corner.y + 15, { steps: 5 });
await page.mouse.up();
const sized = await boxAt(page, 'Balcony');
check(sized.width > dragged.width && sized.left === dragged.left, 'mouse: the corner square resizes');
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.mouse.down();
await page.mouse.move(bb.x + 3000, bb.y - 3000, { steps: 5 });
await page.mouse.up();
check(inside(await boxAt(page, 'Balcony')), 'mouse: dragged far off, the box stops at the edge');

// keyboard: arrows move, Shift resizes, Delete takes the box off, Place puts it back
await page.getByTestId('room-box-Balcony').focus();
const k0 = await boxAt(page, 'Balcony');
await page.keyboard.press('ArrowDown');
const k1 = await boxAt(page, 'Balcony');
check(Math.abs(k1.top - k0.top - 1) < 0.01, 'keyboard: an arrow moves the box 1%');
await page.keyboard.press('Shift+ArrowLeft');
const k2 = await boxAt(page, 'Balcony');
check(Math.abs(k1.width - k2.width - 1) < 0.01 && k2.left === k1.left, 'keyboard: Shift and an arrow resize the box');
const ring = await page.getByTestId('room-box-Balcony').evaluate((el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none');
check(ring, 'keyboard: the focused box shows a focus ring');
await page.screenshot({ path: `${OUT}/b03-rooms-focus.png` });
await page.keyboard.press('Delete');
await page.getByTestId('room-place-Balcony').waitFor();
check((await page.locator('[data-testid^="room-box-"]').count()) === 5 && (await focused(page, 'room-place-Balcony')), 'keyboard: Delete takes the box off and focus moves to its Place button');
await page.keyboard.press('Enter');
await page.getByTestId('room-box-Balcony').waitFor();
check(await focused(page, 'room-box-Balcony'), 'Place puts the box back and focuses it');

// rename: a duplicate is refused inline, a new name moves the box with it
const name = page.getByLabel('Name of Balcony');
await name.fill('Kitchen');
await name.press('Enter');
check(/Use a name no other room has/.test(await page.getByTestId('room-boxes').innerText()), 'rename: a name another room has is refused');
await name.fill('Patio');
await name.press('Enter');
check((await page.getByTestId('room-box-Patio').count()) === 1 && (await page.getByTestId('room-box-Balcony').count()) === 0, 'rename: the box takes the new name');
await page.getByLabel('Add a room').fill('Study');
await page.getByLabel('Add a room').press('Enter');
check((await page.getByTestId('room-box-Study').count()) === 1, 'Add a room adds its box');
const bath = await boxAt(page, 'Bath');
await page.context().close();

// touch: a finger drags a box (Chrome turns touches into pointer events)
page = await open('?mock&fresh&reset', { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
await toRooms(page);
await page.screenshot({ path: `${OUT}/b04-units-390.png`, fullPage: true });
await page.getByTestId('next-rooms').click();
await page.getByTestId('room-boxes').waitFor();
await page.screenshot({ path: `${OUT}/b05-rooms-390.png`, fullPage: true });
const t0 = await boxAt(page, 'Living');
const tb = await page.getByTestId('room-box-Living').boundingBox();
const cdp = await page.context().newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
await touch('touchStart', tb.x + 10, tb.y + 10);
for (let i = 1; i <= 5; i++) await touch('touchMove', tb.x + 10 + i * 4, tb.y + 10 + i * 3);
await touch('touchEnd');
const t1 = await boxAt(page, 'Living');
check(t1.left > t0.left && t1.top > t0.top, 'touch: a finger drags a box');
await page.context().close();

// upload: your own drawing for a type; a PDF gets the same advice Settings gives
page = await open('?mock&fresh&reset');
await page.getByTestId('setup-own').click();
await page.getByTestId('kind-building').click();
await page.getByTestId('prop-name').fill('Maple Court');
await page.getByTestId('next').click();
await page.getByTestId('upload-drawings').click();
await page.getByTestId('drawing-file-0').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
check(/export page 1 as a PNG or JPEG/.test(await page.getByTestId('setup-units').innerText()), 'upload: a PDF is refused with the export advice');
await page.getByTestId('drawing-file-0').setInputFiles(await testPhoto(page));
await page.getByTestId('next-rooms').click();
await page.getByTestId('room-boxes').waitFor();
check((await page.locator('[data-testid^="room-box-"]').count()) === 0 && (await page.locator('[data-testid^="room-place-"]').count()) > 0, 'upload: your own drawing starts with no boxes, every room has Place');
await page.screenshot({ path: `${OUT}/b05b-rooms-upload.png` });
await page.context().close();

// dark, desktop
page = await open('?mock&fresh&reset&theme=dark');
await toRooms(page);
await page.getByTestId('next-rooms').click();
await page.getByTestId('room-boxes').waitFor();
await page.screenshot({ path: `${OUT}/b06-rooms-dark.png` });
await page.context().close();

// ---------- Run writes the book ----------
page = await open('?mock&fresh&reset');
await toRooms(page);
await page.getByTestId('next-rooms').click();
await page.getByTestId('room-boxes').waitFor();
await page.getByTestId('create').click();
await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
const runlist = page.locator('.hl-runlist li');
const bookLine = runlist.filter({ hasText: 'Property book' });
check((await bookLine.count()) === 1 && /\bok\b/.test(await bookLine.getAttribute('class')) && /4 pages in Confluence/.test(await bookLine.innerText()), 'Run: Property book, 4 pages in Confluence');
const drawLine = runlist.filter({ hasText: 'Drawings' });
check((await drawLine.count()) === 1 && /\bok\b/.test(await drawLine.getAttribute('class')), 'Run: the drawings are saved');
check((await runlist.locator('.fail').count()) === 0 && (await page.locator('.hl-runlist li.fail').count()) === 0, 'Run: no line failed');
await page.screenshot({ path: `${OUT}/b07-done.png`, fullPage: true });

// ---------- the property book card ----------
const pages = page.getByTestId('book-page');
check((await pages.count()) === 1 && (await pages.innerText()) === 'Open the property book (4 pages)' && (await page.getByTestId('book-check').count()) === 0, 'book card: one link to the book (4 pages); Check page changes lives in Settings');
check((await pages.first().getAttribute('target')) === '_blank', 'book card: the book opens in a new tab');
await page.getByTestId('book-ask').click();
await page.getByTestId('book-answer').waitFor();
const answer = await page.getByTestId('book-answer').innerText();
check(/Unit 101 is Type A/.test(answer) && /local preview/i.test(answer), 'Ask Rovo: the answer names the unit type, labelled local preview');
check((await page.getByTestId('book-answer').getByRole('link', { name: 'Maple Court: Type A, version 1' }).count()) === 1, 'Ask Rovo: cites Maple Court: Type A, version 1');
await page.screenshot({ path: `${OUT}/b08-book.png`, fullPage: true });

// ---------- punch items from a CSV: three good rows, one unknown unit ----------
const CSV = 'unit,room,trade,description\n101,Bath,plumbing,"Grout cracked, two tiles loose by the tub"\n102,Kitchen,electrical,Outlet by the sink is dead\n201,Living,HVAC,No air from the vent\n999,Bath,plumbing,Leak under the sink\n';
await page.getByTestId('punch-import-open').click();
await page.getByTestId('punch-csv').setInputFiles({ name: 'punch.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
await page.getByTestId('punch-import-go').click();
await page.getByTestId('punch-result').waitFor({ timeout: 20000 });
check((await page.getByTestId('punch-result').innerText()).trim() === '3 punch items added.', 'CSV: 3 punch items added');
const badRows = await page.getByTestId('punch-bad').locator('li').allInnerTexts();
check(badRows.length === 1 && badRows[0].includes('Row 5: Unit 999 is not in this property.'), 'CSV: row 5 is listed with its reason');
check(await page.getByTestId('punch-import-go').isDisabled(), 'CSV: Import is off once the items are in');
await page.screenshot({ path: `${OUT}/b08b-import.png`, fullPage: true });
const DEMO_TEXT = /Demo only|Demo:|demo override|Fictional|DemoDev|Illustration|illustration|AI sample|sample bill|Sample 3D room|SAMPLE 3D ROOM/;
const demoHit = (await page.innerText('body')).match(DEMO_TEXT)?.[0];
const demoAids = await page.locator('[data-testid="demo-pill"], [data-testid="demo-override"], [data-testid="illustration"], [data-testid="own-from-demo"], [data-testid$="door-demo-use"]').count();
check(!demoHit && demoAids === 0, `done screen: no demo aids${demoHit ? ` (found "${demoHit}")` : ''}${demoAids ? ` (${demoAids} demo elements)` : ''}`);

// ---------- a tap on the plan picks the room under it ----------
await page.getByTestId('first-raise').click();
await page.getByTestId('flat-plan').waitFor();
check(/Unit 101/.test(await page.getByTestId('flat-plan').innerText()), 'first raise opens unit 101 (Type A)');
const img = page.getByTestId('plan-image');
await img.waitFor();
const ib = await img.boundingBox();
// Below the box's middle: the imported item's pin stands on the middle, its tip on the point.
await img.click({ position: { x: ((bath.left + bath.width / 2) / 100) * ib.width, y: ((bath.top + bath.height * 0.75) / 100) * ib.height } });
const chip = page.getByTestId('plan-rooms').getByRole('button', { name: 'Bath', exact: true });
check((await chip.getAttribute('aria-pressed')) === 'true', 'a tap on the Bath box picks Bath');
await page.screenshot({ path: `${OUT}/b09-tap.png` });
const pins = await page.getByTestId('plan-walk').locator('[data-testid^="pin-HL-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.slice(4)));
check(pins.length === 1, `the imported Bath item is pinned on unit 101's plan (${pins.join(', ')})`);

// ---------- Settings, Layouts: every book page, and Check page changes ----------
await page.getByRole('button', { name: 'Close', exact: true }).first().click();
await page.getByTestId('open-settings').click();
await page.getByTestId('tab-layouts').click();
await page.getByTestId('book-check').waitFor();
check((await page.getByTestId('book-page').count()) === 4 && (await page.getByTestId('book-page').allInnerTexts()).some((t) => t.includes('Maple Court: Type A')), 'Settings: the book lists its 4 pages, one is Maple Court: Type A');
await page.getByTestId('book-check').click();
await page.getByTestId('book-nochange').waitFor();
check((await page.getByTestId('book-nochange').innerText()).trim() === 'No changes on the pages.', 'Settings: Check page changes, none yet');
await page.screenshot({ path: `${OUT}/b08c-settings-book.png`, fullPage: true });

// ---------- the imported item cannot reach Done until its fix is proven (same browser, state in IndexedDB) ----------
await page.goto(`${BASE}?mock&view=panel&issue=${pins[0]}&role=witness`);
const close = page.getByTestId('close-snag');
await close.waitFor();
check((await close.getAttribute('aria-disabled')) === 'true', `${pins[0]}: Close is held`);
// aria-disabled, not disabled: Playwright would wait for it to enable, a person can press it.
await close.click({ force: true });
await page.getByTestId('gate-rules').waitFor();
check(await page.getByTestId('gate-rules').isVisible(), `${pins[0]}: pressing Close shows what the close needs`);
await page.screenshot({ path: `${OUT}/b10-gate.png` });
await page.context().close();

// ---------- own property after the demo: the demo is put away honestly, its items still refuse Done, and it comes back ----------
page = await open('?mock&reset');
await page.getByTestId('own-from-demo').click();
check(/puts the demo away/.test(await page.getByTestId('replaces-demo').innerText()), 'from the demo: setup warns that it puts the demo away');
await page.getByTestId('kind-home').click();
await page.getByTestId('prop-name').fill('Judge Home');
await page.getByTestId('next').click();
await page.getByTestId('create').click();
await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
check(await page.getByTestId('demo-back').isVisible(), 'done screen offers Bring the demo back');
await page.goto(`${BASE}?mock&view=panel&issue=HL-3`);
await page.waitForTimeout(1500);
const parked = await page.locator('body').innerText();
check(/HL-3 is a demo item/.test(parked) && /Bring the demo back/.test(parked) && !/not in SmartSnagFix yet/.test(parked), 'HL-3 after own property: says it is a demo item and how to bring the demo back (no dead end)');
const gate = await page.evaluate(async () => (await import('/src/api.ts')).call('getSnagChain', { issueKey: 'HL-3' }));
check(gate && !gate.ok && /Bring the demo back/.test(gate.error.message), 'HL-3 after own property: the panel read is refused too, with the way back');
await page.goto(`${BASE}?mock`);
await page.waitForTimeout(1500);
// A single home opens on its rooms over a scrim: close them, then Settings in the title block's tools.
if (await page.locator('.hl-scrim').count()) await page.locator('.hl-scrim').click({ position: { x: 5, y: 5 } });
await page.getByTestId('open-settings').click();
await page.getByTestId('demo-back-open').click();
await page.getByTestId('demo-back-go').click();
await page.waitForURL(/mock/);
await page.waitForTimeout(2500);
await page.goto(`${BASE}?mock&view=panel&issue=HL-3`);
await page.waitForTimeout(1500);
const back = await page.evaluate(async () => (await import('/src/api.ts')).call('getSnagChain', { issueKey: 'HL-3' }));
check(back.ok && /Can't close HL-3: 6 of 8 steps left/.test(await page.locator('body').innerText()), 'Bring the demo back: HL-3 is a punch item again, held by its steps (6 of 8 left)');
await page.screenshot({ path: `${OUT}/b11-demo-back.png` });
await page.context().close();

check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
await browser.close();
console.log(`\n${passed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
