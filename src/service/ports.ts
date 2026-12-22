// Adapters the service needs. Forge implementations live in src/forge; in-memory fakes in ./memory.ts
import type { AuditEntry, FixPlan, PayerDraft, Procedure, Rca, Role, Snag, StageRecord, Unit, WorkOrder } from '../core/types';
import type { Muster } from '../core/muster';
import type { RaBill } from '../core/runningBill';
import type { BillPart } from '../core/billPart';

export type Settings = {
  projectKey?: string;
  spaceKey?: string;
  issueTypeName?: string;
  demoMode: boolean;
  roleMap?: Record<string, Role>;
  seededAt?: string;
  wowIssueKey?: string;
  procedurePageIds?: Record<string, string>; // procedureId -> pageId
  geminiHint?: boolean; // off by default; not wired in the MVP (no egress)
  /** Contractor portal (JSM): where repair-step requests are raised. Set by Set up DemoDev when the site has JSM. */
  portal?: { projectKey: string; serviceDeskId: string; requestTypeId: string; url: string; ownerRequestTypeId?: string; /** "Materials request": where a request for purchasing is raised. Absent: a Jira work item. */ purchasingRequestTypeId?: string; /** Fixer network: "Join as a fixer" and "Fixer job" request types. */ fixerJoinRequestTypeId?: string; fixerJobRequestTypeId?: string };
  /** Portal: which contractor company each portal customer works for (accountId -> company on the work order). */
  portalCompanyMap?: Record<string, string>;
  /** Issue keys created by the DemoDev seed, in seed order (Reset DemoDev rebuilds exactly these). */
  seedKeys?: string[];
  /** Local rules pack: 'US-TX' (default), 'US-CA', or 'custom' (an approved Local rules page). See src/core/rules.ts. */
  rulesPack?: string;
  /** The approved Local rules page's rules, when rulesPack is 'custom'. */
  customRules?: import('../core/rules').RulesPack;
  /** The latest drafted Local rules page, waiting for a person to approve it. */
  rulesDraft?: { pageId: string; url: string; label: string; by: string; at: string };
  /** Who approved the active Local rules page, and which version. */
  rulesApproval?: { pageId: string; version: number; label: string; by: string; at: string };
  /** Handover date (closing); the cover window runs from here. */
  possessionDate?: string;
  /** The builder's own response target for a warranty claim before any formal notice (days). Default 30. */
  serviceTargetDays?: number;
  /** The defect-correction allowance, a percentage (0 to 25) of the project estimate (the BOQ). Default 5. */
  defectAllowancePct?: number;
  /** The builder's warranty in years by kind of work (default 1/2/10). */
  warranty?: import('../core/rera').Warranty;
  /** The builder's own property (generated or from a unit list). Absent: the DemoDev tower, if seeded. */
  property?: import('../core/property').Property;
  /** The demo's Jira issue keys, kept while a property replaces it, so loading the demo again reuses HL-3 and friends. */
  parkedDemo?: { seedKeys: string[]; wowIssueKey?: string; spaceKey?: string };
  /**
   * A fresh demo's issues while they are being made, a batch per call: keys[i] is seed item i's issue once made, and
   * creating lists the items Jira is being asked for right now (a retry finds those by summary instead of making them twice).
   */
  /** at: when Jira was last asked to create the batch in creating (its search can lag behind). */
  seedDraft?: { keys: string[]; creating?: number[]; at?: string };
  /** Outside demo mode: which contractor company each contractor account works for. */
  companyMap?: Record<string, string>;
  /** Unit types and rooms Rovo read from a drawing. A draft only: setup applies it when a person presses "Use these". */
  layoutDraft?: LayoutDraft;
  /** The property book's Confluence pages (src/service/propertyBook.ts), so Run again updates the same pages. */
  /** demo: the DemoDev Skyline book (the demo's setup, Run setup again and Reset write it). */
  book?: { pages: import('../core/propertyBook').BookPage[]; writtenAt: string; demo?: boolean };
  /** A plan image per unit type (typeId) of the current property or the demo, stored in chunks under photo keys. */
  plans?: Record<string, PlanImageRef>;
  /** Steps need the unit's door code (printed on a sheet for each door). Off by default; on for the demo tower. */
  doorCodes?: boolean;
  /** The floors each site engineer is in charge of: an item belongs to the engineer covering its floor (the VP gadget). */
  engineerAreas?: import('../core/portfolio').EngineerArea[];
  /** ISO currency code for the property's rates (default USD). Shown as a symbol; nothing is converted. */
  currency?: string;
  /** Daily crew musters drive labour on the bill check. On unless set to false (then each step is one day of its crew). */
  crewMusters?: boolean;
  /** The property's 5-digit US ZIP, for "Who can fix this" distances. The demo tower uses DEMO_HOME_ZIP. */
  homeZip?: string;
  /** Contractors who could take work here, beyond the work orders (src/core/nearby.ts). The demo uses DEMO_DIRECTORY. */
  contractorDirectory?: import('../core/nearby').DirectoryEntry[];
  /** Money status records in Teamwork Graph for the billing group. Off until the connector replicates permissions (owner, 15 Dec). */
  graphMoney?: boolean;
  /** Setup's video story buttons (recording the demo video), turned on by a Jira admin on this site only. Off by default. */
  demoTools?: boolean;
  /** The approved Materials policy page (src/core/materialsPolicy.ts): the pinned version every materials decision cites. */
  materialsPolicy?: import('../core/materialsPolicy').PinnedPolicy;
  /** A Materials policy page put up for approval, waiting for the approving engineer. */
  materialsPolicyDraft?: { pageId: string; url: string; title: string; by: string; at: string };
};

