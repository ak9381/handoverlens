// Photo read: the trigger calls the Worker's /look (remote "chain-auditor", remote-agent/) with invokeRemote, which
// sends a Forge Invocation Token the Worker verifies. Same remote and `compute` operation as Room in 3D: no new scope.
import { invokeRemote } from '@forge/api';
import type { LookReply } from '../core/look';
import type { LookCall, PhotoLooker } from '../service/ports';

export class ForgePhotoLooker implements PhotoLooker {
  async look(input: LookCall): Promise<LookReply | { error: string; status?: number }> {
    const res = await invokeRemote('chain-auditor', { path: '/look', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || typeof b.seen !== 'string' || typeof b.trade !== 'string') return { error: String(b.error ?? 'The photo could not be read just now.'), status: res.status };
    return { seen: b.seen, trade: b.trade, hazard: b.hazard === true, question: typeof b.question === 'string' ? b.question : null, confidence: Number(b.confidence ?? 0.5), model: String(b.model ?? ''), ...(typeof b.ms === 'number' ? { ms: b.ms } : {}) };
  }
}
