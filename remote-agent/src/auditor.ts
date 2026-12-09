// Chain Auditor: the logic of SmartSnagFix's assignable agent, with no network and no secrets (unit tested).
// The gate decides; this only words the answer. A model may reword it, but its text is used only if it keeps
// the exact headline and every citation link. Otherwise the plain answer goes out.

export type GateSnapshot = {
  allowed: boolean;
  headline: string;
  missing: { code: string; step: number | null; name: string | null; why: string; citation: { page: string; step: number; url: string } | null }[];
  waitingOn: string;
  /** Claims over the procedure's allowance. Missing on snapshots written before claims existed. */
  claims?: SnapshotClaim[];
  chainVersion: number;
  updatedAt: string;
};

export type SnapshotClaim = {
  step: number;
  claimed: string;
  status: 'waiting' | 'accepted' | 'sent_back';
  by: string | null;
  citation: { page: string; step: number; url: string } | null;
};

const cite = (c: { page: string; step: number; url: string } | null) => (c ? ` ([${c.page}, step ${c.step}](${c.url}))` : '');

/**
 * "Step 6: claimed 5 crew, allowance 2 · accepted by QA" or "· waiting on QA". An engineer decides, never this agent.
 * No engineer's note: the snapshot carries none, and older snapshots that did are never printed.
 */
export function claimLine(c: SnapshotClaim): string {
  const by = c.by ?? 'an engineer';
  const what = c.status === 'waiting' ? 'waiting on QA' : `${c.status === 'accepted' ? 'accepted' : 'sent back'} by ${by}`;
  return `Step ${c.step}: ${c.claimed} · ${what}${cite(c.citation)}`;
}

export type Invocation = { issueKey?: string; invocationType?: string; text: string };

const KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/;

/** Reads the issue key from Jira's data part (assignment, mention), or from the chat text. */
export function readInvocation(params: unknown): Invocation {
  const parts = ((params as { message?: { parts?: unknown[] } })?.message?.parts ?? []) as { text?: string; data?: Record<string, unknown> }[];
  const text = parts.map((p) => p.text ?? '').join('\n');
  const data = parts.find((p) => p.data)?.data ?? {};
  const issue = (data.issue ?? (data.invocationContext as Record<string, unknown> | undefined)?.issue) as { fields?: { key?: string } } | undefined;
  const fromData = issue?.fields?.key;
  return { issueKey: fromData ?? KEY.exec(text)?.[1], invocationType: data.invocationType as string | undefined, text };
}

/** The deterministic answer. Always correct to send. */
export function plainAnswer(issueKey: string, s: GateSnapshot): string {
  const when = new Date(s.updatedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const lines = [`**${s.headline}**`];
  if (!s.allowed) {
    for (const m of s.missing.slice(0, 12)) {
      const what = m.step ? `Step ${m.step}${m.name ? ` ${m.name}` : ''}` : 'Chain';
      lines.push(`- ${what}: ${m.why}${m.citation ? ` ([${m.citation.page}, step ${m.citation.step}](${m.citation.url}))` : ''}`);
    }
    if (s.missing.length > 12) lines.push(`- and ${s.missing.length - 12} more in the SmartSnagFix panel.`);
    lines.push(`Waiting on: ${s.waitingOn}.`);
  }
  const claims = s.claims ?? [];
  if (claims.length) lines.push('Crew and material claims over the allowance (an engineer decides each one):', ...claims.map((c) => `- ${claimLine(c)}`));
  lines.push(`I can't close, sign or skip anything. Based on the SmartSnagFix snapshot from ${when} (chain version ${s.chainVersion}); Jira's own Done check is the final word on ${issueKey}.`);
  return lines.join('\n');
}

/** The model's wording is used only if it keeps the headline and every citation link exactly. */
export function acceptRewrite(plain: string, s: GateSnapshot, rewrite: string | undefined): string {
  if (!rewrite) return plain;
  const urls = [...s.missing, ...(s.claims ?? [])].flatMap((m) => (m.citation ? [m.citation.url] : []));
  const claims = (s.claims ?? []).map((c) => c.claimed);
  const keeps = rewrite.includes(s.headline) && urls.every((u) => rewrite.includes(u)) && claims.every((c) => rewrite.includes(c)) && /final word/i.test(rewrite);
  const overclaims = /\b(i have|i've|i will|i'll) (closed|signed|approved|witnessed|skipped)\b/i.test(rewrite);
  return keeps && !overclaims && rewrite.length < 4000 ? rewrite : plain;
}

export const REWRITE_PROMPT =
  'Rewrite this SmartSnagFix gate report as a short, plain note to a construction site team. Keep the first bold line exactly. ' +
  'Keep every bullet, step number and every link exactly as written. Keep the last sentence exactly. Do not add steps, advice, ' +
  'dates or promises. You cannot close, sign, approve or skip anything; never say you did. No emojis.\n\n';

/** Hard daily spend cap. Cost is estimated from the token counts the provider returns. */
export type Spend = { day: string; usd: number; calls: number };
export function underCap(spend: Spend | undefined, today: string, capUsd: number, capCalls: number): boolean {
  if (!spend || spend.day !== today) return capUsd > 0 && capCalls > 0;
  return spend.usd < capUsd && spend.calls < capCalls;
}
export function addSpend(spend: Spend | undefined, today: string, usd: number): Spend {
  const base = spend && spend.day === today ? spend : { day: today, usd: 0, calls: 0 };
  return { day: today, usd: Math.round((base.usd + usd) * 1e6) / 1e6, calls: base.calls + 1 };
}

/** A2A 1.0 task carrying one agent message. */
export function task(id: string, contextId: string, state: 'TASK_STATE_COMPLETED' | 'TASK_STATE_FAILED' | 'TASK_STATE_INPUT_REQUIRED', text: string, now: string) {
  return {
    id,
    contextId,
    status: { state, message: { role: 'ROLE_AGENT', parts: [{ text, mediaType: 'text/markdown' }], messageId: `${id}-m`, taskId: id, contextId }, timestamp: now },
  };
}
