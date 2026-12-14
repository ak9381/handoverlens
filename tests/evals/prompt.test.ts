// The agent's own instructions (resource/agent/prompts/agent.txt, the Rovo skills and the action descriptions), checked
// for the rules the live Rovo runs on production showed it needs. Rovo's model is not run here; see docs/EVALS.md.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const prompt = readFileSync('resource/agent/prompts/agent.txt', 'utf8');
const skill = readFileSync('skills/procedure-change-from-comebacks/SKILL.md', 'utf8');
const manifest = parse(readFileSync('manifest.yml', 'utf8'));
const job = (letter: string) => prompt.split('\n').find((l) => l.startsWith(`${letter}. `)) ?? '';
const action = (key: string) => manifest.modules.action.find((a: { key: string }) => a.key === key);

// Live run: "Why do leaks keep coming back on MS-WP-03?" showed the CREATE card first in 5 of 5 runs, with no explanation.
describe('comebacks: explain first, draft only when the person says yes', () => {
  const n = job('N');
  it('job N calls comeback-patterns first and never proposes in that first reply', () => {
    expect(n).toMatch(/Always call comeback-patterns first \(it only reads\)/);
    expect(n).toMatch(/Never call propose-procedure-change in that first reply, even when the user asks to fix it\./);
    expect(n.indexOf('comeback-patterns first')).toBeLessThan(n.indexOf('call propose-procedure-change once'));
  });
  it('job N explains the grouped evidence (failed step, keys, decoys left out, or "No common cause found") before any offer', () => {
    const explain = n.indexOf('explain the grouped evidence');
    const ask = n.indexOf('Do you want me to draft a procedure change for Step <n>?');
    expect(explain).toBeGreaterThan(0);
    expect(ask).toBeGreaterThan(explain);
    expect(n).toMatch(/"No common cause found" gets exactly that sentence, its comebacks with their failed steps, and no offer to draft/);
    expect(n).toMatch(/list each comeback in the group by issue key with its unit, unit type and room/);
    expect(n).toMatch(/say which comebacks were left out and at which step/);
  });
  it('job N proposes only after a yes in a later message, and saves nothing on a no', () => {
    expect(n).toMatch(/End that reply with one question and stop/);
    expect(n).toMatch(/Only after the person says yes in a later message, call propose-procedure-change once/);
    expect(n).toMatch(/If the person says no, save nothing\./);
  });
  it('the skill says the same, in order: patterns, explain, ask, and only on yes propose', () => {
    const steps = skill.split('\n').filter((l) => /^\d\. /.test(l));
    const at = (re: RegExp) => steps.findIndex((l) => re.test(l));
    expect(at(/^1\. Call comeback-patterns.*Do this first/)).toBe(0);
    expect(at(/Do you want me to draft a procedure change/)).toBeGreaterThan(at(/what the notes of the group share/));
    expect(at(/Do not call propose-procedure-change yet/)).toBe(at(/Do you want me to draft/));
    expect(at(/^6\. Only after the person says yes.*call propose-procedure-change/)).toBe(5);
    expect(skill).toMatch(/propose-procedure-change is never in the same reply as it/);
  });
  it('the action contract is kept: comeback-patterns reads (GET), propose-procedure-change saves a draft (CREATE), same inputs', () => {
    expect(action('comeback-patterns').actionVerb).toBe('GET');
    const p = action('propose-procedure-change');
    expect(p.actionVerb).toBe('CREATE');
    expect(Object.keys(p.inputs).sort()).toEqual(['comebackKeys', 'evidence', 'kind', 'limit', 'procedureId', 'reading', 'stepName', 'to']);
    expect(p.description).toMatch(/^Only after comeback-patterns was explained and the person said yes to a draft\./);
    expect(p.description.length).toBeLessThanOrEqual(255);
  });
});

// Live run: "Why can't HL-54 close?" on a hand-made item named no way to bring it in.
describe('a hand-made item: the agent passes on how to bring it in', () => {
  it('job B quotes explain-block\'s not-a-punch-item message unchanged, with the panel button, and never brings it in itself', () => {
    expect(job('B')).toMatch(/If it says the issue is not a SmartSnagFix punch item, quote its message unchanged: it says how to bring the issue in \(the Bring into SmartSnagFix button on the SmartSnagFix panel of the work item\); never bring it in yourself\./);
  });
});

// Live run: "Which claims are waiting for a check?" left out the unit and room in 2 of 5 runs; "Why can't HL-42
// close?" showed bare page URLs instead of page titles in 1 of 5.
describe('claims name the unit and room; links carry the page title', () => {
  it('job G names each punch item with its unit and room before its claims, in every claims answer', () => {
    expect(job('G')).toMatch(/Always name each punch item with its unit and room from the result before its claims, for example "HL-10, Unit 1401, Hall bath" \(unitLabel and room\), in every answer about claims, even a short one\./);
  });
  it('rule 12: a Confluence link has the page title as its text, never a bare URL, "here" or "link"', () => {
    const rule = prompt.split('\n').find((l) => l.startsWith('12. ')) ?? '';
    expect(rule).toMatch(/Every link to a Confluence page has the page title from the result as its text/);
    expect(rule).toMatch(/\[<page title>, step <n>\]\(<url>\) or \[<page title>, version <N>\]\(<url>\)/);
    expect(rule).toMatch(/Never write a bare URL, never use the URL or "here" or "link" as the text/);
    // The rules stay numbered in order, so the model reads 12 after 11.
    const nums = prompt.split('\n').map((l) => /^(\d+)\. /.exec(l)?.[1]).filter(Boolean).map(Number);
    expect(nums).toEqual(nums.map((_, i) => i + 1));
  });
  it('every link the instructions write has words as its text, never the URL', () => {
    const links = [...prompt.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)];
    expect(links.length).toBeGreaterThan(5);
    for (const [, text] of links) expect(text).not.toMatch(/^(<?url>?|https?:)/i);
  });
});
