// Mock preview only, and only until the VP desk (Track A) and the loop desk (Track B) are in the service: stand-ins for
// getVpSummary, getItemTrail, getItemThread and writeVpReport in the shapes of src/core/vpTypes.ts. mock.ts uses a
// stand-in only when the service has no method of that name, so each one drops out by itself once the real one merges.
// shortcut: the summary's numbers are the values the plan checked on the seed (14 Dec), not counted here; delete this
// file once Tracks A and B merge.
import type { Result } from '@app/core/types';
import type { HeldLine, Rollup, ThreadRow, Trail, TrailItem, VpSummary } from '@app/core/vpTypes';
import type { SnagChain } from '@app/service/service';

type Svc = { getSnagChain: (me: any, p: { issueKey: string }) => Promise<Result<SnagChain>>; whoami: (me: any) => Promise<Result<any>> };
const refuse = (): Result<never> => ({ ok: false, error: { code: 'FORBIDDEN_ROLE', message: 'The VP view is for the site team.' } } as Result<never>);
const cited = (n: number, text: string, sources: string[] = []) => ({ n, text, sources });
const line = (lineNo: number, issueKey: string, hold: number, reason: string): HeldLine => ({ woId: 'WO-113', billNo: 'RA-1', label: 'Pay app #1', lineNo, issueKey, amount: hold, hold, reasons: [reason], certified: false });
// Pay app #1's holds on the chain the plan checked (HL-14 came back as HL-19).
const LINES: Record<string, HeldLine[]> = { 'HL-14': [line(3, 'HL-14', 450, 'came back as HL-19, held until it is proven')], 'HL-19': [line(4, 'HL-19', 650, 'step not verified')] };
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

function rollup(contractor: string, trade: string, woIds: string[], p: Partial<Rollup>): Rollup {
  return { contractor, trade, woIds, items: cited(0, '0'), closed: cited(0, '0'), provenFirstTime: cited(0, 'none closed'), comebacks: cited(0, '0'), byStep: [], causes: [], held: { ...cited(0, '$0'), recommended: false }, payers: [], ...p };
}

const SUMMARY: Omit<VpSummary, 'asOf'> & { projectName: string; projects: { key: string; name: string }[]; ratesNote: string } = {
  week: { from: '2026-12-14', to: '2026-12-20' },
  currency: 'USD',
  projectName: 'DemoDev Skyline',
  projects: [{ key: 'HL', name: 'DemoDev Skyline' }],
  ratesNote: 'Fictional demo rates',
  numbers: {
    open: cited(18, '18'),
    overdue: cited(0, '0'),
    provenThisWeek: cited(0, '0'),
    provenFirstTime: cited(3, '3 of 8', ['HL-1', 'HL-8', 'HL-18']),
    comebacks: cited(5, '5', ['HL-19', 'HL-23', 'HL-24', 'HL-25', 'HL-26']),
    held: { ...cited(4340, '$4,340', ['WO-113 Pay app #1', 'WO-113 Pay app #2']), recommended: true },
    backCharges: cited(0, '0'),
  },
  contractors: [
    rollup('Finecraft Interiors', 'Finishes', ['WO-111', 'WO-112'], { items: cited(1, '1') }),
    rollup('AquaSeal Contractors', 'Plumbing', ['WO-113', 'WO-114'], {
      items: cited(15, '15'),
      closed: cited(5, '5'),
      provenFirstTime: cited(1, '1 of 5'),
      comebacks: cited(4, '4', ['HL-19', 'HL-23', 'HL-24', 'HL-25']),
      byStep: [
        { procedureId: 'MS-WP-03', stepNo: 8, stepName: 'Lay the mortar bed, retile, grout', keys: ['HL-19', 'HL-23', 'HL-24'] },
        { procedureId: 'MS-WP-03', stepNo: 3, stepName: 'Open up and photograph the source', keys: ['HL-25'] },
      ],
      causes: [{ cause: 'workmanship', keys: Array.from({ length: 10 }, (_, i) => `HL-${i + 11}`) }, { cause: 'waiting', keys: ['HL-6'] }, { cause: 'not_recorded', keys: ['HL-2', 'HL-4', 'HL-5', 'HL-7'] }],
      held: { ...cited(4340, '$4,340', ['WO-113 Pay app #1', 'WO-113 Pay app #2']), recommended: true },
      payers: [{ kind: 'fixer_own_cost', status: 'confirmed', keys: ['HL-1', 'HL-14', 'HL-16', 'HL-21', 'HL-22'] }],
    }),
    rollup('VoltLine Electric', 'Electrical', ['WO-121', 'WO-122'], { items: cited(8, '8'), closed: cited(3, '3'), provenFirstTime: cited(2, '2 of 3'), comebacks: cited(1, '1', ['HL-26']) }),
  ],
  discrepancies: [
    { rule: 'comebacks_at_step', text: 'MS-WP-03 step 8 came back 3 times in 90 days', sources: ['HL-19', 'HL-23', 'HL-24'], ask: 'Why did MS-WP-03 step 8 come back on HL-19, HL-23 and HL-24, and who decided what on each? Cite the decisions.' },
    { rule: 'held_grew', text: 'WO-113 Pay app #2 holds $2,280, up from $2,060 on Pay app #1', sources: ['WO-113 Pay app #1', 'WO-113 Pay app #2'], ask: 'Why does WO-113 Pay app #2 hold $2,280, up from $2,060 on Pay app #1? List the held lines with their reasons.' },
    { rule: 'crew_above_headcount', text: 'HL-10 step 6: claimed 5 crew, 3 seen on site', sources: ['HL-10'], ask: 'HL-10 step 6 claimed 5 crew and 3 were seen on site. Who recorded each count, and has the claim been decided?' },
  ],
  note: 'Counted from punch items, causes, steps, decisions and pay app lines stored in SmartSnagFix. A comeback counts against the contractor who fixed the first visit. Under five closed items the rate is a count. Money held is the hold on pay app lines; on a bill not yet certified it is SmartSnagFix\'s recommendation.',
};

