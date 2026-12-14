// The review loop and the decision thread. HandoverService delegates here, the way it does to BillingDesk.
// After a phone event's commit, the reviewer it waits on gets a Jira comment that mentions them. Notifying never
// throws, never undoes the event, and never tells the person who did the work (demo mode: the signed-in person, marked).
import { fail, ok, type AuditEntry, type FixPlan, type Procedure, type Rca, type Result, type Role, type Snag, type StageRecord } from '../core/types';
import type { ThreadRow, WaitingOn } from '../core/vpTypes';
import { clearsWait, notifyText, pickReviewers, waitingOn, type WaitingProp } from '../core/notify';
import { APP_ACTOR, itemThread } from '../core/thread';
import { personOf, roleOf } from '../core/sod';
import { unitWords } from '../core/property';
import type { Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

type Chain = { snag: Snag; rca?: Rca; plan?: FixPlan; records: StageRecord[]; procedure?: Procedure };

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

export class LoopDesk {
  constructor(private h: LoopHost) {}

  /** Called once after each commit that writes an audit entry. Never throws. */
  async afterEvent(entry: AuditEntry, snagAfter: Snag): Promise<void> {
    try {
      const w = waitingOn(entry, snagAfter.state);
      if (!w || (w.waitingOn === 'triage' && snagAfter.triage !== 'pending')) return await this.settle(entry);
      const c = await this.h.loadChain(entry.issueKey);
      if (!c) return;
      const s = await this.h.store.getSettings();
      const seq = (entry.detail as { seq?: number } | undefined)?.seq;
      const actor = personOf(entry.actor);
      // Never the actor, and never anyone whose work the decision reviews (signing reviews the whole chain).
      const exclude = new Set([actor]);
      const workers = w.waitingOn === 'sign' ? [c.snag.raisedBy, c.rca?.recordedBy, c.plan?.approvedBy, ...c.records.map((r) => r.recordedBy)] : c.records.filter((r) => r.seq === seq).map((r) => r.recordedBy);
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
        place: `${unitWords(await this.h.store.getUnit(c.snag.unitId), c.snag.unitId, s.property)} · ${c.snag.room || 'room not given'}`,
        ...what,
        waitingOn: w.waitingOn,
        role: w.role,
        mentioned: mention.length,
        more,
        demo,
      });
      const detail: NotifyDetail = { role: w.role, accountIds: mention, waitingOn: w.waitingOn, ...(seq !== undefined ? { seq } : {}), ...(demo ? { demo } : {}) };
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
    if (waiting === 'check') return { what: 'recorded a quick fix' };
    const rec = c.records.filter((r) => r.seq === seq && !r.superseded).at(-1) ?? c.records.filter((r) => r.seq === seq).at(-1);
    const step = rec && c.procedure?.steps.find((x) => x.stepId === rec.stepId);
    const what = `${entry.action === 'stage_witnessed' ? 'witnessed' : 'recorded'} step ${seq}`;
    if (!rec || !step) return { what };
    const limit = limitText(c.procedure, rec.stepId);
    const reading = rec.reading !== undefined ? `Reading ${rec.reading} ${rec.readingUnit ?? ''}`.trim() + (limit ? `, limit ${limit}` : '') : '';
    const claim = waiting === 'claim' ? rec.claimReason ?? '' : '';
    return { what, evidence: `${[step.name, reading, claim].filter(Boolean).join('. ')} (${c.procedure!.procedureId} · step ${step.stepNo})` };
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
        // Outside the demo a witness reads only the items they witnessed.
        if (v!.role === 'witness' && !v!.demoMode && !c.records.some((r) => r.witnessBy === v!.actorId)) return fail('NOT_FOUND', `${key} is not one you witnessed.`);
      }
      const audit = await this.h.store.listAudit(key);
      const nameOf = (a: string) => this.h.nameOf(a, v);
      const rows = itemThread(audit, c.records, nameOf, (stepId) => limitText(c.procedure, stepId), c.snag.rawText);
      const last = audit.filter((a) => a.action === 'reviewer_notified').sort((a, b) => a.at.localeCompare(b.at)).at(-1);
      const ids = (last?.detail as NotifyDetail | undefined)?.accountIds ?? [];
      return ok({ rows, ...(last && ids.length ? { notified: { names: ids.map(nameOf), at: last.at } } : {}) });
    });
  }
}
