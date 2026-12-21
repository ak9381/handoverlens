// The 17 Dec second competitor review (COMPETE-PERSONAS-17DEC-B): labels that say what a tap pays and holds, an honest
// comeback headline, one demo clock, the owner's date, the crew door code and agent activity totals.
import { describe, expect, it } from 'vitest';
import { claimLabels } from '../src/core/claim';
import { money } from '../src/core/bill';
import { makeService } from './helpers';
import { gateAtClose, VP_SMALL_N, type ItemFacts } from '../src/core/trail';
import { gateLine, proofWords } from '../static/building/src/vpMath';
import { execFileSync } from 'node:child_process';
import { doorFromQr, doorQrText, qrModules } from '../src/core/qr';
import { activityTotals, lookActivity, totalsLine, type ActivityEntry } from '../src/core/activity';
import { lookDiscipline } from '../src/core/look';


const me = { accountId: 'akash' };
const usd = (n: number) => money(n, 'USD');

async function demo() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}

describe('1. the claim buttons say what they pay and hold', () => {
  it('Accept pays the seen crew and the over-allowance piece; crew not seen stays held', () => {
    expect(claimLabels({ claimed: 5, unit: 'crew', seen: 3 }, { amount: 320, held: 640 }, usd)).toEqual({
      accept: 'Accept: pays 3 seen, $320 over allowance; $640 stays held until crew evidence',
      sendBack: 'Send back: $960 stays held',
    });
    expect(claimLabels({ claimed: 5, unit: 'crew', seen: 3 }, undefined, usd)).toEqual({ accept: 'Accept: pays 3 seen; 2 not seen stay held', sendBack: 'Send back' });
    expect(claimLabels({ claimed: 12, unit: 'kg grout' }, { amount: 40 }, usd).accept).toBe('Accept: pays $40 over allowance');
    expect(claimLabels({ claimed: 12, unit: 'kg grout' }, undefined, usd).accept).toBe('Accept 12 kg grout');
  });

  it("HL-10 step 6: the label's amounts are the bill rules' own, and Accept moves only the over-allowance piece", async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    const c = await m.svc.getSnagChain(me, { issueKey: 'HL-10' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const rel = c.data.stages.find((s) => s.seq === 6)!.claimRelease!;
    expect(rel.amount).toBeGreaterThan(0);
    expect(rel.held).toBeGreaterThan(0);
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Access delay' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'approver' });
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!before.ok || !after.ok) throw new Error('sheet');
    expect(Number((after.data.money.certified - before.data.money.certified).toFixed(2))).toBe(rel.amount);
    expect(after.data.money.byReason.not_seen).toBeGreaterThanOrEqual(rel.held!);
  });
});

