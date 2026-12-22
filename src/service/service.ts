// SmartSnagFix application service. Every public method returns a Result and never throws.
// Check order in every write (doc 06): caller known -> separation of duties -> role -> state -> input.
import { SCREENS, driverOf, screenLink, type Screen, type ScreenTarget } from '../core/screens';
import type {
  AuditEntry, CauseClass, Discipline, FixPlan, GateResult, MaterialRate, PayerDraft, Persona, PersonaView, Procedure, Rca, Result, Role, Snag, SnagState, StageRecord, Step, Unit, WorkOrder,
  Inspection,
} from '../core/types';
import { CAUSE_CLASSES, DEMO_ROLES, DISCIPLINES, PERSONAS, ROLES, fail, internalFail, ok, readRole, readRoleMap } from '../core/types';
import { coverFor, dueFor, dueWords, externalView, fmtDate, liabilityEnds, orderTenantHistory, TENANT_HISTORY_STAGE, tenantHistoryWords, tenantStatus, type TenantStatus } from '../core/rera';
import { RULES, rulesFor, type RulesPack } from '../core/rules';
import { musterKey, siteDay } from '../core/muster';
import { atLocal, lastSiteTime, localHour, localParts, SITE_CLOSE_HOUR, SITE_OPEN_HOUR } from '../core/siteTime';
import { blankDraft, draftFromPack, packFromDraft, parseRulesPage, renderRulesPage } from '../core/rulesPage';
import { buildFlatReport, type FlatReportRow } from '../core/report';
import { esc } from '../core/html';
import { STARTER_PROCEDURES } from '../seed/starter';
import { guessDiscipline } from '../core/scope';
import { evaluateGate, holdBefore, shortGateMessage, stageStatuses, latestRecords, laneFor, QUICK_STEP, URGENT_SIGNS } from '../core/gate';
import { actorId, canApprovePlan, canConfirmRca, canWitness, personOf, roleOf, sameActor } from '../core/sod';
import { afterStageChange, canDo, nextState, statusBucket, waitingOn, STATE_LABEL, DONE_STATES } from '../core/state';
import { draftPayer } from '../core/payer';
import { checkClaim, claimPending, numbersOnlyMessage, numbersOnlyRedo, overAllowance, witnessHeadcount } from '../core/claim';
import { formatLimit } from '../core/limit';
import { keeperVerdict, KEEPER_REVIEW, KEEPER_STATE } from '../core/keeper';
import { appendHops, limitWords, HOPS_INDEX, MONEY_ACTIONS, hopsKey, type AgentId, type Hop, type HopState, type HopUnit, type HopWho } from '../core/hops';
import { contractorAudit, forContractor, rejectReason, usedPhotos, FRAMES, MAX_FINDING_PHOTOS, NOTE_MAX, TRANSCRIPT_MAX, approveBlock, cleanReasons, videoIn, visitClock, visitDue } from '../core/inspection';
import { boqCodeFor, checkArea, checkMeasured, checkQty } from '../core/boq';
import { MAX_DEFECT_ALLOWANCE_PCT } from '../core/portfolio';
import { claimLines, type ClaimLine } from '../core/claimLines';
import { MaterialsDesk } from './materialsDesk';
import { BillingDesk, reviewerRole } from './billing';
import { LegalDesk } from './legalDesk';
import { LegalSurfaces } from './legalSurfaces';
import { findPage, OLD_SPACE_NAME } from './pageTitles';
import type { Finding, LegalFlag, LegalRule, PinnedRules, SettingKey } from '../core/legalTypes';
import { checkSetting, citeOf, legalRules } from '../core/legal';
import { LEGAL_LABEL_TAG, parseSiteRulesPage, renderSiteRulesPage } from '../core/legalPage';
import { spaceHomeBody, type HomeArea } from '../core/spaceHome';
import { BOOK_LABEL } from '../core/propertyBook';
import { DEMO_HOA, DEMO_HOA_TITLE, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE } from '../seed/legalPages';
import { LoopDesk } from './loop';
import { RecheckDesk } from './recheck';
import { WalkDesk } from './qaWalk';
import { DisputeDesk } from './dispute';
import { APP_ACTOR } from '../core/thread';
import { validVisit, visitKey, visitWords, type VisitAnswer, type VisitMeta } from '../core/visitTime';
import { SendListDesk } from './sendList';
import { isHazard } from '../core/hazard';
import { parseSeverity, parseWalk, severityOf, suggestsQuickFix, SEVERITY_WORDS, WITHDRAWN_LABEL, CAPTURE_PROPERTY, type Severity } from '../core/severity';
import { LedgerDesk } from './ledger';
import { CHARGEABLE, repairAmount, type LedgerEntry } from '../core/ledger';
import { billRows } from '../core/bill';
import { VpDesk } from './vp';
import { FixerDesk, type ItemFixer } from './fixers';
import { appendStepToPage, replaceStepInPage, parseProcedurePage, readingPasses, renderProcedurePage, scoreProcedure } from '../core/procedure';
import { COMMON_AT, groupComebacks, limitsOf, tightenStep, WINDOW_DAYS, type ComebackStep, type ProcedureChange } from '../core/comebacks';
import { findWorkOrder, tradeName } from '../core/scope';
import { buildHandoverReport, reportTitle } from '../core/report';
import { allUnits, fakeSha, FLAT_TYPES, roomsFor, typeFor } from '../core/layout';
import { demoPlanRoomPoint } from '../seed/demoPlan';
import { photoBytes, photoSha, sha256Hex } from '../core/photo';
import { PhotoLookDesk } from './photoLook';
import { planRefs, readPlanImage } from './planImage';
import { captureTimeProblem, exifCapturedAt } from '../core/exif';
import { cleanDoorCode, doorCode, headcountPending, needsHeadcount, sampleForHeadcount, sampledForHeadcount, type CrewSources } from '../core/proof';
import { ACTIVITY_MAX, ACTIVITY_KEY, ACTIVITY_PREFIX, LOOK_ACTION, activityEntry, activityKey, activityTotals, groupRepeats, listActivity, lookActivity, type ActivityEntry, type ActivityTotals } from '../core/activity';
import { DEMO_DIRECTORY, DEMO_HOME_ZIP, DEMO_LEGAL_FLAG, PROCEDURES, SAMPLE_CLIP, SAMPLE_CLIP_URL, SEED_ACTORS, SEED_ENGINEER_AREAS, SEED_NAMES, SEED_SNAGS, STORY_SEED_INDEX, WORK_ORDERS, type SeedSnag } from '../seed/demodev';
import { isSeedPhoto, seedOwnerPhotoKey, seedPhotoKey, seedRaiseSpot } from '../seed/illustrations';
import { rankNearby, splitHandedBack, type NearbyContractor } from '../core/nearby';
import { FIXER_TRADES, fixerName, fixerTradeKey, publicSearch, validZip, type PublicSearch } from '../core/fixer';
import { ownerNext, type OwnerNext } from '../core/ownerNext';
import { approvedDirectory, type Fixer } from '../core/fixerNetwork';
import { DEMO_FIXERS } from '../seed/fixers';
import { approvalStatus } from '../core/materialsFlow';
import { hazardKind } from '../core/safety';
import { boxCenter, unitWords } from '../core/property';
import { IMPORT_BATCH, parsePunchCsv } from '../core/punchCsv';
import { scorecards } from '../core/scorecard';
import { DEMO_RA1_CSV, DEMO_RA2_CSV, DEMO_VOLT_RA1_CSV } from '../seed/runningBill';
import { PageMovedError, type AtomicOp, type Caller, type Deps, type Settings } from './ports';
import { PropertyBook } from './propertyBook';
import { checkTriageChange, residentBrief, TRIAGE_FIELDS, type ResidentBrief, type TriageChange, type TriageField } from '../core/residentBrief';
import { checkWalk, type Walk, type WalkSaved } from '../core/walk';
import { bytesToBase64 } from '../core/roomScan';
import { COMPARE_PROPERTY, compareLine, phasesOf, raiseAndFinal, raiseSpot, type Phase, type PhotoCompare } from '../core/compare';
import { CompareDesk } from './compare';
import { CROP_FILE, LOOK_PROPERTY, LOOK_SOURCE_NOTE, lookDiscipline, lookLine, lookSettled, lookTradeWords, shouldStartLook, type PhotoLook } from '../core/look';
import { buildReplay, chainKeys, replayState, type Replay, type ReplayItem } from '../core/replay';
import { GraphDesk, type GraphSyncStatus } from './graphSync';
import { BILLING_GROUP } from '../core/graphMap';
import { chainCard, laborLine, laborLinesOf } from '../core/phoneBlock';
import type { LaborAsk } from '../core/laborEvidence';
import { askDueDay, chargeNotice, type JobMoney } from '../core/crewMoney';

/** role is 'tenant' for the tenant persona: no staff role, so every role check refuses. */
export type RecordStatus = 'verified' | 'witness_pending' | 'headcount_pending' | 'rejected';
export type Viewer = { accountId: string; role: Role | 'tenant'; actorId: string; demoMode: boolean; persona: Persona; company?: string; unitId?: string; ownProperty?: boolean };

export const DEFAULT_COMPANY = 'AquaSeal Contractors';
export const DEFAULT_TENANT_UNIT = 'A-12-1204';
/** The site day a crew member last entered a unit's door code correctly (doorProblem). */
const doorTodayKey = (accountId: string, unitId: string) => `doorToday:${accountId}:${unitId}`;
const TENANT_ACTOR = (unitId: string) => `tenant:${unitId}`;
/** The words at the top of a crew's repair request; the phone's job card follows them. */
/** The one sentence the crew read above the step recorder: who, which item, where. The job card sits folded below it. */
export const portalIntro = (snag: Pick<Snag, 'issueKey' | 'lane' | 'room'>, unit: string, contractor?: string) => {
  const who = (s: string) => (contractor ? `${contractor}: ${s}` : s[0].toUpperCase() + s.slice(1));
  return snag.lane === 'quick'
    ? who(`fix ${snag.issueKey}, ${unit}, ${snag.room}, then add an after photo below. Someone from the builder's team checks it.`)
    : who(`prove each step of ${snag.issueKey}, ${unit}, ${snag.room}, with a photo below. Critical steps need a short video.`);
};
/** The panel's button that brings an issue made straight in Jira into SmartSnagFix (static/building/src/Chain.tsx). */
export const BRING_IN_BUTTON = 'Bring into SmartSnagFix';

const HOUR = 3600_000;
/** Demo items deleted in Jira: Reset and Run setup again leave them out (forgetDeleted). */
const JIRA_DELETED = 'jiraDeleted';
export const removedWords = (n: number) => `Removed ${n} ${n === 1 ? 'item' : 'items'} deleted in Jira.`;

type RaiseInput = { unitId: string; room: string; discipline: string; rawText: string; pinX?: number; pinY?: number; onPlan?: boolean; dataUrl?: string; urgent?: boolean; picked?: string; pickReason?: string };
type Raised = { issueKey: string; woId: string; lane: 'quick' | 'proven'; contractor?: string; due: string; planFrom?: string; planName?: string };
/** One CSV row's claim in storage: when it was taken, the Jira issue once made, and whether the try that made it failed. */
type ImportHold = { at: string; issueKey?: string; stopped?: boolean };
export type ImportBatch = {
  created: { row: number; issueKey: string; contractor?: string }[];
  /** Rows an earlier run of the same file raised. */
  already?: { row: number; issueKey: string }[];
  /** Rows another call is raising now, or one that stopped before saving which issue it made. */
  held?: { row: number; reason: string }[];
  bad: { row: number; reason: string }[];
  next?: number;
  total: number;
};
// A raise call ends within the 25-second resolver limit, so a hold this old has no call behind it.
const importStale = (h: ImportHold, now: string) => Date.parse(now) - Date.parse(h.at) >= 2 * 60_000;
const importHeldWords = (h: ImportHold | undefined, now: string) =>
  h?.issueKey ? `Being added as ${h.issueKey} right now. Try again in a minute.`
  : !h || !importStale(h, now) ? 'Being added by another import right now. Try again in a minute.'
  : 'An earlier import stopped while adding this row. Check Jira for it before adding it by hand.';
/** Jira issue property with a read-only gate snapshot for outside agents (the assignable agent). Never read by the gate. */
export const GATE_PROPERTY = 'handoverlens.gate';

export type TriageQueue = { items: { issueKey: string; unitLabel: string; room: string; trade: string; urgent: boolean; waitingSince: string; link: string; /** field: a phone capture. */ source: 'tenant' | 'field' }[]; total: number; message?: 'No owner reports are waiting for the site engineer\'s review.' };

/** One punch item's stored chain, as loadChain reads it. */
type Chain = NonNullable<Awaited<ReturnType<HandoverService['loadChain']>>>;
const HOP_STATE: Record<'open' | 'fixing' | 'verified', HopState> = { open: 'open', fixing: 'held', verified: 'ok' };
/** One item's job card on the Agents lens (getAgentCard). */
export type AgentCard = {
  issueKey: string; unitId: string; step?: { seq: number; name: string; limit?: string }; evidence?: string; frames: string[]; transcript?: string; hops: Hop[];
  decider: HopWho & { decided?: 'approved' | 'rejected'; at?: string }; sentence: string; action: { label: string; resolver: 'witnessStage' | 'open' };
};

/** Punch items per Teamwork Graph push in Sync now (each loads a chain and its audit). */
const GRAPH_SYNC_BATCH = 20;

/** Demo items a reset builds side by side (each writes only its own item, its Jira issue and its properties). */
const SEED_GROUP = 5;

/** Page property the procedure keeper writes on each procedure page (its verdict, for CQL and reports). */
const KEEPER_KEY = 'smartsnagfix-keeper';
/** procedureId to the last version a person approved (or the demo wrote). */
const BASELINE_KEY = 'procedureBaseline';
/** Where Reset's page refresh stopped when its call ran out of time: the next call carries on from there. */
const REFRESH_AT = 'resetPagesAt';
/** Pages Reset's refresh writes side by side; the time budget is checked between groups. */
const PAGE_GROUP = 4;
/** How long a new Jira issue may be missing from search before the demo load makes it again. */
const SEARCH_LAG_MS = 90_000;
type ProposeInput = { kind?: unknown; procedureId?: unknown; stepName?: unknown; evidence?: unknown; comebackKeys?: unknown; reading?: unknown; limit?: unknown; to?: unknown };
/** The demo's waiting procedure change (fictional words): a step that seals the joint the 3 comebacks failed at. */
const DEMO_DRAFT = { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', reading: 'All three came back where the tile meets the tub or shower: the grout at that joint cracked.' };
/** A procedure page's approved body: its version and the hash of its storage body. */
type Baseline = { v: number; h: string };
const bodyHash = (body: string) => sha256Hex(new TextEncoder().encode(body) as Uint8Array<ArrayBuffer>);
const baselineOf = async (p: { version: number; body: string }): Promise<Baseline> => ({ v: p.version, h: await bodyHash(p.body) });

export class HandoverService {
  constructor(protected deps: Deps) {
    // The demo's read-only VP is never taken for a Jira admin (an admin may certify, set rates and change setup), even
    // when the person playing it is one. Real roles and real admins are untouched: this only reads in demo mode.
    const jira = deps.jira;
    const isAdmin = async (accountId: string) => !(await this.demoVp(accountId)) && jira.isAdmin(accountId);
    // A proxy, not a copy: every other call and field is the same Jira object's own.
    this.deps = { ...deps, jira: new Proxy(jira, { get: (t, k) => { if (k === 'isAdmin') return isAdmin; const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } }) };
  }

  private async demoVp(accountId: string): Promise<boolean> {
    return (await this.store.getPersona(accountId)) === 'vp' && !!(await this.store.getSettings()).demoMode;
  }

  /** The active rules: an approved Local rules page if there is one, else the chosen shipped pack. */
  private rulesOf(s: Settings): RulesPack {
    return s.rulesPack === 'custom' && s.customRules ? s.customRules : rulesFor(s.rulesPack);
  }

  protected now() {
    return this.deps.now ? this.deps.now() : new Date().toISOString();
  }
  private rand() {
    return this.deps.rand ? this.deps.rand() : Math.random().toString(36).slice(2, 8);
  }
  protected get store() {
    return this.deps.store;
  }

  /**
   * Writes a chain change, then publishes the gate snapshot on the issue for outside agents. The snapshot is output
   * only: the panel, the validator and every check here read the chain from Forge storage, never from the property.
   */
  private async commit(ops: AtomicOp[]) {
    await this.store.atomically(ops);
    await this.afterCommit(ops);
  }

  /**
   * What follows a saved chain change. Every part is output only and swallows its own errors, and none reads what
   * another writes, so they run side by side on one read of the chain (live 15 Dec: sign and close took 8 to 10 s).
   */
  private async afterCommit(ops: AtomicOp[]) {
    const key = ops.find((o) => o.kind === 'snag')?.value.issueKey ?? (ops[0]?.value as { issueKey?: string } | undefined)?.issueKey;
    // The review loop: an event that waits on a decision tells its reviewer (never throws, never undoes the commit).
    const entry = ops.find((o) => o.kind === 'audit')?.value as AuditEntry | undefined;
    const snag = ops.find((o) => o.kind === 'snag')?.value as Snag | undefined;
    const chain = key ? await this.loadChain(key).catch(() => undefined) : undefined;
    await Promise.all([
      key && this.publishGate(key, chain),
      key && this.tellOwner(key).catch(() => undefined),
      key && this.refreshJobCard(key, undefined, chain).catch(() => undefined),
      entry && snag && this.loop.afterEvent(entry, snag, chain),
      // The back-charge ledger follows who pays, and the contractor assigned (a notice on record).
      key && ops.some((o) => o.kind === 'payer' || (o.kind === 'audit' && o.value.action === 'contractor_assigned')) && this.ledger.sync(key, chain),
      // The item's handoverlens.legal property and graph lines (src/service/legalSurfaces.ts). Never throws.
      key && this.legalSurfaces.publish(key).catch(() => undefined),
    ]);
  }

  /**
   * The phone's job card in the crew's repair request description (src/core/phoneBlock.ts): rewritten only when it
   * changes, so a chain write that leaves the steps alone costs one storage read.
   */
  /** labor: the card's evidence request lines (SSF1 labor); left out, the ones the stored card has stay. */
  protected async refreshJobCard(issueKey: string, requestKey?: string, chain?: Chain, labor?: string[]): Promise<void> {
    const c = chain ?? (await this.loadChain(issueKey));
    const req = requestKey ?? c?.snag.portalRequestKey;
    if (!c || !req) return;
    const s = await this.store.getSettings();
    const unit = await this.store.getUnit(c.snag.unitId);
    const due = dueFor(externalView(c.snag), this.now(), unit?.handoverDate ?? s.possessionDate, this.rulesOf(s), s.serviceTargetDays);
    const metaKey = `jobCard:${req}`;
    const stored = await this.store.getMeta<string>(metaKey);
    const words = unitWords(unit, c.snag.unitId, s.property);
    const card = [chainCard(c, { unit: words, due: due.dueAt?.slice(0, 10), door: !!s.doorCodes, done: DONE_STATES.includes(c.snag.state) || c.snag.state === 'signed' }), ...(labor ?? laborLinesOf(stored))].join('\n');
    const contractor = c.snag.woId ? (await this.store.listWorkOrders()).find((w) => w.woId === c.snag.woId)?.contractorName : undefined;
    const intro = portalIntro(c.snag, words, contractor);
    // Stored with the intro, so a card written before the intro changed is written again.
    const text = `${intro}\n\n${card}`;
    if (stored === text) return;
    await this.deps.jira.setDescription(req, intro, card);
    await this.store.putMeta(metaKey, text);
  }

  /** Owner reports: when the owner-facing status changes, post it on their portal request (JSM emails them). */
  private async tellOwner(issueKey: string): Promise<void> {
    const sn = await this.store.getSnag(issueKey);
    if (!sn?.ownerRequestKey) return;
    const st = await this.ownerStatus(sn);
    if (st.label === sn.ownerNotified) return;
    await this.deps.jira.commentOnRequest(sn.ownerRequestKey, `${st.label}. ${st.detail}`);
    // Each notice is a row on the item's trail (the bell mark), not only the last label.
    await this.store.atomically([{ kind: 'snag', value: { ...sn, ownerNotified: st.label } }, { kind: 'audit', value: await this.audit(sn.issueKey, APP_ACTOR, 'owner_told', { line: st.label }) }]);
  }

  private async ownerStatus(sn: Snag): Promise<{ label: string; detail: string }> {
    const s = await this.store.getSettings();
    const unit = await this.store.getUnit(sn.unitId);
    const rules = this.rulesOf(s);
    const recs = latestRecords(await this.store.listRecords(sn.issueKey));
    const plan = await this.store.getPlan(sn.issueKey);
    const total = sn.lane === 'quick' ? 1 : (plan?.stages.filter((x) => !x.removed).length ?? 0);
    const due = dueFor(externalView(sn), this.now(), unit?.handoverDate ?? s.possessionDate, rules, s.serviceTargetDays);
    const t = tenantStatus({ state: sn.state, triage: sn.triage, stepsDone: [...recs.values()].filter((r) => r.pass).length, stepsTotal: total, due, signedAt: sn.signedAt, triageNote: sn.triageNote, sameAs: sn.duplicateOf }, rules);
    return t.label === 'Proven' ? { label: t.label, detail: `${t.detail} Is it fixed? Open this request to say yes or no.` } : t;
  }

  /**
   * A homeowner's portal request ("Report a problem in my home") becomes a punch item waiting for QA. The unit comes
   * from the owner's email (owner list) or a unit number in their words; if neither matches we ask, never guess.
   */
  async ingestOwnerReport(requestKey: string): Promise<Result<{ issueKey?: string; asked?: boolean }>> {
    return this.safe(async () => {
      const s = await this.store.getSettings();
      if (!s.portal || !s.projectKey || !requestKey.startsWith(`${s.portal.projectKey}-`)) return fail('NOT_FOUND', 'Not a portal request.');
      const req = await this.deps.jira.readPortalRequest(requestKey);
      if (!req) return fail('NOT_FOUND', 'Request not readable.');
      // Only the owner request type; repair-step requests are ours.
      if (!s.portal.ownerRequestTypeId || req.requestTypeId !== s.portal.ownerRequestTypeId) return fail('NOT_FOUND', 'Not an owner report.');
      if ((await this.store.listSnags()).some((x) => x.ownerRequestKey === requestKey)) return fail('INVALID_STATE', 'Already a punch item.');
      const units = (await this.store.listUnits()).filter((u) => u.typeId !== 'common');
      const words = `${req.summary}\n${req.description}`;
      const { unit, byEmail } = matchUnit(units, words, req.reporterEmail);
      if (!unit) {
        await this.deps.jira.commentOnRequest(requestKey, 'Thank you for reporting it. Which home is this? Reply with your unit number (for example 1204) so we can send it to the right team.');
        return ok({ asked: true });
      }
      // No room named: leave it for QA to pick at triage rather than guess.
      const room = roomIn(unit, words);
      const discipline = guessDiscipline(words);
      const wo = findWorkOrder(await this.store.listWorkOrders(), unit, discipline);
      const raw = (req.description || req.summary).trim().slice(0, 2000) || req.summary;
      const [issueKey] = await this.deps.jira.createIssues(s.projectKey, s.issueTypeName || 'Task', [
        { summary: snagSummary(unitWords(unit, unit.unitId, s.property), room || 'room not given', req.summary || raw), description: snagDescription(unitWords(unit, unit.unitId, s.property), room || 'not given', discipline, wo, raw) },
      ]);
      const now = this.now();
      const snag: Snag = { issueKey, unitId: unit.unitId, room, discipline, rawText: raw, state: 'raised', raisedBy: TENANT_ACTOR(unit.unitId), raisedAt: now, woId: wo?.woId ?? '', source: 'tenant', triage: 'pending', stage: 'warranty', lane: laneFor(discipline, raw), ownerRequestKey: requestKey, ...(URGENT_SIGNS.test(words) ? { urgent: true } : {}) };
      if (req.photoDataUrl) {
        const sha = await photoSha(req.photoDataUrl);
        if (sha) {
          snag.photoKey = `${issueKey}/${sha.slice(0, 16)}`;
          await this.store.putPhoto(snag.photoKey, req.photoDataUrl);
        }
      }
      await this.deps.jira.linkIssues(requestKey, issueKey).catch(() => undefined);
      await this.commit([{ kind: 'snag', value: snag }, { kind: 'audit', value: await this.audit(issueKey, snag.raisedBy, 'raised', { source: 'tenant', requestKey, unitId: unit.unitId, matchedBy: byEmail.includes(unit) ? 'email' : 'unit number' }) }]);
      return ok({ issueKey });
    });
  }

  /** The owner, in the portal, on their own request: status, and "is it fixed?" once it is verified. */
  private async ownerOf(caller: Caller, requestKey: string): Promise<{ sn: Snag } | Result<never>> {
    if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
    const key = String(requestKey ?? '').toUpperCase();
    const sn = (await this.store.listSnags()).find((x) => x.ownerRequestKey === key);
    if (!sn) return fail('NOT_FOUND', 'Not an owner report.');
    const req = await this.deps.jira.readPortalRequest(key);
    if (!req || req.reporterAccountId !== caller.accountId) return fail('FORBIDDEN_ROLE', 'Only the person who reported it can answer.');
    return { sn };
  }

  /**
   * card: the item as the owner home draws it (photos, step rail, due date, warranty); next: "What happens next"
   * (ownerNextOf, no Jira link: the owner has no Jira seat); rules: the pack summary for dates and the rights picture.
   */
  async ownerView(caller: Caller, p: { requestKey: string }): Promise<Result<{ issueKey: string; room: string; label: string; detail: string; canConfirm: boolean; confirmed: boolean; comeback?: string; look?: PhotoLook; pinPhoto?: string; card?: TenantSnag; comebackCard?: TenantSnag; next?: OwnerNext; rules?: RulesSummary }>> {
    return this.safe(async () => {
      const o = await this.ownerOf(caller, p?.requestKey);
      if ('ok' in o) return o;
      const st = await this.ownerStatus(o.sn);
      const back = (await this.store.listSnags()).find((x) => x.comebackOf === o.sn.issueKey);
      const comeback = back?.issueKey;
      // The photo read: the reading once one ran, or the owner's own photo to tap while the repair is open and none has.
      const open = !DONE_STATES.includes(o.sn.state);
      const look = await this.readLook(o.sn.issueKey);
      const again = !look || shouldStartLook(look, Date.parse(this.now()));
      const pinPhoto = open && again && o.sn.photoKey ? await this.store.getPhoto(o.sn.photoKey) : undefined;
      const s = await this.store.getSettings();
      const unit = await this.store.getUnit(o.sn.unitId);
      // The comeback's own card (its step rail and due date) under the reopened one: "We reopened it as" goes there.
      const extra = unit ? { card: withFixer(await this.tenantSnagOf(o.sn, unit, s, this.now(), new Set(comeback ? [o.sn.issueKey] : [])), (await this.fixers.itemJobs()).get(o.sn.issueKey)), ...(back && back.unitId === unit.unitId ? { comebackCard: await this.tenantSnagOf(back, unit, s, this.now(), new Set()) } : {}), ...(await this.ownerNextOf(o.sn, unit, s).then((next) => (next ? { next } : {}))), rules: rulesSummary(this.rulesOf(s)) } : {};
      return ok({ issueKey: o.sn.issueKey, room: o.sn.room, label: st.label, detail: st.detail, canConfirm: DONE_STATES.includes(o.sn.state) && o.sn.state !== 'no_defect' && !o.sn.ownerConfirmedAt && !comeback, confirmed: !!o.sn.ownerConfirmedAt, ...(comeback ? { comeback } : {}), ...(look ? { look } : {}), ...(pinPhoto && this.deps.looker ? { pinPhoto } : {}) , ...extra });
    });
  }

  /** "Is it fixed?" Yes is recorded. No opens a comeback punch item (proven repair) linked to the closed one. */
  async ownerConfirm(caller: Caller, p: { requestKey: string; fixed: boolean; note?: string }): Promise<Result<{ comeback?: string }>> {
    return this.safe(async () => {
      const o = await this.ownerOf(caller, p?.requestKey);
      if ('ok' in o) return o;
      return this.confirmFixed(o.sn, p);
    });
  }

  /** The same "Is it fixed?" from the owner view in the app (persona Owner), for an item in the owner's own unit. */
  async tenantConfirmFixed(caller: Caller, p: { ref: string; fixed: boolean; note?: string }): Promise<Result<{ comeback?: string }>> {
    return this.safe(async () => {
      const tv = await this.tenantViewer(caller);
      if ('ok' in tv) return tv;
      const sn = await this.store.getSnag(String(p?.ref ?? ''));
      if (!sn || sn.unitId !== tv.unitId) return fail('NOT_FOUND', 'That item is not in your home.');
      if ((await this.store.listSnags()).some((x) => x.comebackOf === sn.issueKey)) return fail('INVALID_STATE', 'You already told us it is not fixed; it was reopened.');
      if (sn.ownerConfirmedAt) return fail('INVALID_STATE', 'You already said it is fixed.');
      return this.confirmFixed(sn, { fixed: p?.fixed === true, note: p?.note });
    });
  }

  protected async confirmFixed(sn: Snag, p: { fixed: boolean; note?: string }): Promise<Result<{ comeback?: string }>> {
    {
      if (!DONE_STATES.includes(sn.state) || sn.state === 'no_defect') return fail('INVALID_STATE', 'It is not marked fixed yet.');
      const actor = TENANT_ACTOR(sn.unitId);
      if (p.fixed) {
        await this.store.atomically([{ kind: 'snag', value: { ...sn, ownerConfirmedAt: this.now() } }, { kind: 'audit', value: await this.audit(sn.issueKey, actor, 'owner_confirmed') }]);
        return ok({});
      }
      const note = String(p.note ?? '').trim().slice(0, 1000);
      // Waits for QA triage: QA marks which step of the original procedure failed before it is routed.
      const { issueKey } = await this.recheck.openComeback(sn, { actor, raw: `Came back after ${sn.issueKey}: ${note || sn.rawText}`, why: `The owner says ${sn.issueKey} is not fixed.`, source: 'tenant' });
      // The original's word flips to Came back on the phones once the comeback exists.
      await this.commit([{ kind: 'snag', value: { ...sn, ownerRequestKey: undefined, cameBackAs: issueKey } }, { kind: 'audit', value: await this.audit(sn.issueKey, actor, 'owner_not_fixed', { comeback: issueKey }) }]);
      if (sn.ownerRequestKey) await this.deps.jira.commentOnRequest(sn.ownerRequestKey, `Thanks for telling us. We reopened it as ${issueKey}; this time every repair step is checked.`).catch(() => undefined);
      return ok({ comeback: issueKey });
    }
  }

  /** Gate result, missing steps with citations, who it waits on, chain version and time. No notes, names or who pays. */
  async publishGate(issueKey: string, loaded?: Chain): Promise<void> {
    let c: Chain | undefined;
    try {
      c = loaded ?? (await this.loadChain(issueKey));
    } catch {
      return;
    }
    if (!c) return;
    const chain = c;
    // The bill check reads each item's part and its work order's snapshot, so they follow every write to the chain.
    // The bill, the two issue properties and the graph push read only the chain and write apart, so they run together.
    const props = async () => {
      // What the status property below can reuse instead of reading it again.
      const known: Parameters<RecheckDesk['publishStatus']>[1] = { snag: chain.snag };
      try {
        [known.audit, known.settings] = await Promise.all([this.store.listAudit(issueKey), this.store.getSettings()]);
      } catch {
        /* the status property reads what it lacks itself */
      }
      const gate = async () => {
        const settings = known.settings;
        if (!known.audit || !settings) return;
        const g = evaluateGate(chain, { now: this.now() });
        // Tally's answer ends on the tower: the item's unit with its panel.
        const towerUrl = await this.deps.towerUrl?.(`flat=${encodeURIComponent(chain.snag.unitId)}&snag=${encodeURIComponent(issueKey)}`).catch(() => undefined);
        await this.deps.jira.setIssueProperty(issueKey, GATE_PROPERTY, {
          allowed: g.allowed,
          headline: g.explanationText.split('\n')[0],
          missing: g.missing.map((m) => ({ code: m.code, step: m.seq ?? null, name: m.name ?? null, why: m.why, citation: m.citation ? { page: m.citation.pageTitle, step: m.citation.stepNo, url: m.citation.url } : null })),
          waitingOn: chain.snag.triage === 'pending' || !chain.snag.woId || chain.snag.lane === 'quick' ? waitFor(chain.snag, !!chain.plan) : waitingOnDetailed(chain.snag.state, !!chain.plan, stageStatuses(chain)),
          // Claims over the allowance, with the reviewer as a role only. No names and no engineer's note: anyone who can
          // browse the issue reads this property (other contractors, outside agents). list-claims shows the note by role.
          claims: claimLines(chain).map((l) => ({
            step: l.seq,
            claimed: l.claimed,
            status: l.status,
            by: l.reviewedBy ? reviewerRole(l.reviewedBy, settings) : null,
            citation: l.citation ? { page: l.citation.pageTitle, step: l.citation.stepNo, url: l.citation.url } : null,
          })),
          chainVersion: known.audit.length,
          updatedAt: this.now(),
          ...(towerUrl ? { towerUrl } : {}),
        });
      };
      await Promise.all([
        // The snapshot is a convenience for outside agents; a failed write never blocks the chain.
        gate().catch(() => undefined),
        // My reports on the phones (handoverlens.status): its own try, queued for the daily nudge when Jira refuses it.
        this.recheck.publishStatus(issueKey, known).catch(() => undefined),
      ]);
    };
    await Promise.all([
      this.billing.chainChanged(chain, { snapshots: !this.billBatch }).catch(() => undefined),
      props(),
      // Teamwork Graph: the item's proof record follows every chain write (a demo build pushes its items in one go after).
      this.graphBatch ? this.graphBatch.add(issueKey) : this.graph.chainChanged(chain).catch(() => undefined),
    ]);
  }

  /** Set while a demo build publishes many items: their graph records go up together, in batches, at the end. */
  private graphBatch?: Set<string>;
  /** Set while a demo build writes its items: bill parts are kept, and every snapshot is computed once at its end. */
  private billBatch = false;
  protected get graph(): GraphDesk {
    return new GraphDesk({ deps: this.deps, store: this.store, now: () => this.now(), loadChain: (k) => this.loadChain(k), names: (a, s) => this.graphNames(a, s), heldLines: (w, s) => this.billing.heldLines(w, s), moneyAll: (w, s) => this.billing.moneyAll(w, s) });
  }

  /**
   * Display names for the graph: the demo's fictional people, the person's Jira name, or the role. Never an account id,
   * a phone digit or an email (Jira names are read as the user, so a trigger with no user falls back to the role).
   */
  private async graphNames(actors: string[], s: Settings): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const ask: string[] = [];
    for (const a of actors) {
      const person = personOf(a);
      const role = roleOf(a);
      const persona = s.demoMode && !s.property && role ? SEED_NAMES[SEED_ACTORS[role as keyof typeof SEED_ACTORS]] : undefined;
      const fixed = SEED_NAMES[a] ?? persona ?? (person.startsWith('tenant') ? 'Owner' : person.startsWith('wa:') ? 'WhatsApp crew' : undefined);
      if (fixed) out[a] = fixed;
      else if (person && !person.includes(':')) ask.push(a);
    }
    const people = [...new Set(ask.map(personOf))];
    const found: Record<string, string> = {};
    for (let i = 0; i < people.length && this.deps.people; i += 10) Object.assign(found, await this.deps.people.names(people.slice(i, i + 10)).catch(() => ({})));
    for (const a of ask) out[a] = found[personOf(a)] ?? (roleOf(a) ? `a teammate (${roleOf(a)})` : 'a teammate');
    return out;
  }
  private async graphFlush(): Promise<void> {
    const keys = [...(this.graphBatch ?? [])];
    this.graphBatch = undefined;
    if (keys.length) await this.graph.syncKeys(keys).catch(() => undefined);
  }

  /** Admin line: what is in Teamwork Graph. Jira admins only (as setup). */
  async graphStatus(caller: Caller): Promise<Result<GraphSyncStatus>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      return ok(await this.graph.status());
    });
  }

  /**
   * Admin: push every punch item again (after connecting, or to fix a failed push). Forge stops a call at 25 s, so it
   * pushes batches until the time budget is used and returns next (the index to send as from); the page calls again.
   */
  async syncGraph(caller: Caller, p: { from?: number } = {}): Promise<Result<{ pushed: number; failed: number; status: GraphSyncStatus; removedDeleted?: number; next?: number; total?: number }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      if (!(await this.graph.status()).connected) return fail('INVALID_STATE', 'Not connected to Teamwork Graph yet. In Atlassian Administration open Connected apps, SmartSnagFix, Connections, and connect it.');
      const from = Math.max(0, Math.floor(Number(p?.from ?? 0)) || 0);
      // Items deleted in Jira leave the graph instead of being pushed again (once, on the first call).
      const removedDeleted = from === 0 ? await this.sweepDeleted() : 0;
      const r = await this.syncGraphFrom(from);
      return ok({ pushed: r.pushed, failed: r.failed, status: await this.graph.status(), ...(removedDeleted ? { removedDeleted } : {}), ...(r.next !== undefined ? { next: r.next, total: r.keys.length } : {}) });
    });
  }

  /** Pushes items from index from (in issue order) in batches while the time budget lasts; next: where to carry on. */
  private async syncGraphFrom(from: number): Promise<{ pushed: number; failed: number; next?: number; keys: string[] }> {
    if (from === 0) await this.graph.syncBillingGroup();
    const keys = (await this.store.listSnags()).map((x) => x.issueKey).sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]) || a.localeCompare(b));
    const clock = this.deps.clockMs ?? Date.now;
    const started = clock();
    const budget = this.deps.itemBudgetMs ?? 8_000;
    let at = from;
    let pushed = 0;
    let failed = 0;
    let slowest = 0;
    while (at < keys.length && (at === from || clock() - started + slowest <= budget)) {
      const t0 = clock();
      const part = keys.slice(at, at + GRAPH_SYNC_BATCH);
      const r = await this.graph.syncKeys(part);
      pushed += r.pushed;
      failed += r.failed;
      at += part.length;
      slowest = Math.max(slowest, clock() - t0);
    }
    return { pushed, failed, keys, ...(at < keys.length ? { next: at } : {}) };
  }

  /** The connector's first push when a site admin connects it (no caller): what fits in one call, the rest left for the daily retry. */
  async syncGraphAsApp() {
    const r = await this.syncGraphFrom(0);
    if (r.next !== undefined) await this.graph.queue(r.keys.slice(r.next));
    return r;
  }

  /**
   * graph-patterns (Rovo, read only), by topic: comebacks per contractor and trade across every building, approvals
   * (who approved, refused, signed), or money withheld per pay app. Site staff only; money only for the billing group,
   * checked in Jira for the caller from the action's context.
   */
  async graphPatterns(caller: Caller, p: { trade?: string; contractor?: string; topic?: string }) {
    return this.safe<{ topic: string; answer: string[]; refused?: boolean } & Partial<Awaited<ReturnType<GraphDesk['patterns']>>>>(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'The site engineer or the approver reads patterns across buildings.');
      const t = String(p?.topic ?? '').trim().toLowerCase();
      const topic = t === 'approvals' || t === 'money' ? t : 'comebacks';
      if (topic === 'money' && !(await this.deps.jira.inGroup(caller.accountId, BILLING_GROUP))) {
        return ok({ topic, refused: true, answer: [`Money status is only for people in the ${BILLING_GROUP} Jira group. Ask a site admin to add you.`] });
      }
      return ok(await this.graph.patterns({ trade: String(p?.trade ?? '').slice(0, 60), contractor: String(p?.contractor ?? '').slice(0, 80) }, topic));
    });
  }

  /**
   * graph-memory (Rovo, read only): one item's record as Teamwork Graph holds it, with every decision and what each
   * agent last said, so an agent starts from the team's memory. Site staff only.
   */
  async graphMemory(caller: Caller, p: { issueKey?: unknown }) {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'The site team reads the item memory.');
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) return fail('VALIDATION', 'Give a punch item key, for example HL-30.');
      if (!(await this.store.getSnag(key))) return fail('NOT_FOUND', `${key} is not a SmartSnagFix punch item.`);
      return ok(await this.graph.recall(key));
    });
  }

  /** Money status records in Teamwork Graph (billing group only). Jira admins; off until the owner turns it on. */
  async setGraphMoney(caller: Caller, p: { on: boolean }): Promise<Result<GraphSyncStatus>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      await this.store.putSettings({ ...(await this.store.getSettings()), graphMoney: p?.on === true });
      return ok(await this.graph.status());
    });
  }

  /** Wraps a body so nothing ever throws out of a resolver (a throw leaves the panel spinning). */
  protected async safe<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await fn();
    } catch (e) {
      return internalFail(e);
    }
  }

  // ---------- identity ----------
  async viewer(caller: Caller): Promise<Viewer | undefined> {
    // A portal customer or unlicensed person never holds a role, not even in demo mode (they use the portal calls).
    if (!caller?.accountId || caller.customer) return undefined;
    // Every call starts here, so its three reads go together (the persona reads are only used in demo mode).
    const [s, persona, saved] = await Promise.all([this.store.getSettings(), this.store.getPersona(caller.accountId), this.store.getMeta<PersonaView>(`view:${caller.accountId}`)]);
    let role: Role | undefined;
    if (s.demoMode) role = persona ?? 'qa';
    else role = s.roleMap?.[caller.accountId];
    if (!role) return undefined;
    const view = personaView(caller.accountId, role, s, saved);
    if (view.persona === 'tenant') return { accountId: caller.accountId, role: 'tenant', actorId: TENANT_ACTOR(view.unitId!), demoMode: s.demoMode, ownProperty: !!s.property, ...view };
    return { accountId: caller.accountId, role, actorId: actorId(caller.accountId, role, s.demoMode), demoMode: s.demoMode, ownProperty: !!s.property, ...view };
  }

  /** Read/act guard for one snag. Tenants never see internal chains; contractors only see their company's work. */
  protected async guard(v: Viewer | undefined, snag: Snag): Promise<Result<never> | null> {
    // No SmartSnagFix role means no access to fix chains (internal notes, names, who pays).
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role. Ask a Jira admin to add you in SmartSnagFix setup.');
    if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'The owner view shows your unit only. Switch persona to see the site team view.');
    if (v.persona === 'contractor') {
      if (snag.triage === 'pending' || snag.triage === 'rejected') return fail('NOT_FOUND', `${snag.issueKey} is not in your queue.`);
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === snag.woId);
      if (!v.company || wo?.contractorName !== v.company) return fail('NOT_FOUND', `${snag.issueKey} is not in your queue.`);
    }
    return null;
  }

  /** QA, the approver or a Jira admin, in the developer view: sees the money on every work order (forViewer). */
  private async moneyViewer(caller: Caller, v: Viewer | undefined): Promise<boolean> {
    if (!v || v.persona !== 'developer') return false;
    return v.role === 'qa' || v.role === 'approver' || v.role === 'vp' || (await this.deps.jira.isAdmin(caller.accountId));
  }

  /** ownProperty: a builder's own property is set up (not the DemoDev demo), so the UI hides every demo aid. */
  async whoami(caller: Caller): Promise<Result<(Viewer | { role: null; demoMode: boolean }) & { ownProperty: boolean }>> {
    return this.safe<(Viewer | { role: null; demoMode: boolean }) & { ownProperty: boolean }>(async () => {
      const v = await this.viewer(caller);
      const s = await this.store.getSettings();
      const ownProperty = !!s.property;
      if (v) return ok({ ...v, ownProperty });
      return ok({ role: null, demoMode: s.demoMode, ownProperty });
    });
  }

  /**
   * Demo mode: one account plays all four roles. The duty check still runs on the person: the real refusal comes
   * first, then a labelled "Demo only" override that is written to the audit log. Outside demo mode actor ids are
   * account ids, so the normal checks already refuse and no override exists.
   */
  private async demoDutyCheck(v: Viewer, others: (string | undefined)[], what: string, issueKey: string, override: unknown): Promise<Result<never> | null> {
    if (!v.demoMode) return null;
    const me = personOf(v.actorId);
    if (!others.some((o) => !!o && o !== v.actorId && personOf(o) === me)) return null;
    if (override === true) {
      await this.store.addAudit(await this.audit(issueKey, v.actorId, 'demo_override', { what }));
      return null;
    }
    return fail('SOD_VIOLATION', `You did an earlier step on ${issueKey} yourself, so with one-person mode off you can't ${what}. A different person has to.`, { demoOverride: true, what });
  }

  /** Setup, seed and reset change who may do what, so only Jira admins may call them (checked on the server). */
  protected async requireAdmin(caller: Caller): Promise<Result<never> | null> {
    if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
    if (!(await this.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'Only a Jira admin can change SmartSnagFix setup.');
    return null;
  }

  async setActingRole(caller: Caller, p: { role: Role; issueKey?: string; company?: string }): Promise<Result<{ role: Role }>> {
    return this.safe(async () => {
      if (!caller?.accountId || caller.customer) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const s = await this.store.getSettings();
      if (!s.demoMode) return fail('FORBIDDEN_ROLE', 'Role switching is only available in one-person mode.');
      if (p) p = { ...p, role: readRole(p.role)! };
      if (!DEMO_ROLES.includes(p?.role)) return fail('VALIDATION', 'Role must be qa, contractor, approver or vp.');
      await this.store.setPersona(caller.accountId, p.role);
      // Keep the persona view in step with the role: contractor role means the contractor view.
      const saved = (await this.store.getMeta<PersonaView>(`view:${caller.accountId}`)) ?? { persona: 'developer' as Persona };
      let company = saved.company;
      if (p.role === 'contractor') {
        if (p.company) company = p.company;
        else if (p.issueKey) {
          const sn = await this.store.getSnag(String(p.issueKey).toUpperCase());
          const wo = sn && (await this.store.listWorkOrders()).find((w) => w.woId === sn.woId);
          if (wo) company = wo.contractorName;
        }
      }
      await this.store.putMeta(`view:${caller.accountId}`, { persona: p.role === 'contractor' ? 'contractor' : 'developer', ...(company ? { company } : {}) });
      return ok({ role: p.role });
    });
  }

  nameOf(actor: string | undefined, viewer?: Viewer): string {
    if (!actor) return '';
    if (SEED_NAMES[actor]) return SEED_NAMES[actor];
    const person = personOf(actor);
    const role = roleOf(actor);
    if (person.startsWith('tenant')) return 'Owner';
    // wa:<keyed hash>-<last 4> (or wa:<last 4> before the hash): only the last 4 digits are shown.
    if (person.startsWith('wa:')) return `WhatsApp crew …${person.slice(-4)}`;
    if (viewer && person === viewer.accountId) {
      // In the demo one person plays every role, so "You recorded" then "You signed" reads as one person doing both.
      // Show the fictional persona for the role they acted in; on a real site an actor has no role part and stays "You".
      // On the customer's own property there are no demo people: "You (qa)".
      const personaName = viewer.demoMode && !viewer.ownProperty && role ? SEED_NAMES[SEED_ACTORS[role as keyof typeof SEED_ACTORS]] : undefined;
      if (personaName) return personaName;
      return role ? `You (${role})` : 'You';
    }
    return role ? `Teammate …${person.slice(-4)} (${role})` : `Teammate …${person.slice(-4)}`;
  }

  protected async audit(issueKey: string, actor: string, action: string, detail?: unknown): Promise<AuditEntry> {
    const at = this.now();
    const e: AuditEntry = { key: `${issueKey}#${at}#${this.rand()}`, issueKey, at, actor, action, ...(detail === undefined ? {} : { detail }) };
    return e;
  }

  // ---------- procedures ----------
  /** Seed work in progress: it rewrites its own pages and re-plans its items, so replaced versions are not kept. */
  private seeding = 0;

  /** Caches a procedure; when the page moved on, keeps the version it replaces so plans pinned to it keep their steps. */
  private async cacheProcedure(p: Procedure): Promise<void> {
    if (this.seeding) return this.store.putProcedureCache(p);
    const prev = await this.store.getProcedureCache(p.pageId);
    if (prev && String(prev.version) !== String(p.version)) await this.store.putMeta(`procedure:${p.pageId}:v${prev.version}`, prev);
    await this.store.putProcedureCache(p);
  }

  private async loadProcedure(pageId: string, live = false): Promise<{ procedure?: Procedure; source: 'live' | 'cache'; error?: string }> {
    if (live && !pageId.startsWith('local-')) {
      try {
        // Only pages in the procedures space set in admin count as the company's own procedure (read beside the page).
        const space = this.store.getSettings().then((s) => (s.spaceKey ? this.deps.confluence.spaceId(s.spaceKey) : undefined));
        space.catch(() => undefined);
        const page = await this.deps.confluence.getPage(pageId);
        if (page) {
          const allowed = await space;
          if (!allowed || page.spaceId !== allowed) return { source: 'live', error: 'that page is not in the procedures space set in SmartSnagFix setup' };
          const parsed = parseProcedurePage(page.body, { pageId: page.pageId, title: page.title, version: page.version, url: page.url });
          if (!parsed.ok) return { source: 'live', error: parsed.error };
          await this.cacheProcedure(parsed.procedure);
          // A page edited in Confluence is read back here only: its steps against the checked rules (never throws).
          await this.legal.procedureRead(parsed.procedure, page);
          return { procedure: parsed.procedure, source: 'live' };
        }
      } catch {
        /* fall back to cache */
      }
    }
    const cached = await this.store.getProcedureCache(pageId);
    return { procedure: cached, source: 'cache' };
  }

  /** The cached procedure, read again from Confluence only when the page moved on (one page read when it did not). */
  private async freshProcedure(pr: Procedure): Promise<Procedure> {
    const live = await this.deps.confluence.getPage(pr.pageId).catch(() => undefined);
    if (!live || String(live.version) === String(pr.version)) return pr;
    return (await this.loadProcedure(pr.pageId, true).catch(() => undefined))?.procedure ?? pr;
  }

  /**
   * A plan keeps the procedure version it pinned: once a page moves on, the older version is read from the copy kept
   * when the change was approved. No copy (the page never changed): the cached procedure.
   */
  private async pinnedProcedure(pageId: string, version: string): Promise<Procedure | undefined> {
    const latest = (await this.loadProcedure(pageId)).procedure;
    if (!latest || String(latest.version) === String(version)) return latest;
    return (await this.store.getMeta<Procedure>(`procedure:${pageId}:v${version}`)) ?? latest;
  }

  /** Keeps a copy of the procedure as it is now, so plans that pinned this version keep it after the page changes. */
  async pinProcedureVersion(pageId: string): Promise<Procedure | undefined> {
    const r = await this.loadProcedure(pageId, true);
    if (r.procedure) await this.store.putMeta(`procedure:${pageId}:v${r.procedure.version}`, r.procedure);
    return r.procedure;
  }

  async findProcedure(p: { query: string; discipline?: string }): Promise<Result<{ candidates: { pageId: string; title: string; procedureId: string; version: number; url: string; defectTypes: string[]; score: number; stepCount: number }[]; source: 'live' | 'cache' }>> {
    return this.safe(async () => {
      const query = String(p?.query ?? '').slice(0, 300);
      if (!query.trim()) return fail('VALIDATION', 'query is required');
      let procs: Procedure[] = [];
      let source: 'live' | 'cache' = 'live';
      try {
        const { spaceKey } = await this.store.getSettings();
        const pages = spaceKey ? await this.deps.confluence.listProcedurePages(spaceKey) : [];
        for (const page of pages.slice(0, 25)) {
          const parsed = parseProcedurePage(page.body, { pageId: page.pageId, title: page.title, version: page.version, url: page.url });
          if (parsed.ok) procs.push(parsed.procedure);
        }
        await Promise.all(procs.map((pr) => this.cacheProcedure(pr)));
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

  /** Rovo actions: procedures are company documents, so the caller needs a SmartSnagFix role. */
  async findProcedureFor(caller: Caller, p: { query: string; discipline?: string }) {
    if (!(await this.viewer(caller))) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    return this.findProcedure(p);
  }
  async getProcedureFor(caller: Caller, p: { pageId: string }) {
    if (!(await this.viewer(caller))) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    return this.getProcedure(p);
  }

  // ---------- procedure change from comebacks (rules group, Rovo words, a different approver signs) ----------
  /** What QA picks from on a comeback: every step of the procedure version the original item's plan pinned (no plan: none). */
  private async comebackChoices(sn: Snag): Promise<{ procedureId: string; version?: number; steps: Step[] } | undefined> {
    if (!sn.comebackOf) return undefined;
    const plan = await this.store.getPlan(sn.comebackOf);
    const proc = plan ? await this.pinnedProcedure(plan.pageId, plan.pageVersion) : undefined;
    return proc ? { procedureId: proc.procedureId, version: proc.version, steps: proc.steps } : { procedureId: '', steps: [] };
  }

  /** A comeback on its chain: what it came back after, the steps QA picks from, and the step QA marked. */
  private async comebackView(sn: Snag, viewer?: Viewer | null): Promise<ComebackView> {
    const choices = (await this.comebackChoices(sn))!;
    const mark = (await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps'))?.[sn.issueKey];
    const pick = (s: Step) => ({ stepId: s.stepId, stepNo: s.stepNo, name: s.name });
    const step = mark && choices.steps.find((s) => s.stepId === mark.stepId);
    return {
      of: sn.comebackOf!,
      procedureId: choices.procedureId,
      ...(choices.version !== undefined ? { version: choices.version } : {}),
      steps: choices.steps.map(pick),
      ...(mark ? { marked: { ...(step ? pick(step) : { stepId: mark.stepId, stepNo: Number(mark.stepId.split('#')[1]), name: '' }), note: mark.note } } : {}),
      ...(mark?.was?.length ? { was: mark.was.map((w) => ({ stepNo: Number(w.stepId.split('#')[1]), note: w.note, changedBy: this.nameOf(w.changedBy, viewer ?? undefined), changedAt: w.changedAt, reason: w.reason })) } : {}),
    };
  }

  /**
   * QA corrects the failed step marked on a comeback after triage, with a reason. The old mark stays in the mark's
   * history and in the audit; the grouping rules read the new one. Nothing else moves: the punch item, its contractor
   * and its Jira issue stay as they are, so nobody is told again.
   */
  async correctComebackStep(caller: Caller, p: { issueKey: string; failedStep?: unknown; reason?: unknown }): Promise<Result<{ stepId: string; stepNo: number; was: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const snag = await this.store.getSnag(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!snag) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.guard(v, snag);
      if (blocked) return blocked;
      if (v.persona === 'tenant' || v.persona === 'contractor' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer corrects the failed step on a comeback. Switch to Site engineer.');
      if (!snag.comebackOf) return fail('VALIDATION', `${snag.issueKey} is not a comeback.`);
      if (snag.triage === 'pending') return fail('INVALID_STATE', 'Mark the failed step when you review it.');
      const marks = (await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {};
      const cur = marks[snag.issueKey];
      if (!cur) return fail('INVALID_STATE', `${snag.issueKey} has no failed step marked to correct.`);
      const next = await this.failedStepOf(snag, { failedStep: p?.failedStep, failedReason: p?.reason }, v.actorId, this.now());
      if (!next) return fail('INVALID_STATE', `${snag.issueKey} has no procedure steps to pick from.`);
      if ('ok' in next) return !next.ok && next.error.message.startsWith('Give a short reason') ? fail('VALIDATION', 'Give a short reason for the change (5 to 200 characters).') : next;
      if (next.stepId === cur.stepId) return fail('VALIDATION', `Step ${cur.stepId.split('#')[1]} is already the marked step. Pick a different one.`);
      const { was, ...old } = cur;
      const mark: ComebackStep = { ...next, was: [...(was ?? []), { ...old, changedBy: v.actorId, changedAt: next.at!, reason: next.note }] };
      // Re-read just before writing: another QA's correction in between is never overwritten silently.
      const fresh = (await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {};
      if (fresh[snag.issueKey]?.stepId !== cur.stepId || (fresh[snag.issueKey]?.was?.length ?? 0) !== (was?.length ?? 0)) return fail('CONFLICT', 'Someone changed this mark just now. Check it again.');
      await this.store.putMeta('comebackSteps', { ...fresh, [snag.issueKey]: mark });
      await this.store.addAudit(await this.audit(snag.issueKey, v.actorId, 'comeback_step_corrected', { from: cur.stepId, fromNote: cur.note, to: next.stepId, reason: next.note, comebackOf: snag.comebackOf }));
      return ok({ stepId: next.stepId, stepNo: Number(next.stepId.split('#')[1]), was: cur.stepId });
    });
  }

  /** QA's mark on a comeback at triage, checked against the original item's pinned steps. Not a comeback, or no steps: none. */
  private async failedStepOf(sn: Snag, p: { failedStep?: unknown; failedReason?: unknown }, actor: string, at: string): Promise<ComebackStep | Result<never> | undefined> {
    const choices = await this.comebackChoices(sn);
    if (!choices?.steps.length) return undefined;
    const raw = String(p?.failedStep ?? '').trim().toUpperCase().slice(0, 40);
    const of = `${choices.procedureId} as ${sn.comebackOf} followed it`;
    if (!raw) return fail('VALIDATION', `Pick which step failed: a step of ${of}.`);
    const step = choices.steps.find((s) => s.stepId.toUpperCase() === raw || String(s.stepNo) === raw);
    if (!step) return fail('VALIDATION', `${raw} is not a step of ${of} (steps 1 to ${choices.steps.length}).`);
    const note = String(p?.failedReason ?? '').replace(/\s+/g, ' ').trim();
    if (note.length < 5 || note.length > 200) return fail('VALIDATION', 'Give a short reason why that step failed (5 to 200 characters).');
    return { stepId: step.stepId, note, by: actor, at };
  }

  /** Every comeback QA marked with a failed step, with what Rovo may read: owner words, QA's note, unit type, room. */
  private async comebackFacts() {
    const [snags, steps, s] = await Promise.all([this.store.listSnags(), this.store.getMeta<Record<string, ComebackStep>>('comebackSteps'), this.store.getSettings()]);
    const site = await this.deps.jira.siteUrl().catch(() => '');
    const out = [];
    for (const sn of snags) {
      const st = steps?.[sn.issueKey];
      if (!sn.comebackOf || !st) continue;
      const unit = await this.store.getUnit(sn.unitId);
      const plan = await this.store.getPlan(sn.comebackOf);
      out.push({
        issueKey: sn.issueKey,
        procedureId: st.stepId.split('#')[0],
        stepId: st.stepId,
        raisedAt: sn.raisedAt,
        pageId: plan?.pageId ?? s.procedurePageIds?.[st.stepId.split('#')[0]],
        comebackOf: sn.comebackOf,
        unitId: sn.unitId,
        unit: unitWords(unit, sn.unitId, s.property),
        unitType: (unit && (s.property?.layouts.find((l) => l.id === unit.typeId)?.label ?? FLAT_TYPES[unit.typeId]?.label)) || '',
        room: sn.room,
        ownerWords: sn.rawText,
        note: st.note,
        link: `${site}/browse/${sn.issueKey}`,
        ...(st.sample ? { photo: `./seed/${st.sample}.jpg` } : {}),
      });
    }
    return out;
  }

  /** Rovo action comeback-patterns (GET): per procedure, comebacks grouped by failed step, with a verdict the rules gave. */
  async comebackPatterns(caller: Caller, p: { procedure?: string }) {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'The site engineer or the approver reads comeback patterns.');
      return ok(await this.patterns(String(p?.procedure ?? '').trim()));
    });
  }

  private async patterns(filter: string) {
    const facts = await this.comebackFacts();
    const procs = await this.store.listProcedureCache();
    const want = (pr: Procedure) => !filter || pr.procedureId.toLowerCase() === filter.toLowerCase() || pr.pageId === filter;
    const groups = groupComebacks(facts, this.now());
    const procedures = procs
      .filter((pr) => want(pr) && (filter || facts.some((f) => f.procedureId === pr.procedureId)))
      .sort((a, b) => a.procedureId.localeCompare(b.procedureId))
      .map((pr) => {
        const mine = groups.filter((g) => g.procedureId === pr.procedureId).map((g) => {
          const step = pr.steps.find((x) => x.stepId === g.stepId);
          return { stepId: g.stepId, stepNo: step?.stepNo ?? Number(g.stepId.split('#')[1]), stepName: step?.name ?? '', citation: step ? `[${pr.title}, step ${step.stepNo}](${pr.url})` : '', limits: step ? limitsOf(step) : [], common: g.common, comebacks: g.items.map(({ procedureId: _a, stepId: _b, pageId: _c, ...c }) => c) };
        });
        // steps: the procedure's rail, so the change card draws the failed step as its red cell (ProcedureChanges.tsx).
        return { procedureId: pr.procedureId, title: pr.title, pageId: pr.pageId, version: pr.version, url: pr.url, verdict: mine.some((g) => g.common) ? 'Common cause found' : 'No common cause found', groups: mine, steps: pr.steps.map((s) => ({ seq: s.stepNo, name: s.name, witness: s.witness, limit: s.limit })) };
      });
    return { procedures, rule: `${COMMON_AT} or more comebacks on the same failed step in ${WINDOW_DAYS} days`, fictional: !(await this.store.getSettings()).property };
  }

  private async procedureChanges(): Promise<ProcedureChange[]> {
    return (await this.store.getMeta<ProcedureChange[]>('procedureChanges')) ?? [];
  }

  /**
   * Rovo action propose-procedure-change (CREATE): saves a draft. kind add-step (the default) adds one step at the end
   * of the procedure; kind tighten-limit makes one limit of the failed step stricter (limit: reading, time, pressure,
   * crew or material; to: the new number), and the rules in core/comebacks refuse anything looser. The cited comebacks
   * must be exactly one group the rules made (3 or more on one failed step). Changes nothing else.
   */
  async proposeProcedureChange(caller: Caller, p: ProposeInput, source: 'agent' | 'user' = 'agent') {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', 'The site engineer or the approver proposes a procedure change. Nothing was saved.');
      return this.proposeAs(v.actorId, p, source);
    });
  }

  /** A draft procedure change by actorId (the role is checked by the caller). */
  private async proposeAs(actorId: string, p: ProposeInput, source: 'agent' | 'user') {
    return this.safe(async () => {
      const kind = p?.kind === undefined || p.kind === null || p.kind === '' ? 'add-step' : p.kind;
      if (kind !== 'add-step' && kind !== 'tighten-limit') return fail('VALIDATION', 'kind must be add-step or tighten-limit. Nothing was saved.');
      const name = String(p?.stepName ?? '').replace(/\s+/g, ' ').trim();
      const evidence = String(p?.evidence ?? '').replace(/\s+/g, ' ').trim() || 'Photo of each part of the step';
      const reading = String(p?.reading ?? '').replace(/\s+/g, ' ').trim();
      if (kind === 'add-step' && (name.length < 10 || name.length > 140)) return fail('VALIDATION', 'stepName must be 10 to 140 characters. Nothing was saved.');
      if (evidence.length > 200) return fail('VALIDATION', 'evidence must be 200 characters or fewer. Nothing was saved.');
      if (!reading || reading.length > 400) return fail('VALIDATION', 'reading is required, 400 characters max. Nothing was saved.');
      const pat = (await this.patterns(String(p?.procedureId ?? '').trim())).procedures[0];
      if (!pat) return fail('NOT_FOUND', 'That procedure is not known, so nothing was saved.');
      const group = pat.groups.find((g) => g.common);
      if (!group) return fail('VALIDATION', `No common cause found for ${pat.procedureId}: no failed step has ${COMMON_AT} comebacks in ${WINDOW_DAYS} days. Nothing was saved.`);
      if (pat.pageId.startsWith('local-')) return fail('INVALID_STATE', `${pat.procedureId} is not a Confluence page here, so it cannot get a new version. Nothing was saved.`);
      const keys = [...new Set(String(p?.comebackKeys ?? '').toUpperCase().split(/[\s,;]+/).filter(Boolean))];
      const inGroup = new Set(group.comebacks.map((c) => c.issueKey));
      const outside = keys.filter((k) => !inGroup.has(k));
      if (outside.length) return fail('VALIDATION', `${outside.join(', ')} did not fail at step ${group.stepNo}; leave it out. Nothing was saved.`);
      const missing = [...inGroup].filter((k) => !keys.includes(k));
      if (missing.length) return fail('VALIDATION', `Cite every comeback in the group: ${missing.join(', ')} is missing. Nothing was saved.`);
      const all = await this.procedureChanges();
      if (all.some((c) => c.pageId === pat.pageId && c.status === 'draft')) return fail('INVALID_STATE', `A change to ${pat.procedureId} is already waiting for the approver. Nothing was saved.`);
      const proc = (await this.loadProcedure(pat.pageId, true)).procedure;
      if (!proc) return fail('NOT_FOUND', 'The procedure page could not be read. Nothing was saved.');
      const failed = proc.steps.find((x) => x.stepId === group.stepId);
      const raw = await this.deps.confluence.getPage(proc.pageId).catch(() => undefined);
      let edit: Pick<ProcedureChange, 'kind' | 'step' | 'stepNo' | 'tighten'> = { kind: 'add-step', step: { name, trade: failed?.trade ?? '', kind: 'work', required: true, beforeClosing: true, witness: false, evidence, limit: null }, stepNo: proc.steps.length + 1 };
      if (kind === 'tighten-limit') {
        if (!failed) return fail('NOT_FOUND', `Step ${group.stepNo} is not on the page any more. Nothing was saved.`);
        const t = tightenStep(failed, p?.limit, p?.to);
        if (!t.ok) return fail('VALIDATION', `${t.error} Nothing was saved.`);
        // Only the limit changes: Rovo's own wording for the step is never written into a tightened step.
        if (name && name !== t.step.name) return fail('VALIDATION', `A tightened limit keeps the step's wording ("${t.step.name}"); leave stepName out. Nothing was saved.`);
        const { stepId: _id, stepNo: _no, ...step } = t.step;
        edit = { kind: 'tighten-limit', step, stepNo: failed.stepNo, tighten: t.tightening };
      }
      const change: ProcedureChange = {
        ...edit,
        id: `pc-${proc.procedureId}-v${proc.version}-${all.length + 1}`,
        pageId: proc.pageId,
        procedureId: proc.procedureId,
        title: proc.title,
        url: proc.url,
        fromVersion: proc.version,
        ...(raw?.version === proc.version ? { fromHash: await bodyHash(raw.body) } : {}),
        failedStepId: group.stepId,
        reading,
        comebacks: group.comebacks.map((c) => c.issueKey),
        status: 'draft',
        proposedBy: actorId,
        proposedAt: this.now(),
      };
      await this.store.putMeta('procedureChanges', [...all, change]);
      for (const k of change.comebacks) await this.store.addAudit(await this.audit(k, actorId, 'procedure_change_proposed', { procedureId: change.procedureId, kind: change.kind, source, ...(change.tighten ? { from: change.tighten.fromText, to: change.tighten.toText } : {}) }));
      return ok({ status: 'draft' as const, id: change.id, kind: change.kind!, procedureId: change.procedureId, stepNo: change.stepNo, comebacks: change.comebacks, ...(change.tighten ? { from: change.tighten.fromText, to: change.tighten.toText } : {}), note: 'Saved as a draft. A different person with the approver role approves it in SmartSnagFix.' });
    });
  }

  /**
   * The Confluence byline on a procedure page: the punch items fixed by this procedure, which came back, and any change
   * waiting on the approver. Site staff only. Each item links to its place on the tower.
   */
  async procedurePage(caller: Caller, p: { pageId?: unknown }) {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'Site staff only.');
      const pageId = String(p?.pageId ?? '');
      // The page as it is now: an edit made in Confluence shows on its own byline at once.
      const cached = (await this.store.listProcedureCache()).find((x) => x.pageId === pageId);
      const proc = cached && (await this.freshProcedure(cached));
      if (!proc) return ok<ProcedurePageView>({ procedure: null, items: [], comebacks: 0, pending: 0, steps: [] });
      const [snags, facts, changes, pat] = await Promise.all([this.store.listSnags(), this.comebackFacts(), this.procedureChanges(), this.patterns(proc.procedureId)]);
      const back = new Set(facts.filter((f) => f.procedureId === proc.procedureId).map((f) => f.comebackOf));
      const items = await Promise.all(snags.filter((s) => s.procedureId === proc.procedureId).map(async (s) => ({
        issueKey: s.issueKey,
        unitId: s.unitId,
        state: STATE_LABEL[s.state] ?? s.state,
        done: DONE_STATES.includes(s.state),
        cameBack: back.has(s.issueKey),
        link: await this.deps.towerUrl?.(`flat=${encodeURIComponent(s.unitId)}&snag=${encodeURIComponent(s.issueKey)}`).catch(() => undefined),
      })));
      const pending = changes.filter((c) => c.procedureId === proc.procedureId && c.status === 'draft').length;
      // Each open item counts at the first step not yet proven; comebacks count on the step QA marked failed.
      const waitAt = new Map<number, string[]>();
      for (const s of snags.filter((x) => x.procedureId === proc.procedureId && !DONE_STATES.includes(x.state))) {
        const c = await this.loadChain(s.issueKey);
        const at = c?.plan ? stageStatuses(c).find((x) => x.status !== 'verified')?.seq : undefined;
        if (at) waitAt.set(at, [...(waitAt.get(at) ?? []), s.issueKey]);
      }
      const groups = pat.procedures[0]?.groups ?? [];
      const steps: ProcedureStepCell[] = proc.steps.map((st) => {
        const keys = waitAt.get(st.stepNo) ?? [];
        return { n: st.stepNo, name: st.name, atStep: keys.length, cameBack: groups.filter((g) => g.stepNo === st.stepNo).reduce((n, g) => n + g.comebacks.length, 0), ...(keys[0] ? { first: keys[0] } : {}) };
      });
      const [vpLink, changeLink] = await Promise.all([this.deps.towerUrl?.('tab=vp').catch(() => undefined), pending ? this.deps.towerUrl?.(`tab=site&change=${encodeURIComponent(proc.procedureId)}`).catch(() => undefined) : undefined]);
      return ok<ProcedurePageView>({ procedure: { title: proc.title, version: proc.version, procedureId: proc.procedureId }, items, comebacks: back.size, pending, steps, ...(vpLink ? { vpLink } : {}), ...(changeLink ? { changeLink } : {}) });
    });
  }

  /**
   * The procedure keeper: keeps every procedure page in Confluence current with the field. For each page it sets the
   * status lozenge (Proven in the field, or Needs review when 3 comebacks failed one step), records the verdict as a
   * page property, and leaves one footer comment naming the failing step and items, only when that comment changed.
   * Runs daily, after a comeback is marked and after a change is approved, and on request. Never edits the steps:
   * a person approves any change to the procedure.
   */
  async keepProcedures(): Promise<{ pages: number; review: string[]; commented: string[] }> {
    const c = this.deps.confluence;
    const [procs, pat, changes, snags] = await Promise.all([this.store.listProcedureCache(), this.patterns(''), this.procedureChanges(), this.store.listSnags()]);
    // The body a person approved (or the demo wrote). Drift is a different body, never a new version number: the
    // keeper's own status write makes a new version with the same body. A stored number is from before 21 Dec.
    const baseline = (await this.store.getMeta<Record<string, Baseline | number>>(BASELINE_KEY)) ?? {};
    const firstSight: Record<string, Baseline> = {};
    const done = await Promise.all(procs.map(async (pr) => {
      const mine = snags.filter((s) => s.procedureId === pr.procedureId);
      const groups = (pat.procedures.find((x) => x.procedureId === pr.procedureId)?.groups ?? []).map((g) => ({ stepNo: g.stepNo, stepName: g.stepName, common: g.common, keys: g.comebacks.map((x) => x.issueKey) }));
      const live = await c.getPage(pr.pageId).catch(() => undefined);
      const version = live?.version ?? pr.version;
      // A person's edit in Confluence reaches the app here (and on the byline), not only on the next setup. Plans keep the version they pinned.
      if (live && String(live.version) !== String(pr.version)) await this.loadProcedure(pr.pageId, true).catch(() => undefined);
      let base = baseline[pr.procedureId];
      if (live && typeof base !== 'object') base = firstSight[pr.procedureId] = await baselineOf(live);
      const edited = live && typeof base === 'object' && (await bodyHash(live.body)) !== base.h ? { approved: base.v } : undefined;
      const v = keeperVerdict({ procedureId: pr.procedureId, version, items: mine.length, done: mine.filter((s) => DONE_STATES.includes(s.state)).length, groups, pendingChange: changes.some((x) => x.procedureId === pr.procedureId && x.status === 'draft'), ...(edited ? { edited } : {}) });
      if (v.status === 'unused') return undefined;
      try {
        const last = await c.getPageProperty<{ status?: string; comment?: string }>(pr.pageId, KEEPER_KEY).catch(() => undefined);
        await c.setContentState?.(pr.pageId, KEEPER_STATE[v.status].name, KEEPER_STATE[v.status].color);
        // The comment is best effort: a refused comment never hides the verdict, and it is tried again next run.
        let said = last?.value?.comment;
        let commented = false;
        if (v.comment && v.comment !== said) {
          try {
            await c.addFooterComment?.(pr.pageId, v.comment);
            said = v.comment;
            commented = true;
          } catch (e) {
            console.warn(`keeper: comment on ${pr.procedureId} refused: ${String(e).slice(0, 300)}`);
          }
        }
        await c.setPageProperty(pr.pageId, KEEPER_KEY, { ...v.property, comment: said ?? undefined, at: this.now() });
        return { id: pr.procedureId, review: v.status === 'review' || v.status === 'edited', needs: v.status === 'review', commented };
      } catch (e) {
        console.warn(`keeper: ${pr.procedureId} not updated: ${String(e).slice(0, 300)}`);
        return undefined;
      }
    }));
    if (Object.keys(firstSight).length) await this.setBaselines(firstSight);
    const hit = done.filter((d) => !!d);
    // Vera's verdict on the tower: the red mark on the Rework lens and on waiting tiles of items on these procedures.
    await this.store.putMeta(KEEPER_REVIEW, hit.filter((d) => d.needs).map((d) => d.id));
    return { pages: hit.length, review: hit.filter((d) => d.review).map((d) => d.id), commented: hit.filter((d) => d.commented).map((d) => d.id) };
  }

  /** Records the body a person approved (or the demo wrote) as each procedure's keeper baseline, in one write. */
  /** A procedure page shows full width, so its wide step table reads on one line per step. Best effort. */
  private async fullWidth(pageId: string) {
    for (const key of ['content-appearance-published', 'content-appearance-draft']) {
      await this.deps.confluence.setPageProperty(pageId, key, 'full-width').catch(() => undefined);
    }
  }

  private async setBaselines(entries: Record<string, Baseline>) {
    await this.store.putMeta(BASELINE_KEY, { ...((await this.store.getMeta<Record<string, Baseline | number>>(BASELINE_KEY)) ?? {}), ...entries });
  }

  /** keep-procedures (Rovo): runs the keeper now. Site staff only. */
  async keepProceduresNow(caller: Caller) {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'Site staff only.');
      const r = await this.keepProcedures();
      const lines = [`Checked ${r.pages} procedure ${r.pages === 1 ? 'page' : 'pages'} in Confluence.`, r.review.length ? `Needs review: ${r.review.join(', ')}.` : 'Every used procedure is proven in the field.', ...(r.commented.length ? [`Commented on ${r.commented.join(', ')}.`] : [])];
      return ok({ ...r, lines });
    });
  }

  /** The Procedure changes card: drafts and decided changes, and each procedure's comeback pattern. */
  async getProcedureChanges(caller: Caller) {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'Site staff only.');
      return ok({ changes: await this.procedureChanges(), ...(await this.patterns('')), canDecide: v.role === 'approver' });
    });
  }

  /** The approving engineer, never the proposer, approves or rejects. Approval writes the next Confluence version. */
  async decideProcedureChange(caller: Caller, p: { id?: unknown; decision?: unknown; demoOverride?: boolean }): Promise<Result<{ status: 'approved' | 'rejected'; version?: number; url?: string; stepNo?: number }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approver approves procedure changes. Switch to Approver.');
      if (p?.decision !== 'approve' && p?.decision !== 'reject') return fail('VALIDATION', 'Decision must be approve or reject.');
      const all = await this.procedureChanges();
      const change = all.find((c) => c.id === p.id && c.status === 'draft');
      if (!change) return fail('NOT_FOUND', 'No procedure change waiting with that id.');
      if (p.decision === 'approve' && personOf(change.proposedBy) === personOf(v.actorId)) {
        // Real site: never. Demo mode (one person plays every role): the refusal first, then a logged override.
        if (!v.demoMode || p.demoOverride !== true) return fail('SOD_VIOLATION', 'You proposed this change (Rovo saved it for you), so a different approver has to approve it.', v.demoMode ? { demoOverride: true, what: 'approve a change you proposed' } : undefined);
        await this.store.addAudit(await this.audit(change.comebacks[0], v.actorId, 'demo_override', { what: 'approve a change you proposed' }));
      }
      // Read again just before the write: a draft saved while the approval talked to Confluence is kept.
      const save = async (c: ProcedureChange) => {
        this.store.fresh?.();
        await this.store.putMeta('procedureChanges', (await this.procedureChanges()).map((x) => (x.id === c.id ? c : x)));
      };
      const decided = { decidedBy: v.actorId, decidedAt: this.now() };
      if (p.decision === 'reject') {
        await save({ ...change, status: 'rejected', ...decided });
        return ok({ status: 'rejected' as const });
      }
      // The draft cites a group the rules made; a failed step QA corrected since takes that comeback out of it.
      const marks = (await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {};
      const moved = change.comebacks.filter((k) => marks[k]?.stepId !== change.failedStepId);
      if (moved.length) return fail('CONFLICT', `The site engineer corrected the failed step on ${moved.join(', ')} since this draft, so it no longer cites one group. Reject this one and ask again; nothing changed.`);
      const page = await this.deps.confluence.getPage(change.pageId);
      if (!page) return fail('NOT_FOUND', 'The procedure page is gone, so nothing changed.');
      // The keeper's status lozenge saves a new version with the same body: only a changed body is someone's edit.
      const sameBody = change.fromHash !== undefined && (await bodyHash(page.body)) === change.fromHash;
      if (page.version !== change.fromVersion && !sameBody) return fail('CONFLICT', `${change.procedureId} changed since the draft (now version ${page.version}). Reject this one and ask again; nothing changed.`);
      const tighten = change.kind === 'tighten-limit';
      const next = tighten ? { ...replaceStepInPage(page.body, change.stepNo!, change.step), stepNo: change.stepNo! } : appendStepToPage(page.body, change.step);
      if (!next.ok) return fail('VALIDATION', `The page could not take the ${tighten ? 'new limit' : 'step'}: ${next.error}, so nothing changed.`);
      // Plans that pinned this version keep it (pinnedProcedure reads this copy).
      await this.pinProcedureVersion(change.pageId);
      try {
        // Written only on top of the version just checked: an edit saved in between is never overwritten.
        if (this.deps.confluence.updatePageAt) await this.deps.confluence.updatePageAt(change.pageId, page.title, next.storage, page.version);
        else await this.deps.confluence.updatePage(change.pageId, page.title, next.storage);
      } catch (e) {
        if (e instanceof PageMovedError) return fail('CONFLICT', `Someone saved ${change.procedureId} while you approved. Reject this one and ask again; nothing changed.`);
        return fail('FORBIDDEN_ROLE', `Confluence refused the update (${e instanceof Error ? e.message : String(e)}). Someone who can edit the procedures space must approve; nothing changed.`);
      }
      const live = await this.loadProcedure(change.pageId, true);
      const version = live.procedure?.version ?? page.version + 1;
      await save({ ...change, status: 'approved', ...decided, toVersion: version, stepNo: next.stepNo });
      const approved = await this.deps.confluence.getPage(change.pageId).catch(() => undefined);
      await this.setBaselines({ [change.procedureId]: approved ? await baselineOf(approved) : { v: version, h: await bodyHash(next.storage) } });
      // The keeper re-checks the page under its new version (its lozenge and property); a failure never undoes the approval.
      await this.keepProcedures().catch((e) => console.warn(`keeper after approval: ${String(e).slice(0, 200)}`));
      for (const k of change.comebacks) await this.store.addAudit(await this.audit(k, v.actorId, 'procedure_changed', { procedureId: change.procedureId, kind: change.kind ?? 'add-step', version, stepNo: next.stepNo, ...(change.tighten ? { from: change.tighten.fromText, to: change.tighten.toText } : {}) }));
      return ok({ status: 'approved' as const, version, url: live.procedure?.url ?? change.url, stepNo: next.stepNo });
    });
  }

  // ---------- room scan (Rovo reads the photo; this action does the lookup) ----------
  /**
   * Rovo describes the user's photo and calls this with a trade and the defect words. Returns the matching DemoDev
   * procedure (cited) and the contractors on work orders for that trade, and keeps a prefilled draft so the raise form
   * can offer it. Rovo's read is a suggestion; a person confirms the trade before anything is created.
   */
  async findContractors(caller: Caller, p: { trade: string; defect: string; room?: string; zip?: string; issueKey?: string }): Promise<Result<ScanResult>> {
    return this.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const zip = String(p?.zip ?? '').trim();
      if (zip && !validZip(zip)) return fail('VALIDATION', 'zip must be a 5 digit US ZIP, like 78701.');
      const v = await this.viewer(caller);
      // No SmartSnagFix role (a resident or a visitor): a Google Maps search link and the license lookup only. Nothing
      // from this site is read out or written, and no DemoDev contractor is named.
      if (!v) {
        const name = fixerName(p?.trade);
        if (!name) return fail('VALIDATION', `trade must be one of: ${FIXER_TRADES.join(', ')}.`);
        // No ZIP (a home under a builder warranty needs none, live retest 15 Dec A10): the trade name only, no links.
        const search = zip ? publicSearch(p.trade, zip) : null;
        return ok({ matched: false, contractors: [], ...(search ? { publicSearch: search } : {}), publicOnly: true, ...name, suggestion: "Rovo's read of the photo is a suggestion, not a diagnosis." });
      }
      const trade = String(p?.trade ?? '').toLowerCase().trim();
      const defect = String(p?.defect ?? '').slice(0, 300).trim();
      if (!defect) return fail('VALIDATION', 'defect is required: a few words for what the photo shows.');
      const s = await this.store.getSettings();
      const raiseLink = s.projectKey && this.deps.appPageUrl ? await this.deps.appPageUrl(s.projectKey) : undefined;
      const extra = this.fixerExtras(s, trade, zip);
      // Scanned on a punch item: the draft remembers it, so it is not offered once that item is gone.
      const source = p.issueKey && (await this.store.getSnag(String(p.issueKey))) ? String(p.issueKey) : undefined;
      await this.store.putMeta(`scan:${v.accountId}`, { trade: DISCIPLINES.includes(trade as Discipline) ? trade : undefined, defect, room: p.room ? String(p.room).slice(0, 60) : undefined, at: this.now(), place: placeOf(s), ...(source ? { source } : {}) });
      const found = DISCIPLINES.includes(trade as Discipline) ? await this.findProcedure({ query: defect, discipline: trade }) : undefined;
      // The demo tower follows DemoDev's own method statements first; a starter page only when none matches.
      const demoPages = !s.property ? new Set(Object.values(s.procedurePageIds ?? {})) : undefined;
      const candidates = found?.ok ? found.data.candidates : [];
      const best = candidates.find((c) => demoPages?.has(c.pageId)) ?? candidates[0];
      if (!best) {
        // No procedure to cite, but who covers the home for that trade is still worth showing.
        const near = DISCIPLINES.includes(trade as Discipline) ? await this.nearbyFor(s, v, trade) : undefined;
        return ok({ matched: false, message: 'No company repair procedure matches this yet.', trade: DISCIPLINES.includes(trade as Discipline) ? trade : undefined, contractors: [], ...(near ? { nearby: near.nearby, ...(near.homeZip ? { homeZip: near.homeZip } : {}), ...(near.fictional ? { fictional: near.fictional } : {}) } : {}), raiseLink, ...extra, suggestion: "Rovo's read of the photo is a suggestion, not a diagnosis." });
      }
      const proc = (await this.loadProcedure(best.pageId)).procedure;
      const first = proc?.steps[0];
      const near = await this.nearbyFor(s, v, trade);
      return ok({
        matched: true,
        trade,
        nearby: near.nearby,
        ...(near.homeZip ? { homeZip: near.homeZip } : {}),
        procedure: { title: best.title, url: best.url, version: best.version, stepCount: best.stepCount, firstStep: first ? { stepNo: first.stepNo, name: first.name, citation: `[${best.title}, step ${first.stepNo}](${best.url})` } : undefined },
        contractors: near.contractors,
        ...(near.fictional ? { fictional: near.fictional } : {}),
        raiseLink,
        ...extra,
        suggestion: "Rovo's read of the photo is a suggestion, not a diagnosis. The site engineer confirms the trade when raising it.",
      });
    });
  }

  /**
   * ownerPortalUrl: the owner's "Report a problem in my home" form, for a home under the builder's warranty.
   * publicSearch: for any known ZIP, the person's or else the property's, so the agent never has to make a link up.
   * tradeLabel and licensed: the trade's plain name for the reply, never its key.
   */
  private fixerExtras(s: Settings, trade: string, zip: string): Pick<ScanResult, 'publicSearch' | 'ownerPortalUrl' | 'tradeLabel' | 'licensed'> {
    const portal = s.portal?.url && s.portal.ownerRequestTypeId ? `${s.portal.url}/create/${s.portal.ownerRequestTypeId}` : undefined;
    const search = publicSearch(trade, zip || (s.homeZip ?? (!s.property ? DEMO_HOME_ZIP : '')));
    return { ...(search ? { publicSearch: search } : {}), ...(portal ? { ownerPortalUrl: portal } : {}), ...fixerName(trade) };
  }

  /**
   * Who can fix this, ranked, for one trade (src/core/nearby.ts). Shared by the Rovo action, the read-only resolver and
   * the raise check, so all three rank the same way. A contractor sees who else could do the work, never their records.
   */
  private async nearbyFor(s: Settings, v: Viewer, trade: string, handedBack: string[] = []): Promise<{ nearby: NearbyContractor[]; homeZip?: string; contractors: { name: string; workOrders: string[]; floors: string[] }[]; fictional?: string }> {
    const wos = await this.store.listWorkOrders();
    const byCompany = new Map<string, { name: string; workOrders: string[]; floors: string[] }>();
    for (const w of wos.filter((x) => x.discipline === trade)) {
      const c = byCompany.get(w.contractorName) ?? { name: w.contractorName, workOrders: [], floors: [] };
      c.workOrders.push(w.woId);
      c.floors.push(`${w.floorFrom} to ${w.floorTo}`);
      byCompany.set(w.contractorName, c);
    }
    const demo = !s.property;
    const homeZip = s.homeZip ?? (demo ? DEMO_HOME_ZIP : undefined);
    const base = s.contractorDirectory ?? (demo ? DEMO_DIRECTORY : []);
    // The fixer network joins the directory (the demo's fictional fixers while the demo is loaded), so the staff rings
    // draw the same fixers the job goes to and the owner sees (round 3, K3).
    const network = [...(demo ? DEMO_FIXERS : []), ...(await this.store.listMeta<Fixer>('fixer:')).map((x) => x.value)];
    const joined = approvedDirectory(network, trade, base.map((e) => e.name));
    const nearby = rankNearby({ homeZip, trade, directory: [...base, ...joined], workOrderNames: [...byCompany.keys()], cards: scorecards(wos, await this.store.listSnags(), [], s.currency ?? 'USD'), handedBack })
      .map((n) => (v.role === 'contractor' ? { ...n, closed: 0, provenFirstTime: 0, proofLine: '', proofShare: undefined } : n));
    return { nearby, ...(homeZip ? { homeZip } : {}), contractors: [...byCompany.values()] };
  }

  /** The raise card's list for the trade the person has picked. Read only: it never touches the scan draft. */
  /**
   * nearby: every contractor, ranked, with whoever handed this punch item back flagged (handedBack: true) and last;
   * the screen ranks only the unflagged ones and shows the flagged in a "Handed back" row. handedBack: the same
   * flagged entries on their own, for a screen that wants them apart.
   */
  async nearbyContractors(caller: Caller, p: { trade: string; unitId?: string; issueKey?: string }): Promise<Result<{ trade: string; nearby: NearbyContractor[]; handedBack: NearbyContractor[]; homeZip?: string; fictional?: string; scopeContractor?: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const trade = String(p?.trade ?? '').toLowerCase().trim();
      if (!DISCIPLINES.includes(trade as Discipline)) return fail('VALIDATION', 'Pick a trade.');
      const near = await this.nearbyFor(await this.store.getSettings(), v, trade, await this.handedBackBy(v, p?.issueKey));
      // The floor's work order contractor for this unit, so the card knows when a pick needs a reason.
      const unit = p?.unitId ? await this.store.getUnit(String(p.unitId)) : undefined;
      const scope = unit ? findWorkOrder(await this.store.listWorkOrders(), unit, trade)?.contractorName : undefined;
      return ok({ trade, nearby: near.nearby, handedBack: splitHandedBack(near.nearby).handedBack, ...(near.homeZip ? { homeZip: near.homeZip } : {}), ...(near.fictional ? { fictional: near.fictional } : {}), ...(scope ? { scopeContractor: scope } : {}) });
    });
  }

  /** Who handed this punch item back ("not our work"), by contractor name; nothing when the viewer cannot see it. */
  private async handedBackBy(v: Viewer, issueKey?: string): Promise<string[]> {
    const sn = issueKey ? await this.store.getSnag(String(issueKey)) : undefined;
    if (!sn || (await this.guard(v, sn))) return [];
    const wos = await this.store.listWorkOrders();
    const from = (await this.store.listAudit(sn.issueKey)).filter((a) => a.action === 'contractor_disputed').map((a) => (a.detail as { from?: string } | undefined)?.from);
    return [...new Set(from.map((w) => wos.find((x) => x.woId === w)?.contractorName).filter((n): n is string => !!n))];
  }

  async getScanDraft(caller: Caller): Promise<Result<ScanDraft | null>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return ok(null);
      const d = await this.store.getMeta<ScanDraft>(`scan:${v.accountId}`);
      // A scan is offered for a day, then forgotten; and only where it was made (a demo scan never shows on a property).
      const here = placeOf(await this.store.getSettings());
      const fresh = d && Date.parse(this.now()) - Date.parse(d.at) < 24 * HOUR && (d.place ?? DEMO_PLACE) === here;
      // A scan made on a punch item that has since gone (deleted in Jira, a test item) is not offered.
      return ok(fresh && (!d.source || (await this.store.getSnag(d.source))) ? d : null);
    });
  }

  async clearScanDraft(caller: Caller): Promise<Result<{ cleared: true }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (v) await this.store.putMeta(`scan:${v.accountId}`, null);
      return ok({ cleared: true as const });
    });
  }

  // ---------- materials (src/service/materialsDesk.ts) ----------
  /** Materials run on the service's own helpers; they stay private here and are handed over in one place. */
  protected get materials(): MaterialsDesk {
    return new MaterialsDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      rand: () => this.rand(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      guard: (v, sn) => this.guard(v, sn),
      commit: (ops) => this.commit(ops),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      demoDutyCheck: (v, others, what, key, override) => this.demoDutyCheck(v, others, what, key, override),
    });
  }
  getMaterials(caller: Caller, p: { issueKey: string }) { return this.materials.getMaterials(caller, p); }
  draftMaterialRequest(caller: Caller, p: { issueKey: string }) { return this.materials.draftMaterialRequest(caller, p); }
  explainMaterials(caller: Caller, p: { issueKey: string }) { return this.materials.explainMaterials(caller, p); }
  sendMaterialRequest(caller: Caller, p: Parameters<MaterialsDesk['sendMaterialRequest']>[1]) { return this.materials.sendMaterialRequest(caller, p); }
  requestExtraMaterials(caller: Caller, p: Parameters<MaterialsDesk['requestExtraMaterials']>[1]) { return this.materials.requestExtraMaterials(caller, p); }
  reviewMaterialRequest(caller: Caller, p: Parameters<MaterialsDesk['reviewMaterialRequest']>[1]) { return this.materials.reviewMaterialRequest(caller, p); }
  issueMaterials(caller: Caller, p: Parameters<MaterialsDesk['issueMaterials']>[1]) { return this.materials.issueMaterials(caller, p); }
  confirmMaterialReceipt(caller: Caller, p: Parameters<MaterialsDesk['confirmMaterialReceipt']>[1]) { return this.materials.confirmMaterialReceipt(caller, p); }
  returnMaterials(caller: Caller, p: Parameters<MaterialsDesk['returnMaterials']>[1]) { return this.materials.returnMaterials(caller, p); }
  decideRecovery(caller: Caller, p: Parameters<MaterialsDesk['decideRecovery']>[1]) { return this.materials.decideRecovery(caller, p); }
  getStock(caller: Caller) { return this.materials.getStock(caller); }
  getMaterialsPolicy(caller: Caller) { return this.materials.getMaterialsPolicy(caller); }
  draftMaterialsPolicy(caller: Caller) { return this.materials.draftMaterialsPolicy(caller); }
  approveMaterialsPolicy(caller: Caller, p: { demoOverride?: boolean } = {}) { return this.materials.approveMaterialsPolicy(caller, p); }
  /** The crew confirms an issue slip from the contractor portal: the person is checked against the work order first. */
  async portalConfirmReceipt(caller: Caller, p: { requestKey: string; slipId: string; demoOverride?: boolean }): Promise<Result<{ slipId: string }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      // In demo mode one person plays the store and the crew; the same demo check as every other duty decides it.
      const r = await this.materials.confirmFor(pc.v, pc.key, p?.slipId, p?.demoOverride === true);
      return r.ok ? ok({ slipId: r.data.slip.id }) : r;
    });
  }

  // ---------- building / plan view ----------
  /**
   * A unit type's plan image for the walk screen and the punch item's thumbnail. Anyone with a SmartSnagFix role may see
   * a plan; an owner only their own unit's. The demo's drawing is drawn in the browser, so it never comes from here.
   */
  async getPlanImage(caller: Caller, p: { typeId: string }): Promise<Result<{ dataUrl?: string; illustration?: boolean }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const typeId = String(p?.typeId ?? '');
      if (v.persona === 'tenant') {
        const own = await this.store.getUnit(String(v.unitId ?? ''));
        if (!own || own.typeId !== typeId) return fail('FORBIDDEN_ROLE', 'The owner view shows your own unit only.');
      }
      const ref = planRefs(await this.store.getSettings())[typeId];
      if (!ref) return ok({});
      if (ref.illustration) return ok({ illustration: true });
      return ok({ dataUrl: await readPlanImage(this.store, ref) });
    });
  }

  async getPlanView(caller: Caller, p: { tower?: string; floor?: number } = {}): Promise<Result<PlanView>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role. Ask a Jira admin to add you in SmartSnagFix setup.');
      if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'The owner view shows your unit only.');
      const [units, allSnags, wos, settings, backs] = await Promise.all([this.store.listUnits(), this.store.listSnags(), this.store.listWorkOrders(), this.store.getSettings(), this.store.listMeta(HANDBACK)]);
      const handedBack = new Set(backs.map((m) => m.key.slice(HANDBACK.length)));
      const mine = v?.persona === 'contractor' ? new Set(wos.filter((w) => w.contractorName === v.company).map((w) => w.woId)) : null;
      // A report the site team turned down is not a punch item: it counts nowhere on the plan, for anyone.
      const live = allSnags.filter((s) => s.triage !== 'rejected');
      const snags = mine ? live.filter((s) => mine.has(s.woId) && s.triage !== 'pending') : live;
      // Every building of the property (the demo is tower A); a caller may ask for one building.
      const tower = p?.tower ?? '';
      const plans = new Map<string, FixPlan | undefined>();
      await Promise.all(snags.map(async (s) => plans.set(s.issueKey, await this.store.getPlan(s.issueKey))));
      // Step progress for the list rows' small rail. Only open items with a plan cost a read (their records); the
      // procedure is read once per page. A closed item is all proven by the gate, so it needs no read.
      const procs = new Map<string, Promise<Procedure | undefined>>();
      const rails = new Map<string, RailCell[]>();
      await Promise.all(snags.map(async (s) => {
        const plan = plans.get(s.issueKey);
        if (!plan || s.lane === 'quick') return;
        if (DONE_STATES.includes(s.state)) return void rails.set(s.issueKey, plan.stages.filter((x) => !x.removed).map(() => 'done' as const));
        if (!procs.has(plan.pageId)) procs.set(plan.pageId, this.loadProcedure(plan.pageId).then((r) => r.procedure));
        rails.set(s.issueKey, railOf(stageStatuses({ snag: s, plan, records: await this.store.listRecords(s.issueKey), procedure: await procs.get(plan.pageId) })));
      }));
      const byUnit = new Map<string, Snag[]>();
      for (const s of snags) byUnit.set(s.unitId, [...(byUnit.get(s.unitId) || []), s]);
      const rank = { open: 3, fixing: 2, verified: 1 } as const;
      const out: PlanUnit[] = units
        .filter((u) => (!tower || u.tower === tower) && (p?.floor === undefined || u.floor === p.floor))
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
            tower: u.tower,
            floor: u.floor,
            flat: u.flat,
            typeId: u.typeId,
            rooms: u.rooms,
            openSnags: list.filter((s) => statusBucket(s.state) === 'open').length,
            fixingSnags: list.filter((s) => statusBucket(s.state) === 'fixing').length,
            verifiedSnags: list.filter((s) => statusBucket(s.state) === 'verified').length,
            worst,
            waitingOn: focus ? waitFor(focus, !!plans.get(focus.issueKey)) : '',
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
              ...(s.pinOnPlan ? { pinOnPlan: true } : {}),
              waitingOn: waitFor(s, !!plans.get(s.issueKey)),
              source: s.source ?? 'qa',
              triage: s.triage,
              ...(s.urgent || isHazard(s.rawText) ? { urgent: true as const } : {}),
              ...(s.severity ? { severity: severityOf(s) } : {}),
              ...(s.comebackOf ? { comeback: true as const } : {}),
              ...(handBackOf(s, handedBack.has(s.issueKey)) ? { handBack: handBackOf(s, handedBack.has(s.issueKey)) } : {}),
              ...(rails.get(s.issueKey)?.length ? { rail: rails.get(s.issueKey) } : {}),
              ...(s.photoKey ? { photo: rowPhoto(s).photo } : {}),
            })),
          };
        });
      const all = out.flatMap((u) => u.snags);
      const seeAll = await this.moneyViewer(caller, v);
      return ok({
        tower: tower || 'A',
        property: settings.property,
        projectKey: settings.projectKey,
        seeded: !!settings.seededAt,
        ...((await this.demoUnfinished(settings, allSnags)) ? { demoUnfinished: true } : {}),
        wowIssueKey: settings.wowIssueKey,
        ...(settings.seededAt && settings.seedKeys?.[STORY_SEED_INDEX] ? { storyIssueKey: settings.seedKeys[STORY_SEED_INDEX] } : {}),
        workorders: wos.map((w) => forViewer(w, v, seeAll)),
        units: out,
        plans: Object.fromEntries(Object.entries(planRefs(settings)).map(([t, r]) => [t, { at: r.at, ...(r.illustration ? { illustration: true } : {}) }])),
        stats: {
          open: all.filter((s) => s.bucket === 'open').length,
          fixing: all.filter((s) => s.bucket === 'fixing').length,
          verified: all.filter((s) => s.bucket === 'verified').length,
        },
      });
    });
  }

  async getUnit(caller: Caller, p: { unitId: string }): Promise<Result<{ unit: Unit; rooms: { room: string; snags: { issueKey: string; state: SnagState }[] }[] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (v?.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'The owner view shows your unit only.');
      const unit = await this.store.getUnit(String(p?.unitId));
      if (!unit) return fail('NOT_FOUND', 'Unknown unit');
      const snags = (await this.store.listSnags()).filter((s) => s.unitId === unit.unitId);
      return ok({ unit, rooms: unit.rooms.map((room) => ({ room, snags: snags.filter((s) => s.room === room).map((s) => ({ issueKey: s.issueKey, state: s.state })) })) });
    });
  }

  // ---------- F1 raise ----------
  async createSnag(caller: Caller, p: RaiseInput): Promise<Result<Raised>> {
    return this.raise(caller, p);
  }

  /**
   * The raise path. `imp` is the CSV import's hold on one row: `issueKey` when an earlier try already made the Jira
   * issue (it is reused, never made again), `onIssue` to note a new issue's key before anything else can fail.
   */
  private async raise(caller: Caller, p: RaiseInput, imp?: { issueKey?: string; onIssue?: (issueKey: string) => Promise<void>; extra?: Pick<Snag, 'causedBy' | 'lane'>; labels?: string[]; /** Right before Jira's create: an issue an earlier run of this send already made. */ findIssue?: () => Promise<string | undefined> }): Promise<Result<Raised>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'Owners report problems from the owner view.');
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'Only the site engineer raises punch items. Switch to Site engineer.');
      const unit = await this.store.getUnit(String(p?.unitId));
      if (!unit) return fail('VALIDATION', 'Pick a unit.');
      if (!unit.rooms.includes(p.room)) return fail('VALIDATION', `Pick a room in ${unitWords(unit, unit.unitId)}.`);
      if (!DISCIPLINES.includes(p.discipline as Discipline)) return fail('VALIDATION', 'Pick a discipline.');
      const raw = String(p.rawText ?? '');
      if (raw.trim().length < 5 || raw.length > 2000) return fail('VALIDATION', 'Describe the problem in 5 to 2000 characters.');
      const photoHash = p.dataUrl ? await photoSha(p.dataUrl) : undefined;
      if (p.dataUrl && (!photoHash || p.dataUrl.length > 230_000)) return fail('VALIDATION', 'The photo could not be used. Try a smaller JPEG.');
      const settings = await this.store.getSettings();
      if (!settings.projectKey) return fail('VALIDATION', 'Set the Jira project key on the setup page first.');
      // No contractor covers it yet: it is still raised, and waits in "Needs a contractor".
      const wos = await this.store.listWorkOrders();
      let wo = findWorkOrder(wos, unit, p.discipline);
      // A person may pick from "Who can fix this". The name must be on that ranked list (never trusted as sent), and
      // passing over the floor's work order contractor needs a reason, kept on the punch item and in the audit.
      let pick: Snag['pick'];
      const picked = typeof p.picked === 'string' ? p.picked.trim() : '';
      if (picked && picked !== wo?.contractorName) {
        const near = await this.nearbyFor(settings, v, p.discipline);
        if (!near.nearby.some((n) => n.name === picked)) return fail('VALIDATION', `${picked} does not cover this home for ${p.discipline} work. Pick from the list.`);
        const reason = String(p.pickReason ?? '').trim();
        if (reason.length < 3 || reason.length > 300) return fail('VALIDATION', `${wo ? `${wo.contractorName} has the work order for this floor. ` : ''}Say in a few words why ${picked} instead.`);
        const theirs = wos.filter((w) => w.contractorName === picked && w.discipline === p.discipline);
        pick = { contractor: picked, reason, ...(wo ? { scopeContractor: wo.contractorName } : {}), by: v.actorId, at: this.now() };
        // Their own work order for this trade if they have one; otherwise it waits in "Needs a contractor" with the pick.
        wo = findWorkOrder(theirs, unit, p.discipline) ?? theirs[0];
      }
      const issueKey = imp?.issueKey ?? (await imp?.findIssue?.()) ?? (await this.deps.jira.createIssues(settings.projectKey, settings.issueTypeName || 'Task', [
        { summary: snagSummary(unitWords(unit, unit.unitId, settings.property), p.room, raw), description: snagDescription(unitWords(unit, unit.unitId, settings.property), p.room, p.discipline, wo, raw), ...(imp?.labels ? { labels: imp.labels } : {}) },
      ]))[0];
      if (!imp?.issueKey) await imp?.onIssue?.(issueKey);
      const now = this.now();
      const handover = unit.handoverDate ?? settings.possessionDate;
      const stage = handover && now >= handover ? 'warranty' : 'before_handover';
      const snag: Snag = { issueKey, unitId: unit.unitId, room: p.room, discipline: p.discipline, rawText: raw, state: 'raised', raisedBy: v.actorId, raisedAt: now, woId: wo?.woId ?? '', lane: laneFor(p.discipline, raw), stage, ...(p.urgent === true || URGENT_SIGNS.test(raw) ? { urgent: true } : {}), ...(pick ? { pick } : {}), ...(imp?.extra ?? {}) };
      if (p.dataUrl && photoHash) {
        snag.photoKey = `${issueKey}/${photoHash.slice(0, 16)}`;
        await this.store.putPhoto(snag.photoKey, p.dataUrl);
      }
      // A pin on the unit type's plan image is a point on the whole drawing; only trusted when that type has one.
      const onPlan = p.onPlan === true && !!planRefs(settings)[unit.typeId] && typeof p.pinX === 'number' && typeof p.pinY === 'number';
      const pin = onPlan ? (n: number) => Math.max(0, Math.min(1, Number(n))) : clamp01;
      if (typeof p.pinX === 'number' && Number.isFinite(p.pinX)) snag.pinX = pin(p.pinX);
      if (typeof p.pinY === 'number' && Number.isFinite(p.pinY)) snag.pinY = pin(p.pinY);
      if (onPlan) snag.pinOnPlan = true;
      await this.commit([
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(issueKey, v.actorId, 'raised', { unitId: unit.unitId, room: p.room, woId: snag.woId, lane: snag.lane, ...(pick ? { picked: pick.contractor, reason: pick.reason, scopeContractor: pick.scopeContractor } : {}) }) },
      ]);
      await this.portalForQuick(snag, wo?.contractorName);
      const planFrom = await this.autoPlan(caller, snag);
      // The procedure as a site manager names it ("Window or door water ingress"), not its page id.
      const planName = planFrom ? plainProcedureName((await this.loadChain(issueKey))?.procedure?.title ?? '', planFrom) : undefined;
      const due = dueFor(snag, now, handover, this.rulesOf(settings), settings.serviceTargetDays);
      return ok({ issueKey, woId: snag.woId, lane: snag.lane!, contractor: wo?.contractorName, due: `${dueWords(due, this.rulesOf(settings)).toLowerCase()} ${fmtDate(due.dueAt, this.rulesOf(settings))}`, ...(planFrom ? { planFrom } : {}), ...(planName ? { planName } : {}) });
    });
  }

  /**
   * Punch items a builder already has, from a CSV. Each good row goes through the raise path (same role rule, routing,
   * frozen raw text, close gate), IMPORT_BATCH rows per call from `from`. Bad rows come back on every call.
   * Idempotent: the file's hash names the import and each row (its line) is claimed in storage before it is raised, so
   * running the same file again, a retry after a failed batch, or two calls at once never raise a row twice.
   */
  async importPunchItems(caller: Caller, p: { csv: string; from?: number }): Promise<Result<ImportBatch>> {
    return this.safe(async () => {
      const csv = typeof p?.csv === 'string' ? p.csv : '';
      // 200 rows of up to 2000 characters, with room for the other cells.
      if (!csv || csv.length > 500_000) return fail('VALIDATION', 'Pick a CSV file up to 500 KB.');
      const all = await this.store.listUnits();
      const parsed = parsePunchCsv(csv, all);
      if ('error' in parsed) return fail('VALIDATION', parsed.error);
      const from = Math.max(0, Math.floor(Number(p.from ?? 0)) || 0);
      const settings = await this.store.getSettings();
      const plans = planRefs(settings);
      const units = new Map(all.map((u) => [u.unitId, u]));
      const fileId = (await sha256Hex(new TextEncoder().encode(csv))).slice(0, 32);
      const created: ImportBatch['created'] = [];
      const already: NonNullable<ImportBatch['already']> = [];
      const held: NonNullable<ImportBatch['held']> = [];
      for (const r of parsed.rows.slice(from, from + IMPORT_BATCH)) {
        const key = `import:${fileId}:${r.row}`;
        let hold: ImportHold | undefined = { at: this.now() };
        if (!(await this.store.claimMeta(key, hold))) {
          hold = await this.store.getMeta<ImportHold>(key);
          if (hold?.issueKey && (await this.store.getSnag(hold.issueKey))) {
            already.push({ row: r.row, issueKey: hold.issueKey });
            continue;
          }
          // Only an issue a failed (or long silent) try left unsaved is finished here, by the one call that claims it.
          if (!hold?.issueKey || !(hold.stopped || importStale(hold, this.now())) || !(await this.store.claimMeta(`${key}:finish`, { at: this.now() }))) {
            held.push({ row: r.row, reason: importHeldWords(hold, this.now()) });
            continue;
          }
        }
        const typeId = units.get(r.unitId)!.typeId;
        const box = plans[typeId] ? settings.property?.layouts.find((l) => l.id === typeId)?.boxes?.find((b) => b.room === r.room) : undefined;
        const pin = box ? { ...boxCenter(box), onPlan: true } : { x: 0.5, y: 0.5, onPlan: false };
        const mine: ImportHold = hold ?? { at: this.now() };
        const res = await this.raise(caller, { unitId: r.unitId, room: r.room, discipline: r.discipline, rawText: r.rawText, pinX: pin.x, pinY: pin.y, onPlan: pin.onPlan }, {
          ...(mine.issueKey ? { issueKey: mine.issueKey } : {}),
          onIssue: async (issueKey) => { mine.issueKey = issueKey; await this.store.putMeta(key, mine); },
        });
        if (!res.ok) {
          // A Jira issue already made stays this row's, for the next try to finish; with none, the row is free again.
          if (mine.issueKey) {
            await this.store.putMeta(key, { ...mine, stopped: true });
            await this.store.deleteMeta(`${key}:finish`);
          } else await this.store.deleteMeta(key);
          return res;
        }
        await this.store.putMeta(key, { at: mine.at, issueKey: res.data.issueKey });
        created.push({ row: r.row, issueKey: res.data.issueKey, ...(res.data.contractor ? { contractor: res.data.contractor } : {}) });
      }
      const next = from + IMPORT_BATCH < parsed.rows.length ? from + IMPORT_BATCH : undefined;
      return ok({ created, ...(already.length ? { already } : {}), ...(held.length ? { held } : {}), bad: parsed.bad, ...(next !== undefined ? { next } : {}), total: parsed.rows.length });
    });
  }

  // ---------- chain ----------
  protected async loadChain(issueKey: string) {
    // One round trip: the item and its parts are read together (a missing item costs four empty reads).
    const [snag, rca, plan, records, payer] = await Promise.all([
      this.store.getSnag(issueKey),
      this.store.getRca(issueKey),
      this.store.getPlan(issueKey),
      this.store.listRecords(issueKey),
      this.store.getPayer(issueKey),
    ]);
    if (!snag) return undefined;
    const procedure = plan ? await this.pinnedProcedure(plan.pageId, plan.pageVersion) : undefined;
    return { snag, rca, plan, records, payer, procedure };
  }

  /** Approved procedure changes this plan's pinned version includes (the plan pinned that version or a later one). */
  private async learnedFor(plan: FixPlan): Promise<ProcedureChange[]> {
    return (await this.procedureChanges()).filter((x) => x.status === 'approved' && x.pageId === plan.pageId && Number(plan.pageVersion) >= (x.toVersion ?? Infinity));
  }

  /**
   * Per recorded step with a crew claim: the contractor's claim, the day's muster for the work order, and the count of
   * someone who did not record it, each kept apart and labelled. Site staff and contractors; owners never see claims.
   */
  private async crewSources(c: { snag: Snag; records: StageRecord[] }, s: Settings, v?: Viewer): Promise<(r: StageRecord) => CrewSources | undefined> {
    if (!v || v.persona === 'tenant' || !c.records.some((r) => r.crew !== undefined)) return () => undefined;
    const on = s.crewMusters !== false;
    const dayOf = this.billing.dayOf(s);
    const musters = on && c.snag.woId ? new Map((await this.store.listMusters(c.snag.woId)).map((m) => [m.day, m.headcount])) : new Map<string, number>();
    const ROLE: Record<string, string> = { qa: 'the site engineer', witness: 'the site engineer', approver: 'the approver' };
    return (r) => {
      if (r.crew === undefined) return undefined;
      const by = r.headcountBy ?? r.witnessBy;
      const role = by ? ROLE[roleOf(by) ?? s.roleMap?.[by] ?? ''] ?? 'an engineer' : undefined;
      return {
        claimed: r.crew,
        ...(on ? { muster: musters.get(dayOf(r.recordedAt)) ?? null } : {}),
        ...(r.witnessCrew !== undefined ? { confirmed: r.witnessCrew, ...(role ? { confirmedBy: role } : {}) } : {}),
      };
    };
  }

  async getSnagChain(caller: Caller, p: { issueKey: string }): Promise<Result<SnagChain>> {
    return this.safe(async () => {
      const key = String(p?.issueKey ?? '').toUpperCase();
      const [c, v] = await Promise.all([this.loadChain(key), this.viewer(caller)]);
      if (!c) {
        const parked = parkedDemoMessage(key, await this.store.getSettings());
        if (parked) return fail('NOT_FOUND', parked, { parked: true });
        return fail('NOT_FOUND', `${key || 'This issue'} is not a SmartSnagFix punch item.`, { notInHoldpoint: true });
      }
      const blocked = await this.guard(v, c.snag);
      if (blocked) return blocked;
      const [unit, wos, auditAll, settings] = await Promise.all([this.store.getUnit(c.snag.unitId), this.store.listWorkOrders(), this.store.listAudit(key), this.store.getSettings()]);
      // The contractor waits on a critical step: he never learns of the engineer's visit, what he saw or the AI's report.
      const crewView = v?.role === 'contractor';
      const auditList = crewView ? contractorAudit(auditAll) : auditAll;
      const rules = this.rulesOf(settings);
      const gate = evaluateGate(c, { now: this.now() });
      const dev = v?.persona === 'developer';
      // The rest of the panel's reads side by side (one after another they cost a round trip each).
      const [crewOf, learned, latestCache, seeAll, ledger, siteUrl, comeback, door, walk, look, compare] = await Promise.all([
        this.crewSources(c, settings, v),
        // A step a procedure change added (from this plan's version on): "added after 3 comebacks" on the step list.
        // A limit a procedure change tightened: "tightened from 15 min to 30 min after 3 comebacks" (latest change wins).
        c.plan ? this.learnedFor(c.plan) : [],
        c.plan ? this.store.getProcedureCache(c.plan.pageId) : undefined,
        this.moneyViewer(caller, v),
        c.payer?.payerWoId ? this.ledger.itemRow(c.snag, v) : undefined,
        c.snag.clip ? this.deps.jira.siteUrl().catch(() => '') : '',
        c.snag.comebackOf && v?.persona !== 'tenant' ? this.comebackView(c.snag, v) : undefined,
        this.doorView(c.snag.unitId, !!v?.demoMode, v?.role === 'contractor' ? v.accountId : undefined),
        dev ? this.store.getMeta<WalkSaved>(`walk:${key}`) : undefined,
        // Any item may carry a read: the phone's capture, the web walk's raise, or the resident's tap in the portal.
        dev && c.snag.photoKey ? this.readLook(key) : undefined,
        dev ? this.compareDesk().read(key) : undefined,
      ]);
      const addedAfter = (stepId: string) => learned.find((x) => x.kind !== 'tighten-limit' && `${x.procedureId}#${x.stepNo}` === stepId)?.comebacks.length;
      const tightened = (stepId: string) => {
        const x = learned.filter((l) => l.tighten?.stepId === stepId).at(-1);
        return x?.tighten ? { tightened: { kind: x.tighten.kind, from: x.tighten.fromText, to: x.tighten.toText, after: x.comebacks.length } } : {};
      };
      const statuses = stageStatuses(c);
      // What accepting a waiting claim releases on the open pay app: the bill rules' own over-allowance pieces for this
      // item (src/core/moneyMap.ts). Read only for the engineers who see money, and only while a claim waits.
      const wo = seeAll && c.snag.woId && statuses.some((s) => s.status === 'claim_pending') ? wos.find((w) => w.woId === c.snag.woId) : undefined;
      const job = wo ? (await this.billing.crewMoneyFor([wo], settings)).jobs[key] : undefined;
      const sum = (seq: number, reason: string) => Number((job?.pieces ?? []).filter((p) => p.reason === reason && (p.seq === undefined || p.seq === seq)).reduce((a, p) => a + p.amount, 0).toFixed(2));
      // held: crew not seen on site; it stays held after Accept until QA accepts crew evidence (holdpoint-labor-evidence-15dec).
      const release = (seq: number) => {
        const n = sum(seq, 'over_allowance');
        const held = sum(seq, 'not_seen');
        return job && (n > 0 || held > 0) ? { claimRelease: { amount: n, currency: job.currency, label: job.label, ...(held > 0 ? { held } : {}) } } : {};
      };
      const stages = statuses.map((s) => ({
        ...(addedAfter(s.stepId) ? { addedAfter: addedAfter(s.stepId) } : {}),
        ...tightened(s.stepId),
        seq: s.seq,
        stepId: s.stepId,
        status: s.status,
        step: s.step,
        record: crewView ? forContractor(s.record) : s.record,
        recordedByName: this.nameOf(s.record?.recordedBy, v),
        witnessByName: this.nameOf(s.record?.witnessBy, v),
        ...(s.record && crewOf(s.record) ? { crew: crewOf(s.record) } : {}),
        ...(s.status === 'claim_pending' ? release(s.seq) : {}),
      }));
      const names: Record<string, string> = {};
      for (const a of [c.snag.raisedBy, c.snag.signedBy, c.rca?.recordedBy, c.rca?.confirmedBy, c.plan?.proposedBy, c.plan?.approvedBy, c.payer?.confirmedBy, ...auditList.map((x) => x.actor)]) {
        if (a) names[a] = this.nameOf(a, v);
      }
      const shown = wos.map((w) => forViewer(w, v, seeAll));
      return ok({
        snag: c.snag,
        unit,
        workorder: shown.find((w) => w.woId === c.snag.woId),
        workorders: shown,
        rca: c.rca,
        plan: c.plan,
        procedure: c.procedure,
        pageChanged: !!(c.plan && latestCache && String(latestCache.version) !== String(c.plan.pageVersion) && c.plan.status === 'approved'),
        stages,
        gate,
        ...(c.snag.lane === 'quick' ? { quickRecord: latestRecords(c.records).get(1) } : {}),
        cover: coverFor(String(c.snag.discipline), c.snag.raisedAt, unit?.handoverDate ?? settings.possessionDate, settings.warranty),
        unitLabel: unitWords(unit, c.snag.unitId, settings.property),
        ...(unit && planRefs(settings)[unit.typeId] ? { drawing: { typeId: unit.typeId, at: planRefs(settings)[unit.typeId].at, ...(planRefs(settings)[unit.typeId].illustration ? { illustration: true } : {}) } } : {}),
        payer: c.payer,
        // The back-charge ledger row of this item (src/core/ledger.ts), when who pays charges a contractor.
        ...(ledger ? { ledger } : {}),
        // The phone's short clip: a link to the Jira attachment (Jira's own permissions decide who can open it).
        ...(c.snag.clip ? { clipUrl: c.snag.clip.attachmentId === SAMPLE_CLIP.attachmentId ? SAMPLE_CLIP_URL : `${siteUrl}/secure/attachment/${encodeURIComponent(c.snag.clip.attachmentId)}/${encodeURIComponent(c.snag.clip.fileName)}` } : {}),
        audit: auditList.sort((a, b) => a.at.localeCompare(b.at)),
        viewer: v ? { role: v.role, actorId: v.actorId, demoMode: v.demoMode, persona: v.persona, company: v.company, ownProperty: !!settings.property } : null,
        names,
        stateLabel: STATE_LABEL[c.snag.state],
        waitingOn: c.snag.triage === 'pending' || !c.snag.woId || c.snag.lane === 'quick' ? waitFor(c.snag, !!c.plan) : waitingOnDetailed(c.snag.state, !!c.plan, stages),
        due: dueFor(c.snag, this.now(), unit?.handoverDate ?? settings.possessionDate, rules, settings.serviceTargetDays),
        rules: rulesSummary(rules),
        ...(comeback ? { comeback } : {}),
        ...(c.snag.cameBackAs ? { cameBackAs: c.snag.cameBackAs } : {}),
        ...door,
        // The proposed visit and the owner's answer; the site's work hours for the clock face (the crew, or a visit to set against).
        ...(await this.visitFor(c.snag)),
        ...(crewView || c.snag.accessRequest ? await this.workHours() : {}),
        // The site walk's answers, as suggestions for QA triage (the site team only).
        ...(walk ? { walk } : {}),
        // The photo read (Gemma on Workers AI, stored on the item): a suggestion for the site team, never a decision.
        ...(look ? { look } : {}),
        // The item's photos in order, and the stored AI before and after check (a suggestion; the site team only).
        phases: phasesOf({ snag: c.snag, stages, quickRecord: c.snag.lane === 'quick' ? latestRecords(c.records).get(1) : undefined, audit: auditList }),
        ...(compare ? { compare } : {}),
      });
    });
  }

  private compareDesk() {
    return new CompareDesk({ jira: this.deps.jira, store: this.store, looker: this.deps.looker, now: () => this.now() });
  }

  /**
   * The AI before and after check. The panel calls it when a repair photo arrived (a re-check, the final step) and QA
   * presses "Check with AI"; phase ids pick another pair (QA only, never stored). Suggestion only: it never changes the
   * item, its gate or who signs.
   */
  async compareRepair(caller: Caller, p: { issueKey: string; trigger?: unknown; before?: unknown; after?: unknown }): Promise<Result<PhotoCompare>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The site team runs the AI check.');
      const c = await this.loadChain(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.guard(v, c.snag);
      if (blocked) return blocked;
      const trigger = p?.trigger === 'recheck' || p?.trigger === 'final_step' ? p.trigger : 'qa';
      if (trigger === 'qa' && v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer asks the AI to check. Switch to Site engineer.');
      const phases = phasesOf({ snag: c.snag, stages: stageStatuses(c), quickRecord: c.snag.lane === 'quick' ? latestRecords(c.records).get(1) : undefined, audit: await this.store.listAudit(c.snag.issueKey) });
      let pair: { before: Phase; after: Phase } | undefined;
      if (p?.before !== undefined || p?.after !== undefined) {
        const b = phases.find((x) => x.id === p.before);
        const a = phases.find((x) => x.id === p.after);
        if (!b?.photoKey || !a?.photoKey || b === a) return fail('VALIDATION', 'Pick two phases that have photos.');
        pair = { before: b, after: a };
      }
      return this.compareDesk().run(c.snag.issueKey, phases, { trigger, words: c.snag.rawText, room: c.snag.room, pair });
    });
  }

  /**
   * The owner's photos of one item: what was reported against the latest repair photo, with no step names (an owner
   * reads roles only). With no reported photo, the first repair photo stands as the before; with one photo only, that
   * photo alone. check: the stored AI check rides along when it is about these two photos ("Is it fixed?").
   */
  private async ownerBeforeAfter(c: NonNullable<Awaited<ReturnType<HandoverService['loadChain']>>>, audit: AuditEntry[], check: boolean): Promise<{ beforeAfter?: OwnerBeforeAfter; photo?: Phase }> {
    const stages = stageStatuses(c);
    const shots = phasesOf({ snag: c.snag, stages, quickRecord: c.snag.lane === 'quick' ? latestRecords(c.records).get(1) : undefined, audit }).filter((x) => x.photoKey);
    // A seeded sample photo needs the step's name to pick its picture; a stored photo never carries it to the owner.
    // A seeded raise photo whose stain is small in the frame carries where it is, so the slider rings it.
    const strip = (x: Phase, label: string): Phase => {
      const spot = x.spot ?? (x.kind === 'raised' ? seedRaiseSpot(x.photoKey) : undefined);
      return { id: x.id, kind: x.kind, label, photoKey: x.photoKey, ...(x.at ? { at: x.at } : {}), ...(x.hint && (x.kind === 'raised' || x.photoKey?.startsWith('seed/')) ? { hint: x.hint } : {}), ...(spot ? { spot } : {}) };
    };
    const [before, after] = [shots[0], shots.at(-1)];
    if (!before || !after) return {};
    const beforeWords = before.kind === 'raised' ? 'Reported' : 'Before the repair';
    if (before === after) return { photo: strip(before, before.kind === 'raised' ? 'Reported' : 'Repair photo') };
    const done = DONE_STATES.includes(c.snag.state) || c.snag.state === 'signed';
    const compare = check && before.kind === 'raised' ? await this.compareDesk().read(c.snag.issueKey) : undefined;
    const fits = compare?.status === 'ready' && compare.before === before.photoKey && compare.after === after.photoKey;
    // A repair under way says so: an opened wall is a step on the way, not the result (live 17 Dec, unit 1204). The step
    // count is said once, under the card beside its bars (the slider said step 2 and the card step 3 for one repair).
    const afterWords = done ? 'After the repair' : after.kind === 'step' ? 'Work in progress' : 'Latest repair photo';
    return { beforeAfter: { before: strip(before, beforeWords), after: strip(after, afterWords), ...(fits ? { compare } : {}) } };
  }

  /** handoverlens.look as the reader sees it in Jira; none when it is not there or Jira refuses. */
  private async readLook(issueKey: string): Promise<PhotoLook | undefined> {
    const l = (await this.deps.jira.getIssueProperty(issueKey, LOOK_PROPERTY).catch(() => undefined)) as PhotoLook | undefined;
    return l && typeof l === 'object' && typeof l.status === 'string' ? l : undefined;
  }

  /**
   * Rovo's photo-read action: the stored reading of a phone capture, for the agent to explain. Read only. Who may read it
   * comes from the caller's role (the same check as the panel), never from an input. Rovo never sees the image itself.
   */
  async photoRead(caller: Caller, p: { issueKey: string }): Promise<Result<{ issueKey: string; status: 'none' | PhotoLook['status']; line: string; note: string; look?: PhotoLook & { tradeLabel: string; discipline?: string; settled: boolean }; compareLine?: string }>> {
    return this.safe(async () => {
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const snag = await this.store.getSnag(key);
      if (!snag) return fail('NOT_FOUND', `${key || 'This issue'} is not a SmartSnagFix punch item.`);
      const v = await this.viewer(caller);
      const blocked = await this.guard(v, snag);
      if (blocked) return blocked;
      const [l, cmp] = await Promise.all([this.readLook(key), this.compareDesk().read(key)]);
      // The AI before and after check, when one is stored: one labelled line Rovo repeats as is.
      const compare = cmp ? { compareLine: compareLine(key, cmp) } : {};
      if (!l) return ok({ issueKey: key, status: 'none' as const, line: `${key} has no photo read. Only phone captures with a photo are read.`, note: LOOK_SOURCE_NOTE, ...compare });
      return ok({ issueKey: key, status: l.status, line: lookLine(key, l), note: LOOK_SOURCE_NOTE, look: { ...l, tradeLabel: lookTradeWords(l.trade), ...(lookDiscipline(l.trade) ? { discipline: lookDiscipline(l.trade) } : {}), settled: lookSettled(l) }, ...compare });
    });
  }

  // ---------- the photo read from a phone browser (the web walk in Jira, the resident in the portal) ----------
  /** A read started from a resolver: the model must answer inside the resolver's own 25 s, counted from its entry. */
  private lookDesk(startedMs: number): PhotoLookDesk | undefined {
    if (!this.deps.looker) return undefined;
    return new PhotoLookDesk({ jira: this.deps.jira, looker: this.deps.looker, now: () => this.now(), log: () => undefined, claim: (k, v) => this.store.claimMeta(k, v, SEND_TTL_DAYS), release: (k) => this.store.deleteMeta(k), deadlineMs: startedMs + RESOLVER_LOOK_MS, done: (k, l) => this.store.putMeta(activityKey(l.at), lookActivity(k, l)) });
  }

  /**
   * One send runs once, as the phone's block id does (src/service/phone.ts): the browser's outbox sends again when it
   * never heard back, and a repeat gets the first answer. The row keeps the Jira issue a run made (onIssue, as the CSV
   * import's hold does), so a rerun reuses it and one id never makes a second issue. A refusal before any issue frees
   * the id; a run that died or failed after one leaves the row stopped. found: what a dead run already saved (the punch
   * item, the step record), answered as a success. Otherwise the next send takes the row over once it is stopped or
   * SEND_STALE_MS old, one taker per row (the :again claim, itself taken over when it is that old too).
   * Rows live SEND_TTL_DAYS (KVS ttl), so they never pile up.
   */
  private async once<T>(key: string | undefined, run: (h: { issueKey?: string; takeover?: boolean; onIssue: (k: string) => Promise<void> }) => Promise<Result<T>>, found?: (was: SendRow<T>) => Promise<Result<T> | undefined>): Promise<Result<T>> {
    if (!key) return run({ onIssue: async () => undefined });
    const at = this.now();
    const row: SendRow<T> = { at };
    const old = (t?: string) => !t || Date.parse(at) - Date.parse(t) > SEND_STALE_MS;
    let takeover = false;
    if (!(await this.store.claimMeta(key, row, SEND_TTL_DAYS))) {
      takeover = true;
      const was = await this.store.getMeta<SendRow<T>>(key);
      if (was?.result) return was.result;
      const made = was && found ? await found(was) : undefined;
      if (made) {
        await this.store.putMeta(key, { ...was!, result: made }, SEND_TTL_DAYS);
        return made;
      }
      const busy = fail<T>('CONFLICT', 'This is still being sent. It goes again shortly.');
      if (was && !was.stopped && !old(was.at)) return busy;
      const again = `${key}:again:${was?.at ?? 'gone'}`;
      if (!(await this.store.claimMeta(again, { at }, SEND_TTL_DAYS))) {
        // A taker that died before it wrote the row: once its claim is as old, it is deleted and claimed again, so of two
        // senders only the one whose claim lands takes over.
        if (!old((await this.store.getMeta<{ at?: string }>(again))?.at)) return busy;
        await this.store.deleteMeta(again);
        if (!(await this.store.claimMeta(again, { at }, SEND_TTL_DAYS))) return busy;
      }
      if (was?.issueKey) row.issueKey = was.issueKey;
      try {
        await this.store.putMeta(key, row, SEND_TTL_DAYS);
      } catch (e) {
        await this.store.deleteMeta(again).catch(() => undefined);
        throw e;
      }
    }
    const onIssue = async (k: string) => {
      row.issueKey = k;
      await this.store.putMeta(key, row, SEND_TTL_DAYS);
    };
    // Only the server's own refusal frees the id. A failure (a throw, INTERNAL, UNAVAILABLE) may have made something
    // (Jira's create can succeed with the answer lost), so the row stays, stopped, and the next send takes it over.
    const stop = (r?: Result<T>) => (!row.issueKey && r && !r.ok && r.error.code !== 'INTERNAL' && r.error.code !== 'UNAVAILABLE' ? this.store.deleteMeta(key) : this.store.putMeta(key, { ...row, stopped: true }, SEND_TTL_DAYS));
    let r: Result<T>;
    try {
      r = await run({ ...(row.issueKey ? { issueKey: row.issueKey } : {}), takeover, onIssue });
    } catch (e) {
      await stop();
      throw e;
    }
    if (r.ok) await this.store.putMeta(key, { ...row, result: r }, SEND_TTL_DAYS);
    else await stop(r);
    return r;
  }

  /**
   * The web walk's raise with the photo read, for a phone browser in Jira. The same raise as createSnag (role, routing,
   * frozen words), on a Jira issue labelled handoverlens-capture; then, as the user, the handoverlens.capture property,
   * crop.jpg and the photo. The capture trigger starts the read once crop.jpg lands, as it does for the phone.
   */
  async raiseCapture(caller: Caller, p: RaiseInput & { cropDataUrl?: string; pointX?: number; pointY?: number; clientId?: string }): Promise<Result<Raised & { look: boolean }>> {
    return this.safe(async () => {
      const send = sendKey('raiseCapture', caller, p?.clientId);
      if (send === false) return fail('VALIDATION', BAD_SEND);
      const crop = p?.cropDataUrl ? cropBytes(p.cropDataUrl) : undefined;
      if (p?.cropDataUrl && !crop) return fail('VALIDATION', 'The crop must be a JPEG up to 170 KB.');
      const photo = p?.dataUrl ? photoBytes(p.dataUrl) : undefined;
      // Only this person's own punch item is ever answered or reused for their send, whatever a row or a label says.
      const mine = (sn: Snag) => personOf(sn.raisedBy) === caller.accountId;
      const answer = (sn: Snag) => ok({ issueKey: sn.issueKey, woId: sn.woId, lane: sn.lane ?? 'proven', due: '', look: false });
      // A punch item a dead run already saved: its answer, without a second raise.
      const found = async (was: SendRow<Raised & { look: boolean }>): Promise<Result<Raised & { look: boolean }> | undefined> => {
        const sn = was.issueKey ? await this.store.getSnag(was.issueKey) : undefined;
        return sn && mine(sn) ? answer(sn) : undefined;
      };
      // The send rides on its Jira issue as a label bound to this person (a hash of the account and the send id), so a
      // run that died between Jira's create and the row's write is found by JQL on the takeover. The label comes off
      // once the row holds the issue key, so labels never pile up in Jira.
      const label = send ? await sendLabel(caller.accountId, String(p.clientId)) : '';
      return this.once(send, async (h): Promise<Result<Raised & { look: boolean }>> => {
        const project = h.takeover ? (await this.store.getSettings()).projectKey : undefined;
        // shortcut: Jira's search index can lag a few seconds behind a create, so an issue made a moment before a crash
        // can be missed and made again; an indexed issue property (a manifest change) would close that window.
        const search = async () => (project && label ? this.deps.jira.findIssueByLabel(project, label) : undefined);
        const onIssue = async (k: string) => {
          await h.onIssue(k);
          if (label) await this.deps.jira.removeLabel(k, label).catch(() => undefined);
        };
        let reuse = h.issueKey;
        if (!reuse) {
          const lost = await search();
          const sn = lost ? await this.store.getSnag(lost) : undefined;
          if (sn && mine(sn)) return answer(sn);
          if (lost && !sn) {
            reuse = lost;
            await onIssue(lost);
          }
        } else {
          const sn = await this.store.getSnag(reuse);
          // Never another person's item: a fresh raise instead.
          if (sn) reuse = undefined;
        }
        const labels = [...(photo ? ['handoverlens-capture'] : []), ...(label ? [label] : [])];
        // On a takeover the label is searched once more right before Jira's create (another run may have made it since).
        const findIssue = project && !reuse ? async () => {
          const k = await search();
          return k && !(await this.store.getSnag(k)) ? k : undefined;
        } : undefined;
        const r = await this.raise(caller, p, { ...(reuse ? { issueKey: reuse } : {}), onIssue, ...(labels.length ? { labels } : {}), ...(findIssue ? { findIssue } : {}) });
        if (!r.ok || !photo) return r.ok ? ok({ ...r.data, look: false }) : r;
        const key = r.data.issueKey;
        const at = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5);
        // The punch item is saved by now: a failure here leaves it raised, and the read is said to be off.
        try {
          await this.deps.jira.setIssueProperty(key, CAPTURE_PROPERTY, { unitId: p.unitId, room: p.room, trade: p.discipline, text: p.rawText, pointX: at(p.pointX), pointY: at(p.pointY), pointFound: false });
          if (crop) await this.deps.jira.addAttachment(key, CROP_FILE, crop, 'image/jpeg');
          const mime = /^data:(image\/[a-z]+);/.exec(p.dataUrl!)![1];
          await this.deps.jira.addAttachment(key, `photo.${mime.split('/')[1].replace('jpeg', 'jpg')}`, photo, mime);
          // The read runs only where the site has it on (PHOTO_LOOK=off turns the trigger's read off too).
          return ok({ ...r.data, look: !!this.deps.looker });
        } catch {
          return ok({ ...r.data, look: false });
        }
      }, found);
    });
  }

  /** The person's answer to the photo read's open question, from the panel or the web walk: the next round runs now. */
  async answerPhotoRead(caller: Caller, p: { issueKey: string; answer: string }): Promise<Result<{ look: PhotoLook }>> {
    const started = Date.now();
    return this.safe(async () => {
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const snag = await this.store.getSnag(key);
      if (!snag) return fail('NOT_FOUND', `${key || 'This issue'} is not a SmartSnagFix punch item.`);
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The site team answers the photo read.');
      const blocked = await this.guard(v, snag);
      if (blocked) return blocked;
      return this.lookAnswer(key, p?.answer, v.actorId, started);
    });
  }

  private async lookAnswer(issueKey: string, answer: unknown, by: string, started: number): Promise<Result<{ look: PhotoLook }>> {
    const a = String(answer ?? '').trim();
    if (a.length < 1 || a.length > 600) return fail('VALIDATION', 'Answer in a few words, up to 600 characters.');
    const desk = this.lookDesk(started);
    if (!desk) return fail('UNAVAILABLE', 'The photo read is off on this site.');
    const l = await desk.answer(issueKey, a, { by });
    return l ? ok({ look: l }) : fail('INVALID_STATE', 'There is no open question on this photo read.');
  }

  /**
   * The resident, on their own report in the portal: a tap where the problem is on their photo, then the photo read on
   * the punch item it became (QA sees it at triage). Read with the app's rights after the same check as ownerView.
   */
  async ownerPinLook(caller: Caller, p: { requestKey: string; pointX: number; pointY: number }): Promise<Result<{ look: PhotoLook }>> {
    const started = Date.now();
    return this.safe(async () => {
      const o = await this.ownerOf(caller, p?.requestKey);
      if ('ok' in o) return o;
      if (DONE_STATES.includes(o.sn.state)) return fail('INVALID_STATE', 'This repair is already signed off.');
      const x = Number(p?.pointX);
      const y = Number(p?.pointY);
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return fail('VALIDATION', 'Tap the photo where the problem is.');
      const frame = o.sn.photoKey ? await this.store.getPhoto(o.sn.photoKey) : undefined;
      if (!frame) return fail('VALIDATION', 'Your report has no photo to point at.');
      const desk = this.lookDesk(started);
      if (!desk) return fail('UNAVAILABLE', 'The photo read is off on this site.');
      // The stored frame and the pin only: the Worker cuts the square, so no picture from the browser is trusted.
      const l = await desk.startWith(o.sn.issueKey, { frame, pin: { x, y }, words: o.sn.rawText, room: o.sn.room });
      return l ? ok({ look: l }) : fail('INVALID_STATE', 'Your photo is already being read.');
    });
  }

  async ownerLookAnswer(caller: Caller, p: { requestKey: string; answer: string }): Promise<Result<{ look: PhotoLook }>> {
    const started = Date.now();
    return this.safe(async () => {
      const o = await this.ownerOf(caller, p?.requestKey);
      if ('ok' in o) return o;
      if (DONE_STATES.includes(o.sn.state)) return fail('INVALID_STATE', 'This repair is already signed off.');
      return this.lookAnswer(o.sn.issueKey, p?.answer, o.sn.raisedBy, started);
    });
  }

  // ---------- F4 root cause ----------
  async recordRca(caller: Caller, p: { issueKey: string; method: string; causeClass: string; causedByWo?: string; note: string; photoKey?: string }): Promise<Result<{ state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blockedR = await this.guard(v, c.snag);
      if (blockedR) return blockedR;
      if (v.role !== 'qa' && v.role !== 'contractor') return fail('FORBIDDEN_ROLE', 'The site engineer records the root cause. Switch to Site engineer.');
      if (c.snag.triage === 'pending') return fail('INVALID_STATE', 'The site engineer has to review this owner report first.');
      if (!canDo(c.snag.state, 'recordRca')) return fail('INVALID_STATE', `Can't record a cause while the punch item is ${STATE_LABEL[c.snag.state]}.`);
      if (!CAUSE_CLASSES.includes(p.causeClass as CauseClass)) return fail('VALIDATION', 'Pick a cause class.');
      if (!p.method?.trim()) return fail('VALIDATION', 'Say how you found the cause (for example "moisture reading").');
      if (!p.note?.trim() || p.note.length > 1000) return fail('VALIDATION', 'Add a short note (up to 1000 characters).');
      // No new photo: the item's own capture photo is the evidence.
      const evidence = await this.storedPhoto(c.snag.issueKey, p.photoKey || c.snag.photoKey);
      if (!evidence) return fail('VALIDATION', 'Add one evidence photo.');
      // Damaged during another repair (R4): the repairing work order is the draft's other trade unless the engineer picks one.
      if (p.causeClass === 'other_trade' && !p.causedByWo && c.snag.causedBy) p = { ...p, causedByWo: c.snag.causedBy.woId };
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
        evidence: { photoKey: evidence.photoKey, photoSha: evidence.sha },
        ...(p.causedByWo ? { causedByWo: p.causedByWo } : {}),
      };
      const snag = { ...c.snag, state: 'rca_recorded' as SnagState };
      await this.commit([
        { kind: 'rca', value: rca },
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(snag.issueKey, v.actorId, 'rca_recorded', { causeClass: rca.causeClass, method: rca.method }) },
      ]);
      return ok({ state: snag.state });
    });
  }

  async reviewRca(caller: Caller, p: { issueKey: string; decision: 'confirm' | 'return'; reason?: string; demoOverride?: boolean }): Promise<Result<{ state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      if (c.rca) {
        const sod = canConfirmRca(v.actorId, c.rca.recordedBy);
        if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      }
      if (v.role !== 'qa' && v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approver confirms or returns the root cause. Switch to Approver.');
      if (c.rca) {
        const demo = await this.demoDutyCheck(v, [c.rca.recordedBy], 'confirm a cause you recorded', c.snag.issueKey, p.demoOverride);
        if (demo) return demo;
      }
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
      await this.commit(ops);
      return ok({ state });
    });
  }

  // ---------- F3 proposal (agent action save-proposal, also the UI fallback) ----------
  async saveProposal(caller: Caller, p: { issueKey: string; pageId: string; stepIds: string; causeClass: string; causeNote: string }, source: 'agent' | 'user' = 'agent'): Promise<Result<{ status: 'proposed'; stageCount: number; procedureVer: number }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role, so the plan was not saved.');
      const key = String(p?.issueKey ?? '').toUpperCase();
      const c = await this.loadChain(key);
      if (!c) return fail('NOT_FOUND', `${key} is not a SmartSnagFix punch item.`);
      const blockedP = await this.guard(v, c.snag);
      if (blockedP) return blockedP;
      if (c.snag.triage === 'pending') return fail('INVALID_STATE', 'The site engineer has to review this owner report before a plan is proposed.');
      if (c.plan?.status === 'approved') return fail('INVALID_STATE', 'The plan is already approved; it cannot be replaced.');
      if (!canDo(c.snag.state, 'proposePlan')) return fail('INVALID_STATE', `Can't propose a plan while the punch item is ${STATE_LABEL[c.snag.state]}.`);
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
        stages: await this.markCritical(proc, ids, c.snag.room),
      };
      const snag: Snag = { ...c.snag, procedureId: proc.procedureId, procedureVer: String(proc.version) };
      await this.commit([
        { kind: 'plan', value: plan },
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(key, v.actorId, source === 'agent' ? 'plan_proposed_by_agent' : 'plan_proposed', { procedureId: proc.procedureId, steps: ids.length }) },
      ]);
      return ok({ status: 'proposed' as const, stageCount: ids.length, procedureVer: proc.version });
    });
  }

  /**
   * The plan's stages, with the AI's critical marks: steps very hard to verify once done get a video check, with a
   * one-line reason. Steps the page flags count anyway and are not sent. A failed or slow read marks nothing more.
   */
  private async markCritical(proc: Procedure, ids: string[], room: string): Promise<FixPlan['stages']> {
    const stages: FixPlan['stages'] = ids.map((stepId, i) => ({ seq: i + 1, stepId }));
    const steps = ids.map((id) => proc.steps.find((x) => x.stepId === id)!).filter((x) => !x.witness);
    if (!this.deps.looker?.critical || !steps.length) return stages;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<{ error: string }>((res) => { timer = setTimeout(() => res({ error: 'slow' }), CRITICAL_MS); });
      const r = await Promise.race([this.deps.looker.critical({ steps: steps.map((x) => ({ no: x.stepNo, name: x.name, kind: x.kind, evidence: x.evidence })), room }), timeout]);
      if ('error' in r) return stages;
      const why = new Map(r.critical.map((x) => [steps.find((st) => st.stepNo === x.no)?.stepId, x.reason.replace(/\s+/g, ' ').trim().slice(0, 160)]));
      return stages.map((st) => (why.get(st.stepId) ? { ...st, critical: why.get(st.stepId) } : st));
    } catch {
      return stages;
    } finally {
      clearTimeout(timer);
    }
  }

  /** UI fallback when Rovo is unavailable: proposes every required step of the best matching procedure. */
  async proposeFromProcedure(caller: Caller, p: { issueKey: string }): Promise<Result<{ status: 'proposed'; stageCount: number; procedureVer: number; procedureId: string }>> {
    return this.safe(async () => {
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const found = await this.findProcedure({ query: `${c.snag.rawText} ${c.snag.room}`, discipline: String(c.snag.discipline) });
      if (!found.ok) return found as Result<never>;
      const best = found.data.candidates[0];
      if (!best) return fail('NOT_FOUND', "I couldn't find a repair procedure for this defect. Ask the approver to add a procedure page labelled punchwalk-procedure.");
      const proc = (await this.loadProcedure(best.pageId)).procedure!;
      const r = await this.saveProposal(
        caller,
        { issueKey: c.snag.issueKey, pageId: best.pageId, stepIds: proc.steps.filter((s) => s.required).map((s) => s.stepId).join(','), ...(c.snag.causedBy ? { causeClass: 'other_trade', causeNote: `Damaged during the repair of ${c.snag.causedBy.issueKey}; cause to be confirmed by the contractor's investigation.` } : { causeClass: 'workmanship', causeNote: `Matches ${proc.procedureId} defect types; cause to be confirmed by the contractor's investigation.` }) },
        'user',
      );
      if (!r.ok) return r as Result<never>;
      return ok({ ...r.data, procedureId: proc.procedureId });
    });
  }

  // ---------- F5 plan approval ----------
  async reviewPlan(caller: Caller, p: { issueKey: string; decision: 'approve' | 'return'; reason?: string; removals?: { seq: number; reason: string }[]; demoOverride?: boolean }): Promise<Result<{ state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      if (c.plan) {
        const sod = canApprovePlan(v.actorId, c.plan.proposedBy);
        if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      }
      if (v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approver approves plans. Switch to Approver.');
      if (c.plan) {
        const demo = await this.demoDutyCheck(v, [c.plan.proposedBy], 'approve a plan you proposed', c.snag.issueKey, p.demoOverride);
        if (demo) return demo;
      }
      if (!c.plan || c.plan.status !== 'proposed') return fail('INVALID_STATE', 'There is no proposed plan to review.');
      if (!canDo(c.snag.state, p.decision === 'approve' ? 'approvePlan' : 'returnPlan')) return fail('INVALID_STATE', 'The root cause must be confirmed before the plan is approved.');
      const steps = new Map((c.procedure?.steps || []).map((s) => [s.stepId, s]));
      const removals = Array.isArray(p.removals) ? p.removals : [];
      for (const r of removals) {
        const st = c.plan.stages.find((s) => s.seq === Number(r.seq));
        const step = st && steps.get(st.stepId);
        if (!st) return fail('VALIDATION', `Plan has no step ${r.seq}.`);
        if (step?.beforeClosing || step?.required) return fail('VALIDATION', `Step ${r.seq} (${step.name}) is ${step.beforeClosing ? 'a before-closing' : 'a required'} step in ${c.plan.procedureId} and cannot be removed.`);
        if (!r.reason?.trim()) return fail('VALIDATION', `Give a reason for removing step ${r.seq}.`);
      }
      const now = this.now();
      if (p.decision === 'return') {
        const plan: FixPlan = { ...c.plan, status: 'returned' };
        await this.commit([
          { kind: 'plan', value: plan },
          { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'plan_returned', typeof p.reason === 'string' && p.reason.trim() ? { reason: p.reason.trim().slice(0, 300) } : undefined) },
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
      const snag = { ...c.snag, state };
      await this.commit([
        { kind: 'plan', value: plan },
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'plan_approved', { removals: removals.length }) },
      ]);
      // Both follow the approval and never block it; in parallel so the resolver stays well inside its time limit.
      const [moved, portalRequestKey] = await Promise.all([
        this.deps.jira.transition(c.snag.issueKey, 'indeterminate').catch(() => false),
        this.raisePortalFor(c.snag, wosFor(await this.store.listWorkOrders(), c.snag.woId)),
      ]);
      if (!moved) console.warn(`${c.snag.issueKey}: Jira status not moved to In Progress (the app state is still approved)`);
      if (portalRequestKey) await this.store.atomically([{ kind: 'snag', value: { ...snag, portalRequestKey } }]);
      return ok({ state });
    });
  }

  // ---------- photos ----------
  /** The fingerprint is computed here from the stored bytes; any hash the browser sends is ignored. */
  async uploadPhoto(caller: Caller, p: { issueKey: string; dataUrl: string }): Promise<Result<{ photoKey: string; sha: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (String(p?.dataUrl ?? '').length > 230_000) return fail('VALIDATION', 'Photo is too large after compression (max about 170 KB).');
      const sha = await photoSha(String(p?.dataUrl ?? ''));
      if (!sha) return fail('VALIDATION', 'Photo must be a JPEG, PNG or WebP image.');
      const key = `${String(p.issueKey || 'new').toUpperCase()}/${sha.slice(0, 16)}`;
      await this.store.putPhoto(key, p.dataUrl);
      return ok({ photoKey: key, sha });
    });
  }

  /**
   * Loads a stored photo for this punch item and returns the server's fingerprint of it, and the photo's own capture
   * time when its bytes still carry EXIF DateTimeOriginal (the browser's re-encode drops it; other senders may not).
   */
  private async storedPhoto(issueKey: string, photoKey: unknown): Promise<{ photoKey: string; sha: string; exifAt?: string } | null> {
    const key = String(photoKey ?? '');
    if (!key.startsWith(`${issueKey}/`)) return null; // a photo uploaded for another punch item can't be reused here
    const dataUrl = await this.store.getPhoto(key);
    const bytes = dataUrl ? photoBytes(dataUrl) : undefined;
    const sha = bytes ? await sha256Hex(bytes) : undefined;
    const exifAt = bytes ? exifCapturedAt(bytes) : undefined;
    return sha ? { photoKey: key, sha, ...(exifAt ? { exifAt } : {}) } : null;
  }

  /** The capture time the server keeps: the photo's own EXIF time when it has one, else the time the app or WhatsApp sent. */
  private captureOf(photo: { exifAt?: string }, sent: unknown, channel?: 'whatsapp' | 'phone'): { capturedAt: unknown; capturedSource: 'exif' | 'app' | 'whatsapp' } {
    return photo.exifAt ? { capturedAt: photo.exifAt, capturedSource: 'exif' } : { capturedAt: sent, capturedSource: channel === 'whatsapp' ? 'whatsapp' : 'app' };
  }

  /**
   * One stored photo, checked per key: a punch item's photo (<issue>/<hash>, or the seed's seed/<issue>/...) needs the
   * same guard as the item; crew evidence and headcount photos (labor/<wo>/..., muster/<wo>/...) need a person who
   * sees that work order's bill (its contractor, QA, the approver, a Jira admin). Bill snapshots, plan images, room scan
   * parts and anything else in the photo store are never returned here.
   */
  async getPhoto(caller: Caller, p: { photoKey: string }): Promise<Result<{ dataUrl?: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const key = String(p?.photoKey ?? '');
      if (!(await this.mayReadPhoto(caller, v, key))) return fail('NOT_FOUND', 'No such photo.');
      return ok({ dataUrl: await this.store.getPhoto(key) });
    });
  }

  /**
   * The phone's point-and-speak clip of one item, to play in place: the Jira attachment read as the app and returned as
   * a data URL. The same guard as the item's panel. A clip over CLIP_INLINE_MAX is not sent (tooBig): the panel links
   * the attachment instead.
   */
  async getClip(caller: Caller, p: { issueKey: string }): Promise<Result<{ dataUrl?: string; tooBig?: boolean; sampleUrl?: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const snag = await this.store.getSnag(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!snag?.clip || v.persona === 'tenant') return fail('NOT_FOUND', 'No clip on this punch item.');
      const blocked = await this.guard(v, snag);
      if (blocked) return blocked;
      // The demo's seeded clip is the UI's own sample file.
      if (snag.clip.attachmentId === SAMPLE_CLIP.attachmentId) return ok({ sampleUrl: SAMPLE_CLIP_URL });
      const bytes = await this.deps.jira.readAttachment(snag.clip.attachmentId).catch(() => undefined);
      if (!bytes) return fail('NOT_FOUND', 'The clip could not be read from Jira.');
      if (bytes.length > CLIP_INLINE_MAX) return ok({ tooBig: true });
      return ok({ dataUrl: `data:video/mp4;base64,${bytesToBase64(bytes)}` });
    });
  }

  private async mayReadPhoto(caller: Caller, v: Viewer, key: string): Promise<boolean> {
    const crew = /^(labor|muster)\/([^/]+)\//.exec(key);
    if (crew) {
      const b = await this.billing.billViewer(caller, 'Crew evidence');
      return !('ok' in b) && (await this.billing.visibleWorkOrders(b)).some((w) => w.woId === crew[2]);
    }
    const issueKey = photoIssueKey(key);
    const snag = issueKey ? await this.store.getSnag(issueKey) : undefined;
    if (!snag) return false;
    if (v.persona === 'tenant') return snag.unitId === v.unitId;
    return !(await this.guard(v, snag));
  }

  /** The crew portal's Replay photos: only the photos of the punch item linked to the request, for its company. */
  async portalPhoto(caller: Caller, p: { requestKey: string; photoKey: string }): Promise<Result<{ dataUrl?: string }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      const key = String(p?.photoKey ?? '');
      if (photoIssueKey(key) !== pc.key) return fail('NOT_FOUND', 'No such photo.');
      return ok({ dataUrl: await this.store.getPhoto(key) });
    });
  }

  /** The owner card's photos in the portal: only photos of the owner's own reported item or its comeback. */
  async ownerCardPhoto(caller: Caller, p: { requestKey: string; photoKey: string }): Promise<Result<{ dataUrl?: string }>> {
    return this.safe(async () => {
      const o = await this.ownerOf(caller, p?.requestKey);
      if ('ok' in o) return o;
      const key = String(p?.photoKey ?? '');
      const of = photoIssueKey(key);
      const sn = of ? await this.store.getSnag(of) : undefined;
      const req = String(p?.requestKey ?? '').toUpperCase();
      if (!sn || (sn.ownerRequestKey !== req && sn.issueKey !== o.sn.comebackOf && sn.comebackOf !== o.sn.issueKey)) return fail('NOT_FOUND', 'No such photo.');
      return ok({ dataUrl: await this.store.getPhoto(key) });
    });
  }

  // ---------- F6 stage recording ----------
  async recordStage(caller: Caller, p: { issueKey: string; seq: number; photoKey?: string; pinRoom?: string; reading?: number; note?: string; crew?: number; materialQty?: number; qty?: number | string; capturedAt?: string; doorCode?: string }): Promise<Result<{ status: RecordStatus; missing?: GateResult['missing']; claim?: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      return this.recordStageFor(v, p);
    });
  }

  /** opts.channel comes only from trusted server code (the WhatsApp webtrigger, the phone comment trigger), never from a resolver payload. */
  protected async recordStageFor(v: Viewer, p: { issueKey: string; seq: number; photoKey?: string; pinRoom?: string; reading?: number; note?: string; crew?: number; materialQty?: number; qty?: number | string; capturedAt?: string; doorCode?: string; hours?: number; picked?: boolean }, opts: { channel?: 'whatsapp' | 'phone' } = {}): Promise<Result<{ status: RecordStatus; missing?: GateResult['missing']; claim?: string }>> {
    {
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blockedS = await this.guard(v, c.snag);
      if (blockedS) return blockedS;
      if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', "The contractor's engineer records stages. Switch to Contractor.");
      if (c.snag.lane === 'quick') return this.recordQuickFix(v, c, { ...p, photoKey: String(p.photoKey ?? '') }, opts);
      if (!c.plan || c.plan.status !== 'approved' || !canDo(c.snag.state, 'recordStage')) return fail('INVALID_STATE', 'Stages unlock after the plan is approved.');
      const seq = Number(p.seq);
      const statuses = stageStatuses(c);
      const st = statuses.find((s) => s.seq === seq);
      if (!st) return fail('VALIDATION', `Plan has no step ${p.seq}.`);
      if (st.status === 'locked') return fail('VALIDATION', `Step ${seq} is locked. Record step ${statuses.find((s) => s.status === 'open' || s.status === 'rejected')?.seq ?? seq - 1} first.`);
      if (st.status === 'verified' || st.status === 'witness_pending' || st.status === 'headcount_pending' || st.status === 'claim_pending') return fail('INVALID_STATE', `Step ${seq} is already recorded.`);
      // A hold or cure time on the step before (a held pressure test, a 24 h ponding test) runs in full first.
      const hold = holdBefore(c, seq, this.now());
      if (hold) return fail('VALIDATION', `Step ${seq} opens when step ${hold.seq}'s ${hold.period} hold has run: ${hold.left} left.`);
      const step = st.step;
      // A claim sent back is a correction of the numbers: the photo, room and reading of that attempt stay, so the
      // evidence can't be swapped for a photo taken after later steps (the order check keeps the first attempt's time).
      const redo = st.status === 'rejected' ? numbersOnlyRedo(st.record, step, c.snag.room) : undefined;
      let evidence: Pick<StageRecord, 'photoKey' | 'photoSha' | 'pinRoom' | 'reading' | 'readingUnit' | 'note' | 'capturedAt' | 'capturedSource' | 'receivedAt' | 'doorCheck' | 'witnessCrew' | 'headcountBy' | 'headcountAt' | 'channel' | 'picked'>;
      if (redo) {
        if (p.photoKey && p.photoKey !== redo.photoKey) return fail('VALIDATION', numbersOnlyMessage(step));
        // The photo, its times, the door check and any headcount on site stay with the evidence they belong to.
        const { photoKey, photoSha, pinRoom, reading, readingUnit, note, capturedAt, capturedSource, receivedAt, doorCheck, witnessCrew, headcountBy, headcountAt, channel, picked } = redo;
        evidence = Object.fromEntries(Object.entries({ photoKey, photoSha, pinRoom, reading, readingUnit, note, capturedAt, capturedSource, receivedAt, doorCheck, witnessCrew, headcountBy, headcountAt, channel, picked }).filter(([, x]) => x !== undefined)) as typeof evidence;
      } else {
        const photo = await this.storedPhoto(c.snag.issueKey, String(p.photoKey ?? ''));
        if (!photo) return fail('VALIDATION', 'Each step needs a photo uploaded for this punch item.');
        const reused = await this.store.findRecordByPhotoSha(photo.sha);
        if (reused) return fail('VALIDATION', `This photo was already used on ${reused.issueKey} step ${reused.seq}. Take a new one.`);
        const time = this.captureOf(photo, p.capturedAt, opts.channel);
        const late = captureTimeProblem(time.capturedAt, c.snag.recheckAt ?? c.snag.raisedAt, this.now(), c.snag.recheckAt ? 'the re-check' : undefined);
        if (late) return fail('VALIDATION', late);
        const door = await this.doorProblem(c.snag.unitId, p.doorCode, v.accountId);
        if (door) return fail('VALIDATION', door);
        const reading = p.reading === undefined || p.reading === null || (p.reading as unknown) === '' ? undefined : Number(p.reading);
        if (step?.kind === 'test' && (reading === undefined || Number.isNaN(reading))) return fail('VALIDATION', `Step ${seq} is a test: enter the reading${step.limit ? ` (${step.limit.unit})` : ''}.`);
        evidence = { photoKey: photo.photoKey, photoSha: photo.sha, pinRoom: p.pinRoom || c.snag.room, ...(reading !== undefined ? { reading, readingUnit: step?.limit?.unit } : {}), ...(p.note ? { note: String(p.note).slice(0, 500) } : {}), capturedAt: new Date(String(time.capturedAt)).toISOString(), capturedSource: time.capturedSource, receivedAt: this.now(), ...(door === null ? { doorCheck: 'ok' as const } : {}), ...(opts.channel ? { channel: opts.channel } : {}), ...(p.picked ? { picked: true } : {}) };
      }
      const { pinRoom, reading } = evidence;
      // Over the allowance keeps the photo; the claim waits for an engineer instead. A corrected claim always does.
      const claim = checkClaim(step, p, { corrected: st.record?.claimDecision === 'sent_back' });
      if (!claim.ok) return fail('VALIDATION', claim.message);
      // The quantity the step covers (a Quantity column on a work step): it counts toward the work order's BOQ item.
      const qty = checkQty(step, p.qty);
      if (!qty.ok) return fail('VALIDATION', qty.message);
      // Hours said on the phone: kept with the record, never priced (labor on the bill is crew and headcount).
      const hours = p.hours === undefined ? undefined : Number(p.hours);
      if (hours !== undefined && (!Number.isFinite(hours) || hours <= 0 || hours > 24)) return fail('VALIDATION', 'Hours on a step must be more than 0 and at most 24.');
      const boqCode = qty.fields.qty !== undefined ? boqCodeFor((await this.store.listWorkOrders()).find((w) => w.woId === c.snag.woId)?.boq, c.procedure?.procedureId, qty.fields.qtyUnit) : undefined;
      const pass = pinRoom === c.snag.room && (!step?.limit || readingPasses(step.limit, reading));
      const attempt = c.records.filter((r) => r.seq === seq).length + 1;
      const headcountSample = claim.fields.crew !== undefined ? await this.headcountSample(c.snag.issueKey, seq) : undefined;
      const now = this.now();
      const rec: StageRecord = {
        key: `${c.snag.issueKey}#${seq}#${attempt}`,
        issueKey: c.snag.issueKey,
        seq,
        attempt,
        stepId: st.stepId,
        ...evidence,
        recordedBy: v.actorId,
        recordedAt: now,
        pass,
        ...claim.fields,
        ...qty.fields,
        ...(boqCode ? { boqCode } : {}),
        ...(headcountSample !== undefined ? { headcountSample } : {}),
        ...(hours !== undefined ? { hours: Math.round(hours * 100) / 100 } : {}),
      };
      const ops: AtomicOp[] = [];
      // a previous rejected attempt is superseded by this one
      for (const old of c.records.filter((r) => r.seq === seq && !r.superseded)) ops.push({ kind: 'record', value: { ...old, superseded: true } });
      ops.push({ kind: 'record', value: rec });
      const nextRecords = [...c.records.map((r) => (r.seq === seq ? { ...r, superseded: true } : r)), rec];
      const g = evaluateGate({ ...c, records: nextRecords });
      const state = afterStageChange(g.allowed);
      ops.push({ kind: 'snag', value: { ...c.snag, state } });
      const status: RecordStatus = !pass ? 'rejected' : step?.witness ? 'witness_pending' : headcountPending(step, rec) ? 'headcount_pending' : 'verified';
      ops.push({ kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, `stage_${status}`, { seq, stepId: st.stepId, reading, ...claim.fields, ...qty.fields, ...(evidence.channel === 'phone' ? { channel: 'phone' } : {}) }) });
      await this.commit(ops);
      // Outside the site's work hours: a line on the item's thread only, never a refusal or a flag.
      if (step && c.procedure) await this.legal.hoursNote(c.snag.issueKey, seq, step, c.procedure.procedureId, rec.capturedAt ?? rec.recordedAt, v.actorId);
      return ok({ status, ...(status === 'rejected' ? { missing: g.missing.filter((m) => m.seq === seq) } : {}), ...(claim.fields.claimReason ? { claim: claim.fields.claimReason } : {}) });
    }
  }

  /** Quick fix lane: the contractor's after photo. A different person verifies it (signAndClose) or rejects it. */
  private async recordQuickFix(v: Viewer, c: NonNullable<Awaited<ReturnType<HandoverService['loadChain']>>>, p: { photoKey: string; note?: string; capturedAt?: string; doorCode?: string; picked?: boolean }, opts: { channel?: 'whatsapp' | 'phone' } = {}): Promise<Result<{ status: RecordStatus }>> {
    if (!['raised', 'in_progress'].includes(c.snag.state)) return fail('INVALID_STATE', `${c.snag.issueKey} is ${STATE_LABEL[c.snag.state]}.`);
    const photo = await this.storedPhoto(c.snag.issueKey, p.photoKey);
    if (!photo) return fail('VALIDATION', 'Take an after photo first.');
    const reused = await this.store.findRecordByPhotoSha(photo.sha);
    if (reused) return fail('VALIDATION', `This photo was already used on ${reused.issueKey}${reused.stepId === QUICK_STEP ? '' : ` step ${reused.seq}`}. Take a new one.`);
    const now = this.now();
    const time = this.captureOf(photo, p.capturedAt, opts.channel);
    const late = captureTimeProblem(time.capturedAt, c.snag.recheckAt ?? c.snag.raisedAt, now, c.snag.recheckAt ? 'the re-check' : undefined);
    if (late) return fail('VALIDATION', late);
    const door = await this.doorProblem(c.snag.unitId, p.doorCode, v.accountId);
    if (door) return fail('VALIDATION', door);
    const attempt = c.records.filter((r) => r.seq === 1).length + 1;
    const rec: StageRecord = { key: `${c.snag.issueKey}#1#${attempt}`, issueKey: c.snag.issueKey, seq: 1, attempt, stepId: QUICK_STEP, photoKey: photo.photoKey, photoSha: photo.sha, pinRoom: c.snag.room, recordedBy: v.actorId, recordedAt: now, pass: true, ...(p.note ? { note: String(p.note).slice(0, 500) } : {}), capturedAt: new Date(String(time.capturedAt)).toISOString(), capturedSource: time.capturedSource, receivedAt: now, ...(door === null ? { doorCheck: 'ok' as const } : {}), ...(opts.channel ? { channel: opts.channel } : {}), ...(p.picked ? { picked: true } : {}) };
    const ops: AtomicOp[] = c.records.filter((r) => r.seq === 1 && !r.superseded).map((old) => ({ kind: 'record' as const, value: { ...old, superseded: true } }));
    ops.push({ kind: 'record', value: rec }, { kind: 'snag', value: { ...c.snag, state: 'chain_complete' } }, { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'quick_fix_recorded', opts.channel === 'phone' ? { channel: 'phone' } : undefined) });
    await this.commit(ops);
    return ok({ status: 'verified' });
  }

  /**
   * Rejects a quick fix's after photo with a reason. If the company has a repair procedure for this trade, the item
   * becomes a proven repair (the full chain); otherwise it goes back to the contractor as a quick fix.
   */
  async rejectQuickFix(caller: Caller, p: { issueKey: string; reason: string }): Promise<Result<{ lane: 'quick' | 'proven'; state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer checks fixes. Switch to Site engineer.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      if (c.snag.lane !== 'quick' || c.snag.state !== 'chain_complete') return fail('INVALID_STATE', 'Only a quick fix waiting for a check can be rejected.');
      const reason = String(p.reason ?? '').trim();
      if (reason.length < 3) return fail('VALIDATION', 'Say why, so the contractor knows what to redo.');
      const rec = latestRecords(c.records).get(1);
      const hasProcedure = (await this.store.listProcedureCache()).some((x) => x.discipline === c.snag.discipline);
      const lane: 'quick' | 'proven' = hasProcedure ? 'proven' : 'quick';
      const state: SnagState = hasProcedure ? 'raised' : 'in_progress';
      const ops: AtomicOp[] = [];
      if (rec) ops.push({ kind: 'record', value: { ...rec, witnessBy: v.actorId, witnessAt: this.now(), witnessDecision: 'rejected', note: reason.slice(0, 500), ...(hasProcedure ? { superseded: true } : {}) } });
      ops.push({ kind: 'snag', value: { ...c.snag, lane, state } }, { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'quick_fix_rejected', { reason: reason.slice(0, 200), lane }) });
      await this.commit(ops);
      return ok({ lane, state });
    });
  }

  /**
   * Who could check this independently? People who hold a SmartSnagFix role that may check (QA or approver), teammates
   * of the person asking first (Teamwork Graph), minus the asker and everyone who raised, diagnosed, approved or
   * recorded work on it. Never everyone on the site: Codegeist sites carry bot accounts of Jira's person type in every
   * project. A suggestion: the gate still decides.
   */
  async suggestChecker(caller: Caller, p: { issueKey: string }): Promise<Result<{ people: { accountId: string; name: string; why: string }[] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const people = this.deps.people;
      const s = await this.store.getSettings();
      if (!people || !s.projectKey) return ok({ people: [] });
      const took = new Set([c.snag.raisedBy, c.rca?.recordedBy, c.rca?.confirmedBy, c.plan?.approvedBy, ...c.records.map((r) => r.recordedBy)].filter(Boolean).map((a) => personOf(a!)));
      const can = Object.entries(s.roleMap ?? {}).filter(([id, role]) => (role === 'qa' || role === 'approver') && id !== caller.accountId && !took.has(id));
      if (!can.length) return ok({ people: [] });
      const team = new Set(await people.teammates(caller.accountId));
      // Teammates first; the rest keep the order they were given their roles in.
      const ranked = [...can.filter(([id]) => team.has(id)), ...can.filter(([id]) => !team.has(id))].slice(0, 5);
      const names = await people.names(ranked.map(([id]) => id));
      const out = ranked.filter(([id]) => names[id]).map(([id, role]) => {
        const what = role === 'qa' ? 'Site engineer' : 'Approver';
        return { accountId: id, name: names[id], why: team.has(id) ? `${what}, on your team` : what };
      });
      return ok({ people: out });
    });
  }

  /** "Not our work": the contractor hands the item back; QA re-routes it. The reason stays on the record. */
  async disputeItem(caller: Caller, p: { issueKey: string; reason: string }): Promise<Result<{ woId: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      return this.disputeFor(v, p);
    });
  }
  private async disputeFor(v: Viewer, p: { issueKey: string; reason: string }): Promise<Result<{ woId: string }>> {
    if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', 'The contractor says this.');
    const sn = await this.store.getSnag(String(p?.issueKey));
    if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
    const blocked = await this.guard(v, sn);
    if (blocked) return blocked;
    if (DONE_STATES.includes(sn.state) || sn.state === 'chain_complete') return fail('INVALID_STATE', 'Too late: the work is already recorded.');
    const reason = String(p.reason ?? '').trim();
    if (reason.length < 3) return fail('VALIDATION', 'Say whose work it is, or why it is not yours.');
    await this.commit([{ kind: 'snag', value: { ...sn, woId: '' } }, { kind: 'audit', value: await this.audit(sn.issueKey, v.actorId, 'contractor_disputed', { from: sn.woId, reason: reason.slice(0, 300) }) }]);
    // A meta mark, not a snag field (the entity's attributes are fixed in the manifest): the tower's Handed back filter.
    await this.store.putMeta(HANDBACK + sn.issueKey, { at: this.now() });
    return ok({ woId: '' });
  }

  /** "Need access": after handover the owner is asked on their portal request; before, the site lead (QA) sees it. */
  async needAccess(caller: Caller, p: { issueKey: string; when: string; at?: unknown }): Promise<Result<{ askedOwner: boolean }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      return this.needAccessFor(v, p);
    });
  }
  private async needAccessFor(v: Viewer, p: { issueKey: string; when: string; at?: unknown }): Promise<Result<{ askedOwner: boolean }>> {
    if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', 'The contractor asks for access.');
    const sn = await this.store.getSnag(String(p?.issueKey));
    if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
    const blocked = await this.guard(v, sn);
    if (blocked) return blocked;
    // A picked day and time (the time picker) is kept as it was picked; the words follow from it when none were typed.
    const at = validVisit(p.at) ? p.at : undefined;
    const typed = String(p.when ?? '').trim().slice(0, 120);
    const when = typed.length >= 3 ? typed : at ? visitWords(at) : typed;
    if (when.length < 3) return fail('VALIDATION', 'Suggest a day and time.');
    const askedOwner = !!sn.ownerRequestKey;
    if (sn.ownerRequestKey) await this.deps.jira.commentOnRequest(sn.ownerRequestKey, `The repair crew needs to get into your home for this. They suggest: ${when}. Reply here if that doesn't suit you.`).catch(() => undefined);
    await this.commit([{ kind: 'snag', value: { ...sn, accessRequest: `${when} (asked ${siteDay(this.now(), this.rulesOf(await this.store.getSettings()).timeZone)})` } }, { kind: 'audit', value: await this.audit(sn.issueKey, v.actorId, 'access_requested', { when, askedOwner }) }]);
    // A new proposal clears the owner's earlier answer.
    await this.store.putMeta(visitKey(sn.issueKey), at ? { at } : null);
    return ok({ askedOwner });
  }

  /** The proposed visit with its picked time and the owner's answer; one read, only while a visit is proposed. */
  private async visitFor(sn: Snag): Promise<{ visit?: Visit }> {
    if (!sn.accessRequest || DONE_STATES.includes(sn.state)) return {};
    return visitOf(sn, (await this.store.getMeta<VisitMeta>(visitKey(sn.issueKey))) ?? undefined);
  }

  /** The owner answers the crew's proposed visit: it suits them, or another time. The crew's request hears it too. */
  async answerVisit(caller: Caller, p: { ref?: unknown; answer?: unknown }): Promise<Result<{ answer: VisitAnswer }>> {
    return this.safe(async () => {
      const tv = await this.tenantViewer(caller);
      if ('ok' in tv) return tv;
      const sn = await this.store.getSnag(String(p?.ref ?? '').trim().toUpperCase());
      if (!sn || sn.unitId !== tv.unitId) return fail('NOT_FOUND', 'That item is not in your home.');
      return this.visitAnswered(sn, p?.answer);
    });
  }

  /** The same answer from the owner in the portal, on their own request (checked as ownerView is). */
  async ownerAnswerVisit(caller: Caller, p: { requestKey: string; answer?: unknown }): Promise<Result<{ answer: VisitAnswer }>> {
    return this.safe(async () => {
      const o = await this.ownerOf(caller, p?.requestKey);
      return 'ok' in o ? o : this.visitAnswered(o.sn, p?.answer);
    });
  }

  private async visitAnswered(sn: Snag, given: unknown): Promise<Result<{ answer: VisitAnswer }>> {
    {
      const p = { answer: given };
      if (p?.answer !== 'suits' && p?.answer !== 'another') return fail('VALIDATION', 'answer is suits or another.');
      if (!sn.accessRequest || DONE_STATES.includes(sn.state)) return fail('INVALID_STATE', 'No visit is proposed for this item.');
      const answer: VisitAnswer = p.answer;
      const m = (await this.store.getMeta<VisitMeta>(visitKey(sn.issueKey))) ?? {};
      if (m.reply?.answer === answer) return ok({ answer });
      await this.store.putMeta(visitKey(sn.issueKey), { ...m, reply: { answer, at: this.now() } });
      await this.commit([{ kind: 'audit', value: await this.audit(sn.issueKey, TENANT_ACTOR(sn.unitId), 'visit_answered', { answer }) }]);
      if (sn.portalRequestKey) await this.deps.jira.commentOnRequest(sn.portalRequestKey, answer === 'suits' ? 'The owner says the visit time suits them.' : 'The owner asks for another visit time. Propose a new one.').catch(() => undefined);
      return ok({ answer });
    }
  }

  /**
   * The units and rooms, as Jira project properties, so the phone app can offer them (it reads them with the user's own
   * token). Chunks of 600 units keep each property well under Jira's 32 KB limit.
   */
  async publishUnits(): Promise<{ chunks: number }> {
    const s = await this.store.getSettings();
    if (!s.projectKey) return { chunks: 0 };
    const units = (await this.store.listUnits()).sort((a, b) => a.tower.localeCompare(b.tower) || a.floor - b.floor || a.flat.localeCompare(b.flat));
    const rooms: string[][] = [];
    const roomIdx = (r: string[]) => {
      const k = JSON.stringify(r);
      let i = rooms.findIndex((x) => JSON.stringify(x) === k);
      if (i < 0) i = rooms.push(r) - 1;
      return i;
    };
    const rows = units.map((u) => [u.unitId, u.flat, roomIdx(u.rooms)] as const);
    const chunks = Math.max(1, Math.ceil(rows.length / 600));
    for (let i = 0; i < chunks; i++) await this.deps.jira.setProjectProperty(s.projectKey, `handoverlens.units.${i}`, { units: rows.slice(i * 600, (i + 1) * 600) });
    await this.deps.jira.setProjectProperty(s.projectKey, 'handoverlens.units', { v: 1, name: s.property?.name ?? 'Skyline', projectKey: s.projectKey, chunks, rooms });
    return { chunks };
  }

  /**
   * QA records the dates that drive the state's clocks: the owner's formal written notice (clocks start), the builder's
   * written offer, and the owner's acceptance (the repair deadline then runs from acceptance). null clears one.
   */
  async setNotice(caller: Caller, p: { issueKey: string; date: string | null; field?: 'notice' | 'offer' | 'accepted' }): Promise<Result<{ noticeAt?: string; offerAt?: string; acceptedAt?: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', 'The site engineer records these dates.');
      const sn = await this.store.getSnag(String(p?.issueKey));
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      const field = p.field ?? 'notice';
      const key = field === 'notice' ? 'noticeAt' : field === 'offer' ? 'offerAt' : 'acceptedAt';
      if (p.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.date))) return fail('VALIDATION', 'Pick a date.');
      // Noon UTC: the same calendar day in every US time zone.
      const at = p.date ? `${p.date}T12:00:00.000Z` : undefined;
      if (at && at.slice(0, 10) > this.now().slice(0, 10)) return fail('VALIDATION', "The date can't be in the future.");
      if (at && field === 'offer' && (!sn.noticeAt || at < sn.noticeAt)) return fail('VALIDATION', 'Record the formal notice first; the offer comes after it.');
      if (at && field === 'accepted' && (!sn.offerAt || at < sn.offerAt)) return fail('VALIDATION', 'Record the offer first; acceptance comes after it.');
      const next: Snag = { ...sn, stage: 'warranty' };
      if (at) next[key] = at;
      else {
        delete next[key];
        // Clearing an earlier date clears the ones that depend on it.
        if (field === 'notice') (delete next.offerAt, delete next.acceptedAt);
        if (field === 'offer') delete next.acceptedAt;
      }
      await this.commit([{ kind: 'snag', value: next }, { kind: 'audit', value: await this.audit(sn.issueKey, v.actorId, at ? `formal_${field}` : `formal_${field}_cleared`, { date: p.date }) }]);
      return ok({ noticeAt: next.noticeAt, offerAt: next.offerAt, acceptedAt: next.acceptedAt });
    });
  }

  /** QA switches the lane before work starts (a reason is kept). A proven repair can't go back to quick once a step is recorded. */
  async setLane(caller: Caller, p: { issueKey: string; lane: 'quick' | 'proven'; reason: string }): Promise<Result<{ lane: 'quick' | 'proven' }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', 'The site engineer picks quick fix or full procedure.');
      const sn = await this.store.getSnag(String(p?.issueKey));
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      if (p.lane !== 'quick' && p.lane !== 'proven') return fail('VALIDATION', 'Pick quick fix or full procedure.');
      if (sn.state !== 'raised' || (await this.store.listRecords(sn.issueKey)).length) return fail('INVALID_STATE', 'Work has started, so quick fix or full procedure is set now.');
      const reason = String(p.reason ?? '').trim();
      if (reason.length < 3) return fail('VALIDATION', 'Say why in a few words.');
      await this.commit([{ kind: 'snag', value: { ...sn, lane: p.lane } }, { kind: 'audit', value: await this.audit(sn.issueKey, v.actorId, 'lane_set', { lane: p.lane, reason: reason.slice(0, 200) }) }]);
      if (p.lane === 'quick') await this.portalForQuick({ ...sn, lane: 'quick' }, (await this.store.listWorkOrders()).find((w) => w.woId === sn.woId)?.contractorName);
      return ok({ lane: p.lane });
    });
  }

  /** Points a punch item at a contractor (when routing found none, or the contractor said "not our work"). */
  async assignContractor(caller: Caller, p: { issueKey: string; woId: string; /** Optional: why this contractor and not the floor's. Kept in the audit. */ reason?: string }): Promise<Result<{ woId: string; contractor: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', 'The site engineer assigns contractors.');
      const sn = await this.store.getSnag(String(p?.issueKey));
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      if (DONE_STATES.includes(sn.state)) return fail('INVALID_STATE', `${sn.issueKey} is already signed off.`);
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === p.woId);
      if (!wo) return fail('VALIDATION', 'Pick a contractor.');
      // Plumbing, electrical and HVAC work needs that trade's license (Texas licenses all three): a work order for another
      // trade never takes it, and assigning one would silently turn an outlet fault into finishes work.
      if (LICENSED_TRADES.includes(String(sn.discipline)) && wo.discipline !== sn.discipline) {
        const who = LICENSED_WHO[String(sn.discipline)];
        return fail('VALIDATION', `${tradeName(String(sn.discipline))} work needs a licensed ${who}. ${wo.contractorName}'s work order is for ${tradeName(String(wo.discipline))}. Add a licensed ${who} in Settings.`);
      }
      const reason = typeof p.reason === 'string' ? p.reason.trim().slice(0, 300) : '';
      await this.commit([{ kind: 'snag', value: { ...sn, woId: wo.woId, discipline: wo.discipline } }, { kind: 'audit', value: await this.audit(sn.issueKey, v.actorId, 'contractor_assigned', { woId: wo.woId, from: sn.woId, ...(reason ? { reason } : {}) }) }]);
      await this.portalForQuick({ ...sn, woId: wo.woId }, wo.contractorName);
      return ok({ woId: wo.woId, contractor: wo.contractorName });
    });
  }

  // ---------- local rules for other countries ----------
  /**
   * Writes a Local rules page for a country into Confluence (the procedures space), as a draft. Known places come
   * from the cited library we ship (Texas, California); anywhere else gets a page with every value "not found"
   * for a person to fill from a real source. Nothing changes until someone approves it.
   */
  async draftLocalRules(caller: Caller, p: { country: string }): Promise<Result<{ pageId: string; url: string; title: string; fromLibrary: boolean; problems: string[] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'tenant' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', 'Site staff draft local rules.');
      const country = String(p?.country ?? '').trim().slice(0, 60);
      if (country.length < 2) return fail('VALIDATION', 'Which country or state?');
      const s = await this.store.getSettings();
      if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
      // US only on screen: the kept India pack is never drafted from; India gets the blank page like any other place.
      const known = /california|^ca$|us-ca/i.test(country) ? RULES['US-CA'] : /texas|^tx$|us-tx/i.test(country) ? RULES['US-TX'] : undefined;
      const draft = known ? draftFromPack(known) : blankDraft(country);
      const note = known ? `Drafted by SmartSnagFix from its cited library for ${known.label}. Check each source before approving.` : `No cited library for ${country} yet: fill every "not found" value from a cited source, then approve.`;
      const title = `${s.property?.name ?? 'Skyline'} local rules: ${draft.label}`;
      const body = renderRulesPage(draft, 'Draft', note) + (await this.towerLine('tab=rules', 'See the rules on the tower'));
      const existing = await findPage(this.deps.confluence, s.spaceKey, title);
      let page: { pageId: string; url: string };
      if (existing) {
        await this.deps.confluence.updatePage(existing.pageId, title, body);
        page = existing;
      } else {
        const created = await this.deps.confluence.createPage(s.spaceKey, title, body, 'handoverlens-rules');
        if ('conflict' in created) return fail('CONFLICT', 'A page with this title already exists.');
        page = created;
      }
      const parsed = parseRulesPage(body);
      await this.store.putSettings({ ...s, rulesDraft: { pageId: page.pageId, url: page.url, label: draft.label, by: v.actorId, at: this.now() } });
      return ok({ pageId: page.pageId, url: page.url, title, fromLibrary: !!known, problems: parsed.ok ? parsed.problems : [parsed.error] });
    });
  }

  /** A person (the approver, not whoever drafted it) approves the drafted page; from then on due dates follow it. */
  async approveLocalRules(caller: Caller, p: { demoOverride?: boolean; reasons?: Partial<Record<SettingKey, string>> } = {}): Promise<Result<{ label: string; dueDays: number }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approver approves local rules. Switch to Approver ("Acting as" on the SmartSnagFix page).');
      const s = await this.store.getSettings();
      const d = s.rulesDraft;
      if (!d) return fail('INVALID_STATE', 'There is no drafted Local rules page.');
      if (v.actorId === d.by) return fail('SOD_VIOLATION', 'You drafted these rules, so someone else approves them.');
      const demo = await this.demoDutyCheck(v, [d.by], 'approve rules you drafted', d.pageId, p.demoOverride);
      if (demo) return demo;
      const page = await this.deps.confluence.getPage(d.pageId);
      if (!page) return fail('NOT_FOUND', 'The Local rules page is gone.');
      const allowed = s.spaceKey ? await this.deps.confluence.spaceId(s.spaceKey) : undefined;
      if (!allowed || page.spaceId !== allowed) return fail('VALIDATION', 'That page is not in the procedures space set in SmartSnagFix setup.');
      const parsed = parseRulesPage(page.body);
      if (!parsed.ok) return fail('VALIDATION', `The page could not be read: ${parsed.error}.`);
      if (parsed.problems.length) return fail('VALIDATION', `Not approved yet: fix these on the page first: ${parsed.problems.join('; ')}.`);
      const pack = packFromDraft(parsed.draft);
      // Each row against the checked rules: a row off one needs the approver's reason (src/service/legalDesk.ts).
      const legal = await this.legal.guardPack(v, d.by, pack, this.rulesOf(s), p?.reasons);
      if ('ok' in legal) return legal;
      await this.store.putSettings({ ...s, rulesPack: 'custom', customRules: pack, rulesDraft: undefined, rulesApproval: { pageId: d.pageId, version: page.version, label: pack.label, by: v.actorId, at: this.now() } });
      await this.legal.commitFlags(legal);
      return ok({ label: pack.label, dueDays: pack.dueDays });
    });
  }

  // ---------- Android capture app ----------
  /**
   * A punch item captured on the phone arrives as a plain Jira issue labelled handoverlens-capture, with a
   * handoverlens.capture property (unit, room, trade, words, the marked point) and the photo as an attachment.
   * This turns it into a punch item: checked against the tower and work orders, the photo fingerprinted from the
   * attachment bytes. Someone without a SmartSnagFix role (outside demo mode) gets it queued for QA triage instead.
   */
  async ingestCapture(issueKey: string, accountId: string): Promise<Result<{ issueKey: string; woId: string; triage?: 'pending'; walk?: 'draft' | 'withdrawn' }>> {
    return this.safe(async () => {
      const s = await this.store.getSettings();
      if (!s.projectKey || !issueKey.startsWith(`${s.projectKey}-`)) return fail('NOT_FOUND', 'Not a SmartSnagFix project issue.');
      const made = await this.store.getSnag(issueKey);
      if (made) {
        // A later write on a phone capture not yet triaged, or a walk row: the review's words, its severity, a withdrawal.
        if (made.source === 'field' && !DONE_STATES.includes(made.state) && (made.walk || made.triage === 'pending')) await this.captureChanged(made);
        return fail('INVALID_STATE', 'Already a punch item.');
      }
      const cap = await this.deps.jira.readCapture(issueKey);
      if (!cap || !cap.labels.includes('handoverlens-capture')) return fail('NOT_FOUND', 'Not a phone capture.');
      // A re-check of an item already claimed as done (recheckOf and verdict): the same capture trigger, its own rules.
      if ((cap.capture as { recheckOf?: unknown } | undefined)?.recheckOf) return this.recheck.fromCapture(issueKey, accountId, cap).then((r) => (r.ok ? ok({ issueKey: r.data.issueKey, woId: '' }) : r));
      const c = (cap.capture ?? {}) as { unitId?: string; room?: string; trade?: string; text?: string; pointX?: number; pointY?: number; urgent?: unknown; hazard?: unknown; pointFound?: unknown; picked?: unknown; capturedAt?: unknown; severity?: unknown; walk?: unknown };
      // A walk row (docs/photo-look-contract.md section 9). Taken out in the review: never a punch item, one tombstone
      // line; the capture claim keeps any later event from making it one.
      const walk = parseWalk(c.walk);
      if (walk?.state === 'withdrawn' || cap.labels.includes(WITHDRAWN_LABEL)) {
        if (await this.store.claimMeta(`capture:${issueKey}`, { at: this.now(), withdrawn: true })) {
          await this.store.deleteMeta(`walkDraft:${issueKey}`);
          await this.store.addAudit(await this.audit(issueKey, actorId(accountId, 'qa', s.demoMode), 'walk_withdrawn', { source: 'field', ...(walk ? { walk: walk.id, n: walk.n } : {}) }));
        }
        return ok({ issueKey, woId: '', walk: 'withdrawn' as const });
      }
      const unit = await this.store.getUnit(String(c.unitId ?? ''));
      if (!unit || !unit.rooms.includes(String(c.room))) return fail('VALIDATION', 'Unknown unit or room.');
      // The phone no longer asks for a trade: none sent means a draft trade from the words and QA confirms it at triage.
      const noTrade = !String(c.trade ?? '').trim();
      if (!noTrade && !DISCIPLINES.includes(c.trade as Discipline)) return fail('VALIDATION', 'That trade is not known.');
      const raw = String(c.text ?? '').trim();
      if (raw.length < 5 || raw.length > 2000) return fail('VALIDATION', 'Describe the problem in 5 to 2000 characters.');
      // A draft waits on the phone's walk until Send, out of triage. Its first words are kept: raw input is frozen.
      if (walk?.state === 'draft') {
        await this.store.claimMeta(`walkDraft:${issueKey}`, { text: raw, at: this.now() });
        return ok({ issueKey, woId: '', walk: 'draft' as const });
      }
      const first = walk ? (await this.store.getMeta<{ text: string }>(`walkDraft:${issueKey}`))?.text : undefined;
      const trade: string = noTrade ? guessDiscipline(raw) : String(c.trade);
      const wo = findWorkOrder(await this.store.listWorkOrders(), unit, trade);
      const role = s.demoMode ? 'qa' : s.roleMap?.[accountId];
      const now = this.now();
      const handover = unit.handoverDate ?? s.possessionDate;
      const snag: Snag = { issueKey, unitId: unit.unitId, room: String(c.room), discipline: trade, rawText: first ?? raw, state: 'raised', raisedBy: actorId(accountId, 'qa', s.demoMode), raisedAt: now, woId: wo?.woId ?? '', source: 'field', lane: laneFor(trade, raw), stage: handover && now >= handover ? 'warranty' : 'before_handover' };
      // The inspector's edits in the walk review are their own words beside the frozen raw text.
      if (first && first !== raw) snag.reviewedText = raw;
      if (walk) snag.walk = { id: walk.id, row: walk.row, n: walk.n };
      const severity = parseSeverity(c.severity);
      if (severity) Object.assign(snag, { severity, severityFrom: 'phone' as const });
      if (role !== 'qa' || noTrade) snag.triage = 'pending';
      if (typeof c.pointX === 'number') snag.pinX = clamp01(c.pointX);
      if (typeof c.pointY === 'number') snag.pinY = clamp01(c.pointY);
      // "Dangerous now?" on the phone: the person's answer, or the words (sparks, gas, water at an outlet).
      if (c.hazard === true || c.urgent === true || severity === 'urgent' || isHazard(raw)) snag.urgent = true;
      // The raise photo is the image attachment only; the phone's short clip stays an attachment, kept as evidence.
      if (cap.clip) snag.clip = { attachmentId: cap.clip.id, fileName: cap.clip.fileName };
      // A photo picked from the gallery (docs/photo-look-contract.md): QA sees that, and its own time when it had one.
      if (c.picked === true) {
        snag.photoPicked = true;
        const taken = typeof c.capturedAt === 'string' ? Date.parse(c.capturedAt) : NaN;
        if (!Number.isNaN(taken)) snag.photoTakenAt = new Date(taken).toISOString();
      }
      const sha = cap.photoDataUrl ? await photoSha(cap.photoDataUrl) : undefined;
      if (sha && cap.photoDataUrl) {
        snag.photoKey = `${issueKey}/${sha.slice(0, 16)}`;
        await this.store.putPhoto(snag.photoKey, cap.photoDataUrl);
      }
      // Two trigger runs (issue created, then updated by the photo upload) can both get here: one makes the punch item.
      // The other waits for it, so its photo check after this finds the item (the photo may have landed after the read).
      if (!(await this.store.claimMeta(`capture:${issueKey}`, { at: now }))) {
        for (let i = 0; i < 10 && !(await this.store.getSnag(issueKey)); i++) {
          await new Promise((r) => setTimeout(r, 500));
          this.store.fresh?.();
        }
        return fail('INVALID_STATE', 'Already a punch item.');
      }
      const raised = await this.audit(issueKey, snag.raisedBy, 'raised', { source: 'field', unitId: unit.unitId, room: snag.room, woId: snag.woId, photo: !!sha, ...(cap.clip ? { clip: true } : {}), ...(c.pointFound === true ? { pointed: true } : {}), ...(snag.urgent ? { urgent: true } : {}) });
      await this.commit([{ kind: 'snag', value: snag }, { kind: 'audit', value: raised }]).catch(async (e) => {
        // Nothing saved: free the capture so the next trigger run can make it.
        if (!(await this.store.getSnag(issueKey))) await this.store.deleteMeta(`capture:${issueKey}`);
        throw e;
      });
      if (first) await this.store.deleteMeta(`walkDraft:${issueKey}`);
      await this.portalForQuick(snag, wo?.contractorName);
      await this.autoPlan({ accountId }, snag);
      return ok({ issueKey, woId: snag.woId, ...(snag.triage ? { triage: 'pending' as const } : {}) });
    });
  }

  /**
   * The capture property written again on an item already made (the phone walk's Send, or an older phone's draft that
   * became an item): withdrawn forgets it like a deleted item (one tombstone line); otherwise a later severity (unless QA
   * set one) and the review's words, kept as reviewedText beside the frozen raw text. Reads the property only.
   */
  private async captureChanged(sn: Snag): Promise<void> {
    const c = (await this.deps.jira.getIssueProperty(sn.issueKey, CAPTURE_PROPERTY).catch(() => undefined)) as { text?: unknown; severity?: unknown; urgent?: unknown; walk?: unknown } | undefined;
    if (!c || typeof c !== 'object') return;
    const walk = parseWalk(c.walk);
    if (walk?.state === 'withdrawn') {
      await this.forgetDeleted(sn.issueKey, 'phone', 'walk_withdrawn');
      return;
    }
    const next: Snag = { ...sn };
    const severity = parseSeverity(c.severity);
    if (severity && sn.severityFrom !== 'qa') Object.assign(next, { severity, severityFrom: 'phone' as const });
    if (severity === 'urgent' || c.urgent === true) next.urgent = true;
    const words = typeof c.text === 'string' ? c.text.trim() : '';
    if (words.length >= 5 && words.length <= 2000 && words !== sn.rawText) next.reviewedText = words;
    if (walk && !sn.walk) next.walk = { id: walk.id, row: walk.row, n: walk.n };
    const changed = (['severity', 'urgent', 'reviewedText', 'walk'] as const).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(sn[k]));
    if (!changed.length) return;
    await this.commit([{ kind: 'snag', value: next }, { kind: 'audit', value: await this.audit(sn.issueKey, sn.raisedBy, 'capture_updated', { source: 'field', ...(changed.includes('severity') ? { severity: next.severity } : {}), ...(changed.includes('reviewedText') ? { words: true } : {}) }) }]);
  }

  /**
   * QA (or the approver) sets how bad an item is: Cosmetic, Standard or Urgent. Urgent and hazards keep today's urgent
   * handling, and an urgent item stays Urgent. Cosmetic only suggests the quick fix; QA confirms it with the lane switch.
   */
  async setSeverity(caller: Caller, p: { issueKey: string; severity: unknown }): Promise<Result<{ severity: Severity; urgent: boolean; suggestQuickFix: boolean }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer' || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', 'The site engineer sets the severity. Switch to Site engineer.');
      const severity = parseSeverity(p?.severity);
      if (!severity) return fail('VALIDATION', 'Pick Cosmetic, Standard or Urgent.');
      const sn = await this.store.getSnag(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      if (DONE_STATES.includes(sn.state)) return fail('INVALID_STATE', `${sn.issueKey} is already signed off.`);
      if (severity !== 'urgent' && severityOf(sn) === 'urgent') return fail('VALIDATION', 'Make it safe first. An urgent item or a hazard stays Urgent.');
      const next: Snag = { ...sn, severity, severityFrom: 'qa', ...(severity === 'urgent' ? { urgent: true } : {}) };
      if (sn.severity !== severity || sn.severityFrom !== 'qa') await this.commit([{ kind: 'snag', value: next }, { kind: 'audit', value: await this.audit(sn.issueKey, v.actorId, 'severity_set', { severity }) }]);
      return ok({ severity, urgent: !!next.urgent, suggestQuickFix: suggestsQuickFix(next) && !(await this.store.listRecords(sn.issueKey)).length });
    });
  }

  /** The phone sends the photo just after creating the issue; when it lands (an issue update), attach it to the punch item. */
  async fillCapturePhoto(issueKey: string): Promise<Result<{ photo: boolean }>> {
    return this.safe<{ photo: boolean }>(async () => {
      let snag = await this.store.getSnag(issueKey);
      if (!snag || snag.source !== 'field' || (snag.photoKey && snag.clip)) return ok({ photo: false });
      const cap = await this.deps.jira.readCapture(issueKey);
      // The clip can land after the photo (two uploads): keep it once it is there.
      if (cap?.clip && !snag.clip) {
        snag = { ...snag, clip: { attachmentId: cap.clip.id, fileName: cap.clip.fileName } };
        await this.store.atomically([{ kind: 'snag', value: snag }]);
      }
      if (snag.photoKey) return ok({ photo: false });
      const sha = cap?.photoDataUrl ? await photoSha(cap.photoDataUrl) : undefined;
      if (!sha || !cap?.photoDataUrl) return ok({ photo: false });
      const photoKey = `${issueKey}/${sha.slice(0, 16)}`;
      await this.store.putPhoto(photoKey, cap.photoDataUrl);
      await this.commit([
        { kind: 'snag', value: { ...snag, photoKey } },
        { kind: 'audit', value: await this.audit(issueKey, snag.raisedBy, 'photo_added', { source: 'field' }) },
      ]);
      return ok({ photo: true });
    });
  }

  /**
   * Gate gap: an issue created straight in Jira in the SmartSnagFix project has no chain, so the validator refuses Done.
   * QA brings it in from the issue panel: a phone capture takes the capture path; anything else becomes a punch item
   * waiting for triage (trade and room), exactly like an owner report. Its words are kept as the frozen raw text.
   */
  async bringIntoHoldpoint(caller: Caller, p: { issueKey: string }): Promise<Result<{ issueKey: string; woId: string; triage?: 'pending' }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role. Ask a Jira admin to add you in SmartSnagFix setup.');
      if (v.persona === 'tenant' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer brings issues into SmartSnagFix. Switch to Site engineer.');
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const s = await this.store.getSettings();
      if (!s.projectKey || !key.startsWith(`${s.projectKey}-`)) return fail('NOT_FOUND', `SmartSnagFix only covers issues in project ${s.projectKey ?? '(not set up)'}.`);
      if (await this.store.getSnag(key)) return fail('INVALID_STATE', 'Already a punch item.');
      const parked = parkedDemoMessage(key, s);
      if (parked) return fail('INVALID_STATE', parked);
      if (s.seedKeys?.includes(key)) return fail('INVALID_STATE', 'This Skyline item is still being built. Open SmartSnagFix setup and press Start over.');
      const issue = await this.deps.jira.readCapture(key);
      if (!issue) return fail('NOT_FOUND', `SmartSnagFix could not read ${key}.`);
      if (issue.labels.includes('handoverlens-capture')) {
        const r = await this.ingestCapture(key, caller.accountId);
        // A phone walk row: it comes in on Send (or never, when taken out in the review).
        if (r.ok && r.data.walk) return fail('INVALID_STATE', r.data.walk === 'draft' ? `${key} is a row of a phone walk not sent yet. It comes in when the inspector sends the walk.` : `${key} was taken out of its phone walk, so it is not a punch item.`);
        return r;
      }
      const words = [issue.summary, issue.text].map((x) => String(x ?? '').trim()).filter(Boolean).join('\n').slice(0, 2000);
      if (words.length < 5) return fail('VALIDATION', 'Describe the problem in the issue first.');
      const { unit } = matchUnit((await this.store.listUnits()).filter((u) => u.typeId !== 'common'), words);
      if (!unit) return fail('VALIDATION', "SmartSnagFix can't tell which unit this is. Put the unit number (for example 1204) in the summary, then try again.");
      const discipline = guessDiscipline(words);
      const wo = findWorkOrder(await this.store.listWorkOrders(), unit, discipline);
      const now = this.now();
      const handover = unit.handoverDate ?? s.possessionDate;
      const snag: Snag = { issueKey: key, unitId: unit.unitId, room: roomIn(unit, words), discipline, rawText: words, state: 'raised', raisedBy: v.actorId, raisedAt: now, woId: wo?.woId ?? '', source: 'qa', triage: 'pending', lane: laneFor(discipline, words), stage: handover && now >= handover ? 'warranty' : 'before_handover', ...(URGENT_SIGNS.test(words) ? { urgent: true } : {}) };
      const sha = issue.photoDataUrl ? await photoSha(issue.photoDataUrl) : undefined;
      if (sha && issue.photoDataUrl) {
        snag.photoKey = `${key}/${sha.slice(0, 16)}`;
        await this.store.putPhoto(snag.photoKey, issue.photoDataUrl);
      }
      await this.commit([{ kind: 'snag', value: snag }, { kind: 'audit', value: await this.audit(key, v.actorId, 'raised', { source: 'jira', unitId: unit.unitId, room: snag.room }) }]);
      return ok({ issueKey: key, woId: snag.woId, triage: 'pending' as const });
    });
  }

  // ---------- contractor portal (JSM customers, no Jira licence) ----------
  /** When a plan is approved, the contractor gets a portal request for the repair steps (the normal JSM email link). Never blocks approval. */
  /**
   * A proven repair gets its fix plan straight away: the steps of the company's matching Confluence procedure, cited,
   * waiting for the cause to be confirmed and an approver to approve. No match: nothing is invented; it waits for a person.
   */
  private async autoPlan(caller: Caller, snag: Snag): Promise<string | undefined> {
    if (snag.lane !== 'proven' || snag.triage === 'pending') return undefined;
    const r = await this.proposeFromProcedure(caller, { issueKey: snag.issueKey }).catch(() => undefined);
    return r?.ok ? r.data.procedureId : undefined;
  }

  /**
   * Daily: every overdue item gets one public comment on its contractor's portal request (JSM emails the crew), and the
   * owner's request gets a softer note. Once a day at most per item.
   */
  async nudgeOverdue(): Promise<{ nudged: number }> {
    await this.loop.retryFailed().catch(() => undefined);
    await this.recheck.retryStatus().catch(() => undefined);
    await this.graph.retryPending().catch(() => undefined);
    // A pinned site rules page changed or removed in Confluence reads stale (no page-updated trigger).
    await this.legal.checkPins().catch(() => undefined);
    const s = await this.store.getSettings();
    const today = this.now().slice(0, 10);
    // Only open items with a request to comment on can be nudged: none (a quiet site), and the units are never read.
    const open = (await this.store.listSnags()).filter((sn) => !DONE_STATES.includes(sn.state) && sn.triage !== 'pending' && sn.nudgedOn !== today && (sn.portalRequestKey || sn.ownerRequestKey));
    if (!open.length) return { nudged: 0 };
    const units = new Map((await this.store.listUnits()).map((u) => [u.unitId, u]));
    let nudged = 0;
    for (const sn of open) {
      const due = dueFor(externalView(sn), this.now(), units.get(sn.unitId)?.handoverDate ?? s.possessionDate, this.rulesOf(s), s.serviceTargetDays);
      if (!due.overdue) continue;
      const late = -due.daysLeft;
      if (sn.portalRequestKey) await this.deps.jira.commentOnRequest(sn.portalRequestKey, `Late by ${late} day${late === 1 ? '' : 's'}. ${sn.issueKey} is waiting on your next step.`).catch(() => undefined);
      if (sn.ownerRequestKey) await this.deps.jira.commentOnRequest(sn.ownerRequestKey, `This is taking longer than we aimed for. We've reminded the repair team.`).catch(() => undefined);
      // Read again: the comments take a second or so, and QA may have signed the item meanwhile (never write the old copy).
      const cur = await this.store.getSnag(sn.issueKey);
      if (!cur || DONE_STATES.includes(cur.state)) continue;
      await this.store.atomically([{ kind: 'snag', value: { ...cur, nudgedOn: today } }, ...(sn.ownerRequestKey ? [{ kind: 'audit' as const, value: await this.audit(sn.issueKey, APP_ACTOR, 'owner_nudged') }] : [])]);
      nudged++;
      // Belle's hop on the Agents lens: the reminder she sent today (one per item, the newest).
      const c = await this.loadChain(sn.issueKey).catch(() => undefined);
      if (c) await this.noteHops(c, [{ agent: 'belle', at: this.now(), started: { kind: 'schedule' }, ranOn: 'forge', out: { text: `Reminded ${sn.portalRequestKey ? 'the crew' : 'the repair team'}: ${late} day${late === 1 ? '' : 's'} late` } }], undefined, true);
    }
    return { nudged };
  }

  /** A quick fix needs no plan: its portal request goes to the contractor as soon as it is routed. */
  private async portalForQuick(snag: Snag, contractor: string | undefined): Promise<void> {
    if (snag.lane !== 'quick' || !snag.woId || snag.triage === 'pending') return;
    await this.ensurePortalRequest(snag, contractor);
  }

  /** The item's repair request, raised and saved on the item when it has none (quick fixes, a contractor's list). */
  private async ensurePortalRequest(snag: Snag, contractor: string | undefined): Promise<string | undefined> {
    const key = await this.raisePortalFor(snag, contractor);
    if (key && key !== snag.portalRequestKey) {
      const cur = await this.store.getSnag(snag.issueKey);
      if (cur) await this.store.atomically([{ kind: 'snag', value: { ...cur, portalRequestKey: key } }]);
    }
    return key;
  }

  private async raisePortalFor(snag: Snag, contractor: string | undefined): Promise<string | undefined> {
    const s = await this.store.getSettings();
    if (!s.portal || snag.portalRequestKey) return snag.portalRequestKey;
    try {
      const key = await this.deps.jira.raisePortalRequest(
        s.portal,
        snag.issueKey,
        `${snag.issueKey} ${snag.lane === 'quick' ? 'after photo' : 'repair steps'}, Unit ${snag.unitId.split('-').pop()} ${snag.room}${contractor ? ` (${contractor})` : ''}`,
        portalIntro(snag, `Unit ${snag.unitId.split('-').pop()}`, contractor),
      );
      // The phone reads its job from the card under the intro.
      await this.refreshJobCard(snag.issueKey, key).catch(() => undefined);
      // The contractor's crew see their own repair request in the portal.
      const crew = Object.entries(s.portalCompanyMap ?? {}).filter(([, co]) => co === contractor).map(([id]) => id);
      await this.deps.jira.addRequestParticipants(key, crew).catch(() => undefined);
      return key;
    } catch {
      return undefined;
    }
  }

  /**
   * Portal customers can't make calls as themselves (Atlassian ECO-838), so this path checks the person first:
   * they must be mapped to the contractor company on the punch item's work order (demo mode: any signed-in person,
   * as that company). Only then is the linked punch item read with the app's rights. They can only record stages.
   */
  private async portalContractor(caller: Caller, requestKey: string): Promise<{ v: Viewer; key: string } | Result<never>> {
    if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
    const s = await this.store.getSettings();
    if (!s.projectKey) return fail('INVALID_STATE', 'SmartSnagFix is not set up yet.');
    const key = await this.deps.jira.linkedPunchItem(String(requestKey ?? '').toUpperCase(), s.projectKey);
    if (!key) return fail('NOT_FOUND', 'This request is not linked to a punch item.');
    const snag = await this.store.getSnag(key);
    if (!snag) return fail('NOT_FOUND', `${key} is not a SmartSnagFix punch item.`);
    // A materials request for purchasing lives in the same service project and links to the punch item too.
    const asked = String(requestKey ?? '').toUpperCase();
    if ([snag.materialsRequest, ...(snag.materialsRequest?.extras ?? [])].some((r) => r?.issueKey === asked)) return fail('NOT_FOUND', 'This is a materials request for purchasing, not a repair request.');
    const wo = (await this.store.listWorkOrders()).find((w) => w.woId === snag.woId);
    const company = s.portalCompanyMap?.[caller.accountId] ?? s.companyMap?.[caller.accountId] ?? (s.demoMode ? wo?.contractorName : undefined);
    if (!wo || company !== wo.contractorName) return fail('FORBIDDEN_ROLE', 'This punch item is on another company\'s work order.');
    const v: Viewer = { accountId: caller.accountId, role: 'contractor', actorId: actorId(caller.accountId, 'contractor', s.demoMode), demoMode: s.demoMode, persona: 'contractor', company };
    return { v, key };
  }

  /**
   * The crew's next open job once nothing is left to record on this one: their oldest other open item that has its own
   * portal request (the request is the crew's way in), with its unit, floor and first photo for the tile.
   */
  private async nextJobFor(company: string, current: string, s: Settings): Promise<PortalView['nextJob']> {
    const wos = new Set((await this.store.listWorkOrders()).filter((w) => w.contractorName === company).map((w) => w.woId));
    const sn = (await this.store.listSnags())
      .filter((x) => x.issueKey !== current && wos.has(x.woId) && x.portalRequestKey && !DONE_STATES.includes(x.state) && x.state !== 'chain_complete' && x.triage !== 'pending' && x.triage !== 'rejected')
      .sort((a, b) => a.raisedAt.localeCompare(b.raisedAt))[0];
    if (!sn?.portalRequestKey) return undefined;
    return this.jobTile(sn, s);
  }

  /** A punch item as the crew's job tile (the next job, each row of the portal list): unit, floor of floors, row photo. */
  private async jobTile(sn: Snag, s: Settings): Promise<NonNullable<PortalView['nextJob']>> {
    const [unit, units, c] = await Promise.all([this.store.getUnit(sn.unitId), this.store.listUnits(), this.loadChain(sn.issueKey)]);
    const floors = Math.max(1, ...units.filter((u) => u.tower === unit?.tower).map((u) => u.floor));
    // The row photo the lists use (the raise photo, else the latest step photo); a stored one is sent as is, since the
    // crew on the portal cannot read photos by key.
    const thumb = rowPhoto(sn, c?.plan ? stageStatuses(c) : []).photo;
    const photo = thumb && !isSeedPhoto(thumb.key) ? await this.store.getPhoto(thumb.key) : undefined;
    return {
      issueKey: sn.issueKey, unitId: sn.unitId, unit: unitWords(unit, sn.unitId, s.property), room: sn.room, floor: unit?.floor ?? 1, floors, requestKey: sn.portalRequestKey ?? '',
      ...(s.portal?.url ? { link: `${s.portal.url}/${sn.portalRequestKey}` } : {}), ...(photo ? { photo } : thumb ? { thumb } : {}),
    };
  }

  async portalView(caller: Caller, p: { requestKey: string }): Promise<Result<PortalView>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      const c = (await this.loadChain(pc.key))!;
      // A request written before the short intro gets it now (a no-op when the card is current).
      await this.refreshJobCard(pc.key, undefined, c).catch(() => undefined);
      const settings = await this.store.getSettings();
      if (c.snag.lane === 'quick') {
        const rec = latestRecords(c.records).get(1);
        const done = !!rec && rec.pass && rec.witnessDecision !== 'rejected';
        return ok<PortalView>({
          issueKey: pc.key, unitId: c.snag.unitId, room: c.snag.room, company: pc.v.company!, done: done ? 1 : 0, total: 1, waitingOnWitness: done && c.snag.state === 'chain_complete' ? [1] : [],
          next: done ? null : { seq: 1, name: 'After photo', kind: 'work', evidence: rec?.witnessDecision === 'rejected' ? `Sent back: ${rec.note ?? ''}` : 'A clear photo of the fixed area', limit: null, retry: rec?.witnessDecision === 'rejected' },
          planApproved: true, rules: rulesSummary(this.rulesOf(settings)), ...(await this.doorView(c.snag.unitId, pc.v.demoMode, pc.v.accountId)),
          ...(done ? await this.nextJobFor(pc.v.company!, pc.key, settings).then((nextJob) => (nextJob ? { nextJob } : {})) : {}),
        });
      }
      const stages = stageStatuses(c);
      const next = stages.find((x) => x.status === 'open' || x.status === 'rejected');
      const nextJob = next?.step ? undefined : await this.nextJobFor(pc.v.company!, pc.key, settings);
      return ok({
        ...(nextJob ? { nextJob } : {}),
        issueKey: pc.key,
        unitId: c.snag.unitId,
        room: c.snag.room,
        company: pc.v.company!,
        done: stages.filter((x) => x.status === 'verified').length,
        total: stages.length,
        ...(c.procedure ? { procedureId: c.procedure.procedureId } : {}),
        proven: stages.filter((x) => x.status === 'verified').map((x) => x.seq),
        waitingOnWitness: stages.filter((x) => x.status === 'witness_pending').map((x) => x.seq),
        next: next?.step
          ? {
              seq: next.seq, name: next.step.name, kind: next.step.kind, evidence: next.step.evidence, limit: next.step.limit ?? null, retry: next.status === 'rejected',
              citation: c.procedure ? `${c.procedure.title}, step ${next.step.stepNo}` : undefined,
              ...(c.procedure ? { legal: await this.legal.stepLine(next.step, c.procedure.procedureId) } : {}),
              ...(next.step.crewMax !== undefined ? { crewMax: next.step.crewMax } : {}),
              ...(next.step.material ? { material: next.step.material } : {}),
              ...(next.record?.claimDecision === 'sent_back' ? { sentBack: next.record.claimNote ?? '' } : {}),
              ...(rejectReason(next.record) ? { rejectedWhy: rejectReason(next.record) } : {}),
              ...(numbersOnlyRedo(next.record, next.step, c.snag.room) ? { numbersOnly: true, keptPhoto: await this.store.getPhoto(next.record!.photoKey!) } : {}),
            }
          : null,
        claims: stages.filter((x) => x.status === 'claim_pending').map((x) => ({ seq: x.seq, reason: x.record?.claimReason ?? '' })),
        // Critical steps recorded and waiting: the video to record, or the wait once it is sent (no visit date is given).
        inspect: stages.flatMap((x) => (x.status === 'witness_pending' ? [{ seq: x.seq, name: x.step?.name ?? '', sent: !!x.record?.inspection?.frames?.length }] : [])),
        ...(await this.portalAsks(c.snag, settings)),
        materialsToConfirm: (c.snag.materialsRequest?.slips ?? []).filter((sl) => !sl.confirmed && sl.toCompany === pc.v.company).map((sl) => ({ slipId: sl.id, name: sl.name, unit: sl.unit, qty: sl.qty, at: sl.at })),
        planApproved: c.plan?.status === 'approved',
        // A comeback: the crew sees which item it came back from and the step QA marked failed, not just "no plan yet".
        ...(c.snag.comebackOf ? { cameBackFrom: { of: c.snag.comebackOf, ...(await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps').then((m) => (m?.[c.snag.issueKey] ? { stepNo: Number(m[c.snag.issueKey].stepId.split('#')[1]) } : {}))) } } : {}),
        rules: rulesSummary(this.rulesOf(settings)),
        ...(await this.portalCharge(c, pc.v)),
        ...(c.payer ? { payer: { payer: c.payer.payer, explanation: c.payer.explanation, status: c.payer.status, ...(c.payer.dispute ? { dispute: { reason: c.payer.dispute.reason, decision: c.payer.dispute.decision, decisionReason: c.payer.dispute.decisionReason, to: c.payer.dispute.to } } : {}) } } : {}),
        ...(await this.doorView(c.snag.unitId, pc.v.demoMode, pc.v.accountId)),
        ...(await this.visitFor(c.snag)),
        ...(await this.workHours()),
      });
    });
  }

  /**
   * The back-charge on this job: notice, cure date and status (src/core/ledger.ts), no amount. The charged company is
   * named when it is not the crew's own (who pays already names it on the same screen).
   */
  private async portalCharge(c: Chain, v: Viewer): Promise<{ charge?: string }> {
    const row = c.payer?.payerWoId ? await this.ledger.itemRow(c.snag, v) : undefined;
    return row ? { charge: `${row.contractor === v.company ? '' : `${row.contractor}: `}${chargeNotice(row)}` } : {};
  }

  /** The evidence requests on the days this item was worked (its work order's snapshot), for the crew's portal. */
  private async portalAsks(snag: Snag, s: Settings): Promise<{ laborAsks?: LaborAsk[] }> {
    const wo = (await this.store.listWorkOrders()).find((w) => w.woId === snag.woId);
    const asks = wo ? (await this.billing.laborAsksFor(wo, s)).filter((a) => a.issueKeys.includes(snag.issueKey)) : [];
    return asks.length ? { laborAsks: asks } : {};
  }

  async portalDispute(caller: Caller, p: { requestKey: string; reason: string }): Promise<Result<{ woId: string }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      return this.disputeFor(pc.v, { issueKey: pc.key, reason: p.reason });
    });
  }
  async portalNeedAccess(caller: Caller, p: { requestKey: string; when: string; at?: unknown }): Promise<Result<{ askedOwner: boolean }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      return this.needAccessFor(pc.v, { issueKey: pc.key, when: p.when, at: p.at });
    });
  }

  /** One step from the portal: photo (fingerprinted here), reading if it's a test. Same checks as the panel. */
  async portalRecordStep(caller: Caller, p: { requestKey: string; seq: number; dataUrl: string; reading?: number; crew?: number; materialQty?: number; qty?: number; capturedAt?: string; doorCode?: string; clientId?: string }): Promise<Result<{ status: RecordStatus; claim?: string }>> {
    return this.safe(async () => {
      const send = sendKey('portalRecordStep', caller, p?.clientId);
      if (send === false) return fail('VALIDATION', BAD_SEND);
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      // A step a dead run already recorded (this person, this step, since the send began): its status, as a success.
      const found = async (was: SendRow<{ status: RecordStatus; claim?: string }>) => {
        const c = await this.loadChain(pc.key);
        const st = c ? stageStatuses(c).find((x) => x.seq === Number(p.seq)) : undefined;
        const rec = st?.record;
        // The record's photo is this send's own (its hash names the photo): the send's mark on the record. stage_record is
        // a manifest entity, so the send id itself cannot be stored there without a manifest change.
        const sha = p.dataUrl ? await photoSha(String(p.dataUrl)) : undefined;
        const same = !sha || rec?.photoKey === `${pc.key}/${sha.slice(0, 16)}`;
        return rec && same && rec.recordedBy === pc.v.actorId && Date.parse(rec.recordedAt) >= Date.parse(was.at) && st.status !== 'open' ? ok({ status: st.status as RecordStatus }) : undefined;
      };
      return this.once(send, async () => this.portalRecordResult(await this.portalRecordFor(pc, p)), found);
    });
  }
  /**
   * The portal's record path after the person is checked: the portal screen and the phone (a request comment, see
   * src/service/phone.ts) both come through here, so both get the same photo, claim and gate rules.
   */
  protected async portalRecordFor(pc: { v: Viewer; key: string }, p: { seq: number; dataUrl?: string; reading?: number; crew?: number; materialQty?: number; qty?: number; capturedAt?: string; doorCode?: string; hours?: number; note?: string; picked?: boolean }, opts: { channel?: 'phone' } = {}): Promise<Awaited<ReturnType<HandoverService['recordStageFor']>>> {
    const dataUrl = String(p?.dataUrl ?? '');
    const claim = { issueKey: pc.key, seq: Number(p.seq), crew: p.crew, materialQty: p.materialQty, qty: p.qty, ...(p.hours !== undefined ? { hours: p.hours } : {}) };
    // A claim sent back takes the numbers only: the step keeps its first photo and a new one is refused.
    const c = await this.loadChain(pc.key);
    const st = c ? stageStatuses(c).find((x) => x.seq === claim.seq) : undefined;
    const numbersOnly = !!c && st?.status === 'rejected' && !!numbersOnlyRedo(st.record, st.step, c.snag.room);
    if (numbersOnly && dataUrl) return fail('VALIDATION', numbersOnlyMessage(st?.step));
    if (numbersOnly) return this.recordStageFor(pc.v, claim, opts);
    if (dataUrl.length > 230_000) return fail('VALIDATION', 'Photo is too large after compression.');
    const sha = await photoSha(dataUrl);
    if (!sha) return fail('VALIDATION', 'Take a photo of this step.');
    const photoKey = `${pc.key}/${sha.slice(0, 16)}`;
    await this.store.putPhoto(photoKey, dataUrl);
    return this.recordStageFor(pc.v, { ...claim, photoKey, reading: p.reading, capturedAt: p.capturedAt, doorCode: p.doorCode, ...(p.note ? { note: p.note } : {}), ...(p.picked ? { picked: true } : {}) }, opts);
  }
  private portalRecordResult(r: Awaited<ReturnType<HandoverService['recordStageFor']>>): Result<{ status: RecordStatus; claim?: string }> {
    return r.ok ? ok({ status: r.data.status, ...(r.data.claim ? { claim: r.data.claim } : {}) }) : r;
  }
  // ---------- F7 inspection of a hold point (the site engineer; internal keys keep the word witness) ----------
  async witnessStage(caller: Caller, p: { issueKey: string; seq: number; decision: 'witnessed' | 'rejected'; reason?: string; crewSeen?: number; measuredQty?: number | string; areaTag?: string; demoOverride?: boolean }): Promise<Result<{ status: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const rec = latestRecords(c.records).get(Number(p.seq));
      if (rec) {
        const sod = canWitness(v.actorId, rec.recordedBy);
        if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      }
      if (v.role !== 'qa' || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The site engineer checks critical steps. Switch to Site engineer.');
      if (rec) {
        const demo = await this.demoDutyCheck(v, [rec.recordedBy], 'inspect a step you recorded', c.snag.issueKey, p.demoOverride);
        if (demo) return demo;
      }
      if (!canDo(c.snag.state, 'witnessStage')) return fail('INVALID_STATE', 'Nothing to inspect yet.');
      const st = stageStatuses(c).find((s) => s.seq === Number(p.seq));
      if (!st || !rec) return fail('VALIDATION', `Step ${p.seq} has not been recorded.`);
      if (!st.step?.witness) return fail('VALIDATION', `Step ${p.seq} has no video check.`);
      if (st.status !== 'witness_pending') return fail('INVALID_STATE', `Step ${p.seq} is not waiting on its video check.`);
      if (p.decision !== 'witnessed' && p.decision !== 'rejected') return fail('VALIDATION', 'Decision must be approve or reject.');
      if (p.decision === 'rejected' && !p.reason?.trim()) return fail('VALIDATION', 'Say why you are rejecting it.');
      // He approves on the video (and after a visit, on what he saw there). The AI check never decides.
      const notYet = p.decision === 'witnessed' ? approveBlock(rec.inspection, st.seq) : undefined;
      if (notYet) return fail('VALIDATION', notYet);
      // He counts the crew on a step with a crew allowance; a different number goes to an engineer as a claim.
      const head = p.decision === 'witnessed' ? witnessHeadcount(st.step, rec, p.crewSeen) : { ok: true as const, fields: {} };
      if (!head.ok) return fail('VALIDATION', head.message);
      // He may measure the quantity at the hold point (optional); it wins over the contractor's number.
      const hasMeasure = p.decision === 'witnessed' && p.measuredQty !== undefined && p.measuredQty !== null && String(p.measuredQty).trim() !== '';
      const measure = hasMeasure ? checkMeasured(st.step, p.measuredQty) : undefined;
      if (measure && !measure.ok) return fail('VALIDATION', measure.message);
      const area = checkArea(p.areaTag);
      if (!area.ok) return fail('VALIDATION', area.message);
      const now = this.now();
      let updated: StageRecord = { ...rec, witnessBy: v.actorId, witnessAt: now, witnessDecision: p.decision, ...(p.reason ? { note: `${rec.note ? rec.note + ' | ' : ''}Site engineer: ${p.reason}` } : {}), ...(measure?.ok ? { measuredQty: measure.measuredQty, measuredBy: v.actorId, measuredAt: now, ...(area.area ? { areaTag: area.area } : {}) } : {}) };
      if (head.fields.claimFlag) {
        // A mismatch reopens any earlier decision on the claim: the engineer decides with the inspection's count in view.
        const { claimDecision: _d, claimReviewedBy: _b, claimReviewedAt: _a, claimNote: _n, ...rest } = updated;
        updated = rest;
      }
      updated = { ...updated, ...head.fields };
      const records = c.records.map((r) => (r.key === rec.key ? updated : r));
      const g = evaluateGate({ ...c, records });
      const state = afterStageChange(g.allowed);
      await this.commit([
        { kind: 'record', value: updated },
        { kind: 'snag', value: { ...c.snag, state } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, p.decision === 'witnessed' ? 'stage_witnessed' : 'stage_witness_rejected', { seq: Number(p.seq), ...(p.reason ? { reason: p.reason.slice(0, 200) } : {}), ...(head.fields.witnessCrew !== undefined ? { crewSeen: head.fields.witnessCrew } : {}), ...(head.fields.claimFlag ? { headcountMismatch: true } : {}), ...(measure?.ok ? { measuredQty: measure.measuredQty } : {}) }) },
      ]);
      return ok({ status: p.decision === 'witnessed' ? (head.fields.claimFlag ? 'claim_pending' : 'verified') : 'rejected' });
    });
  }

  /** A critical step waiting on its video check, checked for the caller: the contractor sends, the site engineer decides. */
  private async inspectable(v: Viewer | undefined, issueKey: unknown, seq: unknown, demoOverride?: unknown): Promise<{ c: NonNullable<Awaited<ReturnType<HandoverService['loadChain']>>>; st: ReturnType<typeof stageStatuses>[number]; rec: StageRecord } | Result<never>> {
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    const c = await this.loadChain(String(issueKey ?? '').trim().toUpperCase());
    if (!c) return fail('NOT_FOUND', 'Unknown punch item');
    const blocked = await this.guard(v, c.snag);
    if (blocked) return blocked;
    const st = stageStatuses(c).find((s) => s.seq === Number(seq));
    const rec = st?.record;
    if (!st || !rec) return fail('VALIDATION', `Step ${seq} has not been recorded.`);
    if (!st.step?.witness) return fail('VALIDATION', `Step ${st.seq} has no video check.`);
    if (st.status !== 'witness_pending') return fail('INVALID_STATE', `Step ${st.seq} does not wait for a check.`);
    if (v.role !== 'contractor') {
      const sod = canWitness(v.actorId, rec.recordedBy);
      if (!sod.ok) return fail('SOD_VIOLATION', sod.message);
      if (v.role !== 'qa' || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The site engineer checks critical steps. Switch to Site engineer.');
      const demo = await this.demoDutyCheck(v, [rec.recordedBy], 'check a step you recorded', c.snag.issueKey, demoOverride);
      if (demo) return demo;
    }
    return { c, st, rec };
  }

  /** The contractor's video of a critical step, from the panel: frames uploaded first with uploadPhoto, and what he said. */
  async inspectVideo(caller: Caller, p: { issueKey: string; seq: number; frames: string[]; transcript: string }): Promise<Result<{ inspection: Inspection }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', "The contractor sends the step's video. Switch to Contractor.");
      return this.inspectVideoFor(v, String(p?.issueKey ?? '').trim().toUpperCase(), Number(p?.seq), p?.frames, p?.transcript);
    });
  }

  /** One video frame from the crew portal: stored under the linked punch item, its key goes back for portalInspectVideo. */
  async portalInspectFrame(caller: Caller, p: { requestKey: string; dataUrl: string }): Promise<Result<{ photoKey: string }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      const dataUrl = String(p?.dataUrl ?? '');
      if (dataUrl.length > 230_000) return fail('VALIDATION', 'A frame is too large after compression.');
      const sha = dataUrl.startsWith('data:image/jpeg;base64,') ? await photoSha(dataUrl) : undefined;
      if (!sha) return fail('VALIDATION', 'Each frame must be a JPEG image.');
      const photoKey = `${pc.key}/${sha.slice(0, 16)}`;
      await this.store.putPhoto(photoKey, dataUrl);
      return ok({ photoKey });
    });
  }

  /** The crew portal's video: the frames stored with portalInspectFrame and what he said. */
  async portalInspectVideo(caller: Caller, p: { requestKey: string; seq: number; frames: string[]; transcript: string }): Promise<Result<{ inspection: Inspection }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      return this.inspectVideoFor(pc.v, pc.key, Number(p?.seq), p?.frames, p?.transcript);
    });
  }

  /**
   * The video path after the person is checked (panel, portal and phone): the frames and his words are saved, the AI
   * check reads them, then one commit tells the site engineer with the mark (src/core/notify.ts).
   */
  protected async inspectVideoFor(v: Viewer, issueKey: string, seq: number, frames: unknown, transcript: unknown, event?: { type: string; t0: number }): Promise<Result<{ inspection: Inspection }>> {
    const got = await this.inspectable(v, issueKey, seq);
    if ('ok' in got) return got;
    const { c, st, rec } = got;
    if (v.role !== 'contractor') return fail('FORBIDDEN_ROLE', "The contractor sends the step's video.");
    if (videoIn(rec.inspection)) return fail('INVALID_STATE', `The video of step ${st.seq} was already sent. Wait for the site engineer.`);
    const keys = Array.isArray(frames) ? frames.map(String) : [];
    if (keys.length !== FRAMES) return fail('VALIDATION', `Send the ${FRAMES} frames of the video.`);
    if (new Set(keys).size !== FRAMES) return fail('VALIDATION', 'The frames are all the same. Record the video again, moving along the work.');
    const said = String(transcript ?? '').replace(/\s+/g, ' ').trim().slice(0, TRANSCRIPT_MAX);
    if (said.length < 3) return fail('VALIDATION', 'Say or type what you did on this step.');
    // A frame is a fresh JPEG from this video: never a step photo or a frame already used on this item (a redo after a
    // reject needs a new video), and never a PNG or WebP that the AI check cannot read.
    const used = usedPhotos(c.records);
    for (const k of keys) {
      if (used.has(k)) return fail('VALIDATION', 'These frames were already used on this item. Record a new video.');
      const data = String((await this.store.getPhoto(k)) ?? '');
      if (!k.startsWith(`${c.snag.issueKey}/`) || !data.startsWith('data:image/jpeg;base64,') || data.length > 230_000) return fail('VALIDATION', 'A frame did not arrive as a JPEG. Record the video again.');
    }
    const sent: StageRecord = { ...rec, inspection: { frames: keys, transcript: said, sentBy: v.actorId, sentAt: this.now() } };
    // Saved before the model runs, so a slow check never loses the video.
    await this.store.putRecord(sent);
    const filed = Date.now();
    const inspection: Inspection = { ...sent.inspection!, report: await this.checkVideo(c.snag, st.step, sent.inspection!) };
    await this.commit([
      { kind: 'record', value: { ...sent, inspection } },
      // The item as it is now (the check took a while); the loop reads it to tell the site engineer.
      { kind: 'snag', value: (await this.store.getSnag(c.snag.issueKey)) ?? c.snag },
      { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'inspect_video_sent', { seq: st.seq, count: keys.length, ...(inspection.report?.mark ? { mark: inspection.report.mark } : {}) }) },
    ]);
    // The Agents lens (src/core/hops.ts): who carried this video, after the commit, so a failed log never loses it.
    const at = this.now();
    const step = st.step ? { step: `Step ${st.seq}`, ...(st.step.limit ? { limit: limitWords(st.step.limit) } : {}) } : { step: `Step ${st.seq}` };
    const r = inspection.report!;
    const t1 = Date.now();
    const rule = st.step && c.procedure ? await this.legal.stepRule(st.step, c.procedure.procedureId).catch(() => undefined) : undefined;
    const hops: Hop[] = [
      { agent: 'person', at: sent.inspection!.sentAt!, by: `${this.plainName(v.actorId, v)}, crew`, started: { kind: 'tap' } },
      ...(event ? [{ agent: 'carter' as const, at: sent.inspection!.sentAt!, started: { kind: 'trigger' as const, ref: event.type }, ranOn: 'forge' as const, ms: filed - event.t0, out: { text: `Filed the video on ${c.snag.issueKey}` } }] : []),
      { agent: 'iris', at: r.at, started: event ? { kind: 'agent', agent: 'carter' } : { kind: 'tap' }, ...(r.model && !/^sample/i.test(r.model) ? { ranOn: 'worker' as const, model: r.model } : r.model ? { model: r.model } : {}), ...(r.ms !== undefined ? { ms: r.ms } : {}),
        in: { frames: keys, said, ...step }, out: r.status === 'ready' ? { mark: r.mark, reasons: r.reasons } : { text: r.error ?? 'The AI check did not answer.' } },
      { agent: 'portia', at, ranOn: 'forge', ms: Date.now() - t1, in: step, out: rule ? { ...(rule.status === 'deviates' ? {} : { mark: 'ok' as const }), text: `${rule.cite}, ${rule.status === 'deviates' ? 'off' : 'met'}` } : { text: 'No checked rule names this step.' } },
    ];
    await this.noteHops(c, hops, { who: await this.engineerWho(), step: st.seq });
    return ok({ inspection });
  }

  /** The AI check of a video. Never decides, never throws: a failure is a report the engineer reads as such. */
  private async checkVideo(snag: Snag, step: Step | undefined, ins: Inspection): Promise<NonNullable<Inspection['report']>> {
    const keys = ins.frames ?? [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!this.deps.looker?.inspect) throw new Error('The AI check is off on this site.');
      const frames = await Promise.all(keys.map((k) => this.store.getPhoto(k)));
      if (frames.some((f) => !f?.startsWith('data:image/jpeg;base64,'))) throw new Error('A frame is missing.');
      const timeout = new Promise<{ error: string }>((res) => { timer = setTimeout(() => res({ error: 'The AI check took too long.' }), RESOLVER_LOOK_MS); });
      const r = await Promise.race([this.deps.looker.inspect({ frames: frames as string[], transcript: ins.transcript ?? '', name: step?.name ?? '', evidence: step?.evidence ?? '', limit: step?.limit ? formatLimit(step.limit) : '', room: snag.room }), timeout]);
      if ('error' in r) return { status: 'error', reasons: [], at: this.now(), error: r.error };
      return { status: 'ready', mark: r.mark, reasons: cleanReasons(r.reasons, keys.length, ins.transcript ?? ''), ...(r.mark === 'suspicious' && r.look ? { look: String(r.look).slice(0, 200) } : {}), model: r.model, ...(typeof r.ms === 'number' && r.ms >= 0 ? { ms: Math.round(r.ms) } : {}), at: this.now() };
    } catch (e) {
      return { status: 'error', reasons: [], at: this.now(), error: e instanceof Error ? e.message : String(e) };
    } finally {
      clearTimeout(timer);
    }
  }

  /** The site engineer runs the AI check again (after a failed read). */
  async inspectRead(caller: Caller, p: { issueKey: string; seq: number }): Promise<Result<{ inspection: Inspection }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      const got = await this.inspectable(v, p?.issueKey, p?.seq);
      if ('ok' in got) return got;
      if (v!.role === 'contractor') return fail('FORBIDDEN_ROLE', 'The site engineer runs the AI check.');
      const ins = got.rec.inspection;
      if (!videoIn(ins)) return fail('INVALID_STATE', `Step ${got.st.seq} has no video yet.`);
      const inspection: Inspection = { ...ins!, report: await this.checkVideo(got.c.snag, got.st.step, ins!) };
      await this.commit([
        { kind: 'record', value: { ...got.rec, inspection } },
        { kind: 'snag', value: got.c.snag },
        { kind: 'audit', value: await this.audit(got.c.snag.issueKey, v!.actorId, 'inspect_read_again', { seq: got.st.seq, ...(inspection.report?.mark ? { mark: inspection.report.mark } : {}) }) },
      ]);
      return ok({ inspection });
    });
  }

  /**
   * The site engineer will visit: he approves or rejects within 24 hours (the clock is worked out when read). The
   * contractor is given no date; he waits for the decision.
   */
  async inspectVisit(caller: Caller, p: { issueKey: string; seq: number; demoOverride?: boolean }): Promise<Result<{ inspection: Inspection }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      const got = await this.inspectable(v, p?.issueKey, p?.seq, p?.demoOverride);
      if ('ok' in got) return got;
      if (v!.role === 'contractor') return fail('FORBIDDEN_ROLE', 'The site engineer decides on the visit.');
      const { c, st, rec } = got;
      if (!videoIn(rec.inspection)) return fail('INVALID_STATE', `Step ${st.seq} has no video yet.`);
      if (rec.inspection!.visit) return fail('INVALID_STATE', `You already chose to visit step ${st.seq}.`);
      const now = this.now();
      const inspection: Inspection = { ...rec.inspection!, visit: { by: v!.actorId, at: now, dueAt: visitDue(now) } };
      await this.commit([
        { kind: 'record', value: { ...rec, inspection } },
        { kind: 'snag', value: c.snag },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v!.actorId, 'inspect_visit', { seq: st.seq }) },
      ]);
      return ok({ inspection });
    });
  }

  /** What he saw on the visit: app camera photos and one line. Then he approves or rejects. */
  async inspectFindings(caller: Caller, p: { issueKey: string; seq: number; photos: string[]; capturedAt?: string[]; note?: string; demoOverride?: boolean }): Promise<Result<{ inspection: Inspection }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      const got = await this.inspectable(v, p?.issueKey, p?.seq, p?.demoOverride);
      if ('ok' in got) return got;
      if (v!.role === 'contractor') return fail('FORBIDDEN_ROLE', 'The site engineer records what he saw.');
      const { c, st, rec } = got;
      const ins = rec.inspection;
      if (!ins?.visit) return fail('INVALID_STATE', `Choose to visit step ${st.seq} first.`);
      if (ins.findings) return fail('INVALID_STATE', `Your visit to step ${st.seq} is recorded. Approve or reject it.`);
      const keys = Array.isArray(p.photos) ? p.photos.map(String) : [];
      if (!keys.length) return fail('VALIDATION', 'Take at least one photo.');
      if (keys.length > MAX_FINDING_PHOTOS) return fail('VALIDATION', `Take at most ${MAX_FINDING_PHOTOS} photos.`);
      if (new Set(keys).size !== keys.length) return fail('VALIDATION', 'Each photo once.');
      // The same stamping rules as step photos: the app camera's time (or the photo's own), taken after he chose to
      // visit, and never a photo any record already holds, here or on another item.
      const used = usedPhotos(c.records);
      const taken: NonNullable<NonNullable<Inspection['findings']>['taken']> = [];
      for (const [i, k] of keys.entries()) {
        const photo = await this.storedPhoto(c.snag.issueKey, k);
        if (!photo) return fail('VALIDATION', 'A photo did not arrive. Take it again.');
        if (used.has(k) || (await this.store.findRecordByPhotoSha(photo.sha))) return fail('VALIDATION', 'This photo was already used. Take a new one.');
        const time = this.captureOf(photo, Array.isArray(p.capturedAt) ? p.capturedAt[i] : undefined);
        const late = captureTimeProblem(time.capturedAt, ins.visit.at, this.now(), 'you chose to visit');
        if (late) return fail('VALIDATION', late);
        taken.push({ at: new Date(String(time.capturedAt)).toISOString(), source: time.capturedSource === 'exif' ? 'exif' : 'app' });
      }
      const note = String(p.note ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
      const inspection: Inspection = { ...ins, findings: { photos: keys, taken, ...(note ? { note } : {}), by: v!.actorId, at: this.now() } };
      await this.commit([
        { kind: 'record', value: { ...rec, inspection } },
        { kind: 'snag', value: c.snag },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v!.actorId, 'inspect_findings', { seq: st.seq, count: keys.length }) },
      ]);
      return ok({ inspection });
    });
  }

  /**
   * Crew seen on site: on an over-allowance or sampled crew claim, QA or the witness, never the person who recorded the
   * step, enters the crew they saw. A different number goes to an engineer as a claim, as on a hold point.
   */
  async confirmCrew(caller: Caller, p: { issueKey: string; seq: number; crewSeen: number; demoOverride?: boolean }): Promise<Result<{ status: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.guard(v, c.snag);
      if (blocked) return blocked;
      const st = stageStatuses(c).find((s) => s.seq === Number(p?.seq));
      const rec = st?.record;
      if (rec && sameActor(v.actorId, rec.recordedBy)) return fail('SOD_VIOLATION', 'You recorded this step, so someone else on site confirms the crew.');
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer confirms the crew he saw. Switch to Site engineer.');
      if (rec) {
        const demo = await this.demoDutyCheck(v, [rec.recordedBy], 'confirm the crew on a step you recorded', c.snag.issueKey, p.demoOverride);
        if (demo) return demo;
      }
      if (!st || !rec || st.status !== 'headcount_pending') return fail('INVALID_STATE', `Step ${p?.seq} has no crew waiting to be confirmed.`);
      const head = witnessHeadcount(st.step, rec, p.crewSeen);
      if (!head.ok) return fail('VALIDATION', head.message);
      const now = this.now();
      let updated: StageRecord = { ...rec, headcountBy: v.actorId, headcountAt: now };
      if (head.fields.claimFlag) {
        // A mismatch reopens any earlier decision on the claim: the engineer decides with the count in view.
        const { claimDecision: _d, claimReviewedBy: _b, claimReviewedAt: _a, claimNote: _n, ...rest } = updated;
        updated = rest;
      }
      updated = { ...updated, ...head.fields };
      const records = c.records.map((r) => (r.key === rec.key ? updated : r));
      const g = evaluateGate({ ...c, records });
      await this.commit([
        { kind: 'record', value: updated },
        { kind: 'snag', value: { ...c.snag, state: afterStageChange(g.allowed) } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'crew_confirmed', { seq: rec.seq, crewSeen: head.fields.witnessCrew, ...(head.fields.claimFlag && rec.crew !== head.fields.witnessCrew ? { headcountMismatch: true } : {}) }) },
      ]);
      const after = stageStatuses({ ...c, records }).find((s) => s.seq === rec.seq)?.status ?? 'verified';
      return ok({ status: after });
    });
  }

  /**
   * The site engineer's measure of the quantity on an inspection, test or witnessed step (e.g. "measured 40 sq ft").
   * QA or the witness, never the person who recorded the step. It wins over the contractor's quantity on the bill.
   */
  async measureStep(caller: Caller, p: { issueKey: string; seq: number; measuredQty: number | string; areaTag?: string; demoOverride?: boolean }): Promise<Result<{ measuredQty: number }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.guard(v, c.snag);
      if (blocked) return blocked;
      const st = stageStatuses(c).find((s) => s.seq === Number(p?.seq));
      const rec = st?.record;
      if (rec && sameActor(v.actorId, rec.recordedBy)) return fail('SOD_VIOLATION', 'You recorded this step, so someone else on site measures it.');
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer measures the quantity. Switch to Site engineer.');
      if (rec) {
        const demo = await this.demoDutyCheck(v, [rec.recordedBy], 'measure a step you recorded', c.snag.issueKey, p.demoOverride);
        if (demo) return demo;
      }
      if (!st || !rec || st.status === 'rejected') return fail('INVALID_STATE', `Step ${p?.seq} has no recording to measure.`);
      const m = checkMeasured(st.step, p.measuredQty);
      if (!m.ok) return fail('VALIDATION', m.message);
      const area = checkArea(p.areaTag);
      if (!area.ok) return fail('VALIDATION', area.message);
      const now = this.now();
      await this.commit([
        { kind: 'record', value: { ...rec, measuredQty: m.measuredQty, measuredBy: v.actorId, measuredAt: now, ...(area.area ? { areaTag: area.area } : {}) } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'quantity_measured', { seq: rec.seq, measuredQty: m.measuredQty, ...(rec.measuredQty !== undefined ? { was: rec.measuredQty } : {}) }) },
      ]);
      return ok({ measuredQty: m.measuredQty });
    });
  }

  // ---------- headcount sample ----------
  /**
   * Whether a crew claim on this step is in the 1-in-5 sample for a headcount. A builder's own property keys it with a
   * stored secret, so it can't be worked out from the issue key. The DemoDev demo (fictional data) keeps the fixed
   * public sample, so its walkthrough repeats the same way on every site.
   */
  private async headcountSample(issueKey: string, seq: number): Promise<boolean> {
    if (!(await this.store.getSettings()).property) return sampledForHeadcount(issueKey, seq);
    let secret = await this.store.getMeta<string>('sampleSecret');
    if (!secret) {
      secret = [...globalThis.crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
      await this.store.putMeta('sampleSecret', secret);
    }
    return sampleForHeadcount(secret, issueKey, seq);
  }

  // ---------- door codes ----------
  /** The site's door code secret, made once on first use. Kept apart from settings so no settings screen returns it. */
  private async doorSecret(): Promise<string> {
    const have = await this.store.getMeta<string>('doorSecret');
    if (have) return have;
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(24));
    const secret = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    await this.store.putMeta('doorSecret', secret);
    return secret;
  }

  private async doorCodeOf(unitId: string): Promise<string> {
    return doorCode(await this.doorSecret(), (await this.store.getSettings()).projectKey ?? '', unitId);
  }

  /**
   * undefined: door codes are off. null: the code matches the unit. A string: why it is refused. A correct code is
   * kept for this account and unit until the site day ends, so the same crew member is not asked again that day; a
   * code typed that is wrong is refused whatever is kept. Another account never shares it.
   */
  private async doorProblem(unitId: string, entered: unknown, accountId?: string): Promise<string | null | undefined> {
    const s = await this.store.getSettings();
    if (!s.doorCodes) return undefined;
    const code = cleanDoorCode(entered);
    const key = accountId ? doorTodayKey(accountId, unitId) : undefined;
    const today = siteDay(this.now(), this.rulesOf(s).timeZone);
    if (!code) return key && (await this.store.getMeta<string>(key)) === today ? null : 'Enter the door code from this unit\'s door.';
    if (code !== (await this.doorCodeOf(unitId))) return "That door code doesn't match this unit. Use the code on this unit's door.";
    if (key && (await this.store.getMeta<string>(key)) !== today) await this.store.putMeta(key, today);
    return null;
  }

  /** The door code was entered by this account for this unit today (doorProblem keeps it). */
  private async doorToday(unitId: string, accountId: string): Promise<boolean> {
    const s = await this.store.getSettings();
    return !!s.doorCodes && (await this.store.getMeta<string>(doorTodayKey(accountId, unitId))) === siteDay(this.now(), this.rulesOf(s).timeZone);
  }

  /** The printable sheet: every unit's door code. The builder's staff only; a contractor never gets codes. */
  async doorCodes(caller: Caller): Promise<Result<{ on: boolean; codes: { unitId: string; label: string; code: string }[] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', "Door codes are for the builder's site team.");
      const settings = await this.store.getSettings();
      const units = await this.store.listUnits();
      const codes = await Promise.all(units.map(async (u) => ({ unitId: u.unitId, label: u.typeId === 'common' || !/^\d/.test(u.flat) ? u.flat : `Unit ${u.flat}`, code: await this.doorCodeOf(u.unitId) })));
      // The printed sheet reads in unit order (0101, 0102, ...), whatever order the store lists units in.
      codes.sort((a, b) => a.unitId.localeCompare(b.unitId, 'en', { numeric: true }));
      return ok({ on: !!settings.doorCodes, codes });
    });
  }

  async setDoorCodes(caller: Caller, p: { on: boolean }): Promise<Result<{ on: boolean }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      if (p?.on === true) await this.doorSecret();
      await this.store.putSettings({ ...(await this.store.getSettings()), doorCodes: p?.on === true });
      return ok({ on: p?.on === true });
    });
  }

  /** Door codes on, and in the demo the code itself: one person plays every role, so the code on the door is shown. Never on a real property. */
  /** crew: the contractor's account, for "door code checked today" (doorToday). */
  private async doorView(unitId: string, demoMode: boolean, crew?: string): Promise<{ doorCodes: boolean; demoDoorCode?: string; doorToday?: boolean }> {
    const s = await this.store.getSettings();
    if (!s.doorCodes) return { doorCodes: false };
    return { doorCodes: true, ...(demoMode && !s.property ? { demoDoorCode: await this.doorCodeOf(unitId) } : {}), ...(crew && (await this.doorToday(unitId, crew)) ? { doorToday: true } : {}) };
  }


  /**
   * Claimed vs proven: an engineer (QA or approver) who did not record the step accepts a flagged claim, or sends it
   * back with a reason so the contractor records it again. Above the allowance the accept needs a reason (it moves
   * money); a claim flagged only by a different witness count is one tap, and its reason can follow.
   * Accepting a claim changes the step's claim only: crew not seen on site stays withheld until crew evidence is reviewed.
   */
  async reviewClaim(caller: Caller, p: { issueKey: string; seq: number; decision: 'accept' | 'send_back'; reason: string; demoOverride?: boolean }): Promise<Result<{ status: string; state: SnagState }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.guard(v, c.snag);
      if (blocked) return blocked;
      const seq = Number(p?.seq);
      const rec = latestRecords(c.records).get(seq);
      if (rec && sameActor(v.actorId, rec.recordedBy)) return fail('SOD_VIOLATION', 'You recorded this step, so an engineer who did not has to check the claim.');
      if (v.role !== 'qa' && v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'An engineer (the site engineer or approver) checks claims. Switch to Site engineer.');
      if (rec) {
        const demo = await this.demoDutyCheck(v, [rec.recordedBy], 'check a claim you made', c.snag.issueKey, p.demoOverride);
        if (demo) return demo;
      }
      const reason = String(p?.reason ?? '').trim();
      // One tap accepts; the reason can follow. Only the engineer who accepted adds it, once, and it changes nothing else.
      if (p?.decision === 'accept' && rec?.claimDecision === 'accepted' && rec.claimReviewedBy === v.actorId && !rec.claimNote && reason.length >= 3) {
        await this.commit([
          { kind: 'record', value: { ...rec, claimNote: reason.slice(0, 500) } },
          { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'claim_reason_added', { seq, reason: reason.slice(0, 200) }) },
        ]);
        return ok({ status: 'verified', state: c.snag.state });
      }
      if (!canDo(c.snag.state, 'reviewClaim')) return fail('INVALID_STATE', 'Nothing to check here.');
      if (!rec || !claimPending(rec)) return fail('INVALID_STATE', `Step ${p?.seq} has no claim waiting for a check.`);
      if (p.decision !== 'accept' && p.decision !== 'send_back') return fail('VALIDATION', 'Decision must be accept or send back.');
      if (p.decision === 'send_back' && reason.length < 3) return fail('VALIDATION', 'Say why, so the contractor knows what to fix.');
      // Above the allowance, accepting moves money: the reason comes with the tap, never after it.
      const step = stageStatuses(c).find((s) => s.seq === seq)?.step;
      if (p.decision === 'accept' && reason.length < 3 && overAllowance(step, rec)) return fail('VALIDATION', 'Pick a reason first: the claim is above the allowance, so accepting it moves money.');
      const now = this.now();
      const updated: StageRecord = {
        ...rec,
        claimDecision: p.decision === 'accept' ? 'accepted' : 'sent_back',
        claimReviewedBy: v.actorId,
        claimReviewedAt: now,
        ...(reason ? { claimNote: reason.slice(0, 500) } : {}),
        ...(p.decision === 'send_back' ? { pass: false } : {}),
      };
      const records = c.records.map((r) => (r.key === rec.key ? updated : r));
      const state = afterStageChange(evaluateGate({ ...c, records }).allowed);
      await this.commit([
        { kind: 'record', value: updated },
        { kind: 'snag', value: { ...c.snag, state } },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, p.decision === 'accept' ? 'claim_accepted' : 'claim_sent_back', { seq, reason: reason.slice(0, 200) }) },
      ]);
      return ok({ status: p.decision === 'accept' ? 'verified' : 'rejected', state });
    });
  }

  /**
   * Claimed vs proven, read only (Rovo list-claims). With an issue key: that item's claims over the allowance and
   * the engineer's decision. Without: items with claims waiting on an engineer, oldest first (20 at most).
   * Owners never see claims. Nothing here writes: an engineer decides each claim in the punch item.
   */
  async listClaims(caller: Caller, p: { issueKey?: string }): Promise<Result<ClaimsList>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role. Ask a Jira admin to add you in SmartSnagFix setup.');
      if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'Claims are for the site team only.');
      const view = (l: ClaimLine): ClaimView => {
        const { seq, recordedAt: _r, reviewedBy, ...rest } = l;
        const by = this.nameOf(reviewedBy, v);
        const statusText = l.status === 'waiting' ? 'waiting on an engineer (the site engineer or approver)' : `${l.status === 'accepted' ? 'accepted' : 'sent back'} by ${by}: ${l.reason ?? ''}`;
        return { step: seq, ...rest, ...(by ? { reviewedBy: by } : {}), statusText };
      };
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      if (key) {
        const c = await this.loadChain(key);
        if (!c) return fail('NOT_FOUND', `${key} is not a SmartSnagFix punch item.`);
        const blocked = await this.guard(v, c.snag);
        if (blocked) return blocked;
        const settings = await this.store.getSettings();
        return ok({ issueKey: key, unitLabel: unitWords(await this.store.getUnit(c.snag.unitId), c.snag.unitId, settings.property), room: c.snag.room, claims: claimLines(c).map(view), note: CLAIMS_NOTE });
      }
      const { projectKey, property } = await this.store.getSettings();
      // Only proven repairs in progress can hold a claim waiting for a check.
      const open = (await this.store.listSnags()).filter((sn) => sn.lane !== 'quick' && !DONE_STATES.includes(sn.state) && (!projectKey || sn.issueKey.startsWith(`${projectKey}-`)));
      const found = await Promise.all(
        open.map(async (sn) => {
          if (await this.guard(v, sn)) return undefined;
          const c = await this.loadChain(sn.issueKey);
          const waiting = c ? claimLines(c).filter((l) => l.status === 'waiting') : [];
          if (!waiting.length) return undefined;
          return { issueKey: sn.issueKey, unitId: sn.unitId, unitLabel: unitWords(await this.store.getUnit(sn.unitId), sn.unitId, property), room: sn.room, waitingSince: waiting.map((l) => l.recordedAt).sort()[0], claims: waiting.map(view) };
        }),
      );
      const items = found.filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.waitingSince.localeCompare(b.waitingSince));
      return ok({ items: items.slice(0, 20), total: items.length, note: CLAIMS_NOTE });
    });
  }

  // ---------- billing (src/service/billing.ts) ----------
  /** Billing runs on the service's own helpers; they stay private here and are handed over in one place. */
  protected get billing(): BillingDesk {
    return new BillingDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      nameOf: (a, v) => this.nameOf(a, v),
      rules: (s) => this.rulesOf(s),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      laborChanged: (asks, before) => this.laborCards(asks, before),
      woChanged: (woId) => this.graph.workOrderChanged(woId).catch(() => undefined),
      ledger: (woIds, snags, s) => this.ledger.rowsFor(woIds, snags, s),
      legal: this.legal,
    });
  }
  /** The legal agent's checks, flags, holds and pinned site rules (src/service/legalDesk.ts). */
  protected get legal(): LegalDesk {
    return new LegalDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      rand: () => this.rand(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      rules: (s) => this.rulesOf(s),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      nameOf: (a, v) => this.nameOf(a, v),
      demoDutyCheck: (v, others, what, key, override) => this.demoDutyCheck(v, others, what, key, override),
      publish: (k) => this.legalSurfaces.publish(k),
    });
  }
  /** The legal agent on Rovo, Confluence, Jira properties and the Teamwork Graph (src/service/legalSurfaces.ts). */
  protected get legalSurfaces(): LegalSurfaces {
    return new LegalSurfaces({ store: this.store, desk: this.legal, confluence: this.deps.confluence, jira: this.deps.jira, graph: this.graph, now: () => this.now() });
  }
  legalAcknowledge(caller: Caller, p: { flagId?: unknown; reason?: unknown; demoOverride?: boolean }) { return this.legal.acknowledge(caller, p); }
  getLegal(caller: Caller) { return this.legal.getLegal(caller); }
  draftSiteRules(caller: Caller, p: { kind?: unknown }) { return this.legal.draftSiteRules(caller, p); }
  pinSiteRules(caller: Caller, p: { pageId?: unknown; demoOverride?: boolean }) { return this.legal.pinSiteRules(caller, p); }
  writeLegalRegister(caller: Caller) { return this.legalSurfaces.writeLegalRegister(caller); }
  legalCheck(caller: Caller, p: { issueKey?: unknown; woId?: unknown }) { return this.legalSurfaces.legalCheck(caller, p); }
  legalFlags(caller: Caller, p: { tower?: unknown; floor?: unknown; woId?: unknown }) { return this.legalSurfaces.legalFlags(caller, p); }
  billStatement(caller: Caller, p: Parameters<BillingDesk['billStatement']>[1]) { return this.billing.billStatement(caller, p); }

  /** The evidence requests changed: each item worked on those days gets its job card written again with them. */
  private async laborCards(asks: LaborAsk[], before: LaborAsk[]): Promise<void> {
    // No service project: no portal requests, so no job cards to write.
    if (!(await this.store.getSettings()).portal) return;
    // Only the days whose request changed (new, answered, gone): their items' cards, nobody else's.
    const was = new Map(before.map((a) => [a.day, JSON.stringify(a)]));
    const now = new Map(asks.map((a) => [a.day, JSON.stringify(a)]));
    const changed = [...asks.filter((a) => was.get(a.day) !== now.get(a.day)), ...before.filter((a) => !now.has(a.day))];
    const keys = [...new Set(changed.flatMap((a) => a.issueKeys))];
    for (const k of keys) {
      const sn = await this.store.getSnag(k);
      if (!sn?.portalRequestKey) continue;
      await this.refreshJobCard(k, sn.portalRequestKey, undefined, asks.filter((a) => a.issueKeys.includes(k)).map(laborLine)).catch(() => undefined);
    }
  }
  laborEvidence(caller: Caller, p: { woId?: string } = {}) { return this.billing.laborEvidence(caller, p); }
  submitLaborEvidence(caller: Caller, p: Parameters<BillingDesk['submitLaborEvidence']>[1]) { return this.billing.submitLaborEvidence(caller, p); }
  reviewLaborEvidence(caller: Caller, p: Parameters<BillingDesk['reviewLaborEvidence']>[1]) { return this.billing.reviewLaborEvidence(caller, p); }

  /** Crew evidence from the contractor portal: the person is checked against the request's work order first. */
  async portalLaborEvidence(caller: Caller, p: Parameters<BillingDesk['submitEvidenceFor']>[2] & { requestKey: string }): Promise<Result<{ evidenceId: string; day: string; marked: number; text: string }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      const sn = await this.store.getSnag(pc.key);
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === sn?.woId);
      if (!wo) return fail('NOT_FOUND', 'This request has no work order.');
      return this.billing.submitEvidenceFor(pc.v, wo, p, 'portal');
    });
  }

  // ---------- review loop and decision thread (src/service/loop.ts) ----------
  protected get loop(): LoopDesk {
    return new LoopDesk({
      deps: this.deps,
      store: this.store,
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      guard: (v, sn) => this.guard(v, sn),
      nameOf: (a, v) => this.nameOf(a, v),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
    });
  }
  getItemThread(caller: Caller, p: { issueKey: string }) { return this.loop.getItemThread(caller, p); }

  // ---------- re-check, My reports status and the field cases (src/service/recheck.ts) ----------
  protected get recheck(): RecheckDesk {
    return new RecheckDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      guard: (v, sn) => this.guard(v, sn),
      commit: (ops) => this.commit(ops),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      storedPhoto: (k, key) => this.storedPhoto(k, key),
      failedStepOf: (sn, p, a, at) => this.failedStepOf(sn, p, a, at),
      autoPlan: (c, sn) => this.autoPlan(c, sn),
      nameOf: (a, v) => this.nameOf(a, v),
      words: async (unitId, room, discipline, woId, raw) => {
        const [s, u, wos] = await Promise.all([this.store.getSettings(), this.store.getUnit(unitId), this.store.listWorkOrders()]);
        const unit = unitWords(u, unitId, s.property);
        const wo = wos.find((w) => w.woId === woId);
        return { summary: snagSummary(unit, room, raw), description: snagDescription(unit, room, discipline, wo, raw) };
      },
      tellRecheck: (p) => this.loop.tellRecheck(p),
    });
  }
  recheckItem(caller: Caller, p: Parameters<RecheckDesk['recheckItem']>[1]) { return this.recheck.recheckItem(caller, p); }
  recheckNoAccess(caller: Caller, p: { issueKey: string; note?: string }) { return this.recheck.recheckNoAccess(caller, p); }
  markDuplicate(caller: Caller, p: { issueKey: string; of: string }) { return this.recheck.markDuplicate(caller, p); }
  moveOptions(caller: Caller, p: { issueKey: string }) { return this.recheck.moveOptions(caller, p); }
  moveItem(caller: Caller, p: { issueKey: string; unitId: string; room: string; reason?: string }) { return this.recheck.moveItem(caller, p); }
  /** The issue update event (trigger only, never a resolver): an item moved out of Done or edited in plain Jira. */
  jiraUpdated(issueKey: string, p: { category?: string; by?: string; fields?: string[] }) { return this.recheck.jiraUpdated(issueKey, p); }
  waitingFor(caller: Caller, p: { issueKey: string }) { return this.loop.waitingFor(caller, p); }

  // ---------- QA walk (M1) and something else got damaged (R4) (src/service/qaWalk.ts) ----------
  protected get walkDesk(): WalkDesk {
    return new WalkDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      guard: (v, sn) => this.guard(v, sn),
      commit: (ops) => this.commit(ops),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      nameOf: (a, v) => this.nameOf(a, v),
      raise: (c, p, extra) => this.raise(c, p, extra ? { extra } : undefined),
    });
  }
  getQaWalk(caller: Caller, p: { unitId: string }) { return this.walkDesk.getQaWalk(caller, p); }
  markWalkPoint(caller: Caller, p: Parameters<WalkDesk['markWalkPoint']>[1]) { return this.walkDesk.markWalkPoint(caller, p); }
  walkFail(caller: Caller, p: Parameters<WalkDesk['walkFail']>[1]) { return this.walkDesk.walkFail(caller, p); }
  finishQaWalk(caller: Caller, p: { unitId: string }) { return this.walkDesk.finishQaWalk(caller, p); }
  raiseDamage(caller: Caller, p: Parameters<WalkDesk['raiseDamage']>[1]) { return this.walkDesk.raiseDamage(caller, p); }

  // ---------- who pays disputes (C1) (src/service/dispute.ts) ----------
  protected get disputes(): DisputeDesk {
    return new DisputeDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      commit: (ops) => this.commit(ops),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      nameOf: (a, v) => this.nameOf(a, v),
    });
  }
  disputePayer(caller: Caller, p: { issueKey: string; reason: string }) { return this.disputes.disputePayer(caller, p); }

  // ---------- a contractor's list as one message (src/service/sendList.ts) ----------
  protected get sendList(): SendListDesk {
    return new SendListDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      nameOf: (a, v) => this.nameOf(a, v),
      rules: (s) => this.rulesOf(s),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      portalRequest: (sn, contractor) => this.ensurePortalRequest(sn, contractor),
      held: (wos, s) => this.billing.crewMoneyFor(wos, s),
      tile: (sn, s) => this.jobTile(sn, s),
    });
  }
  getContractorList(caller: Caller, p: { company?: unknown }) { return this.sendList.getContractorList(caller, p); }
  sendContractorList(caller: Caller, p: { company?: unknown; sig?: unknown }) { return this.sendList.sendContractorList(caller, p); }
  portalListView(caller: Caller, p: { requestKey?: unknown }) { return this.sendList.portalListView(caller, p); }

  // ---------- back-charge ledger (src/service/ledger.ts) ----------
  protected get ledger(): LedgerDesk {
    return new LedgerDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      commit: (ops) => this.commit(ops),
      audit: (k, a, act, d) => this.audit(k, a, act, d),
      rules: (s) => this.rulesOf(s),
    });
  }
  recordCureNotice(caller: Caller, p: { issueKey: string }) { return this.ledger.recordNotice(caller, p); }
  draftCharge(caller: Caller, p: { issueKey: string }) { return this.ledger.draftCharge(caller, p); }
  issueCharge(caller: Caller, p: { issueKey: string }) { return this.ledger.issueCharge(caller, p); }
  decideDispute(caller: Caller, p: Parameters<DisputeDesk['decideDispute']>[1]) { return this.disputes.decideDispute(caller, p); }
  /** The contractor portal's Dispute on who pays: the person is checked as for every portal action. */
  async portalDisputePayer(caller: Caller, p: { requestKey: string; reason: string }) {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      return this.disputes.disputeFor(pc.v, { issueKey: pc.key, reason: p.reason });
    });
  }

  // ---------- VP view, item trail and weekly page (src/service/vp.ts) ----------
  protected get vp(): VpDesk {
    return new VpDesk({
      deps: this.deps,
      store: this.store,
      now: () => this.now(),
      viewer: (c) => this.viewer(c),
      safe: (fn) => this.safe(fn),
      loadChain: (k) => this.loadChain(k),
      nameOf: (a, v) => this.nameOf(a, v),
      rules: (s) => this.rulesOf(s),
      billing: this.billing,
      teamsOf: (id) => this.deps.people?.teamsOf(id) ?? Promise.resolve([]),
      // The loop checks access again for each item, as that viewer.
      thread: async (k, v) => {
        const r = await this.loop.getItemThread({ accountId: v.accountId }, { issueKey: k });
        return r.ok ? r.data.rows : [];
      },
    });
  }
  getVpSummary(caller: Caller, p: { project?: string } = {}) { return this.vp.getVpSummary(caller, p); }
  getItemTrail(caller: Caller, p: { issueKey: string }) { return this.vp.getItemTrail(caller, p); }

  // ---------- Watch the repair: one item's chain as a timeline (src/core/replay.ts) ----------
  /** Site staff and a contractor on their own work orders read names; an owner reads their own unit's items, by role. */
  async getItemReplay(caller: Caller, p: { issueKey: string }): Promise<Result<Replay>> {
    return this.safe(async () => this.replayFor(await this.viewer(caller), String(p?.issueKey ?? '').trim().toUpperCase()));
  }

  /** The crew portal's read-only replay: the punch item linked to the request, on the caller's company's work order. */
  async portalReplay(caller: Caller, p: { requestKey: string }): Promise<Result<Replay>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      return this.replayFor(pc.v, pc.key);
    });
  }

  /**
   * Every punch item in a unit the viewer may read, as markers for the unit model (the tower opens a unit with no
   * item picked). An owner reads their own home only; anyone else reads the items their role may read.
   */
  async getUnitItems(caller: Caller, p: { unitId: string }): Promise<Result<{ unitId: string; items: NonNullable<Replay['items']> }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      const unitId = String(p?.unitId ?? '').trim();
      if (v?.persona === 'tenant' && unitId !== v.unitId) return fail('NOT_FOUND', 'That unit is not your home.');
      return ok({ unitId, items: await this.unitItems(v, await this.store.listSnags(), unitId) });
    });
  }

  /** null when the viewer may read the item; an owner reads their own unit's items, by role. */
  private replayBlocker(v: Viewer | undefined) {
    const owner = v?.persona === 'tenant';
    return async (sn: Snag) => (owner ? (sn.unitId === v!.unitId ? null : fail<never>('NOT_FOUND', `${sn.issueKey} is not in your home.`)) : this.guard(v, sn));
  }

  /** The unit's items the viewer may read. A pin dropped on the drawing is put back into its room's box; any other pin is already a fraction of the room. */
  private async unitItems(v: Viewer | undefined, snags: Snag[], unitId: string): Promise<NonNullable<Replay['items']>> {
    const blocked = this.replayBlocker(v);
    const typeId = typeFor(unitId)?.typeId;
    const pinOf = (sn: Snag) => {
      const p = sn.pinOnPlan && typeof sn.pinX === 'number' && typeof sn.pinY === 'number' && typeId ? demoPlanRoomPoint(sn.room, sn.pinX, sn.pinY, typeId) : undefined;
      const f = (n: number | undefined) => (typeof n === 'number' && Number.isFinite(n) && !sn.pinOnPlan ? Math.min(1, Math.max(0, n)) : 0.5);
      return p ?? { x: f(sn.pinX), y: f(sn.pinY) };
    };
    const out: NonNullable<Replay['items']> = [];
    for (const sn of snags) if (sn.unitId === unitId && !(await blocked(sn))) out.push({ issueKey: sn.issueKey, room: sn.room, ...pinOf(sn), state: replayState(statusBucket(sn.state)) });
    return out;
  }

  private async replayFor(v: Viewer | undefined, key: string): Promise<Result<Replay>> {
    const snags = await this.store.listSnags();
    const focus = snags.find((x) => x.issueKey === key);
    if (!focus) return fail('NOT_FOUND', `${key || 'That punch item'} is not a SmartSnagFix punch item.`);
    const owner = v?.persona === 'tenant';
    const blocked = this.replayBlocker(v);
    const no = await blocked(focus);
    if (no) return no;
    const items: ReplayItem[] = [];
    // Each item on the chain is checked on its own: a comeback on another company's work order stays out.
    for (const k of chainKeys(snags, key)) {
      if (await blocked(snags.find((x) => x.issueKey === k)!)) continue;
      const c = (await this.loadChain(k))!;
      items.push({ snag: c.snag, audit: await this.store.listAudit(k), records: c.records, rca: c.rca, plan: c.plan, steps: c.procedure?.steps ?? [] });
    }
    const s = await this.store.getSettings();
    const r = buildReplay(key, items, { owner, nameOf: (a) => this.nameOf(a, v), timeZone: this.rulesOf(s).timeZone });
    // Every item in the unit for the unit model's markers; the chain's spots take the same pins.
    const unit = await this.unitItems(v, snags, focus.unitId);
    const at = new Map(unit.map((u) => [u.issueKey, u]));
    return ok({ ...r, spots: r.spots.map((sp) => { const u = at.get(sp.issueKey); return u ? { ...sp, x: u.x, y: u.y } : sp; }), items: unit });
  }

  // ---------- fixer network (src/service/fixers.ts) ----------
  protected get fixers(): FixerDesk {
    return new FixerDesk({ deps: this.deps, store: this.store, now: () => this.now(), viewer: (c) => this.viewer(c), safe: (fn) => this.safe(fn), itemFor: (c, k) => this.fixerItem(c, k), handToQa: (k, a, d) => this.fixerDone(k, a, d), note: (k, a, action, d) => this.fixerNote(k, a, action, d) });
  }
  /** An owner sends a job from an item in their own unit; the site team from an item the gate lets them see. */
  private async fixerItem(caller: Caller, issueKey: string): Promise<{ issueKey: string; photoKey?: string } | Result<never>> {
    const v = await this.viewer(caller);
    const snag = await this.store.getSnag(issueKey);
    const mine = !!v && !!snag && (v.persona === 'tenant' ? snag.unitId === v.unitId : !(await this.guard(v, snag)));
    if (!mine) return fail('NOT_FOUND', `${issueKey || 'That'} is not one of your punch items.`);
    return { issueKey: snag!.issueKey, ...(snag!.photoKey ? { photoKey: snag!.photoKey } : {}) };
  }
  /** The fixer's Done on the item's trail; the review loop tells QA it waits on their check (src/core/notify.ts). */
  private async fixerNote(issueKey: string, actor: string, action: string, detail: Record<string, unknown>): Promise<void> {
    const snag = await this.store.getSnag(issueKey);
    if (snag) await this.commit([{ kind: 'audit', value: await this.audit(issueKey, actor, action, detail) }, { kind: 'snag', value: snag }]);
  }
  private async fixerDone(issueKey: string, actor: string, detail: { fixer: string; photoKey: string }): Promise<void> {
    const snag = await this.store.getSnag(issueKey);
    if (snag) await this.commit([{ kind: 'audit', value: await this.audit(issueKey, actor, 'fixer_done', detail) }, { kind: 'snag', value: snag }]);
  }
  listFixers(caller: Caller) { return this.fixers.listFixers(caller); }
  decideFixer(caller: Caller, p: { fixerId: string; decision: string }) { return this.fixers.decideFixer(caller, p); }
  fixerPortalView(caller: Caller, p: { requestKey: string }) { return this.fixers.fixerPortalView(caller, p); }
  fixerJoinSave(caller: Caller, p: Record<string, unknown> & { requestKey?: string }) { return this.fixers.fixerJoinSave(caller, p); }
  fixerJobReply(caller: Caller, p: { requestKey?: string; decline?: boolean; price?: unknown; earliest?: unknown }) { return this.fixers.fixerJobReply(caller, p); }
  fixerJobPhoto(caller: Caller, p: { requestKey?: string; which?: string }) { return this.fixers.fixerJobPhoto(caller, p); }
  fixerJobDone(caller: Caller, p: { requestKey?: string; dataUrl?: unknown }) { return this.fixers.fixerJobDone(caller, p); }
  sendFixerRequest(caller: Caller, p: Record<string, unknown>) { return this.fixers.sendFixerRequest(caller, p); }
  /** The fixers a job would go to, on the distance rings (the owner app). */
  fixersNear(caller: Caller, p: { trade?: unknown }) { return this.fixers.fixersNear(caller, p); }
  // The owner in the portal, on their own report: the same fixer calls, checked by the request they opened.
  async ownerFixersNear(caller: Caller, p: { requestKey: string; trade?: unknown }) {
    const o = await this.ownerOf(caller, p?.requestKey);
    return 'ok' in o ? o : this.fixers.fixersNear(caller, { trade: p?.trade ?? o.sn.discipline });
  }
  async ownerAskFixers(caller: Caller, p: { requestKey: string; defect?: unknown; area?: unknown }) {
    const o = await this.ownerOf(caller, p?.requestKey);
    if ('ok' in o) return o;
    const s = await this.store.getSettings();
    const zip = s.homeZip ?? (!s.property ? DEMO_HOME_ZIP : '');
    return this.fixers.sendFixerRequest(caller, { trade: o.sn.discipline, zip, defect: String(p?.defect ?? o.sn.rawText).slice(0, 300), area: o.sn.room }, { issueKey: o.sn.issueKey, ...(o.sn.photoKey ? { photoKey: o.sn.photoKey } : {}) });
  }
  async ownerFixerReplies(caller: Caller, p: { requestKey: string; jobId?: string }) {
    const o = await this.ownerOf(caller, p?.requestKey);
    return 'ok' in o ? o : this.fixers.fixerReplies(caller, { jobId: p?.jobId });
  }
  async ownerPickFixer(caller: Caller, p: { requestKey: string; jobId?: string; fixer?: string }) {
    const o = await this.ownerOf(caller, p?.requestKey);
    return 'ok' in o ? o : this.fixers.pickFixer(caller, { jobId: p?.jobId, fixer: p?.fixer });
  }

  /**
   * QA looks at an outside fixer's done photo beside the owner's report photo and says it looks done, or not. A look,
   * never a sign: the item stays where the gate keeps it, and the owner's card shows the answer.
   */
  async checkFixerWork(caller: Caller, p: { issueKey?: unknown; looksDone?: unknown }): Promise<Result<{ issueKey: string; ok: boolean }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer checks a fixer\'s work.');
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const sn = await this.store.getSnag(key);
      if (!sn) return fail('NOT_FOUND', await this.notAnItemWords(key));
      const blocked = await this.guard(v, sn);
      if (blocked) return blocked;
      const job = (await this.fixers.itemJobs()).get(key);
      if (!job?.done) return fail('INVALID_STATE', `No fixer has finished ${key} yet.`);
      if (typeof p?.looksDone !== 'boolean') return fail('VALIDATION', 'looksDone is true or false.');
      // One look per job: a second tap answers with the first.
      const r = await this.fixers.recordCheck(job.jobId, { ok: p.looksDone, by: v.actorId, at: this.now() });
      if (r.first) await this.commit([{ kind: 'audit', value: await this.audit(key, v.actorId, 'fixer_checked', { fixer: job.picked, looksDone: r.ok }) }, { kind: 'snag', value: sn }]);
      return ok({ issueKey: key, ok: r.ok });
    });
  }

  /** The owner app: What happens next for one of their own items, again, after the report (the card's offers row). */
  async tenantNext(caller: Caller, p: { ref?: unknown }): Promise<Result<{ next: OwnerNext; words: string; room: string; jobId?: string }>> {
    return this.safe(async () => {
      const tv = await this.tenantViewer(caller);
      if ('ok' in tv) return tv;
      const sn = await this.store.getSnag(String(p?.ref ?? '').trim().toUpperCase());
      const unit = sn && sn.unitId === tv.unitId ? await this.store.getUnit(sn.unitId) : undefined;
      if (!sn || !unit) return fail('NOT_FOUND', 'That item is not in your home.');
      const next = await this.ownerNextOf(sn, unit, await this.store.getSettings());
      if (!next) return fail('NOT_FOUND', 'What happens next is not ready for this item.');
      const job = (await this.fixers.itemJobs()).get(sn.issueKey);
      return ok({ next, words: sn.rawText, room: sn.room, ...(job ? { jobId: job.jobId } : {}) });
    });
  }

  /** Staff, on the Owners lens: What happens next for each owner report open in one unit, read only, with the Jira link. */
  async ownerNextForUnit(caller: Caller, p: { unitId?: unknown }): Promise<Result<{ items: { issueKey: string; room: string; next: OwnerNext; fixer?: ItemFixer }[] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The site team sees what the owner sees.');
      const unit = await this.store.getUnit(String(p?.unitId ?? ''));
      if (!unit) return fail('NOT_FOUND', 'No such unit.');
      const s = await this.store.getSettings();
      const site = await this.deps.jira.siteUrl().catch(() => '');
      const jobs = await this.fixers.itemJobs();
      const items: { issueKey: string; room: string; next: OwnerNext; fixer?: ItemFixer }[] = [];
      for (const sn of (await this.store.listSnags()).filter((x) => x.unitId === unit.unitId && x.source === 'tenant' && !DONE_STATES.includes(x.state) && x.triage !== 'rejected')) {
        if (await this.guard(v, sn)) continue;
        const next = await this.ownerNextOf(sn, unit, s, site ? `${site}/browse/${sn.issueKey}` : undefined);
        const fixer = jobs.get(sn.issueKey);
        if (next) items.push({ issueKey: sn.issueKey, room: sn.room, next, ...(fixer ? { fixer } : {}) });
      }
      return ok({ items });
    });
  }
  fixerReplies(caller: Caller, p: { jobId?: string }) { return this.fixers.fixerReplies(caller, p); }
  pickFixer(caller: Caller, p: { jobId?: string; fixer?: string }) { return this.fixers.pickFixer(caller, p); }
  sendItemJob(caller: Caller, p: { issueKey?: unknown; fixer?: unknown }) { return this.fixers.sendItemJob(caller, p); }
  itemFixerJob(caller: Caller, p: { issueKey?: unknown }) { return this.fixers.itemFixerJob(caller, p); }
  vpBrief(caller: Caller, p: { contractor?: string } = {}) { return this.vp.vpBrief(caller, p); }
  writeVpReport(caller: Caller) { return this.vp.writeVpReport(caller); }
  contractorScorecard(caller: Caller, p: Parameters<BillingDesk['contractorScorecard']>[1] = {}) { return this.billing.contractorScorecard(caller, p); }
  getRates(caller: Caller) { return this.billing.getRates(caller); }
  saveRates(caller: Caller, p: Parameters<BillingDesk['saveRates']>[1]) { return this.billing.saveRates(caller, p); }
  musterToday(caller: Caller) { return this.billing.musterToday(caller); }
  recordMuster(caller: Caller, p: Parameters<BillingDesk['recordMuster']>[1]) { return this.billing.recordMuster(caller, p); }
  setMusters(caller: Caller, p: { on: boolean }) { return this.billing.setMusters(caller, p); }
  importRunningBill(caller: Caller, p: Parameters<BillingDesk['importRunningBill']>[1]) { return this.billing.importRunningBill(caller, p); }
  runningBills(caller: Caller, p: { woId: string }) { return this.billing.runningBills(caller, p); }
  runningBillSheet(caller: Caller, p: { woId: string; billNo: string }) { return this.billing.runningBillSheet(caller, p); }
  crewMoney(caller: Caller) { return this.billing.crewMoney(caller); }
  askForProof(caller: Caller, p: Parameters<BillingDesk['askForProof']>[1]) { return this.billing.askForProof(caller, p); }
  retainage(caller: Caller) { return this.billing.retainage(caller); }
  releaseRetainage(caller: Caller, p: Parameters<BillingDesk['releaseRetainage']>[1]) { return this.billing.releaseRetainage(caller, p); }
  /** The portal step: what this job holds on its work order's open pay application. The person is checked first. */
  async portalMoney(caller: Caller, p: { requestKey: string }): Promise<Result<{ job?: JobMoney }>> {
    return this.safe(async () => {
      const pc = await this.portalContractor(caller, p?.requestKey);
      if ('ok' in pc) return pc;
      const sn = await this.store.getSnag(pc.key);
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === sn?.woId);
      if (!wo) return ok({});
      const job = (await this.billing.crewMoneyFor([wo], await this.store.getSettings())).jobs[pc.key];
      return ok(job ? { job } : {});
    });
  }
  certifyRunningBill(caller: Caller, p: Parameters<BillingDesk['certifyRunningBill']>[1]) { return this.billing.certifyRunningBill(caller, p); }
  writeCertificationPage(caller: Caller, p: { woId: string; billNo: string }) { return this.billing.writeCertificationPage(caller, p); }
  certificationSummary(caller: Caller, p: { woId: string; billNo: string }) { return this.billing.certificationSummary(caller, p); }
  boqItems(caller: Caller, p: { woId: string }) { return this.billing.boqItems(caller, p); }
  saveBoqItems(caller: Caller, p: Parameters<BillingDesk['saveBoqItems']>[1]) { return this.billing.saveBoqItems(caller, p); }
  boqStatus(caller: Caller, p: Parameters<BillingDesk['boqStatus']>[1]) { return this.billing.boqStatus(caller, p); }
  recalcBills(caller: Caller, p: { woId?: string } = {}) { return this.billing.recalcBills(caller, p); }

  // ---------- F8 gate ----------
  async requestClose(caller: Caller, p: { issueKey: string }): Promise<Result<GateResult>> {
    return this.safe(async () => {
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const v = await this.viewer(caller);
      const blockedC = await this.guard(v, c.snag);
      if (blockedC) return blockedC;
      const g = evaluateGate(c, { now: this.now(), ...(v?.role === 'qa' ? { forSign: v.actorId } : {}) });
      if (!g.allowed && v) {
        // The missing steps go in the audit, so the graph can say which steps a refused close lacked.
        const steps = g.missing.filter((m) => m.seq !== undefined).slice(0, 10).map((m) => ({ no: m.citation?.stepNo ?? m.seq!, ...(m.name ? { name: m.name } : {}) }));
        const e = await this.audit(c.snag.issueKey, v.actorId, 'close_refused', { missing: g.missing.length, ...(steps.length ? { steps } : {}) });
        await this.store.addAudit(e);
        // Side by side, not one after the other: the person is waiting on the refusal.
        await Promise.all([this.noteHops(c, [this.janusHop(c, g, { kind: 'panel' })]), this.graph.chainChanged(c).catch(() => undefined)]);
      }
      return ok(g);
    });
  }

  /** open-screen: a link that takes the person to a screen of the app. Agents only navigate; the person acts. */
  async openScreen(caller: Caller, p: { screen?: unknown; issueKey?: unknown; unit?: unknown; floor?: unknown; agent?: unknown; contractor?: unknown; step?: unknown }): Promise<Result<{ screen: Screen; link: string }>> {
    return this.safe(async () => {
      const screen = String(p?.screen ?? '').trim().toLowerCase() as Screen;
      if (!SCREENS.includes(screen)) return fail('VALIDATION', `Pick one screen: ${SCREENS.join(', ')}.`);
      const viewer = await this.viewer(caller);
      if (!viewer) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const t: ScreenTarget = { floor: Number(p?.floor) || undefined };
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      if (key && (screen === 'item' || screen === 'replay' || screen === 'owner-next')) {
        const c = await this.loadChain(key);
        if (!c) return fail('NOT_FOUND', await this.notAnItemWords(key));
        const blocked = await this.guard(viewer, c.snag);
        if (blocked) return blocked;
        Object.assign(t, { issueKey: key, unitId: c.snag.unitId });
        const step = Math.trunc(Number(p?.step));
        if (screen === 'item' && step > 0) {
          if (!stageStatuses(c).some((x) => (x.step?.stepNo ?? x.seq) === step)) return fail('NOT_FOUND', `${key} has no step ${step}.`);
          t.step = step;
        }
        // The owner's own page (the portal request), where "What happens next" is drawn: no tower page to move.
        if (screen === 'owner-next') {
          const portal = (await this.store.getSettings()).portal;
          if (c.snag.ownerRequestKey && portal?.url) return ok({ screen, link: `[Open what happens next for the owner of ${key}](${portal.url}/${c.snag.ownerRequestKey})` });
          if (c.snag.source !== 'tenant') return fail('NOT_FOUND', `${key} did not come from an owner's report.`);
          // Reported in the owner app: no portal request, so staff see the owner's What happens next on the Owners lens.
          const query = new URLSearchParams({ tab: 'owners', flat: c.snag.unitId }).toString();
          const url = await this.deps.towerUrl?.(query).catch(() => undefined);
          if (!url) return fail('NOT_FOUND', 'The SmartSnagFix page link is not available here.');
          await this.deps.pushScreen?.(caller.accountId, query, driverOf(p?.agent)).catch(() => undefined);
          return ok({ screen, link: `[Open what happens next for the owner of ${key}](${url})` });
        }
      }
      if (screen === 'owner-next') return fail('VALIDATION', 'This screen needs a punch item key, for example HL-30.');
      // procedure-changes with a procedure id, or one of its items (a comeback key): that change's card (round 3, K5).
      if (screen === 'procedure-changes' && key) {
        const procs = await this.store.listProcedureCache();
        const sn = procs.some((x) => x.procedureId.toUpperCase() === key) ? undefined : await this.store.getSnag(key);
        const id = procs.find((x) => x.procedureId.toUpperCase() === key)?.procedureId ?? (sn && !(await this.guard(viewer, sn)) ? sn.procedureId : undefined);
        if (!id) return fail('NOT_FOUND', `No procedure ${key.slice(0, 40)} here, and no punch item with a procedure.`);
        t.change = id;
      }
      const name = String(p?.contractor ?? '').trim().toLowerCase();
      if (name && screen === 'contractors') {
        const wos = await this.store.listWorkOrders();
        const wo = wos.find((w) => w.contractorName.toLowerCase() === name) ?? wos.find((w) => w.contractorName.toLowerCase().includes(name));
        if (!wo) return fail('NOT_FOUND', `No contractor called ${String(p.contractor).slice(0, 60)} holds a work order here.`);
        t.contractor = wo.contractorName;
      }
      const unit = String(p?.unit ?? '').trim().replace(/^unit\s+/i, '');
      if (unit && screen === 'unit') {
        const u = (await this.store.listUnits()).find((x) => x.unitId === unit || x.flat === unit);
        if (!u) return fail('NOT_FOUND', `No unit ${unit} in this property.`);
        Object.assign(t, { unitId: u.unitId, flat: u.flat });
      }
      const l = screenLink(screen, t);
      if ('missing' in l) return fail('VALIDATION', `This screen needs ${l.missing}.`);
      const url = await this.deps.towerUrl?.(l.query).catch(() => undefined);
      if (!url) return fail('NOT_FOUND', 'The SmartSnagFix page link is not available here.');
      // The page they have open moves now; the link is for a page that is not open.
      await this.deps.pushScreen?.(caller.accountId, l.query, driverOf(p?.agent)).catch(() => undefined);
      return ok({ screen, link: `[${l.words}](${url})` });
    });
  }

  /** quiet: the demo's own sample call (Reset): no screen moves for a call nobody asked for. Never a Rovo input. */
  async explainBlock(caller: Caller, p: { issueKey: string; agent?: unknown; quiet?: boolean }): Promise<Result<GateResult & { nextStep: string; severity?: Severity }>> {
    return this.safe(async () => {
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) return fail('VALIDATION', 'Give a punch item key, for example HL-30.');
      // The independent reads start together: this is the answer a person waits on in Rovo.
      const [c, viewer] = await Promise.all([this.loadChain(key), this.viewer(caller)]);
      if (!c) return fail('NOT_FOUND', await this.notAnItemWords(key), { notInHoldpoint: true });
      const blocked = await this.guard(viewer, c.snag);
      if (blocked) return blocked;
      // The answer ends on the tower: the unit opens with this item's panel (Jira passes flat and snag to the page).
      const at = `flat=${encodeURIComponent(c.snag.unitId)}&snag=${encodeURIComponent(key)}`;
      // The page they have open flies to the item while the answer is read.
      const [wos, tower] = await Promise.all([
        this.store.listWorkOrders(),
        this.deps.towerUrl?.(at).catch(() => undefined),
        p.quiet ? undefined : this.deps.pushScreen?.(caller.accountId, at, driverOf(p.agent)).catch(() => undefined),
      ]);
      // Who acts next, in the panel's own words, so Rovo names the contractor that records a step and never guesses a role.
      const wait = c.snag.triage === 'pending' || !c.snag.woId || c.snag.lane === 'quick' ? waitFor(c.snag, !!c.plan) : waitingOnDetailed(c.snag.state, !!c.plan, stageStatuses(c));
      const contractor = wos.find((w) => w.woId === c.snag.woId)?.contractorName;
      const g = evaluateGate(c, { now: this.now() });
      // Severity, when a person set one, closes the explanation (Rovo relays the lines as given).
      const sev = c.snag.severity ? severityOf(c.snag) : undefined;
      const sevLine = sev ? `\nSeverity: ${SEVERITY_WORDS[sev]}.${suggestsQuickFix(c.snag) && !c.records.length ? ' A quick fix may do instead of the full procedure; the site engineer decides.' : ''}` : '';
      const towerLine = tower ? `\n[See ${key} on the tower](${tower})` : '';
      return ok({ ...g, explanationText: g.explanationText + towerLine + sevLine, nextStep: nextStepWords(wait, contractor), ...(sev ? { severity: sev } : {}) });
    });
  }

  /**
   * Why an issue with no fix chain can't be explained, in the words Jira's own refusal uses, and how to bring it in:
   * the button on the SmartSnagFix panel of the work item (Chain.tsx, BringIn).
   */
  private async notAnItemWords(key: string): Promise<string> {
    const s = await this.store.getSettings();
    const parked = parkedDemoMessage(key, s);
    if (parked) return parked;
    if (isDemoKey(s, key)) return STILL_BUILDING;
    if (!s.projectKey || !key.startsWith(`${s.projectKey}-`)) return `${key || 'That'} is not a SmartSnagFix punch item. SmartSnagFix covers issues in project ${s.projectKey ?? '(not set up)'}.`;
    const issue = await this.deps.jira.readCapture(key).catch(() => undefined);
    if (!issue) return `${key} is not a SmartSnagFix punch item, and SmartSnagFix can't find it in Jira.`;
    return `${key} is not a SmartSnagFix punch item yet, so Jira refuses Done. To bring it in, open the SmartSnagFix panel on the work item and press ${BRING_IN_BUTTON}. The site engineer does this; SmartSnagFix then reads the unit and room from its words and the site engineer checks the trade and room.`;
  }

  async signAndClose(caller: Caller, p: { issueKey: string; spaceKey?: string; demoOverride?: boolean }): Promise<Result<{ state: SnagState; reportUrl?: string; gate?: GateResult; jiraMoved: boolean }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey));
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const g = evaluateGate(c, { forSign: v.actorId, now: this.now() });
      const conflict = g.missing.find((m) => m.code === 'SIGNER_CONFLICT');
      if (conflict) return fail('SOD_VIOLATION', conflict.why, g);
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer signs and closes. Switch to Site engineer.', g);
      if (!g.allowed) return fail('GATE_BLOCKED', g.explanationText.split('\n')[0], g);
      const legalHold = await this.legalHold(c);
      if (legalHold) return fail('GATE_BLOCKED', `Can't close ${c.snag.issueKey}: ${legalHold}`, g);
      const demo = await this.demoDutyCheck(
        v,
        [c.rca?.recordedBy, c.plan?.approvedBy, ...[...latestRecords(c.records).values()].map((r) => r.recordedBy)],
        'sign off work you took part in',
        c.snag.issueKey,
        p.demoOverride,
      );
      if (demo) return demo;
      if (!canDo(c.snag.state, 'sign')) return fail('INVALID_STATE', `The punch item is ${STATE_LABEL[c.snag.state]}.`);
      const now = this.now();
      const signed: Snag = { ...c.snag, state: 'signed', signedBy: v.actorId, signedAt: now };
      const signedOps: AtomicOp[] = [
        { kind: 'snag', value: signed },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'signed') },
      ];
      await this.store.atomically(signedOps);
      // The Jira move only needs the saved signature (its validator reads storage), so it runs beside the outputs.
      const [jiraMoved] = await Promise.all([this.deps.jira.transition(c.snag.issueKey, 'done').catch(() => false), this.afterCommit(signedOps)]);
      const closed: Snag = { ...signed, state: 'closed' };
      await this.commit([
        { kind: 'snag', value: closed },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'closed', { jiraMoved }) },
      ]);
      // Materials are reconciled at sign-off: an excess becomes a recovery line on the bill check. Never blocks the close.
      await this.materials.reconcileAtClose(c.snag.issueKey, v.actorId).catch(() => undefined);
      // Who pays draft (F9) and the handover record (F10) follow the close. A quick fix has no confirmed cause to draft from.
      if (c.snag.lane !== 'quick') await this.draftPayerFor(caller, { issueKey: c.snag.issueKey });
      let reportUrl: string | undefined;
      const rep = await this.createHandoverReport(caller, { issueKey: c.snag.issueKey, spaceKey: p.spaceKey });
      if (rep.ok) reportUrl = rep.data.url;
      return ok({ state: 'closed' as SnagState, reportUrl, jiraMoved });
    });
  }

  /** An open "must" flag on a planned step, on the procedure version this plan pinned or earlier: who can lift it, with the cite. */
  private async legalHold(c: Chain): Promise<string | undefined> {
    if (!c.plan || !c.procedure) return undefined;
    // The version the item actually runs on: a plan whose pinned copy was never kept reads the latest page, so the
    // latest page's flags hold it too.
    const version = Number(c.procedure.version ?? c.plan.pageVersion);
    for (const st of c.plan.stages) {
      const step = c.procedure.steps.find((x) => x.stepId === st.stepId);
      const words = step ? await this.legal.held({ kind: 'procedure', procedureId: c.procedure.procedureId, stepNo: step.stepNo, version }) : undefined;
      if (words) return words;
    }
    return undefined;
  }

  /** Jira workflow validator: same gate, no signer check. Non-snag issues pass. */
  async validateClose(issueKey: string): Promise<{ result: boolean; errorMessage?: string }> {
    try {
      const c = await this.loadChain(String(issueKey));
      if (!c) {
        // A demo build that stopped part way leaves seeded issues with no chain yet: they must not close ungated.
        const st = await this.store.getSettings();
        const { projectKey } = st;
        const parked = parkedDemoMessage(String(issueKey), st);
        if (parked) return { result: false, errorMessage: parked };
        if (isDemoKey(st, String(issueKey))) return { result: false, errorMessage: STILL_BUILDING };
        // A phone re-check of another item is not a punch item of its own: it closes once it is recorded there.
        if (await this.recheck.isRecheckCapture(String(issueKey))) return { result: true };
        // Created straight in Jira in the gated project: no chain means nothing proven, so it can't close ungated.
        if (projectKey && String(issueKey).startsWith(`${projectKey}-`)) return { result: false, errorMessage: `Can't close ${issueKey}: it is not a SmartSnagFix punch item yet. Open the SmartSnagFix panel and press Bring into SmartSnagFix.` };
        return { result: true };
      }
      if (c.snag.state === 'no_defect') return { result: true };
      const t0 = Date.now();
      const legalHold = await this.legalHold(c);
      if (legalHold) return { result: false, errorMessage: `Can't close ${issueKey}: ${legalHold}` };
      const g = evaluateGate(c, { now: this.now() });
      const signedOrClosed = c.snag.state === 'signed' || c.snag.state === 'closed';
      if (signedOrClosed && g.allowed) return { result: true };
      // Janus's hop for the Agents lens: Jira's Done transition was refused (display only; never changes the answer).
      await this.noteHops(c, [this.janusHop(c, g, { kind: 'transition' }, Date.now() - t0)]);
      if (g.allowed) return { result: false, errorMessage: `${issueKey}: every repair step is in but no site engineer has signed. Sign it in the SmartSnagFix panel.` };
      return { result: false, errorMessage: shortGateMessage(issueKey, g) };
    } catch {
      return { result: false, errorMessage: 'SmartSnagFix could not check the repair steps, so try again.' };
    }
  }

  // ---------- F9 who pays ----------
  async draftPayerFor(caller: Caller, p: { issueKey: string }): Promise<Result<PayerDraft>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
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
        comebackOf: c.snag.comebackOf,
        now: this.now(),
      });
      if (!r.ok) return fail('VALIDATION', r.error);
      await this.commit([
        { kind: 'payer', value: r.draft },
        { kind: 'audit', value: await this.audit(c.snag.issueKey, v.actorId, 'payer_drafted', { basis: r.draft.basis }) },
      ]);
      return ok(r.draft);
    });
  }

  async reviewPayer(caller: Caller, p: { issueKey: string; decision: 'confirm' }): Promise<Result<{ payer: PayerDraft }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approver confirms who pays. Switch to Approver.');
      const payer = await this.store.getPayer(String(p?.issueKey));
      if (!payer) return fail('INVALID_STATE', 'No who-pays draft yet.');
      if (payer.status === 'confirmed') return ok({ payer });
      if (payer.dispute && !payer.dispute.decision) return fail('INVALID_STATE', 'The contractor disputes this draft. Uphold it or change the cause, with a reason.');
      const next: PayerDraft = { ...payer, status: 'confirmed', confirmedBy: v.actorId, confirmedAt: this.now() };
      await this.commit([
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
      // Found by the action evals: without this, someone with no SmartSnagFix role could copy a chain into Confluence.
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.loadChain(String(p?.issueKey ?? '').toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      if (v.persona === 'tenant') return fail('FORBIDDEN_ROLE', 'The owner view shows your unit only.');
      if (c.snag.state !== 'closed') return fail('INVALID_STATE', 'The handover record is written once the punch item is signed off.');
      const [settings, wos, audit, unit] = await Promise.all([this.store.getSettings(), this.store.listWorkOrders(), this.store.listAudit(c.snag.issueKey), this.store.getUnit(c.snag.unitId)]);
      const spaceKey = p.spaceKey || settings.spaceKey;
      if (!spaceKey) return fail('VALIDATION', 'Set a Confluence space key on the setup page.');
      const wo = wos.find((w) => w.woId === c.snag.woId);
      const demoOverrides = audit.filter((a) => a.action === 'demo_override').length;
      const unitLabel = unitWords(unit, c.snag.unitId, settings.property);
      // Before and after: the raise photo against the last repair photo, and the stored AI check when it is about them.
      const pair = raiseAndFinal(phasesOf({ snag: c.snag, stages: stageStatuses(c), quickRecord: c.snag.lane === 'quick' ? latestRecords(c.records).get(1) : undefined, audit }));
      const cmp = pair ? await this.compareDesk().read(c.snag.issueKey) : undefined;
      const line = cmp && pair && cmp.before === pair.before.photoKey && cmp.after === pair.after.photoKey ? compareLine(c.snag.issueKey, cmp) : undefined;
      // A phone capture's follow-up questions and answers (handoverlens.look) go on the record with the item.
      const look = await this.readLook(c.snag.issueKey);
      const photoRead = look && (look.seen || look.answers?.length) ? { photoRead: { seen: look.seen ?? '', answers: look.answers ?? [] } } : {};
      const towerUrl = await this.deps.towerUrl?.(`flat=${encodeURIComponent(c.snag.unitId)}&snag=${encodeURIComponent(c.snag.issueKey)}`).catch(() => undefined);
      const quote = (await this.fixers.itemJobs()).get(c.snag.issueKey)?.quote;
      const report = (urls?: { before: string; after: string }) => buildHandoverReport({ ...c, workorder: wo, ...(quote ? { fixerQuote: quote } : {}), name: (a) => this.nameOf(a, v), rules: this.rulesOf(settings), demoOverrides, unitLabel, ...photoRead, ...(towerUrl ? { towerUrl } : {}), ...(urls || line ? { beforeAfter: { ...(urls ? { urls } : {}), ...(line ? { line } : {}) } } : {}) });
      const body = report();
      let title = reportTitle(c.snag, unitLabel);
      const existing = await this.findRecordPage(spaceKey, c.snag, unitLabel);
      let res: { pageId: string; url: string; title: string } | { conflict: true };
      if (existing) {
        // An item closed again (a take after Reset, a comeback fixed) gets today's record on its page, not the old one.
        await this.deps.confluence.updatePage(existing.pageId, title, body);
        res = { ...existing, title };
      } else {
        res = await this.deps.confluence.createPage(spaceKey, title, body, 'punchwalk-handover');
        if ('conflict' in res) {
          title = `${title} (2)`;
          res = await this.deps.confluence.createPage(spaceKey, title, body, 'punchwalk-handover');
          if ('conflict' in res) return fail('CONFLICT', 'A page with this title already exists.');
        }
      }
      await this.fullWidth(res.pageId);
      if (pair) await this.attachBeforeAfter(res.pageId, title, c.snag.issueKey, pair, report);
      await this.store.addAudit(await this.audit(c.snag.issueKey, v.actorId, 'handover_report_created', { url: res.url }));
      return ok(res);
    });
  }

  /**
   * The two photos as files on the Jira item (the scopes allow no Confluence files), then the record page again with
   * them side by side; Confluence shows them to people who can open the item. Seeded AI samples have no stored bytes
   * and stay off the page. A refusal keeps the page as written: never an error.
   */
  private async attachBeforeAfter(pageId: string, title: string, issueKey: string, pair: { before: Phase; after: Phase }, report: (urls?: { before: string; after: string }) => string) {
    if (pair.before.photoKey!.startsWith('seed/') || pair.after.photoKey!.startsWith('seed/')) return;
    try {
      const [b, a] = await Promise.all([this.store.getPhoto(pair.before.photoKey!), this.store.getPhoto(pair.after.photoKey!)]);
      if (!b || !a) return;
      const bytes = (d: string) => Uint8Array.from(atob(d.slice(d.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
      const site = await this.deps.jira.siteUrl();
      const url = async (name: string, d: string) => `${site}/secure/attachment/${(await this.deps.jira.addAttachment(issueKey, name, bytes(d), 'image/jpeg')).id}/${name}`;
      const urls = { before: await url(`${issueKey}-before.jpg`, b), after: await url(`${issueKey}-after.jpg`, a) };
      await this.deps.confluence.updatePage(pageId, title, report(urls));
    } catch (e) {
      console.log(`handover record ${issueKey}: before and after photos not attached (${String(e).slice(0, 120)})`);
    }
  }

  /** The punch item's handover record: today's title first, then the " · " title used before 14 Dec 2026. */
  private async findRecordPage(spaceKey: string, snag: Snag, unit: string) {
    // Both titles at once: a new close finds neither, and that is the common case.
    const before = this.deps.confluence.findPageByTitle(spaceKey, reportTitle(snag, unit, ' · ')).then((page) => ({ page }), (e: unknown) => ({ e }));
    const now = await this.deps.confluence.findPageByTitle(spaceKey, reportTitle(snag, unit));
    if (now) return now;
    const b = await before;
    if ('e' in b) throw b.e;
    return b.page;
  }

  // ---------- personas (views on top of roles) ----------
  async setPersonaView(caller: Caller, p: { persona: Persona; company?: string; unitId?: string }): Promise<Result<PersonaView>> {
    return this.safe(async () => {
      if (!caller?.accountId || caller.customer) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const s = await this.store.getSettings();
      if (!s.demoMode) return fail('FORBIDDEN_ROLE', 'Persona switching is only available in one-person mode.');
      if (!PERSONAS.includes(p?.persona)) return fail('VALIDATION', 'Persona must be developer, contractor or tenant.');
      const saved = (await this.store.getMeta<PersonaView>(`view:${caller.accountId}`)) ?? { persona: 'developer' as Persona };
      const next: PersonaView = { persona: p.persona };
      if (p.persona === 'contractor') {
        const companies = new Set((await this.store.listWorkOrders()).map((w) => w.contractorName));
        const company = p.company || (saved.company && companies.has(saved.company) ? saved.company : companies.has(DEFAULT_COMPANY) ? DEFAULT_COMPANY : [...companies][0] ?? DEFAULT_COMPANY);
        if (!companies.has(company)) return fail('VALIDATION', companies.size ? `Unknown contractor company ${company}.` : 'Add a contractor in Settings first.');
        next.company = company;
        await this.store.setPersona(caller.accountId, 'contractor');
      } else if (p.persona === 'tenant') {
        const fallback = (await this.store.getUnit(DEFAULT_TENANT_UNIT)) ? DEFAULT_TENANT_UNIT : (await this.store.listUnits()).find((u) => u.typeId !== 'common')?.unitId ?? DEFAULT_TENANT_UNIT;
        const unitId = p.unitId || (saved.unitId && (await this.store.getUnit(saved.unitId)) ? saved.unitId : fallback);
        if (!(await this.store.getUnit(unitId))) return fail('VALIDATION', `Unknown unit ${unitId}.`);
        next.unitId = unitId;
        if (saved.company) next.company = saved.company;
      } else {
        const role = await this.store.getPersona(caller.accountId);
        if (!role || role === 'contractor') await this.store.setPersona(caller.accountId, 'qa');
        if (saved.company) next.company = saved.company;
      }
      if (p.persona !== 'tenant' && saved.unitId) next.unitId = saved.unitId;
      await this.store.putMeta(`view:${caller.accountId}`, next);
      return ok(next);
    });
  }

  // ---------- QA triage of tenant reports ----------
  /**
   * failedStep and failedReason: on a comeback, the step of the original item's procedure that failed (a step id or its
   * number in the version that item pinned) and QA's short reason. Required to accept one; what the grouping rules read.
   */
  async triageSnag(caller: Caller, p: { issueKey: string; decision: 'accept' | 'reject'; discipline?: string; room?: string; reason?: string; failedStep?: unknown; failedReason?: unknown; urgent?: unknown }): Promise<Result<{ state: SnagState; woId: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const snag = await this.store.getSnag(String(p?.issueKey ?? '').toUpperCase());
      if (!snag) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.guard(v, snag);
      if (blocked) return blocked;
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer reviews owner reports. Switch to Site engineer.');
      if (snag.triage !== 'pending') return fail('INVALID_STATE', 'This report has already been reviewed.');
      if (p.decision !== 'accept' && p.decision !== 'reject') return fail('VALIDATION', 'Decision must be accept or reject.');
      const unit = await this.store.getUnit(snag.unitId);
      if (!unit) return fail('NOT_FOUND', 'Unknown unit');
      const now = this.now();
      if (p.decision === 'reject') {
        const reason = String(p.reason ?? '').trim();
        if (reason.length < 5) return fail('VALIDATION', 'Tell the owner why, in a sentence they will understand.');
        const next: Snag = { ...snag, triage: 'rejected', triageNote: reason.slice(0, 300), state: 'no_defect' };
        await this.commit([
          { kind: 'snag', value: next },
          { kind: 'audit', value: await this.audit(snag.issueKey, v.actorId, 'triage_rejected', { reason }) },
        ]);
        try {
          await this.deps.jira.transition(snag.issueKey, 'done');
        } catch {
          /* the app state is the source of truth */
        }
        return ok({ state: next.state, woId: next.woId });
      }
      const discipline = String(p.discipline || snag.discipline);
      if (!DISCIPLINES.includes(discipline as Discipline)) return fail('VALIDATION', 'Pick a discipline.');
      const room = p.room && unit.rooms.includes(p.room) ? p.room : snag.room;
      if (!room) return fail('VALIDATION', 'The owner did not say which room. Pick one.');
      const failed = await this.failedStepOf(snag, p, v.actorId, now);
      if (failed && 'ok' in failed) return failed;
      // Nobody covers this trade yet: accept anyway; it waits for a contractor.
      const wo = findWorkOrder(await this.store.listWorkOrders(), unit, discipline);
      // A lane QA chose (setLane, kept in the audit) is a decision and stays; laneFor only suggests when nobody chose.
      const chosen = snag.lane && (await this.store.listAudit(snag.issueKey)).some((e) => e.action === 'lane_set');
      const next: Snag = { ...snag, triage: 'accepted', discipline, room, woId: wo?.woId ?? '', lane: chosen || snag.lane === 'proven' ? snag.lane : laneFor(discipline, snag.rawText), ...(p.urgent === true ? { urgent: true } : {}) };
      await this.commit([
        { kind: 'snag', value: next },
        { kind: 'audit', value: await this.audit(snag.issueKey, v.actorId, 'triage_accepted', { discipline, woId: next.woId, ...(p.urgent === true ? { urgent: true } : {}) }) },
        ...(failed ? [{ kind: 'audit' as const, value: await this.audit(snag.issueKey, v.actorId, 'comeback_step_marked', { stepId: failed.stepId, reason: failed.note, comebackOf: snag.comebackOf }) }] : []),
      ]);
      if (failed) await this.store.putMeta('comebackSteps', { ...((await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {}), [snag.issueKey]: failed });
      await this.portalForQuick(next, wo?.contractorName);
      await this.autoPlan(caller, next);
      return ok({ state: next.state, woId: next.woId });
    });
  }

  // ---------- resident brief (Rovo explains and proposes; QA accepts each change) ----------
  /** A resident's request as a staff member may read it: no role, a contractor or the owner view get nothing. */
  private async residentRequest(caller: Caller, issueKey: unknown): Promise<{ v: Viewer; snag: Snag; unit: Unit } | Result<never>> {
    const v = await this.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    const key = String(issueKey ?? '').trim().toUpperCase();
    const snag = await this.store.getSnag(key);
    if (!snag) return fail('NOT_FOUND', `${key || 'That'} is not a SmartSnagFix punch item.`);
    const blocked = await this.guard(v, snag);
    if (blocked) return blocked;
    if (v.persona === 'contractor') return fail('NOT_FOUND', `${key} is not in your queue.`);
    if (snag.source !== 'tenant') return fail('NOT_FOUND', `${key} is not a resident request.`);
    const unit = await this.store.getUnit(snag.unitId);
    if (!unit) return fail('NOT_FOUND', 'Unknown unit');
    return { v, snag, unit };
  }

  private async triageDraft(issueKey: string): Promise<TriageChange[]> {
    return (await this.store.getMeta<TriageChange[]>(`triageDraft:${issueKey}`)) ?? [];
  }

  /** Read only, as the asking user: the rules' draft with the reason for each field, the procedure, duplicates and doubts. */
  async residentBrief(caller: Caller, p: { issueKey: string }): Promise<Result<ResidentBrief>> {
    return this.safe(async () => {
      const r = await this.residentRequest(caller, p?.issueKey);
      if ('ok' in r) return r;
      const { snag, unit } = r;
      const s = await this.store.getSettings();
      const raised = (await this.store.listAudit(snag.issueKey)).find((a) => a.action === 'raised')?.detail as { matchedBy?: string } | undefined;
      const unitLabel = unitWords(unit, unit.unitId, s.property);
      // The property book page for this unit's type, read as the caller (a page they cannot read is left out).
      const read = await new PropertyBook(this.deps).readBook(caller, { unit: unit.flat }).catch(() => undefined);
      const book = read?.ok && read.data.found ? read.data.citations[0] : undefined;
      const found = snag.rawText.trim() ? await this.findProcedure({ query: `${snag.rawText} ${snag.room}`, discipline: String(snag.discipline) }) : undefined;
      const best = found?.ok ? found.data.candidates[0] : undefined;
      const proc = best ? (await this.loadProcedure(best.pageId)).procedure : undefined;
      const step = proc?.steps[0];
      return ok(
        residentBrief({
          snag,
          unit,
          unitLabel,
          homes: (await this.store.listUnits()).filter((u) => u.typeId !== 'common'),
          matchedBy: snag.ownerRequestKey ? (raised?.matchedBy === 'email' ? 'email' : 'unit number') : 'owner app',
          snags: await this.store.listSnags(),
          procedure: proc && step ? { procedureId: proc.procedureId, title: proc.title, url: proc.url, version: proc.version, step } : undefined,
          book,
          draft: await this.triageDraft(snag.issueKey),
        }),
      );
    });
  }

  /** The owner reports waiting for QA triage, oldest first. QA and the site team only, as residentRequest. */
  async triageQueue(caller: Caller): Promise<Result<TriageQueue>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'Resident requests are for the site engineer and the site team only.');
      const { projectKey, property } = await this.store.getSettings();
      const site = await this.deps.jira.siteUrl();
      const waiting = (await this.store.listSnags())
        // Owner reports and phone captures (a capture with no trade is held for QA to confirm the drafted one).
        .filter((sn) => (sn.source === 'tenant' || sn.source === 'field') && sn.triage === 'pending' && (!projectKey || sn.issueKey.startsWith(`${projectKey}-`)))
        // Dangerous now first, then oldest first.
        .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.raisedAt.localeCompare(b.raisedAt));
      const items = await Promise.all(
        waiting.slice(0, 20).map(async (sn) => ({ issueKey: sn.issueKey, unitLabel: unitWords(await this.store.getUnit(sn.unitId), sn.unitId, property), room: sn.room, trade: String(sn.discipline), urgent: !!sn.urgent, waitingSince: sn.raisedAt, link: `${site}/browse/${sn.issueKey}`, source: sn.source === 'field' ? ('field' as const) : ('tenant' as const) })),
      );
      return ok({ items, total: waiting.length, ...(waiting.length ? {} : { message: 'No owner reports are waiting for the site engineer\'s review.' as const }) });
    });
  }

  /**
   * Rovo's proposed change to one field of a resident request, saved as a draft for QA. Never changes the item. The
   * proposer is the asking user from the context; a newer proposal for the same field replaces the open one.
   */
  async proposeTriageChange(caller: Caller, p: { issueKey: string; field: unknown; value: unknown; reason: unknown }, source: 'agent' | 'user' = 'agent'): Promise<Result<{ status: 'proposed'; field: TriageField; value: string }>> {
    return this.safe(async () => {
      const r = await this.residentRequest(caller, p?.issueKey);
      if ('ok' in r) return r;
      const { v, snag, unit } = r;
      if (snag.triage !== 'pending') return fail('INVALID_STATE', 'The site engineer already reviewed this request. Nothing was saved.');
      const c = checkTriageChange(p, unit, snag);
      if ('error' in c) return fail('VALIDATION', c.error);
      const draft = (await this.triageDraft(snag.issueKey)).filter((d) => !(d.field === c.field && d.status === 'open'));
      draft.push({ ...c, proposedBy: v.actorId, source, at: this.now(), status: 'open' });
      await this.store.putMeta(`triageDraft:${snag.issueKey}`, draft);
      await this.store.addAudit(await this.audit(snag.issueKey, v.actorId, source === 'agent' ? 'triage_change_proposed_by_agent' : 'triage_change_proposed', { field: c.field, value: c.value }));
      return ok({ status: 'proposed' as const, field: c.field, value: c.value });
    });
  }

  /** QA accepts or rejects one proposed change. Accepting applies it to the waiting item; the proposer cannot accept it. */
  async reviewTriageChange(caller: Caller, p: { issueKey: string; field: unknown; decision: unknown; demoOverride?: boolean }): Promise<Result<{ status: 'accepted' | 'rejected' }>> {
    return this.safe(async () => {
      const r = await this.residentRequest(caller, p?.issueKey);
      if ('ok' in r) return r;
      const { v, snag, unit } = r;
      if (v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer accepts or rejects proposed changes. Switch to Site engineer.');
      if (snag.triage !== 'pending') return fail('INVALID_STATE', 'The site engineer already reviewed this request.');
      if (p?.decision !== 'accept' && p?.decision !== 'reject') return fail('VALIDATION', 'Decision must be accept or reject.');
      const draft = await this.triageDraft(snag.issueKey);
      const change = draft.find((d) => d.field === p.field && d.status === 'open');
      if (!change) return fail(TRIAGE_FIELDS.includes(p.field as TriageField) ? 'INVALID_STATE' : 'VALIDATION', 'No open proposed change for that field.');
      let next = snag;
      if (p.decision === 'accept') {
        if (personOf(change.proposedBy) === personOf(v.actorId)) {
          // Real site: never. Demo mode (one person plays every role): the refusal first, then a logged override.
          if (!v.demoMode || p.demoOverride !== true) return fail('SOD_VIOLATION', 'You saved this proposal (Rovo saved it for you), so a different site engineer has to accept it.', v.demoMode ? { demoOverride: true, what: 'accept a change you proposed' } : undefined);
          await this.store.addAudit(await this.audit(snag.issueKey, v.actorId, 'demo_override', { what: 'accept a change you proposed' }));
        }
        // Checked again: the unit's rooms may have changed since it was proposed.
        const again = checkTriageChange(change, unit, snag);
        if ('error' in again) return fail('VALIDATION', again.error.replace('Nothing was saved.', 'Reject it instead.'));
        const { urgent: _u, ...notUrgent } = snag;
        next = again.field === 'room' ? { ...snag, room: again.value } : again.field === 'trade' ? { ...snag, discipline: again.value } : again.value === 'yes' ? { ...snag, urgent: true } : notUrgent;
      }
      const status = p.decision === 'accept' ? ('accepted' as const) : ('rejected' as const);
      await this.commit([
        { kind: 'snag', value: next },
        { kind: 'audit', value: await this.audit(snag.issueKey, v.actorId, `triage_change_${status}`, { field: change.field, value: change.value }) },
      ]);
      await this.store.putMeta(`triageDraft:${snag.issueKey}`, draft.map((d) => (d === change ? { ...d, status, decidedBy: v.actorId, decidedAt: this.now() } : d)));
      return ok({ status });
    });
  }

  // ---------- site walk (Rovo asks, a person answers, QA applies at triage) ----------
  /**
   * Saves a walk's answers and the agent's photo read with trail rows, on any item that is not done. While triage is
   * pending they are QA's triage suggestions; after it they stay on the trail only. Changes no field of the item. Same role rule as raising (QA). A second confirm reports the first save and writes nothing.
   */
  async walkAnswers(caller: Caller, p: Record<string, unknown>): Promise<Result<{ status: 'saved' | 'already-saved'; issueKey: string; suggestion: { trade?: string; urgent: boolean; sameAs?: string }; message: string; link: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona === 'tenant' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'Only the site engineer raises and reviews punch items. Switch to Site engineer.');
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const snag = await this.store.getSnag(key);
      if (!snag) return fail('NOT_FOUND', `${key || 'That'} is not a SmartSnagFix punch item.`);
      const blocked = await this.guard(v, snag);
      if (blocked) return blocked;
      const link = `${await this.deps.jira.siteUrl()}/browse/${key}`;
      // Triage still pending: the walk prefills QA's triage. Already accepted (QA raised it, or QA triaged): trail only.
      const pending = snag.triage === 'pending';
      const reply = (w: Walk, status: 'saved' | 'already-saved') => {
        const suggestion = { ...(w.trade ? { trade: w.trade } : {}), urgent: w.urgent, ...(w.sameAs ? { sameAs: w.sameAs } : {}) };
        const said = status === 'already-saved' ? `Your answers on ${key} were already saved; nothing more was saved.`
          : pending ? `Saved your answers on ${key} as suggestions. The site engineer accepts them at review in SmartSnagFix.`
          : `Saved to ${key}'s trail. The site engineer already accepted it, so the trade and urgency stay as the site engineer set them.`;
        return ok({ status, issueKey: key, suggestion, message: `${w.urgent ? 'Make it safe first. ' : ''}${said}`, link });
      };
      const saved = await this.store.getMeta<WalkSaved>(`walk:${key}`);
      if (saved) return reply(saved, 'already-saved');
      if (DONE_STATES.includes(snag.state)) return fail('INVALID_STATE', `${key} is done. Nothing was saved.`);
      const w = checkWalk(p);
      if ('error' in w) return fail('VALIDATION', `${w.error} Nothing was saved.`);
      if (w.sameAs && (w.sameAs === key || !(await this.store.getSnag(w.sameAs)))) return fail('VALIDATION', `sameAs: ${w.sameAs} is not another SmartSnagFix punch item. Nothing was saved.`);
      // One clock tick apart, so the thread shows the read, each question and the confirm in order.
      const row = async (i: number, action: string, detail: unknown) => {
        const e = await this.audit(key, v.actorId, action, detail);
        const at = new Date(Date.parse(e.at) + i).toISOString();
        return { ...e, at, key: `${key}#${at}#walk${i}` };
      };
      await this.store.putMeta(`walk:${key}`, { ...w, by: v.actorId, at: this.now() } satisfies WalkSaved);
      const rows = [await row(0, 'walk_photo_read', { reason: w.photoRead }), ...(await Promise.all(w.qa.map((x, i) => row(i + 1, 'walk_answer', { question: x.q, reason: x.a })))), await row(w.qa.length + 1, 'walk_confirmed', { trade: w.trade, urgent: w.urgent, sameAs: w.sameAs })];
      await this.store.atomically(rows.map((value) => ({ kind: 'audit' as const, value })));
      return reply(w, 'saved');
    });
  }

  // ---------- tenant view (demo persona; a real portal is post-hackathon) ----------
  private async tenantViewer(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.viewer(caller);
    if (!v || v.persona !== 'tenant' || !v.unitId) return fail('FORBIDDEN_ROLE', 'Switch persona to Owner to see a unit as its owner.');
    return v;
  }

  /** One item as its owner reads it: the status sentence, the plain history, the cover and the photos. No names or costs. */
  private async tenantSnagOf(sn: Snag, unit: Unit, s: Settings, now: string, comebacks: Set<string>): Promise<TenantSnag> {
    const c = (await this.loadChain(sn.issueKey))!;
    const stages = stageStatuses(c);
    const done = stages.filter((x) => x.status === 'verified').length;
    const due = dueFor(externalView(sn), now, s.possessionDate, this.rulesOf(s), s.serviceTargetDays);
    const status = tenantStatus({ state: sn.state, triage: sn.triage, stepsDone: done, stepsTotal: stages.length, due, signedAt: sn.signedAt, triageNote: sn.triageNote, sameAs: sn.duplicateOf }, this.rulesOf(s));
    // Plain-words history built from the chain itself (works for seeded snags too). No names, notes or costs.
    // In the order of the repair, not of the clock: a witnessed step is stamped when the witness signs, which can
    // be after a later step was recorded. A step's date is the day the work was recorded as done.
    const entries: { at: string; text: string; stage: number; seq?: number }[] = [];
    const push = (at: string | undefined, action: string, stage: number, detail?: Record<string, unknown>, stepName?: string, seq?: number) => {
      const text = at ? tenantHistoryWords(action, detail, stepName) : null;
      if (text) entries.push({ at: at!, text, stage, ...(seq === undefined ? {} : { seq }) });
    };
    push(sn.raisedAt, 'raised', TENANT_HISTORY_STAGE.raised, { source: sn.source });
    const audit = await this.store.listAudit(sn.issueKey);
    const triaged = audit.find((a) => a.action === 'triage_accepted' || a.action === 'triage_rejected');
    if (triaged) push(triaged.at, triaged.action, TENANT_HISTORY_STAGE.triage);
    if (c.rca?.status === 'confirmed') push(c.rca.confirmedAt, 'rca_confirmed', TENANT_HISTORY_STAGE.cause);
    if (c.plan?.status === 'approved') push(c.plan.approvedAt, 'plan_approved', TENANT_HISTORY_STAGE.plan);
    stages.forEach((st, i) => {
      if (st.status === 'verified') push(st.record?.recordedAt ?? st.record?.witnessAt, 'stage_verified', TENANT_HISTORY_STAGE.step, undefined, st.step?.name, i);
    });
    if (sn.signedAt) push(sn.signedAt, 'signed', TENANT_HISTORY_STAGE.signed);
    // A step line keeps its real step number (step 5 of 8 reads "5.", not "1." under its date).
    const h = orderTenantHistory(entries).map(({ at, text, stage, seq }) => ({ at, text, ...(stage === TENANT_HISTORY_STAGE.step && seq !== undefined ? { step: seq + 1 } : {}) }));
    return {
      ref: sn.issueKey,
      room: sn.room,
      description: sn.rawText,
      reportedBy: sn.source === 'tenant' ? 'you' : 'inspection',
      reportedAt: sn.raisedAt,
      status,
      dueAt: due.dueAt,
      overdue: due.overdue,
      fixedAt: sn.state === 'closed' || sn.state === 'signed' ? sn.signedAt : undefined,
      // A point on the owner's photo is drawn on the photo (its spot), never as a pin on the plan.
      ...(sn.pinOnPlan === false ? {} : { pinX: sn.pinX, pinY: sn.pinY }),
      ...(sn.pinOnPlan ? { pinOnPlan: true } : {}),
      history: h,
      // The builder's warranty for this kind of work (a bathroom leak is plumbing: systems, 2 years by default), not
      // the 10-year limit to sue, which is the unit-wide liabilityEnds.
      cover: coverFor(String(sn.discipline), sn.raisedAt, unit.handoverDate ?? s.possessionDate, s.warranty),
      // After closing the owner's step is the warranty "Is it fixed?" on each fixed item, not a punch list signature.
      canConfirm: canOwnerConfirm(sn, comebacks),
      // The owner's proof, on every item that has photos: what was reported against the latest repair photo, roles
      // only (no step names). The stored AI check rides along only where "Is it fixed?" is asked.
      ...(await this.ownerBeforeAfter(c, audit, canOwnerConfirm(sn, comebacks))),
      ...(sn.ownerConfirmedAt ? { confirmedAt: sn.ownerConfirmedAt } : {}),
      ...(comebacks.has(sn.issueKey) ? { cameBack: true } : {}),
      // The crew's next visit, when they asked for access (needAccess, the same words the owner got on the portal).
      ...(await this.visitFor(sn).then(({ visit }) => (visit ? { nextVisit: visit.when, ...(visit.at ? { visitAt: visit.at } : {}), ...(visit.reply ? { visitReply: visit.reply } : {}) } : {}))),
    };
  }

  /** The checked work-hours rule (the HOA's, or the city's) the crews keep: the owner's clock band. None when no rule. */
  private async workHours(): Promise<Pick<TenantView, 'workHours'>> {
    const r = (await this.legal.rules().catch(() => undefined))?.rules.find((x) => x.checked && x.hours);
    return r?.hours ? { workHours: { ...r.hours, cite: citeOf(r) } } : {};
  }

  async tenantView(caller: Caller): Promise<Result<TenantView>> {
    return this.safe(async () => {
      const tv = await this.tenantViewer(caller);
      if ('ok' in tv) return tv;
      const unit = await this.store.getUnit(tv.unitId!);
      if (!unit) return fail('NOT_FOUND', 'Unknown unit');
      const s = await this.store.getSettings();
      const now = this.now();
      const snags = (await this.store.listSnags()).filter((x) => x.unitId === unit.unitId).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));
      const comebacks = new Set(snags.map((x) => x.comebackOf).filter((k): k is string => !!k));
      const out: TenantSnag[] = [];
      const jobs = await this.fixers.itemJobs();
      for (const sn of snags) out.push(withFixer(await this.tenantSnagOf(sn, unit, s, now, comebacks), jobs.get(sn.issueKey)));
      const ack = await this.store.getMeta<TenantAck>(`ack:${unit.unitId}`);
      const handover = unit.handoverDate ?? s.possessionDate;
      return ok({
        // In the US the punch list is walked and signed before closing; after closing the owner answers "Is it fixed?".
        ownerStep: handover && now.slice(0, 10) >= handover.slice(0, 10) ? 'warranty' : 'punch_list',
        unit: { unitId: unit.unitId, floor: unit.floor, flat: unit.flat, typeId: unit.typeId, rooms: unit.rooms },
        ...(planRefs(s)[unit.typeId] ? { drawing: { typeId: unit.typeId, at: planRefs(s)[unit.typeId].at, ...(planRefs(s)[unit.typeId].illustration ? { illustration: true } : {}) } } : {}),
        possessionDate: s.possessionDate,
        liabilityEnds: s.possessionDate ? liabilityEnds(s.possessionDate, this.rulesOf(s)) : undefined,
        warranty: (['workmanship', 'systems', 'structural'] as const).map((kind) => {
          const c = coverFor(kind === 'systems' ? 'plumbing' : kind === 'structural' ? 'structural' : 'architectural', now, unit.handoverDate ?? s.possessionDate, s.warranty);
          return { kind, trades: WARRANTY_TRADES[kind], years: c.years, ...(c.ends ? { ends: c.ends } : {}) };
        }),
        fixDays: this.rulesOf(s).dueDays,
        rules: rulesSummary(this.rulesOf(s)),
        snags: out,
        ack,
        ...(await this.workHours()),
      });
    });
  }

  /**
   * "What happens next" for one owner's item (src/core/ownerNext.ts), from fixed rules only: the safety line, the rules
   * pack, the warranty for this kind of work, the work order contractor and the matched procedure's steps. Never throws:
   * the item is already filed, and the next steps are extra. link: the Jira work item, for staff (the app only).
   */
  private async ownerNextOf(sn: Snag, unit: Unit, s: Settings, link?: string): Promise<OwnerNext | undefined> {
    try {
      const discipline = String(sn.discipline);
      // The cached procedures only (no Confluence read on the owner's send); the demo tower's own pages first.
      const demoPages = !s.property ? new Set(Object.values(s.procedurePageIds ?? {})) : undefined;
      const procs = (await this.store.listProcedureCache()).sort((a, b) => Number(!!demoPages?.has(b.pageId)) - Number(!!demoPages?.has(a.pageId)));
      const scored = procs.map((pr) => ({ pr, score: scoreProcedure(sn.rawText, pr, discipline) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
      // No words match: the trade's procedure is what triage would apply, still a rule and never a model.
      const proc = scored[0]?.pr ?? procs.find((pr) => pr.discipline === discipline);
      const wo = (await this.store.listWorkOrders()).find((w) => w.woId === sn.woId);
      return ownerNext({
        ref: sn.issueKey,
        ...(link ? { link } : {}),
        hazard: hazardKind(sn.urgent === true, fixerTradeKey(discipline) ?? '', sn.rawText),
        trade: discipline,
        pack: this.rulesOf(s),
        cover: coverFor(discipline, sn.raisedAt, unit.handoverDate ?? s.possessionDate, s.warranty),
        ...(wo ? { assigned: wo.contractorName } : {}),
        ...(proc ? { procedure: proc } : {}),
      });
    } catch {
      return undefined;
    }
  }

  /**
   * next: the owner's "What happens next" (src/core/ownerNext.ts), from fixed rules only: the safety line, the rules
   * pack, the warranty for this kind of work, the work order contractor and the matched procedure's steps.
   */
  async tenantRaiseSnag(caller: Caller, p: { room: string; description: string; dataUrl?: string; pinX?: number; pinY?: number; urgent?: boolean; /** Where the owner pointed on their photo (0..1). */ photoPin?: { x?: unknown; y?: unknown } }): Promise<Result<{ ref: string; next?: OwnerNext }>> {
    return this.safe(async () => {
      const tv = await this.tenantViewer(caller);
      if ('ok' in tv) return tv;
      const unit = await this.store.getUnit(tv.unitId!);
      if (!unit) return fail('NOT_FOUND', 'Unknown unit');
      if (!unit.rooms.includes(p?.room)) return fail('VALIDATION', 'Pick the room where you see the problem.');
      const raw = String(p.description ?? '').trim();
      if (raw.length < 10 || raw.length > 1000) return fail('VALIDATION', 'Describe the problem in 10 to 1000 characters.');
      let photoKey: string | undefined;
      const tenantSha = p.dataUrl ? await photoSha(p.dataUrl) : undefined;
      if (p.dataUrl && (!tenantSha || p.dataUrl.length > 230_000)) return fail('VALIDATION', 'The photo could not be used. Try a smaller JPEG.');
      const s = await this.store.getSettings();
      if (!s.projectKey) return fail('VALIDATION', 'The site team has not finished setting up SmartSnagFix yet.');
      const discipline = guessDiscipline(raw);
      const wo = findWorkOrder(await this.store.listWorkOrders(), unit, discipline);
      if (!wo) return fail('VALIDATION', 'No contractor covers this unit yet. The site team has been told.');
      const [issueKey] = await this.deps.jira.createIssues(s.projectKey, s.issueTypeName || 'Task', [
        { summary: `[Owner report] ${snagSummary(unitWords(unit, unit.unitId, s.property), p.room, raw)}`, description: `Reported by the homeowner through SmartSnagFix. Needs the site engineer's review.\n\n${snagDescription(unitWords(unit, unit.unitId, s.property), p.room, discipline, wo, raw)}` },
      ]);
      if (p.dataUrl) {
        photoKey = `${issueKey}/${tenantSha!.slice(0, 16)}`;
        await this.store.putPhoto(photoKey, p.dataUrl);
      }
      const now = this.now();
      const snag: Snag = { issueKey, unitId: unit.unitId, room: p.room, discipline, rawText: raw, state: 'raised', raisedBy: tv.actorId, raisedAt: now, woId: wo.woId, source: 'tenant', triage: 'pending', ...(photoKey ? { photoKey } : {}), ...(p.urgent === true ? { urgent: true } : {}) };
      if (typeof p.pinX === 'number') snag.pinX = clamp01(p.pinX);
      if (typeof p.pinY === 'number') snag.pinY = clamp01(p.pinY);
      // A point on the owner's own photo (the report form's ring): a spot on that photo, marked as not on the plan.
      const px = Number(p.photoPin?.x), py = Number(p.photoPin?.y);
      if (photoKey && Number.isFinite(px) && Number.isFinite(py)) Object.assign(snag, { pinX: clamp01(px), pinY: clamp01(py), pinOnPlan: false });
      await this.commit([
        { kind: 'snag', value: snag },
        { kind: 'audit', value: await this.audit(issueKey, tv.actorId, 'raised', { source: 'tenant', unitId: unit.unitId, room: p.room }) },
      ]);
      // No Jira link: the owner has no Jira seat (staff see it on the Owners lens).
      const next = await this.ownerNextOf(snag, unit, s);
      return ok({ ref: issueKey, ...(next ? { next } : {}) });
    });
  }

  async tenantAcknowledge(caller: Caller, p: { name: string; accept: boolean }): Promise<Result<TenantAck>> {
    return this.safe(async () => {
      const tv = await this.tenantViewer(caller);
      if ('ok' in tv) return tv;
      if (p?.accept !== true) return fail('VALIDATION', 'Tick the box to confirm.');
      const name = String(p.name ?? '').trim();
      if (name.length < 2 || name.length > 80) return fail('VALIDATION', 'Type your name as it appears on the sale agreement.');
      const snags = (await this.store.listSnags()).filter((x) => x.unitId === tv.unitId);
      const open = snags.filter((x) => !['signed', 'closed', 'no_defect'].includes(x.state)).map((x) => x.issueKey);
      const ack: TenantAck = { unitId: tv.unitId!, at: this.now(), name, openAtSignOff: open.length, openKeys: open };
      await this.store.putMeta(`ack:${tv.unitId}`, ack);
      return ok(ack);
    });
  }

  // ---------- contractor queue ----------
  async contractorQueue(caller: Caller): Promise<Result<ContractorQueue>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'contractor') return fail('FORBIDDEN_ROLE', 'Switch persona to Contractor to see a queue.');
      const s = await this.store.getSettings();
      const wos = await this.store.listWorkOrders();
      const companies = [...new Set(wos.map((w) => w.contractorName))];
      if (!v.company) return ok({ company: '', companies, items: [] });
      const mine = new Set(wos.filter((w) => w.contractorName === v.company).map((w) => w.woId));
      const now = this.now();
      const items: QueueItem[] = [];
      for (const sn of await this.store.listSnags()) {
        if (!mine.has(sn.woId) || sn.triage === 'pending' || sn.triage === 'rejected') continue;
        const c = (await this.loadChain(sn.issueKey))!;
        const stages = stageStatuses(c);
        const due = dueFor(externalView(sn), now, s.possessionDate, this.rulesOf(s), s.serviceTargetDays);
        const rejected = stages.find((x) => x.status === 'rejected');
        const open = stages.find((x) => x.status === 'open');
        let bucket: QueueItem['bucket'] = 'waiting';
        const wp = stages.find((x) => x.status === 'witness_pending');
        const working = sn.state === 'plan_approved' || sn.state === 'in_progress';
        const claimWait = working && !open && !wp && stages.some((x) => x.status === 'claim_pending');
        let next = working && wp && !open ? `Wait for the site engineer to check step ${wp.seq}` : claimWait ? 'Waiting on the engineer to check your claim' : waitingWords(waitFor(sn, !!c.plan));
        if (['signed', 'closed', 'no_defect'].includes(sn.state)) {
          bucket = 'done';
          next = sn.state === 'no_defect' ? 'No defect' : `Signed ${fmtDate(sn.signedAt, this.rulesOf(s))}`;
        } else if (rejected) {
          bucket = 'redo';
          next = `Redo step ${rejected.seq}: ${rejected.step?.name ?? ''}`;
        } else if (c.rca?.status === 'returned' && sn.state === 'raised') {
          bucket = 'redo';
          next = `The site engineer returned the cause: ${c.rca.returnReason ?? ''}`;
        } else if (sn.state === 'raised' && c.plan) {
          bucket = 'todo';
          next = 'Investigate and record the cause';
        } else if ((sn.state === 'plan_approved' || sn.state === 'in_progress') && open) {
          bucket = 'todo';
          next = `Record step ${open.seq}: ${open.step?.name ?? ''}`;
        } else if (working && wp && !wp.record?.inspection?.frames?.length) {
          // A critical step recorded without its video: the video is the crew's to do.
          bucket = 'todo';
          next = `Record the video of step ${wp.seq}`;
        }
        const citeStep = rejected ?? open;
        items.push({
          issueKey: sn.issueKey,
          unitId: sn.unitId,
          room: sn.room,
          discipline: String(sn.discipline),
          rawText: sn.rawText,
          woId: sn.woId,
          state: sn.state,
          stateLabel: STATE_LABEL[sn.state],
          bucket,
          next,
          dueAt: due.dueAt,
          overdue: due.overdue,
          daysLeft: due.daysLeft,
          stagesDone: stages.filter((x) => x.status === 'verified').length,
          stagesHeld: stages.filter((x) => x.status === 'claim_pending').length,
          stagesTotal: stages.length,
          rail: railOf(stages),
          citation: citeStep?.step && c.procedure ? `${c.procedure.procedureId} v${c.procedure.version}, step ${citeStep.step.stepNo}` : undefined,
          source: sn.source ?? 'qa',
          ...(sn.urgent && bucket !== 'done' ? { urgent: true } : {}),
          ...rowPhoto(sn, stages),
        });
      }
      const order = { redo: 0, todo: 1, waiting: 2, done: 3 } as const;
      // A live hazard is first in the queue, whatever its bucket.
      items.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || order[a.bucket] - order[b.bucket] || (a.bucket === 'done' ? b.dueAt.localeCompare(a.dueAt) : a.dueAt.localeCompare(b.dueAt)));
      return ok({ company: v.company, companies, items });
    });
  }

  // ---------- developer dashboard ----------
  /**
   * Agent activity (a Dashboard tab): the Rovo action calls the Forge entry point recorded, newest first, each with the
   * human step that followed when there is one (a plan approved or sent back, who pays confirmed). Reads the bounded
   * rows, then the punch items they name (at most ACTIVITY_MAX).
   */
  // ---------- the Agents lens (src/core/hops.ts, design-research/agents-page/v2/SPEC.md) ----------
  /** "Paula Nash (QA)" as "Paula Nash": the role is said beside the name. */
  protected plainName(actor: string | undefined, v?: Viewer): string {
    return this.nameOf(actor, v).replace(/\s*\([^)]*\)$/, '');
  }

  /** The site engineer an item waits on: the demo's Paula Nash, else no name (who decides is known once he does). */
  protected async engineerWho(): Promise<HopWho> {
    const s = await this.store.getSettings();
    return s.demoMode && !s.property ? { name: SEED_NAMES[SEED_ACTORS.qa].replace(/\s*\([^)]*\)$/, ''), role: 'site engineer' } : { name: 'The site engineer', role: 'decides' };
  }

  /** Who the item waits on now: the site engineer for a check or a signature, else the crew that owes the next step. */
  private async hopWho(c: Chain): Promise<{ who: HopWho; step?: number }> {
    const pending = stageStatuses(c).find((x) => x.status === 'witness_pending' || x.status === 'claim_pending' || x.status === 'headcount_pending');
    const next = evaluateGate(c, { now: this.now() }).missing.find((m) => m.seq !== undefined)?.seq;
    if (pending || next === undefined) return { who: await this.engineerWho(), ...(pending ? { step: pending.seq } : {}) };
    const company = (await this.store.listWorkOrders()).find((w) => w.woId === c.snag.woId)?.contractorName;
    return { who: { name: company ? `${company} crew` : 'The crew', role: `next is step ${next}` }, step: next };
  }

  /** Adds hops to the item's log and its unit to the lens. Display only: a failure here never fails the work. */
  protected async noteHops(c: Chain, hops: Hop[], head?: { who: HopWho; step?: number }, collapse = false): Promise<void> {
    try {
      const snag = (await this.store.getSnag(c.snag.issueKey)) ?? c.snag;
      const h = head ?? (await this.hopWho({ ...c, snag }));
      await appendHops(this.store, c.snag.issueKey, hops, { unitId: snag.unitId, state: HOP_STATE[statusBucket(snag.state)], ...h }, collapse);
    } catch {
      /* the lens misses one hop */
    }
  }

  /** Janus refused a close: the steps he read and how many are unproven. started: Jira's Done transition or the panel. */
  protected janusHop(c: Chain, g: GateResult, started: Hop['started'], ms?: number): Hop {
    const sts = stageStatuses(c);
    const unproven = new Set(g.missing.flatMap((m) => (m.seq !== undefined ? [m.seq] : [])));
    const total = sts.length;
    const off = sts.filter((x) => unproven.has(x.seq)).length;
    return {
      agent: 'janus', at: this.now(), started, ranOn: started?.kind === 'transition' ? 'validator' : 'forge', ...(ms !== undefined ? { ms } : {}),
      in: { steps: sts.map((x) => ({ no: x.seq, proven: !unproven.has(x.seq) })), ...(c.procedure ? { procedure: `${c.procedure.procedureId}, ${total} steps` } : {}) },
      out: { mark: 'refused', text: off ? `${off} of ${total} steps unproven` : 'Every step proven, not signed' },
    };
  }

  /**
   * Tally's hop: the assignable agent (remote-agent, the Worker) answered on the item in Jira, seen from its reply's
   * fixed words. Its first line (the gate headline) is what Tally said. Display only, like every hop.
   */
  async noteTally(issueKey: string, text: string): Promise<void> {
    const c = await this.loadChain(issueKey).catch(() => undefined);
    if (!c) return;
    const said = text.split('\n').map((l) => l.replace(/\*\*/g, '').trim()).find(Boolean) ?? '';
    await this.noteHops(c, [{ agent: 'tally', at: this.now(), started: { kind: 'tap' }, ranOn: 'worker', out: { text: said } }]);
  }

  /**
   * Penn's hop: a Rovo action call that named an item (src/index.ts out, and the preview's simulated calls). Our action's
   * input and answer only, never what Rovo was asked in chat. One snag read, then the log's own two reads and writes.
   */
  async notePenn(e: ActivityEntry, agent: AgentId = 'penn'): Promise<void> {
    // No hop for a money answer: hops reach every licensed user through the item's Teamwork Graph record.
    if (!e.issueKey || MONEY_ACTIONS.has(e.action)) return;
    try {
      const snag = await this.store.getSnag(e.issueKey);
      if (!snag) return;
      // An item no agent has lit yet keeps the hop in its own log only: working out who it waits on would load the chain.
      const prev = ((await this.store.getMeta<HopUnit[]>(HOPS_INDEX)) ?? []).find((r) => r.issueKey === e.issueKey);
      const head = prev ? { who: prev.who, ...(prev.step ? { step: prev.step } : {}) } : {};
      const hop: Hop = { agent, at: e.at, ranOn: 'forge', ...(e.ms !== undefined && !e.sample ? { ms: e.ms } : {}), in: { params: e.input ?? `action: ${e.action}` }, out: { ...(e.kind === 'ok' ? {} : { mark: 'refused' as const }), text: `${e.action}: ${e.summary}` }, ...(e.sample ? { sample: true } : {}) };
      await appendHops(this.store, e.issueKey, [hop], { unitId: snag.unitId, state: HOP_STATE[statusBucket(snag.state)], ...head });
      // The answer reaches the item's Teamwork Graph record with its next push (a chain write or the daily retry), never
      // here: a graph push in the answer path made every Rovo answer wait seconds.
      if (!e.sample) await this.graph.later(e.issueKey);
    } catch {
      /* the lens misses one hop */
    }
  }

  /** The Agents lens: the units agents touched in the last day, newest first. One storage read. Site team only. */
  async getAgentsLens(caller: Caller): Promise<Result<{ units: HopUnit[] }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'Agents is for the site team.');
      const day = Date.parse(this.now()) - 86_400_000;
      const rows = ((await this.store.getMeta<HopUnit[]>(HOPS_INDEX)) ?? []).filter((r) => Date.parse(r.at) >= day);
      return ok({ units: rows });
    });
  }

  /**
   * The job card for one item: its frames and words, the hops in order and the person who decides, with the one action
   * the title block offers. The chain load and one storage read. Site team only, so Iris's out never reaches a crew.
   */
  async getAgentCard(caller: Caller, p: { issueKey: string }): Promise<Result<AgentCard>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'Agents is for the site team.');
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const [c, hops] = await Promise.all([this.loadChain(key), this.store.getMeta<Hop[]>(hopsKey(key))]);
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const sts = stageStatuses(c);
      const flat = c.snag.unitId.split('-')[2] ?? c.snag.unitId;
      // The step the card is about: one waiting on its video check, else the last step a hop named.
      const named = [...(hops ?? [])].reverse().find((h) => h.agent === 'iris' && h.in?.step)?.in?.step;
      const st = sts.find((x) => x.status === 'witness_pending' && videoIn(x.record?.inspection)) ?? sts.find((x) => named === `Step ${x.seq}`);
      const ins = st?.record?.inspection;
      const iris = [...(hops ?? [])].reverse().find((h) => h.agent === 'iris');
      const { who, step } = await this.hopWho(c);
      const decided = st?.record?.witnessDecision && st.record.witnessBy ? { name: this.plainName(st.record.witnessBy, v), role: 'site engineer', decided: st.record.witnessDecision === 'witnessed' ? ('approved' as const) : ('rejected' as const), ...(st.record.witnessAt ? { at: st.record.witnessAt } : {}) } : undefined;
      const check = st && st.status === 'witness_pending' && videoIn(ins);
      const refused = (hops ?? []).at(-1)?.agent === 'janus' || (hops ?? []).at(-2)?.agent === 'janus' && (hops ?? []).at(-1)?.agent === 'penn';
      const sentence = check ? `Check the step ${st!.seq} video in Unit ${flat}.` : refused ? `Jira will not close ${key}.` : `${step ? `Step ${step} in ` : ''}Unit ${flat} waits on ${who.name}.`;
      return ok({
        issueKey: key, unitId: c.snag.unitId,
        ...(st ? { step: { seq: st.seq, name: st.step?.name ?? '', ...(st.step?.limit ? { limit: limitWords(st.step.limit) } : {}) } } : {}),
        frames: ins?.frames ?? iris?.in?.frames ?? [], ...(ins?.transcript ?? iris?.in?.said ? { transcript: ins?.transcript ?? iris?.in?.said } : {}),
        ...(st?.step?.evidence ? { evidence: st.step.evidence } : {}),
        hops: hops ?? [], decider: decided ?? who, sentence,
        action: check ? { label: `Approve step ${st!.seq}`, resolver: 'witnessStage' } : { label: 'Open punch item', resolver: 'open' },
      });
    });
  }

  /**
   * The demo's sample hops, as Reset leaves them: Janus and Penn on the wow item and the claim item, built by the same
   * code the validator and the Rovo actions use, each marked sample and with no time taken (a sample is never timed).
   */
  private async seedHops(keys: string[]): Promise<void> {
    const s = await this.store.getSettings();
    const pick = (f: (x: SeedSnag) => boolean) => SEED_SNAGS.map((x, i) => (f(x) ? s.seedKeys?.[i] : undefined)).find((k): k is string => !!k && keys.includes(k));
    for (const key of [pick((x) => !!x.wow), pick((x) => !!x.claim)]) {
      const c = key ? await this.loadChain(key) : undefined;
      if (!c) continue;
      const g = evaluateGate(c, { now: this.now() });
      if (g.allowed && (c.snag.state === 'signed' || c.snag.state === 'closed')) continue;
      // A sample: no transition ran and nothing was timed, so neither is drawn.
      const { started: _s, ranOn: _r, ...janus } = { ...this.janusHop(c, g, { kind: 'transition' }), sample: true };
      // As the explain-block action answers it (src/core/activity.ts summarize), from the same gate.
      const penn: Hop = { agent: 'penn', at: this.now(), in: { params: `issueKey: ${key}` }, out: { text: `explain-block: ${g.allowed ? 'Can close: every step is proven' : `Can't close yet: ${g.missing.length} ${g.missing.length === 1 ? 'step' : 'steps'} missing`}` }, sample: true };
      await this.noteHops(c, [janus, penn]);
    }
  }

  async agentActivity(caller: Caller): Promise<Result<{ rows: ActivityRow[]; max: number; totals: ActivityTotals }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'Agent activity is for the site team.');
      const [list, snags] = await Promise.all([listActivity(this.store), this.store.listSnags()]);
      const byKey = new Map(snags.map((sn) => [sn.issueKey, sn]));
      // The plan and payer only for the rows that show them (a proposal's or a who-pays draft's checkpoint).
      const keys = [...new Set(list.flatMap((e) => (e.issueKey ? [e.issueKey] : [])))];
      const wants = (k: string, action: string) => list.some((e) => e.issueKey === k && e.action === action && e.kind === 'ok');
      const items = new Map(await Promise.all(keys.map(async (k) => {
        const [plan, payer] = await Promise.all([wants(k, 'save-proposal') ? this.store.getPlan(k) : undefined, wants(k, 'draft-payer') ? this.store.getPayer(k) : undefined]);
        return [k, { snag: byKey.get(k), plan, payer }] as const;
      })));
      // A row about a key that is no punch item (deleted in Jira, or never brought in) is not shown; Reset and the delete clear them.
      const kept = list.filter((e) => !e.issueKey || !!items.get(e.issueKey)?.snag);
      const totals = activityTotals(kept, (k) => items.get(k)?.snag, lookDiscipline);
      const rows = groupRepeats(kept).map((e): ActivityRow => {
        const it = e.issueKey ? items.get(e.issueKey) : undefined;
        const checkpoint = e.kind !== 'ok' || !it ? undefined : e.action === 'save-proposal' ? planCheckpoint(it.plan, (a) => this.nameOf(a, v)) : e.action === 'draft-payer' ? payerCheckpoint(it.payer, (a) => this.nameOf(a, v)) : undefined;
        return { ...e, byName: e.action === LOOK_ACTION ? 'The photo reader' : this.nameOf(e.by, v), ...(it?.snag ? { unitId: it.snag.unitId } : {}), ...(checkpoint ? { checkpoint } : {}) };
      });
      return ok({ rows, max: ACTIVITY_MAX, totals });
    });
  }

  /**
   * The tower page in one call (KVS reads are billed by size): what whoami, getPlanView, getDashboard,
   * getProcedureChanges, musterToday, agentActivity, contractorScorecard and graphStatus return, each as its own result,
   * run side by side on one store so the items, settings and work orders are read once.
   */
  async getHome(caller: Caller, p: { tower?: string; floor?: number } = {}) {
    const [whoami, plan, dashboard, procedureChanges, muster, activity, scorecards, graph, legal] = await Promise.all([
      this.whoami(caller), this.getPlanView(caller, p), this.getDashboard(caller), this.getProcedureChanges(caller), this.musterToday(caller),
      this.agentActivity(caller), this.contractorScorecard(caller), this.graphStatus(caller),
      // The Rules lens: the developer's site team only (src/service/legalDesk.ts homeLegal).
      this.viewer(caller).then((v) => this.legal.homeLegal(v)).catch(() => undefined),
    ]);
    return ok({ whoami, plan, dashboard, procedureChanges, muster, activity, scorecards, graph, ...(legal ? { legal } : {}) });
  }

  /**
   * The issue panel in one call: the chain, the trail, who it waits for, the materials, and the scorecard of the
   * item's own contractor and trade only (its work orders' stored bill snapshots, not every work order's).
   */
  async getIssuePanel(caller: Caller, p: { issueKey: string }) {
    const issueKey = String(p?.issueKey ?? '').toUpperCase();
    // The scorecard starts with the rest from the stored item's work order (its own role check), and shows only beside a chain.
    const [whoami, chain, trail, waiting, materials, card, legalAll] = await Promise.all([
      this.whoami(caller), this.getSnagChain(caller, { issueKey }), this.getItemTrail(caller, { issueKey }), this.waitingFor(caller, { issueKey }), this.getMaterials(caller, { issueKey }),
      this.store.getSnag(issueKey).then((sn) => (sn?.woId ? this.contractorScorecard(caller, { woId: sn.woId }) : undefined)),
      // Each step's rule line and the procedure's flags; shown only beside a chain the caller may read.
      Promise.all([this.viewer(caller), this.loadChain(issueKey)]).then(([v, c]) => (v && c ? this.legal.panelLegal(c, v) : undefined)).catch(() => undefined),
    ]);
    const scorecards = chain.ok && chain.data.snag.woId ? card : undefined;
    const legal = chain.ok ? legalAll : undefined;
    return ok({ whoami, chain, trail, waiting, materials, ...(scorecards ? { scorecards } : {}), ...(legal ? { legal } : {}) });
  }

  /**
   * The decisions that are not one punch item's (lane H F7), for the waiting strip: crew evidence waiting on QA, pay
   * apps waiting to be certified, fixers waiting to be checked. One list per work order for each, one for the fixers.
   */
  private async deskApprovals(wos: WorkOrder[], s: Settings): Promise<Approval[]> {
    const [fixers, perWo] = await Promise.all([
      this.store.listMeta<Fixer>('fixer:'),
      Promise.all(wos.map(async (w) => ({ w, musters: s.crewMusters !== false ? await this.store.listMusters(w.woId) : [], bills: await this.store.listRunningBills(w.woId) }))),
    ]);
    const out: Approval[] = [];
    for (const { w, musters, bills } of perWo) {
      const waiting = musters.flatMap((m) => (m.evidence ?? []).filter((e) => e.status === 'waiting'));
      if (waiting.length) out.push({ issueKey: '', unitId: '', room: '', role: 'qa', what: `Review crew evidence: ${w.contractorName}`, since: waiting.map((e) => e.at).sort()[0], desk: { go: 'review', icon: 'crew', n: waiting.length } });
      const open = bills.filter((b) => b.status !== 'certified');
      if (open.length) out.push({ issueKey: '', unitId: '', room: '', role: 'approver', what: `Certify the pay app: ${w.contractorName}`, since: open.map((b) => b.importedAt).sort()[0], desk: { go: 'money', icon: 'tag', n: open.length } });
    }
    // shortcut: a fixer row keeps no join time, so this tile counts no days waited; store one on join when it matters.
    const joins = fixers.map((x) => x.value).filter((f) => f.status === 'pending');
    if (joins.length) out.push({ issueKey: '', unitId: '', room: '', role: 'qa', what: `Check the fixers who asked to join`, since: this.now(), desk: { go: 'fixers', icon: 'wrench', n: joins.length } });
    return out;
  }

  async getDashboard(caller: Caller): Promise<Result<Dashboard>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (v && v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The dashboard is the developer view.');
      const s = await this.store.getSettings();
      const [snags, wos, units, review, backs] = await Promise.all([this.store.listSnags(), this.store.listWorkOrders(), this.store.listUnits(), this.store.getMeta<string[]>(KEEPER_REVIEW), this.store.listMeta(HANDBACK)]);
      const handedBack = new Set(backs.map((m) => m.key.slice(HANDBACK.length)));
      const now = this.now();
      const woById = new Map(wos.map((w) => [w.woId, w]));
      const blank = () => ({ open: 0, fixing: 0, verified: 0, overdue: 0, total: 0 });
      const byDiscipline = new Map<string, ReturnType<typeof blank>>(DISCIPLINES.map((d) => [d, blank()]));
      const byContractor = new Map<string, ReturnType<typeof blank>>();
      const stats = { open: 0, fixing: 0, verified: 0, overdue: 0, tenantReports: 0 };
      const approvals: Approval[] = [];
      const overdue: Dashboard['overdue'] = [];
      const flats = new Map<string, Dashboard['flats'][number]>();
      const jobs = await this.fixers.itemJobs();
      // Each item's reads side by side, before the loop below (one after another they cost a round trip per item).
      const pre = new Map(await Promise.all(snags.filter((sn) => sn.triage !== 'rejected').map(async (sn) => {
        const due = dueFor(sn, now, s.possessionDate, this.rulesOf(s), s.serviceTargetDays);
        const verified = statusBucket(sn.state) === 'verified';
        const chain = sn.triage === 'pending' || verified ? undefined : (await this.loadChain(sn.issueKey))!;
        const payer = verified ? await this.store.getPayer(sn.issueKey) : undefined;
        const plan = chain ? chain.plan : due.overdue || payer?.status === 'draft' ? await this.store.getPlan(sn.issueKey) : undefined;
        return [sn.issueKey, { due, chain, payer, plan }] as const;
      })));
      for (const sn of snags) {
        if (sn.triage === 'rejected') continue;
        const bucket = statusBucket(sn.state);
        const { due, chain, payer, plan } = pre.get(sn.issueKey)!;
        const company = woById.get(sn.woId)?.contractorName ?? 'Unassigned';
        const tally = (t: ReturnType<typeof blank>) => {
          t[bucket]++;
          t.total++;
          if (due.overdue) t.overdue++;
        };
        if (!byDiscipline.has(String(sn.discipline))) byDiscipline.set(String(sn.discipline), blank());
        tally(byDiscipline.get(String(sn.discipline))!);
        if (!byContractor.has(company)) byContractor.set(company, blank());
        tally(byContractor.get(company)!);
        stats[bucket]++;
        if (due.overdue) {
          stats.overdue++;
          overdue.push({ issueKey: sn.issueKey, unitId: sn.unitId, room: sn.room, discipline: String(sn.discipline), contractor: company, dueAt: due.dueAt, daysLate: -due.daysLeft, waitingOn: waitFor(sn, !!plan) });
        }
        const f = flats.get(sn.unitId) ?? { unitId: sn.unitId, floor: Number(sn.unitId.split('-')[1]), open: 0, fixing: 0, verified: 0, total: 0 };
        f[bucket]++;
        f.total++;
        flats.set(sn.unitId, f);
        // What is waiting on the developer's people (QA, approver, witness)
        const base: Omit<Approval, 'role' | 'what'> = { issueKey: sn.issueKey, unitId: sn.unitId, room: sn.room, since: sn.raisedAt, source: sn.source ?? 'qa', ...rowPhoto(sn), ...(DONE_STATES.includes(sn.state) ? { proven: true } : {}), ...(sn.source === 'field' ? { phone: true as const } : {}), ...(sn.procedureId && review?.includes(sn.procedureId) ? { review: true as const } : {}) };
        // An outside fixer says they finished: QA looks at their photo beside the owner's (a look, the gate still decides).
        const job = jobs.get(sn.issueKey);
        if (job?.done && bucket !== 'verified' && !job.check) approvals.push({ ...base, role: 'qa', what: `Check the fixer's work: ${job.picked ?? 'the fixer'} says it is done`, since: job.done.at, done: { key: job.done.photoKey, hint: sn.rawText } });
        // QA said it looks done: the normal sign step is next (the gate still decides). A chain_complete item has its own.
        if (job?.done && bucket !== 'verified' && job.check === 'done' && sn.state !== 'chain_complete') approvals.push({ ...base, role: 'qa', what: `Sign and close: ${job.picked ?? 'the fixer'}'s work looks done`, since: job.done.at });
        if (sn.triage === 'pending') {
          stats.tenantReports++;
          approvals.push({ ...base, role: 'qa', what: sn.source === 'field' ? 'Review the phone capture' : 'Review the owner report' });
          continue;
        }
        if (bucket === 'verified') {
          if (payer && payer.status === 'draft') {
            const steps = plan?.stages.filter((x) => !x.removed).length ?? 0;
            // The crew disputes the draft: the approver decides it, with a reason (lane H F7).
            const disputed = payer.dispute && !payer.dispute.decision;
            approvals.push({ ...base, role: 'approver', what: disputed ? 'Decide the who pays dispute' : 'Confirm who pays', since: disputed ? payer.dispute!.at : payer.draftedAt, ...(steps && sn.lane !== 'quick' ? { rail: Array.from({ length: steps }, () => 'done' as const) } : {}) });
          }
          continue;
        }
        const c = chain!;
        const rail = railOf(stageStatuses(c));
        if (rail.length) Object.assign(base, { rail }, rowPhoto(sn, stageStatuses(c)));
        if (sn.state === 'raised' && !c.plan) approvals.push({ ...base, role: 'qa', what: 'Ask Penn for a fix plan' });
        if (sn.state === 'rca_recorded') approvals.push({ ...base, role: 'qa', what: 'Confirm the root cause', since: c.rca?.recordedAt ?? base.since });
        if (sn.state === 'rca_confirmed' && c.plan?.status === 'proposed') approvals.push({ ...base, role: 'approver', what: 'Approve the fix plan', since: c.rca?.confirmedAt ?? base.since });
        for (const st of stageStatuses(c)) {
          // A step sent from the phone app carries the phone mark on its tile.
          const ph = st.record?.channel === 'phone' ? { phone: true as const } : {};
          // The site engineer's turn once the video is in; a visit he chose shows late on the row once its 24 hours ran.
          if (st.status === 'witness_pending' && st.record?.inspection?.frames?.length) approvals.push({ ...base, ...ph, role: 'qa', what: `Check the video of step ${st.seq}: ${st.step?.name ?? ''}${visitClock(st.record.inspection, this.now())?.late ? ', visit late' : ''}`, since: st.record.inspection.sentAt ?? st.record.recordedAt ?? base.since });
          if (st.status === 'headcount_pending') approvals.push({ ...base, ...ph, role: 'qa', what: `Confirm the crew on step ${st.seq}`, since: st.record?.recordedAt ?? base.since });
          if (claimPending(st.record) && st.status !== 'rejected') approvals.push({ ...base, ...ph, role: 'qa', what: `Check the claim on step ${st.seq}`, since: st.record?.recordedAt ?? base.since });
        }
        if (sn.state === 'chain_complete') approvals.push({ ...base, role: 'qa', what: 'Sign and close', since: base.since });
        // The crew's hand-backs and the extra materials asked on a repair (lane H F7): each a decision with the item's photo.
        const back = handBackOf(sn, handedBack.has(sn.issueKey));
        if (back === 'notOurs') approvals.push({ ...base, role: 'qa', what: 'Pick who fixes it: the crew handed it back' });
        if (back === 'access' && !sn.ownerRequestKey) approvals.push({ ...base, role: 'qa', what: 'Arrange access: the crew needs to get in' });
        const extra = (sn.materialsRequest?.extras ?? []).filter((e) => ['waiting', 'waiting_second'].includes(approvalStatus(e.approval)));
        if (extra.length) approvals.push({ ...base, role: 'approver', what: `Approve the extra materials${extra.length > 1 ? ` (${extra.length} asks)` : ''}`, since: extra[0].at });
      }
      const desk = await this.deskApprovals(wos, s);
      approvals.sort((a, b) => a.since.localeCompare(b.since));
      overdue.sort((a, b) => b.daysLate - a.daysLate);
      const flatList = [...flats.values()].sort((a, b) => b.open + b.fixing - (a.open + a.fixing) || a.unitId.localeCompare(b.unitId));
      // A person-facing name for each unit ("Unit 201", "Building B, Unit 304"), so no stored id with a made-up tower
      // letter reaches the screen. The demo tower keeps "Unit 1901".
      const unitById = new Map(units.map((u) => [u.unitId, u]));
      // Two listings instead of two reads per unit (KVS reads are billed by size; a missing key costs 1 KB each).
      const [acks, reports] = await Promise.all([this.store.listMeta<TenantAck>('ack:'), this.store.listMeta<{ url: string; title: string; at: string }>('flatreport:')]);
      const ackOf = new Map(acks.map((x) => [x.key.slice('ack:'.length), x.value]));
      const reportOf = new Map(reports.map((x) => [x.key.slice('flatreport:'.length), x.value]));
      for (const f of flatList) {
        const u = unitById.get(f.unitId);
        f.label = unitWords(u, f.unitId, s.property);
        f.ack = ackOf.get(f.unitId);
        f.report = reportOf.get(f.unitId);
      }
      return ok({
        projectName: s.property?.name ?? 'Skyline',
        tower: 'A',
        // Homes only: the common areas are a place to pin a punch item, not a unit.
        flatsTotal: units.filter((u) => u.typeId !== 'common').length,
        possessionDate: s.possessionDate,
        liabilityEnds: s.possessionDate ? liabilityEnds(s.possessionDate, this.rulesOf(s)) : undefined,
        fixDays: this.rulesOf(s).dueDays,
        rules: rulesSummary(this.rulesOf(s)),
        stats,
        byDiscipline: [...byDiscipline].map(([key, t]) => ({ key, ...t })),
        byContractor: [...byContractor].map(([key, t]) => ({ key, ...t })).sort((a, b) => b.open + b.fixing - (a.open + a.fixing)),
        approvals,
        ...(desk.length ? { desk } : {}),
        overdue,
        flats: flatList,
      });
    });
  }

  async createFlatReport(caller: Caller, p: { unitId: string; spaceKey?: string }): Promise<Result<{ pageId: string; url: string; title: string }>> {
    return this.safe(async () => {
      const v = await this.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'Unit handover records are created from the developer view.');
      const unit = await this.store.getUnit(String(p?.unitId));
      if (!unit) return fail('NOT_FOUND', 'Unknown unit');
      const s = await this.store.getSettings();
      const spaceKey = p.spaceKey || s.spaceKey;
      if (!spaceKey) return fail('VALIDATION', 'Set a Confluence space key on the setup page.');
      const now = this.now();
      const label = unitWords(unit, unit.unitId, s.property);
      const rows: FlatReportRow[] = [];
      for (const sn of (await this.store.listSnags()).filter((x) => x.unitId === unit.unitId).sort((a, b) => a.raisedAt.localeCompare(b.raisedAt))) {
        const c = (await this.loadChain(sn.issueKey))!;
        const stages = stageStatuses(c);
        const due = dueFor(sn, now, s.possessionDate, this.rulesOf(s), s.serviceTargetDays);
        const st = tenantStatus({ state: sn.state, triage: sn.triage, stepsDone: stages.filter((x) => x.status === 'verified').length, stepsTotal: stages.length, due, signedAt: sn.signedAt, triageNote: sn.triageNote, sameAs: sn.duplicateOf }, this.rulesOf(s));
        const snagPage = sn.state === 'closed' ? await this.findRecordPage(spaceKey, sn, label).catch(() => undefined) : undefined;
        rows.push({
          issueKey: sn.issueKey, room: sn.room, discipline: tradeName(String(sn.discipline)), rawText: sn.rawText, source: sn.source ?? 'qa', status: st.label, raisedAt: sn.raisedAt, dueAt: due.dueAt, overdue: due.overdue,
          procedureId: c.plan?.procedureId, stepsVerified: stages.filter((x) => x.status === 'verified').length, stepsTotal: stages.length,
          signedBy: sn.signedBy ? this.nameOf(sn.signedBy, v) : undefined, signedAt: sn.signedAt, snagReportUrl: snagPage?.url,
        });
      }
      const ack = await this.store.getMeta<TenantAck>(`ack:${unit.unitId}`);
      const body = buildFlatReport({ unitId: unit.unitId, label, generatedAt: now, possessionDate: s.possessionDate, liabilityEnds: s.possessionDate ? liabilityEnds(s.possessionDate, this.rulesOf(s)) : undefined, rows, ack, rules: this.rulesOf(s) });
      // The site's date: a record made on a Texas evening is dated that evening, not tomorrow in UTC.
      const base = `${label} handover record, ${siteDay(now, this.rulesOf(s).timeZone)}`;
      let res: { pageId: string; url: string; title: string } | { conflict: true } = { conflict: true };
      for (let n = 1; n <= 20 && 'conflict' in res; n++) res = await this.deps.confluence.createPage(spaceKey, n === 1 ? base : `${base} (${n})`, body, 'punchwalk-handover');
      if ('conflict' in res) return fail('CONFLICT', 'Too many handover records for this unit today.');
      await this.store.putMeta(`flatreport:${unit.unitId}`, { url: res.url, title: res.title, at: now });
      return ok(res);
    });
  }

  // ---------- setup and seed ----------
  /** Setup's role strip: the admin first, then everyone with a role, named. A name that does not resolve keeps its id. */
  private async rolePeople(me: string, s: Settings): Promise<RolePerson[]> {
    const map = s.roleMap ?? {};
    const ids = [me, ...Object.keys(map).filter((id) => id !== me)];
    const names = (await this.deps.people?.names(ids).catch(() => undefined)) ?? {};
    return ids.map((id) => ({ accountId: id, name: names[id] ?? id, ...(map[id] ? { role: map[id] } : {}), ...(id === me ? { you: true as const } : {}) }));
  }

  async getSetup(caller: Caller): Promise<Result<{ settings: Settings; checks: { id: string; label: string; ok: boolean; hint: string }[]; demoTools: boolean; demoToolsAllowed: boolean; items: number; demoItems: number; people: RolePerson[] }>> {
    return this.safe(async () => {
      // The admin check and the settings read together; nothing is shown before the check passes.
      const [denied, s0] = await Promise.all([this.requireAdmin(caller), this.store.getSettings()]);
      if (denied) return denied;
      // A local rules draft whose Confluence page was deleted is no longer waiting: drop it, so nothing offers it.
      let s = s0;
      if (s.rulesDraft && (await this.deps.confluence.getPage(s.rulesDraft.pageId).catch(() => ({}))) === undefined) {
        s = { ...s, rulesDraft: undefined };
        await this.store.putSettings(s);
      }
      // The project, the space, the procedures and the demo checked side by side (one round trip, not four).
      const admin = this.deps.jiraAdmin;
      const [project, space, procs, snags, gated] = await Promise.all([
        s.projectKey ? this.deps.jira.checkProject(s.projectKey).catch(() => ({ ok: false, issueTypes: [] as string[] })) : { ok: false, issueTypes: [] as string[] },
        s.spaceKey ? this.deps.confluence.spaceId(s.spaceKey).then((id) => !!id, () => false) : false,
        this.store.listProcedureCache(),
        this.store.listSnags(),
        // The gate on Jira's own Done: the project uses the scheme setup attaches (the validator on every Done).
        s.projectKey && admin ? admin.project(s.projectKey).then((pr) => (pr ? admin.schemeName(pr.id) : undefined)).then((n) => n === `${s.projectKey}: SmartSnagFix gated`, () => false) : false,
      ]);
      // Ready only when every demo item has its fix chain: issues alone are not a demo.
      const unfinished = await this.demoUnfinished(s, snags);
      const checks: { id: string; label: string; ok: boolean; hint: string }[] = [];
      checks.push({ id: 'project', label: 'Jira project', ok: project.ok, hint: project.ok ? `${s.projectKey} found` : 'Create a company-managed Jira project (key HL) and enter its key.' });
      checks.push({ id: 'company', label: 'Company-managed (validator)', ok: (project as { style?: string }).style === 'classic', hint: (project as { style?: string }).style === 'classic' ? 'Validator can be attached to the Done transition.' : 'Team-managed projects cannot use the validator. The panel still blocks Done.' });
      checks.push({ id: 'issuetype', label: 'Issue type', ok: project.issueTypes.includes(s.issueTypeName || 'Task'), hint: `Punch items use the ${s.issueTypeName || 'Task'} work type.` });
      checks.push({ id: 'space', label: 'Confluence space', ok: space, hint: space ? `Procedures and handover records go to the ${s.spaceKey} space.` : 'Install SmartSnagFix in Confluence too and enter a space key you can write to.' });
      checks.push({ id: 'validator', label: 'Validator attached', ok: gated, hint: gated ? "Jira's own Done runs the repair steps check." : 'Run setup again to attach the validator to every transition into Done (the panel blocks Done either way).' });
      checks.push({ id: 'portal', label: 'Contractor portal', ok: !!s.portal, hint: s.portal ? `Crews and owners use the ${s.portal.projectKey} portal${s.portal.ownerRequestTypeId ? ', with owner reports' : ''}.` : 'Run setup again with Jira Service Management on the site, or crews need a licensed Jira seat.' });
      checks.push({ id: 'procedures', label: 'Procedures', ok: procs.length >= 2, hint: `${procs.length} procedure pages cached (MS-WP-03, MS-EL-02 after seeding).` });
      checks.push({ id: 'seed', label: 'Skyline', ok: !!s.seededAt && !unfinished, hint: unfinished ? `Not finished: ${UNFINISHED_HINT}` : s.seededAt ? `Loaded ${fmtDate(s.seededAt, this.rulesOf(s))}. The refused punch item is ${s.wowIssueKey}.` : 'Press Set up Skyline.' });
      // Per site (Settings.demoTools, set in Setup); the environment variable can only switch it off everywhere.
      const allowed = this.deps.demoTools !== false;
      // items: the punch items here now (after deletes in Jira), the same items the tower and Teamwork Graph count.
      // demoItems: the demo's own items among them, what Reset the demo puts back.
      const here = new Set(snags.map((x) => x.issueKey));
      return ok({ settings: s, checks, demoTools: allowed && s.demoTools === true, demoToolsAllowed: allowed, items: snags.length, demoItems: (s.seedKeys ?? []).filter((k) => here.has(k)).length, people: await this.rolePeople(caller.accountId, s) });
    });
  }

  async saveSetup(caller: Caller, p: Partial<Settings>): Promise<Result<Settings>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      const next: Settings = { ...s };
      if (p.projectKey !== undefined) {
        if (!/^[A-Z][A-Z0-9]{1,9}$/.test(String(p.projectKey))) return fail('VALIDATION', 'Project key looks wrong (for example HL).');
        next.projectKey = String(p.projectKey);
      }
      if (p.spaceKey !== undefined) {
        const sk = String(p.spaceKey).trim();
        if (sk && !/^[A-Za-z0-9~]{1,255}$/.test(sk)) return fail('VALIDATION', 'Space key looks wrong (letters and numbers, for example DD).');
        next.spaceKey = sk || undefined;
      }
      if (p.issueTypeName !== undefined) next.issueTypeName = String(p.issueTypeName).trim() || 'Task';
      if (p.demoMode !== undefined) next.demoMode = !!p.demoMode;
      if (p.demoTools !== undefined) next.demoTools = p.demoTools === true;
      if (p.roleMap !== undefined && typeof p.roleMap === 'object') next.roleMap = readRoleMap(p.roleMap);
      // With demo mode off only the role map lets anyone in: the admin who switches it off keeps a way back.
      if (next.demoMode === false && (s.demoMode !== false || p.roleMap !== undefined) && !next.roleMap?.[caller.accountId]) return fail('VALIDATION', 'Give yourself a role under People first, or nobody can open SmartSnagFix.');
      if (p.rulesPack !== undefined) {
        if (!(String(p.rulesPack) in RULES)) return fail('VALIDATION', `Rules must be one of ${Object.keys(RULES).join(', ')}.`);
        next.rulesPack = String(p.rulesPack);
      }
      if (p.warranty !== undefined) {
        const w = p.warranty as Record<string, unknown>;
        const ok3 = ['workmanship', 'systems', 'structural'].every((k) => Number.isInteger(Number(w?.[k])) && Number(w[k]) >= 0 && Number(w[k]) <= 30);
        if (!ok3) return fail('VALIDATION', 'Warranty years must be 0 to 30.');
        next.warranty = { workmanship: Number(w.workmanship), systems: Number(w.systems), structural: Number(w.structural) };
      }
      if (p.serviceTargetDays !== undefined) {
        const n = Math.floor(Number(p.serviceTargetDays));
        if (!(n >= 1 && n <= 365)) return fail('VALIDATION', 'Service target must be 1 to 365 days.');
        next.serviceTargetDays = n;
      }
      if (p.defectAllowancePct !== undefined) {
        const n = Number(p.defectAllowancePct);
        if (!(Number.isFinite(n) && n >= 0 && n <= MAX_DEFECT_ALLOWANCE_PCT)) return fail('VALIDATION', `Defect allowance must be 0 to ${MAX_DEFECT_ALLOWANCE_PCT} percent.`);
        next.defectAllowancePct = Number(n.toFixed(1));
      }
      if (p.engineerAreas !== undefined) {
        const list = Array.isArray(p.engineerAreas) ? p.engineerAreas : null;
        const okArea = (a: { accountId?: unknown; floorFrom?: unknown; floorTo?: unknown }) => typeof a?.accountId === 'string' && !!a.accountId.trim() && Number.isInteger(a.floorFrom) && Number.isInteger(a.floorTo) && (a.floorFrom as number) >= 0 && (a.floorFrom as number) <= (a.floorTo as number) && (a.floorTo as number) <= 300;
        if (!list || list.length > 50 || !list.every(okArea)) return fail('VALIDATION', 'Each site engineer needs an account and a floor range, like floors 1 to 10.');
        next.engineerAreas = list.map((a) => ({ accountId: a.accountId.trim(), floorFrom: a.floorFrom, floorTo: a.floorTo }));
      }
      if (p.possessionDate !== undefined) {
        const d = new Date(String(p.possessionDate));
        if (Number.isNaN(d.getTime())) return fail('VALIDATION', 'Closing date looks wrong (for example 2026-10-07).');
        next.possessionDate = d.toISOString();
      }
      if (p.companyMap !== undefined) {
        if (!p.companyMap || typeof p.companyMap !== 'object') return fail('VALIDATION', 'Company map must be accountId to company name.');
        const known = new Set((await this.store.listWorkOrders()).map((w) => w.contractorName));
        const map: Record<string, string> = {};
        for (const [id, co] of Object.entries(p.companyMap)) {
          const c = String(co).trim();
          if (!id.trim() || !c) continue;
          if (known.size && !known.has(c)) return fail('VALIDATION', `No work order is assigned to "${c}". Use the contractor name exactly as on the work order.`);
          map[id.trim()] = c;
        }
        next.companyMap = map;
      }
      await this.store.putSettings(next);
      return ok(next);
    });
  }

  /**
   * One button for judges: creates what is missing (HL project, procedures space), puts our validator on every
   * transition into Done through a workflow scheme, saves settings and loads DemoDev. Admin only. This is the only
   * place the Jira configuration port is used. Each step reports what it did; a failed step says how to do it by hand.
   * phase: run one part only and say which part comes next. The page calls the parts one after another, each well inside
   * Forge's 25 s (a fresh site's project, space, portal and 27 issues in one call are not). Every part is safe to run again.
   */
  async setupDemoDev(caller: Caller, p: { projectKey?: string; spaceKey?: string; withDemo?: boolean; deferChains?: boolean; phase?: SetupPhase } = {}): Promise<Result<{ steps: SetupStep[]; wowIssueKey?: string; chainsPending?: boolean; addFrom?: number; next?: SetupPhase; progress?: { done: number; total: number } }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      const admin = this.deps.jiraAdmin;
      if (!admin) return fail('INTERNAL', 'Setup is not available here.');
      const key = String(p.projectKey || 'HL').toUpperCase();
      // The same workspace serves the demo and a builder's own property (withDemo: false skips the DemoDev data).
      const withDemo = p.withDemo !== false;
      const s0 = await this.store.getSettings();
      // A property gets a Confluence space of its own, never the demo's: chosen once, kept on the property.
      const space = withDemo ? String(p.spaceKey || s0.parkedDemo?.spaceKey || 'DD') : String(p.spaceKey || s0.property?.spaceKey || (await this.propertySpaceKey(s0.property?.name ?? '')));
      if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key) || !/^[A-Za-z0-9~]{1,255}$/.test(space)) return fail('VALIDATION', 'Project or space key looks wrong.');
      const name = withDemo ? 'Skyline' : (s0.property?.name ?? 'SmartSnagFix');
      const phases: SetupPhase[] = withDemo ? ['project', 'space', 'workflow', 'portal', 'data', 'issues', 'book', 'phone'] : ['project', 'space', 'workflow', 'portal', 'phone'];
      if (p.phase !== undefined && !phases.includes(p.phase)) return fail('VALIDATION', `phase must be one of ${phases.join(', ')}.`);
      const steps: SetupStep[] = [];
      const step = async (label: string, fn: () => Promise<string>, manual: string) => {
        try {
          steps.push({ label, ok: true, detail: await fn() });
        } catch (e) {
          steps.push({ label, ok: false, detail: `${e instanceof Error ? e.message : String(e)}. ${manual}` });
        }
      };
      let project: { id: string; issueTypes: { id: string; name: string }[] } | undefined;
      const out: { chainsPending?: boolean; addFrom?: number; progress?: { done: number; total: number }; again?: boolean } = {};
      const run: Record<SetupPhase, () => Promise<void>> = {
        // Say where things live on this site: punch items are issues in this Jira project, procedures and records are
        // pages in this Confluence space. Nothing is kept only in the browser.
        project: () =>
          step('Jira project', async () => {
            project = await admin.project(key);
            if (project) return `Punch items are issues in the Jira project ${key}, which was already here`;
            await admin.createProject(key, `${name} punch list`.slice(0, 80), caller.accountId);
            project = await admin.project(key);
            if (!project) throw new Error('created, but not readable yet');
            return `Punch items are issues in the new Jira project ${key} (${name} punch list)`;
          }, `Create a company-managed project with key ${key}.`),
        space: async () => {
          // Saved before the space is made, so a retry after a stop part way uses the same key, never a second space.
          const cur = await this.store.getSettings();
          await this.store.putSettings({ ...cur, projectKey: key, spaceKey: space, demoMode: cur.demoMode ?? true, ...(cur.property && !withDemo ? { property: { ...cur.property, spaceKey: space } } : {}) });
          await step('Confluence space', async () => {
            if (await this.deps.confluence.spaceId(space)) return `Procedures and handover records are pages in the Confluence space ${space}, which was already here`;
            await this.deps.confluence.createSpace(space, name.slice(0, 200));
            return `Procedures and handover records are pages in the new Confluence space ${space}`;
          }, `Create a Confluence space with key ${space} and install SmartSnagFix in Confluence.`);
        },
        workflow: () =>
          step('Validator on Done', async () => {
            project ??= await admin.project(key);
            if (!project) throw new Error('no project');
            const scheme = `${key}: SmartSnagFix gated`;
            if ((await admin.schemeName(project.id)) === scheme) return 'already attached';
            const type = project.issueTypes.find((t) => t.name === (s0.issueTypeName || 'Task')) ?? project.issueTypes[0];
            const rule = type && (await admin.validatorRuleId(project.id, type.id));
            if (!rule) throw new Error('Jira does not list the SmartSnagFix validator for this project yet');
            const statuses = await admin.statuses(key, type.name);
            const id = await admin.ensureGatedScheme(scheme, `SmartSnagFix punch item workflow (${key})`, statuses, rule);
            await admin.switchScheme(project.id, id);
            return 'attached to every transition into Done';
          }, 'Add the validator "Fix chain complete and signed" to the Done transition of the project workflow (the panel blocks Done either way).'),
        portal: () =>
          step('Contractor portal', async () => {
            const portal = await admin.ensurePortal('DCP', withDemo ? 'Skyline Contractor Portal' : `${name} portal`.slice(0, 80), caller.accountId);
            if (!portal) return 'no Jira Service Management on this site: contractors need a licensed Jira seat';
            const cur = await this.store.getSettings();
            await this.store.putSettings({ ...cur, portal });
            // The public page's "Report to your builder" and "Join as a fixer" links follow the portal (never throws).
            await this.fixers.pushDirectory();
            return portal.ownerRequestTypeId ? `${portal.projectKey} ready, with "Report a problem in my home" for owners` : `${portal.projectKey} ready. For owner reports, add a request type named "Report a problem in my home" in the portal settings, then run this again`;
          }, 'Create a Jira Service Management project with key DCP, or skip it: contractors then use a licensed seat.')
            // Who may read money status (Rovo and, when on, Teamwork Graph): members of this Jira group.
            .then(() => step('Billing group', async () => {
              if (!(await admin.ensureGroup(BILLING_GROUP))) throw new Error('Jira did not create it');
              return `Money status is for the Jira group ${BILLING_GROUP}; a site admin adds the billing people to it`;
            }, `A site admin creates the Jira group ${BILLING_GROUP} and adds the billing people.`)),
        data: async () => {
          // In parts, a fresh demo's issues come in their own calls (phase issues), a batch each.
          const seeded = await this.seedDemo(caller, { deferChains: !!p.deferChains || !!p.phase, ...(p.phase ? { issueBatch: 0 } : {}) });
          if (seeded.ok && seeded.data.issuesPending) return;
          steps.push({ label: 'Skyline', ok: seeded.ok, detail: seeded.ok ? (seeded.data.added ? `added ${seeded.data.added} new Skyline ${seeded.data.added === 1 ? 'item' : 'items'}` : seeded.data.alreadySeeded ? 'already loaded' : `${seeded.data.snags} punch items loaded`) : seeded.error.message });
          if (seeded.ok && seeded.data.chainsPending) Object.assign(out, { chainsPending: true, ...(seeded.data.addFrom ? { addFrom: seeded.data.addFrom } : {}) });
          if (seeded.ok && !p.phase) await run.book();
        },
        issues: async () => {
          const made = await this.seedIssueStep(SEED_ISSUE_BATCH);
          if (!made) return;
          out.progress = { done: made.done, total: SEED_SNAGS.length };
          if (made.done < SEED_SNAGS.length) return void (out.again = true);
          steps.push({ label: 'Skyline', ok: true, detail: `${SEED_SNAGS.length} punch items loaded` });
          out.chainsPending = true;
        },
        // The demo's property book (Tower A, its unit types and rooms), so Rovo answers rooms with a cited page.
        book: async () => {
          if (!(await this.store.getSettings()).seededAt) return;
          await step('Property book', async () => {
            const b = await new PropertyBook(this.deps).writeDemoBook(caller);
            if (!b.ok) throw new Error(b.error.message);
            return `${b.data.pages.length} pages in ${space}: the tower, its unit types and their rooms`;
          }, 'Run setup again to write it.');
        },
        phone: async () => {
          // Items deleted in Jira before SmartSnagFix listened for deletes are forgotten here (the last part of every setup).
          const removed = await this.sweepDeleted();
          if (removed) steps.push({ label: 'Deleted in Jira', ok: true, detail: removedWords(removed) });
          await step('Phone app units', async () => `${(await this.publishUnits()).chunks} list(s) published on ${key}`, 'The Android app falls back to its built-in Skyline list.');
        },
      };
      let next: SetupPhase | undefined;
      if (p.phase) {
        await run[p.phase]();
        next = out.again ? p.phase : phases[phases.indexOf(p.phase) + 1];
      } else for (const ph of phases.filter((x) => x !== 'issues' && x !== 'book')) await run[ph]();
      const s = await this.store.getSettings();
      return ok({ steps, wowIssueKey: s.wowIssueKey, ...(out.chainsPending ? { chainsPending: true, ...(out.addFrom ? { addFrom: out.addFrom } : {}) } : {}), ...(out.progress ? { progress: out.progress } : {}), ...(next ? { next } : {}) });
    });
  }

  /** A demo load that stopped part way: issues being made, or demo issues with no fix chain yet. */
  private async demoUnfinished(s: Settings, snags?: Snag[]): Promise<boolean> {
    if (s.property) return false;
    if (s.seedDraft) return true;
    if (!s.seededAt || !s.seedKeys?.length) return false;
    const have = new Set((snags ?? (await this.store.listSnags())).map((x) => x.issueKey));
    const absent = s.seedKeys.filter((k) => !have.has(k));
    if (!absent.length) return false;
    const gone = new Set((await this.store.getMeta<string[]>(JIRA_DELETED)) ?? []);
    return absent.some((k) => !gone.has(k));
  }

  /**
   * A new Confluence space key for a property: its words' first letters (Cedar Row Lofts: CRL), or the first letters of a
   * one-word name, then a number when that key is taken on the site. Letters and digits only, as Confluence keys allow.
   */
  private async propertySpaceKey(name: string): Promise<string> {
    const words = name.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => /^[A-Z]/.test(w));
    const base = (words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '')).slice(0, 6) || 'SSF';
    for (let n = 1; n <= 9; n++) {
      const k = n === 1 ? base : `${base}${n}`;
      if (k !== 'DD' && !(await this.deps.confluence.spaceId(k).catch(() => undefined))) return k;
    }
    return `${base.slice(0, 6)}${Date.parse(this.now()) % 1000}`;
  }

  /**
   * A fresh demo's Jira issues, a batch per call. Which seed items are being created is saved before Jira is asked, so a
   * call that stopped part way is picked up by the next one: issues Jira already made are found by their summary and
   * adopted, never created twice. Undefined when there is nothing to create (the demo is loaded or a property is set up).
   */
  private async seedIssueStep(count: number): Promise<{ done: number } | undefined> {
    const s = await this.store.getSettings();
    if (s.seededAt || s.property || !s.projectKey) return undefined;
    const keys = [...(s.seedDraft?.keys ?? [])];
    const texts = SEED_SNAGS.map((sn) => seedIssueText(sn, findWorkOrder(WORK_ORDERS, unitOf(sn.unitId), sn.discipline)!));
    if (s.seedDraft?.creating?.length) {
      const found = await this.deps.jira.findIssuesBySummary(s.projectKey, s.seedDraft.creating.map((i) => texts[i].summary));
      for (const i of s.seedDraft.creating) if (found[texts[i].summary]) keys[i] = found[texts[i].summary];
      // Jira search can lag behind a create: within a minute and a half of asking, an item not found yet is waited for,
      // never made again (the press after that finds it). The page says to try again in a minute.
      const lagging = s.seedDraft.creating.some((i) => !keys[i]);
      if (lagging && s.seedDraft.at && Date.parse(this.now()) - Date.parse(s.seedDraft.at) < SEARCH_LAG_MS) {
        await this.store.putSettings({ ...s, seedDraft: { ...s.seedDraft, keys } });
        throw new Error('Jira search has not caught up with the punch items it just made');
      }
    }
    const missing = SEED_SNAGS.map((_, i) => i).filter((i) => !keys[i]).slice(0, count);
    if (missing.length) {
      await this.store.putSettings({ ...s, seedDraft: { keys, creating: missing, at: this.now() } });
      const made = await this.deps.jira.createIssues(s.projectKey, s.issueTypeName || 'Task', missing.map((i) => texts[i]));
      missing.forEach((i, j) => (keys[i] = made[j]));
    }
    const done = SEED_SNAGS.filter((_, i) => keys[i]).length;
    const cur = await this.store.getSettings();
    if (done < SEED_SNAGS.length) {
      await this.store.putSettings({ ...cur, seedDraft: { keys } });
      return { done };
    }
    const nowMs = Date.parse(this.now());
    await this.store.putSettings({ ...cur, seedDraft: undefined, seededAt: this.now(), wowIssueKey: keys[SEED_SNAGS.findIndex((sn) => sn.wow)], seedKeys: keys, possessionDate: cur.possessionDate ?? new Date(nowMs - 90 * 24 * HOUR).toISOString() });
    return { done };
  }

  /**
   * Puts the seeded punch items back to their starting state (stages, causes, plans, who pays, audit) and rewrites
   * the procedure pages, so a judge or a recording can start over. Items people added stay. Admin only.
   */
  async resetDemo(caller: Caller, p: { from?: number; count?: number; add?: boolean } = {}): Promise<Result<{ reset: number; wowIssueKey?: string; next?: number; total: number; done: number; removedDeleted?: number }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (!s.seededAt) return fail('INVALID_STATE', 'Set up Skyline first.');
      // Older installs did not store seed keys: the seed created its items in order, raised by the seed QA.
      const keys = s.seedKeys ?? (await this.store.listSnags()).filter((x) => x.raisedBy === SEED_ACTORS.qa).map((x) => x.issueKey).sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));
      if (keys.length !== SEED_SNAGS.length) return fail('INVALID_STATE', `Found ${keys.length} seeded items, expected ${SEED_SNAGS.length}. Set up Skyline on a fresh project instead.`);
      // Forge calls stop at 25 s, so the page resets in batches of count items. The first batch also puts the pages back,
      // so it builds only 2 items; the bills and the property book get a call of their own after the last items.
      const batched = p?.count !== undefined;
      const here0 = () => this.store.getMeta<string[]>(JIRA_DELETED).then((g) => keys.filter((k) => !(g ?? []).includes(k)).length);
      // Two calls of their own after the last batch, as Confluence is slow: the page refresh (keys.length + 1, as many
      // calls as its time budget needs), then the keeper (keys.length + 2), so the keeper reads the refreshed pages.
      if (Number(p?.from ?? 0) === keys.length + 1) {
        const all = await this.refreshPages(s, batched ? (this.deps.itemBudgetMs ?? 8_000) : undefined);
        const n = await here0();
        return ok({ reset: 0, wowIssueKey: s.wowIssueKey, total: n, done: n, next: all ? keys.length + 2 : keys.length + 1 });
      }
      if (Number(p?.from ?? 0) > keys.length) {
        await this.keepProcedures().catch((e) => console.warn(`keeper after reset: ${String(e).slice(0, 200)}`));
        // The home's Procedures lozenge reads the keeper's verdict just made.
        if (s.spaceKey && !s.property) await this.refreshHome(s.spaceKey).catch((e) => console.warn(`home after keeper: ${String(e).slice(0, 200)}`));
        const n = await here0();
        return ok({ reset: 0, wowIssueKey: s.wowIssueKey, total: n, done: n });
      }
      const clock = this.deps.clockMs ?? Date.now;
      const started = clock();
      const from = Math.max(0, Math.floor(Number(p?.from ?? 0)));
      const count = batched ? Math.max(1, Math.floor(Number(p.count))) : keys.length;
      // add: build only seeded items that have no chain yet (new in the seed since this site loaded it); touch nothing else.
      const add = !!p?.add;
      const first = from === 0 && !add;
      const upTo = Math.min(keys.length, from + (first && batched ? Math.min(count, 2) : count));
      const finish = !add && upTo >= keys.length && (!batched || from >= keys.length);
      // Procedure pages back to the current text (and the cache with them).
      // Work orders back to the demo's too, rates included (a site seeded before rates existed has none).
      if (first) await this.store.putWorkOrders(WORK_ORDERS);
      // The BOQ rides on the work orders; its two-part RA-2 goes back with them, in the first batch.
      // Its snapshots are computed once, when the last batch seeds the bills.
      if (first) await this.seedBoqBill(false, false);
      // The sample site store goes back to its opening stock; a demo from before the Materials policy gets its page.
      // A site loaded by an older seed, or with a switch turned off since, gets the demo's switches back: daily headcounts
      // (the crew evidence and the bill's not-seen rule hang off them) and door codes, as a fresh seed sets them.
      if (first) {
        const policy = await this.materials.demoPolicy(s, true, await this.towerLine('', 'Open the tower in Jira'));
        const flags = s.crewMusters === false || !s.doorCodes;
        if (!s.engineerAreas) await this.store.putSettings({ ...(await this.store.getSettings()), engineerAreas: SEED_ENGINEER_AREAS });
        if (flags) await this.doorSecret();
        if (policy.materialsPolicy || flags) await this.store.putSettings({ ...(await this.store.getSettings()), ...policy, ...(flags ? { crewMusters: undefined, doorCodes: true } : {}) });
      }
      // The pages go back to their seeded text, so procedure changes approved since are forgotten with them.
      if (first) await this.store.putMeta('procedureChanges', []);
      const written = await Promise.all((first ? PROCEDURES : []).map(async (def) => {
        const pageId = s.procedurePageIds?.[def.procedureId];
        if (!pageId || pageId.startsWith('local-')) return [];
        await this.deps.confluence.updatePage(pageId, def.title, renderProcedurePage(def));
        await this.fullWidth(pageId);
        await this.loadProcedure(pageId, true);
        const page = await this.deps.confluence.getPage(pageId);
        return page ? [[def.procedureId, await baselineOf(page)] as const] : [];
      }));
      // One write after both pages: two writes in parallel would each drop the other's baseline.
      if (written.flat().length) await this.setBaselines(Object.fromEntries(written.flat()));
      // Items deleted in Jira before this listened are forgotten first (once per reset); a deleted demo item is skipped.
      const removedDeleted = first ? await this.sweepDeleted() : 0;
      // A take's comebacks on demo items (a re-check that failed, an owner's "No") stop counting as comebacks, so every
      // take starts the same: Unit 0504 asks "Is it fixed?" again and MS-WP-03 counts its 3 seeded comebacks. The items
      // themselves stay (people may have worked them); only the link to the demo item goes.
      if (first && !s.property) {
        const seeded = new Set(keys);
        const takes = (await this.store.listSnags()).filter((x) => !seeded.has(x.issueKey) && x.comebackOf && seeded.has(x.comebackOf));
        if (takes.length) await this.store.atomically(takes.map((x) => ({ kind: 'snag' as const, value: { ...x, comebackOf: undefined } })));
      }
      if (first) await this.clearLeftovers();
      // A reset demo is a new run: Agent activity starts over, and the last part writes the demo's sample calls again.
      if (first) await this.clearActivity();
      const gone = new Set((await this.store.getMeta<string[]>(JIRA_DELETED)) ?? []);
      const nowMs = Date.parse(this.now());
      const transitions: Promise<unknown>[] = [];
      const built: string[] = [];
      // count is an upper bound: a batch also stops when the next item, at the slowest item's cost so far, would pass the
      // time budget, so a heavier item (more audit rows, a slower site) makes batches smaller instead of timing out.
      // Items are built SEED_GROUP at a time side by side (each touches only its own item), and the budget is checked
      // between groups at the slowest group's cost so far.
      const budget = this.deps.itemBudgetMs ?? 8_000;
      let slowest = 0;
      let to = from;
      while (to < upTo) {
        if (batched && to > from && clock() - started + slowest > budget) break;
        const t0 = clock();
        const group = Array.from({ length: Math.min(SEED_GROUP, upTo - to) }, (_, n) => to + n);
        const done = await Promise.all(group.map(async (i) => {
          if (add && (await this.store.getSnag(keys[i]))) return undefined;
          if (gone.has(keys[i])) return undefined;
          const { wo, chain } = await this.seedChainAt(i, keys, s, nowMs);
          const status = await this.writeSeedChain(SEED_SNAGS[i], wo, chain);
          transitions.push(this.deps.jira.transition(keys[i], status).catch(() => false));
          return keys[i];
        }));
        for (const k of done) if (k) built.push(k);
        to += group.length;
        slowest = Math.max(slowest, clock() - t0);
      }
      await Promise.all(transitions);
      this.graphBatch = new Set();
      this.billBatch = true;
      await Promise.all(built.map((k) => this.publishGate(k))).finally(() => (this.billBatch = false));
      await this.graphFlush();
      if (add) {
        // Headcounts for the new items' work days, counted over every seeded item; bills and other days stay as they are.
        const dayOf = this.billing.dayOf(s);
        const days = new Map<string, Set<string>>();
        for (const k of built) {
          const sn = await this.store.getSnag(k);
          for (const r of sn ? await this.store.listRecords(k) : []) if (r.crew !== undefined) days.set(sn!.woId, (days.get(sn!.woId) ?? new Set()).add(dayOf(r.recordedAt)));
        }
        // Only days with no count yet: a headcount someone entered (or one already there) is never overwritten.
        for (const [woId, d] of days) {
          const free = new Set<string>();
          for (const day of d) if (!(await this.store.getMuster(musterKey(woId, day)))) free.add(day);
          if (free.size) await this.billing.seedMusters(keys, seededSeen(keys), SEED_ACTORS.qa, { woId, days: free });
        }
        if (built.length) await this.billing.refreshAll();
        if (to >= keys.length) {
          await this.seedComebackSteps(keys);
          await this.seedProcedureDraft();
          if (!batched) await this.keepProcedures().catch((e) => console.warn(`keeper after the Skyline load: ${String(e).slice(0, 200)}`));
        }
      } else if (finish) {
        await this.store.putSettings({ ...(await this.store.getSettings()), seedKeys: keys, seededAt: this.now() });
        // The bills and the demo's property book side by side: the book only writes Confluence and its own settings field.
        // (A site with no Confluence space has no book to write.)
        // Agent activity's sample calls read single items only, so they run beside the bills too.
        // The DemoDev site rules pages, pinned, with the one acknowledged flag on WO-121, beside them.
        await Promise.all([this.seedBilling(keys).then(() => this.seedComebackSteps(keys)).then(() => this.seedProcedureDraft()), new PropertyBook(this.deps).writeDemoBook(caller), this.seedActivity(caller, keys.filter((k) => !gone.has(k))), this.seedDemoLegal(s)]);
        // The pages, then the keeper once, so MS-WP-03 shows Needs review right away: here unbatched, else each in its own call.
        if (!batched) await this.refreshPages(await this.store.getSettings());
        if (!batched) await this.keepProcedures().catch((e) => console.warn(`keeper after reset: ${String(e).slice(0, 200)}`));
        // Every punch item ends in Teamwork Graph: one whose record went missing (or whose push never landed) goes up now.
        await this.graph.syncMissing(keys.filter((k) => !gone.has(k))).catch(() => undefined);
      }
      // After the last part, the page refresh (from keys.length + 1) and the keeper (keys.length + 2) run on their own.
      const next = to < keys.length ? Math.max(to, from) : !add && !finish ? keys.length : batched ? keys.length + 1 : undefined;
      // total and done count the demo items here now (one deleted in Jira stays forgotten); next is a place in the seed's keys.
      const here = keys.filter((k) => !gone.has(k));
      const done = keys.slice(0, next ?? keys.length).filter((k) => !gone.has(k)).length;
      return ok({ reset: Math.max(0, to - from), wowIssueKey: s.wowIssueKey, total: here.length, done, ...(next !== undefined ? { next } : {}), ...(removedDeleted ? { removedDeleted } : {}) });
    });
  }

  /** A line that takes a page's reader back to the tower in Jira; '' where the app's page is not known (tests, the preview). */
  private async towerLine(query: string, words: string): Promise<string> {
    const url = await this.deps.towerUrl?.(query).catch(() => undefined);
    return url ? `<p><a href="${esc(url)}">${esc(words)}</a></p>` : '';
  }

  /**
   * Reset's page refresh: pages an older version of the app wrote (the space home, the starter procedures, the local
   * rules page of the rules in use, the demo's materials policy) read in today's words. A page is written only when its
   * text differs, so a second Reset makes no new version; a page deleted or renamed by hand is skipped, never an error.
   * budgetMs: stop between groups when the next group would pass it and carry on in the next call (REFRESH_AT).
   * True when every page is done.
   */
  /** The space home: one row of its five areas (src/core/spaceHome.ts). Written only when its text differs. */
  private async refreshHome(space: string): Promise<void> {
    const c = this.deps.confluence;
    const id = await c.spaceId(space, 'homepage');
    const page = id ? await c.getPage(id) : undefined;
    // Confluence's own template, or ours from an earlier Reset: a home page a person wrote stays theirs.
    if (!page || !/Welcome to your new space|kept by SmartSnagFix/i.test(page.body)) return;
    const body = spaceHomeBody({ project: 'Skyline', space, wiki: `${await this.deps.jira.siteUrl().catch(() => '')}/wiki`, areas: await this.homeAreas(), towerLine: await this.towerLine('', 'Open the tower in Jira') });
    // Confluence named the home after the space ("DemoDev Skyline Home" before 21 Dec).
    const title = page.title.replace(/^DemoDev /, '');
    if (page.body !== body || page.title !== title) {
      await c.updatePage(page.pageId, title, body);
      await this.fullWidth(page.pageId);
    }
  }

  /** The space home's five areas, counted from what SmartSnagFix stores (each page area is a label it writes). */
  private async homeAreas(): Promise<HomeArea[]> {
    const [procs, review, snags, wos, legal, units] = await Promise.all([this.store.listProcedureCache(), this.store.getMeta<string[]>(KEEPER_REVIEW), this.store.listSnags(), this.store.listWorkOrders(), this.store.getLegal().catch(() => ({ flags: [] as LegalFlag[] })), this.store.listUnits()]);
    const [audits, bills] = await Promise.all([Promise.all(snags.map((x) => this.store.listAudit(x.issueKey))), Promise.all(wos.map((w) => this.store.listRunningBills(w.woId)))]);
    const records = audits.filter((a) => a.some((e) => e.action === 'handover_report_created')).length;
    const certified = bills.flat().filter((b) => b.status === 'certified').length;
    const open = legal.flags.filter((f) => !f.closed && !f.ack).length;
    return [
      { name: 'Procedures', count: procs.length, unit: ['page', 'pages'], tone: review?.length ? 'Red' : 'Green', label: 'punchwalk-procedure' },
      { name: 'Handover records', count: records, unit: ['record', 'records'], tone: records ? 'Green' : 'Grey', label: 'punchwalk-handover' },
      { name: 'Pay apps', count: certified, unit: ['certified', 'certified'], tone: bills.flat().length > certified ? 'Yellow' : certified ? 'Green' : 'Grey', label: 'holdpoint-certification' },
      { name: 'Rules', count: open, unit: ['open flag', 'open flags'], tone: open ? 'Red' : 'Green', label: LEGAL_LABEL_TAG },
      { name: 'Property book', count: units.length, unit: ['unit', 'units'], tone: 'Grey', label: BOOK_LABEL },
    ];
  }

  private async refreshPages(s: Settings, budgetMs?: number): Promise<boolean> {
    if (!s.spaceKey || s.property) return true;
    const space = s.spaceKey;
    const c = this.deps.confluence;
    const write = async (pageId: string, title: string, body: string) => {
      await c.updatePage(pageId, title, body);
      await this.fullWidth(pageId);
    };
    const home = () => this.refreshHome(space);
    const rules = async () => {
      const active = this.rulesOf(s);
      // "Texas, USA" from the library; a page drafted before the library existed is titled by the place alone ("Texas").
      const titles = [...new Set([active.label, active.label.split(',')[0]])].map((l) => `Skyline local rules: ${l}`);
      const found = (await Promise.all(titles.map((t) => findPage(c, space, t)))).find(Boolean);
      // A draft waiting on the approver, or a page a person approved, is theirs as it stands.
      if (!found || found.pageId === s.rulesDraft?.pageId || found.pageId === s.rulesApproval?.pageId) return;
      const page = await c.getPage(found.pageId);
      const body = renderRulesPage(draftFromPack(active), 'Approved', 'In use on this site, as set in SmartSnagFix setup.') + (await this.towerLine('tab=rules', 'See the rules on the tower'));
      if (page && page.body !== body) await write(page.pageId, page.title, body);
    };
    const policy = async () => this.materials.refreshDemoPolicy(await this.towerLine('', 'Open the tower in Jira'));
    // Pages and the space an older version named "DemoDev ..." take the property's own name (owner, 21 Dec).
    const renames = async () => {
      await c.renameSpace?.(space, OLD_SPACE_NAME, 'Skyline').catch((e) => console.warn(`space rename: ${String(e).slice(0, 200)}`));
      await Promise.all([...PROCEDURES.map((d) => findPage(c, space, d.title, s.procedurePageIds?.[d.procedureId])), findPage(c, space, DEMO_HOA_TITLE), findPage(c, space, DEMO_SUBCONTRACT_TITLE), findPage(c, space, `Skyline legal register`)]);
    };
    const starter = (def: (typeof STARTER_PROCEDURES)[number]) => async (): Promise<[string, Baseline] | undefined> => {
      const found = await c.findPageByTitle(space, def.title);
      const page = found ? await c.getPage(found.pageId) : undefined;
      const body = renderProcedurePage(def);
      if (!page || page.body === body) return undefined;
      await write(page.pageId, def.title, body);
      await this.loadProcedure(page.pageId, true);
      const fresh = await c.getPage(page.pageId);
      return fresh ? [def.procedureId, await baselineOf(fresh)] : undefined;
    };
    const tasks: (() => Promise<[string, Baseline] | void | undefined>)[] = [renames, home, rules, policy, ...STARTER_PROCEDURES.map(starter)];
    const clock = this.deps.clockMs ?? Date.now;
    const started = clock();
    // A resume point is left only by a call that ran out of time; an earlier Reset that stopped there resumes too, as
    // the pages before it were written then.
    const saved = budgetMs === undefined ? undefined : await this.store.getMeta<number>(REFRESH_AT);
    const from = saved ?? 0;
    let slowest = 0;
    for (let at = from; at < tasks.length; at += PAGE_GROUP) {
      if (budgetMs !== undefined && at > from && clock() - started + slowest > budgetMs) {
        await this.store.putMeta(REFRESH_AT, at);
        return false;
      }
      const t0 = clock();
      const out = await Promise.all(tasks.slice(at, at + PAGE_GROUP).map((t) => t().catch((e) => void console.warn(`reset page refresh: ${String(e).slice(0, 200)}`))));
      // One baseline write per group: writes side by side would drop each other's entries.
      const base = out.filter((x): x is [string, Baseline] => Array.isArray(x));
      if (base.length) await this.setBaselines(Object.fromEntries(base));
      slowest = Math.max(slowest, clock() - t0);
    }
    if (saved !== undefined) await this.store.deleteMeta(REFRESH_AT);
    return true;
  }

  /**
   * The demo's one procedure change waiting on the approver: MS-WP-03's shower wall joint, from its 3 seeded comebacks,
   * proposed by the seed QA (Paula Nash), so whoever approves it in the demo is a different person. No-op when one waits.
   */
  private async seedProcedureDraft(): Promise<void> {
    const group = (await this.patterns(DEMO_DRAFT.procedureId)).procedures[0]?.groups.find((g) => g.common);
    if (!group) return;
    const r = await this.proposeAs(SEED_ACTORS.qa, { ...DEMO_DRAFT, comebackKeys: group.comebacks.map((c) => c.issueKey).join(',') }, 'user');
    if (!r.ok && r.error.code !== 'INVALID_STATE') console.warn(`Skyline procedure draft: ${r.error.message.slice(0, 200)}`);
  }

  /** The failed step QA marked on each seeded comeback (fictional), by issue key: what the comeback patterns group. */
  private async seedComebackSteps(keys: string[]) {
    // QA's marks on comebacks outside the seed (triaged on this site) stay; the seeded items get the seed's again.
    const seeded = new Set(keys);
    const steps: Record<string, ComebackStep> = Object.fromEntries(Object.entries((await this.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {}).filter(([k]) => !seeded.has(k)));
    SEED_SNAGS.forEach((sn, i) => {
      const orig = sn.comebackOf !== undefined ? SEED_SNAGS[sn.comebackOf] : undefined;
      const proc = orig && PROCEDURES.find((d) => d.discipline === orig.discipline);
      if (sn.failedStep && proc && keys[i]) steps[keys[i]] = { stepId: `${proc.procedureId}#${sn.failedStep.stepNo}`, note: sn.failedStep.note, sample: sn.failedStep.sample };
    });
    await this.store.putMeta('comebackSteps', steps);
    // The comebacks' graph records carry the failed step: with a build's batch, or pushed now (a reset's last part).
    const marked = Object.keys(steps).filter((k) => seeded.has(k));
    if (this.graphBatch) for (const k of marked) this.graphBatch.add(k);
    else if (marked.length) await this.graph.syncKeys(marked).catch(() => undefined);
  }

  /** Seeded item i as buildSeedChain makes it (sn: that item with another target, for the video story). */
  private async seedChainAt(i: number, keys: string[], s: Settings, nowMs: number, sn: SeedSnag = SEED_SNAGS[i]) {
    const wo = findWorkOrder(WORK_ORDERS, unitOf(sn.unitId), sn.discipline)!;
    const proc = PROCEDURES.find((d) => d.discipline === sn.discipline);
    const procedure = proc ? await this.store.getProcedureCache(s.procedurePageIds?.[proc.procedureId] ?? '') : undefined;
    return { wo, chain: buildSeedChain(sn, keys[i], wo, procedure, nowMs, sn.comebackOf !== undefined ? keys[sn.comebackOf] : undefined, this.rulesOf(s).timeZone, seedCameBackAs(i, keys)) };
  }

  /**
   * A Jira work item was deleted (avi:jira:deleted:issue, or the catch-up below): SmartSnagFix forgets the punch item. Its
   * chain, bill part, comeback links, waiting and retry rows and Teamwork Graph record go; one audit line stays as a
   * tombstone. A key that is no punch item does nothing, so a second delivery is a no-op. Returns whether it removed one.
   */
  async forgetDeleted(issueKey: string, by = 'jira', action: 'deleted_in_jira' | 'walk_withdrawn' = 'deleted_in_jira'): Promise<boolean> {
    const sn = await this.store.getSnag(issueKey);
    if (!sn) return false;
    const [part, steps, gone, linked] = await Promise.all([
      this.store.getBillPart(issueKey),
      this.store.getMeta<Record<string, ComebackStep>>('comebackSteps'),
      this.store.getMeta<string[]>(JIRA_DELETED),
      Promise.all([sn.comebackOf, sn.cameBackAs].map((k) => (k ? this.store.getSnag(k) : undefined))),
    ]);
    // The item it came back after, and its comeback, stop pointing at it.
    const unlinked = linked.filter((x): x is Snag => !!x && (x.cameBackAs === issueKey || x.comebackOf === issueKey)).map((x) => ({ ...x, ...(x.cameBackAs === issueKey ? { cameBackAs: undefined } : {}), ...(x.comebackOf === issueKey ? { comebackOf: undefined } : {}) }));
    if (unlinked.length) await this.store.atomically(unlinked.map((value) => ({ kind: 'snag' as const, value })));
    await this.store.removeSnag(issueKey);
    // Rows keyed by the item (recheck.ts, loop.ts, roomScan.ts, graphSync.ts, the capture claim, the walk and triage drafts).
    const exact = ['capture:', 'appEdit:', 'statusRetry:', 'recheckCapture:', 'waiting:', 'waitRetry:', 'triageDraft:', 'walk:', 'walkDraft:', 'ledger:', 'roomscan:', 'roomscan-job:', 'roomscan-phone:'].map((p) => p + issueKey);
    const prefixed = (await Promise.all([`notice:${issueKey}:`, `notifyRetry:${issueKey}#`, `look:${issueKey}:`].map((p) => this.store.listMeta(p)))).flat().map((m) => m.key);
    await Promise.all([
      ...[...exact, ...prefixed].map((k) => this.store.deleteMeta(k)),
      this.store.deleteMeta(hopsKey(issueKey)),
      this.store.getMeta<HopUnit[]>(HOPS_INDEX).then((rows) => (rows?.some((r) => r.issueKey === issueKey) ? this.store.putMeta(HOPS_INDEX, rows.filter((r) => r.issueKey !== issueKey), 2) : undefined)),
      // Its Agent activity rows: a key that is no punch item is never shown there.
      this.store.listMeta<ActivityEntry>(ACTIVITY_PREFIX).then((rows) => Promise.all(rows.filter((r) => r.value.issueKey === issueKey).map((r) => this.store.deleteMeta(r.key)))),
      steps?.[issueKey] ? this.store.putMeta('comebackSteps', Object.fromEntries(Object.entries(steps).filter(([k]) => k !== issueKey))) : undefined,
      // A demo item stays forgotten: Reset and Run setup again skip it (the demo keeps its list of keys).
      (this.store.getSettings().then((s) => s.seedKeys?.includes(issueKey) && !gone?.includes(issueKey) ? this.store.putMeta(JIRA_DELETED, [...(gone ?? []), issueKey].slice(-500)) : undefined)),
    ]);
    const origWo = linked[0]?.woId;
    await this.billing.itemGone(issueKey, [part?.woId, sn.woId, origWo].filter((x): x is string => !!x)).catch(() => undefined);
    await this.graph.removeItem(issueKey);
    // The linked items' records drop the link in the graph too.
    if (unlinked.length) await this.graph.syncKeys(unlinked.map((x) => x.issueKey)).catch(() => undefined);
    await this.store.addAudit(await this.audit(issueKey, by, action, { unitId: sn.unitId, room: sn.room, woId: sn.woId || undefined, state: sn.state }));
    return true;
  }

  /**
   * Reset's clean slate: Rovo photo scan drafts (a test scan would sit on the Site tab as "Raise it") and the rows kept
   * for a punch item that is no longer here (an older version forgot items without them). Capture claims stay: their
   * key is a Jira issue that may never have been a punch item.
   */
  private async clearLeftovers(): Promise<void> {
    const prefixes = ['scan:', 'appEdit:', 'statusRetry:', 'waiting:', 'waitRetry:', 'triageDraft:', 'walk:', 'walkDraft:', 'ledger:', 'roomscan:', 'roomscan-job:', 'roomscan-phone:', 'notice:', 'notifyRetry:', 'look:'];
    const [rows, snags] = await Promise.all([Promise.all(prefixes.map((p) => this.store.listMeta(p).then((r) => r.map((m) => ({ p, key: m.key }))))), this.store.listSnags()]);
    const here = new Set(snags.map((x) => x.issueKey));
    // The item key after the prefix, up to a ':' or '#' that starts the rest (notice:HL-3:..., notifyRetry:HL-3#...).
    const itemOf = (p: string, key: string) => key.slice(p.length).split(/[:#]/)[0];
    const drop: string[] = [];
    for (const { p, key } of rows.flat()) {
      if (p === 'scan:') drop.push(key);
      else if (!here.has(itemOf(p, key)) && !(await this.store.getSnag(itemOf(p, key)))) drop.push(key);
    }
    await Promise.all(drop.map((k) => this.store.deleteMeta(k)));
  }

  /** Every Agent activity row, the older single value too. */
  private async clearActivity(): Promise<void> {
    const [rows, hops] = await Promise.all([this.store.listMeta(ACTIVITY_PREFIX), this.store.listMeta('hops:')]);
    await Promise.all([...rows.map((r) => this.store.deleteMeta(r.key)), ...hops.map((r) => this.store.deleteMeta(r.key)), this.store.deleteMeta(ACTIVITY_KEY)]);
  }

  /**
   * The demo's Agent activity, as Reset leaves it (and the preview's first load): the sample Rovo calls run on the seed
   * (read only, or refused, so no demo item changes) and the seeded phone capture's photo read. Their times are samples,
   * typical of a Rovo action and a Gemma read, and each row says so. keys: the demo items here now.
   */
  async seedActivity(caller: Caller, keys: string[]): Promise<void> {
    const s = await this.store.getSettings();
    const wow = s.wowIssueKey && keys.includes(s.wowIssueKey) ? s.wowIssueKey : undefined;
    const pageId = s.procedurePageIds?.['MS-WP-03'] ?? '';
    // Who pays is asked on a closed item, where it is confirmed: the call only reads (on an open one it saves a draft).
    const paid = SEED_SNAGS.map((sn, i) => (sn.target === 'closed' ? s.seedKeys?.[i] : undefined)).find((k) => k && keys.includes(k));
    const calls: [string, string | undefined, number, () => Promise<Result<unknown>>][] = [
      ['find-procedure', wow, 2300, () => this.findProcedureFor(caller, { query: 'water seeping at the baseboard outside the shower', discipline: 'plumbing' })],
      ['explain-block', wow, 1100, () => this.explainBlock(caller, { issueKey: wow!, quiet: true })],
      ['save-proposal', wow, 1700, () => this.saveProposal(caller, { issueKey: wow!, pageId, stepIds: '1,8', causeClass: 'workmanship', causeNote: 'Sealant only.' }, 'agent')],
      ['list-claims', wow, 1400, () => this.listClaims(caller, { issueKey: wow! })],
      ['draft-payer', paid, 1300, () => this.draftPayerFor(caller, { issueKey: paid! })],
    ];
    const asked = calls.filter((c) => c[1] !== undefined);
    // The calls side by side; the rows dated in order after, so the list keeps it (newest first: who pays on top).
    const results = await Promise.all(asked.map((c) => c[3]()));
    const rows: ActivityEntry[] = asked.map(([action, key, ms], i) => ({ ...activityEntry(action, key, caller.accountId, results[i], this.now(), ms), sample: true }));
    // The seeded phone capture's photo read, read from the seed's own list (no store query).
    const phone = SEED_SNAGS.flatMap((sn, i) => (sn.phone && s.seedKeys?.[i] && keys.includes(s.seedKeys[i]) ? [s.seedKeys[i]] : []));
    for (const k of phone) {
      const l = (await this.deps.jira.getIssueProperty(k, LOOK_PROPERTY).catch(() => undefined)) as PhotoLook | undefined;
      const row = l && l.status !== 'pending' ? lookActivity(k, l) : undefined;
      if (row) rows.push(row.ms === undefined ? { ...row, ms: 3200, sample: true } : row);
    }
    await Promise.all(rows.map((e) => this.store.putMeta(activityKey(e.at), e)));
    await this.seedHops(keys);
  }

  /** Catch-up for items deleted while nothing listened: every stored punch item checked against Jira, in bulk. */
  private async sweepDeleted(): Promise<number> {
    const keys = (await this.store.listSnags()).map((x) => x.issueKey);
    // Graph records with no punch item: forgotten by an older version that left the record in the graph.
    const known = new Set(keys);
    const orphans = (await this.graph.itemKeys()).filter((k) => !known.has(k));
    if (!keys.length && !orphans.length) return 0;
    const missing = new Set(await this.deps.jira.missingIssues([...keys, ...orphans]).catch(() => [] as string[]));
    const gone = keys.filter((k) => missing.has(k));
    // Every item missing at once looks like Jira not answering for this project (a permission or outage), not deletes.
    if (gone.length === keys.length && keys.length > 3) return 0;
    let n = 0;
    for (const k of gone) if (await this.forgetDeleted(k)) n++;
    // A record that is no punch item leaves the graph either way; it counts as removed when Jira no longer has it. The
    // list above is an index query, which can miss an item written moments ago: each one is read directly first, so a
    // live item never loses its record.
    for (const k of orphans) {
      if (await this.store.getSnag(k)) {
        if (missing.has(k) && (await this.forgetDeleted(k))) n++;
        continue;
      }
      await this.graph.removeItem(k);
      if (missing.has(k)) n++;
    }
    return n;
  }

  /** Replaces a seeded item's stored chain and its Jira text; returns the Jira status it belongs in (the caller moves it). */
  private async writeSeedChain(sn: SeedSnag, wo: WorkOrder, chain: ReturnType<typeof buildSeedChain>): Promise<'new' | 'indeterminate' | 'done'> {
    const key = chain.snag.issueKey;
    await Promise.all([
      this.store.clearChain(key),
      // The review loop's one-notice claims go with the chain, so the same step recorded again after a reset notifies.
      this.store.listMeta(`notice:${key}:`).then((ms) => Promise.all(ms.map((m) => this.store.deleteMeta(m.key)))),
    ]);
    const ops: AtomicOp[] = [{ kind: 'snag', value: chain.snag }];
    if (chain.rca) ops.push({ kind: 'rca', value: chain.rca });
    if (chain.plan) ops.push({ kind: 'plan', value: chain.plan });
    for (const r of chain.records) ops.push({ kind: 'record', value: r });
    if (chain.payer) ops.push({ kind: 'payer', value: chain.payer });
    for (const a of seedChainAudit(sn, chain)) ops.push({ kind: 'audit', value: a });
    await this.store.atomically(ops);
    const text = seedIssueText(sn, wo);
    // Side by side; the app's edit mark still goes before the issue edit it marks.
    await Promise.all([
      chain.ledger ? this.store.putMeta(`ledger:${key}`, chain.ledger) : this.store.deleteMeta(`ledger:${key}`),
      this.store.putMeta(`appEdit:${key}`, this.now()).then(() => this.deps.jira.updateIssue(key, text.summary, text.description).catch(() => undefined)),
      this.seedCompare(sn, chain),
    ]);
    return chain.snag.state === 'closed' ? 'done' : ['plan_approved', 'in_progress', 'chain_complete'].includes(chain.snag.state) ? 'indeterminate' : 'new';
  }

  /** The seed's stored AI check (a labelled sample, no model ran) on the raise photo and the item's latest photo. */
  private async seedCompare(sn: SeedSnag, chain: ReturnType<typeof buildSeedChain>) {
    const key = chain.snag.issueKey;
    const pair = sn.sampleCompare && raiseAndFinal(phasesOf({ snag: chain.snag, stages: chain.records.map((r) => ({ seq: r.seq, record: r })), audit: [] }));
    const value: PhotoCompare | null = pair && sn.sampleCompare
      ? { status: 'ready', ...sn.sampleCompare, model: 'sample', sample: true, at: this.now(), before: pair.before.photoKey!, after: pair.after.photoKey!, trigger: 'final_step' }
      : null;
    // A reset writes the sample again; on other items a stale check names old photos, and the panel shows it only for its own pair.
    if (value) await this.deps.jira.setIssueProperty(key, COMPARE_PROPERTY, value).catch(() => undefined);
    // The phone capture's photo read: every question answered, the last reading settled. A sample: no model ran.
    if (sn.phone) {
      const look: PhotoLook = { round: sn.phone.answers.length + 1, seen: sn.phone.seen, trade: sn.phone.trade, hazard: false, question: null, answers: sn.phone.answers, status: 'ready', model: 'sample', at: chain.snag.raisedAt, from: 'crop' };
      await this.deps.jira.setIssueProperty(key, LOOK_PROPERTY, look).catch(() => undefined);
    }
  }

  /**
   * For recording the demo video (demo mode, Jira admin): puts HL-10, the item the video follows from raise to bill, into
   * a known state for each part of the film, and touches nothing else: its chain and Jira status (part 0), then WO-113's
   * work order, its two bills and its musters on HL-10's days (part 1). Two calls, each well inside Forge's 25 s. The
   * timeline is the seed's, so the bill numbers read the same whichever button ran last. 'normal' is what Reset gives.
   */
  async videoStory(caller: Caller, p: { story: VideoStory; part?: number }): Promise<Result<{ issueKey: string; story: VideoStory; next?: number; filmNext: string; headline: string }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (!s.demoMode) return fail('INVALID_STATE', 'The walkthrough buttons only work in one-person mode.');
      const keys = s.seedKeys ?? [];
      if (!s.seededAt || keys.length !== SEED_SNAGS.length) return fail('INVALID_STATE', 'Set up Skyline first.');
      if (this.deps.demoTools === false || s.demoTools !== true) return fail('INVALID_STATE', 'Turn on Walkthrough tools in SmartSnagFix setup first.');
      const story = String(p?.story ?? '') as VideoStory;
      const def = Object.hasOwn(VIDEO_STORIES, story) ? VIDEO_STORIES[story] : undefined;
      if (!def) return fail('VALIDATION', `story must be one of ${Object.keys(VIDEO_STORIES).join(', ')}.`);
      const part = Number(p?.part ?? 0);
      if (part !== 0 && part !== 1) return fail('VALIDATION', 'part must be 0 or 1.');
      const i = SEED_SNAGS.findIndex((sn) => sn.claim?.seen !== undefined);
      const key = keys[i];
      const nowMs = Date.parse(this.now());
      const full = await this.seedChainAt(i, keys, s, nowMs);
      if (part === 0) {
        const sn = { ...SEED_SNAGS[i], ...def.seed };
        const { chain } = await this.seedChainAt(i, keys, s, nowMs, sn);
        // Raised by the site engineer with a photo: seeded evidence, so the panel shows a labelled illustration.
        if (def.photo) chain.snag.photoKey = seedPhotoKey(key, 'raised', sn.photoSet);
        const to = await this.writeSeedChain(sn, full.wo, chain);
        await this.deps.jira.transition(key, to).catch(() => false);
        await this.publishGate(key);
      } else {
        const wo = WORK_ORDERS.find((w) => w.woId === full.wo.woId)!;
        await this.store.putWorkOrders([wo]);
        const dayOf = this.billing.dayOf(s);
        const step6 = full.chain.records.find((r) => r.seq === 6)!;
        const ra = await this.raPeriods(keys, step6.recordedAt);
        await this.billing.seedBoqBill(DEMO_RA2_CSV, wo.woId, ra.ra2.from, ra.ra2.to, SEED_ACTORS.approver);
        await this.billing.seedRunningBill(ra1Csv(keys, dayOf(step6.recordedAt)), wo.woId, ra.ra1.from, ra.ra1.to, SEED_ACTORS.approver);
        const days = new Set(full.chain.records.filter((r) => r.crew !== undefined).map((r) => dayOf(r.recordedAt)));
        await this.billing.seedMusters(keys, seededSeen(keys), SEED_ACTORS.qa, { woId: wo.woId, days });
        await this.billing.refreshSnapshot(wo, await this.store.getSettings());
      }
      const c = await this.loadChain(key);
      const headline = c ? evaluateGate(c, { now: this.now() }).explanationText.split('\n')[0] : '';
      return ok({ issueKey: key, story, filmNext: def.filmNext(key), headline, ...(part === 0 ? { next: 1 } : {}) });
    });
  }

  /**
   * The demo bills' periods. RA-1 covers the days of the work it bills (HL-14's first visit, HL-10 step 6, HL-19's
   * return visit) and ends on the last of them; RA-2 runs from the next day to today. They never overlap, and no bill
   * carries work dated outside its period. Before the chains exist (a first load), both are today.
   */
  private async raPeriods(keys: string[], step6At?: string): Promise<{ ra1: { from: string; to: string }; ra2: { from: string; to: string } }> {
    const dayOf = this.billing.dayOf(await this.store.getSettings());
    const today = dayOf(this.now());
    const comeback = SEED_SNAGS.find((sn) => sn.comebackOf !== undefined)!;
    const story = keys[SEED_SNAGS.findIndex((sn) => sn.claim?.seen !== undefined)];
    const at = step6At ?? (story ? (await this.store.listRecords(story)).find((r) => r.seq === 6 && !r.superseded)?.recordedAt : undefined);
    const days: string[] = at ? [dayOf(at)] : [];
    for (const k of [keys[comeback.comebackOf!], keys[SEED_SNAGS.indexOf(comeback)]]) if (k) for (const r of await this.store.listRecords(k)) days.push(dayOf(r.recordedAt));
    if (!days.length) return { ra1: { from: today, to: today }, ra2: { from: today, to: today } };
    days.sort();
    const shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);
    const last = days[days.length - 1];
    const to = last < today ? last : shift(today, -1);
    return { ra1: { from: days[0] < to ? days[0] : to, to }, ra2: { from: shift(to, 1), to: today } };
  }

  /** AquaSeal's fictional RA-2 for WO-113 (BOQ part and labour part for WP-02), from the day after RA-1 to date. */
  private async seedBoqBill(onlyIfMissing = false, refresh = true): Promise<void> {
    if (onlyIfMissing && (await this.store.getRunningBill('WO-113#RA-2'))) return;
    const { ra2 } = await this.raPeriods((await this.store.getSettings()).seedKeys ?? []);
    await this.billing.seedBoqBill(DEMO_RA2_CSV, 'WO-113', ra2.from, ra2.to, SEED_ACTORS.approver);
    if (refresh) await this.billing.refreshAll();
  }

  /** The demo's crew musters for every seeded day, AquaSeal's RA-1 and RA-2 on periods that do not overlap (all fictional). */
  private async seedBilling(keys: string[]): Promise<void> {
    await this.billing.seedMusters(keys, seededSeen(keys), SEED_ACTORS.qa);
    // The fictional RA-1 from AquaSeal for WO-113: its labour line is dated the day HL-10 step 6 was recorded.
    const variance = keys[SEED_SNAGS.findIndex((sn) => sn.claim?.seen !== undefined)];
    const rec = (await this.store.listRecords(variance)).find((r) => r.seq === 6);
    const s = await this.store.getSettings();
    const dayOf = this.billing.dayOf(s);
    if (!rec || !variance) return this.seedVoltBill(keys, dayOf).then(() => this.billing.refreshAll());
    const ra = await this.raPeriods(keys, rec.recordedAt);
    // One demo clock: RA-1 came in, and its missing step photo was asked for, five working days before today, so the
    // ask's due day (two working days) has passed and "late" is on screen after a reset. Both dates are before today.
    const back5 = new Date(Date.parse(this.now()) - workingDaysBackMs(dayOf(this.now()), 5)).toISOString();
    // On a Monday or Tuesday the last seeded record can fall on that same day: the pay app then comes in, and the ask
    // goes out, the next working day, which is still more than its two working days before today.
    const next = `${askDueDay(ra.ra1.to, 1)}T12:00:00Z`;
    const asked = back5 >= `${ra.ra1.to}T23:59:59Z` || next >= this.now() ? back5 : next;
    await this.billing.seedRunningBill(ra1Csv(keys, dayOf(rec.recordedAt)), 'WO-113', ra.ra1.from, ra.ra1.to, SEED_ACTORS.approver, asked < `${ra.ra1.to}T23:59:59Z` ? this.now() : asked);
    await this.billing.seedBoqBill(DEMO_RA2_CSV, 'WO-113', ra.ra2.from, ra.ra2.to, SEED_ACTORS.approver);
    await this.seedVoltBill(keys, dayOf);
    await this.billing.refreshAll();
    // HL-19's return visit: its first step without proof is the one after the steps the seed recorded.
    const back = SEED_SNAGS.findIndex((sn) => sn.comebackOf !== undefined);
    if (asked >= `${ra.ra1.to}T23:59:59Z` && keys[back]) await this.billing.seedLateAsk({ woId: 'WO-113', company: findWorkOrder(WORK_ORDERS, unitOf(SEED_SNAGS[back].unitId), SEED_SNAGS[back].discipline)?.contractorName ?? 'the contractor', billNo: 'RA-1', issueKey: keys[back], seq: (SEED_SNAGS[back].recorded ?? 0) + 1, by: SEED_ACTORS.approver, at: asked, day: dayOf(asked) });
  }

  /**
   * VoltLine's fictional Pay app #1 on WO-122, certified 12 days ago by the demo's approver: retainage held on floor 20
   * (every item proven: it can be released) and floor 11 (an item still open: held). See DEMO_VOLT_RA1_CSV.
   */
  private async seedVoltBill(keys: string[], dayOf: (iso: string) => string): Promise<void> {
    const at = (unitId: string) => keys[SEED_SNAGS.findIndex((sn) => sn.unitId === unitId && sn.comebackOf === undefined)];
    const [hl20, hl11] = [at('A-20-2004'), at('A-11-1103')];
    if (!hl20 || !hl11) return;
    const certifiedAt = new Date(Date.parse(this.now()) - 12 * 24 * HOUR).toISOString();
    const to = dayOf(certifiedAt);
    const from = dayOf(new Date(Date.parse(certifiedAt) - 30 * 24 * HOUR).toISOString());
    await this.billing.seedCertifiedBill(DEMO_VOLT_RA1_CSV.replace(/\{HL20\}/g, hl20).replace(/\{HL11\}/g, hl11), 'WO-122', from, to, SEED_ACTORS.approver, certifiedAt, 'VoltLine pay app 1.csv');
  }

  /** Jira issues for the seed items from `from` to the end of the seed, in seed order. */
  private async createSeedIssues(s: Settings, from: number): Promise<string[]> {
    return this.deps.jira.createIssues(s.projectKey!, s.issueTypeName || 'Task', SEED_SNAGS.slice(from).map((sn) => seedIssueText(sn, findWorkOrder(WORK_ORDERS, unitOf(sn.unitId), sn.discipline)!)));
  }

  /** Loads DemoDev: units, work orders, two procedure pages, 27 punch items (HL-3 is the refused one on a fresh project). Idempotent. */
  async seedDemo(caller: Caller, p: { reset?: boolean; deferChains?: boolean; issueBatch?: number } = {}): Promise<Result<{ units: number; workorders: number; procedures: number; snags: number; wowIssueKey?: string; alreadySeeded: boolean; chainsPending?: boolean; issuesPending?: boolean; added?: number; addFrom?: number }>> {
    return this.safe(async () => {
      const denied = await this.requireAdmin(caller);
      if (denied) return denied;
      // My reports in the demo: the seeded people stand for the person who loaded it (handoverlens.status raisedBy).
      await this.store.putMeta('demoPlayer', caller.accountId);
      const s0 = await this.store.getSettings();
      // A builder's own property and the demo would mix; the demo needs its own site (or a fresh project).
      if (s0.property) return fail('CONFLICT', `${s0.property.name} is set up here, so Skyline can't load on top of it. Delete this property in Settings first, or set up Skyline on another site.`);
      // The demo tower has door codes on, so the sheet and the check can be tried.
      await this.doorSecret();
      // The demo's Materials policy page sits next to the procedure pages, approved like the rest of the seeded chain.
      const s: Settings = { ...s0, doorCodes: true, engineerAreas: s0.engineerAreas ?? SEED_ENGINEER_AREAS, ...(await this.materials.demoPolicy(s0, false, await this.towerLine('', 'Open the tower in Jira'))) };
      await this.store.putSettings(s);
      // The demo was here before a property replaced it: bring back the same Jira issues instead of creating new ones.
      // Put away with an older, shorter seed, it also gets the items the seed has gained since (new issues at its end).
      if (s.parkedDemo?.seedKeys.length && !s.seededAt) {
        const parked = s.parkedDemo.seedKeys.slice(0, SEED_SNAGS.length);
        if (parked.length < SEED_SNAGS.length && !s.projectKey) return fail('VALIDATION', 'Set the Jira project key first.');
        const added = parked.length < SEED_SNAGS.length ? await this.createSeedIssues(s, parked.length) : [];
        const seedKeys = [...parked, ...added];
        const wowIssueKey = s.parkedDemo.wowIssueKey ?? seedKeys[SEED_SNAGS.findIndex((sn) => sn.wow)];
        await this.store.putUnits(allUnits());
        await this.store.putWorkOrders(WORK_ORDERS);
        await this.store.putSettings({ ...s, seedKeys, wowIssueKey, seededAt: this.now(), parkedDemo: undefined });
        const base = { units: allUnits().length, workorders: WORK_ORDERS.length, procedures: PROCEDURES.length, alreadySeeded: false, ...(added.length ? { added: added.length } : {}) };
        if (p.deferChains) return ok({ ...base, snags: SEED_SNAGS.length, wowIssueKey, chainsPending: true });
        const back = await this.resetDemo(caller);
        if (!back.ok) return back;
        return ok({ ...base, snags: back.data.reset, wowIssueKey: back.data.wowIssueKey });
      }
      const units: Unit[] = allUnits();
      await this.store.putUnits(units);
      await this.store.putWorkOrders(WORK_ORDERS);
      // Loading again on a seeded site keeps a bill someone certified; only Reset puts RA-2 back.
      await this.seedBoqBill(!!s.seededAt && !p?.reset);

      // Procedures: Confluence pages when a space is set, else a local cache (still cited, marked local).
      const pageIds: Record<string, string> = { ...(s.procedurePageIds || {}) };
      const procCount = PROCEDURES.length;
      // Side by side: two pages one after the other are a third of a slow site's 25 s.
      await Promise.all(PROCEDURES.map(async (def) => {
        const body = renderProcedurePage(def);
        let page: { pageId: string; url: string; version: number } | undefined;
        if (s.spaceKey) {
          try {
            const existing = await findPage(this.deps.confluence, s.spaceKey, def.title, s.procedurePageIds?.[def.procedureId]);
            if (existing) {
              const full = await this.deps.confluence.getPage(existing.pageId);
              page = { pageId: existing.pageId, url: existing.url, version: full?.version ?? 1 };
            } else {
              const created = await this.deps.confluence.createPage(s.spaceKey, def.title, body, 'punchwalk-procedure');
              if (!('conflict' in created)) {
                page = { pageId: created.pageId, url: created.url, version: 1 };
                await this.fullWidth(created.pageId);
              }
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
          if (parsed.ok) await this.store.putProcedureCache(parsed.procedure); // the seed rewrites its pages and re-plans its items: nothing to keep
        }
        pageIds[def.procedureId] = meta.pageId;
      }));

      if (s.seededAt && !p?.reset) {
        await this.store.putSettings({ ...s, procedurePageIds: pageIds });
        let keys = s.seedKeys ?? [];
        // Loaded with an older, shorter seed. The seed only ever grows at its end, so seed item i is seedKeys[i]: create
        // the items past the end and build only those (the items already here keep their state).
        if (keys.length && keys.length < SEED_SNAGS.length && s.projectKey) {
          const addFrom = keys.length;
          const added = await this.createSeedIssues(s, addFrom);
          keys = [...keys, ...added];
          await this.store.putSettings({ ...(await this.store.getSettings()), seedKeys: keys });
          const base = { units: units.length, workorders: WORK_ORDERS.length, procedures: procCount, wowIssueKey: s.wowIssueKey, alreadySeeded: false, added: added.length };
          if (p.deferChains) return ok({ ...base, snags: keys.length, chainsPending: true, addFrom });
          const built = await this.resetDemo(caller, { from: addFrom, add: true });
          if (!built.ok) return built;
          return ok({ ...base, snags: keys.length });
        }
        // A batched build that stopped part way: finish the chains (in batches when the page asks for them).
        const unbuilt = (await Promise.all(keys.map((k) => this.store.getSnag(k)))).some((x) => !x);
        if (unbuilt && p.deferChains) return ok({ units: units.length, workorders: WORK_ORDERS.length, procedures: procCount, snags: keys.length, wowIssueKey: s.wowIssueKey, alreadySeeded: false, chainsPending: true });
        if (unbuilt) {
          const built = await this.resetDemo(caller);
          if (!built.ok) return built;
          return ok({ units: units.length, workorders: WORK_ORDERS.length, procedures: procCount, snags: built.data.reset, wowIssueKey: built.data.wowIssueKey, alreadySeeded: false });
        }
        return ok({ units: units.length, workorders: WORK_ORDERS.length, procedures: procCount, snags: SEED_SNAGS.length, wowIssueKey: s.wowIssueKey, alreadySeeded: true });
      }
      if (!s.projectKey) return fail('VALIDATION', 'Set the Jira project key first.');

      const wos = WORK_ORDERS;
      await this.store.putSettings({ ...(await this.store.getSettings()), procedurePageIds: pageIds });
      // The issues, resumable: issueBatch 0 leaves them to the page's own calls (setupDemoDev phase issues).
      const made = p.issueBatch === 0 ? undefined : await this.seedIssueStep(SEED_SNAGS.length);
      const after = await this.store.getSettings();
      if (!after.seededAt) return ok({ units: units.length, workorders: wos.length, procedures: procCount, snags: made?.done ?? 0, alreadySeeded: false, issuesPending: true });
      const keys = after.seedKeys!;
      const nowMs = Date.parse(this.now());
      let wowIssueKey: string | undefined = after.wowIssueKey;
      // Under Forge's 25 s limit: the page builds the chains in batches through resetDemo.
      if (p.deferChains) return ok({ units: units.length, workorders: wos.length, procedures: procCount, snags: keys.length, wowIssueKey, alreadySeeded: false, chainsPending: true });
      const transitions: Promise<unknown>[] = [];
      for (let i = 0; i < SEED_SNAGS.length; i++) {
        const sn = SEED_SNAGS[i];
        const key = keys[i];
        if (sn.wow) wowIssueKey = key;
        const wo = findWorkOrder(wos, unitOf(sn.unitId), sn.discipline)!;
        const proc = PROCEDURES.find((d) => d.discipline === sn.discipline);
        const procedure = proc ? await this.store.getProcedureCache(pageIds[proc.procedureId]) : undefined;
        const chain = buildSeedChain(sn, key, wo, procedure, nowMs, sn.comebackOf !== undefined ? keys[sn.comebackOf] : undefined, this.rulesOf(s).timeZone, seedCameBackAs(i, keys));
        const ops: AtomicOp[] = [{ kind: 'snag', value: chain.snag }];
        if (chain.rca) ops.push({ kind: 'rca', value: chain.rca });
        if (chain.plan) ops.push({ kind: 'plan', value: chain.plan });
        for (const r of chain.records) ops.push({ kind: 'record', value: r });
        if (chain.payer) ops.push({ kind: 'payer', value: chain.payer });
        for (const a of seedChainAudit(sn, chain)) ops.push({ kind: 'audit', value: a });
        await this.store.atomically(ops);
        await this.seedCompare(sn, chain);
        if (chain.ledger) await this.store.putMeta(`ledger:${key}`, chain.ledger);
        if (chain.snag.state === 'closed') transitions.push(this.deps.jira.transition(key, 'done').catch(() => false));
        else if (['plan_approved', 'in_progress', 'chain_complete'].includes(chain.snag.state)) transitions.push(this.deps.jira.transition(key, 'indeterminate').catch(() => false));
      }
      await Promise.all(transitions);
      this.graphBatch = new Set();
      this.billBatch = true;
      await Promise.all(keys.map((k) => this.publishGate(k))).finally(() => (this.billBatch = false));
      await this.seedBilling(keys);
      await this.seedComebackSteps(keys);
      await this.graphFlush();
      return ok({ units: units.length, workorders: wos.length, procedures: procCount, snags: keys.length, wowIssueKey, alreadySeeded: false });
    });
  }

  /**
   * The demo's site rules (fictional DemoDev pages, Task 8 of the legal agent plan): both pages written back to their
   * seeded text next to the procedure pages (kept local with no space or no Confluence), pinned by the seeded approver
   * as they read now, and the one acknowledged flag on WO-121. Flags and pins people made since are replaced. Public
   * for the preview (mock.ts seeds with seedDemo alone, which leaves nothing pinned, as the tests expect).
   */
  async seedDemoLegal(s: Settings): Promise<void> {
    const at = this.now();
    const link = await this.towerLine('tab=rules', 'See the rules on the tower');
    const pins = await Promise.all(([[DEMO_HOA_TITLE, DEMO_HOA], [DEMO_SUBCONTRACT_TITLE, DEMO_SUBCONTRACT]] as const).map(async ([title, draft]): Promise<PinnedRules> => {
      const body = renderSiteRulesPage(draft, 'Pinned', 'Not legal advice.') + link;
      let page = { pageId: `local-${draft.kind}`, url: '', version: 1 };
      if (s.spaceKey) {
        try {
          const found = await findPage(this.deps.confluence, s.spaceKey, title);
          const full = found ? await this.deps.confluence.getPage(found.pageId) : undefined;
          // A demo page edited since goes back to its seeded text, so the pin reads the page as it is.
          if (found && full && full.body !== body) await this.deps.confluence.updatePage(found.pageId, title, body);
          const made = found ?? (await this.deps.confluence.createPage(s.spaceKey, title, body, LEGAL_LABEL_TAG));
          if (!('conflict' in made)) page = { pageId: made.pageId, url: made.url, version: full ? full.version + (full.body !== body ? 1 : 0) : 1 };
        } catch {
          /* Confluence is not reachable: the demo pins a local copy, like the procedures */
        }
      }
      const parsed = parseSiteRulesPage(body);
      const rows = parsed.ok ? parsed.rules : [];
      const rules = rows.map((r): LegalRule => {
        const clause = r.id.replace(/^site-/, '');
        return { ...r, id: `site-${page.pageId}-${clause}`, page: { pageId: page.pageId, title, version: page.version, clause, url: page.url } };
      });
      return { ...page, title, kind: draft.kind, rules, by: SEED_ACTORS.approver, at, seeded: true };
    }));
    const d = DEMO_LEGAL_FLAG;
    const f = checkSetting('retainagePct', d.to, legalRules(this.rulesOf(s), pins), {}).find((x) => x.status === 'deviates' && x.rule.page?.clause === d.clause);
    const flags: LegalFlag[] = f
      ? [{ id: 'LF-demo-wo121', ruleId: f.rule.id, cite: f.cite, ...(f.rule.page?.url ? { url: f.rule.page.url } : {}), scope: { kind: 'wo', woId: d.woId }, key: `wo:${d.woId}:retainagePct:${f.rule.id}`, from: d.from, to: d.to, line: f.line, gate: f.gate, reason: d.reason, by: d.by, at, ack: { by: d.ackBy, at, reason: d.ackReason } }]
      : [];
    await this.store.putLegal({ pins, flags });
  }
}

// Seed entry points mark their work, so a demo load or reset does not keep a copy of every page version it rewrites.
for (const k of ['setupDemoDev', 'resetDemo', 'seedDemo'] as const) {
  const f = HandoverService.prototype[k] as (...a: unknown[]) => Promise<unknown>;
  (HandoverService.prototype as unknown as Record<string, unknown>)[k] = async function (this: { seeding: number }, ...a: unknown[]) {
    this.seeding++;
    try {
      return await f.apply(this, a);
    } finally {
      this.seeding--;
    }
  };
}

// ---------- helpers ----------
/** The video story's buttons (SmartSnagFix setup, demo mode): the seed target HL-10 gets for each, and what to film next. */
export type VideoStory = 'raised' | 'two_steps' | 'claim' | 'normal';
const VIDEO_STORIES: Record<VideoStory, { seed: Partial<SeedSnag>; photo: boolean; filmNext: (key: string) => string }> = {
  raised: { seed: { target: 'raised' }, photo: true, filmNext: (k) => `${k} is raised and sent to AquaSeal WO-113. Film next: Rovo proposes the cause and plan, then the engineer approves.` },
  two_steps: { seed: { target: 'in_progress', recorded: 2 }, photo: true, filmNext: (k) => `${k} has an approved plan and 2 of 8 steps in. Film next: press Done in Jira and read the refusal.` },
  claim: { seed: {}, photo: true, filmNext: (k) => `${k} has all 8 steps in and the claim on step 6 waiting. Film next: decide the claim, sign, then Pay app #1 and Pay app #2.` },
  normal: { seed: {}, photo: false, filmNext: (k) => `${k} is back to its starting state.` },
};

/** The seeded crew claim that the muster saw fewer of (HL-10 step 6: claimed 5, seen 3), by issue key. */
function seededSeen(keys: string[]): Map<string, { seq: number; crew: number; seen: number }> {
  const seen = new Map<string, { seq: number; crew: number; seen: number }>();
  SEED_SNAGS.forEach((sn, i) => {
    if (sn.claim?.seen !== undefined && sn.claim.crew !== undefined) seen.set(keys[i], { seq: sn.claim.seq, crew: sn.claim.crew, seen: sn.claim.seen });
  });
  return seen;
}

/** Milliseconds back from `day` to the day n working days before it (weekends skipped). */
function workingDaysBackMs(day: string, n: number): number {
  const d = new Date(`${day}T12:00:00Z`);
  let back = 0;
  while (n > 0) {
    d.setUTCDate(d.getUTCDate() - 1);
    back++;
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) n--;
  }
  return back * 24 * 3_600_000;
}

/** AquaSeal's fictional RA-1 with the demo's keys filled in; day is the site date of HL-10 step 6. */
function ra1Csv(keys: string[], day: string): string {
  const variance = keys[SEED_SNAGS.findIndex((sn) => sn.claim?.seen !== undefined)];
  // HL-19 came back after HL-14 (closed): one lump sum line each, so the sheet pays one and holds the other.
  const comeback = SEED_SNAGS.find((sn) => sn.comebackOf !== undefined)!;
  return DEMO_RA1_CSV.replace(/\{DAY\}/g, day).replace(/\{HL10\}/g, variance).replace(/\{HL14\}/g, keys[comeback.comebackOf!]).replace(/\{HL19\}/g, keys[SEED_SNAGS.indexOf(comeback)]);
}
const CLAIMS_NOTE = 'An engineer (the site engineer or approver) who did not record the step accepts each claim with a reason or sends it back. SmartSnagFix only shows them.';
export type { RetainageView } from './billing';
export type { BillStatements, RatesView, Scorecards, MusterToday, MusterRow, RunningBillList, RunningBillSheet, BoqView, BoqStatus } from './billing';
export { parseRates } from './billing';
export type ClaimView = Omit<ClaimLine, 'seq' | 'recordedAt' | 'reviewedBy'> & { step: number; reviewedBy?: string; statusText: string };
export type ClaimsList = {
  issueKey?: string;
  /** The punch item's home and room, so every claims answer says where (one punch item asked by key). */
  unitLabel?: string;
  room?: string;
  claims?: ClaimView[];
  items?: { issueKey: string; unitId: string; unitLabel: string; room: string; waitingSince: string; claims: ClaimView[] }[];
  total?: number;
  note: string;
};

export type PlanSnag = { /** Set when a person picked one (src/core/severity.ts); filters count none as Standard. */ severity?: Severity; issueKey: string; room: string; state: SnagState; stateLabel: string; bucket: 'open' | 'fixing' | 'verified'; discipline: string; rawText: string; woId: string; pinX?: number; pinY?: number; pinOnPlan?: boolean; waitingOn: string; source: 'qa' | 'tenant' | 'field'; triage?: string; /** Needs someone today (or a hazard): one open turns the unit red on the dashboard tower. */ urgent?: true; /** The owner said an earlier fix did not hold: open until proven again. */ comeback?: true; /** One cell per plan step, for the row's small rail. Absent with no plan. */ rail?: RailCell[]; /** The raise photo: the plan's item tile leads with it. */ photo?: RowPhoto; /** The crew handed it back: not their work, or they need access. */ handBack?: 'notOurs' | 'access' };

export type SetupStep = { label: string; ok: boolean; detail: string };
/** How to finish a demo load that stopped part way: the start button runs it again and picks up where it stopped. */
const UNFINISHED_HINT = 'open Apps, SmartSnagFix and press Set up Skyline to finish loading it.';
const STILL_BUILDING = 'SmartSnagFix is still building this Skyline item. Open Apps, SmartSnagFix and press Set up Skyline to finish loading it.';
/** A demo issue, made or being made: it must not close ungated while its chain is missing. */
const isDemoKey = (s: Settings, key: string) => !!s.seedKeys?.includes(key) || !!s.seedDraft?.keys.includes(key);
/** The parts of setup, in order; the page runs them one call each (setupDemoDev phase). */
export type SetupPhase = 'project' | 'space' | 'workflow' | 'portal' | 'data' | 'issues' | 'book' | 'phone';
/** Demo issues per call on a fresh site: one bulk create, a few seconds even on a slow site. */
const SEED_ISSUE_BATCH = 10;
/** One cell of the procedure byline's step rail: open items waiting at this step (first: the oldest key) and its comebacks. */
export type ProcedureStepCell = { n: number; name: string; atStep: number; cameBack: number; first?: string };
/** The Confluence byline's read (procedurePage). vpLink: the Rework lens on the tower, for the comeback cell. */
export type ProcedurePageView = {
  procedure: { title: string; version: number; procedureId: string } | null;
  items: { issueKey: string; unitId: string; state: string; done: boolean; cameBack: boolean; link?: string }[];
  comebacks: number; pending: number; steps: ProcedureStepCell[]; vpLink?: string; /** The waiting change's card over the Rework lens (tab=site&change=), when one waits. */ changeLink?: string;
};
export type PortalView = {
  /** Nothing left to record here: the crew's next open job, for the tile under the last step. */
  nextJob?: { issueKey: string; unitId: string; unit: string; room: string; floor: number; floors: number; requestKey: string; link?: string; /** A stored photo as a data URL, else a seeded sample to draw. */ photo?: string; thumb?: RowPhoto };
  issueKey: string; unitId: string; room: string; company: string; done: number; total: number; waitingOnWitness: number[];
  /** The procedure this item follows ("MS-WP-03") and the step numbers proven so far, for the wall drawing. */
  procedureId?: string; proven?: number[];
  /** Critical steps recorded and waiting on the site engineer: sent once the video is in. */
  inspect?: { seq: number; name: string; sent: boolean }[];
  next: { seq: number; name: string; kind: string; evidence?: string; limit: import('../core/types').Step['limit']; retry: boolean; citation?: string; crewMax?: number; material?: Step['material']; sentBack?: string; /** The site engineer rejected this critical step: his reason. */ rejectedWhy?: string; numbersOnly?: boolean; keptPhoto?: string; /** Rules that bind the contractor or everyone on this step, and the site's work hours (src/service/legalDesk.ts stepLine). */ legal?: Finding[] } | null;
  planApproved: boolean; rules: RulesSummary;
  /** Who pays as drafted from the confirmed cause, and the crew's dispute of it (C1). */
  payer?: { payer: string; explanation: string; status: PayerDraft['status']; dispute?: Pick<NonNullable<PayerDraft['dispute']>, 'reason' | 'decision' | 'decisionReason' | 'to'> };
  /** The crew's proposed visit and the owner's answer (lane H F14), and the site's work hours for the clock face (F15). */
  visit?: Visit; workHours?: TenantView['workHours'];
  /** The contractor's own claims over the allowance, waiting on the engineer (contractor portal only). */
  claims?: { seq: number; reason: string }[];
  /** Days this item was worked with workers not seen on site: "2 workers not seen on site on Dec 8. Show who worked." */
  laborAsks?: LaborAsk[];
  /** Issue slips the store recorded for this crew that nobody on the crew has confirmed yet (portalConfirmReceipt). */
  materialsToConfirm?: { slipId: string; name: string; unit: string; qty: number; at: string }[];
  /** A comeback: the item it came back from, and the step QA marked failed when there is one. */
  cameBackFrom?: { of: string; stepNo?: number };
  doorCodes?: boolean;
  demoDoorCode?: string;
  /** This crew member entered the unit's door code today: the step does not ask again. */
  doorToday?: boolean;
  /** The back-charge on this job against the crew's own company: "Notice to cure Nov 10. Cure by Nov 17." */
  charge?: string;
};
/** place: the property it was made for, or the demo (placeOf). source: the punch item in view when Rovo scanned (an Automation test runs it on one). */
export type ScanDraft = { trade?: string; defect: string; room?: string; at: string; place?: string; source?: string };
const DEMO_PLACE = 'demo';
const placeOf = (s: Settings) => (s.property ? `property:${s.property.name}` : DEMO_PLACE);
export type { MaterialsView, PolicyView, LineStatus, ApprovalView, ExtraView, SlipView, ReconLineView, StockItem } from './materialsDesk';
export type ScanResult = {
  matched: boolean;
  message?: string;
  trade?: string;
  procedure?: { title: string; url: string; version: number; stepCount: number; firstStep?: { stepNo: number; name: string; citation: string } };
  contractors: { name: string; workOrders: string[]; floors: string[] }[];
  /** Who can fix this: contractors for the trade who cover the home, ranked (src/core/nearby.ts). */
  nearby?: NearbyContractor[];
  homeZip?: string;
  fictional?: string;
  raiseLink?: string;
  /** Links only, never a business: a Google Maps search for the trade near the ZIP and the state's license lookup. */
  publicSearch?: PublicSearch;
  /** The caller has no SmartSnagFix role: publicSearch is all there is, and the call is not recorded. */
  publicOnly?: true;
  ownerPortalUrl?: string;
  /** The trade's plain name ("drywall and painting") and whether a state license applies. */
  tradeLabel?: string;
  licensed?: boolean;
  suggestion: string;
};
export type TenantAck = { unitId: string; at: string; name: string; openAtSignOff: number; openKeys: string[] };
/** cover: the builder's warranty for this punch item's kind of work (by its trade), and whether it was reported inside it. */
/** canConfirm: the owner can answer "Is it fixed?" (fixed, not answered, not reopened). cameBack: they said no and it was reopened. */
/** The owner's raise against final: two photos, plain labels, and the AI check when it is about them. */
export type OwnerBeforeAfter = { before: Phase; after: Phase; compare?: PhotoCompare };
/** The owner's fixer job on a card: the faces in the order sent, the pick, the done photo, and QA's look at it. */
const withFixer = (t: TenantSnag, job: ItemFixer | undefined): TenantSnag => (job ? { ...t, fixer: job } : t);
export type TenantSnag = { /** An outside fixer was asked for a price on this item. */ fixer?: ItemFixer; beforeAfter?: OwnerBeforeAfter; /** The item's one photo, when there is no second one to set it against. */ photo?: Phase; ref: string; room: string; description: string; reportedBy: 'you' | 'inspection'; reportedAt: string; status: TenantStatus; dueAt: string; overdue: boolean; fixedAt?: string; pinX?: number; pinY?: number; pinOnPlan?: boolean; history: { at: string; text: string; /** A repair step's number in the plan. */ step?: number }[]; cover: ReturnType<typeof coverFor>; canConfirm: boolean; confirmedAt?: string; cameBack?: true; /** The crew's suggested visit (their access request), while the repair is open. */ nextVisit?: string; /** Its picked day and time, and the owner's answer. */ visitAt?: string; visitReply?: VisitAnswer };
/** Fixed and proven, not yet answered, and not already reopened as a comeback. */
export const canOwnerConfirm = (sn: Snag, comebacks: Set<string>) => DONE_STATES.includes(sn.state) && sn.state !== 'no_defect' && !sn.ownerConfirmedAt && !comebacks.has(sn.issueKey);
/** Trades a state licenses (plumber, electrician, HVAC contractor): only a work order for that trade takes the work. */
export const LICENSED_TRADES: string[] = ['plumbing', 'electrical', 'mechanical'];
const LICENSED_WHO: Record<string, string> = { plumbing: 'plumber', electrical: 'electrician', mechanical: 'HVAC contractor' };
/** Which trades each warranty class covers, in the one trade names (tradeName). */
export const WARRANTY_TRADES: Record<'workmanship' | 'systems' | 'structural', string[]> = { workmanship: ['Finishes'], systems: ['Plumbing', 'Electrical', 'HVAC'], structural: ['Structure'] };
/**
 * liabilityEnds: the rules pack's limit to sue (Texas: 10 years), not a warranty. warranty: the builder's own cover per
 * class of work from closing (default 1 year finishes, 2 years plumbing, electrical and HVAC, 10 years structure).
 */
/**
 * ownerStep: what the owner is asked last. 'punch_list': before closing, sign the punch list. 'warranty': after
 * closing (the US way), answer "Is it fixed?" on each fixed item; no punch list signature is asked for.
 */
export type TenantView = { ownerStep: 'punch_list' | 'warranty'; unit: { unitId: string; floor: number; flat: string; typeId: string; rooms: string[] }; drawing?: { typeId: string; at: string; illustration?: boolean }; possessionDate?: string; liabilityEnds?: string; warranty: { kind: 'workmanship' | 'systems' | 'structural'; trades: string[]; years: number; ends?: string }[]; fixDays: number; rules: RulesSummary; snags: TenantSnag[]; ack?: TenantAck; /** When crews may work in the home, from a checked rule (lane F19). */ workHours?: import('../core/legalTypes').Hours & { cite: string } };
/** What the UI needs to word dates and the rules footer for the active pack. */
export type RulesSummary = Pick<RulesPack, 'id' | 'label' | 'dueDays' | 'dueLabel' | 'coverYears' | 'coverLabel' | 'handoverWord' | 'clocks' | 'footer' | 'locale' | 'timeZone'>;
export function rulesSummary(r: RulesPack): RulesSummary {
  const { id, label, dueDays, dueLabel, coverYears, coverLabel, handoverWord, clocks, footer, locale, timeZone } = r;
  return { id, label, dueDays, dueLabel, coverYears, coverLabel, handoverWord, clocks, footer, locale, timeZone };
}
/** The most a clip may weigh to be played in place: base64 adds a third, and a Forge resolver answers with 5 MB at most. */
export const CLIP_INLINE_MAX = 3_500_000;
/** A list row's photo: the raise photo, else the latest recorded step photo. The hint picks a seeded sample. */
export type RowPhoto = { key: string; hint: string; /** Where the person pointed on the raise photo (0..1 of the photo): rows draw the ring there. */ spot?: { x: number; y: number } };
/** clip: the item has the phone's point-and-speak clip (rows show Play). */
export function rowPhoto(sn: Pick<Snag, 'photoKey' | 'rawText' | 'source' | 'pinOnPlan' | 'pinX' | 'pinY' | 'clip'>, stages: { record?: { photoKey?: string }; step?: { name: string } }[] = []): { photo?: RowPhoto; clip?: true } {
  const clip = sn.clip ? { clip: true as const } : {};
  const spot = raiseSpot(sn);
  if (sn.photoKey) return { photo: { key: sn.photoKey, hint: sn.rawText, ...(spot ? { spot } : {}) }, ...clip };
  if (sn.clip) {
    const last = [...stages].reverse().find((x) => x.record?.photoKey);
    return { ...(last ? { photo: { key: last.record!.photoKey!, hint: last.step?.name ?? sn.rawText } } : {}), ...clip };
  }
  const last = [...stages].reverse().find((x) => x.record?.photoKey);
  return last ? { photo: { key: last.record!.photoKey!, hint: last.step?.name ?? sn.rawText } } : {};
}
export type QueueItem = { issueKey: string; unitId: string; room: string; discipline: string; rawText: string; woId: string; state: SnagState; stateLabel: string; bucket: 'redo' | 'todo' | 'waiting' | 'done'; next: string; dueAt: string; overdue: boolean; daysLeft: number; stagesDone: number; /** Photographed, held only by a claim check: the panel counts these as photographed too. */ stagesHeld: number; stagesTotal: number; rail: RailCell[]; citation?: string; source: 'qa' | 'tenant' | 'field'; photo?: RowPhoto; clip?: true; /** Dangerous now: first in the queue, marked red. */ urgent?: boolean };
export type ContractorQueue = { company: string; companies: string[]; items: QueueItem[] };
/** A plan step as a list row draws it: the same five looks as the proof rail's cells. */
export type RailCell = 'done' | 'wait' | 'rejected' | 'next' | 'locked';
/** The rail for a list row, from the gate's own step statuses. Nothing is counted here that the gate does not say. */
export function railOf(stages: { status: string }[]): RailCell[] {
  // As in the panel: only the first step to record (or redo) is "next"; a later open step still waits its turn.
  const next = stages.findIndex((s) => s.status === 'open' || s.status === 'rejected');
  return stages.map((s, i) => (s.status === 'verified' ? 'done' : s.status === 'rejected' ? 'rejected' : s.status === 'open' ? (i === next ? 'next' : 'locked') : s.status === 'locked' ? 'locked' : 'wait'));
}
export type Approval = { issueKey: string; unitId: string; room: string; role: Role; what: string; since: string; /** The item itself is proven (for example only who pays is left). */ proven?: boolean; /** One cell per plan step. Absent with no plan. */ rail?: RailCell[]; source?: 'qa' | 'tenant' | 'field'; photo?: RowPhoto; clip?: true; /** Came in from the phone app (a phone capture, or the step this row is about). */ phone?: true; /** On a procedure Vera marked Needs review. */ review?: true; /** Not one item's decision (lane H F7): where a tap goes, its picture and how many wait. issueKey and unitId are empty. */ desk?: { go: 'review' | 'money' | 'fixers'; icon: 'crew' | 'tag' | 'wrench'; n: number }; /** An outside fixer's done photo, beside the report photo on the Check tile. */ done?: RowPhoto };
type Tally = { open: number; fixing: number; verified: number; overdue: number; total: number };
export type Dashboard = {
  projectName: string; tower: string; flatsTotal: number; possessionDate?: string; liabilityEnds?: string; fixDays: number; rules: RulesSummary;
  stats: { open: number; fixing: number; verified: number; overdue: number; tenantReports: number };
  byDiscipline: ({ key: string } & Tally)[]; byContractor: ({ key: string } & Tally)[]; approvals: Approval[]; /** Decisions that are not one item's, for the waiting strip (lane H F7). */ desk?: Approval[];
  overdue: { issueKey: string; unitId: string; room: string; discipline: string; contractor: string; dueAt: string; daysLate: number; waitingOn: string }[];
  flats: { unitId: string; /** "Unit 201": what a person reads; unitId stays the key. */ label?: string; floor: number; open: number; fixing: number; verified: number; total: number; ack?: TenantAck; report?: { url: string; title: string; at: string } }[];
};

/** waitingOn, aware of tenant reports waiting for triage. */
/** "QA: sign" -> "Waiting on QA to sign" (contractor queue wording). */
export function waitingWords(w: string): string {
  const m = /^(\w+): (.+)$/.exec(w);
  if (!m) return w === 'nobody' ? 'Nothing to wait for' : `Waiting: ${w}`;
  const who = m[1] === 'QA' ? 'the site engineer' : `the ${m[1]}`;
  const what = m[2] === 'fix plan proposal' ? 'propose a fix plan' : m[2];
  return `Waiting on ${who} to ${what}`;
}
/** The crew's hand-back still open: "Not our work" until a contractor is picked, "Need access" until the item is done. */
export const HANDBACK = 'handback:';
export type RolePerson = { accountId: string; name: string; role?: Role; you?: true };
/** The proposed visit as the crew and the site team see it: the words, the picked time and the owner's answer. */
export type Visit = { when: string; at?: string; reply?: VisitAnswer };
export function visitOf(s: Snag, m: VisitMeta | undefined): { visit?: Visit } {
  if (!s.accessRequest || DONE_STATES.includes(s.state)) return {};
  return { visit: { when: s.accessRequest.replace(/\s*\(asked [^)]*\)$/, ''), ...(m?.at ? { at: m.at } : {}), ...(m?.reply ? { reply: m.reply.answer } : {}) } };
}
export function handBackOf(s: Snag, handedBack: boolean): 'notOurs' | 'access' | undefined {
  if (DONE_STATES.includes(s.state)) return undefined;
  if (handedBack && !s.woId) return 'notOurs';
  return s.accessRequest ? 'access' : undefined;
}
export function waitFor(s: Snag, hasPlan: boolean): string {
  if (s.triage === 'pending') return s.comebackOf ? 'QA: mark the step that failed' : s.source === 'field' ? 'QA: review the phone capture' : 'QA: review the owner report';
  if (!s.woId && !DONE_STATES.includes(s.state)) return 'QA: pick a contractor';
  if (s.lane === 'quick') return s.state === 'chain_complete' ? 'QA: check the after photo' : DONE_STATES.includes(s.state) || s.state === 'signed' ? 'nobody' : 'contractor: after photo';
  return waitingOn(s.state, hasPlan);
}
export type PlanUnit = { unitId: string; tower: string; floor: number; flat: string; typeId: string; rooms: string[]; openSnags: number; fixingSnags: number; verifiedSnags: number; worst: 'none' | 'open' | 'fixing' | 'verified'; waitingOn: string; snags: PlanSnag[] };
export type PlanView = { tower: string; property?: import('../core/property').Property; projectKey?: string; seeded: boolean; /** The demo stopped loading part way: the start screen finishes it. */ demoUnfinished?: boolean; wowIssueKey?: string; /** The demo's video item (HL-10 on a fresh site): the judges' start line opens it. */ storyIssueKey?: string; workorders: WorkOrder[]; units: PlanUnit[]; plans: Record<string, { at: string; illustration?: boolean }>; stats: { open: number; fixing: number; verified: number } };
export type ChainStage = { seq: number; stepId: string; status: string; step?: import('../core/types').Step; record?: StageRecord; recordedByName: string; witnessByName: string; /** The crew by source (claim, muster, confirmation); site staff and contractors only. */ crew?: CrewSources; /** A procedure change added this step after this many comebacks. */ addedAfter?: number; /** A procedure change tightened one of this step's limits, from what to what, after this many comebacks. */ tightened?: { kind: import('../core/comebacks').LimitKind; from: string; to: string; after: number }; /** A claim waiting on an engineer: what accepting it releases on the open pay app (engineers who see money only). */ claimRelease?: { amount: number; currency: string; label: string; /** Crew not seen on site: stays held after Accept, until crew evidence is accepted. */ held?: number } };
export type SnagChain = {
  snag: Snag; unit?: Unit; workorder?: WorkOrder; workorders: WorkOrder[]; rca?: Rca; plan?: FixPlan; procedure?: Procedure; pageChanged: boolean;
  /** The crew's proposed visit (lane H F14) and the site's work hours for its clock face (F15). */
  visit?: Visit; workHours?: TenantView['workHours'];
  stages: ChainStage[]; gate: GateResult; payer?: PayerDraft; /** The back-charge ledger row (site team and contractors only). */ ledger?: import('../core/ledger').LedgerRow; audit: AuditEntry[]; viewer: { role: Role | 'tenant'; actorId: string; demoMode: boolean; persona: Persona; company?: string; ownProperty?: boolean } | null;
  names: Record<string, string>; stateLabel: string; waitingOn: string; due: import('../core/rera').Due; rules: RulesSummary;
  /** Quick fix lane: the latest after photo record. */
  quickRecord?: StageRecord;
  /** The phone's short clip next to the raise photo, as a link to its Jira attachment. */
  clipUrl?: string;
  cover: ReturnType<typeof coverFor>;
  /** What a person (and Rovo) calls the unit: "Unit 1204". snag.unitId stays the stored id. */
  unitLabel: string;
  /** The site walk's answers and Rovo's photo read, suggestions for QA triage (site team only). */
  walk?: WalkSaved;
  /** The phone capture's photo read (handoverlens.look), a suggestion for QA triage (site team only). */
  look?: PhotoLook;
  /** The unit type has a plan image: the punch item's pin can be shown on it. */
  drawing?: { typeId: string; at: string; illustration?: boolean };
  /** Steps need the unit's door code. demoDoorCode: demo mode only, the code printed on the door. */
  doorCodes?: boolean;
  demoDoorCode?: string;
  /** This crew member entered the unit's door code today: the step does not ask again. */
  doorToday?: boolean;
  /** A comeback (site staff only): the item it came back after, the steps of the version that item pinned, QA's mark. */
  comeback?: ComebackView;
  /** A closed item an owner reported again: the comeback's key, so the proven card says it came back. */
  cameBackAs?: string;
  /** The item's photos in order: raise, each step (an empty stop when a step has no photo), re-checks. */
  phases: Phase[];
  /** The AI before and after check of the raise photo against the latest photo (handoverlens.compare): a suggestion. */
  compare?: PhotoCompare;
};
export type ComebackView = { of: string; procedureId: string; version?: number; steps: { stepId: string; stepNo: number; name: string }[]; marked?: { stepId: string; stepNo: number; name: string; note: string }; /** Marks a QA person corrected, oldest first. */ was?: { stepNo: number; note: string; changedBy: string; changedAt: string; reason: string }[] };

/** "contractor: record step 3" reads "Waiting on AquaSeal Contractors: record step 3." Roles in plain words. */
export function nextStepWords(wait: string, contractor?: string): string {
  if (!wait || wait === 'nobody') return 'Nothing is waiting.';
  const who: Record<string, string> = { contractor: contractor ?? 'the contractor', QA: 'the site engineer', approver: 'the approver' };
  if (!wait.includes(':')) return `${wait.charAt(0).toUpperCase()}${wait.slice(1)}.`;
  const parts = wait.split(';').map((x) => x.trim()).filter((x) => x.includes(':')).map((x) => {
    const i = x.indexOf(':');
    return `${who[x.slice(0, i)] ?? x.slice(0, i)}: ${x.slice(i + 1).trim()}`;
  });
  return `Waiting on ${parts.join('; and ')}.`;
}

function waitingOnDetailed(state: SnagState, hasPlan: boolean, stages: { seq: number; status: string; record?: StageRecord }[]): string {
  if (state === 'plan_approved' || state === 'in_progress') {
    const wp = stages.find((s) => s.status === 'witness_pending');
    const next = stages.find((s) => s.status === 'open' || s.status === 'rejected');
    const cp = stages.find((s) => s.status === 'claim_pending');
    const hp = stages.find((s) => s.status === 'headcount_pending');
    // A critical step: the contractor's video first, then the site engineer's check. The next step waits for it.
    if (wp && !next) return wp.record?.inspection?.frames?.length ? `QA: check the video of step ${wp.seq}` : `contractor: send the video of step ${wp.seq}`;
    if (hp && !next) return `QA: confirm the crew on step ${hp.seq}`;
    if (next) return `contractor: record step ${next.seq}${wp ? `; QA: check step ${wp.seq}` : ''}`;
    if (cp) return `QA: check the claim on step ${cp.seq}`;
  }
  return waitingOn(state, hasPlan);
}

/** The home a report is about: the owner's email when it names one home, else one unit number in the words. */
function matchUnit(units: Unit[], words: string, email?: string): { unit?: Unit; byEmail: Unit[] } {
  const byEmail = email ? units.filter((u) => u.ownerEmail === email) : [];
  const tokens = new Set(words.toLowerCase().match(/[a-z0-9-]+/g) ?? []);
  const byText = units.filter((u) => tokens.has(u.flat.toLowerCase()) || tokens.has(u.unitId.toLowerCase()));
  return { unit: byEmail.length === 1 ? byEmail[0] : byText.length === 1 ? byText[0] : byEmail.find((u) => byText.includes(u)), byEmail };
}
/** The room named in the words (longest name first, so "Master bath" wins over "Bath"), or '' for QA to pick. */
function roomIn(unit: Unit, words: string): string {
  const w = words.toLowerCase();
  return [...unit.rooms].sort((a, b) => b.length - a.length).find((r) => w.includes(r.toLowerCase())) ?? '';
}

/** A send's id from the browser's outbox: as the phone's block id, 8 to 32 lower-case letters and digits. */
const SEND_ID = /^[a-z0-9]{8,32}$/;
/** How long a send's row is kept: a phone offline for weeks still sends once. */
const SEND_TTL_DAYS = 30;
const BAD_SEND = 'The send has no valid id. Send it again.';
/** The send's claim key per person; undefined when no id came (an older page), false when the id is not valid. */
const sendKey = (name: string, caller: Caller, id: unknown): string | undefined | false => (id === undefined || id === null || id === '' ? undefined : SEND_ID.test(String(id)) ? `send:${name}:${caller.accountId}:${id}` : false);
/** A send's row: when its run started, the Jira issue it made, stopped after a failure, and the first answer. */
type SendRow<T> = { at: string; issueKey?: string; stopped?: boolean; result?: Result<T> };
/** A run older than this with no answer died (Forge stops a resolver at 25 s): the next send may finish it. */
const SEND_STALE_MS = 30_000;
/** The Jira label that carries a send id (Jira labels take letters, digits and dashes). */
export const sendLabel = async (accountId: string, id: string) => `ssf-send-${(await sha256Hex(new TextEncoder().encode(`${accountId}:${id}`) as Uint8Array<ArrayBuffer>)).slice(0, 16)}`;
/** crop.jpg from the browser: a JPEG of at most 170 KB, as the phone sends (docs/photo-look-contract.md). */
const cropBytes = (dataUrl: string) => {
  const b = String(dataUrl).startsWith('data:image/jpeg;') ? photoBytes(dataUrl) : undefined;
  return b && b.length <= 170_000 ? b : undefined;
};
/** The read's share of a resolver call (Forge stops a resolver at 25 s). */
const RESOLVER_LOOK_MS = 20_000;
/** The plan's critical marks: text only, so a short wait; past it the plan is saved with the page's flags alone. */
const CRITICAL_MS = 8_000;
const clamp01 = (n: number) => Math.max(0.05, Math.min(0.95, Number(n)));

/** Crew phones stay with the builder's setup screens; every other view gets the work order without them. */
/**
 * A work order as this viewer may see it. Crew phones and the roster never leave the server. The customer's money
 * (labour and material rates, the BOQ with its rates and norms, retention) only for QA, the approver and a Jira admin,
 * or a contractor on their own work order. seeAll: the viewer is site staff or a Jira admin (moneyViewer).
 */
export function forViewer(w: WorkOrder, v: Viewer | undefined, seeAll: boolean): WorkOrder {
  const { crew: _crew, roster: _roster, ...rest } = w;
  const own = v?.persona === 'contractor' && !!v.company && v.company === w.contractorName;
  if (own || (seeAll && v?.persona === 'developer')) return rest;
  const { labourRate: _l, materialRates: _m, boq: _b, retentionPct: _r, ...shown } = rest;
  return shown;
}
/** Persona view for an account. Demo mode: whatever was picked (saved). Otherwise contractors get the contractor view. */
function personaView(accountId: string, role: Role, s: Settings, saved: PersonaView | undefined): PersonaView {
  if (s.demoMode) {
    if (saved?.persona === 'tenant') return { persona: 'tenant', unitId: saved.unitId || DEFAULT_TENANT_UNIT };
    if (role === 'contractor') return { persona: 'contractor', company: saved?.company || DEFAULT_COMPANY };
    return { persona: 'developer' };
  }
  if (role === 'contractor') return { persona: 'contractor', company: s.companyMap?.[accountId] };
  return { persona: 'developer' };
}
const wosFor = (wos: WorkOrder[], woId: string) => wos.find((w) => w.woId === woId)?.contractorName;

function unitOf(unitId: string) {
  const m = /^([A-Z])-(\d{2})-/.exec(unitId)!;
  return { tower: m[1], floor: Number(m[2]) };
}

/** "Starter SP-EN-01 Window or door water ingress" reads as "Window or door water ingress": the title without its owner and id. */
export function plainProcedureName(title: string, procedureId: string): string {
  const i = title.indexOf(procedureId);
  const rest = (i >= 0 ? title.slice(i + procedureId.length) : title).trim();
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : title;
}

/** The Jira title: "[Unit 1204, Master bath] Water seeping...". unit: what a person reads (unitWords), never the stored id. */
export function snagSummary(unit: string, room: string, raw: string): string {
  const t = raw.replace(/\s+/g, ' ').trim();
  return `[${unit}, ${room}] ${t.length > 90 ? t.slice(0, 87) + '...' : t}`;
}

export function snagDescription(unit: string, room: string, discipline: string, wo: WorkOrder | undefined, raw: string): string {
  return `${raw}\n\nWhere: ${unit}, ${room}\nTrade: ${tradeName(discipline)}\nWork order: ${wo ? `${wo.woId} (${wo.contractorName}, ${tradeName(wo.discipline)})` : 'none'}\n\nRaised with SmartSnagFix. This issue closes only when every repair step is proven and signed (see the SmartSnagFix panel).`;
}

/**
 * A seeded item's Jira summary and description. A seeded owner report reads like one from the owner app, labelled as a
 * fictional demo report.
 */
function seedIssueText(sn: SeedSnag, wo: WorkOrder): { summary: string; description: string } {
  const unit = unitWords(undefined, sn.unitId);
  const summary = snagSummary(unit, sn.room, sn.rawText);
  const description = snagDescription(unit, sn.room, sn.discipline, wo, sn.rawText);
  if (!sn.ownerReport) return { summary, description };
  return { summary: `[Owner report] ${summary}`, description: `Reported by the homeowner through SmartSnagFix. Needs the site engineer's review.\n\n${description}` };
}

/** The "raised" audit row of a seeded item: by the seed's QA, or by the owner for a seeded owner report. */
function seedRaisedAudit(sn: SeedSnag, snag: Snag): AuditEntry {
  const detail = { ...(sn.ownerReport ? { seeded: true, source: 'tenant', unitId: snag.unitId, room: snag.room } : sn.phone ? { seeded: true, source: 'field', pointed: true } : { seeded: true }), ...(snag.comebackOf ? { comebackOf: snag.comebackOf } : {}) };
  return { key: `${snag.issueKey}#${snag.raisedAt}#seed`, issueKey: snag.issueKey, at: snag.raisedAt, actor: snag.raisedBy, action: 'raised', detail };
}

/**
 * The audit entries a seeded chain's stored records imply, with the same actors and times, so a fresh demo reads as a
 * full decision thread. Nothing here is made up beyond what the records say happened.
 */
export function seedChainAudit(sn: SeedSnag, chain: Pick<ReturnType<typeof buildSeedChain>, 'snag' | 'rca' | 'plan' | 'records' | 'payer'> & { ledger?: LedgerEntry }): AuditEntry[] {
  const { snag, rca, plan, records, payer, ledger } = chain;
  const key = snag.issueKey;
  const out: AuditEntry[] = [seedRaisedAudit(sn, snag)];
  const add = (at: string | undefined, actor: string | undefined, action: string, detail?: unknown) => {
    // Zero-padded order: entries at the same time keep the chain's order when sorted by key.
    if (at && actor) out.push({ key: `${key}#${at}#seed-${String(out.length).padStart(2, '0')}`, issueKey: key, at, actor, action, detail: { seeded: true, ...(detail as object) } });
  };
  const plus = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
  const orig = sn.comebackOf !== undefined ? SEED_SNAGS[sn.comebackOf] : undefined;
  const proc = orig && PROCEDURES.find((d) => d.discipline === orig.discipline);
  // An owner's written notice was accepted at triage by the seed's QA a few minutes after it came in.
  if (snag.triage === 'accepted') add(plus(snag.raisedAt, 6), SEED_ACTORS.qa, 'triage_accepted', { discipline: snag.discipline, woId: snag.woId });
  if (snag.comebackOf && sn.failedStep && proc) add(plus(snag.raisedAt, 4), SEED_ACTORS.qa, 'comeback_step_marked', { stepId: `${proc.procedureId}#${sn.failedStep.stepNo}`, reason: sn.failedStep.note, comebackOf: snag.comebackOf });
  if (rca) add(rca.recordedAt, rca.recordedBy, 'rca_recorded', { causeClass: rca.causeClass, method: rca.method });
  if (rca?.status === 'confirmed') add(rca.confirmedAt, rca.confirmedBy, 'rca_confirmed');
  if (plan) {
    const before = rca?.confirmedAt ?? rca?.recordedAt ?? snag.raisedAt;
    // The plan has no time of its own: half an hour before its approval, never before the cause it follows.
    const at = plan.approvedAt ? new Date(Math.min(Date.parse(plan.approvedAt), Math.max(Date.parse(before), Date.parse(plan.approvedAt) - 30 * 60_000))).toISOString() : plus(before, 5);
    add(at, plan.proposedBy, 'plan_proposed', { procedureId: plan.procedureId, steps: plan.stages.length });
    if (plan.status === 'approved') add(plan.approvedAt, plan.approvedBy, 'plan_approved', { removals: 0 });
  }
  for (const r of records) {
    const status = r.witnessBy ? 'witness_pending' : r.headcountBy ? 'headcount_pending' : 'verified';
    add(r.recordedAt, r.recordedBy, `stage_${status}`, { seq: r.seq, stepId: r.stepId, recordKey: r.key, reading: r.reading, ...(r.crew !== undefined ? { crew: r.crew } : {}), ...(r.claimFlag ? { claimFlag: r.claimFlag, claimReason: r.claimReason } : {}) });
    if (r.witnessBy) add(r.witnessAt, r.witnessBy, 'stage_witnessed', { seq: r.seq });
    if (r.headcountBy) add(r.headcountAt, r.headcountBy, 'crew_confirmed', { seq: r.seq, crewSeen: r.witnessCrew });
    if (r.measuredBy) add(r.measuredAt, r.measuredBy, 'quantity_measured', { seq: r.seq, measuredQty: r.measuredQty });
    if (r.claimDecision) add(r.claimReviewedAt, r.claimReviewedBy, r.claimDecision === 'accepted' ? 'claim_accepted' : 'claim_sent_back', { seq: r.seq, recordKey: r.key });
  }
  // A close asked for once that many steps were in, and refused with these steps missing (as requestClose records it).
  const stepsOf = PROCEDURES.find((d) => d.discipline === (orig ?? sn).discipline)?.steps ?? [];
  const bySeq = [...records].sort((a, b) => a.seq - b.seq);
  for (const r of sn.refusedCloses ?? []) {
    const last = bySeq[r.after - 1];
    if (!last || bySeq.length < r.after) continue;
    // After everything on that step (its witness, count or claim review), so the refusal names only the steps still to do.
    const after = [last.recordedAt, last.witnessAt, last.headcountAt, last.claimReviewedAt].filter((x): x is string => !!x).sort().at(-1)!;
    add(plus(after, 25), SEED_ACTORS.qa, 'close_refused', { missing: r.steps.length, steps: r.steps.map((no) => ({ no, ...(stepsOf[no - 1] ? { name: stepsOf[no - 1].name } : {}) })) });
  }
  if (snag.signedAt) {
    add(snag.signedAt, snag.signedBy, 'signed');
    add(snag.signedAt, snag.signedBy, 'closed', { jiraMoved: true });
  }
  if (payer) {
    add(payer.draftedAt, 'agent', 'payer_drafted', { basis: payer.basis });
    if (payer.status === 'confirmed') add(payer.confirmedAt, payer.confirmedBy, 'payer_confirmed');
  }
  if (ledger?.noticeHow === 'notice') add(ledger.noticeAt, SEED_ACTORS.approver, 'cure_noticed', { woId: ledger.woId });
  if (ledger?.charge) add(ledger.charge.draftedAt, ledger.charge.draftedBy, 'charge_drafted', { woId: ledger.woId, amount: ledger.charge.amount });
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
}

/** Seeded claims sit at the allowance (most of the material) unless the seed asks for a variance. */
function seedClaim(step: Step, variance?: { crew?: number; materialQty?: number }): Partial<StageRecord> {
  const r = checkClaim(step, {
    crew: variance?.crew ?? step.crewMax,
    materialQty: variance?.materialQty ?? (step.material ? Number((step.material.max * 0.8).toFixed(1)) : undefined),
  });
  return r.ok ? r.fields : {};
}

/** Builds a consistent seeded chain for a target state. */
/** The key of the seeded comeback of seeded item i, if one came back. */
const seedCameBackAs = (i: number, keys: string[]) => keys[SEED_SNAGS.findIndex((x) => x.comebackOf === i)];

export function buildSeedChain(sn: SeedSnag, key: string, wo: WorkOrder, procedure: Procedure | undefined, nowMs: number, comebackOf?: string, timeZone = rulesFor().timeZone, cameBackAs?: string) {
  // Seeded work happens in site hours in the property's time zone: from 8 AM on the report day, Monday to Saturday.
  const tz = timeZone;
  const notSunday = (ms: number, dir: 1 | -1) => {
    let x = ms;
    while (localParts(x, tz).weekday === 0) x = atLocal(x, tz, 8, localParts(x, tz).minute, dir);
    return x;
  };
  const t0 = notSunday(atLocal(nowMs - sn.daysAgo * 24 * HOUR, tz, 8), -1);
  // Nothing seeded is later than an hour ago, and never at night: the latest site-hours time before that.
  const latest = lastSiteTime(nowMs - HOUR, tz);
  let t = t0;
  let slot = 0;
  // A few minutes past the hour, so a history doesn't read as one stamp per round hour.
  const JITTER = [0, 14, 27, 9, 41, 22, 35, 5, 18, 31];
  // Next time on site: gapHours later (a step about two hours on; a witness or a count half an hour on), or 8 AM the
  // next working day when that would run past 4:45 PM.
  const at = (gapHours = 2) => {
    slot++;
    t += gapHours * HOUR + (gapHours >= 2 ? JITTER[slot % JITTER.length] * 60_000 : 0);
    if (localHour(t, tz) >= SITE_CLOSE_HOUR - 0.25 || localHour(t, tz) < SITE_OPEN_HOUR) t = notSunday(atLocal(t, tz, 8, JITTER[slot % JITTER.length], localHour(t, tz) < SITE_OPEN_HOUR ? 0 : 1), 1);
    return new Date(Math.min(t, latest)).toISOString();
  };
  const raisedAt = new Date(Math.min(t0, latest)).toISOString();
  const snag: Snag = { issueKey: key, unitId: sn.unitId, room: sn.room, discipline: sn.discipline, rawText: sn.rawText, state: 'raised', raisedBy: SEED_ACTORS.qa, raisedAt, woId: wo.woId, pinX: sn.pinX, pinY: sn.pinY, ...(comebackOf ? { comebackOf } : {}), ...(cameBackAs ? { cameBackAs } : {}), ...(sn.urgent ? { urgent: true } : {}), ...(sn.notice ? { stage: 'warranty' as const, noticeAt: raisedAt, source: 'tenant' as const, triage: 'accepted' as const } : {}) };
  // An owner's written notice comes with their own photo, from the item's own sample set.
  if ((sn.notice || sn.sampleCompare || sn.phone) && sn.photoSet) snag.photoKey = seedPhotoKey(key, 'raised', sn.photoSet);
  // Captured on the phone, triaged by the seed's QA: the sample clip goes with it (the read is an issue property).
  if (sn.phone) Object.assign(snag, { source: 'field', triage: 'accepted', clip: { ...SAMPLE_CLIP } });
  // An owner's report from their own home, as the owner app makes it: waiting for QA triage, with the owner's photo.
  if (sn.ownerReport) Object.assign(snag, { raisedBy: TENANT_ACTOR(sn.unitId), source: 'tenant', triage: 'pending', stage: 'warranty', lane: laneFor(sn.discipline, sn.rawText), photoKey: seedOwnerPhotoKey(key, sn.ownerReport.photo) });
  const order: SnagState[] = ['raised', 'rca_recorded', 'rca_confirmed', 'plan_approved', 'in_progress', 'chain_complete', 'signed', 'closed'];
  const target = sn.target === 'closed' ? 'closed' : (sn.target as SnagState);
  const reach = (s: SnagState) => order.indexOf(target) >= order.indexOf(s);
  let rca: Rca | undefined;
  let plan: FixPlan | undefined;
  const records: StageRecord[] = [];
  let payer: PayerDraft | undefined;
  if (!procedure) return { snag, rca, plan, records, payer };

  const causeClass: CauseClass = sn.causedBy ? 'other_trade' : sn.discipline === 'electrical' ? 'design' : 'workmanship';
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
    ...(sn.causedBy ? { causedByWo: sn.causedBy.woId } : {}),
    note: sn.causedBy?.note ?? (sn.discipline === 'electrical' ? 'Point installed to an earlier drawing revision.' : 'Joint or membrane failure at the wet area, found on inspection.'),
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
  // A timed test (the 24 h ponding test, the held pressure test) runs its full period before the next step starts.
  let waitUntil = 0;
  for (let i = 0; i < n; i++) {
    const st = stages[i];
    const step = procedure.steps.find((s) => s.stepId === st.stepId)!;
    if (t < waitUntil) t = waitUntil;
    const recordedAt = at();
    const period = /^(\d+(?:\.\d+)?)\s*h/.exec(step.limit?.period ?? '');
    if (period) waitUntil = Date.parse(recordedAt) + Number(period[1]) * HOUR;
    // A held pressure test that passes holds: 0 psi drop. Other "at most" readings sit well inside their limit.
    const reading = step.limit ? (step.limit.op === '<=' ? (/drop/i.test(step.limit.unit) ? 0 : Number((step.limit.value * 0.4).toFixed(2))) : step.limit.value * 50) : undefined;
    const r: StageRecord = {
      key: `${key}#${st.seq}#1`,
      issueKey: key,
      seq: st.seq,
      attempt: 1,
      stepId: st.stepId,
      photoKey: seedPhotoKey(key, st.seq, sn.photoSet),
      photoSha: fakeSha(`${key}-${st.seq}`),
      pinRoom: sn.room,
      recordedBy: SEED_ACTORS.contractor,
      recordedAt,
      // The sample photo was taken on site a little before it was recorded.
      capturedAt: new Date(Date.parse(recordedAt) - 20 * 60_000).toISOString(),
      pass: true,
      seeded: true,
      ...(reading !== undefined ? { reading, readingUnit: step.limit!.unit } : {}),
      ...seedClaim(step, sn.claim?.seq === st.seq ? sn.claim : undefined),
    };
    r.doorCheck = 'ok';
    r.receivedAt = recordedAt;
    if (step.witness) {
      r.witnessBy = SEED_ACTORS.witness;
      r.witnessAt = at(0.5);
      r.witnessDecision = 'witnessed';
    }
    // Quantities the seed asks for: the contractor's on the work step, the witness's measure at the hold point.
    const q = sn.qty?.find((x) => x.seq === st.seq);
    if (q && step.quantity) {
      const boqCode = boqCodeFor(wo.boq, procedure.procedureId, step.quantity.unit);
      if (q.qty !== undefined) Object.assign(r, { qty: q.qty, qtyUnit: step.quantity.unit });
      if (q.measuredQty !== undefined) Object.assign(r, { measuredQty: q.measuredQty, measuredBy: SEED_ACTORS.witness, measuredAt: r.witnessAt ?? at(0.5) });
      if (boqCode) r.boqCode = boqCode;
    }
    // Sampled or over-allowance crew claims were counted on site by QA (the same number the contractor claimed).
    if (needsHeadcount(step, r)) {
      // On the demo's variance step QA counted what the muster counted (fewer than claimed).
      r.witnessCrew = sn.claim?.seq === st.seq && sn.claim.seen !== undefined ? sn.claim.seen : r.crew;
      r.headcountBy = SEED_ACTORS.qa;
      r.headcountAt = at(0.5);
    }
    records.push(r);
  }
  if (n > 0) snag.state = 'in_progress';
  if (target === 'in_progress' || target === 'plan_approved') return { snag, rca, plan, records, payer };
  // A claim over the allowance holds the chain until an engineer checks it.
  if (records.some((r) => claimPending(r))) return { snag, rca, plan, records, payer };
  snag.state = 'chain_complete';
  if (target === 'chain_complete') return { snag, rca, plan, records, payer };
  snag.state = 'closed';
  if (t < waitUntil) t = waitUntil;
  snag.signedBy = SEED_ACTORS.witness;
  snag.signedAt = at();
  const causedByContractor = sn.causedBy ? WORK_ORDERS.find((w) => w.woId === sn.causedBy!.woId)?.contractorName : undefined;
  const d = draftPayer({ issueKey: key, causeClass, snagWoId: wo.woId, snagContractor: wo.contractorName, ...(sn.causedBy ? { causedByWo: sn.causedBy.woId, causedByContractor } : {}), now: at(0.5) });
  if (d.ok) payer = { ...d.draft, status: 'confirmed', confirmedBy: SEED_ACTORS.approver, confirmedAt: at(0.5) };
  return { snag, rca, plan, records, payer, ledger: seedLedger(snag, rca, plan, records, procedure, wo, payer, causedByContractor, nowMs) };
}

/**
 * The seeded ledger row of a closed item whose who pays charges a work order. Its own contractor was told at the raise
 * (and cured it); the back-charge example was noticed at the cause and drafted 10 days after, once the cure period ran out.
 */
function seedLedger(snag: Snag, rca: Rca, plan: FixPlan | undefined, records: StageRecord[], procedure: Procedure, wo: WorkOrder, payer: PayerDraft | undefined, causedByContractor: string | undefined, nowMs: number): LedgerEntry | undefined {
  if (!payer?.payerWoId || !CHARGEABLE.includes(payer.payerKind)) return undefined;
  const price = repairAmount(billRows({ snag, rca, plan, records, procedure }, () => 'engineer'), wo);
  const other = payer.payerKind === 'back_charge';
  const noticeAt = other ? rca.confirmedAt! : snag.raisedAt;
  const entry: LedgerEntry = {
    issueKey: snag.issueKey, unitId: snag.unitId, room: snag.room, woId: payer.payerWoId, contractor: other ? causedByContractor ?? payer.payerWoId : wo.contractorName,
    basis: payer.basis, payerKind: payer.payerKind, noticeAt, noticeHow: other ? 'notice' : 'assigned',
    ...(price.amount !== undefined ? { amount: price.amount } : {}), ...(price.note ? { amountNote: price.note } : {}), currency: 'USD',
  };
  if (other && price.amount !== undefined) entry.charge = { amount: price.amount, draftedBy: SEED_ACTORS.approver, draftedAt: new Date(Math.min(nowMs - 2 * DAY_MS, Date.parse(noticeAt) + 10 * DAY_MS)).toISOString() };
  return entry;
}
const DAY_MS = 86_400_000;

export { roomsFor };

export type ActivityCheckpoint = { state: 'waiting' | 'approved' | 'rejected'; text: string };
/** times: identical calls in a row shown once (groupRepeats), since: the oldest of them. */
export type ActivityRow = ActivityEntry & { byName: string; unitId?: string; checkpoint?: ActivityCheckpoint; times?: number; since?: string };
function planCheckpoint(plan: FixPlan | undefined, name: (a: string | undefined) => string): ActivityCheckpoint | undefined {
  if (!plan) return undefined;
  if (plan.status === 'approved') return { state: 'approved', text: `Approved by ${name(plan.approvedBy) || 'an engineer'}` };
  if (plan.status === 'returned') return { state: 'rejected', text: 'Sent back by an engineer' };
  return { state: 'waiting', text: 'Waiting for an engineer to approve' };
}
function payerCheckpoint(payer: PayerDraft | undefined, name: (a: string | undefined) => string): ActivityCheckpoint | undefined {
  if (!payer) return undefined;
  return payer.status === 'confirmed' ? { state: 'approved', text: `Confirmed by ${name(payer.confirmedBy) || 'the approver'}` } : { state: 'waiting', text: 'Waiting for the approver' };
}

/** A demo item whose demo was put away by an own property: never closes, and says how to get the demo back. */
export function parkedDemoMessage(issueKey: string, s: Pick<Settings, 'parkedDemo' | 'property'>): string | undefined {
  if (!s.parkedDemo?.seedKeys.includes(issueKey)) return undefined;
  return `${issueKey} is a Skyline item. Skyline is put away while ${s.property?.name ?? 'your own property'} is set up here. To open it again: SmartSnagFix, Settings, Bring Skyline back.`;
}

/** The punch item a photo key belongs to: <ISSUE>/<hash> or seed/<ISSUE>/..., else undefined (not a punch item photo). */
export function photoIssueKey(key: string): string | undefined {
  const m = /^(?:([A-Z][A-Z0-9]+-\d+)\/[^/]+|seed\/([A-Z][A-Z0-9]+-\d+)(?:\/[^/]+){1,2})$/.exec(key);
  return m?.[1] ?? m?.[2];
}
