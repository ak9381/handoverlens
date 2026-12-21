// The Confluence handover record opens with a one-line certificate built only from the records.
import { describe, expect, it } from 'vitest';
import { buildFlatReport, buildHandoverReport } from '../src/core/report';
import { rulesFor } from '../src/core/rules';

const rec = (seq: number, recordedBy: string, pass = true) => ({ key: `HL-9#${seq}#1`, issueKey: 'HL-9', seq, attempt: 1, stepId: `S${seq}`, pinRoom: 'Bath', recordedBy, recordedAt: '2026-12-09T20:14:00Z', pass });
const base = {
  snag: { issueKey: 'HL-9', unitId: 'A-14-1401', room: 'Bath', discipline: 'plumbing', woId: 'WO-113', rawText: 'Leak', raisedBy: 'qa', raisedAt: '2026-12-01T15:00:00Z' },
  plan: { stages: [{ seq: 1, stepId: 'S1' }, { seq: 2, stepId: 'S2' }], procedureId: 'MS-WP-03' },
  name: (a?: string) => ({ ravi: 'Ray Kim', priya: 'Paula Nash', qa: 'Site engineer' } as Record<string, string>)[a ?? ''] ?? '',
} as any;

describe('handover record certificate', () => {
  it('opens with the proven headline, how many steps were proven and who signed, with a readable time', () => {
    const html = buildHandoverReport({ ...base, snag: { ...base.snag, signedBy: 'priya', signedAt: '2026-12-09T21:30:00Z' }, records: [rec(1, 'ravi'), rec(2, 'ravi')] });
    expect(html).toContain('<strong>Proven and signed, Dec 9, 2026.</strong> 2 of 2 steps proven. Signed by Paula Nash, who recorded none of them, Dec 9, 2026, 3:30 PM.');
    expect(html).not.toMatch(/T\d\d:\d\d:\d\dZ/);
  });
  it('a phone capture: the questions asked at the photo and the answers are on the record; an item with none has no such section', () => {
    const html = buildHandoverReport({ ...base, records: [], photoRead: { seen: 'A brown stain on the ceiling.', answers: [{ q: 'Is it wet to the touch now?', a: 'yes, damp <now>' }] } });
    expect(html).toContain('<h2>Questions at the photo</h2>');
    expect(html).toContain('<tr><th>Is it wet to the touch now?</th><td>yes, damp &lt;now&gt;</td></tr>');
    expect(html).toContain('Photo read, a suggestion: A brown stain on the ceiling.');
    expect(buildHandoverReport({ ...base, records: [] })).not.toContain('Questions at the photo');
    expect(buildHandoverReport({ ...base, records: [], photoRead: { seen: '', answers: [] } })).not.toContain('Questions at the photo');
  });

  it('never claims the signer recorded none when they recorded one', () => {
    const html = buildHandoverReport({ ...base, snag: { ...base.snag, signedBy: 'priya', signedAt: '2026-12-09T21:30:00Z' }, records: [rec(1, 'ravi'), rec(2, 'priya')] });
    expect(html).toContain('2 of 2 steps proven. Signed by Paula Nash, Dec 9');
    expect(html).not.toContain('recorded none');
    // Demo mode: the same account in two roles is one person.
    const demo = buildHandoverReport({ ...base, snag: { ...base.snag, signedBy: 'acc:witness', signedAt: '2026-12-09T21:30:00Z' }, records: [rec(1, 'acc:contractor'), rec(2, 'acc:contractor')] });
    expect(demo).not.toContain('recorded none');
  });
  it('before signing it says so', () => {
    const html = buildHandoverReport({ ...base, records: [rec(1, 'ravi')] });
    expect(html).toContain('<strong>Not signed yet.</strong> 1 of 2 steps proven.');
  });
});

