import { describe, expect, it } from 'vitest';
import { draftSource, feetInches, musterChanged, ownerState, plural, provenTitle, sampleNote, signedLine, tidyName, unitCount, unitWord, wastageWords } from '../static/building/src/words';
import { countedUnits, unitStats } from '../static/building/src/counts';

describe('one vocabulary on every screen', () => {
  it('a unit count says the state that matches its glyph', () => {
    expect(unitCount(0, 0)).toBeNull();
    expect(unitCount(1, 0)).toEqual({ shape: 'open', text: '1 open' });
    expect(unitCount(0, 1)).toEqual({ shape: 'fixing', text: '1 being fixed' });
    expect(unitCount(2, 1)).toEqual({ shape: 'open', text: '2 open, 1 being fixed' });
    expect(plural(1, 'open punch item')).toBe('1 open punch item');
    expect(plural(3, 'open punch item')).toBe('3 open punch items');
  });

  it('the owner sees the staff state words, never "Being repaired" or "Fixed and checked"', () => {
    expect(ownerState({ label: 'Reported', tone: 'open' }).word).toBe('Open');
    expect(ownerState({ label: 'Being repaired', tone: 'fixing' }).word).toBe('Being fixed');
    expect(ownerState({ label: 'Repair scheduled', tone: 'fixing' }).word).toBe('Being fixed');
    expect(ownerState({ label: 'Final check', tone: 'fixing' })).toMatchObject({ word: 'Ready to sign', shape: 'ready' });
    expect(ownerState({ label: 'Fixed and checked', tone: 'verified' }).word).toBe('Proven');
    expect(ownerState({ label: 'Not a defect', tone: 'neutral' }).word).toBe('No defect');
  });

  it('"Step photos are AI samples." only when every picture on the rail is one', () => {
    expect(sampleNote([{ seq: 1, kind: 'sample' }, { seq: 2, kind: 'sample' }, { seq: 3, kind: 'none' }])).toBe('Step photos are AI samples.');
    expect(sampleNote([{ seq: 1, kind: 'drawn' }])).toBe('Step pictures are illustrations.');
    expect(sampleNote([{ seq: 1, kind: 'sample' }, { seq: 2, kind: 'sample' }, { seq: 3, kind: 'stored' }])).toBe('Steps 1 and 2 are AI samples.');
    expect(sampleNote([{ seq: 1, kind: 'sample' }, { seq: 7, kind: 'drawn' }, { seq: 8, kind: 'drawn' }])).toBe('Step 1 is an AI sample. Steps 7 and 8 are illustrations.');
    expect(sampleNote([{ seq: 1, kind: 'stored' }, { seq: 2, kind: 'none' }])).toBeNull();
  });

  it('one proven headline and one signed line', () => {
    expect(provenTitle('2026-12-09T12:00:00Z', 'en-US')).toBe('Proven and closed, Dec 9, 2026');
    expect(provenTitle()).toBe('Proven and closed');
    // Signed at 2 AM UTC on Dec 10 is still Dec 9 on a Texas site.
    expect(provenTitle('2026-12-10T02:00:00Z', 'en-US', 'America/Chicago')).toBe('Proven and closed, Dec 9, 2026');
    expect(signedLine('Aaron Price (site engineer)', true, { proven: 8, of: 8 })).toBe('Signed by Aaron Price (site engineer), who did none of the work. 8 of 8 steps proven.');
    expect(signedLine('Aaron Price (site engineer)', false)).toBe('Signed by Aaron Price (site engineer).');
  });

  it('the crew Save is live only when something changed', () => {
    expect(musterChanged({ n: '2', ticked: [], adds: 0, shot: false })).toBe(true);
    const saved = { headcount: 2, names: ['Sam', 'Lee'] };
    expect(musterChanged({ n: '2', ticked: ['Lee', 'Sam'], adds: 0, shot: false }, saved)).toBe(false);
    expect(musterChanged({ n: '3', ticked: ['Lee', 'Sam'], adds: 0, shot: false }, saved)).toBe(true);
    expect(musterChanged({ n: '2', ticked: ['Lee', 'Ana'], adds: 0, shot: false }, saved)).toBe(true);
    expect(musterChanged({ n: '2', ticked: ['Lee', 'Sam'], adds: 1, shot: false }, saved)).toBe(true);
    expect(musterChanged({ n: '2', ticked: ['Lee', 'Sam'], adds: 0, shot: true }, saved)).toBe(true);
  });

  it('units and allowances read as plain English', () => {
    expect(unitWord(3, 'person-day')).toBe('person-days');
    expect(unitWord(1, 'person-day')).toBe('person-day');
    expect(unitWord(3, 'gal')).toBe('gal');
    expect(wastageWords(1.5, 10)).toBe(' (1.5 + 10% wastage)');
    expect(wastageWords(1.5, 0)).toBe('');
  });

  it('a teammate with a useless id tail reads "Teammate (Site engineer)"; a real tail and other names stay', () => {
    expect(tidyName('Teammate …user (qa)')).toBe('Teammate (Site engineer)');
    expect(tidyName('Teammate …user (contractor)')).toBe('Teammate (Contractor)');
    expect(tidyName('Teammate …user')).toBe('Teammate');
    expect(tidyName('Teammate …4ef5 (witness)')).toBe('Teammate …4ef5 (Site engineer)');
    expect(tidyName('Aaron Price (site engineer)')).toBe('Aaron Price (site engineer)');
    expect(tidyName('You (qa)')).toBe('You (qa)');
  });

  it('room sizes read in feet and inches', () => {
    expect(feetInches(2.4)).toBe('7 ft 10 in');
    expect(feetInches(1.8)).toBe('5 ft 11 in');
    expect(feetInches(3.048)).toBe('10 ft');
  });

  it('the sidebar counts a turned-down owner report nowhere, like the dashboard', () => {
    const unit = (snags: { bucket: 'open' | 'fixing' | 'verified'; triage?: string }[]) => ({ openSnags: 9, fixingSnags: 9, verifiedSnags: 9, worst: 'verified' as const, snags });
    const [a, b] = countedUnits([unit([{ bucket: 'verified', triage: 'rejected' }]), unit([{ bucket: 'open' }, { bucket: 'verified', triage: 'rejected' }, { bucket: 'fixing' }])]);
    expect(a).toMatchObject({ openSnags: 0, fixingSnags: 0, verifiedSnags: 0, worst: 'none', snags: [] });
    expect(b).toMatchObject({ openSnags: 1, fixingSnags: 1, verifiedSnags: 0, worst: 'open' });
    expect(unitStats([a, b])).toEqual({ open: 1, fixing: 1, verified: 0 });
    const kept = unit([{ bucket: 'open' }]);
    expect(countedUnits([kept])[0]).toBe(kept);
  });
});

