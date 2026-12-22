// The VP desk: one project's numbers, the rule-found discrepancies, the item trail and the weekly Confluence page.
// HandoverService delegates here (as it does to BillingDesk). Every surface (VP tab, gadget, page, Rovo) reads these
// results; nothing in the UI counts. Read only, except the weekly page a person asks for.
import { KEEPER_REVIEW } from '../core/keeper';
import { fail, ok, type Procedure, type Result, type Snag, type WorkOrder } from '../core/types';
import type { ComebackStep, ProcedureChange } from '../core/comebacks';
import { stageStatuses, type GateInput } from '../core/gate';
import { siteDay } from '../core/muster';
import { money } from '../core/bill';
import { dueFor } from '../core/rera';
import { personOf } from '../core/sod';
import { itemTrail, lineRef, rework, rollups, vpNumbers, VP_NOTE, type ItemFacts, type VpInput } from '../core/trail';
import { discrepancies } from '../core/discrepancy';
import { heldText, NUMBER_LABELS, vpReportPage, vpReportTitle } from '../core/vpReport';
import type { HeldLine, ProjectOption, ThreadRow, Trail, TrailItem, VpSummary } from '../core/vpTypes';
import type { RulesPack } from '../core/rules';
import type { LedgerEntry } from '../core/ledger';
import type { BillingDesk } from './billing';
import { retainageLine, type WoRetention } from '../core/retention';
import { allowanceByTrade, DEFAULT_DEFECT_ALLOWANCE_PCT, heldByWo, issuedCharges, openByEngineer, tradeHealth, type EngineerLoad, type TradeHealth } from '../core/portfolio';
import { statusBucket } from '../core/state';
import type { Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

/** What a step waits on, for the VP's text and the weekly page: the video check is the site engineer's (no witness). */
export const WAIT_WORDS = { claim_pending: 'claim on step %s waits on the costing engineer', witness_pending: 'video check on step %s waits on the site engineer', headcount_pending: 'crew count on step %s waits on the site engineer' } as const;

type Chain = GateInput & { plan?: ItemFacts['plan'] | null; rca?: ItemFacts['rca'] | null; payer?: ItemFacts['payer'] | null };

/** What the VP desk needs from HandoverService. teamsOf and thread come from the review loop (Track B). */
export type VpHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  loadChain: (issueKey: string) => Promise<Chain | undefined>;
  nameOf: (actor: string | undefined, v?: Viewer) => string;
  rules: (s: Settings) => RulesPack;
  billing: BillingDesk;
  /** Teamwork Graph teams of an account; [] when it does not answer (the demo's fake people). */
  teamsOf: (accountId: string) => Promise<{ id: string; name?: string }[]>;
  /** One item's decision thread, names as this viewer reads them. */
  thread: (issueKey: string, v: Viewer) => Promise<ThreadRow[]>;
};

export const VP_REPORT_LABEL = 'smartsnagfix-vp-report';
const DAY = 86_400_000;
const FORBIDDEN_VP = 'Rework is for the site team. Ask a Jira admin to add you in SmartSnagFix setup.';
const BANNED_WORDS = /\b(best|worst|recommend|keep|stop)\b/i;

/** Retainage held across work orders: the total, what the billing engineer can release now, one line per work order. Read only. */
export type VpRetainage = { n: number; text: string; releasable: number; releasableText: string; lines: string[]; sources: string[] };
/**
 * One project at a glance (the VP gadget): the estimate is the BOQ, the defect allowance a share of it, each trade's
 * rework and days against its part; saved is what the pay apps held back, retainage kept and back charges issued.
 */
export type ProjectHealth = { key: string; name: string; estimate: { total: number; allowance: number; pct: number; used: number }; trades: TradeHealth[]; saved: { held: number; retainageKept: number; backCharges: number }; /** Open punch items per site engineer, by the floors each is in charge of (Settings engineerAreas). */ engineers: (EngineerLoad & { name: string })[] };
export type VpSummaryView = VpSummary & { portfolio: ProjectHealth[]; projectName: string; projects: ProjectOption[]; retainage?: VpRetainage; /** Procedures Vera marked Needs review. */ review?: string[]; /** The highest floor a work order covers: the gadget draws its mini tower this tall. */ floors?: number };

