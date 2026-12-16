// The VP view, trail graph and thread helpers (static/building/src/vpMath.ts): pure, no browser.
import { describe, expect, it } from 'vitest';
import type { ThreadRow } from '../src/core/vpTypes';
import { barPct, citedLabel, groupThread, projectsLine, stepRun, trailLayout, vpTabPath } from '../static/building/src/vpMath';

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('trail graph layout', () => {
  it('two items give 8 nodes, one dashed edge, first visit on row 0', () => {
    const l = trailLayout([{ issueKey: 'HL-14' }, { issueKey: 'HL-19', comebackOf: 'HL-14' }]);
    expect(l.nodes).toHaveLength(8);
    expect(l.edges.filter((e) => e.dashed)).toEqual([{ from: 'HL-14:1', to: 'HL-19:1', dashed: true }]);
    const first = l.nodes.filter((n) => n.key === 'HL-14');
    expect(first.every((n) => n.y === Math.min(...l.nodes.map((m) => m.y)))).toBe(true);
    expect(l.nodes.every((n) => n.x + n.w <= l.w && n.y + n.h <= l.h)).toBe(true);
  });

  it('one item has no dashed edge, and a comeback of an item not in the chain draws none', () => {
    expect(trailLayout([{ issueKey: 'HL-3' }]).edges.some((e) => e.dashed)).toBe(false);
    expect(trailLayout([{ issueKey: 'HL-30', comebackOf: 'GONE' }]).edges.some((e) => e.dashed)).toBe(false);
  });

  it('12 items: no two nodes overlap', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ issueKey: `HL-${i + 1}`, comebackOf: i ? `HL-${i}` : undefined }));
    const { nodes } = trailLayout(items);
    expect(nodes).toHaveLength(48);
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) expect(overlaps(nodes[i], nodes[j])).toBe(false);
  });

  it('no items: an empty, zero height drawing, never NaN', () => {
    const l = trailLayout([]);
    expect(l.nodes).toEqual([]);
    expect(l.h).toBe(0);
    expect(Number.isFinite(l.w)).toBe(true);
  });
});

const row = (p: Partial<ThreadRow> & { key: string; action: string }): ThreadRow => ({ at: '2026-11-27T15:00:00.000Z', actor: 'Crew lead (contractor)', words: p.action, evidence: {}, ...p });

