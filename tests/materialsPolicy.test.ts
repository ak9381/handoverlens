// The company's Materials policy page: render, parse, and what the approved rows mean for supply, approval and recovery.
import { describe, expect, it } from 'vitest';
import {
  approvalFor, draftFromPolicy, parsePolicyPage, policyCite, policyRole, rateOf, recoveryOf, renderPolicyPage, returnAllowed, starterDraft, supplyOf, taxNote, wastageOf,
  type MaterialsPolicy, type PolicyDraft,
} from '../src/core/materialsPolicy';
import {
  REASON_CODES, approvalStatus, approvalStep, approvedQty, checkExtraItems, checkIssue, checkReturn, dutyConflict, excessOf, priceItems, reasonCode, reconWords, reconcile, recoveryLines,
  recoveryStatus, recoveryTotals, type Approval,
} from '../src/core/materialsFlow';
import type { MaterialLine, MaterialsRequest } from '../src/core/materials';
import { DEMO_POLICY } from '../src/seed/materialsPolicy';

const page = (d: PolicyDraft = DEMO_POLICY) => renderPolicyPage(d, 'Draft', 'Sample');
const demo = (): MaterialsPolicy => {
  const r = parsePolicyPage(page());
  if (!r.ok) throw new Error(r.error);
  expect(r.problems).toEqual([]);
  return r.policy;
};
const edit = (fn: (d: PolicyDraft) => void): PolicyDraft => {
  const d = structuredClone(DEMO_POLICY);
  fn(d);
  return d;
};
const problemsOf = (d: PolicyDraft) => {
  const r = parsePolicyPage(page(d));
  return r.ok ? r.problems : [r.error];
};

describe('the Materials policy page', () => {
  it('reads its own page back with no problems, and the typed policy renders to the same cells', () => {
    const r = parsePolicyPage(page());
    expect(r.ok && r.problems).toEqual([]);
    expect(r.ok && r.draft).toEqual(DEMO_POLICY);
    expect(r.ok && draftFromPolicy(r.policy)).toEqual(DEMO_POLICY);
    const p = demo();
    expect(p).toMatchObject({ company: 'Skyline', currency: 'USD', contractType: 'lump sum' });
    expect(p.supply[0]).toEqual({ category: 'Membrane', suppliedBy: 'builder', source: 'approved vendor', receives: 'Site engineer (qa)' });
    expect(p.approvals[1]).toEqual({ document: 'material request', approver: { title: 'Costing engineer', role: 'approver' }, second: { title: 'Site engineer', role: 'qa' } });
    expect(p.recovery[0]).toEqual({ material: 'Membrane', rate: 45, unit: 'gal', multiplier: 1, recoverFrom: 'pay application', noticeDays: 7 });
    expect(p.recovery[1].rate).toBeUndefined();
  });

  it('finds the tables by their headers, wherever they sit, and ignores notes and other tables', () => {
    const html = `<p>Our rules.</p><table><tbody><tr><th>Holiday</th><th>Date</th></tr><tr><td>Sample day</td><td>1 Jan</td></tr></tbody></table>${page()}<p>See the site lead with questions.</p>`;
    const r = parsePolicyPage(html);
    expect(r.ok && r.problems).toEqual([]);
    expect(r.ok && r.policy.supply).toHaveLength(4);
  });

  it('refuses a page with none of the tables, and says which required table is missing', () => {
    expect(parsePolicyPage('<p>Nothing here</p>')).toEqual({ ok: false, error: 'the page has no Materials policy tables' });
    const noApprovals = page().replace(/<h2>Approvals<\/h2><table>.*?<\/table>/, '');
    const r = parsePolicyPage(noApprovals);
    expect(r.ok && r.problems).toContain('the Approvals table is missing');
  });

  it('blocks approval on a value it cannot read, in words a person can fix', () => {
    expect(problemsOf(edit((d) => (d.supply[0][1] = 'the store')))).toEqual(['Supply: Membrane: supplied by must be builder, contractor or owner']);
    expect(problemsOf(edit((d) => (d.approvals[0][1] = 'a lot')))[0]).toContain('up to amount must be a number or "no limit"');
    expect(problemsOf(edit((d) => (d.approvals[0][2] = 'Finance head')))[0]).toContain('"Finance head" is not a SmartSnagFix role');
    expect(problemsOf(edit((d) => (d.approvals[0][2] = 'Site crew (contractor)')))[0]).toContain('is not a SmartSnagFix role');
    expect(problemsOf(edit((d) => (d.wastage[0][1] = '150')))[0]).toContain('allowed wastage must be a number from 0 to 100');
    expect(problemsOf(edit((d) => (d.recovery[0][1] = '45')))[0]).toContain('issue rate must say the unit');
    expect(problemsOf(edit((d) => (d.recovery[0][2] = '0')))[0]).toContain('recovery multiplier must be a number above 0');
    expect(problemsOf(edit((d) => (d.recovery[0][3] = 'cash')))[0]).toContain('recover from must be');
    expect(problemsOf(edit((d) => (d.header['Contract type for tax'] = 'cost plus')))).toEqual(['Contract type for tax must be lump sum or separated']);
    expect(problemsOf(edit((d) => d.supply.push(['membrane', 'builder', 'approved vendor', 'x'])))).toEqual(['Supply: membrane is listed twice']);
    expect(problemsOf(edit((d) => (d.approvals[1][1] = '500')))).toContain('Approvals: material request has two rows with the same limit');
  });

  it('an empty multiplier is 1, an empty recover-from is the running bill', () => {
    const r = parsePolicyPage(page(edit((d) => (d.recovery[0] = ['Membrane', '45 per gal', '', '', '']))));
    expect(r.ok && r.problems).toEqual([]);
    expect(r.ok && r.policy.recovery[0]).toMatchObject({ multiplier: 1, recoverFrom: 'pay application', noticeDays: 0 });
  });

  it('a starter draft for a company carries "not set" where only the company knows, which blocks approval', () => {
    const d = starterDraft('Sample Homes', 'USD', [{ name: 'Membrane', by: 'builder' }, { name: 'Conduit', by: 'contractor' }, { name: 'membrane', by: 'builder' }]);
    expect(d.supply.map((r) => r[0])).toEqual(['Membrane', 'Conduit']);
    const problems = problemsOf(d);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join(' ')).toContain('not set');
  });

  it('reads a role only from SmartSnagFix roles or a title with the role in brackets', () => {
    expect(policyRole('Costing engineer (approver)')).toEqual({ title: 'Costing engineer', role: 'approver' });
    expect(policyRole('QA')).toEqual({ title: 'QA', role: 'qa' });
    expect(policyRole('costing engineer')).toEqual({ title: 'costing engineer', role: 'approver' });
    expect(policyRole('Finance head')).toBeUndefined();
    expect(policyRole('Crew (contractor)')).toBeUndefined();
  });
});

