// The legal desk (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 4): the server check at each writer of a
// money or deadline value and on every procedure page read back from Confluence, the flags with their reasons, the
// holds they put on release, certify and Done, pinned site rules pages, and the hours note on a recorded step.
// Every gate is here, in server code. The caller's role comes from the viewer, never from an input. One KVS key, legal.
import { fail, ok, type AuditEntry, type FixPlan, type Procedure, type Result, type Step } from '../core/types';
import type { Finding, FlagScope, FlagView, LegalFlag, LegalRule, LegalState, PinnedRules, PinView, RatesLegal, SettingKey } from '../core/legalTypes';
import { FLAGS_MAX, LEGAL_LABEL } from '../core/legalTypes';
import { ackProblem, checkHours, checkSetting, checkStep, citeOf, legalRules, openHolds, reasonOf } from '../core/legal';
import { LEGAL_LABEL_TAG, parseSiteRulesPage, renderSiteRulesPage, starterSiteRules, type SiteRulesDraft } from '../core/legalPage';
import type { RulesPack } from '../core/rules';
import { sameActor } from '../core/sod';
import { SEED_ACTORS, SEED_NAMES } from '../seed/demodev';
import type { Caller, ConfluencePage, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';
import { findPage } from './pageTitles';

/** What the desk needs from HandoverService, handed over in one place so the service's helpers stay private. */
export type LegalHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  rand: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  rules: (s: Settings) => RulesPack;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
  demoDutyCheck: (v: Viewer, others: (string | undefined)[], what: string, issueKey: string, override: unknown) => Promise<Result<never> | null>;
  /** LegalSurfaces.publish: the item's property and graph lines. Never throws. */
  publish: (issueKey?: string) => Promise<void>;
};

/** Flags to open and flag ids to close, from a check that passed: committed by commitFlags. */
export type LegalGuard = { flags: LegalFlag[]; close: string[]; by?: string };
type Chain = { plan?: FixPlan; procedure?: Procedure };
/** Kept in the same value: who drafted each site rules page, and the rows a pin dropped. */
type Pin = PinnedRules & { problems?: string[] };
type State = LegalState & { pins: Pin[]; drafts?: { pageId: string; by: string; at: string }[] };

const KINDS: Record<SiteRulesDraft['kind'], string> = { hoa: 'HOA rules', subcontract: 'subcontract terms', owner: 'owner rules' };
const scopeKey = (s: FlagScope) => (s.kind === 'wo' ? `wo:${s.woId}` : s.kind === 'pack' ? 'pack' : `proc:${s.procedureId}#${s.stepNo}`);
const auditKey = (s: FlagScope) => (s.kind === 'wo' ? `legal:wo:${s.woId}` : s.kind === 'pack' ? 'legal:pack' : `legal:proc:${s.procedureId}`);
const flagKey = (s: FlagScope, key: SettingKey | undefined, ruleId: string) => (s.kind === 'procedure' ? `${scopeKey(s)}:${ruleId}` : `${scopeKey(s)}:${key}:${ruleId}`);
const boundWords = (r?: LegalRule) => (r?.bound ? ` (${r.bound.op === '>=' ? 'at least' : 'at most'} ${r.bound.unit === '%' ? `${r.bound.value}%` : `${r.bound.value} ${r.bound.unit}`})` : '');
/** Evidence a rule needs is what the step asks for, shown on its line: never a flag or a hold from reading the page. */
const asNeed = (f: Finding): Finding => (f.status === 'deviates' && f.rule.target.kind === 'step' && f.rule.target.on === 'evidence' ? { ...f, status: 'info', gate: false, options: [] } : f);
/** Only a step's own hold time or limit looser than a checked bound is a procedure flag. */
const pageValue = (f: Finding) => f.status === 'deviates' && f.rule.target.kind === 'step' && (f.rule.target.on === 'period' || f.rule.target.on === 'value');
const staff = (v: Viewer | undefined): v is Viewer => !!v && v.persona === 'developer' && v.role !== 'contractor' && v.role !== 'tenant';

export class LegalDesk {
  constructor(private h: LegalHost) {}
  private get store() {
    return this.h.store;
  }

  private async state(): Promise<State> {
    const s = (await this.store.getLegal()) as State | undefined;
    return { ...s, pins: s?.pins ?? [], flags: s?.flags ?? [] };
  }