describe('2. the comeback headline says what the gate checked when each item closed', () => {
  const fact = (issueKey: string, o: { lane?: 'quick' | 'proven'; proven?: number; total?: number; plan?: boolean; signedAt?: string } = {}) =>
    ({ snag: { issueKey, lane: o.lane ?? 'proven', signedAt: o.signedAt ?? '2026-11-20T10:00:00Z' }, ...(o.plan === false ? {} : { plan: { procedureId: 'MS-WP-03' } }), records: [], stepName: () => undefined, proven: o.proven ?? 8, total: o.total ?? 8 }) as unknown as ItemFacts;

  it('weak: a quick fix, no plan or a step left unproven; changed: proven, then the procedure was tightened; full otherwise', () => {
    const g = gateAtClose([fact('HL-1', { lane: 'quick' }), fact('HL-2', { proven: 6 }), fact('HL-3', { plan: false }), fact('HL-4'), fact('HL-5', { signedAt: '2026-12-10T10:00:00Z' })], [{ procedureId: 'MS-WP-03', decidedAt: '2026-12-01T09:00:00Z' }, { procedureId: 'MS-EL-02', decidedAt: '2026-12-02T09:00:00Z' }]);
    expect(g.weak).toEqual(['HL-1', 'HL-2', 'HL-3']);
    expect(g.changed).toEqual([{ keys: ['HL-4'], procedureId: 'MS-WP-03', on: '2026-12-01T09:00:00Z' }]);
    expect(g.full).toEqual(['HL-5']);
  });

  it('the sentence', () => {
    const day = () => 'Dec 1, 2026';
    expect(gateLine({ weak: [], changed: [], full: ['a', 'b'] }, day)).toBe('All 2 were signed off with every step proven.');
    expect(gateLine({ weak: ['a'], changed: [], full: [] }, day)).toBe('It was signed off before every step needed proof.');
    expect(gateLine({ weak: ['a', 'b', 'c', 'd'], changed: [], full: ['e'] }, day)).toBe('4 signed off before every step needed proof and 1 with every step proven.');
    expect(gateLine({ weak: ['a'], changed: [{ keys: ['b', 'c'], procedureId: 'MS-WP-03', on: 'x' }], full: ['d'] }, day)).toBe('1 signed off before every step needed proof, 2 signed off before MS-WP-03 was tightened on Dec 1, 2026 and 1 with every step proven.');
    expect(gateLine({ weak: [], changed: [], full: [] }, day)).toBeNull();
  });

  it("the failed step's proof in the procedure's words", () => {
    expect(proofWords('Photo of the finished area', true)).toBe('Its only proof is a photo of the finished area.');
    expect(proofWords('Photos of the backer rod.')).toBe('Its proof is photos of the backer rod.');
    expect(proofWords('Image of the gauge')).toBe('Its proof is an image of the gauge.');
  });

  it('the reopen rate stays a count, said so far, until 30 closed items', async () => {
    expect(VP_SMALL_N).toBe(30);
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'vp' });
    const s = await m.svc.getVpSummary(me, {});
    if (!s.ok) throw new Error(JSON.stringify(s));
    expect(s.data.rework.rate).toBe('5 of 8');
    // The demo's five comebacks all passed the gate with every step proven: the weak point is step 8's one photo.
    expect(s.data.rework.gate).toEqual({ weak: [], changed: [], full: ['HL-9', 'HL-14', 'HL-16', 'HL-21', 'HL-22'] });
    const step8 = s.data.contractors.flatMap((c) => c.byStep).find((g) => g.procedureId === 'MS-WP-03' && g.stepNo === 8)!;
    expect(step8).toMatchObject({ evidence: 'Photo of the finished area', photoOnly: true });
  });
});

describe('3. one demo clock and a late ask', () => {
  it('the seed asks for the first missing step photo five working days back: late after a reset, no money moved', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const s = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!s.ok) throw new Error(JSON.stringify(s));
    const p = s.data.money.units.flatMap((u) => u.pieces).find((x) => x.reason === 'proof_missing')!;
    // The test clock is Sun Dec 6, 2026: five working days back is Mon Nov 30, due two working days later.
    expect(p).toMatchObject({ issueKey: 'HL-19', seq: 6, askedOn: '2026-11-30', askDue: '2026-12-02', askLate: true, askedBy: expect.stringMatching(/\(approver\)$/) });
    // The pay app came in that day too, after the work it bills and before the ask.
    expect(s.data.importedAt.slice(0, 10)).toBe('2026-11-30');
    expect(s.data.money.certified).toBe(1521.6);
    const v = await m.svc.getVpSummary(me, {});
    expect(v.ok && v.data.timeZone).toBeTruthy();
  });
});

