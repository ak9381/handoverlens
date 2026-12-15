// Audit 15 Dec, finding 8: one GitHub Actions workflow runs the pre-deploy checks on every push, with no secrets.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

describe('CI workflow', () => {
  it('runs the secrets scan, typechecks, tests, evals, the WhatsApp worker tests and the UI build, and uses no secret', () => {
    expect(existsSync('.github/workflows/ci.yml')).toBe(true);
    const raw = readFileSync('.github/workflows/ci.yml', 'utf8');
    const wf = parse(raw);
    const runs = Object.values(wf.jobs).flatMap((j: any) => j.steps.map((s: any) => s.run ?? '')).join('\n');
    for (const cmd of ['scripts/check-secrets.sh --all', 'npm run typecheck', 'npm test', 'npm run evals', 'npm --prefix whatsapp-worker test', 'npm run build:ui']) expect(runs).toContain(cmd);
    expect(raw).not.toMatch(/\$\{\{\s*secrets\./);
    expect(wf.permissions).toEqual({ contents: 'read' });
  });
});
