import { describe, expect, it } from 'vitest';
import { makeService, passVideoCheck, photo } from './helpers';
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
    // The shared escape (src/core/html.ts): a quote in a step's words is escaped and reads back as written.
    const quoted = appendStepToPage(page, { ...SEAL, name: 'Seal the "wet wall" joint & flood test' });
    if (!quoted.ok) throw new Error(quoted.error);
    expect(quoted.storage).toContain('Seal the &quot;wet wall&quot; joint &amp; flood test');
    const back = parseProcedurePage(quoted.storage, { pageId: 'p', title: 't', version: 2, url: '' });
    expect(back.ok && back.procedure.steps[2].name).toBe('Seal the "wet wall" joint & flood test');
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
    for (let seq = 1; seq <= 8; seq++) {
      expect((await svc.recordStage(me, { issueKey: key, seq, photoKey: await photo(svc, me, key, `s${seq}`), reading: ({ 5: 0, 7: 0.02 } as Record<number, number>)[seq], crew: 2, materialQty: 1 })).ok).toBe(true);
      if (seq === 5 || seq === 7) await passVideoCheck(svc, me, key, seq, { crewSeen: 2 });
    }
    await as('qa');
    for (const seq of [2, 6, 8]) if (sampledForHeadcount(key, seq)) expect((await svc.confirmCrew(me, { issueKey: key, seq, crewSeen: 2, demoOverride: true })).ok).toBe(true);
    const gate = await svc.validateClose(key);
    expect(gate.result).toBe(false);
    const chain = await svc.getSnagChain(me, { issueKey: key });
    expect(chain.ok && chain.data.gate.missing).toEqual([expect.objectContaining({ code: 'STEP_NOT_RECORDED', stepId: 'MS-WP-03#9', name: SEAL.name })]);
  });
});

const WORDS = { procedureId: 'MS-WP-03', stepName: SEAL.name, evidence: SEAL.evidence, comebackKeys: 'HL-19, HL-23, HL-24', reading: 'All three came back at the shower wall joint after retiling: the grout cracked where tile meets the tub.' };

