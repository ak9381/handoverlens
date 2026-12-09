// "Who can fix this": contractors who cover the home, for one trade, ranked by work proven first time, then by
// distance. Straight-line miles between ZIP centres; no map service, no GPS, no model. Pure, no Forge imports.
import type { Scorecard } from './scorecard';
import { SMALL_N } from './scorecard';
import { bearingDeg } from './proofmap';

export type Point = { lat: number; lng: number };

/**
 * Approximate centres of the ZIP codes the demo uses (Austin, Texas), from the public US Census ZIP (ZCTA) centres,
 * rounded to 3 decimals. shortcut: a small table, not every US ZIP; an unknown ZIP gives no distance, never a guess.
 */
export const ZIP_POINTS: Record<string, Point> = {
  '78701': { lat: 30.271, lng: -97.743 },
  '78702': { lat: 30.263, lng: -97.716 },
  '78703': { lat: 30.293, lng: -97.766 },
  '78704': { lat: 30.243, lng: -97.766 },
  '78705': { lat: 30.293, lng: -97.739 },
  '78721': { lat: 30.271, lng: -97.683 },
  '78723': { lat: 30.305, lng: -97.686 },
  '78741': { lat: 30.232, lng: -97.721 },
  '78744': { lat: 30.181, lng: -97.739 },
  '78745': { lat: 30.206, lng: -97.796 },
  '78748': { lat: 30.163, lng: -97.823 },
  '78751': { lat: 30.310, lng: -97.723 },
  '78753': { lat: 30.365, lng: -97.674 },
  '78757': { lat: 30.352, lng: -97.734 },
  '78758': { lat: 30.388, lng: -97.707 },
  '78613': { lat: 30.505, lng: -97.820 },
  '78660': { lat: 30.439, lng: -97.620 },
  '78664': { lat: 30.515, lng: -97.668 },
};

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
};

export type NearbyContractor = {
  name: string;
  /** Rounded to 0.1 mile; absent when either ZIP is not in the table. */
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
  /** This contractor handed this punch item back ("not our work"): sorted last, and the resolver returns it apart. */
  handedBack?: true;
};

export const zipPoint = (zip: string | undefined): Point | undefined => (zip ? ZIP_POINTS[zip.trim().slice(0, 5)] : undefined);

/** Great-circle distance in miles (haversine). */
export function milesBetween(a: Point, b: Point): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function proofLine(provenFirstTime: number, closed: number): string {
  if (!closed) return 'No closed work here yet';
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
