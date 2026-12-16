// A contractor's open items as one message (PunchWalk sends one list per trade; Procore and Buildertrend reviewers say
// subs never open the software). The message, the CSV and the "already sent today" rule are built here. Pure, no Forge.
import { csvField, money } from './bill';
import { latestRecords, stageStatuses, type GateInput } from './gate';
import { shortDay } from './ledger';

/** One open item as the contractor reads it. requestKey: the item's portal request (its step screen, no Jira seat). */
export type ListItem = { issueKey: string; unit: string; room: string; wrong: string; next: string; due?: string; held?: number; currency?: string; /** Why the money waits, in the crew's words (crewMoney.ts jobLine). */ heldWhy?: string; requestKey?: string };
/** One send: the site day, when, who (an actor id, named when read), the list's signature and how many items. */
export type ListSend = { day: string; at: string; by: string; sig: string; count: number };
/** The contractor's list request in the portal and its sent history, newest last. */
export type ContractorList = { company: string; requestKey?: string; sends: ListSend[] };

/** Kept per contractor: enough for the history line and the same-day check. */
export const MAX_SENDS = 20;

/** "AquaSeal" for "AquaSeal Contractors": the name a crew lead says. */
export const shortName = (company: string) => company.trim().split(/\s+/)[0] || company;

/** The frozen words as one line: the first sentence of the first line, cut at a word near max characters. */
export function oneLine(raw: string, max = 80): string {
  const line = String(raw ?? '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '';
  const first = /^(.{20,}?[.!?])\s/.exec(line)?.[1] ?? line;
  const s = first.replace(/[.\s]+$/, '');
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[,;:.\s]+$/, '')}...`;
}

/** What happens next on this item. crew: the contractor has something to do (a step to record or redo). */
export function nextStep(c: GateInput): { words: string; crew: boolean } {
  if (c.snag.lane === 'quick') {
    const rec = latestRecords(c.records).get(1);
    if (!rec || rec.witnessDecision === 'rejected') return { words: rec ? 'Take the after photo again' : 'Fix it and send the after photo', crew: true };
    return { words: 'Waiting for the site team to check it', crew: false };
  }
  if (c.plan?.status !== 'approved') return { words: 'Waiting for the repair plan to be approved', crew: false };
  const st = stageStatuses(c);
  const next = st.find((x) => x.status === 'open' || x.status === 'rejected');
  if (!next) return { words: 'Waiting for the site team to check the steps', crew: false };
  const name = next.step?.name ? `, ${next.step.name.charAt(0).toLowerCase()}${next.step.name.slice(1)}` : '';
  return { words: `${next.status === 'rejected' ? 'Redo step' : 'Step'} ${next.seq} of ${st.length}${name}`, crew: true };
}

/** On the list: items with a step for the crew, and items holding their money. The rest waits on the builder's side. */
export const onList = (next: { crew: boolean }, held?: number) => next.crew || (held ?? 0) > 0;

/** What changes the list: a new or gone item, a next step, a due date or held money. A link made on send does not. */
export const listSig = (items: ListItem[]) => JSON.stringify(items.map((i) => [i.issueKey, i.next, i.due ?? '', i.held ?? 0]));

/** The send that blocks this one: the same list already went out this site day. */
export const sentToday = (list: ContractorList | undefined, day: string, sig: string) => list?.sends.find((s) => s.day === day && s.sig === sig);

/** A held amount for the line, or nothing. */
export const heldWords = (i: Pick<ListItem, 'held' | 'currency' | 'heldWhy'>) => (!i.held || i.held <= 0 ? '' : i.heldWhy || `${money(i.held, i.currency)} is held until it is proven.`);

/** One item on one line, then its link. */
export function itemLine(i: ListItem, day: string, link?: string): string {
  const facts = [i.next, dueWords(i.due, day)].filter(Boolean).join(', ');
  const wrong = i.wrong.endsWith('...') ? i.wrong : `${i.wrong}.`;
  const held = heldWords(i);
  return `${i.issueKey}, ${i.unit}, ${i.room}: ${wrong} Next: ${facts}.${held ? ` ${held}` : ''}${link ? `\n${link}` : ''}`;
}

/** "due Dec 23", or "overdue since Nov 25" once the site day is past it. */
export const dueWords = (due: string | undefined, day: string) => (!due ? '' : due < day ? `overdue since ${shortDay(due)}` : `due ${shortDay(due)}`);

/** The whole message, exactly as the comment goes out. link: an item's portal request URL; listUrl: the list's own. */
export function listMessage(company: string, items: ListItem[], o: { day: string; link: (i: ListItem) => string | undefined; listUrl?: string }): string {
  const head = `${company}: ${items.length} open ${items.length === 1 ? 'item' : 'items'} as of ${shortDay(o.day)}. Open each link to record the steps; no Jira seat is needed.`;
  const body = items.map((i, n) => `${n + 1}. ${itemLine(i, o.day, o.link(i))}`);
  return [head, '', ...body, ...(o.listUrl ? ['', `This list: ${o.listUrl}`] : [])].join('\n');
}

export const LIST_CSV_HEADER = ['Punch item', 'Unit', 'Room', 'What is wrong', 'Next', 'Due', 'Held', 'Currency', 'Link'];

/** The list as CSV, one row per item. */
export function listCsv(items: ListItem[], link: (i: ListItem) => string | undefined): string {
  const rows = items.map((i) => [i.issueKey, i.unit, i.room, i.wrong, i.next, i.due ?? '', i.held ?? '', i.held ? i.currency ?? 'USD' : '', link(i) ?? '']);
  return [LIST_CSV_HEADER, ...rows].map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** The history line: "Sent Dec 17 by Dana Lee" (the latest), and how many times before. */
export function sentLine(list: ContractorList | undefined, nameOf: (actor: string) => string): string | undefined {
  const last = list?.sends.at(-1);
  if (!last) return undefined;
  const before = list!.sends.length - 1;
  return `Sent ${shortDay(last.day)} by ${nameOf(last.by)}, ${last.count} ${last.count === 1 ? 'item' : 'items'}${before ? `. Sent ${before} ${before === 1 ? 'time' : 'times'} before` : ''}`;
}
