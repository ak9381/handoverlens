// Wave 2: phone walk drafts and severity (docs/photo-look-contract.md section 9), severity at triage, and the
// back-charge ledger (who pays, step 8): the rules in src/core/severity.ts and src/core/ledger.ts, then the service.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { jpeg, makeService } from './helpers';
import { addWorkingDays, chargeLine, draftRefusal, ledgerRow, ledgerStatus, repairAmount, type LedgerEntry } from '../src/core/ledger';
import { parseWalk, severityOf, suggestsQuickFix } from '../src/core/severity';
import { CURE_NOTICE, RULES } from '../src/core/rules';
import type { Result, Role } from '../src/core/types';

const err = <T>(r: Result<T>) => (r.ok ? undefined : r.error);

const me = { accountId: 'akash' };
const TZ = 'America/Chicago';
const entry = (e: Partial<LedgerEntry> = {}): LedgerEntry => ({ issueKey: 'HL-9', unitId: 'A-10-1003', room: 'Bath', woId: 'WO-111', contractor: 'Finecraft Interiors', basis: 'other_trade', payerKind: 'back_charge', amount: 1220, currency: 'USD', ...e });
const fixedBy = (woId: string, state = 'closed' as const) => ({ state, woId });
const open = { state: 'in_progress' as const, woId: 'WO-114' };

describe('cure deadline: working days', () => {
  it('counts Monday to Friday only, from the day after the notice', () => {
    expect(addWorkingDays('2026-12-09', 5)).toBe('2026-12-16'); // Wednesday to Wednesday
    expect(addWorkingDays('2026-12-11', 5)).toBe('2026-12-18'); // Friday: the weekend does not count
    expect(addWorkingDays('2026-12-12', 5)).toBe('2026-12-18'); // a Saturday notice runs from Monday
    expect(addWorkingDays('2026-12-13', 1)).toBe('2026-12-14');
    expect(addWorkingDays('2026-12-31', 2)).toBe('2027-01-04'); // across the year end and a weekend
    expect(() => addWorkingDays('Dec 9', 5)).toThrow();
  });
  it('the rule pack carries 5 working days, cited as AIA practice and marked configurable', () => {
    expect(CURE_NOTICE).toMatchObject({ workingDays: 5, configurable: true, source: expect.stringContaining('AIA A201') });
    for (const pack of Object.values(RULES)) expect(pack.cure).toBe(CURE_NOTICE);
  });
});

