// The legal check's shared contract (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 1 step 1). No Forge imports.
export type LegalLayer = 'federal' | 'state' | 'code' | 'private';
export type Jurisdiction = 'US' | 'US-TX' | 'US-CA' | 'site';
export type SettingKey = 'retainagePct' | 'retainageReleaseDays' | 'cureDays' | 'proofAskDays' | 'dueDays' | 'coverYears' | `clock:${string}`;
export type Bound = { op: '>=' | '<='; value: number; unit: string };
export type StepMatch = { procedureId?: string; stepNo?: number; trade?: string; words?: string };
export type StepOn = 'period' | 'value' | 'evidence' | 'hours' | 'info';
export type LegalTarget = { kind: 'setting'; key: SettingKey } | { kind: 'step'; match: StepMatch; on: StepOn };
export type Hours = { from: string; to: string; days: number[] }; // "08:00", "18:00", 1 = Monday
export type LegalRule = {
  id: string; jurisdiction: Jurisdiction; layer: LegalLayer; source: string; section?: string; url?: string;
  page?: { pageId: string; title: string; version: number; clause: string; url: string };
  edition?: string; summary: string; target: LegalTarget; bound?: Bound; evidence?: string; hours?: Hours;
  force: 'must' | 'default' | 'info'; binds: 'owner' | 'builder' | 'contractor' | 'all';
  checked: boolean; checkedOn?: string; contractsFrom?: string; exemptMaxStories?: number; note?: string;
};
export type FindingStatus = 'meets' | 'exceeds' | 'deviates' | 'not_checked' | 'cannot_compare' | 'info';
export type Finding = { rule: LegalRule; status: FindingStatus; value?: number | string; cite: string; line: string; gate: boolean; options: string[] };
export type FlagScope = { kind: 'wo'; woId: string } | { kind: 'pack' } | { kind: 'procedure'; procedureId: string; stepNo: number; version: number };
export type LegalFlag = {
  id: string; ruleId: string; cite: string; url?: string; scope: FlagScope;
  key: string;                       // one open flag per key: `wo:<woId>:<setting>:<ruleId>`, `pack:<setting>:<ruleId>`, `proc:<procedureId>#<stepNo>:<ruleId>`
  from?: number | string; to: number | string; line: string; gate: boolean;
  reason?: string; by: string; at: string;
  author?: string;                   // a flag raised by a Confluence edit: that page version's author
  ack?: { by: string; at: string; reason: string };
  closed?: { at: string; why: 'restored' | 'rule_changed' };
};
export type PinnedRules = { pageId: string; url: string; title: string; version: number; kind: 'hoa' | 'subcontract' | 'owner'; rules: LegalRule[]; by: string; at: string; stale?: { version?: number; at: string }; seeded?: boolean };
export type LegalState = { pins: PinnedRules[]; flags: LegalFlag[] };
export type FlagView = LegalFlag & { byName: string; ackName?: string; canAck: boolean; who: string; /** The rule's bound (the Rules lens and Rates only): the card's two bars. */ bound?: Bound }; // who: who can acknowledge, in words
export type PinView = Omit<PinnedRules, 'rules' | 'by'> & { byName: string; rules: number; problems: string[] };
export type RatesLegal = { rules: LegalRule[]; flags: FlagView[]; stories?: number };
export const LEGAL_LABEL = 'Indicative, not legal advice.';
export const NO_RULE = 'No checked rule here.';
export const FLAGS_MAX = 100; // closed flags beyond this are trimmed oldest first; the audit log keeps them
