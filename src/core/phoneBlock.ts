// The phone's words on a JSM request, both ways (docs/contractor-phone-contract.md):
// - the phone writes one SSF1 line in a request comment (a step, a resident's photo, or "Is it fixed?");
// - SmartSnagFix keeps a job card in the crew's request description: one SSF1 line for the job, one per step.
// One line each, "; " between fields, so Jira's wiki text keeps it intact. The author always comes from Jira, never
// from a block. Pure, no Forge imports.
import type { Step } from './types';
import { latestRecords, stageStatuses, type GateInput } from './gate';
import { numbersOnlyRedo } from './claim';
import { rejectReason } from './inspection';

export const SSF = 'SSF1';
const ID = /^[a-z0-9]{8,32}$/;
const MAX_SAID = 500;

export type StepBlock = { kind: 'step'; id: string; step: number; photo?: string; taken?: string; crew?: number; hours?: number; materialQty?: number; materialUnit?: string; qty?: number; reading?: number; door?: string; said?: string; /** `picked gallery` (docs/contractor-phone-contract.md section 6). */ picked?: boolean };
export type PhotoBlock = { kind: 'photo'; id: string; photo: string; taken?: string };
export type AnswerBlock = { kind: 'answer'; id: string; fixed: boolean; photo?: string; said?: string };
/** Crew evidence for one labor day (docs/contractor-phone-contract.md section 3): up to 3 crew photos and a sign-in sheet. */
export type CrewBlock = { kind: 'crew'; id: string; day: string; photos: { photo: string; taken?: string }[]; sheet?: { photo: string; taken?: string }; names: string[]; note?: string };
/** A critical step's video check: the frames the phone kept (the video never leaves it) and what he said, as text. */
export type VideoBlock = { kind: 'video'; id: string; step: number; frames: string[]; said?: string };
export type PhoneBlock = StepBlock | PhotoBlock | AnswerBlock | CrewBlock | VideoBlock;

/** A value on one SSF1 line: no field separator, no line break, at most 200 characters. */
export const field = (s: unknown) => String(s ?? '').replace(/[;\r\n]+/g, ',').replace(/\s+/g, ' ').trim().slice(0, 200);
const num = (n: number) => String(Math.round(n * 1000) / 1000);
/** Jira's wiki text may escape characters with a backslash; the line is read without them. */
const unescape = (s: string) => s.replace(/\\([^\\])/g, '$1');

/** The photo's file name for a block id: one id, one file. */
export const photoName = (id: string) => `ssf-${id}.jpg`;
/** A crew block's files: the first crew photo is photoName(id), then ssf-{id}-2.jpg, ssf-{id}-3.jpg, and ssf-{id}-sheet.jpg. */
export const crewPhotoName = (id: string, n: number) => (n <= 1 ? photoName(id) : `ssf-${id}-${n}.jpg`);
export const sheetName = (id: string) => `ssf-${id}-sheet.jpg`;
/** A video block's frames: ssf-{id}-f1.jpg to ssf-{id}-f6.jpg. */
export const frameName = (id: string, n: number) => `ssf-${id}-f${n}.jpg`;
const MAX_FRAMES = 6;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const shortDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The comment the phone posts: a plain sentence for people reading the portal, the SSF1 line, and the words said. */
export function formatBlock(b: PhoneBlock): string {
  const f: string[] = [`${SSF} ${b.kind}`, `id ${b.id}`];
  if (b.kind === 'step') {
    f.push(`step ${b.step}`);
    if (b.photo) f.push(`photo ${b.photo}`);
    if (b.taken) f.push(`taken ${b.taken}`);
    if (b.crew !== undefined) f.push(`crew ${b.crew}`);
    if (b.hours !== undefined) f.push(`hours ${num(b.hours)}`);
    if (b.materialQty !== undefined) f.push(`material ${num(b.materialQty)}${b.materialUnit ? ` ${field(b.materialUnit)}` : ''}`);
    if (b.qty !== undefined) f.push(`qty ${num(b.qty)}`);
    if (b.reading !== undefined) f.push(`reading ${num(b.reading)}`);
    if (b.door) f.push(`door ${field(b.door)}`);
    if (b.picked) f.push('picked gallery');
  } else if (b.kind === 'video') {
    f.push(`step ${b.step}`, `frames ${b.frames.length}`);
  } else if (b.kind === 'photo') {
    f.push(`photo ${b.photo}`);
    if (b.taken) f.push(`taken ${b.taken}`);
  } else if (b.kind === 'crew') {
    f.push(`day ${b.day}`);
    b.photos.forEach((p, i) => {
      const n = i ? String(i + 1) : '';
      f.push(`photo${n} ${p.photo}`);
      if (p.taken) f.push(`taken${n} ${p.taken}`);
    });
    if (b.sheet) {
      f.push(`sheet ${b.sheet.photo}`);
      if (b.sheet.taken) f.push(`sheettaken ${b.sheet.taken}`);
    }
    f.push(`names ${b.names.map(field).map((n) => n.replace(/,/g, ' ')).join(', ')}`);
    if (b.note) f.push(`note ${field(b.note)}`);
  } else {
    f.push(`fixed ${b.fixed ? 'yes' : 'no'}`);
    if (b.photo) f.push(`photo ${b.photo}`);
  }
  const lead = b.kind === 'step' ? `Step ${b.step} sent from the SmartSnagFix phone app.` : b.kind === 'video' ? `Video of step ${b.step} sent from the SmartSnagFix phone app.` : b.kind === 'crew' ? `Crew evidence for ${shortDate(b.day)} sent from the SmartSnagFix phone app.` : b.kind === 'photo' ? 'Photo from the SmartSnagFix phone app.' : b.fixed ? 'The owner says it is fixed.' : 'The owner says it is not fixed.';
  const said = 'said' in b && b.said ? `\nSaid: ${String(b.said).replace(/\s+/g, ' ').trim().slice(0, MAX_SAID)}` : '';
  return `${lead}\n${f.join('; ')}${said}`;
}

