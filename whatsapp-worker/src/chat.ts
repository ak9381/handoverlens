// The WhatsApp conversation: a deterministic per-phone state machine. No LLM. The gate in SmartSnagFix decides
// everything that matters (order, duplicates, allowances, video checks); this only collects the answers and passes
// on SmartSnagFix's own reply text.
import { bytesToBase64, toHex } from './crypto';
import { type HoldpointApi, type OpenItem, type RecordStepRequest } from './holdpoint';
import { isAllowedMime, MediaError, type Inbound, type MetaApi } from './meta';

export type Stage = 'idle' | 'choosing' | 'awaiting_photo' | 'awaiting_crew' | 'awaiting_material' | 'awaiting_door' | 'confirm_photo';
export type PhotoRef = { mediaId: string; mime: string; sha256b64?: string; sentAt: string; waMessageId: string };
export type ChatState = {
  stage: Stage;
  items: OpenItem[];
  current: number;
  photo?: PhotoRef;
  pendingPhoto?: PhotoRef;
  /** Where "no" goes back to after a new photo arrived mid-step. */
  resume?: Stage;
  crew?: number;
  materialQty?: number;
  doorCode?: string;
  /** Bad answers to the current question. One re-ask, then the step starts over. */
  retries: number;
};

/** The subset of a KV namespace this needs, so tests can pass a Map. */
export interface Store {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}
export type Deps = { holdpoint: HoldpointApi; media: Pick<MetaApi, 'downloadImage'>; store: Store };

export const TTL_SECONDS = 24 * 60 * 60;
/** Forge caps an invocation request at 5 MB; base64 grows the photo by a third, and the JSON needs room. */
export const MAX_FORWARD_BYTES = 3_600_000;
const MAX_CREW = 50;
const MAX_QTY = 10_000;
const MAX_LIST = 9;

export const TEXT = {
  unknownPhone: 'This number is not on any work order. Ask your site engineer to add it in SmartSnagFix.',
  nothingOpen: 'No open steps for you right now.',
  help: 'Send a photo for the step shown, then answer the questions.\nlist: your open steps\nnext: next punch item\nskip: pick another punch item\ndone: what is left\nhelp: this message',
  unsupported: 'I can read text and photos only. Send a photo, or reply help.',
  document: 'Send it as a photo, not as a file. Or reply help.',
  notReachable: 'Something went wrong, send the photo again.',
  mediaFetch: 'I could not get that photo from WhatsApp. Send it again.',
  mediaType: 'Send the photo as a normal camera photo (JPEG or PNG).',
  mediaSize: 'That photo is too big. Send it again as a normal photo, not HD.',
  error: 'Something went wrong, send it again.',
};

// ---------- entry point ----------

/**
 * Handles one inbound WhatsApp message and returns the reply texts. A redelivered message id gets no reply. The id is
 * marked seen only once the message was handled: a throw, or SmartSnagFix not answering, leaves it unseen so a redelivery
 * is handled again (SmartSnagFix itself records a photo once per waMessageId).
 */
export async function handleMessage(msg: Inbound, deps: Deps): Promise<string[]> {
  const seenKey = `seen:${msg.id}`;
  if (await deps.store.get(seenKey)) return [];

  const key = `chat:${msg.from}`;
  const raw = await deps.store.get(key);
  const state = raw ? (JSON.parse(raw) as ChatState) : null;
  const { replies, next, failed } = await route(state, msg, deps);
  if (next) await deps.store.put(key, JSON.stringify(next), { expirationTtl: TTL_SECONDS });
  else await deps.store.delete(key);
  if (!failed) await deps.store.put(seenKey, '1', { expirationTtl: TTL_SECONDS });
  return replies.map(plain);
}

/** failed: SmartSnagFix did not answer, so the message is not marked seen. */
type Turn = { replies: string[]; next: ChatState | null; failed?: boolean };
const say = (next: ChatState | null, ...replies: string[]): Turn => ({ replies, next });

