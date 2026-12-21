// One handler for avi:jira:commented:issue (Forge allows one per event in this app): the comment's words say which
// reader it is for. "SmartSnagFix answer: ..." is the photo read's next round (src/service/photoLook.ts); a comment
// with an SSF1 line is a crew's step or a resident's answer from the phone (src/service/phone.ts); Tally's reply
// (its fixed closing words) becomes Tally's hop on the Agents lens. Anything else,
// including the app's own replies, is ignored. Each reader reads the comment again and applies its own checks.
import { answerOf } from '../core/look';
import { parseBlock } from '../core/phoneBlock';
import type { Jira } from './ports';

export type CommentRoute = 'look' | 'phone' | 'tally' | 'ignored';

/** Tally's reply in Jira (remote-agent/src/auditor.ts plainAnswer and noSnapshotAnswer): its fixed closing words. */
const TALLY = /Jira's own Done check is the final word on [A-Z][A-Z0-9]+-\d+|^I can't see a SmartSnagFix snapshot for /m;

/** Which reader a comment belongs to, from its words only. */
export function commentRoute(text: string): CommentRoute {
  if (answerOf(text) !== undefined) return 'look';
  if (parseBlock(text) !== undefined) return 'phone';
  return TALLY.test(text) ? 'tally' : 'ignored';
}

type Readers = {
  jira: Pick<Jira, 'readComment'>;
  /** Absent when the photo read is turned off (PHOTO_LOOK=off). */
  look?: (issueKey: string, commentId: string) => Promise<unknown>;
  phone: (ev: { issueKey: string; commentId: string; atlassianId?: string }) => Promise<unknown>;
  /** Tally answered on the item: one hop on the Agents lens (display only). */
  tally?: (issueKey: string, text: string) => Promise<unknown>;
};

/** Reads the comment once to pick its reader, then hands it over. Returns the route taken. */
export async function routeComment(r: Readers, ev: { issueKey: string; commentId: string; atlassianId?: string }): Promise<CommentRoute> {
  const c = await r.jira.readComment(ev.issueKey, ev.commentId);
  const route = c ? commentRoute(c.text) : 'ignored';
  if (route === 'look' && r.look) await r.look(ev.issueKey, ev.commentId);
  else if (route === 'phone') await r.phone(ev);
  // Tally comments as an app account: a person (or an owner in the portal) who types its closing words logs no hop.
  const person = c?.authorType === 'atlassian' || c?.authorType === 'customer';
  if (route === 'tally' && (person || !r.tally)) return 'ignored';
  if (route === 'tally') await r.tally!(ev.issueKey, c!.text);
  return route === 'look' && !r.look ? 'ignored' : route;
}
