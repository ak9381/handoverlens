// The nine agents' marks, names and tags (design-research/agents-page/v2/SPEC.md 1). A name never shows without its
// mark and its tag, so an agent never reads as a person; people get the hard hat. 24 px grid, 1.5 px ink line.
import type { AgentId } from '@app/core/hops';

const GLYPH: Record<string, string> = {
  scribe: '<path d="M3 21h18"/><path d="M6 17l1-4 9-9 3 3-9 9z"/><path d="M14 6l3 3"/>',
  tape: '<rect x="3" y="4" width="12" height="13"/><circle cx="9" cy="10.5" r="3"/><path d="M15 17h6v-3"/><path d="M18 17v-2"/>',
  loupe: '<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/><path d="M10 7v6M7 10h6"/>',
  gate: '<path d="M5 21V7"/><path d="M3 21h4"/><path d="M5 9h16v4H5"/><path d="M10 9l-2 4M15 9l-2 4M20 9l-2 4"/>',
  codebook: '<path d="M5 3h14v18H5z"/><path d="M8.5 3v18"/><path d="M12 8h4M12 12h4"/>',
  dispatch: '<path d="M3 12h18"/><path d="M9 12l5-7h7"/><path d="M9 12l5 7h7"/>',
  bell: '<path d="M6 17v-6a6 6 0 0 1 12 0v6"/><path d="M4 17h16"/><path d="M10.5 20.5h3"/>',
  radio: '<rect x="7" y="8" width="10" height="13"/><path d="M9.5 8V3"/><path d="M10 12h4M10 15h4"/>',
  binder: '<path d="M4 3h16v18H4z"/><path d="M8.5 3v18"/><path d="M6.2 8h.01M6.2 16h.01"/><path d="M12 8h5"/>',
  page: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 14l2 2 4-4"/>',
  person: '<path class="solid" d="M4 16a8 8 0 0 1 16 0z"/><path d="M2 16h20v3H2z"/>',
  speech: '<path d="M4 5h16v11h-9l-4 4v-4H4z"/>',
};

type Agent = { glyph: string; name: string; tag: string; never: string; is: string };
const SIGN = 'approve, sign or close';
export const AGENTS: Record<AgentId, Agent> = {
  iris: { glyph: 'loupe', name: 'Iris', tag: 'photo check', never: SIGN, is: 'Iris reads the photos.' },
  janus: { glyph: 'gate', name: 'Janus', tag: 'Done check', never: 'open without proof', is: 'Janus keeps Done shut until the proof is in.' },
  portia: { glyph: 'codebook', name: 'Portia', tag: 'legal check', never: 'waive a rule', is: 'Portia checks each step against the code.' },
  penn: { glyph: 'scribe', name: 'Penn', tag: 'Rovo agent', never: SIGN, is: 'Penn writes and explains, in Rovo.' },
  vera: { glyph: 'page', name: 'Vera', tag: 'procedure keeper', never: 'edit a step', is: 'Vera marks a procedure page Needs review when repairs keep failing one step.' },
  tally: { glyph: 'tape', name: 'Tally', tag: 'Rovo auditor', never: SIGN, is: 'Tally counts which repair steps are missing.' },
  carter: { glyph: 'dispatch', name: 'Carter', tag: 'Jira trigger', never: SIGN, is: 'Carter carries in what the phone sends.' },
  belle: { glyph: 'bell', name: 'Belle', tag: 'daily nudge', never: SIGN, is: 'Belle rings once a day for late work.' },
  hermes: { glyph: 'radio', name: 'Hermes', tag: 'WhatsApp', never: SIGN, is: "Hermes carries the crew's WhatsApp messages." },
  archie: { glyph: 'binder', name: 'Archie', tag: 'Teamwork Graph', never: SIGN, is: 'Archie files the record where Rovo can find it.' },
};

/** A drawn mark: an agent's, the hard hat ('person') or the speech mark. Decoration: the words beside it carry it. */
export function Glyph({ g, size = 22 }: { g: string; size?: number }) {
  return <svg className={`hl-ag${g === 'person' ? ' person' : ''}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: GLYPH[g] ?? '' }} />;
}
export const Mark = ({ id, size }: { id: AgentId; size?: number }) => <Glyph g={AGENTS[id].glyph} size={size} />;
/** A mark as SVG markup, for the agent cursor (drawn outside React). */
export const markSvg = (id: AgentId) => `<svg class="hl-ag" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">${GLYPH[AGENTS[id].glyph] ?? ''}</svg>`;
/** "Iris, photo check": the accessible name of a mark and its name together. */
export const said = (id: AgentId) => `${AGENTS[id].name}, ${AGENTS[id].tag}`;