describe('what the approved policy says', () => {
  it('who supplies: the policy row, else the work order, else the contractor', () => {
    const p = demo();
    expect(supplyOf(p, 'membrane', { materialsBy: 'contractor' })).toMatchObject({ by: 'builder', from: 'policy', source: 'approved vendor', vendor: { vendors: 'Approved supplier' } });
    expect(supplyOf(p, 'Conduit', { materialsBy: 'builder' })).toMatchObject({ by: 'contractor', from: 'policy' });
    expect(supplyOf(p, 'Copper pipe', { materialsBy: 'builder' })).toEqual({ by: 'builder', from: 'work order' });
    expect(supplyOf(undefined, 'Membrane', undefined)).toEqual({ by: 'contractor', from: 'work order' });
  });

  it('wastage, returns, recovery and rates come from the page; a material not on it gets 0 wastage, multiplier 1 and no rate', () => {
    const p = demo();
    expect(wastageOf(p, 'Membrane')).toEqual({ pct: 10, shortUsePct: 20, onPolicy: true });
    expect(wastageOf(p, 'Copper pipe')).toEqual({ pct: 0, onPolicy: false });
    expect(returnAllowed(p, 'Thinset')).toBe(false);
    expect(returnAllowed(p, 'Copper pipe')).toBeUndefined();
    expect(recoveryOf(undefined, 'Membrane')).toEqual({ multiplier: 1, recoverFrom: 'pay application', noticeDays: 0, onPolicy: false });
    expect(rateOf(p, undefined, 'Membrane', 'gal')).toEqual({ rate: 45, from: 'policy' });
    expect(rateOf(p, undefined, 'Membrane', 'qt')).toBeUndefined();
    expect(rateOf(p, { materialRates: [{ name: 'Thinset', unit: 'bag', rate: 12 }] }, 'Thinset', 'bag')).toEqual({ rate: 12, from: 'work order' });
    expect(rateOf(p, undefined, 'Thinset', 'bag')).toBeUndefined();
    expect(policyCite({ version: 3 }, 'Membrane')).toBe('Materials policy v3, Membrane');
    expect(taxNote(p)).toBe('Contract type for tax: lump sum. SmartSnagFix shows this only and never works out tax.');
    expect(taxNote(undefined)).toBeUndefined();
  });

  it('approval limits: within the limit one approver, over it the second approver too', () => {
    const p = demo();
    expect(approvalFor(p, 'material request', 67.5)).toMatchObject({ role: 'approver', title: 'Costing engineer', limit: 500, fromPolicy: true });
    expect(approvalFor(p, 'material request', 67.5)).not.toHaveProperty('second');
    expect(approvalFor(p, 'material request', 500)).not.toHaveProperty('second');
    expect(approvalFor(p, 'material request', 500.01)).toMatchObject({ role: 'approver', second: { title: 'Site engineer', role: 'qa' } });
    expect(approvalFor(p, 'extra PO', 250)).toMatchObject({ second: { role: 'qa' } });
    expect(approvalFor(p, 'back-charge', 250)).not.toHaveProperty('second');
  });

  it('over the top limit: the top row and its second approver, and a refusal when the policy names none', () => {
    const capped = parsePolicyPage(page(edit((d) => (d.approvals = [['material request', '500', 'approver', 'Site engineer (qa)']]))));
    expect(capped.ok && approvalFor(capped.policy, 'material request', 900)).toMatchObject({ role: 'approver', second: { role: 'qa' }, limit: 500 });
    const alone = parsePolicyPage(page(edit((d) => (d.approvals = [['material request', '500', 'approver', 'none']]))));
    const r = alone.ok ? approvalFor(alone.policy, 'material request', 900) : undefined;
    expect(r && 'refuse' in r && r.refuse).toContain('names no second approver');
  });

  it('no rate: a quantity-only approval by the lowest row; no policy or no row: the approver, said plainly', () => {
    const p = demo();
    const q = approvalFor(p, 'material request', undefined);
    expect(q).toMatchObject({ role: 'approver', fromPolicy: true });
    expect(q).not.toHaveProperty('second');
    expect('why' in q && q.why).toContain('quantity alone');
    const none = approvalFor(undefined, 'material request', 10_000);
    expect(none).toMatchObject({ role: 'approver', fromPolicy: false });
    expect('why' in none && none.why).toContain('no approved Materials policy');
    const noRow = parsePolicyPage(page(edit((d) => (d.approvals = d.approvals.filter((r) => r[0] !== 'back-charge')))));
    expect(noRow.ok && approvalFor(noRow.policy, 'back-charge', 10)).toMatchObject({ fromPolicy: false, role: 'approver' });
  });
});

