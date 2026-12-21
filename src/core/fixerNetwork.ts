// The fixer network: fixers who joined through the builder's help center, ranked by miles with the same code as the
// contractor directory, and the offer states of one job. Pure, no Forge imports. See
// docs/superpowers/specs/2026-12-14-fixer-network-design.md.
import { MAX_RADIUS_MILES, rankNearby, type DirectoryEntry } from './nearby';
import { FIXER_TRADES, fixerTradeKey, licenceUrl, stateOfZip, validZip } from './fixer';

export type FixerStatus = 'pending' | 'approved' | 'declined';
export type Fixer = {
  id: string;
  name: string;
  /** Fixer trade keys (src/core/fixer.ts FIXER_TRADES). */
  trades: string[];
  baseZip: string;
  radiusMiles: number;
  licence: string;
  /** Two letter state that issued the license. */
  licenceState: string;
  contact: string;
  /** Ticked "Show my business to people nearby who ask SmartSnagFix" (src/core/publicDirectory.ts). */
  publish?: true;
  accountId?: string;
  joinRequestKey?: string;
  status: FixerStatus;
  fictional?: true;
  decidedBy?: string;
  decidedAt?: string;
};

export type OfferStatus = 'sent' | 'quoted' | 'declined' | 'chosen' | 'not_chosen' | 'done';
/** done: the chosen fixer finished and added a photo of the work (finishedPhotoKey). The fixer never closes or signs. */
export type Offer = { fixerId: string; name: string; miles?: number; /** Compass bearing from the home, for the distance rings. */ bearing?: number; requestKey?: string; status: OfferStatus; price?: number; earliest?: string; repliedAt?: string; demoReply?: true; finishedPhotoKey?: string; doneAt?: string };
export type FixerJob = {
  jobId: string;
  by: string;
  trade: string;
  zip: string;
  area: string;
  defect: string;
  answers: string;
  photoRead: string;
  /** Sent from the person's own punch item: that item, and its photo the fixers see. */
  issueKey?: string;
  photoKey?: string;
  at: string;
  offers: Offer[];
  pickedFixerId?: string;
  /** QA's look at the picked fixer's done photo: it looks done, or not. Never closes or signs anything (the gate does). */
  check?: { ok: boolean; by: string; at: string };
  trail: { at: string; text: string }[];
};

/**
 * The one price a job shows beside its item (the Money lens, the record): the picked fixer's quote, else the lowest
 * quote in with "from". As quoted by the fixer, never added to anything certified.
 */
export function jobQuote(job: Pick<FixerJob, 'offers' | 'pickedFixerId'>): { fixer: string; amount: number; picked: boolean; from?: true } | undefined {
  const picked = job.offers.find((o) => o.fixerId === job.pickedFixerId);
  if (picked?.price !== undefined) return { fixer: picked.name, amount: picked.price, picked: true };
  const quoted = job.offers.filter((o) => o.price !== undefined && o.status === 'quoted').sort((a, b) => a.price! - b.price!);
  return quoted.length ? { fixer: quoted[0].name, amount: quoted[0].price!, picked: false, ...(quoted.length > 1 ? { from: true as const } : {}) } : undefined;
}

/** "Leakwise Plumbing quoted $180, picked": the fixer's own price, as quoted. */
export const fixerQuoteWords = (q: { fixer: string; amount: number; picked: boolean; from?: true }) => `${q.fixer} quoted ${q.from ? 'from ' : ''}$${q.amount}${q.picked ? ', picked' : ''}`;

export const JOBS_PER_DAY = 3;
export const FIXERS_PER_JOB = 3;
export const FICTIONAL_FIXERS = 'These fixers come with Skyline. On your own property these are fixers who joined through your help center.';

const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));

/** A fixer's own form from the portal, checked. Returns the fields or the problem in plain words. */
export function fixerForm(p: Record<string, unknown>): { ok: true; value: Pick<Fixer, 'name' | 'trades' | 'baseZip' | 'radiusMiles' | 'licence' | 'licenceState' | 'contact' | 'publish'> } | { ok: false; problem: string } {
  const name = clean(p.name, 80);
  const trades = (Array.isArray(p.trades) ? p.trades : String(p.trades ?? '').split(',')).map((t) => clean(t, 40).toLowerCase()).filter(Boolean);
  const baseZip = clean(p.baseZip, 10);
  const radiusMiles = Number(p.radiusMiles);
  const licence = clean(p.licence, 40);
  const licenceState = clean(p.licenceState, 2).toUpperCase();
  const contact = clean(p.contact, 120);
  if (!name) return { ok: false, problem: 'Give your business name.' };
  if (!trades.length || trades.some((t) => !FIXER_TRADES.includes(t))) return { ok: false, problem: `Pick your trades from: ${FIXER_TRADES.join(', ')}.` };
  if (!validZip(baseZip)) return { ok: false, problem: 'Give the 5 digit ZIP you work from.' };
  if (!Number.isInteger(radiusMiles) || radiusMiles < 1 || radiusMiles > MAX_RADIUS_MILES) return { ok: false, problem: `Give how far you travel, 1 to ${MAX_RADIUS_MILES} miles.` };
  if (!/^[A-Za-z0-9-]{3,40}$/.test(licence)) return { ok: false, problem: 'Give your license number as it is printed (letters, numbers and dashes).' };
  if (!STATES.has(licenceState)) return { ok: false, problem: 'Give the two letter state that issued your license, like TX.' };
  if (contact.length < 5) return { ok: false, problem: 'Give a phone number or email the person can reach you on.' };
  return { ok: true, value: { name, trades: [...new Set(trades)], baseZip, radiusMiles, licence, licenceState, contact, ...(p.publish === true ? { publish: true as const } : {}) } };
}

