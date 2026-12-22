// Shared contract for the VP view, trail, thread and reviewer notify (Tracks A, B and C).
import type { CauseClass, PayerDraft, Role } from './types';
export type Cited = { n: number; text: string; sources: string[] };
export type HeldLine = { woId: string; billNo: string; label: string; lineNo: number; issueKey?: string; seq?: number; amount: number; hold: number; reasons: string[]; certified: boolean };
export type Opened = { kind: 'qa' | 'owner' | 'field' | 'comeback'; of?: string; by: string; at: string };
export type TrailCause = { cause: CauseClass | 'not_recorded'; status?: 'recorded' | 'confirmed' | 'returned'; causedByWo?: string; recordedBy?: string; confirmedBy?: string };
export type TrailItem = { issueKey: string; unitId: string; room: string; state: string; opened: Opened; cause: TrailCause; procedure?: { procedureId: string; version: string; proven: number; total: number }; failedStep?: { procedureId: string; version: string; stepNo: number; stepName: string; evidence?: string; photoOnly?: boolean; note: string; by?: string }; contractor: string; woId: string; crew: string[]; crewMax?: number; checkers: string[]; teams?: { checker: string[]; crew: string[]; same: boolean }; lines: HeldLine[]; held: number; payer?: { kind: PayerDraft['payerKind']; status: PayerDraft['status'] }; comebackOf?: string; comebacks: string[]; missingOriginal?: boolean };
export type Trail = { focus: string; items: TrailItem[]; held: Cited; currency: string };
/** evidence: the proof the step asks for, in the procedure's words ("Photo of the finished area"). */
export type StepGroup = { procedureId: string; stepNo: number; stepName: string; evidence?: string; /** No witness and no limit: the photo is the step's only proof. */ photoOnly?: boolean; keys: string[] };
export type CauseBucket = { cause: CauseClass | 'waiting' | 'not_recorded'; keys: string[] };
export type Rollup = { contractor: string; trade: string; woIds: string[]; items: Cited; closed: Cited; provenFirstTime: Cited; comebacks: Cited; byStep: StepGroup[]; causes: CauseBucket[]; held: Cited & { recommended: boolean }; payers: { kind: PayerDraft['payerKind']; status: PayerDraft['status']; keys: string[] }[]; /** The same contractor across buildings: its items and the comebacks against it, per building. */ buildings?: { building: string; items: string[]; comebacks: string[] }[] };
export type Discrepancy = { rule: 'comebacks_at_step' | 'held_grew' | 'first_time_dropped' | 'crew_above_headcount' | 'waiting_review'; text: string; sources: string[]; ask: string };
export type VpNumbers = { open: Cited; overdue: Cited; provenThisWeek: Cited; provenFirstTime: Cited; comebacks: Cited; held: Cited & { recommended: boolean }; backCharges: Cited };
/**
 * The VP headline: the share of closed items that came back, and what the rework cost per trade. units: the units a
 * comeback sits in (the tower lights them). basis says in words where the dollars come from.
 */
export type ReworkTrade = { trade: string; n: number; text: string; sources: string[]; units: string[] };
/**
 * The closed items that came back, by what the gate checked when each closed (from its own history): weak, before every
 * step needed proof (a quick fix, or closed with steps not proven); changed, every step proven but on a procedure that was
 * tightened after it closed; full, every step proven on the procedure as it stands.
 */
export type GateAtClose = { weak: string[]; changed: { keys: string[]; procedureId: string; on: string }[]; full: string[] };
export type Rework = { reopened: Cited; closed: number; rate: string; gate: GateAtClose; total: Cited; byTrade: ReworkTrade[]; /** The same dollars per work order (the gadget's drill-down). */ byWo: Record<string, number>; /** Rework dollars on each unit, for the tower: the unit's blocks are this long. */ byUnit: { unitId: string; n: number; text: string; sources: string[] }[]; units: string[]; basis: string };
export type VpSummary = { asOf: string; /** The site's time zone: asOf and every day on the view are read in it (one demo clock). */ timeZone?: string; week: { from: string; to: string }; currency: string; numbers: VpNumbers; rework: Rework; contractors: Rollup[]; discrepancies: Discrepancy[]; note: string };
export type ThreadRow = { key: string; at: string; actor: string; role?: Role | 'owner' | 'app'; action: string; words: string; evidence: { photoKey?: string; reading?: string; crew?: string; cite?: string; ownerWords?: string; /** A re-check: the proof photo it was compared with, and when that was signed or recorded. */ beforeKey?: string; beforeAt?: string; beforeHint?: string }; reason?: string; seq?: number; demo?: boolean };
export type WaitingOn = 'witness' | 'headcount' | 'claim' | 'sign' | 'triage' | 'check' | 'reroute' | 'access';
export type ProjectOption = { key: string; name: string };
