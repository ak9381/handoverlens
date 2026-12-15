// Severity of a punch item and the phone walk's row fields (docs/photo-look-contract.md section 9). Pure, no Forge imports.
// Severity is a person's call: the phone's inspector or QA at triage. Cosmetic only suggests the quick-fix lane; QA confirms.
import { isHazard } from './hazard';

export type Severity = 'cosmetic' | 'standard' | 'urgent';
export const SEVERITIES: Severity[] = ['cosmetic', 'standard', 'urgent'];
export const SEVERITY_WORDS: Record<Severity, string> = { cosmetic: 'Cosmetic', standard: 'Standard', urgent: 'Urgent' };

export const parseSeverity = (x: unknown): Severity | undefined => (SEVERITIES.includes(x as Severity) ? (x as Severity) : undefined);

type Item = { severity?: Severity; urgent?: boolean; rawText?: string };

/** What the filters count it as: urgent or a hazard is Urgent whatever was picked; nothing picked is Standard. */
export function severityOf(s: Item): Severity {
  if (s.urgent || (s.rawText && isHazard(s.rawText))) return 'urgent';
  return s.severity ?? 'standard';
}

/** Cosmetic on the full procedure, before any work: the quick fix is suggested. Never applied without QA. */
export function suggestsQuickFix(s: Item & { lane?: string; state: string }): boolean {
  return s.severity === 'cosmetic' && severityOf(s) === 'cosmetic' && s.lane !== 'quick' && s.state === 'raised';
}

/** A walk row on the phone: draft until Send, then sent, or withdrawn when the inspector took it out in review. */
export type WalkState = 'draft' | 'sent' | 'withdrawn';
export type WalkRow = { id: string; row: string; n: number; state: WalkState };
const ID = /^[a-z0-9]{8,32}$/;

/** The capture property's walk field, or undefined when it is missing or malformed (then it is a single capture). */
export function parseWalk(x: unknown): WalkRow | undefined {
  const w = x as Partial<WalkRow> | undefined;
  if (!w || typeof w !== 'object') return undefined;
  if (!ID.test(String(w.id)) || !ID.test(String(w.row))) return undefined;
  if (!Number.isInteger(w.n) || (w.n as number) < 1) return undefined;
  if (w.state !== 'draft' && w.state !== 'sent' && w.state !== 'withdrawn') return undefined;
  return { id: String(w.id), row: String(w.row), n: w.n as number, state: w.state };
}

export const WITHDRAWN_LABEL = 'handoverlens-withdrawn';
/** The phone's capture property on the Jira issue (unit, room, words, point, severity, walk). */
export const CAPTURE_PROPERTY = 'handoverlens.capture';
