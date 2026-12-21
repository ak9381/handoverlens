// The item panel's first line: the next step and whose move it is, in one sentence, whoever is reading. The decision block
// (the decision, its evidence, the money held, the rule line and the one action) sits right under it; the rest of the
// panel folds behind one tap ("Steps and history"), so the panel fits one screen. The fold stays open for the browser
// tab once a person opens it.
import type { WaitingFor } from './ui';

type Decision = NonNullable<WaitingFor>['decision'];
const WHAT: Record<Decision, (step?: number) => string> = {
  triage: () => 'review the report',
  witness: (n) => `check the video of step ${n ?? ''}`.trim(),
  video: (n) => `record the video of step ${n ?? ''}`.trim(),
  claim: (n) => `check the claim on step ${n ?? ''}`.trim(),
  headcount: (n) => `count the crew on step ${n ?? ''}`.trim(),
  sign: () => 'sign and close',
  plan: () => 'approve the fix plan',
  record: (n) => (n ? `record step ${n}` : 'record the cause'),
  confirm: () => 'confirm the cause',
  dispute: () => 'settle who pays',
};
const WHO: Record<Decision, string> = { triage: 'The site engineer', witness: 'The site engineer', video: 'The contractor', claim: 'The site engineer', headcount: 'Someone on site', sign: 'The site engineer', plan: 'The approver', record: 'The contractor', confirm: 'The site engineer', dispute: 'The approver' };
const ROLE_WHO: Record<string, string> = { QA: 'The site engineer', contractor: 'The contractor', approver: 'The approver' };
const MY_ROLE: Record<string, string> = { qa: 'QA', contractor: 'contractor', approver: 'approver' };
/** "AquaSeal Contractors' move", "The site engineer's move". */
const move = (who: string) => `${who}${who.endsWith('s') ? "'" : "'s"} move`;

/**
 * The sentence. waits: the server's next decision (who may take it); waitingOn: the server's waiting line
 * ("contractor: record step 3; QA: check step 5"), read when no decision is named (no contractor yet, no plan yet).
 * carded: the decision card's own sentence is the first line, so this one says nothing ('').
 */
export function nextLine(a: { done: boolean; noDefect?: boolean; waits?: WaitingFor; waitingOn: string; role?: string; contractor?: string; carded?: boolean }): string {
  if (a.done) return a.noDefect ? 'Not a defect, so nothing is left to do.' : 'Proven and signed, so nothing is left to do.';
  const w = a.waits;
  if (w) {
    if (w.mine && a.carded) return '';
    const who = w.mine ? 'Your move' : move(w.decision === 'record' && a.contractor ? a.contractor : WHO[w.decision]);
    return `${who}: ${WHAT[w.decision](w.step)}.`;
  }
  const m = /^(\w+): ([^;]+)/.exec(a.waitingOn);
  if (!m) return 'Nothing to do right now.';
  const mine = !!a.role && MY_ROLE[a.role] === m[1];
  const who = mine ? 'Your move' : move(m[1] === 'contractor' && a.contractor ? a.contractor : ROLE_WHO[m[1]] ?? m[1]);
  return `${who}: ${m[2] === 'fix plan proposal' ? 'propose a fix plan' : m[2]}.`;
}

export function NextStep(p: Parameters<typeof nextLine>[0]) {
  const line = nextLine(p);
  return line ? <p className="hl-lead" data-testid="next-step">{line}</p> : null;
}

const KEY = 'hl-rest';
/** Whether the rest of the panel starts open: only when this browser tab opened it before. */
export function restWasOpen(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
export function keepRest(open: boolean) {
  try {
    if (open) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage off: the fold still works for this panel */
  }
}

/** The one tap to the rest of the panel. It sits under the decision block, so the rest opens right below it. */
export function RestToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="hl-btn subtle hl-rest-toggle" aria-expanded={open} data-testid="rest-toggle" onClick={onToggle}>
      {open ? 'Hide steps and history' : 'Steps and history'}
    </button>
  );
}
