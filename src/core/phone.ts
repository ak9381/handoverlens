// Crew phone numbers for WhatsApp. Stored as E.164 digits without the plus, the form WhatsApp sends (wa_id).
// Same rule as the Worker's normalisePhone (whatsapp-worker/src/crypto.ts). Pure, no Forge imports.
import type { WorkOrder } from './types';

/** "+1 (650) 555-1234" and "001 650 555 1234" both become "16505551234". Undefined when it is not a phone number. */
export function normalisePhone(raw: unknown): string | undefined {
  let d = String(raw ?? '').trim().replace(/[\s().-]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  return /^[1-9]\d{6,14}$/.test(d) ? d : undefined;
}

/** A number typed with its country code (+ or 00 first). A bare national number could be anyone's in another country. */
export const hasCountryCode = (raw: unknown) => /^\s*(\+|00)/.test(String(raw ?? ''));
export const COUNTRY_CODE_MESSAGE = 'Add the country code, e.g. +1 555 555 0100';

/** Only the last 4 digits ever reach a log line or an actor id. */
export const last4 = (phone: string) => phone.replace(/\D/g, '').slice(-4);
export const maskPhone = (phone: string) => `***${last4(phone)}`;

export type CrewMember = { name: string; company: string; woIds: string[] };

/**
 * The crew member a phone belongs to: one company, and every work order of that company that lists the phone.
 * The same phone on two companies' work orders is ambiguous and resolves to nobody.
 */
export function crewByPhone(wos: WorkOrder[], phone: string): CrewMember | undefined {
  const hits = wos.flatMap((w) => (w.crew ?? []).filter((c) => c.phone === phone).map((c) => ({ w, c })));
  if (!hits.length || new Set(hits.map((h) => h.w.contractorName)).size !== 1) return undefined;
  return { name: hits[0].c.name || hits[0].w.contractorName, company: hits[0].w.contractorName, woIds: [...new Set(hits.map((h) => h.w.woId))] };
}
