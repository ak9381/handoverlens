// Chain Auditor: the logic of SmartSnagFix's assignable agent, with no network and no secrets (unit tested).
// The gate decides; this only words the answer, by fixed rules. No model is called.

export type GateSnapshot = {
  allowed: boolean;
  headline: string;
  missing: { code: string; step: number | null; name: string | null; why: string; citation: { page: string; step: number; url: string } | null }[];
  waitingOn: string;
  /** Claims over the procedure's allowance. Missing on snapshots written before claims existed. */
  claims?: SnapshotClaim[];
  chainVersion: number;
  updatedAt: string;
  /** The item on the SmartSnagFix tower (written since 21 Dec); the answer ends on it. */
  towerUrl?: string;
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
 * "Step 6: claimed 5 crew, allowance 2, accepted by QA" or ", waiting on QA". An engineer decides, never this agent.
 * No engineer's note: the snapshot carries none, and older snapshots that did are never printed.
 */
export function claimLine(c: SnapshotClaim): string {
  const by = c.by ?? 'an engineer';
  const what = c.status === 'waiting' ? 'waiting on QA' : `${c.status === 'accepted' ? 'accepted' : 'sent back'} by ${by}`;
  return `Step ${c.step}: ${c.claimed}, ${what}${cite(c.citation)}`;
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
  const tower = s.towerUrl && /^https:\/\//.test(s.towerUrl) ? s.towerUrl : undefined;
  // A missing step opens on the tower at that step (the item's link plus step=, which the tower reads).
  const atStep = (n: number) => {
    if (!tower) return '';
    const u = new URL(tower);
    u.searchParams.set('step', String(n));
    return ` [Step ${n} on the tower](${u.toString()})`;
  };
  const lines = [`**${s.headline}**`];
  if (!s.allowed) {
    for (const m of s.missing.slice(0, 12)) {
      const what = m.step ? `Step ${m.step}${m.name ? ` ${m.name}` : ''}` : 'Chain';
      lines.push(`- ${what}: ${m.why}${m.citation ? ` ([${m.citation.page}, step ${m.citation.step}](${m.citation.url}))` : ''}${m.step ? atStep(m.step) : ''}`);
    }
    if (s.missing.length > 12) lines.push(`- and ${s.missing.length - 12} more in the SmartSnagFix panel.`);
    lines.push(`Waiting on: ${s.waitingOn}.`);
  }
  const claims = s.claims ?? [];
  if (claims.length) lines.push('Crew and material claims over the allowance (an engineer decides each one):', ...claims.map((c) => `- ${claimLine(c)}`));
  lines.push(`I can't close, sign or skip anything. Based on the SmartSnagFix snapshot from ${when} (chain version ${s.chainVersion}); Jira's own Done check is the final word on ${issueKey}.`);
  if (tower) lines.push(`[See ${issueKey} on the tower](${tower})`);
  return lines.join('\n');
}

/**
 * No gate snapshot on the issue: either it was made straight in Jira (not a punch item yet; Jira refuses Done until it
 * is brought in with the panel's button) or its panel was never opened. Says how to do each, by fixed words.
 */
export function noSnapshotAnswer(issueKey: string): string {
  return [
    `I can't see a SmartSnagFix snapshot for ${issueKey}.`,
    `If it was made straight in Jira, it is not a SmartSnagFix punch item yet and Jira refuses Done: open the SmartSnagFix panel on the work item and press Bring into SmartSnagFix (QA does this).`,
    'If it is a punch item, open its SmartSnagFix panel once, or ask a Jira admin to open SmartSnagFix setup.',
    "I can't close, sign or skip anything.",
  ].join('\n');
}

/** "Read the photo on HL-61", "what does the picture show": the Auditor answers from the stored photo read. */
export const wantsPhoto = (text: string) => /\b(read|show|describe|see|look at)\b[^.?!]{0,40}\b(photo|picture|image)s?\b|\b(photo|picture|image)s?\b[^.?!]{0,30}\bshows?\b|\bphoto read\b/i.test(text);

/** The stored photo read (handoverlens.look), as the Forge trigger wrote it. Only the fields the answer uses. */
export type StoredLook = { round?: number; seen?: string; trade?: string; hazard?: boolean; question?: string | null; answers?: { q: string; a: string }[]; status?: string; model?: string; at?: string };

const TRADE_WORDS: Record<string, string> = {
  roofer: 'a roofer', plumber: 'a licensed plumber', electrician: 'a licensed electrician', hvac: 'a licensed HVAC contractor', 'general-contractor': 'a general contractor',
  'drywall-painter': 'drywall and painting work', 'mold-water': 'a licensed mold and water damage specialist', 'structural-engineer': 'a licensed structural engineer',
};

/** The photo read in fixed words. The Auditor never sees the image: it quotes what the photo read stored. */
export function lookAnswer(issueKey: string, l: StoredLook | undefined): string {
  const tail = "Read by Google's open Gemma 4 model on Cloudflare Workers AI when the photo was sent; I did not see the image. A suggestion: QA confirms the trade at triage.";
  if (!l || !l.status) return [`${issueKey} has no photo read. Only phone captures with a photo are read.`, "I can't close, sign or skip anything."].join('\n');
  if (l.status === 'pending' && !l.seen) return `The photo on ${issueKey} is being read now. Ask me again in a few seconds.`;
  if (!l.seen) return `The photo on ${issueKey} could not be read. The item itself is saved; QA triages it from the words.`;
  const lines = [`**Photo read on ${issueKey} (a suggestion)**`, `- Seen: ${l.seen}`];
  if (l.trade && TRADE_WORDS[l.trade]) lines.push(`- Trade: this needs ${TRADE_WORDS[l.trade]}.`);
  if (l.hazard) lines.push('- Make it safe first: the read saw a hazard now.');
  for (const x of l.answers ?? []) lines.push(`- Asked: ${x.q} Answered: ${x.a}`);
  if (l.question && l.status === 'ready') lines.push(`- Open question: ${l.question}`);
  if (l.status === 'pending') lines.push('- A newer round is being read now.');
  lines.push(tail);
  return lines.join('\n');
}

/** Hard daily spend cap for the paid room scan model (Room in 3D). */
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
