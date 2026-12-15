// The AI before and after check, the Forge side: the raise photo and the latest repair photo go to the Worker (Gemma 4,
// Mistral if not), and the answer is stored on the item as handoverlens.compare. A suggestion only: this file never
// writes the item, its records, its audit or its Jira status, so the gate and sign-off rules cannot see it.
import { COMPARE_PROPERTY, compareIsFor, raiseAndFinal, type Phase, type PhotoCompare } from '../core/compare';
import { fail, ok, type Result } from '../core/types';
import type { Jira, PhotoLooker, Store } from './ports';

export type CompareHost = { jira: Jira; store: Store; looker?: PhotoLooker; now: () => string; log?: (line: string) => void };
/** A pending check older than this is taken as lost and may run again. */
export const COMPARE_STALE_MS = 90_000;
const isSeed = (k: string) => k.startsWith('seed/');

export class CompareDesk {
  constructor(private h: CompareHost) {}

  /** handoverlens.compare as the reader sees it in Jira; none when absent or refused. */
  async read(issueKey: string): Promise<PhotoCompare | undefined> {
    const c = (await this.h.jira.getIssueProperty(issueKey, COMPARE_PROPERTY).catch(() => undefined)) as PhotoCompare | undefined;
    return c && typeof c === 'object' && typeof c.status === 'string' && typeof c.before === 'string' ? c : undefined;
  }

  /**
   * Runs the check. Raise against the latest photo is stored on the item and runs once per pair of photos (a second
   * panel open gets the stored answer). Any other pair of phases is QA's on demand check: answered, never stored.
   */
  async run(issueKey: string, phases: Phase[], p: { trigger: PhotoCompare['trigger']; words: string; room: string; pair?: { before: Phase; after: Phase } }): Promise<Result<PhotoCompare>> {
    const latest = raiseAndFinal(phases);
    const pair = p.pair ?? latest;
    if (!pair?.before.photoKey || !pair.after.photoKey) return fail('VALIDATION', 'The check needs the raise photo and a repair photo.');
    const before = pair.before.photoKey;
    const after = pair.after.photoKey;
    const stored = !!latest && latest.before.photoKey === before && latest.after.photoKey === after;
    const was = stored ? await this.read(issueKey) : undefined;
    if (compareIsFor(was, before, after)) {
      const fresh = was.status === 'pending' && Date.now() - Date.parse(was.at) < COMPARE_STALE_MS;
      // Only QA's own press runs a failed check again; a page open never spends a second call on the same photos.
      if (was.status === 'ready' || fresh || (was.status === 'error' && p.trigger !== 'qa')) return ok(was);
    }
    if (isSeed(before) || isSeed(after)) return fail('VALIDATION', 'The demo photos are AI samples, so they are not sent to the model.');
    if (!this.h.looker?.compare) return fail('UNAVAILABLE', 'The AI check is off on this site.');
    if (stored && p.trigger !== 'qa' && !(await this.h.store.claimMeta(`compare:${issueKey}:${after}`, { at: this.h.now() }))) return was ? ok(was) : fail('CONFLICT', 'The check is already running.');
    const [b, a] = await Promise.all([this.h.store.getPhoto(before), this.h.store.getPhoto(after)]);
    if (!b || !a) return fail('NOT_FOUND', 'One of the photos is missing.');
    const spots = { ...(pair.before.spot ? { before: pair.before.spot } : {}), ...(pair.after.spot ? { after: pair.after.spot } : {}) };
    const base: PhotoCompare = { status: 'pending', model: '', at: this.h.now(), before, after, trigger: p.trigger, ...(Object.keys(spots).length ? { spots } : {}) };
    if (stored) await this.h.jira.setIssueProperty(issueKey, COMPARE_PROPERTY, base);
    const r = await this.h.looker
      .compare({ before: b, after: a, ...(spots.before ? { beforeSpot: spots.before } : {}), ...(spots.after ? { afterSpot: spots.after } : {}), words: p.words.slice(0, 2000), room: p.room.slice(0, 80) })
      .catch((e) => ({ error: String(e).slice(0, 120) }));
    const done: PhotoCompare = 'error' in r
      ? { ...base, status: 'error', error: r.error, at: this.h.now() }
      : { ...base, status: 'ready', verdict: r.verdict, sentence: r.sentence, confidence: r.confidence, model: r.model, at: this.h.now() };
    if (stored) await this.h.jira.setIssueProperty(issueKey, COMPARE_PROPERTY, done);
    (this.h.log ?? console.log)(`compare ${issueKey}: ${done.status}${done.verdict ? ` ${done.verdict}` : ''}`);
    return ok(done);
  }
}
