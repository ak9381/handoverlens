// Daily crew muster: the developer's site engineer counts the contractor's crew on site, once per work order per day.
// It is evidence the contractor does not type. Labour on the bill check comes from it: for each work order and day,
// person-days certified = the lower of the crew claimed on that day's steps and the headcount seen on site.
// Pure, no Forge imports.
import type { BillRow } from './bill';
import { COUNTRY_CODE_MESSAGE, hasCountryCode, normalisePhone } from './phone';
import { evidenceLine, evidenceViews, type EvidenceView, type LaborEvidence } from './laborEvidence';

/** An earlier count. evidenceIds and reason: that count came from an accepted crew evidence review (src/core/laborEvidence.ts). */
export type MusterEdit = { headcount: number; names?: string[]; by: string; at: string; evidenceIds?: string[]; reason?: string };

export type Muster = {
  /** `${woId}#${day}`: one per work order per day. */
  key: string;
  woId: string;
  /** The site's own date (YYYY-MM-DD in the rules' time zone), from the server clock. */
  day: string;
  headcount: number;
  names?: string[];
  photoKey?: string;
  recordedBy: string;
  /** Server time of the latest save. */
  recordedAt: string;
  /** Earlier saves the same day, oldest first: an edit never loses what was there. */
  edits?: MusterEdit[];
  /** The count was raised by QA on the contractor's crew evidence: which submission and why. */
  evidenceIds?: string[];
  reason?: string;
  /** The contractor's crew evidence for this day and QA's review of each. */
  evidence?: LaborEvidence[];
};

export const MUSTER_CAP = 500;
export const musterKey = (woId: string, day: string) => `${woId}#${day}`;

