// Offline manifest validation with the Forge CLI's own validators (forge lint needs a registered app).
const path = require('path');
const cli = process.env.FORGE_CLI_DIR || '/home/box/.local/lib/node_modules/@forge/cli';
const { FullValidationProcessor } = require(path.join(cli, 'node_modules/@forge/manifest'));
(async () => {
  const p = new FullValidationProcessor({ deprecatedRuntimes: [] });
  const res = await p.process(path.resolve(__dirname, '..', 'manifest.yml'));
  const errs = res.errors || [];
  for (const e of errs) console.log(`${e.level || 'error'}: ${e.message}${e.reference ? ` (${e.reference})` : ''}`);
  console.log(res.success ? 'manifest: valid' : `manifest: ${errs.length} problem(s)`);
  process.exit(res.success ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
