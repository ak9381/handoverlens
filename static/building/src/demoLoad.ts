// Loading, resetting and bringing back the demo, in parts. Forge stops every call at 25 s, and on a brand new site the
// Jira project, Confluence space, portal and 27 issues together take longer, so the page asks for one part at a time
// and says which part it is on. Every part is safe to run again: a press after a failure picks up where it stopped.
// No imports, so the tests drive the same loop against the real service (run is the Forge bridge's invoke in the app).

type Res<T> = { ok: true; data: T } | { ok: false; error: { message: string } };
export type Run = (name: string, payload: any) => Promise<Res<any>>;
type Step = { ok: boolean; label: string; detail: string };
/** The setup step that puts the proof check on Done: the demo never opens while it failed (Start says what to do). */
export const DONE_CHECK = 'Validator on Done';
type SetupPart = { steps?: Step[]; next?: string; chainsPending?: boolean; addFrom?: number; wowIssueKey?: string; progress?: { done: number; total: number } };

/** What the screen says while each part runs (the server's setupDemoDev phases). */
const PART_TEXT: Record<string, string> = {
  project: 'Creating the Jira project',
  space: 'Creating the Confluence space',
  workflow: 'Putting the proof check on Done',
  portal: 'Setting up the contractor portal',
  data: 'Writing the repair procedures',
  issues: 'Creating the punch items',
  book: 'Writing the property book',
  phone: 'Publishing the units for the phone app',
};

/** Where a reset that failed part way stopped (and for which addFrom), so the next press carries on there. */
let resumeAt: { addFrom?: number; from: number } | null = null;

/**
 * Builds or resets the demo's punch items in batches of up to 7 (the server builds 5 at a time side by side and stops
 * a batch early by its time budget), so no single call hits Forge's 25-second limit.
 * Calls onProgress with (done, total) after each batch. Returns an error message, or null when finished.
 * A failed batch is tried once more at once; if it fails again, the next press starts at that batch, not at 0.
 * addFrom: setup added seed items past this index; build only those, so the items already here keep their state.
 * onRemoved: how many items deleted in Jira the reset forgot (the first part sweeps them), when there were any.
 */
export async function resetInBatches(run: Run, onProgress?: (done: number, total: number) => void, addFrom?: number, onRemoved?: (n: number) => void): Promise<string | null> {
  let from = resumeAt && resumeAt.addFrom === addFrom ? resumeAt.from : addFrom ?? 0;
  const once = () => run('resetDemo', { from, count: 7, ...(addFrom !== undefined ? { add: true } : {}) }).catch((e): Res<any> => ({ ok: false, error: { message: String(e) } }));
  // The server trims a batch that would run long, so allow a call per item and one for the bills and the book.
  for (let guard = 0; guard < 40; guard++) {
    let r = await once();
    if (!r.ok) r = await once();
    if (!r.ok) {
      resumeAt = { addFrom, from };
      return r.error.message;
    }
    if (r.data.removedDeleted) onRemoved?.(r.data.removedDeleted);
    // The demo items here now: one deleted in Jira is not counted (done is how many of them are back so far).
    const total = r.data.total ?? 27;
    onProgress?.(r.data.done ?? Math.min(total, r.data.next ?? total), total);
    if (r.data.next === undefined) {
      resumeAt = null;
      return null;
    }
    from = r.data.next;
  }
  resumeAt = { addFrom, from };
  return 'Reset did not finish. Press it again.';
}

/**
 * Every setup part in turn (resolver: setupDemoDev for the demo, setupWorkspace for an own property), one call each.
 * Stops at the first call that fails or a demo that cannot load; the next press runs the parts again from the start,
 * and parts already done take a moment.
 */
export async function setupInParts(run: Run, resolver: string, onProgress: (text: string) => void, payload: Record<string, unknown> = {}): Promise<{ error?: string; steps: Step[]; chainsPending: boolean; addFrom?: number; wowIssueKey?: string }> {
  const steps: Step[] = [];
  let part: string | undefined = 'project';
  let prev: string | undefined;
  let chainsPending = false;
  let addFrom: number | undefined;
  let wowIssueKey: string | undefined;
  for (let guard = 0; part && guard < 30; guard++) {
    // A part that runs again (the issues, a batch a call) keeps its count on screen instead of its name.
    if (part !== prev) onProgress(PART_TEXT[part] ?? 'Setting up');
    prev = part;
    const r: Res<SetupPart> = await run(resolver, { ...payload, phase: part, deferChains: true });
    if (!r.ok) return { error: r.error.message, steps, chainsPending };
    steps.push(...(r.data.steps ?? []));
    const bad = r.data.steps?.find((x) => !x.ok && x.label === 'Demo data');
    if (bad) return { error: bad.detail, steps, chainsPending };
    if (r.data.progress) onProgress(`Creating ${r.data.progress.total} punch items: ${r.data.progress.done} of ${r.data.progress.total}`);
    chainsPending ||= !!r.data.chainsPending;
    addFrom = r.data.addFrom ?? addFrom;
    wowIssueKey = r.data.wowIssueKey ?? wowIssueKey;
    part = r.data.next;
  }
  if (part) return { error: 'Setup did not finish. Press it again: it carries on where it stopped.', steps, chainsPending };
  return { steps, chainsPending, addFrom, wowIssueKey };
}

/** Try the demo: every setup part, then the fix chains in batches. Returns an error message, or the steps. */
export async function loadDemo(run: Run, onProgress: (text: string) => void, payload: Record<string, unknown> = {}): Promise<{ error?: string; steps: Step[]; wowIssueKey?: string }> {
  const r = await setupInParts(run, 'setupDemoDev', onProgress, payload);
  if (r.error || !r.chainsPending) return r;
  const e = await resetInBatches(run, (d, t) => onProgress(`Building the fix chains: ${d} of ${t}`), r.addFrom);
  return e ? { error: e, steps: r.steps } : r;
}

/** Forgets the own property (its Jira issues stay) and loads the demo again on the same HL issues. Returns an error or null. */
export async function bringBack(run: Run, propertyName: string, onProgress: (text: string) => void): Promise<string | null> {
  onProgress(`Forgetting ${propertyName}`);
  const c = await run('clearProperty', { confirmName: propertyName });
  if (!c.ok) return c.error.message;
  return (await loadDemo(run, onProgress)).error ?? null;
}
