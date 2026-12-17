// Public mode's rules with no browser code, ported from the Android app's Public.java: the look photo's size and
// mark, the request for each round, and the words of the email. Unit tested in tests/publicWebLook.test.ts.

export const MAX_PX = 768;
export const MAX_ROUNDS = 3;
/** Under the Worker's 200,000 character cap once the JPEG is base64 (4/3) with its data URL prefix. */
export const MAX_BYTES = 145_000;
export const LABEL = 'What we see (a suggestion)';

export const validZip = (zip: string | null | undefined) => /^[0-9]{5}$/.test((zip ?? '').trim());

/** The look photo's size: 768 px at most on the long side, never upscaled. */
export function fitSize(w: number, h: number, max = MAX_PX): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** The mark is about 1/14 of the width across (Android's width / 28 radius), its line at least 3 px. */
export const markRadius = (width: number) => width / 28;
export const markLine = (width: number) => Math.max(3, width / 150);

/**
 * A fresh JPEG from pixels (so no EXIF, no place, no camera), quality 0.8 then down by 0.1 while it is over the cap,
 * as Android's forLook does; the last try is kept even if it is still over (the Worker then says it is too large).
 */
export async function encodeUnder(encode: (q: number) => Promise<Blob>, maxBytes = MAX_BYTES): Promise<Blob> {
  let q = 0.8;
  let b = await encode(q);
  while (b.size > maxBytes && q > 0.31) {
    q = Math.round((q - 0.1) * 10) / 10;
    b = await encode(q);
  }
  return b;
}

export type QA = { q: string; a: string };

/** The look request: round 1 carries the photo and the pin (0..1, or none); rounds 2 and 3 the first reading and the answers. */
export function lookPayload(image: string | null, px: number, py: number, seen: string | null, words: string, zip: string, round: number, answers: QA[]): Record<string, unknown> {
  if (!validZip(zip)) throw new Error('Type the 5 digits of your ZIP code, like 78701.');
  if (round < 1 || round > MAX_ROUNDS || answers.length !== round - 1) throw new Error(`round ${round}`);
  const o: Record<string, unknown> = { words: (words ?? '').trim(), zip: zip.trim(), round };
  if (round === 1) {
    if (!image) throw new Error('no photo');
    o.image = image;
    if (px >= 0 && py >= 0 && px <= 1 && py <= 1) o.pin = { x: px, y: py };
  } else {
    if (!seen?.trim()) throw new Error('no first reading');
    o.seen = seen.trim();
    o.answers = answers;
  }
  return o;
}

/** "a plumber", "an electrician", "an HVAC tech": the article by how the trade is said. */
export const an = (trade: string) => (/^([aeiou]|hvac)/i.test(trade) ? 'an ' : 'a ') + trade;
export const subject = (trade: string, zip: string) => { const a = an(trade); return a[0].toUpperCase() + a.slice(1) + ' job near ' + zip; };

/** The email: what the person said, the read (labelled a suggestion) and their answers; never the address. */
export function mailBody(fixer: string, words: string, seen: string | null, answers: QA[], zip: string): string {
  let b = `Hello ${fixer},\n\nI have a problem at home near ${zip}.\n\n`;
  if (words?.trim()) b += `What I see: ${words.trim()}\n`;
  if (seen) b += `${LABEL}: ${seen}\n`;
  for (const qa of answers) b += `${qa.q} ${qa.a}\n`;
  return b + '\nCould you take a look? Please reply with when you could come and a price.\n';
}

/** "2026-12" to "Dec 2026". */
export function month(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${names[+m[2] - 1]} ${m[1]}` : ym;
}
