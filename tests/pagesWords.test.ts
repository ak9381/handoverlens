// Every Confluence page the app writes reads in today's words: no old name, no "witness", no demo-only labels such as
// sample or fictional, no exclamation mark. Read as a person reads the page: markup stripped first.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { renderProcedurePage } from '../src/core/procedure';
import { renderPolicyPage } from '../src/core/materialsPolicy';
import { renderRulesPage, draftFromPack } from '../src/core/rulesPage';
import { buildSheet, certPage } from '../src/core/runningBill';
import { RULES } from '../src/core/rules';
import { PROCEDURES } from '../src/seed/demodev';
import { STARTER_PROCEDURES } from '../src/seed/starter';
import { DEMO_POLICY } from '../src/seed/materialsPolicy';

const me = { accountId: 'akash' };
const BANNED = /witness|HandoverLens|fictional|sample|India|\bsnag|illustrat|Welcome to your new space|!|\breal\b|AI suggestion/i;
/** What a reader sees: CDATA bodies kept as text, tags and macro parameters' markup gone, entities read. */
export const pageText = (html: string) =>
  html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, ' $1 ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('page words', () => {
  it('the renderers: procedures, starters, policy, approved rules, pay app', () => {
    const sheet = buildSheet({ woId: 'WO-113', contractor: 'AquaSeal Contractors', billNo: 'RA-1', currency: 'USD' }, []);
    const bodies = [
      ...[...PROCEDURES, ...STARTER_PROCEDURES].map((d) => renderProcedurePage(d)),
      renderPolicyPage(DEMO_POLICY, 'Approved', ''),
      renderRulesPage(draftFromPack(RULES['US-TX']), 'Approved', 'In use on this site.'),
      certPage(sheet, 'Megan Shaw (approver)', '2026-12-15', undefined, 'https://site/p?tab=bills'),
    ];
    for (const b of bodies) expect(pageText(b)).not.toMatch(BANNED);
  });

  it('every page in the space after Reset and a closed item reads clean', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    let from: number | undefined = 0;
    while (from !== undefined) {
      const r = await m.svc.resetDemo(me, { from, count: 7 });
      if (!r.ok) throw new Error(JSON.stringify(r));
      from = r.data.next;
    }
    const closed = (await m.store.listSnags()).find((s) => s.state === 'closed')!;
    const rec = await m.svc.createHandoverReport(me, { issueKey: closed.issueKey });
    expect(rec.ok).toBe(true);
    const pages = [...m.confluence.pages.values()];
    expect(pages.length).toBeGreaterThan(5);
    for (const p of pages) expect(pageText(`${p.title} ${p.body}`), p.title).not.toMatch(BANNED);
  });
});
