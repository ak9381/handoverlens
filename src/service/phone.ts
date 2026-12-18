// The SmartSnagFix phone app for people with no Jira seat (docs/contractor-phone-contract.md). Crews and residents are
// JSM customers: the phone writes on their own request (a comment with an SSF1 line and the photo attached) and a Forge
// trigger on the comment brings it here. Who wrote it comes from Jira's comment author, never from the block.
// A crew's step goes through the portal's own record path (portalRecordFor), so every gate, photo check and claim
// rule applies; a resident's answer goes through confirmFixed. Nothing here closes, signs, witnesses or approves.
import { WhatsAppDesk, phoneText } from './whatsapp';
import type { Viewer } from './service';
import { fail, type Result, type Snag } from '../core/types';
import { parseBlock, type AnswerBlock, type CrewBlock, type PhotoBlock, type StepBlock, type VideoBlock } from '../core/phoneBlock';
import { shortDay } from '../core/laborEvidence';
import { canonUnit } from '../core/spoken';
import { actorId } from '../core/sod';
import { stageStatuses } from '../core/gate';
import { photoSha } from '../core/photo';
import { DONE_STATES } from '../core/state';

/** The photo bytes the portal path takes (230,000 characters as a data URL). The phone sends at most 160 KB. */
export const PHONE_MAX_PHOTO_BYTES = 172_000;

export type PhoneEvent = { issueKey: string; commentId: string; atlassianId?: string };
/** ignored: not a phone block (or not ours). repeat: this id was already recorded. */
export type PhoneOutcome = { done: 'ignored' | 'recorded' | 'refused' | 'repeat'; reply?: string };
type Done = { ok: boolean; text?: string };

const toBase64 = (bytes: Uint8Array) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

export class PhoneDesk extends WhatsAppDesk {
  /** One comment event on a portal request. Replies on the request in plain words with the block's short reference. */
  async phoneComment(ev: PhoneEvent): Promise<PhoneOutcome> {
    const s = await this.store.getSettings();
    const key = String(ev?.issueKey ?? '').toUpperCase();
    const commentId = String(ev?.commentId ?? '');
    if (!s.portal || !key.startsWith(`${s.portal.projectKey}-`) || !/^\d{1,20}$/.test(commentId)) return { done: 'ignored' };
    const c = await this.deps.jira.readComment(key, commentId);
    if (!c?.author) return { done: 'ignored' };
    // The event's person and the comment's author must be the same account; the block never names anyone.
    if (ev.atlassianId && ev.atlassianId !== c.author) return { done: 'ignored' };
    const b = parseBlock(c.text);
    if (b === undefined) return { done: 'ignored' };
    if (typeof b === 'string') return this.answer(key, { ok: false, text: `Not saved: ${b} Send it again from the phone.` }, '');
    // One id records once: the phone sends again when it never heard back. A refusal frees the id for a retry.
    const seen = `phone-msg:${key}:${b.id}`;
    if (!(await this.store.claimMeta(seen, { at: this.now(), by: c.author }))) return { done: 'repeat' };
    let out: Done;
    try {
      out = b.kind === 'step' ? await this.phoneStep(key, c.author, b) : b.kind === 'video' ? await this.phoneVideo(key, c.author, b) : b.kind === 'answer' ? await this.phoneAnswer(key, c.author, b) : b.kind === 'crew' ? await this.phoneCrewEvidence(key, c.author, b) : await this.phonePhoto(key, c.author, b);
    } catch (e) {
      await this.store.deleteMeta(seen);
      throw e;
    }
    if (!out.ok) await this.store.deleteMeta(seen);
    return this.answer(key, out, b.id.slice(0, 8));
  }

  private async answer(key: string, out: Done, ref: string): Promise<PhoneOutcome> {
    const reply = out.text ? phoneText(`${out.text}${ref ? ` (ref ${ref})` : ''}`) : undefined;
    if (reply) await this.deps.jira.commentOnRequest(key, reply).catch(() => undefined);
    return { done: out.ok ? 'recorded' : 'refused', ...(reply ? { reply } : {}) };
  }

