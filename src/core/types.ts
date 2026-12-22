// Shared contracts (doc 06). Pure TypeScript, no Forge imports.

/** vp: the demo's read-only reader (the Rework and Money lenses). It is in no allow list, so every role-gated action refuses it. */
export type Role = 'qa' | 'contractor' | 'approver' | 'vp';
/** The roles a site assigns and the server's checks name. qa is shown as "Site engineer". */
export const ROLES: Role[] = ['qa', 'contractor', 'approver'];
/** A role as stored before 18 Dec may be 'witness': that check is the site engineer's (qa) now. */
export const readRole = (r: unknown): Role | undefined => (r === 'witness' ? 'qa' : (r as Role | undefined));
export const readRoleMap = (m: Record<string, unknown> | undefined): Record<string, Role> | undefined =>
  m && Object.fromEntries(Object.entries(m).map(([k, r]) => [k, readRole(r)!]));
/** The roles the demo's switch offers: the site's own, and the read-only VP. */
export const DEMO_ROLES: Role[] = [...ROLES, 'vp'];

export type SnagState =
  | 'raised'
  | 'rca_recorded'
  | 'rca_confirmed'
  | 'plan_approved'
  | 'in_progress'
  | 'chain_complete'
  | 'signed'
  | 'closed'
  | 'no_defect';

export type Discipline = 'structural' | 'architectural' | 'plumbing' | 'electrical' | 'mechanical';
export const DISCIPLINES: Discipline[] = ['structural', 'architectural', 'plumbing', 'electrical', 'mechanical'];

export type CauseClass = 'workmanship' | 'other_trade' | 'design' | 'material' | 'no_defect';
export const CAUSE_CLASSES: CauseClass[] = ['workmanship', 'other_trade', 'design', 'material', 'no_defect'];

export type ErrorCode =
  | 'FORBIDDEN_ROLE'
  | 'SOD_VIOLATION'
  | 'INVALID_STATE'
  | 'GATE_BLOCKED'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLUENCE_UNAVAILABLE'
  | 'CONFLICT'
  | 'UNAVAILABLE'
  | 'INTERNAL';

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; details?: unknown } };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
/**
 * An unexpected error as a sentence a person (or an agent quoting it) can use: the raw text goes to the log only,
 * never to the screen or to Rovo (it can hold request ids, timings or stack text).
 */
export function internalFail<T = never>(e: unknown): Result<T> {
  console.error('[ssf] internal', (e instanceof Error ? e.message : String(e)).slice(0, 300));
  return fail('INTERNAL', 'SmartSnagFix could not finish that just now. Try again in a minute.');
}

export const fail = <T = never>(code: ErrorCode, message: string, details?: unknown): Result<T> => ({
  ok: false,
  error: { code, message, ...(details === undefined ? {} : { details }) },
});

export type Limit = null | { op: '<=' | '>='; value: number; unit: string; period?: string };

export type Step = {
  stepId: string; // "MS-WP-03#5"
  stepNo: number;
  name: string;
  trade: string;
  kind: 'inspect' | 'work' | 'test';
  required: boolean;
  beforeClosing: boolean;
  /** A critical step: the contractor records a video check and the site engineer approves it (the page's Video check column, or the AI's mark on the plan). */
  witness: boolean;
  /** Why the AI marked it critical on this item's plan (gate.ts planStep sets it). */
  criticalWhy?: string;
  evidence: string;
  limit: Limit;
  /** Most people the procedure allows on this step. The contractor's claim is checked against it, never a photo. */
  crewMax?: number;
  /** One material allowance for the step, e.g. Membrane <= 1.5 gal. */
  material?: { name: string; max: number; unit: string };
  /** The quantity this step carries, e.g. Membrane area in sq ft: entered by the contractor on a work step, measured by the engineer on an inspection, test or witnessed step. */
  quantity?: { name: string; unit: string };
  /** The step's planned duration in days (the procedure's Planned days column): the time estimate an item is held to. */
  plannedDays?: number;
};

export type Procedure = {
  pageId: string;
  title: string;
  procedureId: string;
  version: number;
  url: string;
  discipline: Discipline | string;
  defectTypes: string[];
  steps: Step[];
};

export type Citation = {
  pageId: string;
  pageTitle: string;
  pageVersion: number;
  url: string;
  stepNo: number;
  quote: string;
};

