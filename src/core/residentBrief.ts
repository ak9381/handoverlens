// The resident brief: what the rules made of a homeowner's request, with the reason for every field, and Rovo's
// proposed changes (a draft). No Forge imports. Nothing here changes a punch item; QA accepts each change.
import { DISCIPLINES, type Snag, type Step, type Unit } from './types';
import { tradeEvidence, tradeName } from './scope';
import { URGENT_SIGNS } from './gate';
import { DONE_STATES } from './state';

/** The only fields a proposal may change. The unit is not one: a wrong home is a question for the owner. */
export const TRIAGE_FIELDS = ['room', 'trade', 'urgent'] as const;
export type TriageField = (typeof TRIAGE_FIELDS)[number];

export type TriageChange = {
  field: TriageField;
  /** A room name as the unit spells it, a trade key, or yes / no. */
  value: string;
  reason: string;
  proposedBy: string;
  source: 'agent' | 'user';
  at: string;
  status: 'open' | 'accepted' | 'rejected';
  decidedBy?: string;
  decidedAt?: string;
};

export type PageCite = { title: string; url: string; version: number };
export type BriefField<T> = { value: T; reason: string; cite?: PageCite };

export type ResidentBrief = {
  issueKey: string;
  unitLabel: string;
  triage: 'pending' | 'accepted' | 'rejected';
  /** The resident's words, frozen: quote them, never reword them. */
  words: string;
  photo: boolean;
  suggestion: { unit: BriefField<string>; room: BriefField<string>; trade: BriefField<string>; urgent: BriefField<boolean> };
  procedure: { found: true; procedureId: string; title: string; url: string; version: number; step: number; stepName: string; cite: string } | { found: false; text: 'No matching procedure.' };
  duplicates: { issueKey: string; room: string; words: string; state: string }[];
  uncertain: string[];
  draft: TriageChange[];
  note: string;
};

export const BRIEF_NOTE = 'The rules drafted this. Rovo explains it and may propose a change. A person accepts.';

export type BriefInput = {
  snag: Snag;
  unit: Pick<Unit, 'unitId' | 'flat' | 'rooms'>;
  unitLabel: string;
  /** Every home, to spot another unit number in the words. */
  homes: Pick<Unit, 'unitId' | 'flat'>[];
  /** How the rules found the home: the owner list email, a unit number in the words, or the owner's own app. */
  matchedBy: 'email' | 'unit number' | 'owner app';
  snags: Snag[];
  procedure?: { procedureId: string; title: string; url: string; version: number; step: Pick<Step, 'stepNo' | 'name'> };
  book?: PageCite;
  draft: TriageChange[];
};

const q = (w: string) => `"${w}"`;