export function retainageSummary(rs: WoRetention[], currency: string): VpRetainage {
  const n = Number(rs.reduce((t, r) => t + r.held, 0).toFixed(2));
  const releasable = Number(rs.reduce((t, r) => t + r.releasable, 0).toFixed(2));
  // The items holding a floor: what the VP can open to see why the money is not released yet.
  const sources = [...new Set(rs.flatMap((r) => r.floors.flatMap((f) => f.blockers.map((b) => b.issueKey))))];
  return { n, text: money(n, currency), releasable, releasableText: money(releasable, currency), lines: rs.map(retainageLine), sources };
}
export type VpBrief = { lines: { text: string; sources: string[] }[]; note: string };

/** Monday to Sunday of the site week that holds this day (YYYY-MM-DD). */
function weekOf(day: string): { from: string; to: string } {
  const t = Date.parse(`${day}T12:00:00Z`);
  const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
  return { from: new Date(monday).toISOString().slice(0, 10), to: new Date(monday + 6 * DAY).toISOString().slice(0, 10) };
}

export class VpDesk {
  constructor(private h: VpHost) {}

  /** QA, the approver or a Jira admin, in the developer view. Contractors, witnesses and owners never. */
  private async vpViewer(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', FORBIDDEN_VP);
    if (v.role !== 'qa' && v.role !== 'approver' && v.role !== 'vp' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', FORBIDDEN_VP);
    return v;
  }

  private projectOf(s: Settings): ProjectOption[] {
    return s.projectKey ? [{ key: s.projectKey, name: s.property?.name ?? 'Skyline' }] : [];
  }

  /** Each item's chain read once (ten at a time, as the bill rebuild does), with what the rules need from it. */
  private async gather(snags: Snag[], wos: WorkOrder[], s: Settings, lines: HeldLine[]) {
    const now = this.h.now();
    const rules = this.h.rules(s);
    const marks = (await this.h.store.getMeta<Record<string, ComebackStep>>('comebackSteps')) ?? {};
    const chains: Chain[] = [];
    for (let i = 0; i < snags.length; i += 10) {
      const batch = await Promise.all(snags.slice(i, i + 10).map((sn) => this.h.loadChain(sn.issueKey)));
      for (const c of batch) if (c) chains.push(c);
    }
    const procs = new Map<string, Procedure>();
    for (const c of chains) {
      if (!c.procedure) continue;
      procs.set(`${c.procedure.procedureId}|${c.procedure.version}`, c.procedure);
      if (!procs.has(c.procedure.procedureId)) procs.set(c.procedure.procedureId, c.procedure);
    }
    const stepName = (procedureId: string, version: string, stepId: string) => {
      const step = (procs.get(`${procedureId}|${version}`) ?? procs.get(procedureId))?.steps.find((x) => x.stepId === stepId);
      return step ? { stepNo: step.stepNo, name: step.name, evidence: step.evidence, ...(!step.witness && !step.limit ? { photoOnly: true } : {}) } : undefined;
    };
    const facts: ItemFacts[] = [];
    const waiting: { issueKey: string; what: string; since: string }[] = [];
    const headcount: { issueKey: string; seq: number; claimed: number; seen: number; ref?: string; accepted?: boolean }[] = [];
    const overdue = new Set<string>();
    // Workers QA accepted on crew evidence, per work order and site day: the only thing that clears crew above headcount.
    const evidenced = new Map<string, number>();
    const woIds = [...new Set(chains.map((c) => c.snag.woId).filter(Boolean))];
    const musters = await Promise.all(woIds.map((w) => this.h.store.listMusters(w)));
    woIds.forEach((w, i) => {
      for (const m of musters[i]) evidenced.set(`${w}#${m.day}`, (m.evidence ?? []).reduce((n, e) => n + (e.status === 'accepted' ? e.review?.accepted ?? 0 : 0), 0));
    });
    for (const c of chains) {
      const sn = c.snag;
      const statuses = stageStatuses(c);
      facts.push({ snag: sn, ...(c.rca ? { rca: c.rca } : {}), ...(c.plan ? { plan: c.plan } : {}), records: c.records, ...(c.payer ? { payer: c.payer } : {}), ...(marks[sn.issueKey] ? { failed: marks[sn.issueKey] } : {}), stepName, proven: statuses.filter((x) => x.status === 'verified').length, total: statuses.length });
      if (sn.triage === 'rejected') continue;
      if (sn.triage === 'pending') {
        waiting.push({ issueKey: sn.issueKey, what: 'report waits on review by the site engineer', since: sn.raisedAt });
        continue;
      }
      if (dueFor(sn, now, s.possessionDate, rules, s.serviceTargetDays).overdue && !['closed', 'signed', 'no_defect'].includes(sn.state)) overdue.add(sn.issueKey);
      for (const st of statuses) {
        const what = WAIT_WORDS[st.status as keyof typeof WAIT_WORDS];
        if (what && st.record) waiting.push({ issueKey: sn.issueKey, what: what.replace('%s', String(st.seq)), since: st.record.recordedAt });
        const r = st.record;
        if (r?.crew !== undefined && r.witnessCrew !== undefined) {
          // The pay app line that bills this step; a line billed for the whole item (no step) when there is none.
          const held = lines.filter((l) => l.issueKey === sn.issueKey && l.hold > 0);
          const line = held.find((l) => l.seq === st.seq) ?? held.find((l) => l.seq === undefined);
          // An engineer accepting the claim over the allowance does not answer who was on site; accepted crew evidence does.
          const shown = evidenced.get(`${sn.woId}#${siteDay(r.recordedAt, rules.timeZone)}`) ?? 0;
          headcount.push({ issueKey: sn.issueKey, seq: st.seq, claimed: r.crew, seen: r.witnessCrew, ...(line ? { ref: lineRef(line) } : {}), ...(shown >= r.crew - r.witnessCrew ? { accepted: true } : {}) });
        }
      }
      if (sn.state === 'chain_complete') waiting.push({ issueKey: sn.issueKey, what: 'sign-off waits on the site engineer', since: c.records.map((r) => r.recordedAt).sort().pop() ?? sn.raisedAt });
    }
    const week = weekOf(siteDay(now, rules.timeZone));
    const changes = ((await this.h.store.getMeta<ProcedureChange[]>('procedureChanges')) ?? []).filter((c) => c.status === 'approved' && c.decidedAt).map((c) => ({ procedureId: c.procedureId, decidedAt: c.decidedAt! }));
    const input: VpInput = { facts, wos, lines, overdue, now, weekFrom: week.from, weekTo: week.to, currency: s.currency ?? 'USD', timeZone: rules.timeZone, changes };
    // Each item's planned days: the sum of its procedure's planned step days (the time estimate on the VP's dashboard).
    const planned: Record<string, number> = {};
    for (const c of chains) {
      const days = c.procedure?.steps.filter((st) => st.plannedDays !== undefined) ?? [];
      if (days.length) planned[c.snag.issueKey] = Number(days.reduce((n, st) => n + st.plannedDays!, 0).toFixed(1));
    }
    return { input, waiting, headcount, planned };
  }

  private async summary(s: Settings): Promise<VpSummaryView> {
    const [snags, wos] = await Promise.all([this.h.store.listSnags(), this.h.store.listWorkOrders()]);
    const { lines, retainage } = await this.h.billing.moneyAll(wos, s);
    const g = await this.gather(snags, wos, s, lines);
    const projects = this.projectOf(s);
    // The ledger's rule price per item ('ledger:' rows, src/service/ledger.ts): a return visit not billed yet counts at it.
    const [ledger, review] = await Promise.all([this.h.store.listMeta<LedgerEntry>('ledger:'), this.h.store.getMeta<string[]>(KEEPER_REVIEW)]);
    const rulePrices = Object.fromEntries(ledger.filter((m) => m.value?.amount).map((m) => [m.value.issueKey, m.value.amount!]));
    const numbers = vpNumbers(g.input);
    const rw = rework({ ...g.input, rulePrices });
    const contractors = rollups(g.input);
    const ret = retainage.length ? retainageSummary(retainage, g.input.currency) : undefined;
    const est = allowanceByTrade(wos, s.defectAllowancePct ?? DEFAULT_DEFECT_ALLOWANCE_PCT);
    const name = projects[0]?.name ?? 'Skyline';
    // One project per site today; more projects slot in as more rows.
    const portfolio: ProjectHealth[] = [{
      key: projects[0]?.key ?? '',
      name,
      estimate: { total: est.total, allowance: est.allowance, pct: est.pct, used: rw.total.n },
      trades: tradeHealth({ wos, pct: est.pct, reworkByWo: rw.byWo, heldByWo: heldByWo(lines), snags, now: g.input.now, planned: g.planned, rollups: contractors }),
      saved: { held: numbers.held.n, retainageKept: ret?.n ?? 0, backCharges: issuedCharges(ledger.map((m) => m.value).filter(Boolean)) },
      engineers: openByEngineer(snags, s.engineerAreas ?? [], (x) => x.triage !== 'rejected' && statusBucket(x.state) !== 'verified').map((e) => ({ ...e, name: this.h.nameOf(e.accountId).replace(/ \([^)]*\)$/, '') })),
    }];
    return {
      asOf: g.input.now,
      ...(g.input.timeZone ? { timeZone: g.input.timeZone } : {}),
      week: { from: g.input.weekFrom, to: g.input.weekTo },
      currency: g.input.currency,
      numbers,
      rework: rw,
      contractors,
      discrepancies: discrepancies(g),
      note: VP_NOTE,
      projectName: name,
      projects,
      portfolio,
      ...(ret ? { retainage: ret } : {}),
      ...(review?.length ? { review } : {}),
      ...(wos.length ? { floors: Math.max(0, ...wos.map((w) => w.floorTo ?? 0)) } : {}),
    };
  }

