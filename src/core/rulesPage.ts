// A "Local rules" Confluence page: the cited rules for one country or state, which the app runs on once a person
// approves it. Same idea as procedure pages: the company's own page is the source of truth, and a page that can't
// be read cleanly is refused, never guessed at. Every number needs a source; "not found" blocks approval.
import { parse } from 'node-html-parser';
import type { RuleClock, RulesPack } from './rules';

export const NOT_FOUND = 'not found';
const FIELDS = ['label', 'dueDays', 'dueLabel', 'coverYears', 'coverLabel', 'handoverWord', 'locale', 'timeZone', 'footer'] as const;
type Field = (typeof FIELDS)[number];
// Optional money and deadline rows: absent means the pack keeps the app default (CURE_NOTICE, PROOF_ASK, no retainage).
const OPTIONAL = ['retainagePct', 'retainageReleaseDays', 'cureDays', 'proofAskDays'] as const;
type Optional = (typeof OPTIONAL)[number];
export type RulesDraft = { [K in Field]: string } & { [K in Optional]?: string } & { clocks: (Omit<RuleClock, 'days'> & { days: number | string })[] };

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function draftFromPack(p: RulesPack): RulesDraft {
  return {
    label: p.label,
    dueDays: String(p.dueDays),
    dueLabel: p.dueLabel,
    coverYears: String(p.coverYears),
    coverLabel: p.coverLabel,
    handoverWord: p.handoverWord,
    locale: p.locale,
    timeZone: p.timeZone,
    footer: p.footer,
    clocks: p.clocks.map((c) => ({ ...c })),
  };
}

/** A draft for a place we have no cited library for: every value "not found" until a person fills it from a source. */
export function blankDraft(label: string): RulesDraft {
  return {
    label,
    dueDays: NOT_FOUND,
    dueLabel: 'Fix due',
    coverYears: NOT_FOUND,
    coverLabel: NOT_FOUND,
    handoverWord: 'handover',
    locale: 'en',
    timeZone: 'UTC',
    footer: `Information only, not legal advice. Rules for ${label} not filled in yet.`,
    clocks: [{ label: 'Fix a reported defect', days: NOT_FOUND, source: NOT_FOUND }],
  };
}

export function renderRulesPage(d: RulesDraft, status: 'Draft' | 'Approved', note: string): string {
  const rows = [...FIELDS, ...OPTIONAL.filter((f) => d[f] !== undefined)].map((f) => `<tr><th>${f}</th><td>${esc(d[f])}</td></tr>`).join('');
  const clocks = d.clocks.map((c) => `<tr><td>${esc(c.label)}</td><td>${esc(c.days)}</td><td>${esc(c.source)}</td><td>${c.url ? `<a href="${esc(c.url)}">${esc(c.url)}</a>` : ''}</td></tr>`).join('');
  return [
    `<p><strong>Status: ${status}.</strong> ${esc(note)}</p>`,
    `<p><em>SmartSnagFix runs on this page only after a person approves it in SmartSnagFix setup. Every number needs a source; "${NOT_FOUND}" blocks approval. Information only, not legal advice.</em></p>`,
    `<h2>Rules</h2><table data-hl="rules"><tbody>${rows}</tbody></table>`,
    `<h2>Clocks</h2><table data-hl="clocks"><tbody><tr><th>Clock</th><th>Days</th><th>Source</th><th>Link</th></tr>${clocks}</tbody></table>`,
  ].join('');
}

export type RulesParse = { ok: true; draft: RulesDraft; problems: string[] } | { ok: false; error: string };