export type LayoutDraft = { types: import('../core/property').DraftType[]; notes?: string; proposedAt: string; proposedBy: string };
/** Where a unit type's plan image is stored: `chunks` photo keys `${key}/0`, `${key}/1`, ... joined in order. */
export type PlanImageRef = { key: string; chunks: number; at: string; illustration?: boolean };

export interface Store {
  /** The settings without the pinned Materials policy (read on its own: it is most of the value's size). */
  getSettings(): Promise<Settings>;
  /** The pinned Materials policy. A putSettings whose value has a materialsPolicy key (even undefined) sets or clears it. */
  getMaterialsPolicy(): Promise<Settings['materialsPolicy']>;
  putSettings(s: Settings): Promise<void>;
  /** The legal agent's pins and flags (KVS key 'legal'); { pins: [], flags: [] } when unset. */
  getLegal(): Promise<import('../core/legalTypes').LegalState>;
  putLegal(s: import('../core/legalTypes').LegalState): Promise<void>;
  getPersona(accountId: string): Promise<Role | undefined>;
  setPersona(accountId: string, role: Role): Promise<void>;

  getSnag(issueKey: string): Promise<Snag | undefined>;
  putSnag(s: Snag): Promise<void>;
  listSnags(): Promise<Snag[]>;
  getRca(issueKey: string): Promise<Rca | undefined>;
  putRca(r: Rca): Promise<void>;
  getPlan(issueKey: string): Promise<FixPlan | undefined>;
  putPlan(p: FixPlan): Promise<void>;
  listRecords(issueKey: string): Promise<StageRecord[]>;
  putRecord(r: StageRecord): Promise<void>;
  findRecordByPhotoSha(sha: string): Promise<StageRecord | undefined>;
  getPayer(issueKey: string): Promise<PayerDraft | undefined>;
  putPayer(p: PayerDraft): Promise<void>;
  listAudit(issueKey: string): Promise<AuditEntry[]>;
  addAudit(e: AuditEntry): Promise<void>;

  getProcedureCache(pageId: string): Promise<Procedure | undefined>;
  putProcedureCache(p: Procedure): Promise<void>;
  listProcedureCache(): Promise<Procedure[]>;

