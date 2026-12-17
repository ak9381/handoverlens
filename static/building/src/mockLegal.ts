// Mock mode only: the legal desk's calls (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 4 Interfaces),
// answered in the browser on the pure core check so every legal screen works with ?mock before the server desk lands.
// shortcut: no audit rows and no stale-pin job here; delete this file once LegalDesk is in the service (its names win).
import { parse } from 'node-html-parser';
import type { FakeConfluence, MemoryStore } from '@app/service/memory';
import type { Viewer } from '@app/service/service';
import type { Result } from '@app/core/types';
import { ackProblem, checkSetting, checkStep, citeOf, legalRules, openHolds, reasonOf } from '@app/core/legal';
import { LEGAL_LABEL, type Finding, type FlagView, type LegalFlag, type LegalRule, type LegalState, type PinView, type PinnedRules, type RatesLegal } from '@app/core/legalTypes';
import { LEGAL_LABEL_TAG, parseSiteRulesPage, renderSiteRulesPage, starterSiteRules, type SiteRulesDraft } from '@app/core/legalPage';
import { DEMO_HOA, DEMO_HOA_TITLE, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE } from '@app/seed/legalPages';
import { SEED_NAMES } from '@app/seed/demodev';
import { parseProcedurePage } from '@app/core/procedure';
import { personOf } from '@app/core/sod';
import { TOWER } from '@app/core/layout';

type Svc = Record<string, (...a: any[]) => Promise<any>>;
type Drafts = { pageId: string; kind: SiteRulesDraft['kind']; by: string; at: string }[];
const KEY = 'legal';
const DRAFTS = 'legal-drafts';
const WHO = 'Megan Shaw or a Jira admin';
const NAMES: Record<string, string> = { ...SEED_NAMES, 'dana-lee': 'Dana Lee', 'confluence-edit': 'A Confluence edit', u9: 'Omar Diaz' };
const KIND_TITLE: Record<SiteRulesDraft['kind'], string> = { hoa: 'HOA rules', subcontract: 'subcontract terms', owner: 'owner rules' };
const fail = (code: string, message: string, details?: unknown): Result<never> => ({ ok: false, error: { code, message, ...(details ? { details } : {}) } } as Result<never>);

