// One punch item's share of its work order's bills, kept up to date on every write to the item's chain. The bill check,
// the running bill sheets and the BOQ cards read these (one query per work order) instead of every item's chain, so a
// 500-item project stays inside Forge's 25 s resolver limit. Pure, no Forge imports.
import type { FixPlan, SnagState } from './types';
import { billRows, type BillRow } from './bill';
import { stageStatuses, type GateInput } from './gate';
import type { QtyRecord } from './boq';
import { recoveryLines, type RecoveryLine } from './materialsFlow';

export type BillPart = {
  issueKey: string;
  woId: string;
  state: SnagState;
  /** The item's unit ("A-12-1204"): its floor gates retainage release (src/core/retention.ts). Parts saved before 17 Dec have none. */
  unitId?: string;
  /** Counts on the bill check and the BOQ: the proven lane, triaged, with a plan. */
  billable: boolean;
  /** Every crew or material claim on the item's steps (all dates; the reader picks a period). */
  rows: BillRow[];
  /** Every recorded step that carries a quantity. */
  qty: QtyRecord[];
  /** Steps verified, and the site day each step was recorded (for punch item lines on a running bill). */
  verified: number[];
  stepDays: Record<string, string>;
  /** The closed item this one came back after (the owner said it was not fixed). */
  comebackOf?: string;
  /** Materials issued beyond the allowance and not returned, from the reconciliation at sign-off (src/core/materialsFlow.ts). */
  recovery?: RecoveryLine[];
  at: string;
};

/** The item's part, from its chain. reviewer: an engineer's role, never a name. dayOf: the site's date of a time. */
export function billPart(c: GateInput & { plan?: FixPlan | null }, reviewer: (actor: string) => string, dayOf: (iso: string) => string, at: string): BillPart {
  const sn = c.snag;
  const billable = sn.lane !== 'quick' && sn.triage !== 'pending' && sn.triage !== 'rejected' && !!c.plan;
  const stages = stageStatuses(c);
  const qty: QtyRecord[] = [];
  const recovery = billable ? recoveryLines(sn, reviewer, dayOf) : [];
  for (const st of billable ? stages : []) {
    const r = st.record;
    if (!r || !st.step?.quantity) continue;
    qty.push({
      issueKey: sn.issueKey,
      seq: st.seq,
      day: dayOf(r.recordedAt),
      procedureId: c.procedure?.procedureId ?? c.plan?.procedureId,
      unit: st.step.quantity.unit,
      verified: st.status === 'verified',
      work: st.step.kind === 'work',
      unitId: sn.unitId,
      room: sn.room,
      ...(r.areaTag ? { area: r.areaTag } : {}),
      ...(r.boqCode ? { boqCode: r.boqCode } : {}),
      ...(r.qty !== undefined ? { qty: r.qty } : {}),
      ...(r.measuredQty !== undefined ? { measuredQty: r.measuredQty } : {}),
      ...(r.crew !== undefined ? { crew: r.crew } : {}),
    });
  }
  return {
    issueKey: sn.issueKey,
    woId: sn.woId,
    state: sn.state,
    unitId: sn.unitId,
    billable,
    rows: billable ? billRows(c, reviewer, {}, dayOf) : [],
    qty,
    verified: stages.filter((x) => x.status === 'verified').map((x) => x.seq),
    stepDays: Object.fromEntries(stages.filter((x) => x.record).map((x) => [String(x.seq), dayOf(x.record!.recordedAt)])),
    ...(sn.comebackOf ? { comebackOf: sn.comebackOf } : {}),
    ...(recovery.length ? { recovery } : {}),
    at,
  };
}
