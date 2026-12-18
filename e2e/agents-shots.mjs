// Screenshots of the Agents lens (design-research/agents-page/v2/SPEC.md): the lens at rest and lit, the job card, the
// wiring views of Iris and Janus, and How it runs, at 1440x900, 390x844 and 360x573, light and dark, in mock mode.
// Run with the dev server up: node e2e/agents-shots.mjs [outDir]. HL_URL points at another preview.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.HL_URL ?? 'http://127.0.0.1:5173/';
const OUT = process.argv[2] ?? 'agents-shots';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SIZES = (process.env.HL_SIZES ?? '1440x900,390x844,360x573').split(',').map((s) => s.split('x').map(Number));
const THEMES = (process.env.HL_THEMES ?? 'light,dark').split(',');
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** The crew's video of HL-2 step 5 (6 frames and his words), as service calls in the page, the way the phone sends it. */
async function sendVideo(page) {
  await page.waitForFunction(() => !!window.__hlTest, null, { timeout: 20000 });
  return page.evaluate(async () => {
    const api = window.__hlTest;
    const k = 'HL-2';
    await api.call('setActingRole', { role: 'contractor', issueKey: k });
    const photo = async (tag) => {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 240;
      const g = c.getContext('2d');
      const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = `./seed/gauge-${tag}.jpg`; });
      g.drawImage(img, 0, 0, 320, 240);
      return (await api.call('uploadPhoto', { issueKey: k, dataUrl: c.toDataURL('image/jpeg', 0.8) })).data.photoKey;
    };
    const c = (await api.call('getSnagChain', { issueKey: k })).data;
    const st = c.stages.find((s) => s.seq === 5);
    if (st.status === 'open') {
      const p = await photo('c');
      await api.call('recordStage', { issueKey: k, seq: 5, photoKey: p, capturedAt: api.previewNow(), reading: 0.4, doorCode: c.demoDoorCode });
    }
    const frames = [];
    for (const t of ['b', 'd', 'e', 'f', 'h', 'i']) frames.push(await photo(t));
    const r = await api.call('inspectVideo', { issueKey: k, seq: 5, frames, transcript: 'Pumped to 100 psi at 9:27, and it still reads 99 after fifteen minutes.' });
    await api.call('setActingRole', { role: 'qa' });
    return r.ok ? 'sent' : r.error.message;
  });
}

for (const [w, h] of SIZES) {
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const name = (n) => `${OUT}/${n}-${w}x${h}-${theme}.png`;
    const lens = async () => {
      await page.goto(`${BASE}?mock&role=qa&tab=agents&theme=${theme}`, { waitUntil: 'load' });
      await page.getByTestId('agents-sentence').waitFor();
      await page.waitForTimeout(2500);
    };
    await page.goto(`${BASE}?mock&reset&role=qa&tab=agents&theme=${theme}`, { waitUntil: 'load' });
    await page.getByTestId('agents-sentence').waitFor();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: name('1-lens-rest') });
    console.log(w, h, theme, await sendVideo(page));
    await lens();
    await page.locator('[data-testid="agents-chain-A-07-0701"]').focus();
    await page.waitForTimeout(400);
    await page.screenshot({ path: name('2-lens-lit') });
    await page.getByTestId('agents-open').click();
    await page.getByTestId('agent-stamps').waitFor();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: name('3-job-card'), fullPage: w > 1000 });
    await page.getByTestId('agent-stamp-iris').click();
    await page.getByTestId('agent-wire').waitFor();
    await page.waitForTimeout(800);
    await page.screenshot({ path: name('4-wiring-iris'), fullPage: w > 1000 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="agents-chain-A-12-1204"]').click();
    await page.getByTestId('agent-stamp-janus').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: name('5-wiring-janus'), fullPage: w > 1000 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.getByTestId('agents-how').click();
    await page.getByTestId('agents-how-view').waitFor();
    await page.waitForTimeout(500);
    await page.screenshot({ path: name('6-how-it-runs'), fullPage: w > 1000 });
    await ctx.close();
  }
}
await browser.close();
