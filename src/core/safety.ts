// Every hazard rule in one place, from fixed rules and never from a model's words: the safety line for a danger at
// home (the public phone page, remote-agent/src/public.ts, and the owner's report, src/core/ownerNext.ts), the live
// hazard mark that puts a report in front of QA first (isHazard, read by hazard.ts callers), and the urgent words that
// set a one-day target (URGENT_SIGNS, read by gate.ts callers). Raw words are read, never changed. Pure, no Forge imports.
export const HAZARDS = ['none', 'electric', 'water', 'gas', 'fire', 'structure'] as const;
export type Hazard = (typeof HAZARDS)[number];
/** Fixed rules, never model words. 911 only for fire (fire, smoke, sparks) and gas. */
export const SAFETY: Record<Hazard, string> = {
  none: '',
  fire: 'Get everyone out now and call 911.',
  gas: 'Leave the home now and call 911 from outside. Do not switch anything on or off.',
  electric: 'Make it safe first. Switch off the breaker for that area and keep away from it.',
  water: 'Make it safe first. Turn off the water at the main valve.',
  structure: 'Make it safe first. Keep everyone away from that area.',
};

/** A live hazard in a report's own words: sparks, burning, gas, smoke. The mark only puts it in front of QA first. */
export const HAZARD_SIGNS = /\b(spark(s|ed|ing)?|burn(ing|t|ed)?( smell)?|scorch(ed|ing)?|smell(s)? of (gas|burning|smoke)|gas (leak|smell)|smoke(?! (alarm|detector))|smoking)\b/i;
/** Water and power in the same report: a leak at a light, water in an outlet, a wet breaker panel. */
const WATER = /\b(water|wet|leak(s|ing)?|drip(s|ping)?|flood(ed|ing)?)\b/i;
const POWER = /\b(outlet|socket|switch|light( fitting| fixture)?|lamp|breaker|fuse|wiring|wires?|electric(al)?|power)\b/i;
const waterNearPower = (words: string) => WATER.test(words) && POWER.test(words);

export function isHazard(words: string): boolean {
  return HAZARD_SIGNS.test(words) || waterNearPower(words);
}

/** Needs someone today: water running, no power, no heat, sparks, gas. Sets a one-day target. */
export const URGENT_SIGNS = /\b(water (is )?(running|pouring|gushing)|flood(ing|ed)?|burst|sewage|no (power|heat|heating|hot water|water)|spark(s|ing)?|smell of gas|gas smell|gas leak|smoke (from|coming))\b/i;

/** What the person says beats the model when it names a danger: fire and gas first, then the rest. */
export function hazardOf(words: string, model: Hazard): Hazard {
  // A beeping alarm is not a fire: the device names are taken out before the danger words are read.
  const w = words.toLowerCase().replace(/\b(smoke|fire|gas|co|carbon monoxide) (alarm|detector)s?\b/g, ' ');
  if (/\b(fire|flames?|smoke|smoking|sparks?|sparking|burning smell|smells? burning)\b/.test(w)) return 'fire';
  if (/\b(gas|propane)\b/.test(w) && /\b(smell|smells|leak|leaking|hiss|hissing)\b/.test(w)) return 'gas';
  if (model === 'fire' || model === 'gas') return model;
  // Water at a light or an outlet: the breaker comes first, whatever the trade.
  if (waterNearPower(w)) return 'electric';
  if (model !== 'none') return model;
  if (/\b(shock|shocked|exposed wires?|live wires?)\b/.test(w)) return 'electric';
  if (/\b(flooding|flood|gushing|burst)\b/.test(w)) return 'water';
  if (/\b(sagging|collapsing|falling)\b/.test(w)) return 'structure';
  return 'none';
}

/** The model (or the owner) says whether there is a danger now; the trade says which kind, and the line comes from SAFETY. */
export function hazardKind(dangerNow: boolean, trade: string, words: string): Hazard {
  const kind: Hazard = !dangerNow ? 'none' : trade === 'electrician' || trade === 'hvac' ? 'electric' : trade === 'plumber' || trade === 'mold-water' || trade === 'roofer' ? 'water' : 'structure';
  return hazardOf(words, kind);
}