export function mockLegal(h: { svc: Svc; store: MemoryStore; confluence: FakeConfluence; me: { accountId: string }; now: () => string; isAdmin: () => Promise<boolean> }) {
  const { svc, store, confluence, me, now } = h;
  const state = async () => (await store.getMeta<LegalState>(KEY)) ?? { pins: [], flags: [] };
  const put = (s: LegalState) => store.putMeta(KEY, s);
  const viewer = () => svc.viewer(me) as Promise<Viewer | undefined>;
  const settings = () => store.getSettings();
  const rules = async (s?: LegalState) => legalRules(await (svc as any).rulesOf(await settings()), (s ?? (await state())).pins);
  const stories = async () => (await settings()).property?.buildings?.[0]?.floors ?? TOWER.floors;
  const nameOf = (a: string) => (NAMES[a] ?? (personOf(a) === me.accountId ? `You (${a.split(':')[1] ?? 'admin'})` : a)).replace(/ \((approver|qa|contractor|witness)\)$/, '');
  const staff = (v?: Viewer) => !!v && v.persona === 'developer';
  const acker = async (v?: Viewer) => staff(v) && (v!.role === 'approver' || (await h.isAdmin()));
  const view = async (f: LegalFlag, v?: Viewer): Promise<FlagView> => ({
    ...f, byName: nameOf(f.by), ...(f.ack ? { ackName: nameOf(f.ack.by) } : {}), who: WHO,
    canAck: !f.ack && !f.closed && (await acker(v)) && ((f.by !== v!.actorId && f.author !== v!.actorId) || v!.demoMode),
  });
  const views = async (fs: LegalFlag[], v?: Viewer) => Promise.all(fs.map((f) => view(f, v)));
  const pagePin = (title: string, pageId: string, version: number, url: string, kind: PinnedRules['kind'], rs: Omit<LegalRule, 'page'>[], by: string): PinnedRules => ({
    pageId, url, title, version, kind, by, at: now(), seeded: true,
    rules: rs.map((r) => ({ ...r, id: `site-${pageId}-${r.id.slice(5)}`, source: title, page: { pageId, title, version, clause: r.id.slice(5), url } })),
  });

  /** The demo's two pinned pages and its one acknowledged flag (WO-121 at 5%), once per mock store. */
  async function seed() {
    if (await store.getMeta(KEY)) return;
    const s = await settings();
    if (!s.spaceKey || !(await store.listWorkOrders()).length) return;
    const pins: PinnedRules[] = [];
    for (const [title, d] of [[DEMO_HOA_TITLE, DEMO_HOA], [DEMO_SUBCONTRACT_TITLE, DEMO_SUBCONTRACT]] as const) {
      const made = await confluence.createPage(s.spaceKey, title, renderSiteRulesPage(d, 'Pinned', 'Fictional DemoDev page for the demo.'), LEGAL_LABEL_TAG);
      const pg = 'conflict' in made ? await confluence.findPageByTitle(s.spaceKey, title) : made;
      const parsed = parseSiteRulesPage(renderSiteRulesPage(d, 'Pinned', ''));
      if (pg && parsed.ok) pins.push(pagePin(title, pg.pageId, 1, pg.url, d.kind, parsed.rules, 'demo:meera:approver'));
    }
    const wos = await store.listWorkOrders();
    const w121 = wos.find((w) => w.woId === 'WO-121');
    const flags: LegalFlag[] = [];
    const clause = pins.flatMap((p) => p.rules).find((r) => r.target.kind === 'setting' && r.target.key === 'retainagePct');
    if (w121 && clause) {
      await store.putWorkOrders([{ ...w121, retentionPct: 5 }]);
      const f = checkSetting('retainagePct', 5, [clause], { from: 10 })[0];
      flags.push({
        id: 'fl-wo121', ruleId: clause.id, cite: f.cite, url: clause.page?.url, scope: { kind: 'wo', woId: 'WO-121' }, key: `wo:WO-121:retainagePct:${clause.id}`,
        from: 10, to: 5, line: f.line, gate: f.gate, reason: 'VoltLine posted a performance bond for the rest of the work.', by: 'demo:meera:approver', at: now(),
        ack: { by: 'dana-lee', at: now(), reason: 'The bond covers the gap. Checked with the owner in writing.' },
      });
    }
    await put({ pins, flags });
  }

  /** ?legaledit=MS-WP-03:7:10 min: that step's hold is edited on its Confluence page, as a person would, then read back. */
  async function edit(spec: string) {
    const m = /^([A-Za-z0-9-]+):(\d+):(.+)$/.exec(spec);
    if (!m) return;
    const [, procedureId, no, period] = m;
    const page = [...confluence.pages.values()].find((p) => p.label === 'punchwalk-procedure' && parseProcedurePage(p.body, p).ok && (parseProcedurePage(p.body, p) as { procedure: { procedureId: string } }).procedure.procedureId === procedureId);
    if (!page) return;
    const root = parse(page.body);
    const row = root.querySelectorAll('table')[1]?.querySelectorAll('tr').find((tr) => tr.querySelector('td')?.text.trim() === no);
    const before = (parseProcedurePage(page.body, page) as { procedure: { steps: { stepNo: number; limit?: { period?: string } }[] } }).procedure.steps.find((x) => x.stepNo === Number(no))?.limit?.period;
    if (!row || !before || before === period) return;
    row.set_content(row.innerHTML.replace(before, period));
    await confluence.updatePage(page.pageId, page.title, root.toString());
    Object.assign(confluence.pages.get(page.pageId)!, { versionBy: 'u9' });
    const fresh = confluence.pages.get(page.pageId)!;
    const parsed = parseProcedurePage(fresh.body, fresh);
    if (!parsed.ok) return;
    const s = await state();
    const step = parsed.procedure.steps.find((x) => x.stepNo === Number(no))!;
    for (const f of checkStep(step, procedureId, await rules(s)).filter((x) => x.status === 'deviates')) {
      const key = `proc:${procedureId}#${no}:${f.rule.id}`;
      if (s.flags.some((x) => x.key === key && !x.closed)) continue;
      s.flags.push({ id: `fl-${Date.now().toString(36)}${s.flags.length}`, ruleId: f.rule.id, cite: f.cite, url: f.rule.url ?? f.rule.page?.url, scope: { kind: 'procedure', procedureId, stepNo: Number(no), version: fresh.version }, key, from: before, to: period, line: f.line, gate: f.gate, by: 'confluence-edit', author: 'u9', at: now() });
    }
    await put(s);
  }

  const raise = (f: Finding, woId: string, from: number | undefined, to: number, reason: string, by: string): LegalFlag => ({
    id: `fl-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ruleId: f.rule.id, cite: f.cite, url: f.rule.url ?? f.rule.page?.url, scope: { kind: 'wo', woId },
    key: `wo:${woId}:retainagePct:${f.rule.id}`, ...(from !== undefined ? { from } : {}), to, line: f.line, gate: f.gate, reason, by, at: now(),
  });
  const heldWords = async (woId: string, what: string) => {
    const f = openHolds(await state(), { kind: 'wo', woId })[0];
    return f ? fail('GATE_BLOCKED', `Can't ${what} on ${woId}: ${f.line} ${WHO} can acknowledge.`, { legal: [f.id] }) : null;
  };
  /** The plan's procedure steps held by an open must flag raised at or before the version the plan pinned. */
  const closeHold = async (issueKey: string) => {
    const c = await (svc as any).loadChain(String(issueKey ?? '').toUpperCase());
    const proc = c?.procedure;
    if (!proc || !c.plan) return null;
    const s = await state();
    const f = proc.steps.flatMap((st: { stepNo: number }) => openHolds(s, { kind: 'procedure', procedureId: proc.procedureId, stepNo: st.stepNo, version: Number(c.plan.pageVersion) || proc.version }))[0];
    return f ? `Can't close ${c.snag.issueKey}: ${f.line} ${WHO} can acknowledge.` : null;
  };
  const pinView = async (p: PinnedRules | (Drafts[number] & { draft: true })): Promise<PinView | null> => {
    const page = confluence.pages.get(p.pageId);
    if ('draft' in p) {
      if (!page) return null;
      const parsed = parseSiteRulesPage(page.body);
      return { pageId: p.pageId, url: page.url, title: page.title, version: page.version, kind: p.kind, at: '', byName: nameOf(p.by), rules: parsed.ok ? parsed.rules.length : 0, problems: parsed.ok ? parsed.problems : [parsed.error] };
    }
    const { rules: rs, by, ...rest } = p;
    // shortcut: stale is read here on every getLegal; the server marks it once a day (checkPins).
    const stale = !page ? { at: now() } : page.version > p.version ? { version: page.version, at: now() } : undefined;
    return { ...rest, ...(stale ? { stale } : {}), byName: nameOf(by), rules: rs.length, problems: [] };
  };

  const wrap = {
    getHome: async (p: any) => {
      const [r, v] = await Promise.all([svc.getHome(me, p ?? {}), viewer()]);
      if (!r.ok || !staff(v)) return r;
      return { ...r, data: { ...r.data, legal: { flags: await views((await state()).flags.filter((f) => !f.closed), v) } } };
    },
    panel: async (r: any) => {
      const v = await viewer();
      const c = r.ok && r.data.chain?.ok ? r.data.chain.data : undefined;
      if (!c || !v || v.persona === 'tenant') return r;
      const s = await state();
      const rs = await rules(s);
      const proc = c.procedure;
      const steps = Object.fromEntries(c.stages.filter((x: any) => x.step && proc).map((x: any) => [x.seq, checkStep(x.step, proc.procedureId, rs, v.persona === 'contractor' ? 'contractor' : undefined)]));
      const pinned = Number(c.plan?.pageVersion) || proc?.version;
      const flags = v.persona === 'contractor' || !proc ? [] : await views(s.flags.filter((f) => f.scope.kind === 'procedure' && f.scope.procedureId === proc.procedureId && f.scope.version <= pinned && !f.closed), v);
      return { ...r, data: { ...r.data, legal: { steps, flags } } };
    },
    portalView: async (p: any) => {
      const r = await svc.portalView(me, p ?? {});
      if (!r.ok || !r.data.next) return r;
      const c = await (svc as any).loadChain(r.data.issueKey);
      const step = c?.procedure?.steps.find((x: { stepNo: number }) => x.stepNo === r.data.next.seq);
      const legal = step ? checkStep(step, c.procedure.procedureId, await rules(), 'contractor') : [];
      return { ...r, data: { ...r.data, next: { ...r.data.next, legal } } };
    },
    getRates: async () => {
      const [r, v] = await Promise.all([svc.getRates(me), viewer()]);
      if (!r.ok || !staff(v)) return r;
      const s = await state();
      const legal: RatesLegal = { rules: await rules(s), flags: await views(s.flags.filter((f) => f.scope.kind === 'wo' && !f.closed), v), stories: await stories() };
      return { ...r, data: { ...r.data, legal } };
    },
    saveRates: async (p: any) => {
      const v = await viewer();
      const wo = (await store.listWorkOrders()).find((w) => w.woId === String(p?.woId ?? ''));
      const raw = p?.retentionPct;
      const def = (await (svc as any).rulesOf(await settings())).retainage?.pct as number | undefined;
      const to = raw === '' || raw === null || raw === undefined ? def : Number(raw);
      const from = wo?.retentionPct ?? def;
      if (!wo || !staff(v) || to === undefined || !Number.isFinite(to) || to === from) return svc.saveRates(me, p);
      const s = await state();
      const found = checkSetting('retainagePct', to, await rules(s), { stories: await stories(), from });
      const off = found.filter((f) => f.status === 'deviates');
      const reason = reasonOf(p?.reason);
      if (off.length && !reason) return fail('VALIDATION', `${off[0].line} Give a reason of 10 to 300 characters to save it.`, { legal: found, needsReason: true });
      const r = await svc.saveRates(me, p);
      if (!r.ok) return r;
      const mine = (f: LegalFlag) => f.scope.kind === 'wo' && f.scope.woId === wo.woId && f.key.startsWith(`wo:${wo.woId}:retainagePct:`) && !f.closed;
      for (const f of s.flags.filter(mine)) if (!off.some((o) => f.key.endsWith(`:${o.rule.id}`))) f.closed = { at: now(), why: 'restored' };
      for (const o of off) if (!s.flags.some((f) => mine(f) && f.key.endsWith(`:${o.rule.id}`))) s.flags.push(raise(o, wo.woId, from, to, reason!, v!.actorId));
      await put(s);
      return r;
    },
    releaseRetainage: async (p: any) => (await heldWords(String(p?.woId ?? ''), 'release retainage')) ?? svc.releaseRetainage(me, p),
    certifyRunningBill: async (p: any) => (await heldWords(String(p?.woId ?? ''), 'certify this pay app')) ?? svc.certifyRunningBill(me, p),
    signAndClose: async (p: any) => {
      const held = await closeHold(p?.issueKey);
      return held ? fail('GATE_BLOCKED', held) : svc.signAndClose(me, p);
    },
    validateClose: async (k: string) => {
      const held = await closeHold(k);
      return held ? { result: false, errorMessage: held } : svc.validateClose(k);
    },
    legalAcknowledge: async (p: any) => {
      const v = await viewer();
      if (!(await acker(v))) return fail('FORBIDDEN_ROLE', `${WHO} can acknowledge a flag.`);
      const s = await state();
      const f = s.flags.find((x) => x.id === String(p?.flagId ?? ''));
      if (!f) return fail('NOT_FOUND', 'That flag is gone. Read the tower again.');
      const why = ackProblem(f, v!.actorId, p?.reason);
      const self = why && (f.by === v!.actorId || f.author === v!.actorId);
      if (why && !(self && v!.demoMode && p?.demoOverride === true)) {
        return self ? fail('SOD_VIOLATION', why, v!.demoMode && !v!.ownProperty ? { demoOverride: true } : undefined) : fail('VALIDATION', why);
      }
      const reason = reasonOf(p?.reason);
      if (!reason) return fail('VALIDATION', 'Give a reason of 10 to 300 characters.');
      f.ack = { by: v!.actorId, at: now(), reason };
      await put(s);
      return { ok: true, data: await view(f, v) };
    },
    getLegal: async () => {
      const v = await viewer();
      if (!staff(v)) return fail('FORBIDDEN_ROLE', 'Legal flags are for the builder team.');
      const s = await state();
      const drafts = ((await store.getMeta<Drafts>(DRAFTS)) ?? []).filter((d) => !s.pins.some((p) => p.pageId === d.pageId)).map((d) => ({ ...d, draft: true as const }));
      const pins = (await Promise.all([...s.pins, ...drafts].map(pinView))).filter((x): x is PinView => !!x);
      return { ok: true, data: { rules: await rules(s), flags: await views(s.flags, v), pins, label: LEGAL_LABEL } };
    },
    draftSiteRules: async (p: any) => {
      const v = await viewer();
      if (!staff(v)) return fail('FORBIDDEN_ROLE', 'The builder team drafts site rules.');
      const kind = (['hoa', 'subcontract', 'owner'] as const).find((k) => k === p?.kind);
      if (!kind) return fail('VALIDATION', 'Pick HOA rules, a subcontract or the owner rules.');
      const space = (await settings()).spaceKey ?? 'DD';
      const title = `DemoDev ${KIND_TITLE[kind]} draft`;
      const made = await confluence.createPage(space, title, renderSiteRulesPage(starterSiteRules(kind), 'Draft', 'Fill in the table, then ask a second person to pin it.'), LEGAL_LABEL_TAG);
      const pg = 'conflict' in made ? await confluence.findPageByTitle(space, title) : made;
      if (!pg) return fail('INTERNAL', 'The page was not made in Confluence. Try again.');
      const drafts = ((await store.getMeta<Drafts>(DRAFTS)) ?? []).filter((d) => d.pageId !== pg.pageId);
      await store.putMeta(DRAFTS, [...drafts, { pageId: pg.pageId, kind, by: v!.actorId, at: now() }]);
      const parsed = parseSiteRulesPage(confluence.pages.get(pg.pageId)!.body);
      return { ok: true, data: { pageId: pg.pageId, url: pg.url, title, problems: parsed.ok ? parsed.problems : [parsed.error] } };
    },
    pinSiteRules: async (p: any) => {
      const v = await viewer();
      if (!(await acker(v))) return fail('FORBIDDEN_ROLE', `${WHO} pins a site rules page.`);
      const page = confluence.pages.get(String(p?.pageId ?? ''));
      if (!page || page.label !== LEGAL_LABEL_TAG) return fail('VALIDATION', 'That page is not a site rules page in the procedures space.');
      const parsed = parseSiteRulesPage(page.body);
      if (!parsed.ok) return fail('VALIDATION', `The page cannot be read: ${parsed.error}.`);
      if (parsed.problems.length) return fail('VALIDATION', `Fix these rows first: ${parsed.problems.join('; ')}.`, { problems: parsed.problems });
      const s = await state();
      const old = s.pins.find((x) => x.pageId === page.pageId);
      const drafter = ((await store.getMeta<Drafts>(DRAFTS)) ?? []).find((d) => d.pageId === page.pageId)?.by ?? old?.by;
      if (drafter && personOf(drafter) === personOf(v!.actorId) && !(v!.demoMode && p?.demoOverride === true)) {
        return fail('SOD_VIOLATION', 'You drafted this page. A second person pins it.', v!.demoMode && !v!.ownProperty ? { demoOverride: true } : undefined);
      }
      const pin = pagePin(page.title, page.pageId, page.version, page.url, parsed.kind, parsed.rules, v!.actorId);
      pin.seeded = undefined;
      // A clause the new version no longer has closes its open flags; history stays.
      for (const f of s.flags) if (!f.closed && old?.rules.some((r) => r.id === f.ruleId) && !pin.rules.some((r) => r.id === f.ruleId)) f.closed = { at: now(), why: 'rule_changed' };
      s.pins = [...s.pins.filter((x) => x.pageId !== page.pageId), pin];
      await put(s);
      return { ok: true, data: await pinView(pin) };
    },
    writeLegalRegister: async () => {
      const v = await viewer();
      if (!(await acker(v))) return fail('FORBIDDEN_ROLE', `${WHO} writes the legal register.`);
      const s = await state();
      const space = (await settings()).spaceKey ?? 'DD';
      const title = 'DemoDev legal register';
      const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const body = `<p>${LEGAL_LABEL}</p><ul>${(await rules(s)).map((r) => `<li>${esc(citeOf(r))}: ${esc(r.summary)}${r.checked ? '' : ' Not checked yet.'}</li>`).join('')}</ul><ul>${s.flags.map((f) => `<li>${esc(f.line)}${f.reason ? ` Reason: ${esc(f.reason)}` : ''}${f.ack ? ` Acknowledged by ${esc(nameOf(f.ack.by))}: ${esc(f.ack.reason)}` : ''}</li>`).join('')}</ul>`;
      const found = await confluence.findPageByTitle(space, title);
      if (found) {
        await confluence.updatePage(found.pageId, title, body);
        return { ok: true, data: found };
      }
      const made = await confluence.createPage(space, title, body, 'handoverlens-register');
      return 'conflict' in made ? fail('INTERNAL', 'The register page could not be written.') : { ok: true, data: { pageId: made.pageId, url: made.url } };
    },
  };
  return { seed, edit, wrap };
}