const blank = (v: string | undefined) => v === undefined || v === '';
const number = (v: string | undefined) => (blank(v) || !/^-?\d+(\.\d+)?$/.test(v!) ? undefined : Number(v));

/**
 * Reads the first SSF1 line of a comment. undefined: no block (an ordinary comment). A string: the block is there but
 * broken, in words for the reply. The checks here are shape only; ranges and the step's rules are the record path's.
 */
export function parseBlock(text: string): PhoneBlock | string | undefined {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => unescape(l).trim());
  const line = lines.find((l) => l.startsWith(`${SSF} `));
  if (!line) return undefined;
  const parts = line.split(/;\s*/);
  const kind = parts[0].slice(SSF.length + 1).trim();
  const kv = new Map<string, string>();
  for (const p of parts.slice(1)) {
    const at = p.indexOf(' ');
    if (at > 0) kv.set(p.slice(0, at).toLowerCase(), p.slice(at + 1).trim());
  }
  const saidLine = lines.find((l) => l.startsWith('Said:'));
  const said = saidLine ? saidLine.slice(5).trim().slice(0, MAX_SAID) : undefined;
  const id = kv.get('id') ?? '';
  if (!ID.test(id)) return 'The message from the phone has no valid id.';
  const photo = kv.get('photo');
  if (photo !== undefined && photo !== photoName(id)) return 'The photo name does not match the message.';
  const taken = kv.get('taken');
  if (taken !== undefined && Number.isNaN(Date.parse(taken))) return 'The photo time is not readable.';
  if (kind === 'photo') return photo ? { kind, id, photo, ...(taken ? { taken } : {}) } : 'The message has no photo.';
  if (kind === 'crew') return crewBlock(id, kv);
  if (kind === 'video') {
    const step = number(kv.get('step'));
    const n = number(kv.get('frames'));
    if (step === undefined || !Number.isInteger(step) || step < 1 || step > 200) return 'The step number is missing.';
    if (n === undefined || !Number.isInteger(n) || n < 1 || n > MAX_FRAMES) return 'The video has no frames.';
    return { kind, id, step, frames: Array.from({ length: n }, (_, i) => frameName(id, i + 1)), ...(said ? { said } : {}) };
  }
  if (kind === 'answer') {
    const fixed = kv.get('fixed');
    if (fixed !== 'yes' && fixed !== 'no') return 'Say yes or no.';
    return { kind, id, fixed: fixed === 'yes', ...(photo ? { photo } : {}), ...(said ? { said } : {}) };
  }
  if (kind !== 'step') return 'The phone sent a message this version does not read.';
  const step = number(kv.get('step'));
  if (step === undefined || !Number.isInteger(step) || step < 1 || step > 200) return 'The step number is missing.';
  const b: StepBlock = { kind, id, step, ...(photo ? { photo } : {}), ...(taken ? { taken } : {}) };
  for (const k of ['crew', 'hours', 'qty', 'reading'] as const) {
    const raw = kv.get(k);
    if (raw === undefined) continue;
    const n = number(raw);
    if (n === undefined) return `The ${k === 'qty' ? 'quantity' : k} is not a number.`;
    b[k] = n;
  }
  const mat = kv.get('material');
  if (mat !== undefined) {
    const m = /^(-?\d+(?:\.\d+)?)(?:\s+(.+))?$/.exec(mat);
    if (!m) return 'The material amount is not a number.';
    b.materialQty = Number(m[1]);
    if (m[2]) b.materialUnit = m[2];
  }
  const door = kv.get('door');
  if (door) b.door = door;
  if (kv.get('picked') === 'gallery') b.picked = true;
  if (said) b.said = said;
  return b;
}