const NEED = { doc: 'material request' as const, role: 'approver' as const, title: 'Costing engineer', fromPolicy: true, why: 'w' };
const NEED2 = { ...NEED, second: { title: 'Site engineer', role: 'qa' as const } };
const sign = (by: string) => ({ by, at: '2026-12-09T00:00:00.000Z' });
const line = (name: string, max: number, unit: string, steps = [6]): MaterialLine => ({ name, unit, max, steps, procedureId: 'MS-X-01', url: 'https://x', citations: [] });

describe('approval steps and no self-approval', () => {
  it('status follows the signatures', () => {
    expect(approvalStatus(undefined)).toBe('waiting');
    expect(approvalStatus({ need: NEED, first: sign('a') })).toBe('approved');
    expect(approvalStatus({ need: NEED2, first: sign('a') })).toBe('waiting_second');
    expect(approvalStatus({ need: NEED2, first: sign('a'), second: sign('b') })).toBe('approved');
    expect(approvalStatus({ need: NEED, sentBack: { ...sign('a'), reason: 'x' } })).toBe('sent_back');
  });

  it('only the role the policy names can take each step', () => {
    expect(approvalStep(NEED, undefined, 'approver')).toEqual({ step: 'first' });
    const wrong = approvalStep(NEED, undefined, 'qa');
    expect('refuse' in wrong && wrong.refuse).toContain('Costing engineer approves this');
    const half: Approval = { need: NEED2, first: sign('a') };
    expect(approvalStep(NEED2, half, 'qa')).toEqual({ step: 'second' });
    expect('refuse' in approvalStep(NEED2, half, 'approver')).toBe(true);
    expect('refuse' in approvalStep(NEED, { need: NEED, first: sign('a') }, 'approver')).toBe(true);
    expect('refuse' in approvalStep(NEED, undefined, 'contractor')).toBe(true);
  });

  it('compares people, not demo roles', () => {
    expect(dutyConflict('u1', ['u1'])).toBe('actor');
    expect(dutyConflict('u1:approver', ['u1:qa'])).toBe('person');
    expect(dutyConflict('u1:approver', ['u2:qa', undefined])).toBe('none');
    expect(dutyConflict('712020:abc:approver', ['712020:abc:qa'])).toBe('person');
  });

  it('prices only with a rate, and names the lines that have none', () => {
    const rate = (n: string) => (n === 'Membrane' ? 45 : undefined);
    expect(priceItems([{ name: 'Membrane', unit: 'gal', qty: 1.5 }, { name: 'Thinset', unit: 'bag', qty: 1 }], rate)).toEqual({ amount: 67.5, noRate: ['Thinset (bag)'] });
    expect(priceItems([{ name: 'Thinset', unit: 'bag', qty: 1 }], rate)).toEqual({ noRate: ['Thinset (bag)'] });
  });

  it('the reason codes are the fixed five', () => {
    expect(REASON_CODES.map((r) => r.label)).toEqual(['Damage by trade', 'Waste over allowance', 'Lost or stolen', 'Rework after failed check', 'Design change (builder pays)']);
    expect(reasonCode('lost_or_stolen')).toBe('lost_or_stolen');
    expect(reasonCode('because')).toBeUndefined();
    expect(reasonCode(undefined)).toBeUndefined();
  });
});