/** The state lookup for a fixer's license: the issuing state first, else the state of their base ZIP. */
export const fixerLicenseUrl = (f: Pick<Fixer, 'licenceState' | 'baseZip'>) => licenceUrl(f.licenceState || stateOfZip(f.baseZip));

/** Up to n approved fixers of the trade who cover the ZIP, nearest first (rankNearby with no work orders or records). */
export function nearestFixers(fixers: Fixer[], trade: string, zip: string, n = FIXERS_PER_JOB): { fixer: Fixer; miles?: number; bearing?: number }[] {
  const approved = fixers.filter((f) => f.status === 'approved');
  const byId = new Map(approved.map((f) => [f.id, f]));
  return rankNearby({ homeZip: zip, trade, directory: approved.map((f) => ({ name: f.id, trades: f.trades, baseZip: f.baseZip, radiusMiles: f.radiusMiles })), workOrderNames: [], cards: [] })
    .slice(0, n)
    .map((r) => ({ fixer: byId.get(r.name)!, ...(r.miles !== undefined ? { miles: r.miles, ...(r.bearing !== undefined ? { bearing: r.bearing } : {}) } : {}) }));
}

/**
 * The approved fixers who do a discipline's work, as contractor directory entries, so "Who can fix this" ranks them on
 * a site whose directory nobody typed in. Names already in the directory are left to it.
 */
export function approvedDirectory(fixers: Fixer[], discipline: string, known: string[] = []): DirectoryEntry[] {
  const key = fixerTradeKey(discipline);
  const seen = new Set(known);
  return fixers
    .filter((f) => f.status === 'approved' && key && f.trades.includes(key) && !seen.has(f.name))
    .map((f) => ({ name: f.name, trades: [discipline], baseZip: f.baseZip, radiusMiles: f.radiusMiles, ...(f.licence ? { licence: `License ${f.licenceState} ${f.licence}` } : {}), fixer: true as const }));
}

/** A fixer's reply: a price and an earliest date, or a decline. Only an offer still waiting takes one. */
export function replyTo(o: Offer, p: { decline?: boolean; price?: unknown; earliest?: unknown }, at: string, today: string): { ok: true; offer: Offer } | { ok: false; problem: string } {
  if (o.status === 'chosen' || o.status === 'not_chosen') return { ok: false, problem: 'The person already picked a fixer for this job.' };
  if (o.status !== 'sent') return { ok: false, problem: 'You already replied to this job.' };
  if (p.decline) return { ok: true, offer: { ...o, status: 'declined', repliedAt: at } };
  const price = Number(p.price);
  const earliest = String(p.earliest ?? '');
  if (!Number.isFinite(price) || price <= 0 || price > 1_000_000 || Math.round(price * 100) !== price * 100) return { ok: false, problem: 'Give a price in dollars, like 450.' };
  if (!/^\d{4}-\d\d-\d\d$/.test(earliest) || Number.isNaN(Date.parse(earliest)) || earliest < today) return { ok: false, problem: 'Give the earliest date you can start, today or later.' };
  return { ok: true, offer: { ...o, status: 'quoted', price, earliest, repliedAt: at } };
}

/** The person picks one fixer who quoted. Everyone else still open or quoted is not chosen. A job is picked once. */
export function pickOffer(job: FixerJob, fixerId: string, at: string): { ok: true; job: FixerJob } | { ok: false; problem: string } {
  if (job.pickedFixerId) return { ok: false, problem: 'You already picked a fixer for this job.' };
  const o = job.offers.find((x) => x.fixerId === fixerId);
  if (!o) return { ok: false, problem: 'That fixer was not sent this job.' };
  if (o.status !== 'quoted') return { ok: false, problem: `${o.name} has not sent a price for this job.` };
  const offers = job.offers.map((x): Offer => (x.fixerId === fixerId ? { ...x, status: 'chosen' } : x.status === 'sent' || x.status === 'quoted' ? { ...x, status: 'not_chosen' } : x));
  return { ok: true, job: { ...job, offers, pickedFixerId: fixerId, trail: [...job.trail, { at, text: `You picked ${o.name}.` }] } };
}

/** The chosen fixer's Done: only after the person picked them, only with a photo of the finished work, once. */
export function finishOffer(o: Offer, finishedPhotoKey: string | undefined, at: string): { ok: true; offer: Offer } | { ok: false; problem: string } {
  if (o.status === 'done') return { ok: false, problem: 'You marked this job done already.' };
  if (o.status !== 'chosen') return { ok: false, problem: 'Done comes after the person picks you for this job.' };
  if (!finishedPhotoKey) return { ok: false, problem: 'Add a photo of the finished work first.' };
  return { ok: true, offer: { ...o, status: 'done', finishedPhotoKey, doneAt: at } };
}
