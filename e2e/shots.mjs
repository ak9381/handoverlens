// Mock-mode screenshots + golden-journey smoke test for the Custom UI.
// Needs the dev server: npm run dev:ui (http://127.0.0.1:5173). Run: node e2e/shots.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, copyFileSync } from 'node:fs';

const BASE = process.env.HL_URL ?? 'http://127.0.0.1:5173/';
const OUT = [process.env.HL_SHOTS ?? '/workspace/handoverlens-shots', 'docs/screenshots'];
OUT.forEach((d) => mkdirSync(d, { recursive: true }));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failed++;
};

async function open(q, { w = 1440, h = 900, wait = 6000 } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + q);
  await page.waitForTimeout(wait);
  return page;
}
async function shot(page, name) {
  const p = `${OUT[0]}/${name}.png`;
  await page.screenshot({ path: p });
  copyFileSync(p, `${OUT[1]}/${name}.png`);
}

// 1. Tower view and hover card
let page = await open('?mock');
check(await page.getByTestId('tower-canvas').isVisible(), 'tower canvas renders');
await shot(page, '01-tower');
await page.close();
page = await open('?mock&hover=A-15-1503');
check(await page.getByTestId('hover-card').isVisible(), 'hover card shows flat status');
await shot(page, '02-tower-hover');
await page.close();

// 2. Floor slice
page = await open('?mock&floor=12&flat=A-12-1204');
check(await page.locator('[data-flat="A-12-1204"]').isVisible(), 'floor slice shows per-flat card for 1204');
await shot(page, '03-floor-slice');
await page.locator('[data-flat="A-12-1204"]').click();
await page.waitForTimeout(800);
check(await page.getByTestId('flat-plan').isVisible(), 'tapping a flat card opens the plan');
await shot(page, '04-flat-plan');

// 3. Pin opens the fix chain
await page.getByTestId('pin-HL-3').click();
await page.waitForTimeout(1200);
check(await page.getByTestId('gate').isVisible(), 'pin opens fix chain with gate box');
await shot(page, '05-fix-chain');

// 4. Gate refuses close
await page.getByTestId('close-snag').click();
await page.waitForTimeout(800);
const gateText = await page.getByTestId('gate').innerText();
check(/Can't close HL-3/.test(gateText), 'close is refused with the gate reason');
check(/MS-WP-03/.test(gateText), 'gate cites the method statement');
await shot(page, '06-gate-refusal');
await page.close();

// 5. Contractor records step 3 (golden journey continues)
page = await open('?mock&floor=12&flat=A-12-1204&snag=HL-3&role=contractor');
await page.getByRole('tab', { name: 'Record' }).click();
await page.waitForTimeout(500);
const rec = page.getByTestId('record-form');
if (await rec.count()) await rec.scrollIntoViewIfNeeded();
check(await rec.isVisible(), 'contractor sees the record form for the next step');
await shot(page, '07-record-step');
// Record stage 3 with a photo, then try to reuse the same photo for stage 4.
const photoFile = `${OUT[0]}/01-tower.png`;
await page.locator('#sp').setInputFiles(photoFile);
await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Record stage' }).click();
await page.waitForTimeout(1200);
check(/Stage 4/.test(await page.getByTestId('record-form').innerText()), 'stage 3 recorded, stage 4 unlocked');
await page.locator('#sp').setInputFiles(photoFile);
await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Record stage' }).click();
await page.waitForTimeout(1200);
const body = await page.locator('.hl-drawer').innerText();
check(/already used|same photo|reused/i.test(body), 'reusing the same photo is refused');
await page.getByTestId('record-form').scrollIntoViewIfNeeded();
await shot(page, '07b-photo-reuse-refused');
await page.close();

// 6. Grid fallback, issue panel, admin
page = await open('?mock&grid', { wait: 2500 });
check(await page.getByTestId('flat-grid').isVisible(), 'flat grid fallback renders');
await shot(page, '08-grid-fallback');
await page.close();
page = await open('?mock&view=panel&issue=HL-3', { w: 760, h: 900, wait: 2500 });
check(await page.getByTestId('gate').isVisible(), 'issue panel shows the chain');
await shot(page, '09-issue-panel');
await page.close();
page = await open('?mock&view=admin', { wait: 2500 });
check(await page.getByTestId('admin').isVisible(), 'admin page renders');
await shot(page, '10-admin');
await page.close();

// 7. Narrow screen
page = await open('?mock', { w: 420, h: 860 });
await shot(page, '11-mobile');
await page.close();

await browser.close();
const real = errors.filter((e) => !/unmount/i.test(e));
check(real.length === 0, `no page errors${real.length ? ': ' + real.join(' | ') : ''}`);
process.exit(failed ? 1 : 0);
