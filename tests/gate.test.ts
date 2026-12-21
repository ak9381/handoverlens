import { describe, expect, it } from 'vitest';
import { evaluateGate, stageStatuses } from '../src/core/gate';
import type { FixPlan, Rca, Snag, StageRecord } from '../src/core/types';
import { procedure } from './helpers';

const proc = procedure('MS-WP-03');
const snag: Snag = { issueKey: 'HL-3', unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'leak', state: 'in_progress', raisedBy: 'u:qa', raisedAt: '2026-12-01T00:00:00Z', woId: 'WO-113' };
const rca: Rca = { issueKey: 'HL-3', method: 'm', causeClass: 'workmanship', note: 'n', status: 'confirmed', recordedBy: 'u:contractor', recordedAt: '2026-12-01T01:00:00Z', confirmedBy: 'u:qa', confirmedAt: '2026-12-01T02:00:00Z' };
const plan: FixPlan = { issueKey: 'HL-3', procedureId: 'MS-WP-03', pageId: proc.pageId, pageVersion: '3', proposedBy: 'u:qa', proposalSource: 'agent', status: 'approved', approvedBy: 'u:approver', approvedAt: '2026-12-01T03:00:00Z', stages: proc.steps.map((s, i) => ({ seq: i + 1, stepId: s.stepId })) };

// Step 8 starts a day after step 7: the ponding test holds 24 h first.
function rec(seq: number, over: Partial<StageRecord> = {}): StageRecord {
  const step = proc.steps[seq - 1];
  const r: StageRecord = { key: `HL-3#${seq}#1`, issueKey: 'HL-3', seq, attempt: 1, stepId: step.stepId, photoKey: `k${seq}`, photoSha: `s${seq}`, pinRoom: 'Master bath', recordedBy: 'u:contractor', recordedAt: seq === 8 ? '2026-12-03T08:00:00Z' : `2026-12-02T0${seq}:00:00Z`, pass: true };
  if (step.limit) r.reading = step.limit.op === '<=' ? step.limit.value / 2 : step.limit.value * 2;
  if (step.witness) Object.assign(r, { witnessBy: 'u:witness', witnessAt: `2026-12-02T0${seq}:30:00Z`, witnessDecision: 'witnessed' });
  return { ...r, ...over };
}
const full = () => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => rec(n));
const codes = (g: ReturnType<typeof evaluateGate>) => g.missing.map((m) => m.code);

