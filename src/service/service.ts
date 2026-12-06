// HandoverLens application service. Every public method returns a Result and never throws.
// Check order in every write (doc 06): caller known -> separation of duties -> role -> state -> input.
import type {
  AuditEntry, CauseClass, Discipline, FixPlan, GateResult, PayerDraft, Procedure, Rca, Result, Role, Snag, SnagState, StageRecord, Unit, WorkOrder,
} from '../core/types';
import { CAUSE_CLASSES, DISCIPLINES, ROLES, fail, ok } from '../core/types';
import { evaluateGate, shortGateMessage, stageStatuses, latestRecords } from '../core/gate';
import { actorId, canApprovePlan, canConfirmRca, canWitness, personOf } from '../core/sod';
import { afterStageChange, canDo, nextState, statusBucket, waitingOn, STATE_LABEL } from '../core/state';
import { draftPayer } from '../core/payer';
import { parseProcedurePage, readingPasses, renderProcedurePage, scoreProcedure } from '../core/procedure';
import { findWorkOrder } from '../core/scope';
import { buildHandoverReport, reportTitle } from '../core/report';
import { allUnits, fakeSha, roomsFor } from '../core/layout';
import { PROCEDURES, SEED_ACTORS, SEED_NAMES, SEED_SNAGS, WORK_ORDERS, type SeedSnag } from '../seed/demodev';
import type { AtomicOp, Caller, Deps, Settings } from './ports';

export type Viewer = { accountId: string; role: Role; actorId: string; demoMode: boolean };

const HOUR = 3600_000;

export class HandoverService {
  constructor(private deps: Deps) {}

  private now() {
    return this.deps.now ? this.deps.now() : new Date().toISOString();
  }
  private rand() {
    return this.deps.rand ? this.deps.rand() : Math.random().toString(36).slice(2, 8);
  }
  private get store() {
    return this.deps.store;
  }