async function route(state: ChatState | null, msg: Inbound, deps: Deps): Promise<Turn> {
  if (msg.kind === 'other') return say(state, msg.type === 'document' ? TEXT.document : TEXT.unsupported);

  if (msg.kind === 'text') {
    const cmd = command(msg.text);
    if (cmd === 'help') return say(state, TEXT.help);
    if (cmd === 'list') return start(msg.from, deps);
    if (cmd === 'done') return done(state, msg.from, deps);
    if (cmd === 'next' || cmd === 'skip') {
      if (!state || !state.items.length || state.stage === 'idle') return start(msg.from, deps);
      return cmd === 'next' ? nextItem(state) : say({ ...fresh(state), stage: 'choosing' }, listText(state.items, ''), `Reply a number from 1 to ${Math.min(state.items.length, MAX_LIST)}.`);
    }
  }

  if (!state || state.stage === 'idle') {
    const t = await start(msg.from, deps);
    // A photo as the very first message: keep it and ask which step it is for.
    if (msg.kind === 'image' && t.next) {
      const item = cur(t.next);
      return say({ ...t.next, stage: 'confirm_photo', pendingPhoto: photoRef(msg), resume: 'awaiting_photo' }, ...t.replies.slice(0, -1), `${itemLine(item)}\nUse this photo for step ${item.step.seq}? yes/no`);
    }
    return t;
  }

  switch (state.stage) {
    case 'choosing':
      if (msg.kind === 'text') {
        const n = pick(msg.text, state.items.length);
        if (n !== undefined) return choose(state, n);
      }
      return say(state, `Pick the punch item first: reply a number from 1 to ${Math.min(state.items.length, MAX_LIST)}.`);
    case 'awaiting_photo':
      if (msg.kind === 'image') return gotPhoto(state, photoRef(msg), deps, msg.from);
      {
        const n = pick(msg.text, state.items.length);
        if (n !== undefined) return choose(state, n);
      }
      return say(state, `Send a photo of step ${cur(state).step.seq} on ${cur(state).issueKey}. Or reply help.`);
    case 'awaiting_crew':
    case 'awaiting_material':
    case 'awaiting_door':
      if (msg.kind === 'image') {
        return say({ ...state, stage: 'confirm_photo', pendingPhoto: photoRef(msg), resume: state.stage }, `Use this new photo for step ${cur(state).step.seq}? yes/no`);
      }
      return answer(state, msg.text, deps, msg.from);
    case 'confirm_photo':
      return confirm(state, msg, deps);
  }
}

// ---------- commands ----------

type Command = 'help' | 'list' | 'done' | 'next' | 'skip';
const COMMANDS: Record<string, Command> = { hi: 'list', hello: 'list', hey: 'list', list: 'list', menu: 'list', start: 'list', next: 'next', skip: 'skip', other: 'skip', help: 'help', '?': 'help', done: 'done' };

export function command(text: string): Command | undefined {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, '');
  return COMMANDS[t];
}

async function start(phone: string, deps: Deps): Promise<Turn> {
  const r = await deps.holdpoint.openSteps(phone);
  if (!r.ok) return say(null, TEXT.unknownPhone);
  const items = Array.isArray(r.items) ? r.items : [];
  if (!items.length) return say(null, TEXT.nothingOpen);
  const state: ChatState = { stage: 'awaiting_photo', items, current: 0, retries: 0 };
  const parts = [];
  if (items.length > 1) parts.push(listText(items, r.crewName), 'Reply a number to pick one, or start with this one:');
  return say(state, ...parts, prompt(items[0]!));
}

async function done(state: ChatState | null, phone: string, deps: Deps): Promise<Turn> {
  const r = await deps.holdpoint.openSteps(phone);
  if (!r.ok) return say(null, TEXT.unknownPhone);
  const items = Array.isArray(r.items) ? r.items : [];
  const want = state?.items[state.current]?.issueKey;
  const item = items.find((i) => i.issueKey === want) ?? items[0];
  if (!item) return say(state, `${TEXT.nothingOpen} QA closes each punch item in SmartSnagFix.`);
  return say(state, `Done needs every step. ${item.left} of ${item.total} left on ${item.issueKey}.`);
}

function nextItem(state: ChatState): Turn {
  if (state.items.length === 1) return say({ ...fresh(state), stage: 'awaiting_photo' }, 'That is your only open punch item.', prompt(cur(state)));
  return choose(state, (state.current + 1) % state.items.length);
}

function choose(state: ChatState, index: number): Turn {
  const next: ChatState = { ...fresh(state), stage: 'awaiting_photo', current: index };
  return say(next, prompt(cur(next)));
}

// ---------- the step questions ----------

async function gotPhoto(state: ChatState, photo: PhotoRef, deps: Deps, phone: string): Promise<Turn> {
  if (!isAllowedMime(photo.mime)) return say(state, TEXT.mediaType);
  return advance({ ...fresh(state), photo, stage: 'awaiting_photo' }, deps, phone);
}

/** The questions a step asks after its photo, in order. */
function questions(item: OpenItem): Stage[] {
  const s = item.step;
  return [
    ...(typeof s.crewMax === 'number' ? (['awaiting_crew'] as const) : []),
    ...(s.material ? (['awaiting_material'] as const) : []),
    ...(s.doorCode ? (['awaiting_door'] as const) : []),
  ];
}