export type MissingCode =
  | 'RCA_NOT_CONFIRMED'
  | 'PLAN_NOT_APPROVED'
  | 'REQUIRED_STEP_NOT_IN_PLAN'
  | 'STEP_NOT_RECORDED'
  | 'PHOTO_MISSING'
  | 'WRONG_ROOM'
  | 'READING_MISSING'
  | 'READING_OUT_OF_LIMIT'
  | 'ORDER_VIOLATION'
  | 'WITNESS_PENDING'
  | 'WITNESS_CONFLICT'
  | 'SIGNER_CONFLICT'
  | 'CLAIM_NOT_REVIEWED'
  | 'CLAIM_CONFLICT'
  | 'HEADCOUNT_PENDING'
  | 'HELD_TOO_SHORT';

export type Missing = {
  code: MissingCode;
  seq?: number;
  stepId?: string;
  name?: string;
  beforeClosing?: boolean;
  why: string;
  citation?: Citation;
};

export type GateResult = {
  allowed: boolean;
  state: SnagState;
  missing: Missing[];
  counts: { total: number; recorded: number; verified: number; beforeClosingMissing: number };
  explanationText: string;
};

export type Snag = {
  issueKey: string;
  unitId: string;
  room: string;
  discipline: Discipline | string;
  defectType?: string;
  rawText: string;
  state: SnagState;
  raisedBy: string;
  raisedAt: string;
  woId: string;
  procedureId?: string;
  procedureVer?: string;
  signedBy?: string;
  signedAt?: string;
  // Position of the pin inside the room, 0..1 (UI only; optional)
  pinX?: number;
  pinY?: number;
  /** true: pinX/pinY are fractions of the unit type's plan image. Otherwise they are fractions of the room's box. */
  pinOnPlan?: boolean;
  // Who reported it: QA at inspection (default) or the flat owner through the tenant view.
  /** The contractor portal request for this item's repair steps (JSM), once the plan is approved. */
  portalRequestKey?: string;
  /** qa: raised in Jira; tenant: owner report; field: captured on the Android app. */
  source?: 'qa' | 'tenant' | 'field';
  // Tenant reports wait for QA triage before anyone works on them.
  triage?: 'pending' | 'accepted' | 'rejected';
  triageNote?: string;
  photoKey?: string;
  /** before_handover: found before closing, due by the handover date. warranty: an owner's claim after closing (claim clocks). */
  stage?: 'before_handover' | 'warranty';
  /** quick: after photo + a different person verifies. proven: the full chain from the Confluence procedure. */
  lane?: 'quick' | 'proven';
  /** When the builder received the owner's formal written notice (warranty claims). Only this starts the state's clocks. */
  noticeAt?: string;
  /** The owner's portal request this item came from; status changes are posted there. */
  ownerRequestKey?: string;
  /** The last owner-facing status we posted on that request. */
  ownerNotified?: string;
  /** The owner said a closed item is not fixed: this item is the comeback of that one. */
  comebackOf?: string;
  /** The other way: the comeback raised from this item, written when it is made so the panel needs no scan. */
  cameBackAs?: string;
  ownerConfirmedAt?: string;
  /** The contractor asked for access to the home: when, and what they proposed. */
  accessRequest?: string;
  /** Needs someone today (water running, no power, no heat): a one-day target. */
  urgent?: boolean;
  /** Formal claims: when the builder sent its written offer, and when the owner accepted it. */
  offerAt?: string;
  acceptedAt?: string;
  /** Day (YYYY-MM-DD) the daily overdue nudge last went out, so it is sent once a day at most. */
  nudgedOn?: string;
  /** The materials request a person sent to purchasing for this repair (src/core/materials.ts). One per punch item. */
  materialsRequest?: import('./materials').MaterialsRequest;
  /** Picked from "Who can fix this" over the floor's work order contractor, with the person's reason. */
  pick?: { contractor: string; reason: string; scopeContractor?: string; by: string; at: string };
  /** QA or a witness re-checked it before it was signed and found it not fixed: a redo photo must be taken after this. */
  recheckAt?: string;
  /** Closed at triage as the same defect as this item (not "no defect"): its photo and words sit on that item's trail. */
  duplicateOf?: string;
  /** The phone's short clip next to the frame photo: a Jira attachment, kept as evidence only (never fingerprinted). */
  clip?: { attachmentId: string; fileName: string };
  /** Someone moved this done item out of Done in plain Jira: QA is asked to re-check it. Cleared by a re-check. */
  reopenedInJira?: { by: string; at: string };
  /** The phone's raise photo was picked from the gallery (capture property picked), with its own EXIF time when it had one. */
  photoPicked?: boolean;
  photoTakenAt?: string;
  /** Damaged during the repair of another item (R4): that item and its work order, the cause draft's other trade. */
  causedBy?: { issueKey: string; woId: string };
  /** The other way: items raised as damaged during this item's repair, written when each is raised. */
  damaged?: string[];
  /** Cosmetic, standard or urgent (src/core/severity.ts): the phone's pick (severityFrom phone) or QA's at triage (qa). */
  severity?: import('./severity').Severity;
  severityFrom?: 'phone' | 'qa';
  /** The words after the inspector edited them in the walk review. rawText stays what was first said (raw input is frozen). */
  reviewedText?: string;
  /** The phone walk row this item came from (docs/photo-look-contract.md section 9). */
  walk?: { id: string; row: string; n: number };
};

