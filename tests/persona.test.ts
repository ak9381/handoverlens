import { sampledForHeadcount } from '../src/core/proof';
import { describe, expect, it } from 'vitest';
import { makeService, photo, sha } from './helpers';
import type { Persona, Role } from '../src/core/types';
import type { Viewer } from '../src/service/service';
import { dueFor, tenantStatus, liabilityEnds, tenantHistoryWords, orderTenantHistory, TENANT_HISTORY_STAGE } from '../src/core/rera';
import { INDIA_RERA, RULES } from '../src/core/rules';

const me = { accountId: 'akash' };
const JPEG = 'data:image/jpeg;base64,/9j/AAAA';

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const persona = async (p: Persona, extra: { company?: string; unitId?: string } = {}) => {
    const r = await ctx.svc.setPersonaView(me, { persona: p, ...extra });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  };
  const as = async (role: Role, issueKey?: string) => {
    const r = await ctx.svc.setActingRole(me, { role, issueKey });
    expect(r.ok).toBe(true);
  };
  return { ...ctx, persona, as };
}

describe('due dates and cover', () => {
  it('the kept India data still gives 30 days to fix and five years of cover (never offered on screen)', () => {
    expect(liabilityEnds('2026-10-01T00:00:00.000Z', INDIA_RERA).slice(0, 10)).toBe('2031-10-01');
    // The default pack is Texas: 10 years.
    expect(liabilityEnds('2026-10-01T00:00:00.000Z').slice(0, 10)).toBe('2036-10-01');
    const d = dueFor({ raisedAt: '2026-11-01T00:00:00.000Z', state: 'raised' }, '2026-12-06T00:00:00.000Z', '2026-10-01T00:00:00.000Z', INDIA_RERA);
    expect(d.dueAt.slice(0, 10)).toBe('2026-12-01');
    expect(d.overdue).toBe(true);
    expect(d.covered).toBe(true);
    const done = dueFor({ raisedAt: '2026-11-01T00:00:00.000Z', state: 'closed', signedAt: '2026-11-20T00:00:00.000Z' }, '2026-12-06T00:00:00.000Z');
    expect(done.overdue).toBe(false);
    expect(done.covered).toBe(false);
  });
  it('uses plain words for tenants and never says six years', () => {
    const due = dueFor({ raisedAt: '2026-12-01T00:00:00.000Z', state: 'in_progress' }, '2026-12-06T00:00:00.000Z');
    const st = tenantStatus({ state: 'in_progress', stepsDone: 3, stepsTotal: 8, due });
    expect(st.label).toBe('Being fixed');
    expect(st.detail).toContain('3 of 8 repair steps done');
    expect(tenantStatus({ state: 'raised', triage: 'pending', stepsDone: 0, stepsTotal: 0, due }).label).toBe('Reported');
    expect(tenantHistoryWords('payer_drafted', {})).toBeNull();
    expect(JSON.stringify(st)).not.toMatch(/six years|payer|WO-/i);
  });

  it('owner history reads in the order of the repair, not of the clock', () => {
    const S = TENANT_HISTORY_STAGE;
    // Step 5 is a witness hold point: stamped at 16:00, after step 6 was recorded at 12:00.
    const out = orderTenantHistory([
      { at: '2026-12-02T17:00:00Z', text: 'signed', stage: S.signed },
      { at: '2026-12-02T16:00:00Z', text: 'step 5', stage: S.step, seq: 4 },
      { at: '2026-12-02T12:00:00Z', text: 'step 6', stage: S.step, seq: 5 },
      { at: '2026-12-01T10:00:00Z', text: 'plan', stage: S.plan },
      { at: '2026-12-01T09:00:00Z', text: 'step 1', stage: S.step, seq: 0 },
      { at: '2026-11-30T09:00:00Z', text: 'cause', stage: S.cause },
      { at: '2026-11-29T09:00:00Z', text: 'raised', stage: S.raised },
      { at: '2026-11-29T10:00:00Z', text: 'accepted', stage: S.triage },
    ]);
    expect(out.map((h) => h.text)).toEqual(['raised', 'accepted', 'cause', 'plan', 'step 1', 'step 5', 'step 6', 'signed']);
  });
});

