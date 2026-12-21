// Claimed vs proven: the contractor's crew and material claims are checked against the procedure's allowances,
// by rules (no counting people in photos). Over allowance keeps the photo but holds the close until an engineer
// accepts it with a reason or sends it back.
import { describe, expect, it, vi } from 'vitest';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES, SEED_SNAGS } from '../src/seed/demodev';
import { jpeg, makeService, passVideoCheck, photo, sendVideo } from './helpers';

const me = { accountId: 'akash' };
const VARIANCE = `HL-${SEED_SNAGS.findIndex((s) => s.claim) + 1}`;
const meta = { pageId: 'p1', title: 'T', version: 1, url: 'https://x/wiki/p1' };

/** Seeded demo, contractor records HL-3 steps 3 to 5 so step 6 (membrane, allowances) is open. */
async function toMembrane() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
  for (const seq of [3, 4]) expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `m${seq}`) })).ok).toBe(true);
  expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'm5'), reading: 0.05 })).ok).toBe(true);
  // Step 5 is critical: step 6 opens once the site engineer approves its video.
  await passVideoCheck(m.svc, me, 'HL-3', 5);
  const step6 = (p: { crew?: number; materialQty?: number }, seed = 'm6') =>
    photo(m.svc, me, 'HL-3', seed).then((photoKey) => m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey, ...p }));
  return { ...m, step6 };
}

const latest = async (m: ReturnType<typeof makeService>, key: string, seq: number) =>
  (await m.store.listRecords(key)).filter((r) => r.seq === seq && !r.superseded).sort((a, b) => b.attempt - a.attempt)[0];

describe('procedure pages: crew and material allowances', () => {
  it('pages without the new columns parse exactly as before', () => {
    const def = { ...PROCEDURES[0], steps: PROCEDURES[0].steps.map(({ crewMax: _c, material: _m, ...s }) => s) };
    const html = renderProcedurePage(def);
    expect(html).not.toMatch(/Crew|Material/);
    const r = parseProcedurePage(html, meta);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const s of r.procedure.steps) {
      expect('crewMax' in s).toBe(false);
      expect('material' in s).toBe(false);
    }
    expect(r.procedure.steps.map((s) => s.name)).toEqual(def.steps.map((s) => s.name));
  });

  it('reads crew and material allowances, and round-trips them', () => {
    const r = parseProcedurePage(renderProcedurePage(PROCEDURES[0]), meta);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s6 = r.procedure.steps[5];
    expect(s6.crewMax).toBe(2);
    expect(s6.material).toEqual({ name: 'Membrane', max: 1.5, unit: 'gal' });
    expect(r.procedure.steps[0].crewMax).toBeUndefined();
  });

  it('rejects a bad allowance instead of guessing', () => {
    const page = (crew: string, mat: string) =>
      `<table><tr><th>Procedure ID</th><td>X-1</td></tr><tr><th>Discipline</th><td>plumbing</td></tr><tr><th>Defect types</th><td>leak</td></tr><tr><th>Version</th><td>1</td></tr></table>` +
      `<table><tr><th>Step</th><th>Name</th><th>Trade</th><th>Kind</th><th>Required</th><th>Before closing</th><th>Witness</th><th>Evidence</th><th>Limit</th><th>Crew allowance</th><th>Material allowance</th></tr>` +
      `<tr><td>1</td><td>Coat</td><td>WP</td><td>work</td><td>yes</td><td>no</td><td>no</td><td>Photo</td><td></td><td>${crew}</td><td>${mat}</td></tr></table>`;
    const good = parseProcedurePage(page('3', 'Grout &lt;= 5 lb'), meta);
    expect(good.ok && good.procedure.steps[0]).toMatchObject({ crewMax: 3, material: { name: 'Grout', max: 5, unit: 'lb' } });
    expect(parseProcedurePage(page('two', ''), meta).ok).toBe(false);
    expect(parseProcedurePage(page('0', ''), meta).ok).toBe(false);
    expect(parseProcedurePage(page('', 'lots of grout'), meta).ok).toBe(false);
    const none = parseProcedurePage(page('', ''), meta);
    expect(none.ok && 'crewMax' in none.procedure.steps[0]).toBe(false);
  });
});