  getUnit(unitId: string): Promise<Unit | undefined>;
  putUnits(units: Unit[]): Promise<void>;
  listUnits(): Promise<Unit[]>;
  listWorkOrders(): Promise<WorkOrder[]>;
  putWorkOrders(w: WorkOrder[]): Promise<void>;
  /** Setup only: remove units and contractor scopes that are no longer in the property. */
  deleteUnits(unitIds: string[]): Promise<void>;
  deleteWorkOrders(woIds: string[]): Promise<void>;
  /** Setup only: forget a punch item (the Jira issue stays). Used when a property replaces the demo. */
  removeSnag(issueKey: string): Promise<void>;

  /** Daily crew musters (src/core/muster.ts): one per work order per day. */
  getMuster(key: string): Promise<Muster | undefined>;
  putMuster(m: Muster): Promise<void>;
  listMusters(woId: string): Promise<Muster[]>;
  /** Demo only: the video story takes back a seeded muster on a day its item no longer worked. */
  deleteMuster(key: string): Promise<void>;
  /** The contractor's running bills (src/core/runningBill.ts): one per work order per bill number. */
  getRunningBill(key: string): Promise<RaBill | undefined>;
  putRunningBill(b: RaBill): Promise<void>;
  listRunningBills(woId: string): Promise<RaBill[]>;
  /** Each punch item's share of its work order's bills (src/core/billPart.ts), kept current on every chain write. */
  getBillPart(issueKey: string): Promise<BillPart | undefined>;
  putBillPart(p: BillPart): Promise<void>;
  deleteBillPart(issueKey: string): Promise<void>;
  listBillParts(woId: string): Promise<BillPart[]>;
  /** One precomputed bill snapshot per work order (the Bills tab reads one per work order). */
  getBillSnapshot<T = unknown>(woId: string): Promise<T | undefined>;
  putBillSnapshot(woId: string, snap: unknown): Promise<void>;

  /** Small JSON values: persona views, tenant acknowledgements, flat report links. */
  getMeta<T = unknown>(key: string): Promise<T | undefined>;
  /** ttlDays: Forge storage deletes the key that many days after this write (KVS ttl). */
  putMeta(key: string, value: unknown, ttlDays?: number): Promise<void>;
  /** Writes the value only when the key is free (KVS keyPolicy FAIL_IF_EXISTS); true when this call took it. */
  claimMeta(key: string, value: unknown, ttlDays?: number): Promise<boolean>;
  deleteMeta(key: string): Promise<void>;
  /** Every meta value whose key starts with the prefix, sorted by key. For small sets (agent activity keeps 200). */
  listMeta<T = unknown>(prefix: string): Promise<{ key: string; value: T }[]>;
  /** Shared secrets (the WhatsApp signing key): Forge's encrypted secret storage. Never returned to a screen. */
  getSecret(key: string): Promise<string | undefined>;
  putSecret(key: string, value: string): Promise<void>;

  /** Photos are stored as small JPEG data URLs keyed by issueKey/sha (fallback path, see docs/decisions.md). */
  putPhoto(key: string, dataUrl: string): Promise<void>;
  getPhoto(key: string): Promise<string | undefined>;
  /** Removes a stored photo (and its parts). Used when a record that stored it is refused. */
  deletePhoto(key: string): Promise<void>;

  /** Remove everything stored for one punch item except the snag itself (cause, plan, stage records, who pays, audit). Reset only. */
  clearChain(issueKey: string): Promise<void>;

  /** A cached store (memoStore) forgets what it read: call it before reading again in a wait for another invocation's write. */
  fresh?(): void;

  /** Write the given records atomically where the backend supports it (kvs.transact, max 25 ops). */
  atomically(ops: AtomicOp[]): Promise<void>;
}

export type AtomicOp =
  | { kind: 'snag'; value: Snag }
  | { kind: 'audit'; value: AuditEntry }
  | { kind: 'record'; value: StageRecord }
  | { kind: 'rca'; value: Rca }
  | { kind: 'plan'; value: FixPlan }
  | { kind: 'payer'; value: PayerDraft };