/** The crew evidence line's fields, checked for shape: the day, each photo's file name and time, the names. */
function crewBlock(id: string, kv: Map<string, string>): CrewBlock | string {
  const day = kv.get('day') ?? '';
  if (!DAY.test(day) || Number.isNaN(Date.parse(day))) return 'The day is missing.';
  const photos: CrewBlock['photos'] = [];
  for (let n = 1; n <= 3; n++) {
    const sfx = n === 1 ? '' : String(n);
    const photo = kv.get(`photo${sfx}`);
    if (photo === undefined) continue;
    if (photo !== crewPhotoName(id, n)) return 'The photo name does not match the message.';
    const taken = kv.get(`taken${sfx}`);
    if (taken !== undefined && Number.isNaN(Date.parse(taken))) return 'The photo time is not readable.';
    photos.push({ photo, ...(taken ? { taken } : {}) });
  }
  if (!photos.length) return 'The message has no photo of the crew.';
  const sheetFile = kv.get('sheet');
  if (sheetFile !== undefined && sheetFile !== sheetName(id)) return 'The sign-in sheet photo name does not match the message.';
  const sheetTaken = kv.get('sheettaken');
  if (sheetTaken !== undefined && Number.isNaN(Date.parse(sheetTaken))) return 'The photo time is not readable.';
  const names = (kv.get('names') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!names.length) return 'The message names no workers.';
  const note = kv.get('note');
  return { kind: 'crew', id, day, photos, ...(sheetFile ? { sheet: { photo: sheetFile, ...(sheetTaken ? { taken: sheetTaken } : {}) } } : {}), names, ...(note ? { note } : {}) };
}

// ---------- the job card (SmartSnagFix writes, the phone reads) ----------

export type CardState = 'done' | 'waiting' | 'next' | 'redo' | 'numbers' | 'locked';
export type CardStep = { seq: number; state: CardState; step: Pick<Step, 'name' | 'kind' | 'evidence' | 'witness' | 'crewMax' | 'material' | 'quantity' | 'limit'>; /** A critical step recorded and waiting: sent is true once its video is in. */ ask?: { sent: boolean }; /** The site engineer rejected it: his reason. */ why?: string };
export type CardJob = { item: string; unit: string; room: string; next: number; total: number; due?: string; door: boolean; lane: 'quick' | 'proven'; open: boolean };

export const CARD_HEAD = 'Phone job card, kept by SmartSnagFix. Do not edit these lines:';

const STATE_OF: Record<string, CardState> = { verified: 'done', witness_pending: 'waiting', headcount_pending: 'waiting', claim_pending: 'waiting', open: 'next', rejected: 'redo', locked: 'locked' };
export const cardState = (status: string, numbersOnly: boolean): CardState => (numbersOnly ? 'numbers' : STATE_OF[status] ?? 'locked');

