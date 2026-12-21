// The video story (demo mode, Jira admin only): one punch item, HL-10, put into a known state for each part of the
// demo video, so the film can show it raised, planned, refused early, then refused on the claim, then billed.
import { describe, expect, it } from 'vitest';
import { labourDayLine } from '../src/core/muster';
import { sheetTotalsLine } from '../src/core/runningBill';
import { SEED_SNAGS } from '../src/seed/demodev';
import type { VideoStory } from '../src/service/service';
import { makeService, photo } from './helpers';

const admin = { accountId: 'akash' };
const HL10 = `HL-${SEED_SNAGS.findIndex((s) => s.claim?.seen !== undefined) + 1}`;
type M = ReturnType<typeof makeService>;

async function seeded(): Promise<M> {
  const m = makeService();
  await m.svc.seedDemo(admin, {});
  // Demo tools are per site and off by default: an admin turns them on in Setup.
  await m.store.putSettings({ ...(await m.store.getSettings()), demoTools: true });
  return m;
}

/** Runs one video story button the way the page does: part after part until there is no next. */
async function story(m: M, step: VideoStory, caller = admin) {
  let part: number | undefined = 0;
  let calls = 0;
  let last;
  while (part !== undefined) {
    const r = await m.svc.videoStory(caller, { story: step, part });
    if (!r.ok) throw new Error(JSON.stringify(r));
    last = r.data;
    part = r.data.next;
    if (++calls > 5) throw new Error('too many parts');
  }
  return { ...last!, calls };
}

async function headline(m: M, key = HL10) {
  const g = await m.svc.requestClose(admin, { issueKey: key });
  if (!g.ok) throw new Error(JSON.stringify(g));
  return g.data.explanationText.split('\n')[0];
}

/** One item's stored chain, as plain data (the audit by action and key only). */
async function chainOf(m: M, key: string) {
  return {
    snag: await m.store.getSnag(key),
    rca: await m.store.getRca(key),
    plan: await m.store.getPlan(key),
    payer: await m.store.getPayer(key),
    records: (await m.store.listRecords(key)).sort((a, b) => a.key.localeCompare(b.key)),
    audit: (await m.store.listAudit(key)).map((a) => [a.key, a.action]),
    jira: m.jira.issues.get(key)?.status,
  };
}

