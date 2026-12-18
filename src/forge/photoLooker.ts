// Photo read: the trigger calls the Worker's /look (remote "chain-auditor", remote-agent/) with invokeRemote, which
// sends a Forge Invocation Token the Worker verifies. Same remote and `compute` operation as Room in 3D: no new scope.
import { invokeRemote } from '@forge/api';
import type { LookReply } from '../core/look';
import type { CompareReply } from '../core/compare';
import type { CompareCall, CriticalCall, CriticalReply, InspectCall, InspectReply, LookCall, PhotoLooker } from '../service/ports';

export class ForgePhotoLooker implements PhotoLooker {
  async look(input: LookCall): Promise<LookReply | { error: string; status?: number }> {
    const res = await invokeRemote('chain-auditor', { path: '/look', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || typeof b.seen !== 'string' || typeof b.trade !== 'string') return { error: String(b.error ?? 'The photo could not be read just now.'), status: res.status };
    return { seen: b.seen, trade: b.trade, hazard: b.hazard === true, question: typeof b.question === 'string' ? b.question : null, confidence: Number(b.confidence ?? 0.5), model: String(b.model ?? ''), ...(typeof b.ms === 'number' ? { ms: b.ms } : {}) };
  }

  /** The before and after check: the same /look route with mode compare (same caps on the Worker). */
  async compare(input: CompareCall): Promise<CompareReply | { error: string; status?: number }> {
    const res = await invokeRemote('chain-auditor', { path: '/look', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'compare', ...input }) });
    const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const verdict = b.verdict === 'looks_fixed' || b.verdict === 'still_there' || b.verdict === 'cannot_tell' ? b.verdict : undefined;
    // The cap's own words when it is used up; otherwise one plain line (a Worker without compare answers 400 about a crop).
    if (!res.ok || !verdict || typeof b.sentence !== 'string') return { error: res.status === 429 && typeof b.error === 'string' ? b.error : 'The photos could not be compared just now.', status: res.status };
    return { verdict, sentence: b.sentence, confidence: Number(b.confidence ?? 0.5), model: String(b.model ?? ''), ...(typeof b.ms === 'number' ? { ms: b.ms } : {}) };
  }

  /** A critical step's video check: the same /look route with mode inspect (same caps on the Worker). Cleaned again in the service. */
  async inspect(input: InspectCall): Promise<InspectReply | { error: string; status?: number }> {
    const res = await invokeRemote('chain-auditor', { path: '/look', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'inspect', ...input }) });
    const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || (b.mark !== 'green' && b.mark !== 'suspicious') || !Array.isArray(b.reasons)) return { error: res.status === 429 && typeof b.error === 'string' ? b.error : 'The video could not be checked just now.', status: res.status };
    return { mark: b.mark, reasons: b.reasons as InspectReply['reasons'], ...(typeof b.look === 'string' ? { look: b.look } : {}), model: String(b.model ?? ''), ...(typeof b.ms === 'number' ? { ms: b.ms } : {}) };
  }

  /** The plan's critical steps (text only): mode critical on the same route. */
  async critical(input: CriticalCall): Promise<CriticalReply | { error: string; status?: number }> {
    const res = await invokeRemote('chain-auditor', { path: '/look', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'critical', ...input }) });
    const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !Array.isArray(b.critical)) return { error: 'The steps could not be read just now.', status: res.status };
    return { critical: (b.critical as { no?: unknown; reason?: unknown }[]).map((x) => ({ no: Number(x?.no), reason: String(x?.reason ?? '').slice(0, 160) })).filter((x) => Number.isInteger(x.no) && x.reason), model: String(b.model ?? '') };
  }
}