describe('personas are views; roles stay the permissions', () => {
  it('cross-persona loop: tenant reports, QA triages, contractor fixes, witness signs, tenant sees it fixed, dashboard and flat report update', async () => {
    const { svc, persona, as, confluence, store } = await setup();
    // developer baseline
    await persona('developer');
    const before = await svc.getDashboard(me);
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.data.stats.overdue).toBeGreaterThanOrEqual(2);
    expect(before.data.byDiscipline.map((d) => d.key)).toEqual(['structural', 'architectural', 'plumbing', 'electrical', 'mechanical']);
    const verified0 = before.data.stats.verified;

    // tenant raises
    await persona('tenant', { unitId: 'A-12-1204' });
    const raised = await svc.tenantRaiseSnag(me, { room: 'Kitchen', description: 'Water leaking under the kitchen sink cabinet', dataUrl: JPEG });
    expect(raised.ok, JSON.stringify(raised)).toBe(true);
    if (!raised.ok) return;
    const key = raised.data.ref;
    let tv = await svc.tenantView(me);
    expect(tv.ok && tv.data.snags.find((s) => s.ref === key)?.status.label).toBe('Reported');
    // the tenant can't reach internal chains, building view, other flats or staff actions
    expect((await svc.getSnagChain(me, { issueKey: key })).ok).toBe(false);
    expect((await svc.getPlanView(me, {})).ok).toBe(false);
    expect((await svc.getDashboard(me)).ok).toBe(false);
    expect((await svc.reviewRca(me, { issueKey: 'HL-6', decision: 'confirm' })).ok).toBe(false);
    expect((await svc.triageSnag(me, { issueKey: key, decision: 'accept' })).ok).toBe(false);
    const tvJson = JSON.stringify(tv);
    expect(tvJson).not.toMatch(/WO-1|AquaSeal|payer|Paula Nash|Ray Kim|Megan Shaw|Aaron Price|demo:/);
    expect(tv.ok && tv.data.snags.every((s) => true)).toBe(true);

    // contractor can't see an untriaged report
    await persona('contractor', { company: 'AquaSeal Contractors' });
    let q = await svc.contractorQueue(me);
    expect(q.ok && q.data.items.some((i) => i.issueKey === key)).toBe(false);
    expect((await svc.getSnagChain(me, { issueKey: key })).ok).toBe(false);

    // QA triages (and can't propose before triage)
    await persona('developer');
    await as('qa');
    const early = await svc.proposeFromProcedure(me, { issueKey: key });
    expect(!early.ok && early.error.message).toContain('triage');
    expect((await svc.getDashboard(me)).ok && (await svc.getDashboard(me) as any).data.approvals.some((a: any) => a.issueKey === key && a.what.includes('Triage'))).toBe(true);
    const tri = await svc.triageSnag(me, { issueKey: key, decision: 'accept', discipline: 'plumbing' });
    expect(tri.ok && tri.data.woId).toBe('WO-113');
    // Rovo-style proposal (same action path the agent uses)
    const found = await svc.findProcedure({ query: 'kitchen sink leak water', discipline: 'plumbing' });
    const pageId = found.ok ? found.data.candidates[0].pageId : '';
    expect((await svc.saveProposal(me, { issueKey: key, pageId, stepIds: '1,2,3,4,5,6,7,8', causeClass: 'workmanship', causeNote: 'Leak under sink matches MS-WP-03.' })).ok).toBe(true);

    // contractor (other company) can't see it; AquaSeal can
    await persona('contractor', { company: 'VoltLine Electric' });
    q = await svc.contractorQueue(me);
    expect(q.ok && q.data.items.every((i) => i.woId === 'WO-121' || i.woId === 'WO-122')).toBe(true);
    const other = await svc.getSnagChain(me, { issueKey: key });
    expect(!other.ok && other.error.message).toContain('not in your queue');
    expect((await svc.recordRca(me, { issueKey: key, method: 'x', causeClass: 'workmanship', note: 'x', photoKey: 'k' })).ok).toBe(false);
    await persona('contractor', { company: 'AquaSeal Contractors' });
    q = await svc.contractorQueue(me);
    const item = q.ok ? q.data.items.find((i) => i.issueKey === key) : undefined;
    expect(item?.bucket).toBe('todo');
    expect(item?.next).toContain('cause');
    expect((await svc.recordRca(me, { issueKey: key, method: 'visual and moisture reading', causeClass: 'workmanship', note: 'Loose waste coupling', photoKey: await photo(svc, me, key, 'b') })).ok).toBe(true);

    await persona('developer');
    await as('qa');
    expect((await svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true })).ok).toBe(true);
    await as('approver');
    expect((await svc.reviewPlan(me, { issueKey: key, decision: 'approve', demoOverride: true })).ok).toBe(true);

    await persona('contractor', { company: 'AquaSeal Contractors' });
    const readings: Record<number, number> = { 5: 0.05, 7: 0.02 };
    for (let seq = 1; seq <= 8; seq++) {
      const r = await svc.recordStage(me, { issueKey: key, seq, photoKey: await photo(svc, me, key, `${seq}f`), reading: readings[seq], crew: 2, materialQty: 1 });
      expect(r.ok, JSON.stringify(r)).toBe(true);
    }
    q = await svc.contractorQueue(me);
    expect(q.ok && q.data.items.find((i) => i.issueKey === key)?.bucket).toBe('waiting');

    // separation of duties holds across personas: the contractor's work can't be witnessed by the same actor
    expect((await svc.witnessStage(me, { issueKey: key, seq: 5, decision: 'witnessed' })).ok).toBe(false);

    await persona('developer');
    await as('witness');
    // gate refuses before the hold points are witnessed
    const blocked = await svc.signAndClose(me, { issueKey: key });
    expect(!blocked.ok && blocked.error.code).toBe('GATE_BLOCKED');
    for (const seq of [5, 7]) expect((await svc.witnessStage(me, { issueKey: key, seq, decision: 'witnessed', demoOverride: true })).ok).toBe(true);
    // A crew claim sampled for a headcount: the witness confirms the crew they saw.
    for (const seq of [2, 6, 8]) if (sampledForHeadcount(key, seq)) expect((await svc.confirmCrew(me, { issueKey: key, seq, crewSeen: 2, demoOverride: true })).ok).toBe(true);
    const closed = await svc.signAndClose(me, { issueKey: key, demoOverride: true });
    expect(closed.ok, JSON.stringify(closed)).toBe(true);

    // tenant sees it fixed, with plain history and no internals
    await persona('tenant', { unitId: 'A-12-1204' });
    tv = await svc.tenantView(me);
    const mine = tv.ok ? tv.data.snags.find((s) => s.ref === key) : undefined;
    expect(mine?.status.label).toBe('Proven');
    expect(mine?.history.map((h) => h.text)).toContain('You reported this problem.');
    expect(mine?.history.at(-1)?.text).toBe('An independent checker checked the repair and signed it off.');
    // The eight steps read in the procedure's order, though steps 5 and 7 were witnessed after step 8 was recorded.
    const stepLines = (mine?.history ?? []).map((h) => h.text).filter((t) => t.startsWith('Repair step done:'));
    const at = (re: RegExp) => stepLines.findIndex((t) => re.test(t));
    expect(stepLines).toHaveLength(8);
    expect([at(/pressure test/), at(/membrane/), at(/ponding test/), at(/mortar bed/)]).toEqual([4, 5, 6, 7]);
    // Each step line carries its real step number, so a date group starting at step 5 reads 5, 6, 7 (not 1, 2, 3).
    expect((mine?.history ?? []).filter((h) => h.step).map((h) => h.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(mine?.history[0].text).toBe('You reported this problem.');
    expect(JSON.stringify(tv)).not.toMatch(/WO-1|AquaSeal|payer|back_charge|Loose waste coupling|demo:|akash/);
    const ack = await svc.tenantAcknowledge(me, { name: 'Hannah Cole', accept: true });
    expect(ack.ok && ack.data.openAtSignOff).toBe(1); // HL-3 is still open in this flat

    // developer: counts moved, report per flat
    await persona('developer');
    const after = await svc.getDashboard(me);
    expect(after.ok && after.data.stats.verified).toBe(verified0 + 1);
    const flat = after.ok ? after.data.flats.find((f) => f.unitId === 'A-12-1204') : undefined;
    expect(flat?.ack?.name).toBe('Hannah Cole');
    const rep = await svc.createFlatReport(me, { unitId: 'A-12-1204' });
    expect(rep.ok, JSON.stringify(rep)).toBe(true);
    const page = rep.ok ? confluence.pages.get(rep.data.pageId) : undefined;
    expect(page?.body).toContain(key);
    expect(page?.body).toContain('Hannah Cole');
    // Default rules pack: Texas, cited.
    expect(page?.body).toContain('Prop. Code §27.004');
    expect(page?.body).not.toMatch(/six years/i);
    // A person reads "Unit 1204" in the title and heading, and every date and time is in Texas time, not raw UTC.
    expect(rep.ok && rep.data.title).toMatch(/^Unit 1204 handover record · \d{4}-\d{2}-\d{2}$/);
    expect(page?.body).toContain('<h1>Handover record, Unit 1204</h1>');
    expect(page?.body).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(page?.body).toMatch(/[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}\s?[AP]M/);
    const rep2 = await svc.createFlatReport(me, { unitId: 'A-12-1204' });
    expect(rep2.ok && rep2.data.title).toContain('(2)');
    expect((await store.getMeta<any>('flatreport:A-12-1204'))?.title).toContain('(2)');
  });

  it('tenant can only report in their own flat and with a real description', async () => {
    const { svc, persona } = await setup();
    await persona('tenant', { unitId: 'A-03-0302' });
    expect((await svc.tenantRaiseSnag(me, { room: 'Master bath', description: 'Leak' })).ok).toBe(false);
    const wrongRoom = await svc.tenantRaiseSnag(me, { room: 'Rooftop', description: 'Something is broken here for sure' });
    expect(wrongRoom.ok).toBe(false);
    const tv = await svc.tenantView(me);
    expect(tv.ok && tv.data.snags.every((s) => s.ref)).toBe(true);
    expect(tv.ok && tv.data.unit.unitId).toBe('A-03-0302');
    // A-03-0302 has exactly its own seeded snag
    expect(tv.ok && tv.data.snags).toHaveLength(1);
    expect((await svc.createSnag(me, { unitId: 'A-12-1204', room: 'Kitchen', discipline: 'plumbing', rawText: 'sneaky report' })).ok).toBe(false);
  });

  it('an owner sees the warranty for each punch item by its trade: a bathroom leak is plumbing, 2 years, not the 10-year limit to sue', async () => {
    const { svc, persona, store } = await setup();
    await persona('tenant', { unitId: 'A-12-1204' });
    const tv = await svc.tenantView(me);
    if (!tv.ok) throw new Error(JSON.stringify(tv));
    const closing = (await store.getSettings()).possessionDate!;
    const leak = tv.data.snags.find((x) => x.ref === 'HL-3')!;
    expect(leak.cover).toMatchObject({ kind: 'systems', years: 2, inside: true });
    expect(leak.cover.ends!.slice(0, 4)).toBe(String(Number(closing.slice(0, 4)) + 2));
    expect(tv.data.warranty.map((w) => [w.kind, w.years, w.trades.join(', ')])).toEqual([['workmanship', 1, 'Finishes'], ['systems', 2, 'Plumbing, Electrical, HVAC'], ['structural', 10, 'Structure']]);
    // The limit to sue stays its own date (Texas: 10 years from closing).
    expect(tv.data.liabilityEnds!.slice(0, 4)).toBe(String(Number(closing.slice(0, 4)) + 10));
  });

  it('QA can reject an owner report with a reason the owner sees', async () => {
    const { svc, persona, as } = await setup();
    await persona('tenant', { unitId: 'A-05-0504' });
    const r = await svc.tenantRaiseSnag(me, { room: 'Living', description: 'Small scuff on the wall paint near the window' });
    if (!r.ok) throw new Error('raise failed');
    await persona('developer');
    await as('qa');
    expect((await svc.triageSnag(me, { issueKey: r.data.ref, decision: 'reject' })).ok).toBe(false);
    expect((await svc.triageSnag(me, { issueKey: r.data.ref, decision: 'reject', reason: 'Paint touch-up is covered at the final clean before keys.' })).ok).toBe(true);
    expect((await svc.validateClose(r.data.ref)).result).toBe(true);
    await persona('tenant', { unitId: 'A-05-0504' });
    const tv = await svc.tenantView(me);
    const s = tv.ok ? tv.data.snags.find((x) => x.ref === r.data.ref) : undefined;
    expect(s?.status.label).toBe('Not a defect');
    expect(s?.status.detail).toContain('Paint touch-up');
  });

  it('switching roles keeps persona and company in step', async () => {
    const { svc, as } = await setup();
    await as('contractor', 'HL-3');
    let who = await svc.whoami(me);
    expect(who.ok && (who.data as any).persona).toBe('contractor');
    expect(who.ok && (who.data as any).company).toBe('AquaSeal Contractors');
    await as('qa');
    who = await svc.whoami(me);
    expect(who.ok && (who.data as any).persona).toBe('developer');
    // the contractor view only lists the company's snags
    await svc.setPersonaView(me, { persona: 'contractor', company: 'VoltLine Electric' });
    const q = await svc.contractorQueue(me);
    expect(q.ok && q.data.items.length).toBeGreaterThan(0);
    expect(q.ok && q.data.items.every((i) => i.discipline === 'electrical')).toBe(true);
    const pv = await svc.getPlanView(me, {});
    expect(pv.ok && pv.data.units.flatMap((u) => u.snags).every((s) => s.discipline === 'electrical')).toBe(true);
    expect((await svc.setPersonaView(me, { persona: 'contractor', company: 'Nobody Ltd' })).ok).toBe(false);
  });
});