  /** The VP tab and the gadget: one project (the one set up on this site), its numbers, discrepancies and contractors. */
  async getVpSummary(caller: Caller, p: { project?: string } = {}): Promise<Result<VpSummaryView>> {
    return this.h.safe(async () => {
      const v = await this.vpViewer(caller);
      if ('ok' in v) return v;
      const s = await this.h.store.getSettings();
      const want = String(p?.project ?? '').trim().toUpperCase();
      if (want && !this.projectOf(s).some((x) => x.key.toUpperCase() === want)) return fail('NOT_FOUND', `No project ${want} set up for SmartSnagFix on this site.`);
      return ok(await this.summary(s));
    });
  }

  /**
   * One item's trail (first visit to every comeback) and the thread of each item on it. A contractor reads items on
   * their own work orders only; on a chain that crosses to another company, those items keep no lines, crew, checkers,
   * money, who pays or thread rows.
   */
  async getItemTrail(caller: Caller, p: { issueKey: string }): Promise<Result<{ trail: Trail; thread: ThreadRow[] }>> {
    return this.h.safe(async () => {
      const v = await this.h.billing.billViewer(caller, 'The trail');
      if ('ok' in v) return v;
      const key = String(p?.issueKey ?? '').trim().toUpperCase();
      const [snags, wos, s] = await Promise.all([this.h.store.listSnags(), this.h.store.listWorkOrders(), this.h.store.getSettings()]);
      const own = new Set((await this.h.billing.visibleWorkOrders(v)).map((w) => w.woId));
      const contractor = v.persona === 'contractor';
      const focus = snags.find((x) => x.issueKey === key);
      const notFound = fail<never>('NOT_FOUND', `${key || 'That punch item'} is not on a trail you can see.`);
      if (!focus || (contractor && !own.has(focus.woId))) return notFound;
      // The chain's keys from the item list alone, then only those chains are read.
      const bare: VpInput = { facts: snags.map((sn) => ({ snag: sn, records: [], stepName: () => undefined, proven: 0, total: 0 })), wos, lines: [], overdue: new Set(), now: '', weekFrom: '', weekTo: '', currency: '' };
      const keys = new Set(itemTrail(key, bare)?.items.map((i) => i.issueKey) ?? []);
      if (!keys.size) return notFound;
      const chainSnags = snags.filter((x) => keys.has(x.issueKey));
      const seeWos = wos.filter((w) => chainSnags.some((x) => x.woId === w.woId) && (!contractor || own.has(w.woId)));
      const lines = (await this.h.billing.heldLines(seeWos, s)).filter((l) => !l.issueKey || keys.has(l.issueKey));
      const g = await this.gather(chainSnags, wos, s, lines);
      const raw = itemTrail(key, g.input)!;
      const items = await Promise.all(raw.items.map((it) => this.named(contractor && !own.has(it.woId) ? redact(it) : it, v)));
      const seen = items.flatMap((i) => i.lines);
      const n = Number(seen.reduce((t, l) => t + l.hold, 0).toFixed(2));
      const trail: Trail = { ...raw, items, held: { n, text: money(n, raw.currency), sources: seen.filter((l) => l.hold > 0).map(lineRef) } };
      const threads = await Promise.all(items.filter((i) => !contractor || own.has(i.woId)).map((i) => this.h.thread(i.issueKey, v)));
      const thread = threads.flat().sort((a, b) => a.at.localeCompare(b.at));
      return ok({ trail, thread });
    });
  }