export type ConfluencePage = { pageId: string; title: string; version: number; url: string; body: string; spaceId?: string; /** Account id of this version's author (Confluence version.authorId). */ versionBy?: string };

export interface Jira {
  /** labels: extra labels on top of the app's own (a materials request carries materials-request). */
  createIssues(projectKey: string, issueTypeName: string, items: { summary: string; description: string; labels?: string[] }[]): Promise<string[]>;
  /** Issues in the project with exactly these summaries, summary to key (demo setup finds a batch a stopped call made). */
  findIssuesBySummary(projectKey: string, summaries: string[]): Promise<Record<string, string>>;
  /** The issue in the project carrying this label, if any (JQL); a send's id rides on its issue as one. */
  findIssueByLabel(projectKey: string, label: string): Promise<string | undefined>;
  /** Takes one label off the issue (the send's label, once its row holds the key). */
  removeLabel(issueKey: string, label: string): Promise<void>;
  /** Of these keys, the ones Jira no longer has (deleted). Read as the app; a key Jira cannot vouch for is never listed. */
  missingIssues(keys: string[]): Promise<string[]>;
  transition(issueKey: string, toCategory: 'new' | 'indeterminate' | 'done'): Promise<boolean>;
  /** The HL punch item a portal request is linked to (issue links), read with the app's rights after the caller is checked. */
  linkedPunchItem(requestKey: string, projectKey: string): Promise<string | undefined>;
  /** Raises a request in the contractor portal and links it to the punch item (none for a fixer job: punchKey ''); returns the request key. */
  raisePortalRequest(portal: { serviceDeskId: string; requestTypeId: string }, punchKey: string, summary: string, description: string): Promise<string>;
  /** A customer's portal request (owners): who raised it, its type, words and first photo. Read with the app's rights. */
  readPortalRequest(requestKey: string): Promise<{ requestTypeId: string; reporterAccountId: string; reporterEmail?: string; summary: string; description: string; photoDataUrl?: string } | undefined>;
  /** A public comment on a portal request: JSM emails it to the customer. */
  commentOnRequest(requestKey: string, body: string): Promise<void>;
  /** A comment on the work item that mentions these accounts (Jira's bell and email tell them). Posted as the app. */
  commentOnIssue(issueKey: string, text: string, mentions: string[]): Promise<void>;
  linkIssues(a: string, b: string): Promise<void>;
  /** A portal customer for this email on the service desk (created if new); returns their account id. */
  ensurePortalCustomer(serviceDeskId: string, email: string): Promise<string | undefined>;
  /** Lets these people see a portal request (the contractor's crew on their own repair requests). */
  addRequestParticipants(requestKey: string, accountIds: string[]): Promise<void>;
  /**
   * A phone capture: the issue's labels, the handoverlens.capture property and its first image attachment (as a data URL).
   * Also the summary and the description as plain text, for an issue created straight in Jira.
   */
  readCapture(issueKey: string): Promise<{ labels: string[]; capture?: unknown; photoDataUrl?: string; summary?: string; text?: string; clip?: { id: string; fileName: string }; /** The phone's crop around the pin (crop.jpg), never the raise photo. */ cropDataUrl?: string } | undefined>;
  /** One comment's plain text and author, read as the app: the photo read's answers and the phone's SSF1 blocks. */
  readComment(issueKey: string, commentId: string): Promise<{ text: string; author?: string; /** Jira's accountType: atlassian (a person), customer (portal), app (an agent or app). */ authorType?: string } | undefined>;
  /** A project property (the phone app reads the units list from here with the user's own token). */
  setProjectProperty(projectKey: string, propertyKey: string, value: unknown): Promise<void>;
  /** Publish a read-only JSON snapshot on the issue (handoverlens.gate). Nothing in the app reads it back. */
  setIssueProperty(issueKey: string, propertyKey: string, value: unknown): Promise<void>;
  /**
   * handoverlens.waiting (indexed for the phone's JQL), written or with null deleted, always as the app: a witness or
   * portal customer who decides may have no edit permission on the item.
   */
  setWaitingProperty(issueKey: string, value: import('../core/notify').WaitingProp | null): Promise<void>;
  /** Rewrite summary and description, and swap the old handoverlens label for smartsnagfix (Reset DemoDev only). */
  updateIssue(issueKey: string, summary: string, description: string): Promise<void>;
  checkProject(projectKey: string): Promise<{ ok: boolean; style?: string; issueTypes: string[] }>;
  siteUrl(): Promise<string>;
  /** True when the calling user has Jira's global ADMINISTER permission (checked as that user, never as the app). */
  isAdmin(accountId: string): Promise<boolean>;
  /** Whether the person is in this Jira group (read as the app). False when Jira cannot say. */
  inGroup(accountId: string, group: string): Promise<boolean>;
  /** The account ids in this Jira group, or undefined when the group does not exist. */
  groupMembers(group: string): Promise<string[] | undefined>;
  /** Room in 3D: the 3D file becomes an attachment on the work item, so Jira's permissions apply to it. */
  addAttachment(issueKey: string, fileName: string, bytes: Uint8Array, mimeType: string): Promise<{ id: string }>;
  readAttachment(attachmentId: string): Promise<Uint8Array | undefined>;
  /** An issue property's value; undefined when it is not set (the iPhone scan app sets handoverlens.roomscan). */
  getIssueProperty(issueKey: string, propertyKey: string): Promise<unknown>;
  /** The work item's attachments and who added each (to check an iPhone scan's files belong to this item). */
  listAttachments(issueKey: string): Promise<JiraAttachment[]>;
  /**
   * Rewrites a work item's description only (the crew's repair request). As the app. folded: the phone's job card,
   * kept in the description (the phone reads it there) but closed under a fold so the portal shows only the text.
   */
  setDescription(issueKey: string, text: string, folded?: string): Promise<void>;
}

