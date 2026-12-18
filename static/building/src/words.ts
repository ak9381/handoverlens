// The words the screens share, in one place, so a punch item reads the same on the tower, the grid, the panel and
// the owner's home. Pure functions with no imports: tests/uiWords.test.ts runs them without a browser.

/** "1 punch item", "2 punch items". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A unit's waiting items in the state words used everywhere: "1 open", "2 being fixed", or both. The glyph beside it
 * is the worse of the two, so the first word always matches the glyph.
 */
export function unitCount(open: number, fixing: number): { shape: 'open' | 'fixing'; text: string } | null {
  if (!open && !fixing) return null;
  const parts = [open ? `${open} open` : '', fixing ? `${fixing} being fixed` : ''].filter(Boolean);
  return { shape: open ? 'open' : 'fixing', text: parts.join(', ') };
}

/** The owner's chip. The service's plain sentence stays under it; the chip says the same state word staff see. */
export type OwnerTone = 'open' | 'fixing' | 'verified' | 'neutral';
export function ownerState(status: { label: string; tone: OwnerTone }): { word: string; shape: 'open' | 'fixing' | 'ready' | 'verified' | 'none'; tone: string } {
  if (status.tone === 'verified') return { word: 'Proven', shape: 'verified', tone: 'verified' };
  if (status.tone === 'neutral') return { word: 'No defect', shape: 'none', tone: 'none' };
  if (status.tone === 'open') return { word: 'Open', shape: 'open', tone: 'open' };
  // Every step is in and only the independent check is left.
  if (/^(Final check|Ready to sign)$/.test(status.label)) return { word: 'Ready to sign', shape: 'ready', tone: 'fixing' };
  return { word: 'Being fixed', shape: 'fixing', tone: 'fixing' };
}

