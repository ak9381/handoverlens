// Materials for a repair, end to end: the draft and the request (phase 1), then approval against the company's own
// Materials policy page, the issue slip and the crew's receipt, returns, the site store ledger, and the reconciliation
// at sign-off that puts an unexplained excess on the contractor's bill check for the costing engineer to decide.
// Every gate is here, in server code. The caller's role comes from the context (the viewer), never from an input, and
// every input is checked. Rovo reads and explains through the GET methods; it never approves, issues or recovers.
import type { AuditEntry, Result, Snag, Step, WorkOrder } from '../core/types';
import { fail, ok } from '../core/types';
import { stageStatuses, type GateInput } from '../core/gate';
import type { FixPlan } from '../core/types';
import {
  CONTRACTOR_NOTE, LIMITS_NOTE, MATERIALS_LABEL, checkItems, materialLines, qtyWords, requestDescription, requestSummary, type MaterialItem, type MaterialLine, type MaterialsBy, type MaterialsRequest,
} from '../core/materials';
import {
  NO_POLICY, POLICY_LABEL, approvalFor, parsePolicyPage, policyCite, rateOf, renderPolicyPage, returnAllowed, starterDraft, supplyOf, taxNote, wastageOf,
  type ApprovalNeed, type MaterialsPolicy, type PinnedPolicy, type PolicyDoc, type PolicyDraft, type Supplier,
} from '../core/materialsPolicy';
import {
  REASON_CODES, approvalStatus, approvalStep, approvedQty, checkExtraItems, checkIssue, checkReturn, dutyConflict, issuedQty, matKey, priceItems, reasonCode, reasonLabel, reconWords, reconcile,
  recoveryStatus, returnedQty, type Approval, type ApprovalStatus, type ExtraRequest, type IssueSlip, type ReasonCode, type ReconLine, type RecoveryDecision, type RecoveryStatus, type ReturnSlip,
} from '../core/materialsFlow';
import { DEMO_POLICY, DEMO_POLICY_TITLE } from '../seed/materialsPolicy';
import { SEED_ACTORS } from '../seed/demodev';
import type { AtomicOp, Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';
import { findPage } from './pageTitles';

type Chain = GateInput & { plan?: FixPlan };

/** What the desk needs from HandoverService, handed over in one place so the service's helpers stay private. */
export type MaterialsHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  rand: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  guard: (v: Viewer | undefined, snag: Snag) => Promise<Result<never> | null>;
  commit: (ops: AtomicOp[]) => Promise<void>;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  demoDutyCheck: (v: Viewer, others: (string | undefined)[], what: string, issueKey: string, override: unknown) => Promise<Result<never> | null>;
};

/** One material on the card: who supplies it and from where, the wastage on top of the allowance, and where it stands. */
export type LineStatus = {
  name: string;
  unit: string;
  by: Supplier;
  /** Where "by" came from. 'work order' means the policy does not name this material (or there is no policy). */
  from: 'policy' | 'work order';
  source?: string;
  vendor?: string;
  product?: string;
  wastagePct: number;
  /** allowance x (1 + wastage) */
  allowed: number;
  approved: number;
  issued: number;
  confirmed: number;
  returned: number;
  used: number;
  /** "Materials policy v3, Membrane" when the policy names this material. */
  cite?: string;
};
export type ApprovalView = {
  status: ApprovalStatus;
  /** The title the policy gives the approver, and the second approver when one is needed. */
  needs: string;
  second?: string;
  why: string;
  amount?: number;
  noRate?: string[];
  cite?: string;
  canApprove: boolean;
  /** Nobody on the policy can approve this amount: what to change on the page. */
  blocked?: string;
  sentBack?: string;
};
export type ExtraView = Pick<ExtraRequest, 'id' | 'issueKey' | 'items' | 'reason' | 'note' | 'at'> & { url?: string; reasonLabel: string; approval: ApprovalView };
export type SlipView = IssueSlip & { canConfirm: boolean };
export type ReconLineView = ReconLine & { status: RecoveryStatus; words: string; canDecide: boolean; needs?: string };

/** The Materials card and the Rovo draft. next: one plain line on what happens now. sendLink: only while a person can still send it. */
export type MaterialsView = {
  issueKey: string;
  lines: MaterialLine[];
  suppliedBy: MaterialsBy;
  contractor?: string;
  woId?: string;
  note: string;
  canSend: boolean;
  next: string;
  request?: Pick<MaterialsRequest, 'issueKey' | 'items' | 'at' | 'by' | 'via'> & { url?: string };
  sendLink?: string;
  /** The approved Materials policy page every line and decision cites. Absent: none approved yet (policyNote says so). */
  policy?: { cite: string; url: string; version: number; title: string };
  policyNote: string;
  /** The policy's contract type, as a note. Nothing is worked out from it. */
  taxNote?: string;
  /** One per line, in the same order. */
  supply: LineStatus[];
  approval?: ApprovalView;
  extras: ExtraView[];
  slips: SlipView[];
  returns: ReturnSlip[];
  recon?: { at: string; lines: ReconLineView[] };
  can: { approve: boolean; extra: boolean; issue: boolean; confirm: boolean; return: boolean; decide: boolean };
  reasonCodes: typeof REASON_CODES;
  currency: string;
};

export type PolicyView = {
  approved?: { cite: string; url: string; title: string; version: number; at: string; policy: MaterialsPolicy };
  /** The page is newer than the approved version: the app still runs on the approved one. */
  newer?: { version: number };
  draft?: { pageId: string; url: string; title: string; at: string; problems: string[] };
  /** No page yet: the tables a first draft would carry, for a person (or Rovo) to read before one is created. */
  starter?: PolicyDraft;
  canDraft: boolean;
  canApprove: boolean;
  note: string;
};

export type StockItem = { name: string; unit: string; received: number; issued: number; returned: number; /** received - issued + returned; absent when no receipt was ever recorded (the store was not counted). */ onHand?: number };
type StockMove = { kind: 'receive' | 'issue' | 'return'; name: string; unit: string; qty: number; at: string; by: string; issueKey?: string; note?: string };
type Ledger = { items: Record<string, StockItem>; moves: StockMove[] };
const STOCK_KEY = 'materials:stock';
const MOVES_KEPT = 200;

const round2 = (n: number) => Number(n.toFixed(2));
const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
const text = (raw: unknown, max: number) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

type Ctx = {
  v: Viewer;
  c: Chain & { plan: FixPlan };
  s: Settings;
  key: string;
  wo?: WorkOrder;
  pinned?: PinnedPolicy;
  policy?: MaterialsPolicy;
  lines: MaterialLine[];
  /** The lines the builder supplies: only these go to purchasing. */
  builder: MaterialLine[];
  request?: MaterialsRequest;
  staff: boolean;
  open: boolean;
  rate: (name: string, unit: string) => number | undefined;
};

export class MaterialsDesk {
  constructor(private h: MaterialsHost) {}

  private get store() {
    return this.h.store;
  }