describe('recording a step with allowances', () => {
  it('refuses the save without crew or material when the procedure asks', async () => {
    const m = await toMembrane();
    const noCrew = await m.step6({ materialQty: 1 });
    expect(!noCrew.ok && noCrew.error.message).toMatch(/crew/i);
    const noMat = await m.step6({ crew: 2 });
    expect(!noMat.ok && noMat.error.message).toMatch(/membrane/i);
    expect((await m.step6({ crew: 0, materialQty: 1 })).ok).toBe(false);
    expect((await m.step6({ crew: 1.5, materialQty: 1 })).ok).toBe(false);
    expect((await m.step6({ crew: 2, materialQty: -1 })).ok).toBe(false);
  });

  it('at or under allowance: saved with no flag', async () => {
    const m = await toMembrane();
    const r = await m.step6({ crew: 2, materialQty: 1.5 });
    expect(r.ok && r.data.status).toBe('verified');
    const rec = await latest(m, 'HL-3', 6);
    expect(rec).toMatchObject({ crew: 2, materialQty: 1.5, materialUnit: 'gal' });
    expect(rec.claimFlag).toBeUndefined();
  });

  it('over allowance: the photo is kept and the claim is flagged with a short reason', async () => {
    const m = await toMembrane();
    const r = await m.step6({ crew: 5, materialQty: 3 });
    expect(r.ok).toBe(true);
    const rec = await latest(m, 'HL-3', 6);
    expect(rec).toMatchObject({ crew: 5, materialQty: 3, claimFlag: 'over', claimReason: 'Claimed 5 crew, allowance 2; claimed 3 gal membrane, allowance 1.5 gal' });
    expect(rec.photoKey).toBeTruthy();
    const chain = await m.svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.gate.missing.find((x) => x.code === 'CLAIM_NOT_REVIEWED')?.seq).toBe(6);
  });
});