  /** Wraps a body so nothing ever throws out of a resolver (a throw leaves the panel spinning). */
  private async safe<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return fail('INTERNAL', `Something went wrong: ${msg}`);
    }
  }

  // ---------- identity ----------
  async viewer(caller: Caller): Promise<Viewer | undefined> {
    if (!caller?.accountId) return undefined;
    const s = await this.store.getSettings();
    let role: Role | undefined;
    if (s.demoMode) role = (await this.store.getPersona(caller.accountId)) ?? 'qa';
    else role = s.roleMap?.[caller.accountId];
    if (!role) return undefined;
    return { accountId: caller.accountId, role, actorId: actorId(caller.accountId, role, s.demoMode), demoMode: s.demoMode };
  }

  async whoami(caller: Caller): Promise<Result<Viewer | { role: null; demoMode: boolean }>> {
    return this.safe<Viewer | { role: null; demoMode: boolean }>(async () => {
      const v = await this.viewer(caller);
      if (v) return ok<Viewer | { role: null; demoMode: boolean }>(v);
      const s = await this.store.getSettings();
      return ok({ role: null, demoMode: s.demoMode });
    });
  }

  async setActingRole(caller: Caller, p: { role: Role }): Promise<Result<{ role: Role }>> {
    return this.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const s = await this.store.getSettings();
      if (!s.demoMode) return fail('FORBIDDEN_ROLE', 'Role switching is only available in demo mode.');
      if (!ROLES.includes(p?.role)) return fail('VALIDATION', 'Role must be qa, contractor, approver or witness.');
      await this.store.setPersona(caller.accountId, p.role);
      return ok({ role: p.role });
    });
  }

  nameOf(actor: string | undefined, viewer?: Viewer): string {
    if (!actor) return '';
    if (SEED_NAMES[actor]) return SEED_NAMES[actor];
    const [person, role] = actor.split(':');
    if (viewer && person === viewer.accountId) return role ? `You (${role})` : 'You';
    return role ? `Engineer …${person.slice(-4)} (${role})` : `Engineer …${person.slice(-4)}`;
  }

  private async audit(issueKey: string, actor: string, action: string, detail?: unknown): Promise<AuditEntry> {
    const at = this.now();
    const e: AuditEntry = { key: `${issueKey}#${at}#${this.rand()}`, issueKey, at, actor, action, ...(detail === undefined ? {} : { detail }) };
    return e;
  }

  // ---------- procedures ----------
  private async loadProcedure(pageId: string, live = false): Promise<{ procedure?: Procedure; source: 'live' | 'cache'; error?: string }> {
    if (live && !pageId.startsWith('local-')) {
      try {
        const page = await this.deps.confluence.getPage(pageId);
        if (page) {
          const parsed = parseProcedurePage(page.body, { pageId: page.pageId, title: page.title, version: page.version, url: page.url });
          if (!parsed.ok) return { source: 'live', error: parsed.error };
          await this.store.putProcedureCache(parsed.procedure);
          return { procedure: parsed.procedure, source: 'live' };
        }
      } catch {
        /* fall back to cache */
      }
    }
    const cached = await this.store.getProcedureCache(pageId);
    return { procedure: cached, source: 'cache' };
  }

  async findProcedure(p: { query: string; discipline?: string }): Promise<Result<{ candidates: { pageId: string; title: string; procedureId: string; version: number; url: string; defectTypes: string[]; score: number; stepCount: number }[]; source: 'live' | 'cache' }>> {
    return this.safe(async () => {
      const query = String(p?.query ?? '').slice(0, 300);
      if (!query.trim()) return fail('VALIDATION', 'query is required');
      let procs: Procedure[] = [];
      let source: 'live' | 'cache' = 'live';
      try {
        const pages = await this.deps.confluence.listProcedurePages();
        for (const page of pages.slice(0, 25)) {
          const parsed = parseProcedurePage(page.body, { pageId: page.pageId, title: page.title, version: page.version, url: page.url });
          if (parsed.ok) {
            procs.push(parsed.procedure);
            await this.store.putProcedureCache(parsed.procedure);
          }
        }
        if (pages.length === 0) throw new Error('no pages');
      } catch {
        source = 'cache';
        procs = await this.store.listProcedureCache();
      }
      const candidates = procs
        .map((pr) => ({ pr, score: scoreProcedure(query, pr, p.discipline) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(({ pr, score }) => ({ pageId: pr.pageId, title: pr.title, procedureId: pr.procedureId, version: pr.version, url: pr.url, defectTypes: pr.defectTypes, score, stepCount: pr.steps.length }));
      return ok({ candidates, source });
    });
  }

  async getProcedure(p: { pageId: string }): Promise<Result<{ procedure: Procedure; source: 'live' | 'cache' }>> {
    return this.safe(async () => {
      if (!p?.pageId) return fail('VALIDATION', 'pageId is required');
      const r = await this.loadProcedure(String(p.pageId), true);
      if (r.error) return fail('VALIDATION', `The procedure page could not be read: ${r.error}`);
      if (!r.procedure) return fail('NOT_FOUND', 'No procedure with that page id.');
      return ok({ procedure: r.procedure, source: r.source });
    });
  }

  // ---------- building / plan view ----------
  async getPlanView(_caller: Caller, p: { tower?: string; floor?: number } = {}): Promise<Result<PlanView>> {
    return this.safe(async () => {
      const [units, snags, wos, settings] = await Promise.all([this.store.listUnits(), this.store.listSnags(), this.store.listWorkOrders(), this.store.getSettings()]);
      const tower = p?.tower ?? 'A';
      const plans = new Map<string, FixPlan | undefined>();
      await Promise.all(snags.map(async (s) => plans.set(s.issueKey, await this.store.getPlan(s.issueKey))));
      const byUnit = new Map<string, Snag[]>();
      for (const s of snags) byUnit.set(s.unitId, [...(byUnit.get(s.unitId) || []), s]);
      const rank = { open: 3, fixing: 2, verified: 1 } as const;
      const out: PlanUnit[] = units
        .filter((u) => u.tower === tower && (p?.floor === undefined || u.floor === p.floor))
        .sort((a, b) => a.floor - b.floor || a.flat.localeCompare(b.flat))
        .map((u) => {
          const list = (byUnit.get(u.unitId) || []).sort((a, b) => a.raisedAt.localeCompare(b.raisedAt));
          let worst: PlanUnit['worst'] = 'none';
          for (const s of list) {
            const b = statusBucket(s.state);
            if (worst === 'none' || rank[b] > rank[worst]) worst = b;
          }
          const openList = list.filter((s) => statusBucket(s.state) !== 'verified');
          const focus = openList.find((s) => statusBucket(s.state) === 'open') ?? openList[0];
          return {
            unitId: u.unitId,
            floor: u.floor,
            flat: u.flat,
            typeId: u.typeId,
            openSnags: list.filter((s) => statusBucket(s.state) === 'open').length,
            fixingSnags: list.filter((s) => statusBucket(s.state) === 'fixing').length,
            verifiedSnags: list.filter((s) => statusBucket(s.state) === 'verified').length,
            worst,
            waitingOn: focus ? waitingOn(focus.state, !!plans.get(focus.issueKey)) : '',
            snags: list.map((s) => ({
              issueKey: s.issueKey,
              room: s.room,
              state: s.state,
              stateLabel: STATE_LABEL[s.state],
              bucket: statusBucket(s.state),
              discipline: String(s.discipline),
              rawText: s.rawText,
              woId: s.woId,
              pinX: s.pinX,
              pinY: s.pinY,
              waitingOn: waitingOn(s.state, !!plans.get(s.issueKey)),
            })),
          };
        });
      const all = out.flatMap((u) => u.snags);
      return ok({
        tower,
        projectKey: settings.projectKey,
        seeded: !!settings.seededAt,
        wowIssueKey: settings.wowIssueKey,
        workorders: wos,
        units: out,
        stats: {
          open: all.filter((s) => s.bucket === 'open').length,
          fixing: all.filter((s) => s.bucket === 'fixing').length,
          verified: all.filter((s) => s.bucket === 'verified').length,
        },
      });
    });
  }

  async getUnit(_caller: Caller, p: { unitId: string }): Promise<Result<{ unit: Unit; rooms: { room: string; snags: { issueKey: string; state: SnagState }[] }[] }>> {
    return this.safe(async () => {
      const unit = await this.store.getUnit(String(p?.unitId));
      if (!unit) return fail('NOT_FOUND', 'Unknown unit');
      const snags = (await this.store.listSnags()).filter((s) => s.unitId === unit.unitId);
      return ok({ unit, rooms: unit.rooms.map((room) => ({ room, snags: snags.filter((s) => s.room === room).map((s) => ({ issueKey: s.issueKey, state: s.state })) })) });
    });
  }

  // ---------- F1 raise ----------
  async createSnag(caller: Caller, p: { unitId: string; room: string; discipline: string; rawText: string; pinX?: number; pinY?: number; photoKey?: string }): Promise<Result<{ issueKey: string; woId: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'Only QA raises snags. Switch to QA.');
      const unit = await this.store.getUnit(String(p?.unitId));
      if (!unit) return fail('VALIDATION', 'Pick a flat.');
      if (!unit.rooms.includes(p.room)) return fail('VALIDATION', `Pick a room in ${unit.unitId}.`);
      if (!DISCIPLINES.includes(p.discipline as Discipline)) return fail('VALIDATION', 'Pick a discipline.');
      const raw = String(p.rawText ?? '');
      if (raw.trim().length < 5 || raw.length > 2000) return fail('VALIDATION', 'Describe the snag in 5 to 2000 characters.');
      const settings = await this.store.getSettings();
      if (!settings.projectKey) return fail('VALIDATION', 'Set the Jira project key on the setup page first.');
      const wo = findWorkOrder(await this.store.listWorkOrders(), unit, p.discipline);
      if (!wo) return fail('VALIDATION', `No work order covers ${p.discipline} on floor ${unit.floor}.`);
      const [issueKey] = await this.deps.jira.createIssues(settings.projectKey, settings.issueTypeName || 'Task', [
        { summary: snagSummary(unit.unitId, p.room, raw), description: snagDescription(unit.unitId, p.room, p.discipline, wo, raw) },
      ]);
      const now = this.now();
      const snag: Snag = { issueKey, unitId: unit.unitId, room: p.room, discipline: p.discipline, rawText: raw, state: 'raised', raisedBy: v.actorId, raisedAt: now, woId: wo.woId };
      if (typeof p.pinX === 'number') snag.pinX = clamp01(p.pinX);
      if (typeof p.pinY === 'number') snag.pinY = clamp01(p.pinY);
      await this.store.atomically([
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(issueKey, v.actorId, 'raised', { unitId: unit.unitId, room: p.room, woId: wo.woId }) },
      ]);
      return ok({ issueKey, woId: wo.woId });
    });
  }

  // ---------- chain ----------
  private async loadChain(issueKey: string) {
    const snag = await this.store.getSnag(issueKey);
    if (!snag) return undefined;
    const [rca, plan, records, payer] = await Promise.all([
      this.store.getRca(issueKey),
      this.store.getPlan(issueKey),
      this.store.listRecords(issueKey),
      this.store.getPayer(issueKey),
    ]);
    const procedure = plan ? (await this.loadProcedure(plan.pageId)).procedure : undefined;
    return { snag, rca, plan, records, payer, procedure };
  }

  async getSnagChain(caller: Caller, p: { issueKey: string }): Promise<Result<SnagChain>> {
    return this.safe(async () => {
      const key = String(p?.issueKey ?? '').toUpperCase();
      const c = await this.loadChain(key);
      if (!c) return fail('NOT_FOUND', `${key || 'This issue'} is not a HandoverLens snag.`);
      const v = await this.viewer(caller);
      const [unit, wos, auditList] = await Promise.all([this.store.getUnit(c.snag.unitId), this.store.listWorkOrders(), this.store.listAudit(key)]);
      const gate = evaluateGate(c);
      const stages = stageStatuses(c).map((s) => ({
        seq: s.seq,
        stepId: s.stepId,
        status: s.status,
        step: s.step,
        record: s.record,
        recordedByName: this.nameOf(s.record?.recordedBy, v),
        witnessByName: this.nameOf(s.record?.witnessBy, v),
      }));
      const names: Record<string, string> = {};
      for (const a of [c.snag.raisedBy, c.snag.signedBy, c.rca?.recordedBy, c.rca?.confirmedBy, c.plan?.proposedBy, c.plan?.approvedBy, c.payer?.confirmedBy, ...auditList.map((x) => x.actor)]) {
        if (a) names[a] = this.nameOf(a, v);
      }
      const latestCache = c.plan ? await this.store.getProcedureCache(c.plan.pageId) : undefined;
      return ok({
        snag: c.snag,
        unit,
        workorder: wos.find((w) => w.woId === c.snag.woId),
        workorders: wos,
        rca: c.rca,
        plan: c.plan,
        procedure: c.procedure,
        pageChanged: !!(c.plan && latestCache && String(latestCache.version) !== String(c.plan.pageVersion) && c.plan.status === 'approved'),
        stages,
        gate,
        payer: c.payer,
        audit: auditList.sort((a, b) => a.at.localeCompare(b.at)),
        viewer: v ? { role: v.role, actorId: v.actorId, demoMode: v.demoMode } : null,
        names,
        stateLabel: STATE_LABEL[c.snag.state],
        waitingOn: waitingOnDetailed(c.snag.state, !!c.plan, stages),
      });
    });
  }

  // ---------- F4 root cause ----------
  async recordRca(caller: Caller, p: { issueKey: string; method: string; causeClass: string; causedByWo?: string; note: string; photoKey?: string; photoSha?: string }): Promise<Result<{ state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', "The contractor's engineer records the root cause. Switch to Contractor.");
      if (!canDo(c.snag.state, 'recordRca')) return fail('INVALID_STATE', `Can't record a cause while the snag is ${STATE_LABEL[c.snag.state]}.`);
      if (!CAUSE_CLASSES.includes(p.causeClass as CauseClass)) return fail('VALIDATION', 'Pick a cause class.');
      if (!p.method?.trim()) return fail('VALIDATION', 'Say how you found the cause (for example "moisture reading").');
      if (!p.note?.trim() || p.note.length > 1000) return fail('VALIDATION', 'Add a short note (up to 1000 characters).');
      if (!p.photoKey) return fail('VALIDATION', 'Add one evidence photo.');
      if (p.causeClass === 'other_trade' && !p.causedByWo) return fail('VALIDATION', 'Other trade needs the work order that caused it.');
      const now = this.now();
      const rca: Rca = {
        issueKey: c.snag.issueKey,
        method: p.method.trim(),
        causeClass: p.causeClass as CauseClass,
        note: p.note.trim(),
        status: 'recorded',
        recordedBy: v.actorId,
        recordedAt: now,
        evidence: { photoKey: p.photoKey, ...(p.photoSha ? { photoSha: p.photoSha } : {}) },
        ...(p.causedByWo ? { causedByWo: p.causedByWo } : {}),
      };
      const snag = { ...c.snag, state: 'rca_recorded' as SnagState };
      await this.store.atomically([
        { kind: 'rca', value: rca },
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(snag.issueKey, v.actorId, 'rca_recorded', { causeClass: rca.causeClass, method: rca.method }) },
      ]);
      return ok({ state: snag.state });
    });
  }

  async reviewRca(caller: Caller, p: { issueKey: string; decision: 'confirm' | 'return'; reason?: string }): Promise<Result<{ state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      if (c.rca) {
        const sod = canConfirmRca(v.actorId, c.rca.recordedBy);
        if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      }
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'QA confirms or returns the root cause. Switch to QA.');
      if (!c.rca || !canDo(c.snag.state, p.decision === 'confirm' ? 'confirmRca' : 'returnRca')) return fail('INVALID_STATE', 'There is no recorded cause to review.');
      if (p.decision !== 'confirm' && p.decision !== 'return') return fail('VALIDATION', 'Decision must be confirm or return.');
      if (p.decision === 'return' && !p.reason?.trim()) return fail('VALIDATION', 'Say why you are returning it.');
      const now = this.now();
      const rca: Rca = p.decision === 'confirm' ? { ...c.rca, status: 'confirmed', confirmedBy: v.actorId, confirmedAt: now } : { ...c.rca, status: 'returned', returnReason: p.reason!.trim() };
      const state = nextState(c.snag.state, p.decision === 'confirm' ? 'confirmRca' : 'returnRca')!;
      const ops: AtomicOp[] = [
        { kind: 'rca', value: rca },
        { kind: 'snag', value: { ...c.snag, state } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, p.decision === 'confirm' ? 'rca_confirmed' : 'rca_returned', p.reason ? { reason: p.reason } : undefined) },
      ];
      await this.store.atomically(ops);
      return ok({ state });
    });
  }

  // ---------- F3 proposal (agent action save-proposal, also the UI fallback) ----------
  async saveProposal(caller: Caller, p: { issueKey: string; pageId: string; stepIds: string; causeClass: string; causeNote: string }, source: 'agent' | 'user' = 'agent'): Promise<Result<{ status: 'proposed'; stageCount: number; procedureVer: number }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role, so the plan was not saved.');
      const key = String(p?.issueKey ?? '').toUpperCase();
      const c = await this.loadChain(key);
      if (!c) return fail('NOT_FOUND', `${key} is not a HandoverLens snag.`);
      if (c.plan?.status === 'approved') return fail('INVALID_STATE', 'The plan is already approved; it cannot be replaced.');
      if (!canDo(c.snag.state, 'proposePlan')) return fail('INVALID_STATE', `Can't propose a plan while the snag is ${STATE_LABEL[c.snag.state]}.`);
      if (!CAUSE_CLASSES.includes(String(p.causeClass).replace('-', '_') as CauseClass)) return fail('VALIDATION', `causeClass must be one of ${CAUSE_CLASSES.join(', ')}.`);
      const note = String(p.causeNote ?? '');
      if (!note.trim() || note.length > 400) return fail('VALIDATION', 'causeNote is required, 400 characters max.');
      const r = await this.loadProcedure(String(p.pageId), true);
      if (r.error) return fail('VALIDATION', `Procedure page rejected: ${r.error}`);
      const proc = r.procedure;
      if (!proc) return fail('NOT_FOUND', 'Unknown procedure page id.');
      const ids = String(p.stepIds ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (/^\d+$/.test(s) ? `${proc.procedureId}#${s}` : s));
      const known = new Set(proc.steps.map((s) => s.stepId));
      const unknown = ids.filter((id) => !known.has(id));
      if (unknown.length) return fail('VALIDATION', `Unknown step ids for ${proc.procedureId}: ${unknown.join(', ')}. Nothing was saved.`);
      if (new Set(ids).size !== ids.length) return fail('VALIDATION', 'A step appears twice. Nothing was saved.');
      const missingReq = proc.steps.filter((s) => s.required && !ids.includes(s.stepId)).map((s) => s.stepId);
      if (missingReq.length) return fail('VALIDATION', `Required steps missing: ${missingReq.join(', ')}. Nothing was saved.`);
      const order = ids.map((id) => proc.steps.find((s) => s.stepId === id)!.stepNo);
      if (order.some((n, i) => i > 0 && n < order[i - 1])) return fail('VALIDATION', 'Steps must stay in the procedure order. Nothing was saved.');
      const plan: FixPlan = {
        issueKey: key,
        procedureId: proc.procedureId,
        pageId: proc.pageId,
        pageVersion: String(proc.version),
        proposedBy: v.actorId,
        proposalSource: source,
        status: 'proposed',
        agentNote: note.trim(),
        proposedCause: String(p.causeClass).replace('-', '_') as CauseClass,
        stages: ids.map((stepId, i) => ({ seq: i + 1, stepId })),
      };
      const snag: Snag = { ...c.snag, procedureId: proc.procedureId, procedureVer: String(proc.version) };
      await this.store.atomically([
        { kind: 'plan', value: plan },
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(key, v.actorId, source === 'agent' ? 'plan_proposed_by_agent' : 'plan_proposed', { procedureId: proc.procedureId, steps: ids.length }) },
      ]);
      return ok({ status: 'proposed' as const, stageCount: ids.length, procedureVer: proc.version });
    });
  }

  /** UI fallback when Rovo is unavailable: proposes every required step of the best matching procedure. */
  async proposeFromProcedure(caller: Caller, p: { issueKey: string }): Promise<Result<{ status: 'proposed'; stageCount: number; procedureVer: number; procedureId: string }>> {
    return this.safe(async () => {
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      const found = await this.findProcedure({ query: `${c.snag.rawText} ${c.snag.room}`, discipline: String(c.snag.discipline) });
      if (!found.ok) return found as Result<never>;
      const best = found.data.candidates[0];
      if (!best) return fail('NOT_FOUND', "I couldn't find a DemoDev procedure for this defect. Ask the approving engineer to add a method statement page labelled punchwalk-procedure.");
      const proc = (await this.loadProcedure(best.pageId)).procedure!;
      const r = await this.saveProposal(
        caller,
        { issueKey: c.snag.issueKey, pageId: best.pageId, stepIds: proc.steps.filter((s) => s.required).map((s) => s.stepId).join(','), causeClass: 'workmanship', causeNote: `Matches ${proc.procedureId} defect types; cause to be confirmed by the contractor's investigation.` },
        'user',
      );
      if (!r.ok) return r as Result<never>;
      return ok({ ...r.data, procedureId: proc.procedureId });
    });
  }

  // ---------- F5 plan approval ----------
  async reviewPlan(caller: Caller, p: { issueKey: string; decision: 'approve' | 'return'; removals?: { seq: number; reason: string }[] }): Promise<Result<{ state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      if (c.plan) {
        const sod = canApprovePlan(v.actorId, c.plan.proposedBy);
        if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      }
      if (v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approving engineer approves plans. Switch to Approver.');
      if (!c.plan || c.plan.status !== 'proposed') return fail('INVALID_STATE', 'There is no proposed plan to review.');
      if (!canDo(c.snag.state, p.decision === 'approve' ? 'approvePlan' : 'returnPlan')) return fail('INVALID_STATE', 'The root cause must be confirmed before the plan is approved.');
      const steps = new Map((c.procedure?.steps || []).map((s) => [s.stepId, s]));
      const removals = Array.isArray(p.removals) ? p.removals : [];
      for (const r of removals) {
        const st = c.plan.stages.find((s) => s.seq === Number(r.seq));
        const step = st && steps.get(st.stepId);
        if (!st) return fail('VALIDATION', `Plan has no stage ${r.seq}.`);
        if (step?.beforeClosing || step?.required) return fail('VALIDATION', `Stage ${r.seq} (${step.name}) is ${step.beforeClosing ? 'a before-closing' : 'a required'} step in ${c.plan.procedureId} and cannot be removed.`);
        if (!r.reason?.trim()) return fail('VALIDATION', `Give a reason for removing stage ${r.seq}.`);
      }
      const now = this.now();
      if (p.decision === 'return') {
        const plan: FixPlan = { ...c.plan, status: 'returned' };
        await this.store.atomically([
          { kind: 'plan', value: plan },
          { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'plan_returned') },
        ]);
        return ok({ state: c.snag.state });
      }
      const plan: FixPlan = {
        ...c.plan,
        status: 'approved',
        approvedBy: v.actorId,
        approvedAt: now,
        stages: c.plan.stages.map((s) => {
          const rm = removals.find((r) => Number(r.seq) === s.seq);
          return rm ? { ...s, removed: true, removalReason: rm.reason } : s;
        }),
      };
      const state = nextState(c.snag.state, 'approvePlan')!;
      await this.store.atomically([
        { kind: 'plan', value: plan },
        { kind: 'snag', value: { ...c.snag, state } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'plan_approved', { removals: removals.length }) },
      ]);
      try {
        await this.deps.jira.transition(c.snag.issueKey, 'indeterminate');
      } catch {
        /* Jira status is cosmetic here; the app state is the source of truth */
      }
      return ok({ state });
    });
  }

  // ---------- photos ----------
  async uploadPhoto(caller: Caller, p: { issueKey: string; dataUrl: string; sha: string }): Promise<Result<{ photoKey: string; sha: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(String(p?.dataUrl))) return fail('VALIDATION', 'Photo must be a JPEG, PNG or WebP image.');
      if (p.dataUrl.length > 230_000) return fail('VALIDATION', 'Photo is too large after compression (max about 170 KB).');
      if (!/^[a-f0-9]{64}$/.test(String(p.sha))) return fail('VALIDATION', 'Photo checksum must be a SHA-256 hex string.');
      const key = `${String(p.issueKey || 'new').toUpperCase()}/${p.sha.slice(0, 16)}`;
      await this.store.putPhoto(key, p.dataUrl);
      return ok({ photoKey: key, sha: p.sha });
    });
  }

  async getPhoto(_caller: Caller, p: { photoKey: string }): Promise<Result<{ dataUrl?: string }>> {
    return this.safe(async () => ok({ dataUrl: await this.store.getPhoto(String(p?.photoKey)) }));
  }

  // ---------- F6 stage recording ----------
  async recordStage(caller: Caller, p: { issueKey: string; seq: number; photoKey: string; photoSha: string; pinRoom?: string; reading?: number; note?: string }): Promise<Result<{ status: 'verified' | 'witness_pending' | 'rejected'; missing?: GateResult['missing'] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', "The contractor's engineer records stages. Switch to Contractor.");
      if (!c.plan || c.plan.status !== 'approved' || !canDo(c.snag.state, 'recordStage')) return fail('INVALID_STATE', 'Stages unlock after the plan is approved.');
      const seq = Number(p.seq);
      const statuses = stageStatuses(c);
      const st = statuses.find((s) => s.seq === seq);
      if (!st) return fail('VALIDATION', `Plan has no stage ${p.seq}.`);
      if (st.status === 'locked') return fail('VALIDATION', `Stage ${seq} is locked. Record stage ${statuses.find((s) => s.status === 'open' || s.status === 'rejected')?.seq ?? seq - 1} first.`);
      if (st.status === 'verified' || st.status === 'witness_pending') return fail('INVALID_STATE', `Stage ${seq} is already recorded.`);
      if (!p.photoKey || !/^[a-f0-9]{64}$/.test(String(p.photoSha))) return fail('VALIDATION', 'Each stage needs a photo.');
      const reused = await this.store.findRecordByPhotoSha(p.photoSha);
      if (reused) return fail('VALIDATION', `This photo was already used for ${reused.issueKey} stage ${reused.seq}. Take a new photo.`);
      const pinRoom = p.pinRoom || c.snag.room;
      const step = st.step;
      const reading = p.reading === undefined || p.reading === null || (p.reading as unknown) === '' ? undefined : Number(p.reading);
      if (step?.kind === 'test' && (reading === undefined || Number.isNaN(reading))) return fail('VALIDATION', `Stage ${seq} is a test: enter the reading${step.limit ? ` (${step.limit.unit})` : ''}.`);
      const pass = pinRoom === c.snag.room && (!step?.limit || readingPasses(step.limit, reading));
      const attempt = c.records.filter((r) => r.seq === seq).length + 1;
      const now = this.now();
      const rec: StageRecord = {
        key: `${c.snag.issueKey}#${seq}#${attempt}`,
        issueKey: c.snag.issueKey,
        seq,
        attempt,
        stepId: st.stepId,
        photoKey: p.photoKey,
        photoSha: p.photoSha,
        pinRoom,
        recordedBy: v.actorId,
        recordedAt: now,
        pass,
        ...(reading !== undefined ? { reading, readingUnit: step?.limit?.unit } : {}),
        ...(p.note ? { note: String(p.note).slice(0, 500) } : {}),
      };
      const ops: AtomicOp[] = [];
      // a previous rejected attempt is superseded by this one
      for (const old of c.records.filter((r) => r.seq === seq && !r.superseded)) ops.push({ kind: 'record', value: { ...old, superseded: true } });
      ops.push({ kind: 'record', value: rec });
      const nextRecords = [...c.records.map((r) => (r.seq === seq ? { ...r, superseded: true } : r)), rec];
      const g = evaluateGate({ ...c, records: nextRecords });
      const state = afterStageChange(g.allowed);
      ops.push({ kind: 'snag', value: { ...c.snag, state } });
      const status = !pass ? 'rejected' : step?.witness ? 'witness_pending' : 'verified';
      ops.push({ kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, `stage_${status}`, { seq, stepId: st.stepId, reading }) });
      await this.store.atomically(ops);
      return ok({ status, ...(status === 'rejected' ? { missing: g.missing.filter((m) => m.seq === seq) } : {}) });
    });
  }

  // ---------- F7 witness ----------
  async witnessStage(caller: Caller, p: { issueKey: string; seq: number; decision: 'witnessed' | 'rejected'; reason?: string }): Promise<Result<{ status: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      const rec = latestRecords(c.records).get(Number(p.seq));
      if (rec) {
        const sod = canWitness(v.actorId, rec.recordedBy);
        if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      }
      if (v.role !== 'witness') return fail('FORBIDDEN_ROLE', 'The QA witness signs hold points. Switch to Witness.');
      if (!canDo(c.snag.state, 'witnessStage')) return fail('INVALID_STATE', 'Nothing to witness yet.');
      const st = stageStatuses(c).find((s) => s.seq === Number(p.seq));
      if (!st || !rec) return fail('VALIDATION', `Stage ${p.seq} has not been recorded.`);
      if (!st.step?.witness) return fail('VALIDATION', `Stage ${p.seq} is not a hold point.`);
      if (st.status !== 'witness_pending') return fail('INVALID_STATE', `Stage ${p.seq} is ${st.status.replace('_', ' ')}.`);
      if (p.decision !== 'witnessed' && p.decision !== 'rejected') return fail('VALIDATION', 'Decision must be witnessed or rejected.');
      if (p.decision === 'rejected' && !p.reason?.trim()) return fail('VALIDATION', 'Say why you are rejecting it.');
      const now = this.now();
      const updated: StageRecord = { ...rec, witnessBy: v.actorId, witnessAt: now, witnessDecision: p.decision, ...(p.reason ? { note: `${rec.note ? rec.note + ' | ' : ''}Witness: ${p.reason}` } : {}) };
      const records = c.records.map((r) => (r.key === rec.key ? updated : r));
      const g = evaluateGate({ ...c, records });
      const state = afterStageChange(g.allowed);
      await this.store.atomically([
        { kind: 'record', value: updated },
        { kind: 'snag', value: { ...c.snag, state } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, p.decision === 'witnessed' ? 'stage_witnessed' : 'stage_witness_rejected', { seq: Number(p.seq) }) },
      ]);
      return ok({ status: p.decision === 'witnessed' ? 'verified' : 'rejected' });
    });
  }

  // ---------- F8 gate ----------
  async requestClose(caller: Caller, p: { issueKey: string }): Promise<Result<GateResult>> {
    return this.safe(async () => {
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      const v = await this.viewer(caller);
      const g = evaluateGate(c, v?.role === 'witness' ? { forSign: v.actorId } : {});
      if (!g.allowed && v) {
        const e = await this.audit(c.snag.issueKey, v.actorId, 'close_refused', { missing: g.missing.length });
        await this.store.addAudit(e);
      }
      return ok(g);
    });
  }

  async explainBlock(p: { issueKey: string }): Promise<Result<GateResult>> {
    return this.safe(async () => {
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', `${p?.issueKey} is not a HandoverLens snag.`);
      return ok(evaluateGate(c));
    });
  }

  async signAndClose(caller: Caller, p: { issueKey: string; spaceKey?: string }): Promise<Result<{ state: SnagState; reportUrl?: string; gate?: GateResult; jiraMoved: boolean }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      const g = evaluateGate(c, { forSign: v.actorId });
      const conflict = g.missing.find((m) => m.code === 'SIGNER_CONFLICT');
      if (conflict) return fail('SOD_VIOLATION', conflict.why, g);
      if (v.role !== 'witness') return fail('FORBIDDEN_ROLE', 'The QA witness signs and closes. Switch to Witness.', g);
      if (!g.allowed) return fail('GATE_BLOCKED', g.explanationText.split('\n')[0], g);
      if (!canDo(c.snag.state, 'sign')) return fail('INVALID_STATE', `Snag is ${STATE_LABEL[c.snag.state]}.`);
      const now = this.now();
      const signed: Snag = { ...c.snag, state: 'signed', signedBy: v.actorId, signedAt: now };
      await this.store.atomically([
        { kind: 'snag', value: signed },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'signed') },
      ]);
      let jiraMoved = false;
      try {
        jiraMoved = await this.deps.jira.transition(c.snag.issueKey, 'done');
      } catch {
        jiraMoved = false;
      }
      const closed: Snag = { ...signed, state: 'closed' };
      await this.store.atomically([
        { kind: 'snag', value: closed },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'closed', { jiraMoved }) },
      ]);
      // Who pays draft (F9) and the handover record (F10) follow the close.
      await this.draftPayerFor(caller, { issueKey: c.snag.issueKey });
      let reportUrl: string | undefined;
      const rep = await this.createHandoverReport(caller, { issueKey: c.snag.issueKey, spaceKey: p.spaceKey });
      if (rep.ok) reportUrl = rep.data.url;
      return ok({ state: 'closed' as SnagState, reportUrl, jiraMoved });
    });
  }

  /** Jira workflow validator: same gate, no signer check. Non-snag issues pass. */
  async validateClose(issueKey: string): Promise<{ result: boolean; errorMessage?: string }> {
    try {
      const c = await this.loadChain(String(issueKey));
      if (!c) return { result: true };
      if (c.snag.state === 'no_defect') return { result: true };
      const g = evaluateGate(c);
      const signedOrClosed = c.snag.state === 'signed' || c.snag.state === 'closed';
      if (signedOrClosed && g.allowed) return { result: true };
      if (g.allowed) return { result: false, errorMessage: `${issueKey}: the chain is complete but no witness has signed. Sign it in the Snag chain panel.` };
      return { result: false, errorMessage: shortGateMessage(issueKey, g) };
    } catch {
      return { result: false, errorMessage: 'HandoverLens could not check the fix chain. Try again.' };
    }
  }

  // ---------- F9 who pays ----------
  async draftPayerFor(caller: Caller, p: { issueKey: string }): Promise<Result<PayerDraft>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      if (!c.rca || c.rca.status !== 'confirmed') return fail('INVALID_STATE', 'Who pays is drafted from a confirmed root cause. The cause is not confirmed yet.');
      if (c.payer?.status === 'confirmed') return ok(c.payer);
      const wos = await this.store.listWorkOrders();
      const r = draftPayer({
        issueKey: c.snag.issueKey,
        causeClass: c.rca.causeClass,
        snagWoId: c.snag.woId,
        snagContractor: wos.find((w) => w.woId === c.snag.woId)?.contractorName,
        causedByWo: c.rca.causedByWo,
        causedByContractor: wos.find((w) => w.woId === c.rca!.causedByWo)?.contractorName,
        now: this.now(),
      });
      if (!r.ok) return fail('VALIDATION', r.error);
      await this.store.atomically([
        { kind: 'payer', value: r.draft },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'payer_drafted', { basis: r.draft.basis }) },
      ]);
      return ok(r.draft);
    });
  }

  async reviewPayer(caller: Caller, p: { issueKey: string; decision: 'confirm' }): Promise<Result<{ payer: PayerDraft }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no HandoverLens role.');
      if (v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approving engineer confirms who pays. Switch to Approver.');
      const payer = await this.store.getPayer(String(p?.issueKey));
      if (!payer) return fail('INVALID_STATE', 'No who-pays draft yet.');
      if (payer.status === 'confirmed') return ok({ payer });
      const next: PayerDraft = { ...payer, status: 'confirmed', confirmedBy: v.actorId, confirmedAt: this.now() };
      await this.store.atomically([
        { kind: 'payer', value: next },
        { kind: 'audit', value: await this.audit(payer.issueKey, v.actorId, 'payer_confirmed') },
      ]);
      return ok({ payer: next });
    });
  }

  // ---------- F10 handover record ----------
  async createHandoverReport(caller: Caller, p: { issueKey: string; spaceKey?: string }): Promise<Result<{ pageId: string; url: string; title: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown snag');
      if (c.snag.state !== 'closed') return fail('INVALID_STATE', 'The handover record is written once the snag is closed.');
      const settings = await this.store.getSettings();
      const spaceKey = p.spaceKey || settings.spaceKey;
      if (!spaceKey) return fail('VALIDATION', 'Set a Confluence space key on the setup page.');
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === c.snag.woId);
      const body = buildHandoverReport({ ...c, workorder: wo, name: (a) => this.nameOf(a, v) });
      let title = reportTitle(c.snag);
      const existing = await this.deps.confluence.findPageByTitle(spaceKey, title);
      if (existing) return ok({ pageId: existing.pageId, url: existing.url, title });
      let res = await this.deps.confluence.createPage(spaceKey, title, body, 'punchwalk-handover');
      if ('conflict' in res) {
        title = `${title} (2)`;
        res = await this.deps.confluence.createPage(spaceKey, title, body, 'punchwalk-handover');
        if ('conflict' in res) return fail('CONFLICT', 'A page with this title already exists.');
      }
      if (v) await this.store.addAudit(await this.audit(c.snag.issueKey, v.actorId, 'handover_report_created', { url: res.url }));
      return ok(res);
    });
  }

  // ---------- setup and seed ----------
  async getSetup(_caller: Caller): Promise<Result<{ settings: Settings; checks: { id: string; label: string; ok: boolean; hint: string }[] }>> {
    return this.safe(async () => {
      const s = await this.store.getSettings();
      const checks: { id: string; label: string; ok: boolean; hint: string }[] = [];
      let project: { ok: boolean; style?: string; issueTypes: string[] } = { ok: false, issueTypes: [] };
      if (s.projectKey) {
        try {
          project = await this.deps.jira.checkProject(s.projectKey);
        } catch {
          /* reported below */
        }
      }
      checks.push({ id: 'project', label: 'Jira project', ok: project.ok, hint: project.ok ? `${s.projectKey} found` : 'Create a company-managed Jira project (key HL) and enter its key.' });
      checks.push({ id: 'company', label: 'Company-managed (validator)', ok: project.style === 'classic', hint: project.style === 'classic' ? 'Validator can be attached to the Done transition.' : 'Team-managed projects cannot use the validator. The panel gate still works.' });
      checks.push({ id: 'issuetype', label: 'Issue type', ok: project.issueTypes.includes(s.issueTypeName || 'Task'), hint: `Snags are created as "${s.issueTypeName || 'Task'}".` });
      let space = false;
      if (s.spaceKey) {
        try {
          space = !!(await this.deps.confluence.spaceId(s.spaceKey));
        } catch {
          space = false;
        }
      }
      checks.push({ id: 'space', label: 'Confluence space', ok: space, hint: space ? `${s.spaceKey} reachable` : 'Install HandoverLens in Confluence too and enter a space key you can write to.' });
      const procs = await this.store.listProcedureCache();
      checks.push({ id: 'procedures', label: 'Method statements', ok: procs.length >= 2, hint: `${procs.length} procedure pages cached (MS-WP-03, MS-EL-02 after seeding).` });
      checks.push({ id: 'seed', label: 'Demo data', ok: !!s.seededAt, hint: s.seededAt ? `Loaded ${s.seededAt}. Wow snag: ${s.wowIssueKey}` : 'Press Load demo data.' });
      return ok({ settings: s, checks });
    });
  }

  async saveSetup(_caller: Caller, p: Partial<Settings>): Promise<Result<Settings>> {
    return this.safe(async () => {
      const s = await this.store.getSettings();
      const next: Settings = { ...s };
      if (p.projectKey !== undefined) {
        if (!/^[A-Z][A-Z0-9]{1,9}$/.test(String(p.projectKey))) return fail('VALIDATION', 'Project key looks wrong (for example HL).');
        next.projectKey = String(p.projectKey);
      }
      if (p.spaceKey !== undefined) next.spaceKey = String(p.spaceKey).trim() || undefined;
      if (p.issueTypeName !== undefined) next.issueTypeName = String(p.issueTypeName).trim() || 'Task';
      if (p.demoMode !== undefined) next.demoMode = !!p.demoMode;
      if (p.roleMap !== undefined && typeof p.roleMap === 'object') next.roleMap = p.roleMap;
      await this.store.putSettings(next);
      return ok(next);
    });
  }

  /** Loads DemoDev: units, work orders, two procedure pages, 20 snags (HL-3 is the wow snag on a fresh project). Idempotent. */
  async seedDemo(_caller: Caller, p: { reset?: boolean } = {}): Promise<Result<{ units: number; workorders: number; procedures: number; snags: number; wowIssueKey?: string; alreadySeeded: boolean }>> {
    return this.safe(async () => {
      const s = await this.store.getSettings();
      const units: Unit[] = allUnits();
      await this.store.putUnits(units);
      await this.store.putWorkOrders(WORK_ORDERS);

      // Procedures: Confluence pages when a space is set, else a local cache (still cited, marked local).
      const pageIds: Record<string, string> = { ...(s.procedurePageIds || {}) };
      let procCount = 0;
      for (const def of PROCEDURES) {
        const body = renderProcedurePage(def);
        let page: { pageId: string; url: string; version: number } | undefined;
        if (s.spaceKey) {
          try {
            const existing = await this.deps.confluence.findPageByTitle(s.spaceKey, def.title);
            if (existing) {
              const full = await this.deps.confluence.getPage(existing.pageId);
              page = { pageId: existing.pageId, url: existing.url, version: full?.version ?? 1 };
            } else {
              const created = await this.deps.confluence.createPage(s.spaceKey, def.title, body, 'punchwalk-procedure');
              if (!('conflict' in created)) page = { pageId: created.pageId, url: created.url, version: 1 };
            }
          } catch {
            page = undefined;
          }
        }
        const meta = page ? { pageId: page.pageId, title: def.title, version: page.version, url: page.url } : { pageId: `local-${def.procedureId}`, title: def.title, version: Math.round(Number(def.version) * 10), url: '' };
        let parsedOk = false;
        if (page) {
          const live = await this.loadProcedure(page.pageId, true);
          parsedOk = !!live.procedure;
        }
        if (!parsedOk) {
          const parsed = parseProcedurePage(body, meta);
          if (parsed.ok) await this.store.putProcedureCache(parsed.procedure);
        }
        pageIds[def.procedureId] = meta.pageId;
        procCount++;
      }

      if (s.seededAt && !p?.reset) {
        await this.store.putSettings({ ...s, procedurePageIds: pageIds });
        return ok({ units: units.length, workorders: WORK_ORDERS.length, procedures: procCount, snags: SEED_SNAGS.length, wowIssueKey: s.wowIssueKey, alreadySeeded: true });
      }
      if (!s.projectKey) return fail('VALIDATION', 'Set the Jira project key first.');

      const wos = WORK_ORDERS;
      const keys = await this.deps.jira.createIssues(
        s.projectKey,
        s.issueTypeName || 'Task',
        SEED_SNAGS.map((sn) => {
          const wo = findWorkOrder(wos, unitOf(sn.unitId), sn.discipline)!;
          return { summary: snagSummary(sn.unitId, sn.room, sn.rawText), description: snagDescription(sn.unitId, sn.room, sn.discipline, wo, sn.rawText) };
        }),
      );
      const nowMs = Date.parse(this.now());
      let wowIssueKey: string | undefined;
      const transitions: Promise<unknown>[] = [];
      for (let i = 0; i < SEED_SNAGS.length; i++) {
        const sn = SEED_SNAGS[i];
        const key = keys[i];
        if (sn.wow) wowIssueKey = key;
        const wo = findWorkOrder(wos, unitOf(sn.unitId), sn.discipline)!;
        const proc = PROCEDURES.find((d) => d.discipline === sn.discipline);
        const procedure = proc ? await this.store.getProcedureCache(pageIds[proc.procedureId]) : undefined;
        const chain = buildSeedChain(sn, key, wo, procedure, nowMs);
        const ops: AtomicOp[] = [{ kind: 'snag', value: chain.snag }];
        if (chain.rca) ops.push({ kind: 'rca', value: chain.rca });
        if (chain.plan) ops.push({ kind: 'plan', value: chain.plan });
        for (const r of chain.records) ops.push({ kind: 'record', value: r });
        if (chain.payer) ops.push({ kind: 'payer', value: chain.payer });
        ops.push({ kind: 'audit', value: { key: `${key}#${chain.snag.raisedAt}#seed`, issueKey: key, at: chain.snag.raisedAt, actor: SEED_ACTORS.qa, action: 'raised', detail: { seeded: true } } });
        await this.store.atomically(ops);
        if (chain.snag.state === 'closed') transitions.push(this.deps.jira.transition(key, 'done').catch(() => false));
        else if (['plan_approved', 'in_progress', 'chain_complete'].includes(chain.snag.state)) transitions.push(this.deps.jira.transition(key, 'indeterminate').catch(() => false));
      }
      await Promise.all(transitions);
      await this.store.putSettings({ ...s, procedurePageIds: pageIds, seededAt: this.now(), wowIssueKey });
      return ok({ units: units.length, workorders: wos.length, procedures: procCount, snags: keys.length, wowIssueKey, alreadySeeded: false });
    });
  }
}

