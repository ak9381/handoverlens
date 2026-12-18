// Photo read, the Forge side: the capture trigger and the comment trigger call this, as the app (no user).
// Round 1 reads the phone's crop (crop.jpg, sent first) or the frame around the pin; rounds 2 and 3 carry text only.
// The result lives on the item as handoverlens.look (docs/photo-look-contract.md). Nothing here ever blocks a capture:
// every failure ends as status 'error', and round 1 is tried once more on the next event.
import { answerOf, canAnswer, LOOK_PROPERTY, MAX_LOOK_ROUNDS, shouldStartLook, type LookReply, type PhotoLook } from '../core/look';
import type { Jira, LookCall, PhotoLooker } from './ports';

/**
 * claim: the store's claimMeta, so of two trigger runs for one event (issue created and updated together) only one
 * reads; otherwise the later run overwrites the question the phone already showed (live 15 Dec, HL-62).
 */
/**
 * deadlineMs: wall clock (Date.now) by which the model must have answered. A product-event trigger is stopped at 25 s
 * and Forge's timeoutSeconds does not apply to it, so a slow read ends as status 'error' (retried once on the item's
 * next event) instead of being killed while 'pending'.
 */
type Deps = { jira: Jira; looker: PhotoLooker; now?: () => string; log?: (line: string) => void; claim?: (key: string, value: unknown) => Promise<boolean>; /** Frees a claim whose pending write failed, so the next event can start the read. */ release?: (key: string) => Promise<unknown>; deadlineMs?: number; /** Told once per finished round (ready or error): the Agent activity row. Never blocks the read. */ done?: (issueKey: string, look: PhotoLook) => Promise<unknown> };
type RoundOne = { crop?: string; frame?: string; pin?: { x: number; y: number }; words: string; room: string };
type Cap = { text?: string; room?: string; pointX?: number; pointY?: number; recheckOf?: unknown };

const isReply = (r: LookReply | { error: string; status?: number }): r is LookReply => !('error' in r);

export class PhotoLookDesk {
  constructor(private deps: Deps) {}
  private now() {
    return this.deps.now?.() ?? new Date().toISOString();
  }
  private log(line: string) {
    (this.deps.log ?? console.log)(line);
  }
  private async read(issueKey: string) {
    try {
      return (await this.deps.jira.getIssueProperty(issueKey, LOOK_PROPERTY)) as PhotoLook | undefined;
    } catch {
      return undefined;
    }
  }
  /** One call, retried once at once when it failed fast for a passing reason (never past the daily cap or bad input). */
  private async call(input: LookCall) {
    const t0 = Date.now();
    const r = await this.timed(input);
    if (isReply(r) || r.status === 429 || r.status === 400 || r.status === 408 || Date.now() - t0 > 8000) return r;
    return this.timed(input).then((x) => (isReply(x) ? x : r));
  }
  /** One look, cut off at the deadline (status 408) so the property is never left pending by a stopped trigger. */
  private async timed(input: LookCall): Promise<LookReply | { error: string; status?: number }> {
    const failed = (e: unknown) => ({ error: String(e).slice(0, 120) });
    const left = this.deps.deadlineMs === undefined ? undefined : this.deps.deadlineMs - Date.now();
    if (left === undefined) return this.deps.looker.look(input).catch(failed);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<{ error: string; status: number }>((res) => (timer = setTimeout(() => res({ error: 'The photo read took too long.', status: 408 }), Math.max(0, left))));
    try {
      return await Promise.race([this.deps.looker.look(input).catch(failed), late]);
    } finally {
      clearTimeout(timer);
    }
  }
  /** The pending write after a claim: when it fails, nothing ran, so the claim is freed for the next try. */
  private async pending(issueKey: string, l: PhotoLook, claimed: string) {
    try {
      await this.write(issueKey, l);
    } catch (e) {
      await this.deps.release?.(claimed).catch(() => undefined);
      throw e;
    }
  }
  private async write(issueKey: string, l: PhotoLook) {
    await this.deps.jira.setIssueProperty(issueKey, LOOK_PROPERTY, l);
    if (l.status !== 'pending') await this.deps.done?.(issueKey, l).catch(() => undefined);
  }

  /**
   * A capture event (created, or a file landed): start round 1 once a picture is there. The crop alone is enough, so
   * the read starts as soon as crop.jpg lands; the frame that follows does not start it again.
   */
  async onCapture(issueKey: string): Promise<PhotoLook | undefined> {
    try {
      const startedAt = this.now();
      const was = await this.read(issueKey);
      if (!shouldStartLook(was, Date.parse(startedAt))) return undefined;
      const cap = await this.deps.jira.readCapture(issueKey);
      const c = (cap?.capture ?? {}) as Cap;
      if (!cap?.labels.includes('handoverlens-capture') || c.recheckOf) return undefined;
      if (!cap.cropDataUrl && !cap.photoDataUrl) return undefined;
      // Claimed on the state it starts from: a second run that saw the same state stops here.
      if (this.deps.claim && !(await this.deps.claim(`look:${issueKey}:start:${was?.at ?? 'new'}`, { at: startedAt }))) return undefined;
      const pin = typeof c.pointX === 'number' && typeof c.pointY === 'number' ? { x: c.pointX, y: c.pointY } : undefined;
      return await this.round1(issueKey, was, startedAt, `look:${issueKey}:start:${was?.at ?? 'new'}`, { crop: cap.cropDataUrl, frame: cap.photoDataUrl, pin, words: String(c.text ?? cap.text ?? ''), room: String(c.room ?? '') });
    } catch (e) {
      // The capture itself is already saved; the look stays as it was and the next event tries again.
      this.log(`look ${issueKey}: ${String(e).slice(0, 160)}`);
      return undefined;
    }
  }