  // ---------- one punch item ----------
  /**
   * Everything the checks need for one punch item. Refused until the plan is approved. The issue key is validated
   * here; the viewer (role, company) comes from the caller.
   */
  private async ctx(caller: Caller, rawKey: unknown): Promise<{ stop: Result<never> } | Ctx> {
    const v = await this.h.viewer(caller);
    if (!v) return { stop: fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.') };
    return this.ctxFor(v, rawKey);
  }

  private async ctxFor(v: Viewer, rawKey: unknown): Promise<{ stop: Result<never> } | Ctx> {
    const key = String(rawKey ?? '').trim().toUpperCase();
    if (!KEY_RE.test(key)) return { stop: fail('VALIDATION', 'Give the punch item key, for example HL-10.') };
    const c = await this.h.loadChain(key);
    if (!c) return { stop: fail('NOT_FOUND', `${key} is not a SmartSnagFix punch item.`) };
    const blocked = await this.h.guard(v, c.snag);
    if (blocked) return { stop: blocked };
    if (!c.plan || c.plan.status !== 'approved' || !c.procedure) {
      return { stop: fail('INVALID_STATE', `The materials for ${key} are drafted once its fix plan is approved. The approver approves the plan first.`) };
    }
    const steps = new Map(c.procedure.steps.map((st) => [st.stepId, st]));
    const planned = c.plan.stages.filter((st) => !st.removed).map((st) => steps.get(st.stepId)).filter((st): st is Step => !!st);
    const [wos, s, pinned] = await Promise.all([this.store.listWorkOrders(), this.store.getSettings(), this.store.getMaterialsPolicy()]);
    const wo = wos.find((w) => w.woId === c.snag.woId);
    const lines = materialLines(planned, c.procedure, wo?.boq);
    const policy = pinned?.policy;
    return {
      v, c: c as Ctx['c'], s, key, wo, pinned, policy, lines,
      builder: lines.filter((l) => supplyOf(policy, l.name, wo).by === 'builder'),
      request: c.snag.materialsRequest,
      staff: v.persona === 'developer' && (v.role === 'qa' || v.role === 'approver'),
      open: c.snag.state !== 'closed' && c.snag.state !== 'no_defect',
      rate: (name, unit) => rateOf(policy, wo, name, unit)?.rate,
    };
  }

  /** What the crew recorded on the steps, added up per material (the latest attempt of each step). */
  private used(c: Chain): Map<string, number> {
    const used = new Map<string, number>();
    for (const st of stageStatuses(c)) {
      const m = st.step?.material;
      const r = st.record;
      if (!m || !r || r.materialQty === undefined) continue;
      const k = matKey({ name: m.name, unit: r.materialUnit ?? m.unit });
      used.set(k, round2((used.get(k) ?? 0) + r.materialQty));
    }
    return used;
  }

  /** Who has to approve a request of this kind for these items, from the policy and the company's own rates. */
  private needFor(x: Ctx, doc: PolicyDoc, items: MaterialItem[]): { need: ApprovalNeed | { refuse: string }; amount?: number; noRate: string[] } {
    const priced = priceItems(items, x.rate);
    return { need: approvalFor(x.policy, doc, priced.amount), ...priced };
  }

  private approvalView(x: Ctx, doc: PolicyDoc, r: { items: MaterialItem[]; approval?: Approval }): ApprovalView {
    const live = this.needFor(x, doc, r.items);
    const a = r.approval;
    const need = a?.need ?? live.need;
    const money = x.staff;
    const amount = a?.amount ?? live.amount;
    const noRate = a?.noRate ?? live.noRate;
    // The reason names the amount and the limit, so only staff who see money read it.
    const why = (n: ApprovalNeed) => (money ? n.why : `${n.title.charAt(0).toUpperCase()}${n.title.slice(1)} approves${n.second ? `, then ${n.second.title}` : ''}.`);
    const base = { ...(money && amount !== undefined ? { amount } : {}), ...(noRate.length ? { noRate } : {}), ...((a ? a.cite : policyCite(x.pinned)) ? { cite: a ? a.cite : policyCite(x.pinned) } : {}) };
    if ('refuse' in need) {
      const blocked = money ? need.refuse : 'The Materials policy names nobody who can approve this. The builder has to add an approver.';
      return { status: 'waiting', needs: 'nobody on the policy', why: blocked, blocked, canApprove: false, ...base };
    }
    const status = approvalStatus(a);
    const step = approvalStep(need, a, x.v.role);
    return {
      status,
      needs: need.title,
      ...(need.second ? { second: need.second.title } : {}),
      why: why(need),
      ...base,
      canApprove: x.v.persona === 'developer' && 'step' in step,
      ...(a?.sentBack ? { sentBack: a.sentBack.reason } : {}),
    };
  }

  private async view(x: Ctx): Promise<MaterialsView> {
    const { v, c, wo, key, lines, request, policy, pinned, staff, open } = x;
    const site = await this.h.deps.jira.siteUrl().catch(() => '');
    const browse = (k: string) => (site ? `${site}/browse/${k}` : undefined);
    const used = this.used(c);
    const supply: LineStatus[] = lines.map((l) => {
      const sp = supplyOf(policy, l.name, wo);
      const w = wastageOf(policy, l.name);
      return {
        name: l.name,
        unit: l.unit,
        by: sp.by,
        from: sp.from,
        ...(sp.source ? { source: sp.source } : {}),
        ...(sp.vendor ? { vendor: sp.vendor.vendors, product: sp.vendor.product } : {}),
        wastagePct: w.pct,
        allowed: round2(l.max * (1 + w.pct / 100)),
        approved: approvedQty(request, l),
        issued: issuedQty(request, l),
        confirmed: round2((request?.slips ?? []).filter((sl) => matKey(sl) === matKey(l) && sl.confirmed).reduce((n, sl) => n + sl.qty, 0)),
        returned: returnedQty(request, l),
        used: used.get(matKey(l)) ?? 0,
        ...(pinned && (sp.from === 'policy' || w.onPolicy) ? { cite: policyCite(pinned, l.name) } : {}),
      };
    });
    const by: MaterialsBy = x.builder.length ? 'builder' : 'contractor';
    const sentBack = approvalStatus(request?.approval) === 'sent_back';
    const sendable = by === 'builder' && (!request || sentBack) && open;
    const approval = request ? this.approvalView(x, 'material request', request) : undefined;
    const approved = approval?.status === 'approved';
    const slips = request?.slips ?? [];
    const crew = v.role === 'contractor' && !!v.company && v.company === wo?.contractorName;
    const reconLines: ReconLineView[] = (request?.recon?.lines ?? []).map((l) => {
      const status = recoveryStatus(l);
      const need = l.decision?.need ?? approvalFor(policy, 'back-charge', l.amount);
      const pending = status === 'open' || status === 'waiting_second';
      const step = !pending || 'refuse' in need ? undefined : approvalStep(need, l.decision ? { need, first: l.decision.first } : undefined, v.role);
      const { rate: _r, amount: _a, ...bare } = l;
      return { ...(staff ? l : bare), status, words: reconWords(l), canDecide: v.persona === 'developer' && !!step && 'step' in step, ...(pending && !('refuse' in need) ? { needs: status === 'waiting_second' ? need.second!.title : need.title } : {}) };
    });
    const left = x.builder.some((l) => approvedQty(request, l) > issuedQty(request, l));
    const out = lines.some((l) => issuedQty(request, l) > returnedQty(request, l));
    const waitingOn = approval && !approved ? (approval.status === 'waiting_second' ? approval.second : approval.needs) : undefined;
    const next = !lines.length
      ? 'The approved steps carry no material allowance, so there is nothing to request.'
      : by === 'contractor'
        ? `The contractor supplies these${wo ? ` on ${wo.woId}` : ''}, so nothing goes to purchasing.`
        : request?.recon
          ? reconLines.some((l) => l.status === 'open' || l.status === 'waiting_second') ? 'Reconciled at sign-off. An excess is waiting for a decision on the pay app check.' : 'Reconciled at sign-off.'
          : !request || sentBack
            ? open
              ? `${sentBack ? `Sent back: ${request!.approval!.sentBack!.reason}. ` : ''}A person (the site engineer or the approver) sends it from the SmartSnagFix panel. Nothing is requested until then.`
              : `${key} is signed off, so nothing more is requested for it.`
            : approval?.blocked
              ? approval.blocked
              : waitingOn
                ? `Sent to purchasing as ${request.issueKey}. Waiting for ${waitingOn} to approve.`
                : slips.some((sl) => !sl.confirmed)
                  ? `Sent to purchasing as ${request.issueKey}. Issued, waiting for the crew to confirm receipt.`
                  : slips.length
                    ? `Sent to purchasing as ${request.issueKey}. Issued and received. It is reconciled at sign-off.`
                    : `Sent to purchasing as ${request.issueKey}. Approved, waiting for the store to issue.`;
    const shown = request && !sentBack ? request : undefined;
    return {
      issueKey: key,
      lines,
      suppliedBy: by,
      ...(wo ? { contractor: wo.contractorName, woId: wo.woId } : {}),
      note: by === 'contractor' ? CONTRACTOR_NOTE : LIMITS_NOTE,
      canSend: staff && sendable && x.builder.length > 0,
      next,
      ...(shown ? { request: { issueKey: shown.issueKey, items: shown.items, at: shown.at, by: shown.by, ...(shown.via ? { via: shown.via } : {}), ...(browse(shown.issueKey) ? { url: browse(shown.issueKey) } : {}) } } : {}),
      ...(sendable && x.builder.length > 0 && browse(key) ? { sendLink: browse(key) } : {}),
      ...(pinned ? { policy: { cite: policyCite(pinned)!, url: pinned.url, version: pinned.version, title: pinned.title } } : {}),
      policyNote: pinned
        ? supply.some((sp) => sp.from === 'work order')
          ? `${supply.filter((sp) => sp.from === 'work order').map((sp) => sp.name).join(', ')}: not on the Materials policy, so who supplies comes from the work order. A person decides the rest.`
          : `Follows ${policyCite(pinned)}.`
        : `${NO_POLICY}, so who supplies comes from the work order and the approver approves.`,
      ...(taxNote(policy) ? { taxNote: taxNote(policy) } : {}),
      supply,
      ...(approval && !sentBack ? { approval } : {}),
      extras: (request?.extras ?? []).map((e) => ({ id: e.id, issueKey: e.issueKey, items: e.items, reason: e.reason, ...(e.note ? { note: e.note } : {}), at: e.at, ...(browse(e.issueKey) ? { url: browse(e.issueKey) } : {}), reasonLabel: reasonLabel(e.reason), approval: this.approvalView(x, 'extra PO', e) })),
      slips: slips.map((sl) => ({ ...sl, canConfirm: crew && !sl.confirmed && sl.toCompany === v.company })),
      returns: request?.returns ?? [],
      ...(request?.recon ? { recon: { at: request.recon.at, lines: reconLines } } : {}),
      can: {
        approve: !!approval?.canApprove && !sentBack,
        extra: staff && open && approved,
        issue: staff && open && approved && left,
        confirm: crew && slips.some((sl) => !sl.confirmed && sl.toCompany === v.company),
        return: staff && out && !reconLines.some((l) => l.decision),
        decide: reconLines.some((l) => l.canDecide),
      },
      reasonCodes: REASON_CODES,
      currency: policy?.currency ?? x.s.currency ?? 'USD',
    };
  }

  /** The panel's Materials card. Read only. */
  async getMaterials(caller: Caller, p: { issueKey: string }): Promise<Result<MaterialsView>> {
    return this.h.safe<MaterialsView>(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      return 'stop' in x ? x.stop : ok(await this.view(x));
    });
  }

