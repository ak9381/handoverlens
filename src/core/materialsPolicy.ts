// The company's own "Materials policy" Confluence page (label materials-policy): who supplies each material and from
// where, who approves a request and up to what amount, the wastage allowed, whether unused material comes back, and how
// an excess is recovered. Every company writes its own, so none of this is a constant in code. Same idea as the Local
// rules page: the page is the source of truth, a page that cannot be read cleanly is refused, never guessed at, and the
// app runs on it only after a person approves it (the approved version is pinned and cited).
// Tables are found by their fixed column headers; anything else on the page is the company's notes and is ignored.
// Pure, no Forge imports. Nothing here works out tax: the contract type is shown as a note only.
import { parse } from 'node-html-parser';
import type { MaterialRate, Role } from './types';
import type { MaterialsBy } from './materials';

export const POLICY_LABEL = 'materials-policy';
export const NOT_SET = 'not set';

/** The roles a policy can name as an approver. A contractor never approves. */
export type StaffRole = Exclude<Role, 'contractor'>;
export type PolicyRole = { title: string; role: StaffRole };

export const POLICY_DOCS = ['material request', 'extra PO', 'back-charge'] as const;
export type PolicyDoc = (typeof POLICY_DOCS)[number];
export const SOURCES = ['approved vendor', 'own yard or factory', "contractor's choice"] as const;
export type Source = (typeof SOURCES)[number];
export const RECOVER_FROM = ['pay application', 'retainage', 'final bill'] as const;
/** Older pages said "running bill" and "retention": read as the US words. */
const RECOVER_OLD: Record<string, RecoverFrom> = { 'running bill': 'pay application', retention: 'retainage' };
export type RecoverFrom = (typeof RECOVER_FROM)[number];
export type Supplier = MaterialsBy | 'owner';

export type SupplyRow = { category: string; suppliedBy: Supplier; source: Source; receives: string };
export type VendorRow = { category: string; vendors: string; product: string; orEqual: boolean };
/** upTo absent: no limit. Rows of one document are read lowest limit first. */
export type ApprovalRow = { document: PolicyDoc; upTo?: number; approver: PolicyRole; second?: PolicyRole };
export type WastageRow = { material: string; pct: number; shortUsePct?: number };
export type IssueRow = { material: string; returnAllowed: boolean; scrapCredit?: string };
/** rate: the company's own issue rate per unit. Absent: "no rate", never a guess. */
export type RecoveryRow = { material: string; rate?: number; unit?: string; multiplier: number; recoverFrom: RecoverFrom; noticeDays: number };

export type MaterialsPolicy = {
  company: string;
  /** The company's own version text from the header. Citations use the Confluence page version. */
  companyVersion: string;
  effective: string;
  ownerRole: string;
  currency: string;
  contractType?: 'lump sum' | 'separated';
  supply: SupplyRow[];
  vendors: VendorRow[];
  approvals: ApprovalRow[];
  wastage: WastageRow[];
  issue: IssueRow[];
  recovery: RecoveryRow[];
};

/** The approved page, as pinned in settings: every decision cites this version. */
export type PinnedPolicy = { pageId: string; url: string; title: string; version: number; policy: MaterialsPolicy; by: string; at: string; /** The demo's sample policy: dropped when a builder's own property replaces the demo. */ seeded?: boolean };

const HEADER = ['Company', 'Version', 'Effective date', 'Owner role', 'Currency', 'Contract type for tax'] as const;
type HeaderKey = (typeof HEADER)[number];
const TABLES = {
  supply: { title: 'Supply', cols: ['Material category', 'Supplied by', 'Source', 'Receives and inspects'] },
  vendors: { title: 'Vendors', cols: ['Material category', 'Approved vendor', 'Product or spec', 'Or-equal allowed'] },
  approvals: { title: 'Approvals', cols: ['Document', 'Up to amount', 'Approver role', 'Second approver role'] },
  wastage: { title: 'Wastage', cols: ['Material', 'Allowed wastage %', 'Short-use flag %'] },
  issue: { title: 'Issue and return', cols: ['Material', 'Return allowed', 'Scrap credit rate'] },
  recovery: { title: 'Recovery', cols: ['Material', 'Issue rate', 'Recovery multiplier', 'Recover from', 'Notice days before deduction'] },
} as const;
type TableKey = keyof typeof TABLES;
const TABLE_KEYS = Object.keys(TABLES) as TableKey[];
/** What the page shows in each header cell: the fixed header, with the allowed values as a hint. */
const HINTS: Partial<Record<string, string>> = {
  'Supplied by': ' (builder / contractor / owner)',
  Source: " (approved vendor / own yard or factory / contractor's choice)",
  Document: ' (material request / extra PO / back-charge)',
  'Approved vendor': '(s)',
  'Issue rate': " (company's own, for example 45 per gal)",
  'Recovery multiplier': ' (default 1)',
  'Recover from': ' (pay application / retainage / final bill)',
  'Receives and inspects': ' (role)',
};

