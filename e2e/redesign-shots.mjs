// Screenshots of the redesign in mock mode, at 1440x900, 390x844 and 360x573, light and dark, with the accessibility
// tree beside each screen. Two modes:
//   node e2e/redesign-shots.mjs <baseUrl> <outDir> [issueKey] [unitId]     the tower, a unit and the issue panel
//   node e2e/redesign-shots.mjs --url <url>[,<url>...] <outDir>            any mock URLs, each as it opens
// HL_THEMES=light and HL_W=1440 (comma lists) shoot a subset; CHROME_PATH and HL_GL pick the browser and its GPU flags.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(process.cwd() + '/');
const { chromium } = require('@playwright/test');

const argv = process.argv.slice(2);
const at = argv.indexOf('--url');
const urls = at >= 0 ? argv.splice(at, 2)[1]?.split(',').filter(Boolean) : null;
if (at >= 0 && !urls?.length) {
  console.error('usage: node e2e/redesign-shots.mjs --url <url>[,<url>...] <outDir>');
  process.exit(2);
}
const [base, out, issue = 'HL-10', unit = 'A-14-1401'] = urls ? [null, argv[0]] : argv;
if (!out) {
  console.error('usage: node e2e/redesign-shots.mjs <baseUrl> <outDir> [issueKey] [unitId]');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: (process.env.HL_GL ?? '--use-angle=metal --ignore-gpu-blocklist --enable-gpu').split(' ') });
const sizes = [[1440, 900], [390, 844], [360, 573]];
const errors = [];
/** A file name from a URL's query: "?mock&role=qa&view=panel" gives "role-qa_view-panel". */
const slug = (u) => (new URL(u).search.replace(/^\?/, '').split('&').filter((p) => p && !/^(mock|reset)$/.test(p)).join('_').replace(/=/g, '-').replace(/[^\w.-]+/g, '') || 'home').slice(0, 80);
for (const theme of (process.env.HL_THEMES ?? 'light,dark').split(',')) for (const [w, h] of sizes.filter(([x]) => !process.env.HL_W || process.env.HL_W.split(',').includes(String(x)))) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${theme} ${w}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/unmount|DevTools/i.test(m.text())) errors.push(`${theme} ${w}: ${m.text()}`); });
  const t = `&theme=${theme}`;
  // The picture, and the accessibility tree beside it (roles and names, what a screen reader gets): at 1440 light in
  // the default mode, and for every size and theme in --url mode.
  const shot = async (name, tree = w === 1440 && theme === 'light') => {
    await page.screenshot({ path: `${out}/${name}-${w}x${h}-${theme}.png` });
    if (tree) writeFileSync(`${out}/${name}-${w}x${h}-${theme}.aria.txt`, await page.locator('body').ariaSnapshot().catch((e) => `no snapshot: ${e.message}`));
  };
  if (urls) {
    for (const u of urls) {
      await page.goto(`${u}${t}`);
      await page.waitForTimeout(3500);
      await shot(slug(u), true);
    }
    await ctx.close();
    continue;
  }
  // 1. tower home as QA
  await page.goto(`${base}?mock&role=qa${t}`);
  await page.locator('[data-testid="tower-canvas"]').waitFor({ timeout: 30000 }).catch(() => errors.push(`${theme} ${w}: no tower canvas`));
  await page.waitForTimeout(3500);
  await shot('tower');
  // 2. the per-unit 3D drill, opened by the unit's key as a keyboard user does
  const key = page.locator(`[data-testid="key-${unit}"]`);
  if (await key.waitFor({ state: 'attached', timeout: 25000 }).then(() => true, () => false)) {
    await key.evaluate((e) => e.focus());
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="unit-view"]').waitFor({ timeout: 20000 }).catch(() => errors.push(`${theme} ${w}: no unit view`));
    await page.waitForTimeout(3500);
    const pin = page.locator('[data-testid="unit-view"] [data-testid^="unit-pin-"]').first();
    if (await pin.count()) { await pin.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(2500); }
  } else errors.push(`${theme} ${w}: no key for ${unit}`);
  await shot('unit');
  // 3. the Jira issue panel (the right column frame at 360 wide)
  await page.goto(`${base}?mock&role=qa&view=panel&issue=${issue}${w === 360 ? '&entry=context' : ''}${t}`);
  await page.waitForTimeout(3500);
  await shot('panel');
  await ctx.close();
}
await browser.close();
console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'no console errors');
