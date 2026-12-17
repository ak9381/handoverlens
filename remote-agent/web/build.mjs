// Builds the public web app into public/ (wrangler.toml [build] runs it before `wrangler dev` and `wrangler deploy`):
// app.ts bundled to public/app.js, and the hand model copied from the Android app's assets (one copy in git).
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
await build({ entryPoints: [join(here, 'app.ts')], outfile: join(pub, 'app.js'), bundle: true, format: 'esm', target: ['safari15', 'chrome100'], minify: true, legalComments: 'none', logLevel: 'warning' });
mkdirSync(join(pub, 'mediapipe'), { recursive: true });
copyFileSync(join(here, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'hand_landmarker.task'), join(pub, 'mediapipe', 'hand_landmarker.task'));
