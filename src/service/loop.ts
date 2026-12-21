// The review loop and the decision thread. HandoverService delegates here, the way it does to BillingDesk.
// After a phone event's commit, the reviewer it waits on gets a Jira comment that mentions them. Notifying never
// throws, never undoes the event, and never tells the person who did the work (demo mode: the signed-in person, marked).
import { fail, ok, readRole, type AuditEntry, type PayerDraft, type FixPlan, type Procedure, type Rca, type Result, type Role, type Snag, type StageRecord } from '../core/types';
import type { ThreadRow, WaitingOn } from '../core/vpTypes';
import { clearsWait, notifyText, pickReviewers, waitingOn, type WaitingProp } from '../core/notify';
import { contractorAudit, forContractor, markLine } from '../core/inspection';
import { APP_ACTOR, itemThread } from '../core/thread';
import { canApprovePlan, canConfirmRca, canWitness, personOf, roleOf, sameActor, signerConflicts, type SodCheck } from '../core/sod';
import { latestRecords, stageStatuses } from '../core/gate';
import { DONE_STATES } from '../core/state';
import { unitWords } from '../core/property';
import { disputeRefusal } from './dispute';
import type { Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

type Chain = { snag: Snag; rca?: Rca; plan?: FixPlan; records: StageRecord[]; procedure?: Procedure; payer?: PayerDraft };

/** What the loop needs from HandoverService. Built inside the service so its private helpers stay private. */
export type LoopHost = {
  deps: Deps;
  store: Store;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  guard: (v: Viewer | undefined, snag: Snag) => Promise<Result<never> | null>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
};

type NotifyDetail = { role: Role; accountIds: string[]; waitingOn: WaitingOn; seq?: number; demo?: boolean };
type Pending = { issueKey: string; text: string; mentions: string[]; detail: NotifyDetail };
/** Comments that failed, one meta key each, for the daily nudge to try once more. */
const RETRY = 'notifyRetry:';
/** The failure's audit key, kept to the characters a storage key allows. */
/** The waiting property as last decided, per item, and the items whose write has not reached Jira yet. */
const WAIT_COPY = 'waiting:';
const WAIT_RETRY = 'waitRetry:';
const retryKey = (auditKey: string) => RETRY + auditKey.replace(/[^a-zA-Z0-9:._#-]/g, '-');

/** An Atlassian account (not an owner, a WhatsApp number, a seeded person or the agent). */
const isAccount = (person: string) => !!person && !/^(tenant|wa|demo):/.test(person) && person !== 'agent' && person !== APP_ACTOR;
const limitText = (p: Procedure | undefined, stepId: string) => {
  const l = p?.steps.find((s) => s.stepId === stepId)?.limit;
  return l ? `${l.op} ${l.value}` : undefined;
};

/** The one decision a person may take on an item next (the panel's decision card reads it). */
export type Decision = 'triage' | 'witness' | 'video' | 'claim' | 'headcount' | 'sign' | 'plan' | 'record' | 'confirm' | 'dispute';
/** mine: the caller's role takes it. why: the server would refuse this caller (they did the work), in its own words. */
export type WaitingFor = { decision: Decision; step?: number; mine: boolean; why?: string };
type Next = { decision: Decision; roles: Role[]; step?: number; refuse?: (actor: string) => string | undefined };

/** The next decision, in the waiting line's order (service waitFor and waitingOnDetailed). No new rule: the roles and refusals are the resolvers'. */
function nextDecision(c: Chain): Next | Next[] | undefined {
  const { snag, rca, plan } = c;
  // A contractor's dispute of who pays waits on the approver, also after the item is closed (C1).
  if (c.payer?.dispute && !c.payer.dispute.decision) return { decision: 'dispute', roles: ['approver'], refuse: (a) => disputeRefusal(a, rca) };
  if (snag.triage === 'pending') return { decision: 'triage', roles: ['qa'] };
  if (DONE_STATES.includes(snag.state) || snag.state === 'signed' || !snag.woId) return undefined;
  if (snag.state === 'chain_complete') {
    const latest = [...latestRecords(c.records).values()].map((r) => r.recordedBy);
    return { decision: 'sign', roles: ['qa'], refuse: (a) => {
      const why = signerConflicts(a, { raisedBy: snag.raisedBy, rcaRecordedBy: rca?.recordedBy, planApprovedBy: plan?.approvedBy, stageRecorders: latest });
      return why.length ? `You can't sign: ${why.join(', ')}.` : undefined;
    } };
  }
  if (snag.lane === 'quick') return { decision: 'record', roles: ['contractor'], step: 1 };
  if (snag.state === 'raised') return plan ? { decision: 'record', roles: ['contractor'] } : undefined;
  if (snag.state === 'rca_recorded') return { decision: 'confirm', roles: ['qa'], refuse: (a) => (rca ? msg(canConfirmRca(a, rca.recordedBy)) : undefined) };
  if (snag.state === 'rca_confirmed') return { decision: 'plan', roles: ['approver'], refuse: (a) => (plan ? msg(canApprovePlan(a, plan.proposedBy)) : undefined) };
  const st = stageStatuses(c);
  const by = (s?: { record?: StageRecord }) => s?.record?.recordedBy;
  const wp = st.find((s) => s.status === 'witness_pending');
  const open = st.find((s) => s.status === 'open' || s.status === 'rejected');
  const hp = st.find((s) => s.status === 'headcount_pending');
  const cp = st.find((s) => s.status === 'claim_pending');
  // A hold point and the next step can wait at once (record step 6, inspect step 5): both are listed.
  const all: Next[] = [];
  if (open) all.push({ decision: 'record', roles: ['contractor'], step: open.seq });
  // A critical step: the contractor's video first, then the site engineer's check.
  if (wp && !wp.record?.inspection?.frames?.length) all.push({ decision: 'video', roles: ['contractor'], step: wp.seq });
  else if (wp) all.push({ decision: 'witness', roles: ['qa'], step: wp.seq, refuse: (a) => msg(canWitness(a, by(wp) ?? '')) });
  if (hp) all.push({ decision: 'headcount', roles: ['qa'], step: hp.seq, refuse: (a) => (sameActor(a, by(hp)) ? 'You recorded this step, so someone else on site confirms the crew.' : undefined) });
  if (cp) all.push({ decision: 'claim', roles: ['qa', 'approver'], step: cp.seq, refuse: (a) => (sameActor(a, by(cp)) ? 'You recorded this step, so an engineer who did not has to check the claim.' : undefined) });
  return all;
}
const msg = (s: SodCheck) => (s.ok ? undefined : s.message);

/** The caller's own decision when one waits on their role, else the first one in the waiting line. */
export function decisionFor(c: Chain, v: { role: Role | 'tenant'; actorId: string }): WaitingFor | undefined {
  const list = ([] as (Next | undefined)[]).concat(nextDecision(c)).filter((x): x is Next => !!x);
  const d = list.find((x) => (x.roles as string[]).includes(v.role)) ?? list[0];
  if (!d) return undefined;
  const mine = (d.roles as string[]).includes(v.role);
  const why = mine ? d.refuse?.(v.actorId) : undefined;
  return { decision: d.decision, ...(d.step !== undefined ? { step: d.step } : {}), mine, ...(why ? { why } : {}) };
}

export class LoopDesk {
  constructor(private h: LoopHost) {}

  /** Called once after each commit that writes an audit entry. Never throws. */
  async afterEvent(entry: AuditEntry, snagAfter: Snag, chain?: Chain): Promise<void> {
    try {
      const w = waitingOn(entry, snagAfter.state);
      if (!w || (w.waitingOn === 'triage' && snagAfter.triage !== 'pending')) return await this.settle(entry);
      const c = chain ?? (await this.h.loadChain(entry.issueKey));
      if (!c) return;
      const s = await this.h.store.getSettings();
      const seq = (entry.detail as { seq?: number } | undefined)?.seq;
      const actor = personOf(entry.actor);
      // Never the actor, and never anyone whose work the decision reviews (signing reviews the whole chain).
      const exclude = new Set([actor]);
      const workers = w.waitingOn === 'sign' ? [c.rca?.recordedBy, c.plan?.approvedBy, ...c.records.map((r) => r.recordedBy)] : c.records.filter((r) => r.seq === seq).map((r) => r.recordedBy);
      for (const a of workers) if (a) exclude.add(personOf(a));
      const acted = (await this.h.store.listAudit(entry.issueKey)).map((a) => personOf(a.actor));
      let { mention, more } = pickReviewers(w.role, s.roleMap ?? {}, exclude, acted);
      // The index takes the reviewers before the demo's self-mention: one person in every role lists nothing.
      await this.writeWait(entry.issueKey, { waitingOn: w.waitingOn, who: mention.filter(isAccount), since: entry.at, ...(seq !== undefined ? { step: seq } : {}) });
      // Owner decision 14 Dec: in demo mode one person plays every role, so they are told anyway, marked Demo.
      const signedIn = !mention.length && s.demoMode ? await this.demoPlayer(actor) : undefined;
      const demo = !!signedIn;
      if (signedIn) mention = [signedIn];
      const what = await this.what(entry, w.waitingOn, c, seq);
      const text = notifyText({
        actorName: await this.nameFor(entry.actor, s),
        company: await this.companyOf(entry.actor, c.snag, s),
        issueKey: entry.issueKey,
        place: `${unitWords(await this.h.store.getUnit(c.snag.unitId), c.snag.unitId, s.property)}, ${c.snag.room || 'room not given'}`,
        ...what,
        waitingOn: w.waitingOn,
        role: w.role,
        mentioned: mention.length,
        more,
        demo,
      });
      const detail: NotifyDetail = { role: w.role, accountIds: mention, waitingOn: w.waitingOn, ...(seq !== undefined ? { seq } : {}), ...(demo ? { demo } : {}) };
      // One notice per event, even when two trigger runs carry it at once (live 15 Dec: HL-62 told twice, 0.8 s apart).
      // A redone step is a new record, so it is a new event and notifies again.
      if (!(await this.h.store.claimMeta(`notice:${entry.issueKey}:${w.waitingOn}:${seq ?? '-'}:${c.records.length}`, { at: entry.at, audit: entry.key }))) return;
      await this.send({ issueKey: entry.issueKey, text, mentions: mention, detail }, true);
    } catch {
      /* notifying is a convenience on top of a saved event: it never fails the event */
    }
  }

  /**
   * Demo mode: the signed-in account behind the event. An owner's actor is tenant:<unit>, so it is the account viewing
   * the demo as that unit's owner.
   */
  private async demoPlayer(actor: string): Promise<string | undefined> {
    if (isAccount(actor)) return actor;
    const unit = /^tenant:(.+)$/.exec(actor)?.[1];
    if (!unit) return undefined;
    const views = await this.h.store.listMeta<{ persona?: string; unitId?: string }>('view:');
    return views.find((x) => x.value?.persona === 'tenant' && x.value.unitId === unit)?.key.slice('view:'.length);
  }

  /**
   * The daily nudge: each failed comment is tried once more, then left in the audit as failed. A waiting property that
   * did not reach Jira is written again from the stored copy (the latest intent) until it lands.
   */
  async retryFailed(): Promise<void> {
    // Each entry is deleted by its own key, so a failure queued while this runs stays for the next nudge.
    for (const { key, value } of await this.h.store.listMeta<Pending>(RETRY)) {
      await this.h.store.deleteMeta(key);
      await this.send(value, false).catch(() => undefined);
    }
    for (const { key } of await this.h.store.listMeta(WAIT_RETRY)) {
      const issueKey = key.slice(WAIT_RETRY.length);
      await this.writeWait(issueKey, (await this.h.store.getMeta<WaitingProp>(WAIT_COPY + issueKey)) ?? null, true).catch(() => undefined);
    }
  }

  /** A decision that settles the stored wait deletes the property. Never throws. */
  private async settle(entry: AuditEntry): Promise<void> {
    const cur = await this.h.store.getMeta<WaitingProp>(WAIT_COPY + entry.issueKey);
    if (cur && clearsWait(entry.action, (entry.detail as { seq?: number } | undefined)?.seq, cur)) await this.writeWait(entry.issueKey, null);
  }

  /**
   * Writes (or with null deletes) handoverlens.waiting as the app. The stored copy changes first; a failed or slow Jira
   * is audited and queued for the daily nudge, and never blocks or undoes the decision.
   */
  private async writeWait(issueKey: string, p: WaitingProp | null, retried = false): Promise<void> {
    if (!retried) await (p ? this.h.store.putMeta(WAIT_COPY + issueKey, p) : this.h.store.deleteMeta(WAIT_COPY + issueKey));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const slow = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('slow')), LoopDesk.propMs); });
      await Promise.race([this.h.deps.jira.setWaitingProperty(issueKey, p), slow]);
      if (retried) await this.h.store.deleteMeta(WAIT_RETRY + issueKey);
    } catch {
      await this.h.store.addAudit(await this.h.audit(issueKey, APP_ACTOR, 'waiting_prop_failed', { cleared: !p, ...(retried ? { retried: true } : {}) }));
      await this.h.store.putMeta(WAIT_RETRY + issueKey, true);
    } finally {
      clearTimeout(timer);
    }
  }
  /** How long a property write may take before the decision goes on without it (resolvers have 25 s in all). */
  static propMs = 4000;

  private async send(p: Pending, queueOnFail: boolean): Promise<void> {
    try {
      await this.h.deps.jira.commentOnIssue(p.issueKey, p.text, p.mentions);
    } catch {
      const failed = await this.h.audit(p.issueKey, APP_ACTOR, 'reviewer_notify_failed', { ...p.detail, ...(queueOnFail ? {} : { retried: true }) });
      await this.h.store.addAudit(failed);
      if (queueOnFail) await this.h.store.putMeta(retryKey(failed.key), p);
      return;
    }
    await this.h.store.addAudit(await this.h.audit(p.issueKey, APP_ACTOR, 'reviewer_notified', p.detail));
  }

  /** What happened and what the reviewer looks at: the step, its reading against the limit, the claim, the citation. */
  private async what(entry: AuditEntry, waiting: WaitingOn, c: Chain, seq?: number): Promise<{ what: string; evidence?: string }> {
    const d = (entry.detail ?? {}) as { comebackOf?: string; source?: string };
    if (waiting === 'triage') {
      const what = d.comebackOf ? `said it is not fixed, so it came back after ${d.comebackOf}` : d.source === 'field' ? 'captured a punch item on the phone' : 'reported a problem';
      return { what, evidence: `"${c.snag.rawText.slice(0, 200)}"` };
    }
    if (waiting === 'reroute') return { what: 'handed it back as not their work', evidence: `"${String((d as { reason?: string }).reason ?? '').slice(0, 200)}"` };
    if (waiting === 'access') return { what: 'asked to get into the home', evidence: `they suggest ${String((d as { when?: string }).when ?? '').slice(0, 120)}` };
    if (waiting === 'check') return { what: entry.action === 'fixer_done' ? 'finished the work as the picked fixer and added a photo of it' : 'recorded a quick fix' };
    const rec = c.records.filter((r) => r.seq === seq && !r.superseded).at(-1) ?? c.records.filter((r) => r.seq === seq).at(-1);
    const step = rec && c.procedure?.steps.find((x) => x.stepId === rec.stepId);
    const what = `${entry.action === 'stage_witnessed' ? 'approved' : entry.action === 'inspect_video_sent' ? 'sent the video of' : 'recorded'} step ${seq}`;
    if (!rec || !step) return { what };
    if (entry.action === 'inspect_video_sent') return { what, evidence: `${step.name}. ${markLine(rec.inspection).replace(/\.$/, '')}` };
    const limit = limitText(c.procedure, rec.stepId);
    const reading = rec.reading !== undefined ? `Reading ${rec.reading} ${rec.readingUnit ?? ''}`.trim() + (limit ? `, limit ${limit}` : '') : '';
    const claim = waiting === 'claim' ? rec.claimReason ?? '' : '';
    return { what, evidence: `${[step.name, reading, claim].filter(Boolean).join('. ')} (${c.procedure!.procedureId}, step ${step.stepNo})` };
  }

  private async nameFor(actor: string, s: Settings): Promise<string> {
    const person = personOf(actor);
    if (isAccount(person)) {
      // The demo's one person reads as the fictional persona for the role they acted in.
      if (s.demoMode && !s.property) return this.h.nameOf(actor, { accountId: person, role: 'qa', actorId: actor, demoMode: true, persona: 'developer', ownProperty: false });
      const names = await this.h.deps.people?.names([person]).catch(() => undefined);
      if (names?.[person]) return names[person];
    }
    return this.h.nameOf(actor);
  }

  private async companyOf(actor: string, snag: Snag, s: Settings): Promise<string | undefined> {
    const person = personOf(actor);
    const contractor = roleOf(actor) === 'contractor' || s.roleMap?.[person] === 'contractor' || !!s.portalCompanyMap?.[person];
    return contractor ? (await this.h.store.listWorkOrders()).find((w) => w.woId === snag.woId)?.contractorName : undefined;
  }

  /**
   * A re-check found the item not fixed: the contractor is told on its portal request (JSM emails the crew) and the
   * person who signed the original is mentioned on it. Never throws, never undoes the re-check; a failed mention is
   * queued for the daily nudge like any review notice.
   */
  async tellRecheck(p: { original: Snag; actor: string; note: string; comeback?: string; seq?: number }): Promise<{ contractor: boolean; signer: boolean }> {
    const told = { contractor: false, signer: false };
    try {
      const s = await this.h.store.getSettings();
      const sn = p.original;
      const who = await this.nameFor(p.actor, s);
      const what = p.comeback ? `came back as ${p.comeback}` : `is back to Being fixed. Step ${p.seq} needs a new photo, taken after now`;
      if (sn.portalRequestKey) told.contractor = await this.h.deps.jira.commentOnRequest(sn.portalRequestKey, `${who} re-checked ${sn.issueKey}: not fixed. It ${what}. "${p.note.slice(0, 300)}"`).then(() => true, () => false);
      const signer = personOf(sn.signedBy);
      if (!sn.signedBy || !isAccount(signer) || signer === personOf(p.actor)) return told;
      const text = `${who} re-checked ${sn.issueKey}, which you signed: not fixed. It ${what}. "${p.note.slice(0, 300)}" Someone else signs the fix.`;
      await this.send({ issueKey: sn.issueKey, text, mentions: [signer], detail: { role: readRole(roleOf(sn.signedBy)) ?? 'qa', accountIds: [signer], waitingOn: 'sign' } }, true);
      // A failed mention is queued for the daily nudge: it is on its way, so the signer counts as told.
      told.signer = true;
    } catch {
      /* telling people is a convenience on top of a saved re-check */
    }
    return told;
  }

  /** The decision that waits on this item, and whether it is the caller's. null: nothing waits on a person. */
  async waitingFor(caller: Caller, p: { issueKey: string }): Promise<Result<WaitingFor | null>> {
    return this.h.safe(async () => {
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      const c = await this.h.loadChain(key);
      if (!c) return fail('NOT_FOUND', `${key || 'This issue'} is not a SmartSnagFix punch item.`);
      const blocked = await this.h.guard(v, c.snag);
      if (blocked) return blocked;
      return ok(decisionFor(c, v) ?? null);
    });
  }

  /** One item's thread for the panel and Rovo: site staff, a Jira admin, a contractor on its own work order. */
  async getItemThread(caller: Caller, p: { issueKey: string }): Promise<Result<{ rows: ThreadRow[]; notified?: { names: string[]; at: string } }>> {
    return this.h.safe(async () => {
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const c = await this.h.loadChain(key);
      if (!c) return fail('NOT_FOUND', `${key || 'This issue'} is not a SmartSnagFix punch item.`);
      const v = await this.h.viewer(caller);
      if (v || !caller?.accountId || !(await this.h.deps.jira.isAdmin(caller.accountId))) {
        const blocked = await this.h.guard(v, c.snag);
        if (blocked) return blocked;
      }
      const all = await this.h.store.listAudit(key);
      // The contractor never sees the engineer's visit or the AI's report on the thread.
      const audit = v?.role === 'contractor' ? contractorAudit(all) : all;
      const nameOf = (a: string) => this.h.nameOf(a, v);
      const rows = itemThread(audit, v?.role === 'contractor' ? c.records.map((r) => forContractor(r)) : c.records, nameOf, (stepId) => limitText(c.procedure, stepId), c.snag.rawText);
      const last = audit.filter((a) => a.action === 'reviewer_notified').sort((a, b) => a.at.localeCompare(b.at)).at(-1);
      const ids = (last?.detail as NotifyDetail | undefined)?.accountIds ?? [];
      return ok({ rows, ...(last && ids.length ? { notified: { names: ids.map(nameOf), at: last.at } } : {}) });
    });
  }
}
