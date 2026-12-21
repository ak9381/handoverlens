// The public web app end to end against `wrangler dev` (remote-agent): ZIP, camera, point and speak with Chrome's
// fake camera (no hand in it, so the tap fallback), the pin, the photo read (mocked /public/look, 3 rounds), the
// warranty, the builder, and the fixers from the Worker's own /public/fixers with the fictional DemoDev directory.
// At 390x844 and 360x573, light and dark: no console errors and no sideways scroll on any screen.
// Run: (cd remote-agent && npx wrangler dev --port 8799) then node e2e/public-web.mjs [shots dir]
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL = process.env.SSF_URL ?? 'http://127.0.0.1:8799/';
const SHOTS = process.argv[2] ?? 'e2e/.shots/public-web';
mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

// The fake camera shows a fictional sample photo (a damp patch) when ffmpeg is here; else Chrome's test pattern.
const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const sample = 'static/building/public/seed/damp-e.jpg';
try {
  const mj = join(mkdtempSync(join(tmpdir(), 'ssf-cam-')), 'cam.mjpeg');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', sample, '-t', '2', '-r', '10', '-vf', 'scale=640:480', '-q:v', '4', '-f', 'mjpeg', mj]);
  if (existsSync(mj)) args.push(`--use-file-for-fake-video-capture=${mj}`);
} catch { /* the test pattern */ }

const READ1 = { label: 'What we see (a suggestion)', seen: 'A brown water stain on the ceiling, about a foot across, near the light fitting.', trade: 'plumber', tradeLabel: 'plumber', hazard: 'water', safety: 'Make it safe first. Turn off the water at the main valve.', round: 1, question: 'Is it still dripping?', choices: ['Yes', 'No', 'Not sure'] };
const READ2 = { ...READ1, round: 2, question: 'Is the stain soft when you press it?' };
const READ3 = { ...READ1, round: 3, question: undefined, choices: undefined };

/** Width and height from a JPEG's frame header. */
function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + len;
  }
}

