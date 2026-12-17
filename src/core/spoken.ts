// "Say materials and labor": a crew member's spoken words read into numbers for ONE procedure step, by fixed rules (no
// AI). The phone runs the same rules in Java (android/.../Spoken.java) on the same cases
// (android/app/src/debug/assets/spoken-cases.json); docs/contractor-phone-contract.md is the contract for an iPhone.
// Only the step's own material, unit and quantity are read as material: anything else said is shown, never counted.
// Pure, no Forge imports.

export type SpokenStep = { crewMax?: number; material?: { name: string; max: number; unit: string }; quantity?: { name: string; unit: string } };

export type SpokenLine =
  | { kind: 'crew'; value: number; max?: number; over: boolean }
  | { kind: 'hours'; value: number }
  | { kind: 'material'; name: string; value: number; unit: string; max: number; over: boolean; from?: string }
  | { kind: 'qty'; name: string; value: number; unit: string }
  | { kind: 'other'; value: number; unit: string };

export type Spoken = { crew?: number; hours?: number; materialQty?: number; qty?: number; lines: SpokenLine[] };

const SMALL: Record<string, number> = {
  zero: 0, no: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, dozen: 12,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** Canonical unit for each spoken unit word (one or two words). */
const UNIT_WORDS: [string, string][] = [
  ['square feet', 'sq ft'], ['square foot', 'sq ft'], ['sq ft', 'sq ft'], ['sqft', 'sq ft'], ['square meters', 'sq m'], ['square meter', 'sq m'],
  ['square metres', 'sq m'], ['square metre', 'sq m'], ['sq m', 'sq m'], ['linear feet', 'ft'], ['linear foot', 'ft'], ['running feet', 'ft'],
  ['gallons', 'gal'], ['gallon', 'gal'], ['gal', 'gal'], ['gals', 'gal'], ['quarts', 'qt'], ['quart', 'qt'], ['liters', 'l'], ['liter', 'l'],
  ['litres', 'l'], ['litre', 'l'], ['l', 'l'], ['milliliters', 'ml'], ['milliliter', 'ml'], ['ml', 'ml'], ['feet', 'ft'], ['foot', 'ft'], ['ft', 'ft'],
  ['meters', 'm'], ['meter', 'm'], ['metres', 'm'], ['metre', 'm'], ['inches', 'in'], ['inch', 'in'], ['pounds', 'lb'], ['pound', 'lb'],
  ['lbs', 'lb'], ['lb', 'lb'], ['kilograms', 'kg'], ['kilogram', 'kg'], ['kilos', 'kg'], ['kilo', 'kg'], ['kg', 'kg'], ['ounces', 'oz'], ['ounce', 'oz'],
  ['oz', 'oz'], ['rolls', 'roll'], ['roll', 'roll'], ['buckets', 'bucket'], ['bucket', 'bucket'], ['pails', 'pail'], ['pail', 'pail'],
  ['bags', 'bag'], ['bag', 'bag'], ['boxes', 'box'], ['box', 'box'], ['tubes', 'tube'], ['tube', 'tube'], ['cartridges', 'tube'], ['cartridge', 'tube'],
  ['sheets', 'sheet'], ['sheet', 'sheet'], ['pieces', 'pc'], ['piece', 'pc'], ['pcs', 'pc'], ['cans', 'can'], ['can', 'can'], ['tiles', 'tile'], ['tile', 'tile'],
];
/** Exact conversions only between measures; a container (roll, bucket, bag) is never converted. */
const TO: Record<string, Record<string, number>> = {
  gal: { l: 3.78541, qt: 4 }, l: { gal: 1 / 3.78541, ml: 1000 }, qt: { gal: 0.25 }, ml: { l: 0.001 },
  'sq ft': { 'sq m': 1 / 10.7639 }, 'sq m': { 'sq ft': 10.7639 }, ft: { m: 0.3048, in: 12 }, m: { ft: 3.28084 }, in: { ft: 1 / 12 },
  lb: { kg: 0.453592, oz: 16 }, kg: { lb: 2.20462 }, oz: { lb: 1 / 16 },
};
const CREW_WORDS = new Set(['men', 'man', 'guys', 'guy', 'people', 'person', 'persons', 'workers', 'worker', 'crew', 'laborers', 'laborer', 'labourers', 'labourer', 'helpers', 'helper', 'hands', 'painters', 'plumbers', 'electricians', 'techs', 'tilers', 'installers', 'others']);
const HOUR_WORDS = new Set(['hours', 'hour', 'hrs', 'hr']);
const FILLER = new Set(['of', 'a', 'an', 'the']);

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The canonical form of a step's unit as written on the procedure ("gal", "Rolls", "sq. ft"). */
export function canonUnit(u: string): string {
  const w = u.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  return UNIT_WORDS.find(([k]) => k === w)?.[1] ?? w.replace(/s$/, '');
}

/** Words to tokens: lower case, digits and decimals kept, "1/2" kept, everything else a space. */
export function tokens(text: string): string[] {
  return String(text ?? '')
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/(\d)\s*(sq)\b/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9./\s]/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

type Num = { value: number; next: number };

/** A number starting at token i: digits, words ("twenty five", "two point five", "one and a half"), "half", "a quarter". */
function numberAt(t: string[], i: number): Num | undefined {
  const w = t[i];
  if (w === undefined) return undefined;
  let value: number | undefined;
  let next = i + 1;
  if (/^\d+(\.\d+)?$/.test(w)) value = Number(w);
  else if (/^\d+\/\d+$/.test(w)) {
    const [a, b] = w.split('/').map(Number);
    value = b ? a / b : undefined;
  } else if (w === 'half') value = 0.5;
  else if ((w === 'a' || w === 'an') && t[i + 1] === 'half') { value = 0.5; next = i + 2; }
  else if ((w === 'a' || w === 'one') && (t[i + 1] === 'quarter')) { value = 0.25; next = i + 2; }
  else if (w === 'a' && t[i + 1] === 'couple') { value = 2; next = t[i + 2] === 'of' ? i + 3 : i + 2; }
  else if (w === 'a' && t[i + 1] === 'dozen') { value = 12; next = i + 2; }
  else if (w in TENS) {
    value = TENS[w];
    if (t[i + 1] && SMALL[t[i + 1]] !== undefined && SMALL[t[i + 1]] < 10 && SMALL[t[i + 1]] > 0) { value += SMALL[t[i + 1]]; next = i + 2; }
  } else if (w in SMALL && w !== 'no') value = SMALL[w];
  else if (w === 'a' || w === 'an' || w === 'another') value = 1;
  if (value === undefined) return undefined;
  if (t[next] === 'hundred' && value < 100) { value *= 100; next++; }
  if ((t[next] === 'quarter' || t[next] === 'quarters') && value >= 1 && value <= 3 && !/^\d/.test(w)) { value = value / 4; next++; }
  // "two point five", "one and a half", "three and a quarter"
  if (t[next] === 'point' && t[next + 1] !== undefined) {
    const d = /^\d+$/.test(t[next + 1]) ? t[next + 1] : SMALL[t[next + 1]] !== undefined && SMALL[t[next + 1]] < 10 ? String(SMALL[t[next + 1]]) : undefined;
    if (d !== undefined) { value = Number(`${Math.trunc(value)}.${d}`); next += 2; }
  }
  if (t[next] === 'and' && t[next + 1] === 'a' && (t[next + 2] === 'half' || t[next + 2] === 'quarter')) { value += t[next + 2] === 'half' ? 0.5 : 0.25; next += 3; }
  return { value, next };
}

/**
 * The first number said, for a gauge reading ("forty five", "two point five psi", "reads 30"). An article on its own
 * ("a reading of ...") is not a number. Undefined when no number was said.
 */
export function spokenNumber(text: string): number | undefined {
  const t = tokens(text);
  for (let i = 0; i < t.length; i++) {
    const n = numberAt(t, i);
    if (n && !(['a', 'an', 'another'].includes(t[i]) && n.next === i + 1)) return n.value;
  }
  return undefined;
}

/** A unit at token i (two-word units first). */
function unitAt(t: string[], i: number): { unit: string; next: number } | undefined {
  const two = t[i + 1] !== undefined ? `${t[i]} ${t[i + 1]}` : '';
  const hit2 = two && UNIT_WORDS.find(([k]) => k === two);
  if (hit2) return { unit: hit2[1], next: i + 2 };
  const hit = UNIT_WORDS.find(([k]) => k === t[i]);
  return hit ? { unit: hit[1], next: i + 1 } : undefined;
}

function convert(value: number, from: string, to: string): number | undefined {
  if (from === to) return value;
  const f = TO[from]?.[to];
  return f === undefined ? undefined : value * f;
}

/**
 * Reads the words for one step. Crew: "two guys", "crew of three", "me and two helpers", "just me". Hours: "three hours",
 * "half an hour", "an hour and a half", "half a day" (4), "all day" (8), "forty five minutes". Material: a number and the
 * step's unit, or a unit that converts exactly ("two liters" on a step in gal). Quantity: a number in the step's
 * quantity unit. Amounts of the step's material said twice are added ("a gallon, then another half gallon").
 */
export function parseSpoken(text: string, step: SpokenStep): Spoken {
  const t = tokens(text);
  const out: Spoken = { lines: [] };
  const matUnit = step.material ? canonUnit(step.material.unit) : undefined;
  const qtyUnit = step.quantity ? canonUnit(step.quantity.unit) : undefined;
  let material: { value: number; from?: string } | undefined;
  let qty: number | undefined;
  const others: { value: number; unit: string }[] = [];
  const addHours = (h: number) => { out.hours = round2((out.hours ?? 0) + h); };
  for (let i = 0; i < t.length; ) {
    const w = t[i];
    // Crew words that carry their own number.
    if ((w === 'just' || w === 'only') && (t[i + 1] === 'me' || t[i + 1] === 'myself')) { out.crew = 1; i += 2; continue; }
    if (w === 'by' && t[i + 1] === 'myself') { out.crew = 1; i += 2; continue; }
    if (w === 'me' && t[i + 1] === 'and') {
      const n = numberAt(t, i + 2);
      if (n && Number.isInteger(n.value) && t[n.next] !== undefined && CREW_WORDS.has(t[n.next])) { out.crew = n.value + 1; i = n.next + 1; continue; }
    }
    if (w === 'crew' && (t[i + 1] === 'of' || numberAt(t, i + 1))) {
      const n = numberAt(t, t[i + 1] === 'of' ? i + 2 : i + 1);
      if (n && Number.isInteger(n.value) && n.value > 0) { out.crew = n.value; i = n.next; continue; }
    }
    if (w === 'all' && t[i + 1] === 'day') { addHours(8); i += 2; continue; }
    if ((w === 'full' || w === 'whole') && t[i + 1] === 'day') { addHours(8); i += 2; continue; }
    if (w === 'half' && (t[i + 1] === 'a' || t[i + 1] === 'the') && t[i + 2] === 'day') { addHours(4); i += 3; continue; }
    const n = numberAt(t, i);
    if (!n) { i++; continue; }
    let j = n.next;
    // "a gallon and a half": the half comes after the unit.
    while (FILLER.has(t[j]) && !unitAt(t, j) && !(t[j] === 'of' && t[j + 1] === 'us')) j++;
    if (t[j] === 'of' && t[j + 1] === 'us' && Number.isInteger(n.value)) { out.crew = n.value; i = j + 2; continue; }
    if (t[j] === 'man' && t[j + 1] === 'crew' && Number.isInteger(n.value)) { out.crew = n.value; i = j + 2; continue; }
    // "a crew of 2": the number follows the word, so the "a" before it is not a count.
    const crewOfN = t[j] === 'crew' && (t[j + 1] === 'of' || /^\d/.test(t[j + 1] ?? ''));
    if (t[j] !== undefined && CREW_WORDS.has(t[j]) && !crewOfN && Number.isInteger(n.value) && n.value > 0) { out.crew = n.value; i = j + 1; continue; }
    if (t[j] !== undefined && HOUR_WORDS.has(t[j])) {
      let h = n.value;
      j++;
      if (t[j] === 'and' && t[j + 1] === 'a' && t[j + 2] === 'half') { h += 0.5; j += 3; }
      addHours(h);
      i = j;
      continue;
    }
    if (t[j] === 'minutes' || t[j] === 'minute' || t[j] === 'mins' || t[j] === 'min') { addHours(n.value / 60); i = j + 1; continue; }
    const u = unitAt(t, j);
    if (!u) { i = n.next > i ? n.next : i + 1; continue; }
    let value = n.value;
    j = u.next;
    if (t[j] === 'and' && t[j + 1] === 'a' && (t[j + 2] === 'half' || t[j + 2] === 'quarter')) { value += t[j + 2] === 'half' ? 0.5 : 0.25; j += 3; }
    i = j;
    if (qtyUnit && u.unit === qtyUnit && u.unit !== matUnit) { qty = round2((qty ?? 0) + value); continue; }
    const asMat = matUnit ? convert(value, u.unit, matUnit) : undefined;
    if (asMat !== undefined) {
      material = { value: (material?.value ?? 0) + asMat, ...(u.unit !== matUnit ? { from: `${round2(value)} ${u.unit}` } : material?.from ? { from: material.from } : {}) };
      continue;
    }
    const asQty = qtyUnit ? convert(value, u.unit, qtyUnit) : undefined;
    if (asQty !== undefined) { qty = round2((qty ?? 0) + asQty); continue; }
    others.push({ value: round2(value), unit: u.unit });
  }
  if (out.crew !== undefined) out.lines.push({ kind: 'crew', value: out.crew, ...(step.crewMax !== undefined ? { max: step.crewMax } : {}), over: step.crewMax !== undefined && out.crew > step.crewMax });
  if (out.hours !== undefined) out.lines.push({ kind: 'hours', value: out.hours });
  if (material && step.material) {
    out.materialQty = round2(material.value);
    out.lines.push({ kind: 'material', name: step.material.name, value: out.materialQty, unit: step.material.unit, max: step.material.max, over: out.materialQty > step.material.max, ...(material.from ? { from: material.from } : {}) });
  }
  if (qty !== undefined && step.quantity) {
    out.qty = qty;
    out.lines.push({ kind: 'qty', name: step.quantity.name, value: qty, unit: step.quantity.unit });
  }
  for (const o of others) out.lines.push({ kind: 'other', ...o });
  return out;
}
