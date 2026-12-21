// The fixer network desk (docs/superpowers/specs/2026-12-14-fixer-network-design.md). Fixers join through the help
// center and QA or a Jira admin approves them; a person sends one job to the nearest approved fixers, the fixers reply in
// the portal, and the person picks. The agent drafts and lists; a person confirms every send and every pick.
import { fail, ok, type Result } from '../core/types';
import { FIXER_TRADES, fixerTrade, fixerTradeKey, publicSearch, validZip, type PublicSearch } from '../core/fixer';
import { FICTIONAL_FIXERS, finishOffer, fixerForm, fixerLicenseUrl, FIXERS_PER_JOB, JOBS_PER_DAY, nearestFixers, pickOffer, replyTo, type Fixer, type FixerJob, type FixerStatus, type OfferStatus, jobQuote } from '../core/fixerNetwork';
import { DEMO_FIXERS } from '../seed/fixers';
import { publishedFixers, type PublishedBuilder } from '../core/publicDirectory';
import { DEMO_HOME_ZIP } from '../seed/demodev';

/**
 * The builder's own help center links for the public page: the owner's "Report a problem in my home" form and the
 * fixer's join form, near the property's ZIP. None without a portal that has the owner form.
 */
export function builderLinks(s: Settings): PublishedBuilder | undefined {
  const p = s.portal;
  const zip = s.homeZip ?? (!s.property ? DEMO_HOME_ZIP : undefined);
  if (!p?.url || !p.ownerRequestTypeId || !zip) return undefined;
  return { name: s.property?.name ?? 'Skyline', zip, reportUrl: `${p.url}/create/${p.ownerRequestTypeId}`, ...(p.fixerJoinRequestTypeId ? { joinUrl: `${p.url}/create/${p.fixerJoinRequestTypeId}` } : {}) };
}
import { photoSha, sha256Hex } from '../core/photo';
import type { NearbyContractor } from '../core/nearby';

