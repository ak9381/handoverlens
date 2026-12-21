// "Who can fix this": contractors who cover the home, for one trade, ranked by work proven first time, then by
// distance. Straight-line miles between ZIP centres; no map service, no GPS, no model. Pure, no Forge imports.
import type { Scorecard } from './scorecard';
import { SMALL_N } from './scorecard';
import { bearingDeg } from './proofmap';
import { ZIP_ALPHABET, ZIP_PACKED } from './zipPoints';

export type Point = { lat: number; lng: number };

/**
 * Every US ZIP Code Tabulation Area's internal point, from the US Census Bureau ZCTA Gazetteer (public domain), rounded
 * to 3 decimals and packed in zipPoints.ts (scripts/zip-points.mjs). Unpacked once, on first use. An unknown ZIP (a
 * PO box only ZIP, a new one, a typo) gives no distance, never a guess.
 */
let zipTable: Map<number, Point> | undefined;
function zipPoints(): Map<number, Point> {
  if (zipTable) return zipTable;
  const base = ZIP_ALPHABET.length / 2;
  const digit = new Map([...ZIP_ALPHABET].map((c, i) => [c, i]));
  const table = new Map<number, Point>();
  const v = [0, 0, 0];
  let i = 0;
  // Each row is three numbers (code, latitude and longitude in thousandths), each the zigzagged difference from the row before.
  while (i < ZIP_PACKED.length) {
    for (let k = 0; k < 3; k++) {
      let z = 0;
      let scale = 1;
      for (;;) {
        const d = digit.get(ZIP_PACKED[i++])!;
        if (d < base) { z += d * scale; break; }
        z += (d - base) * scale;
        scale *= base;
      }
      v[k] += z % 2 ? -(z + 1) / 2 : z / 2;
    }
    table.set(v[0], { lat: v[1] / 1000, lng: v[2] / 1000 });
  }
  zipTable = table;
  return table;
}

export const MAX_RADIUS_MILES = 100;

/** One contractor in the directory. Work order contractors are added from the work orders; others are typed in. */
export type DirectoryEntry = {
  name: string;
  /** Disciplines: plumbing, electrical, architectural, structural, mechanical. */
  trades: string[];
  baseZip: string;
  /** How far from base they take work, in miles (1 to 100). */
  radiusMiles: number;
  licence?: string;
  /** An approved fixer from the fixer network: the item can send them the job (sendItemJob). */
  fixer?: true;
};

export type NearbyContractor = {
  name: string;
  /** Rounded to 0.1 mile; absent when either ZIP is not a Census ZIP code area. */
  miles?: number;
  /** Compass bearing from the home to the contractor's base, 0 is north; present whenever miles is. For the drawn map. */
  bearing?: number;
  onWorkOrder: boolean;
  closed: number;
  provenFirstTime: number;
  /** "7 of 8 proven first time", "92% proven first time", or "No closed work here yet". */
  proofLine: string;
  /** 0..1 for the small bar; absent with no closed work. */
  proofShare?: number;
  licence?: string;
  /** In the fixer network: no work order is needed to send them the job. */
  fixer?: true;
  /** This contractor handed this punch item back ("not our work"): sorted last, and the resolver returns it apart. */
  handedBack?: true;
};

export function zipPoint(zip: string | undefined): Point | undefined {
  const z = String(zip ?? '').trim().slice(0, 5);
  return /^\d{5}$/.test(z) ? zipPoints().get(Number(z)) : undefined;
}

/** Great-circle distance in miles (haversine). */
export function milesBetween(a: Point, b: Point): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function proofLine(provenFirstTime: number, closed: number): string {
  if (!closed) return 'No proven work here yet';
  return closed < SMALL_N ? `${provenFirstTime} of ${closed} proven first time` : `${Math.round((100 * provenFirstTime) / closed)}% proven first time`;
}

/** Checks a typed-in directory entry; returns the problem in plain words, or null. */
export function entryProblem(e: Partial<DirectoryEntry>): string | null {
  if (!e.name || !String(e.name).trim()) return 'Give the contractor a name.';
  if (!Array.isArray(e.trades) || !e.trades.length) return `Pick at least one trade for ${e.name}.`;
  if (!/^\d{5}$/.test(String(e.baseZip ?? '').trim())) return `Give ${e.name} a 5-digit ZIP code.`;
  const r = Number(e.radiusMiles);
  if (!Number.isFinite(r) || r < 1 || r > MAX_RADIUS_MILES) return `Give ${e.name} a distance they cover, 1 to ${MAX_RADIUS_MILES} miles.`;
  return null;
}

/**
 * Contractors for one trade who cover the home. Work order contractors always count as covering it (they are already
 * hired for this property). Order: proven first time share (closed work only), then distance, then name; contractors
 * with no closed work here come after, nearest first. A contractor who handed this punch item back goes last and is
 * flagged, so the list never leads with the one who said it is not their work (splitHandedBack takes it out).
 */
/**
 * The ranked list without whoever handed the item back, and those apart: the ranking rule ("proven first time, then
 * distance") stays true, and the screen shows them in their own "Handed back" row, still pickable.
 */
export function splitHandedBack(list: NearbyContractor[]): { nearby: NearbyContractor[]; handedBack: NearbyContractor[] } {
  return { nearby: list.filter((x) => !x.handedBack), handedBack: list.filter((x) => x.handedBack) };
}

export function rankNearby(p: { homeZip?: string; trade: string; directory: DirectoryEntry[]; workOrderNames: string[]; cards: Scorecard[]; handedBack?: string[] }): NearbyContractor[] {
  const back = new Set(p.handedBack ?? []);
  const home = zipPoint(p.homeZip);
  const onWo = new Set(p.workOrderNames);
  const byName = new Map<string, DirectoryEntry>();
  for (const e of p.directory) if (e.trades.includes(p.trade)) byName.set(e.name, e);
  for (const n of onWo) if (!byName.has(n)) byName.set(n, { name: n, trades: [p.trade], baseZip: '', radiusMiles: MAX_RADIUS_MILES });
  const out: NearbyContractor[] = [];
  for (const e of byName.values()) {
    const base = zipPoint(e.baseZip);
    const miles = home && base ? Math.round(milesBetween(home, base) * 10) / 10 : undefined;
    const covers = onWo.has(e.name) || (miles !== undefined && miles <= e.radiusMiles);
    if (!covers) continue;
    const card = p.cards.find((c) => c.contractor === e.name && c.discipline === p.trade);
    const closed = card?.closed ?? 0;
    const provenFirstTime = Math.max(0, closed - new Set(card?.comebacks.map((c) => c.of) ?? []).size);
    out.push({
      name: e.name,
      ...(home && base && miles !== undefined ? { miles, bearing: bearingDeg(home, base) } : {}),
      onWorkOrder: onWo.has(e.name),
      closed,
      provenFirstTime,
      proofLine: proofLine(provenFirstTime, closed),
      ...(closed ? { proofShare: provenFirstTime / closed } : {}),
      ...(e.licence ? { licence: e.licence } : {}),
      ...(back.has(e.name) ? { handedBack: true as const } : {}),
      ...(e.fixer ? { fixer: true as const } : {}),
    });
  }
  const far = (x: NearbyContractor) => x.miles ?? Number.POSITIVE_INFINITY;
  return out.sort((a, b) =>
    (a.handedBack ? 1 : 0) - (b.handedBack ? 1 : 0) ||
    (b.closed ? 1 : 0) - (a.closed ? 1 : 0) ||
    (b.proofShare ?? 0) - (a.proofShare ?? 0) ||
    far(a) - far(b) ||
    a.name.localeCompare(b.name));
}
