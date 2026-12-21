// "Send AquaSeal their list": QA or the billing engineer sends a contractor every open item as one comment on the
// contractor's list request in the JSM portal (JSM emails it to the crew; no new channel, no new scope). Each item links
// to its own portal request, where the crew record the steps without a Jira seat. Once per site day unless the list
// changed. The crew read the same list in the portal (portalListView).
import { fail, ok, type AuditEntry, type Result, type Snag, type WorkOrder } from '../core/types';
import type { GateInput } from '../core/gate';
import { DONE_STATES } from '../core/state';
import { dueFor, externalView } from '../core/rera';
import { siteDay } from '../core/muster';
import { unitWords } from '../core/property';
import type { RulesPack } from '../core/rules';
import { jobLine, type CrewMoney } from '../core/crewMoney';
import { listCsv, listMessage, listSig, MAX_SENDS, nextStep, onList, oneLine, sentLine, sentToday, shortName, type ContractorList, type ListItem } from '../core/sendList';
import type { Caller, Deps, Settings, Store } from './ports';
import type { PortalView, Viewer } from './service';
import { scorecards } from '../core/scorecard';

export type SendListHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<GateInput | undefined>;
  nameOf: (actor: string, v?: Viewer) => string;
  rules: (s: Settings) => RulesPack;
  audit: (issueKey: string, actor: string, action: string, detail?: unknown) => Promise<AuditEntry>;
  /** The item's repair request in the portal, raised the way an approved plan raises it when it has none. */
  portalRequest: (snag: Snag, contractor: string) => Promise<string | undefined>;
  /** Held money by punch item on each work order's open pay application (read only). */
  held: (wos: WorkOrder[], s: Settings) => Promise<CrewMoney>;
  /** A punch item as the crew's job tile (unit, its floor of the tower, its row photo), as the next job draws it. */
  tile: (sn: Snag, s: Settings) => Promise<JobTile>;
};

export type JobTile = NonNullable<PortalView['nextJob']>;
/** The crew's record per trade on the portal list (CrewRecord.tsx draws it): proven the first time, came back, closed. */
export type CrewRecordRow = { trade: string; discipline: string; closed: number; first: number; back: number };
export type PortalListView = Pick<ContractorListView, 'company' | 'day' | 'sent'> & { items: (ListRow & { tile?: JobTile })[]; record: CrewRecordRow[] };

export type ListRow = ListItem & { link?: string };
export type ContractorListView = { company: string; short: string; /** The site day the list is read on. */ day: string; items: ListRow[]; message: string; csv: string; sig: string; sent?: string; sentToday?: boolean; listUrl?: string; noPortal?: boolean };

const listKey = (company: string) => `contractorList:${company}`;
const reqKey = (requestKey: string) => `contractorListReq:${requestKey}`;
/** A short, key-safe tag for a list signature (FNV-1a): one claim per company, day and list. */
const tag = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
};
const LIST_INTRO = 'Your open SmartSnagFix items. The site team posts the list here as a comment; open an item\'s link to record its steps.';

export class SendListDesk {
  constructor(private h: SendListHost) {}