describe('the seeded variance and the close gate', () => {
  it('HL-3 keeps its story; the variance item is held only by the claim', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const hl3 = await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    expect(hl3.ok && hl3.data.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");
    // Who acts next comes from the data, as the panel says it: the contractor records, never "the site engineer".
    expect(hl3.ok && hl3.data.nextStep).toBe('Waiting on AquaSeal Contractors: record step 3.');
    const g = await m.svc.explainBlock(me, { issueKey: VARIANCE });
    expect(g.ok && g.data.missing.map((x) => x.code)).toEqual(['CLAIM_NOT_REVIEWED']);
    if (!g.ok) return;
    expect(g.data.missing[0]).toMatchObject({ seq: 6, why: 'claimed 5 crew, allowance 2; the engineer has to accept or send it back' });
    expect(g.data.missing[0].citation?.stepNo).toBe(6);
    expect(g.data.nextStep).toBe('Waiting on the site engineer: check the claim on step 6.');
    expect(g.data.counts.verified).toBe(g.data.counts.total - 1);
    expect((await m.svc.validateClose(VARIANCE)).result).toBe(false);
    expect(await m.jira.transition(VARIANCE, 'done')).toBe(false);
  });

  it('blocks close until an engineer accepts it: above the allowance the reason comes with Accept; send back needs one', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'qa' });
    const early = await m.svc.signAndClose(me, { issueKey: VARIANCE });
    expect(!early.ok && early.error.code).toBe('GATE_BLOCKED');
    await m.svc.setActingRole(me, { role: 'qa' });
    const noReason = await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'send_back', reason: '' });
    expect(!noReason.ok && noReason.error.code).toBe('VALIDATION');
    // Above the allowance, Accept moves money: no reason, no accept (17 Dec).
    const bare = await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: '' });
    expect(!bare.ok && bare.error.code).toBe('VALIDATION');
    expect((await latest(m, VARIANCE, 6)).claimDecision).toBeUndefined();
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand needed to carry tiles' })).ok).toBe(true);
    const rec = await latest(m, VARIANCE, 6);
    expect(rec).toMatchObject({ claimDecision: 'accepted', claimNote: 'Extra hand needed to carry tiles', claimReviewedBy: 'akash:qa' });
    expect(rec.claimReviewedAt).toBeTruthy();
    // Someone else can't add to it afterwards.
    const other = { accountId: 'qa-3' };
    await m.svc.setActingRole(other, { role: 'qa' });
    expect((await m.svc.reviewClaim(other, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Someone else' })).ok).toBe(false);
    const g = await m.svc.explainBlock(me, { issueKey: VARIANCE });
    expect(g.ok && g.data.allowed).toBe(true);
    expect((await m.store.getSnag(VARIANCE))?.state).toBe('chain_complete');
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'again' })).ok).toBe(false);
    const w2 = { accountId: 'qa-2' };
    await m.svc.setActingRole(w2, { role: 'qa' });
    expect((await m.svc.signAndClose(w2, { issueKey: VARIANCE })).ok).toBe(true);
  });

  it('send back makes the contractor enter the numbers again, keeping the photo, and the engineer checks it again', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const first = await latest(m, VARIANCE, 6);
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'send_back', reason: 'Two people do one coat' })).ok).toBe(true);
    const chain = await m.svc.getSnagChain(me, { issueKey: VARIANCE });
    expect(chain.ok && chain.data.stages.find((s) => s.seq === 6)?.status).toBe('rejected');
    expect(chain.ok && chain.data.gate.allowed).toBe(false);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: VARIANCE });
    const q = await m.svc.contractorQueue(me);
    expect(q.ok && q.data.items.find((i) => i.issueKey === VARIANCE)?.bucket).toBe('redo');
    const again = await m.svc.recordStage(me, { issueKey: VARIANCE, seq: 6, crew: 2, materialQty: 1.2 });
    expect(again.ok, JSON.stringify(again)).toBe(true);
    const rec = await latest(m, VARIANCE, 6);
    expect(rec).toMatchObject({ attempt: 2, crew: 2, materialQty: 1.2, photoKey: first.photoKey, photoSha: first.photoSha, pinRoom: first.pinRoom });
    // A corrected claim always goes back to an engineer, even within the allowance.
    expect(rec).toMatchObject({ claimFlag: 'over', claimReason: 'Corrected after send-back: claimed 2 crew, allowance 2; claimed 1.2 gal membrane, allowance 1.5 gal' });
    expect(rec.claimDecision).toBeUndefined();
    const held = await m.svc.explainBlock(me, { issueKey: VARIANCE });
    expect(held.ok && held.data.missing.map((x) => x.code)).toEqual(['CLAIM_NOT_REVIEWED']);
    const qa2 = { accountId: 'qa-2' };
    await m.svc.setActingRole(qa2, { role: 'qa' });
    expect((await m.svc.reviewClaim(qa2, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Back within the allowance' })).ok).toBe(true);
    const g = await m.svc.explainBlock(me, { issueKey: VARIANCE });
    expect(g.ok && g.data.allowed).toBe(true);
  });

  it('the contractor sees their claim is waiting on the engineer', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: VARIANCE });
    const q = await m.svc.contractorQueue(me);
    expect(q.ok && q.data.items.find((i) => i.issueKey === VARIANCE)?.next).toBe('Waiting on the engineer to check your claim');
    // The queue counts the held step as photographed, as the panel's "All 8 steps photographed" does, and draws it amber.
    const item = q.ok ? q.data.items.find((i) => i.issueKey === VARIANCE) : undefined;
    expect(item && item.stagesDone + item.stagesHeld).toBe(item?.stagesTotal);
    expect(item?.stagesHeld).toBe(1);
    expect(item?.rail.filter((c) => c === 'wait')).toHaveLength(1);
  });
});