// ---------- helpers ----------
export type PlanSnag = { issueKey: string; room: string; state: SnagState; stateLabel: string; bucket: 'open' | 'fixing' | 'verified'; discipline: string; rawText: string; woId: string; pinX?: number; pinY?: number; waitingOn: string };
export type PlanUnit = { unitId: string; floor: number; flat: string; typeId: string; openSnags: number; fixingSnags: number; verifiedSnags: number; worst: 'none' | 'open' | 'fixing' | 'verified'; waitingOn: string; snags: PlanSnag[] };
export type PlanView = { tower: string; projectKey?: string; seeded: boolean; wowIssueKey?: string; workorders: WorkOrder[]; units: PlanUnit[]; stats: { open: number; fixing: number; verified: number } };
export type ChainStage = { seq: number; stepId: string; status: string; step?: import('../core/types').Step; record?: StageRecord; recordedByName: string; witnessByName: string };
export type SnagChain = {
  snag: Snag; unit?: Unit; workorder?: WorkOrder; workorders: WorkOrder[]; rca?: Rca; plan?: FixPlan; procedure?: Procedure; pageChanged: boolean;
  stages: ChainStage[]; gate: GateResult; payer?: PayerDraft; audit: AuditEntry[]; viewer: { role: Role; actorId: string; demoMode: boolean } | null;
  names: Record<string, string>; stateLabel: string; waitingOn: string;
};