/** "1, 2 and 3". */
const list = (xs: number[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : String(xs[0]));
const which = (xs: number[], one: string, many: string) => `${xs.length === 1 ? 'Step' : 'Steps'} ${list(xs)} ${xs.length === 1 ? one : many}`;

/**
 * The one line under a step rail that says which pictures are demo stand-ins. "Step photos are AI samples." only when
 * every picture on the rail is one; a rail that also holds photos someone took names the sample steps instead.
 * Nothing when no picture is a stand-in (a real property).
 */
export function sampleNote(rows: { seq: number; kind: 'sample' | 'drawn' | 'stored' | 'none' }[]): string | null {
  const sample = rows.filter((r) => r.kind === 'sample').map((r) => r.seq);
  const drawn = rows.filter((r) => r.kind === 'drawn').map((r) => r.seq);
  const stored = rows.some((r) => r.kind === 'stored');
  if (!sample.length && !drawn.length) return null;
  if (!stored && !drawn.length) return 'Step photos are AI samples.';
  if (!stored && !sample.length) return 'Step pictures are illustrations.';
  return [sample.length ? `${which(sample, 'is an AI sample', 'are AI samples')}.` : '', drawn.length ? `${which(drawn, 'is an illustration', 'are illustrations')}.` : ''].filter(Boolean).join(' ');
}

/** The proven headline, the same on every closed punch item: "Proven and closed, Dec 9, 2026", dated in the property's zone. */
export function provenTitle(signedAt?: string, locale = 'en-US', timeZone?: string): string {
  return `Proven and closed${signedAt ? `, ${new Date(signedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', ...(timeZone ? { timeZone } : {}) })}` : ''}`;
}

/**
 * The line under it: who signed (the name carries the role, "Aaron Price (site engineer)"), whether they recorded any step,
 * and for a full repair how many steps were proven.
 */
export function signedLine(name: string, recordedNone: boolean, steps?: { proven: number; of: number }): string {
  return `Signed by ${name}${recordedNone ? ', who did none of the work' : ''}.${steps ? ` ${steps.proven} of ${steps.of} steps proven.` : ''}`;
}

/** A crew count card has something new to save: no count yet, or a number, a name, a new person or a photo changed. */
export function musterChanged(now: { n: string; ticked: string[]; adds: number; shot: boolean }, saved?: { headcount: number; names?: string[] }): boolean {
  if (!saved) return true;
  if (now.adds > 0 || now.shot) return true;
  if (Number(now.n || 0) !== saved.headcount) return true;
  const a = [...now.ticked].sort();
  const b = [...(saved.names ?? [])].sort();
  return a.length !== b.length || a.some((x, i) => x !== b[i]);
}

const ROLE_WORD: Record<string, string> = { qa: 'Site engineer', contractor: 'Contractor', approver: 'Approver', witness: 'Site engineer' };

/**
 * A teammate the server can only name by the tail of their account id: "Teammate …4ef5 (qa)". A tail with no digit
 * (a local preview's made-up "…user") tells a reader nothing, so it goes: "Teammate (QA)". Other names pass through.
 */
export function tidyName(name: string): string {
  const m = /^Teammate …(\S+?)(?: \((\w+)\))?$/.exec(name);
  if (!m) return name;
  const role = m[2] ? ROLE_WORD[m[2]] ?? m[2] : '';
  if (/\d/.test(m[1])) return role ? `Teammate …${m[1]} (${role})` : name;
  return role ? `Teammate (${role})` : 'Teammate';
}

/** A length in metres as a US reader reads it, to the nearest inch: 2.4 -> "7 ft 10 in", 3.048 -> "10 ft". */
export function feetInches(m: number): string {
  const inches = Math.round(m / 0.0254);
  const ft = Math.floor(inches / 12);
  const inch = inches % 12;
  return inch ? `${ft} ft ${inch} in` : `${ft} ft`;
}

/** A counted unit takes a plural ("3 person-days"); measures stay as they are ("1.5 gal", "40 sq ft"). */
export const unitWord = (n: number, unit: string) => (n !== 1 && /^(person-day|day|point|item|visit)$/.test(unit) ? `${unit}s` : unit);

/** Where an allowance includes wastage, say how: " (1.5 + 10% wastage)". Nothing when there is none. */
export const wastageWords = (allowance: number, wastagePct: number, fmt: (n: number) => string = String) => (wastagePct > 0 ? ` (${fmt(allowance)} + ${wastagePct}% wastage)` : '');

/**
 * A pay application's number as a US builder reads it: the stored id "RA-2" shows as "Pay app #2". Display only: the
 * id stays the key in storage, CSV file names and the server. Anything not in that shape passes through.
 */
export const payApp = (billNo: string) => {
  const m = /^RA-?(\d+)$/i.exec(billNo.trim());
  return m ? `Pay app #${Number(m[1])}` : billNo;
};

/** Every stored bill id inside a sentence ("already counted on RA-2") read the same way ("on Pay app #2"). */
export const payAppWords = (text: string) => text.replace(/\bRA-(\d+)\b/g, (_, n: string) => `Pay app #${Number(n)}`);

/** A server sentence on the Bills tab in US words: pay app numbers, retainage, labor. Harmless once the server says them. */
export const billWords = (text: string) =>
  payAppWords(text)
    .replace(/\bRetention\b/g, 'Retainage')
    .replace(/\bretention\b/g, 'retainage')
    .replace(/\bLabour\b/g, 'Labor')
    .replace(/\blabour\b/g, 'labor');

/**
 * The setup result in words: "ready" only when every part worked. Otherwise what works now, and what to do about the
 * rest (Confluence missing is the usual cause on a Jira-only site).
 */
export function setupOutcome(name: string, lines: { label: string; state: string }[], noConfluence = false): { title: string; worked?: string; todo?: string } {
  const bad = lines.filter((l) => l.state === 'fail');
  if (!bad.length) return { title: `${name} is ready.` };
  const good = lines.filter((l) => l.state === 'ok').map((l) => l.label);
  return {
    title: `${name} is set up, but ${bad.length} of ${lines.length} parts did not finish.`,
    ...(good.length ? { worked: `Working now: ${good.join(', ')}.` } : {}),
    todo: noConfluence
      ? 'Procedures and the property book are Confluence pages, and SmartSnagFix cannot reach Confluence on this site. A site admin adds Confluence to the site and connects SmartSnagFix to it, then press Try again.'
      : 'Press Try again. If a part still fails, its note above says why.',
  };
}

/** Who drafted a resident request change: Rovo in Jira; in the local preview (no Rovo) a rule stands in, and says so. */
export function draftSource(inForge: boolean): { label: string; note: string } {
  return inForge
    ? { label: 'Rovo draft', note: "Nothing changes until QA accepts. The person who asked can't accept." }
    : { label: 'Local preview stand-in, not Rovo', note: "A rule played Rovo here (water near a light or outlet is urgent). In Jira, Rovo reads the brief and proposes. Nothing changes until QA accepts; the person who asked can't accept." };
}