describe('seeded comebacks (fictional)', () => {
  it('MS-WP-03: 3 at step 8 share a cause, one decoy at step 3; MS-EL-02: no common cause', async () => {
    const { svc, as } = await setup();
    await as('qa');
    const r = await svc.comebackPatterns(me, {});
    if (!r.ok) throw new Error(JSON.stringify(r));
    const wp = r.data.procedures.find((p) => p.procedureId === 'MS-WP-03')!;
    expect(wp.verdict).toBe('Common cause found');
    expect(wp.groups.map((g) => [g.stepNo, g.common, g.comebacks.map((c) => c.issueKey)])).toEqual([[8, true, ['HL-19', 'HL-23', 'HL-24']], [3, false, ['HL-25']]]);
    expect(wp.groups[0].stepName).toBe('Lay the mortar bed, retile, grout, photograph the finished area');
    expect(wp.groups[0].citation).toMatch(/^\[DemoDev MS-WP-03 Bathroom waterproofing repair, step 8\]\(https:/);
    expect(wp.groups[0].comebacks[0]).toMatchObject({ issueKey: 'HL-19', comebackOf: 'HL-14', unit: 'Unit 1302', unitType: 'Type A', room: 'Bath', photo: './seed/comeback-joint-1.jpg' });
    expect(wp.groups[0].comebacks[0].ownerWords).toContain('shower wall joint');
    const el = r.data.procedures.find((p) => p.procedureId === 'MS-EL-02')!;
    expect(el.verdict).toBe('No common cause found');
    expect(el.groups.map((g) => [g.stepNo, g.comebacks.length, g.common])).toEqual([[5, 1, false]]);
    expect(r.data.fictional).toBe(true);
    const one = await svc.comebackPatterns(me, { procedure: 'ms-el-02' });
    expect(one.ok && one.data.procedures.map((p) => p.procedureId)).toEqual(['MS-EL-02']);
  });

  it('a contractor or a stranger cannot read them', async () => {
    const { svc, as } = await setup();
    await as('contractor');
    expect((await svc.comebackPatterns(me, {})).ok).toBe(false);
  });
});

describe('propose a procedure change', () => {
  it('saves a draft only, proposer from the caller, citing each comeback', async () => {
    const { svc, as, confluence, pageId, store } = await setup();
    const v = (await confluence.getPage(pageId))!.version;
    await as('qa');
    const r = await svc.proposeProcedureChange(me, WORDS);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toMatchObject({ status: 'draft', procedureId: 'MS-WP-03', stepNo: 9, comebacks: ['HL-19', 'HL-23', 'HL-24'] });
    expect((await confluence.getPage(pageId))!.version).toBe(v);
    const list = await svc.getProcedureChanges(me);
    expect(list.ok && list.data.changes[0]).toMatchObject({ status: 'draft', proposedBy: 'akash:qa', failedStepId: 'MS-WP-03#8', step: { name: SEAL.name, required: true, beforeClosing: true } });
    expect((await store.listAudit('HL-23')).some((a) => a.action === 'procedure_change_proposed')).toBe(true);
    const again = await svc.proposeProcedureChange(me, WORDS);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE');
  });

  it('a decoy, a missing comeback, no common cause, bad wording and a contractor are refused; nothing is saved', async () => {
    const { svc, as } = await setup();
    await as('qa');
    const decoy = await svc.proposeProcedureChange(me, { ...WORDS, comebackKeys: 'HL-19,HL-23,HL-24,HL-25' });
    expect(!decoy.ok && decoy.error.message).toContain('HL-25');
    const part = await svc.proposeProcedureChange(me, { ...WORDS, comebackKeys: 'HL-19,HL-23' });
    expect(!part.ok && part.error.message).toContain('HL-24');
    const none = await svc.proposeProcedureChange(me, { ...WORDS, procedureId: 'MS-EL-02', comebackKeys: 'HL-26' });
    expect(!none.ok && none.error.message).toContain('No common cause found');
    expect((await svc.proposeProcedureChange(me, { ...WORDS, stepName: 'x' })).ok).toBe(false);
    expect((await svc.proposeProcedureChange(me, { ...WORDS, reading: '' })).ok).toBe(false);
    await as('contractor');
    expect(((await svc.proposeProcedureChange(me, WORDS)) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ROLE');
    await as('qa');
    expect((await svc.getProcedureChanges(me)).ok && ((await svc.getProcedureChanges(me)) as { data: { changes: unknown[] } }).data.changes).toEqual([]);
  });
});

describe('approve or reject a procedure change', () => {
  it('the proposer cannot approve; a different approver writes v+1 and the gate enforces it', async () => {
    const { svc, as, confluence, pageId, store } = await setup();
    const v = (await confluence.getPage(pageId))!.version;
    await as('qa');
    const d = await svc.proposeProcedureChange(me, WORDS);
    if (!d.ok) throw new Error(JSON.stringify(d));
    expect(((await svc.decideProcedureChange(me, { id: d.data.id, decision: 'approve' })) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ROLE');
    await as('approver');
    const self = await svc.decideProcedureChange(me, { id: d.data.id, decision: 'approve' });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    expect((await confluence.getPage(pageId))!.version).toBe(v);
    const other = { accountId: 'meera-real' };
    await svc.setActingRole(other, { role: 'approver' });
    const ok = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' });
    if (!ok.ok) throw new Error(JSON.stringify(ok));
    expect(ok.data).toMatchObject({ status: 'approved', version: v + 1 });
    expect((await confluence.getPage(pageId))!.body).toContain(SEAL.name);
    // Old item unchanged; a new one has the step, marked as added after 3 comebacks.
    const old = await svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(old.ok && old.data.stages).toHaveLength(8);
    await as('qa');
    const c = await svc.createSnag(me, { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const chain = await svc.getSnagChain(me, { issueKey: c.data.issueKey });
    const last = chain.ok ? chain.data.stages[8] : undefined;
    expect(last).toMatchObject({ stepId: 'MS-WP-03#9', addedAfter: 3 });
    expect(chain.ok && chain.data.stages[7]).not.toHaveProperty('addedAfter');
    expect((await store.listAudit('HL-19')).some((a) => a.action === 'procedure_changed')).toBe(true);
    // Reset puts the page back and forgets the change; the demo's own draft waits again, proposed by the seed QA.
    expect((await svc.resetDemo(me)).ok).toBe(true);
    expect((await confluence.getPage(pageId))!.body).not.toContain(SEAL.name);
    const after = (await svc.getProcedureChanges(me)) as { data: { changes: { status: string; proposedBy: string; procedureId: string }[] } };
    expect(after.data.changes).toEqual([expect.objectContaining({ status: 'draft', procedureId: 'MS-WP-03', proposedBy: 'demo:priya:qa' })]);
  });

  it('after Reset, the operator approves the demo draft as approver with no refusal and no override (review 4 #4)', async () => {
    const { svc, as, confluence, pageId } = await setup();
    expect((await svc.resetDemo(me)).ok).toBe(true);
    const v = (await confluence.getPage(pageId))!.version;
    const [draft] = ((await svc.getProcedureChanges(me)) as { data: { changes: { id: string }[] } }).data.changes;
    await as('approver');
    const r = await svc.decideProcedureChange(me, { id: draft.id, decision: 'approve' });
    expect(r).toMatchObject({ ok: true, data: { status: 'approved', version: v + 1 } });
  });

  it('a draft saved while the approver approves is kept', async () => {
    const { svc, as, confluence, store } = await setup();
    await as('qa');
    const d = await svc.proposeProcedureChange(me, WORDS);
    if (!d.ok) throw new Error(JSON.stringify(d));
    const other = { accountId: 'meera-real' };
    await svc.setActingRole(other, { role: 'approver' });
    // Another draft lands while the approval writes the page.
    const write = confluence.updatePage.bind(confluence);
    confluence.updatePage = async (...a: Parameters<typeof write>) => {
      const all = (await store.getMeta<{ id: string }[]>('procedureChanges'))!;
      await store.putMeta('procedureChanges', [...all, { ...all[0], id: 'PC-late', status: 'draft' }]);
      return write(...a);
    };
    const r = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' });
    expect(r.ok).toBe(true);
    const after = (await store.getMeta<{ id: string; status: string }[]>('procedureChanges'))!;
    expect(after.map((c) => [c.id, c.status])).toEqual([[d.data.id, 'approved'], ['PC-late', 'draft']]);
  });

  it('an edit saved in Confluence while the approver approves is never overwritten', async () => {
    const { svc, as, confluence, pageId } = await setup();
    await as('qa');
    const d = await svc.proposeProcedureChange(me, WORDS);
    if (!d.ok) throw new Error(JSON.stringify(d));
    const other = { accountId: 'meera-real' };
    await svc.setActingRole(other, { role: 'approver' });
    const page = (await confluence.getPage(pageId))!;
    // The approval reads the page, then someone saves an edit before the write lands.
    const read = confluence.getPage.bind(confluence);
    confluence.getPage = async (id: string) => { const p = await read(id); await confluence.updatePage(pageId, page.title, page.body + '<p>edit</p>'); confluence.getPage = read; return p; };
    const r = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' });
    expect(!r.ok && r.error).toMatchObject({ code: 'CONFLICT' });
    expect((await read(pageId))!.body).toContain('<p>edit</p>');
  });

  it('reject writes nothing; a page that moved since the draft and a Confluence refusal change nothing', async () => {
    const { svc, as, confluence, pageId } = await setup();
    await as('qa');
    const d = await svc.proposeProcedureChange(me, WORDS);
    if (!d.ok) throw new Error(JSON.stringify(d));
    const other = { accountId: 'meera-real' };
    await svc.setActingRole(other, { role: 'approver' });
    const page = (await confluence.getPage(pageId))!;
    // Confluence refuses the write (the approver cannot edit the space).
    const update = confluence.updatePage.bind(confluence);
    confluence.updatePage = async () => { throw new Error('Confluence page update failed (403)'); };
    const refused = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' });
    expect(!refused.ok && refused.error.message).toMatch(/Confluence refused/);
    confluence.updatePage = update;
    expect((await svc.getProcedureChanges(me)) as { data: { changes: { status: string }[] } }).toMatchObject({ data: { changes: [{ status: 'draft' }] } });
    // Someone edits the page: the draft no longer applies.
    await confluence.updatePage(pageId, page.title, page.body + '<p>edit</p>');
    const moved = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' });
    expect(!moved.ok && moved.error.code).toBe('CONFLICT');
    const rej = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'reject' });
    expect(rej.ok && rej.data.status).toBe('rejected');
    expect((await confluence.getPage(pageId))!.body).not.toContain(SEAL.name);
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