  /** People's names as this viewer reads them, and the teams line when Teamwork Graph answers for both. */
  private async named(it: TrailItem, v: Viewer): Promise<TrailItem> {
    const name = (a?: string) => (a ? this.h.nameOf(a, v) : a);
    const teams = it.crew.length && it.checkers.length ? await this.teamsLine(it.crew[0], it.checkers[0]) : undefined;
    return {
      ...it,
      opened: { ...it.opened, by: name(it.opened.by)! },
      cause: { ...it.cause, ...(it.cause.recordedBy ? { recordedBy: name(it.cause.recordedBy) } : {}), ...(it.cause.confirmedBy ? { confirmedBy: name(it.cause.confirmedBy) } : {}) },
      ...(it.failedStep ? { failedStep: { ...it.failedStep, ...(it.failedStep.by ? { by: name(it.failedStep.by) } : {}) } } : {}),
      crew: it.crew.map((a) => name(a)!),
      checkers: it.checkers.map((a) => name(a)!),
      ...(teams ? { teams } : {}),
    };
  }

  private async teamsLine(crew: string, checker: string): Promise<TrailItem['teams']> {
    const [a, b] = await Promise.all([this.h.teamsOf(personOf(crew)).catch(() => []), this.h.teamsOf(personOf(checker)).catch(() => [])]);
    if (!a.length || !b.length) return undefined;
    const ids = new Set(a.map((t) => t.id));
    return { crew: a.map((t) => t.name ?? t.id), checker: b.map((t) => t.name ?? t.id), same: b.some((t) => ids.has(t.id)) };
  }

