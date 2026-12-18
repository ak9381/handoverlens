// Room in 3D (step 1) in mock mode: the seeded sample room on HL-10 with its pin, its Dollhouse and Scan views, tap to move the pin, upload a
// .glb, film a (generated) video, and the contractor's look-only view. Needs the dev server (npm run dev:ui).
// Run: node e2e/room3d.mjs   (HL_URL and CHROME_PATH as for e2e/shots.mjs)
import { chromium } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';

const BASE = process.env.HL_URL ?? 'http://127.0.0.1:5173/';
const OUT = [process.env.HL_SHOTS ?? 'e2e/.shots', ...(process.env.HL_UPDATE_SHOTS === '1' ? ['docs/screenshots'] : [])];
OUT.forEach((d) => mkdirSync(d, { recursive: true }));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SAMPLE = readFileSync(new URL('../static/building/public/seed/sample-room.glb', import.meta.url));

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let failed = 0;
let passed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (cond) passed++;
  else failed++;
};
async function open(q, { w = 760, h = 1000, wait = 2500 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  // The item panel opens folded; these journeys run as a person who opened "Photos, steps and history" once.
  await ctx.addInitScript(() => { try { sessionStorage.setItem('hl-rest', '1'); } catch { /* storage off */ } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/unmount|DevTools/i.test(m.text())) errors.push(`${q}: console: ${m.text()}`);
  });
  await page.goto(BASE + q);
  await page.waitForTimeout(wait);
  await openMore(page);
  return page;
}
/** The room in 3D sits under the punch item's More: open it. */
async function openMore(page) {
  // Slice 2 fix: More is a row of links in the fold; Room in 3D is one of them.
  const d = page.getByTestId('more-room3d').first();
  if ((await d.count()) && (await d.getAttribute('open')) === null) await d.locator(':scope > summary').click();
  await page.waitForTimeout(300);
}
async function shot(page, name, el) {
  const p = `${OUT[0]}/${name}.png`;
  await (el ?? page).screenshot({ path: p });
  for (const d of OUT.slice(1)) copyFileSync(p, `${d}/${name}.png`);
}
/** How bright an element is drawn, 0 (black) to 1 (white): its screenshot, averaged in the page. */
async function brightness(page, el) {
  const b64 = (await el.screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return sum / (d.length / 4) / 255;
  }, b64);
}
/** A 3-second webm of a moving, coloured scene, made in the page (MediaRecorder), as a phone video stand-in. */
async function makeVideo(page) {
  // Earlier pages stay open, so this one may be in the background, where Chrome throttles animation frames and the
  // recorder gets no frames at all (a 0-byte video). Bring it forward and draw on a timer.
  await page.bringToFront();
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 320;
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.start(200);
    const t0 = performance.now();
    await new Promise((resolve) => {
      const draw = () => {
        const t = (performance.now() - t0) / 1000;
        g.fillStyle = '#d9d4c8';
        g.fillRect(0, 0, 480, 320);
        g.fillStyle = '#8fa3b0';
        g.fillRect(40 + t * 40, 180, 220, 90);
        g.fillStyle = '#96764e';
        g.beginPath();
        g.arc(300 - t * 30, 120, 40, 0, 7);
        g.fill();
        if (t < 3) setTimeout(draw, 40);
        else resolve();
      };
      draw();
    });
    rec.stop();
    await new Promise((r) => (rec.onstop = r));
    const buf = new Uint8Array(await new Blob(parts, { type: 'video/webm' }).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) throw new Error('makeVideo: the recorder produced no bytes');
  return buf;
}

// 1. The seeded sample room on HL-10, pinned at the damp patch, clearly labelled sample.
let page = await open('?mock&reset&view=panel&issue=HL-10&role=qa', { wait: 3500 });
const card = page.getByTestId('room3d');
check((await card.count()) === 1, 'HL-10 shows the Room in 3D card on the raise step');
check((await page.getByTestId('room3d-chip').textContent()) === 'Sample 3D room', 'the seeded room is labelled "Sample 3D room"');
// Folded by default, so the proof (gate and steps) stays first: a still of the room and "Open 3D room".
check((await page.getByTestId('room3d-canvas').count()) === 0 && (await page.locator('[data-testid="room3d-open"] img').count()) === 1, 'the room starts folded: a still and "Open 3D room", no 3D loaded yet');
check(/HL-10 is pinned in the room/.test(await page.getByTestId('room3d-open').innerText()), 'the folded card says the punch item is pinned in the room');
await shot(page, 'room3d-folded', card);
await page.getByTestId('room3d-open').click();
await page.getByTestId('room3d-canvas').first().waitFor();
await page.waitForTimeout(1500);
check((await page.getByTestId('room3d-pin').innerText().catch(() => '')) === 'HL-10', 'the red pin carries the punch item key');
check(/Pinned\. Tap to move it\./.test(await card.innerText()), 'QA sees one short line: tap to move the pin');
await card.scrollIntoViewIfNeeded();
// No shot here: the sample opens as the Dollhouse, so room3d-dollhouse below is this same view.