const PHONE_IN = /\+?\(?\d[\d\s().-]{6,}\d/;
const EMAIL_IN = /[^\s,;<>]+@[^\s,;<>]+\.[a-z]{2,}/i;
/** A fixer's free text contact as a phone number and an email address, each when it holds one. */
export function reachOf(contact: string): { phone?: string; email?: string } {
  const c = String(contact ?? '');
  const email = EMAIL_IN.exec(c)?.[0];
  const phone = PHONE_IN.exec(email ? c.replace(email, '') : c)?.[0].trim();
  return { ...(phone && phone.replace(/\D/g, '').length >= 7 ? { phone } : {}), ...(email ? { email } : {}) };
}
import type { Caller, Deps, Settings, Store } from './ports';
import type { Viewer } from './service';

export type FixerHost = {
  deps: Deps;
  store: Store;
  now: () => string;
  viewer: (c: Caller) => Promise<Viewer | undefined>;
  safe: <T>(fn: () => Promise<Result<T>>) => Promise<Result<T>>;
  /** The caller's own punch item (an owner's in their unit, the site team's as the gate allows) and its photo. */
  itemFor: (c: Caller, issueKey: string) => Promise<{ issueKey: string; photoKey?: string } | Result<never>>;
  /** The picked fixer finished: the item's trail says so and QA is told to check and sign. Never closes anything. */
  handToQa: (issueKey: string, actor: string, detail: { fixer: string; photoKey: string }) => Promise<void>;
  /** A step of the fixer job on its punch item's trail (ask, price, pick). Never moves the item. */
  note: (issueKey: string, actor: string, action: 'fixer_asked' | 'fixer_priced' | 'fixer_picked', detail: { fixer?: string; amount?: number; count?: number }) => Promise<void>;
};

export type FixerRow = { id: string; name: string; trades: string[]; tradeKeys: string[]; baseZip: string; radiusMiles: number; licence: string; licenceState: string; licenseUrl: string; contact: string; status: FixerStatus; publish?: true; fictional?: true; joinRequestKey?: string };
/** The site team's view of an item's fixer job; done, report and check once the picked fixer sent a done photo. */
export type ItemFixerJob = { jobId: string; rows: JobOfferRow[]; picked?: string; pickedPrice?: number; canPick: boolean; done?: { at: string; photoKey: string }; report?: string; check?: 'done' | 'not' };
export type JobOfferRow = { fixer: string; status: OfferStatus; price?: number; earliest?: string; miles?: number; bearing?: number; licence: string; licenceState: string; licenseUrl: string; fictional?: true };
/** The fixer the person picked, as the fixer tile draws it: how to reach them, their license, their price and day. */
export type PickedFixer = { fixer: string; phone?: string; email?: string; licence: string; licenceState: string; licenseUrl: string; price?: number; earliest?: string; miles?: number; bearing?: number; done?: string };
/** A punch item's latest fixer job, for the owner's card and QA's Check tile: faces in the order sent, and the pick. */
export type ItemFixer = { jobId: string; faces: { fixer: string; status: OfferStatus; price?: number }[]; picked?: string; done?: { at: string; photoKey: string }; /** QA's look at the done photo. */ check?: 'done' | 'not'; /** The one price shown beside the item, as quoted (jobQuote). */ quote?: { fixer: string; amount: number; picked: boolean; from?: true } };
export type FixerReplies = { jobId: string; trade: string; zip: string; rows: JobOfferRow[]; picked?: string; pickedFixer?: PickedFixer; note: string };
/** The fixers a job would go to, drawn on the distance rings before anything is sent (nearest first, the job's own order). */
export type FixersNear = { trade: string; homeZip?: string; nearby: NearbyContractor[] };
export type SentJob = { sent: true; jobId: string; trade: string; zip: string; sentTo: { fixer: string; miles?: number }[]; alreadySent?: true; note: string };
export type NoFixers = { sent: false; message: string; publicSearch?: PublicSearch };
export type FixerPortalView =
  | { kind: 'join'; requestKey: string; trades: string[]; fixer?: FixerRow }
  | { kind: 'job'; requestKey: string; fixer: string; trade: string; zip: string; area: string; defect: string; answers: string; photoRead: string; status: OfferStatus; price?: number; earliest?: string; demoReply?: true; issueKey?: string; photo?: true; finishedPhoto?: true; doneAt?: string; /** QA said the work is not done: Done is open again. */ check?: 'not' };

/** In the demo with no help center, a join request raised in the local preview uses this type (mock only). */
export const PREVIEW_JOIN_TYPE = 'fixer-join';
const REPLIES_NOTE = 'Prices and dates come from the fixers. SmartSnagFix has not checked them or their license.';
const STAFF_ONLY = 'The site engineer or a Jira admin checks fixers. Ask a Jira admin to add you in SmartSnagFix setup.';
const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const row = (f: Fixer): FixerRow => ({ id: f.id, name: f.name, trades: f.trades.map((t) => fixerTrade(t) ?? t), tradeKeys: f.trades, baseZip: f.baseZip, radiusMiles: f.radiusMiles, licence: f.licence, licenceState: f.licenceState, licenseUrl: fixerLicenseUrl(f), contact: f.contact, status: f.status, ...(f.publish ? { publish: true as const } : {}), ...(f.fictional ? { fictional: true as const } : {}), ...(f.joinRequestKey ? { joinRequestKey: f.joinRequestKey } : {}) });

export class FixerDesk {
  constructor(private h: FixerHost) {}

  /** The site's own fixers, plus the fictional DemoDev ones while the demo is loaded (never stored). */
  private async all(s: Settings): Promise<Fixer[]> {
    const own = (await this.h.store.listMeta<Fixer>('fixer:')).map((x) => x.value);
    return s.property ? own : [...DEMO_FIXERS, ...own];
  }

  private async staff(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    if (!v || v.persona !== 'developer') return fail('FORBIDDEN_ROLE', STAFF_ONLY);
    if (v.role !== 'qa' && !(await this.h.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', STAFF_ONLY);
    return v;
  }

  // ---------- QA or an admin: the fixers who joined ----------
  listFixers(caller: Caller): Promise<Result<{ fixers: FixerRow[]; note?: string }>> {
    return this.h.safe(async () => {
      const v = await this.staff(caller);
      if ('ok' in v) return v;
      const s = await this.h.store.getSettings();
      const order: Record<FixerStatus, number> = { pending: 0, approved: 1, declined: 2 };
      const fixers = (await this.all(s)).sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)).map(row);
      return ok({ fixers });
    });
  }

  /** A person approves or declines; the machine never checks a license. Nobody decides on their own application. */
  decideFixer(caller: Caller, p: { fixerId: string; decision: string }): Promise<Result<{ fixer: FixerRow }>> {
    return this.h.safe(async () => {
      const v = await this.staff(caller);
      if ('ok' in v) return v;
      if (p?.decision !== 'approve' && p?.decision !== 'decline') return fail('VALIDATION', 'decision is approve or decline.');
      const id = clean(p?.fixerId, 80);
      if (DEMO_FIXERS.some((d) => d.id === id)) return fail('INVALID_STATE', 'Fixers that come with Skyline are always approved.');
      const f = await this.h.store.getMeta<Fixer>(`fixer:${id}`);
      if (!f) return fail('NOT_FOUND', 'No fixer with that id.');
      if (f.accountId === caller.accountId) return fail('SOD_VIOLATION', 'You cannot check your own application. Another person checks it.');
      const status: FixerStatus = p.decision === 'approve' ? 'approved' : 'declined';
      if (f.status === status) return ok({ fixer: row(f) });
      const next: Fixer = { ...f, status, decidedBy: caller.accountId, decidedAt: this.h.now() };
      await this.h.store.putMeta(`fixer:${id}`, next);
      await this.pushDirectory();
      if (f.joinRequestKey) await this.h.deps.jira.commentOnRequest(f.joinRequestKey, status === 'approved' ? 'You are approved. Job requests near you will come to you as new requests here.' : 'The builder did not approve this application. Reply here if something on it was wrong.').catch(() => undefined);
      return ok({ fixer: row(next) });
    });
  }

  /** The site's whole published snapshot, after any approval change. A failed push never blocks the decision. */
  async pushDirectory(): Promise<void> {
    const dir = this.h.deps.publicDirectory;
    if (!dir) return;
    const own = (await this.h.store.listMeta<Fixer>('fixer:')).map((x) => x.value);
    await dir.push(publishedFixers(own), builderLinks(await this.h.store.getSettings())).catch(() => undefined);
  }

  // ---------- the fixer, in the portal ----------
  private async joinRequest(caller: Caller, key: string, s: Settings) {
    const joinType = s.portal?.fixerJoinRequestTypeId ?? (s.demoMode ? PREVIEW_JOIN_TYPE : undefined);
    if (!joinType) return undefined;
    const req = await this.h.deps.jira.readPortalRequest(key);
    return req && req.requestTypeId === joinType && req.reporterAccountId === caller.accountId ? req : undefined;
  }

  /** The job behind a fixer's request, if this caller is that fixer (or, in demo mode, replies for a fictional one). */
  private async jobFor(caller: Caller, key: string, s: Settings) {
    const ix = await this.h.store.getMeta<{ jobId: string; fixerId: string }>(`fixerreq:${key}`);
    if (!ix) return undefined;
    const job = await this.h.store.getMeta<FixerJob>(`fixerjob:${ix.jobId}`);
    const fixer = (await this.all(s)).find((f) => f.id === ix.fixerId);
    const offer = job?.offers.find((o) => o.fixerId === ix.fixerId);
    if (!job || !fixer || !offer) return undefined;
    const mine = !!fixer.accountId && fixer.accountId === caller.accountId;
    const demo = !!fixer.fictional && s.demoMode;
    return mine || demo ? { job, fixer, offer, demo: !mine } : undefined;
  }

  fixerPortalView(caller: Caller, p: { requestKey: string }): Promise<Result<FixerPortalView>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
      const key = clean(p?.requestKey, 40).toUpperCase();
      const s = await this.h.store.getSettings();
      const j = await this.jobFor(caller, key, s);
      if (j) {
        const { job, offer } = j;
        return ok({ kind: 'job', requestKey: key, fixer: j.fixer.name, trade: fixerTrade(job.trade) ?? job.trade, zip: job.zip, area: job.area, defect: job.defect, answers: job.answers, photoRead: job.photoRead, status: offer.status, ...(offer.price !== undefined ? { price: offer.price } : {}), ...(offer.earliest ? { earliest: offer.earliest } : {}), ...(j.demo ? { demoReply: true as const } : {}), ...(job.issueKey ? { issueKey: job.issueKey } : {}), ...(job.photoKey ? { photo: true as const } : {}), ...(offer.finishedPhotoKey ? { finishedPhoto: true as const } : {}), ...(offer.doneAt ? { doneAt: offer.doneAt } : {}), ...(job.check && !job.check.ok && offer.fixerId === job.pickedFixerId ? { check: 'not' as const } : {}) });
      }
      if (await this.joinRequest(caller, key, s)) {
        const f = await this.h.store.getMeta<Fixer>(`fixer:f-${key}`);
        return ok({ kind: 'join', requestKey: key, trades: FIXER_TRADES, ...(f ? { fixer: row(f) } : {}) });
      }
      return fail('NOT_FOUND', 'Not a fixer request.');
    });
  }

  /** The fixer's own form on their "Join as a fixer" request. Saved as waiting for the builder's check. */
  fixerJoinSave(caller: Caller, p: Record<string, unknown> & { requestKey?: string }): Promise<Result<{ fixer: FixerRow }>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
      const key = clean(p?.requestKey, 40).toUpperCase();
      const s = await this.h.store.getSettings();
      if (!(await this.joinRequest(caller, key, s))) return fail('NOT_FOUND', 'Not your "Join as a fixer" request.');
      const form = fixerForm(p ?? {});
      if (!form.ok) return fail('VALIDATION', form.problem);
      const id = `f-${key}`;
      const cur = await this.h.store.getMeta<Fixer>(`fixer:${id}`);
      if (cur?.status === 'approved') return fail('INVALID_STATE', 'You are approved already. To change your details, reply on this request and the builder will update them.');
      const f: Fixer = { id, ...form.value, accountId: caller.accountId, joinRequestKey: key, status: 'pending' };
      await this.h.store.putMeta(`fixer:${id}`, f);
      return ok({ fixer: row(f) });
    });
  }

  /** A fixer's price and earliest date, or a decline, on their own job request. */
  fixerJobReply(caller: Caller, p: { requestKey?: string; decline?: boolean; price?: unknown; earliest?: unknown }): Promise<Result<FixerPortalView>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
      const key = clean(p?.requestKey, 40).toUpperCase();
      const s = await this.h.store.getSettings();
      const j = await this.jobFor(caller, key, s);
      if (!j) return fail('NOT_FOUND', 'Not your job request.');
      const at = this.h.now();
      const r = replyTo(j.offer, { decline: p?.decline === true, price: p?.price, earliest: p?.earliest }, at, at.slice(0, 10));
      if (!r.ok) return fail(j.offer.status === 'sent' ? 'VALIDATION' : 'INVALID_STATE', r.problem);
      const offer = { ...r.offer, ...(j.demo ? { demoReply: true as const } : {}) };
      const said = offer.status === 'declined' ? `${j.fixer.name} declined.` : `${j.fixer.name} sent $${offer.price} and ${offer.earliest} as the earliest date.`;
      await this.h.store.putMeta(`fixerjob:${j.job.jobId}`, { ...j.job, offers: j.job.offers.map((o) => (o.fixerId === offer.fixerId ? offer : o)), trail: [...j.job.trail, { at, text: said }] });
      if (j.job.issueKey && offer.price !== undefined) await this.h.note(j.job.issueKey, caller.accountId, 'fixer_priced', { fixer: j.fixer.name, amount: offer.price }).catch(() => undefined);
      return this.fixerPortalView(caller, { requestKey: key });
    });
  }

  /** A photo on the fixer's own job: the item's photo of the defect, or their photo of the finished work. */
  fixerJobPhoto(caller: Caller, p: { requestKey?: string; which?: string }): Promise<Result<{ dataUrl?: string }>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
      const j = await this.jobFor(caller, clean(p?.requestKey, 40).toUpperCase(), await this.h.store.getSettings());
      if (!j) return fail('NOT_FOUND', 'Not your job request.');
      const key = p?.which === 'finished' ? j.offer.finishedPhotoKey : j.job.photoKey;
      if (!key) return fail('NOT_FOUND', 'No photo on this job.');
      return ok({ dataUrl: await this.h.store.getPhoto(key) });
    });
  }

  /**
   * The picked fixer's Done: a photo of the finished work is required; it is kept with the item's photos and the item
   * goes to QA, who checks and signs. The fixer never closes or signs. A second tap answers with the job as it is.
   */
  fixerJobDone(caller: Caller, p: { requestKey?: string; dataUrl?: unknown }): Promise<Result<FixerPortalView>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Sign in to the portal first.');
      const key = clean(p?.requestKey, 40).toUpperCase();
      const j = await this.jobFor(caller, key, await this.h.store.getSettings());
      if (!j) return fail('NOT_FOUND', 'Not your job request.');
      if (j.offer.status === 'done') return this.fixerPortalView(caller, { requestKey: key });
      const dataUrl = typeof p?.dataUrl === 'string' ? p.dataUrl : '';
      if (dataUrl.length > 230_000) return fail('VALIDATION', 'Photo is too large after compression (max about 170 KB).');
      const sha = dataUrl ? await photoSha(dataUrl) : undefined;
      if (dataUrl && !sha) return fail('VALIDATION', 'Photo must be a JPEG, PNG or WebP image.');
      const photoKey = sha ? `${j.job.issueKey ?? j.job.jobId}/${sha.slice(0, 16)}` : undefined;
      const at = this.h.now();
      const r = finishOffer(j.offer, photoKey, at);
      if (!r.ok) return fail(j.offer.status === 'chosen' ? 'VALIDATION' : 'INVALID_STATE', r.problem);
      // Two taps at once: only the first records; the second answers with the job.
      if (!(await this.h.store.claimMeta(`fixerdone:${key}`, at))) return this.fixerPortalView(caller, { requestKey: key });
      await this.h.store.putPhoto(photoKey!, dataUrl);
      const said = `${j.fixer.name} finished the work and added a photo of it.${j.job.issueKey ? ` The site engineer checks ${j.job.issueKey} and signs.` : ''}`;
      // A Done after QA's Not done is a new look: the old one is cleared, so the Check tile comes back.
      const { check: _looked, ...rest } = j.job;
      await this.h.store.putMeta(`fixerjob:${j.job.jobId}`, { ...rest, offers: j.job.offers.map((o) => (o.fixerId === r.offer.fixerId ? r.offer : o)), trail: [...j.job.trail, { at, text: said }] });
      if (j.job.issueKey) await this.h.handToQa(j.job.issueKey, caller.accountId, { fixer: j.fixer.name, photoKey: photoKey! }).catch(() => undefined);
      return this.fixerPortalView(caller, { requestKey: key });
    });
  }

  // ---------- the person, through Rovo ----------
  /**
   * Sends one job to the nearest approved fixers of the trade (Rovo confirms first). The same words on the same day give
   * back the same job, so a double confirm sends nothing twice. No fixer in range: the links version instead.
   */
  sendFixerRequest(caller: Caller, p: Record<string, unknown>, known?: { issueKey: string; photoKey?: string }): Promise<Result<SentJob | NoFixers>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const trade = fixerTradeKey(String(p?.trade ?? ''));
      const zip = clean(p?.zip, 10);
      const defect = clean(p?.defect, 300);
      const area = clean(p?.area, 80);
      const answers = String(p?.answers ?? '').trim().slice(0, 600);
      const photoRead = clean(p?.photoRead, 300);
      if (!trade) return fail('VALIDATION', `trade must be one of: ${FIXER_TRADES.join(', ')}.`);
      if (!validZip(zip)) return fail('VALIDATION', 'zip must be a 5 digit US ZIP, like 78701.');
      if (defect.length < 3) return fail('VALIDATION', 'defect is required: a few words for what the photo shows.');
      // A street address stays with the person until they pick a fixer.
      if (/\b\d{2,6}\s+[A-Za-z0-9 .]+\b(street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|court|ct|way)\b/i.test(`${area} ${answers} ${defect}`)) return fail('VALIDATION', 'Leave the street address out. Say the room or area instead; the fixer you pick gets in touch.');
      // From the person's own punch item: the fixers see its photo, and the finished work goes back to its QA.
      // known: the owner's own item, already checked by the caller (the portal, on the owner's own request).
      const item = known ?? (p?.issueKey ? await this.h.itemFor(caller, clean(p.issueKey, 20).toUpperCase()) : undefined);
      if (item && 'ok' in item) return item;
      const s = await this.h.store.getSettings();
      const near = nearestFixers(await this.all(s), trade, zip);
      const links = publicSearch(trade, zip);
      if (!near.length) return ok({ sent: false, message: `No fixer in the SmartSnagFix network covers ${zip} for this yet.`, ...(links ? { publicSearch: links } : {}) });
      const at = this.h.now();
      const day = at.slice(0, 10);
      // Storage keys take few characters: the words are hashed.
      const sig = (await sha256Hex(new TextEncoder().encode([trade, zip, defect, area].join('|').toLowerCase()) as Uint8Array<ArrayBuffer>)).slice(0, 24);
      const sigKey = `fixersent:${caller.accountId}:${day}:${sig}`;
      const prior = await this.h.store.getMeta<string>(sigKey);
      if (prior) {
        const job = await this.h.store.getMeta<FixerJob>(`fixerjob:${prior}`);
        if (job) return ok(this.sentView(job, true));
      }
      const countKey = `fixerjobs:${caller.accountId}:${day}`;
      const count = (await this.h.store.getMeta<number>(countKey)) ?? 0;
      if (count >= JOBS_PER_DAY) return fail('INVALID_STATE', `You sent ${JOBS_PER_DAY} job requests today. Try again tomorrow.`);
      const seq = ((await this.h.store.getMeta<number>('fixerjobseq')) ?? 0) + 1;
      const jobId = `FJ-${seq}`;
      // Two confirms at once: only the first claims the job; the second answers with it.
      if (!(await this.h.store.claimMeta(sigKey, jobId))) {
        const job = await this.h.store.getMeta<FixerJob>(`fixerjob:${await this.h.store.getMeta<string>(sigKey)}`);
        return job ? ok(this.sentView(job, true)) : fail('CONFLICT', 'That job is being sent. Ask again in a moment.');
      }
      await this.h.store.putMeta('fixerjobseq', seq);
      await this.h.store.putMeta(countKey, count + 1);
      const summary = `Job: ${fixerTrade(trade)} near ${zip}${area ? `, ${area}` : ''}`.slice(0, 200);
      const description = [`What the person says: ${defect}`, area && `Where: ${area}`, answers && `Their answers:\n${answers}`, photoRead && `Photo read (a suggestion): ${photoRead}`, 'Open this request to reply with a price and your earliest date, or decline.'].filter(Boolean).join('\n\n');
      const offers: FixerJob['offers'] = [];
      for (const [i, { fixer, miles, bearing }] of near.entries()) {
        let requestKey: string | undefined;
        // A fictional fixer, or the local preview with no help center: the job's own key stands in for a portal request.
        if (fixer.fictional || !s.portal) requestKey = `${jobId}-${i + 1}`;
        else if (s.portal && fixer.accountId) {
          requestKey = await this.h.deps.jira.raisePortalRequest({ serviceDeskId: s.portal.serviceDeskId, requestTypeId: s.portal.fixerJobRequestTypeId ?? s.portal.requestTypeId }, '', summary, description).catch(() => undefined);
          if (requestKey) await this.h.deps.jira.addRequestParticipants(requestKey, [fixer.accountId]).catch(() => undefined);
        }
        if (requestKey) await this.h.store.putMeta(`fixerreq:${requestKey}`, { jobId, fixerId: fixer.id });
        offers.push({ fixerId: fixer.id, name: fixer.name, ...(miles !== undefined ? { miles } : {}), ...(bearing !== undefined ? { bearing } : {}), ...(requestKey ? { requestKey } : {}), status: 'sent' });
      }
      const job: FixerJob = { jobId, by: caller.accountId, trade, zip, area, defect, answers, photoRead, ...(item ? { issueKey: item.issueKey, ...(item.photoKey ? { photoKey: item.photoKey } : {}) } : {}), at, offers, trail: [{ at, text: `Sent to ${offers.map((o) => o.name).join(', ')}.` }] };
      await this.h.store.putMeta(`fixerjob:${jobId}`, job);
      if (job.issueKey) await this.h.note(job.issueKey, caller.accountId, 'fixer_asked', { count: offers.length }).catch(() => undefined);
      return ok(this.sentView(job, false));
    });
  }

  private sentView(job: FixerJob, again: boolean): SentJob {
    const fictional = job.offers.some((o) => o.fixerId.startsWith('demo-fixer-'));
    return { sent: true, jobId: job.jobId, trade: fixerTrade(job.trade) ?? job.trade, zip: job.zip, sentTo: job.offers.map((o) => ({ fixer: o.name, ...(o.miles !== undefined ? { miles: o.miles } : {}) })), ...(again ? { alreadySent: true as const } : {}), note: `Up to ${FIXERS_PER_JOB} fixers reply here with a price and a date. You pick; nothing is booked until you do.` };
  }

  private async myJob(caller: Caller, jobId: unknown): Promise<FixerJob | Result<never>> {
    if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
    const id = clean(jobId, 20).toUpperCase();
    const mine = (await this.h.store.listMeta<FixerJob>('fixerjob:')).map((x) => x.value).filter((j) => j.by === caller.accountId);
    const job = id ? mine.find((j) => j.jobId === id) : mine.sort((a, b) => b.at.localeCompare(a.at) || Number(b.jobId.slice(3)) - Number(a.jobId.slice(3)))[0];
    return job ?? fail('NOT_FOUND', id ? `No job ${id} of yours.` : 'You have not sent a job to fixers yet.');
  }

  /** The replies to one of the caller's jobs, in the order sent (nearest first). Never ranked. */
  fixerReplies(caller: Caller, p: { jobId?: string }): Promise<Result<FixerReplies>> {
    return this.h.safe(async () => {
      const job = await this.myJob(caller, p?.jobId);
      if ('ok' in job) return job;
      const s = await this.h.store.getSettings();
      const fixers = await this.all(s);
      const rows = job.offers.map((o): JobOfferRow => {
        const f = fixers.find((x) => x.id === o.fixerId);
        return { fixer: o.name, status: o.status, ...(o.price !== undefined ? { price: o.price } : {}), ...(o.earliest ? { earliest: o.earliest } : {}), ...(o.miles !== undefined ? { miles: o.miles } : {}), ...(o.bearing !== undefined ? { bearing: o.bearing } : {}), licence: f?.licence ?? '', licenceState: f?.licenceState ?? '', licenseUrl: f ? fixerLicenseUrl(f) : '', ...(f?.fictional ? { fictional: true as const } : {}) };
      });
      const chosen = job.offers.find((o) => o.fixerId === job.pickedFixerId);
      const pf = chosen && fixers.find((x) => x.id === chosen.fixerId);
      const pickedFixer: PickedFixer | undefined = chosen && pf ? { ...this.pickedOf(chosen, pf) } : undefined;
      return ok({ jobId: job.jobId, trade: fixerTrade(job.trade) ?? job.trade, zip: job.zip, rows, ...(chosen ? { picked: chosen.name } : {}), ...(pickedFixer ? { pickedFixer } : {}), note: REPLIES_NOTE });
    });
  }

  private pickedOf(o: FixerJob['offers'][number], f: Fixer): PickedFixer {
    return { fixer: o.name, ...reachOf(f.contact), licence: f.licence, licenceState: f.licenceState, licenseUrl: fixerLicenseUrl(f), ...(o.price !== undefined ? { price: o.price } : {}), ...(o.earliest ? { earliest: o.earliest } : {}), ...(o.miles !== undefined ? { miles: o.miles } : {}), ...(o.bearing !== undefined ? { bearing: o.bearing } : {}), ...(o.doneAt ? { done: o.doneAt } : {}) };
  }

  /** The fixers a job for this trade would go to, for the rings, before the person asks (no write, no send). */
  fixersNear(caller: Caller, p: { trade?: unknown }): Promise<Result<FixersNear>> {
    return this.h.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const trade = fixerTradeKey(String(p?.trade ?? ''));
      if (!trade) return fail('VALIDATION', `trade must be one of: ${FIXER_TRADES.join(', ')}.`);
      const s = await this.h.store.getSettings();
      const homeZip = s.homeZip ?? (!s.property ? DEMO_HOME_ZIP : undefined);
      const near = homeZip ? nearestFixers(await this.all(s), trade, homeZip) : [];
      const nearby = near.map(({ fixer, miles, bearing }): NearbyContractor => ({ name: fixer.name, ...(miles !== undefined ? { miles } : {}), ...(bearing !== undefined ? { bearing } : {}), onWorkOrder: false, closed: 0, provenFirstTime: 0, proofLine: '', ...(fixer.licence ? { licence: `License ${fixer.licenceState} ${fixer.licence}` } : {}) }));
      return ok({ trade: fixerTrade(trade) ?? trade, ...(homeZip ? { homeZip } : {}), nearby });
    });
  }

  /** Each punch item's latest fixer job (read only), for the owner's card and QA's Check tile. */
  async itemJobs(): Promise<Map<string, ItemFixer>> {
    const out = new Map<string, ItemFixer & { at: string }>();
    for (const { value: j } of await this.h.store.listMeta<FixerJob>('fixerjob:')) {
      if (!j.issueKey || (out.get(j.issueKey)?.at ?? '') > j.at) continue;
      const chosen = j.offers.find((o) => o.fixerId === j.pickedFixerId);
      out.set(j.issueKey, { at: j.at, jobId: j.jobId, faces: j.offers.map((o) => ({ fixer: o.name, status: o.status, ...(o.price !== undefined ? { price: o.price } : {}) })), ...(chosen ? { picked: chosen.name } : {}), ...(chosen?.doneAt && chosen.finishedPhotoKey ? { done: { at: chosen.doneAt, photoKey: chosen.finishedPhotoKey } } : {}), ...(j.check ? { check: j.check.ok ? 'done' : 'not' } : {}), ...((q) => (q ? { quote: q } : {}))(jobQuote(j)) });
    }
    return new Map([...out].map(([k, { at: _at, ...v }]) => [k, v]));
  }

  /** QA's look at a done job, once: a second look answers with the first. The caller checks the role and the item. */
  async recordCheck(jobId: string, check: { ok: boolean; by: string; at: string }): Promise<{ ok: boolean; first: boolean }> {
    const job = await this.h.store.getMeta<FixerJob>(`fixerjob:${jobId}`);
    if (!job) throw new Error(`no job ${jobId}`);
    if (job.check) return { ok: job.check.ok, first: false };
    // Not done: the picked fixer's Done opens again (the old photo stays, marked, until a new one replaces it).
    const picked = job.offers.find((o) => o.fixerId === job.pickedFixerId);
    if (!check.ok && picked?.requestKey) await this.h.store.deleteMeta(`fixerdone:${picked.requestKey.toUpperCase()}`);
    const offers = check.ok ? job.offers : job.offers.map((o) => (o === picked && o.status === 'done' ? { ...o, status: 'chosen' as const } : o));
    await this.h.store.putMeta(`fixerjob:${jobId}`, { ...job, offers, check, trail: [...job.trail, { at: check.at, text: check.ok ? 'The site team says the work looks done.' : 'The site team says the work is not done.' }] });
    return { ok: check.ok, first: true };
  }

  /** The person's pick (Rovo confirms first). The others are told they were not chosen. */
  pickFixer(caller: Caller, p: { jobId?: string; fixer?: string }): Promise<Result<{ jobId: string; picked: string; contact: string; licence: string; licenseUrl: string; message: string; pickedFixer?: PickedFixer }>> {
    return this.h.safe(async () => {
      const job = await this.myJob(caller, p?.jobId);
      if ('ok' in job) return job;
      const want = clean(p?.fixer, 80).toLowerCase();
      if (!want) return fail('VALIDATION', 'fixer is required: the name of the fixer the person picked.');
      const offer = job.offers.find((o) => o.name.toLowerCase() === want || o.fixerId === want);
      if (!offer) return fail('NOT_FOUND', `That fixer was not sent job ${job.jobId}.`);
      const at = this.h.now();
      const r = pickOffer(job, offer.fixerId, at);
      if (!r.ok) return fail('INVALID_STATE', r.problem);
      await this.h.store.putMeta(`fixerjob:${job.jobId}`, r.job);
      if (job.issueKey) await this.h.note(job.issueKey, caller.accountId, 'fixer_picked', { fixer: offer.name, ...(offer.price !== undefined ? { amount: offer.price } : {}) }).catch(() => undefined);
      for (const o of r.job.offers) {
        if (!o.requestKey || o.fixerId.startsWith('demo-fixer-')) continue;
        if (o.status === 'chosen') await this.h.deps.jira.commentOnRequest(o.requestKey, 'You were chosen for this job. The person will contact you with the address.').catch(() => undefined);
        else if (o.status === 'not_chosen') await this.h.deps.jira.commentOnRequest(o.requestKey, 'You were not chosen: the person picked another fixer for this job. Thank you for replying.').catch(() => undefined);
      }
      const f = (await this.all(await this.h.store.getSettings())).find((x) => x.id === offer.fixerId);
      const chosen = r.job.offers.find((o) => o.fixerId === offer.fixerId)!;
      return ok({ jobId: job.jobId, picked: offer.name, contact: f?.contact ?? '', licence: f?.licence ?? '', licenseUrl: f ? fixerLicenseUrl(f) : '', ...(f ? { pickedFixer: this.pickedOf(chosen, f) } : {}), message: `You picked ${offer.name}. The others were told they were not chosen. Contact ${offer.name} to agree the visit; check the license before work starts.` });
    });
  }

  // ---------- the site team, on a punch item (lane H: F6 and round 2 A4) ----------
  private async siteTeam(caller: Caller): Promise<Viewer | Result<never>> {
    const v = await this.h.viewer(caller);
    return v && v.persona === 'developer' && v.role !== 'contractor' ? v : fail('FORBIDDEN_ROLE', 'The site team sends a job to fixers from the punch item.');
  }

  /**
   * From the item: the job goes to the picked fixer when they joined the network for this trade, else to the nearest
   * approved fixers of the trade. One job per item and pick: a second tap answers with the same job.
   */
  sendItemJob(caller: Caller, p: { issueKey?: unknown; fixer?: unknown }): Promise<Result<SentJob | NoFixers>> {
    return this.h.safe(async () => {
      const v = await this.siteTeam(caller);
      if ('ok' in v) return v;
      const key = clean(p?.issueKey, 20).toUpperCase();
      const item = await this.h.itemFor(caller, key);
      if ('ok' in item) return item;
      const sn = (await this.h.store.getSnag(key))!;
      const trade = fixerTradeKey(String(sn.discipline));
      if (!trade) return fail('VALIDATION', 'No fixer trade covers this kind of work.');
      const s = await this.h.store.getSettings();
      const zip = s.homeZip ?? (!s.property ? DEMO_HOME_ZIP : '');
      if (!validZip(zip)) return fail('VALIDATION', 'Set the home ZIP in Settings first.');
      const all = await this.all(s);
      const want = clean(p?.fixer, 80).toLowerCase();
      const named = all.find((f) => f.status === 'approved' && f.name.toLowerCase() === want && f.trades.includes(trade));
      const near = named ? [nearestFixers([named], trade, zip, 1)[0] ?? { fixer: named }] : nearestFixers(all, trade, zip);
      if (!near.length) return ok({ sent: false, message: `No fixer in the SmartSnagFix network covers ${zip} for this yet.` });
      const claim = `fixeritem:${key}:${named?.id ?? 'near'}`;
      const prior = await this.h.store.getMeta<string>(claim);
      const old = prior ? await this.h.store.getMeta<FixerJob>(`fixerjob:${prior}`) : undefined;
      if (old) return ok(this.sentView(old, true));
      const seq = ((await this.h.store.getMeta<number>('fixerjobseq')) ?? 0) + 1;
      const jobId = `FJ-${seq}`;
      if (!(await this.h.store.claimMeta(claim, jobId))) {
        const job = await this.h.store.getMeta<FixerJob>(`fixerjob:${await this.h.store.getMeta<string>(claim)}`);
        return job ? ok(this.sentView(job, true)) : fail('CONFLICT', 'That job is being sent. Try again in a moment.');
      }
      await this.h.store.putMeta('fixerjobseq', seq);
      const at = this.h.now();
      const summary = `Job: ${fixerTrade(trade)} near ${zip}, ${sn.room}`.slice(0, 200);
      const description = [`What needs fixing: ${sn.rawText}`, `Where: ${sn.room}`, 'Open this request to reply with a price and your earliest date, or decline.'].join('\n\n');
      const offers: FixerJob['offers'] = [];
      for (const [i, { fixer, miles, bearing }] of near.entries()) {
        let requestKey: string | undefined;
        if (fixer.fictional || !s.portal) requestKey = `${jobId}-${i + 1}`;
        else if (fixer.accountId) {
          requestKey = await this.h.deps.jira.raisePortalRequest({ serviceDeskId: s.portal.serviceDeskId, requestTypeId: s.portal.fixerJobRequestTypeId ?? s.portal.requestTypeId }, '', summary, description).catch(() => undefined);
          if (requestKey) await this.h.deps.jira.addRequestParticipants(requestKey, [fixer.accountId]).catch(() => undefined);
        }
        if (requestKey) await this.h.store.putMeta(`fixerreq:${requestKey}`, { jobId, fixerId: fixer.id });
        offers.push({ fixerId: fixer.id, name: fixer.name, ...(miles !== undefined ? { miles } : {}), ...(bearing !== undefined ? { bearing } : {}), ...(requestKey ? { requestKey } : {}), status: 'sent' });
      }
      const job: FixerJob = { jobId, by: caller.accountId, trade, zip, area: sn.room, defect: sn.rawText.slice(0, 300), answers: '', photoRead: '', issueKey: key, ...(item.photoKey ? { photoKey: item.photoKey } : {}), at, offers, trail: [{ at, text: `Sent to ${offers.map((o) => o.name).join(', ')}.` }] };
      await this.h.store.putMeta(`fixerjob:${jobId}`, job);
      if (job.issueKey) await this.h.note(job.issueKey, caller.accountId, 'fixer_asked', { count: offers.length }).catch(() => undefined);
      return ok(this.sentView(job, false));
    });
  }

  /**
   * The newest fixer job sent for a punch item, whoever sent it (the owner or the site team), for the site team: each
   * offer with its price and earliest day, the pick and its price, and whether this person may pick (they sent it).
   */
  itemFixerJob(caller: Caller, p: { issueKey?: unknown }): Promise<Result<ItemFixerJob | null>> {
    return this.h.safe(async () => {
      const v = await this.siteTeam(caller);
      if ('ok' in v) return v;
      const key = clean(p?.issueKey, 20).toUpperCase();
      const item = await this.h.itemFor(caller, key);
      if ('ok' in item) return item;
      const jobs = (await this.h.store.listMeta<FixerJob>('fixerjob:')).map((x) => x.value).filter((j) => j.issueKey === key);
      const job = jobs.sort((a, b) => b.at.localeCompare(a.at) || Number(b.jobId.slice(3)) - Number(a.jobId.slice(3)))[0];
      if (!job) return ok(null);
      const fixers = await this.all(await this.h.store.getSettings());
      const rows = job.offers.map((o): JobOfferRow => {
        const f = fixers.find((x) => x.id === o.fixerId);
        return { fixer: o.name, status: o.status, ...(o.price !== undefined ? { price: o.price } : {}), ...(o.earliest ? { earliest: o.earliest } : {}), ...(o.miles !== undefined ? { miles: o.miles } : {}), ...(o.bearing !== undefined ? { bearing: o.bearing } : {}), licence: f?.licence ?? '', licenceState: f?.licenceState ?? '', licenseUrl: f ? fixerLicenseUrl(f) : '', ...(f?.fictional ? { fictional: true as const } : {}) };
      });
      const picked = job.offers.find((o) => o.fixerId === job.pickedFixerId);
      const done = picked?.doneAt && picked.finishedPhotoKey ? { done: { at: picked.doneAt, photoKey: picked.finishedPhotoKey }, ...(job.photoKey ? { report: job.photoKey } : {}), ...(job.check ? { check: job.check.ok ? ('done' as const) : ('not' as const) } : {}) } : {};
      return ok({ jobId: job.jobId, rows, ...(picked ? { picked: picked.name, ...(picked.price !== undefined ? { pickedPrice: picked.price } : {}) } : {}), canPick: job.by === caller.accountId && !picked, ...done });
    });
  }
}