  /** Rovo vp-brief (GET): the numbers and each contractor's roll-up as lines, each with its sources. Decides nothing. */
  async vpBrief(caller: Caller, p: { contractor?: string } = {}): Promise<Result<VpBrief>> {
    return this.h.safe(async () => {
      const v = await this.vpViewer(caller);
      if ('ok' in v) return v;
      const sum = await this.summary(await this.h.store.getSettings());
      const name = String(p?.contractor ?? '').trim().toLowerCase();
      const rolls = name ? sum.contractors.filter((r) => r.contractor.toLowerCase().includes(name)) : sum.contractors;
      if (name && !rolls.length) return fail('NOT_FOUND', `No contractor "${p.contractor}" on this project.`);
      const numbers = name ? [] : NUMBER_LABELS.map(([k, label]) => ({ text: `${label}: ${k === 'held' ? heldText(sum.numbers.held) : sum.numbers[k].text}`, sources: sum.numbers[k].sources }));
      const contractors = rolls.map((r) => ({
        text: `${r.contractor}, ${r.trade}: ${r.items.text} items, ${r.closed.text} proven, ${r.provenFirstTime.text} proven first time, ${r.comebacks.text} came back${r.byStep.length ? ` (${r.byStep.map((g) => `${g.procedureId} step ${g.stepNo}: ${g.keys.join(', ')}`).join('; ')})` : ''}, held on pay apps ${heldText(r.held)}`,
        sources: [...r.items.sources, ...r.held.sources],
      }));
      // A named contractor keeps the rows about its own items, work orders or name.
      // A source is an item key or a pay app line ("WO-113 Pay app #1 line 4", its work order first).
      const mine = new Set(rolls.flatMap((r) => [...r.items.sources, ...r.woIds]));
      const about = (d: (typeof sum.discrepancies)[number]) => !name || d.sources.some((x) => mine.has(x.split(' ')[0])) || rolls.some((r) => d.text.includes(r.contractor));
      const out = sum.discrepancies.filter(about).map((d) => ({ text: `Out of line: ${d.text}`, sources: d.sources }));
      const lines = [...numbers, ...out, ...contractors].filter((l) => l.sources.length && !BANNED_WORDS.test(l.text));
      return ok({ lines, note: sum.note });
    });
  }

