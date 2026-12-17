// A site rules Confluence page (HOA, subcontract or the owner's own rules): one table, Clause, Rule, Applies to,
// Limit, Must or should. The app reads it back into legal rules; a row it cannot read is a problem that blocks
// pinning, never a guess. Same shape as the Local rules page (src/core/rulesPage.ts). No Forge imports.
import { parse } from 'node-html-parser';
import { periodMs } from './comebacks';
import type { Bound, Hours, LegalRule, LegalTarget, SettingKey, StepMatch } from './legalTypes';

export const LEGAL_LABEL_TAG = 'handoverlens-legal';
export type SiteRulesDraft = { kind: 'hoa' | 'subcontract' | 'owner'; rows: { clause: string; rule: string; appliesTo: string; limit: string; force: string }[] };
export type SiteRulesParse = { ok: true; kind: SiteRulesDraft['kind']; rules: Omit<LegalRule, 'page'>[]; problems: string[] } | { ok: false; error: string };

const MAX_ROWS = 40;
const KINDS: Record<SiteRulesDraft['kind'], string> = { hoa: 'HOA rules', subcontract: 'Subcontract', owner: 'Owner rules' };
// "setting: <name>" words, the setting each names, and the units its limit may use.
const SETTINGS: Record<string, { key: SettingKey; units: string[] }> = {
  retainage: { key: 'retainagePct', units: ['%'] },
  'retainage release days': { key: 'retainageReleaseDays', units: ['days', 'working days'] },
  'cure days': { key: 'cureDays', units: ['days', 'working days'] },
  'proof ask days': { key: 'proofAskDays', units: ['days', 'working days'] },
  'offer days': { key: 'dueDays', units: ['days'] },
  'cover years': { key: 'coverYears', units: ['years'] },
};
const DAYS: Record<string, number[]> = { 'mon to fri': [1, 2, 3, 4, 5], 'mon to sat': [1, 2, 3, 4, 5, 6], 'every day': [1, 2, 3, 4, 5, 6, 7] };
const GRAMMAR = {
  appliesTo: `setting: ${Object.keys(SETTINGS).join(', ')}; or step: MS-WP-03 step 7; or trade: Tiling; or all steps`,
  limit: '>= 10 %, <= 5 working days, hours 08:00 to 18:00 Mon to Fri (or Mon to Sat, every day), or needs: HOA approval letter',
};

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderSiteRulesPage(d: SiteRulesDraft, status: 'Draft' | 'Pinned', note: string): string {
  const head = '<tr><th>Clause</th><th>Rule</th><th>Applies to</th><th>Limit</th><th>Must or should</th></tr>';
  const rows = d.rows.map((r) => `<tr>${[r.clause, r.rule, r.appliesTo, r.limit, r.force].map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  return [
    `<p><strong>Status: ${status}.</strong> ${esc(note)}</p>`,
    `<p><em>${KINDS[d.kind]}. SmartSnagFix checks work against this page only after a second person pins it, and keeps running on the pinned version until someone pins a newer one. Indicative, not legal advice.</em></p>`,
    `<p>Applies to: ${esc(GRAMMAR.appliesTo)}. Limit: ${esc(GRAMMAR.limit)}. Must or should: must, or should.</p>`,
    `<table data-hl="legal" data-kind="${d.kind}"><tbody>${head}${rows}</tbody></table>`,
  ].join('');
}

export function starterSiteRules(kind: SiteRulesDraft['kind']): SiteRulesDraft {
  const blank = { clause: '', rule: 'Write the rule in one plain sentence.', appliesTo: GRAMMAR.appliesTo, limit: GRAMMAR.limit, force: 'must or should' };
  return { kind, rows: [blank, { ...blank }, { ...blank }] };
}

function targetOf(text: string): { kind: 'step'; match: StepMatch } | { setting: SettingKey; units: string[] } | undefined {
  const t = text.trim();
  let m = /^setting:\s*(.+)$/i.exec(t);
  if (m) {
    const s = SETTINGS[m[1].trim().toLowerCase()];
    return s && { setting: s.key, units: s.units };
  }
  m = /^step:\s*([A-Za-z0-9-]+)\s+step\s+(\d+)$/i.exec(t);
  if (m) return { kind: 'step', match: { procedureId: m[1].toUpperCase(), stepNo: Number(m[2]) } };
  m = /^trade:\s*(.+)$/i.exec(t);
  if (m) return { kind: 'step', match: { trade: m[1].trim() } };
  return /^all steps$/i.test(t) ? { kind: 'step', match: {} } : undefined;
}

type Limit = { bound: Bound } | { hours: Hours } | { evidence: string };
function limitOf(text: string): Limit | undefined {
  const t = text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/≤/g, '<=').replace(/≥/g, '>=').trim();
  let m = /^(<=|>=)\s*(\d+(?:\.\d+)?)\s*(\S.*)$/.exec(t);
  if (m) return { bound: { op: m[1] as Bound['op'], value: Number(m[2]), unit: m[3].trim() } };
  m = /^hours\s+([01]\d|2[0-3]):([0-5]\d)\s+to\s+([01]\d|2[0-3]):([0-5]\d)\s+(.+)$/i.exec(t);
  if (m) {
    const days = DAYS[m[5].trim().toLowerCase()];
    const from = `${m[1]}:${m[2]}`;
    const to = `${m[3]}:${m[4]}`;
    return days && from < to ? { hours: { from, to, days } } : undefined;
  }
  m = /^needs:\s*(\S.*)$/i.exec(t);
  return m ? { evidence: m[1].trim() } : undefined;
}

export function parseSiteRulesPage(html: string): SiteRulesParse {
  let root;
  try {
    root = parse(html || '');
  } catch {
    return { ok: false, error: 'the page could not be read' };
  }
  const table = root.querySelector('table[data-hl="legal"]');
  if (!table) return { ok: false, error: 'the page has no site rules table' };
  const problems: string[] = [];
  const kindAttr = table.getAttribute('data-kind') as SiteRulesDraft['kind'] | undefined;
  const kind = kindAttr && kindAttr in KINDS ? kindAttr : 'owner';
  if (kind !== kindAttr) problems.push('the page does not say whether it holds HOA, subcontract or owner rules');
  const rows = table.querySelectorAll('tr').filter((tr) => tr.querySelectorAll('td').length >= 5);
  if (rows.length > MAX_ROWS) problems.push(`the table has ${rows.length} rows; at most ${MAX_ROWS} are read`);
  if (!rows.length) problems.push('the table has no rules');
  const seen = new Set<string>();
  const rules: Omit<LegalRule, 'page'>[] = [];
  for (const tr of rows.slice(0, MAX_ROWS)) {
    const [clause, rule, appliesTo, limitText, forceText] = tr.querySelectorAll('td').map((x) => x.text.trim());
    const bad = (why: string) => problems.push(`Clause ${clause || '(blank)'}: ${why}`);
    if (!clause) { bad('every row needs a clause number'); continue; }
    if (seen.has(clause)) { bad('this clause is on the page twice'); continue; }
    seen.add(clause);
    if (!rule) { bad('the rule is empty'); continue; }
    const force = ({ must: 'must', should: 'default' } as const)[forceText.toLowerCase() as 'must' | 'should'];
    if (!force) { bad('Must or should must say must or should'); continue; }
    const target = targetOf(appliesTo);
    if (!target) { bad(`Applies to is not one of: ${GRAMMAR.appliesTo}`); continue; }
    const limit = limitOf(limitText);
    if (!limit) { bad(`Limit is not one of: ${GRAMMAR.limit}`); continue; }
    let t: LegalTarget;
    if ('setting' in target) {
      if (!('bound' in limit)) { bad('a setting needs a limit like >= 10 % or <= 5 working days'); continue; }
      if (!target.units.includes(limit.bound.unit.toLowerCase())) { bad(`this setting's limit is in ${target.units.join(' or ')}`); continue; }
      t = { kind: 'setting', key: target.setting };
    } else {
      const on = 'hours' in limit ? 'hours' : 'evidence' in limit ? 'evidence' : periodMs(`1 ${limit.bound.unit}`) ? 'period' : 'value';
      t = { ...target, on };
    }
    rules.push({
      id: `site-${clause}`,
      jurisdiction: 'site',
      layer: 'private',
      source: KINDS[kind],
      summary: rule,
      target: t,
      ...limit,
      force,
      // A setting is the builder's number; a step rule is read by whoever records the step.
      binds: t.kind === 'setting' ? 'builder' : 'all',
      checked: true,
    });
  }
  return { ok: true, kind, rules, problems };
}