export type JiraAttachment = { id: string; fileName: string; size: number; mimeType: string; author?: string };

/** One poll of a room scan on the outside service (remote-agent/, Forge Invocation Token checked there). */
export type ScanPoll = { state: 'running' } | { state: 'done'; glb: Uint8Array; sample?: boolean } | { state: 'failed'; message: string };
/** Photo read on the outside service (remote-agent/ /look, Forge Invocation Token checked there). */
export type LookCall = { crop?: string; frame?: string; pin?: { x: number; y: number }; words: string; room: string; seen?: string; history?: { q: string; a: string }[] };
/** Before and after check: both photos as JPEG data URLs, cut around the spots on the Worker. */
export type CompareCall = { before: string; after: string; beforeSpot?: { x: number; y: number }; afterSpot?: { x: number; y: number }; words: string; room: string };
/** Video check: a critical step's frames, the contractor's explanation and what the step asks for. */
export type InspectCall = { frames: string[]; transcript: string; name: string; evidence: string; limit: string; room: string };
export type InspectReply = { mark: 'green' | 'suspicious'; reasons: import('../core/types').InspectReason[]; look?: string; model: string; ms?: number };
/** The plan's critical steps: each step's number, name, kind and evidence (text only). */
export type CriticalCall = { steps: { no: number; name: string; kind: string; evidence: string }[]; room: string };
export type CriticalReply = { critical: { no: number; reason: string }[]; model: string };
export interface PhotoLooker {
  look(input: LookCall): Promise<import('../core/look').LookReply | { error: string; status?: number }>;
  compare?(input: CompareCall): Promise<import('../core/compare').CompareReply | { error: string; status?: number }>;
  inspect?(input: InspectCall): Promise<InspectReply | { error: string; status?: number }>;
  critical?(input: CriticalCall): Promise<CriticalReply | { error: string; status?: number }>;
}
/** The public fixer directory on the Worker (remote-agent/ /public/directory): this site's published snapshot, whole. */
export interface PublicDirectory {
  push(fixers: import('../core/publicDirectory').PublishedFixer[], builder?: import('../core/publicDirectory').PublishedBuilder): Promise<void>;
}

