// The legal agent on Atlassian surfaces: Rovo text, the legal register page, the item's handoverlens.legal property and
// its Teamwork Graph lines (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 5). Task 4 ships this typed
// stub: every signature is final and service.ts already calls each one; Task 5 fills the bodies only.
import { ok, type Result } from '../core/types';
import { LEGAL_LABEL } from '../core/legalTypes';
import type { Caller, Confluence, Jira, Store } from './ports';
import type { LegalDesk } from './legalDesk';
import type { GraphDesk } from './graphSync';

export type LegalSurfacesHost = { store: Store; desk: LegalDesk; confluence: Confluence; jira: Jira; graph: GraphDesk; now: () => string };

export class LegalSurfaces {
  constructor(protected h: LegalSurfacesHost) {}

  /** Rovo legal-check: the rules on an item's steps or a work order, each with its cite and the allowed options. */
  async legalCheck(_caller: Caller, _p: { issueKey?: unknown; woId?: unknown }): Promise<Result<{ lines: string[]; citations: { label: string; url: string }[]; label: string }>> {
    return ok({ lines: [], citations: [], label: LEGAL_LABEL });
  }

  /** Rovo legal-flags: open and acknowledged flags by tower, floor or work order. */
  async legalFlags(_caller: Caller, _p: { tower?: unknown; floor?: unknown; woId?: unknown }): Promise<Result<{ lines: string[]; open: number; acknowledged: number }>> {
    return ok({ lines: [], open: 0, acknowledged: 0 });
  }

  /** Writes (or updates) the property's legal register page in Confluence. */
  async writeLegalRegister(_caller: Caller): Promise<Result<{ pageId: string; url: string }>> {
    return ok({ pageId: '', url: '' });
  }

  /** The item's handoverlens.legal issue property value. */
  async itemProperty(_issueKey: string): Promise<{ open: number; acknowledged: number; rules: string[] }> {
    return { open: 0, acknowledged: 0, rules: [] };
  }

  /** The item's property and graph lines; no key: every item a changed flag touches. Swallows its own errors. */
  async publish(_issueKey?: string): Promise<void> {}
}