export type Persona = 'developer' | 'contractor' | 'tenant';
export const PERSONAS: Persona[] = ['developer', 'contractor', 'tenant'];
/** A persona is a view, not a permission. Roles (qa/contractor/approver/witness) stay the permission model. */
export type PersonaView = { persona: Persona; company?: string; unitId?: string };

export type Rca = {
  issueKey: string;
  method: string;
  causeClass: CauseClass;
  causedByWo?: string;
  note: string;
  status: 'recorded' | 'confirmed' | 'returned';
  recordedBy: string;
  recordedAt: string;
  confirmedBy?: string;
  confirmedAt?: string;
  returnReason?: string;
  evidence?: { photoKey: string; photoSha?: string };
};

export type PlanStage = { seq: number; stepId: string; removed?: boolean; removalReason?: string; /** The AI marked this step critical (hard to verify once done): its one-line reason. */ critical?: string };

export type FixPlan = {
  issueKey: string;
  procedureId: string;
  pageId: string;
  pageVersion: string;
  proposedBy: string;
  proposalSource: 'agent' | 'user' | 'seed';
  status: 'proposed' | 'approved' | 'returned';
  approvedBy?: string;
  approvedAt?: string;
  agentNote?: string;
  proposedCause?: CauseClass;
  stages: PlanStage[];
  amendments?: { at: string; by: string; note: string }[];
};

export type StageRecord = {
  key: string; // issueKey#seq#n
  issueKey: string;
  seq: number;
  attempt: number;
  stepId: string;
  photoKey?: string;
  photoSha?: string;
  pinRoom: string;
  reading?: number;
  readingUnit?: string;
  recordedBy: string;
  recordedAt: string;
  witnessBy?: string;
  witnessAt?: string;
  witnessDecision?: 'witnessed' | 'rejected';
  note?: string;
  pass: boolean;
  seeded?: boolean;
  superseded?: boolean;
  /** The contractor's claim for this step (builder side only; never shown to owners). */
  crew?: number;
  materialQty?: number;
  materialUnit?: string;
  /** Set when the claim is over the procedure's allowance; the photo still counts. */
  claimFlag?: 'over';
  claimReason?: string;
  /** The engineer's check of a flagged claim. sent_back means the step is recorded again. */
  claimDecision?: 'accepted' | 'sent_back';
  claimReviewedBy?: string;
  claimReviewedAt?: string;
  claimNote?: string;
  /** The site engineer's own count of the crew at the inspection of a step with a crew allowance. */
  witnessCrew?: number;
  /** The site engineer's inspection of a hold point (witnessBy/witnessDecision keep his decision). */
  inspection?: Inspection;
  /** When the photo was taken: stamped by the app when the camera returns it (or the photo's EXIF time). Required on new records. */
  capturedAt?: string;
  /** Where capturedAt came from: the photo's own EXIF time (read on the server), the app's stamp, or the WhatsApp message time. */
  capturedSource?: 'exif' | 'app' | 'whatsapp';
  /** The phone marked the photo "picked gallery": chosen from the gallery with no EXIF time, or one from before the step opened. QA sees it. */
  picked?: boolean;
  /** When the server received the photo (its own clock, never the client's). */
  receivedAt?: string;
  /** The contractor entered this unit's door code with the step (door codes on). */
  doorCheck?: 'ok';
  /** Someone other than the recorder confirmed the crew they saw (witnessCrew) on a sampled or over-allowance claim. */
  headcountBy?: string;
  headcountAt?: string;
  /** The server's 1-in-5 sample for that confirmation, decided when the crew was claimed (src/core/proof.ts). */
  headcountSample?: boolean;
  /** How the step came in. whatsapp: capturedAt is the WhatsApp message time (WhatsApp strips photo metadata). phone: sent from the SmartSnagFix phone app on the crew's portal request. */
  channel?: 'whatsapp' | 'phone';
  /** The hours the crew said they worked on the step (the phone's "Say materials and labor"). For the record only: labor on the bill comes from the crew and the daily headcount. */
  hours?: number;
  /** The quantity the contractor says this step covers (a work step with a Quantity column), in the step's unit. */
  qty?: number;
  qtyUnit?: string;
  /** The work order's BOQ item this quantity counts toward, when one matched at record time. */
  boqCode?: string;
  /** The site engineer's own measure on an inspection, test or witnessed step. It wins over the contractor's qty. */
  measuredQty?: number;
  measuredBy?: string;
  measuredAt?: string;
  /** The plan area the measured quantity covers (e.g. "bath floor" or a pin), so one area is never counted twice. */
  areaTag?: string;
};