  /** The rules in force: the shipped ones for the pack's state and every pinned page's, on its pinned version. */
  async rules(): Promise<{ rules: LegalRule[]; state: LegalState; pack: RulesPack; stories?: number }> {
    const [s, state] = await Promise.all([this.store.getSettings(), this.state()]);
    const pack = this.h.rules(s);
    const rules = legalRules(pack, state.pins);
    // The floors count only for a rule that names an exemption by stories (Cal. Civ. Code §8811).
    const stories = rules.some((r) => r.exemptMaxStories !== undefined) ? await this.stories(s) : undefined;
    return { rules, state, pack, ...(stories ? { stories } : {}) };
  }

  private async stories(s: Settings): Promise<number | undefined> {
    const own = s.property?.buildings.map((b) => b.floors) ?? [];
    const floors = own.length ? own : (await this.store.listUnits()).map((u) => u.floor);
    return floors.length ? Math.max(...floors) : undefined;
  }

  private flag(f: Finding, scope: FlagScope, key: string, by: string, to: number | string, extra: Partial<LegalFlag> = {}): LegalFlag {
    const url = f.rule.page?.url ?? f.rule.url;
    return { id: `LF${this.h.rand()}`, ruleId: f.rule.id, cite: f.cite, ...(url ? { url } : {}), scope, key, to, line: f.line, gate: f.gate, by, at: this.h.now(), ...extra };
  }

  /**
   * The check before a setting is saved. A deviation from a checked rule needs a reason (10 to 300 characters), else
   * the save is refused with the findings. With one: the flags to open (one per key) and the flags the value now meets.
   */
  async guardSetting(v: Viewer, scope: FlagScope, key: SettingKey, from: number | undefined, to: number, reason: unknown): Promise<Result<never> | LegalGuard> {
    const { rules, state, stories } = await this.rules();
    const fs = checkSetting(key, to, rules, { ...(stories ? { stories } : {}), ...(from !== undefined ? { from } : {}) });
    const off = fs.filter((f) => f.status === 'deviates');
    const why = reasonOf(reason);
    if (off.length && !why) {
      const worst = off.find((f) => f.gate) ?? off[0];
      return fail('VALIDATION', `${worst.line} Save it with a reason of 10 to 300 characters.`, { legal: fs, needsReason: true });
    }
    const open = new Set(state.flags.filter((f) => !f.closed).map((f) => f.key));
    const offKeys = new Set(off.map((f) => flagKey(scope, key, f.rule.id)));
    const flags = off
      .filter((f) => !open.has(flagKey(scope, key, f.rule.id)))
      .map((f) => this.flag(f, scope, flagKey(scope, key, f.rule.id), v.actorId, to, { ...(from !== undefined ? { from } : {}), reason: why }));
    const prefix = `${scopeKey(scope)}:${key}:`;
    const close = state.flags.filter((f) => !f.closed && f.key.startsWith(prefix) && !offKeys.has(f.key)).map((f) => f.id);
    return { flags, close, by: v.actorId };
  }

