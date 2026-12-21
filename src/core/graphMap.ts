// Teamwork Graph: what SmartSnagFix pushes as a Forge connector, and the cross-building view our agent reads.
// The fixed connector types only (docs/planning TWG-BRAIN-15DEC.md): buildings and units are folder documents, each
// punch item's proof record is a page document under its unit and associated with its Jira issue (and the original's
// for a comeback), work orders are documents, contractors are customer orgs. Punch items are not pushed as work items:
// they already are Jira work items in the graph. Decisions on an item (who approved, recorded, witnessed, signed, refused)
// are lines and labels of that item's record, people by display name only (owner decision 15 Dec). Money status is one
// record per work order and pay app, readable by the billing group only. Never emails, phones, account ids, owner words,
// crew names, rates or unit prices. Pure, no Forge imports.
import type { Unit, WorkOrder } from './types';
import { money } from './bill';

export const GRAPH_BATCH = 100;
/** Associations per object (Teamwork Graph limit). */
const MAX_ASSOCIATIONS = 500;
const WORKSPACE = [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }];
/** The Jira group (and the Teamwork Graph group of the same external id) that reads money records. */
export const BILLING_GROUP = 'smartsnagfix-billing';
const BILLING_ONLY = [{ accessControls: [{ principals: [{ type: 'GROUP', id: BILLING_GROUP }] }] }];

/** One decision on a punch item. by: a display name, never an account id or email. */
export type Decision = {
  kind: 'plan_approved' | 'step_recorded' | 'step_witnessed' | 'step_witness_rejected' | 'claim_accepted' | 'claim_sent_back' | 'signed' | 'close_refused' | 'recheck_comeback' | 'legal_flag' | 'legal_ack' | 'agent_note';
  by: string;
  at: string;
  step?: number;
  /** close_refused: the steps that were missing, when the refusal recorded them. */
  missing?: { no: number; name?: string }[];
  /** close_refused before 16 Dec: only how many were missing. */
  missingCount?: number;
  /** recheck_comeback: the comeback raised. */
  comeback?: string;
  /** legal_flag: the finding's line with its cite. legal_ack: the cite and the acknowledger's reason. */
  line?: string;
};

/** One punch item as the graph holds it. Also what graph-patterns groups, so the agent reads the same facts. */
export type ItemFact = {
  issueKey: string;
  link: string;
  building: string;
  unitId: string;
  unitLabel: string;
  room: string;
  trade: string;
  contractor?: string;
  woId?: string;
  stateLabel: string;
  done: boolean;
  procedure?: { id: string; title: string; url: string };
  steps: { no: number; name: string; proven: boolean }[];
  comebackOf?: string;
  cameBackAs?: string;
  /** QA's failed step for a comeback (comebackSteps). */
  failedStep?: { no?: number; name?: string; procedure?: string };
  raisedAt: string;
  /** Oldest first. */
  decisions?: Decision[];
  /** A legal flag on this item's steps is open (not acknowledged, not closed). */
  legalOpen?: boolean;
};

export type GraphObject = Record<string, unknown> & { id: string };

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'none';
export const graphIds = {
  building: (b: string) => `ssf-building-${slug(b)}`,
  unit: (u: string) => `ssf-unit-${slug(u)}`,
  item: (k: string) => `ssf-item-${k}`,
  contractor: (c: string) => `ssf-contractor-${slug(c)}`,
  workOrder: (w: string) => `ssf-wo-${slug(w)}`,
  money: (w: string, billNo: string) => `ssf-money-${slug(w)}-${slug(billNo)}`,
};

const docKey = (id: string) => ({ type: 'atlassian:document', value: { entityId: id } });
const seqOf = (now: string) => Date.parse(now) || 0;

function base(id: string, displayName: string, description: string, url: string, createdAt: string, now: string, permissions: unknown[] = WORKSPACE) {
  return { schemaVersion: '2.0', id, updateSequenceNumber: seqOf(now), displayName, description, url, createdAt, lastUpdatedAt: now, permissions };
}

