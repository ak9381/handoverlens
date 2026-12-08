// Units as people type them on bills and BOQs: "gallons" is gal, "person-day" is labour. Pure, no Forge imports.
const LABOUR_UNIT = /^(person|man|worker|labou?r|crew)?[- ]?(days?|pd|md)$|^p\.?d\.?$|^m\.?d\.?$|^(person|man)[- ]?days?$/i;
const UNIT_ALIASES: Record<string, string> = { gallon: 'gal', gallons: 'gal', gals: 'gal', bags: 'bag', feet: 'ft', foot: 'ft', lbs: 'lb', pound: 'lb', pounds: 'lb', litre: 'l', litres: 'l', liter: 'l', liters: 'l', nos: 'no', each: 'no', ea: 'no', sqft: 'sq ft', 'sq. ft': 'sq ft', 'sq.ft': 'sq ft', 'square feet': 'sq ft', 'sf': 'sq ft' };
export const normUnit = (u: string) => {
  const s = u.trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
  return UNIT_ALIASES[s] ?? s;
};
export const isLabourUnit = (u: string) => LABOUR_UNIT.test(u.trim());