  /** QA or the billing engineer (an approver), or a Jira admin, on the developer side. */
  private async sender(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v || v.persona !== 'developer' || v.role === 'contractor') return fail('FORBIDDEN_ROLE', 'The site engineer or the approver sends a contractor their list.');
    if (v.role !== 'qa' && v.role !== 'approver' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'The site engineer or the approver sends the list. Switch to Site engineer or Approver.');
    return v;
  }

  /** The contractor's open items, in due order, read from storage (never from the payload). */
  private async build(company: string, s: Settings): Promise<{ items: ListItem[]; snags: Snag[]; wos: WorkOrder[] }> {
    const wos = (await this.h.store.listWorkOrders()).filter((w) => w.contractorName === company);
    const woIds = new Set(wos.map((w) => w.woId));
    const snags = (await this.h.store.listSnags()).filter((sn) => woIds.has(sn.woId) && !DONE_STATES.includes(sn.state) && sn.triage !== 'pending' && sn.triage !== 'rejected');
    const [money, units] = await Promise.all([this.h.held(wos, s), this.h.store.listUnits()]);
    const unitOf = new Map(units.map((u) => [u.unitId, u]));
    const now = this.h.now();
    const rows = await Promise.all(snags.map(async (sn): Promise<ListItem | undefined> => {
      const c = (await this.h.loadChain(sn.issueKey)) ?? { snag: sn, records: [] };
      const next = nextStep(c);
      const job = money.jobs[sn.issueKey];
      if (!onList(next, job?.held)) return undefined;
      const unit = unitOf.get(sn.unitId);
      const due = dueFor(externalView(sn), now, unit?.handoverDate ?? s.possessionDate, this.h.rules(s), s.serviceTargetDays).dueAt?.slice(0, 10);
      return {
        issueKey: sn.issueKey, unit: unitWords(unit, sn.unitId, s.property), room: sn.room, wrong: oneLine(sn.rawText), next: next.words,
        ...(due ? { due } : {}), ...(job?.held ? { held: job.held, currency: job.currency, heldWhy: jobLine(job) } : {}), ...(sn.portalRequestKey ? { requestKey: sn.portalRequestKey } : {}),
      };
    }));
    const items = rows.filter((i): i is ListItem => !!i);
    items.sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }));
    const keys = new Set(items.map((i) => i.issueKey));
    return { items, snags: snags.filter((sn) => keys.has(sn.issueKey)), wos };
  }

  private view(company: string, items: ListItem[], list: ContractorList | undefined, s: Settings, name: (actor: string) => string): ContractorListView {
    const url = (key?: string) => (key && s.portal?.url ? `${s.portal.url}/${key}` : undefined);
    const day = siteDay(this.h.now(), this.h.rules(s).timeZone);
    const link = (i: ListItem) => url(i.requestKey);
    const listUrl = url(list?.requestKey);
    const sig = listSig(items);
    const sent = sentLine(list, name);
    return {
      company, short: shortName(company), day, items: items.map((i) => ({ ...i, ...(link(i) ? { link: link(i) } : {}) })),
      message: listMessage(company, items, { day, link, listUrl }), csv: listCsv(items, link), sig,
      ...(sent ? { sent } : {}), ...(sentToday(list, day, sig) ? { sentToday: true } : {}), ...(listUrl ? { listUrl } : {}), ...(s.portal ? {} : { noPortal: true }),
    };
  }

  private async company(p: { company?: unknown }): Promise<string | Result<never>> {
    const company = String(p?.company ?? '').trim();
    if (!company || !(await this.h.store.listWorkOrders()).some((w) => w.contractorName === company)) return fail('NOT_FOUND', 'No work order names that contractor.');
    return company;
  }

  /** The preview: exactly the message Send posts, item by item. Items with no portal request yet get one on Send. */
  async getContractorList(caller: Caller, p: { company?: unknown }): Promise<Result<ContractorListView>> {
    return this.h.safe(async () => {
      const v = await this.sender(caller);
      if ('ok' in v) return v;
      const company = await this.company(p);
      if (typeof company !== 'string') return company;
      const s = await this.h.store.getSettings();
      const [{ items }, list] = await Promise.all([this.build(company, s), this.h.store.getMeta<ContractorList>(listKey(company))]);
      return ok(this.view(company, items, list, s, (a) => this.h.nameOf(a, v)));
    });
  }

  /**
   * Send: sig is the preview's signature, so what goes out is what the person read (a changed list is refused, to be
   * read again). One send per company, site day and list; a changed list may go out again the same day.
   */
  async sendContractorList(caller: Caller, p: { company?: unknown; sig?: unknown }): Promise<Result<ContractorListView & { sentNow: true }>> {
    return this.h.safe(async () => {
      const v = await this.sender(caller);
      if ('ok' in v) return v;
      const company = await this.company(p);
      if (typeof company !== 'string') return company;
      const s = await this.h.store.getSettings();
      if (!s.portal) return fail('INVALID_STATE', 'Sending a list needs the contractor portal (Jira Service Management). Run Setup to add it, or download the CSV.');
      const built = await this.build(company, s);
      if (!built.items.length) return fail('INVALID_STATE', `${company} has no open items.`);
      const sig = listSig(built.items);
      if (String(p?.sig ?? '') !== sig) return fail('CONFLICT', 'The list changed since you opened it. Check it again, then send.');
      const day = siteDay(this.h.now(), this.h.rules(s).timeZone);
      const list: ContractorList = (await this.h.store.getMeta<ContractorList>(listKey(company))) ?? { company, sends: [] };
      const before = sentToday(list, day, sig);
      if (before) return fail('INVALID_STATE', `Already sent today by ${this.h.nameOf(before.by, v)}. Nothing changed since.`);
      // A double tap or a second person at the same moment: only one send per list and day goes out.
      const claim = `contractorListSend:${company}:${day}:${tag(sig)}`;
      if (!(await this.h.store.claimMeta(claim, { at: this.h.now(), by: v.actorId }))) return fail('INVALID_STATE', 'This list is being sent right now.');
      try {
        // Every item gets its own portal request first, so each line carries a link the crew can open.
        for (const sn of built.snags) {
          const i = built.items.find((x) => x.issueKey === sn.issueKey)!;
          if (!i.requestKey) {
            const key = await this.h.portalRequest(sn, company);
            if (key) i.requestKey = key;
          }
        }
        if (!list.requestKey) {
          list.requestKey = await this.h.deps.jira.raisePortalRequest(s.portal, '', `${company}: open items`, LIST_INTRO);
          await this.h.store.putMeta(reqKey(list.requestKey), company);
          const crew = Object.entries(s.portalCompanyMap ?? {}).filter(([, co]) => co === company).map(([id]) => id);
          await this.h.deps.jira.addRequestParticipants(list.requestKey, crew).catch(() => undefined);
        }
        const out = this.view(company, built.items, list, s, (a) => this.h.nameOf(a, v));
        await this.h.deps.jira.commentOnRequest(list.requestKey, out.message);
        const at = this.h.now();
        const next: ContractorList = { ...list, sends: [...list.sends, { day, at, by: v.actorId, sig, count: built.items.length }].slice(-MAX_SENDS) };
        await this.h.store.putMeta(listKey(company), next);
        for (const i of built.items) await this.h.store.addAudit(await this.h.audit(i.issueKey, v.actorId, 'list_sent', { company, count: built.items.length, requestKey: list.requestKey }));
        return ok({ ...this.view(company, built.items, next, s, (a) => this.h.nameOf(a, v)), sentNow: true as const });
      } catch (e) {
        // Nothing went out (or the comment failed): the claim goes, so the person can send again.
        await this.h.store.deleteMeta(claim);
        throw e;
      }
    });
  }

  /**
   * The crew's list in the portal: the request must be a contractor list, and the person must work for that company
   * (demo mode: any signed-in person, as that company), the same check as a repair request.
   */
  async portalListView(caller: Caller, p: { requestKey?: unknown }): Promise<Result<PortalListView>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
      const key = String(p?.requestKey ?? '').trim().toUpperCase();
      const company = key ? await this.h.store.getMeta<string>(reqKey(key)) : undefined;
      if (!company) return fail('NOT_FOUND', 'This request is not a contractor list.');
      const s = await this.h.store.getSettings();
      const mine = s.portalCompanyMap?.[caller.accountId] ?? s.companyMap?.[caller.accountId] ?? (s.demoMode ? company : undefined);
      if (mine !== company) return fail('FORBIDDEN_ROLE', 'This list is for another company.');
      const [{ items, snags, wos }, list, all] = await Promise.all([this.build(company, s), this.h.store.getMeta<ContractorList>(listKey(company)), this.h.store.listSnags()]);
      // The crew read who sent it as the site team, never a staff member's account.
      const { items: rows, sent, day } = this.view(company, items, list, s, () => 'the site team');
      // Each row as the job tile the crew already know from the next job, and their own record on top (own work orders only).
      const bySnag = new Map(snags.map((sn) => [sn.issueKey, sn]));
      const tiled = await Promise.all(rows.map(async (r) => ({ ...r, ...(bySnag.has(r.issueKey) ? { tile: await this.h.tile(bySnag.get(r.issueKey)!, s) } : {}) })));
      const record = scorecards(wos, all, [], s.currency ?? 'USD').filter((c) => c.closed > 0).map((c) => {
        const back = Math.min(c.comebacks.length, c.closed);
        return { trade: c.trade, discipline: c.discipline, closed: c.closed, first: c.closed - back, back };
      });
      return ok({ company, day, items: tiled, record, ...(sent ? { sent } : {}) });
    });
  }
}
