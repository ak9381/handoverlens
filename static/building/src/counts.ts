// The sidebar's counts by the same rule as the dashboard's: an owner report the site team turned down ("not a
// defect") is not a punch item, so it is in neither count. Without this the tower said one more "Proven" than the
// Overview tiles for every turned-down report. Pure: tests/uiWords.test.ts runs it without a browser.

type Bucket = 'open' | 'fixing' | 'verified';
type Snag = { bucket: Bucket; triage?: string };
type Unit<S extends Snag> = { openSnags: number; fixingSnags: number; verifiedSnags: number; worst: 'none' | Bucket; snags: S[] };

const RANK: Record<Bucket, number> = { open: 3, fixing: 2, verified: 1 };

/** Each unit without its turned-down owner reports, with its counts and worst state worked out again. */
/** keep: a further filter (the severity filter); the units stay, with only the kept items counted. */
export function countedUnits<S extends Snag, U extends Unit<S>>(units: U[], keep?: (s: U["snags"][number]) => boolean): U[] {
  return units.map((u) => {
    if (!u.snags.some((s) => s.triage === 'rejected' || (keep && !keep(s)))) return u;
    const snags = u.snags.filter((s) => s.triage !== 'rejected' && (!keep || keep(s)));
    const n = (b: Bucket) => snags.filter((s) => s.bucket === b).length;
    const worst = snags.reduce<U['worst']>((w, s) => (w === 'none' || RANK[s.bucket] > RANK[w as Bucket] ? s.bucket : w), 'none');
    return { ...u, snags, openSnags: n('open'), fixingSnags: n('fixing'), verifiedSnags: n('verified'), worst };
  });
}

/** The three sidebar tiles, counted from the same units the list shows. */
export function unitStats(units: { snags: Snag[] }[]): Record<Bucket, number> {
  const all = units.flatMap((u) => u.snags);
  return { open: all.filter((s) => s.bucket === 'open').length, fixing: all.filter((s) => s.bucket === 'fixing').length, verified: all.filter((s) => s.bucket === 'verified').length };
}
