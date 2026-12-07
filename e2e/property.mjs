// End-to-end: a builder sets up their own property (no demo data), adds a contractor, walks a unit raising items,
// and a quick fix goes from after photo to verified. Mock mode, real service code in the browser.
// Needs: npm run dev:ui. Run: CHROME_PATH=... node e2e/property.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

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
let n = 0;
async function photo(page) {
  const b64 = await page.evaluate((k) => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${(k * 67) % 360} 40% 70%)`;
    g.fillRect(0, 0, 320, 240);
    g.fillText(`photo ${k} ${Date.now()}`, 20, 120);
    return c.toDataURL('image/png').split(',')[1];
  }, ++n);
  return { name: `p${n}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
async function open(q) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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
await page.screenshot({ path: `${OUT}/p02-units.png` });
await page.getByTestId('create').click();
await page.getByTestId('setup-done').waitFor();
check(/Maple Court is ready/.test(await page.getByTestId('setup-done').innerText()), 'setup finishes with one next step');
await page.screenshot({ path: `${OUT}/p03-done.png` });
await page.getByTestId('first-raise').click();
await page.getByTestId('flat-plan').waitFor();
check(/Unit 101/.test(await page.getByTestId('flat-plan').innerText()), 'first raise opens the first unit');
await page.getByRole('button', { name: 'Close', exact: true }).first().click();

// contractor
await page.getByTestId('open-settings').click();
await page.getByTestId('c-company').fill('Lone Star Finishes');
await page.getByTestId('c-trade-architectural').click();
await page.getByTestId('c-trade-plumbing').click();
await page.getByTestId('c-save').click();
await page.getByTestId('contractors').getByText('Whole property').waitFor();
check(/Lone Star Finishes[\s\S]*Whole property/.test(await page.getByTestId('contractors').innerText()), 'contractor saved with trades and area');
await page.getByTestId('tab-rules').click();
check(/Tex\. Prop\. Code §27\.004\(b\)/.test(await page.getByTestId('rules').innerText()), 'rules tab shows Texas clocks with sources');
await page.screenshot({ path: `${OUT}/p04-settings-rules.png` });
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
check(/Lone Star Finishes · quick fix/.test(t1), `quick fix routed to the contractor: "${t1}"`);
await page.locator('#st').fill('Water coming in at the window sill');
await page.getByTestId('trade-plumbing').click();
await page.getByTestId('raise-next').click();
await page.waitForTimeout(400);
const t2 = await page.getByTestId('raise-toast').innerText();
check(/plan ready from SP-EN-01/.test(t2), `a leak at the window is a proven repair, with its plan built from the window procedure: "${t2}"`);
check(await page.getByTestId('new-snag').isVisible(), 'the room stays picked for the next item');
await page.screenshot({ path: `${OUT}/p05-walk.png` });

// contractor: after photo
await page.getByTestId('persona-contractor').click();
await page.waitForTimeout(800);
await page.getByTestId('qcard-HL-1').click();
await page.getByTestId('quick-file').setInputFiles(await photo(page));
await page.waitForTimeout(300);
await page.getByTestId('quick-save').click();
await page.waitForTimeout(400);
check(/After photo sent/.test(await page.locator('[role="status"]').first().innerText()), 'contractor saves the after photo');
await page.screenshot({ path: `${OUT}/p06-contractor.png` });

// developer: the fixer can't verify their own work; demo override is labelled and logged
await page.getByTestId('persona-developer').click();
await page.waitForTimeout(800);
await page.getByTestId('mode-tower').click();
await page.getByTestId('cell-A-02-201').click();
await page.getByTestId('pin-HL-1').click();
await page.getByTestId('quick-check').waitFor();
await page.locator('.hl-side').getByRole('button', { name: 'Witness' }).click();
await page.waitForTimeout(300);
await page.getByTestId('close-snag').click();
await page.waitForTimeout(400);
check(await page.getByTestId('demo-override').isVisible(), 'same person is refused first (demo override offered)');
await page.getByTestId('demo-override').click();
await page.waitForTimeout(500);
check(/closed/i.test(await page.locator('.hl-drawer').innerText()), 'verified and closed');
await page.screenshot({ path: `${OUT}/p07-verified.png` });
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

await browser.close();
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