describe('UI wording bugs found in the end-to-end run', () => {
  it('contractor queue says who it is waiting on in a full sentence', async () => {
    const { waitingWords } = await import('../src/service/service');
    expect(waitingWords('witness: sign')).toBe('Waiting on the witness to sign');
    expect(waitingWords('QA: confirm cause')).toBe('Waiting on QA to confirm cause');
    expect(waitingWords('QA: fix plan proposal')).toBe('Waiting on QA to propose a fix plan');
    const { svc, persona } = await setup();
    await persona('contractor', { company: 'AquaSeal Contractors' });
    const q = await svc.contractorQueue(me);
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    const waiting = q.data.items.filter((i) => i.bucket === 'waiting');
    expect(waiting.length).toBeGreaterThan(0);
    for (const i of waiting) expect(i.next).toMatch(/^Waiting on (QA|the \w+)/);
    expect(q.data.items.every((i) => /^A-\d\d-\d{4}$/.test(i.unitId))).toBe(true);
  });
  it('a hold point waiting for the witness is not shown as "contractor: record stages"', async () => {
    const { svc, persona } = await setup();
    await persona('contractor', { company: 'AquaSeal Contractors' });
    const q = await svc.contractorQueue(me);
    if (!q.ok) throw new Error('queue');
    expect(q.data.items.some((i) => /contractor: record/.test(i.next))).toBe(false);
  });
});