/** Reads a rules page back. `problems` lists what blocks approval (missing sources, "not found", bad numbers). */
export function parseRulesPage(html: string): RulesParse {
  let root;
  try {
    root = parse(html || '');
  } catch {
    return { ok: false, error: 'the page could not be read' };
  }
  const rules = root.querySelector('table[data-hl="rules"]');
  const clocksT = root.querySelector('table[data-hl="clocks"]');
  if (!rules || !clocksT) return { ok: false, error: 'the page has no Rules and Clocks tables' };
  const map = new Map<string, string>();
  for (const tr of rules.querySelectorAll('tr')) {
    const th = tr.querySelector('th')?.text.trim();
    if (th) map.set(th, tr.querySelector('td')?.text.trim() ?? '');
  }
  const d = {} as RulesDraft;
  for (const f of FIELDS) d[f] = map.get(f) ?? NOT_FOUND;
  for (const f of OPTIONAL) if (map.has(f)) d[f] = map.get(f);
  d.clocks = clocksT
    .querySelectorAll('tr')
    .filter((tr) => tr.querySelectorAll('td').length >= 3)
    .map((tr) => {
      const td = tr.querySelectorAll('td').map((x) => x.text.trim());
      const n = Number(td[1]);
      return { label: td[0], days: Number.isFinite(n) && td[1] !== '' ? n : td[1], source: td[2], ...(td[3] ? { url: td[3] } : {}) };
    });
  const problems: string[] = [];
  for (const f of FIELDS) if (!d[f] || d[f].toLowerCase() === NOT_FOUND) problems.push(`${f} is ${NOT_FOUND}`);
  for (const f of ['dueDays', 'coverYears'] as const) if (d[f].toLowerCase() !== NOT_FOUND && !(Number(d[f]) > 0)) problems.push(`${f} must be a positive number`);
  // Every time on the site's screens and records is shown in this zone, so it must be one the browser knows.
  if (!validZone(d.timeZone)) problems.push('timeZone must be an IANA time zone, for example America/Chicago or America/New_York');
  for (const f of OPTIONAL) if (d[f] !== undefined && !(d[f] !== '' && Number(d[f]) >= 0)) problems.push(`${f} must be a number, or remove the row`);
  if (!d.clocks.length) problems.push('no clocks');
  for (const c of d.clocks) {
    if (typeof c.days !== 'number' || c.days <= 0) problems.push(`clock "${c.label}" has no number of days`);
    if (!c.source || c.source.toLowerCase() === NOT_FOUND) problems.push(`clock "${c.label}" has no source`);
  }
  return { ok: true, draft: d, problems };
}

/** An IANA zone name the runtime can format in ("America/Chicago"); "UTC" counts. */
export function validZone(tz: string): boolean {
  if (!tz || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** An approved page as a rules pack. Only call after parseRulesPage returned no problems. */
export function packFromDraft(d: RulesDraft): RulesPack {
  const from = `Local rules page for ${d.label}`;
  return {
    id: 'custom',
    label: d.label,
    dueDays: Number(d.dueDays),
    dueLabel: d.dueLabel,
    coverYears: Number(d.coverYears),
    coverLabel: d.coverLabel,
    handoverWord: d.handoverWord,
    clocks: d.clocks.map((c) => ({ label: c.label, days: Number(c.days), source: c.source, ...(c.url ? { url: c.url } : {}) })),
    footer: d.footer,
    locale: d.locale,
    timeZone: d.timeZone,
    ...(d.cureDays !== undefined ? { cure: { workingDays: Number(d.cureDays), source: `${from}: cure days`, configurable: true as const } } : {}),
    ...(d.proofAskDays !== undefined ? { proofAsk: { workingDays: Number(d.proofAskDays), source: `${from}: proof ask days`, configurable: true as const } } : {}),
    ...(d.retainagePct !== undefined || d.retainageReleaseDays !== undefined
      ? {
          retainage: {
            ...(d.retainagePct !== undefined ? { pct: Number(d.retainagePct) } : {}),
            ...(d.retainageReleaseDays !== undefined ? { daysAfterCompletion: Number(d.retainageReleaseDays) } : {}),
            source: `${from}: retainage`,
            note: 'Indicative, not legal advice. Set on the approved Local rules page; change it per work order in Rates.',
            configurable: true as const,
          },
        }
      : {}),
  };
}