const SITE = new Set(['qa', 'approver']);
const words = (action: string) => {
  const w = action.replace(/_/g, ' ').replace(/\bstage\b/g, 'step');
  return w.charAt(0).toUpperCase() + w.slice(1);
};

function item(c: SnagChain): TrailItem {
  const s = c.snag;
  const lines = LINES[s.issueKey] ?? [];
  const name = (id?: string) => (id ? c.names[id] ?? id : undefined);
  return {
    issueKey: s.issueKey,
    unitId: s.unitId,
    room: s.room,
    state: s.state,
    opened: { kind: s.comebackOf ? 'comeback' : s.source === 'tenant' ? 'owner' : s.source === 'field' ? 'field' : 'qa', of: s.comebackOf, by: name(s.raisedBy) ?? '', at: s.raisedAt },
    cause: c.rca ? { cause: c.rca.causeClass, status: c.rca.status, causedByWo: c.rca.causedByWo, recordedBy: name(c.rca.recordedBy), confirmedBy: name(c.rca.confirmedBy) } : { cause: 'not_recorded' },
    procedure: c.plan ? { procedureId: c.plan.procedureId, version: c.plan.pageVersion, proven: c.stages.filter((x) => x.status === 'verified').length, total: c.stages.length } : undefined,
    failedStep: c.comeback?.marked ? { procedureId: c.comeback.procedureId, version: String(c.comeback.version ?? ''), stepNo: c.comeback.marked.stepNo, stepName: c.comeback.marked.name, note: c.comeback.marked.note } : undefined,
    contractor: c.workorder?.contractorName ?? '',
    woId: s.woId,
    crew: [...new Set(c.stages.map((x) => x.recordedByName).filter(Boolean))],
    checkers: [...new Set(c.stages.map((x) => x.witnessByName).filter(Boolean))],
    lines,
    held: lines.reduce((a, l) => a + l.hold, 0),
    payer: c.payer ? { kind: c.payer.payerKind, status: c.payer.status } : undefined,
    comebackOf: s.comebackOf,
    comebacks: [],
  };
}

const rows = (c: SnagChain): ThreadRow[] =>
  c.audit.map((a) => ({ key: a.key, at: a.at, actor: c.names[a.actor] ?? a.actor, action: a.action, words: a.action === 'raised' && c.snag.comebackOf ? `Came back after ${c.snag.comebackOf}` : words(a.action), evidence: a.action === 'raised' && c.snag.source === 'tenant' ? { ownerWords: c.snag.rawText } : {}, demo: a.action === 'demo_override' || undefined }));

export function vpFixtures(svc: Svc, me: unknown) {
  const site = async () => {
    const w = await svc.whoami(me);
    return w.ok && w.data.persona !== 'contractor' && w.data.persona !== 'tenant' && SITE.has(w.data.role);
  };
  let written = 0;
  const chainOf = async (issueKey: string): Promise<SnagChain[]> => {
    const out: SnagChain[] = [];
    let key: string | undefined = issueKey;
    // The first visit, then the item: a broken or circular chain stops, never loops.
    for (let i = 0; key && i < 10 && !out.some((c) => c.snag.issueKey === key); i++) {
      const r = await svc.getSnagChain(me, { issueKey: key });
      if (!r.ok) break;
      out.unshift(r.data);
      key = r.data.snag.comebackOf;
    }
    return out;
  };
  return {
    getVpSummary: async () => ((await site()) ? { ok: true, data: { ...SUMMARY, asOf: new Date().toISOString() } } : refuse()),
    getItemTrail: async (p: { issueKey?: string }) => {
      const chain = await chainOf(String(p?.issueKey ?? '').toUpperCase());
      if (!chain.length) return { ok: false, error: { code: 'NOT_FOUND', message: 'No such punch item.' } };
      const items = chain.map(item);
      for (const it of items) it.comebacks = items.filter((x) => x.comebackOf === it.issueKey).map((x) => x.issueKey);
      if (chain[0].snag.comebackOf) items[0].missingOriginal = true;
      const held = items.reduce((a, i) => a + i.held, 0);
      const trail: Trail = { focus: chain[chain.length - 1].snag.issueKey, items, held: cited(held, usd(held), items.flatMap((i) => i.lines.map((l) => `${l.woId} ${l.label} line ${l.lineNo}`))), currency: 'USD' };
      return { ok: true, data: { trail, thread: chain.flatMap(rows) } };
    },
    getItemThread: async (p: { issueKey?: string }) => {
      const r = await svc.getSnagChain(me, { issueKey: String(p?.issueKey ?? '') });
      return r.ok ? { ok: true, data: { rows: rows(r.data) } } : r;
    },
    writeVpReport: async () => {
      if (!(await site())) return refuse();
      written++;
      return { ok: true, data: { pageId: 'vp-week-2026-12-14', url: 'https://example.invalid/wiki/spaces/DD/pages/vp-week-2026-12-14', title: 'SmartSnagFix weekly report · week of Dec 14, 2026', updated: written > 1 } };
    },
  };
}