describe('decision thread groups', () => {
  it('steps one person recorded on one item on one day fold into one line, keeping every row', () => {
    const rows = [
      row({ key: 'HL-19#a', action: 'plan_approved', words: 'Approved the plan', actor: 'Approver' }),
      ...[1, 2, 3, 4].map((n) => row({ key: `HL-19#s${n}`, action: 'stage_verified', seq: n, words: `Recorded step ${n}`, evidence: { photoKey: `p${n}`, crew: n === 2 ? '2 crew, allowance 2' : undefined } })),
      row({ key: 'HL-19#s5', action: 'stage_witness_pending', seq: 5, words: 'Recorded step 5', at: '2026-11-28T16:01:00.000Z', evidence: { reading: '0 psi drop, limit <= 1.5' } }),
      row({ key: 'HL-19#n', action: 'reviewer_notified', words: 'Notified the witness', actor: 'SmartSnagFix', at: '2026-11-28T16:02:00.000Z' }),
    ];
    const g = groupThread(rows, 'America/Chicago');
    expect(g.map((x) => x.words)).toEqual(['Approved the plan', 'Recorded steps 1 to 4', 'Recorded step 5', 'Notified the witness']);
    expect(g.flatMap((x) => x.rows)).toEqual(rows);
    expect(g[1].rows.map((r) => r.evidence.photoKey)).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(g[1].rows[1].evidence.crew).toBe('2 crew, allowance 2');
  });

  it('a step that waits on a decision keeps its own line, so its notice follows it', () => {
    const rows = [
      ...[3, 4].map((n) => row({ key: `HL-3#s${n}`, action: 'stage_verified', seq: n, words: `Recorded step ${n}` })),
      row({ key: 'HL-3#s5', action: 'stage_witness_pending', seq: 5, words: 'Recorded step 5' }),
      row({ key: 'HL-3#s6', action: 'stage_verified', seq: 6, words: 'Recorded step 6' }),
    ];
    expect(groupThread(rows).map((g) => g.words)).toEqual(['Recorded steps 3 and 4', 'Recorded step 5', 'Recorded step 6']);
  });

  it('a different person, item or day starts a new line', () => {
    const rows = [
      row({ key: 'HL-14#1', action: 'stage_verified', seq: 1 }),
      row({ key: 'HL-19#1', action: 'stage_verified', seq: 1 }),
      row({ key: 'HL-19#2', action: 'stage_verified', seq: 2, actor: 'Someone else' }),
      row({ key: 'HL-19#3', action: 'stage_verified', seq: 3, actor: 'Someone else', at: '2026-11-29T15:00:00.000Z' }),
    ];
    expect(groupThread(rows).map((g) => g.rows.length)).toEqual([1, 1, 1, 1]);
    expect(groupThread(rows).map((g) => g.item)).toEqual(['HL-14', 'HL-19', 'HL-19', 'HL-19']);
  });

  it('step numbers in words', () => {
    expect(stepRun([1, 2, 3, 4])).toBe('1 to 4');
    expect(stepRun([1, 2])).toBe('1 and 2');
    expect(stepRun([5, 1, 3])).toBe('1, 3 and 5');
  });
});

describe('VP view words and bars', () => {
  it('a cited number reads with its items', () => {
    expect(citedLabel({ n: 3, text: '3 of 8', sources: ['HL-1', 'HL-8', 'HL-18'] }, 'proven first time')).toBe('3 of 8 proven first time: HL-1, HL-8, HL-18');
    expect(citedLabel({ n: 0, text: 'none closed', sources: [] }, 'proven first time')).toBe('none closed proven first time');
  });

  it('bar widths are 0 for an empty project and never NaN', () => {
    expect(barPct(0, 0)).toBe(0);
    expect(barPct(3, 0)).toBe(0);
    expect(barPct(NaN, 4)).toBe(0);
    expect(barPct(3, 4)).toBe(75);
    expect(barPct(5, 4)).toBe(100);
  });

  it('the project select says how many projects are set up', () => {
    expect(projectsLine(1)).toBe('1 project set up');
    expect(projectsLine(2)).toBe('2 projects set up');
  });

  it('no dash characters in any of these words', () => {
    const words = [citedLabel({ n: 1, text: '$650', sources: ['WO-113 Pay app #1 line 4'] }, 'held'), projectsLine(1), stepRun([1, 2, 3]), ...groupThread([row({ key: 'HL-1#1', action: 'stage_verified', seq: 1 }), row({ key: 'HL-1#2', action: 'stage_verified', seq: 2 }), row({ key: 'HL-1#3', action: 'stage_verified', seq: 3 })]).map((g) => g.words)];
    expect(words.join(' ')).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('the gadget opens the VP tab when Rovo is off', () => {
  it('the global page path from the module localId, with the VP tab and its rules list open', () => {
    expect(vpTabPath('ari:cloud:ecosystem::extension/73a636f3-6033-49a2-9506-a71d123cc880/0d1f2e3c-aaaa-bbbb-cccc-1234567890ab/static/hl-vp-gadget')).toBe('/jira/apps/73a636f3-6033-49a2-9506-a71d123cc880/0d1f2e3c-aaaa-bbbb-cccc-1234567890ab?tab=vp&list=1');
  });
  it('no path from a localId it cannot read', () => {
    expect(vpTabPath(undefined)).toBeUndefined();
    expect(vpTabPath('not-an-ari')).toBeUndefined();
  });
});
