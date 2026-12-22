import { describe, expect, it } from 'vitest';
import { actorId, canApprovePlan, canConfirmRca, canWitness, signerConflicts } from '../src/core/sod';
import { canDo, nextState, statusBucket, afterStageChange } from '../src/core/state';
import { draftPayer } from '../src/core/payer';
import { parseLimit, parseProcedurePage, readingWords, renderProcedurePage, scoreProcedure } from '../src/core/procedure';
import { findWorkOrder } from '../src/core/scope';
import { PROCEDURES, WORK_ORDERS } from '../src/seed/demodev';
import { procedure } from './helpers';

describe('separation of duties (person + role)', () => {
  it('demo mode makes one person four actors', () => {
    expect(actorId('acc1', 'qa', true)).toBe('acc1:qa');
    expect(actorId('acc1', 'qa', false)).toBe('acc1');
    expect(canConfirmRca('acc1:contractor', 'acc1:contractor').ok).toBe(false);
    expect(canConfirmRca('acc1:qa', 'acc1:contractor').ok).toBe(true);
    expect(canApprovePlan('a:approver', 'a:approver').ok).toBe(false);
    expect(canWitness('a:contractor', 'a:contractor').ok).toBe(false);
    expect(signerConflicts('a:witness', { raisedBy: 'a:qa', planApprovedBy: 'a:approver', stageRecorders: ['a:contractor'] })).toEqual([]);
    // Raising the item is not fix work: the site engineer who raised it may sign it.
    expect(signerConflicts('a', { raisedBy: 'a', stageRecorders: [] })).toEqual([]);
    // Nor is recording the cause: the site engineer who diagnosed it signs it off; approving the plan still conflicts.
    expect(signerConflicts('a:qa', { raisedBy: 'a:qa', planApprovedBy: 'a:qa', stageRecorders: [] })).toEqual(['you approved the fix plan']);
  });
});

describe('state machine', () => {
  it('follows the documented path', () => {
    expect(nextState('raised', 'recordRca')).toBe('rca_recorded');
    expect(nextState('rca_recorded', 'confirmRca')).toBe('rca_confirmed');
    expect(nextState('rca_recorded', 'returnRca')).toBe('raised');
    expect(nextState('rca_confirmed', 'approvePlan')).toBe('plan_approved');
    expect(nextState('chain_complete', 'sign')).toBe('signed');
    expect(nextState('signed', 'close')).toBe('closed');
    expect(nextState('raised', 'approvePlan')).toBeNull();
    expect(nextState('in_progress', 'sign')).toBeNull();
    expect(canDo('plan_approved', 'proposePlan')).toBe(false);
    expect(afterStageChange(true)).toBe('chain_complete');
  });
  it('maps states to building colours', () => {
    expect(statusBucket('raised')).toBe('open');
    expect(statusBucket('in_progress')).toBe('fixing');
    expect(statusBucket('closed')).toBe('verified');
  });
});

describe('payer table', () => {
  it('maps cause to payer, no amounts', () => {
    const base = { issueKey: 'HL-1', snagWoId: 'WO-113', now: 't' };
    expect(draftPayer({ ...base, causeClass: 'workmanship' })).toMatchObject({ ok: true, draft: { payerKind: 'fixer_own_cost', payerWoId: 'WO-113', status: 'draft' } });
    expect(draftPayer({ ...base, causeClass: 'other_trade' }).ok).toBe(false);
    expect(draftPayer({ ...base, causeClass: 'other_trade', causedByWo: 'WO-122' })).toMatchObject({ ok: true, draft: { payerKind: 'back_charge', payerWoId: 'WO-122' } });
    expect(draftPayer({ ...base, causeClass: 'design' })).toMatchObject({ ok: true, draft: { payerKind: 'paid_variation' } });
    expect(draftPayer({ ...base, causeClass: 'material' })).toMatchObject({ ok: true, draft: { payerKind: 'supplier_claim' } });
    expect(draftPayer({ ...base, causeClass: 'no_defect' })).toMatchObject({ ok: true, draft: { payerKind: 'requester_cost' } });
  });
});

