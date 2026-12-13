// Punch items a builder already has, from a CSV (unit, room, trade, description). Every bad row is named with its
// reason; the description is the frozen raw text exactly as the cell reads (after the CSV parser's trim).
import { parseCsv } from './runningBill';
import { DISCIPLINES, type Discipline, type Unit } from './types';
import { TRADE_NAMES } from './scope';

export const PUNCH_CSV_COLUMNS = ['unit', 'room', 'trade', 'description'] as const;
export const MAX_PUNCH_ROWS = 200;
/** Punch items raised per resolver call, so no call nears the 25-second limit. */
export const IMPORT_BATCH = 5;

export type PunchRow = { row: number; unitId: string; room: string; discipline: Discipline; rawText: string };
type PunchUnit = Pick<Unit, 'unitId' | 'flat' | 'rooms' | 'typeId'>;

const TRADES = 'Trade must be plumbing, electrical, finishes, structure or HVAC.';

function tradeOf(cell: string): Discipline | undefined {
  const t = cell.toLowerCase();
  return DISCIPLINES.find((d) => d === t || TRADE_NAMES[d]?.toLowerCase() === t);
}

function unitOf(cell: string, units: PunchUnit[]): PunchUnit | string {
  if (!cell) return 'Unit is empty.';
  const lower = cell.toLowerCase();
  const byId = units.find((u) => u.unitId.toLowerCase() === lower);
  if (byId) return byId;
  const flat = lower.replace(/^unit\s+/, '');
  const hits = units.filter((u) => u.flat.toLowerCase() === flat);
  if (hits.length > 1) return `Unit ${cell} is in more than one building. Use its id, for example ${hits[0].unitId}.`;
  return hits[0] ?? `Unit ${cell} is not in this property.`;
}

// shortcut: row numbers count non-blank records (parseCsv drops blank lines), so a blank line mid-file shifts them; upgrade if builders' files have gaps.
export function parsePunchCsv(csv: string, units: PunchUnit[]): { rows: PunchRow[]; bad: { row: number; reason: string }[] } | { error: string } {
  const [header = [], ...body] = parseCsv(String(csv ?? ''));
  const names = header.map((h) => h.toLowerCase());
  const missing = PUNCH_CSV_COLUMNS.filter((c) => !names.includes(c));
  if (missing.length) return { error: `The header needs these columns: ${PUNCH_CSV_COLUMNS.join(', ')}. Missing: ${missing.join(', ')}.` };
  if (!body.length) return { error: 'The file has a header but no punch items.' };
  if (body.length > MAX_PUNCH_ROWS) return { error: `Up to ${MAX_PUNCH_ROWS} punch items per file.` };
  const [ui, ri, ti, di] = PUNCH_CSV_COLUMNS.map((c) => names.indexOf(c));
  const rows: PunchRow[] = [];
  const bad: { row: number; reason: string }[] = [];
  body.forEach((cells, i) => {
    const row = i + 2;
    const cell = (n: number) => cells[n] ?? '';
    const unit = unitOf(cell(ui), units);
    if (typeof unit === 'string') return bad.push({ row, reason: unit });
    const room = unit.rooms.find((r) => r.toLowerCase() === cell(ri).toLowerCase());
    if (!room) return bad.push({ row, reason: cell(ri) ? `Unit ${cell(ui)} has no room called ${cell(ri)}.` : 'Room is empty.' });
    const discipline = tradeOf(cell(ti));
    if (!discipline) return bad.push({ row, reason: TRADES });
    const rawText = cell(di);
    // The same rule createSnag enforces, so a row that passes here is not refused there for its text.
    if (rawText.trim().length < 5 || rawText.length > 2000) return bad.push({ row, reason: 'Describe the problem in 5 to 2000 characters.' });
    rows.push({ row, unitId: unit.unitId, room, discipline, rawText });
  });
  return { rows, bad };
}