  /**
   * The Rovo action. It drafts and keeps the draft for the punch item (who asked, when, the full allowances); it never
   * writes to Jira. A person sends the request from the panel.
   */
  async draftMaterialRequest(caller: Caller, p: { issueKey: string }): Promise<Result<MaterialsView>> {
    return this.h.safe<MaterialsView>(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      const items = x.lines.map((l) => ({ name: l.name, unit: l.unit, qty: l.max }));
      await this.store.putMeta(`materials:${x.key}`, { items, at: this.h.now(), by: x.v.actorId });
      return ok(await this.view(x));
    });
  }

  /**
   * Rovo's explanation, read only: who supplies each material and why, who has to approve and why, what was issued,
   * and each reconciliation line with the policy row and the procedure step it rests on. Nothing is written.
   */
  async explainMaterials(caller: Caller, p: { issueKey: string }): Promise<Result<{ issueKey: string; lines: string[]; note: string; view: MaterialsView }>> {
    return this.h.safe(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      const view = await this.view(x);
      const out: string[] = [view.policyNote];
      view.supply.forEach((sp, i) => {
        const l = x.lines[i];
        const from = sp.from === 'policy' ? sp.cite : x.wo ? `work order ${x.wo.woId}` : 'no work order, so the contractor';
        out.push(`${sp.name}: supplied by the ${sp.by}${sp.source ? ` (${sp.source}${sp.vendor ? `: ${sp.vendor}` : ''})` : ''}, from ${from}. Allowance ${qtyWords(l.max, l.unit)} (${l.procedureId}, step${l.steps.length > 1 ? 's' : ''} ${l.steps.join(', ')}), plus ${sp.wastagePct}% wastage is ${sp.allowed}. Issued ${sp.issued}, returned ${sp.returned}, used ${sp.used}.`);
      });
      const a = view.approval;
      if (a) out.push(a.status === 'approved' ? `The request ${view.request?.issueKey} is approved. ${a.why}` : `The request ${view.request?.issueKey ?? ''} waits for ${a.status === 'waiting_second' ? a.second : a.needs}. ${a.why}`);
      for (const e of view.extras) out.push(`Extra request ${e.issueKey} (${e.reasonLabel.toLowerCase()}): ${e.approval.status === 'approved' ? 'approved' : `waits for ${e.approval.status === 'waiting_second' ? e.approval.second : e.approval.needs}`}. ${e.approval.why}`);
      const waiting = view.slips.filter((sl) => !sl.confirmed);
      if (waiting.length) out.push(`The crew has not confirmed receiving ${waiting.map((sl) => `${sl.name} ${qtyWords(sl.qty, sl.unit)}`).join(', ')}.`);
      for (const l of view.recon?.lines ?? []) out.push(`${l.words} Excess is issued, less returned, less the allowance with wastage (${[l.policyCite ?? 'no policy row, so 0% wastage', l.procedureCite].join('; ')}).${l.needs ? ` ${l.needs} decides.` : ''}`);
      if (view.taxNote) out.push(view.taxNote);
      return ok({ issueKey: x.key, lines: out, note: 'I can explain this. A person approves, issues, confirms and decides in the SmartSnagFix panel; I cannot.', view });
    });
  }

  /** Raises the request for purchasing: in the service project when the property has a purchasing request type, else a Jira work item. */
  private async raise(x: Ctx, items: MaterialItem[], extra?: { reason: ReasonCode; note?: string }): Promise<{ key: string; via: 'jsm' | 'jira' } | Result<never>> {
    const { s, v, c, wo, key } = x;
    if (!s.projectKey) return fail('INVALID_STATE', 'SmartSnagFix is not set up yet.');
    const doc: PolicyDoc = extra ? 'extra PO' : 'material request';
    const { need } = this.needFor(x, doc, items);
    const summary = `${extra ? 'Extra materials' : 'Materials'}${requestSummary(key, items).slice('Materials'.length)}`;
    const description = requestDescription({
      punchKey: key,
      place: `Unit ${c.snag.unitId.split('-').pop()}, ${c.snag.room}`,
      items,
      lines: x.lines,
      askedBy: `${v.role === 'qa' ? 'The site engineer' : 'The approver'} (the reporter of this work item)`,
      ...(wo ? { workOrder: `${wo.woId} (${wo.contractorName})` } : {}),
      more: [
        ...(extra ? [`Extra request, for this reason: ${reasonLabel(extra.reason)}${extra.note ? `. ${extra.note}` : ''}`] : []),
        'refuse' in need ? need.refuse : `Approval: ${need.title}${need.second ? `, then ${need.second.title}` : ''}. ${need.why}`,
        x.pinned ? `Policy: ${policyCite(x.pinned)} ${x.pinned.url}`.trim() : `${NO_POLICY}.`,
        ...(taxNote(x.policy) ? [taxNote(x.policy)!] : []),
      ],
    });
    const portal = s.portal;
    if (portal?.purchasingRequestTypeId) {
      // The service project's own approval step, when the admin set one up, runs next to this gate, never instead of it.
      const jsm = await this.h.deps.jira.raisePortalRequest({ serviceDeskId: portal.serviceDeskId, requestTypeId: portal.purchasingRequestTypeId }, key, summary, description).catch(() => undefined);
      if (jsm) return { key: jsm, via: 'jsm' };
    }
    const [jiraKey] = await this.h.deps.jira.createIssues(s.projectKey, s.issueTypeName || 'Task', [{ summary, description, labels: [MATERIALS_LABEL] }]);
    // The link is a convenience; the request already names the punch item in its summary and description.
    await this.h.deps.jira.linkIssues(jiraKey, key).catch(() => undefined);
    return { key: jiraKey, via: 'jira' };
  }

  /** Writes the punch item's materials record on the latest copy of the punch item, with one audit entry. */
  private async save(x: Ctx, change: (req: MaterialsRequest | undefined) => MaterialsRequest, action: string, detail?: unknown): Promise<MaterialsRequest> {
    // Read the punch item again so a change made while Jira answered is not overwritten.
    const snag = (await this.store.getSnag(x.key)) ?? x.c.snag;
    const next = change(snag.materialsRequest);
    await this.h.commit([
      { kind: 'snag', value: { ...snag, materialsRequest: next } },
      { kind: 'audit', value: await this.h.audit(x.key, x.v.actorId, action, detail) },
    ]);
    return next;
  }

  /**
   * A person (QA or the approving engineer, never the contractor) sends the request for the lines the builder
   * supplies. Quantities may be lowered, never raised above the procedure's allowance. One request per punch item: a
   * second send returns the first, unless the first was sent back.
   */
  async sendMaterialRequest(caller: Caller, p: { issueKey: string; items?: unknown }): Promise<Result<{ request: MaterialsRequest & { url?: string }; existing: boolean }>> {
    return this.h.safe<{ request: MaterialsRequest & { url?: string }; existing: boolean }>(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      const { v, wo, key } = x;
      const site = await this.h.deps.jira.siteUrl().catch(() => '');
      const withUrl = (r: MaterialsRequest) => ({ ...r, ...(site ? { url: `${site}/browse/${r.issueKey}` } : {}) });
      if (!x.staff) return fail('FORBIDDEN_ROLE', 'The site engineer or the approver sends a materials request. A contractor cannot.');
      const sentBack = approvalStatus(x.request?.approval) === 'sent_back';
      if (x.request && !sentBack) return ok({ request: withUrl(x.request), existing: true });
      if (x.lines.length === 0) return fail('INVALID_STATE', 'The approved steps carry no material allowance, so there is nothing to request.');
      if (x.builder.length === 0) return fail('INVALID_STATE', `The contractor supplies the materials${wo ? ` on ${wo.woId}` : ''}, so there is nothing to send to purchasing.`);
      if (!x.open) return fail('INVALID_STATE', `${key} is signed off, so nothing more is requested for it.`);
      const checked = checkItems(x.builder, p?.items);
      if (!checked.ok) return fail('VALIDATION', checked.message);
      const raised = await this.raise(x, checked.items);
      if ('ok' in raised) return raised;
      const request: MaterialsRequest = { issueKey: raised.key, items: checked.items, at: this.h.now(), by: v.actorId, ...(raised.via === 'jsm' ? { via: 'jsm' as const } : {}) };
      await this.save(x, () => request, 'materials_requested', { request: raised.key, ...(raised.via === 'jsm' ? { via: 'jsm' } : {}) });
      return ok({ request: withUrl(request), existing: false });
    });
  }

  /**
   * More material for the same repair (an extra PO): its own request for purchasing, with one of the fixed reasons,
   * approved on the policy's extra PO row before any of it can be issued.
   */
  async requestExtraMaterials(caller: Caller, p: { issueKey: string; items: unknown; reason: unknown; note?: unknown }): Promise<Result<{ extra: ExtraRequest }>> {
    return this.h.safe(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      if (!x.staff) return fail('FORBIDDEN_ROLE', 'The site engineer or the approver asks for extra materials. A contractor cannot.');
      if (!x.open) return fail('INVALID_STATE', `${x.key} is signed off, so nothing more is requested for it.`);
      if (approvalStatus(x.request?.approval) !== 'approved' || !x.request) return fail('INVALID_STATE', 'An extra request comes after the first materials request is approved.');
      const reason = reasonCode(p?.reason);
      if (!reason) return fail('VALIDATION', `Pick the reason for the extra: ${REASON_CODES.map((r) => r.label).join(', ')}.`);
      const checked = checkExtraItems(x.builder, p?.items);
      if (!checked.ok) return fail('VALIDATION', checked.message);
      const note = text(p?.note, 300);
      const raised = await this.raise(x, checked.items, { reason, ...(note ? { note } : {}) });
      if ('ok' in raised) return raised;
      const extra: ExtraRequest = { id: `X${this.h.rand()}`, issueKey: raised.key, via: raised.via, items: checked.items, reason, ...(note ? { note } : {}), at: this.h.now(), by: x.v.actorId };
      await this.save(x, (req) => ({ ...req!, extras: [...(req!.extras ?? []), extra] }), 'materials_extra_requested', { request: raised.key, reason });
      return ok({ extra });
    });
  }

  /** No self-approval, on the person: the real refusal first, then demo mode's labelled override (written to the audit log). */
  private async duty(v: Viewer, others: (string | undefined)[], did: string, what: string, key: string, override: unknown): Promise<Result<never> | null> {
    const conflict = dutyConflict(v.actorId, others);
    if (conflict === 'actor') return fail('SOD_VIOLATION', `You ${did}, so a different person has to ${what}.`);
    return conflict === 'person' ? this.h.demoDutyCheck(v, others, what, key, override) : null;
  }

  /**
   * The policy's approver approves a request or sends it back. Who that is comes from the Approvals table for the
   * amount (quantity x the company's own rate); over the limit a second approver signs too. Never the requester, and
   * the second approver is never the first.
   */
  async reviewMaterialRequest(caller: Caller, p: { issueKey: string; decision: 'approve' | 'send_back'; extraId?: unknown; reason?: unknown; demoOverride?: boolean }): Promise<Result<{ status: ApprovalStatus; waitingFor?: string }>> {
    return this.h.safe(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      const { v, request } = x;
      if (v.persona !== 'developer' || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'The builder\'s approver decides a materials request. A contractor cannot.');
      if (!request) return fail('INVALID_STATE', 'Nothing has been sent to purchasing for this punch item yet.');
      if (p?.decision !== 'approve' && p?.decision !== 'send_back') return fail('VALIDATION', 'The decision is approve or send back.');
      const extraId = p?.extraId === undefined || p.extraId === null || p.extraId === '' ? undefined : String(p.extraId);
      const target = extraId ? request.extras?.find((e) => e.id === extraId) : request;
      if (!target) return fail('NOT_FOUND', 'That extra request is not on this punch item.');
      const doc: PolicyDoc = extraId ? 'extra PO' : 'material request';
      const live = this.needFor(x, doc, target.items);
      const before = target.approval;
      const need = before?.need ?? live.need;
      if ('refuse' in need) return fail('INVALID_STATE', need.refuse);
      const status = approvalStatus(before);
      if (status === 'approved' || status === 'sent_back') return fail('INVALID_STATE', status === 'approved' ? 'This request is already approved.' : 'This request was sent back. It has to be sent again first.');
      const step = approvalStep(need, before, v.role);
      if ('refuse' in step) return fail('FORBIDDEN_ROLE', step.refuse);
      const demo = await this.duty(v, [target.by, before?.first?.by], 'asked for or already approved these materials', 'approve materials you asked for', x.key, p.demoOverride);
      if (demo) return demo;
      const sign = { by: v.actorId, at: this.h.now() };
      const base: Approval = before ?? { need, ...(live.amount !== undefined ? { amount: live.amount } : {}), ...(live.noRate.length ? { noRate: live.noRate } : {}), ...(policyCite(x.pinned) ? { cite: policyCite(x.pinned) } : {}) };
      let next: Approval;
      if (p.decision === 'send_back') {
        const reason = text(p?.reason, 300);
        if (reason.length < 3) return fail('VALIDATION', 'Say why it is sent back.');
        next = { ...base, sentBack: { ...sign, reason } };
      } else next = step.step === 'first' ? { ...base, first: sign } : { ...base, second: sign };
      const apply = (req: MaterialsRequest | undefined): MaterialsRequest =>
        extraId ? { ...req!, extras: (req!.extras ?? []).map((e) => (e.id === extraId ? { ...e, approval: next } : e)) } : { ...req!, approval: next };
      await this.save(x, apply, p.decision === 'approve' ? 'materials_approved' : 'materials_sent_back', { request: target.issueKey, step: step.step, ...(base.amount !== undefined ? { amount: base.amount } : {}), ...(base.cite ? { policy: base.cite } : {}) });
      const now = approvalStatus(next);
      return ok({ status: now, ...(now === 'waiting_second' ? { waitingFor: need.second!.title } : {}) });
    });
  }

  // ---------- the site store ----------
  private async ledger(): Promise<Ledger> {
    return (await this.store.getMeta<Ledger>(STOCK_KEY)) ?? { items: {}, moves: [] };
  }

  private async move(m: StockMove): Promise<void> {
    const led = await this.ledger();
    const k = matKey(m);
    const it = led.items[k] ?? { name: m.name, unit: m.unit, received: 0, issued: 0, returned: 0 };
    const field = m.kind === 'receive' ? 'received' : m.kind === 'issue' ? 'issued' : 'returned';
    it[field] = round2(it[field] + m.qty);
    led.items[k] = it;
    led.moves = [...led.moves, m].slice(-MOVES_KEPT);
    await this.store.putMeta(STOCK_KEY, led);
  }

  private static onHand(it: StockItem): number | undefined {
    return it.received > 0 ? round2(it.received - it.issued + it.returned) : undefined;
  }

  private async storeStaff(caller: Caller, what: string): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
    if (v.persona !== 'developer' || (v.role !== 'qa' && v.role !== 'approver')) return fail('FORBIDDEN_ROLE', `Site staff (the site engineer or the approver) ${what}.`);
    return v;
  }

  /** The site store: what was received, issued and returned per material. On hand only where a receipt was recorded. */
  async getStock(caller: Caller): Promise<Result<{ items: StockItem[]; moves: StockMove[] }>> {
    return this.h.safe(async () => {
      const v = await this.storeStaff(caller, 'see the site store');
      if ('ok' in v) return v;
      const led = await this.ledger();
      return ok({ items: Object.values(led.items).map((it) => ({ ...it, ...(MaterialsDesk.onHand(it) !== undefined ? { onHand: MaterialsDesk.onHand(it) } : {}) })), moves: led.moves.slice(-20).reverse() });
    });
  }

  /**
   * The issue slip: site staff record what the store handed to the contractor for this punch item. Only approved
   * quantities, and no more than the store holds where its stock is counted.
   */
  async issueMaterials(caller: Caller, p: { issueKey: string; name: unknown; unit: unknown; qty: unknown }): Promise<Result<{ slip: IssueSlip }>> {
    return this.h.safe(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      if (!x.staff) return fail('FORBIDDEN_ROLE', 'Site staff (the site engineer or the approver) record an issue slip. A contractor cannot.');
      if (!x.open) return fail('INVALID_STATE', `${x.key} is signed off, so nothing more is issued for it.`);
      if (!x.wo) return fail('INVALID_STATE', `${x.key} has no work order, so there is no contractor to issue to.`);
      const checked = checkIssue(x.request, p);
      if (!checked.ok) return fail(x.request ? 'VALIDATION' : 'INVALID_STATE', checked.message);
      const item = checked.item;
      const stock = (await this.ledger()).items[matKey(item)];
      const onHand = stock ? MaterialsDesk.onHand(stock) : undefined;
      if (onHand !== undefined && item.qty > onHand) return fail('INVALID_STATE', `The site store holds ${qtyWords(onHand, item.unit)} of ${item.name}, so ${qtyWords(item.qty, item.unit)} cannot be issued. Record the stock received first.`);
      const slip: IssueSlip = { id: `S${this.h.rand()}`, ...item, toCompany: x.wo.contractorName, at: this.h.now(), by: x.v.actorId };
      await this.save(x, (req) => ({ ...req!, slips: [...(req!.slips ?? []), slip] }), 'materials_issued', { slip: slip.id, material: item.name, qty: item.qty, unit: item.unit, to: slip.toCompany });
      await this.move({ kind: 'issue', name: item.name, unit: item.unit, qty: item.qty, at: slip.at, by: slip.by, issueKey: x.key });
      return ok({ slip });
    });
  }

  /** The crew confirms they received what a slip says. The contractor on the work order, and never the person who issued it. */
  async confirmMaterialReceipt(caller: Caller, p: { issueKey: string; slipId: unknown; demoOverride?: boolean }): Promise<Result<{ slip: IssueSlip }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      return this.confirmFor(v, p?.issueKey, p?.slipId, p?.demoOverride);
    });
  }

  /** The same confirmation for a viewer already checked (the contractor portal checks the person its own way). */
  async confirmFor(v: Viewer, issueKey: unknown, slipId: unknown, demoOverride?: unknown): Promise<Result<{ slip: IssueSlip }>> {
    const x = await this.ctxFor(v, issueKey);
    if ('stop' in x) return x.stop;
    if (v.role !== 'contractor' || !v.company || v.company !== x.wo?.contractorName) return fail('FORBIDDEN_ROLE', 'The contractor\'s crew on this work order confirms receipt. The store cannot confirm its own slip.');
    const slip = x.request?.slips?.find((sl) => sl.id === String(slipId ?? ''));
    if (!slip) return fail('NOT_FOUND', 'That issue slip is not on this punch item.');
    if (slip.confirmed) return fail('INVALID_STATE', `Receipt of ${slip.name} ${qtyWords(slip.qty, slip.unit)} is already confirmed.`);
    const demo = await this.duty(v, [slip.by], 'issued these materials', 'confirm receipt of materials you issued', x.key, demoOverride);
    if (demo) return demo;
    const done: IssueSlip = { ...slip, confirmed: { by: v.actorId, at: this.h.now() } };
    await this.save(x, (req) => ({ ...req!, slips: (req!.slips ?? []).map((sl) => (sl.id === slip.id ? done : sl)) }), 'materials_received', { slip: slip.id });
    return ok({ slip: done });
  }

  /** Unused material back to the store, where the policy takes that material back. It lowers what can be recovered. */
  async returnMaterials(caller: Caller, p: { issueKey: string; name: unknown; unit: unknown; qty: unknown }): Promise<Result<{ returned: ReturnSlip }>> {
    return this.h.safe(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      if (!x.staff) return fail('FORBIDDEN_ROLE', 'Site staff (the site engineer or the approver) record a return. A contractor cannot.');
      const checked = checkReturn(x.request, p);
      if (!checked.ok) return fail('VALIDATION', checked.message);
      const item = checked.item;
      if (returnAllowed(x.policy, item.name) === false) return fail('INVALID_STATE', `${item.name} is not taken back (${policyCite(x.pinned, item.name)}).`);
      if (x.request?.recon?.lines.some((l) => matKey(l) === matKey(item) && l.decision)) return fail('INVALID_STATE', `The ${item.name} excess is already decided, so a return no longer changes it.`);
      const back: ReturnSlip = { id: `R${this.h.rand()}`, ...item, at: this.h.now(), by: x.v.actorId };
      await this.save(
        x,
        (req) => {
          const next: MaterialsRequest = { ...req!, returns: [...(req!.returns ?? []), back] };
          // After sign-off the reconciliation follows the return.
          return next.recon ? { ...next, recon: { at: next.recon.at, lines: reconcile({ lines: x.lines, request: next, used: this.used(x.c), policy: x.policy, pinned: x.pinned, rate: x.rate }) } } : next;
        },
        'materials_returned',
        { material: item.name, qty: item.qty, unit: item.unit },
      );
      await this.move({ kind: 'return', name: item.name, unit: item.unit, qty: item.qty, at: back.at, by: back.by, issueKey: x.key });
      return ok({ returned: back });
    });
  }

  /**
   * Sign-off: what was issued against the allowance with its wastage, what was used and what came back. Called by the
   * service right after a punch item closes. An excess becomes a recovery line on the bill check. No slips: nothing.
   */
  async reconcileAtClose(issueKey: string, actor: string): Promise<void> {
    const c = await this.h.loadChain(issueKey);
    const req = c?.snag.materialsRequest;
    if (!c || !req?.slips?.length || !c.plan || !c.procedure) return;
    const steps = new Map(c.procedure.steps.map((st) => [st.stepId, st]));
    const planned = c.plan.stages.filter((st) => !st.removed).map((st) => steps.get(st.stepId)).filter((st): st is Step => !!st);
    const [wos, pinned] = await Promise.all([this.store.listWorkOrders(), this.store.getMaterialsPolicy()]);
    const wo = wos.find((w) => w.woId === c.snag.woId);
    const policy = pinned?.policy;
    const lines = reconcile({ lines: materialLines(planned, c.procedure, wo?.boq), request: req, used: this.used(c), policy, pinned, rate: (name, unit) => rateOf(policy, wo, name, unit)?.rate });
    await this.h.commit([
      { kind: 'snag', value: { ...c.snag, materialsRequest: { ...req, recon: { at: this.h.now(), lines } } } },
      { kind: 'audit', value: await this.h.audit(issueKey, actor, 'materials_reconciled', { excess: lines.filter((l) => l.excess > 0).map((l) => `${l.name} ${l.excess} ${l.unit}`) }) },
    ]);
  }

  /**
   * The costing decision on one excess: recover it from the contractor at the company's own rate, or accept it. Both
   * need one of the fixed reasons. Who decides comes from the policy's back-charge row for the amount; never a person
   * who requested or issued the material, and a second approver over the limit.
   */
  async decideRecovery(caller: Caller, p: { issueKey: string; name: unknown; unit: unknown; action: unknown; reason: unknown; note?: unknown; demoOverride?: boolean }): Promise<Result<{ status: RecoveryStatus; waitingFor?: string; amount?: number }>> {
    return this.h.safe(async () => {
      const x = await this.ctx(caller, p?.issueKey);
      if ('stop' in x) return x.stop;
      const { v, request } = x;
      if (v.persona !== 'developer' || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'The builder\'s costing engineer decides a recovery. A contractor cannot.');
      const m = { name: text(p?.name, 80), unit: text(p?.unit, 20) };
      const line = request?.recon?.lines.find((l) => matKey(l) === matKey(m));
      if (!request?.recon) return fail('INVALID_STATE', `${x.key} is reconciled at sign-off. There is nothing to decide before that.`);
      if (!line || !(line.excess > 0)) return fail('NOT_FOUND', `There is no ${m.name || 'material'} excess on ${x.key}.`);
      const status = recoveryStatus(line);
      if (status !== 'open' && status !== 'waiting_second') return fail('INVALID_STATE', `The ${line.name} excess is already decided.`);
      const need = line.decision?.need ?? approvalFor(x.policy, 'back-charge', line.amount);
      if ('refuse' in need) return fail('INVALID_STATE', need.refuse);
      const step = approvalStep(need, line.decision ? { need, first: line.decision.first } : undefined, v.role);
      if ('refuse' in step) return fail('FORBIDDEN_ROLE', step.refuse.replace('approves this', 'decides this'));
      const others = [request.by, ...(request.extras ?? []).map((e) => e.by), ...(request.slips ?? []).filter((sl) => matKey(sl) === matKey(line)).map((sl) => sl.by), line.decision?.first.by];
      const demo = await this.duty(v, others, 'requested, issued or already decided this material', 'decide a recovery on materials you requested or issued', x.key, p.demoOverride);
      if (demo) return demo;
      const action: 'recover' | 'accept' | undefined = p?.action === 'recover' || p?.action === 'accept' ? p.action : undefined;
      const reason = reasonCode(p?.reason);
      if (!action) return fail('VALIDATION', 'The decision is recover or accept.');
      if (!reason) return fail('VALIDATION', `Pick a reason: ${REASON_CODES.map((r) => r.label).join(', ')}.`);
      if (action === 'recover' && reason === 'design_change') return fail('VALIDATION', 'A design change is the builder\'s cost, so it cannot be recovered from the contractor. Accept it with that reason.');
      if (action === 'recover' && line.unconfirmed > 0) return fail('INVALID_STATE', `The crew has not confirmed receiving ${qtyWords(line.unconfirmed, line.unit)} of ${line.name}, so the issue is not proven. Ask the crew to confirm, or accept with a reason.`);
      const first = line.decision;
      if (first && (first.action !== action || first.reason !== reason)) return fail('VALIDATION', `The first approver chose ${first.action} (${reasonLabel(first.reason).toLowerCase()}). Confirm that, or ask them to change it.`);
      const sign = { by: v.actorId, at: this.h.now() };
      const note = text(p?.note, 300);
      const decision: RecoveryDecision = first ? { ...first, second: sign } : { action, reason, ...(note ? { note } : {}), need, first: sign };
      const next = { ...line, decision };
      await this.save(x, (req) => ({ ...req!, recon: { at: req!.recon!.at, lines: req!.recon!.lines.map((l) => (matKey(l) === matKey(line) ? next : l)) } }), 'materials_recovery_decided', { material: line.name, action, reason, step: step.step, ...(line.amount !== undefined ? { amount: line.amount } : {}), ...(line.policyCite ? { policy: line.policyCite } : {}) });
      const now = recoveryStatus(next);
      return ok({ status: now, ...(now === 'waiting_second' ? { waitingFor: need.second!.title } : {}), ...(now === 'recover' && line.amount !== undefined ? { amount: line.amount } : {}) });
    });
  }

  // ---------- the Materials policy page ----------
  private policyTitle(s: Settings): string {
    return s.property ? `${s.property.name} Materials policy` : DEMO_POLICY_TITLE;
  }

  /** The first draft's cells: the demo's sample policy on the demo tower, else rows for the company's own materials. */
  private async starter(s: Settings): Promise<PolicyDraft> {
    if (!s.property) return DEMO_POLICY;
    const [procs, wos] = await Promise.all([this.store.listProcedureCache(), this.store.listWorkOrders()]);
    const materials = procs.flatMap((pr) => pr.steps.filter((st) => st.material?.name).map((st) => ({ name: st.material!.name.trim(), by: (wos.some((w) => w.discipline === pr.discipline && w.materialsBy === 'builder') ? 'builder' : 'contractor') as MaterialsBy })));
    return starterDraft(s.property.name, s.currency ?? 'USD', materials);
  }

  /**
   * The policy as the app holds it: the approved version, a draft waiting for approval with what blocks it, and
   * whether the page has moved on since it was approved. Read only (this is also what Rovo reads). Site staff only:
   * it carries the company's rates.
   */
  async getMaterialsPolicy(caller: Caller): Promise<Result<PolicyView>> {
    return this.h.safe<PolicyView>(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona !== 'developer' || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'The Materials policy is for the builder\'s site team.');
      const [s, pinned] = await Promise.all([this.store.getSettings(), this.store.getMaterialsPolicy()]);
      const d = s.materialsPolicyDraft;
      const [live, draftPage] = await Promise.all([
        pinned && !pinned.pageId.startsWith('local-') ? this.h.deps.confluence.getPage(pinned.pageId).catch(() => undefined) : undefined,
        d ? this.h.deps.confluence.getPage(d.pageId).catch(() => undefined) : undefined,
      ]);
      const parsed = draftPage ? parsePolicyPage(draftPage.body) : undefined;
      const newer = pinned && live && live.version > pinned.version ? { version: live.version } : undefined;
      return ok({
        ...(pinned ? { approved: { cite: policyCite(pinned)!, url: pinned.url, title: pinned.title, version: pinned.version, at: pinned.at, policy: pinned.policy } } : {}),
        ...(newer ? { newer } : {}),
        ...(d ? { draft: { pageId: d.pageId, url: d.url, title: d.title, at: d.at, problems: !draftPage ? ['the page is gone'] : parsed!.ok ? parsed!.problems : [parsed!.error] } } : {}),
        ...(!pinned && !d ? { starter: await this.starter(s) } : {}),
        canDraft: !!s.spaceKey,
        canApprove: v.role === 'approver' && !!d,
        note: pinned
          ? newer ? `SmartSnagFix runs on ${policyCite(pinned)}. The page is now v${newer.version}; a person approves the new version before it applies.` : `SmartSnagFix runs on ${policyCite(pinned)}.`
          : d ? 'A Materials policy page is drafted. It applies once the approver approves it.' : `${NO_POLICY}. Until then who supplies comes from each work order and the approver approves.`,
      });
    });
  }

  /**
   * A person puts the policy page up for approval. No page yet: a first draft is written to the procedures space
   * (label materials-policy) for the company to fill in. A page with that title already there is the company's own:
   * it is never overwritten, only read and put up for approval. Nothing changes until someone approves it.
   */
  async draftMaterialsPolicy(caller: Caller): Promise<Result<{ pageId: string; url: string; title: string; created: boolean; problems: string[] }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v || v.persona !== 'developer' || v.role === 'contractor' || v.role === 'tenant') return fail('FORBIDDEN_ROLE', 'Site staff draft the Materials policy.');
      const s = await this.store.getSettings();
      if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
      const title = this.policyTitle(s);
      const existing = await findPage(this.h.deps.confluence, s.spaceKey, title);
      let page: { pageId: string; url: string };
      let body: string;
      if (existing) {
        const full = await this.h.deps.confluence.getPage(existing.pageId);
        if (!full) return fail('NOT_FOUND', 'The Materials policy page could not be read.');
        page = existing;
        body = full.body;
      } else {
        body = renderPolicyPage(await this.starter(s), 'Draft', `A first draft from SmartSnagFix. Replace every "not set" with your company's own rule, then approve it in SmartSnagFix setup.`);
        const created = await this.h.deps.confluence.createPage(s.spaceKey, title, body, POLICY_LABEL);
        if ('conflict' in created) return fail('CONFLICT', 'A page with this title already exists.');
        page = created;
      }
      const parsed = parsePolicyPage(body);
      await this.store.putSettings({ ...s, materialsPolicyDraft: { pageId: page.pageId, url: page.url, title, by: v.actorId, at: this.h.now() } });
      return ok({ pageId: page.pageId, url: page.url, title, created: !existing, problems: parsed.ok ? parsed.problems : [parsed.error] });
    });
  }

  /** The approving engineer (not whoever put it up) approves the page as it reads now. That version is pinned and cited. */
  async approveMaterialsPolicy(caller: Caller, p: { demoOverride?: boolean } = {}): Promise<Result<{ cite: string; version: number }>> {
    return this.h.safe(async () => {
      const v = await this.h.viewer(caller);
      if (!v) return fail('FORBIDDEN_ROLE', 'You have no SmartSnagFix role.');
      if (v.role !== 'approver' || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', 'The approver approves the Materials policy. Switch to Approver ("Acting as" on the SmartSnagFix page).');
      const s = await this.store.getSettings();
      const d = s.materialsPolicyDraft;
      if (!d) return fail('INVALID_STATE', 'There is no Materials policy page waiting for approval.');
      const demo = await this.duty(v, [d.by], 'put this policy up for approval', 'approve a policy you drafted', d.pageId, p?.demoOverride);
      if (demo) return demo;
      const page = await this.h.deps.confluence.getPage(d.pageId);
      if (!page) return fail('NOT_FOUND', 'The Materials policy page is gone.');
      const allowed = s.spaceKey ? await this.h.deps.confluence.spaceId(s.spaceKey) : undefined;
      if (!allowed || page.spaceId !== allowed) return fail('VALIDATION', 'That page is not in the procedures space set in SmartSnagFix setup.');
      const parsed = parsePolicyPage(page.body);
      if (!parsed.ok) return fail('VALIDATION', `The page could not be read: ${parsed.error}.`);
      if (parsed.problems.length) return fail('VALIDATION', `Not approved yet: fix these on the page first: ${parsed.problems.join('; ')}.`);
      const pinned: PinnedPolicy = { pageId: page.pageId, url: page.url, title: page.title, version: page.version, policy: parsed.policy, by: v.actorId, at: this.h.now() };
      await this.store.putSettings({ ...s, materialsPolicy: pinned, materialsPolicyDraft: undefined });
      return ok({ cite: policyCite(pinned)!, version: pinned.version });
    });
  }

  /** The demo site store's sample opening stock, when the ledger is empty. */
  private async openingStock(): Promise<void> {
    if (Object.keys((await this.ledger()).items).length) return;
    for (const [name, unit, qty] of [['Membrane', 'gal', 12], ['Thinset', 'bag', 20]] as const) await this.move({ kind: 'receive', name, unit, qty, at: this.h.now(), by: SEED_ACTORS.qa, note: 'Opening stock' });
  }

  /**
   * Reset's page refresh: the demo's pinned policy page back to today's text (plus link, a line back to the tower), and
   * the pin moved to that version, so the app never reports the policy as changed. No write when it already reads so;
   * a policy someone else pinned, or a page deleted by hand, is left alone.
   */
  async refreshDemoPolicy(link: string): Promise<void> {
    const pinned = await this.store.getMaterialsPolicy();
    if (!pinned?.seeded || pinned.pageId.startsWith('local-')) return;
    const c = this.h.deps.confluence;
    const page = await c.getPage(pinned.pageId);
    const body = renderPolicyPage(DEMO_POLICY, 'Approved', '') + link;
    if (!page || (page.body === body && page.title === DEMO_POLICY_TITLE)) return;
    await c.updatePage(page.pageId, DEMO_POLICY_TITLE, body);
    for (const key of ['content-appearance-published', 'content-appearance-draft']) await c.setPageProperty(page.pageId, key, 'full-width').catch(() => undefined);
    const now = await c.getPage(page.pageId);
    const parsed = parsePolicyPage(body);
    await this.store.putSettings({ ...(await this.store.getSettings()), materialsPolicy: { ...pinned, version: now?.version ?? page.version + 1, ...(parsed.ok ? { policy: parsed.policy } : {}), at: this.h.now() } });
  }

  /**
   * The demo's policy, for the seed: the DemoDev starter page written next to the procedure pages (or kept local with
   * no space), approved by the seeded approver like the rest of the seeded chain. A policy already pinned is kept.
   */
  async demoPolicy(s: Settings, resetStock = false, link = ''): Promise<Pick<Settings, 'materialsPolicy'>> {
    if (resetStock) await this.store.putMeta(STOCK_KEY, { items: {}, moves: [] } satisfies Ledger);
    await this.openingStock();
    const pinned = await this.store.getMaterialsPolicy();
    // A seeded pin from before 21 Dec carries the old title: it takes the page's new one.
    if (pinned) return pinned.seeded && pinned.title !== DEMO_POLICY_TITLE ? { materialsPolicy: { ...pinned, title: DEMO_POLICY_TITLE } } : {};
    // link: the line back to the tower, written now so Reset's page refresh finds nothing to change.
    const body = renderPolicyPage(DEMO_POLICY, 'Approved', '') + link;
    let page: { pageId: string; url: string; version: number; body: string } = { pageId: 'local-materials-policy', url: '', version: 1, body };
    if (s.spaceKey) {
      try {
        const existing = await findPage(this.h.deps.confluence, s.spaceKey, DEMO_POLICY_TITLE);
        const made = existing ?? (await this.h.deps.confluence.createPage(s.spaceKey, DEMO_POLICY_TITLE, body, POLICY_LABEL));
        if (!('conflict' in made)) {
          const full = existing ? await this.h.deps.confluence.getPage(existing.pageId) : undefined;
          page = { pageId: made.pageId, url: made.url, version: full?.version ?? 1, body: full?.body ?? body };
        }
      } catch {
        /* Confluence is not reachable: the demo keeps a local copy, like the procedures do */
      }
    }
    const live = parsePolicyPage(page.body);
    // A demo page someone edited into a state that cannot be read: the demo runs on the sample, pinned as local.
    const good = live.ok && !live.problems.length ? { policy: live.policy, ...page } : { policy: (parsePolicyPage(body) as { policy: MaterialsPolicy }).policy, pageId: 'local-materials-policy', url: '', version: 1 };
    return { materialsPolicy: { pageId: good.pageId, url: good.url, title: DEMO_POLICY_TITLE, version: good.version, policy: good.policy, by: SEED_ACTORS.approver, at: this.h.now(), seeded: true } };
  }
}
