// Quick screenshot helper: node scripts/shot.mjs <url-query> <out.png> [waitMs] [w] [h]
import { chromium } from '@playwright/test';
const [q = '', out = '/tmp/shot.png', wait = '6000', w = '1440', h = '900'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(`http://127.0.0.1:5173/${q}`);
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
console.log(logs.filter((l) => !l.includes('Download the React DevTools')).slice(0, 15).join('\n'));
await browser.close();
