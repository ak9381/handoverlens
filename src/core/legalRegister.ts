// The legal register Confluence page for one property: every rule in force (layer, cite, link, last checked) and
// every flag with both reasons and names. Code text is never quoted: cite, one line in our words, link. No Forge imports.
import type { LegalFlag, LegalRule } from './legalTypes';

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LAYERS: Record<LegalRule['layer'], string> = { federal: 'Federal', state: 'State law', code: 'Building code', private: 'Site rules' };
const FORCE: Record<LegalRule['force'], string> = { must: 'Must', default: 'Should', info: 'Shown only' };
// shortcut: same words as citeOf in src/core/legal.ts (Task 1), kept local so this file stands alone; use citeOf once both are merged.
const cite = (r: LegalRule) => (r.page ? `${r.page.title}, clause ${r.page.clause}` : [r.source, r.section].filter(Boolean).join(' '));
const link = (text: string, url?: string) => (url ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text));
const scopeOf = (f: LegalFlag) => (f.scope.kind === 'wo' ? `Work order ${f.scope.woId}` : f.scope.kind === 'pack' ? 'Site rules pack' : `${f.scope.procedureId} step ${f.scope.stepNo}, version ${f.scope.version}`);

export function renderLegalRegister(p: { property: string; packLabel: string; rules: LegalRule[]; flags: LegalFlag[]; names: Record<string, string>; at: string }): string {
  const who = (id: string) => esc(p.names[id] ?? 'Unknown person');
  const rules = p.rules
    .map((r) => {
      const checked = r.checked ? `Checked ${esc(r.checkedOn ?? (r.page ? `on pinned version ${r.page.version}` : ''))}`.trim() : 'Not checked yet';
      const notes = [r.edition, r.note].filter(Boolean).map(esc).join(' ');
      return `<tr data-rule="${esc(r.id)}"><td>${LAYERS[r.layer]}</td><td>${link(cite(r), r.page?.url ?? r.url)}</td><td>${esc(r.summary)}</td><td>${FORCE[r.force]}</td><td>${checked}</td><td>${notes}</td></tr>`;
    })
    .join('');
  const flags = p.flags
    .map((f) => {
      const state = f.closed ? `Closed, ${f.closed.why === 'restored' ? 'value restored' : 'rule changed'}` : f.ack ? `Acknowledged by ${who(f.ack.by)}` : f.gate ? 'Open, on hold' : 'Open';
      const change = f.from !== undefined ? `From ${esc(f.from)} to ${esc(f.to)}` : `Set to ${esc(f.to)}`;
      const ack = f.ack ? `${who(f.ack.by)}, ${esc(f.ack.at.slice(0, 10))}: ${esc(f.ack.reason)}` : '';
      return `<tr data-flag="${esc(f.id)}"><td>${esc(scopeOf(f))}</td><td>${link(f.cite, f.url)}</td><td>${esc(f.line)} ${change}.</td><td>${who(f.by)}, ${esc(f.at.slice(0, 10))}: ${esc(f.reason ?? 'No reason given.')}</td><td>${ack}</td><td>${state}</td></tr>`;
    })
    .join('');
  return [
    `<p><strong>Legal register for ${esc(p.property)}.</strong> Rules pack: ${esc(p.packLabel)}. Written ${esc(p.at.slice(0, 10))}.</p>`,
    '<p><em>Indicative, not legal advice.</em> Each rule shows its section, one line in our words and a link to the text we read.</p>',
    '<h2>Rules in force</h2>',
    `<table data-hl="legal-register"><tbody><tr><th>Layer</th><th>Cite</th><th>Rule</th><th>Force</th><th>Checked</th><th>Notes</th></tr>${rules}</tbody></table>`,
    '<h2>Flags</h2>',
    flags
      ? `<table data-hl="legal-flags"><tbody><tr><th>Where</th><th>Cite</th><th>What changed</th><th>Changed by and reason</th><th>Acknowledged by and reason</th><th>State</th></tr>${flags}</tbody></table>`
      : '<p>No flags.</p>',
  ].join('');
}