  /**
   * Round 1 from pictures handed over directly (a resident's tap on their own photo in the portal), with the same
   * states, claim and retry rule as a capture. Undefined when a read already ran or is running.
   */
  async startWith(issueKey: string, input: RoundOne): Promise<PhotoLook | undefined> {
    const startedAt = this.now();
    const was = await this.read(issueKey);
    if (!shouldStartLook(was, Date.parse(startedAt)) || (!input.crop && !input.frame)) return undefined;
    if (this.deps.claim && !(await this.deps.claim(`look:${issueKey}:start:${was?.at ?? 'new'}`, { at: startedAt }))) return undefined;
    return this.round1(issueKey, was, startedAt, `look:${issueKey}:start:${was?.at ?? 'new'}`, input);
  }

  private async round1(issueKey: string, was: PhotoLook | undefined, startedAt: string, claimed: string, i: RoundOne): Promise<PhotoLook> {
    const tries = (was?.status === 'error' ? was.tries ?? 1 : 0) + 1;
    const from = i.crop ? 'crop' : 'frame';
    const base: PhotoLook = { round: 1, seen: '', trade: '', hazard: false, question: null, answers: [], status: 'pending', model: '', at: this.now(), tries, from, startedAt };
    await this.pending(issueKey, base, claimed);
    const r = await this.call({
      ...(i.crop ? { crop: i.crop } : {}),
      ...(i.frame ? { frame: i.frame } : {}),
      ...(i.pin && !i.crop ? { pin: i.pin } : {}),
      words: i.words.slice(0, 2000),
      room: i.room.slice(0, 80),
    });
    const done: PhotoLook = isReply(r)
      ? { ...base, ...this.fields(r, 1), status: 'ready', at: this.now() }
      : { ...base, status: 'error', error: r.error, at: this.now() };
    await this.write(issueKey, done);
    this.log(`look ${issueKey} round 1: ${done.status}${isReply(r) ? ` ${r.model} ${r.ms ?? ''}ms` : ` ${r.error}`}`);
    return done;
  }

  /** A comment on the item: when it starts with "SmartSnagFix answer:" and a question is open, run the next round. */
  async onComment(issueKey: string, commentId: string): Promise<PhotoLook | undefined> {
    try {
      if (!canAnswer(await this.read(issueKey))) return undefined;
      const comment = await this.deps.jira.readComment(issueKey, commentId);
      const a = comment ? answerOf(comment.text) : undefined;
      return a ? await this.answer(issueKey, a, { commentId }) : undefined;
    } catch (e) {
      this.log(`look ${issueKey} answer: ${String(e).slice(0, 160)}`);
      return undefined;
    }
  }

  /** The answer to the open question (a comment, or a person in the panel or the portal): the next round. */
  async answer(issueKey: string, a: string, note: Record<string, unknown> = {}): Promise<PhotoLook | undefined> {
    const startedAt = this.now();
    const was = await this.read(issueKey);
    const said = String(a ?? '').trim().slice(0, 600);
    if (!canAnswer(was) || !said) return undefined;
    if (this.deps.claim && !(await this.deps.claim(`look:${issueKey}:answer:${was.round}`, { at: startedAt, ...note }))) return undefined;
    const answers = [...was.answers, { q: was.question!, a: said }];
    const round = was.round + 1;
    // The earlier reading stays on screen while the next round runs.
    await this.pending(issueKey, { ...was, round, answers, status: 'pending', at: this.now(), tries: 1, startedAt, modelMs: undefined }, `look:${issueKey}:answer:${was.round}`);
    const cap = await this.deps.jira.readCapture(issueKey).catch(() => undefined);
    const c = (cap?.capture ?? {}) as Cap;
    const r = await this.call({ words: String(c.text ?? cap?.text ?? '').slice(0, 2000), room: String(c.room ?? '').slice(0, 80), seen: was.seen, history: answers });
    const done: PhotoLook = isReply(r)
      ? { ...was, ...this.fields(r, round), round, answers, status: 'ready', at: this.now(), tries: 1, startedAt }
      : { ...was, round, answers, status: 'error', error: r.error, at: this.now(), tries: 1, startedAt, modelMs: undefined };
    await this.write(issueKey, done);
    this.log(`look ${issueKey} round ${round}: ${done.status}`);
    return done;
  }

  /** The last round never asks again: the reading then stands as the triage suggestion. */
  private fields(r: LookReply, round: number) {
    return { seen: r.seen, trade: r.trade, hazard: r.hazard, question: round >= MAX_LOOK_ROUNDS ? null : r.question, model: r.model, ...(typeof r.ms === 'number' ? { modelMs: r.ms } : {}) };
  }
}
