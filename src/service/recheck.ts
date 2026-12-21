// Re-check: the site engineer goes back to an item that was claimed as done and says, with a new photo, whether it is
// still fixed (docs/planning SCENARIOS-DEEPDIVE-15DEC.md, sections 1 to 3). Rules decide the branch from the item's
// state on the server, never from what the phone thinks: a signed item opens a linked comeback (the signed record is
// never edited), an item at Ready to sign or Being fixed goes back in place with the picked step and the steps after
// it sent back. A re-check can only add work and block a close; it never approves, signs or lifts a gate.
// Also here: the status property the phones' My reports read, and the small field cases around it (no access, a
// duplicate, a wrong unit, an item reopened or edited in plain Jira).
import { fail, ok, type AuditEntry, type FixPlan, type Procedure, type Rca, type Result, type Role, type Snag, type StageRecord, type Unit } from '../core/types';
import { latestRecords } from '../core/gate';
import { afterStageChange, DONE_STATES } from '../core/state';
import { actorId, personOf } from '../core/sod';
import { captureTimeProblem } from '../core/exif';
import { photoSha } from '../core/photo';
import { findWorkOrder } from '../core/scope';
import { STATUS_PROP, statusProp, statusWordOf, type StatusWord } from '../core/status';
import type { ComebackStep } from '../core/comebacks';
import type { Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

type Chain = { snag: Snag; rca?: Rca; plan?: FixPlan; records: StageRecord[]; procedure?: Procedure };
type Photo = { photoKey: string; sha: string; exifAt?: string };

/** What the desk needs from HandoverService. Built inside the service so its private helpers stay private. */
export type RecheckHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  guard: (v: Viewer | undefined, snag: Snag) => Promise<Result<never> | null>;
  commit: (ops: import('./ports').AtomicOp[]) => Promise<void>;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  storedPhoto: (issueKey: string, photoKey: unknown) => Promise<Photo | null>;
  failedStepOf: (sn: Snag, p: { failedStep?: unknown; failedReason?: unknown }, actor: string, at: string) => Promise<ComebackStep | Result<never> | undefined>;
  autoPlan: (caller: Caller, snag: Snag) => Promise<unknown>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
  /** Summary and description for a Jira issue about this item at this place. */
  words: (unitId: string, room: string, discipline: string, woId: string, raw: string) => Promise<{ summary: string; description: string }>;
  /** Tells the contractor (portal) and the original signer (a mention) that a re-check found it not fixed. */
  tellRecheck: (p: { original: Snag; actor: string; note: string; comeback?: string; seq?: number }) => Promise<Told>;
};

export type Verdict = 'not_fixed' | 'still_fixed';
export type RecheckInput = { issueKey: string; verdict: Verdict; photoKey?: string; capturedAt?: string; note?: string; failedStep?: unknown; urgent?: unknown; /** The phone's photo was picked from the gallery. */ picked?: boolean };
/** Who was told, so the panel never claims a notice nobody got. */
export type Told = { contractor: boolean; signer: boolean };
export type RecheckResult = { verdict: Verdict; branch: 'comeback' | 'reopened' | 'passed'; comeback?: string; seq?: number; told?: Told };

/** Re-check, a duplicate, a move: the site engineer (QA). Never a contractor or an owner. */
const CHECKS: Role[] = ['qa'];
/** States where something was claimed as done: a re-check has something to look at. */
const RECHECKABLE = ['signed', 'closed', 'no_defect', 'chain_complete', 'in_progress'];
/** A meta key per capture issue that was a re-check: the update events after it never run it twice. */
const CAPTURE_DONE = 'recheckCapture:';
const STATUS_RETRY = 'statusRetry:';
/** The app's own summary rewrite (a move): the update event it causes is not "edited in Jira". */
export const APP_EDIT = 'appEdit:';
const APP_EDIT_MS = 10 * 60_000;

/** An Atlassian account (not an owner, a WhatsApp number, a seeded person or the agent). */
const isAccount = (person: string) => !!person && !/^(tenant|wa|demo):/.test(person) && person !== 'agent' && person !== 'smartsnagfix';

export class RecheckDesk {
  constructor(private h: RecheckHost) {}

