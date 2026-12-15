// handoverlens.status: one status word per punch item for the phones' My reports (manifest hl-status-index). Account
// ids, codes and an ISO time only: anyone who can browse the issue reads it, the same rule as handoverlens.waiting.
import type { Snag } from './types';
import { DONE_STATES, statusWord } from './state';

export const STATUS_PROP = 'handoverlens.status';
/** Keys, not display words: each phone maps them to its own words (Open, Being fixed, Ready to sign, Proven, Came back, No defect). */
export type StatusWord = 'open' | 'fixing' | 'ready' | 'proven' | 'came_back' | 'no_defect';
const KEY: Record<string, StatusWord> = { Open: 'open', 'Being fixed': 'fixing', 'Ready to sign': 'ready', Proven: 'proven', 'No defect': 'no_defect' };
export type StatusProp = {
  word: StatusWord;
  /** The person who raised it (an Atlassian account id); left out for an owner, a seeded person or WhatsApp. */
  raisedBy?: string;
  unitId: string;
  room: string;
  comebackOf?: string;
  cameBackAs?: string;
  /** Closed at triage as the same defect: the word is that item's word, so the reporter follows the one repair. */
  sameAs?: string;
  /** Moved out of Done in plain Jira: QA is asked to re-check it ("Came back?" on the phone). */
  reopenedInJira?: true;
  updatedAt: string;
};

/** The word for one item: a done item with a comeback came back; everything else is the panel's own word. */
export function statusWordOf(snag: Snag, cameBackAs?: string): StatusWord {
  if (cameBackAs && DONE_STATES.includes(snag.state)) return 'came_back';
  return KEY[statusWord(snag.state)];
}

/** raisedBy: the account behind the raiser's actor id, when it is one (the caller strips the demo role suffix). */
export function statusProp(snag: Snag, p: { raisedBy?: string; cameBackAs?: string; same?: { key: string; word: StatusWord }; now: string }): StatusProp {
  return {
    word: p.same?.word ?? statusWordOf(snag, p.cameBackAs),
    ...(p.raisedBy ? { raisedBy: p.raisedBy } : {}),
    unitId: snag.unitId,
    room: snag.room,
    ...(snag.comebackOf ? { comebackOf: snag.comebackOf } : {}),
    ...(p.cameBackAs ? { cameBackAs: p.cameBackAs } : {}),
    ...(p.same ? { sameAs: p.same.key } : {}),
    ...(snag.reopenedInJira ? { reopenedInJira: true as const } : {}),
    updatedAt: p.now,
  };
}

/** The phones' one JQL for My reports (document it; Jira answers it with the person's own browse permission). */
export const MY_REPORTS_JQL = (projectKey: string) => `project = "${projectKey}" AND ssfRaisedBy = currentUser() ORDER BY updated DESC`;

const LOZENGE: Record<StatusWord, string> = { open: 'new', fixing: 'inprogress', ready: 'moved', proven: 'success', came_back: 'removed', no_defect: 'default' };
const LABEL: Record<StatusWord, string> = { open: 'Open', fixing: 'Being fixed', ready: 'Ready to sign', proven: 'Proven', came_back: 'Came back', no_defect: 'No defect' };
/** jira:issueContext dynamicProperties: the item's word as a lozenge beside the collapsed SmartSnagFix entry; none on a non-punch item. */
export function contextStatus(snag: Snag | undefined) {
  if (!snag) return {};
  const w = statusWordOf(snag, snag.cameBackAs);
  return { status: { type: 'lozenge', value: { label: LABEL[w], type: LOZENGE[w] } } };
}