describe('procedure parser', () => {
  it('accepts both repair procedures', () => {
    const wp = procedure('MS-WP-03');
    expect(wp.steps).toHaveLength(8);
    expect(wp.steps[4]).toMatchObject({ stepId: 'MS-WP-03#5', kind: 'test', witness: true, beforeClosing: true, limit: { op: '<=', value: 1.5, unit: 'psi drop', period: '15 min' } });
    const el = procedure('MS-EL-02');
    expect(el.steps).toHaveLength(7);
    expect(el.steps[3].limit).toEqual({ op: '>=', value: 1, unit: 'MOhm' });
  });
  const def = PROCEDURES[0];
  const good = renderProcedurePage(def);
  const meta = { pageId: '1', title: 't', version: 1, url: 'u' };
  it.each([
    ['missing property', good.replace('<tr><th>Discipline</th><td>plumbing</td></tr>', '')],
    ['steps not 1..n', good.replace('<tr><td>2</td>', '<tr><td>9</td>')],
    ['test without limit', good.replace('&lt;= 0.08 in / 24 h', '')],
    ['bad limit', good.replace('&lt;= 0.08 in / 24 h', 'about two mm')],
    ['bad kind', good.replace('<td>inspect</td>', '<td>look</td>')],
    ['bad header', good.replace('<th>Video check</th>', '<th>Witnessed</th>')],
    ['one table', '<table><tr><th>Procedure ID</th><td>X</td></tr></table>'],
  ])('rejects %s', (_n, body) => {
    expect(parseProcedurePage(body, meta).ok).toBe(false);
  });
  it('parses limits', () => {
    expect(parseLimit('<= 2 mm / 24 h')).toEqual({ op: '<=', value: 2, unit: 'mm', period: '24 h' });
    expect(parseLimit('')).toBeNull();
    expect(parseLimit('two')).toBe('invalid');
  });
  it('scores bathroom seepage to MS-WP-03 only', () => {
    const wp = procedure('MS-WP-03');
    const el = procedure('MS-EL-02');
    expect(scoreProcedure('bathroom seepage', wp)).toBeGreaterThan(0);
    expect(scoreProcedure('bathroom seepage', el)).toBe(0);
    expect(scoreProcedure('AC drain line sweating', wp)).toBe(0);
  });
});

describe('scope map', () => {
  it('routes floor 12 plumbing to WO-113', () => {
    expect(findWorkOrder(WORK_ORDERS, { tower: 'A', floor: 12 }, 'plumbing')?.woId).toBe('WO-113');
    expect(findWorkOrder(WORK_ORDERS, { tower: 'A', floor: 4 }, 'electrical')?.woId).toBe('WO-121');
  });
});