describe('ledger state machine', () => {
  const noticed = entry({ noticeAt: '2026-12-11T15:00:00.000Z', noticeHow: 'notice' }); // Friday 9 AM in Texas
  it('no notice on record: no charge, whatever the date', () => {
    const r = ledgerRow(entry(), open, '2027-03-01', 5, TZ);
    expect(r.status).toBe('not_noticed');
    expect(draftRefusal(r)).toBe('No notice on record for Finecraft Interiors. Send a notice to cure first.');
  });
  it('noticed: the cure period runs to the 5th working day, and drafting before it ends is refused', () => {
    expect(ledgerStatus(noticed, open, '2026-12-18', 5, TZ)).toEqual({ status: 'noticed', noticeDay: '2026-12-11', cureBy: '2026-12-18' });
    const r = ledgerRow(noticed, open, '2026-12-18', 5, TZ);
    expect(r.line).toBe('HL-9, caused by another trade, $1,220: noticed Dec 11, cure by Dec 18');
    expect(draftRefusal(r)).toBe('Finecraft Interiors has until Dec 18 to cure HL-9. A charge can be drafted after that.');
  });
  it('past the deadline with no cure: open to a charge, priced by the rule', () => {
    const r = ledgerRow(noticed, open, '2026-12-19', 5, TZ);
    expect(r.status).toBe('cure_open');
    expect(r.line).toBe('HL-9, caused by another trade, $1,220: noticed Dec 11, not cured by Dec 18');
    expect(draftRefusal(r)).toBeUndefined();
    expect(draftRefusal({ ...r, amount: undefined, amountNote: 'Not priced: no rate for crew.' })).toBe('Not priced: no rate for crew.');
  });
  it('cured by the contractor: its own work order did the repair and it is proven, so nothing is charged', () => {
    const r = ledgerRow(noticed, fixedBy('WO-111'), '2027-01-30', 5, TZ);
    expect(r.status).toBe('cured');
    expect(draftRefusal(r)).toBe('Finecraft Interiors cured HL-9: nothing to charge.');
    // Another work order's repair is no cure by this contractor.
    expect(ledgerRow(noticed, fixedBy('WO-114'), '2027-01-30', 5, TZ).status).toBe('cure_open');
  });
  it('drafted, then issued: each says so with the frozen amount', () => {
    const drafted = ledgerRow({ ...noticed, charge: { amount: 1220, draftedBy: 'm:approver', draftedAt: '2026-12-21T15:00:00.000Z' } }, open, '2026-12-22', 5, TZ);
    expect(drafted).toMatchObject({ status: 'charge_drafted', line: 'HL-9, caused by another trade: charge drafted, $1,220' });
    expect(draftRefusal(drafted)).toBe('A charge is already drafted for HL-9.');
    const issued = ledgerRow({ ...noticed, charge: { amount: 1220, draftedBy: 'm', draftedAt: 'x', issuedBy: 'b', issuedAt: 'y' } }, open, '2026-12-22', 5, TZ);
    expect(issued.status).toBe('charge_issued');
  });
  it("the Rovo line: drafted charges with their total, then the other rows as counts", () => {
    const d = (k: string, amount: number) => ledgerRow({ ...noticed, issueKey: k, contractor: 'AquaSeal Contractors', charge: { amount, draftedBy: 'm', draftedAt: '2026-12-21T15:00:00.000Z' } }, open, '2026-12-22', 5, TZ);
    expect(chargeLine('AquaSeal', [d('HL-1', 1220), d('HL-2', 980)], 'USD')).toBe('AquaSeal: 2 back-charges drafted, $2,200, both noticed and past cure.');
    expect(chargeLine('AquaSeal', [d('HL-1', 1220)], 'USD')).toBe('AquaSeal: 1 back-charge drafted, $1,220, noticed and past cure.');
    expect(chargeLine('AquaSeal', [ledgerRow(noticed, fixedBy('WO-111'), '2027-01-01', 5, TZ), ledgerRow(noticed, open, '2026-12-14', 5, TZ)], 'USD')).toBe('AquaSeal: no back-charges; 1 in the cure period; 1 cured by the contractor.');
  });
  it('amount: the repair step claims at the fixing work order rates; a claim with no rate prices nothing', () => {
    const row = { issueKey: 'HL-9', unitId: 'u', room: 'Bath', seq: 1, recordedAt: 't', status: 'within' as const };
    const wo = { labourRate: 300, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 40 }] };
    expect(repairAmount([{ ...row, crewClaimed: 2, crewAccepted: 2 }, { ...row, seq: 2, materialName: 'Membrane', materialUnit: 'gal', materialClaimed: 1.5, materialAccepted: 1.5 }], wo)).toEqual({ amount: 660 });
    expect(repairAmount([{ ...row, crewClaimed: 2, crewAccepted: 2 }], {})).toEqual({ note: 'No rate for crew: left out.' });
    expect(repairAmount([{ ...row, crewClaimed: 2, crewAccepted: 2 }, { ...row, seq: 2, materialName: 'Thinset', materialUnit: 'bag', materialClaimed: 1, materialAccepted: 1 }], wo)).toEqual({ amount: 600, note: 'No rate for thinset (bag): left out.' });
    expect(repairAmount([], wo).amount).toBeUndefined();
  });
});

