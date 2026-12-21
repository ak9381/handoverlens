// The legal agent on Atlassian surfaces: Rovo text, the legal register page, the item's handoverlens.legal property and
// its Teamwork Graph lines (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 5). Read only, except the
// register page and the property. Who may read comes from the caller's viewer (LegalDesk.getLegal: site staff only),
// never from an input; every input comes from a model and is checked here before use.
import { fail, ok, type Result, type Step } from '../core/types';
import { LEGAL_LABEL, NO_RULE, type Finding, type FlagView, type LegalFlag, type SettingKey } from '../core/legalTypes';
import { checkSetting, checkStep } from '../core/legal';
import { renderLegalRegister } from '../core/legalRegister';
import type { Caller, Confluence, Jira, Store } from './ports';
import type { LegalDesk } from './legalDesk';
import { findPage } from './pageTitles';
import { itemFlags, type GraphDesk } from './graphSync';

export type LegalSurfacesHost = { store: Store; desk: LegalDesk; confluence: Confluence; jira: Jira; graph: GraphDesk; now: () => string };

/** The issue property indexed for JQL (manifest hl-legal-index: ssfLegalOpen, ssfLegalAck). */
export const LEGAL_PROPERTY = 'handoverlens.legal';
const REGISTER_LABEL = 'smartsnagfix-legal-register';
const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
const WO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/;
const TOWER_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/;
const ROW: Record<string, string> = { dueDays: 'Repair deadline', coverYears: 'Cover', retainagePct: 'Retainage', retainageReleaseDays: 'Retainage release', cureDays: 'Cure notice', proofAskDays: 'Proof ask' };
const rowName = (key: SettingKey) => (key.startsWith('clock:') ? key.slice(6) : ROW[key] ?? key);
const isOpen = (f: LegalFlag) => !f.closed && !f.ack;
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

/** A finding as Rovo relays it: the line, the rule's note, then the allowed options. Only checked rules: cite or say nothing. */
function findingLines(f: Finding, prefix = ''): string[] {
  return [`${prefix}${f.line}`, ...(f.rule.note ? [f.rule.note] : []), ...(f.options.length ? [`Options: ${f.options.join(' ')}`] : [])];
}
const checked = (fs: Finding[]) => fs.filter((f) => f.rule.checked);

/** Where a flag sits and what holds on it, in words. */
function flagState(f: FlagView, held: string): string {
  if (f.ack) return `Acknowledged by ${f.ackName ?? 'a teammate'}: ${f.ack.reason}`;
  return f.gate ? `${held} ${f.who} can acknowledge.` : 'Shown only, nothing is held.';
}

export class LegalSurfaces {
  constructor(protected h: LegalSurfacesHost) {}