describe('setup saves the persona settings', () => {
  it('stores possession date and contractor companies, and refuses unknown companies', async () => {
    const { svc } = await setup();
    const okSave = await svc.saveSetup(me, { possessionDate: '2026-10-07', companyMap: { 'acc-1': 'AquaSeal Contractors' } });
    expect(okSave.ok, JSON.stringify(okSave)).toBe(true);
    if (okSave.ok) {
      expect(okSave.data.possessionDate?.slice(0, 10)).toBe('2026-10-07');
      expect(okSave.data.companyMap).toEqual({ 'acc-1': 'AquaSeal Contractors' });
    }
    const bad = await svc.saveSetup(me, { companyMap: { 'acc-2': 'Nobody Builders' } });
    expect(bad.ok).toBe(false);
    const badDate = await svc.saveSetup(me, { possessionDate: 'soon' });
    expect(badDate.ok).toBe(false);
  });
});

describe('rules packs', () => {
  it('only US packs are offered: Texas is the default and cited, California ships too, India is refused', async () => {
    const { svc, confluence } = await setup();
    const tx = await svc.getDashboard(me);
    expect(tx.ok && tx.data.rules.id).toBe('US-TX');
    expect(tx.ok && tx.data.fixDays).toBe(60);
    // The UI formats every time in the property's zone: it gets the IANA zone with the rules.
    expect(tx.ok && tx.data.rules.timeZone).toBe('America/Chicago');
    expect(tx.ok && tx.data.rules.clocks.map((c) => c.source)).toEqual(['Tex. Prop. Code §27.004(a)', 'Tex. Prop. Code §27.004(b)', 'Tex. Prop. Code §27.004(b)(1), (i)', 'Tex. Prop. Code §27.004(b)']);
    expect((await svc.saveSetup(me, { rulesPack: 'US-CA' })).ok).toBe(true);
    const ca = await svc.getDashboard(me);
    expect(ca.ok && ca.data.rules.timeZone).toBe('America/Los_Angeles');
    expect(ca.ok && ca.data.rules.clocks.map((c) => c.source)).toEqual(['Cal. Civ. Code §913', 'Cal. Civ. Code §916', 'Cal. Civ. Code §917', 'Cal. Civ. Code §921']);
    // The kept India pack is never offered: not in the picker list, refused on save, and a stored id falls back to Texas.
    expect(Object.keys(RULES)).toEqual(['US-TX', 'US-CA']);
    const ind = await svc.saveSetup(me, { rulesPack: 'IN-RERA' });
    expect(!ind.ok && ind.error.message).toBe('Rules must be one of US-TX, US-CA.');
    const rep = await svc.createFlatReport(me, { unitId: 'A-12-1204' });
    const page = rep.ok ? confluence.pages.get(rep.data.pageId) : undefined;
    expect(page?.body).toContain('Civ. Code §913');
    expect(page?.body).not.toMatch(/RERA|India|possession/i);
    expect((await svc.saveSetup(me, { rulesPack: 'XX' })).ok).toBe(false);
  });
});