/** One reason of the AI check, tied to a frame (1-based) or a quote from the contractor's explanation. */
export type InspectReason = { frame?: number; quote?: string; text: string };
/**
 * A critical step's video check: the contractor's 6 frames and spoken explanation (the video never leaves the phone),
 * the AI check's mark, and the site engineer's visit. The AI only reports; witnessBy/witnessDecision keep his decision.
 */
export type Inspection = {
  frames?: string[];
  transcript?: string;
  sentBy?: string;
  sentAt?: string;
  /** The AI check. error: no read, he decides on the frames and the explanation alone. */
  report?: { status: 'ready' | 'error'; mark?: 'green' | 'suspicious'; reasons: InspectReason[]; look?: string; model?: string; /** The model's own time, as the Worker measured it. */ ms?: number; at: string; error?: string };
  /** He chose to visit: he approves or rejects within 24 hours of at (dueAt). Late is worked out when read. */
  visit?: { by: string; at: string; dueAt: string };
  /** What he saw on the visit: app camera photos and one line. */
  findings?: { photos: string[]; /** Each photo's capture time and where it came from (the photo's EXIF, else the app camera's stamp). */ taken?: { at: string; source: 'exif' | 'app' }[]; note?: string; by: string; at: string };
};

export type Unit = {
  unitId: string; // "A-12-1204"
  tower: string;
  floor: number;
  flat: string; // "1204"
  typeId: string; // "B"
  rooms: string[];
  /** Closing (US) or possession date; claim clocks and cover run from here. */
  handoverDate?: string;
  ownerEmail?: string;
};

/**
 * One contractor's scope: a company, one trade, and the area it covers. A contractor with two trades has two.
 * Area: tower '*' means every building; units (when set) narrows it to those units.
 */
export type WorkOrder = {
  woId: string;
  contractorName: string;
  /** The one trade name (tradeName(discipline)): "Plumbing", "HVAC". */
  trade: string;
  /** What the work order covers in the contract's words, when it says more than the trade ("Plumbing and waterproofing repairs"). */
  scope?: string;
  discipline: Discipline | string;
  tower: string;
  floorFrom: number;
  floorTo: number;
  units?: string[];
  /** Contact for the portal invite and the repair request. */
  email?: string;
  phone?: string;
  /** Crew who record steps on WhatsApp: phone as E.164 digits without the plus. Builder staff only; never sent to other screens. */
  crew?: { name: string; phone: string }[];
  /** The customer's own labour rate per person-day (property currency). Never a default: absent means "no rate". */
  labourRate?: number;
  /** The customer's own rate per unit for each material, e.g. Membrane per gal. */
  materialRates?: MaterialRate[];
  /** The customer's bill of quantities for this work order (src/core/boq.ts). */
  boq?: import('./boq').BoqItem[];
  /** How far labour may go over your norm before it is held, as a factor (1.2 = 20% over). Default 1.2. */
  boqTolerance?: number;
  /** The customer's retention on running bills, a percentage held from each bill's certified amount. Absent: 0. */
  retentionPct?: number;
  /** The crew roster the site engineer ticks at the muster: names, phone optional. Builder staff only. */
  roster?: { name: string; phone?: string }[];
  /** Who supplies the materials: the builder (free issue, the contractor bills labour only) or the contractor. Absent: the contractor. */
  materialsBy?: import('./materials').MaterialsBy;
};

export type MaterialRate = { name: string; unit: string; rate: number };

export type PayerDraft = {
  issueKey: string;
  basis: CauseClass;
  payerKind: 'fixer_own_cost' | 'back_charge' | 'paid_variation' | 'supplier_claim' | 'requester_cost';
  payer: string;
  payerWoId?: string;
  explanation: string;
  status: 'draft' | 'confirmed';
  draftedAt: string;
  confirmedBy?: string;
  confirmedAt?: string;
  /** The contractor charged disputes the draft (C1); the approver upholds or changes the cause, with a reason. */
  dispute?: PayerDispute;
};
/** decision unset: the dispute waits on the approver. from and to: the cause before and after a change. */
export type PayerDispute = { by: string; at: string; reason: string; company?: string; decision?: 'upheld' | 'changed'; decidedBy?: string; decidedAt?: string; decisionReason?: string; from?: CauseClass; to?: CauseClass };

export type AuditEntry = {
  key: string;
  issueKey: string;
  at: string;
  actor: string;
  action: string;
  detail?: unknown;
};
