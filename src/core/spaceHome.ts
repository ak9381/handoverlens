// The Confluence space home (Reset's page refresh): one row of the space's five areas, each its name, a status lozenge
// with its count in the colour of its state, and a link to its pages (Confluence's label list). Storage format only.
import { esc, lozenge } from './html';

export type HomeArea = { name: string; count: number; unit: [string, string]; tone: 'Green' | 'Yellow' | 'Red' | 'Grey'; label: string };

/** "2 pages", "1 page": the count in its own unit. */
const counted = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/** The home page body: the line, the row of areas, then the way to the tower. wiki: the site's /wiki base. */
export function spaceHomeBody(p: { project: string; space: string; wiki: string; areas: HomeArea[]; towerLine: string }): string {
  const cells = p.areas
    .map((a) => `<td><p><strong>${esc(a.name)}</strong></p><p>${lozenge(a.tone, counted(a.count, a.unit))}</p><p><a href="${esc(`${p.wiki}/label/${encodeURIComponent(p.space)}/${encodeURIComponent(a.label)}`)}">Open the pages</a></p></td>`)
    .join('');
  return `<p>Repair procedures, handover records and pay apps for ${esc(p.project)}, kept by SmartSnagFix.</p><table data-layout="full-width"><tbody><tr>${cells}</tr></tbody></table>${p.towerLine}`;
}
