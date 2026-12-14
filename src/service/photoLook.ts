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
type Deps = { jira: Jira; looker: PhotoLooker; now?: () => string; log?: (line: string) => void; claim?: (key: string, value: unknown) => Promise<boolean> };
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
    const r = await this.deps.looker.look(input).catch((e) => ({ error: String(e).slice(0, 120) }) as { error: string; status?: number });
    if (isReply(r) || r.status === 429 || r.status === 400 || Date.now() - t0 > 8000) return r;
    return this.deps.looker.look(input).catch(() => r);
  }
  private write(issueKey: string, l: PhotoLook) {
    return this.deps.jira.setIssueProperty(issueKey, LOOK_PROPERTY, l);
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
      const tries = (was?.status === 'error' ? was.tries ?? 1 : 0) + 1;
      const from = cap.cropDataUrl ? 'crop' : 'frame';
      const base: PhotoLook = { round: 1, seen: '', trade: '', hazard: false, question: null, answers: [], status: 'pending', model: '', at: this.now(), tries, from, startedAt };
      await this.write(issueKey, base);
      const r = await this.call({
        ...(cap.cropDataUrl ? { crop: cap.cropDataUrl } : {}),
        ...(cap.photoDataUrl ? { frame: cap.photoDataUrl } : {}),
        ...(pin && !cap.cropDataUrl ? { pin } : {}),
        words: String(c.text ?? cap.text ?? '').slice(0, 2000),
        room: String(c.room ?? '').slice(0, 80),
      });
      const done: PhotoLook = isReply(r)
        ? { ...base, ...this.fields(r, 1), status: 'ready', at: this.now() }
        : { ...base, status: 'error', error: r.error, at: this.now() };
      await this.write(issueKey, done);
      this.log(`look ${issueKey} round 1: ${done.status}${isReply(r) ? ` ${r.model} ${r.ms ?? ''}ms` : ` ${r.error}`}`);
      return done;
    } catch (e) {
      // The capture itself is already saved; the look stays as it was and the next event tries again.
      this.log(`look ${issueKey}: ${String(e).slice(0, 160)}`);
      return undefined;
    }
  }

  /** A comment on the item: when it starts with "SmartSnagFix answer:" and a question is open, run the next round. */
  async onComment(issueKey: string, commentId: string): Promise<PhotoLook | undefined> {
    try {
      const startedAt = this.now();
      const was = await this.read(issueKey);
      if (!canAnswer(was)) return undefined;
      const comment = await this.deps.jira.readComment(issueKey, commentId);
      const a = comment ? answerOf(comment.text) : undefined;
      if (!a) return undefined;
      if (this.deps.claim && !(await this.deps.claim(`look:${issueKey}:answer:${was.round}`, { at: startedAt, commentId }))) return undefined;
      const answers = [...was.answers, { q: was.question!, a }];
      const round = was.round + 1;
      // The earlier reading stays on screen while the next round runs.
      await this.write(issueKey, { ...was, round, answers, status: 'pending', at: this.now(), tries: 1, startedAt, modelMs: undefined });
      const cap = await this.deps.jira.readCapture(issueKey);
      const c = (cap?.capture ?? {}) as Cap;
      const r = await this.call({ words: String(c.text ?? cap?.text ?? '').slice(0, 2000), room: String(c.room ?? '').slice(0, 80), seen: was.seen, history: answers });
      const done: PhotoLook = isReply(r)
        ? { ...was, ...this.fields(r, round), round, answers, status: 'ready', at: this.now(), tries: 1, startedAt }
        : { ...was, round, answers, status: 'error', error: r.error, at: this.now(), tries: 1, startedAt, modelMs: undefined };
      await this.write(issueKey, done);
      this.log(`look ${issueKey} round ${round}: ${done.status}`);
      return done;
    } catch (e) {
      this.log(`look ${issueKey} answer: ${String(e).slice(0, 160)}`);
      return undefined;
    }
  }

  /** The last round never asks again: the reading then stands as the triage suggestion. */
  private fields(r: LookReply, round: number) {
    return { seen: r.seen, trade: r.trade, hazard: r.hazard, question: round >= MAX_LOOK_ROUNDS ? null : r.question, model: r.model, ...(typeof r.ms === 'number' ? { modelMs: r.ms } : {}) };
  }
}