const LINES = [line('Membrane', 1.5, 'gal'), line('Thinset', 1, 'bag', [8])];
const approvedReq = (over: Partial<MaterialsRequest> = {}): MaterialsRequest => ({
  issueKey: 'HL-99', items: [{ name: 'Membrane', unit: 'gal', qty: 1.5 }], at: 't', by: 'u1:qa', approval: { need: NEED, first: sign('u2:approver') }, ...over,
});
const slip = (qty: number, confirmed = true, name = 'Membrane', unit = 'gal') => ({ id: `s${qty}`, name, unit, qty, toCompany: 'AquaSeal Contractors', ...sign('u1:qa'), ...(confirmed ? { confirmed: sign('u3:contractor') } : {}) });

describe('extra requests, issue and return', () => {
  it('an extra request names the repair\'s own materials, above 0 and at most the allowance again', () => {
    expect(checkExtraItems(LINES, [{ name: 'membrane', unit: 'gal', qty: '1' }])).toEqual({ ok: true, items: [{ name: 'Membrane', unit: 'gal', qty: 1 }] });
    for (const bad of [undefined, [], [{ name: 'Copper pipe', unit: 'ft', qty: 1 }], [{ name: 'Membrane', unit: 'gal', qty: 0 }], [{ name: 'Membrane', unit: 'gal', qty: 1.6 }], [{ name: 'Membrane', unit: 'gal', qty: 'x' }]]) {
      expect(checkExtraItems(LINES, bad).ok).toBe(false);
    }
  });

  it('nothing is issued before approval, and never more than approved', () => {
    const waiting = approvedReq({ approval: undefined });
    const r0 = checkIssue(waiting, { name: 'Membrane', unit: 'gal', qty: 1 });
    expect(!r0.ok && r0.message).toContain('not approved yet');
    expect(checkIssue(approvedReq(), { name: 'Membrane', unit: 'gal', qty: 1 })).toEqual({ ok: true, item: { name: 'Membrane', unit: 'gal', qty: 1 } });
    const over = checkIssue(approvedReq({ slips: [slip(1)] }), { name: 'Membrane', unit: 'gal', qty: 1 });
    expect(!over.ok && over.message).toContain('at most 0.5 gal');
    expect(checkIssue(approvedReq(), { name: 'Thinset', unit: 'bag', qty: 1 }).ok).toBe(false);
    expect(checkIssue(approvedReq(), { name: 'Membrane', unit: 'gal', qty: -1 }).ok).toBe(false);
    expect(checkIssue(undefined, { name: 'Membrane', unit: 'gal', qty: 1 }).ok).toBe(false);
  });

  it('an approved extra raises what can be issued; one still waiting does not', () => {
    const extra = { id: 'x1', issueKey: 'HL-100', via: 'jira' as const, items: [{ name: 'Membrane', unit: 'gal', qty: 1.5 }], reason: 'damage_by_trade' as const, ...sign('u1:qa') };
    expect(approvedQty(approvedReq({ extras: [extra] }), LINES[0])).toBe(1.5);
    expect(approvedQty(approvedReq({ extras: [{ ...extra, approval: { need: { ...NEED, doc: 'extra PO' }, first: sign('u2:approver') } }] }), LINES[0])).toBe(3);
  });

  it('a return is at most what is still out', () => {
    const req = approvedReq({ slips: [slip(1.5)], returns: [{ id: 'r1', name: 'Membrane', unit: 'gal', qty: 0.5, ...sign('u1:qa') }] });
    expect(checkReturn(req, { name: 'Membrane', unit: 'gal', qty: 1 })).toEqual({ ok: true, item: { name: 'Membrane', unit: 'gal', qty: 1 } });
    expect(checkReturn(req, { name: 'Membrane', unit: 'gal', qty: 1.1 }).ok).toBe(false);
    expect(checkReturn(approvedReq(), { name: 'Membrane', unit: 'gal', qty: 1 }).ok).toBe(false);
  });
});

