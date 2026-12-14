import { describe, expect, it } from 'vitest';
import { FIXER_TRADES, fixerTrade, licenceUrl, publicSearch, stateOfZip, fixerName, tradeLicenceUrl } from '../src/core/fixer';

describe('find a fixer (links only)', () => {
  it('builds the official Google Maps search URL for a trade near a ZIP, with no key', () => {
    expect(publicSearch('electrician', '78701')).toEqual({
      trade: 'electrician',
      zip: '78701',
      mapsUrl: 'https://www.google.com/maps/search/?api=1&query=electrician+near+78701',
      licenceUrl: 'https://www.tdlr.texas.gov/verify.htm',
      note: 'Results come from Google, not SmartSnagFix. We have not checked them.',
      mapsLine: '[Search for electricians near 78701 on Google Maps](https://www.google.com/maps/search/?api=1&query=electrician+near+78701)',
      licenceLine: '[Check the license](https://www.tdlr.texas.gov/verify.htm)',
    });
    expect(publicSearch('hvac', '10001')!.mapsUrl).toBe('https://www.google.com/maps/search/?api=1&query=HVAC+contractor+near+10001');
  });

  it('encodes every trade so nothing breaks out of the query', () => {
    for (const t of FIXER_TRADES) {
      const u = new URL(publicSearch(t, '30301')!.mapsUrl);
      expect(u.origin + u.pathname).toBe('https://www.google.com/maps/search/');
      expect(u.searchParams.get('api')).toBe('1');
      expect(u.searchParams.get('query')).toMatch(/ near 30301$/);
    }
  });

  it('maps the five disciplines and plain words to a fixer trade; anything else is refused', () => {
    expect(fixerTrade('plumbing')).toBe('plumber');
    expect(fixerTrade('Electrical')).toBe('electrician');
    expect(fixerTrade('mechanical')).toBe('HVAC contractor');
    expect(fixerTrade('roofing')).toBe('roofer');
    expect(fixerTrade('mold/water damage')).toBe('water damage and mold specialist');
    expect(fixerTrade('drywall/painter')).toBe('drywall and painting contractor');
    expect(fixerTrade('carpentry & more')).toBeUndefined();
    for (const t of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(fixerTrade(t)).toBeUndefined();
    expect(publicSearch('carpentry', '78701')).toBeNull();
  });

  it('refuses a ZIP that is not 5 digits', () => {
    for (const z of ['7870', '787011', 'abcde', '78701-1234', '', '78 01']) expect(publicSearch('plumber', z)).toBeNull();
  });

  it('knows the state from the ZIP prefix, Austin IRS and El Paso included', () => {
    expect(stateOfZip('78701')).toBe('TX');
    expect(stateOfZip('73301')).toBe('TX');
    expect(stateOfZip('79901')).toBe('TX');
    expect(stateOfZip('88510')).toBe('TX');
    expect(stateOfZip('73101')).toBe('OK');
    expect(stateOfZip('20001')).toBe('DC');
    expect(stateOfZip('90210')).toBe('CA');
    expect(stateOfZip('99501')).toBe('AK');
    expect(stateOfZip('96813')).toBe('HI');
    expect(stateOfZip('00601')).toBeUndefined();
    expect(stateOfZip('09001')).toBeUndefined();
  });

  it('covers all 50 states and DC', () => {
    const zips = ['35203', '99501', '85001', '72201', '90001', '80202', '06103', '19901', '20001', '33101', '30303', '96813', '83702', '60601', '46204', '50309', '66603', '40601', '70112', '04101', '21201', '02108', '48226', '55101', '39201', '63101', '59601', '68508', '89501', '03301', '07102', '87501', '10001', '27601', '58501', '43215', '73102', '97201', '15222', '02903', '29201', '57501', '37203', '78701', '84101', '05601', '23219', '98101', '25301', '53703', '82001'];
    expect(new Set(zips.map(stateOfZip)).size).toBe(51);
  });

  it('license lookup: Texas TDLR, else a search for the state lookup', () => {
    expect(licenceUrl('TX')).toBe('https://www.tdlr.texas.gov/verify.htm');
    expect(licenceUrl('OH')).toBe('https://www.google.com/search?q=OH%20contractor%20license%20lookup');
    expect(licenceUrl(undefined)).toMatch(/^https:\/\/www\.google\.com\/search\?q=state%20contractor/);
  });
});

// Live eval 14 Dec (F3, A01 to A12): the agent wrote "[text] (url)" with a space, so Rovo showed raw text. The action
// writes the Markdown lines itself; (F6, A06 to A12) it named trades by key ("a licensed drywall-painter").
describe('ready-made link lines and a plain trade name', () => {
  it('every trade gets Markdown links with no space between ] and (, and a URL with no space or bracket', () => {
    for (const t of FIXER_TRADES) {
      const s = publicSearch(t, '78701')!;
      expect(s.mapsLine).toBe(`[Search for ${s.trade}s near 78701 on Google Maps](${s.mapsUrl})`);
      if (s.licenceUrl) expect(s.licenceLine).toBe(`[Check the license](${s.licenceUrl})`);
      for (const u of [s.mapsUrl, s.licenceUrl ?? '']) expect(u).not.toMatch(/[\s()[\]]/);
    }
  });
  it('a plain trade name, never a key, and licensed only where a state license applies', () => {
    expect(fixerName('drywall-painter')).toEqual({ tradeLabel: 'drywall and painting', licensed: false });
    expect(fixerName('mold-water')).toEqual({ tradeLabel: 'mold and water damage', licensed: true });
    expect(fixerName('structural')).toEqual({ tradeLabel: 'structural engineer', licensed: true });
    expect(fixerName('electrical')).toEqual({ tradeLabel: 'electrician', licensed: true });
    expect(fixerName('roofer')).toEqual({ tradeLabel: 'roofer', licensed: false });
    expect(fixerName('astrologer')).toBeUndefined();
    for (const t of FIXER_TRADES) expect(fixerName(t)!.tradeLabel).not.toMatch(/-/);
  });
});

// Live retest 15 Dec A06, A09, A11, A12: "Check the license" went to TDLR for painters, a general contractor and an
// engineer. TDLR licenses none of them; Texas engineers are on the TBPELS roster.
describe('G2: a license link only for a licensed trade, from the board for that trade', () => {
  const line = (trade: string, zip: string) => publicSearch(trade, zip)!.licenceLine;
  const TDLR = '[Check the license](https://www.tdlr.texas.gov/verify.htm)';
  it('Texas (A01, A07, A09): TDLR for electrician, HVAC and mold; TSBPE for plumber; TBPELS for engineers', () => {
    expect(line('electrician', '78701')).toBe(TDLR);
    expect(line('hvac', '78701')).toBe(TDLR);
    expect(line('mold-water', '78701')).toBe(TDLR);
    expect(line('plumber', '78701')).toBe('[Check the license](https://tsbpe.texas.gov/find-a-licenseregistration/)');
    expect(line('structural-engineer', '78701')).toBe('[Check the license](https://pels.texas.gov/roster/pesearch.html)');
  });
  it('Texas (A06, A11, A12): no license line for drywall and painting, a general contractor or a roofer', () => {
    for (const t of ['drywall-painter', 'general-contractor', 'roofer']) {
      expect(line(t, '78701')).toBeUndefined();
      expect(publicSearch(t, '78701')!.licenceUrl).toBeUndefined();
    }
  });
  it('California and Florida keep their boards for the trades they license; engineers there get none', () => {
    for (const t of ['electrician', 'hvac', 'plumber']) expect(line(t, '90001')).toBe(`[Check the license](${licenceUrl('CA')})`);
    for (const t of ['mold-water', 'structural-engineer', 'drywall-painter', 'roofer']) expect(line(t, '90001')).toBeUndefined();
    for (const t of ['electrician', 'hvac', 'plumber', 'mold-water']) expect(line(t, '33101')).toBe(`[Check the license](${licenceUrl('FL')})`);
    for (const t of ['structural-engineer', 'general-contractor']) expect(line(t, '33101')).toBeUndefined();
  });
  it('any other state, or an unknown trade: no license line', () => {
    for (const t of FIXER_TRADES) expect(line(t, '10001')).toBeUndefined();
    expect(tradeLicenceUrl('astrologer', 'TX')).toBeUndefined();
    expect(tradeLicenceUrl('electrician', undefined)).toBeUndefined();
    expect(tradeLicenceUrl('toString', 'TX')).toBeUndefined();
  });
});
