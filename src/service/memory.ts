// In-memory adapters: used by unit tests and by the Custom UI's local mock mode (no Forge, no network).
import type { AuditEntry, FixPlan, PayerDraft, Procedure, Rca, Role, Snag, StageRecord, Unit, WorkOrder } from '../core/types';
import type { AtomicOp, Confluence, ConfluencePage, Jira, Settings, Store } from './ports';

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

  async getSettings() { return clone(this.settings); }
  async putSettings(s: Settings) { this.settings = clone(s); }
  async getPersona(a: string) { return this.personas.get(a); }
  async setPersona(a: string, r: Role) { this.personas.set(a, r); }
  async getSnag(k: string) { return clone(this.snags.get(k)); }
  async putSnag(s: Snag) { this.snags.set(s.issueKey, clone(s)); }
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
  async getMeta<T = unknown>(k: string) { return clone(this.meta.get(k)) as T | undefined; }
  async putMeta(k: string, v: unknown) { this.meta.set(k, clone(v)); }
  async putPhoto(k: string, d: string) { this.photos.set(k, d); }
  async getPhoto(k: string) { return this.photos.get(k); }
  /** Mock-mode persistence: a plain JSON snapshot of everything. */
  snapshot() {
    return {
      settings: this.settings, personas: [...this.personas], snags: [...this.snags], rcas: [...this.rcas], plans: [...this.plans],
      records: [...this.records], payers: [...this.payers], audits: this.audits, procs: [...this.procs], units: [...this.units],
      wos: [...this.wos], photos: [...this.photos], meta: [...this.meta],
    };
  }
  restore(d: ReturnType<MemoryStore['snapshot']>) {
    this.settings = d.settings;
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
  issues = new Map<string, { summary: string; description: string; status: 'To Do' | 'In Progress' | 'Done' }>();
  /** Optional validator hook so tests can prove a Done transition is refused before signing. */
  validator?: (key: string) => Promise<{ result: boolean; errorMessage?: string }>;
  constructor(private project = 'HL') {}
  snapshot() { return { counter: this.counter, issues: [...this.issues] }; }
  restore(d: ReturnType<FakeJira['snapshot']>) { this.counter = d.counter; this.issues = new Map(d.issues); }
  async createIssues(projectKey: string, _type: string, items: { summary: string; description: string }[]) {
    return items.map((it) => {
      const key = `${projectKey || this.project}-${++this.counter}`;
      this.issues.set(key, { ...it, status: 'To Do' });
      return key;
    });
  }
  async transition(key: string, to: 'indeterminate' | 'done') {
    const issue = this.issues.get(key);
    if (!issue) return false;
    if (to === 'done' && this.validator) {
      const v = await this.validator(key);
      if (!v.result) return false;
    }
    issue.status = to === 'done' ? 'Done' : 'In Progress';
    return true;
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
}

export class FakeConfluence implements Confluence {
  pages = new Map<string, ConfluencePage & { space: string; label: string }>();
  counter = 1000;
  down = false;
  snapshot() { return { counter: this.counter, pages: [...this.pages] }; }
  restore(d: ReturnType<FakeConfluence['snapshot']>) { this.counter = d.counter; this.pages = new Map(d.pages); }
  async listProcedurePages(spaceKey: string) {
    if (this.down) throw new Error('Confluence unavailable');
    return [...this.pages.values()].filter((p) => p.label === 'punchwalk-procedure' && p.space === spaceKey).map((p) => ({ ...p, spaceId: `space-${p.space}` }));
  }
  async getPage(id: string) {
    if (this.down) throw new Error('Confluence unavailable');
    const p = this.pages.get(id);
    return p ? { ...p, spaceId: `space-${p.space}` } : undefined;
  }
  async spaceId(spaceKey: string) {
    return spaceKey ? `space-${spaceKey}` : undefined;
  }
  async createPage(space: string, title: string, body: string, label: string) {
    if ([...this.pages.values()].some((p) => p.space === space && p.title === title)) return { conflict: true as const };
    const pageId = String(++this.counter);
    const url = `https://demodev.example.atlassian.net/wiki/spaces/${space}/pages/${pageId}`;
    this.pages.set(pageId, { pageId, title, version: 1, url, body, space, label });
    return { pageId, url, title };
  }
  async findPageByTitle(space: string, title: string) {
    const p = [...this.pages.values()].find((x) => x.space === space && x.title === title);
    return p ? { pageId: p.pageId, url: p.url } : undefined;
  }
}