export interface RoomScanner {
  start(frames: string[]): Promise<{ scanId: string } | { error: string; unavailable?: boolean }>;
  poll(scanId: string): Promise<ScanPoll>;
}

/**
 * Jira configuration calls (project, workflow, scheme). They need the manage-configuration scope, so only the
 * admin-checked "Set up DemoDev" action may use this port (tests/setup.test.ts proves nothing else touches it).
 */
export interface JiraAdmin {
  project(key: string): Promise<{ id: string; issueTypes: { id: string; name: string }[] } | undefined>;
  createProject(key: string, name: string, leadAccountId: string): Promise<void>;
  /** Statuses a work type uses in the project, with Jira's category. */
  statuses(projectKey: string, issueTypeName: string): Promise<{ id: string; name: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE' }[]>;
  /** The id Jira gives our Forge validator (from /workflows/capabilities), or undefined if the app isn't installed there. */
  validatorRuleId(projectId: string, issueTypeId: string): Promise<string | undefined>;
  /** Name of the workflow scheme the project uses now. */
  schemeName(projectId: string): Promise<string | undefined>;
  /** Creates (or reuses) a workflow with our validator on every transition into Done, and a scheme for it. Returns the scheme id. */
  ensureGatedScheme(schemeName: string, workflowName: string, statuses: { id: string; name: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE' }[], validatorRuleId: string): Promise<string>;
  /** Creates the contractor portal (a JSM service project) if missing; undefined when the site has no JSM. */
  ensurePortal(key: string, name: string, leadAccountId: string): Promise<{ projectKey: string; serviceDeskId: string; requestTypeId: string; url: string; ownerRequestTypeId?: string; purchasingRequestTypeId?: string; fixerJoinRequestTypeId?: string; fixerJobRequestTypeId?: string } | undefined>;
  /** Moves the project to the scheme (Jira runs this as an async task). */
  switchScheme(projectId: string, schemeId: string): Promise<void>;
  /** Creates the Jira group if missing (needs a site admin). True when it exists afterwards. */
  ensureGroup(name: string): Promise<boolean>;
}

/** A page write lost a race: someone saved a newer version first. */
export class PageMovedError extends Error {}

export interface Confluence {
  /** Procedure pages in one space only (the space set in admin settings). */
  listProcedurePages(spaceKey: string): Promise<ConfluencePage[]>;
  getPage(pageId: string): Promise<ConfluencePage | undefined>;
  /** The space's id; with 'homepage', the id of its home page instead (the same v2 spaces response). */
  spaceId(spaceKey: string, part?: 'homepage'): Promise<string | undefined>;
  createPage(spaceKey: string, title: string, body: string, label: string, parentId?: string): Promise<{ pageId: string; url: string; title: string } | { conflict: true }>;
  /** A page content property (v2 API, page scopes). Undefined when the page has none under this key. */
  getPageProperty<T = unknown>(pageId: string, key: string): Promise<{ id: string; version: number; value: T } | undefined>;
  /** Creates the property, or updates it with the next version. */
  setPageProperty(pageId: string, key: string, value: unknown): Promise<void>;
  findPageByTitle(spaceKey: string, title: string): Promise<{ pageId: string; url: string } | undefined>;
  /** Setup and reset only. */
  createSpace(spaceKey: string, name: string): Promise<void>;
  /** Setup and reset only: the space's name becomes `to` when it is still `from`. True when it was renamed. */
  renameSpace?(spaceKey: string, from: string, to: string): Promise<boolean>;
  updatePage(pageId: string, title: string, storage: string): Promise<void>;
  /** Writes the next version only if the page is still at fromVersion; throws PageMovedError when someone edited it. */
  updatePageAt?(pageId: string, title: string, storage: string, fromVersion: number): Promise<void>;
  /** The page's status lozenge (Confluence content state). The procedure keeper sets it. */
  setContentState?(pageId: string, name: string, color: string): Promise<void>;
  /** A footer comment on the page, as the app; page watchers are notified. */
  addFooterComment?(pageId: string, text: string): Promise<void>;
}

/** Suggestions for an independent checker: teammates (Teamwork Graph) and people's names (people only, no apps). */
export interface People {
  teammates(accountId: string): Promise<string[]>;
  names(accountIds: string[]): Promise<Record<string, string>>;
  /** The person's teams (Teamwork Graph); empty when it has no answer. */
  teamsOf(accountId: string): Promise<{ id: string; name?: string }[]>;
}

/** Teamwork Graph connector writes (src/forge/teamworkGraph.ts). Throws on a network or server error. */
export interface GraphSink {
  setObjects(connectionId: string, objects: import('../core/graphMap').GraphObject[]): Promise<{ rejected: { id: string; why: string }[] }>;
  /** Removes these document objects (at most 100 ids). */
  deleteObjects(connectionId: string, ids: string[]): Promise<void>;
  /** Teamwork Graph users by external id (here the Atlassian account id), mapped to their account; at most 100. */
  mapUsers(connectionId: string, accountIds: string[], now: string): Promise<void>;
  /** One group and its members by external id (a GROUP principal in an object's permissions names it). */
  setGroup(connectionId: string, externalId: string, displayName: string, memberIds: string[]): Promise<void>;
  /** Reads back document objects the connector wrote, by external id (at most 100): the agents' memory. */
  getDocuments?(connectionId: string, ids: string[]): Promise<{ id: string; text: string; updatedAt?: string }[]>;
}

export type Deps = {
  store: Store;
  jira: Jira;
  /** Only "Set up DemoDev" uses this. */
  jiraAdmin?: JiraAdmin;
  /** Link to this app's project page on the site (for the room scan's "raise it" link). */
  appPageUrl?: (projectKey: string) => Promise<string | undefined>;
  /** Link to the SmartSnagFix tower page with a query (flat=, snag=), so an answer can show the item on the tower. */
  towerUrl?: (query: string) => Promise<string | undefined>;
  /** Moves the person's open SmartSnagFix page to a screen (Forge Realtime); absent in tests and mock mode. */
  pushScreen?: (accountId: string, query: string, agent: string) => Promise<void>;
  /** This installation's WhatsApp webtrigger URL (Forge webTrigger.getUrl). Absent in mock mode. */
  webhookUrl?: () => Promise<string | undefined>;
  confluence: Confluence;
  people?: People;
  /** Teamwork Graph pushes. Absent: nothing is pushed (tests, the preview without it). */
  graph?: GraphSink;
  /** Room in 3D from a video. Absent: "Scan the room" says it is not set up. */
  scanner?: RoomScanner;
  /** The Worker's photo models (the AI before and after check). Absent: "Check with AI" says it is off. */
  looker?: PhotoLooker;
  /** Where approved fixers who agreed to be shown are published. Absent: nothing leaves the site. */
  publicDirectory?: PublicDirectory;
  /** false: the environment's kill switch (HL_DEMO_TOOLS=off) hides the video story on every site. Each site turns it on in Setup. */
  demoTools?: boolean;
  now?: () => string;
  rand?: () => string;
  /** Wall time a batched demo build may spend on items in one call (default 8 s of Forge's 25: the rest covers the pages, the Jira moves and the gate snapshots after the items). Tests scale it. */
  itemBudgetMs?: number;
  /** Milliseconds clock for that budget (default Date.now). Tests give a simulated clock so machine load cannot skew it. */
  clockMs?: () => number;
};

/** customer: the call came from the JSM portal or from someone with no Jira licence; such a caller never gets a role. */
export type Caller = { accountId: string; customer?: boolean };
