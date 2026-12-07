// Every Rovo action must be reachable: an action that no agent lists is invisible in chat ("not available").
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const m = parse(readFileSync('manifest.yml', 'utf8')).modules;
const actions: string[] = m.action.map((a: { key: string }) => a.key);
const listed = new Set<string>(m['rovo:agent'].flatMap((a: { actions?: string[] }) => a.actions ?? []));

describe('manifest', () => {
  it('every action is on the agent, and every listed action exists', () => {
    expect(actions.filter((k) => !listed.has(k))).toEqual([]);
    expect([...listed].filter((k) => !actions.includes(k))).toEqual([]);
  });
});