describe('reconciliation', () => {
  const rate = (n: string) => (n === 'Membrane' ? 45 : undefined);
  const recon = (req: MaterialsRequest, used = 1.5, given: MaterialsPolicy | null = demo()) => {
    const policy = given ?? undefined;
    return reconcile({ lines: LINES, request: req, used: new Map([['membrane|gal', used]]), policy, pinned: policy ? { version: 3 } : undefined, rate });
  };

  it('excess = max(0, issued - returned - allowance x (1 + wastage))', () => {
    expect(excessOf({ issued: 3, returned: 0, allowance: 1.5, wastagePct: 10 })).toBe(1.35);
    expect(excessOf({ issued: 3, returned: 1, allowance: 1.5, wastagePct: 10 })).toBe(0.35);
    expect(excessOf({ issued: 1.5, returned: 0, allowance: 1.5, wastagePct: 10 })).toBe(0);
    expect(excessOf({ issued: 1, returned: 0, allowance: 1.5, wastagePct: 0 })).toBe(0);
    expect(excessOf({ issued: 3, returned: 0, allowance: 1.5, wastagePct: 0 })).toBe(1.5);
  });

  it('one line per issued material, with recovery at rate x multiplier and both citations', () => {
    const [l, ...rest] = recon(approvedReq({ slips: [slip(1.5), slip(1.5)] }));
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ name: 'Membrane', allowance: 1.5, wastagePct: 10, allowed: 1.65, issued: 3, returned: 0, netIssued: 3, used: 1.5, excess: 1.35, rate: 45, multiplier: 1, amount: 60.75, recoverFrom: 'pay application', noticeDays: 7, policyCite: 'Materials policy v3, Membrane', procedureCite: 'MS-X-01, step 6' });
    expect(reconWords(l)).toBe('Membrane: issued 3 gal, allowed 1.65 (1.5 + 10% wastage), used 1.5, none returned: 1.35 gal over the allowance. Recover 1.35 gal at your rate, or accept with a reason.');
    expect(recoveryStatus(l)).toBe('open');
    // The recovered quantity is labelled for what it is: kept over the allowance, net of anything returned.
    expect(reconWords({ ...l, returned: 1, netIssued: 2, used: 1.2, excess: 0.35 })).toBe('Membrane: issued 3 gal, allowed 1.65 (1.5 + 10% wastage), used 1.2, returned 1: 0.35 gal over the allowance. Recover 0.35 gal at your rate, or accept with a reason.');
  });

  it('a company multiplier is applied; the default is 1', () => {
    const doubled = parsePolicyPage(page(edit((d) => (d.recovery[0][2] = '2'))));
    const [l] = recon(approvedReq({ slips: [slip(3)] }), 1.5, doubled.ok ? doubled.policy : null);
    expect(l).toMatchObject({ multiplier: 2, amount: 121.5 });
  });

  it('no policy: no wastage, multiplier 1, no policy citation; no rate: no amount', () => {
    const [l] = recon(approvedReq({ slips: [slip(3)] }), 1.5, null);
    expect(l).toMatchObject({ wastagePct: 0, allowed: 1.5, excess: 1.5, multiplier: 1, amount: 67.5 });
    expect(l).not.toHaveProperty('policyCite');
    const thin = approvedReq({ items: [{ name: 'Thinset', unit: 'bag', qty: 1 }], slips: [slip(3, true, 'Thinset', 'bag')] });
    const [t] = reconcile({ lines: LINES, request: thin, used: new Map(), policy: demo(), pinned: { version: 3 }, rate });
    expect(t).toMatchObject({ name: 'Thinset', excess: 1.95 });
    expect(t).not.toHaveProperty('amount');
    expect(reconWords(t)).toContain('at no rate');
  });

  it('returns lower the excess; within the allowance there is nothing to recover; unconfirmed slips are counted apart', () => {
    const back = approvedReq({ slips: [slip(3)], returns: [{ id: 'r', name: 'Membrane', unit: 'gal', qty: 1.35, ...sign('u1:qa') }] });
    expect(recon(back)[0]).toMatchObject({ returned: 1.35, netIssued: 1.65, excess: 0 });
    expect(recoveryStatus(recon(back)[0])).toBe('none');
    expect(reconWords(recon(back)[0])).toContain('Nothing to recover');
    expect(recon(approvedReq({ slips: [slip(1.5), slip(1, false)] }))[0]).toMatchObject({ issued: 2.5, unconfirmed: 1 });
    expect(recon(approvedReq())).toEqual([]);
  });

  it('flags short use when far less went out than the procedure expects', () => {
    expect(recon(approvedReq({ slips: [slip(1)] }), 1)[0].shortUse).toBe(true);
    expect(recon(approvedReq({ slips: [slip(1.5)] }))[0]).not.toHaveProperty('shortUse');
  });

  it('recovery lines for the bill check: only an excess, with the decision, and the totals count decided lines with a rate', () => {
    const lines = recon(approvedReq({ slips: [slip(3)] }));
    const snag = (over: Partial<(typeof lines)[0]> = {}) => ({ issueKey: 'HL-99', unitId: 'A-14-1401', room: 'Hall bath', materialsRequest: approvedReq({ recon: { at: '2026-12-09T10:00:00.000Z', lines: [{ ...lines[0], ...over }] } }) });
    const open = recoveryLines(snag(), () => 'approver', (iso) => iso.slice(0, 10));
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ issueKey: 'HL-99', room: 'Hall bath', day: '2026-12-09', status: 'open', excess: 1.35, amount: 60.75 });
    expect(recoveryTotals(open)).toMatchObject({ open: 1, toRecover: 0, noRate: 0 });
    const decided = recoveryLines(snag({ decision: { action: 'recover', reason: 'lost_or_stolen', need: { ...NEED, doc: 'back-charge' }, first: sign('u2:approver') } }), () => 'approver', (iso) => iso.slice(0, 10));
    expect(decided[0]).toMatchObject({ status: 'recover', reason: 'lost_or_stolen', reasonLabel: 'Lost or stolen', decidedBy: 'approver' });
    expect(decided[0]).not.toHaveProperty('decision');
    expect(recoveryTotals(decided)).toMatchObject({ open: 0, toRecover: 60.75 });
    const accepted = recoveryLines(snag({ decision: { action: 'accept', reason: 'design_change', need: { ...NEED, doc: 'back-charge' }, first: sign('u2:approver') } }), () => 'approver', (iso) => iso.slice(0, 10));
    expect(recoveryTotals(accepted)).toMatchObject({ open: 0, toRecover: 0 });
    expect(recoveryLines(snag({ excess: 0 }), () => 'approver', (iso) => iso.slice(0, 10))).toEqual([]);
  });

  it('no long dashes in any words', () => {
    const [l] = recon(approvedReq({ slips: [slip(3)] }));
    expect(`${reconWords(l)} ${page()} ${JSON.stringify(approvalFor(demo(), 'material request', 900))}`).not.toMatch(/[\u2013\u2014]/);
  });
});