describe('after closing the owner answers "Is it fixed?", not a punch list signature', () => {
  it('the owner view asks the warranty question on each fixed item; yes is kept, no reopens it as a comeback', async () => {
    const { svc, persona } = await setup();
    await persona('tenant', { unitId: 'A-03-0302' });
    const tv = await svc.tenantView(me);
    if (!tv.ok) throw new Error(tv.error.message);
    // The demo closed on its handover date months ago: the owner's step is the warranty question.
    expect(tv.data.ownerStep).toBe('warranty');
    const fixed = tv.data.snags.find((x) => x.status.label === 'Proven')!;
    expect(fixed.canConfirm).toBe(true);
    // Only items in the owner's own home.
    expect((await svc.tenantConfirmFixed(me, { ref: 'HL-3', fixed: true })).ok).toBe(false);
    expect((await svc.tenantConfirmFixed(me, { ref: fixed.ref, fixed: true })).ok).toBe(true);
    const after = await svc.tenantView(me);
    const same = after.ok ? after.data.snags.find((x) => x.ref === fixed.ref) : undefined;
    expect(same).toMatchObject({ canConfirm: false, confirmedAt: expect.any(String) });
    expect((await svc.tenantConfirmFixed(me, { ref: fixed.ref, fixed: false })).ok).toBe(false);

    await persona('tenant', { unitId: 'A-05-0504' });
    const tv2 = await svc.tenantView(me);
    const item = tv2.ok ? tv2.data.snags.find((x) => x.canConfirm) : undefined;
    const no = await svc.tenantConfirmFixed(me, { ref: item!.ref, fixed: false, note: 'The outlet is dead again' });
    expect(no.ok && no.data.comeback).toMatch(/^HL-\d+$/);
    const tv3 = await svc.tenantView(me);
    expect(tv3.ok && tv3.data.snags.find((x) => x.ref === item!.ref)).toMatchObject({ canConfirm: false, cameBack: true });
    expect(tv3.ok && tv3.data.snags.some((x) => x.reportedBy === 'you' && x.description.startsWith(`Came back after ${item!.ref}`))).toBe(true);
  });
});

describe('the name shown for the viewer', () => {
  it('demo mode shows the fictional persona for the role acted in; a real site says You', () => {
    const { svc } = makeService();
    const demo: Viewer = { accountId: 'me', role: 'witness', actorId: 'me:witness', demoMode: true, persona: 'developer' };
    expect(svc.nameOf('me:contractor', demo)).toBe('Ray Kim (contractor)');
    expect(svc.nameOf('me:witness', demo)).toBe('Aaron Price (witness)');
    expect(svc.nameOf('me:qa', demo)).toBe('Paula Nash (QA)');
    expect(svc.nameOf('me:approver', demo)).toBe('Megan Shaw (approver)');
    // Someone else on a demo site is still a teammate, never a persona.
    expect(svc.nameOf('other:qa', demo)).toBe('Teammate \u2026ther (qa)');
    // A real site: one account, one role, no role part on the actor.
    expect(svc.nameOf('me', { ...demo, actorId: 'me', demoMode: false })).toBe('You');
  });
});
