// A contractor disputes the who pays draft (C1), and the approving engineer decides it with a reason: uphold the draft,
// or change the cause, after which the fixed rule table (src/core/payer.ts) works out the payer again. No model decides
// either. The approver may not be the person who recorded the cause; the contractor is told on its portal request.
import { CAUSE_CLASSES, fail, ok, type AuditEntry, type CauseClass, type PayerDraft, type Rca, type Result, type Snag } from '../core/types';
import { draftPayer } from '../core/payer';
import { sameActor } from '../core/sod';
import type { AtomicOp, Caller, Deps, Store } from './ports';
import type { Viewer } from './service';

type Chain = { snag: Snag; rca?: Rca; payer?: PayerDraft };
export type DisputeHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  commit: (ops: AtomicOp[]) => Promise<void>;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
};

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** The words an approver reads when the server would refuse them the decision. */
export const disputeRefusal = (actor: string, rca?: Rca) => (sameActor(actor, rca?.recordedBy) ? 'You recorded this cause, so another approver decides the dispute.' : undefined);

export class DisputeDesk {
  constructor(private h: DisputeHost) {}

  /**
   * The contractor of the item, or the one the draft charges (a back charge names another work order), disputes the
   * draft once, with a reason. The draft goes back to draft and waits on the approver.
   */
  async disputeFor(v: Viewer | undefined, p: { issueKey: string; reason: string }): Promise<Result<{ status: 'disputed' }>> {
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    if (v.role !== 'contractor' || !v.company) return fail('FORBIDDEN_ROLE', 'The contractor disputes who pays.');
    const c = await this.h.loadChain(String(p?.issueKey ?? '').trim().toUpperCase());
    if (!c) return fail('NOT_FOUND', 'Unknown punch item');
    const wos = await this.h.store.listWorkOrders();
    const company = (woId?: string) => wos.find((w) => w.woId === woId)?.contractorName;
    const payer = c.payer;
    if (company(c.snag.woId) !== v.company && company(payer?.payerWoId) !== v.company) return fail('NOT_FOUND', `${c.snag.issueKey} is not in your queue.`);
    if (!payer) return fail('INVALID_STATE', 'Who pays is not drafted yet.');
    if (payer.dispute && !payer.dispute.decision) return fail('INVALID_STATE', 'You already disputed it. The approving engineer decides next.');
    if (payer.dispute?.decision) return fail('INVALID_STATE', 'The approving engineer already decided your dispute.');
    const reason = clean(p?.reason);
    if (reason.length < 5 || reason.length > 500) return fail('VALIDATION', 'Say why you disagree (5 to 500 characters).');
    const next: PayerDraft = { ...payer, status: 'draft', confirmedBy: undefined, confirmedAt: undefined, dispute: { by: v.actorId, at: this.h.now(), reason, company: v.company } };
    await this.h.commit([{ kind: 'payer', value: next }, { kind: 'audit', value: await this.h.audit(c.snag.issueKey, v.actorId, 'payer_disputed', { reason }) }]);
    return ok({ status: 'disputed' as const });
  }

  async disputePayer(caller: Caller, p: { issueKey: string; reason: string }) {
    return this.h.safe(async () => this.disputeFor(await this.h.viewer(caller), p));
  }