async function advance(state: ChatState, deps: Deps, phone: string): Promise<Turn> {
  const qs = questions(cur(state));
  const at = state.stage === 'awaiting_photo' ? -1 : qs.indexOf(state.stage);
  const nextStage = qs[at + 1];
  if (!nextStage) return submit(state, deps, phone);
  return say({ ...state, stage: nextStage, retries: 0 }, ask(nextStage, cur(state), false));
}

export function ask(stage: Stage, item: OpenItem, again: boolean): string {
  const s = item.step;
  if (stage === 'awaiting_crew') return again ? `Please send the crew count as a number, like 2. Allowance ${s.crewMax}.` : `Crew on this step? (allowance ${s.crewMax})`;
  if (stage === 'awaiting_material' && s.material) {
    const m = s.material;
    return again ? `Please send the ${m.name.toLowerCase()} used in ${m.unit} as a number, like ${m.max}. Allowance ${m.max}.` : `${cap(m.name)} used in ${m.unit}? (allowance ${m.max})`;
  }
  if (stage === 'awaiting_door') return again ? `Please send the door code shown at ${unitLabel(item.unit).toLowerCase()}, up to 32 characters.` : `Door code for ${unitLabel(item.unit).toLowerCase()}?`;
  return prompt(item);
}

async function answer(state: ChatState, text: string, deps: Deps, phone: string): Promise<Turn> {
  const item = cur(state);
  let next: ChatState | undefined;
  if (state.stage === 'awaiting_crew') {
    const n = parseNumber(text);
    if (n !== undefined && Number.isInteger(n) && n >= 1 && n <= MAX_CREW) next = { ...state, crew: n };
  } else if (state.stage === 'awaiting_material') {
    const n = parseNumber(text);
    if (n !== undefined && n >= 0 && n <= MAX_QTY) next = { ...state, materialQty: Math.round(n * 1000) / 1000 };
  } else if (state.stage === 'awaiting_door') {
    const code = text.trim();
    if (code.length >= 1 && code.length <= 32 && !/[\u0000-\u001f]/.test(code)) next = { ...state, doorCode: code };
  }
  if (next) return advance(next, deps, phone);
  if (state.retries === 0) return say({ ...state, retries: 1 }, ask(state.stage, item, true));
  return say({ ...fresh(state), stage: 'awaiting_photo' }, `I could not read that. Step ${item.step.seq} is not saved. Send the photo again when ready, or reply help.`);
}

async function confirm(state: ChatState, msg: Inbound, deps: Deps): Promise<Turn> {
  const seq = cur(state).step.seq;
  if (msg.kind === 'image') return say({ ...state, pendingPhoto: photoRef(msg) }, `Use this new photo for step ${seq}? yes/no`);
  const t = msg.kind === 'text' ? msg.text.trim().toLowerCase().replace(/[.!]+$/, '') : '';
  if (/^(y|yes|yeah|yep|ok|okay)$/.test(t) && state.pendingPhoto) {
    return gotPhoto({ ...state, resume: undefined }, state.pendingPhoto, deps, msg.from);
  }
  if (/^(n|no|nope)$/.test(t)) {
    const back = state.resume ?? 'awaiting_photo';
    return say({ ...state, stage: back, pendingPhoto: undefined, resume: undefined, retries: 0 }, ask(back, cur(state), false));
  }
  return say(state, `Reply yes or no. Use this new photo for step ${seq}?`);
}

// ---------- submit ----------