import { dueFor, stageOf } from '../src/core/rera';
import { RULES } from '../src/core/rules';
describe('due dates by stage', () => {
  const tx = RULES['US-TX'];
  const closing = '2026-10-01T00:00:00.000Z';
  it('a the site engineer item before closing is due by the closing date, not a claim clock', () => {
    const d = dueFor({ raisedAt: '2026-09-20T00:00:00.000Z', state: 'raised' }, '2026-09-21T00:00:00.000Z', closing, tx);
    expect(d.stage).toBe('before_handover');
    expect(d.dueAt).toBe(closing);
    expect(d.next).toBeUndefined();
  });
  it('an owner report is not a statutory notice: it gets the builder\'s service target', () => {
    const d = dueFor({ raisedAt: '2026-11-01T00:00:00.000Z', state: 'raised', source: 'tenant' }, '2026-11-02T00:00:00.000Z', closing, tx);
    expect(d.basis).toBe('service');
    expect(d.dueAt.slice(0, 10)).toBe('2026-12-01');
    expect(d.next).toBeUndefined();
  });
  it('Texas day counts match Prop. Code §27.004 as written: inspect 35, settlement offer 60, owner answers 25, repairs 60 after acceptance', () => {
    expect(tx.clocks.map((c) => [c.days, c.atDay ?? null, !!c.afterOffer, !!c.afterAcceptance])).toEqual([
      [35, 35, false, false],
      [60, 60, false, false],
      [25, null, true, false],
      [60, null, false, true],
    ]);
    expect(tx.clocks.every((c) => c.url === 'https://texas.public.law/statutes/tex._prop._code_section_27.004')).toBe(true);
    expect(tx.dueDays).toBe(60);
    expect(tx.footer).toContain('at least 60 days before suing');
  });
  it('with formal notice received, the Texas clocks run from the notice: inspect by day 35, offer by day 60', () => {
    const raised = '2026-11-01T00:00:00.000Z';
    const d = dueFor({ raisedAt: '2026-10-20T00:00:00.000Z', noticeAt: raised, state: 'raised' }, '2026-11-02T00:00:00.000Z', closing, tx);
    expect(d.basis).toBe('statute');
    expect(d.stage).toBe('warranty');
    expect(d.dueAt.slice(0, 10)).toBe('2026-12-31');
    expect(d.next).toEqual({ label: 'Inspect the claimed defect (up to three inspections)', at: '2026-12-06T00:00:00.000Z', source: 'Tex. Prop. Code §27.004(a)' });
    const later = dueFor({ raisedAt: '2026-10-20T00:00:00.000Z', noticeAt: raised, state: 'raised' }, '2026-12-10T00:00:00.000Z', closing, tx);
    expect(later.next?.source).toBe('Tex. Prop. Code §27.004(b)');
  });
  it('an owner report is a claim even without a closing date; with no date a the site engineer item gets 30 days', () => {
    expect(stageOf({ raisedAt: '2026-11-01T00:00:00.000Z', source: 'tenant' })).toBe('warranty');
    const d = dueFor({ raisedAt: '2026-11-01T00:00:00.000Z', state: 'raised' }, '2026-11-02T00:00:00.000Z', undefined, tx);
    expect(d.dueAt.slice(0, 10)).toBe('2026-12-01');
  });
});

import { laneFor } from '../src/core/gate';
describe('lanes by symptom, whole words only', () => {
  it.each([
    ['Gasket on the oven door is torn', 'quick'],
    ['Paint strip peeling on the trim', 'quick'],
    ['Burner knob loose', 'quick'],
    ['Stain on the ceiling below the bath', 'proven'],
    ['Tap drips all night', 'proven'],
    ['Dead outlet in the kitchen', 'proven'],
    ['GFCI keeps tripping', 'proven'],
    ['Smell of gas near the stove', 'proven'],
  ])('%s → %s', (text, lane) => expect(laneFor('architectural', text)).toBe(lane));
});
describe('urgent items', () => {
  it('get a one-day target unless formal notice is recorded', () => {
    const d = dueFor({ raisedAt: '2026-11-01T00:00:00.000Z', state: 'raised', urgent: true, source: 'tenant' }, '2026-11-01T01:00:00.000Z', '2026-10-01T00:00:00.000Z', RULES['US-TX']);
    expect(d.dueAt.slice(0, 10)).toBe('2026-11-02');
  });
});

describe('after the owner accepts the offer', () => {
  it('Texas: the repair is due 60 days from acceptance (§27.004(b))', () => {
    const d = dueFor({ raisedAt: '2026-10-20T00:00:00.000Z', noticeAt: '2026-11-01T00:00:00.000Z', acceptedAt: '2026-12-01T00:00:00.000Z', state: 'in_progress' }, '2026-12-02T00:00:00.000Z', '2026-10-01T00:00:00.000Z', RULES['US-TX']);
    expect(d.dueAt.slice(0, 10)).toBe('2027-01-30');
    expect(d.next?.label).toBe('Finish repairs after the builder receives the written acceptance');
  });
});