  /** Rovo legal-check: the rules on an item's steps, a work order, or (neither given) the site's settings, each with its cite and options. */
  async legalCheck(caller: Caller, p: { issueKey?: unknown; woId?: unknown }): Promise<Result<{ lines: string[]; citations: { label: string; url: string }[]; label: string }>> {
    const issueKey = text(p?.issueKey).toUpperCase();
    const woId = text(p?.woId).toUpperCase();
    if (issueKey && !KEY_RE.test(issueKey)) return fail('VALIDATION', 'Give the punch item key, for example HL-3.');
    if (woId && !WO_RE.test(woId)) return fail('VALIDATION', 'Give the work order ID, for example WO-113.');
    const legal = await this.h.desk.getLegal(caller);
    if (!legal.ok) return legal;
    const { pack, stories } = await this.h.desk.rules();
    const rules = legal.data.rules;
    const lines: string[] = [];
    const found: Finding[] = [];
    const flags = legal.data.flags.filter((f) => !f.closed);
    if (woId) {
      const wo = (await this.h.store.listWorkOrders()).find((w) => w.woId.toUpperCase() === woId);
      if (!wo) return fail('NOT_FOUND', `No work order ${woId}.`);
      const rows: [SettingKey, number | undefined][] = [['retainagePct', wo.retentionPct ?? pack.retainage?.pct], ['retainageReleaseDays', pack.retainage?.daysAfterCompletion]];
      for (const [key, value] of rows) {
        if (value === undefined) continue;
        const fs = checked(checkSetting(key, value, rules, stories ? { stories } : {}));
        found.push(...fs);
        lines.push(...fs.flatMap((f) => findingLines(f, `${wo.woId} ${rowName(key).toLowerCase()}: `)));
      }
      for (const f of flags.filter((x) => x.scope.kind === 'wo' && x.scope.woId === wo.woId))
        lines.push(`Flagged: ${f.line} Reason: ${f.reason ?? 'none given'}. ${flagState(f, 'Release and certify are held.')}`);
      if (!found.length) lines.push(`${wo.woId}: ${NO_RULE}`);
    } else if (issueKey) {
      const plan = await this.h.store.getPlan(issueKey);
      if (!plan) {
        if (!(await this.h.store.getSnag(issueKey))) return fail('NOT_FOUND', `${issueKey} is not a SmartSnagFix punch item.`);
        lines.push(`${issueKey} has no fix plan yet, so no step is checked.`);
      } else {
        const proc = await this.h.store.getProcedureCache(plan.pageId);
        const steps = plan.stages.map((st) => proc?.steps.find((s) => s.stepId === st.stepId)).filter((s): s is Step => !!s);
        for (const step of steps) {
          const fs = checked(checkStep(step, plan.procedureId, rules));
          found.push(...fs);
          lines.push(...(fs.length ? fs.flatMap((f) => findingLines(f, `Step ${step.stepNo}: `)) : [`Step ${step.stepNo}: ${NO_RULE}`]));
        }
        for (const f of itemFlags({ plan, ...(proc ? { procedure: proc } : {}) }, flags) as FlagView[])
          lines.push(`Flagged on step ${f.scope.kind === 'procedure' ? f.scope.stepNo : ''}: ${f.line} ${flagState(f, 'Done is held.')}`);
      }
    } else {
      const rows: [SettingKey, number | undefined][] = [
        ['dueDays', pack.dueDays], ['coverYears', pack.coverYears],
        ...pack.clocks.map((c): [SettingKey, number] => [`clock:${c.label}`, c.days]),
        ['retainagePct', pack.retainage?.pct], ['retainageReleaseDays', pack.retainage?.daysAfterCompletion],
        ['cureDays', pack.cure?.workingDays], ['proofAskDays', pack.proofAsk?.workingDays],
      ];
      for (const [key, value] of rows) {
        if (value === undefined || !Number.isFinite(value)) continue;
        const fs = checked(checkSetting(key, value, rules, stories ? { stories } : {}));
        found.push(...fs);
        lines.push(...fs.flatMap((f) => findingLines(f, `${rowName(key)}: `)));
      }
      if (!found.length) lines.push(NO_RULE);
    }
    const citations = new Map<string, string>();
    for (const f of found) {
      const url = f.rule.page?.url ?? f.rule.url;
      if (url && !citations.has(f.cite)) citations.set(f.cite, url);
    }
    lines.push(LEGAL_LABEL);
    return ok({ lines, citations: [...citations].map(([label, url]) => ({ label, url })), label: LEGAL_LABEL });
  }

  /** Rovo legal-flags: open and acknowledged flags by building (tower), floor or work order. Closed flags are left out. */
  async legalFlags(caller: Caller, p: { tower?: unknown; floor?: unknown; woId?: unknown }): Promise<Result<{ lines: string[]; open: number; acknowledged: number }>> {
    const tower = text(p?.tower).toUpperCase();
    const woId = text(p?.woId).toUpperCase();
    const floorRaw = text(p?.floor);
    const floor = floorRaw ? Number(floorRaw) : undefined;
    if (tower && !TOWER_RE.test(tower)) return fail('VALIDATION', 'Give the building, for example A.');
    if (woId && !WO_RE.test(woId)) return fail('VALIDATION', 'Give the work order ID, for example WO-113.');
    if (floor !== undefined && !(Number.isInteger(floor) && floor >= 0 && floor <= 300)) return fail('VALIDATION', 'Give the floor as a whole number.');
    const legal = await this.h.desk.getLegal(caller);
    if (!legal.ok) return legal;
    const flags = legal.data.flags.filter((f) => !f.closed);
    const wos = flags.some((f) => f.scope.kind === 'wo') ? await this.h.store.listWorkOrders() : [];
    // Procedure flags reach the items planned on the flagged version or a later one.
    const items = flags.some((f) => f.scope.kind === 'procedure') ? await this.planned() : [];
    const units = items.length && (tower || floor !== undefined) ? new Map((await this.h.store.listUnits()).map((u) => [u.unitId, u])) : new Map();
    const placeOk = (t?: string, from?: number, to = from) => (!tower || t?.toUpperCase() === tower) && (floor === undefined || (from !== undefined && floor >= from && floor <= (to ?? from)));
    const filtered = !!(tower || woId || floor !== undefined);
    const lines: string[] = [];
    const shown: FlagView[] = [];
    for (const f of flags) {
      let where: string;
      if (f.scope.kind === 'wo') {
        const id = f.scope.woId;
        const wo = wos.find((w) => w.woId === id);
        if ((woId && id.toUpperCase() !== woId) || !placeOk(wo?.tower, wo?.floorFrom, wo?.floorTo)) continue;
        where = `Work order ${id}`;
      } else if (f.scope.kind === 'procedure') {
        const on = items.filter((i) => itemFlags(i, [f]).length && (!woId || i.woId.toUpperCase() === woId) && placeOk(units.get(i.unitId)?.tower, units.get(i.unitId)?.floor));
        if (filtered && !on.length) continue;
        where = `${f.scope.procedureId} step ${f.scope.stepNo}, version ${f.scope.version}${on.length ? ` (${on.map((i) => i.issueKey).join(', ')})` : ''}`;
      } else {
        if (filtered) continue;
        where = 'Site rules';
      }
      shown.push(f);
      lines.push(`${where}: ${f.line} ${flagState(f, f.scope.kind === 'wo' ? 'Release and certify are held.' : 'Done is held.')}`);
    }
    if (!lines.length) lines.push('No legal flags open or acknowledged here.');
    lines.push(LEGAL_LABEL);
    return ok({ lines, open: shown.filter(isOpen).length, acknowledged: shown.filter((f) => !!f.ack).length });
  }