describe('a sent-back claim is numbers only', () => {
  /** HL-3: membrane (step 6) claimed over, then the ponding test (7) and tiling (8), then the engineer sends 6 back. */
  async function sentBackAfterTiling() {
    const m = await toMembrane();
    expect((await m.step6({ crew: 5, materialQty: 1 })).ok).toBe(true);
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 7, photoKey: await photo(m.svc, me, 'HL-3', 'm7'), reading: 0.02 })).ok).toBe(true);
    await passVideoCheck(m.svc, me, 'HL-3', 7);
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 8, photoKey: await photo(m.svc, me, 'HL-3', 'm8'), crew: 2, materialQty: 1 })).ok).toBe(true);
    const qa2 = { accountId: 'qa-2' };
    await m.svc.setActingRole(qa2, { role: 'qa' });
    expect((await m.svc.reviewClaim(qa2, { issueKey: 'HL-3', seq: 6, decision: 'send_back', reason: 'Two people do one coat' })).ok).toBe(true);
    return { ...m, qa2 };
  }

  it('refuses a new photo taken after tiling, so the membrane evidence can never post-date the ponding test', async () => {
    const m = await sentBackAfterTiling();
    const before = await latest(m, 'HL-3', 6);
    const r = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'after-tiling'), crew: 2, materialQty: 1 });
    expect(!r.ok && r.error.message).toBe('The engineer sent back the numbers only. Enter the crew and material again.');
    expect(await latest(m, 'HL-3', 6)).toEqual(before);
  });

  it('the portal refuses a new photo the same way', async () => {
    const m = await sentBackAfterTiling();
    m.jira.links.set('DCP-1', 'HL-3');
    const sub = { accountId: 'portal-customer-1' };
    const view = await m.svc.portalView(sub, { requestKey: 'DCP-1' });
    expect(view.ok && view.data.next).toMatchObject({ seq: 6, numbersOnly: true, sentBack: 'Two people do one coat' });
    const r = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 6, dataUrl: jpeg('after-tiling'), crew: 2, materialQty: 1 });
    expect(!r.ok && r.error.message).toBe('The engineer sent back the numbers only. Enter the crew and material again.');
    const ok = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 6, dataUrl: '', crew: 2, materialQty: 1 });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
  });

  it('the numbers-only correction keeps the first photo and time, and opens the gate only after an engineer accepts it', async () => {
    const m = await sentBackAfterTiling();
    const first = (await m.store.listRecords('HL-3')).find((x) => x.seq === 6 && x.attempt === 1)!;
    const r = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, crew: 2, materialQty: 1 });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.ok && r.data.claim).toBe('Corrected after send-back: claimed 2 crew, allowance 2; claimed 1 gal membrane, allowance 1.5 gal');
    const rec = await latest(m, 'HL-3', 6);
    expect(rec).toMatchObject({ attempt: 2, photoKey: first.photoKey, photoSha: first.photoSha, pinRoom: first.pinRoom, crew: 2, materialQty: 1, claimFlag: 'over' });
    const g = await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    expect(g.ok && g.data.missing.map((x) => x.code)).not.toContain('ORDER_VIOLATION');
    expect(g.ok && g.data.missing.find((x) => x.seq === 6)?.code).toBe('CLAIM_NOT_REVIEWED');
    expect((await m.svc.reviewClaim(m.qa2, { issueKey: 'HL-3', seq: 6, decision: 'accept', reason: 'Back within the allowance' })).ok).toBe(true);
    const after = await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    // Steps 5 and 7 were approved on the way (the next step waits for that), so nothing else holds the close.
    expect(after.ok && after.data.missing.map((x) => x.code)).toEqual([]);
  });
});

describe('claim input limits', () => {
  it('refuses absurd crew and material numbers with a plain message', async () => {
    const m = await toMembrane();
    const crew = await m.step6({ crew: 1001, materialQty: 1 });
    expect(!crew.ok && crew.error.message).toMatch(/1000/);
    const mat = await m.step6({ crew: 2, materialQty: 100001 });
    expect(!mat.ok && mat.error.message).toMatch(/100000/);
    expect((await m.step6({ crew: 1000, materialQty: 100000 })).ok).toBe(true);
  });

  it('compares with the allowance at the precision it shows, so 1.504 gal is not over 1.5 gal', async () => {
    const m = await toMembrane();
    expect((await m.step6({ crew: 2, materialQty: 1.504 })).ok).toBe(true);
    const rec = await latest(m, 'HL-3', 6);
    expect(rec.materialQty).toBe(1.5);
    expect(rec.claimFlag).toBeUndefined();
  });
});