describe('severity and walk rows', () => {
  it('reads the walk field strictly and the severity as a person set it; urgent and hazards win', () => {
    expect(parseWalk({ id: 'walk12345', row: 'row123456', n: 6, state: 'draft' })).toEqual({ id: 'walk12345', row: 'row123456', n: 6, state: 'draft' });
    for (const bad of [null, {}, { id: 'W!', row: 'row123456', n: 1, state: 'draft' }, { id: 'walk12345', row: 'row123456', n: 0, state: 'draft' }, { id: 'walk12345', row: 'row123456', n: 1, state: 'gone' }]) expect(parseWalk(bad)).toBeUndefined();
    expect(severityOf({})).toBe('standard');
    expect(severityOf({ severity: 'cosmetic' })).toBe('cosmetic');
    expect(severityOf({ severity: 'cosmetic', urgent: true })).toBe('urgent');
    expect(severityOf({ severity: 'cosmetic', rawText: 'sparks at the outlet' })).toBe('urgent');
    expect(suggestsQuickFix({ severity: 'cosmetic', lane: 'proven', state: 'raised' })).toBe(true);
    expect(suggestsQuickFix({ severity: 'cosmetic', lane: 'quick', state: 'raised' })).toBe(false);
    expect(suggestsQuickFix({ severity: 'cosmetic', lane: 'proven', state: 'in_progress' })).toBe(false);
  });
});

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role) => expect((await ctx.svc.setActingRole(me, { role })).ok).toBe(true);
  /** What the phone does: a capture issue with the property; then the issue event the trigger runs. */
  const capture = async (text: string, extra: Record<string, unknown> = {}) => {
    const [key] = await ctx.jira.createIssues('HL', 'Task', [{ summary: text, description: text }]);
    ctx.jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: 'A-12-1204', room: 'Kitchen', trade: '', text, ...extra }, photoDataUrl: jpeg(key) });
    return { key, r: await ctx.svc.ingestCapture(key, me.accountId) };
  };
  /** The walk's Send or a withdrawal: the property again, then the label edit's issue event. */
  const write = async (key: string, change: Record<string, unknown>, label?: string) => {
    const cap = ctx.jira.captures.get(key)!;
    const prev = cap.capture as Record<string, unknown> & { walk: Record<string, unknown> };
    cap.capture = { ...prev, ...change, walk: { ...prev.walk, ...(change.walk as object) } };
    if (label) cap.labels = [...cap.labels, label];
    return ctx.svc.ingestCapture(key, me.accountId);
  };
  const queue = async () => {
    const q = await ctx.svc.triageQueue(me);
    if (!q.ok) throw new Error(JSON.stringify(q));
    return q.data.items.map((i) => i.issueKey);
  };
  return { ...ctx, as, capture, write, queue };
}
const WALK = (n: number, state = 'draft') => ({ walk: { id: 'walkab12cd34', row: `row${n}abcdefg`, n, state }, severity: 'standard' });

describe('phone walk drafts (service)', () => {
  it('a draft waits out of triage; Send brings it in with its severity, the first words frozen and the edit kept apart', async () => {
    const { svc, store, capture, write, queue, as } = await setup();
    await as('qa');
    const { key, r } = await capture('Cabinet door rubs on the frame', WALK(1));
    expect(r).toMatchObject({ ok: true, data: { walk: 'draft' } });
    expect(await store.getSnag(key)).toBeUndefined();
    expect(await queue()).not.toContain(key);
    // The photo upload is another event on the draft: still held.
    expect((await svc.ingestCapture(key, me.accountId)).ok).toBe(true);
    expect(await store.getSnag(key)).toBeUndefined();
    const sent = await write(key, { text: 'Cabinet door rubs on the frame, top hinge loose', severity: 'cosmetic', walk: { state: 'sent' } }, 'handoverlens-sent');
    expect(sent).toMatchObject({ ok: true, data: { triage: 'pending' } });
    expect(await store.getSnag(key)).toMatchObject({ rawText: 'Cabinet door rubs on the frame', reviewedText: 'Cabinet door rubs on the frame, top hinge loose', severity: 'cosmetic', severityFrom: 'phone', walk: { n: 1 } });
    expect(await queue()).toContain(key);
    expect(await store.getMeta(`walkDraft:${key}`)).toBeUndefined();
  });

  it('Urgent on the phone keeps today\'s urgent handling: first in triage, red on the tower', async () => {
    const { store, capture, write, queue } = await setup();
    const { key } = await capture('Water dripping from the ceiling light', WALK(2));
    await write(key, { severity: 'urgent', urgent: true, walk: { state: 'sent' } }, 'handoverlens-sent');
    expect(await store.getSnag(key)).toMatchObject({ urgent: true, severity: 'urgent' });
    expect((await queue())[0]).toBe(key);
  });

  it('a withdrawn draft is never a punch item, leaves one tombstone line, and a later event does not bring it back', async () => {
    const { svc, store, capture, write, queue } = await setup();
    const { key } = await capture('Not a defect after all, sorry', WALK(3));
    expect(await write(key, { walk: { state: 'withdrawn' } }, 'handoverlens-withdrawn')).toMatchObject({ ok: true, data: { walk: 'withdrawn' } });
    await svc.ingestCapture(key, me.accountId);
    expect(await store.getSnag(key)).toBeUndefined();
    expect(await queue()).not.toContain(key);
    expect((await store.listAudit(key)).map((a) => a.action)).toEqual(['walk_withdrawn']);
    expect(await store.getMeta(`walkDraft:${key}`)).toBeUndefined();
  });

  it('a row already made (an older server made drafts into items) is forgotten quietly when withdrawn', async () => {
    const { store, capture, write, queue } = await setup();
    const { key } = await capture('Paint drip on the hall door frame', { walk: { id: 'walkab12cd34', row: 'row9abcdefg', n: 9, state: 'sent' } });
    expect(await queue()).toContain(key);
    await write(key, { walk: { state: 'withdrawn' } }, 'handoverlens-withdrawn');
    expect(await store.getSnag(key)).toBeUndefined();
    expect(await queue()).not.toContain(key);
    expect((await store.listAudit(key)).at(-1)).toMatchObject({ action: 'walk_withdrawn', actor: 'phone' });
  });

  it('raw text is frozen: a later property write adds the reviewer words and severity, never rewrites what was said', async () => {
    const { store, capture, write, svc, as } = await setup();
    const { key } = await capture('Scuff on the hall wall by the door', { walk: { id: 'walkab12cd34', row: 'row4abcdefg', n: 4, state: 'sent' } });
    await write(key, { text: 'Two scuffs on the hall wall by the door', severity: 'cosmetic' });
    expect(await store.getSnag(key)).toMatchObject({ rawText: 'Scuff on the hall wall by the door', reviewedText: 'Two scuffs on the hall wall by the door', severity: 'cosmetic' });
    expect((await store.listAudit(key)).at(-1)).toMatchObject({ action: 'capture_updated', detail: { severity: 'cosmetic', words: true } });
    // QA's severity is QA's: a later phone write does not undo it.
    await as('qa');
    expect((await svc.setSeverity(me, { issueKey: key, severity: 'standard' })).ok).toBe(true);
    await write(key, { severity: 'cosmetic' });
    expect((await store.getSnag(key))!.severity).toBe('standard');
  });
});