  /**
   * The Local rules page's rows against the checked rules (approval is the second person): a deviating row needs the
   * approver's reason; its flag is stored acknowledged, changed by the drafter and acknowledged by the approver.
   */
  async guardPack(v: Viewer, drafter: string, pack: RulesPack, before: RulesPack, reasons: unknown): Promise<Result<never> | LegalGuard> {
    const [{ state, stories }, rules] = await Promise.all([this.rules(), this.state().then((st) => legalRules(pack, st.pins))]);
    const given = (reasons && typeof reasons === 'object' ? reasons : {}) as Record<string, unknown>;
    const rows: [SettingKey, number | undefined, number | undefined][] = [
      ['dueDays', pack.dueDays, before.dueDays],
      ['coverYears', pack.coverYears, before.coverYears],
      ...pack.clocks.map((c): [SettingKey, number, number | undefined] => [`clock:${c.label}`, c.days, before.clocks.find((b) => b.label === c.label)?.days]),
      ['retainagePct', pack.retainage?.pct, before.retainage?.pct],
      ['retainageReleaseDays', pack.retainage?.daysAfterCompletion, before.retainage?.daysAfterCompletion],
      ['cureDays', pack.cure?.workingDays, before.cure?.workingDays],
      ['proofAskDays', pack.proofAsk?.workingDays, before.proofAsk?.workingDays],
    ];
    const scope: FlagScope = { kind: 'pack' };
    const open = new Set(state.flags.filter((f) => !f.closed).map((f) => f.key));
    const missing: SettingKey[] = [];
    const legal: Finding[] = [];
    const flags: LegalFlag[] = [];
    const offKeys = new Set<string>();
    for (const [key, value, from] of rows) {
      if (value === undefined || !Number.isFinite(value)) continue;
      const fs = checkSetting(key, value, rules, { ...(stories ? { stories } : {}), ...(from !== undefined ? { from } : {}) });
      const off = fs.filter((f) => f.status === 'deviates');
      if (!off.length) continue;
      const why = reasonOf(given[key]);
      if (!why) {
        missing.push(key);
        legal.push(...fs);
        continue;
      }
      for (const f of off) {
        const k = flagKey(scope, key, f.rule.id);
        offKeys.add(k);
        if (!open.has(k)) flags.push(this.flag(f, scope, k, drafter, value, { ...(from !== undefined ? { from } : {}), reason: why, ack: { by: v.actorId, at: this.h.now(), reason: why } }));
      }
    }
    if (missing.length) return fail('VALIDATION', `Give the approver's reason for each row off a checked rule: ${missing.join(', ')}.`, { legal, needsReason: true, rows: missing });
    const close = state.flags.filter((f) => !f.closed && f.scope.kind === 'pack' && !offKeys.has(f.key)).map((f) => f.id);
    return { flags, close, by: v.actorId };
  }

  /** One putLegal for the change, its audit rows, then the item properties and graph lines follow. */
  async commitFlags(g: LegalGuard): Promise<void> {
    if (!g.flags.length && !g.close.length) return;
    const [state, { rules }] = await Promise.all([this.state(), this.rules()]);
    const live = new Set(rules.map((r) => r.id));
    await this.save(state, g.flags, g.close.map((id) => ({ id, why: state.flags.find((f) => f.id === id && live.has(f.ruleId)) ? 'restored' : 'rule_changed' })), g.by ?? 'smartsnagfix');
  }

  private async save(state: State, raised: LegalFlag[], close: { id: string; why: 'restored' | 'rule_changed' }[], actor: string): Promise<void> {
    const at = this.h.now();
    const closed: LegalFlag[] = [];
    const flags = state.flags.map((f) => {
      const c = close.find((x) => x.id === f.id);
      if (!c || f.closed) return f;
      const done = { ...f, closed: { at, why: c.why } };
      closed.push(done);
      return done;
    });
    flags.push(...raised);
    // Closed flags beyond FLAGS_MAX go, oldest first; the audit log keeps them.
    while (flags.length > FLAGS_MAX) {
      const i = flags.findIndex((f) => f.closed);
      if (i < 0) break;
      flags.splice(i, 1);
    }
    await this.store.putLegal({ ...state, flags });
    for (const f of raised) await this.store.addAudit(await this.h.audit(auditKey(f.scope), f.by, f.ack ? 'legal_flag_acknowledged' : 'legal_flag_raised', { flagId: f.id, ruleId: f.ruleId, cite: f.cite, line: f.line, gate: f.gate, to: f.to, ...(f.from !== undefined ? { from: f.from } : {}), ...(f.reason ? { reason: f.reason } : {}), ...(f.author ? { author: f.author } : {}), ...(f.ack ? { ackBy: f.ack.by } : {}) }));
    for (const f of closed) await this.store.addAudit(await this.h.audit(auditKey(f.scope), actor, 'legal_flag_closed', { flagId: f.id, ruleId: f.ruleId, cite: f.cite, why: f.closed!.why }));
    await this.h.publish().catch(() => undefined);
  }

  /** Who can acknowledge, in words: the demo's approver by name, else the role. */
  private async who(): Promise<string> {
    const s = await this.store.getSettings();
    return s.demoMode && !s.property ? `${SEED_NAMES[SEED_ACTORS.approver].replace(/ \(.*\)$/, '')} or a Jira admin` : 'An approver or a Jira admin';
  }