describe('setup outcome', () => {
  it('ready only when every part worked; otherwise says what worked, what did not, and what to do', async () => {
    const { setupOutcome } = await import('../static/building/src/words');
    expect(setupOutcome('Maple Court', [{ label: 'Units and rooms', state: 'ok' }, { label: 'Property book', state: 'ok' }])).toEqual({ title: 'Maple Court is ready.' });
    const o = setupOutcome('Judge Test Tower', [{ label: 'Units and rooms', state: 'ok' }, { label: 'Jira: closing needs proof', state: 'ok' }, { label: 'Repair procedures', state: 'fail' }, { label: 'Property book', state: 'fail' }], true);
    expect(o.title).not.toMatch(/ready/);
    expect(o.title).toBe('Judge Test Tower is set up, but 2 of 4 parts did not finish.');
    expect(o.worked).toBe('Working now: Units and rooms, Jira: closing needs proof.');
    expect(o.todo).toMatch(/Confluence/);
    expect(o.todo).toMatch(/site admin/);
  });
});

describe('who drafted a resident request change', () => {
  it('in Jira it is Rovo; in the local preview it says plainly that a rule stands in for Rovo', () => {
    expect(draftSource(true)).toEqual({ label: 'Rovo draft', note: "Nothing changes until QA accepts. The person who asked can't accept." });
    expect(draftSource(false)).toEqual({ label: 'Local preview stand-in, not Rovo', note: "A rule played Rovo here (water near a light or outlet is urgent). In Jira, Rovo reads the brief and proposes. Nothing changes until QA accepts; the person who asked can't accept." });
  });
});