describe('severity at review (service)', () => {
  it('Cosmetic suggests the quick fix and the site engineer confirms it; nothing changes lane on its own', async () => {
    const { svc, store, capture, as } = await setup();
    await as('qa');
    const { key } = await capture('Old water stain on the ceiling, dry, paint only');
    const r = await svc.setSeverity(me, { issueKey: key, severity: 'cosmetic' });
    expect(r).toMatchObject({ ok: true, data: { severity: 'cosmetic', urgent: false, suggestQuickFix: true } });
    expect((await store.getSnag(key))!.lane).toBe('proven');
    expect((await svc.setLane(me, { issueKey: key, lane: 'quick', reason: 'Cosmetic' })).ok).toBe(true);
    expect((await store.getSnag(key))!.lane).toBe('quick');
    const e = await svc.explainBlock(me, { issueKey: key });
    expect(e.ok && e.data.explanationText.split('\n').at(-1)).toBe('Severity: Cosmetic.');
  });
  // k6 persona-site-qa (16 Dec): Accept at triage re-ran the suggestion ("water stain" reads full procedure) and put a
  // quick fix QA had confirmed back on the full procedure. QA's choice survives the accept; with no choice, it suggests.
  it('a lane the site engineer chose survives Accept at review; with no choice, triage still suggests', async () => {
    const { svc, store, capture, as } = await setup();
    await as('qa');
    const { key } = await capture('Old water stain on the ceiling, dry, paint only');
    await svc.setSeverity(me, { issueKey: key, severity: 'cosmetic' });
    expect((await svc.setLane(me, { issueKey: key, lane: 'quick', reason: 'Cosmetic: the site engineer chose the quick fix' })).ok).toBe(true);
    const sn = (await store.getSnag(key))!;
    const r = await svc.triageSnag(me, { issueKey: key, decision: 'accept', discipline: String(sn.discipline), room: sn.room });
    expect(r.ok).toBe(true);
    expect((await store.getSnag(key))!).toMatchObject({ triage: 'accepted', lane: 'quick' });
    const { key: other } = await capture('Old water stain on the ceiling, dry, paint only');
    const o = (await store.getSnag(other))!;
    expect((await svc.triageSnag(me, { issueKey: other, decision: 'accept', discipline: String(o.discipline), room: o.room })).ok).toBe(true);
    expect((await store.getSnag(other))!.lane).toBe('proven');
  });
  it('the explanation names the severity and the quick-fix suggestion while it stands', async () => {
    const { svc, capture, as } = await setup();
    await as('qa');
    const { key } = await capture('Water stain on the ceiling by the vent, dry to the touch');
    await svc.setSeverity(me, { issueKey: key, severity: 'cosmetic' });
    const e = await svc.explainBlock(me, { issueKey: key });
    expect(e.ok && e.data.severity).toBe('cosmetic');
    expect(e.ok && e.data.explanationText.split('\n').at(-1)).toBe('Severity: Cosmetic. A quick fix may do instead of the full procedure; the site engineer decides.');
  });
  it('an urgent item or a hazard stays Urgent; a contractor or an owner cannot set severity; bad input is refused', async () => {
    const { svc, as, capture } = await setup();
    await as('qa');
    const { key } = await capture('Sparks from the outlet by the sink');
    expect((await svc.setSeverity(me, { issueKey: key, severity: 'cosmetic' })).ok).toBe(false);
    expect((await svc.setSeverity(me, { issueKey: key, severity: 'urgent' })).ok).toBe(true);
    expect((await svc.setSeverity(me, { issueKey: 'HL-5', severity: 'huge' })).ok).toBe(false);
    await as('contractor');
    expect(err(await svc.setSeverity(me, { issueKey: 'HL-5', severity: 'cosmetic' }))?.code).toBe('FORBIDDEN_ROLE');
  });
  it('the tower data carries the severity a person set', async () => {
    const { svc, as } = await setup();
    await as('qa');
    await svc.setSeverity(me, { issueKey: 'HL-5', severity: 'cosmetic' });
    const v = await svc.getPlanView(me, {});
    const sn = v.ok && v.data.units.flatMap((u) => u.snags).find((s) => s.issueKey === 'HL-5');
    expect(sn && sn.severity).toBe('cosmetic');
  });
  // Live 16 Dec (HL-55, the owner report): Cosmetic did not stay because the snag entity did not declare severity, and
  // Forge refuses an attribute the manifest leaves out. Every field these flows write must be declared.
  it('severity, the walk review words and the damage links are declared on the snag entity', async () => {
    const { svc, store, capture, write, as } = await setup();
    await as('qa');
    const owner = (await store.listSnags()).find((x) => x.source === 'tenant' && x.triage === 'pending')!;
    expect(await svc.setSeverity(me, { issueKey: owner.issueKey, severity: 'cosmetic' })).toMatchObject({ ok: true, data: { suggestQuickFix: true } });
    const { key } = await capture('Cabinet door rubs on the frame', WALK(1));
    await write(key, { text: 'Cabinet door rubs on the frame, top hinge loose', severity: 'cosmetic', walk: { state: 'sent' } }, 'handoverlens-sent');
    expect((await svc.raiseDamage(me, { issueKey: 'HL-8', room: 'Living', discipline: 'plumbing', words: 'Drilled into the pipe behind the new outlet', dataUrl: jpeg('damage') })).ok).toBe(true);
    const attrs = new Set(Object.keys(parse(readFileSync('manifest.yml', 'utf8')).app.storage.entities.find((e: { name: string }) => e.name === 'snag').attributes));
    const keys = new Set((await store.listSnags()).flatMap((x) => Object.keys(x)));
    for (const k of ['severity', 'severityFrom', 'reviewedText', 'walk', 'causedBy', 'damaged']) expect(keys.has(k), k).toBe(true);
    expect([...keys].filter((k) => !attrs.has(k))).toEqual([]);
  });
});