function waitingOnDetailed(state: SnagState, hasPlan: boolean, stages: ChainStage[]): string {
  if (state === 'plan_approved' || state === 'in_progress') {
    const wp = stages.find((s) => s.status === 'witness_pending');
    const next = stages.find((s) => s.status === 'open' || s.status === 'rejected');
    if (wp && !next) return `witness: hold point at step ${wp.seq}`;
    if (next) return `contractor: record step ${next.seq}${wp ? `; witness: step ${wp.seq}` : ''}`;
  }
  return waitingOn(state, hasPlan);
}

const clamp01 = (n: number) => Math.max(0.05, Math.min(0.95, Number(n)));

function unitOf(unitId: string) {
  const m = /^([A-Z])-(\d{2})-/.exec(unitId)!;
  return { tower: m[1], floor: Number(m[2]) };
}

export function snagSummary(unitId: string, room: string, raw: string): string {
  const t = raw.replace(/\s+/g, ' ').trim();
  return `[${unitId} · ${room}] ${t.length > 90 ? t.slice(0, 87) + '...' : t}`;
}

export function snagDescription(unitId: string, room: string, discipline: string, wo: WorkOrder | undefined, raw: string): string {
  return `${raw}\n\nUnit: ${unitId}\nRoom: ${room}\nDiscipline: ${discipline}\nWork order: ${wo ? `${wo.woId} (${wo.contractorName}, ${wo.trade})` : 'none'}\n\nRaised with HandoverLens. This issue closes only when its fix chain is complete and signed (see the Snag chain panel).`;
}

