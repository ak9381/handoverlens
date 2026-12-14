import { describe, expect, it } from 'vitest';
import { makeService, photo } from './helpers';
import { appendStepToPage, parseProcedurePage } from '../src/core/procedure';
import { sampledForHeadcount } from '../src/core/proof';
import { groupComebacks } from '../src/core/comebacks';
import type { Role } from '../src/core/types';

const me = { accountId: 'akash' };
const SEAL = { name: 'Seal the shower wall joint with backer rod and sealant, then flood test', trade: 'Waterproofing', kind: 'work' as const, required: true, beforeClosing: true, witness: false, evidence: 'Photos of the backer rod, the tooled sealant and the flood test at the joint', limit: null };

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role) => expect((await ctx.svc.setActingRole(me, { role })).ok).toBe(true);
  const pageId = (await ctx.store.getSettings()).procedurePageIds!['MS-WP-03'];
  return { ...ctx, as, pageId };
}

describe('spike: a new procedure version through the Confluence port', () => {
  it('adds a step at the end, keeps the rest of the page, and the parser reads the new step', () => {
    const page = '<h2>Properties</h2><table><tbody><tr><th>Procedure ID</th><td>X-1</td></tr><tr><th>Discipline</th><td>plumbing</td></tr><tr><th>Defect types</th><td>leak</td></tr><tr><th>Version</th><td>1</td></tr></tbody></table>' +
      '<table><tbody><tr><th>Step</th><th>Name</th><th>Trade</th><th>Kind</th><th>Required</th><th>Before closing</th><th>Witness</th><th>Evidence</th><th>Limit</th><th>Crew allowance</th></tr>' +
      '<tr><td>1</td><td>Open</td><td>P</td><td>work</td><td>yes</td><td>no</td><td>no</td><td>photo</td><td></td><td>2</td></tr>' +
      '<tr><td>2</td><td>Close</td><td>P</td><td>work</td><td>yes</td><td>no</td><td>no</td><td>photo</td><td></td><td>1</td></tr></tbody></table><p>tail</p>';
    const r = appendStepToPage(page, SEAL);
    if (!r.ok) throw new Error(r.error);
    expect(r.storage).toContain('<p>tail</p>');
    expect(r.stepNo).toBe(3);
    const parsed = parseProcedurePage(r.storage, { pageId: 'p', title: 't', version: 2, url: '' });
    expect(parsed.ok && parsed.procedure.steps.map((s) => s.name)).toEqual(['Open', 'Close', SEAL.name]);
    expect(parsed.ok && parsed.procedure.steps[1].crewMax).toBe(1);
    expect(parsed.ok && parsed.procedure.steps[2].crewMax).toBeUndefined();
    expect(appendStepToPage('<p>no tables</p>', SEAL).ok).toBe(false);
  });

  it('a new item gets the new step and the gate refuses Done without it; old items keep their version', async () => {
    const { svc, store, confluence, pageId, as } = await setup();
    const before = await svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(before.ok && before.data.stages).toHaveLength(8);
    const page = (await confluence.getPage(pageId))!;
    const v = page.version;
    const next = appendStepToPage(page.body, SEAL);
    if (!next.ok) throw new Error(next.error);
    // What approval does: keep the old version for plans that pinned it, then write the page through the port.
    await svc.pinProcedureVersion(pageId);
    await confluence.updatePage(pageId, page.title, next.storage);
    expect((await confluence.getPage(pageId))!.version).toBe(v + 1);
    const live = await svc.getProcedure({ pageId });
    expect(live.ok && live.data.procedure.steps[8].name).toBe(SEAL.name);
    expect(live.ok && live.data.procedure.version).toBe(v + 1);

    // Old item: still 8 steps, same gate words.
    const old = await svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(old.ok && old.data.stages).toHaveLength(8);
    expect(old.ok && old.data.gate.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");

    // New item: 9 steps, and a plan without the new step is refused.
    await as('qa');
    const created = await svc.createSnag(me, { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath' });
    if (!created.ok) throw new Error(JSON.stringify(created));
    const key = created.data.issueKey;
    const plan = await store.getPlan(key);
    expect(plan?.pageVersion).toBe(String(v + 1));
    expect(plan?.stages).toHaveLength(9);
    const skip = await svc.saveProposal(me, { issueKey: key, pageId, stepIds: '1,2,3,4,5,6,7,8', causeClass: 'workmanship', causeNote: 'x' });
    expect(!skip.ok && skip.error.message).toContain('MS-WP-03#9');
    // Cause, approval, then all eight old steps recorded and witnessed: Done is refused on the new step 9.
    await as('contractor');
    expect((await svc.recordRca(me, { issueKey: key, method: 'moisture reading', causeClass: 'workmanship', note: 'Joint failed', photoKey: await photo(svc, me, key, 'rca') })).ok).toBe(true);
    await as('qa');
    expect((await svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true })).ok).toBe(true);
    await as('approver');
    expect((await svc.reviewPlan(me, { issueKey: key, decision: 'approve', demoOverride: true })).ok).toBe(true);
    await as('contractor');
    for (let seq = 1; seq <= 8; seq++) expect((await svc.recordStage(me, { issueKey: key, seq, photoKey: await photo(svc, me, key, `s${seq}`), reading: ({ 5: 0, 7: 0.02 } as Record<number, number>)[seq], crew: 2, materialQty: 1 })).ok).toBe(true);
    await as('witness');
    for (const seq of [5, 7]) expect((await svc.witnessStage(me, { issueKey: key, seq, decision: 'witnessed', demoOverride: true })).ok).toBe(true);
    for (const seq of [2, 6, 8]) if (sampledForHeadcount(key, seq)) expect((await svc.confirmCrew(me, { issueKey: key, seq, crewSeen: 2, demoOverride: true })).ok).toBe(true);
    const gate = await svc.validateClose(key);
    expect(gate.result).toBe(false);
    const chain = await svc.getSnagChain(me, { issueKey: key });
    expect(chain.ok && chain.data.gate.missing).toEqual([expect.objectContaining({ code: 'STEP_NOT_RECORDED', stepId: 'MS-WP-03#9', name: SEAL.name })]);
  });
});

describe('grouping rule', () => {
  const at = (d: number) => new Date(Date.parse('2026-12-14T00:00:00Z') - d * 86_400_000).toISOString();
  const cb = (issueKey: string, stepId: string, days = 5, procedureId = stepId.split('#')[0]) => ({ issueKey, procedureId, stepId, raisedAt: at(days) });
  it('3 comebacks on one failed step are a common cause; the rest are outliers', () => {
    const g = groupComebacks([cb('HL-1', 'P#8'), cb('HL-2', 'P#3'), cb('HL-3', 'P#8'), cb('HL-4', 'P#8'), cb('HL-5', 'Q#5')], '2026-12-14T00:00:00Z');
    expect(g.map((x) => [x.procedureId, x.stepId, x.items.map((i) => i.issueKey), x.common])).toEqual([
      ['P', 'P#8', ['HL-1', 'HL-3', 'HL-4'], true],
      ['P', 'P#3', ['HL-2'], false],
      ['Q', 'Q#5', ['HL-5'], false],
    ]);
  });
  it('comebacks older than 90 days do not count, so 2 left is no common cause', () => {
    const g = groupComebacks([cb('HL-1', 'P#8'), cb('HL-2', 'P#8', 91), cb('HL-3', 'P#8')], '2026-12-14T00:00:00Z');
    expect(g).toEqual([expect.objectContaining({ stepId: 'P#8', common: false })]);
    expect(g[0].items).toHaveLength(2);
  });
});