  /** "Write this week's report": QA, the approver or a Jira admin writes (or updates) this week's page in the space. */
  async writeVpReport(caller: Caller): Promise<Result<{ pageId: string; url: string; title: string; updated: boolean }>> {
    return this.h.safe(async () => {
      const v = await this.vpViewer(caller);
      if ('ok' in v) return v;
      const s = await this.h.store.getSettings();
      if (!s.spaceKey) return fail('VALIDATION', 'Set a Confluence space key on the setup page to write the weekly report.');
      const sum = await this.summary(s);
      const title = vpReportTitle(sum.week.from);
      // One towerUrl call, made synchronous: the link it gives ends in the query, so a query swaps in at the end.
      const probe = await this.h.deps.towerUrl?.('q').catch(() => undefined);
      const tower = probe?.endsWith('?q') ? (q: string) => `${probe.slice(0, -1)}${q}` : undefined;
      const body = vpReportPage(sum, { projectName: sum.projectName, writtenBy: this.h.nameOf(v.actorId, v), tower });
      const confluence = this.h.deps.confluence;
      try {
        // This week's page may carry the title used before 14 Dec 2026 (" · "): update it in place under the new title.
        const existing = (await confluence.findPageByTitle(s.spaceKey, title)) ?? (await confluence.findPageByTitle(s.spaceKey, vpReportTitle(sum.week.from, ' · ')));
        if (existing) {
          await confluence.updatePage(existing.pageId, title, body);
          return ok({ pageId: existing.pageId, url: existing.url, title, updated: true });
        }
        const made = await confluence.createPage(s.spaceKey, title, body, VP_REPORT_LABEL);
        if ('conflict' in made) return fail('CONFLICT', 'A page with this title already exists, so try again.');
        return ok({ pageId: made.pageId, url: made.url, title, updated: false });
      } catch (e) {
        return fail('CONFLUENCE_UNAVAILABLE', `The weekly page was not written: ${e instanceof Error ? e.message : 'try again'}`);
      }
    });
  }
}

/** Another company's item on a contractor's trail: what happened stays, their lines, crew, checkers, money and payer go. */
function redact(it: TrailItem): TrailItem {
  const { crewMax: _c, teams: _t, payer: _p, ...rest } = it;
  return { ...rest, crew: [], checkers: [], lines: [], held: 0 };
}