describe('back-charge ledger (service)', () => {
  it('the demo example: HL-21 charged to Finecraft, noticed, past cure, drafted at the rule price, on the card and the Rovo line', async () => {
    const { svc, as } = await setup();
    await as('approver');
    const c = await svc.getSnagChain(me, { issueKey: 'HL-21' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    expect(c.data.ledger).toMatchObject({ woId: 'WO-111', contractor: 'Finecraft Interiors', status: 'charge_drafted', noticeHow: 'notice', basis: 'other_trade' });
    expect(c.data.ledger!.charge!.amount).toBeGreaterThan(0);
    expect(c.data.ledger!.charge!.draftedAt > c.data.ledger!.cureBy!).toBe(true);
    const sc = await svc.contractorScorecard(me, { contractor: 'Finecraft' });
    const card = sc.ok && sc.data.cards.find((x) => x.charges?.length);
    expect(card && card.chargeLine).toMatch(/^Finecraft Interiors: 1 back-charge drafted, \$[\d,]+(\.\d\d)?, noticed and past cure\.$/);
    const aq = await svc.contractorScorecard(me, { contractor: 'AquaSeal' });
    expect(aq.ok && aq.data.cards.find((x) => x.chargeLine)?.chargeLine).toBe('AquaSeal Contractors: no back-charges; 4 cured by the contractor.');
  });

  it('issuing is the approver\'s only: the site engineer (no Jira admin) and the contractor are refused, the approver issues once', async () => {
    const { svc, as, store, jira } = await setup();
    // The billing engineer is an approver or a Jira admin (as for certifying a pay app): QA who is no admin is refused.
    jira.admins = new Set();
    await as('qa');
    expect(err(await svc.issueCharge(me, { issueKey: 'HL-21' }))?.code).toBe('FORBIDDEN_ROLE');
    await as('contractor');
    expect(err(await svc.issueCharge(me, { issueKey: 'HL-21' }))?.code).toBe('FORBIDDEN_ROLE');
    await as('approver');
    const r = await svc.issueCharge(me, { issueKey: 'HL-21' });
    expect(r.ok && r.data.row.status).toBe('charge_issued');
    expect((await svc.issueCharge(me, { issueKey: 'HL-21' })).ok).toBe(false);
    expect((await store.listAudit('HL-21')).at(-1)).toMatchObject({ action: 'charge_issued', detail: { woId: 'WO-111' } });
  });

  it('no charge without a notice on record, none before the cure deadline, then the rule price once it passed', async () => {
    const { svc, as, wait } = await setup();
    await as('qa');
    expect((await svc.draftPayerFor(me, { issueKey: 'HL-10' })).ok).toBe(true);
    await as('approver');
    expect((await svc.reviewPayer(me, { issueKey: 'HL-10', decision: 'confirm' })).ok).toBe(true);
    const before = await svc.getSnagChain(me, { issueKey: 'HL-10' });
    expect(before.ok && before.data.ledger).toMatchObject({ status: 'not_noticed', woId: 'WO-113' });
    expect(err(await svc.draftCharge(me, { issueKey: 'HL-10' }))?.message).toBe('No notice on record for AquaSeal Contractors. Send a notice to cure first.');
    const n = await svc.recordCureNotice(me, { issueKey: 'HL-10' });
    if (!n.ok) throw new Error(JSON.stringify(n));
    expect(n.data.row.status).toBe('noticed');
    expect((await svc.recordCureNotice(me, { issueKey: 'HL-10' })).ok).toBe(false);
    const early = await svc.draftCharge(me, { issueKey: 'HL-10' });
    expect(err(early)?.message).toMatch(/^AquaSeal Contractors has until \w{3} \d+ to cure HL-10\. A charge can be drafted after that\.$/);
    wait(9 * 86_400_000);
    const d = await svc.draftCharge(me, { issueKey: 'HL-10' });
    if (!d.ok) throw new Error(JSON.stringify(d));
    expect(d.data.row).toMatchObject({ status: 'charge_drafted', charge: { amount: expect.any(Number) } });
    expect(d.data.row.charge!.amount).toBeGreaterThan(0);
  });

  it('the contractor sees its own row; an owner never sees the ledger', async () => {
    const { svc, store } = await setup();
    expect((await svc.setPersonaView(me, { persona: 'contractor', company: 'Finecraft Interiors' })).ok).toBe(true);
    const sc = await svc.contractorScorecard(me, {});
    expect(sc.ok && sc.data.cards.flatMap((c) => c.charges ?? []).map((r) => r.issueKey)).toEqual(['HL-21']);
    expect((await svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-10-1003' })).ok).toBe(true);
    const own = await svc.getSnagChain(me, { issueKey: 'HL-21' });
    expect(JSON.stringify(own)).not.toMatch(/ledger|charge/);
    expect(await store.getMeta('ledger:HL-21')).toBeTruthy();
  });

  it('a deleted item takes its ledger row with it', async () => {
    const { svc, store } = await setup();
    expect(await svc.forgetDeleted('HL-21')).toBe(true);
    expect(await store.getMeta('ledger:HL-21')).toBeUndefined();
  });
});