const browser = await chromium.launch({ args });
for (const [w, h] of [[390, 844], [360, 573]]) {
  for (const scheme of ['light', 'dark']) {
    const tag = `${w}x${h}-${scheme}`;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['camera', 'microphone'] });
    const page = await ctx.newPage();
    const errors = [];
    let induced = false; // the 429 and the dropped connection below log their own network lines
    page.on('console', (m) => { if (m.type() === 'error' && !(induced && /Failed to load resource|ERR_FAILED/.test(m.text()))) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const bytes = new Map();
    page.on('response', async (r) => { try { bytes.set(new globalThis.URL(r.url()).pathname, (await r.body()).length); } catch { /* redirects */ } });
    const asks = [];
    const fail = []; // 'capped' answers 429 as the Worker does, 'offline' drops the connection
    await page.route('**/public/look', async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}');
      const f = fail.shift();
      if (f === 'offline') return route.abort('failed');
      if (f === 'capped') return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'The photo read is used up for today.' }) });
      asks.push(body);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([READ1, READ2, READ3][body.round - 1]) });
    });
    const noSideways = async (where) => check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tag} ${where}: no sideways scroll`);
    const shot = (name) => page.screenshot({ path: join(SHOTS, `${tag}-${name}.png`) });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    const first = [...bytes.entries()];
    check(!first.some(([p]) => p.startsWith('/mediapipe/')), `${tag} the ZIP screen loads no model or WASM`);
    if (w === 390 && scheme === 'light') console.log(`first load: ${first.reduce((n, [, b]) => n + b, 0)} bytes (${first.map(([p, b]) => `${p} ${b}`).join(', ')})`);
    await noSideways('start');
    await shot('1-zip');
    await page.getByTestId('zip-save').click();
    check(await page.getByText('Type the 5 digits of your ZIP code, like 78701.').isVisible(), `${tag} a blank ZIP is refused with the reason`);
    await page.fill('#zip', '78701');
    await page.getByTestId('zip-save').click();

    // Camera: the model loads now, and the fake camera has no hand, so the tap fallback.
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
    await page.waitForFunction(() => document.documentElement.dataset.hands, null, { timeout: 60000 });
    const handsState = await page.evaluate(() => document.documentElement.dataset.hands);
    check(handsState === 'ready', `${tag} the hand finder loaded (${handsState})`);
    if (w === 390 && scheme === 'light') console.log(`hand finder: ${['/mediapipe/vision_bundle.mjs', '/mediapipe/vision_wasm_internal.js', '/mediapipe/vision_wasm_internal.wasm', '/mediapipe/hand_landmarker.task'].map((p) => `${p} ${bytes.get(p)}`).join(', ')}`);
    await noSideways('camera');
    await shot('2-camera');
    const sh = page.getByTestId('shutter');
    const box = await sh.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1600);
    await page.mouse.up(); // held past 0.6 s: letting go stops it
    await page.waitForSelector('[data-testid="photo"]', { timeout: 15000 });
    check(await page.evaluate(() => document.documentElement.dataset.hands) === 'ready', `${tag} the hand finder ran on every sampled frame`);
    check(await page.getByText('The app did not see a pointing finger, so tap where the problem is.').isVisible(), `${tag} no finger: the Android sentence`);
    check(await page.getByTestId('look').evaluate((b) => b.getBoundingClientRect().bottom <= window.innerHeight), `${tag} Look at it is on the first screen`);
    check(await page.getByText('Look at it sends the photo, your words and your ZIP for the read. Nothing is kept.').isVisible(), `${tag} the photo is said to be sent for the read`);
    await page.getByTestId('look').click();
    check(await page.getByText('Tap the photo where the problem is.').first().isVisible() && asks.length === 0, `${tag} Look at it waits for the tap`);
    const img = await page.locator('[data-testid="photo"] img').boundingBox();
    await page.mouse.click(img.x + img.width * 0.4, img.y + img.height * 0.35);
    await page.fill('#words', 'Water stain on the ceiling under the bathroom');
    await noSideways('words');
    await shot('3-pin');
    if (w === 390 && scheme === 'light') {
      induced = true;
      fail.push('capped');
      await page.getByTestId('look').click();
      await page.getByText('The photo read is used up for today.').waitFor();
      check(await page.getByTestId('no-read').isVisible(), `${tag} capped: the reason and a way on to the fixers`);
      await shot('3b-capped');
      fail.push('offline');
      await page.getByTestId('look').click();
      await page.getByText('No connection, so try again.').waitFor();
      check(await page.locator('#words').inputValue() === 'Water stain on the ceiling under the bathroom', `${tag} offline: the reason, and the words are kept`);
      await shot('3c-offline');
    }
    await page.getByTestId('look').click();
    await page.waitForSelector('[data-testid="seen"]');
    const a1 = asks[0];
    const jpg = Buffer.from(String(a1.image).replace('data:image/jpeg;base64,', ''), 'base64');
    const size = jpegSize(jpg);
    check(a1.round === 1 && a1.zip === '78701' && Math.abs(a1.pin.x - 0.4) < 0.03 && Math.abs(a1.pin.y - 0.35) < 0.03, `${tag} round 1 sends the pin where it was tapped`);
    check(jpg[0] === 0xff && jpg[1] === 0xd8 && size && Math.max(size.w, size.h) <= 768 && String(a1.image).length <= 200000 && !jpg.includes(Buffer.from('Exif')), `${tag} the photo is a fresh JPEG, ${size?.w}x${size?.h}, ${jpg.length} bytes, no EXIF`);
    check(await page.getByText('What we see (a suggestion): A brown water stain').isVisible() && await page.getByText('Make it safe first. Turn off the water at the main valve.').isVisible(), `${tag} the read is labelled a suggestion, with the safety line`);
    await noSideways('read');
    await shot('4-read');
    await page.getByRole('button', { name: 'Answer: Yes' }).click();
    await page.waitForFunction(() => !document.body.textContent.includes('Is it still dripping?'));
    check(asks[1]?.round === 2 && asks[1].answers?.[0]?.a === 'Yes' && asks[1].seen === READ1.seen && !('image' in asks[1]), `${tag} round 2 carries the answer and the first reading, no photo`);
    await page.getByText(READ2.question).waitFor();
    if (scheme === 'dark') {
      induced = true;
      fail.push('offline');
      await page.fill('#answer', 'It is soft near the light');
      await page.getByRole('button', { name: 'Send my answer' }).click();
      await page.getByText('No connection, so try again.').waitFor();
      check(await page.locator('#answer').inputValue() === 'It is soft near the light', `${tag} a failed round keeps the typed answer`);
      await page.getByRole('button', { name: 'Send my answer' }).click();
    } else {
      await page.fill('#answer', 'It is soft near the light');
      await page.getByRole('button', { name: 'Send my answer' }).click();
    }
    await page.waitForFunction((q) => !document.body.textContent.includes(q), READ2.question);
    const a3 = asks[asks.length - 1];
    check(a3?.round === 3 && a3.answers?.length === 2 && a3.answers[1].a === 'It is soft near the light' && a3.answers[1].q === READ2.question, `${tag} round 3 carries both answers, and asks nothing more`);
    await shot('4c-read-final');
    await page.getByTestId('find').click();
    await noSideways('warranty');
    await shot('5-warranty');
    if (scheme === 'light') {
      // A builder near the ZIP published its help center with the directory push: the report form, and the join form.
      const BUILDER = { name: 'DemoDev', reportUrl: 'https://demodev.atlassian.net/servicedesk/customer/portal/14/create/321', joinUrl: 'https://demodev.atlassian.net/servicedesk/customer/portal/14/create/330' };
      await page.route('**/public/fixers?*', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), builders: [BUILDER] } });
      });
      await page.getByRole('button', { name: 'Yes', exact: true }).click();
      await page.waitForSelector('[data-testid="builder-report"]', { timeout: 15000 });
      const href = new URL(await page.getByTestId('builder-report').getAttribute('href'));
      check(`${href.origin}${href.pathname}` === BUILDER.reportUrl && (await page.getByTestId('builder-report').textContent()) === 'Report it to DemoDev', `${tag} the builder's own report form, not a blank mail`);
      // Lane I, A8: the form opens with the words filled in, and the photo stays here to attach.
      check(/stain|wall|ceiling|water|light/i.test(href.searchParams.get('description') ?? '') && !!href.searchParams.get('summary'), `${tag} the builder's form opens with the words filled in (${href.searchParams.get('summary')})`);
      check((await page.getByTestId('builder-photo-save').getAttribute('download')) === 'problem.jpg' && /attach this photo/.test(await page.getByTestId('builder-photo').textContent()), `${tag} the photo stays as a thumbnail with attach this photo`);
      await noSideways('builder');
      await shot('6-builder');
      if (process.env.SSF_AFTER && w === 390) await page.screenshot({ path: join(process.env.SSF_AFTER, 'F-E6-builder.png') });
      await page.getByRole('button', { name: /See fixers near 78701 anyway/ }).click();
    } else await page.getByRole('button', { name: 'No', exact: true }).click();
    await page.waitForSelector('[data-testid="fixers"] li', { timeout: 15000 });
    const rows = await page.locator('[data-testid="fixers"] li').count();
    const tel = await page.locator('a[href^="tel:"]').first().getAttribute('href');
    check(rows > 0 && /^tel:\d{10}$/.test(tel ?? '') && (await page.getByText(/Fictional/).count()) === 0, `${tag} ${rows} fixers near 78701 with Call (${tel})`);
    check((await page.getByTestId('join-fixer').count()) === 0, `${tag} fixers found: no Join as a fixer`);
    // Lane I, A7: the same ring picture as the app, numbered as the rows; one trade word.
    check((await page.locator('[data-testid="fixer-rings"] .dot').count()) === rows && (await page.locator('[data-testid="fixers"] .no').count()) === rows, `${tag} the fixers are drawn on the distance rings, numbered as the list`);
    await noSideways('fixers');
    await shot('7-fixers');

    // The plain photo path for old phones: a file from the phone's camera, then a tap; then no read, so a trade.
    if (w === 360 && scheme === 'light') {
      await page.getByTestId('again').click();
      await page.waitForSelector('[data-testid="pick"]', { state: 'attached' });
      await page.setInputFiles('[data-testid="pick"]', sample);
      await page.waitForSelector('[data-testid="photo"]');
      check(await page.getByText('Tap the photo where the problem is.').first().isVisible(), `${tag} a picked photo asks for a tap`);
      await shot('8-picked');
      const pim = await page.locator('[data-testid="photo"] img').boundingBox();
      await page.mouse.click(pim.x + pim.width / 2, pim.y + pim.height / 2);
      await page.fill('#words', 'Wet floor by the tub');
      induced = true;
      fail.push('capped');
      await page.getByTestId('look').click();
      await page.getByTestId('no-read').click();
      await shot('9-trade');
      await page.getByRole('button', { name: 'Plumber', exact: true }).click();
      await page.getByRole('button', { name: 'Not sure', exact: true }).click();
      await page.waitForSelector('[data-testid="fixers"] li', { timeout: 15000 });
      check(await page.locator('[data-testid="fixers"] li').count() > 0, `${tag} with no read, the picked trade lists fixers`);
    }
    check(errors.length === 0, `${tag} no console errors${errors.length ? ': ' + errors.join(' | ').slice(0, 400) : ''}`);
    await ctx.close();
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
