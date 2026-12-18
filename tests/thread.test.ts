// The item's decision thread: one row per stored audit entry, oldest first, evidence only from stored records.
import { describe, expect, it } from 'vitest';
import { auditWords, itemThread } from '../src/core/thread';
import type { AuditEntry, StageRecord } from '../src/core/types';

let n = 0;
const e = (at: string, actor: string, action: string, detail?: unknown): AuditEntry => ({ key: `HL-19#${at}#${++n}`, issueKey: 'HL-19', at: `2026-11-${at}:00.000Z`, actor, action, ...(detail === undefined ? {} : { detail }) });
const rec = (seq: number, p: Partial<StageRecord> = {}): StageRecord => ({ key: `HL-19#${seq}#1`, issueKey: 'HL-19', seq, attempt: 1, stepId: `MS-WP-03#${seq}`, pinRoom: 'Bath', recordedBy: 'ray', recordedAt: '2026-11-28T15:01:00.000Z', pass: true, photoKey: `HL-19/p${seq}`, ...p });
const names: Record<string, string> = { paula: 'Paula Nash', ray: 'Ray Kim', aaron: 'Aaron Price', 'tenant:A-13-1302': 'Owner' };
const nameOf = (a: string) => names[a] ?? a;
const limitOf = (stepId: string) => (stepId === 'MS-WP-03#5' ? '<= 1.5' : undefined);
const RAW = 'Came back after HL-14: Seepage at the shower wall joint again';

describe('itemThread', () => {
  const audit = [
    e('28T15:02', 'smartsnagfix', 'reviewer_notified', { role: 'witness', accountIds: ['aaron'], waitingOn: 'witness', seq: 5 }),
    e('25T14:00', 'tenant:A-13-1302', 'raised', { source: 'tenant', comebackOf: 'HL-14' }),
    e('25T14:04', 'paula', 'comeback_step_marked', { stepId: 'MS-WP-03#8', reason: 'Grout cracked again', comebackOf: 'HL-14' }),
    e('26T10:00', 'paula', 'comeback_step_corrected', { from: 'MS-WP-03#8', fromNote: 'Grout cracked again', to: 'MS-WP-03#3', reason: 'Wrong source opened' }),
    e('28T15:01', 'ray', 'stage_witness_pending', { seq: 5, stepId: 'MS-WP-03#5', reading: 0, crew: 2 }),
    e('28T16:30', 'aaron', 'stage_witnessed', { seq: 5 }),
    e('28T16:40', 'paula:qa', 'demo_override', { what: 'sign work you checked' }),
    e('28T16:50', 'paula', 'something_new_here'),
    e('28T17:00', 'ray', 'stage_verified', { seq: 6, stepId: 'MS-WP-03#6' }),
  ];
  const records = [rec(5, { reading: 0, readingUnit: 'psi drop', crew: 2 })];
  const rows = itemThread(audit, records, nameOf, limitOf, RAW);

  it('oldest first, every entry kept', () => {
    expect(rows.map((r) => r.action)).toEqual(['raised', 'comeback_step_marked', 'comeback_step_corrected', 'stage_witness_pending', 'reviewer_notified', 'stage_witnessed', 'demo_override', 'something_new_here', 'stage_verified']);
  });
  it('a comeback reads "Came back after" and keeps the owner words unchanged', () => {
    expect(rows[0]).toMatchObject({ words: 'Came back after HL-14', role: 'owner', actor: 'Owner', evidence: { ownerWords: RAW } });
  });
  it('a corrected step shows both marks with the reason', () => {
    expect(rows[1]).toMatchObject({ words: 'Marked step 8 as failed', evidence: { cite: 'MS-WP-03, step 8' }, reason: 'Grout cracked again' });
    expect(rows[2]).toMatchObject({ words: 'Changed failed step from 8 to 3', evidence: { cite: 'MS-WP-03, step 3' }, reason: 'Wrong source opened' });
  });
  it('a step row carries the photo, the reading against its limit and the crew from its record', () => {
    expect(rows[3]).toMatchObject({ words: 'Recorded step 5', seq: 5, actor: 'Ray Kim', evidence: { photoKey: 'HL-19/p5', reading: '0 psi drop, limit <= 1.5', crew: '2 crew', cite: 'MS-WP-03, step 5' } });
  });
  it('the notification, the approval, a demo override and an unknown action', () => {
    expect(rows[4]).toMatchObject({ words: 'Notified Aaron Price (site engineer)', role: 'app', actor: 'SmartSnagFix' });
    expect(rows[5].words).toBe('Approved step 5');
    expect(rows[6]).toMatchObject({ demo: true, words: 'Demo: one person played both roles (sign work you checked)', role: 'qa' });
    expect(rows[7].words).toBe('Something new here');
  });
  it('a step with no stored record has no evidence invented', () => {
    expect(rows[8].evidence).toEqual({ cite: 'MS-WP-03, step 6' });
  });
  it('no dash characters in any row', () => {
    expect(JSON.stringify(rows)).not.toMatch(/[\u2013\u2014]/);
  });
  it('nobody notified says so', () => {
    const [r] = itemThread([e('28T15:02', 'smartsnagfix', 'reviewer_notified', { role: 'qa', accountIds: [], waitingOn: 'triage' })], [], nameOf, limitOf);
    expect(r.words).toBe('No one else to notify (site engineer)');
  });
});

describe('auditWords', () => {
  it('says every item action as words, never a log code', () => {
    const acts = ['rca_recorded', 'stage_witness_pending', 'stage_claim_pending', 'comeback_step_marked', 'contractor_assigned', 'access_requested', 'lane_set', 'photo_added', 'owner_confirmed', 'handover_report_created', 'contractor_disputed', 'something_new_here'];
    for (const a of acts) expect(auditWords(e('29T10:00', 'paula', a, { seq: 2, stepId: 'MS-WP-03#2', causeClass: 'workmanship', woId: 'WO-113', when: 'Monday' }), nameOf)).not.toMatch(/_|^[a-z]/);
    expect(auditWords(e('29T10:00', 'paula', 'rca_recorded', { causeClass: 'workmanship' }), nameOf)).toBe('Recorded cause: workmanship');
    expect(auditWords(e('29T10:00', 'ray', 'stage_claim_pending', { seq: 6 }), nameOf)).toBe('Recorded step 6');
  });
});
