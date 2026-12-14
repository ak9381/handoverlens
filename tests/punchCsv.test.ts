// Punch items from a CSV: an Excel export reads cleanly, every bad row is named with its reason, raw text stays frozen.
import { describe, expect, it } from 'vitest';
import { parsePunchCsv } from '../src/core/punchCsv';

const units = [{ unitId: 'A-03-304', flat: '304', typeId: 'typea', rooms: ['Living', 'Bath'] }, { unitId: 'A-03-302', flat: '302', typeId: 'typeb', rooms: ['Living', 'Kitchen'] }];

describe('parsePunchCsv', () => {
  it('reads an Excel CSV: BOM, CRLF, columns in any order and case, quoted commas', () => {
    const csv = '﻿Description,Unit,TRADE,room\r\n"Grout cracked, two tiles loose",304,Finishes,bath\r\nOutlet dead in kitchen,302,electrical,Kitchen\r\nNo air from vent,Unit 304,HVAC,Living\r\n\r\n';
    expect(parsePunchCsv(csv, units)).toEqual({ rows: [
      { row: 2, unitId: 'A-03-304', room: 'Bath', discipline: 'architectural', rawText: 'Grout cracked, two tiles loose' },
      { row: 3, unitId: 'A-03-302', room: 'Kitchen', discipline: 'electrical', rawText: 'Outlet dead in kitchen' },
      { row: 4, unitId: 'A-03-304', room: 'Living', discipline: 'mechanical', rawText: 'No air from vent' },
    ], bad: [] });
  });
  it('lists every bad row with its reason, never drops one silently', () => {
    const csv = 'unit,room,trade,description\n999,Bath,plumbing,Leak under sink\n304,Garage,plumbing,Leak under sink\n304,Bath,painting,Leak under sink\n304,Bath,plumbing,Leak\n,Bath,plumbing,Leak under sink';
    expect(parsePunchCsv(csv, units)).toEqual({ rows: [], bad: [
      { row: 2, reason: 'Unit 999 is not in this property.' },
      { row: 3, reason: 'Unit 304 has no room called Garage.' },
      { row: 4, reason: 'Trade must be plumbing, electrical, finishes, structure or HVAC.' },
      { row: 5, reason: 'Describe the problem in 5 to 2000 characters.' },
      { row: 6, reason: 'Unit is empty.' },
    ] });
  });
  it('row numbers are the real line numbers in the file, blank lines and multi-line cells included', () => {
    const csv = '\nunit,room,trade,description\n\n304,Bath,plumbing,Leak under sink\r\n\r\n999,Bath,plumbing,Leak under sink\n304,Bath,plumbing,"Two lines\nof text"\n\n304,Bath,painting,Leak under sink\n';
    expect(parsePunchCsv(csv, units)).toEqual({
      rows: [
        { row: 4, unitId: 'A-03-304', room: 'Bath', discipline: 'plumbing', rawText: 'Leak under sink' },
        { row: 7, unitId: 'A-03-304', room: 'Bath', discipline: 'plumbing', rawText: 'Two lines\nof text' },
      ],
      bad: [{ row: 6, reason: 'Unit 999 is not in this property.' }, { row: 10, reason: 'Trade must be plumbing, electrical, finishes, structure or HVAC.' }],
    });
  });
  it('refuses a file without the four columns, or with too many rows', () => {
    expect(parsePunchCsv('unit,room,description\n304,Bath,x', units)).toEqual({ error: 'The header needs these columns: unit, room, trade, description. Missing: trade.' });
    expect(parsePunchCsv('unit,room,trade,description\n', units)).toEqual({ error: 'The file has a header but no punch items.' });
    expect(parsePunchCsv('', units)).toEqual({ error: 'The header needs these columns: unit, room, trade, description. Missing: unit, room, trade, description.' });
    const big = 'unit,room,trade,description\n' + '304,Bath,plumbing,Leak under sink\n'.repeat(201);
    expect(parsePunchCsv(big, units)).toEqual({ error: 'Up to 200 punch items per file.' });
    expect('rows' in parsePunchCsv('unit,room,trade,description\n' + '304,Bath,plumbing,Leak under sink\n'.repeat(200), units)).toBe(true);
  });
  it('the description is kept exactly as the cell reads', () => {
    const r = parsePunchCsv('unit,room,trade,description\n304,Bath,plumbing,"He said ""leak"" <b>now</b>"', units);
    expect('rows' in r && r.rows[0].rawText).toBe('He said "leak" <b>now</b>');
  });
  it('a unit number in two buildings asks for the unit id; common areas match by name', () => {
    const two = [{ unitId: 'A-01-101', flat: '101', typeId: 'typea', rooms: ['Bath'] }, { unitId: 'B-01-101', flat: '101', typeId: 'typea', rooms: ['Bath'] }, { unitId: 'C-LOBBY', flat: 'Lobby', typeId: 'common', rooms: ['Lobby'] }];
    const csv = 'unit,room,trade,description\n101,Bath,plumbing,Leak under sink\na-01-101,Bath,plumbing,Leak under sink\nlobby,Lobby,structure,Crack in the slab';
    expect(parsePunchCsv(csv, two)).toEqual({
      rows: [
        { row: 3, unitId: 'A-01-101', room: 'Bath', discipline: 'plumbing', rawText: 'Leak under sink' },
        { row: 4, unitId: 'C-LOBBY', room: 'Lobby', discipline: 'structural', rawText: 'Crack in the slab' },
      ],
      bad: [{ row: 2, reason: 'Unit 101 is in more than one building. Use its id, for example A-01-101.' }],
    });
  });
});
