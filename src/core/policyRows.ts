// The approved Materials policy's rows, read by material: what the money screens need, apart from the page parser in
// ./materialsPolicy, so a screen that shows a recovery or a wastage does not load the HTML parser.
import type { MaterialsPolicy, PinnedPolicy, RecoverFrom } from './materialsPolicy';

const lower = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export const rowFor = <T extends { category: string } | { material: string }>(rows: T[] | undefined, name: string): T | undefined =>
  rows?.find((r) => lower('category' in r ? r.category : r.material) === lower(name));

/** The wastage the policy allows on top of the procedure's allowance. Not on the policy: 0, and onPolicy says so. */
export function wastageOf(policy: MaterialsPolicy | undefined, name: string): { pct: number; shortUsePct?: number; onPolicy: boolean } {
  const row = rowFor(policy?.wastage, name);
  return row ? { pct: row.pct, ...(row.shortUsePct !== undefined ? { shortUsePct: row.shortUsePct } : {}), onPolicy: true } : { pct: 0, onPolicy: false };
}

/** How an excess is recovered. The multiplier is 1 unless the company wrote another. */
export function recoveryOf(policy: MaterialsPolicy | undefined, name: string): { multiplier: number; recoverFrom: RecoverFrom; noticeDays: number; onPolicy: boolean } {
  const row = rowFor(policy?.recovery, name);
  return row ? { multiplier: row.multiplier, recoverFrom: row.recoverFrom, noticeDays: row.noticeDays, onPolicy: true } : { multiplier: 1, recoverFrom: 'pay application', noticeDays: 0, onPolicy: false };
}

/** "Materials policy v3, Membrane" */
export const policyCite = (pinned: Pick<PinnedPolicy, 'version'> | undefined, material?: string): string | undefined =>
  pinned ? `Materials policy v${pinned.version}${material ? `, ${material}` : ''}` : undefined;