/** The page as text cells, so a draft can carry "not set" where a person still has to write the company's rule. */
export type PolicyDraft = { header: Record<HeaderKey, string> } & Record<TableKey, string[][]>;

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lower = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
/** A header as written on a page, reduced to letters: "Supplied by (builder / contractor / owner)" is "suppliedby". */
const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z]/g, '');
const blank = (s: string) => ['', 'none', 'no', '-', 'n/a', 'na'].includes(lower(s));

export function renderPolicyPage(d: PolicyDraft, status: 'Draft' | 'Approved', note: string): string {
  const head = HEADER.map((k) => `<tr><th>${k}</th><td>${esc(d.header[k])}</td></tr>`).join('');
  const table = (k: TableKey) => {
    const t = TABLES[k];
    const rows = d[k].map((r) => `<tr>${t.cols.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('');
    return `<h2>${t.title}</h2><table><tbody><tr>${t.cols.map((c) => `<th>${esc(c + (HINTS[c] ?? ''))}</th>`).join('')}</tr>${rows}</tbody></table>`;
  };
  return [
    `<p><strong>Status: ${status}.</strong> ${esc(note)}</p>`,
    `<p><em>SmartSnagFix runs on this page only after a person approves it in SmartSnagFix setup. Keep the column headers as they are; "${NOT_SET}" blocks approval. Quantities come from your procedures and money only from the rates on this page. SmartSnagFix never works out tax: the contract type is shown as a note.</em></p>`,
    `<h2>Policy</h2><table><tbody>${head}</tbody></table>`,
    ...TABLE_KEYS.map(table),
    '<h2>Notes</h2><p>Anything written outside the tables is for people and is not read.</p>',
  ].join('');
}

const ROLE_WORDS: Record<string, StaffRole> = {
  approver: 'approver', 'approving engineer': 'approver', 'costing engineer': 'approver', 'billing engineer': 'approver',
  qa: 'qa', 'qa engineer': 'qa', 'site engineer': 'qa',
  witness: 'witness', 'qa witness': 'witness',
};

/**
 * A role cell: one of SmartSnagFix's own roles (qa, approver, witness), or the company's title with the role in
 * brackets, for example "Costing engineer (approver)". Any other title is not guessed at.
 */
export function policyRole(cell: string): PolicyRole | undefined {
  const text = cell.replace(/\s+/g, ' ').trim();
  const tagged = /\((qa|approver|witness)\)\s*$/i.exec(text);
  if (tagged) return { title: text.slice(0, tagged.index).trim() || tagged[1].toLowerCase(), role: tagged[1].toLowerCase() as StaffRole };
  const role = ROLE_WORDS[text.toLowerCase()];
  return role ? { title: text, role } : undefined;
}

const num = (s: string): number | undefined => {
  const t = s.replace(/[$,\s%]/g, '');
  return t !== '' && Number.isFinite(Number(t)) ? Number(t) : undefined;
};

export type PolicyParse = { ok: true; policy: MaterialsPolicy; draft: PolicyDraft; problems: string[] } | { ok: false; error: string };

/** Reads a policy page back. `problems` lists what blocks approval, in the words a person fixes on the page. */
export function parsePolicyPage(html: string): PolicyParse {
  let root;
  try {
    root = parse(html || '');
  } catch {
    return { ok: false, error: 'the page could not be read' };
  }
  const draft: PolicyDraft = { header: Object.fromEntries(HEADER.map((k) => [k, ''])) as Record<HeaderKey, string>, supply: [], vendors: [], approvals: [], wastage: [], issue: [], recovery: [] };
  const found = new Set<TableKey | 'header'>();
  for (const t of root.querySelectorAll('table')) {
    const rows = t.querySelectorAll('tr').map((tr) => tr.querySelectorAll('th,td').map((c) => c.text.replace(/\s+/g, ' ').trim()));
    if (!rows.length) continue;
    const first = rows[0].map(norm);
    const key = TABLE_KEYS.find((k) => TABLES[k].cols.every((c, i) => (first[i] ?? '').startsWith(norm(c))));
    if (key) {
      if (found.has(key)) continue; // the first table with these headers counts; a copy further down is notes
      found.add(key);
      draft[key] = rows.slice(1).filter((r) => r.some((c) => c !== '')).map((r) => TABLES[key].cols.map((_, i) => r[i] ?? ''));
    } else if (!found.has('header') && rows.some((r) => norm(r[0] ?? '') === 'company')) {
      found.add('header');
      for (const r of rows) {
        const k = HEADER.find((h) => norm(h) === norm(r[0] ?? ''));
        if (k) draft.header[k] = r[1] ?? '';
      }
    }
  }
  if (!found.has('header') && !TABLE_KEYS.some((k) => found.has(k))) return { ok: false, error: 'the page has no Materials policy tables' };

  const problems: string[] = [];
  const unset = (v: string) => v === '' || lower(v) === NOT_SET;
  if (!found.has('header')) problems.push('the Policy table (Company, Version, Currency) is missing');
  for (const k of HEADER) if (found.has('header') && (lower(draft.header[k]) === NOT_SET || (unset(draft.header[k]) && ['Company', 'Version', 'Currency'].includes(k)))) problems.push(`${k} is ${NOT_SET}`);
  const currency = draft.header.Currency.trim().toUpperCase();
  if (!unset(currency) && !/^[A-Z]{3}$/.test(currency)) problems.push('Currency must be a 3-letter code, for example USD');
  const ct = lower(draft.header['Contract type for tax']).replace('-', ' ');
  const contractType = ct === 'lump sum' || ct === 'separated' ? ct : undefined;
  if (!contractType && !blank(ct) && !unset(ct)) problems.push('Contract type for tax must be lump sum or separated');
  for (const k of ['supply', 'approvals'] as const) if (!found.has(k)) problems.push(`the ${TABLES[k].title} table is missing`);

  const policy: MaterialsPolicy = {
    company: draft.header.Company, companyVersion: draft.header.Version, effective: draft.header['Effective date'], ownerRole: draft.header['Owner role'],
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD', ...(contractType ? { contractType } : {}),
    supply: [], vendors: [], approvals: [], wastage: [], issue: [], recovery: [],
  };
  const seen = new Set<string>();
  /** The row's first cell, checked: named, set, and once per table. */
  const named = (table: TableKey, r: string[]): string | undefined => {
    const name = r[0];
    const where = `${TABLES[table].title}: `;
    if (unset(name)) return void problems.push(`${where}a row has no ${TABLES[table].cols[0].toLowerCase()}`);
    if (r.some((c) => lower(c) === NOT_SET)) return void problems.push(`${where}${name} has a value that is ${NOT_SET}`);
    if (table !== 'approvals') {
      if (seen.has(`${table}|${lower(name)}`)) return void problems.push(`${where}${name} is listed twice`);
      seen.add(`${table}|${lower(name)}`);
    }
    return name;
  };
  const bad = (table: TableKey, name: string, what: string) => void problems.push(`${TABLES[table].title}: ${name}: ${what}`);

  for (const r of draft.supply) {
    const name = named('supply', r);
    if (!name) continue;
    const by = lower(r[1]);
    const src = lower(r[2]);
    const source: Source | undefined = /vendor/.test(src) ? 'approved vendor' : /yard|factory/.test(src) ? 'own yard or factory' : /contractor/.test(src) ? "contractor's choice" : undefined;
    if (by !== 'builder' && by !== 'contractor' && by !== 'owner') bad('supply', name, 'supplied by must be builder, contractor or owner');
    else if (!source) bad('supply', name, "source must be approved vendor, own yard or factory, or contractor's choice");
    else policy.supply.push({ category: name, suppliedBy: by, source, receives: r[3] });
  }
  for (const r of draft.vendors) {
    const name = named('vendors', r);
    if (name) policy.vendors.push({ category: name, vendors: r[1], product: r[2], orEqual: lower(r[3]) === 'yes' });
  }
  for (const r of draft.approvals) {
    const name = named('approvals', r);
    if (!name) continue;
    const document = POLICY_DOCS.find((d) => d.toLowerCase() === lower(name).replace('backcharge', 'back-charge'));
    const noLimit = ['no limit', 'any', 'above'].includes(lower(r[1]));
    const upTo = num(r[1]);
    const approver = policyRole(r[2]);
    const second = blank(r[3]) ? undefined : policyRole(r[3]);
    const roleHelp = 'is not a SmartSnagFix role. Write qa, approver or witness, or your title with the role in brackets, for example Costing engineer (approver)';
    if (!document) bad('approvals', name, 'the document must be material request, extra PO or back-charge');
    else if (!noLimit && (upTo === undefined || upTo < 0)) bad('approvals', name, 'up to amount must be a number or "no limit"');
    else if (!approver) bad('approvals', name, `approver role "${r[2]}" ${roleHelp}`);
    else if (!blank(r[3]) && !second) bad('approvals', name, `second approver role "${r[3]}" ${roleHelp}`);
    else policy.approvals.push({ document, ...(noLimit ? {} : { upTo }), approver, ...(second ? { second } : {}) });
  }
  for (const d of POLICY_DOCS) {
    const limits = policy.approvals.filter((a) => a.document === d).map((a) => a.upTo ?? Infinity);
    if (new Set(limits).size !== limits.length) problems.push(`Approvals: ${d} has two rows with the same limit`);
  }
  if (found.has('approvals') && !policy.approvals.some((a) => a.document === 'material request')) problems.push('Approvals: no row says who approves a material request');
  for (const r of draft.wastage) {
    const name = named('wastage', r);
    if (!name) continue;
    const pct = num(r[1]);
    const shortUse = blank(r[2]) ? undefined : num(r[2]);
    if (pct === undefined || pct < 0 || pct > 100) bad('wastage', name, 'allowed wastage must be a number from 0 to 100');
    else if (!blank(r[2]) && (shortUse === undefined || shortUse < 0 || shortUse > 100)) bad('wastage', name, 'short-use flag must be a number from 0 to 100, or none');
    else policy.wastage.push({ material: name, pct, ...(shortUse !== undefined ? { shortUsePct: shortUse } : {}) });
  }
  for (const r of draft.issue) {
    const name = named('issue', r);
    if (!name) continue;
    const ret = lower(r[1]);
    if (ret !== 'yes' && ret !== 'no') bad('issue', name, 'return allowed must be yes or no');
    else policy.issue.push({ material: name, returnAllowed: ret === 'yes', ...(blank(r[2]) ? {} : { scrapCredit: r[2] }) });
  }
  for (const r of draft.recovery) {
    const name = named('recovery', r);
    if (!name) continue;
    const rate = /^\$?\s*([\d.,]+)\s*(?:per|\/)\s*(.+)$/i.exec(r[1].trim());
    const noRate = blank(r[1]) || lower(r[1]) === 'no rate';
    const multiplier = r[2].trim() === '' ? 1 : num(r[2]);
    const from = r[3].trim() === '' ? 'pay application' : RECOVER_FROM.find((x) => x === lower(r[3])) ?? RECOVER_OLD[lower(r[3])];
    const days = r[4].trim() === '' ? 0 : num(r[4]);
    if (!noRate && (!rate || num(rate[1]) === undefined)) bad('recovery', name, 'issue rate must say the unit, for example 45 per gal, or none');
    else if (multiplier === undefined || multiplier <= 0) bad('recovery', name, 'recovery multiplier must be a number above 0 (1 when left empty)');
    else if (!from) bad('recovery', name, 'recover from must be pay application, retainage or final bill');
    else if (days === undefined || days < 0 || !Number.isInteger(days)) bad('recovery', name, 'notice days must be a whole number');
    else policy.recovery.push({ material: name, ...(rate && !noRate ? { rate: num(rate[1])!, unit: rate[2].trim() } : {}), multiplier, recoverFrom: from, noticeDays: days });
  }
  return { ok: true, policy, draft, problems };
}

const yesNo = (b: boolean) => (b ? 'yes' : 'no');
const roleCell = (r: PolicyRole) => (r.title.toLowerCase() === r.role ? r.role : `${r.title} (${r.role})`);

export function draftFromPolicy(p: MaterialsPolicy): PolicyDraft {
  return {
    header: { Company: p.company, Version: p.companyVersion, 'Effective date': p.effective, 'Owner role': p.ownerRole, Currency: p.currency, 'Contract type for tax': p.contractType ?? 'none' },
    supply: p.supply.map((r) => [r.category, r.suppliedBy, r.source, r.receives]),
    vendors: p.vendors.map((r) => [r.category, r.vendors, r.product, yesNo(r.orEqual)]),
    approvals: p.approvals.map((r) => [r.document, r.upTo === undefined ? 'no limit' : String(r.upTo), roleCell(r.approver), r.second ? roleCell(r.second) : 'none']),
    wastage: p.wastage.map((r) => [r.material, String(r.pct), r.shortUsePct === undefined ? 'none' : String(r.shortUsePct)]),
    issue: p.issue.map((r) => [r.material, yesNo(r.returnAllowed), r.scrapCredit ?? 'none']),
    recovery: p.recovery.map((r) => [r.material, r.rate === undefined ? 'none' : `${r.rate} per ${r.unit}`, String(r.multiplier), r.recoverFrom, String(r.noticeDays)]),
  };
}

/**
 * A first draft for a company that has no policy page yet: one row per material its procedures use, who supplies it
 * taken from the work orders, and "not set" wherever only the company knows the answer (limits, wastage, rates).
 */
export function starterDraft(company: string, currency: string, materials: { name: string; by: MaterialsBy }[]): PolicyDraft {
  const names = materials.filter((m, i) => materials.findIndex((x) => lower(x.name) === lower(m.name)) === i);
  return {
    header: { Company: company, Version: '1', 'Effective date': NOT_SET, 'Owner role': 'Costing engineer (approver)', Currency: currency, 'Contract type for tax': NOT_SET },
    supply: names.map((m) => [m.name, m.by, m.by === 'builder' ? NOT_SET : "contractor's choice", m.by === 'builder' ? NOT_SET : 'Contractor']),
    vendors: [],
    approvals: POLICY_DOCS.map((d) => [d, NOT_SET, 'Costing engineer (approver)', 'none']),
    wastage: names.map((m) => [m.name, NOT_SET, 'none']),
    issue: names.filter((m) => m.by === 'builder').map((m) => [m.name, NOT_SET, 'none']),
    recovery: names.filter((m) => m.by === 'builder').map((m) => [m.name, 'none', '1', 'pay application', NOT_SET]),
  };
}

// ---------- reading the approved policy ----------
const rowFor = <T extends { category: string } | { material: string }>(rows: T[] | undefined, name: string): T | undefined =>
  rows?.find((r) => lower('category' in r ? r.category : r.material) === lower(name));

export type SupplyOf = { by: Supplier; from: 'policy' | 'work order'; source?: Source; receives?: string; vendor?: VendorRow };

/** Who supplies one material: the policy's row for it, else the work order's materialsBy (absent: the contractor). */
export function supplyOf(policy: MaterialsPolicy | undefined, name: string, wo: { materialsBy?: MaterialsBy } | undefined): SupplyOf {
  const row = rowFor(policy?.supply, name);
  const vendor = rowFor(policy?.vendors, name);
  if (row) return { by: row.suppliedBy, from: 'policy', source: row.source, receives: row.receives, ...(vendor ? { vendor } : {}) };
  return { by: wo?.materialsBy === 'builder' ? 'builder' : 'contractor', from: 'work order' };
}

/** The wastage the policy allows on top of the procedure's allowance. Not on the policy: 0, and onPolicy says so. */
export function wastageOf(policy: MaterialsPolicy | undefined, name: string): { pct: number; shortUsePct?: number; onPolicy: boolean } {
  const row = rowFor(policy?.wastage, name);
  return row ? { pct: row.pct, ...(row.shortUsePct !== undefined ? { shortUsePct: row.shortUsePct } : {}), onPolicy: true } : { pct: 0, onPolicy: false };
}

/** True or false from the policy; undefined when the policy does not say. */
export const returnAllowed = (policy: MaterialsPolicy | undefined, name: string): boolean | undefined => rowFor(policy?.issue, name)?.returnAllowed;

/** How an excess is recovered. The multiplier is 1 unless the company wrote another. */
export function recoveryOf(policy: MaterialsPolicy | undefined, name: string): { multiplier: number; recoverFrom: RecoverFrom; noticeDays: number; onPolicy: boolean } {
  const row = rowFor(policy?.recovery, name);
  return row ? { multiplier: row.multiplier, recoverFrom: row.recoverFrom, noticeDays: row.noticeDays, onPolicy: true } : { multiplier: 1, recoverFrom: 'pay application', noticeDays: 0, onPolicy: false };
}

/**
 * The company's own rate for one material in one unit: the policy's issue rate, else the rate entered on the work
 * order. A rate in another unit is not converted. None: undefined, shown as "no rate".
 */
export function rateOf(policy: MaterialsPolicy | undefined, wo: { materialRates?: MaterialRate[] } | undefined, name: string, unit: string): { rate: number; from: 'policy' | 'work order' } | undefined {
  const row = rowFor(policy?.recovery, name);
  if (row?.rate !== undefined && lower(row.unit) === lower(unit)) return { rate: row.rate, from: 'policy' };
  const r = wo?.materialRates?.find((m) => lower(m.name) === lower(name) && lower(m.unit) === lower(unit));
  return r ? { rate: r.rate, from: 'work order' } : undefined;
}

/** "Materials policy v3, Membrane" */
export const policyCite = (pinned: Pick<PinnedPolicy, 'version'> | undefined, material?: string): string | undefined =>
  pinned ? `Materials policy v${pinned.version}${material ? `, ${material}` : ''}` : undefined;

/** The contract type as a note. Shown only; nothing is worked out from it. */
export const taxNote = (policy: MaterialsPolicy | undefined): string | undefined =>
  policy?.contractType ? `Contract type for tax: ${policy.contractType}. SmartSnagFix shows this only and never works out tax.` : undefined;

export const NO_POLICY = 'There is no approved Materials policy yet';

/** Who has to approve, from the policy's Approvals table. */
export type ApprovalNeed = { doc: PolicyDoc; role: StaffRole; title: string; second?: PolicyRole; limit?: number; fromPolicy: boolean; why: string };

const money = (n: number, currency: string) => `${currency} ${Number(n.toFixed(2))}`;

/**
 * The approver for one document and amount. The rows are read lowest limit first: the first row whose limit covers the
 * amount names the approver, and a second approver when that row names one. Over every limit, the top row's approver
 * and its second approver both sign; with no second approver named there, nobody on the policy can approve it.
 * No amount (no rate on any line): a quantity-only approval by the lowest row's approver.
 * No policy, or no row for the document: the approving engineer, and the reason says so.
 */
export function approvalFor(policy: MaterialsPolicy | undefined, doc: PolicyDoc, amount: number | undefined): ApprovalNeed | { refuse: string } {
  const rows = (policy?.approvals ?? []).filter((a) => a.document === doc).sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  if (!policy || !rows.length) {
    return { doc, role: 'approver', title: 'the approving engineer', fromPolicy: false, why: `${policy ? `The Materials policy has no approval row for a ${doc}` : NO_POLICY}, so the approving engineer approves.` };
  }
  const need = (r: ApprovalRow, why: string): ApprovalNeed => ({ doc, role: r.approver.role, title: r.approver.title, ...(r.second ? { second: r.second } : {}), ...(r.upTo !== undefined ? { limit: r.upTo } : {}), fromPolicy: true, why });
  if (amount === undefined) return need({ ...rows[0], second: undefined }, `No rate, so this is approved on quantity alone by ${rows[0].approver.title}.`);
  const cur = policy.currency;
  const row = rows.find((r) => amount <= (r.upTo ?? Infinity));
  if (row) return need(row, `${money(amount, cur)} is within ${row.upTo === undefined ? 'the row with no limit' : `the ${money(row.upTo, cur)} limit`}: ${row.approver.title}${row.second ? `, then ${row.second.title}` : ''}.`);
  const top = rows[rows.length - 1];
  if (!top.second) return { refuse: `${money(amount, cur)} is over the policy's highest ${doc} limit (${money(top.upTo!, cur)}) and the policy names no second approver. Add a row to the Approvals table.` };
  return need(top, `${money(amount, cur)} is over the ${money(top.upTo!, cur)} limit, so ${top.approver.title} and ${top.second.title} both approve.`);
}
