// Teamwork Graph connector writes, as the app. The same call @forge/teamwork-graph's graph.setObjects makes (5.4.2):
// POST /graph/connector/{contextAri}/entities through Forge's product fetch, with the connection id in a header.
// shortcut: calls @forge/api's __fetchProduct directly because npm installs are blocked here; switch to
// @forge/teamwork-graph's graph.setObjects once the dependency can be added (same request, a supported entry point).
import { __fetchProduct, __getRuntime } from '@forge/api';
import type { GraphObject } from '../core/graphMap';
import type { GraphSink } from '../service/ports';

const BASE = '/graph/connector/{contextAri}';

/** Outside a Jira context (a scheduled trigger), the SDK names the installation's Jira context in the path. */
function base(): string {
  try {
    const rt = __getRuntime() as { contextAri?: string; appContext?: { installation?: { contexts?: unknown[] } } };
    if (!rt || String(rt.contextAri ?? '').startsWith('ari:cloud:jira:')) return BASE;
    const jira = rt.appContext?.installation?.contexts?.map(String).find((c) => c.startsWith('ari:cloud:jira:'));
    return jira ? BASE.replace('{contextAri}', encodeURIComponent(jira)) : BASE;
  } catch {
    return BASE;
  }
}

type Rejected = { key?: { entityId?: Record<string, string> }; errors?: { message?: string }[] };

export class ForgeGraph implements GraphSink {
  async setObjects(connectionId: string, objects: GraphObject[]): Promise<{ rejected: { id: string; why: string }[] }> {
    const r = await __fetchProduct({ provider: 'app', remote: 'stargate', type: 'fpp' })(`${base()}/entities`, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json', 'Atl-Connection-Id': connectionId },
      body: JSON.stringify({ entities: objects }),
    });
    if (!r.ok) {
      const why = (await r.text().catch(() => '')).slice(0, 400);
      console.warn(`twg push refused: HTTP ${r.status} ${why}`);
      throw new Error(`Teamwork Graph refused the push (HTTP ${r.status}). ${why}`.trim());
    }
    const text = await r.text();
    const b = (text ? JSON.parse(text) : {}) as { rejected?: Rejected[] };
    return {
      rejected: (b.rejected ?? []).map((x) => ({ id: String(Object.values(x.key?.entityId ?? {})[0] ?? ''), why: (x.errors ?? []).map((e) => e.message).filter(Boolean).join('; ') || 'rejected' })),
    };
  }

  /** graph.deleteObjectsByExternalId's request (5.4.2): DELETE /entities/bulk, up to 100 ids (delete:object:jira). */
  async deleteObjects(connectionId: string, ids: string[]): Promise<void> {
    const r = await __fetchProduct({ provider: 'app', remote: 'stargate', type: 'fpp' })(`${base()}/entities/bulk`, {
      method: 'DELETE',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json', 'Atl-Connection-Id': connectionId },
      body: JSON.stringify({ entityType: 'atlassian:document', entityIds: ids }),
    });
    if (!r.ok) throw new Error(`Teamwork Graph refused the delete (HTTP ${r.status}). ${(await r.text().catch(() => '')).slice(0, 400)}`.trim());
  }

  /** graph.getObjectByExternalId's request (5.5.0): POST /entities/query with the external ids (read:object:jira). */
  async getDocuments(connectionId: string, ids: string[]): Promise<{ id: string; text: string; updatedAt?: string }[]> {
    const r = await __fetchProduct({ provider: 'app', remote: 'stargate', type: 'fpp' })(`${base()}/entities/query`, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json', 'Atl-Connection-Id': connectionId },
      body: JSON.stringify({ entityType: 'atlassian:document', entityIds: ids }),
    });
    if (!r.ok) throw new Error(`Teamwork Graph refused the read (HTTP ${r.status}). ${(await r.text().catch(() => '')).slice(0, 400)}`.trim());
    const text = await r.text();
    type Entity = { externalId?: string; id?: string; lastUpdatedAt?: string; 'atlassian:document'?: { content?: { text?: string } } };
    const b = (text ? JSON.parse(text) : {}) as { entities?: Entity[] };
    return (b.entities ?? []).map((e) => ({ id: String(e.externalId ?? e.id ?? ''), text: e['atlassian:document']?.content?.text ?? '', ...(e.lastUpdatedAt ? { updatedAt: String(e.lastUpdatedAt) } : {}) }));
  }

  /** graph.mapUsers's request (5.4.2): POST /usermappings, externalId to accountId, 1 to 100 per call. */
  async mapUsers(connectionId: string, accountIds: string[], now: string) {
    const seq = Date.parse(now) || 0;
    await this.post(connectionId, '/usermappings', { directMappings: accountIds.map((id) => ({ externalId: id, accountId: id, updateSequenceNumber: seq, updatedAt: seq })) }, 'user mapping');
  }

  /** graph.setGroups's request (5.4.2): POST /groups, members by the external ids mapUsers gave them. */
  async setGroup(connectionId: string, externalId: string, displayName: string, memberIds: string[]) {
    await this.post(connectionId, '/groups', { groups: [{ externalId, displayName, members: memberIds.map((id) => ({ externalId: id, type: 'USER' })) }] }, 'group');
  }

  private async post(connectionId: string, path: string, body: unknown, what: string) {
    const r = await __fetchProduct({ provider: 'app', remote: 'stargate', type: 'fpp' })(`${base()}${path}`, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json', 'Atl-Connection-Id': connectionId },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Teamwork Graph refused the ${what} (HTTP ${r.status}). ${(await r.text().catch(() => '')).slice(0, 400)}`.trim());
  }
}