// 1b. The sample has a RoomPlan-style layout, so it opens as a Dollhouse; Scan is one tap away, the pin in both.
const modeOn = (m) => page.getByTestId(`room3d-mode-${m}`).getAttribute('aria-pressed').catch(() => null);
check((await page.getByTestId('room3d-mode-dollhouse').count()) === 1 && (await page.getByTestId('room3d-mode-scan').count()) === 1, 'the room has a two-option toggle: Dollhouse · Scan');
check((await modeOn('dollhouse')) === 'true', 'Dollhouse is the default when the room has a layout');
check(/9 ft 10 in × 5 ft/.test(await page.getByTestId('room3d-size').innerText().catch(() => '')), 'the dollhouse shows the room size from the layout');
await shot(page, 'room3d-dollhouse', card);
const lightScene = await brightness(page, page.locator('.hl-room3d-view'));
await page.getByTestId('room3d-mode-scan').click();
await page.waitForTimeout(2500);
check((await modeOn('scan')) === 'true' && (await page.getByTestId('room3d-canvas').count()) === 1, 'Scan shows the points instead');
check((await page.getByTestId('room3d-pin').innerText().catch(() => '')) === 'HL-10', 'the pin shows in the Scan view too');
await shot(page, 'room3d-scan', card);
await page.getByTestId('room3d-mode-dollhouse').click();
await page.waitForTimeout(2000);
check((await modeOn('dollhouse')) === 'true' && (await page.getByTestId('room3d-pin').innerText().catch(() => '')) === 'HL-10', 'back to Dollhouse, pin still there');

// 2. A still tap on the room moves the pin and saves it.
const box = await page.locator('.hl-room3d-view canvas').boundingBox();
const before = await page.evaluate(() => document.querySelector('[data-testid="room3d-pin"]')?.getBoundingClientRect().x ?? 0);
let moved = false;
for (const [fx, fy] of [[0.3, 0.7], [0.5, 0.75], [0.4, 0.6], [0.6, 0.5]]) {
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => document.querySelector('[data-testid="room3d-pin"]')?.getBoundingClientRect().x ?? 0);
  if (Math.abs(after - before) > 4) {
    moved = true;
    break;
  }
}
check(moved, 'a tap on the room (dollhouse) moves the pin');
// Reload without ?reset, so the saved mock state comes back.
await page.goto(BASE + '?mock&view=panel&issue=HL-10&role=qa');
await page.waitForTimeout(3500);
await openMore(page);
await page.getByTestId('room3d-open').click();
await page.getByTestId('room3d-canvas').first().waitFor();
await page.waitForTimeout(1500);
const reloaded = await page.evaluate(() => document.querySelector('[data-testid="room3d-pin"]')?.getBoundingClientRect().x ?? 0);
check(moved && Math.abs(reloaded - before) > 4, 'the moved pin is saved (still there after a reload)');

// 3. Upload a 3D file: attached to the work item, labelled "Uploaded 3D file".
await page.getByTestId('room3d-details').locator('summary').click();
await page.getByTestId('room3d-file-input').setInputFiles({ name: 'bath.glb', mimeType: 'model/gltf-binary', buffer: SAMPLE });
await page.waitForFunction(() => document.querySelector('[data-testid="room3d-chip"]')?.textContent === 'Uploaded 3D file', null, { timeout: 15000 }).catch(() => {});
check((await page.getByTestId('room3d-chip').textContent()) === 'Uploaded 3D file', 'an uploaded .glb shows as "Uploaded 3D file"');
check(/bath\.glb/.test(await page.getByTestId('room3d-details').innerText()), 'details show the file name');
check((await page.getByTestId('room3d-pin').count()) === 0, 'a new room starts without a pin');
await page.getByTestId('room3d-file-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a model') });
check(/\.glb or \.ply/.test(await card.innerText()), 'a file that is not .glb or .ply is refused in plain words');

