// In-memory adapters: used by unit tests and by the Custom UI's local mock mode (no Forge, no network).
import type { AuditEntry, FixPlan, PayerDraft, Procedure, Rca, Role, Snag, StageRecord, Unit, WorkOrder } from '../core/types';
import { readRole, readRoleMap } from '../core/types';
import type { Muster } from '../core/muster';
import type { RaBill } from '../core/runningBill';
import type { BillPart } from '../core/billPart';
import { base64ToBytes, bytesToBase64 } from '../core/roomScan';
import { WAITING_PROP, type WaitingProp } from '../core/notify';
import { STATUS_PROP, type StatusProp } from '../core/status';
import type { LegalState } from '../core/legalTypes';
import { PageMovedError, type AtomicOp, type Confluence, type ConfluencePage, type Jira, type JiraAdmin, type Settings, type Store } from './ports';

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export class MemoryStore implements Store {
  settings: Settings = { demoMode: true, projectKey: 'HL', spaceKey: 'DD', issueTypeName: 'Task' };
  personas = new Map<string, Role>();
  snags = new Map<string, Snag>();
  rcas = new Map<string, Rca>();
  plans = new Map<string, FixPlan>();
  records = new Map<string, StageRecord>();
  payers = new Map<string, PayerDraft>();
  audits: AuditEntry[] = [];
  procs = new Map<string, Procedure>();
  units = new Map<string, Unit>();
  wos = new Map<string, WorkOrder>();
  photos = new Map<string, string>();
  meta = new Map<string, unknown>();
  musters = new Map<string, Muster>();
  bills = new Map<string, RaBill>();
  billParts = new Map<string, BillPart>();
  billSnaps = new Map<string, unknown>();

  /** The pinned Materials policy, kept apart as the Forge store does (a test may still set it inside settings). */
  policy: Settings['materialsPolicy'];
  async getSettings() { const { materialsPolicy: _p, ...rest } = this.settings; const out = clone(rest) as Settings; if (out.roleMap) out.roleMap = readRoleMap(out.roleMap); return out; }
  async getMaterialsPolicy() { return clone(this.policy ?? this.settings.materialsPolicy); }
  async putSettings(s: Settings) {
    const { materialsPolicy, ...rest } = clone(s);
    this.policy = 'materialsPolicy' in s ? materialsPolicy : this.policy ?? this.settings.materialsPolicy;
    this.settings = rest as Settings;
  }
  legal?: LegalState;
  async getLegal(): Promise<LegalState> { return clone(this.legal) ?? { pins: [], flags: [] }; }
  async putLegal(l: LegalState) { this.legal = clone(l); }
  async getPersona(a: string) { return readRole(this.personas.get(a)); }
  async setPersona(a: string, r: Role) { this.personas.set(a, r); }
  async getSnag(k: string) { return clone(this.snags.get(k)); }
  /** The snag entity's declared attributes (manifest.yml), set by the preview and tests: Forge refuses any other field. */
  snagFields?: Set<string>;
  async putSnag(s: Snag) {
    const extra = this.snagFields ? Object.keys(s).filter((k) => (s as Record<string, unknown>)[k] !== undefined && !this.snagFields!.has(k)) : [];
    if (extra.length) throw new Error(`The snag entity does not declare ${extra.join(', ')} (manifest.yml)`);
    this.snags.set(s.issueKey, clone(s));
  }
  async listSnags() { return [...this.snags.values()].map(clone); }
  async getRca(k: string) { return clone(this.rcas.get(k)); }
  async putRca(r: Rca) { this.rcas.set(r.issueKey, clone(r)); }
  async getPlan(k: string) { return clone(this.plans.get(k)); }
  async putPlan(p: FixPlan) { this.plans.set(p.issueKey, clone(p)); }
  async listRecords(k: string) { return [...this.records.values()].filter((r) => r.issueKey === k).sort((a, b) => a.seq - b.seq || a.attempt - b.attempt).map(clone); }
  async putRecord(r: StageRecord) { this.records.set(r.key, clone(r)); }
  async findRecordByPhotoSha(sha: string) { return clone([...this.records.values()].find((r) => r.photoSha === sha)); }
  async getPayer(k: string) { return clone(this.payers.get(k)); }
  async putPayer(p: PayerDraft) { this.payers.set(p.issueKey, clone(p)); }
  async listAudit(k: string) { return this.audits.filter((a) => a.issueKey === k).map(clone); }
  async addAudit(e: AuditEntry) { this.audits.push(clone(e)); }
  async getProcedureCache(id: string) { return clone(this.procs.get(id)); }
  async putProcedureCache(p: Procedure) { this.procs.set(p.pageId, clone(p)); }
  async listProcedureCache() { return [...this.procs.values()].map(clone); }
  async getUnit(id: string) { return clone(this.units.get(id)); }
  async putUnits(u: Unit[]) { for (const x of u) this.units.set(x.unitId, clone(x)); }
  async listUnits() { return [...this.units.values()].map(clone); }
  async listWorkOrders() { return [...this.wos.values()].map(clone); }
  async putWorkOrders(w: WorkOrder[]) { for (const x of w) this.wos.set(x.woId, clone(x)); }
  async deleteUnits(ids: string[]) { for (const id of ids) this.units.delete(id); }
  async deleteWorkOrders(ids: string[]) { for (const id of ids) this.wos.delete(id); }
  async removeSnag(k: string) { await this.clearChain(k); this.snags.delete(k); }
  async getMeta<T = unknown>(k: string) { return clone(this.meta.get(k)) as T | undefined; }
  /** The TTL each meta key was last written with, in days (Forge storage deletes it then; tests check it is set). */
  metaTtl = new Map<string, number>();
  async putMeta(k: string, v: unknown, ttlDays?: number) { this.meta.set(k, clone(v)); if (ttlDays) this.metaTtl.set(k, ttlDays); else this.metaTtl.delete(k); }
  async claimMeta(k: string, v: unknown, ttlDays?: number) { if (this.meta.has(k)) return false; this.meta.set(k, clone(v)); if (ttlDays) this.metaTtl.set(k, ttlDays); return true; }
  async deleteMeta(k: string) { this.meta.delete(k); }
  async listMeta<T = unknown>(prefix: string) { return [...this.meta.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key, value: clone(this.meta.get(key)) as T })); }
  async getSecret(k: string) { return this.meta.get(`secret:${k}`) as string | undefined; }
  async putSecret(k: string, v: string) { this.meta.set(`secret:${k}`, v); }
  async getMuster(k: string) { return clone(this.musters.get(k)); }
  async putMuster(m: Muster) { this.musters.set(m.key, clone(m)); }
  async deleteMuster(k: string) { this.musters.delete(k); }
  async listMusters(woId: string) { return [...this.musters.values()].filter((m) => m.woId === woId).sort((a, b) => a.day.localeCompare(b.day)).map(clone); }
  async getRunningBill(k: string) { return clone(this.bills.get(k)); }
  async putRunningBill(b: RaBill) { this.bills.set(b.key, clone(b)); }
  async listRunningBills(woId: string) { return [...this.bills.values()].filter((b) => b.woId === woId).sort((a, b) => Number(a.billNo.slice(3)) - Number(b.billNo.slice(3))).map(clone); }
  async getBillPart(k: string) { return clone(this.billParts.get(k)); }
  async putBillPart(p: BillPart) { this.billParts.set(p.issueKey, clone(p)); }
  async deleteBillPart(k: string) { this.billParts.delete(k); }
  async listBillParts(woId: string) { return [...this.billParts.values()].filter((p) => p.woId === woId).map(clone); }
  async getBillSnapshot<T = unknown>(woId: string) { return clone(this.billSnaps.get(woId)) as T | undefined; }
  async putBillSnapshot(woId: string, snap: unknown) { this.billSnaps.set(woId, clone(snap)); }
  async putPhoto(k: string, d: string) { this.photos.set(k, d); }
  async getPhoto(k: string) { return this.photos.get(k); }
  async deletePhoto(k: string) { this.photos.delete(k); }
  /** Mock-mode persistence: a plain JSON snapshot of everything. */
  snapshot() {
    return {
      settings: this.settings, policy: this.policy, legal: this.legal, personas: [...this.personas], snags: [...this.snags], rcas: [...this.rcas], plans: [...this.plans],
      records: [...this.records], payers: [...this.payers], audits: this.audits, procs: [...this.procs], units: [...this.units],
      wos: [...this.wos], photos: [...this.photos], meta: [...this.meta], musters: [...this.musters], bills: [...this.bills], billParts: [...this.billParts], billSnaps: [...this.billSnaps],
    };
  }
  restore(d: ReturnType<MemoryStore['snapshot']>) {
    this.settings = d.settings;
    this.policy = (d as { policy?: Settings['materialsPolicy'] }).policy;
    this.legal = (d as { legal?: LegalState }).legal;
    this.personas = new Map(d.personas);
    this.snags = new Map(d.snags);
    this.rcas = new Map(d.rcas);
    this.plans = new Map(d.plans);
    this.records = new Map(d.records);
    this.payers = new Map(d.payers);
    this.audits = d.audits;
    this.procs = new Map(d.procs);
    this.units = new Map(d.units);
    this.wos = new Map(d.wos);
    this.photos = new Map(d.photos);
    this.meta = new Map(d.meta ?? []);
    this.musters = new Map(d.musters ?? []);
    this.bills = new Map(d.bills ?? []);
    this.billParts = new Map(d.billParts ?? []);
    this.billSnaps = new Map(d.billSnaps ?? []);
  }
  async clearChain(k: string) {
    this.rcas.delete(k);
    this.plans.delete(k);
    this.payers.delete(k);
    for (const [key, r] of this.records) if (r.issueKey === k) this.records.delete(key);
    this.audits = this.audits.filter((a) => a.issueKey !== k);
  }
  async atomically(ops: AtomicOp[]) {
    for (const op of ops) {
      if (op.kind === 'snag') await this.putSnag(op.value);
      else if (op.kind === 'audit') await this.addAudit(op.value);
      else if (op.kind === 'record') await this.putRecord(op.value);
      else if (op.kind === 'rca') await this.putRca(op.value);
      else if (op.kind === 'plan') await this.putPlan(op.value);
      else if (op.kind === 'payer') await this.putPayer(op.value);
    }
  }
}