  /** Why an action on this scope is held, with the cite and who can acknowledge; undefined when nothing holds it. */
  async held(scope: FlagScope): Promise<string | undefined> {
    const { rules, state } = await this.rules();
    const f = openHolds(state, scope)[0];
    if (!f) return undefined;
    const who = await this.who();
    if (scope.kind !== 'procedure') return `${f.line} ${who} can acknowledge.`;
    const r = rules.find((x) => x.id === f.ruleId);
    return `step ${scope.stepNo} holds ${f.to}, ${r?.bound?.op === '<=' ? 'above' : 'below'} ${f.cite}${boundWords(r)}. ${who} can acknowledge.`;
  }

  private async mayAck(v: Viewer | undefined): Promise<boolean> {
    if (!staff(v)) return false;
    return v.role === 'approver' || (await this.h.deps.jira.isAdmin(v.accountId));
  }

  /** rules: when given, each flag carries its rule's bound, so the card can draw the two bars. */
  private async views(flags: LegalFlag[], v: Viewer | undefined, rules?: LegalRule[]): Promise<FlagView[]> {
    const may = flags.some((f) => f.gate && !f.ack && !f.closed) && (await this.mayAck(v));
    const who = flags.length ? await this.who() : '';
    const boundOf = (f: LegalFlag) => rules?.find((r) => r.id === f.ruleId)?.bound;
    return flags.map((f) => ({
      ...f,
      ...(boundOf(f) ? { bound: boundOf(f) } : {}),
      byName: f.by === 'confluence-edit' ? (f.author ? `${this.h.nameOf(f.author, v)} in Confluence` : 'A Confluence edit') : this.h.nameOf(f.by, v),
      ...(f.ack ? { ackName: this.h.nameOf(f.ack.by, v) } : {}),
      canAck: may && !!v && f.gate && !ackProblem(f, v.actorId, 'a reason long enough') && v.accountId !== f.author,
      who,
    }));
  }

  private pinView(p: Pin): PinView {
    return {
      pageId: p.pageId, url: p.url, title: p.title, version: p.version, kind: p.kind, at: p.at,
      ...(p.stale ? { stale: p.stale } : {}), ...(p.seeded ? { seeded: true } : {}),
      byName: this.h.nameOf(p.by), rules: p.rules.length, problems: p.problems ?? [],
    };
  }