export function residentBrief(i: BriefInput): ResidentBrief {
  const { snag, unit } = i;
  const words = snag.rawText;
  const lower = words.toLowerCase();
  const uncertain: string[] = [];
  const accepted = (f: TriageField) => i.draft.find((d) => d.field === f && d.status === 'accepted');
  const fromQa = (f: TriageField) => {
    const a = accepted(f);
    return a ? `The site engineer accepted a proposed change: ${a.reason}` : undefined;
  };
  const book = i.book ? { cite: i.book } : {};

  // Unit: say how it was found, and flag another unit number in the words.
  const tokens = new Set(lower.match(/[a-z0-9-]+/g) ?? []);
  const named = i.homes.filter((h) => h.unitId !== unit.unitId && (tokens.has(h.flat.toLowerCase()) || tokens.has(h.unitId.toLowerCase())));
  const unitReason = i.matchedBy === 'email' ? `The owner's email is on the owner list for ${i.unitLabel}.` : i.matchedBy === 'unit number' ? `The words name ${i.unitLabel}.` : `The owner reported it from their own home in SmartSnagFix.`;
  if (named.length) uncertain.push(`The words name ${named.map((h) => `Unit ${h.flat}`).join(' and ')}, but the ${i.matchedBy === 'email' ? "owner's email matched" : 'rules picked'} ${i.unitLabel}. Ask the owner which home.`);

  // Room: the words, the owner's pick, or nothing (QA picks; the rules never guess).
  const roomReason = fromQa('room') ?? (!snag.room ? 'The owner did not name a room.' : lower.includes(snag.room.toLowerCase()) ? `The words say ${q(snag.room.toLowerCase())}.` : i.matchedBy === 'owner app' ? `The owner picked ${snag.room}.` : `Set to ${snag.room}.`);
  if (!snag.room) uncertain.push(`The owner did not name a room. Rooms in ${i.unitLabel}: ${unit.rooms.join(', ')}.`);

  // Trade: the first trade word in the words, else the default.
  const ev = tradeEvidence(words);
  const tradeReason = fromQa('trade') ?? (ev.word && ev.discipline === snag.discipline ? `The words say ${q(ev.word)}, a ${tradeName(ev.discipline)} word.` : `No trade word matched, so the rules used the default, ${tradeName(String(snag.discipline))}.`);
  if (!ev.word && !accepted('trade')) uncertain.push(`No trade word matched, so the rules used the default, ${tradeName(String(snag.discipline))}.`);

  // Urgent: a word on the urgent list, or none.
  const urgentWord = URGENT_SIGNS.exec(words)?.[0];
  const urgent = snag.urgent === true;
  const urgentReason = fromQa('urgent') ?? (urgentWord ? `The words say ${q(urgentWord.toLowerCase())}, on the urgent list.` : urgent ? 'The request title has a word on the urgent list.' : 'No word on the urgent list (water running, flooding, no power or heat, sparks, gas).');

  if (/[À-ɏ]/.test(words)) uncertain.push('Some words are not in English. The rules read English words only.');
  const thin = (words.match(/[a-z]+/gi) ?? []).length < 4;
  if (snag.photoKey && thin) uncertain.push("The owner sent a photo with few words. Rovo can't see it; the site engineer looks at it here.");

  // Possible duplicates: open items in the same home and room (any room when none is named).
  const duplicates = i.snags
    .filter((s) => s.issueKey !== snag.issueKey && s.unitId === unit.unitId && (!snag.room || s.room === snag.room) && !DONE_STATES.includes(s.state) && s.triage !== 'rejected')
    .map((s) => ({ issueKey: s.issueKey, room: s.room, words: s.rawText.slice(0, 120), state: s.state }));
  if (duplicates.length) uncertain.push(`Maybe the same problem as ${duplicates.map((d) => d.issueKey).join(', ')} (open${snag.room ? ` in ${snag.room}` : ` in ${i.unitLabel}`}).`);

  const p = i.procedure;
  return {
    issueKey: snag.issueKey,
    unitLabel: i.unitLabel,
    triage: snag.triage ?? 'accepted',
    words,
    photo: !!snag.photoKey,
    suggestion: {
      unit: { value: i.unitLabel, reason: unitReason, ...book },
      room: { value: snag.room, reason: roomReason, ...(snag.room ? book : {}) },
      trade: { value: String(snag.discipline), reason: tradeReason },
      urgent: { value: urgent, reason: urgentReason },
    },
    procedure: p ? { found: true, procedureId: p.procedureId, title: p.title, url: p.url, version: p.version, step: p.step.stepNo, stepName: p.step.name, cite: `[${p.title}, step ${p.step.stepNo}](${p.url})` } : { found: false, text: 'No matching procedure.' },
    duplicates,
    uncertain,
    draft: i.draft,
    note: BRIEF_NOTE,
  };
}

/**
 * One proposed change from the model, checked: a field from the fixed list, a value that exists (a room of this unit,
 * a trade from the list, yes or no), different from what the item has, and a reason of 1 to 300 characters.
 */
export function checkTriageChange(p: { field?: unknown; value?: unknown; reason?: unknown }, unit: Pick<Unit, 'rooms'>, snag: Pick<Snag, 'room' | 'discipline' | 'urgent'>): { field: TriageField; value: string; reason: string } | { error: string } {
  const field = String(p?.field ?? '').trim().toLowerCase() as TriageField;
  if (!TRIAGE_FIELDS.includes(field)) return { error: `field must be one of ${TRIAGE_FIELDS.join(', ')}. Nothing was saved.` };
  const reason = String(p?.reason ?? '').trim();
  if (!reason || reason.length > 300) return { error: 'reason is required: one sentence, 300 characters max. Nothing was saved.' };
  const raw = String(p?.value ?? '').trim();
  let value: string | undefined;
  if (field === 'room') value = unit.rooms.find((r) => r.toLowerCase() === raw.toLowerCase());
  if (field === 'trade') value = DISCIPLINES.find((d) => d === raw.toLowerCase());
  if (field === 'urgent') value = /^(yes|true)$/i.test(raw) ? 'yes' : /^(no|false)$/i.test(raw) ? 'no' : undefined;
  if (!value) return { error: field === 'room' ? `room must be one of this unit's rooms: ${unit.rooms.join(', ')}. Nothing was saved.` : field === 'trade' ? `trade must be one of ${DISCIPLINES.join(', ')}. Nothing was saved.` : 'urgent must be yes or no. Nothing was saved.' };
  const current = field === 'room' ? snag.room : field === 'trade' ? String(snag.discipline) : snag.urgent ? 'yes' : 'no';
  if (current === value) return { error: `The ${field} is already ${value}. Nothing was saved.` };
  return { field, value, reason };
}