  /** The approver's decision: uphold the draft, or change the cause class (rules recompute the payer). Reason required. */
  async decideDispute(caller: Caller, p: { issueKey: string; decision: 'uphold' | 'change'; reason: string; causeClass?: string; causedByWo?: string }): Promise<Result<{ payer: PayerDraft; told: boolean }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.persona !== 'developer' || v.role !== 'approver') return fail('FORBIDDEN_ROLE', 'The approving engineer decides a dispute. Switch to Approver.');
      const c = await this.h.loadChain(String(p?.issueKey ?? '').trim().toUpperCase());
      if (!c) return fail('NOT_FOUND', 'Unknown punch item');
      const payer = c.payer;
      const d = payer?.dispute;
      if (!payer || !d || d.decision) return fail('INVALID_STATE', 'No dispute waits on this item.');
      if (!c.rca) return fail('INVALID_STATE', 'There is no confirmed cause to decide on.');
      const refuse = disputeRefusal(v.actorId, c.rca);
      if (refuse) return fail('SOD_VIOLATION', refuse);
      if (sameActor(v.actorId, d.by)) return fail('SOD_VIOLATION', 'You raised this dispute, so someone else decides it.');
      if (p.decision !== 'uphold' && p.decision !== 'change') return fail('VALIDATION', 'Uphold the draft or change the cause.');
      const reason = clean(p.reason);
      if (reason.length < 5 || reason.length > 500) return fail('VALIDATION', 'Give the contractor a reason (5 to 500 characters).');
      const now = this.h.now();
      const key = c.snag.issueKey;
      const ops: AtomicOp[] = [];
      let next: PayerDraft;
      if (p.decision === 'uphold') {
        next = { ...payer, status: 'confirmed', confirmedBy: v.actorId, confirmedAt: now, dispute: { ...d, decision: 'upheld', decidedBy: v.actorId, decidedAt: now, decisionReason: reason } };
        ops.push({ kind: 'audit', value: await this.h.audit(key, v.actorId, 'dispute_decided', { reason }) });
      } else {
        const to = String(p.causeClass ?? '') as CauseClass;
        if (!CAUSE_CLASSES.includes(to)) return fail('VALIDATION', 'Pick the cause it should be.');
        const wos = await this.h.store.listWorkOrders();
        const by = to === 'other_trade' ? String(p.causedByWo ?? '') : undefined;
        if (to === 'other_trade' && (!by || !wos.some((w) => w.woId === by) || by === c.snag.woId)) return fail('VALIDATION', 'Other trade needs the work order of the trade that caused it.');
        if (to === c.rca.causeClass && by === c.rca.causedByWo) return fail('VALIDATION', 'That is the cause already. Uphold it instead.');
        const r = draftPayer({ issueKey: key, causeClass: to, snagWoId: c.snag.woId, snagContractor: wos.find((w) => w.woId === c.snag.woId)?.contractorName, causedByWo: by, causedByContractor: wos.find((w) => w.woId === by)?.contractorName, comebackOf: c.snag.comebackOf, now });
        if (!r.ok) return fail('VALIDATION', r.error);
        const rca: Rca = { ...c.rca, causeClass: to, causedByWo: by };
        next = { ...r.draft, status: 'confirmed', confirmedBy: v.actorId, confirmedAt: now, dispute: { ...d, decision: 'changed', decidedBy: v.actorId, decidedAt: now, decisionReason: reason, from: c.rca.causeClass, to } };
        ops.push({ kind: 'rca', value: rca }, { kind: 'audit', value: await this.h.audit(key, v.actorId, 'dispute_decided', { reason, from: c.rca.causeClass, to }) });
      }
      await this.h.commit([{ kind: 'payer', value: next }, ...ops]);
      return ok({ payer: next, told: await this.tell(c.snag, next, v) });
    });
  }

  /** A public comment on the disputing contractor's portal request (JSM emails the crew). Never fails the decision. */
  private async tell(sn: Snag, payer: PayerDraft, v: Viewer): Promise<boolean> {
    try {
      const d = payer.dispute!;
      const wos = await this.h.store.listWorkOrders();
      const mine = (s?: Snag) => !!s && wos.find((w) => w.woId === s.woId)?.contractorName === d.company;
      // A back charge from a damage item: the repairing contractor's request is on the item it was repairing.
      const from = sn.causedBy ? await this.h.store.getSnag(sn.causedBy.issueKey) : undefined;
      const req = (mine(sn) ? sn : mine(from) ? from : sn)?.portalRequestKey;
      if (!req) return false;
      const what = d.decision === 'upheld' ? 'kept the draft' : `changed the cause to ${String(d.to).replace(/_/g, ' ')}`;
      await this.h.deps.jira.commentOnRequest(req, `${this.h.nameOf(v.actorId, v)} decided your dispute on who pays for ${sn.issueKey}: ${what}. Who pays: ${payer.payer}. Reason: ${d.decisionReason}`);
      return true;
    } catch {
      return false;
    }
  }
}