describe('5. the door sign QR code', () => {
  const qrencode = (() => {
    try {
      execFileSync('qrencode', ['-V'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();

  // The qrencode tool (libqrencode) is the reference where it is installed: one of our eight masks is its matrix bit for bit.
  it.skipIf(!qrencode)('matches libqrencode module for module (version 1, level M)', () => {
    for (const t of [doorQrText('K7Q2XM'), doorQrText('ABCDEF'), doorQrText('Z9Z9Z9'), 'HELLO WORLD']) {
      const ref = execFileSync('qrencode', ['-t', 'ASCII', '-l', 'M', '-v', '1', '-m', '0', t]).toString().split('\n').filter(Boolean).map((l) => Array.from({ length: 21 }, (_, x) => l[x * 2] === '#'));
      expect([0, 1, 2, 3, 4, 5, 6, 7].some((m) => JSON.stringify(qrModules(t, m)) === JSON.stringify(ref)), t).toBe(true);
    }
  });

  it('a 21 x 21 code with its three finders; too long or outside the alphanumeric set is refused', () => {
    const m = qrModules(doorQrText('HNTX2C'));
    expect(m).toHaveLength(21);
    for (const [x, y] of [[0, 0], [14, 0], [0, 14]]) expect([m[y][x], m[y + 1][x + 1], m[y + 3][x + 3], m[y][x + 6]]).toEqual([true, false, true, true]);
    expect(() => qrModules('x'.repeat(5))).toThrow();
    expect(() => qrModules('A'.repeat(21))).toThrow();
  });

  it('reads only a door sign: the prefix and 6 characters', () => {
    expect(doorFromQr('SSF-DOOR:HNTX2C')).toBe('HNTX2C');
    expect(doorFromQr(' ssf-door:hntx2c ')).toBe('HNTX2C');
    expect(doorFromQr('HNTX2C')).toBeUndefined();
    expect(doorFromQr('https://example.com')).toBeUndefined();
    expect(doorFromQr('SSF-DOOR:HNTX2C7')).toBeUndefined();
  });
});

describe('7. Agent activity top line', () => {
  const row = (o: Partial<ActivityEntry>): ActivityEntry => ({ at: '2026-12-15T10:00:00Z', action: 'explain-block', by: 'a', kind: 'ok', summary: 's', citations: [], ...o });

  it('totals the kept rows, and counts a kept trade once per item, after triage only', () => {
    const rows = [
      row({ at: '2026-12-16T10:00:00Z', action: 'photo-look', issueKey: 'HL-1', trade: 'plumber', ms: 3000, neurons: 19 }),
      row({ at: '2026-12-16T09:00:00Z', action: 'photo-look', issueKey: 'HL-1', trade: 'electrician', ms: 2000, neurons: 11 }),
      row({ at: '2026-12-15T10:00:00Z', action: 'photo-look', issueKey: 'HL-2', trade: 'electrician', ms: 1000 }),
      row({ at: '2026-12-14T10:00:00Z', action: 'photo-look', issueKey: 'HL-3', trade: 'plumber' }),
      row({ at: '2026-12-13T10:00:00Z', ms: 1500, sample: true }),
    ];
    const items: Record<string, { discipline: string; triage: string }> = { 'HL-1': { discipline: 'plumbing', triage: 'accepted' }, 'HL-2': { discipline: 'plumbing', triage: 'accepted' }, 'HL-3': { discipline: 'plumbing', triage: 'pending' } };
    const t = activityTotals(rows, (k) => items[k], lookDiscipline);
    expect(t).toEqual({ calls: 5, ms: 7500, neurons: 30, samples: 1, since: '2026-12-13T10:00:00Z', trade: { kept: 1, of: 2 } });
    expect(totalsLine(t)).toBe('5 calls since Dec 13, 7.5 s in all, about 30 neurons (1 of them written when Skyline was set up). The site engineer kept the suggested trade 1 of 2.');
    expect(totalsLine({ calls: 0, ms: 0, neurons: 0, samples: 0, trade: { kept: 0, of: 0 } })).toBe('');
  });

  it("a photo read row keeps the reader's trade only when the read is ready", () => {
    expect(lookActivity('HL-1', { round: 1, seen: 'A stain', status: 'ready', model: 'sample', at: '2026-12-16T10:00:00Z', trade: 'plumber' }).trade).toBe('plumber');
    expect(lookActivity('HL-1', { round: 1, seen: '', status: 'error', model: 'sample', at: '2026-12-16T10:00:00Z', trade: 'plumber' }).trade).toBeUndefined();
  });

  it('the demo: six sample calls and the seeded phone capture the site engineer routed to the suggested trade', async () => {
    const m = await demo();
    // The rows Reset writes (the sample Rovo calls and the seeded phone capture's photo read).
    await m.svc.seedActivity(me, (await m.store.getSettings()).seedKeys ?? []);
    await m.svc.setActingRole(me, { role: 'qa' });
    const r = await m.svc.agentActivity(me);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.totals.samples).toBe(r.data.totals.calls);
    expect(r.data.totals.trade).toEqual({ kept: 1, of: 1 });
  });
});
