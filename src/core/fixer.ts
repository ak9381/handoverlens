// "Find a fixer" for someone outside the builder: a Google Maps search link for a trade near a ZIP and the state's
// license lookup. Links only: SmartSnagFix never fetches, stores, ranks or names a real business. Official Maps URLs
// need no key and cost nothing (developers.google.com/maps/documentation/urls/get-started). Pure, no Forge imports.

/** Fixer trades: what the person searches for (singular; the agent adds "s"). */
const TRADES: Record<string, string> = {
  roofer: 'roofer',
  plumber: 'plumber',
  electrician: 'electrician',
  hvac: 'HVAC contractor',
  'general-contractor': 'general contractor',
  'drywall-painter': 'drywall and painting contractor',
  'mold-water': 'water damage and mold specialist',
  'structural-engineer': 'structural engineer',
};
/** The five SmartSnagFix disciplines and plain words a model may send, to the fixer trade. */
const ALIASES: Record<string, string> = {
  plumbing: 'plumber', electrical: 'electrician', mechanical: 'hvac', architectural: 'general-contractor', structural: 'structural-engineer',
  roofing: 'roofer', roof: 'roofer', 'general contractor': 'general-contractor', drywall: 'drywall-painter', painter: 'drywall-painter',
  painting: 'drywall-painter', 'drywall/painter': 'drywall-painter', mold: 'mold-water', 'water damage': 'mold-water', 'mold/water damage': 'mold-water',
  'structural engineer': 'structural-engineer',
};
export const FIXER_TRADES = Object.keys(TRADES);
/** The trade's plain name for the reply, and whether a state license applies (Texas licenses these; engineers are PEs). */
const NAMES: Record<string, [string, boolean]> = {
  roofer: ['roofer', false], plumber: ['plumber', true], electrician: ['electrician', true], hvac: ['HVAC', true],
  'general-contractor': ['general contractor', false], 'drywall-painter': ['drywall and painting', false],
  'mold-water': ['mold and water damage', true], 'structural-engineer': ['structural engineer', true],
};

/** The fixer trade key (roofer, hvac, ...) for a key, a discipline or plain words; undefined when unknown. */
export function fixerTradeKey(input: string): string | undefined {
  const t = String(input ?? '').toLowerCase().trim().replace(/\s+/g, ' ');
  return Object.hasOwn(TRADES, t) ? t : Object.hasOwn(ALIASES, t) ? ALIASES[t] : undefined;
}
export function fixerTrade(input: string): string | undefined {
  const key = fixerTradeKey(input);
  return key ? TRADES[key] : undefined;
}

export function fixerName(input: string): { tradeLabel: string; licensed: boolean } | undefined {
  const key = fixerTradeKey(input);
  return key ? { tradeLabel: NAMES[key][0], licensed: NAMES[key][1] } : undefined;
}

export const validZip = (zip: string) => /^\d{5}$/.test(String(zip ?? '').trim());

/** First three ZIP digits to state, USPS prefix ranges for the 50 states and DC (territories and military: none). */
const PREFIX: [number, number, string][] = [
  [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 54, 'VT'], [55, 55, 'MA'], [56, 59, 'VT'], [60, 69, 'CT'],
  [70, 89, 'NJ'], [100, 149, 'NY'], [5, 5, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'], [200, 200, 'DC'], [201, 201, 'VA'], [202, 205, 'DC'],
  [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'], [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [398, 399, 'GA'],
  [320, 339, 'FL'], [341, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'], [386, 397, 'MS'], [400, 427, 'KY'], [430, 459, 'OH'],
  [460, 479, 'IN'], [480, 499, 'MI'], [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [569, 569, 'DC'], [570, 577, 'SD'],
  [580, 588, 'ND'], [590, 599, 'MT'], [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'],
  [716, 729, 'AR'], [730, 732, 'OK'], [733, 733, 'TX'], [734, 749, 'OK'], [750, 799, 'TX'], [885, 885, 'TX'], [800, 816, 'CO'],
  [820, 831, 'WY'], [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [889, 898, 'NV'], [900, 961, 'CA'],
  [967, 968, 'HI'], [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK'],
];
export function stateOfZip(zip: string): string | undefined {
  if (!validZip(zip)) return undefined;
  const p = Number(String(zip).trim().slice(0, 3));
  return PREFIX.find(([a, b]) => p >= a && p <= b)?.[2];
}

/** State contractor license lookups we have checked by hand. Others get a plain web search for the state's lookup. */
const LICENCE: Record<string, string> = {
  TX: 'https://www.tdlr.texas.gov/verify.htm',
  CA: 'https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/CheckLicense.aspx',
  FL: 'https://www.myfloridalicense.com/wl11.asp',
};
export function licenceUrl(state: string | undefined): string {
  return (state && Object.hasOwn(LICENCE, state) ? LICENCE[state] : undefined) ?? `https://www.google.com/search?q=${encodeURIComponent(`${state ?? 'state'} contractor license lookup`)}`;
}

/** The board that licenses each trade, per state, checked by hand (live retest 15 Dec: TDLR shown for painters and
 * engineers). A trade with no state license, or a state or trade not listed here, gets no license link. */
const TDLR = 'https://www.tdlr.texas.gov/verify.htm';
const CSLB = LICENCE.CA;
const DBPR = LICENCE.FL;
const BOARD: Record<string, Record<string, string>> = {
  TX: { electrician: TDLR, hvac: TDLR, 'mold-water': TDLR, plumber: 'https://tsbpe.texas.gov/find-a-licenseregistration/', 'structural-engineer': 'https://pels.texas.gov/roster/pesearch.html' },
  CA: { electrician: CSLB, hvac: CSLB, plumber: CSLB },
  FL: { electrician: DBPR, hvac: DBPR, plumber: DBPR, 'mold-water': DBPR },
};
/** The license lookup for a trade in a state, only where that trade is licensed and we know its board. */
export function tradeLicenceUrl(tradeInput: string, state: string | undefined): string | undefined {
  const key = fixerTradeKey(tradeInput);
  if (!key || !NAMES[key][1] || !state || !Object.hasOwn(BOARD, state)) return undefined;
  return Object.hasOwn(BOARD[state], key) ? BOARD[state][key] : undefined;
}

/** mapsLine and licenceLine: the Markdown links ready to quote, so the agent never writes a URL itself. */
export type PublicSearch = { trade: string; zip: string; mapsUrl: string; licenceUrl?: string; note: string; mapsLine: string; licenceLine?: string };
export const PUBLIC_NOTE = 'Results come from Google, not SmartSnagFix. We have not checked them.';

/** null when the trade is not one we know or the ZIP is not 5 digits: the caller says which. */
export function publicSearch(tradeInput: string, zipInput: string): PublicSearch | null {
  const trade = fixerTrade(tradeInput);
  const zip = String(zipInput ?? '').trim();
  if (!trade || !validZip(zip)) return null;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${trade} near ${zip}`).replace(/%20/g, '+')}`;
  const licence = tradeLicenceUrl(tradeInput, stateOfZip(zip));
  return { trade, zip, mapsUrl, ...(licence ? { licenceUrl: licence } : {}), note: PUBLIC_NOTE, mapsLine: `[Search for ${trade}s near ${zip} on Google Maps](${mapsUrl})`, ...(licence ? { licenceLine: `[Check the license](${licence})` } : {}) };
}
