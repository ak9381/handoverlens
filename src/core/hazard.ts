// A live hazard in a report's own words: sparks, burning, gas, smoke, or water near power. Rules, not a model: the
// mark only puts the report in front of QA first; QA still triages it. Raw words are read, never changed.
export const HAZARD_SIGNS = /\b(spark(s|ed|ing)?|burn(ing|t|ed)?( smell)?|scorch(ed|ing)?|smell(s)? of (gas|burning|smoke)|gas (leak|smell)|smoke(?! (alarm|detector))|smoking)\b/i;

/** Water and power in the same report: a leak at a light, water in an outlet, a wet breaker panel. */
const WATER = /\b(water|wet|leak(s|ing)?|drip(s|ping)?|flood(ed|ing)?)\b/i;
const POWER = /\b(outlet|socket|switch|light( fitting| fixture)?|lamp|breaker|fuse|wiring|wires?|electric(al)?|power)\b/i;

export function isHazard(words: string): boolean {
  return HAZARD_SIGNS.test(words) || (WATER.test(words) && POWER.test(words));
}
