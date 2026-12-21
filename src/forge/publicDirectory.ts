// The public fixer directory: the site's published snapshot goes to the Worker (remote "chain-auditor", remote-agent/)
// with invokeRemote, which sends a Forge Invocation Token the Worker verifies. Only what fixers agreed to show.
import { invokeRemote } from '@forge/api';
import type { PublishedBuilder, PublishedFixer } from '../core/publicDirectory';
import type { PublicDirectory } from '../service/ports';

export class ForgePublicDirectory implements PublicDirectory {
  async push(fixers: PublishedFixer[], builder?: PublishedBuilder): Promise<void> {
    const res = await invokeRemote('chain-auditor', { path: '/public/directory', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fixers, ...(builder ? { builder } : {}) }) });
    if (!res.ok) throw new Error(`The public directory did not take the snapshot (${res.status}).`);
  }
}