  /**
   * The crew member on this request, strictly: mapped to the work order's company in Settings (portal customers or
   * contractor accounts). No demo-mode shortcut and no staff role: a QA account cannot record as a crew.
   */
  async phoneCrew(accountId: string, requestKey: string): Promise<{ v: Viewer; key: string } | Result<never>> {
    const s = await this.store.getSettings();
    if (!accountId) return fail('FORBIDDEN_ROLE', 'Sign in on the phone first.');
    if (!s.projectKey) return fail('INVALID_STATE', 'SmartSnagFix is not set up yet.');
    const role = s.roleMap?.[accountId];
    if (role && role !== 'contractor') return fail('FORBIDDEN_ROLE', 'This account has a site team role, so it cannot record steps as a crew.');
    const company = s.portalCompanyMap?.[accountId] ?? s.companyMap?.[accountId];
    if (!company) return fail('FORBIDDEN_ROLE', 'This account is not on a contractor crew in SmartSnagFix. Ask the site team to add your email.');
    const key = await this.deps.jira.linkedPunchItem(requestKey, s.projectKey);
    const snag = key ? await this.store.getSnag(key) : undefined;
    if (!key || !snag) return fail('NOT_FOUND', 'This request is not a SmartSnagFix job.');
    if ([snag.materialsRequest, ...(snag.materialsRequest?.extras ?? [])].some((r) => r?.issueKey === requestKey)) return fail('NOT_FOUND', 'This is a materials request, not a repair job.');
    const wo = (await this.store.listWorkOrders()).find((w) => w.woId === snag.woId);
    if (!wo || wo.contractorName !== company) return fail('FORBIDDEN_ROLE', "This job is on another company's work order.");
    return { v: { accountId, role: 'contractor', actorId: actorId(accountId, 'contractor', s.demoMode), demoMode: s.demoMode, persona: 'contractor', company }, key };
  }

  /** The photo the phone attached with this block: by its file name and its author, within the size the path takes. */
  private async attachedPhoto(requestKey: string, author: string, fileName: string): Promise<string | { error: string }> {
    const a = (await this.deps.jira.listAttachments(requestKey)).find((x) => x.fileName === fileName && (!x.author || x.author === author));
    if (!a) return { error: 'the photo did not arrive. Send it again.' };
    if (!/^image\/(jpeg|png)$/.test(a.mimeType)) return { error: 'send a camera photo.' };
    if (a.size > PHONE_MAX_PHOTO_BYTES) return { error: 'the photo is too large. Send it again from the phone.' };
    const bytes = await this.deps.jira.readAttachment(a.id);
    if (!bytes) return { error: 'the photo did not arrive. Send it again.' };
    return `data:${a.mimeType};base64,${toBase64(bytes)}`;
  }

  private async phoneStep(requestKey: string, author: string, b: StepBlock): Promise<Done> {
    const no = (m: string) => ({ ok: false, text: `Step ${b.step} not saved: ${m}` });
    const pc = await this.phoneCrew(author, requestKey);
    if ('ok' in pc) return no(pc.ok ? '' : pc.error.message);
    // The material is counted in the step's own unit; the phone converts before it sends.
    const c = await this.loadChain(pc.key);
    const step = c ? stageStatuses(c).find((x) => x.seq === b.step)?.step : undefined;
    if (b.materialUnit && step?.material && canonUnit(b.materialUnit) !== canonUnit(step.material.unit)) return no(`the material was sent in ${b.materialUnit}; this step counts ${step.material.unit}.`);
    let dataUrl = '';
    if (b.photo) {
      const got = await this.attachedPhoto(requestKey, author, b.photo);
      if (typeof got !== 'string') return no(got.error);
      dataUrl = got;
    }
    const r = await this.portalRecordFor(pc, {
      seq: b.step, dataUrl, reading: b.reading, crew: b.crew, materialQty: b.materialQty, qty: b.qty, capturedAt: b.taken, doorCode: b.door, hours: b.hours, ...(b.picked ? { picked: true } : {}),
      ...(b.said ? { note: `Said on the phone: ${b.said}` } : {}),
    }, { channel: 'phone' });
    if (!r.ok) return no(`${r.error.message[0].toLowerCase()}${r.error.message.slice(1)}`);
    if (r.data.status === 'rejected') return { ok: true, text: `Step ${b.step} was saved but did not pass: ${(r.data.missing ?? []).map((m) => m.why).join('; ') || 'check the step'}. Take it again.` };
    const parts = [`Step ${b.step} saved.`];
    if (r.data.status === 'witness_pending') parts.push('Record a 30 second video and say what you did.');
    if (r.data.status === 'headcount_pending') parts.push('Someone from the site team will count the crew.');
    if (r.data.claim) parts.push(`${r.data.claim}: over the allowance, an engineer will check it.`);
    return { ok: true, text: parts.join(' ') };
  }