describe('who may review a claim', () => {
  it('the recorder can never review their own claim (server side)', async () => {
    const m = await toMembrane();
    expect((await m.step6({ crew: 5, materialQty: 1 })).ok).toBe(true);
    const asRecorder = await m.svc.reviewClaim(me, { issueKey: 'HL-3', seq: 6, decision: 'accept', reason: 'Fine by me' });
    expect(!asRecorder.ok && asRecorder.error.code).toBe('SOD_VIOLATION');
    // Another contractor is not an engineer either.
    const crew2 = { accountId: 'crew-2' };
    await m.svc.setActingRole(crew2, { role: 'contractor', issueKey: 'HL-3' });
    const other = await m.svc.reviewClaim(crew2, { issueKey: 'HL-3', seq: 6, decision: 'accept', reason: 'Fine by me' });
    expect(!other.ok && other.error.code).toBe('FORBIDDEN_ROLE');
    // Demo mode: same person as QA is refused first, with a logged override.
    await m.svc.setActingRole(me, { role: 'qa' });
    const self = await m.svc.reviewClaim(me, { issueKey: 'HL-3', seq: 6, decision: 'accept', reason: 'Fine by me' });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    expect(!self.ok && (self.error.details as { demoOverride?: boolean }).demoOverride).toBe(true);
  });

  it('outside demo mode the same account is refused with no override', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const rec = await latest(m, VARIANCE, 6);
    await m.store.putRecord({ ...rec, recordedBy: 'ravi' });
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false, roleMap: { ravi: 'qa' } });
    const r = await m.svc.reviewClaim({ accountId: 'ravi' }, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Looks right', demoOverride: true });
    expect(!r.ok && r.error.code).toBe('SOD_VIOLATION');
  });
});

describe('owners never see claims', () => {
  it('tenant view and the owner portal carry no crew, material or claim fields', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const unitId = (await m.store.getSnag(VARIANCE))!.unitId;
    await m.store.putSnag({ ...(await m.store.getSnag(VARIANCE))!, ownerRequestKey: 'DCP-77' });
    m.jira.ownerRequests.set('DCP-77', { requestTypeId: '2', reporterAccountId: 'owner-1', summary: 'Leak', description: '' });
    const ov = await m.svc.ownerView({ accountId: 'owner-1' }, { requestKey: 'DCP-77' });
    expect(ov.ok).toBe(true);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId });
    const tv = await m.svc.tenantView(me);
    expect(tv.ok).toBe(true);
    // Rule text mentions an owner's warranty "claim"; these are the contractor claim fields and words.
    const banned = /"crew"|materialQty|materialUnit|claimFlag|claimReason|claimDecision|claimNote|allowance|Claimed \d/i;
    expect(JSON.stringify(tv)).not.toMatch(banned);
    expect(JSON.stringify(ov)).not.toMatch(banned);
    expect((await m.svc.getSnagChain(me, { issueKey: VARIANCE })).ok).toBe(false);
  });
});

describe('contractor portal', () => {
  it('asks for the claim, records it, and shows the contractor it waits on the engineer', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    m.jira.links.set('DCP-1', VARIANCE);
    const sub = { accountId: 'portal-customer-1' };
    await m.svc.setActingRole(me, { role: 'approver' });
    await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'send_back', reason: 'Two people do one coat' });
    const v = await m.svc.portalView(sub, { requestKey: 'DCP-1' });
    expect(v.ok && v.data.next).toMatchObject({ seq: 6, retry: true, numbersOnly: true, crewMax: 2, material: { name: 'Membrane', max: 1.5, unit: 'gal' }, sentBack: 'Two people do one coat' });
    const missing = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 6, dataUrl: '' });
    expect(!missing.ok && missing.error.message).toMatch(/crew/i);
    const r = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 6, dataUrl: '', crew: 3, materialQty: 1 });
    const reason = 'Corrected after send-back: claimed 3 crew, allowance 2; claimed 1 gal membrane, allowance 1.5 gal';
    expect(r.ok && r.data.claim).toBe(reason);
    const after = await m.svc.portalView(sub, { requestKey: 'DCP-1' });
    expect(after.ok && after.data.claims).toEqual([{ seq: 6, reason }]);
  });
});

