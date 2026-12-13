import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Mock mode routes any call name to the service, so a UI call with no live resolver passes every e2e check and
// fails only on a real site (found live: the Contractors card). This test closes that gap.
const MOCK_ONLY = new Set(['findProcedure', 'getProcedure', 'saveProposal', 'proposeLayouts', 'proposeTriageChange']);

describe('every UI call has a live resolver', () => {
  it('matches call(...) names in the UI against resolver.define(...) in src/index.ts', () => {
    const dir = join(__dirname, '../static/building/src');
    const ui = new Set<string>();
    for (const f of readdirSync(dir).filter((x) => /\.tsx?$/.test(x))) {
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\bcall(?:<[^>]*>)?\('([a-zA-Z]+)'/g)) ui.add(m[1]);
    }
    const index = readFileSync(join(__dirname, '../src/index.ts'), 'utf8');
    const defined = new Set([...index.matchAll(/resolver\.define\('([a-zA-Z]+)'/g)].map((m) => m[1]));
    const missing = [...ui].filter((n) => !defined.has(n) && !MOCK_ONLY.has(n)).sort();
    expect(missing).toEqual([]);
  });
});