  /** A hold point's video (SSF1 video): the frames attached with the block, through the same path as the panel and portal. */
  private async phoneVideo(requestKey: string, author: string, b: VideoBlock): Promise<Done> {
    const t0 = Date.now();
    const no = (m: string) => ({ ok: false, text: `Video of step ${b.step} not saved: ${m}` });
    const pc = await this.phoneCrew(author, requestKey);
    if ('ok' in pc) return no(pc.ok ? '' : pc.error.message);
    const keys: string[] = [];
    for (const f of b.frames) {
      const got = await this.attachedPhoto(requestKey, author, f);
      if (typeof got !== 'string' || !got.startsWith('data:image/jpeg')) return no(typeof got === 'string' ? 'send camera frames.' : got.error);
      const sha = await photoSha(got);
      if (!sha) return no('a frame is not readable.');
      const photoKey = `${pc.key}/${sha.slice(0, 16)}`;
      await this.store.putPhoto(photoKey, got);
      keys.push(photoKey);
    }
    // Carter carried it in: the comment trigger's event (src/index.ts captureCreated), timed from here.
    const r = await this.inspectVideoFor(pc.v, pc.key, b.step, keys, b.said, { type: 'avi:jira:commented:issue', t0 });
    if (!r.ok) return no(`${r.error.message[0].toLowerCase()}${r.error.message.slice(1)}`);
    return { ok: true, text: `Video of step ${b.step} sent. Wait for the site engineer to check step ${b.step}.` };
  }

  /**
   * Crew evidence for a labor day (SSF1 crew): the crew member on this request's work order, the photos attached with
   * the block, through the same path as the portal. Each photo's taken time decides its mark, never the phone.
   */
  private async phoneCrewEvidence(requestKey: string, author: string, b: CrewBlock): Promise<Done> {
    const no = (m: string) => ({ ok: false, text: `Crew evidence for ${shortDay(b.day)} not saved: ${m}` });
    const pc = await this.phoneCrew(author, requestKey);
    if ('ok' in pc) return no(pc.ok ? '' : pc.error.message);
    const sn = await this.store.getSnag(pc.key);
    const wo = (await this.store.listWorkOrders()).find((w) => w.woId === sn?.woId);
    if (!wo) return no('this job has no work order.');
    const photos: { dataUrl: string; capturedAt?: string }[] = [];
    for (const p of b.photos) {
      const got = await this.attachedPhoto(requestKey, author, p.photo);
      if (typeof got !== 'string') return no(got.error);
      photos.push({ dataUrl: got, ...(p.taken ? { capturedAt: p.taken } : {}) });
    }
    let sheet: { dataUrl: string; capturedAt?: string } | undefined;
    if (b.sheet) {
      const got = await this.attachedPhoto(requestKey, author, b.sheet.photo);
      if (typeof got !== 'string') return no(got.error);
      sheet = { dataUrl: got, ...(b.sheet.taken ? { capturedAt: b.sheet.taken } : {}) };
    }
    const r = await this.billing.submitEvidenceFor(pc.v, wo, { day: b.day, photos, ...(sheet ? { sheet } : {}), names: b.names, note: b.note }, 'phone');
    if (!r.ok) return no(`${r.error.message[0].toLowerCase()}${r.error.message.slice(1)}`);
    return { ok: true, text: `Crew evidence for ${shortDay(b.day)} saved. The site engineer reviews it.${r.data.marked ? ` ${r.data.marked === 1 ? '1 photo was not dated that day, so it is marked.' : `${r.data.marked} photos were not dated that day, so they are marked.`}` : ''}` };
  }

