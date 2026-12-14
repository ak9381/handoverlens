// Rules, not a model, decide which comebacks share a cause: the same procedure and the same failed step, often enough,
// recently enough. Rovo only reads the notes of a group these rules made and words the new step.

/** A group needs this many comebacks on one failed step to count as a common cause. */
export const COMMON_AT = 3;
/** Only comebacks raised in the last this many days count. */
export const WINDOW_DAYS = 90;

/** The step of the original item's procedure that QA marked as failed on a comeback. sample: AI sample photo (demo only). */
export type ComebackStep = { stepId: string; note: string; sample?: string; /** QA who marked it at triage, and when (absent on seeded ones). */ by?: string; at?: string };

/** A procedure change drafted from a group of comebacks. Approval writes the next Confluence version of the page. */
export type ProcedureChange = {
  id: string;
  pageId: string;
  procedureId: string;
  title: string;
  url: string;
  fromVersion: number;
  failedStepId: string;
  step: Omit<import('./types').Step, 'stepId' | 'stepNo'>;
  /** Rovo's reading of the comeback notes, kept apart from the rules' grouping. */
  reading: string;
  comebacks: string[];
  status: 'draft' | 'approved' | 'rejected';
  proposedBy: string;
  proposedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  toVersion?: number;
  stepNo?: number;
};

export type ComebackFact ={ issueKey: string; procedureId: string; stepId: string; raisedAt: string };
export type ComebackGroup<T extends ComebackFact> = { procedureId: string; stepId: string; items: T[]; common: boolean };

/** Groups by procedure and failed step within the window; biggest group first, items in the order given. */
export function groupComebacks<T extends ComebackFact>(items: T[], now: string): ComebackGroup<T>[] {
  const from = Date.parse(now) - WINDOW_DAYS * 86_400_000;
  const groups = new Map<string, ComebackGroup<T>>();
  for (const it of items) {
    if (!(Date.parse(it.raisedAt) >= from)) continue;
    const k = `${it.procedureId}|${it.stepId}`;
    const g = groups.get(k) ?? { procedureId: it.procedureId, stepId: it.stepId, items: [], common: false };
    g.items.push(it);
    groups.set(k, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, common: g.items.length >= COMMON_AT }))
    .sort((a, b) => a.procedureId.localeCompare(b.procedureId) || b.items.length - a.items.length || a.stepId.localeCompare(b.stepId));
}