/** What HL-10 touches beyond its chain: WO-113's musters, its two bills, and the bill check for WO-113. */
async function billsOf(m: M) {
  await m.svc.setActingRole(admin, { role: 'approver' });
  const sheet = async (billNo: string) => {
    const r = await m.svc.runningBillSheet(admin, { woId: 'WO-113', billNo });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return { status: r.data.status, totals: sheetTotalsLine(r.data.sheet), lines: r.data.sheet.lines.map((l) => [l.certifiable, l.reasons]) };
  };
  const st = await m.svc.billStatement(admin, { woId: 'WO-113' });
  if (!st.ok) throw new Error(JSON.stringify(st));
  const out = {
    musters: (await m.store.listMusters('WO-113')).map((x) => [x.day, x.headcount, x.recordedAt]),
    ra1: await sheet('RA-1'),
    ra2: await sheet('RA-2'),
    rows: st.data.statements[0].rows.map((r) => [r.issueKey, r.seq, r.status, r.crewClaimed]),
    days: st.data.statements[0].labour?.days.map((d) => [d.day, labourDayLine(d), d.certified]),
    wo: (await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113'),
  };
  await m.svc.setActingRole(admin, { role: 'qa' });
  return out;
}

async function others(m: M) {
  const keys = (await m.store.getSettings()).seedKeys!.filter((k) => k !== HL10);
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = await chainOf(m, k);
  const wos = (await m.store.listWorkOrders()).filter((w) => w.woId !== 'WO-113');
  for (const w of wos) out[`musters ${w.woId}`] = await m.store.listMusters(w.woId);
  return out;
}

describe('video story: HL-10 from raise to bill', () => {
  it('1. Just raised: raised with the photo and frozen text, routed to AquaSeal WO-113, no cause, no plan, no steps, Jira To Do', async () => {
    const m = await seeded();
    const r = await story(m, 'raised');
    expect(r).toMatchObject({ issueKey: HL10, story: 'raised', filmNext: expect.stringContaining('Rovo') });
    const c = await chainOf(m, HL10);
    expect(c.snag).toMatchObject({ state: 'raised', woId: 'WO-113', rawText: SEED_SNAGS[9].rawText, unitId: 'A-14-1401', room: 'Hall bath' });
    expect(c.snag?.photoKey).toBe(`seed/${HL10}/raised/a`);
    expect(c.rca).toBeUndefined();
    expect(c.plan).toBeUndefined();
    expect(c.records).toEqual([]);
    expect(c.jira).toBe('To Do');
    const chain = await m.svc.getSnagChain(admin, { issueKey: HL10 });
    expect(chain.ok && chain.data.workorder?.contractorName).toBe('AquaSeal Contractors');
    expect(await headline(m)).toBe(`Can't close ${HL10}: no root cause or fix plan yet.`);
  });

  it('2. Plan approved, 2 steps in: cause confirmed, MS-WP-03 plan approved, steps 1 and 2 drawn, Jira In Progress, Done refused 6 of 8', async () => {
    const m = await seeded();
    await story(m, 'raised');
    const r = await story(m, 'two_steps');
    expect(r.headline).toBe(`Can't close ${HL10}: 6 of 8 steps left.`);
    const c = await chainOf(m, HL10);
    expect(c.snag?.state).toBe('in_progress');
    expect(c.rca).toMatchObject({ status: 'confirmed' });
    expect(c.plan).toMatchObject({ status: 'approved', procedureId: 'MS-WP-03' });
    expect(c.records.map((x) => [x.seq, x.photoKey])).toEqual([[1, `seed/${HL10}/1/a`], [2, `seed/${HL10}/2/a`]]);
    expect(c.jira).toBe('In Progress');
    expect(await headline(m)).toBe(`Can't close ${HL10}: 6 of 8 steps left.`);
    const chain = await m.svc.getSnagChain(admin, { issueKey: HL10 });
    expect(chain.ok && chain.data.stages.map((s) => s.status)).toEqual(['verified', 'verified', 'open', 'locked', 'locked', 'locked', 'locked', 'locked']);
    expect(chain.ok && chain.data.gate.missing[0].citation?.pageTitle).toContain('MS-WP-03');
    // Jira's own Done (the validator) refuses with the same words.
    expect(await m.jira.transition(HL10, 'done')).toBe(false);
    expect((await m.svc.validateClose(HL10)).errorMessage).toContain(`Can't close ${HL10}: 6 of 8 steps left.`);
  });

  it('3. All steps in, claim waiting: claimed 5, allowance 2, muster 3, the site engineer 3, RA-2 imported; Done refused on the claim', async () => {
    const m = await seeded();
    await story(m, 'two_steps');
    await story(m, 'claim');
    const c = await chainOf(m, HL10);
    expect(c.records.map((x) => x.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(c.records.find((x) => x.seq === 6)).toMatchObject({ crew: 5, witnessCrew: 3 });
    expect(c.jira).toBe('In Progress');
    // Eight photos are in: the headline names the claim, never "1 of 8 steps left" (judge J, fix 2).
    expect(await headline(m)).toBe(`Can't close ${HL10}: 1 claim to check.`);
    const g = await m.svc.requestClose(admin, { issueKey: HL10 });
    expect(g.ok && g.data.missing.map((x) => [x.code, x.seq])).toEqual([['CLAIM_NOT_REVIEWED', 6]]);
    expect(await m.jira.transition(HL10, 'done')).toBe(false);
    const b = await billsOf(m);
    const six = b.days!.find((d) => String(d[1]).startsWith('claimed 5'));
    expect(six).toEqual([expect.any(String), 'claimed 5, seen on site 3, procedure allows 2', 2]);
    expect(b.ra2).toMatchObject({ status: 'imported', totals: 'Billed $11,820; Ready to certify $620; Pay app #2 held $11,200' });
  });

  it('4. Back to the normal demo: exactly what Reset gives HL-10 (chain, Jira, musters, bills), from any step', async () => {
    const m = await seeded();
    await m.svc.resetDemo(admin);
    const want = { chain: await chainOf(m, HL10), bills: await billsOf(m) };
    for (const from of ['raised', 'two_steps', 'claim'] as const) {
      await story(m, from);
      await story(m, 'normal');
      expect({ chain: await chainOf(m, HL10), bills: await billsOf(m) }).toEqual(want);
    }
  });

  it('every button is idempotent and leaves every other demo item, and other work orders\' musters, as they were', async () => {
    const m = await seeded();
    // Some live work elsewhere first, so "untouched" means more than "back to the seed".
    await m.svc.setActingRole({ accountId: 'mike' }, { role: 'contractor', company: 'AquaSeal Contractors' });
    expect((await m.svc.recordStage({ accountId: 'mike' }, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, { accountId: 'mike' }, 'HL-3', 'x3') })).ok).toBe(true);
    const before = await others(m);
    for (const step of ['raised', 'two_steps', 'claim', 'normal'] as const) {
      await story(m, step);
      const once = { chain: await chainOf(m, HL10), bills: await billsOf(m) };
      await story(m, step);
      expect({ chain: await chainOf(m, HL10), bills: await billsOf(m) }).toEqual(once);
      expect(await others(m)).toEqual(before);
    }
  });

  it('a certified RA-2 from an earlier take goes back to imported, so the bill numbers read the same at every step', async () => {
    const m = await seeded();
    await m.svc.setActingRole(admin, { role: 'approver' });
    // Bills certify in order (RA-1 before RA-2).
    expect((await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    expect((await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-2' })).ok).toBe(true);
    await story(m, 'claim');
    expect((await billsOf(m)).ra2.status).toBe('imported');
  });

  it('is for a Jira admin only, and changes nothing for anyone else', async () => {
    const m = await seeded();
    m.jira.admins = new Set(['akash']);
    const before = await chainOf(m, HL10);
    const r = await m.svc.videoStory({ accountId: 'mallory' }, { story: 'raised' });
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
    expect(await chainOf(m, HL10)).toEqual(before);
  });

  it('is off by default on every site, turned on per site by a Jira admin, and the environment can only switch it off (audit #10)', async () => {
    const m = makeService();
    await m.svc.seedDemo(admin, {});
    m.jira.admins = new Set(['akash']);
    const off = await m.svc.getSetup(admin);
    expect(off.ok && off.data.demoTools).toBe(false);
    const r = await m.svc.videoStory(admin, { story: 'raised' });
    expect(!r.ok && r.error.message).toBe('Turn on Walkthrough tools in SmartSnagFix setup first.');
    expect((await m.svc.saveSetup({ accountId: 'mallory' }, { demoTools: true })).ok).toBe(false);
    expect((await m.svc.saveSetup(admin, { demoTools: true })).ok).toBe(true);
    const on = await m.svc.getSetup(admin);
    expect(on.ok && on.data.demoTools).toBe(true);
    expect((await m.svc.videoStory(admin, { story: 'raised' })).ok).toBe(true);
    // The kill switch (HL_DEMO_TOOLS=off) wins over the site's setting.
    (m.svc as unknown as { deps: { demoTools?: boolean } }).deps.demoTools = false;
    const killed = await m.svc.getSetup(admin);
    expect(killed.ok && [killed.data.demoTools, killed.data.demoToolsAllowed]).toEqual([false, false]);
    expect((await m.svc.videoStory(admin, { story: 'raised' })).ok).toBe(false);
  });

  it('is refused outside demo mode, before the demo is loaded, and for an unknown button', async () => {
    const m = await seeded();
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false });
    const r = await m.svc.videoStory(admin, { story: 'raised' });
    expect(!r.ok && r.error.message).toBe('The walkthrough buttons only work in one-person mode.');
    const fresh = makeService();
    const n = await fresh.svc.videoStory(admin, { story: 'raised' });
    expect(!n.ok && n.error.message).toBe('Set up Skyline first.');
    const bad = await (await seeded()).svc.videoStory(admin, { story: 'nope' as VideoStory });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
  });

  it('runs in two short calls (Forge stops a call at 25 s): the chain first, then the bills', async () => {
    const m = await seeded();
    await m.svc.setActingRole(admin, { role: 'approver' });
    await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-1' });
    await m.svc.certifyRunningBill(admin, { woId: 'WO-113', billNo: 'RA-2' });
    const first = await m.svc.videoStory(admin, { story: 'raised', part: 0 });
    expect(first.ok && first.data.next).toBe(1);
    // Part 0 wrote the chain and left the bills; part 1 does the bills and leaves the chain.
    expect((await m.store.getSnag(HL10))?.state).toBe('raised');
    expect((await m.store.getRunningBill('WO-113#RA-2'))?.status).toBe('certified');
    const chain = await chainOf(m, HL10);
    const second = await m.svc.videoStory(admin, { story: 'raised', part: 1 });
    expect(second.ok && second.data.next).toBeUndefined();
    expect((await m.store.getRunningBill('WO-113#RA-2'))?.status).toBe('imported');
    expect(await chainOf(m, HL10)).toEqual(chain);
    expect((await story(m, 'claim')).calls).toBe(2);
    // A part number out of range is refused, not guessed.
    expect((await m.svc.videoStory(admin, { story: 'raised', part: 2 })).ok).toBe(false);
  });
});

describe('video story: the live flow still works from each step', () => {
  const sam = { accountId: 'sam' };
  const priya = { accountId: 'priya' };
  const mike = { accountId: 'mike' };
  const lee = { accountId: 'lee' };
  const as = async (m: M, who: { accountId: string }, role: 'qa' | 'approver' | 'contractor') =>
    m.svc.setActingRole(who, { role, ...(role === 'contractor' ? { company: 'AquaSeal Contractors' } : {}) });

  it('from Just raised: a plan is proposed, the cause recorded and confirmed, the plan approved, Jira moves to In Progress', async () => {
    const m = await seeded();
    await story(m, 'raised');
    await as(m, sam, 'qa');
    const p = await m.svc.proposeFromProcedure(sam, { issueKey: HL10 });
    expect(p.ok && p.data.procedureId).toBe('MS-WP-03');
    await as(m, mike, 'contractor');
    expect((await m.svc.recordRca(mike, { issueKey: HL10, method: 'moisture reading and opening up', causeClass: 'workmanship', note: 'Diverter joint not sealed', photoKey: await photo(m.svc, mike, HL10, 'rca') })).ok).toBe(true);
    expect((await m.svc.reviewRca(sam, { issueKey: HL10, decision: 'confirm' })).ok).toBe(true);
    await as(m, priya, 'approver');
    expect((await m.svc.reviewPlan(priya, { issueKey: HL10, decision: 'approve' })).ok).toBe(true);
    expect(m.jira.issues.get(HL10)?.status).toBe('In Progress');
    expect(await headline(m)).toBe(`Can't close ${HL10}: 8 of 8 steps left.`);
  });

  it('from Plan approved, 2 steps in: the contractor records step 3 and the gate counts it', async () => {
    const m = await seeded();
    await story(m, 'two_steps');
    await as(m, mike, 'contractor');
    const r = await m.svc.recordStage(mike, { issueKey: HL10, seq: 3, photoKey: await photo(m.svc, mike, HL10, 's3') });
    expect(r.ok).toBe(true);
    expect(await headline(m)).toBe(`Can't close ${HL10}: 5 of 8 steps left.`);
  });

  it('from All steps in: the claim is accepted, HL-10 signed and Done, RA-2 certified; the live numbers per step', async () => {
    const m = await seeded();
    await story(m, 'claim');
    const before = await billsOf(m);
    // Live numbers before the claim is decided (DEMO-PLAN-V2, "Live numbers per stage").
    const sixDay = (b: typeof before) => b.days!.find((d) => String(d[1]).startsWith('claimed 5'));
    expect(sixDay(before)?.slice(1)).toEqual(['claimed 5, seen on site 3, procedure allows 2', 2]);
    expect(before.ra2.totals).toBe('Billed $11,820; Ready to certify $620; Pay app #2 held $11,200');
    expect(before.ra1.totals).toBe('Billed $11,681.60; Ready to certify $1,521.60; Pay app #1 held $10,160');

    await as(m, lee, 'qa');
    expect((await m.svc.reviewClaim(lee, { issueKey: HL10, seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' })).ok).toBe(true);
    expect((await m.svc.requestClose(lee, { issueKey: HL10 })).ok && (await headline(m))).toBe(`${HL10} can close: all 8 steps are proven. A site engineer who recorded no step can sign.`);
    const signed = await m.svc.signAndClose(lee, { issueKey: HL10 });
    expect(signed.ok && signed.data).toMatchObject({ state: 'closed', jiraMoved: true });
    expect(m.jira.issues.get(HL10)?.status).toBe('Done');

    // After the claim is accepted and HL-10 signed: that day certifies 3 (all seen on site), RA-1's labour line follows
    // the day, and RA-2 does not move (its labour is capped by the norm: 40 sq ft justifies 0.8 person-days).
    const after = await billsOf(m);
    expect(sixDay(after)?.slice(1)).toEqual(['claimed 5, seen on site 3, procedure allows 2', 3]);
    expect(after.ra2.totals).toBe('Billed $11,820; Ready to certify $620; Pay app #2 held $11,200');
    expect(after.ra1.totals).toBe('Billed $11,681.60; Ready to certify $2,241.60; Pay app #1 held $9,440');

    await as(m, priya, 'approver');
    // The costing engineer certifies in order: RA-1 first (a later bill is refused until then), then RA-2.
    expect((await m.svc.certifyRunningBill(priya, { woId: 'WO-113', billNo: 'RA-2' })).ok).toBe(false);
    expect((await m.svc.certifyRunningBill(priya, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    const cert = await m.svc.certifyRunningBill(priya, { woId: 'WO-113', billNo: 'RA-2' });
    expect(cert.ok).toBe(true);
    // RA-1 already certified that day's labour, so RA-2 pays only the inspected membrane (no double billing).
    expect((await billsOf(m)).ra2).toMatchObject({ status: 'certified', totals: 'Billed $11,820; Ready to certify $260; Pay app #2 held $11,560' });
  });
});