  /** The resident's own request: only its reporter answers, as in the portal (ownerConfirm). */
  private async ownerItem(requestKey: string, author: string): Promise<Snag | string> {
    const sn = (await this.store.listSnags()).find((x) => x.ownerRequestKey === requestKey);
    if (!sn) return 'this request is not a reported problem in SmartSnagFix yet.';
    const req = await this.deps.jira.readPortalRequest(requestKey);
    if (!req || req.reporterAccountId !== author) return 'only the person who reported it can answer.';
    return sn;
  }

  private async phoneAnswer(requestKey: string, author: string, b: AnswerBlock): Promise<Done> {
    const sn = await this.ownerItem(requestKey, author);
    if (typeof sn === 'string') return { ok: false, text: `Not saved: ${sn}` };
    if ((await this.store.listSnags()).some((x) => x.comebackOf === sn.issueKey)) return { ok: false, text: 'You already told us it is not fixed, so it was reopened.' };
    if (sn.ownerConfirmedAt) return { ok: false, text: 'You already said it is fixed.' };
    let photo: string | undefined;
    if (b.photo) {
      const got = await this.attachedPhoto(requestKey, author, b.photo);
      if (typeof got !== 'string') return { ok: false, text: `Not saved: ${got.error}` };
      photo = got;
    }
    const r = await this.confirmFixed(sn, { fixed: b.fixed, note: b.said });
    if (!r.ok) return { ok: false, text: `Not saved: ${r.error.message}` };
    // "No" with a photo: the comeback item carries it, as a photo added by the owner.
    if (r.data.comeback && photo) await this.ownerPhoto(r.data.comeback, photo).catch(() => undefined);
    // confirmFixed already answers a "No" on the request; a "Yes" gets a short thank you.
    return { ok: true, text: b.fixed ? 'Thank you, it is noted that it is fixed.' : undefined };
  }

  /** A resident's report photo that came after the report was made into a punch item. */
  private async phonePhoto(requestKey: string, author: string, b: PhotoBlock): Promise<Done> {
    let sn: Snag | string = 'this request is not a reported problem in SmartSnagFix yet.';
    // shortcut: the report's create event may still be running when the photo's comment arrives; three short waits
    // cover it on a normal day. Upgrade to a queue retry if photos go missing in the trail.
    for (let i = 0; i < 4 && typeof sn === 'string'; i++) {
      sn = await this.ownerItem(requestKey, author);
      if (typeof sn === 'string' && i < 3 && !sn.startsWith('only')) {
        await this.pause(1500);
        this.store.fresh?.();
      }
      else break;
    }
    if (typeof sn === 'string') return { ok: false, text: `Not saved: ${sn}` };
    if (sn.photoKey || DONE_STATES.includes(sn.state)) return { ok: true };
    const got = await this.attachedPhoto(requestKey, author, b.photo);
    if (typeof got !== 'string') return { ok: false, text: `Not saved: ${got.error}` };
    await this.ownerPhoto(sn.issueKey, got);
    return { ok: true };
  }

  private async ownerPhoto(issueKey: string, dataUrl: string): Promise<void> {
    const sn = await this.store.getSnag(issueKey);
    const sha = await photoSha(dataUrl);
    if (!sn || !sha) return;
    const photoKey = `${issueKey}/${sha.slice(0, 16)}`;
    await this.store.putPhoto(photoKey, dataUrl);
    await this.store.atomically([{ kind: 'snag', value: { ...sn, photoKey } }, { kind: 'audit', value: await this.audit(issueKey, `tenant:${sn.unitId}`, 'photo_added', { photoKey, channel: 'phone' }) }]);
  }

  /** Tests make this instant. */
  protected pause(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }
}