// 4. Scan the room from a video: frames read in the browser, then the mock returns the sample room, labelled sample.
// Close the earlier pages first: their 3D scenes keep the software GPU busy and the recorder below then gets no frames.
for (const c of browser.contexts()) await c.close();
page = await open('?mock&reset&view=panel&issue=HL-3&role=qa', { wait: 3500 });
check((await page.getByTestId('room3d-scan').count()) === 0 && (await page.getByTestId('room3d-upload').count()) === 1, 'with the video route off (the default) an item with no room offers only "Upload 3D file"');
await page.context().close();
// ?scanvideo: the mock's stand-in for a site that turned ROOM_SCAN_VIDEO on.
page = await open('?mock&reset&scanvideo&view=panel&issue=HL-3&role=qa', { wait: 3500 });
check((await page.getByTestId('room3d-scan').count()) === 1 && (await page.getByTestId('room3d-upload').count()) === 1, 'with the video route on, an item with no room offers "Scan the room" and "Upload 3D file"');
await shot(page, 'room3d-empty', page.getByTestId('room3d'));
const video = await makeVideo(page);
await page.getByTestId('room3d-video-input').setInputFiles({ name: 'room.webm', mimeType: 'video/webm', buffer: video });
const sawBusy = await page.getByTestId('room3d-busy').waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
check(sawBusy, 'the card shows progress while it reads frames and builds');
await page.waitForFunction(() => /Building 3D/.test(document.querySelector('[data-testid="room3d-busy"]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
check(/Building 3D, about a minute/.test(await page.getByTestId('room3d').innerText().catch(() => '')), 'then "Building 3D, about a minute"');
await page.getByTestId('room3d-chip').waitFor({ timeout: 30000 }).catch(() => {});
check((await page.getByTestId('room3d-chip').textContent().catch(() => '')) === 'Sample 3D room', 'in mock mode the scan comes back as the labelled sample room, never "from your video"');
check(/24 frames/.test(await page.getByTestId('room3d-details').textContent().catch(() => '')), 'the record keeps the 24 frames sent');

// 5. The contractor looks, but has no buttons and no pin hint.
page = await open('?mock&reset&view=panel&issue=HL-10&role=contractor&company=AquaSeal%20Contractors', { wait: 3500 });
const cText = await page.getByTestId('room3d').textContent().catch(() => '');
check(/Sample 3D room/.test(cText) && !/Tap the room|Pinned/.test(cText) && (await page.getByTestId('room3d-scan').count()) === 0, 'the contractor sees the room but cannot replace it or move the pin');

// 6. Phone width: the card fits.
page = await open('?mock&reset&view=panel&issue=HL-10&role=qa', { w: 390, h: 844, wait: 3500 });
const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
check(wide, 'phone width: no sideways scroll with the 3D card');

// 7. Dark Jira (?theme=dark in mock mode): the room is drawn in the dark scene palette, with its pin and labels.
for (const c of browser.contexts()) await c.close();
page = await open('?mock&reset&view=panel&issue=HL-10&role=qa&theme=dark', { wait: 3500 });
await page.getByTestId('room3d-open').click();
await page.getByTestId('room3d-canvas').first().waitFor();
await page.waitForTimeout(2500);
const darkScene = await brightness(page, page.locator('.hl-room3d-view'));
check((await page.evaluate(() => document.documentElement.dataset.colorMode)) === 'dark' && darkScene < lightScene - 0.15 && darkScene < 0.4, `dark: the 3D room is drawn on the dark scene palette (brightness ${darkScene.toFixed(2)} against ${lightScene.toFixed(2)} in light)`);
check((await page.getByTestId('room3d-pin').innerText().catch(() => '')) === 'HL-10' && (await page.getByTestId('room3d-chip').textContent()) === 'Sample 3D room', 'dark: the pin and the "Sample 3D room" label are still there');
await page.getByTestId('room3d').scrollIntoViewIfNeeded();
await shot(page, 'room3d-dollhouse-dark', page.getByTestId('room3d'));

const relevant = errors.filter((e) => !/WebGL|GPU stall|Automatic fallback to software/i.test(e));
check(relevant.length === 0, `no page errors${relevant.length ? `: ${relevant.slice(0, 3).join(' | ')}` : ''}`);
await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