function document(b: ReturnType<typeof base>, category: 'FOLDER' | 'PAGE' | 'DOCUMENT', text: string, labels: string[], extra: Record<string, unknown> = {}): GraphObject {
  return { ...b, ...extra, 'atlassian:document': { type: { category, mimeType: 'text/plain' }, content: { mimeType: 'text/plain', text }, labels } };
}

const provenLine = (f: ItemFact) => {
  const proven = f.steps.filter((s) => s.proven).length;
  return f.steps.length ? `${proven} of ${f.steps.length} steps proven` : 'no fix plan yet';
};

/** The item's record in words: the text Rovo Search indexes and any agent reads. */
export function itemText(f: ItemFact): string {
  const lines = [
    `${f.issueKey}: ${f.trade} punch item in ${f.building === f.unitLabel ? f.unitLabel : `building ${f.building}, ${f.unitLabel}`}, ${f.room}.`,
    `Contractor: ${f.contractor ?? 'not assigned'}${f.woId ? ` (work order ${f.woId})` : ''}.`,
    `State: ${f.stateLabel}. ${provenLine(f)}.`,
  ];
  if (f.procedure) lines.push(`Procedure: ${f.procedure.title} (${f.procedure.id}) ${f.procedure.url}`);
  for (const s of f.steps) lines.push(`Step ${s.no} ${s.name}: ${s.proven ? 'proven' : 'not proven'}.`);
  if (f.comebackOf) lines.push(`Comeback: the owner said ${f.comebackOf} was not fixed.${f.failedStep ? ` The site engineer marked the failed step: ${f.failedStep.no ? `step ${f.failedStep.no} ` : ''}${f.failedStep.name ?? ''}`.trimEnd() + '.' : ''}`);
  if (f.cameBackAs) lines.push(`Came back as ${f.cameBackAs}.`);
  for (const d of f.decisions ?? []) lines.push(decisionLine(d));
  lines.push(`Jira: ${f.link}`);
  return lines.join('\n');
}

/** What the job card draws from an item's record: its steps and its decisions, read back from itemText's lines. */
export type ItemMemory = { steps: { no: number; name: string; proven: boolean }[]; decisions: { kind: Decision['kind']; by: string; at: string; step?: number; comeback?: string; line: string }[] };
const D = '(\\d{4}-\\d{2}-\\d{2})';
// One pattern per decisionLine case, in its words; the groups are [step?, by, day] or [by, day].
const READ: [Decision['kind'], RegExp, boolean][] = [
  ['plan_approved', new RegExp(`^Fix plan approved by (.+) on ${D}\\.$`), false],
  ['step_witness_rejected', new RegExp(`^Step (\\d+) rejected at the video check by (.+) on ${D}\\.$`), true],
  ['step_recorded', new RegExp(`^Step (\\d+) recorded by (.+) on ${D}\\.$`), true],
  ['step_witnessed', new RegExp(`^Step (\\d+) approved by (.+) on ${D}\\.$`), true],
  ['claim_accepted', new RegExp(`^Step (\\d+) claim accepted by (.+) on ${D}\\.$`), true],
  ['claim_sent_back', new RegExp(`^Step (\\d+) claim sent back by (.+) on ${D}\\.$`), true],
  ['signed', new RegExp(`^(?:QA s|S)igned off by (.+) on ${D}\\.$`), false],
  ['close_refused', new RegExp(`^Close refused for (.+) on ${D}: `), false],
  ['recheck_comeback', new RegExp(`^Re-check by (.+) on ${D} found it not fixed`), false],
  ['legal_flag', new RegExp(`^Legal flag raised by (.+) on ${D}:`), false],
  ['legal_ack', new RegExp(`^Legal flag acknowledged by (.+) on ${D}:`), false],
  ['agent_note', new RegExp(`^Agent (.+) on ${D}:`), false],
];
/**
 * The steps and decisions in an item's record (itemText, or the same text read back from Teamwork Graph). Lines it does
 * not know are left out, so the page never guesses at a sentence.
 */
