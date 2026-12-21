// Lane F19: the owner sees when crews may work in the home, from the checked work-hours rule (the HOA's rules page),
// with its citation. No rule, no band.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { renderSiteRulesPage, LEGAL_LABEL_TAG } from '../src/core/legalPage';
import { DEMO_HOA, DEMO_HOA_TITLE } from '../src/seed/legalPages';

const OWNER = { accountId: 'owner-1' };
const ME = { accountId: 'akash' };
const U2 = { accountId: 'u2' };

async function site() {
  const m = makeService();
  await m.svc.seedDemo(ME, {});
  m.jira.admins = new Set(['akash']);
  m.store.personas.set('u2', 'approver');
  await m.svc.setPersonaView(OWNER, { persona: 'tenant', unitId: 'A-13-1302' });
  return m;
}

describe('work hours on the owner screen', () => {
  it('no hours rule pinned: no band', async () => {
    const m = await site();
    const r = await m.svc.tenantView(OWNER);
    expect(r.ok && r.data.workHours).toBeUndefined();
  });

  it('the HOA rules page pinned: the owner gets its hours and the clause', async () => {
    const m = await site();
    const made = await m.confluence.createPage('DD', DEMO_HOA_TITLE, renderSiteRulesPage(DEMO_HOA, 'Draft', 'Fictional.'), LEGAL_LABEL_TAG);
    if ('conflict' in made) throw new Error('conflict');
    expect((await m.svc.pinSiteRules(U2, { pageId: made.pageId })).ok).toBe(true);
    const r = await m.svc.tenantView(OWNER);
    expect(r.ok && r.data.workHours).toEqual({ from: '08:00', to: '18:00', days: [1, 2, 3, 4, 5], cite: expect.stringMatching(/HOA rules, clause 4\.2/) });
  });
});