/** The calendar date at the site for an ISO time: "2026-12-08". */
export function siteDay(iso: string, timeZone = 'UTC'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** Checks what the engineer typed: a whole headcount (0 allowed: nobody came) and optional names. */
export function checkMuster(p: { headcount?: unknown; names?: unknown }): { ok: true; headcount: number; names?: string[] } | { ok: false; message: string } {
  const raw = p?.headcount;
  const n = Number(raw);
  if (raw === undefined || raw === null || raw === '' || !Number.isInteger(n) || n < 0) return { ok: false, message: 'Enter the crew you counted on site as a whole number (0 or more).' };
  if (n > MUSTER_CAP) return { ok: false, message: `That headcount looks wrong. Enter at most ${MUSTER_CAP}.` };
  const list = Array.isArray(p.names) ? p.names : typeof p.names === 'string' ? p.names.split(/[,\n]/) : [];
  const names = list.map((x) => String(x ?? '').trim().slice(0, 40)).filter(Boolean).slice(0, MUSTER_CAP);
  if (names.length > n) return { ok: false, message: `You listed ${names.length} names for a headcount of ${n}.` };
  return { ok: true, headcount: n, ...(names.length ? { names } : {}) };
}

export type RosterEntry = { name: string; phone?: string };
export const ROSTER_CAP = 100;

/** New roster entries the site engineer typed: a name (up to 40 letters) and an optional phone with its country code. */
export function checkRosterAdd(raw: unknown): { ok: true; add: RosterEntry[] } | { ok: false; message: string } {
  const list = Array.isArray(raw) ? (raw as { name?: unknown; phone?: unknown }[]).slice(0, ROSTER_CAP) : [];
  const add: RosterEntry[] = [];
  for (const x of list) {
    const name = String(x?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!name) continue;
    const typed = String(x?.phone ?? '').trim();
    if (typed && !hasCountryCode(typed) && /\d/.test(typed)) return { ok: false, message: COUNTRY_CODE_MESSAGE };
    const phone = typed ? normalisePhone(typed) : '';
    if (typed && !phone) return { ok: false, message: `The phone for ${name} looks wrong. Use digits, for example +1 555 0100.` };
    add.push({ name, ...(phone ? { phone } : {}) });
  }
  return { ok: true, add };
}

/** The roster with new entries and any ticked names not on it yet (a name counts once, any case). */
export function mergeRoster(roster: RosterEntry[] = [], add: RosterEntry[] = [], names: string[] = []): RosterEntry[] {
  const out = roster.map((r) => ({ ...r }));
  const entries: RosterEntry[] = [...add, ...names.map((name) => ({ name }))];
  for (const e of entries) {
    const have = out.find((r) => r.name.toLowerCase() === e.name.toLowerCase());
    if (!have) out.push(e);
    else if (e.phone) have.phone = e.phone;
  }
  return out.slice(0, ROSTER_CAP);
}

/** One work order's labour on one day. Person-days, never money (the bill prices it). */
export type LabourDay = {
  day: string;
  steps: { issueKey: string; seq: number }[];
  /** Crew claimed across the day's steps. */
  claimed: number;
  /** What the procedure allows across those steps (absent when a step has no allowance). */
  allowed?: number;
  /** Headcount on the muster; absent when nobody recorded one. */
  seen?: number;
  /** How many of those the site engineer named (ticked on the roster). */
  named?: number;
  /** Person-days the engineer can certify: within what was seen on site and within the allowance (or accepted). */
  certified: number;
  /** Claimed beyond the headcount seen on site. */
  notSeen: number;
  /** Seen on site but over the procedure allowance and not accepted by an engineer. */
  overAllowance: number;
  /** Steps that day but no muster: nothing is certified, and it says so. */
  noMuster: boolean;
  /** The muster's crew photo (a stored photo key), when the site engineer took one. */
  musterPhoto?: string;
  claimedAmount?: number;
  certifiedAmount?: number;
  withheldAmount?: number;
  noRate?: string;
  /** Workers not seen on site, priced at the labor rate: what the rule withholds for them. */
  notSeenAmount?: number;
  /** The contractor's crew evidence for the day and QA's reviews, oldest first. */
  evidence?: EvidenceView[];
  /** The evidence trail in one sentence (what is missing, waiting, rejected or accepted), for the bill and Rovo. */
  evidenceLine?: string;
};

/**
 * Labour per day from the step rows (each carries the site day it was recorded) and the musters.
 * claimed = sum of crew on the day's steps; on site = min(claimed, headcount); certified = min(accepted, on site),
 * where accepted is each step's crew within its allowance (all of it once an engineer accepted the extra).
 */
export function labourDays(rows: BillRow[], musters: Muster[]): LabourDay[] {
  const byDay = new Map<string, BillRow[]>();
  for (const r of rows) if (r.crewClaimed !== undefined) byDay.set(r.day ?? r.recordedAt.slice(0, 10), [...(byDay.get(r.day ?? r.recordedAt.slice(0, 10)) ?? []), r]);
  const seenOn = new Map(musters.map((m) => [m.day, m.headcount]));
  const photoOn = new Map(musters.filter((m) => m.photoKey).map((m) => [m.day, m.photoKey!]));
  const namedOn = new Map(musters.filter((m) => m.names?.length).map((m) => [m.day, m.names!.length]));
  const evidenceOn = new Map(musters.filter((m) => m.evidence?.length).map((m) => [m.day, evidenceViews(m.evidence)]));
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => {
      const claimed = list.reduce((n, r) => n + (r.crewClaimed ?? 0), 0);
      const accepted = list.reduce((n, r) => n + (r.crewAccepted ?? 0), 0);
      const steps = list.map((r) => ({ issueKey: r.issueKey, seq: r.seq }));
      const allowed = list.every((r) => r.crewAllowed !== undefined) ? { allowed: list.reduce((n, r) => n + (r.crewAllowed ?? 0), 0) } : {};
      const seen = seenOn.get(day);
      if (seen === undefined) return { day, steps, claimed, ...allowed, certified: 0, notSeen: 0, overAllowance: 0, noMuster: true };
      const onSite = Math.min(claimed, seen);
      const certified = Math.min(accepted, onSite);
      const photo = photoOn.get(day);
      const named = namedOn.get(day);
      const evidence = evidenceOn.get(day);
      const notSeen = claimed - onSite;
      const line = notSeen || evidence ? evidenceLine({ day, notSeen, evidence }) : '';
      return { day, steps, claimed, ...allowed, seen, ...(named ? { named } : {}), certified, notSeen, overAllowance: onSite - certified, noMuster: false, ...(photo ? { musterPhoto: photo } : {}), ...(evidence ? { evidence } : {}), ...(line ? { evidenceLine: line } : {}) };
    });
}

/** "claimed 5, seen on site 3, 3 named, procedure allows 2" for one day. */
export function labourDayLine(d: LabourDay): string {
  const allows = d.allowed !== undefined ? `, procedure allows ${d.allowed}` : '';
  if (d.noMuster) return `claimed ${d.claimed}, no headcount${allows}`;
  return `claimed ${d.claimed}, seen on site ${d.seen}${d.named ? `, ${d.named} named` : ''}${allows}`;
}

/** Why some of a day's claimed person-days are not certified, or '' when all are. */
export function labourDayWhy(d: LabourDay): string {
  if (d.noMuster) return 'no headcount that day, not certified';
  return [d.notSeen ? `${d.notSeen} not seen on site` : '', d.overAllowance ? `${d.overAllowance} over allowance not accepted` : ''].filter(Boolean).join('; ');
}