  /** A second person acknowledges a flag with a reason: the hold lifts, the flag stays. Never the changer or the page's author. */
  async acknowledge(caller: Caller, p: { flagId?: unknown; reason?: unknown; demoOverride?: boolean }): Promise<Result<FlagView>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!staff(v)) return fail('FORBIDDEN_ROLE', 'The approver or a Jira admin acknowledges a legal flag.');
      if (!(await this.mayAck(v))) return fail('FORBIDDEN_ROLE', 'The approver or a Jira admin acknowledges a legal flag. Switch to Approver.');
      const state = await this.state();
      const f = state.flags.find((x) => x.id === String(p?.flagId ?? ''));
      if (!f) return fail('NOT_FOUND', 'No such legal flag.');
      if (f.closed || f.ack) return fail('INVALID_STATE', ackProblem(f, v.actorId, p?.reason)!);
      if (sameActor(v.actorId, f.by)) return fail('SOD_VIOLATION', 'You made this change. Another approver or a Jira admin must acknowledge it.');
      if (f.author && (v.accountId === f.author || sameActor(v.actorId, f.author))) return fail('SOD_VIOLATION', 'You wrote this page version. Another approver or a Jira admin must acknowledge it.');
      const reason = reasonOf(p?.reason);
      if (!reason) return fail('VALIDATION', 'Give a reason of 10 to 300 characters.');
      const demo = await this.h.demoDutyCheck(v, [f.by, f.author], 'acknowledge a flag on your own change', auditKey(f.scope), p?.demoOverride);
      if (demo) return demo;
      const done: LegalFlag = { ...f, ack: { by: v.actorId, at: this.h.now(), reason } };
      await this.store.putLegal({ ...state, flags: state.flags.map((x) => (x.id === f.id ? done : x)) });
      await this.store.addAudit(await this.h.audit(auditKey(f.scope), v.actorId, 'legal_flag_acknowledged', { flagId: f.id, ruleId: f.ruleId, cite: f.cite, reason }));
      await this.h.publish().catch(() => undefined);
      return ok((await this.views([done], v))[0]);
    });
  }

  /** Every rule in force, every flag and every pinned page. Site staff only. */
  async getLegal(caller: Caller): Promise<Result<{ rules: LegalRule[]; flags: FlagView[]; pins: PinView[]; label: string }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!staff(v)) return fail('FORBIDDEN_ROLE', 'Legal rules and flags are for the builder\'s site team.');
      const { rules, state } = await this.rules();
      return ok({ rules, flags: await this.views(state.flags, v), pins: (state.pins as Pin[]).map((x) => this.pinView(x)), label: LEGAL_LABEL });
    });
  }

  /** For the Rates screen: the setting rules (the page runs the same check as the number is typed) and work order flags. */
  async ratesLegal(v: Viewer): Promise<RatesLegal> {
    const { rules, state, stories } = await this.rules();
    return { rules: rules.filter((r) => r.target.kind === 'setting'), flags: await this.views(state.flags.filter((f) => f.scope.kind === 'wo' && !f.closed), v, rules), ...(stories ? { stories } : {}) };
  }

  /** The tower's Rules lens: flags not closed. The developer's site team only. */
  async homeLegal(v: Viewer | undefined): Promise<{ flags: FlagView[] } | undefined> {
    if (!staff(v)) return undefined;
    const state = await this.state();
    // The pinned pages' own rules give the card its bars with no second read (the tower load budget, tests/kvsBudget);
    // a flag on a pack rule shows its line instead.
    return { flags: await this.views(state.flags.filter((f) => !f.closed), v, state.pins.flatMap((p) => p.rules)) };
  }

  /** Each planned step's findings (by seq), and the procedure flags on the version this plan pinned or earlier. */
  async panelLegal(chain: Chain, v: Viewer): Promise<{ steps: Record<number, Finding[]>; flags: FlagView[] }> {
    const { plan, procedure } = chain;
    if (!plan || !procedure) return { steps: {}, flags: [] };
    const { rules, state } = await this.rules();
    const viewer = v.persona === 'contractor' || v.role === 'contractor' ? 'contractor' : undefined;
    const steps: Record<number, Finding[]> = {};
    for (const st of plan.stages) {
      const step = procedure.steps.find((x) => x.stepId === st.stepId);
      if (step) steps[st.seq] = checkStep(step, procedure.procedureId, rules, viewer).map(asNeed);
    }
    const version = Number(plan.pageVersion);
    const flags = state.flags.filter((f) => !f.closed && f.scope.kind === 'procedure' && f.scope.procedureId === procedure.procedureId && f.scope.version <= version);
    return { steps, flags: await this.views(flags, v) };
  }

  /** Portia's hop on a step (src/core/hops.ts): the rule that counts most for it, off first, then met. */
  async stepRule(step: Step, procedureId: string): Promise<Finding | undefined> {
    const { rules } = await this.rules();
    const f = checkStep(step, procedureId, rules).filter((x) => x.status !== 'not_checked' && x.status !== 'info');
    return f.find((x) => x.status === 'deviates') ?? f[0];
  }

  /** The portal step's lines: rules binding the contractor or everyone, and the site's work hours. Never money. */
  async stepLine(step: Step, procedureId: string): Promise<Finding[]> {
    const { rules } = await this.rules();
    // An hours rule has nothing to compare before a record: shown as information on the step.
    const hours = rules.filter((r) => r.checked && r.target.kind === 'step' && r.target.on === 'hours').map((r) => ({ ...r, target: { ...r.target, on: 'info' as const } }) as LegalRule);
    return [...checkStep(step, procedureId, rules, 'contractor').map(asNeed), ...checkStep(step, procedureId, hours, 'contractor')];
  }

  /**
   * A procedure page read back live from Confluence: a step off a checked rule opens one flag per step and rule, on
   * this page version and with its author; a flag whose step meets the rule again closes. Never throws.
   */
  async procedureRead(proc: Procedure, page: ConfluencePage): Promise<void> {
    try {
      const { rules, state } = await this.rules();
      const open = new Set(state.flags.filter((f) => !f.closed).map((f) => f.key));
      const off = new Set<string>();
      const raised: LegalFlag[] = [];
      for (const step of proc.steps) {
        const scope: FlagScope = { kind: 'procedure', procedureId: proc.procedureId, stepNo: step.stepNo, version: page.version };
        for (const f of checkStep(step, proc.procedureId, rules).filter(pageValue)) {
          const key = flagKey(scope, undefined, f.rule.id);
          off.add(key);
          if (!open.has(key)) raised.push(this.flag(f, scope, key, 'confluence-edit', f.value ?? '', page.versionBy ? { author: page.versionBy } : {}));
        }
      }
      const close = state.flags.filter((f) => !f.closed && f.key.startsWith(`proc:${proc.procedureId}#`) && !off.has(f.key)).map((f) => f.id);
      await this.commitFlags({ flags: raised, close, by: page.versionBy ?? 'confluence-edit' });
    } catch {
      /* the read goes on: the flags follow on the next live read */
    }
  }

  /** A step recorded outside a work-hours rule: a line on the item's audit and thread. No flag, no refusal, no write to legal. */
  async hoursNote(issueKey: string, seq: number, step: Step, procedureId: string, at: string, by: string): Promise<void> {
    try {
      const { rules, pack } = await this.rules();
      const f = checkHours(rules, step, procedureId, at, pack.timeZone);
      if (!f) return;
      await this.store.addAudit(await this.h.audit(issueKey, by, 'legal_hours_outside', { seq, stepId: step.stepId, ruleId: f.rule.id, cite: f.cite, line: f.line, ...(f.rule.page?.url ? { url: f.rule.page.url } : {}) }));
    } catch {
      /* a note only: the record stands */
    }
  }

  /** A first draft of a site rules page (HOA, subcontract or owner) in the procedures space, for the company to fill in. */
  async draftSiteRules(caller: Caller, p: { kind?: unknown }): Promise<Result<{ pageId: string; url: string; title: string; problems: string[] }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!staff(v)) return fail('FORBIDDEN_ROLE', 'Site staff draft site rules.');
      const kind = String(p?.kind ?? '') as SiteRulesDraft['kind'];
      if (!(kind in KINDS)) return fail('VALIDATION', 'Pick HOA rules, subcontract terms or owner rules.');
      const s = await this.store.getSettings();
      if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
      const title = `${s.property?.name ?? 'Skyline'} ${KINDS[kind]}`;
      const existing = await findPage(this.h.deps.confluence, s.spaceKey, title);
      let page: { pageId: string; url: string };
      let body: string;
      if (existing) {
        // The company's own page is never overwritten: it is read and put up for pinning.
        const full = await this.h.deps.confluence.getPage(existing.pageId);
        if (!full) return fail('NOT_FOUND', 'The site rules page could not be read.');
        page = existing;
        body = full.body;
      } else {
        body = renderSiteRulesPage(starterSiteRules(kind), 'Draft', 'A first draft from SmartSnagFix. Replace each row with your own clause, then a second person pins it in SmartSnagFix setup.');
        const made = await this.h.deps.confluence.createPage(s.spaceKey, title, body, LEGAL_LABEL_TAG);
        if ('conflict' in made) return fail('CONFLICT', 'A page with this title already exists.');
        page = made;
      }
      const state = await this.state();
      await this.store.putLegal({ ...state, drafts: [...(state.drafts ?? []).filter((d) => d.pageId !== page.pageId), { pageId: page.pageId, by: v.actorId, at: this.h.now() }] } as State);
      const parsed = parseSiteRulesPage(body);
      return ok({ pageId: page.pageId, url: page.url, title, problems: parsed.ok ? parsed.problems : [parsed.error] });
    });
  }

  /**
   * A second person pins a site rules page as it reads now: the app runs on that version until someone pins a newer
   * one. A row looser than a checked "must" statute is reported and dropped (a page can tighten the law, never loosen it).
   */
  async pinSiteRules(caller: Caller, p: { pageId?: unknown; demoOverride?: boolean }): Promise<Result<PinView>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!staff(v) || !(await this.mayAck(v))) return fail('FORBIDDEN_ROLE', 'The approver or a Jira admin pins site rules. Switch to Approver.');
      const pageId = String(p?.pageId ?? '').trim();
      if (!/^[A-Za-z0-9-]{1,64}$/.test(pageId)) return fail('VALIDATION', 'Which page?');
      const [s, state] = await Promise.all([this.store.getSettings(), this.state()]);
      const draft = state.drafts?.find((d) => d.pageId === pageId);
      if (draft && sameActor(v.actorId, draft.by)) return fail('SOD_VIOLATION', 'You drafted this page, so someone else pins it.');
      const page = await this.h.deps.confluence.getPage(pageId);
      if (!page) return fail('NOT_FOUND', 'That page is gone.');
      if (!v.demoMode && page.versionBy && page.versionBy === v.accountId) return fail('SOD_VIOLATION', 'You wrote this version of the page, so someone else pins it.');
      const demo = await this.h.demoDutyCheck(v, [draft?.by, page.versionBy], 'pin rules you drafted', `legal:pin:${pageId}`, p?.demoOverride);
      if (demo) return demo;
      const allowed = s.spaceKey ? await this.h.deps.confluence.spaceId(s.spaceKey) : undefined;
      if (!allowed || page.spaceId !== allowed) return fail('VALIDATION', 'That page is not in the procedures space set in SmartSnagFix setup.');
      const parsed = parseSiteRulesPage(page.body);
      if (!parsed.ok) return fail('VALIDATION', `The page could not be read: ${parsed.error}.`);
      if (parsed.problems.length) return fail('VALIDATION', `Not pinned yet: fix these on the page first: ${parsed.problems.join('; ')}.`);
      const statutes = legalRules(this.h.rules(s), []).filter((r) => r.checked && r.force === 'must' && r.bound && r.target.kind === 'setting');
      const problems: string[] = [];
      const rules: LegalRule[] = [];
      for (const r of parsed.rules) {
        const clause = r.id.replace(/^site-/, '');
        const looser = r.bound && r.target.kind === 'setting' ? statutes.find((x) => x.target.kind === 'setting' && r.target.kind === 'setting' && x.target.key === r.target.key && x.bound!.op === r.bound!.op && x.bound!.unit === r.bound!.unit && (x.bound!.op === '<=' ? r.bound!.value > x.bound!.value : r.bound!.value < x.bound!.value)) : undefined;
        if (looser) {
          problems.push(`Clause ${clause} is looser than ${citeOf(looser)}${boundWords(looser)}, so it is not applied.`);
          continue;
        }
        rules.push({ ...r, id: `site-${pageId}-${clause}`, page: { pageId, title: page.title, version: page.version, clause, url: page.url } });
      }
      const old = state.pins.find((x) => x.pageId === pageId);
      const pin: Pin = { pageId, url: page.url, title: page.title, version: page.version, kind: parsed.kind, rules, by: v.actorId, at: this.h.now(), ...(problems.length ? { problems } : {}) };
      // A clause no longer on the pinned version: its open flags close as rule_changed. Nothing else loosens.
      const kept = new Set(rules.map((r) => r.id));
      const gone = new Set((old?.rules ?? []).map((r) => r.id).filter((id) => !kept.has(id)));
      const close = state.flags.filter((f) => !f.closed && gone.has(f.ruleId)).map((f) => ({ id: f.id, why: 'rule_changed' as const }));
      const next: State = { ...state, pins: [...state.pins.filter((x) => x.pageId !== pageId), pin], drafts: (state.drafts ?? []).filter((d) => d.pageId !== pageId) };
      await this.store.addAudit(await this.h.audit(`legal:pin:${pageId}`, v.actorId, 'legal_rules_pinned', { pageId, title: page.title, version: page.version, rules: rules.length, ...(problems.length ? { dropped: problems } : {}) }));
      await this.save(next, [], close, v.actorId);
      return ok(this.pinView(pin));
    });
  }

  /** Daily: a pinned page changed or removed in Confluence reads stale. The rules stay as pinned. Returns how many are stale. */
  async checkPins(): Promise<number> {
    const state = await this.state();
    if (!state.pins.length) return 0;
    let changed = false;
    const at = this.h.now();
    const pins = await Promise.all(
      state.pins.map(async (p) => {
        if (p.pageId.startsWith('local-')) return p;
        let page: ConfluencePage | undefined;
        try {
          page = await this.h.deps.confluence.getPage(p.pageId);
        } catch {
          return p; // Confluence did not answer: tomorrow's check reads it again
        }
        if (!page) {
          if (p.stale && p.stale.version === undefined) return p;
          changed = true;
          return { ...p, stale: { at } };
        }
        if (page.version <= p.version || p.stale?.version === page.version) return p;
        changed = true;
        return { ...p, stale: { version: page.version, at } };
      }),
    );
    if (changed) await this.store.putLegal({ ...state, pins });
    return pins.filter((p) => p.stale).length;
  }
}