  /** Every item with a fix plan, with its unit and work order (for procedure flags). */
  private async planned() {
    const snags = await this.h.store.listSnags();
    const plans = await Promise.all(snags.map((s) => this.h.store.getPlan(s.issueKey)));
    return snags.flatMap((s, i) => (plans[i] ? [{ issueKey: s.issueKey, unitId: s.unitId, woId: s.woId ?? '', plan: plans[i]! }] : []));
  }

  /** Writes (or updates) the property's legal register page in the procedures space. Site staff only. */
  async writeLegalRegister(caller: Caller): Promise<Result<{ pageId: string; url: string }>> {
    const legal = await this.h.desk.getLegal(caller);
    if (!legal.ok) return legal;
    const [s, { pack }] = await Promise.all([this.h.store.getSettings(), this.h.desk.rules()]);
    if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
    const property = s.property?.name ?? 'Skyline';
    const names: Record<string, string> = {};
    for (const f of legal.data.flags) {
      names[f.by] = f.byName;
      if (f.ack && f.ackName) names[f.ack.by] = f.ackName;
    }
    const body = renderLegalRegister({ property, packLabel: pack.label, rules: legal.data.rules, flags: legal.data.flags, names, at: this.h.now() });
    const title = `${property} legal register`;
    const have = await findPage(this.h.confluence, s.spaceKey, title);
    if (have) {
      await this.h.confluence.updatePage(have.pageId, title, body);
      return ok(have);
    }
    const made = await this.h.confluence.createPage(s.spaceKey, title, body, REGISTER_LABEL);
    if ('conflict' in made) return fail('CONFLICT', 'A page with this title already exists.');
    return ok({ pageId: made.pageId, url: made.url });
  }

  /** The item's handoverlens.legal value. open: flags that hold Done until acknowledged; rules: the cites of flags not closed. */
  async itemProperty(issueKey: string): Promise<{ open: number; acknowledged: number; rules: string[] }> {
    const [plan, state] = await Promise.all([this.h.store.getPlan(issueKey), this.h.store.getLegal()]);
    const fs = itemFlags({ plan }, state.flags).filter((f) => !f.closed);
    return { open: fs.filter((f) => f.gate && !f.ack).length, acknowledged: fs.filter((f) => !!f.ack).length, rules: [...new Set(fs.map((f) => f.cite))] };
  }

  /**
   * The item's property (its graph lines go up with the chain push that called this). No key: every item a procedure
   * flag reaches, and the work orders with flags in the graph. Only items a flag ever touched get the property. Never throws.
   */
  async publish(issueKey?: string): Promise<void> {
    try {
      const state = await this.h.store.getLegal();
      const procs = new Set(state.flags.flatMap((f) => (f.scope.kind === 'procedure' ? [f.scope.procedureId] : [])));
      if (issueKey) {
        const plan = procs.size ? await this.h.store.getPlan(issueKey) : undefined;
        if (plan && procs.has(plan.procedureId)) await this.h.jira.setIssueProperty(issueKey, LEGAL_PROPERTY, await this.itemProperty(issueKey));
        return;
      }
      const keys = procs.size ? (await this.planned()).filter((i) => procs.has(i.plan.procedureId)).map((i) => i.issueKey) : [];
      await Promise.all(keys.map(async (k) => this.h.jira.setIssueProperty(k, LEGAL_PROPERTY, await this.itemProperty(k)).catch(() => undefined)));
      const wos = [...new Set(state.flags.flatMap((f) => (f.scope.kind === 'wo' ? [f.scope.woId] : [])))];
      await Promise.all([keys.length ? this.h.graph.syncKeys(keys).catch(() => undefined) : undefined, ...wos.map((w) => this.h.graph.workOrderChanged(w).catch(() => undefined))]);
    } catch {
      /* output only: the next change publishes again */
    }
  }
}