export class FakeJira implements Jira {
  counter = 0;
  issues = new Map<string, { summary: string; description: string; labels?: string[]; status: 'To Do' | 'In Progress' | 'Done' }>();
  /** Optional validator hook so tests can prove a Done transition is refused before signing. */
  validator?: (key: string) => Promise<{ result: boolean; errorMessage?: string }>;
  constructor(private project = 'HL') {}
  /** Attachments by id: issue key, file name and the bytes as base64 (so mock mode can save them as JSON). */
  attachments = new Map<string, { issueKey: string; fileName: string; mimeType: string; base64: string; author?: string }>();
  /** Who the app's own uploads are from (Jira records the calling user). */
  uploader = 'local-demo-user';
  // Portal requests and their links are kept too, so a request the app raised still opens after a reload (mock mode).
  snapshot() { return { counter: this.counter, issues: [...this.issues], attachments: [...this.attachments], properties: [...this.properties], links: [...this.links], portalRequests: [...this.portalRequests], participants: [...this.participants] }; }
  restore(d: Partial<ReturnType<FakeJira['snapshot']>> & Pick<ReturnType<FakeJira['snapshot']>, 'counter' | 'issues'>) { this.counter = d.counter; this.issues = new Map(d.issues); this.attachments = new Map(d.attachments ?? []); this.properties = new Map(d.properties ?? []); this.links = new Map(d.links ?? []); this.portalRequests = [...(d.portalRequests ?? [])]; this.participants = new Map(d.participants ?? []); }
  async setWaitingProperty(key: string, value: WaitingProp | null) {
    if (value) this.properties.set(`${key}/${WAITING_PROP}`, clone(value));
    else this.properties.delete(`${key}/${WAITING_PROP}`);
  }
  /**
   * The phone's one JQL, as Jira answers it for the signed-in account: items whose waiting property lists them, oldest
   * first. shortcut: only `ssfWaitingWho = currentUser()` (with an optional project clause) is understood; a real JQL
   * parser is Jira's job.
   */
  async searchJql(jql: string, accountId: string): Promise<{ key: string; summary: string; properties: Record<string, unknown> }[]> {
    const project = /project\s*=\s*"?([A-Z][A-Z0-9]+)"?/.exec(jql)?.[1];
    // My reports: items whose status property names the person as the raiser (shortcut: newest property first stands in
    // for Jira's ORDER BY updated DESC).
    if (/\bssfRaisedBy\s*=\s*currentUser\(\)/.test(jql)) {
      return [...this.properties]
        .filter(([k, v]) => k.endsWith(`/${STATUS_PROP}`) && (v as StatusProp).raisedBy === accountId && (!project || k.startsWith(`${project}-`)))
        .map(([k, v]) => ({ key: k.split('/')[0], summary: this.issues.get(k.split('/')[0])?.summary ?? '', properties: { [STATUS_PROP]: clone(v as StatusProp) } }))
        .sort((a, b) => b.properties[STATUS_PROP].updatedAt.localeCompare(a.properties[STATUS_PROP].updatedAt) || b.key.localeCompare(a.key, undefined, { numeric: true }));
    }
    if (!/\bssfWaitingWho\s*=\s*currentUser\(\)/.test(jql)) throw new Error('400: the mock answers only the waiting and My reports JQL');
    return [...this.properties]
      .filter(([k, v]) => k.endsWith(`/${WAITING_PROP}`) && (v as WaitingProp).who.includes(accountId) && (!project || k.startsWith(`${project}-`)))
      .map(([k, v]) => ({ key: k.split('/')[0], summary: this.issues.get(k.split('/')[0])?.summary ?? '', properties: { [WAITING_PROP]: clone(v as WaitingProp) } }))
      .sort((a, b) => a.properties[WAITING_PROP].since.localeCompare(b.properties[WAITING_PROP].since));
  }
  async addAttachment(issueKey: string, fileName: string, bytes: Uint8Array, mimeType: string) {
    if (!this.issues.has(issueKey)) throw new Error(`No issue ${issueKey}`);
    const id = String(10_000 + this.attachments.size + 1);
    this.attachments.set(id, { issueKey, fileName, mimeType, base64: bytesToBase64(bytes), author: this.uploader });
    return { id };
  }
  /** Tests and mock mode: a file someone attached in Jira itself (the iPhone scan app attaches as its signed-in person). */
  async attachFrom(author: string, issueKey: string, fileName: string, bytes: Uint8Array, mimeType: string) {
    const was = this.uploader;
    this.uploader = author;
    try {
      return await this.addAttachment(issueKey, fileName, bytes, mimeType);
    } finally {
      this.uploader = was;
    }
  }
  async listAttachments(issueKey: string) {
    return [...this.attachments]
      .filter(([, a]) => a.issueKey === issueKey)
      .map(([id, a]) => ({ id, fileName: a.fileName, size: base64ToBytes(a.base64).length, mimeType: a.mimeType, ...(a.author ? { author: a.author } : {}) }));
  }
  async getIssueProperty(key: string, prop: string) {
    // The phone's capture property lives with the capture (tests and the preview set it there).
    const v = this.properties.get(`${key}/${prop}`) ?? (prop === 'handoverlens.capture' ? this.captures.get(key)?.capture : undefined);
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }
  async readAttachment(id: string) {
    const a = this.attachments.get(id);
    return a ? base64ToBytes(a.base64) : undefined;
  }
  async createIssues(projectKey: string, _type: string, items: { summary: string; description: string; labels?: string[] }[]) {
    return items.map((it) => {
      const key = `${projectKey || this.project}-${++this.counter}`;
      this.issues.set(key, { ...it, status: 'To Do' });
      return key;
    });
  }
  async missingIssues(keys: string[]) {
    return keys.filter((k) => !this.issues.has(k));
  }
  async removeLabel(issueKey: string, label: string) {
    const i = this.issues.get(issueKey);
    if (i?.labels) i.labels = i.labels.filter((l) => l !== label);
  }
  async findIssueByLabel(projectKey: string, label: string) {
    return [...this.issues].find(([k, i]) => k.startsWith(`${projectKey}-`) && (i.labels ?? []).includes(label))?.[0];
  }
  async findIssuesBySummary(projectKey: string, summaries: string[]) {
    return Object.fromEntries([...this.issues].filter(([k, i]) => k.startsWith(`${projectKey}-`) && summaries.includes(i.summary)).map(([k, i]) => [i.summary, k]));
  }
  async transition(key: string, to: 'new' | 'indeterminate' | 'done') {
    const issue = this.issues.get(key);
    if (!issue) return false;
    if (to === 'done' && this.validator) {
      const v = await this.validator(key);
      if (!v.result) return false;
    }
    issue.status = to === 'done' ? 'Done' : to === 'new' ? 'To Do' : 'In Progress';
    return true;
  }
  properties = new Map<string, unknown>();
  links = new Map<string, string>();
  portalRequests: { key: string; punchKey: string; summary: string; requestTypeId?: string; description?: string }[] = [];
  async raisePortalRequest(portal: { serviceDeskId: string; requestTypeId: string }, punchKey: string, summary: string, description?: string) {
    const key = `DCP-${this.portalRequests.length + 1}`;
    this.portalRequests.push({ key, punchKey, summary, requestTypeId: portal.requestTypeId, description });
    if (punchKey) this.links.set(key, punchKey);
    return key;
  }
  captures = new Map<string, { labels: string[]; capture?: unknown; photoDataUrl?: string; cropDataUrl?: string; clip?: { id: string; fileName: string } }>();
  /** Comments people wrote on work items (the phone's photo read answers), by id. */
  peopleComments = new Map<string, { issueKey: string; text: string; author?: string; authorType?: string }>();
  async readComment(issueKey: string, id: string) {
    const c = this.peopleComments.get(id);
    if (c) return c.issueKey === issueKey ? { text: c.text, ...(c.author ? { author: c.author } : {}), ...(c.authorType ? { authorType: c.authorType } : {}) } : undefined;
    const r = this.requestComments.get(id);
    return r && r.issueKey === issueKey ? { text: r.body, author: r.author } : undefined;
  }
  async readCapture(key: string) {
    const issue = this.issues.get(key);
    const cap = this.captures.get(key);
    if (!cap && !issue) return undefined;
    return { labels: [], ...(cap ? {} : this.capturedHere(key)), ...cap, ...(issue ? { summary: issue.summary, text: issue.description } : {}) };
  }
  /** A capture made through this fake's own calls (the web walk): its label, its property and its image files, as Jira has them. */
  private capturedHere(key: string) {
    const labels = this.issues.get(key)?.labels ?? [];
    if (!labels.includes('handoverlens-capture')) return {};
    const files = [...this.attachments.values()].filter((a) => a.issueKey === key && /^image\//.test(a.mimeType));
    const url = (a?: { mimeType: string; base64: string }) => (a ? `data:${a.mimeType};base64,${a.base64}` : undefined);
    const crop = url(files.find((a) => a.fileName === 'crop.jpg'));
    const photo = url(files.find((a) => a.fileName !== 'crop.jpg'));
    return { labels, capture: this.properties.get(`${key}/handoverlens.capture`), ...(photo ? { photoDataUrl: photo } : {}), ...(crop ? { cropDataUrl: crop } : {}) };
  }
  /** Owner requests customers raised in the portal (tests add them). */
  ownerRequests = new Map<string, { requestTypeId: string; reporterAccountId: string; reporterEmail?: string; summary: string; description: string; photoDataUrl?: string }>();
  comments: { key: string; body: string }[] = [];
  async readPortalRequest(key: string) {
    return this.ownerRequests.get(key);
  }
  async commentOnRequest(key: string, body: string) {
    this.comments.push({ key, body });
  }
  /** Request descriptions the app rewrote (the phone's job card), by key. */
  descriptions = new Map<string, string>();
  /** The text, then the folded lines as the phone reads them (the fold's own lines go away in plain text). */
  async setDescription(key: string, text: string, folded?: string) {
    this.descriptions.set(key, folded ? `${text}\n\n${folded}` : text);
  }
  /** Comments a customer posted on a request (the phone's SSF1 blocks), by comment id. */
  requestComments = new Map<string, { issueKey: string; author: string; body: string }>();
  /** Tests and mock mode: what the phone does on a request (an attachment, then its comment). Returns the comment id. */
  phonePost(author: string, issueKey: string, body: string, photo?: { fileName: string; bytes: Uint8Array; mimeType?: string }): string {
    if (photo) this.attachments.set(String(10_000 + this.attachments.size + 1), { issueKey, fileName: photo.fileName, mimeType: photo.mimeType ?? 'image/jpeg', base64: bytesToBase64(photo.bytes), author });
    const id = String(20_000 + this.requestComments.size + 1);
    this.requestComments.set(id, { issueKey, author, body });
    return id;
  }
  /** Comments on work items, with the accounts they mention (the review loop). */
  issueComments: { issueKey: string; text: string; mentions: string[] }[] = [];
  async commentOnIssue(issueKey: string, text: string, mentions: string[]) {
    this.issueComments.push({ issueKey, text, mentions: [...mentions] });
  }
  projectProps = new Map<string, unknown>();
  async setProjectProperty(project: string, key: string, value: unknown) {
    this.projectProps.set(`${project}/${key}`, JSON.parse(JSON.stringify(value)));
  }
  customers = new Map<string, string>();
  participants = new Map<string, string[]>();
  async ensurePortalCustomer(_desk: string, email: string) {
    if (!this.customers.has(email)) this.customers.set(email, `cust-${this.customers.size + 1}`);
    return this.customers.get(email);
  }
  async addRequestParticipants(key: string, ids: string[]) {
    this.participants.set(key, [...new Set([...(this.participants.get(key) ?? []), ...ids])]);
  }
  async linkIssues(a: string, b: string) {
    this.links.set(a, b);
  }
  async linkedPunchItem(requestKey: string) {
    return this.links.get(requestKey);
  }
  async setIssueProperty(key: string, prop: string, value: unknown) {
    this.properties.set(`${key}/${prop}`, JSON.parse(JSON.stringify(value)));
  }
  async updateIssue(key: string, summary: string, description: string) {
    const issue = this.issues.get(key);
    if (issue) Object.assign(issue, { summary, description, labels: [...(issue.labels ?? []).filter((l) => l !== 'handoverlens' && l !== 'smartsnagfix'), 'smartsnagfix'] });
  }
  async checkProject(projectKey: string) {
    return { ok: projectKey === this.project, style: 'classic', issueTypes: ['Task', 'Bug'] };
  }
  async siteUrl() {
    return 'https://demodev.example.atlassian.net';
  }
  /** Mock mode treats everyone as an admin; tests set `admins` to check the refusal. */
  admins?: Set<string>;
  async isAdmin(accountId: string) {
    return this.admins ? this.admins.has(accountId) : true;
  }
  /** Jira groups by name. Unset: mock mode, everyone is in every group (as with admins). */
  groups?: Map<string, Set<string>>;
  async inGroup(accountId: string, group: string) {
    return this.groups ? !!this.groups.get(group)?.has(accountId) : true;
  }
  async groupMembers(group: string) {
    const g = this.groups?.get(group);
    return g ? [...g] : this.groups ? undefined : ['akash'];
  }
}

export class FakeConfluence implements Confluence {
  pages = new Map<string, ConfluencePage & { space: string; label: string }>();
  states = new Map<string, { name: string; color: string }>();
  comments: { pageId: string; text: string }[] = [];
  /** As live Confluence: a status write saves a new page version, by the app, with the same body. */
  async setContentState(pageId: string, name: string, color: string) {
    this.states.set(pageId, { name, color });
    const p = this.pages.get(pageId);
    if (p) Object.assign(p, { version: p.version + 1, versionBy: 'app' });
  }
  async addFooterComment(pageId: string, text: string) { this.comments.push({ pageId, text }); }
  counter = 1000;
  down = false;
  /** Page content properties keyed `${pageId}/${key}`. */
  props = new Map<string, { id: string; version: number; value: unknown }>();
  /** Child page id to parent page id. */
  parents = new Map<string, string>();
  snapshot() { return { counter: this.counter, pages: [...this.pages], props: [...this.props], parents: [...this.parents], ...(this.spaces ? { spaces: [...this.spaces] } : {}) }; }
  // An older snapshot (mock mode's saved state) has no props, parents or spaces.
  restore(d: Pick<ReturnType<FakeConfluence['snapshot']>, 'counter' | 'pages'> & Partial<ReturnType<FakeConfluence['snapshot']>>) { this.counter = d.counter; this.pages = new Map(d.pages); this.props = new Map(d.props ?? []); this.parents = new Map(d.parents ?? []); if (d.spaces) this.spaces = new Set(d.spaces); }
  async getPageProperty<T = unknown>(pageId: string, key: string) {
    if (this.down) throw new Error('Confluence unavailable');
    return this.props.get(`${pageId}/${key}`) as { id: string; version: number; value: T } | undefined;
  }
  async setPageProperty(pageId: string, key: string, value: unknown) {
    if (this.down) throw new Error('Confluence unavailable');
    const cur = this.props.get(`${pageId}/${key}`);
    this.props.set(`${pageId}/${key}`, { id: cur?.id ?? `prop-${pageId}-${key}`, version: (cur?.version ?? 0) + 1, value: structuredClone(value) });
  }
  async listProcedurePages(spaceKey: string) {
    if (this.down) throw new Error('Confluence unavailable');
    return [...this.pages.values()].filter((p) => p.label === 'punchwalk-procedure' && p.space === spaceKey).map((p) => ({ ...p, spaceId: `space-${p.space}` }));
  }
  async getPage(id: string) {
    if (this.down) throw new Error('Confluence unavailable');
    const p = this.pages.get(id);
    return p ? { ...p, spaceId: `space-${p.space}` } : undefined;
  }
  /** The spaces on the site; unset, every key answers as a space (most tests need no setup). */
  spaces?: Set<string>;
  /** Space key to its home page id (a fresh space in tests has none until one is set). */
  homepages = new Map<string, string>();
  async spaceId(spaceKey: string, part?: 'homepage') {
    if (this.down) return undefined;
    if (part === 'homepage') return this.homepages.get(spaceKey);
    return spaceKey && (!this.spaces || this.spaces.has(spaceKey)) ? `space-${spaceKey}` : undefined;
  }
  async createPage(space: string, title: string, body: string, label: string, parentId?: string) {
    if (this.down) throw new Error('Confluence unavailable');
    if ([...this.pages.values()].some((p) => p.space === space && p.title === title)) return { conflict: true as const };
    const pageId = String(++this.counter);
    const url = `https://demodev.example.atlassian.net/wiki/spaces/${space}/pages/${pageId}`;
    this.pages.set(pageId, { pageId, title, version: 1, url, body, space, label });
    if (parentId) this.parents.set(pageId, parentId);
    return { pageId, url, title };
  }
  /** Space names by key, as created (or set by a test). */
  spaceNames = new Map<string, string>();
  async createSpace(spaceKey: string, name = spaceKey) {
    // A site with no Confluence answers like the judge's Jira-only site did.
    if (this.down) throw new Error('Confluence space create failed (404)');
    this.spaces?.add(spaceKey);
    this.spaceNames.set(spaceKey, name);
  }
  async renameSpace(spaceKey: string, from: string, to: string) {
    if (this.spaceNames.get(spaceKey) !== from) return false;
    this.spaceNames.set(spaceKey, to);
    return true;
  }
  /** by: the version's author, as Confluence returns it in version.authorId. */
  async updatePageAt(pageId: string, title: string, body: string, fromVersion: number) {
    const p = this.pages.get(pageId);
    if (p && p.version !== fromVersion) throw new PageMovedError(`Someone saved ${pageId} first`);
    await this.updatePage(pageId, title, body);
  }
  async updatePage(pageId: string, title: string, body: string, by?: string) {
    const p = this.pages.get(pageId);
    if (p) Object.assign(p, { title, body, version: p.version + 1, versionBy: by });
  }
  async findPageByTitle(space: string, title: string) {
    const p = [...this.pages.values()].find((x) => x.space === space && x.title === title);
    return p ? { pageId: p.pageId, url: p.url } : undefined;
  }
}

/** In-memory Jira configuration, with a call log so tests can prove only setup uses it. */
export class FakeJiraAdmin implements JiraAdmin {
  calls: string[] = [];
  projects = new Map<string, { id: string; issueTypes: { id: string; name: string }[]; scheme: string }>([['HL', { id: '10202', issueTypes: [{ id: '10002', name: 'Task' }], scheme: 'HL: Software Simplified Workflow Scheme' }]]);
  installed = true;
  async project(key: string) {
    this.calls.push(`project ${key}`);
    const p = this.projects.get(key);
    return p ? { id: p.id, issueTypes: p.issueTypes } : undefined;
  }
  async createProject(key: string) {
    this.calls.push(`createProject ${key}`);
    this.projects.set(key, { id: String(10300 + this.projects.size), issueTypes: [{ id: '10002', name: 'Task' }], scheme: `${key}: Software Simplified Workflow Scheme` });
  }
  async statuses() {
    this.calls.push('statuses');
    return [
      { id: '10032', name: 'Backlog', category: 'TODO' as const },
      { id: '3', name: 'In Progress', category: 'IN_PROGRESS' as const },
      { id: '10002', name: 'Done', category: 'DONE' as const },
    ];
  }
  async validatorRuleId() {
    this.calls.push('validatorRuleId');
    return this.installed ? 'ari:cloud:ecosystem::extension/app/env/static/hl-chain-signed' : undefined;
  }
  async schemeName(projectId: string) {
    this.calls.push('schemeName');
    return [...this.projects.values()].find((p) => p.id === projectId)?.scheme;
  }
  hasJsm = true;
  /** Whether the fake portal has a "Materials request" request type. */
  purchasingType = true;
  async ensurePortal(key: string) {
    this.calls.push(`ensurePortal ${key}`);
    return this.hasJsm ? { projectKey: key, serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', ...(this.purchasingType ? { purchasingRequestTypeId: '322' } : {}), url: 'https://demodev.example.atlassian.net/servicedesk/customer/portal/14' } : undefined;
  }
  gated = new Map<string, string>();
  async ensureGatedScheme(schemeName: string) {
    this.calls.push(`ensureGatedScheme ${schemeName}`);
    if (!this.gated.has(schemeName)) this.gated.set(schemeName, String(10400 + this.gated.size));
    return this.gated.get(schemeName)!;
  }
  async switchScheme(projectId: string, schemeId: string) {
    this.calls.push(`switchScheme ${projectId} ${schemeId}`);
    const name = [...this.gated].find(([, id]) => id === schemeId)?.[0];
    for (const p of this.projects.values()) if (p.id === projectId && name) p.scheme = name;
  }
  async ensureGroup(name: string) {
    this.calls.push(`ensureGroup ${name}`);
    return true;
  }
}

export class FakePeople {
  team = new Map<string, string[]>();
  project: { accountId: string; name: string }[] = [];
  async teammates(id: string) { return this.team.get(id) ?? []; }
  teams = new Map<string, { id: string; name?: string }[]>();
  async teamsOf(id: string) { return this.teams.get(id) ?? []; }
  async names(ids: string[]) { return Object.fromEntries(ids.map((i) => [i, this.project.find((p) => p.accountId === i)?.name ?? `Person ${i}`])); }
}

/** Teamwork Graph connector writes, kept in memory: objects by id (upsert), calls made, and a switch to fail. */
export class FakeGraph {
  objects = new Map<string, import('../core/graphMap').GraphObject>();
  calls: { connectionId: string; count: number }[] = [];
  /** Fail the next n calls with a network error (the desk retries once). */
  failNext = 0;
  /** Ids the graph rejects. */
  reject = new Set<string>();
  async setObjects(connectionId: string, objects: import('../core/graphMap').GraphObject[]) {
    if (objects.length < 1 || objects.length > 100) throw new Error(`Bulk ingestion supports maximum 100 objects. Received ${objects.length}`);
    this.calls.push({ connectionId, count: objects.length });
    if (this.failNext > 0) { this.failNext--; throw new Error('Network request failed'); }
    const rejected: { id: string; why: string }[] = [];
    for (const o of objects) {
      if (this.reject.has(o.id)) rejected.push({ id: o.id, why: 'invalid' });
      else this.objects.set(o.id, o);
    }
    return { rejected };
  }
  async deleteObjects(connectionId: string, ids: string[]) {
    if (ids.length < 1 || ids.length > 100) throw new Error(`Bulk deletion supports maximum 100 objects. Received ${ids.length}`);
    this.calls.push({ connectionId, count: ids.length });
    for (const id of ids) this.objects.delete(id);
  }
  users = new Set<string>();
  groups = new Map<string, { displayName: string; members: string[] }>();
  async mapUsers(_connectionId: string, accountIds: string[]) {
    if (accountIds.length < 1 || accountIds.length > 100) throw new Error(`Bulk user mapping supports maximum 100 mappings. Received ${accountIds.length}`);
    for (const id of accountIds) this.users.add(id);
  }
  async setGroup(_connectionId: string, externalId: string, displayName: string, memberIds: string[]) {
    this.groups.set(externalId, { displayName, members: memberIds });
  }
  async getDocuments(_connectionId: string, ids: string[]) {
    if (this.failNext > 0) { this.failNext--; throw new Error('Network request failed'); }
    return ids.flatMap((id) => {
      const o = this.objects.get(id) as { 'atlassian:document'?: { content?: { text?: string } } } | undefined;
      return o ? [{ id, text: o['atlassian:document']?.content?.text ?? '' }] : [];
    });
  }
}
