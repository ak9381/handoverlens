// Who reviews which phone event: a fixed rule table, never the person who did the work.
import { describe, expect, it } from 'vitest';
import { clearsWait, notifyText, pickReviewers, waitingOn } from '../src/core/notify';
import type { AuditEntry, Role } from '../src/core/types';

const e = (action: string, detail?: unknown): AuditEntry => ({ key: `HL-1#t#${action}`, issueKey: 'HL-1', at: '2026-12-14T15:00:00.000Z', actor: 'ray', action, ...(detail === undefined ? {} : { detail }) });
const DASH = /[\u2013\u2014]/;

describe('waitingOn', () => {
  it('maps each phone event that needs a decision to its reviewer role', () => {
    // A critical step tells the site engineer when its video arrives, not when it is recorded.
    expect(waitingOn(e('stage_witness_pending', { seq: 5 }), 'in_progress')).toBeUndefined();
    expect(waitingOn(e('inspect_video_sent', { seq: 5, mark: 'green' }), 'in_progress')).toEqual({ role: 'qa', waitingOn: 'witness' });
    expect(waitingOn(e('stage_headcount_pending', { seq: 2 }), 'in_progress')).toEqual({ role: 'qa', waitingOn: 'headcount' });
    expect(waitingOn(e('stage_verified', { seq: 6 }), 'in_progress', 'over')).toEqual({ role: 'approver', waitingOn: 'claim' });
    expect(waitingOn(e('stage_headcount_pending', { seq: 6, claimFlag: 'over' }), 'in_progress')).toEqual({ role: 'approver', waitingOn: 'claim' });
    expect(waitingOn(e('stage_verified', { seq: 8 }), 'chain_complete')).toEqual({ role: 'qa', waitingOn: 'sign' });
    expect(waitingOn(e('stage_witnessed', { seq: 5 }), 'chain_complete')).toEqual({ role: 'qa', waitingOn: 'sign' });
    expect(waitingOn(e('raised', { source: 'tenant' }), 'raised')).toEqual({ role: 'qa', waitingOn: 'triage' });
    expect(waitingOn(e('raised', { source: 'field' }), 'raised')).toEqual({ role: 'qa', waitingOn: 'triage' });
    expect(waitingOn(e('raised', { comebackOf: 'HL-14' }), 'raised')).toEqual({ role: 'qa', waitingOn: 'triage' });
    expect(waitingOn(e('quick_fix_recorded'), 'chain_complete')).toEqual({ role: 'qa', waitingOn: 'check' });
  });

  it('events that need no decision notify nobody', () => {
    expect(waitingOn(e('running_bill_imported'), 'in_progress')).toBeUndefined();
    expect(waitingOn(e('plan_approved'), 'plan_approved')).toBeUndefined();
    expect(waitingOn(e('photo_added'), 'raised')).toBeUndefined();
    expect(waitingOn(e('stage_verified', { seq: 3 }), 'in_progress')).toBeUndefined();
    expect(waitingOn(e('stage_rejected', { seq: 3 }), 'in_progress')).toBeUndefined();
    expect(waitingOn(e('raised', { unitId: 'A-1' }), 'raised')).toBeUndefined();
  });
});

describe('crew hand-backs (lane F2)', () => {
  it('"Not our work" waits on the site engineer to re-route; "Need access" before handover waits on them to arrange it', () => {
    expect(waitingOn(e('contractor_disputed', { from: 'WO-1', reason: 'Tiler' }), 'in_progress')).toEqual({ role: 'qa', waitingOn: 'reroute' });
    expect(waitingOn(e('access_requested', { when: 'Tue 9am', askedOwner: false }), 'in_progress')).toEqual({ role: 'qa', waitingOn: 'access' });
    // After handover the owner was asked on their own request, so no engineer is told.
    expect(waitingOn(e('access_requested', { when: 'Tue 9am', askedOwner: true }), 'in_progress')).toBeUndefined();
  });
  it('picking a contractor settles the re-route; the next recorded step settles the access ask', () => {
    expect(clearsWait('contractor_assigned', undefined, { waitingOn: 'reroute', who: [], since: '' })).toBe(true);
    expect(clearsWait('triage_accepted', undefined, { waitingOn: 'reroute', who: [], since: '' })).toBe(true);
    expect(clearsWait('stage_verified', 3, { waitingOn: 'access', who: [], since: '' })).toBe(true);
    expect(clearsWait('stage_verified', 3, { waitingOn: 'reroute', who: [], since: '' })).toBe(false);
  });
  it('the notice names what waits in plain words', () => {
    const t = notifyText({ actorName: 'Ray Kim', company: 'AquaSeal', issueKey: 'HL-3', place: 'Unit 1204, Bath', what: 'handed it back as not their work', evidence: '"Tiler scope"', waitingOn: 'reroute', role: 'qa', mentioned: 1, more: 0 });
    expect(t).toContain('It waits on your pick of another contractor.');
    expect(notifyText({ actorName: 'Ray Kim', issueKey: 'HL-3', place: 'Unit 1204, Bath', what: 'asked to get in', waitingOn: 'access', role: 'qa', mentioned: 1, more: 0 })).toContain('It waits on your choice of a visit time.');
  });
});

describe('pickReviewers', () => {
  const map: Record<string, Role> = { q1: 'qa', q2: 'qa', ray: 'contractor', w1: 'approver', q3: 'qa', q4: 'qa', q5: 'qa', q6: 'qa', q7: 'qa' };
  it('never the actor; all with the role up to 5 in roleMap order, more counts the rest', () => {
    expect(pickReviewers('qa', map, new Set(['q1']), [])).toEqual({ mention: ['q2', 'q3', 'q4', 'q5', 'q6'], more: 1 });
  });
  it('someone with the role who already acted on the item is mentioned alone', () => {
    expect(pickReviewers('qa', map, new Set(['ray']), ['ray', 'q4', 'w1'])).toEqual({ mention: ['q4'], more: 0 });
  });
  it('everyone excluded: nobody', () => {
    expect(pickReviewers('approver', map, new Set(['w1']), ['w1'])).toEqual({ mention: [], more: 0 });
  });
});

describe('notifyText', () => {
  const base = { actorName: 'Ray Kim', company: 'AquaSeal', issueKey: 'HL-50', place: 'Unit 1302, Bath', what: 'sent the video of step 5', evidence: 'Pressure test at 100 psi, held 15 min. AI check: Green. Gauge reads 100 psi in frames 1 and 6', waitingOn: 'witness' as const, role: 'qa' as const, more: 0 };
  it('one sentence of what happened, what waits and where to decide', () => {
    expect(notifyText({ ...base, mentioned: 1 })).toBe('Ray Kim (AquaSeal) sent the video of step 5 on HL-50, Unit 1302, Bath: Pressure test at 100 psi, held 15 min. AI check: Green. Gauge reads 100 psi in frames 1 and 6. It waits on your check of the video. Open HL-50 in a browser to approve or reject. The Jira mobile app does not show SmartSnagFix.');
  });
  it('no one to mention says so; more says how many; demo says it is a demo', () => {
    expect(notifyText({ ...base, mentioned: 0 })).toContain('It waits on a check of the video. No one else with the site engineer role to notify.');
    expect(notifyText({ ...base, role: 'qa', waitingOn: 'triage', mentioned: 5, more: 2 })).toContain('And 2 more site engineer.');
    const demo = notifyText({ ...base, mentioned: 1, demo: true });
    expect(demo.startsWith('One person plays every role here')).toBe(true);
    for (const t of [demo, notifyText({ ...base, mentioned: 0 })]) expect(t).not.toMatch(DASH);
  });
});
