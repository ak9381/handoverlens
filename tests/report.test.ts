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
    expect(html).toContain('<strong>Proven and closed, Dec 9, 2026.</strong> 2 of 2 steps proven. Signed by Paula Nash, who recorded none of them, Dec 9, 2026, 3:30 PM.');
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