describe('evaluateGate', () => {
  it('a report waiting for the site engineer\'s review says triage first, not "no root cause or fix plan yet"; it still cannot close', () => {
    const g = evaluateGate({ snag: { ...snag, state: 'raised', triage: 'pending', source: 'field' }, rca: null, plan: null, records: [], procedure: proc });
    expect(g.allowed).toBe(false);
    expect(g.explanationText.split('\n')[0]).toBe('Review HL-3: check the trade and room.');
    expect(g.explanationText).not.toMatch(/no root cause or fix plan yet/);
    const quick = evaluateGate({ snag: { ...snag, state: 'raised', triage: 'pending', lane: 'quick', woId: '' }, rca: null, plan: null, records: [], procedure: proc });
    expect(quick.explanationText.split('\n')[0]).toBe('Review HL-3: check the trade and room.');
    // Accepted: the chain's own words again.
    expect(evaluateGate({ snag: { ...snag, state: 'raised', triage: 'accepted' }, rca: null, plan: null, records: [], procedure: proc }).explanationText.split('\n')[0]).toBe("Can't close HL-3: no root cause or fix plan yet.");
  });

  it('allows a complete, independent chain', () => {
    const g = evaluateGate({ snag, rca, plan, records: full(), procedure: proc });
    expect(g.allowed).toBe(true);
    expect(g.counts).toEqual({ total: 8, recorded: 8, verified: 8, beforeClosingMissing: 0 });
  });
  it('wow: only steps 1-2 recorded lists 6 steps, 4 before closing', () => {
    const g = evaluateGate({ snag, rca, plan, records: [rec(1), rec(2)], procedure: proc });
    expect(g.allowed).toBe(false);
    expect(codes(g).filter((c) => c === 'STEP_NOT_RECORDED')).toHaveLength(6);
    expect(g.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");
    expect(g.missing[0].citation?.stepNo).toBe(3);
    expect(g.missing[0].citation?.url).toContain('MS-WP-03');
    // The reason is said once, then one line per step cited by its code, not the page title.
    const lines = g.explanationText.split('\n');
    expect(lines[1]).toBe('Not recorded yet:');
    expect(lines[2]).toMatch(/^- Step 3, [a-z].* \[MS-WP-03, step 3\]\(https:\/\/[^)]+\)$/);
    expect(lines.filter((l) => l.startsWith('- Step'))).toHaveLength(6);
    expect(g.explanationText).not.toMatch(/not recorded\./);
    expect(lines.at(-1)).toBe('Open the punch item to record the missing steps.');
  });
  it('headline says what is missing in words before an approved plan, never "8 of 8 steps left" or "2 items still open"', () => {
    const head = (g: ReturnType<typeof evaluateGate>) => g.explanationText.split('\n')[0];
    expect(head(evaluateGate({ snag, rca: null, plan: null, records: [], procedure: proc }))).toBe("Can't close HL-3: no root cause or fix plan yet.");
    expect(head(evaluateGate({ snag, rca, plan: null, records: [], procedure: proc }))).toBe("Can't close HL-3: no fix plan yet.");
    expect(head(evaluateGate({ snag, rca, plan: { ...plan, status: 'proposed' }, records: [], procedure: proc }))).toBe("Can't close HL-3: fix plan not approved yet.");
    expect(head(evaluateGate({ snag, rca: { ...rca, status: 'recorded' }, plan: { ...plan, status: 'proposed' }, records: [], procedure: proc }))).toBe("Can't close HL-3: root cause not confirmed by the site engineer; fix plan not approved yet.");
    expect(head(evaluateGate({ snag, rca: null, plan: { ...plan, status: 'proposed' }, records: [], procedure: proc }))).toBe("Can't close HL-3: no root cause or approved fix plan yet.");
    // Every step proven but the cause was confirmed by its recorder: the headline names it.
    expect(head(evaluateGate({ snag, rca: { ...rca, confirmedBy: 'u:contractor' }, plan, records: full(), procedure: proc }))).toBe("Can't close HL-3: cause confirmed by the person who recorded it.");
  });
  it('quick fix with no contractor yet: the headline names the contractor first, as the next step does', () => {
    const quick = { ...snag, lane: 'quick' as const, woId: '' };
    expect(evaluateGate({ snag: quick, rca: null, plan: null, records: [], procedure: proc }).explanationText).toBe("Can't close HL-3: no contractor yet, then the after photo.");
    expect(evaluateGate({ snag: { ...quick, woId: 'WO-113' }, rca: null, plan: null, records: [], procedure: proc }).explanationText).toBe("Can't close HL-3: needs the after photo.");
  });
  it('all steps photographed and only claims waiting: the headline counts the claims, not "1 of 8 steps left"', () => {
    const claim = { crew: 5, claimFlag: 'over' as const, claimReason: 'Crew over the allowance', headcountBy: 'u:qa', witnessCrew: 3 };
    const one = evaluateGate({ snag, rca, plan, records: full().map((r) => (r.seq === 6 ? { ...r, ...claim } : r)), procedure: proc });
    expect(one.explanationText.split('\n')[0]).toBe("Can't close HL-3: 1 claim to check.");
    const two = evaluateGate({ snag, rca, plan, records: full().map((r) => (r.seq === 6 || r.seq === 8 ? { ...r, ...claim } : r)), procedure: proc });
    expect(two.explanationText.split('\n')[0]).toBe("Can't close HL-3: 2 claims to check.");
    // A step still missing as well: the step count leads, as before.
    const gap = evaluateGate({ snag, rca, plan, records: full().filter((r) => r.seq !== 8).map((r) => (r.seq === 6 ? { ...r, ...claim } : r)), procedure: proc });
    expect(gap.explanationText.split('\n')[0]).toBe("Can't close HL-3: 2 of 8 steps left.");
    expect(gap.explanationText.split('\n').at(-1)).toBe('Open the punch item to record the missing steps.');
  });
  // Live run (judge 14c, HL-37): a claim-only item told the user to "record the missing steps" when none were missing.
  it('only a claim waiting: the text names the claim once and never says a step is missing or asks to record one', () => {
    const claim = { crew: 5, claimFlag: 'over' as const, claimReason: 'Claimed 5 crew, allowance 2', headcountBy: 'u:qa', witnessCrew: 3 };
    const g = evaluateGate({ snag, rca, plan, records: full().map((r) => (r.seq === 6 ? { ...r, ...claim } : r)), procedure: proc });
    const lines = g.explanationText.split('\n');
    expect(lines).toEqual([
      "Can't close HL-3: 1 claim to check.",
      expect.stringMatching(/^- Step 6, .*: claimed 5 crew, allowance 2; the engineer has to accept or send it back\. \[MS-WP-03, step 6\]\(https:\/\/[^)]+\)$/),
      'An engineer (the site engineer or an approver) who did not record the step accepts it with a reason or sends it back.',
    ]);
    expect(g.explanationText).not.toMatch(/missing|record the missing|record steps|not recorded/i);
  });
  it('one wording for a missing step, whether or not it is a before-closing step (the flag stays on the entry)', () => {
    const g = evaluateGate({ snag, rca, plan, records: [rec(1), rec(2)], procedure: proc });
    expect(new Set(g.missing.filter((m) => m.code === 'STEP_NOT_RECORDED').map((m) => m.why))).toEqual(new Set(['not recorded']));
    expect(g.missing.find((m) => m.seq === 3)?.beforeClosing).toBe(true);
    expect(g.missing.find((m) => m.seq === 4)?.beforeClosing).toBe(false);
  });
  it('RCA_NOT_CONFIRMED when missing, unconfirmed or self-confirmed', () => {
    expect(codes(evaluateGate({ snag, rca: null, plan, records: full(), procedure: proc }))).toContain('RCA_NOT_CONFIRMED');
    expect(codes(evaluateGate({ snag, rca: { ...rca, status: 'recorded' }, plan, records: full(), procedure: proc }))).toContain('RCA_NOT_CONFIRMED');
    expect(codes(evaluateGate({ snag, rca: { ...rca, confirmedBy: 'u:contractor' }, plan, records: full(), procedure: proc }))).toContain('RCA_NOT_CONFIRMED');
  });
  it('PLAN_NOT_APPROVED when proposed or self-approved', () => {
    expect(codes(evaluateGate({ snag, rca, plan: { ...plan, status: 'proposed' }, records: full(), procedure: proc }))).toContain('PLAN_NOT_APPROVED');
    expect(codes(evaluateGate({ snag, rca, plan: { ...plan, approvedBy: 'u:qa' }, records: full(), procedure: proc }))).toContain('PLAN_NOT_APPROVED');
  });
  it('REQUIRED_STEP_NOT_IN_PLAN when a required step was removed', () => {
    const p2 = { ...plan, stages: plan.stages.map((s) => (s.seq === 7 ? { ...s, removed: true } : s)) };
    expect(codes(evaluateGate({ snag, rca, plan: p2, records: full(), procedure: proc }))).toContain('REQUIRED_STEP_NOT_IN_PLAN');
  });
  it('PHOTO_MISSING, WRONG_ROOM, READING_MISSING, READING_OUT_OF_LIMIT', () => {
    const r = full();
    r[0] = rec(1, { photoKey: undefined });
    r[1] = rec(2, { pinRoom: 'Kitchen' });
    r[4] = rec(5, { reading: undefined });
    r[6] = rec(7, { reading: 5 });
    const c = codes(evaluateGate({ snag, rca, plan, records: r, procedure: proc }));
    expect(c).toEqual(expect.arrayContaining(['PHOTO_MISSING', 'WRONG_ROOM', 'READING_MISSING', 'READING_OUT_OF_LIMIT']));
  });
  it('ORDER_VIOLATION when a stage is recorded before the previous one', () => {
    const r = full();
    r[3] = rec(4, { recordedAt: '2026-12-02T00:30:00Z' });
    expect(codes(evaluateGate({ snag, rca, plan, records: r, procedure: proc }))).toContain('ORDER_VIOLATION');
  });
  it('WITNESS_PENDING and WITNESS_CONFLICT', () => {
    const r = full();
    r[4] = rec(5, { witnessBy: undefined, witnessDecision: undefined, witnessAt: undefined });
    r[6] = rec(7, { witnessBy: 'u:contractor' });
    const c = codes(evaluateGate({ snag, rca, plan, records: r, procedure: proc }));
    expect(c).toContain('WITNESS_PENDING');
    expect(c).toContain('WITNESS_CONFLICT');
  });
  it('SIGNER_CONFLICT only with forSign', () => {
    const input = { snag, rca, plan, records: full(), procedure: proc };
    expect(evaluateGate(input, { forSign: 'u:witness' }).allowed).toBe(true);
    expect(codes(evaluateGate(input, { forSign: 'u:approver' }))).toContain('SIGNER_CONFLICT');
    // The site engineer who raised it may sign: raising is not work on the fix.
    expect(evaluateGate(input, { forSign: 'u:qa' }).allowed).toBe(true);
    expect(codes(evaluateGate(input, { forSign: 'u:contractor' }))).toContain('SIGNER_CONFLICT');
  });
  it('uses the latest non-superseded attempt', () => {
    const r = full();
    r[6] = rec(7, { reading: 9, superseded: true });
    r.push(rec(7, { key: 'HL-3#7#2', attempt: 2 }));
    expect(evaluateGate({ snag, rca, plan, records: r, procedure: proc }).allowed).toBe(true);
  });
  it('stage statuses unlock in order', () => {
    const st = stageStatuses({ snag, rca, plan, records: [rec(1)], procedure: proc });
    expect(st.map((s) => s.status).slice(0, 3)).toEqual(['verified', 'open', 'locked']);
  });
  it('no_defect closes without a chain', () => {
    expect(evaluateGate({ snag: { ...snag, state: 'no_defect' }, records: [] }).allowed).toBe(true);
  });
});