  // ---------- the comeback both doors open (the owner's "Is it fixed? No" and a re-check) ----------
  /**
   * A new punch item linked to a done one, with the full procedure: the owner's No (source tenant, waits for QA to mark
   * the failed step) or a re-check (source field, raised by the re-checker, so they can never sign it). issueKey: an
   * issue that already exists (the phone's capture issue becomes the comeback, so no second issue is made).
   */
  async openComeback(sn: Snag, p: { actor: string; raw: string; why: string; source: 'tenant' | 'field'; issueKey?: string; photo?: Photo; failedSeq?: number; note?: string; urgent?: boolean; accountId?: string }): Promise<{ issueKey: string; marked: boolean }> {
    const raw = p.raw.slice(0, 2000);
    const [s, unit, words] = await Promise.all([this.h.store.getSettings(), this.h.store.getUnit(sn.unitId), p.issueKey ? undefined : this.h.words(sn.unitId, sn.room, String(sn.discipline), sn.woId, raw)]);
    const now = this.h.now();
    const issueKey = p.issueKey ?? (await this.h.deps.jira.createIssues(s.projectKey!, s.issueTypeName || 'Task', [{ ...words!, description: `${raw}\n\n${p.why} The full procedure applies.` }]))[0];
    const handover = unit?.handoverDate ?? s.possessionDate;
    const owner = p.source === 'tenant';
    const back: Snag = {
      issueKey, unitId: sn.unitId, room: sn.room, discipline: sn.discipline, rawText: raw, state: 'raised', raisedBy: p.actor, raisedAt: now, woId: sn.woId,
      source: p.source, triage: 'pending', stage: owner ? 'warranty' : handover && now >= handover ? 'warranty' : 'before_handover', lane: 'proven', comebackOf: sn.issueKey,
      ...(owner ? { ownerRequestKey: sn.ownerRequestKey, ownerNotified: 'Reported again' } : {}),
      ...(p.urgent ? { urgent: true } : {}),
    };
    if (p.photo) {
      // The re-check photo is the comeback's raise photo: the same bytes, kept under the new item.
      const dataUrl = await this.h.store.getPhoto(p.photo.photoKey);
      if (dataUrl) {
        back.photoKey = `${issueKey}/${p.photo.sha.slice(0, 16)}`;
        await this.h.store.putPhoto(back.photoKey, dataUrl);
      }
    }
    // A re-check that names the failed step routes the comeback straight away (QA already marked it); else QA marks it at triage.
    const stepId = p.failedSeq !== undefined ? (await this.h.store.getPlan(sn.issueKey))?.stages.find((x) => x.seq === p.failedSeq)?.stepId : undefined;
    const mark = stepId && p.note ? await this.h.failedStepOf(back, { failedStep: stepId, failedReason: p.note.replace(/\s+/g, ' ').trim().slice(0, 200) }, p.actor, now) : undefined;
    const marked = !!mark && !('ok' in mark);
    if (marked) back.triage = 'accepted';
    // The Jira link is output only: it goes beside the save.
    const linked = this.h.deps.jira.linkIssues(sn.issueKey, issueKey).catch(() => undefined);
    await this.h.commit([
      { kind: 'snag', value: back },
      // The back-link on the original, so its panel reads the comeback without scanning every item.
      { kind: 'snag', value: { ...sn, cameBackAs: issueKey } },
      { kind: 'audit', value: await this.h.audit(issueKey, p.actor, 'raised', { source: p.source, comebackOf: sn.issueKey, ...(p.source === 'field' ? { recheck: true, unitId: sn.unitId, room: sn.room } : {}) }) },
      ...(marked ? [{ kind: 'audit' as const, value: await this.h.audit(issueKey, p.actor, 'comeback_step_marked', { stepId: (mark as ComebackStep).stepId, reason: (mark as ComebackStep).note, comebackOf: sn.issueKey }) }] : []),
    ]);
    await linked;
    if (marked) {
      await this.h.store.putMeta('comebackSteps', { ...((await this.h.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {}), [issueKey]: mark as ComebackStep });
      await this.h.autoPlan({ accountId: p.accountId ?? personOf(p.actor) }, back);
    }
    return { issueKey, marked };
  }

  // ---------- re-check, from the panel ----------
  async recheckItem(caller: Caller, p: RecheckInput): Promise<Result<RecheckResult>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.h.loadChain(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.h.guard(v, c.snag);
      if (blocked) return blocked;
      if (!CHECKS.includes(v.role as Role)) return fail('FORBIDDEN_ROLE', 'The site engineer re-checks a fix. Switch to Site engineer.');
      const photo = await this.h.storedPhoto(c.snag.issueKey, p?.photoKey);
      if (!photo) return fail('VALIDATION', 'Take a new photo of the same spot first.');
      // The app stamps the photo when it is taken; the photo's own EXIF time wins when its bytes still carry one.
      const late = captureTimeProblem(photo.exifAt ?? p?.capturedAt, c.snag.signedAt ?? c.snag.raisedAt, this.h.now(), c.snag.signedAt ? 'it was signed' : undefined);
      if (late) return fail('VALIDATION', late);
      return this.core(v.actorId, c, { ...p, photo }, { accountId: v.accountId });
    });
  }

  /** One rule for both doors: the item's state on the server decides the branch. */
  private async core(actor: string, c: Chain, p: RecheckInput & { photo: Photo }, opts: { accountId: string; captureKey?: string }): Promise<Result<RecheckResult>> {
    const sn = c.snag;
    if (p.verdict !== 'not_fixed' && p.verdict !== 'still_fixed') return fail('VALIDATION', 'Say Not fixed or Still fixed.');
    if (!RECHECKABLE.includes(sn.state)) return fail('INVALID_STATE', `Nothing has been claimed as done on ${sn.issueKey} yet, so there is nothing to re-check.`);
    const note = String(p.note ?? '').replace(/\s+/g, ' ').trim();
    if (p.verdict === 'not_fixed' && (note.length < 5 || note.length > 1000)) return fail('VALIDATION', 'Say what is still wrong (5 to 1000 characters).');
    if (note.length > 1000) return fail('VALIDATION', 'Keep the note under 1000 characters.');
    // A new photo: never a step's proof, the raise photo, or a photo already sent with a re-check of this item.
    const reused = await this.h.store.findRecordByPhotoSha(p.photo.sha);
    if (reused) return fail('VALIDATION', `This photo was already used on ${reused.issueKey} step ${reused.seq}. Take a new one.`);
    const audit = await this.h.store.listAudit(sn.issueKey);
    if (sn.photoKey?.endsWith(`/${p.photo.sha.slice(0, 16)}`) || audit.some((a) => (a.detail as { sha?: string } | undefined)?.sha === p.photo.sha)) return fail('VALIDATION', 'This photo was already sent for this item. Take a new one.');
    const before = this.lastProof(c);
    const urgent = p.urgent === true;
    const evidence = { photoKey: p.photo.photoKey, sha: p.photo.sha, ...(before ? { beforeKey: before.photoKey, beforeAt: before.at, beforeHint: before.hint.slice(0, 200) } : {}), ...(note ? { reason: note.slice(0, 1000) } : {}), ...(urgent ? { urgent } : {}), ...(opts.captureKey ? { capture: opts.captureKey } : {}), ...(p.picked ? { picked: true } : {}) };
    const done = DONE_STATES.includes(sn.state) || sn.state === 'signed';
    const cleared: Partial<Snag> = sn.reopenedInJira ? { reopenedInJira: undefined } : {};

    if (p.verdict === 'still_fixed') {
      if (sn.state === 'no_defect' || sn.state === 'in_progress') return fail('INVALID_STATE', `${sn.issueKey} is not marked fixed, so there is nothing to confirm.`);
      await this.h.commit([{ kind: 'snag', value: { ...sn, ...cleared } }, { kind: 'audit', value: await this.h.audit(sn.issueKey, actor, 'recheck_passed', evidence) }]);
      // Moved out of Done in plain Jira and a person found it still fixed: Done again (the validator lets a signed item through).
      if (sn.reopenedInJira) await this.h.deps.jira.transition(sn.issueKey, 'done').catch(() => false);
      return ok({ verdict: p.verdict, branch: 'passed' as const });
    }

    if (done) {
      const again = (await this.h.store.listSnags()).find((x) => x.comebackOf === sn.issueKey);
      if (again) return fail('INVALID_STATE', `${sn.issueKey} already came back as ${again.issueKey}. Re-check ${again.issueKey} instead.`);
      const failedSeq = this.pickSeq(c, p.failedStep);
      if (failedSeq && 'ok' in failedSeq) return failedSeq;
      const noDefect = sn.state === 'no_defect';
      const raw = noDefect ? `Was signed off as no defect: ${sn.issueKey}. ${note}` : `Came back after ${sn.issueKey}: ${note}`;
      const back = await this.openComeback(sn, { actor, raw, why: `A re-check found ${sn.issueKey} not fixed.`, source: 'field', issueKey: opts.captureKey, photo: p.photo, failedSeq: failedSeq?.seq, note, urgent, accountId: opts.accountId });
      // The owner's request follows the repair, as with the owner's own No; the owner is told QA reopened it.
      const owner = sn.ownerRequestKey;
      await this.h.commit([
        { kind: 'snag', value: { ...sn, ...cleared, cameBackAs: back.issueKey, ...(owner ? { ownerRequestKey: undefined } : {}) } },
        { kind: 'audit', value: await this.h.audit(sn.issueKey, actor, 'recheck_not_fixed', { ...evidence, comeback: back.issueKey }) },
      ]);
      if (owner) {
        const cur = await this.h.store.getSnag(back.issueKey);
        if (cur) await this.h.store.atomically([{ kind: 'snag', value: { ...cur, ownerRequestKey: owner, ownerNotified: 'Reported again' } }]);
        await this.h.deps.jira.commentOnRequest(owner, `We checked ${sn.issueKey} again and it is not fixed yet. We reopened it as ${back.issueKey}; this time every repair step is checked.`).catch(() => undefined);
      }
      const told = await this.h.tellRecheck({ original: sn, actor, note, comeback: back.issueKey });
      return ok({ verdict: p.verdict, branch: 'comeback' as const, comeback: back.issueKey, told });
    }

    // Ready to sign or Being fixed: the picked step (else the last one recorded) and every step after it go back, so the
    // order rule holds when they are recorded again; each needs a photo taken after this re-check.
    const live = c.records.filter((r) => !r.superseded);
    if (!live.length) return fail('INVALID_STATE', `No step is recorded on ${sn.issueKey} yet, so there is nothing to re-check.`);
    const picked = this.pickSeq(c, p.failedStep);
    if (picked && 'ok' in picked) return picked;
    const seq = sn.lane === 'quick' ? 1 : picked?.seq ?? Math.max(...live.map((r) => r.seq));
    const now = this.h.now();
    const ops: import('./ports').AtomicOp[] = live.filter((r) => r.seq >= seq).map((r) => ({ kind: 'record' as const, value: { ...r, superseded: true } }));
    ops.push(
      { kind: 'snag', value: { ...sn, ...cleared, state: afterStageChange(false), recheckAt: now, ...(urgent ? { urgent: true } : {}) } },
      { kind: 'audit', value: await this.h.audit(sn.issueKey, actor, 'recheck_not_fixed', { ...evidence, seq }) },
    );
    await this.h.commit(ops);
    const told = await this.h.tellRecheck({ original: sn, actor, note, seq });
    return ok({ verdict: p.verdict, branch: 'reopened' as const, seq, told });
  }

  /** The step the re-checker picked, by its plan number; undefined when none was picked. */
  private pickSeq(c: Chain, raw: unknown): { seq: number } | Result<never> | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    const seq = Number(raw);
    const plan = (c.plan?.stages ?? []).filter((s) => !s.removed);
    if (c.snag.lane === 'quick') return { seq: 1 };
    if (!Number.isInteger(seq) || !plan.some((s) => s.seq === seq)) return fail('VALIDATION', `Step ${String(raw).slice(0, 10)} is not a step of ${c.snag.issueKey}'s plan.`);
    return { seq };
  }

  /** The last proof photo of the work being re-checked, for the trail's side-by-side (the signed state, or the last step). */
  private lastProof(c: Chain): { photoKey: string; at: string; hint: string } | undefined {
    const recs = [...latestRecords(c.records).values()].filter((r) => r.photoKey).sort((a, b) => b.seq - a.seq);
    const r = recs[0];
    // hint: the step's name, which picks the demo's labelled sample drawing for a seeded photo.
    if (r?.photoKey) return { photoKey: r.photoKey, at: c.snag.signedAt ?? r.recordedAt, hint: c.procedure?.steps.find((x) => x.stepId === r.stepId)?.name ?? c.snag.rawText };
    return c.snag.photoKey ? { photoKey: c.snag.photoKey, at: c.snag.raisedAt, hint: c.snag.rawText } : undefined;
  }

  // ---------- re-check, from the phone (the existing capture trigger) ----------
  /**
   * The Capture app's re-check: its usual capture issue with recheckOf and verdict in handoverlens.capture. The person
   * is the issue event's user, checked against the role map here (never anything the phone sends). The capture issue
   * becomes the comeback, or is linked to the item and closed as its re-check.
   */
  async fromCapture(captureKey: string, accountId: string, cap: { capture?: unknown; photoDataUrl?: string }): Promise<Result<RecheckResult & { issueKey: string }>> {
    return this.h.safe(async () => {
      const c0 = (cap.capture ?? {}) as { recheckOf?: unknown; verdict?: unknown; unitId?: unknown; room?: unknown; text?: unknown; failedStep?: unknown; urgent?: unknown; hazard?: unknown; picked?: unknown };
      if (await this.h.store.getMeta(CAPTURE_DONE + captureKey)) return fail('INVALID_STATE', 'Already a re-check.');
      const s = await this.h.store.getSettings();
      const role = s.demoMode ? 'qa' : s.roleMap?.[accountId];
      if (!accountId || !role || !CHECKS.includes(role)) return fail('FORBIDDEN_ROLE', 'Only the site engineer can re-check.');
      const key = String(c0.recheckOf ?? '').trim().toUpperCase();
      if (!s.projectKey || !key.startsWith(`${s.projectKey}-`)) return fail('NOT_FOUND', 'Re-check of an item outside this project.');
      const c = await this.h.loadChain(key);
      if (!c) return fail('NOT_FOUND', `${key} is not a SmartSnagFix punch item.`);
      if (String(c0.unitId ?? '') !== c.snag.unitId || String(c0.room ?? '') !== c.snag.room) return fail('VALIDATION', `The re-check was taken at another place than ${key}.`);
      // The phone sends the photo just after it makes the issue: the update event with the photo runs this again.
      const sha = cap.photoDataUrl ? await photoSha(cap.photoDataUrl) : undefined;
      if (!sha || !cap.photoDataUrl) return fail('VALIDATION', 'Waiting for the re-check photo.');
      const photoKey = `${key}/${sha.slice(0, 16)}`;
      await this.h.store.putPhoto(photoKey, cap.photoDataUrl);
      const photo = await this.h.storedPhoto(key, photoKey);
      if (!photo) return fail('VALIDATION', 'The re-check photo could not be read.');
      if (photo.exifAt) {
        const late = captureTimeProblem(photo.exifAt, c.snag.signedAt ?? c.snag.raisedAt, this.h.now(), c.snag.signedAt ? 'it was signed' : undefined);
        if (late) return fail('VALIDATION', late);
      }
      const actor = actorId(accountId, role, s.demoMode);
      const verdict = c0.verdict === 'still_fixed' ? 'still_fixed' : c0.verdict === 'not_fixed' ? 'not_fixed' : (c0.verdict as Verdict);
      const done = DONE_STATES.includes(c.snag.state) || c.snag.state === 'signed';
      const becomes = verdict === 'not_fixed' && done;
      const r = await this.core(actor, c, { issueKey: key, verdict, note: String(c0.text ?? ''), failedStep: c0.failedStep, urgent: c0.hazard === true || c0.urgent === true, photo, ...(c0.picked === true ? { picked: true } : {}) }, { accountId, ...(becomes ? { captureKey } : {}) });
      if (!r.ok) return r;
      await this.h.store.putMeta(CAPTURE_DONE + captureKey, key);
      if (!becomes) {
        // Not a punch item of its own: linked to the item it re-checked and closed (the validator lets it through).
        await this.h.deps.jira.linkIssues(key, captureKey).catch(() => undefined);
        await this.h.deps.jira.transition(captureKey, 'done').catch(() => false);
      }
      return ok({ ...r.data, issueKey: becomes ? captureKey : key });
    });
  }

  /** A capture issue that was a re-check of another item (the Jira validator lets it close). */
  async isRecheckCapture(issueKey: string): Promise<boolean> {
    return !!(await this.h.store.getMeta(CAPTURE_DONE + issueKey));
  }

  // ---------- Couldn't get in (A1) ----------
  async recheckNoAccess(caller: Caller, p: { issueKey: string; note?: string }): Promise<Result<{ askedOwner: boolean }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const sn = await this.h.store.getSnag(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.h.guard(v, sn);
      if (blocked) return blocked;
      if (!CHECKS.includes(v.role as Role)) return fail('FORBIDDEN_ROLE', 'The site engineer re-checks a fix. Switch to Site engineer.');
      if (!RECHECKABLE.includes(sn.state)) return fail('INVALID_STATE', `Nothing has been claimed as done on ${sn.issueKey} yet.`);
      const note = String(p?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
      // A fact on the trail, never a pause: clocks are rule pack data and only a person changes a date.
      await this.h.commit([{ kind: 'audit', value: await this.h.audit(sn.issueKey, v.actorId, 'recheck_no_access', note ? { reason: note } : undefined) }]);
      const owner = sn.ownerRequestKey ?? (await this.h.store.listSnags()).find((x) => x.comebackOf === sn.issueKey)?.ownerRequestKey;
      if (owner) await this.h.deps.jira.commentOnRequest(owner, `We came to check the repair of ${sn.issueKey} and could not get in. Reply here with a day and time that suits you.`).catch(() => undefined);
      return ok({ askedOwner: !!owner });
    });
  }

  // ---------- Same as HL-x (D3) ----------
  /**
   * QA at triage: the report is the same defect as another item. It closes as a duplicate (not "no defect", so it never
   * reads as a false report) and its photo and words go onto that item's trail. The other item's gate does not change.
   */
  async markDuplicate(caller: Caller, p: { issueKey: string; of: string }): Promise<Result<{ of: string }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const sn = await this.h.store.getSnag(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.h.guard(v, sn);
      if (blocked) return blocked;
      if (v.persona !== 'developer' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer reviews. Switch to Site engineer.');
      if (sn.triage !== 'pending') return fail('INVALID_STATE', 'This report has already been reviewed.');
      const ofKey = String(p?.of ?? '').trim().toUpperCase();
      const of = await this.h.store.getSnag(ofKey);
      if (!of || of.issueKey === sn.issueKey) return fail('VALIDATION', `${ofKey || 'That'} is not another punch item.`);
      if (of.duplicateOf || of.state === 'no_defect') return fail('VALIDATION', `${of.issueKey} was signed off without a repair. Pick the item being fixed.`);
      if (of.unitId !== sn.unitId) return fail('VALIDATION', `${of.issueKey} is in another unit.`);
      const now = this.h.now();
      await this.h.commit([
        { kind: 'snag', value: { ...sn, state: 'no_defect', triage: 'rejected', triageNote: `Same as ${of.issueKey}`, duplicateOf: of.issueKey } },
        { kind: 'audit', value: await this.h.audit(sn.issueKey, v.actorId, 'closed_duplicate', { of: of.issueKey }) },
      ]);
      await this.h.commit([{ kind: 'audit', value: await this.h.audit(of.issueKey, v.actorId, 'duplicate_merged', { from: sn.issueKey, words: sn.rawText.slice(0, 500), raisedBy: sn.raisedBy, raisedAt: sn.raisedAt, ...(sn.photoKey ? { photoKey: sn.photoKey } : {}), at: now }) }]);
      await this.h.deps.jira.linkIssues(of.issueKey, sn.issueKey).catch(() => undefined);
      await this.h.deps.jira.transition(sn.issueKey, 'done').catch(() => false);
      if (sn.ownerRequestKey) await this.h.deps.jira.commentOnRequest(sn.ownerRequestKey, `Thank you for reporting it. Someone reported the same problem as ${of.issueKey}, so we fix it there. You will see its progress here.`).catch(() => undefined);
      return ok({ of: of.issueKey });
    });
  }

  // ---------- Wrong unit or room (D1, D2) ----------
  /** Units on the item's floor, with their rooms, for the "Wrong place" picker. */
  async moveOptions(caller: Caller, p: { issueKey: string }): Promise<Result<{ units: { unitId: string; label: string; rooms: string[] }[] }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      const sn = await this.h.store.getSnag(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!sn) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.h.guard(v, sn);
      if (blocked) return blocked;
      const floor = sn.unitId.split('-').slice(0, -1).join('-');
      const units = (await this.h.store.listUnits()).filter((u) => u.unitId.split('-').slice(0, -1).join('-') === floor && u.typeId !== 'common');
      return ok({ units: units.map((u) => ({ unitId: u.unitId, label: `Unit ${u.flat ?? u.unitId.split('-').pop()}`, rooms: u.rooms })) });
    });
  }

  /**
   * QA moves an item to the right unit and room before any step is recorded: rules re-route it by the scope map, the
   * raw words stay frozen, the Jira summary is rewritten. After a step: refused, because the door codes prove the old unit.
   */
  async moveItem(caller: Caller, p: { issueKey: string; unitId: string; room: string; reason?: string }): Promise<Result<{ woId: string }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.h.loadChain(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const blocked = await this.h.guard(v, c.snag);
      if (blocked) return blocked;
      if (v.persona !== 'developer' || v.role !== 'qa') return fail('FORBIDDEN_ROLE', 'The site engineer moves an item. Switch to Site engineer.');
      const sn = c.snag;
      if (DONE_STATES.includes(sn.state) || sn.state === 'signed') return fail('INVALID_STATE', `${sn.issueKey} is closed.`);
      if (c.records.length) return fail('INVALID_STATE', `Steps were recorded at ${sn.unitId.split('-').pop()} ${sn.room}; raise a new item for the other place.`);
      const unit: Unit | undefined = await this.h.store.getUnit(String(p?.unitId ?? ''));
      if (!unit || unit.typeId === 'common') return fail('VALIDATION', 'Pick a unit.');
      if (!unit.rooms.includes(String(p?.room ?? ''))) return fail('VALIDATION', 'Pick a room in that unit.');
      if (unit.unitId === sn.unitId && p.room === sn.room) return fail('VALIDATION', 'That is where it is already.');
      const reason = String(p?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const wo = findWorkOrder(await this.h.store.listWorkOrders(), unit, String(sn.discipline));
      const next: Snag = { ...sn, unitId: unit.unitId, room: p.room, woId: wo?.woId ?? '' };
      const from = `${sn.unitId.split('-').pop()} ${sn.room}`;
      const to = `${unit.unitId.split('-').pop()} ${p.room}`;
      await this.h.commit([{ kind: 'snag', value: next }, { kind: 'audit', value: await this.h.audit(sn.issueKey, v.actorId, 'moved', { from, to, fromUnit: sn.unitId, toUnit: unit.unitId, woId: next.woId, ...(reason ? { reason } : {}) }) }]);
      const words = await this.h.words(unit.unitId, p.room, String(sn.discipline), next.woId, sn.rawText);
      await this.h.store.putMeta(APP_EDIT + sn.issueKey, this.h.now());
      await this.h.deps.jira.updateIssue(sn.issueKey, words.summary, words.description).catch(() => undefined);
      return ok({ woId: next.woId });
    });
  }

  // ---------- an item reopened or edited in plain Jira (Y2) ----------
  /**
   * The issue update event, for an item the app knows. A done item moved out of Done in Jira is recorded and QA is
   * asked to re-check it; the app never moves Jira itself on this event. A summary or description edited outside the
   * app is recorded; the frozen words stay. by: the event's user.
   */
  async jiraUpdated(issueKey: string, p: { category?: string; by?: string; fields?: string[] }): Promise<'reopened' | 'edited' | 'none'> {
    try {
      const sn = await this.h.store.getSnag(issueKey);
      if (!sn) return 'none';
      const by = String(p.by ?? '');
      const done = sn.state === 'signed' || sn.state === 'closed';
      // Only a status move counts, and only out of Done: the app's own writes never move a done item back.
      if (done && (p.fields ?? []).includes('status') && p.category && p.category !== 'done' && !sn.reopenedInJira) {
        await this.h.commit([{ kind: 'snag', value: { ...sn, reopenedInJira: { by, at: this.h.now() } } }, { kind: 'audit', value: await this.h.audit(issueKey, by || 'jira', 'reopened_in_jira', { by }) }]);
        return 'reopened';
      }
      const edited = (p.fields ?? []).filter((f) => f === 'summary' || f === 'description');
      if (!edited.length) return 'none';
      // The app's own rewrite (a move, the demo reset) arrives as an update event a little later: not an outside edit.
      const mine = await this.h.store.getMeta<string>(APP_EDIT + issueKey);
      if (mine && Date.parse(this.h.now()) - Date.parse(mine) < APP_EDIT_MS) return 'none';
      await this.h.store.addAudit(await this.h.audit(issueKey, by || 'jira', 'jira_edited', { fields: edited }));
      return 'edited';
    } catch {
      return 'none';
    }
  }

  // ---------- handoverlens.status (My reports) ----------
  /**
   * Writes the item's status property as the app, and the property of any duplicate that follows it. A failed write
   * never blocks the chain: it is queued, and the daily nudge writes it again. Cheap on every chain write: the item's
   * own audit names its duplicates, and the whole item list is read only for a done item (to find its comeback).
   * known: what publishGate already read.
   */
  async publishStatus(issueKey: string, known: { snag?: Snag; audit?: AuditEntry[]; settings?: Settings } = {}): Promise<void> {
    const sn = known.snag ?? (await this.h.store.getSnag(issueKey));
    if (!sn) return;
    const audit = known.audit ?? (await this.h.store.listAudit(issueKey));
    const settings = known.settings ?? (await this.h.store.getSettings());
    let all: Snag[] | undefined;
    const backOf = async (x: Snag) => {
      if (!DONE_STATES.includes(x.state)) return undefined;
      all ??= await this.h.store.listSnags();
      return all.filter((y) => y.comebackOf === x.issueKey).sort((a, b) => a.raisedAt.localeCompare(b.raisedAt)).at(-1)?.issueKey;
    };
    const of = sn.duplicateOf ? await this.h.store.getSnag(sn.duplicateOf) : undefined;
    const same = of ? { key: of.issueKey, word: statusWordOf(of, await backOf(of)) } : undefined;
    const cameBackAs = await backOf(sn);
    await this.writeStatus(sn, { cameBackAs, ...(same ? { same } : {}) }, settings);
    const followers = [...new Set(audit.filter((a) => a.action === 'duplicate_merged').map((a) => String((a.detail as { from?: unknown } | undefined)?.from ?? '')))].filter(Boolean);
    for (const key of followers) {
      const d = await this.h.store.getSnag(key);
      if (d?.duplicateOf === sn.issueKey) await this.writeStatus(d, { same: { key: sn.issueKey, word: statusWordOf(sn, cameBackAs) } }, settings);
    }
  }

  private async writeStatus(sn: Snag, p: { cameBackAs?: string; same?: { key: string; word: StatusWord } }, settings: Settings): Promise<void> {
    const prop = statusProp(sn, { raisedBy: await this.raiser(sn.raisedBy, settings), ...p, now: this.h.now() });
    try {
      await this.h.deps.jira.setIssueProperty(sn.issueKey, STATUS_PROP, prop);
      await this.h.store.deleteMeta(STATUS_RETRY + sn.issueKey);
    } catch {
      await this.h.store.putMeta(STATUS_RETRY + sn.issueKey, true).catch(() => undefined);
    }
  }

  /** The raiser's Atlassian account. The demo's seeded people stand for the person who loaded the demo. */
  private async raiser(actor: string, s: Settings): Promise<string | undefined> {
    const person = personOf(actor);
    if (isAccount(person)) return person;
    if (person.startsWith('demo:') && s.demoMode && !s.property) return (await this.h.store.getMeta<string>('demoPlayer')) ?? undefined;
    return undefined;
  }

  /** The daily nudge: status properties that did not reach Jira are written again. */
  async retryStatus(): Promise<void> {
    for (const { key } of await this.h.store.listMeta(STATUS_RETRY)) await this.publishStatus(key.slice(STATUS_RETRY.length)).catch(() => undefined);
  }
}
