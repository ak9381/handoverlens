// Teamwork Graph: what SmartSnagFix pushes as a Forge connector, and the cross-building view our agent reads.
// The fixed connector types only (docs/planning TWG-BRAIN-15DEC.md): buildings and units are folder documents, each
// punch item's proof record is a page document under its unit and associated with its Jira issue (and the original's
// for a comeback), work orders are documents, contractors are customer orgs. Punch items are not pushed as work items:
// they already are Jira work items in the graph. No people data: no names, emails, phones, account ids, owner words or
// rates. Pure, no Forge imports.
import type { Unit, WorkOrder } from './types';

export const GRAPH_BATCH = 100;
/** Associations per object (Teamwork Graph limit). */
const MAX_ASSOCIATIONS = 500;
const WORKSPACE = [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }];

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
};

export type GraphObject = Record<string, unknown> & { id: string };

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'none';
export const graphIds = {
  building: (b: string) => `ssf-building-${slug(b)}`,
  unit: (u: string) => `ssf-unit-${slug(u)}`,
  item: (k: string) => `ssf-item-${k}`,
  contractor: (c: string) => `ssf-contractor-${slug(c)}`,
  workOrder: (w: string) => `ssf-wo-${slug(w)}`,
};

const docKey = (id: string) => ({ type: 'atlassian:document', value: { entityId: id } });
const seqOf = (now: string) => Date.parse(now) || 0;

function base(id: string, displayName: string, description: string, url: string, createdAt: string, now: string) {
  return { schemaVersion: '2.0', id, updateSequenceNumber: seqOf(now), displayName, description, url, createdAt, lastUpdatedAt: now, permissions: WORKSPACE };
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
  if (f.comebackOf) lines.push(`Comeback: the owner said ${f.comebackOf} was not fixed.${f.failedStep ? ` QA marked the failed step: ${f.failedStep.no ? `step ${f.failedStep.no} ` : ''}${f.failedStep.name ?? ''}`.trimEnd() + '.' : ''}`);
  if (f.cameBackAs) lines.push(`Came back as ${f.cameBackAs}.`);
  lines.push(`Jira: ${f.link}`);
  return lines.join('\n');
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

/** Units and buildings: places only. Never the owner's email or the handover date. */
export function unitObject(u: Pick<Unit, 'unitId' | 'tower' | 'floor' | 'typeId'>, label: string, home: string, now: string): GraphObject {
  return document(base(graphIds.unit(u.unitId), `${label}, building ${u.tower}`, `Floor ${u.floor}, type ${u.typeId}.`, home, now, now), 'FOLDER', `${label} in building ${u.tower}, floor ${u.floor}, unit type ${u.typeId}. Punch items for this unit are its child records.`, ['smartsnagfix', `building:${slug(u.tower)}`], { parentKey: docKey(graphIds.building(u.tower)) });
}

export function buildingObject(building: string, home: string, now: string): GraphObject {
  return document(base(graphIds.building(building), `Building ${building}`, 'SmartSnagFix building.', home, now, now), 'FOLDER', `Building ${building}. Its units, punch items and work orders are child records.`, ['smartsnagfix', `building:${slug(building)}`]);
}

/** Contractor company and trades only: no contact details, crew or rates. */
export function contractorObject(name: string, trades: string[], woIds: string[], home: string, now: string): GraphObject {
  return {
    ...base(graphIds.contractor(name), name, `Contractor. Trades: ${trades.join(', ')}. Work orders: ${woIds.join(', ')}.`, home, now, now),
    'atlassian:customer-org': { key: slug(name), industry: 'Construction trade', accountType: 'Contractor', status: 'Active' },
  };
}

/** A work order's items as counted from the stored punch items (no chain reads). */
export type WoItem = Pick<ItemFact, 'issueKey' | 'done' | 'comebackOf' | 'woId'>;

export function workOrderObject(wo: Pick<WorkOrder, 'woId' | 'contractorName' | 'trade' | 'tower' | 'floorFrom' | 'floorTo' | 'scope'>, items: WoItem[], home: string, now: string): GraphObject {
  const comebacks = items.filter((i) => i.comebackOf).length;
  const text = `${wo.woId}: ${wo.contractorName}, ${wo.scope ?? wo.trade}, building ${wo.tower} floors ${wo.floorFrom} to ${wo.floorTo}. ${items.length} punch items, ${items.filter((i) => i.done).length} done, ${comebacks} comebacks.`;
  return document(
    base(graphIds.workOrder(wo.woId), `${wo.woId} ${wo.contractorName}, ${wo.trade}`, text, home, now, now),
    'DOCUMENT',
    text,
    ['smartsnagfix', `trade:${slug(wo.trade)}`, `building:${slug(wo.tower)}`, `contractor:${slug(wo.contractorName)}`],
    { parentKey: docKey(graphIds.building(wo.tower)), ...(items.length ? { associations: { lastUpdatedAt: now, set: [{ associationType: 'issueIdOrKeys', values: items.slice(0, MAX_ASSOCIATIONS).map((i) => i.issueKey) }] } } : {}) },
  );
}

/**
 * Every object for these items, parents first: buildings, units, contractors, work orders, then the items.
 * woItems: every item of each work order named here (the work order record counts them all, not just this batch).
 */
export function graphObjects(p: { items: ItemFact[]; units: Map<string, { unit: Pick<Unit, 'unitId' | 'tower' | 'floor' | 'typeId'>; label: string }>; workOrders: WorkOrder[]; woItems: WoItem[]; home: string; now: string }): GraphObject[] {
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
    ...wos.map((w) => workOrderObject(w, p.woItems.filter((i) => i.woId === w.woId), home, now)),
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
      const line = `${contractor}, ${trade}: ${plural(cbs.length, 'comeback')} in ${cbBuildings} of ${plural(buildings.length, 'building')}, ${plural(own.length, 'item')}.`;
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
            .map(([step, xs]) => `${step}: ${plural(xs.length, 'comeback')} (${xs.map((f) => `${f.issueKey} from ${f.comebackOf}`).join(', ')}).`),
          ...(unproven.length ? [`Done with a step not proven: ${unproven.join(', ')}.`] : []),
        ],
      };
    })
    .sort((a, b) => b.comebacks.length - a.comebacks.length || a.contractor.localeCompare(b.contractor) || a.trade.localeCompare(b.trade));
}
