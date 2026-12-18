// The portal's words and numbers (PortalStep, TenantHome): pure, no React, so tests/uiPortal.test.ts reads them in node.

/** "DemoDev MS-WP-03 Bathroom waterproofing repair, step 6" as the chip the panel shows: "MS-WP-03, step 6". */
export const citeShort = (c: string) => {
  const m = /([A-Z]{2}-[A-Z]{2}-\d+).*, step (\w+)$/.exec(c);
  return m ? `${m[1]}, step ${m[2]}` : c;
};

/** Who hears about a recorded step, in one line. The server's name wins when it sends one; else the role does. */
export function recordedLine(status: string, claim?: string, notified?: string): string {
  if (status === 'headcount_pending') return 'Someone on site confirms the crew next.';
  if (claim) return `${notified ?? 'The engineer'} was told to check your claim.`;
  if (status === 'witness_pending') return `${notified ?? 'The site engineer'} was told to check it.`;
  return 'It counts as proven.';
}

/**
 * Why the item cannot close yet, from the counts the server sent: the steps with no proof and the first one's
 * citation. Null once every step is proven or before the plan is approved. The gate itself stays on the server.
 */
export function closeRefusal(v: { issueKey: string; done: number; total: number; planApproved: boolean; next: { seq: number; citation?: string; evidence?: string } | null }) {
  const missing = v.total - v.done;
  if (!v.planApproved || missing <= 0 || v.total <= 1) return null;
  return {
    missing,
    sentence: `Can't close ${v.issueKey} yet. ${missing} step${missing === 1 ? ' has' : 's have'} no proof.`,
    cite: v.next?.citation ? citeShort(v.next.citation) : v.next ? `Step ${v.next.seq}` : undefined,
    needs: v.next?.evidence ? `needs ${/^photo\b/i.test(v.next.evidence) ? 'a p' : v.next.evidence.charAt(0).toLowerCase()}${v.next.evidence.slice(1)}` : 'needs a photo',
  };
}

/** The folded extras' one line: "Door code, crew 2, membrane". Names only what this step asks for. */
export function moreSummary(p: { door: boolean; crew?: string; crewMax?: number; material?: string }): string {
  const parts = [p.door ? 'door code' : '', p.crewMax !== undefined ? `crew ${p.crew || 'not set'}` : '', p.material ? p.material.toLowerCase() : ''].filter(Boolean);
  const s = parts.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** How much one tap on the reading stepper moves: tenths for small limits (0.5 psi), whole units otherwise. */
export const readingStep = (limit?: { value: number } | null) => (limit && limit.value < 10 ? 0.1 : 1);

/** One tap on the reading stepper: never below zero, no float noise ("0.30000000000000004" reads "0.3"). */
export const nudgeReading = (value: string, by: number) => {
  const n = value === '' || !Number.isFinite(Number(value)) ? 0 : Number(value);
  return String(Math.max(0, Number((n + by).toFixed(2))));
};