async function submit(state: ChatState, deps: Deps, phone: string): Promise<Turn> {
  const item = cur(state);
  const photo = state.photo!;
  const retry = { ...fresh(state), stage: 'awaiting_photo' as const };
  let bytes: Uint8Array;
  let mime: string;
  try {
    ({ bytes, mime } = await deps.media.downloadImage(photo.mediaId));
  } catch (e) {
    return say(retry, e instanceof MediaError && e.reason === 'type' ? TEXT.mediaType : e instanceof MediaError && e.reason === 'size' ? TEXT.mediaSize : TEXT.mediaFetch);
  }
  if (bytes.byteLength > MAX_FORWARD_BYTES) return say(retry, TEXT.mediaSize);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  // Meta sends the file's SHA-256 (base64) in the webhook: a mismatch means the download was not that photo.
  if (photo.sha256b64 && bytesToBase64(digest) !== photo.sha256b64) return say(retry, TEXT.mediaFetch);

  const req: RecordStepRequest = {
    phone,
    issueKey: item.issueKey,
    seq: item.step.seq,
    photo: { base64: bytesToBase64(bytes), mime, sha256: toHex(digest) },
    sentAt: photo.sentAt,
    waMessageId: photo.waMessageId,
    ...(state.crew !== undefined ? { crew: state.crew } : {}),
    ...(state.materialQty !== undefined ? { materialQty: state.materialQty } : {}),
    ...(state.doorCode !== undefined ? { doorCode: state.doorCode } : {}),
  };
  let res;
  try {
    res = await deps.holdpoint.recordStep(req);
  } catch {
    return { ...say(retry, TEXT.notReachable), failed: true };
  }
  if (!res.ok) return say(retry, res.message || TEXT.error);

  // Saved. Refresh the list so the next question uses the next step's own allowances.
  const r = await deps.holdpoint.openSteps(phone).catch(() => null);
  const items = r?.ok && Array.isArray(r.items) ? r.items : [];
  if (!items.length) return say(null, res.message);
  const same = items.findIndex((i) => i.issueKey === item.issueKey);
  const next: ChatState = { stage: 'awaiting_photo', items, current: same >= 0 ? same : 0, retries: 0 };
  if (same >= 0) return say(next, res.message, `Send a photo for step ${items[same]!.step.seq} when ready.`);
  return say(next, res.message, `Next punch item:\n${prompt(items[0]!)}`);
}

// ---------- text helpers ----------

/** Lenient numbers: "2", "2 guys", "1.4 gal", "1,4" (= 1.4), "1,000" (= 1000), "two". More than one number is unclear. */
export function parseNumber(text: string): number | undefined {
  const t = text.trim().toLowerCase();
  if (/-\s*\d/.test(t)) return undefined;
  const nums = t.match(/\d[\d,]*(?:\.\d+)?|\.\d+/g);
  if (nums) {
    if (nums.length !== 1) return undefined;
    let s = nums[0]!.replace(/,$/, '');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
    else if (s.includes(',')) return undefined;
    const v = Number(s);
    return Number.isFinite(v) ? v : undefined;
  }
  const words = t.match(/[a-z]+/g) ?? [];
  const hits = words.map((w) => WORDS[w]).filter((v): v is number => v !== undefined);
  return hits.length === 1 ? hits[0] : undefined;
}
const WORDS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** "2" (or "#2") picks item 2 from the list. Only a bare number counts here. */
function pick(text: string, n: number): number | undefined {
  const m = /^#?\s*(\d{1,2})$/.exec(text.trim());
  const i = m ? Number(m[1]) : 0;
  return i >= 1 && i <= Math.min(n, MAX_LIST) ? i - 1 : undefined;
}

function listText(items: OpenItem[], crewName: string): string {
  const head = crewName ? `Hi ${crewName}. Your open punch items:` : 'Your open punch items:';
  const lines = items.slice(0, MAX_LIST).map((it, i) => `${i + 1}. ${it.issueKey}, ${unitLabel(it.unit)} ${it.room}, step ${it.step.seq} ${it.step.name} (${it.left} of ${it.total} left)`);
  if (items.length > MAX_LIST) lines.push(`and ${items.length - MAX_LIST} more. Finish one, then reply list.`);
  return [head, ...lines].join('\n');
}

function itemLine(item: OpenItem): string {
  return `${item.issueKey}, ${unitLabel(item.unit)} ${item.room}`;
}

export function prompt(item: OpenItem): string {
  const s = item.step;
  const instr = s.instruction ? ` ${sentence(s.instruction)}` : '';
  const witness = s.witness ? ' Record its 30 second video in the SmartSnagFix app.' : '';
  return `${itemLine(item)}\nStep ${s.seq}: ${sentence(s.name)}${instr}${witness}\nSend a photo.`;
}

const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const unitLabel = (u: string) => (/^unit\b/i.test(u.trim()) ? u.trim() : `Unit ${u.trim()}`);
const cur = (s: ChatState): OpenItem => s.items[s.current] ?? s.items[0]!;
/** The same item, with every answer for the step cleared. */
const fresh = (s: ChatState): ChatState => ({ stage: s.stage, items: s.items, current: s.current, retries: 0 });
const photoRef = (m: Extract<Inbound, { kind: 'image' }>): PhotoRef => ({ mediaId: m.mediaId, mime: m.mime, sha256b64: m.sha256b64, sentAt: m.sentAt, waMessageId: m.id });

/** House style for every reply, including text that came from SmartSnagFix: no em or en dashes, never "snag". */
export function plain(s: string): string {
  return s
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/\bsnags\b/gi, 'punch items')
    .replace(/\bsnag\b/gi, 'punch item')
    .slice(0, 4000);
}
