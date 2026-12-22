// Setting up a builder's own property: units, contractors, owners and starter procedures. Every write here is a
// setup change, so the caller must be a Jira admin (checked as that user, never as the app).
import { buildProperty, cleanNotes, commonAreas, isDate, parseLayoutTypes, parseUnitCsv, type Layout, type Property, type PropertySpec } from '../core/property';
import { photoSha } from '../core/photo';
import { COUNTRY_CODE_MESSAGE, hasCountryCode, normalisePhone } from '../core/phone';
import { isPlanImage, PLAN_MAX_CHARS, putPlanImage } from './planImage';
import type { LayoutDraft, PlanImageRef } from './ports';
import { parseProcedurePage, renderProcedurePage } from '../core/procedure';
import { DISCIPLINES, fail, internalFail, ok, type Discipline, type Result, type Unit, type WorkOrder } from '../core/types';
import { STARTER_PROCEDURES } from '../seed/starter';
import { TRADE_NAMES } from '../core/scope';
import type { Caller, Deps } from './ports';
import type { BookPage } from '../core/propertyBook';
import { DEFAULT_DEFECT_ALLOWANCE_PCT } from '../core/portfolio';

export const PROCEDURE_LABEL = 'punchwalk-procedure';

export type ContractorArea = { kind: 'all' } | { kind: 'floors'; building: string; from: number; to: number } | { kind: 'units'; units: string[] };
/** crew: people who record steps on WhatsApp (phone as E.164 digits). Only Jira admins read it back. */
export type Contractor = { company: string; trades: string[]; area: ContractorArea; emails: string[]; phone?: string; crew?: { name: string; phone: string }[] };
export type PropertySummary = {
  property?: Property;
  units: number;
  rooms: number;
  contractors: Contractor[];
  owners: number;
  procedures: { title: string; url: string }[];
  rulesPack?: string;
  serviceTargetDays: number;
  defectAllowancePct: number;
  warranty?: { workmanship: number; systems: number; structural: number };
  /** Unit types that have a plan image (typeId to when it was added). */
  plans: Record<string, string>;
  /** Daily crew musters drive labour on the bill check (on unless turned off). */
  crewMusters: boolean;
  /** The property book's pages in Confluence (empty until a Jira admin writes it). */
  book: BookPage[];
  /** The demo was put away by this property: Settings offers to bring it back. */
  demoParked: boolean;
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'x';
const TRADE_LABEL = TRADE_NAMES;

export class PropertySetup {
  /** Publishes the units for the phone app (HandoverService.publishUnits), when the project exists. */
  publish?: () => Promise<unknown>;
  constructor(private deps: Deps) {}

  private get store() {
    return this.deps.store;
  }

  private async admin(caller: Caller): Promise<Result<never> | null> {
    if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
    if (!(await this.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'Only a Jira admin can change the property setup.');
    return null;
  }

  private async safe<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await fn();
    } catch (e) {
      return internalFail(e);
    }
  }

  async summary(caller: Caller): Promise<Result<PropertySummary>> {
    return this.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const [s, units, wos, procs] = await Promise.all([this.store.getSettings(), this.store.listUnits(), this.store.listWorkOrders(), this.store.listProcedureCache()]);
      // Crew phones are who may record by WhatsApp: only an admin (who sets them) reads them back.
      const admin = await this.deps.jira.isAdmin(caller.accountId).catch(() => false);
      return ok({
        property: s.property,
        units: units.filter((u) => u.typeId !== 'common').length,
        rooms: units.reduce((n, u) => n + u.rooms.length, 0),
        contractors: contractorsOf(wos).map(({ crew, ...c }) => (admin && crew ? { ...c, crew } : c)),
        owners: units.filter((u) => u.ownerEmail).length,
        procedures: procs.map((p) => ({ title: p.title, url: p.url })),
        rulesPack: s.rulesPack,
        serviceTargetDays: s.serviceTargetDays ?? 30,
        defectAllowancePct: s.defectAllowancePct ?? DEFAULT_DEFECT_ALLOWANCE_PCT,
        ...(s.warranty ? { warranty: s.warranty } : {}),
        plans: Object.fromEntries(Object.entries(s.plans ?? {}).map(([t, r]) => [t, r.at])),
        crewMusters: s.crewMusters !== false,
        book: s.book?.pages ?? [],
        demoParked: !!s.parkedDemo,
      });
    });
  }

  /**
   * Creates (or replaces) the property from a few numbers or a unit list. Refuses when a punch item that is not demo
   * data sits on a unit that would disappear. Demo items are forgotten (their Jira issues stay).
   */
  async createProperty(caller: Caller, p: { spec?: PropertySpec; csv?: string; name?: string; handoverDate?: string; usedDraft?: boolean }): Promise<Result<{ units: number; rooms: number; common: number; removedDemoItems: number; layouts: Layout[] }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const built = p?.csv ? parseUnitCsv(String(p.name ?? ''), p.csv) : buildProperty(p?.spec as PropertySpec);
      if (!built.ok) return fail('VALIDATION', built.error);
      if (p.handoverDate && !isDate(p.handoverDate)) return fail('VALIDATION', 'Handover date must be a date.');
      const hd = p.handoverDate ? `${p.handoverDate}T00:00:00.000Z` : undefined;
      const units: Unit[] = [...commonAreas(built.property), ...built.units.map((u) => (hd && !u.handoverDate ? { ...u, handoverDate: hd } : u))];
      const ids = new Set(units.map((u) => u.unitId));
      const [s, oldUnits, snags] = await Promise.all([this.store.getSettings(), this.store.listUnits(), this.store.listSnags()]);
      const demo = new Set(s.seedKeys ?? []);
      const orphans = snags.filter((x) => !ids.has(x.unitId));
      // Anything on the demo tower is demo play (a judge's test items too); only a real property's items are protected.
      const real = s.property ? orphans.filter((x) => !demo.has(x.issueKey)) : [];
      if (real.length) return fail('CONFLICT', `${real.length} punch items are on units that are not in the new property (for example ${real[0].issueKey}). Close them first.`);
      for (const x of orphans) await this.store.removeSnag(x.issueKey);
      // Contractor scopes that name buildings that no longer exist are dropped; "whole property" scopes stay.
      const bIds = new Set(built.property.buildings.map((b) => b.id));
      const oldWos = await this.store.listWorkOrders();
      // Replacing the demo (no property yet) drops the demo's contractors; a real property keeps its own.
      await this.store.deleteWorkOrders(oldWos.filter((w) => !s.property || (w.tower !== '*' && !bIds.has(w.tower))).map((w) => w.woId));
      // Plan images belong to the unit types they were added for; a new property starts without them. A drawing's
      // draft is spent once a person has used it.
      // The demo's pinned site rules pages and their flags go with it, as the demo Materials policy does.
      const legal = await this.store.getLegal();
      if (legal.pins.some((x) => x.seeded)) {
        const demoRules = new Set(legal.pins.filter((x) => x.seeded).flatMap((x) => x.rules.map((r) => r.id)));
        await this.store.putLegal({ ...legal, pins: legal.pins.filter((x) => !x.seeded), flags: legal.flags.filter((f) => !demoRules.has(f.ruleId)) });
      }
      await this.store.putSettings({ ...s, ...((await this.store.getMaterialsPolicy())?.seeded ? { materialsPolicy: undefined } : {}), ...(s.book?.demo ? { book: undefined } : {}), property: built.property, plans: undefined, doorCodes: undefined, ...(p.usedDraft ? { layoutDraft: undefined } : {}), seededAt: undefined, wowIssueKey: undefined, seedKeys: undefined, parkedDemo: s.seedKeys ? { seedKeys: s.seedKeys, wowIssueKey: s.wowIssueKey, spaceKey: s.spaceKey } : s.parkedDemo });
      await this.store.deleteUnits(oldUnits.filter((u) => !ids.has(u.unitId)).map((u) => u.unitId));
      await this.store.putUnits(units);
      if (s.projectKey) await this.publish?.().catch(() => undefined);
      const common = units.filter((u) => u.typeId === 'common').reduce((n, u) => n + u.rooms.length, 0);
      return ok({ units: built.units.length, rooms: built.units.reduce((n, u) => n + u.rooms.length, 0), common, removedDemoItems: orphans.length, layouts: built.property.layouts });
    });
  }

  async saveContractor(caller: Caller, c: Contractor, previousCompany?: string): Promise<Result<{ contractors: Contractor[]; invited?: number }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const company = String(c?.company ?? '').trim().slice(0, 60);
      if (!company) return fail('VALIDATION', 'Company name is needed.');
      const trades = [...new Set((c.trades ?? []).filter((t) => DISCIPLINES.includes(t as Discipline)))];
      if (!trades.length) return fail('VALIDATION', 'Pick at least one trade.');
      const emails = [...new Set((c.emails ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
      if (emails.some((e) => !EMAIL.test(e))) return fail('VALIDATION', 'One of the emails is not an email.');
      const typedCrew = (Array.isArray(c.crew) ? c.crew : []).slice(0, 20);
      if (typedCrew.some((m) => String(m?.phone ?? '').trim() && !hasCountryCode(m?.phone))) return fail('VALIDATION', COUNTRY_CODE_MESSAGE);
      const crew = typedCrew.map((m) => ({ name: String(m?.name ?? '').trim().slice(0, 60), phone: normalisePhone(m?.phone) }));
      if (crew.some((m) => !m.phone)) return fail('VALIDATION', 'One of the crew phones is not a phone number. Use the full number with the country code, for example +1 555 555 0100.');
      const units = await this.store.listUnits();
      const area = c.area ?? { kind: 'all' };
      let scope: Pick<WorkOrder, 'tower' | 'floorFrom' | 'floorTo' | 'units'>;
      if (area.kind === 'floors') {
        const from = Math.floor(Number(area.from));
        const to = Math.floor(Number(area.to));
        if (!units.some((u) => u.tower === area.building) || !(from <= to)) return fail('VALIDATION', 'Pick a building and a floor range.');
        scope = { tower: area.building, floorFrom: from, floorTo: to };
      } else if (area.kind === 'units') {
        const known = new Set(units.map((u) => u.unitId));
        const list = [...new Set(area.units ?? [])].filter((u) => known.has(u));
        if (!list.length) return fail('VALIDATION', 'Pick at least one unit.');
        scope = { tower: '*', floorFrom: -99, floorTo: 999, units: list };
      } else scope = { tower: '*', floorFrom: -99, floorTo: 999 };
      const all = await this.store.listWorkOrders();
      const replaced = all.filter((w) => w.contractorName === (previousCompany || company));
      await this.store.deleteWorkOrders(replaced.map((w) => w.woId));
      const phone = String(c.phone ?? '').trim().slice(0, 30);
      const invited = await this.invite(emails, company);
      await this.store.putWorkOrders(
        trades.map((t) => {
          // Editing a contractor keeps the rates and the BOQ an approver entered for that trade.
          const was = replaced.find((w) => w.discipline === t);
          const rates = { ...(was?.labourRate !== undefined ? { labourRate: was.labourRate } : {}), ...(was?.materialRates?.length ? { materialRates: was.materialRates } : {}), ...(was?.boq?.length ? { boq: was.boq } : {}), ...(was?.boqTolerance !== undefined ? { boqTolerance: was.boqTolerance } : {}), ...(was?.retentionPct !== undefined ? { retentionPct: was.retentionPct } : {}), ...(was?.roster?.length ? { roster: was.roster } : {}), ...(was?.materialsBy ? { materialsBy: was.materialsBy } : {}) };
          return { woId: `C-${slug(company)}-${t}`, contractorName: company, trade: TRADE_LABEL[t] ?? t, discipline: t, ...scope, ...(emails.length ? { email: emails.join(',') } : {}), ...(phone ? { phone } : {}), ...(crew.length ? { crew: crew as { name: string; phone: string }[] } : {}), ...rates };
        }),
      );
      return ok({ contractors: contractorsOf(await this.store.listWorkOrders()), invited });
    });
  }

  /**
   * Portal access, no Jira licence: each email becomes a customer of the portal. Crew are mapped to their company, so
   * the server knows whose repair requests they may record steps on. No portal: nothing to do.
   */
  private async invite(emails: string[], company?: string): Promise<number> {
    const s = await this.store.getSettings();
    if (!s.portal || !emails.length) return 0;
    const map = { ...(s.portalCompanyMap ?? {}) };
    let n = 0;
    for (const e of emails) {
      const id = await this.deps.jira.ensurePortalCustomer(s.portal.serviceDeskId, e).catch(() => undefined);
      if (!id) continue;
      n++;
      if (company) map[id] = company;
    }
    if (company) await this.store.putSettings({ ...(await this.store.getSettings()), portalCompanyMap: map });
    return n;
  }

  async deleteContractor(caller: Caller, p: { company: string }): Promise<Result<{ contractors: Contractor[] }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const all = await this.store.listWorkOrders();
      const mine = all.filter((w) => w.contractorName === p?.company);
      const open = (await this.store.listSnags()).filter((s) => mine.some((w) => w.woId === s.woId) && !['closed', 'signed', 'no_defect'].includes(s.state));
      if (open.length) return fail('CONFLICT', `${p.company} has ${open.length} open punch items. Move them to another contractor first.`);
      await this.store.deleteWorkOrders(mine.map((w) => w.woId));
      return ok({ contractors: contractorsOf(await this.store.listWorkOrders()) });
    });
  }

  /** Owners and handover dates for units, from Settings or a list. Emails are only used for the owner portal. */
  async saveOwners(caller: Caller, p: { owners: { unitId: string; email?: string; handoverDate?: string }[] }): Promise<Result<{ owners: number; invited: number }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const changed: Unit[] = [];
      for (const o of (p?.owners ?? []).slice(0, 2000)) {
        const u = await this.store.getUnit(String(o.unitId));
        if (!u) return fail('VALIDATION', `Unknown unit ${o.unitId}.`);
        const email = String(o.email ?? '').trim().toLowerCase();
        if (email && !EMAIL.test(email)) return fail('VALIDATION', `${email} is not an email.`);
        if (o.handoverDate && !isDate(o.handoverDate)) return fail('VALIDATION', `Handover date for ${u.flat} must be a date.`);
        changed.push({ ...u, ...(email ? { ownerEmail: email } : { ownerEmail: undefined }), ...(o.handoverDate ? { handoverDate: `${o.handoverDate}T00:00:00.000Z` } : {}) });
      }
      await this.store.putUnits(changed);
      const invited = await this.invite(changed.map((u) => u.ownerEmail).filter((e): e is string => !!e));
      return ok({ owners: (await this.store.listUnits()).filter((u) => u.ownerEmail).length, invited });
    });
  }

  /**
   * Start over: SmartSnagFix forgets the property, its units, contractors and punch items (the Jira issues and
   * Confluence pages stay). Admin only; the UI asks the admin to type the property's name first.
   */
  async clearProperty(caller: Caller, p: { confirmName: string }): Promise<Result<{ removed: number }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      const name = s.property?.name ?? 'Skyline';
      if (String(p?.confirmName ?? '').trim() !== name) return fail('VALIDATION', `Type "${name}" to confirm.`);
      const [units, wos, snags] = await Promise.all([this.store.listUnits(), this.store.listWorkOrders(), this.store.listSnags()]);
      for (const x of snags) await this.store.removeSnag(x.issueKey);
      await this.store.deleteWorkOrders(wos.map((w) => w.woId));
      await this.store.deleteUnits(units.map((u) => u.unitId));
      await this.store.putSettings({ ...s, property: undefined, plans: undefined, doorCodes: undefined, seededAt: undefined, wowIssueKey: undefined, seedKeys: undefined, parkedDemo: s.seedKeys ? { seedKeys: s.seedKeys, wowIssueKey: s.wowIssueKey, spaceKey: s.spaceKey } : s.parkedDemo });
      return ok({ removed: snags.length });
    });
  }

  /**
   * Rovo read a floor plan and proposes unit types with their rooms. Only a draft is kept: nothing about the property
   * changes until a person presses "Use these" in setup and then Create. The caller comes from the action's context.
   */
  async proposeLayouts(caller: Caller, p: { types: unknown; notes?: unknown }): Promise<Result<{ draft: LayoutDraft; next: string }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const parsed = parseLayoutTypes(p?.types);
      if (!parsed.ok) return fail('VALIDATION', parsed.error);
      const notes = cleanNotes(p?.notes);
      const draft: LayoutDraft = { types: parsed.types, ...(notes ? { notes } : {}), proposedAt: this.now(), proposedBy: caller.accountId };
      await this.store.putSettings({ ...(await this.store.getSettings()), layoutDraft: draft });
      return ok({ draft, next: 'Saved as a draft. Nothing changed yet. Open SmartSnagFix setup and press "Use these" to check the rooms, then Create.' });
    });
  }

  async getLayoutDraft(caller: Caller): Promise<Result<LayoutDraft | null>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      return ok((await this.store.getSettings()).layoutDraft ?? null);
    });
  }

  async clearLayoutDraft(caller: Caller): Promise<Result<{ cleared: true }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      await this.store.putSettings({ ...(await this.store.getSettings()), layoutDraft: undefined });
      return ok({ cleared: true as const });
    });
  }

  /** A unit type's plan image (PNG or JPEG, downscaled in the browser), the screen the walk pins punch items on. */
  async savePlanImage(caller: Caller, p: { typeId: string; dataUrl: string }): Promise<Result<{ typeId: string; plan: PlanImageRef }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      const typeId = String(p?.typeId ?? '');
      if (!s.property?.layouts.some((l) => l.id === typeId)) return fail('VALIDATION', 'Pick a unit type of your property.');
      const dataUrl = String(p?.dataUrl ?? '');
      if (dataUrl.length > PLAN_MAX_CHARS) return fail('VALIDATION', 'The plan image is too large. Try a smaller image.');
      if (!isPlanImage(dataUrl)) return fail('VALIDATION', 'The plan must be a PNG or JPEG image. For a PDF, export page 1 as an image first.');
      const sha = await photoSha(dataUrl);
      if (!sha) return fail('VALIDATION', 'The plan image could not be read.');
      const key = `plan/${typeId}/${sha.slice(0, 16)}`;
      const plan: PlanImageRef = { key, chunks: await putPlanImage(this.store, key, dataUrl), at: this.now() };
      const cur = await this.store.getSettings();
      await this.store.putSettings({ ...cur, plans: { ...(cur.plans ?? {}), [typeId]: plan } });
      return ok({ typeId, plan });
    });
  }

  async removePlanImage(caller: Caller, p: { typeId: string }): Promise<Result<{ typeId: string }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      const plans = { ...(s.plans ?? {}) };
      delete plans[String(p?.typeId ?? '')];
      await this.store.putSettings({ ...s, plans });
      return ok({ typeId: String(p?.typeId ?? '') });
    });
  }

  private now() {
    return this.deps.now?.() ?? new Date().toISOString();
  }

  /** Writes the starter procedures into the property's Confluence space (once; existing pages are kept as they are). */
  async createStarterProcedures(caller: Caller): Promise<Result<{ created: number; kept: number; pages: { title: string; url: string }[] }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
      // The company's own procedures win: starters only go into a space that has none yet.
      const own = (await this.deps.confluence.listProcedurePages(s.spaceKey).catch(() => [])).filter((pg) => !pg.title.startsWith('Starter '));
      if (own.length) return ok({ created: 0, kept: own.length, pages: own.map((pg) => ({ title: pg.title, url: pg.url })) });
      const pages: { title: string; url: string }[] = [];
      let created = 0;
      for (const def of STARTER_PROCEDURES) {
        const body = renderProcedurePage(def);
        const existing = await this.deps.confluence.findPageByTitle(s.spaceKey, def.title);
        let meta = existing ? { pageId: existing.pageId, url: existing.url, version: (await this.deps.confluence.getPage(existing.pageId))?.version ?? 1 } : undefined;
        if (!meta) {
          const res = await this.deps.confluence.createPage(s.spaceKey, def.title, body, PROCEDURE_LABEL);
          if ('conflict' in res) continue;
          meta = { pageId: res.pageId, url: res.url, version: 1 };
          created++;
        }
        const page = existing ? await this.deps.confluence.getPage(meta.pageId) : undefined;
        const parsed = parseProcedurePage(page?.body ?? body, { pageId: meta.pageId, title: def.title, version: meta.version, url: meta.url });
        if (parsed.ok) await this.store.putProcedureCache(parsed.procedure);
        pages.push({ title: def.title, url: meta.url });
      }
      return ok({ created, kept: pages.length - created, pages });
    });
  }
}

/** Contractor scopes grouped by company, as the setup screens show them. */
export function contractorsOf(wos: WorkOrder[]): Contractor[] {
  const by = new Map<string, WorkOrder[]>();
  for (const w of wos) by.set(w.contractorName, [...(by.get(w.contractorName) ?? []), w]);
  return [...by].map(([company, list]) => {
    const w = list[0];
    const area: ContractorArea = w.units?.length ? { kind: 'units', units: w.units } : w.tower === '*' ? { kind: 'all' } : { kind: 'floors', building: w.tower, from: Math.min(...list.map((x) => x.floorFrom)), to: Math.max(...list.map((x) => x.floorTo)) };
    return { company, trades: [...new Set(list.map((x) => String(x.discipline)))], area, emails: (w.email ?? '').split(',').filter(Boolean), ...(w.phone ? { phone: w.phone } : {}), ...(w.crew?.length ? { crew: w.crew } : {}) };
  });
}
