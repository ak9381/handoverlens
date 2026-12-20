// The procedure keeper: keeps each Confluence procedure page honest about the field. From the comebacks the rules
// grouped (core/comebacks), it decides the page's status lozenge and the one comment it leaves on a failing step.
// Fixed rules, no model: a person still approves any change to the procedure itself.
import { COMMON_AT, WINDOW_DAYS } from './comebacks';

export type KeeperStatus = 'proven' | 'review' | 'unused';

/** Confluence content state names and colors (the lozenge at the top of the page). Names stay under 20 characters. */
export const KEEPER_STATE: Record<Exclude<KeeperStatus, 'unused'>, { name: string; color: string }> = {
  proven: { name: 'Proven in the field', color: '#2F6B45' },
  review: { name: 'Needs review', color: '#B3261E' },
};

export type KeeperInput = {
  procedureId: string;
  version: number;
  items: number;
  done: number;
  /** Step groups from the comeback rules: one per failed step. */
  groups: { stepNo: number; stepName: string; common: boolean; keys: string[] }[];
  /** A change to this procedure waiting on the approver. */
  pendingChange: boolean;
};

export type KeeperVerdict = {
  status: KeeperStatus;
  /** The comment for the page's footer, or null when the page needs none. Plain words, one paragraph. */
  comment: string | null;
  /** What the page property records, for CQL and the Page Properties Report. */
  property: { status: KeeperStatus; items: number; done: number; failingSteps: number[]; checkedVersion: number };
};

/** The keeper's call for one procedure page. */
export function keeperVerdict(p: KeeperInput): KeeperVerdict {
  const failing = p.groups.filter((g) => g.common);
  const status: KeeperStatus = !p.items ? 'unused' : failing.length ? 'review' : 'proven';
  const comment = failing.length
    ? failing
        .map((g) => `Step ${g.stepNo} ${g.stepName} failed on ${g.keys.join(', ')}: ${g.keys.length} comebacks in ${WINDOW_DAYS} days, the rule is ${COMMON_AT}.`)
        .join(' ') + (p.pendingChange ? ' A change is proposed and waits on the approver in SmartSnagFix.' : ' The approver can propose a change in SmartSnagFix.')
    : null;
  return { status, comment, property: { status, items: p.items, done: p.done, failingSteps: failing.map((g) => g.stepNo), checkedVersion: p.version } };
}
