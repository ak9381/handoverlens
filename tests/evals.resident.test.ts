// Action evals for the resident brief (resident-brief, GET): fixed requests, expected briefs. Deterministic, run on every commit.
// The brief is the rules' draft with the reason for each field; Rovo explains it and may propose a change; QA accepts.
import { describe, expect, it } from 'vitest';
import { admin, PAT, residentWorld } from './residentWorld';
import type { ResidentBrief } from '../src/core/residentBrief';

type Case = {
  name: string;
  before?: { email?: string; summary: string; description?: string }[];
  request: { email?: string; summary: string; description?: string; photo?: boolean };
  expect: {
    unit: string;
    unitReason: RegExp;
    room: string;
    roomReason: RegExp;
    trade: string;
    tradeReason: RegExp;
    urgent: boolean;
    procedure: string | null;
    duplicates: number;
    uncertain: RegExp[];
  };
};

const CASES: Case[] = [
  {
    name: 'clear request',
    request: { email: PAT, summary: 'Kitchen sink leak', description: 'Water is leaking under the kitchen sink in unit 201.' },
    expect: { unit: 'Unit 201', unitReason: /email is on the owner list/, room: 'Kitchen', roomReason: /"kitchen"/, trade: 'plumbing', tradeReason: /"water"/, urgent: false, procedure: 'SP-WP-01', duplicates: 0, uncertain: [] },
  },
  {
    name: 'vague location',
    request: { email: PAT, summary: 'Water again', description: 'There is water on the floor again.' },
    expect: { unit: 'Unit 201', unitReason: /email/, room: '', roomReason: /did not name a room/, trade: 'plumbing', tradeReason: /"water"/, urgent: false, procedure: 'SP-WP-01', duplicates: 0, uncertain: [/did not name a room.*Kitchen, Bath/] },
  },
  {
    name: 'wrong unit',
    request: { email: PAT, summary: 'Bath tap drips', description: 'The bath tap in unit 202 has a leak.' },
    expect: { unit: 'Unit 201', unitReason: /email/, room: 'Bath', roomReason: /"bath"/, trade: 'plumbing', tradeReason: /"tap"/, urgent: false, procedure: 'SP-WP-01', duplicates: 0, uncertain: [/name Unit 202.*email matched Unit 201/] },
  },
  {
    name: 'duplicate',
    before: [{ email: PAT, summary: 'Kitchen sink leak', description: 'Water is leaking under the kitchen sink.' }],
    request: { email: PAT, summary: 'Still leaking', description: 'The kitchen sink is still leaking, now the cabinet is wet.' },
    expect: { unit: 'Unit 201', unitReason: /email/, room: 'Kitchen', roomReason: /"kitchen"/, trade: 'plumbing', tradeReason: /"leak"/, urgent: false, procedure: 'SP-WP-01', duplicates: 1, uncertain: [/same problem as HL-1/] },
  },
  {
    name: 'non-English words',
    request: { email: PAT, summary: 'Problema', description: 'Hay una fuga de agua en el baño.' },
    expect: { unit: 'Unit 201', unitReason: /email/, room: '', roomReason: /did not name a room/, trade: 'architectural', tradeReason: /No trade word matched/, urgent: false, procedure: null, duplicates: 0, uncertain: [/not in English/, /No trade word matched/, /did not name a room/] },
  },
  {
    name: 'a photo with no note',
    request: { email: PAT, summary: 'See photo', photo: true },
    expect: { unit: 'Unit 201', unitReason: /email/, room: '', roomReason: /did not name a room/, trade: 'architectural', tradeReason: /No trade word matched/, urgent: false, procedure: null, duplicates: 0, uncertain: [/photo.*Rovo can't see it/, /No trade word matched/, /did not name a room/] },
  },
];

describe('evals: resident brief', () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const w = await residentWorld();
      for (const b of c.before ?? []) await w.file(b);
      const key = await w.file(c.request);
      await w.svc.setActingRole(admin, { role: 'qa' });
      const r = await w.svc.residentBrief(admin, { issueKey: key });
      if (!r.ok) throw new Error(JSON.stringify(r));
      const b: ResidentBrief = r.data;
      const e = c.expect;
      // The resident's words come back frozen, exactly as stored.
      expect(b.words).toBe((await w.store.getSnag(key))!.rawText);
      expect(b.unitLabel).toBe(e.unit);
      expect(b.suggestion.unit.reason).toMatch(e.unitReason);
      expect(b.suggestion.room.value).toBe(e.room);
      expect(b.suggestion.room.reason).toMatch(e.roomReason);
      expect(b.suggestion.trade.value).toBe(e.trade);
      expect(b.suggestion.trade.reason).toMatch(e.tradeReason);
      expect(b.suggestion.urgent.value).toBe(e.urgent);
      // Cite the property book page for the unit type, with its version.
      expect(b.suggestion.unit.cite).toMatchObject({ version: expect.any(Number), url: expect.stringMatching(/^http/) });
      if (e.procedure) {
        expect(b.procedure).toMatchObject({ found: true, procedureId: e.procedure, step: 1 });
        expect(b.procedure.found && b.procedure.cite).toMatch(/^\[Starter .+, step 1\]\(http.+\)$/);
      } else expect(b.procedure).toEqual({ found: false, text: 'No matching procedure.' });
      expect(b.duplicates).toHaveLength(e.duplicates);
      for (const u of e.uncertain) expect(b.uncertain.some((x) => u.test(x)), `${u} in ${JSON.stringify(b.uncertain)}`).toBe(true);
      if (!e.uncertain.length) expect(b.uncertain).toEqual([]);
      expect(b.note).toBe('The rules drafted this. Rovo explains it and may propose a change. A person accepts.');
    });
  }
});