/** The card's lines. A limit is written as words (max, min) so the wiki text never escapes it. */
export function jobCard(job: CardJob, steps: CardStep[]): string {
  const head = [`${SSF} job`, `item ${field(job.item)}`, `unit ${field(job.unit)}`, `room ${field(job.room)}`, `next ${job.next}`, `total ${job.total}`, ...(job.due ? [`due ${job.due}`] : []), `door ${job.door ? 'yes' : 'no'}`, `lane ${job.lane}`, `open ${job.open ? 'yes' : 'no'}`];
  const rows = steps.map(({ seq, state, step: s, ask, why }) => {
    const f = [`${SSF} card`, `step ${seq}`, `state ${state}`, `kind ${s.kind}`, `name ${field(s.name)}`, `photo ${field(s.evidence)}`];
    if (s.crewMax !== undefined) f.push(`crew ${s.crewMax}`);
    if (s.material) f.push(`material ${field(s.material.name)}, ${num(s.material.max)}, ${field(s.material.unit)}`);
    if (s.quantity) f.push(`qty ${field(s.quantity.name)}, ${field(s.quantity.unit)}`);
    if (s.limit) f.push(`reading ${field(s.limit.unit)}, ${s.limit.op === '<=' ? 'max' : 'min'}, ${num(s.limit.value)}`);
    if (s.witness) f.push('witness yes');
    // A critical step recorded without its video yet: the phone asks for it. Sent: the crew waits for the engineer.
    if (ask) f.push(`video ${ask.sent ? 'sent' : 'yes'}`);
    if (why && state === 'redo') f.push(`why ${field(why)}`);
    return f.join('; ');
  });
  return [CARD_HEAD, head.join('; '), ...rows].join('\n');
}

/** One evidence request on the card: a day the bill withholds labor for workers not seen on site. */
export type CardLabor = { day: string; notSeen: number; withheld?: number; currency: string; state: 'open' | 'waiting' | 'rejected'; reason?: string };
export const LABOR_LINE = `${SSF} labor;`;
export function laborLine(a: CardLabor): string {
  const f = [`${SSF} labor`, `day ${a.day}`, `notseen ${a.notSeen}`, ...(a.withheld !== undefined ? [`withheld ${num(a.withheld)}`, `currency ${field(a.currency)}`] : []), `state ${a.state}`];
  if (a.state === 'rejected' && a.reason) f.push(`reason ${field(a.reason)}`);
  return f.join('; ');
}
/** The labor lines a stored card carries, kept when the card is written again from the chain alone. */
export const laborLinesOf = (card: string | undefined) => String(card ?? '').split('\n').filter((l) => l.startsWith(LABOR_LINE));

/** The card back from a description (the phone does the same in Java). Undefined: no card. */
export function readCard(text: string): { job: Record<string, string>; steps: Record<string, string>[]; labor: Record<string, string>[] } | undefined {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => unescape(l).trim());
  const kvs = (l: string) => {
    const m: Record<string, string> = {};
    for (const p of l.split(/;\s*/).slice(1)) {
      const at = p.indexOf(' ');
      if (at > 0) m[p.slice(0, at)] = p.slice(at + 1).trim();
    }
    return m;
  };
  const job = lines.find((l) => l.startsWith(`${SSF} job;`));
  if (!job) return undefined;
  return { job: kvs(job), steps: lines.filter((l) => l.startsWith(`${SSF} card;`)).map(kvs), labor: lines.filter((l) => l.startsWith(LABOR_LINE)).map(kvs) };
}

/** The card for one chain: the steps the plan has now, each with the state the contractor sees. */
export function chainCard(c: GateInput, o: { unit: string; due?: string; door: boolean; done: boolean }): string {
  if (c.snag.lane === 'quick') {
    const rec = latestRecords(c.records).get(1);
    const done = !!rec && rec.pass && rec.witnessDecision !== 'rejected';
    const state: CardState = done ? 'waiting' : rec?.witnessDecision === 'rejected' ? 'redo' : 'next';
    return jobCard({ item: c.snag.issueKey, unit: o.unit, room: c.snag.room, next: done || o.done ? 0 : 1, total: 1, due: o.due, door: o.door, lane: 'quick', open: !o.done }, [
      { seq: 1, state, step: { name: 'After photo', kind: 'work', evidence: 'A clear photo of the fixed area', witness: false, limit: null } },
    ]);
  }
  const approved = c.plan?.status === 'approved';
  const st = approved ? stageStatuses(c) : [];
  const next = o.done ? undefined : st.find((x) => x.status === 'open' || x.status === 'rejected');
  const askOf = (x: (typeof st)[number]) => (x.status === 'witness_pending' ? { ask: { sent: !!x.record?.inspection?.frames?.length } } : {});
  const steps: CardStep[] = st.filter((x) => x.step).map((x) => ({ seq: x.seq, state: cardState(x.status, !!numbersOnlyRedo(x.record, x.step, c.snag.room)), step: x.step!, ...askOf(x), ...(rejectReason(x.record) ? { why: rejectReason(x.record) } : {}) }));
  return jobCard({ item: c.snag.issueKey, unit: o.unit, room: c.snag.room, next: next?.seq ?? 0, total: st.length, due: o.due, door: o.door, lane: 'proven', open: !o.done }, steps);
}