describe('list-claims (read only, for the Rovo agent)', () => {
  /** Spies on every store and Jira write so a read can prove it changed nothing. */
  function spyWrites(m: ReturnType<typeof makeService>) {
    const writes = /^(put|add|set|delete|remove|atomically|clear|transition|create|comment|link)/;
    const proto = (o: object) => Object.getOwnPropertyNames(Object.getPrototypeOf(o)).filter((k) => writes.test(k));
    const spies = [...proto(m.store).map((k) => vi.spyOn(m.store as never, k as never)), ...proto(m.jira).map((k) => vi.spyOn(m.jira as never, k as never))];
    return () => spies.reduce((n, s) => n + s.mock.calls.length, 0);
  }

  it('lists the seeded variance as waiting, oldest first, with the step, allowance and citation', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const writes = spyWrites(m);
    const r = await m.svc.listClaims(me, {});
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.data.items?.map((i) => i.issueKey)).toEqual([VARIANCE]);
    expect(r.data.items?.[0].claims[0]).toMatchObject({ step: 6, claimed: 'claimed 5 crew, allowance 2', crew: 5, crewAllowance: 2, status: 'waiting' });
    expect(r.data.items?.[0].claims[0].citation?.stepNo).toBe(6);
    expect(r.data.note).toMatch(/engineer/i);
    const one = await m.svc.listClaims(me, { issueKey: VARIANCE.toLowerCase() });
    expect(one.ok && one.data.claims?.[0]).toMatchObject({ step: 6, status: 'waiting', statusText: 'waiting on an engineer (the site engineer or approver)' });
    const none = await m.svc.listClaims(me, { issueKey: 'HL-3' });
    expect(none.ok && none.data.claims).toEqual([]);
    expect(writes()).toBe(0);
  });

  it('after an engineer accepts, the item shows accepted with who and why, and leaves the waiting list', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand needed to carry tiles' })).ok).toBe(true);
    const writes = spyWrites(m);
    const one = await m.svc.listClaims(me, { issueKey: VARIANCE });
    expect(one.ok && one.data.claims?.[0]).toMatchObject({
      step: 6, status: 'accepted', reviewedBy: 'Paula Nash (site engineer)', reason: 'Extra hand needed to carry tiles', statusText: 'accepted by Paula Nash (site engineer): Extra hand needed to carry tiles',
    });
    const all = await m.svc.listClaims(me, {});
    expect(all.ok && all.data.items).toEqual([]);
    expect(writes()).toBe(0);
  });

  it('refuses owners (tenant persona), people with no role, and unknown items', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const unitId = (await m.store.getSnag(VARIANCE))!.unitId;
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId });
    const writes = spyWrites(m);
    for (const p of [{}, { issueKey: VARIANCE }]) {
      const r = await m.svc.listClaims(me, p);
      expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
      expect(JSON.stringify(r)).not.toMatch(/crew|allowance/i);
    }
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false, roleMap: {} });
    const stranger = await m.svc.listClaims({ accountId: 'nobody' }, {});
    expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN_ROLE');
    expect(writes()).toBe(1); // the putSettings above
  });

  it('a contractor only sees their own company\'s claims', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', company: 'Nobody Builds Ltd' });
    const r = await m.svc.listClaims(me, {});
    expect(r.ok && r.data.items).toEqual([]);
    const one = await m.svc.listClaims(me, { issueKey: VARIANCE });
    expect(!one.ok && one.error.code).toBe('NOT_FOUND');
  });
});