describe('claims sent back and corrected', () => {
  // Step 6 claimed over, steps 7 and 8 recorded after it, then the engineer sent step 6 back.
  const sentBack = () => rec(6, { crew: 5, claimFlag: 'over', claimReason: 'x', claimDecision: 'sent_back', claimReviewedBy: 'u:qa', pass: false, superseded: true });
  const corrected = (over: Partial<StageRecord>) =>
    rec(6, { key: 'HL-3#6#2', attempt: 2, recordedAt: '2026-12-02T09:00:00Z', crew: 2, claimFlag: 'over', claimReason: 'Corrected', claimDecision: 'accepted', claimReviewedBy: 'u:qa', ...over });
  const chain = (r6: StageRecord) => {
    const r = full();
    r[5] = sentBack();
    r.push(r6);
    return evaluateGate({ snag, rca, plan, records: r, procedure: proc });
  };

  it('a numbers-only correction (same photo) keeps the first attempt time, so later steps stay in order', () => {
    const g = chain(corrected({}));
    expect(codes(g)).toEqual([]);
  });

  it('a new photo after a send-back is new work: it is timed now, after the ponding test, so the order check fails', () => {
    const g = chain(corrected({ photoKey: 'k6-new', photoSha: 's6-new' }));
    expect(g.allowed).toBe(false);
    expect(g.missing.find((m) => m.code === 'ORDER_VIOLATION')?.seq).toBe(7);
  });

  it('a claim accepted by the person who recorded it never opens the gate', () => {
    const r = full();
    r[5] = rec(6, { crew: 5, claimFlag: 'over', claimReason: 'x', claimDecision: 'accepted', claimReviewedBy: 'u:contractor' });
    const g = evaluateGate({ snag, rca, plan, records: r, procedure: proc });
    expect(g.allowed).toBe(false);
    expect(g.missing.find((m) => m.code === 'CLAIM_CONFLICT')?.seq).toBe(6);
  });
});

// Rovo shows a Confluence link as a chip with the page title only, so a step's number and name must sit in plain text
// before its link, or the answer collapses to identical chips (judge run 15b, HL-42 on MS-EL-02).
describe('every missing step is named before its citation, for every procedure', () => {
  for (const id of ['MS-WP-03', 'MS-EL-02'] as const) {
    it(id, () => {
      const p = procedure(id);
      const stages = p.steps.map((s, i) => ({ seq: i + 1, stepId: s.stepId }));
      const g = evaluateGate({ snag, rca, plan: { ...plan, procedureId: id, pageId: p.pageId, stages }, records: [], procedure: p });
      const stepLines = g.explanationText.split('\n').filter((l) => l.includes(`[${id}, step`));
      expect(stepLines).toHaveLength(p.steps.length);
      p.steps.forEach((s, i) => {
        const name = s.name.replace(/^[A-Z][a-z]/, (t) => t.toLowerCase());
        expect(stepLines[i].startsWith(`- Step ${i + 1}, ${name} [${id}, step ${s.stepNo}](`)).toBe(true);
      });
    });
  }
});