/** Builds a consistent seeded chain for a target state. */
export function buildSeedChain(sn: SeedSnag, key: string, wo: WorkOrder, procedure: Procedure | undefined, nowMs: number) {
  const t0 = nowMs - sn.daysAgo * 24 * HOUR;
  let t = t0;
  const at = (hours = 3) => new Date((t += hours * HOUR)).toISOString();
  const raisedAt = new Date(t0).toISOString();
  const snag: Snag = { issueKey: key, unitId: sn.unitId, room: sn.room, discipline: sn.discipline, rawText: sn.rawText, state: 'raised', raisedBy: SEED_ACTORS.qa, raisedAt, woId: wo.woId, pinX: sn.pinX, pinY: sn.pinY };
  const order: SnagState[] = ['raised', 'rca_recorded', 'rca_confirmed', 'plan_approved', 'in_progress', 'chain_complete', 'signed', 'closed'];
  const target = sn.target === 'closed' ? 'closed' : (sn.target as SnagState);
  const reach = (s: SnagState) => order.indexOf(target) >= order.indexOf(s);
  let rca: Rca | undefined;
  let plan: FixPlan | undefined;
  const records: StageRecord[] = [];
  let payer: PayerDraft | undefined;
  if (!procedure) return { snag, rca, plan, records, payer };

  const causeClass: CauseClass = sn.discipline === 'electrical' ? 'design' : 'workmanship';
  if (reach('raised') && order.indexOf(target) >= 0) {
    plan = {
      issueKey: key,
      procedureId: procedure.procedureId,
      pageId: procedure.pageId,
      pageVersion: String(procedure.version),
      proposedBy: SEED_ACTORS.qa,
      proposalSource: 'seed',
      status: 'proposed',
      agentNote: `Matches ${procedure.procedureId} defect types.`,
      proposedCause: causeClass,
      stages: procedure.steps.filter((s) => s.required).map((s, i) => ({ seq: i + 1, stepId: s.stepId })),
    };
    snag.procedureId = procedure.procedureId;
    snag.procedureVer = String(procedure.version);
  }
  if (target === 'raised') return { snag, rca, plan: sn.wow ? plan : undefined, records, payer };
  rca = {
    issueKey: key,
    method: sn.discipline === 'electrical' ? 'drawing check against rev' : 'moisture reading and opening up',
    causeClass,
    note: sn.discipline === 'electrical' ? 'Point installed to an earlier drawing revision.' : 'Joint or membrane failure at the wet area, found on inspection.',
    status: 'recorded',
    recordedBy: SEED_ACTORS.contractor,
    recordedAt: at(),
    evidence: { photoKey: `seed/${key}/rca`, photoSha: fakeSha(`${key}-rca`) },
  };
  snag.state = 'rca_recorded';
  if (!reach('rca_confirmed')) return { snag, rca, plan, records, payer };
  rca.status = 'confirmed';
  rca.confirmedBy = SEED_ACTORS.qa;
  rca.confirmedAt = at();
  snag.state = 'rca_confirmed';
  if (!reach('plan_approved')) return { snag, rca, plan, records, payer };
  plan!.status = 'approved';
  plan!.approvedBy = SEED_ACTORS.approver;
  plan!.approvedAt = at();
  snag.state = 'plan_approved';
  const stages = plan!.stages;
  const n = target === 'plan_approved' ? 0 : target === 'in_progress' ? Math.min(sn.recorded ?? 1, stages.length) : stages.length;
  for (let i = 0; i < n; i++) {
    const st = stages[i];
    const step = procedure.steps.find((s) => s.stepId === st.stepId)!;
    const recordedAt = at(4);
    const reading = step.limit ? (step.limit.op === '<=' ? Number((step.limit.value * 0.4).toFixed(2)) : step.limit.value * 50) : undefined;
    const r: StageRecord = {
      key: `${key}#${st.seq}#1`,
      issueKey: key,
      seq: st.seq,
      attempt: 1,
      stepId: st.stepId,
      photoKey: `seed/${key}/${st.seq}`,
      photoSha: fakeSha(`${key}-${st.seq}`),
      pinRoom: sn.room,
      recordedBy: SEED_ACTORS.contractor,
      recordedAt,
      pass: true,
      seeded: true,
      ...(reading !== undefined ? { reading, readingUnit: step.limit!.unit } : {}),
    };
    if (step.witness) {
      r.witnessBy = SEED_ACTORS.witness;
      r.witnessAt = at(1);
      r.witnessDecision = 'witnessed';
    }
    records.push(r);
  }
  if (n > 0) snag.state = 'in_progress';
  if (target === 'in_progress' || target === 'plan_approved') return { snag, rca, plan, records, payer };
  snag.state = 'chain_complete';
  if (target === 'chain_complete') return { snag, rca, plan, records, payer };
  snag.state = 'closed';
  snag.signedBy = SEED_ACTORS.witness;
  snag.signedAt = at();
  const d = draftPayer({ issueKey: key, causeClass, snagWoId: wo.woId, snagContractor: wo.contractorName, now: at(1) });
  if (d.ok) payer = { ...d.draft, status: 'confirmed', confirmedBy: SEED_ACTORS.approver, confirmedAt: at(1) };
  return { snag, rca, plan, records, payer };
}

export { roomsFor };
