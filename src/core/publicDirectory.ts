// The public fixer directory: what a fixer agreed to show to people nearby who ask SmartSnagFix, and nothing more.
// The Forge app builds the snapshot; the Worker (remote-agent/) checks it again and ranks it. Pure, no Forge imports.
// See docs/superpowers/specs/2026-12-15-public-phone-design.md.
import { FIXER_TRADES, validZip } from './fixer';
import type { Fixer } from './fixerNetwork';
import { DEMO_FIXERS } from '../seed/fixers';

export type PublishedFixer = {
  name: string;
  trades: string[];
  baseZip: string;
  radiusMiles: number;
  licence: string;
  licenceState: string;
  phone?: string;
  email?: string;
  /** Approval month, YYYY-MM ("on SmartSnagFix since"). */
  since?: string;
  fictional?: true;
};

export const CONSENT_LINE = 'Show my business to people nearby who ask SmartSnagFix';
export const MAX_PUBLISHED = 500;
const FIELDS = new Set(['name', 'trades', 'baseZip', 'radiusMiles', 'licence', 'licenceState', 'phone', 'email', 'since', 'fictional']);
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,}$/;
const PHONE = /^\+?[0-9 ().-]{7,20}$/;

/** A fixer's one contact field, as a phone number or an email (the join form takes either). */
export function splitContact(contact: string): Pick<PublishedFixer, 'phone' | 'email'> {
  const c = String(contact ?? '').trim();
  if (EMAIL.test(c)) return { email: c };
  if (PHONE.test(c) && c.replace(/\D/g, '').length >= 7) return { phone: c };
  return {};
}

/** The site's snapshot: approved fixers who ticked the consent box, with only the published fields. Never fictional ones. */
export function publishedFixers(fixers: Fixer[]): PublishedFixer[] {
  return fixers
    .filter((f) => f.status === 'approved' && f.publish === true && !f.fictional)
    .slice(0, MAX_PUBLISHED)
    .map((f) => ({ name: f.name, trades: f.trades, baseZip: f.baseZip, radiusMiles: f.radiusMiles, licence: f.licence, licenceState: f.licenceState, ...splitContact(f.contact), ...(f.decidedAt ? { since: f.decidedAt.slice(0, 7) } : {}) }));
}

/** The Worker's check of a pushed snapshot: the list, or why it is refused. Any field beyond the published ones refuses it. */
export function checkSnapshot(b: unknown): { ok: true; fixers: PublishedFixer[] } | { ok: false; problem: string } {
  const list = (b as { fixers?: unknown } | null)?.fixers;
  if (!Array.isArray(list) || list.length > MAX_PUBLISHED) return { ok: false, problem: `Send fixers: a list of at most ${MAX_PUBLISHED}.` };
  for (const x of list) {
    const f = (x ?? {}) as Record<string, unknown>;
    if (Object.keys(f).some((k) => !FIELDS.has(k))) return { ok: false, problem: 'A fixer carries a field that is not published.' };
    if (f.fictional !== undefined) return { ok: false, problem: 'Fixers that come with Skyline are not pushed.' };
    const str = (v: unknown, n: number) => typeof v === 'string' && v.length > 0 && v.length <= n;
    if (!str(f.name, 80) || !str(f.licence, 40) || !str(f.licenceState, 2) || !validZip(String(f.baseZip ?? ''))) return { ok: false, problem: 'A fixer is missing its name, license or ZIP.' };
    if (!Array.isArray(f.trades) || !f.trades.length || f.trades.some((t) => !FIXER_TRADES.includes(String(t)))) return { ok: false, problem: 'A fixer has an unknown trade.' };
    if (!Number.isInteger(f.radiusMiles) || (f.radiusMiles as number) < 1 || (f.radiusMiles as number) > 100) return { ok: false, problem: 'A fixer has a bad travel distance.' };
    if ((f.phone !== undefined && !(typeof f.phone === 'string' && PHONE.test(f.phone))) || (f.email !== undefined && !(typeof f.email === 'string' && EMAIL.test(f.email)))) return { ok: false, problem: 'A fixer has a bad phone or email.' };
    if (f.since !== undefined && !(typeof f.since === 'string' && /^\d{4}-\d\d$/.test(f.since))) return { ok: false, problem: 'A fixer has a bad approval month.' };
    if (!f.phone && !f.email) return { ok: false, problem: 'A fixer has no phone or email.' };
  }
  return { ok: true, fixers: list as PublishedFixer[] };
}

/**
 * The builder's own portal, pushed with the fixers: where an owner near its homes reports a problem under the warranty,
 * and where a fixer asks to join. Links into the builder's Atlassian help center only.
 */
export type PublishedBuilder = { name: string; zip: string; reportUrl: string; joinUrl?: string };
const BUILDER_FIELDS = new Set(['name', 'zip', 'reportUrl', 'joinUrl']);
const PORTAL_URL = /^https:\/\/[a-z0-9-]+\.(atlassian\.net|jira\.com)\/servicedesk\/customer\/portal\/\d+\/create\/\d+$/;
export function checkBuilder(b: unknown): { ok: true; builder: PublishedBuilder } | { ok: false; problem: string } {
  const x = (b ?? {}) as Record<string, unknown>;
  if (typeof b !== 'object' || !b || Object.keys(x).some((k) => !BUILDER_FIELDS.has(k))) return { ok: false, problem: 'The builder carries a field that is not published.' };
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.length > 80 || !validZip(String(x.zip ?? ''))) return { ok: false, problem: 'The builder needs its name and ZIP.' };
  if (typeof x.reportUrl !== 'string' || !PORTAL_URL.test(x.reportUrl) || (x.joinUrl !== undefined && (typeof x.joinUrl !== 'string' || !PORTAL_URL.test(x.joinUrl)))) return { ok: false, problem: "The builder's links must open its own help center." };
  return { ok: true, builder: { name: x.name.trim(), zip: String(x.zip), reportUrl: x.reportUrl, ...(x.joinUrl ? { joinUrl: x.joinUrl as string } : {}) } };
}

/** The 8 fictional DemoDev fixers for the demo, with fictional 555 numbers and example.com emails. */
export function demoDirectory(): PublishedFixer[] {
  return DEMO_FIXERS.map((f, i) => ({ name: f.name, trades: f.trades, baseZip: f.baseZip, radiusMiles: f.radiusMiles, licence: f.licence, licenceState: f.licenceState, phone: `512-555-01${String(10 + i)}`, email: `${f.id}@example.com`, fictional: true as const }));
}