describe('lane keywords, round 3', () => {
  it.each([
    ['Trip hazard at the threshold', 'quick'],
    ['Wood stain uneven on the stair rail', 'quick'],
    ['Burn mark on the countertop', 'quick'],
    ['Smoke detector chirping', 'quick'],
    ['Sewage backs up in the shower', 'proven'],
    ['AC not cooling upstairs', 'proven'],
    ['Breaker trips when the dryer runs', 'proven'],
  ])('%s → %s', (text, lane) => expect(laneFor('architectural', text)).toBe(lane));
  it('a hairline drywall crack under Structure is a quick fix', () => expect(laneFor('structural', 'Hairline drywall crack above the door')).toBe('quick'));
});
describe('after the offer is sent (Texas)', () => {
  it('next is the owner answering within 25 days; owners and contractors never see the offer date', async () => {
    const { externalView } = await import('../src/core/rera');
    const sn = { raisedAt: '2026-10-20T12:00:00.000Z', noticeAt: '2026-11-01T12:00:00.000Z', offerAt: '2026-11-20T12:00:00.000Z', state: 'in_progress' as const };
    const d = dueFor(sn, '2026-11-21T00:00:00.000Z', '2026-10-01T00:00:00.000Z', RULES['US-TX']);
    expect(d.next?.source).toBe('Tex. Prop. Code §27.004(b)(1), (i)');
    expect(dueFor(externalView(sn), '2026-11-21T00:00:00.000Z', '2026-10-01T00:00:00.000Z', RULES['US-TX']).basis).toBe('service');
  });
});

import { personOf } from '../src/core/sod';
describe('people behind actor ids', () => {
  it("Atlassian ids with ':' are distinct people; only a role suffix is stripped", () => {
    expect(personOf('712020:aaaa-1111:witness')).toBe('712020:aaaa-1111');
    expect(personOf('712020:aaaa-1111')).toBe('712020:aaaa-1111');
    expect(personOf('712020:aaaa-1111:qa')).not.toBe(personOf('712020:bbbb-2222:qa'));
  });
});

import { coverFor } from '../src/core/rera';
describe('warranty cover by kind of work (1-2-10 by default)', () => {
  it('a paint scuff in year 2 is outside workmanship cover; a leak in year 2 is inside systems cover', () => {
    const handover = '2025-01-15T12:00:00.000Z';
    expect(coverFor('architectural', '2026-06-01T00:00:00.000Z', handover)).toMatchObject({ kind: 'workmanship', inside: false });
    expect(coverFor('plumbing', '2026-06-01T00:00:00.000Z', handover)).toMatchObject({ kind: 'systems', inside: true });
    expect(coverFor('structural', '2034-06-01T00:00:00.000Z', handover)).toMatchObject({ inside: true });
    expect(coverFor('plumbing', '2026-06-01T00:00:00.000Z', undefined).inside).toBeNull();
  });
});

describe('a reading in words, with the verdict', () => {
  it('a held pressure test reads "held 15 min, 0 psi drop: pass"; a fail names the limit', () => {
    const lim = (t: string) => parseLimit(t) as Exclude<ReturnType<typeof parseLimit>, 'invalid'>;
    const psi = lim('<= 1.5 psi drop / 15 min');
    expect(readingWords(psi, 0)).toBe('held 15 min, 0 psi drop: pass');
    expect(readingWords(psi, 3)).toBe('held 15 min, 3 psi drop: fail (limit <= 1.5 psi drop / 15 min)');
    expect(readingWords(lim('<= 0.08 in / 24 h'), 0.03)).toBe('after 24 h, 0.03 in: pass');
    expect(readingWords(lim('>= 1 MOhm'), 50)).toBe('50 MOhm: pass');
    expect(readingWords(psi, undefined)).toBe('');
  });
});
