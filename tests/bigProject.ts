// A big fictional project for the scale and double-billing tests, written straight to an in-memory store.
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import type { FixPlan, Snag, StageRecord, WorkOrder } from '../src/core/types';
import type { BoqItem } from '../src/core/boq';
import type { RaLine } from '../src/core/runningBill';
import { procedure } from './helpers';

/** Counts reads on a store: each get/find call is one; each list call is one per page of 100 results. */
export function counting(store: MemoryStore) {
  const tally = { reads: 0 };
  const proxy = new Proxy(store, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== 'function' || typeof prop !== 'string' || !/^(get|list|find)/.test(prop)) return typeof v === 'function' ? v.bind(target) : v;
      return async (...args: unknown[]) => {
        const out = await v.apply(target, args);
        tally.reads += Array.isArray(out) ? Math.max(1, Math.ceil(out.length / 100)) : 1;
        return out;
      };
    },
  });
  return { store: proxy as MemoryStore, tally };
}

const DAY = 86_400_000;
const START = Date.parse('2026-09-01T14:00:00.000Z');
const dayIso = (d: number) => new Date(START + d * DAY).toISOString();

/** 3 work orders x 100 BOQ lines, 500 punch items with every step recorded, 90 days of musters, a 150-line RA-1. */
export async function bigProject() {
  const base = new MemoryStore();
  const proc = procedure('MS-WP-03');
  await base.putProcedureCache(proc);
  base.settings = { ...base.settings, demoMode: true, currency: 'USD' };
  const wos: WorkOrder[] = [1, 2, 3].map((n) => ({
    woId: `WO-${n}`,
    contractorName: `Contractor ${n}`,
    trade: 'Waterproofing',
    discipline: 'plumbing',
    tower: '*',
    floorFrom: 1,
    floorTo: 40,
    labourRate: 300,
    materialRates: [{ name: 'Membrane', unit: 'gal', rate: 40 }, { name: 'Thinset', unit: 'bag', rate: 20 }],
    boq: Array.from({ length: 100 }, (_, i): BoqItem => ({ code: `B-${String(i).padStart(3, '0')}`, description: `Membrane bay ${i}`, unit: 'sq ft', contractQty: 400, rate: 6.5, procedureId: 'MS-WP-03', norm: { qty: 60, unit: 'sq ft', perPersonDay: 1 } })),
  }));
  await base.putWorkOrders(wos);
  for (let i = 0; i < 500; i++) {
    const issueKey = `HL-${i + 1}`;
    const wo = wos[i % 3];
    const day = i % 90;
    const snag: Snag = { issueKey, unitId: `A-${String(1 + (i % 40)).padStart(2, '0')}-${100 + i}`, room: 'Bath', discipline: 'plumbing', rawText: `Leak ${i}`, state: 'chain_complete', raisedBy: 'qa-1', raisedAt: dayIso(day - 1), woId: wo.woId, lane: 'proven', procedureId: proc.procedureId };
    const plan: FixPlan = { issueKey, procedureId: proc.procedureId, pageId: proc.pageId, pageVersion: String(proc.version), proposedBy: 'qa-1', proposalSource: 'seed', status: 'approved', approvedBy: 'ap-1', approvedAt: dayIso(day - 1), stages: proc.steps.map((s, n) => ({ seq: n + 1, stepId: s.stepId })) };
    await base.putSnag(snag);
    await base.putPlan(plan);
    const code = `B-${String(Math.floor(i / 3) % 100).padStart(3, '0')}`;
    for (const [n, s] of proc.steps.entries()) {
      const seq = n + 1;
      const r: StageRecord = { key: `${issueKey}#${seq}#1`, issueKey, seq, attempt: 1, stepId: s.stepId, photoKey: `${issueKey}/${seq}`, photoSha: `${issueKey}-${seq}`, pinRoom: 'Bath', recordedBy: 'ct-1', recordedAt: dayIso(day), pass: true };
      if (s.limit) Object.assign(r, { reading: 0, readingUnit: s.limit.unit });
      if (s.witness) Object.assign(r, { witnessBy: 'wt-1', witnessAt: dayIso(day), witnessDecision: 'witnessed' });
      if (s.crewMax !== undefined) r.crew = 2;
      if (s.material) Object.assign(r, { materialQty: 1, materialUnit: s.material.unit });
      if (s.quantity && s.kind === 'work') Object.assign(r, { qty: 10, qtyUnit: s.quantity.unit, boqCode: code });
      if (s.quantity && s.kind !== 'work') Object.assign(r, { measuredQty: 10, measuredBy: 'wt-1', measuredAt: dayIso(day), boqCode: code });
      await base.putRecord(r);
    }
  }
  for (const wo of wos) for (let d = 0; d < 90; d++) await base.putMuster({ key: `${wo.woId}#${dayIso(d).slice(0, 10)}`, woId: wo.woId, day: dayIso(d).slice(0, 10), headcount: 9, recordedBy: 'qa-1', recordedAt: dayIso(d) });
  const lines: RaLine[] = Array.from({ length: 150 }, (_, i) => {
    const code = `B-${String(i % 75).padStart(3, '0')}`;
    return i < 75
      ? { no: i + 1, description: `Membrane ${code}`, quantity: 60, unit: 'sq ft', rate: 6.5, amount: 390, part: 'boq', boqCode: code }
      : { no: i + 1, description: `Labour ${code}`, quantity: 2, unit: 'person-day', rate: 300, amount: 600, part: 'labour', boqCode: code };
  });
  await base.putRunningBill({ key: 'WO-1#RA-1', woId: 'WO-1', billNo: 'RA-1', currency: 'USD', lines, importedBy: 'ap-1', importedAt: dayIso(90), status: 'imported' });
  const { store, tally } = counting(base);
  const svc = new HandoverService({ store, jira: new FakeJira('HL'), confluence: new FakeConfluence(), jiraAdmin: new FakeJiraAdmin(), now: () => dayIso(90), rand: () => '1' });
  const me = { accountId: 'billing-1' };
  await svc.setActingRole(me, { role: 'approver' });
  return { svc, store, base, tally, me };
}

/** Runs one request and returns its reads and in-memory time. */
export async function measure<T>(tally: { reads: number }, fn: () => Promise<T>): Promise<{ out: T; reads: number; ms: number }> {
  const before = tally.reads;
  const t = performance.now();
  const out = await fn();
  return { out, reads: tally.reads - before, ms: performance.now() - t };
}

