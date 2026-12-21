// Resident requests: Rovo reads a brief (GET) and may save a proposed change (CREATE, a draft only); QA accepts or rejects
// each field. The server checks every input, the caller comes from the context, and the proposer never accepts it.
import { describe, expect, it } from 'vitest';
import { admin, PAT, residentWorld } from './residentWorld';

const qa2 = { accountId: 'qa-2' };

async function world() {
  const w = await residentWorld();
  const key = await w.file({ email: PAT, summary: 'Water again', description: 'There is water dripping from the light fitting.' });
  await w.svc.setActingRole(admin, { role: 'qa' });
  await w.svc.setActingRole(qa2, { role: 'qa' });
  return { ...w, key };
}
const propose = (w: Awaited<ReturnType<typeof world>>, p: Record<string, unknown>, who = admin) => w.svc.proposeTriageChange(who, { issueKey: w.key, ...p } as never);

describe('resident brief: Rovo proposes, the site engineer accepts', () => {
  it('the brief changes nothing and says what the rules did not catch', async () => {
    const w = await world();
    const before = await w.store.getSnag(w.key);
    const r = await w.svc.residentBrief(admin, { issueKey: w.key });
    expect(r.ok && r.data.draft).toEqual([]);
    expect(await w.store.getSnag(w.key)).toEqual(before);
  });

  it('a proposal is a draft: fields from a fixed list, values checked against the unit and the trade list, a reason', async () => {
    const w = await world();
    const before = await w.store.getSnag(w.key);
    expect(await propose(w, { field: 'unitId', value: 'A-01-101', reason: 'x' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await propose(w, { field: 'room', value: 'Garage', reason: 'The owner said garage' })).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: expect.stringMatching(/Kitchen, Bath/) } });
    expect(await propose(w, { field: 'trade', value: 'roofing', reason: 'Roof' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await propose(w, { field: 'urgent', value: 'maybe', reason: 'Water near the light' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await propose(w, { field: 'room', value: 'Kitchen', reason: '' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await propose(w, { field: 'room', value: 'Kitchen', reason: 'x'.repeat(301) })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    const ok = await propose(w, { field: 'urgent', value: 'yes', reason: 'Water is dripping from a light fitting.' });
    expect(ok).toMatchObject({ ok: true, data: { status: 'proposed', field: 'urgent', value: 'yes' } });
    // Room names are matched to the unit's own spelling; a trade is the list key.
    expect(await propose(w, { field: 'room', value: 'kitchen', reason: 'Light over the sink' })).toMatchObject({ ok: true, data: { value: 'Kitchen' } });
    expect(await propose(w, { field: 'trade', value: 'Electrical', reason: 'A light fitting' })).toMatchObject({ ok: true, data: { value: 'electrical' } });
    // Nothing on the punch item changed; the words stay frozen.
    expect(await w.store.getSnag(w.key)).toEqual(before);
    const brief = await w.svc.residentBrief(admin, { issueKey: w.key });
    expect(brief.ok && brief.data.draft.map((d) => [d.field, d.value, d.status, d.proposedBy])).toEqual([
      ['urgent', 'yes', 'open', 'akash:qa'],
      ['room', 'Kitchen', 'open', 'akash:qa'],
      ['trade', 'electrical', 'open', 'akash:qa'],
    ]);
    // A newer proposal for the same field replaces the open one.
    await propose(w, { field: 'room', value: 'Bath', reason: 'Light over the bath' });
    const again = await w.svc.residentBrief(admin, { issueKey: w.key });
    expect(again.ok && again.data.draft.filter((d) => d.field === 'room').map((d) => d.value)).toEqual(['Bath']);
  });

  it('the caller comes from the context: no role, a contractor or the owner cannot propose or read the brief', async () => {
    const w = await world();
    const stranger = { accountId: 'nobody' };
    await w.store.putSettings({ ...(await w.store.getSettings()), demoMode: false, roleMap: { akash: 'qa', 'qa-2': 'qa', crew: 'contractor' }, companyMap: { crew: 'Lone Star' } });
    expect(await w.svc.residentBrief(stranger, { issueKey: w.key })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
    expect(await propose(w, { field: 'urgent', value: 'yes', reason: 'Water near a light' }, stranger)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
    expect((await propose(w, { field: 'urgent', value: 'yes', reason: 'Water near a light' }, { accountId: 'crew' })).ok).toBe(false);
    expect((await w.svc.residentBrief({ accountId: 'crew' }, { issueKey: w.key })).ok).toBe(false);
    expect(await propose(w, { field: 'urgent', value: 'yes', reason: 'Water near a light', accountId: 'qa-2' })).toMatchObject({ ok: true });
    const brief = await w.svc.residentBrief(admin, { issueKey: w.key });
    expect(brief.ok && brief.data.draft[0].proposedBy).toBe('akash');
  });

  it('the proposer cannot accept it; another the site engineer can; reject keeps the item as it was; then the item is reviewed as usual', async () => {
    const w = await world();
    await w.store.putSettings({ ...(await w.store.getSettings()), demoMode: false, roleMap: { akash: 'qa', 'qa-2': 'qa' } });
    await propose(w, { field: 'urgent', value: 'yes', reason: 'Water is dripping from a light fitting.' });
    await propose(w, { field: 'room', value: 'Kitchen', reason: 'Light over the sink' });
    const mine = await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'urgent', decision: 'accept' });
    expect(mine).toMatchObject({ ok: false, error: { code: 'SOD_VIOLATION' } });
    // No demo override on a real site.
    expect(await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'urgent', decision: 'accept', demoOverride: true })).toMatchObject({ ok: false, error: { code: 'SOD_VIOLATION' } });
    expect((await w.store.getSnag(w.key))?.urgent).toBeUndefined();
    expect(await w.svc.reviewTriageChange(qa2, { issueKey: w.key, field: 'urgent', decision: 'accept' })).toMatchObject({ ok: true, data: { status: 'accepted' } });
    expect(await w.svc.reviewTriageChange(qa2, { issueKey: w.key, field: 'room', decision: 'reject' })).toMatchObject({ ok: true, data: { status: 'rejected' } });
    const sn = (await w.store.getSnag(w.key))!;
    expect(sn).toMatchObject({ urgent: true, room: '', rawText: 'There is water dripping from the light fitting.', triage: 'pending' });
    // Decided once.
    expect(await w.svc.reviewTriageChange(qa2, { issueKey: w.key, field: 'urgent', decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    const audit = (await w.store.listAudit(w.key)).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(['triage_change_proposed_by_agent', 'triage_change_accepted', 'triage_change_rejected']));
    const brief = await w.svc.residentBrief(qa2, { issueKey: w.key });
    expect(brief.ok && brief.data.suggestion.urgent).toMatchObject({ value: true, reason: expect.stringMatching(/The site engineer accepted a proposed change: Water is dripping/) });
    // Only QA decides, and only while the request waits for triage.
    expect((await w.svc.triageSnag(qa2, { issueKey: w.key, decision: 'accept', discipline: 'electrical', room: 'Kitchen' })).ok).toBe(true);
    expect(await propose(w, { field: 'urgent', value: 'no', reason: 'Fixed' })).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
  });

  it('demo mode: one person playing the site engineer twice gets the refusal first, then a logged override', async () => {
    const w = await world();
    await propose(w, { field: 'trade', value: 'electrical', reason: 'A light fitting' });
    const r = await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'trade', decision: 'accept' });
    expect(r).toMatchObject({ ok: false, error: { code: 'SOD_VIOLATION', details: { demoOverride: true } } });
    expect(await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'trade', decision: 'accept', demoOverride: true })).toMatchObject({ ok: true });
    expect(await w.store.getSnag(w.key)).toMatchObject({ discipline: 'electrical' });
    expect((await w.store.listAudit(w.key)).map((a) => a.action)).toContain('demo_override');
    // Rejecting needs no second person.
    await propose(w, { field: 'room', value: 'Bath', reason: 'Light over the bath' });
    expect(await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'room', decision: 'reject' })).toMatchObject({ ok: true });
  });

  it('only the site engineer accepts; the room is checked again at accept', async () => {
    const w = await world();
    await propose(w, { field: 'room', value: 'Kitchen', reason: 'Light over the sink' }, qa2);
    await w.svc.setActingRole(admin, { role: 'approver' });
    expect(await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'room', decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
    await w.svc.setActingRole(admin, { role: 'qa' });
    expect(await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'colour', decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    const unit = (await w.store.getUnit('A-02-201'))!;
    await w.store.putUnits([{ ...unit, rooms: ['Bath'] }]);
    expect(await w.svc.reviewTriageChange(admin, { issueKey: w.key, field: 'room', decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});