export function parseItemText(text: string): ItemMemory {
  const out: ItemMemory = { steps: [], decisions: [] };
  for (const line of text.split('\n')) {
    const st = /^Step (\d+) (.+): (proven|not proven)\.$/.exec(line);
    if (st) {
      out.steps.push({ no: Number(st[1]), name: st[2], proven: st[3] === 'proven' });
      continue;
    }
    for (const [kind, re, stepped] of READ) {
      const m = re.exec(line);
      if (!m) continue;
      const [by, at] = stepped ? [m[2], m[3]] : [m[1], m[2]];
      const comeback = kind === 'recheck_comeback' ? /, comeback (\S+) raised\.$/.exec(line)?.[1] : undefined;
      out.decisions.push({ kind, by, at, line, ...(stepped ? { step: Number(m[1]) } : {}), ...(comeback ? { comeback } : {}) });
      break;
    }
  }
  return out;
}

const day = (at: string) => at.slice(0, 10);
const stepsText = (xs: { no: number; name?: string }[]) => xs.map((m) => `step ${m.no}${m.name ? ` ${m.name}` : ''}`).join(', ');

/** One decision in words: who, what and the day. */
export function decisionLine(d: Decision): string {
  const s = `Step ${d.step}`;
  switch (d.kind) {
    case 'plan_approved': return `Fix plan approved by ${d.by} on ${day(d.at)}.`;
    case 'step_recorded': return `${s} recorded by ${d.by} on ${day(d.at)}.`;
    case 'step_witnessed': return `${s} approved by ${d.by} on ${day(d.at)}.`;
    case 'step_witness_rejected': return `${s} rejected at the video check by ${d.by} on ${day(d.at)}.`;
    case 'claim_accepted': return `${s} claim accepted by ${d.by} on ${day(d.at)}.`;
    case 'claim_sent_back': return `${s} claim sent back by ${d.by} on ${day(d.at)}.`;
    case 'signed': return `Signed off by ${d.by} on ${day(d.at)}.`;
    case 'close_refused': return `Close refused for ${d.by} on ${day(d.at)}: ${d.missing?.length ? `missing ${stepsText(d.missing)}` : `${d.missingCount ?? 0} things missing`}.`;
    case 'recheck_comeback': return `Re-check by ${d.by} on ${day(d.at)} found it not fixed${d.comeback ? `, comeback ${d.comeback} raised` : ''}.`;
    case 'legal_flag': return `Legal flag raised by ${d.by} on ${day(d.at)}: ${d.line ?? ''}`.trimEnd();
    case 'legal_ack': return `Legal flag acknowledged by ${d.by} on ${day(d.at)}: ${d.line ?? ''}`.trimEnd();
    case 'agent_note': return `Agent ${d.by} on ${day(d.at)}: ${d.line ?? ''}`.trimEnd();
  }
}

function decisionLabels(ds: Decision[]): string[] {
  const out = ds.flatMap((d) => {
    const who = slug(d.by);
    switch (d.kind) {
      case 'agent_note': return [`agent:${who}`];
      case 'plan_approved': return [`approved-by:${who}`];
      case 'step_witnessed': return [`step-approved-by:${who}`];
      case 'step_witness_rejected': return [`step-${d.step}-failed`];
      case 'signed': return [`signed-by:${who}`];
      case 'close_refused': return ['refused:close', ...(d.missing ?? []).map((m) => `step-${m.no}-failed`)];
      case 'recheck_comeback': return ['refused:recheck'];
      default: return [];
    }
  });
  return [...new Set(out)];
}

export function itemLabels(f: ItemFact): string[] {
  return [
    'smartsnagfix',
    `trade:${slug(f.trade)}`,
    `building:${slug(f.building)}`,
    `state:${slug(f.stateLabel)}`,
    ...(f.contractor ? [`contractor:${slug(f.contractor)}`] : []),
    ...(f.procedure ? [`procedure:${slug(f.procedure.id)}`] : []),
    ...(f.comebackOf ? ['comeback'] : []),
    ...(f.cameBackAs ? ['came-back'] : []),
    ...decisionLabels(f.decisions ?? []),
    ...(f.legalOpen ? ['legal-flag'] : []),
  ];
}