describe('handover record as pictures', () => {
  const step = (n: number, name: string, witness = false) => ({ stepId: `S${n}`, stepNo: n, name, trade: 'Plumbing', kind: 'work', required: true, beforeClosing: false, witness, evidence: 'Photo', limit: null });
  const procedure = { pageId: 'p', title: 'MS-WP-03', procedureId: 'MS-WP-03', version: 3, url: 'u', discipline: 'plumbing', defectTypes: [], steps: [step(1, 'Photograph stain'), step(2, 'Pressure test, held 15 min', true)] };
  const signed = { ...base, procedure, snag: { ...base.snag, signedBy: 'arun', signedAt: '2026-12-09T21:30:00Z' }, name: (a?: string) => (a === 'arun' ? 'Aaron Price (site engineer)' : 'Ray Kim (contractor)') };
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ');
  it('names the signer by role, never "witness", even on a step the site engineer approved', () => {
    const html = buildHandoverReport({ ...signed, records: [rec(1, 'ravi'), { ...rec(2, 'ravi'), witnessBy: 'arun', witnessAt: '2026-12-09T21:00:00Z' }] });
    expect(text(html)).toContain('Signed by Aaron Price (site engineer)');
    expect(text(html)).not.toMatch(/witness/i);
  });
  it('a lozenge per step in one row: green Proven for a proven step, grey for one not recorded, red for a refused one; no empty image table', () => {
    const html = buildHandoverReport({ ...signed, records: [rec(1, 'ravi'), rec(2, 'ravi', false)] });
    expect(html).toContain('<ac:parameter ac:name="colour">Green</ac:parameter><ac:parameter ac:name="title">Proven</ac:parameter>');
    expect(html).toContain('<ac:parameter ac:name="colour">Red</ac:parameter><ac:parameter ac:name="title">Refused</ac:parameter>');
    expect(buildHandoverReport({ ...signed, records: [rec(1, 'ravi')] })).toContain('<ac:parameter ac:name="colour">Grey</ac:parameter><ac:parameter ac:name="title">Not recorded</ac:parameter>');
    expect(html).not.toContain('ac:image');
    expect(html).not.toContain('Before and after');
  });
  it('Summary and Who pays are lozenge rows; the tables fold into the expand', () => {
    const loz = (c: string, t: string) => `<ac:parameter ac:name="colour">${c}</ac:parameter><ac:parameter ac:name="title">${t}</ac:parameter>`;
    const html = buildHandoverReport({ ...base, records: [], payer: { payer: 'AquaSeal Contractors', basis: 'Workmanship, rule W1', status: 'draft' } });
    const summary = html.slice(html.indexOf('<h2>Summary</h2>'), html.indexOf('<h2>Who pays</h2>'));
    for (const t of ['A-14-1401', 'Bath', 'WO-113']) expect(summary).toContain(loz('Grey', t));
    expect(summary).toContain(loz('Red', 'Not signed'));
    expect(summary).toContain('<blockquote><p>Leak</p></blockquote>');
    expect(summary).not.toContain('<table>');
    const pays = html.slice(html.indexOf('<h2>Who pays</h2>'), html.indexOf('ac:name="expand"'));
    expect(pays).toContain(loz('Yellow', 'Draft'));
    expect(pays).toContain(loz('Grey', 'AquaSeal Contractors'));
    expect(pays).not.toContain('<table>');
    expect(html.indexOf('<th>Payer</th>')).toBeGreaterThan(html.indexOf('ac:name="expand"'));
    expect(buildHandoverReport({ ...base, records: [] })).toContain(loz('Grey', 'Not drafted'));
  });
  it('a critical step carries its video check mark, and a step with a crew count its crew figures (lane F16)', () => {
    const video = { ...rec(2, 'ravi'), crew: 5, witnessCrew: 3, inspection: { frames: ['f'], report: { status: 'ready', mark: 'green', reasons: [], at: '2026-12-09T20:20:00Z' } } };
    const html = buildHandoverReport({ ...signed, records: [rec(1, 'ravi'), video] });
    expect(html).toContain('<ac:parameter ac:name="colour">Green</ac:parameter><ac:parameter ac:name="title">Video Green</ac:parameter>');
    expect(html).toContain('<ac:parameter ac:name="colour">Yellow</ac:parameter><ac:parameter ac:name="title">Crew 5, seen 3</ac:parameter>');
    const sus = buildHandoverReport({ ...signed, records: [rec(1, 'ravi'), { ...video, crew: 3, inspection: { report: { status: 'ready', mark: 'suspicious', reasons: [], at: '' } } }] });
    expect(sus).toContain('<ac:parameter ac:name="title">Video Suspicious</ac:parameter>');
    expect(sus).toContain('<ac:parameter ac:name="colour">Grey</ac:parameter><ac:parameter ac:name="title">Crew 3, seen 3</ac:parameter>');
    // A plain step has neither.
    expect(buildHandoverReport({ ...signed, records: [rec(1, 'ravi')] })).not.toMatch(/title">(Video|Crew)/);
  });
  it('the before and after pair leads when the photos were attached', () => {
    const html = buildHandoverReport({ ...signed, records: [rec(1, 'ravi')], beforeAfter: { urls: { before: 'https://x/b.jpg', after: 'https://x/a.jpg' } } });
    expect(html.indexOf('ri:value="https://x/b.jpg"')).toBeGreaterThan(-1);
    expect(html.indexOf('ac:image')).toBeLessThan(html.indexOf('<h2>Summary</h2>'));
  });
  it('hashes and readings sit inside an expand, and the page links back to the item on the tower', () => {
    const html = buildHandoverReport({ ...signed, records: [{ ...rec(1, 'ravi'), photoSha: 'abcdef0123456789' }], towerUrl: 'https://site/jira/apps/a/e?flat=A-14-1401&snag=HL-9' });
    const expand = html.indexOf('ac:name="expand"');
    expect(expand).toBeGreaterThan(-1);
    expect(html.indexOf('abcdef01')).toBeGreaterThan(expand);
    expect(html).toContain('<a href="https://site/jira/apps/a/e?flat=A-14-1401&amp;snag=HL-9">See this item on the tower</a>');
    expect(buildHandoverReport({ ...signed, records: [] })).not.toContain('See this item on the tower');
  });
});

describe('flat handover record in the site time zone', () => {
  const row = { issueKey: 'HL-3', room: 'Master bath', discipline: 'Plumbing', rawText: 'leak', source: 'qa' as const, status: 'Being fixed', raisedAt: '2026-12-10T03:00:00.000Z', dueAt: '2026-12-31T03:00:00.000Z', overdue: false, stepsVerified: 2, stepsTotal: 8 };
  it('a Texas evening stays that evening: 03:00 UTC on Dec 10 is Dec 9, 9:00 PM in Austin', () => {
    const html = buildFlatReport({ unitId: 'A-12-1204', label: 'Unit 1204', generatedAt: '2026-12-10T03:00:00.000Z', rows: [row], ack: { at: '2026-12-10T03:00:00.000Z', name: 'Hannah Cole', openAtSignOff: 1 }, rules: rulesFor('US-TX') });
    expect(html).toContain('<td>Dec 9, 2026</td>');
    expect(html).toContain('Hannah Cole, Dec 9, 2026, 9:00');
    expect(html).toContain('Unit 1204 (A-12-1204)');
  });
  it('a California site reads its own zone: 07:00 UTC on Dec 10 is still Dec 9 in Los Angeles', () => {
    const late = { ...row, raisedAt: '2026-12-10T07:00:00.000Z' };
    expect(buildFlatReport({ unitId: 'A-12-1204', generatedAt: '2026-12-10T07:00:00.000Z', rows: [late], rules: rulesFor('US-CA') })).toContain('<td>Dec 9, 2026</td>');
    expect(buildFlatReport({ unitId: 'A-12-1204', generatedAt: '2026-12-10T07:00:00.000Z', rows: [late], rules: rulesFor('US-TX') })).toContain('<td>Dec 10, 2026</td>');
  });
  it('a stored India id is never used: it falls back to Texas', () => {
    expect(rulesFor('IN-RERA').id).toBe('US-TX');
  });
});