describe('a step photo is used once', () => {
  it('the same photo on another punch item is refused, naming where it was used', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'one-shot') })).ok).toBe(true);
    const next = (await m.svc.getSnagChain(me, { issueKey: 'HL-19' }));
    const seq = next.ok ? next.data.stages.find((s) => s.status === 'open')!.seq : 0;
    const again = await m.svc.recordStage(me, { issueKey: 'HL-19', seq, photoKey: await photo(m.svc, me, 'HL-19', 'one-shot'), crew: 1, materialQty: 0.5, reading: 0.01 });
    expect(!again.ok && again.error.message).toBe('This photo was already used on HL-3 step 3. Take a new one.');
    m.jira.links.set('DCP-9', 'HL-19');
    const portal = await m.svc.portalRecordStep({ accountId: 'portal-customer-1' }, { requestKey: 'DCP-9', seq, dataUrl: jpeg('one-shot'), crew: 1, materialQty: 0.5, reading: 0.01 });
    expect(!portal.ok && portal.error.message).toBe('This photo was already used on HL-3 step 3. Take a new one.');
  });
});

describe('the witness confirms the crew count', () => {
  /** HL-3 with a crew allowance of 2 on step 5 (the witnessed pressure test), recorded with 2 crew. */
  async function witnessedWithCrew() {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const plan = (await m.store.getPlan('HL-3'))!;
    const proc = (await m.store.getProcedureCache(plan.pageId))!;
    proc.steps[4] = { ...proc.steps[4], crewMax: 2 };
    await m.store.putProcedureCache(proc);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4]) expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `w${seq}`) })).ok).toBe(true);
    const r5 = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'w5'), reading: 0.05, crew: 2 });
    expect(r5.ok && r5.data.status, JSON.stringify(r5)).toBe('witness_pending');
    await sendVideo(m.svc, me, 'HL-3', 5);
    const w = { accountId: 'witness-2' };
    await m.svc.setActingRole(w, { role: 'qa' });
    return { ...m, w };
  }

  it('asks the witness for the crew they saw', async () => {
    const m = await witnessedWithCrew();
    const none = await m.svc.witnessStage(m.w, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' });
    expect(!none.ok && none.error.message).toBe('Enter the crew you saw on this step.');
    expect((await m.svc.witnessStage(m.w, { issueKey: 'HL-3', seq: 5, decision: 'witnessed', crewSeen: 1.5 })).ok).toBe(false);
    // Rejecting needs no headcount.
    expect((await m.svc.witnessStage(m.w, { issueKey: 'HL-3', seq: 5, decision: 'rejected', reason: 'Gauge not visible' })).ok).toBe(true);
  });

  it('same crew count: witnessed, nothing flagged', async () => {
    const m = await witnessedWithCrew();
    const r = await m.svc.witnessStage(m.w, { issueKey: 'HL-3', seq: 5, decision: 'witnessed', crewSeen: 2 });
    expect(r.ok && r.data.status).toBe('verified');
    const rec = await latest(m, 'HL-3', 5);
    expect(rec).toMatchObject({ witnessDecision: 'witnessed', witnessCrew: 2 });
    expect(rec.claimFlag).toBeUndefined();
  });

  it('a different crew count flags the claim for an engineer, even within the allowance', async () => {
    const m = await witnessedWithCrew();
    const r = await m.svc.witnessStage(m.w, { issueKey: 'HL-3', seq: 5, decision: 'witnessed', crewSeen: 1 });
    expect(r.ok && r.data.status).toBe('claim_pending');
    const rec = await latest(m, 'HL-3', 5);
    expect(rec).toMatchObject({ witnessDecision: 'witnessed', witnessCrew: 1, crew: 2, claimFlag: 'over', claimReason: 'Site engineer saw 1 crew, contractor claimed 2' });
    const g = await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    expect(g.ok && g.data.missing.find((x) => x.seq === 5)).toMatchObject({ code: 'CLAIM_NOT_REVIEWED', why: expect.stringMatching(/^site engineer saw 1 crew, contractor claimed 2/) });
    // An engineer decides it, as any claim.
    const qa = { accountId: 'qa-3' };
    await m.svc.setActingRole(qa, { role: 'qa' });
    expect((await m.svc.reviewClaim(qa, { issueKey: 'HL-3', seq: 5, decision: 'accept', reason: 'Second fitter left before the witness came' })).ok).toBe(true);
    expect((await latest(m, 'HL-3', 5)).claimDecision).toBe('accepted');
  });
});