export function itemObject(f: ItemFact, now: string): GraphObject {
  const keys = [f.issueKey, ...(f.comebackOf ? [f.comebackOf] : []), ...(f.cameBackAs ? [f.cameBackAs] : [])];
  return document(
    base(graphIds.item(f.issueKey), `${f.issueKey} ${f.trade}, ${f.unitLabel}, ${f.room}`, `${f.stateLabel}. ${provenLine(f)}.${f.contractor ? ` ${f.contractor}.` : ''}`, f.link, f.raisedAt, now),
    'PAGE',
    itemText(f),
    itemLabels(f),
    { parentKey: docKey(graphIds.unit(f.unitId)), associations: { lastUpdatedAt: now, set: [{ associationType: 'issueIdOrKeys', values: keys }] } },
  );
}

/**
 * A record's link where the eye finds it: on the tower page (home is .../jira/apps/<app>/<env>) the unit or the
 * contractor itself; elsewhere (no tower link) the project page as given.
 */
export const towerAt = (home: string, query: string) => (/\/jira\/apps\//.test(home) ? `${home.split('?')[0]}?${query}` : home);
const pickAt = (home: string, contractor: string) => towerAt(home, new URLSearchParams({ tab: 'contractors', pick: contractor }).toString());

/** Units and buildings: places only. Never the owner's email or the handover date. */
export function unitObject(u: Pick<Unit, 'unitId' | 'tower' | 'floor' | 'typeId'>, label: string, home: string, now: string): GraphObject {
  return document(base(graphIds.unit(u.unitId), `${label}, building ${u.tower}`, `Floor ${u.floor}, type ${u.typeId}.`, towerAt(home, `flat=${encodeURIComponent(u.unitId)}`), now, now), 'FOLDER', `${label} in building ${u.tower}, floor ${u.floor}, unit type ${u.typeId}. Punch items for this unit are its child records.`, ['smartsnagfix', `building:${slug(u.tower)}`], { parentKey: docKey(graphIds.building(u.tower)) });
}

export function buildingObject(building: string, home: string, now: string): GraphObject {
  return document(base(graphIds.building(building), `Building ${building}`, 'SmartSnagFix building.', towerAt(home, 'tab=items'), now, now), 'FOLDER', `Building ${building}. Its units, punch items and work orders are child records.`, ['smartsnagfix', `building:${slug(building)}`]);
}

/** Contractor company and trades only: no contact details, crew or rates. */
export function contractorObject(name: string, trades: string[], woIds: string[], home: string, now: string): GraphObject {
  return {
    ...base(graphIds.contractor(name), name, `Contractor. Trades: ${trades.join(', ')}. Work orders: ${woIds.join(', ')}.`, pickAt(home, name), now, now),
    'atlassian:customer-org': { key: slug(name), industry: 'Construction trade', accountType: 'Contractor', status: 'Active' },
  };
}

/** A work order's items as counted from the stored punch items (no chain reads). */
export type WoItem = Pick<ItemFact, 'issueKey' | 'done' | 'comebackOf' | 'woId'>;

/** QA's review of the contractor's crew evidence for one labor day: no counts, names, photos or money. */
export type CrewDecision = { day: string; status: 'waiting' | 'accepted' | 'rejected'; by: string; at: string };

/** legal: one line per legal flag on the work order (cite and state, no amounts). */
export function workOrderObject(wo: Pick<WorkOrder, 'woId' | 'contractorName' | 'trade' | 'tower' | 'floorFrom' | 'floorTo' | 'scope'>, items: WoItem[], home: string, now: string, crew: CrewDecision[] = [], legal: string[] = []): GraphObject {
  const comebacks = items.filter((i) => i.comebackOf).length;
  const text = [
    `${wo.woId}: ${wo.contractorName}, ${wo.scope ?? wo.trade}, building ${wo.tower} floors ${wo.floorFrom} to ${wo.floorTo}. ${items.length} punch items, ${items.filter((i) => i.done).length} done, ${comebacks} comebacks.`,
    ...crew.map((c) => (c.status === 'waiting' ? `Crew evidence for ${c.day} waiting for the site engineer.` : `Crew evidence for ${c.day} ${c.status} by ${c.by} on ${day(c.at)}.`)),
    ...legal,
  ].join('\n');
  return document(
    base(graphIds.workOrder(wo.woId), `${wo.woId} ${wo.contractorName}, ${wo.trade}`, text.split('\n')[0], pickAt(home, wo.contractorName), now, now),
    'DOCUMENT',
    text,
    ['smartsnagfix', `trade:${slug(wo.trade)}`, `building:${slug(wo.tower)}`, `contractor:${slug(wo.contractorName)}`, ...[...new Set(crew.map((c) => `crew-evidence:${c.status}`))], ...(legal.length ? ['legal-flag'] : [])],
    { parentKey: docKey(graphIds.building(wo.tower)), ...(items.length ? { associations: { lastUpdatedAt: now, set: [{ associationType: 'issueIdOrKeys', values: items.slice(0, MAX_ASSOCIATIONS).map((i) => i.issueKey) }] } } : {}) },
  );
}

/**
 * Every object for these items, parents first: buildings, units, contractors, work orders, then the items.
 * woItems: every item of each work order named here (the work order record counts them all, not just this batch).
 */
export function graphObjects(p: { items: ItemFact[]; units: Map<string, { unit: Pick<Unit, 'unitId' | 'tower' | 'floor' | 'typeId'>; label: string }>; workOrders: WorkOrder[]; woItems: WoItem[]; home: string; now: string; crew?: Map<string, CrewDecision[]>; legal?: Map<string, string[]> }): GraphObject[] {
  const { items, home, now } = p;
  const buildings = [...new Set(items.map((i) => i.building))];
  const unitIds = [...new Set(items.map((i) => i.unitId))];
  const wos = p.workOrders.filter((w) => items.some((i) => i.woId === w.woId));
  const contractors = [...new Set(items.map((i) => i.contractor).filter((c): c is string => !!c))];
  return [
    ...buildings.map((b) => buildingObject(b, home, now)),
    ...unitIds.flatMap((id) => { const u = p.units.get(id); return u ? [unitObject(u.unit, u.label, home, now)] : []; }),
    ...contractors.map((c) => {
      const mine = p.workOrders.filter((w) => w.contractorName === c);
      const trades = [...new Set([...mine.map((w) => w.trade), ...items.filter((i) => i.contractor === c).map((i) => i.trade)])];
      return contractorObject(c, trades, mine.map((w) => w.woId), home, now);
    }),
    ...wos.map((w) => workOrderObject(w, p.woItems.filter((i) => i.woId === w.woId), home, now, p.crew?.get(w.woId), p.legal?.get(w.woId))),
    ...items.map((i) => itemObject(i, now)),
  ];
}

export const batches = <T>(xs: T[], size = GRAPH_BATCH): T[][] => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

export type CrossBuildingGroup = {
  contractor: string;
  trade: string;
  buildings: string[];
  items: number;
  comebacks: { issueKey: string; of: string; building: string; unit: string; failedStep?: string; link: string }[];
  graphIds: string[];
  /** The summary line. */
  line: string;
  /** Ready to quote: the summary line, one line per failed step with its citation, then done items with a step not proven. */
  lines: string[];
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * The cross-building view: per contractor and trade, comebacks and their failed steps across every building, most
 * comebacks first. Counts only, by fixed rules; trade matches the trade, the procedure's title or id.
 */
export function crossBuilding(facts: ItemFact[], filter: { trade?: string; contractor?: string } = {}): CrossBuildingGroup[] {
  const t = filter.trade?.trim().toLowerCase();
  const c = filter.contractor?.trim().toLowerCase();
  const want = (f: ItemFact) =>
    (!t || [f.trade, f.procedure?.title ?? '', f.procedure?.id ?? ''].some((x) => x.toLowerCase().includes(t))) && (!c || (f.contractor ?? '').toLowerCase().includes(c));
  const byKey = new Map(facts.map((f) => [f.issueKey, f]));
  const groups = new Map<string, ItemFact[]>();
  for (const f of facts) {
    // A comeback counts against whoever fixed the original, wherever the comeback went.
    const owner = f.comebackOf ? byKey.get(f.comebackOf) ?? f : f;
    if (!owner.contractor || !want(owner)) continue;
    const k = `${owner.contractor}\u0000${owner.trade}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  // "Step 8, <name> (MS-WP-03, step 8)": the failed step QA marked, cited to the procedure it belongs to.
  const stepOf = (f: ItemFact) => {
    const s = f.failedStep;
    if (!s?.no && !s?.name) return 'Failed step not marked yet';
    const proc = s.procedure ?? byKey.get(f.comebackOf ?? '')?.procedure?.id;
    const head = [s.no ? `Step ${s.no}` : '', s.name ?? ''].filter(Boolean).join(', ');
    return proc && s.no ? `${head} (${proc}, step ${s.no})` : head;
  };
  return [...groups.entries()]
    .map(([k, fs]) => {
      const [contractor, trade] = k.split('\u0000');
      const cbs = fs.filter((f) => f.comebackOf);
      const bySteps = new Map<string, ItemFact[]>();
      for (const f of cbs) bySteps.set(stepOf(f), [...(bySteps.get(stepOf(f)) ?? []), f]);
      const buildings = [...new Set(fs.map((f) => f.building))].sort();
      const cbBuildings = new Set(cbs.map((x) => x.building)).size;
      const own = fs.filter((f) => !f.comebackOf);
      const unproven = own.filter((f) => f.done && f.steps.some((s) => !s.proven)).map((f) => f.issueKey);
      const line = `${contractor}, ${trade}: ${plural(cbs.length, 'item')} came back in ${cbBuildings} of ${plural(buildings.length, 'building')}, ${plural(own.length, 'item')}.`;
      return {
        contractor,
        trade,
        buildings,
        items: own.length,
        comebacks: cbs.map((f) => ({ issueKey: f.issueKey, of: f.comebackOf!, building: f.building, unit: f.unitLabel, ...(f.failedStep ? { failedStep: stepOf(f) } : {}), link: f.link })),
        graphIds: fs.map((f) => graphIds.item(f.issueKey)),
        line,
        lines: [
          line,
          ...[...bySteps.entries()]
            .sort((a, b) => b[1].length - a[1].length)
            .map(([step, xs]) => `${step}: ${plural(xs.length, 'item')} came back (${xs.map((f) => `${f.issueKey} from ${f.comebackOf}`).join(', ')}).`),
          ...(unproven.length ? [`Done with a step not proven: ${unproven.join(', ')}.`] : []),
        ],
      };
    })
    .sort((a, b) => b.comebacks.length - a.comebacks.length || a.contractor.localeCompare(b.contractor) || a.trade.localeCompare(b.trade));
}

// ---------- approvals across sites (graph-patterns topic "approvals") ----------

const median = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const span = (ms: number) => { const h = Math.round(ms / 36e5); return h < 48 ? plural(h, 'hour') : plural(Math.round(h / 24), 'day'); };

/**
 * Who approved plans that later came back, which steps are refused most, and how long QA takes to sign after the last
 * step is proven: ready-made lines, by fixed rules, people by display name. Counts only, no ranking of people.
 */
export function approvalLines(facts: ItemFact[], filter: { trade?: string; contractor?: string } = {}): string[] {
  const t = filter.trade?.trim().toLowerCase();
  const c = filter.contractor?.trim().toLowerCase();
  const fs = facts.filter((f) => (!t || [f.trade, f.procedure?.title ?? '', f.procedure?.id ?? ''].some((x) => x.toLowerCase().includes(t))) && (!c || (f.contractor ?? '').toLowerCase().includes(c)));
  const byKey = new Map(facts.map((f) => [f.issueKey, f]));
  const out: string[] = [];
  // A plan "came back" when its item came back: the owner's comeback, or a re-check that found it not fixed.
  const approvers = new Map<string, { plans: string[]; back: string[] }>();
  for (const f of fs) {
    const a = (f.decisions ?? []).filter((d) => d.kind === 'plan_approved').at(-1);
    if (!a) continue;
    const g = approvers.get(a.by) ?? { plans: [], back: [] };
    g.plans.push(f.issueKey);
    const again = f.cameBackAs ?? (f.decisions ?? []).find((d) => d.kind === 'recheck_comeback')?.comeback;
    if (again || (f.decisions ?? []).some((d) => d.kind === 'recheck_comeback')) g.back.push(again ? `${f.issueKey} as ${again}` : `${f.issueKey} on re-check`);
    approvers.set(a.by, g);
  }
  for (const [who, g] of [...approvers].sort((x, y) => x[0].localeCompare(y[0]))) out.push(`${who} approved ${plural(g.plans.length, 'fix plan')}; ${g.back.length} came back${g.back.length ? ` (${g.back.join(', ')})` : ''}.`);
  // Refused steps: a close refused with that step missing, or a witness who failed it.
  const refused = new Map<string, Set<string>>();
  const times = new Map<string, number>();
  const procOf = (f: ItemFact) => f.procedure?.id ?? byKey.get(f.comebackOf ?? '')?.procedure?.id;
  const nameOf = (f: ItemFact, no: number) => f.steps.find((s) => s.no === no)?.name;
  for (const f of fs) for (const d of f.decisions ?? []) {
    const steps = d.kind === 'close_refused' ? d.missing ?? [] : d.kind === 'step_witness_rejected' && d.step ? [{ no: d.step, name: nameOf(f, d.step) }] : [];
    for (const m of steps) {
      const proc = procOf(f);
      const k = `Step ${m.no}${m.name ?? nameOf(f, m.no) ? `, ${m.name ?? nameOf(f, m.no)}` : ''}${proc ? ` (${proc}, step ${m.no})` : ''}`;
      refused.set(k, (refused.get(k) ?? new Set()).add(f.issueKey));
      times.set(k, (times.get(k) ?? 0) + 1);
    }
  }
  const top = [...refused].sort((a, b) => times.get(b[0])! - times.get(a[0])! || a[0].localeCompare(b[0])).slice(0, 5);
  out.push(...(top.length ? top.map(([k, keys]) => `${k}: refused ${plural(times.get(k)!, 'time')} (${[...keys].join(', ')}).`) : ['No refused steps recorded.']));
  // QA time to sign: from the last step proven (recorded or witnessed) to the sign-off.
  const signers = new Map<string, number[]>();
  for (const f of fs) {
    const ds = f.decisions ?? [];
    const sign = ds.filter((d) => d.kind === 'signed').at(-1);
    const last = Math.max(...ds.filter((d) => d.kind === 'step_recorded' || d.kind === 'step_witnessed').map((d) => Date.parse(d.at)).filter((n) => n <= Date.parse(sign?.at ?? '')));
    if (sign && Number.isFinite(last)) signers.set(sign.by, [...(signers.get(sign.by) ?? []), Date.parse(sign.at) - last]);
  }
  for (const [who, ms] of [...signers].sort((x, y) => x[0].localeCompare(y[0]))) out.push(`${who} signed ${plural(ms.length, 'item')}, median ${span(median(ms))} after the last step was proven.`);
  return out.length ? out : ['No decisions recorded yet.'];
}

// ---------- money status (billing group only) ----------

export type HoldWhy = 'proof missing' | 'crew not seen' | 'over allowance' | 'came back' | 'already certified' | 'billed above the agreed price' | 'no price on the work order';
/** A pay app line as SmartSnagFix checked it (src/core/vpTypes HeldLine): amounts only, never the rate. */
export type MoneyLine = { amount: number; hold: number; reasons: string[] };
export type MoneyFact = {
  woId: string;
  contractor: string;
  trade: string;
  tower: string;
  billNo: string;
  /** "Pay app #1" */
  label: string;
  certified: boolean;
  /** Display name and time of the certification. */
  certifiedBy?: string;
  certifiedAt?: string;
  currency: string;
  lines: MoneyLine[];
  /** Labor days on this work order whose crew evidence waits for QA. */
  evidenceWaiting: number;
};

const WHY: [RegExp, HoldWhy][] = [[/not seen/, 'crew not seen'], [/over (allowance|contract)/, 'over allowance'], [/came back/, 'came back'], [/already (certified|counted)/, 'already certified'], [/^billed at/, 'billed above the agreed price']];
const whyOf = (r: string): HoldWhy => WHY.find(([re]) => re.test(r))?.[1] ?? 'proof missing';
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Withheld money by reason. A line held for several reasons is split by the quantities its reasons name.
 * shortcut: a price reason carries no quantity, so a line held for quantity and price puts all its hold on the
 * quantities; split by amount if the bill check ever records the hold per reason.
 */
export function holdsByWhy(lines: MoneyLine[]): Map<HoldWhy, { lines: number; amount: number }> {
  const out = new Map<HoldWhy, { lines: number; amount: number }>();
  const add = (w: HoldWhy, amount: number) => { const g = out.get(w) ?? { lines: 0, amount: 0 }; out.set(w, { lines: g.lines + 1, amount: round2(g.amount + amount) }); };
  for (const l of lines.filter((x) => x.hold > 0)) {
    const qty = l.reasons.map((r) => [whyOf(r), Number(/^(\d+(?:\.\d+)?) /.exec(r)?.[1] ?? 0)] as const).filter(([w, n]) => n > 0 && w !== 'billed above the agreed price');
    const total = qty.reduce((n, [, q]) => n + q, 0);
    if (total > 0) for (const [w, q] of qty) add(w, round2((l.hold * q) / total));
    else add(l.reasons.length ? whyOf(l.reasons[0]) : 'no price on the work order', l.hold);
  }
  return out;
}

const sumOf = (xs: number[]) => round2(xs.reduce((n, x) => n + x, 0));

/** The money line for one work order and pay app: totals and why money is withheld, no rates or unit prices. */
export function moneyLine(m: MoneyFact): string {
  const held = sumOf(m.lines.map((l) => l.hold));
  const billed = sumOf(m.lines.map((l) => l.amount));
  const status = m.certified ? `certified${m.certifiedBy ? ` by ${m.certifiedBy}` : ''}${m.certifiedAt ? ` on ${day(m.certifiedAt)}` : ''}` : 'not certified yet';
  const why = [...holdsByWhy(m.lines)].map(([w, g]) => `${w} ${money(g.amount, m.currency)} (${plural(g.lines, 'line')})`);
  return `${m.contractor}, ${m.woId}, ${m.label} (${status}): billed ${money(billed, m.currency)}, ${m.certified ? 'certified' : 'ready to certify'} ${money(round2(billed - held), m.currency)}, held ${money(held, m.currency)}.${why.length ? ` Held for ${why.join('; ')}.` : ''}${m.evidenceWaiting ? ` Crew evidence waiting for the site engineer on ${plural(m.evidenceWaiting, 'day')}.` : ''}`;
}

export function moneyLabels(m: MoneyFact): string[] {
  return ['smartsnagfix', 'money', `contractor:${slug(m.contractor)}`, `building:${slug(m.tower)}`, m.certified ? 'certified' : 'not-certified', ...[...holdsByWhy(m.lines).keys()].map((w) => `withheld:${slug(w)}`), ...(m.evidenceWaiting ? ['evidence-waiting'] : [])];
}

/** The money record: child of its work order, readable only by the billing group (BILLING_GROUP). */
export function moneyObject(m: MoneyFact, home: string, now: string): GraphObject {
  const line = moneyLine(m);
  return document(
    base(graphIds.money(m.woId, m.billNo), `${m.label} ${m.woId} ${m.contractor}, money status`, line, towerAt(home, 'tab=bills'), m.certifiedAt ?? now, now, BILLING_ONLY),
    'DOCUMENT',
    line,
    moneyLabels(m),
    { parentKey: docKey(graphIds.workOrder(m.woId)) },
  );
}

/** Contractors with money withheld: one ready-made line per work order and pay app, by contractor name (never ranked). */
export function moneyLines(ms: MoneyFact[], filter: { trade?: string; contractor?: string } = {}): string[] {
  const t = filter.trade?.trim().toLowerCase();
  const c = filter.contractor?.trim().toLowerCase();
  const want = ms.filter((m) => (!t || m.trade.toLowerCase().includes(t)) && (!c || m.contractor.toLowerCase().includes(c)));
  const held = want.filter((m) => m.lines.some((l) => l.hold > 0));
  const sorted = held.sort((a, b) => a.contractor.localeCompare(b.contractor) || a.woId.localeCompare(b.woId) || a.billNo.localeCompare(b.billNo, undefined, { numeric: true }));
  return sorted.length ? sorted.map(moneyLine) : [`No money held on any pay app${t || c ? ` for ${[filter.trade, filter.contractor].filter(Boolean).join(', ')}` : ''}.`];
}
