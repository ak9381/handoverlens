import { describe, expect, it } from 'vitest';
import { actorId, canApprovePlan, canConfirmRca, canWitness, signerConflicts } from '../src/core/sod';
import { canDo, nextState, statusBucket, afterStageChange } from '../src/core/state';
import { draftPayer } from '../src/core/payer';
import { parseLimit, parseProcedurePage, renderProcedurePage, scoreProcedure } from '../src/core/procedure';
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
    expect(signerConflicts('a:witness', { raisedBy: 'a:qa', rcaRecordedBy: 'a:contractor', planApprovedBy: 'a:approver', stageRecorders: ['a:contractor'] })).toEqual([]);
    expect(signerConflicts('a', { raisedBy: 'a', stageRecorders: [] })).toEqual(['you raised this snag']);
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
  it('accepts both DemoDev procedures', () => {
    const wp = procedure('MS-WP-03');
    expect(wp.steps).toHaveLength(8);
    expect(wp.steps[4]).toMatchObject({ stepId: 'MS-WP-03#5', kind: 'test', witness: true, beforeClosing: true, limit: { op: '<=', value: 0.1, unit: 'bar', period: '2 h' } });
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
    ['test without limit', good.replace('&lt;= 2 mm / 24 h', '')],
    ['bad limit', good.replace('&lt;= 2 mm / 24 h', 'about two mm')],
    ['bad kind', good.replace('<td>inspect</td>', '<td>look</td>')],
    ['bad header', good.replace('<th>Witness</th>', '<th>Witnessed</th>')],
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
