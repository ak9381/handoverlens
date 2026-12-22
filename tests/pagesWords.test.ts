// Every Confluence page the app writes reads in today's words: no old name, no "witness", no demo-only labels such as
// sample or fictional, no exclamation mark. Read as a person reads the page: markup stripped first.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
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
const BANNED = /witness|HandoverLens|fictional|sample|India|\bsnag|illustrat|Welcome to your new space|!|\breal\b|AI suggestion|\bdemo|AI[- ]generated/i;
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
      certPage(sheet, 'Morgan Shaw (approver)', '2026-12-15', undefined, 'https://site/p?tab=bills'),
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

// Owner, 21 Dec: no demo, no fictional, no sample, no AI generated words anywhere a person reads. Every string and JSX
// text in the screens, the service's messages, the seed and the agent prompts is read here, so a new one fails the build.
// A string with no space is a key, an id or a path; a token joined by - . / _ @ inside it (hl-demo-pill) is a class or id.
const SHOWN = /\bdemo(s|dev)?\b|fictional|\bsamples?\b|illustrat|\bAI[- ]generated|\bAI data\b/i;
const SOURCES = ['static/building/src', 'src/core', 'src/service', 'src/seed', 'remote-agent/src', 'remote-agent/web'];
// mock.ts is the local preview's fake backend; pageTitles.ts holds the old titles it renames.
const SKIP = /static\/building\/src\/mock\.ts$|src\/service\/pageTitles\.ts$/;
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) && !SKIP.test(join(d, f)) ? [join(d, f)] : []));
/** Words a person could read in one source file: strings and JSX text, with keys, ids and class names left out. */
export function shownWords(path: string, src: string): string[] {
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    const text = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? n.text.trim() : '';
    if (/\s/.test(text) && SHOWN.test(text.replace(/\S*\w[-./_@]\w\S*/g, ' '))) out.push(`${path}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ${text.slice(0, 100)}`);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe('words on screen', () => {
  it('the check catches a demo word and leaves class names and ids alone', () => {
    expect(shownWords('a.tsx', 'const a = <button className="hl-btn hl-demo-pill" data-testid="try-demo">Try the demo</button>;')).toHaveLength(1);
    expect(shownWords('a.ts', "fail('X', 'DemoDev fixers are fictional.');")).toHaveLength(1);
    expect(shownWords('a.ts', "const k = 'demo:priya:qa'; const c = 'hl-btn subtle hl-door-demo';")).toEqual([]);
  });

  it('no screen, message, page or prompt says demo, fictional, sample, illustration or AI generated', () => {
    const found = SOURCES.flatMap(files).flatMap((f) => shownWords(f, readFileSync(f, 'utf8')));
    const prompts = readdirSync('resource/agent/prompts').map((f) => join('resource/agent/prompts', f)).filter((f) => SHOWN.test(readFileSync(f, 'utf8')));
    expect([...found, ...prompts]).toEqual([]);
  }, 60_000);
});
