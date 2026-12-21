// Confluence adapter. Needs SmartSnagFix installed in Confluence on the same site (app.compatibility).
import api, { route } from '@forge/api';
import { PageMovedError, type Confluence, type ConfluencePage } from '../service/ports';

type V2Page = { id: string; spaceId?: string; title: string; version?: { number: number; authorId?: string }; body?: { storage?: { value: string } }; _links?: { webui?: string; base?: string } };

let baseCache: string | undefined;
async function base(): Promise<string> {
  if (baseCache) return baseCache;
  try {
    const r = await api.asApp().requestConfluence(route`/wiki/rest/api/settings/systemInfo`, { headers: { Accept: 'application/json' } });
    const b = (await r.json()) as { baseUrl?: string };
    if (b.baseUrl) baseCache = b.baseUrl.replace(/\/wiki\/?$/, '') + '/wiki';
  } catch {
    /* ignore */
  }
  return baseCache ?? '';
}

/** Same rule as the Jira adapter: as the user when there is one, and a refusal is final (no app retry). */
export type CallMode = 'user' | 'app';

const pageUrl = async (p: V2Page) => `${p._links?.base ?? (await base())}${p._links?.webui ?? `/pages/viewpage.action?pageId=${p.id}`}`;

export class ForgeConfluence implements Confluence {
  constructor(private mode: CallMode = 'user') {}
  private call(path: ReturnType<typeof route>, init?: Record<string, unknown>) {
    const opts = { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...(init || {}) };
    return this.mode === 'user' ? api.asUser().requestConfluence(path, opts) : api.asApp().requestConfluence(path, opts);
  }
  async listProcedurePages(spaceKey: string): Promise<ConfluencePage[]> {
    // Only the procedures space set in admin settings counts as "the company's own procedure".
    if (!/^[A-Za-z0-9~]{1,255}$/.test(spaceKey)) return [];
    const cql = `space = "${spaceKey}" AND label = "punchwalk-procedure" AND type = page`;
    const r = await this.call(route`/wiki/rest/api/content/search?cql=${cql}&limit=25&expand=body.storage,version`);
    if (!r.ok) throw new Error(`Confluence search failed (${r.status})`);
    const body = (await r.json()) as { results: { id: string; title: string; version: { number: number }; body: { storage: { value: string } }; _links: { webui: string } }[]; _links?: { base?: string } };
    const b = body._links?.base ?? (await base());
    const sid = await this.spaceId(spaceKey);
    return body.results.map((x) => ({ pageId: x.id, title: x.title, version: x.version?.number ?? 1, url: `${b}${x._links.webui}`, body: x.body?.storage?.value ?? '', spaceId: sid }));
  }

  async getPage(pageId: string): Promise<ConfluencePage | undefined> {
    const r = await this.call(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error(`Confluence page read failed (${r.status})`);
    const p = (await r.json()) as V2Page;
    return { pageId: p.id, title: p.title, version: p.version?.number ?? 1, url: await pageUrl(p), body: p.body?.storage?.value ?? '', spaceId: p.spaceId, ...(p.version?.authorId ? { versionBy: p.version.authorId } : {}) };
  }

  async spaceId(spaceKey: string, part?: 'homepage') {
    const r = await this.call(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
    if (!r.ok) return undefined;
    const body = (await r.json()) as { results: { id: string; homepageId?: string }[] };
    return part === 'homepage' ? body.results[0]?.homepageId : body.results[0]?.id;
  }

  // v2 page properties need only the page scopes; the classic /rest/api/content/{id}/property would need write:confluence-props.
  async getPageProperty<T = unknown>(pageId: string, key: string) {
    const r = await this.call(route`/wiki/api/v2/pages/${pageId}/properties?key=${key}`);
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error(`Confluence property read failed (${r.status})`);
    const body = (await r.json()) as { results?: { id: string; key: string; value: T; version?: { number: number } }[] };
    const p = body.results?.find((x) => x.key === key) ?? body.results?.[0];
    return p ? { id: p.id, version: p.version?.number ?? 1, value: p.value } : undefined;
  }

  /** The next version only on top of fromVersion: Confluence answers 409 when someone saved in between. */
  async updatePageAt(pageId: string, title: string, storage: string, fromVersion: number) {
    const r = await this.call(route`/wiki/api/v2/pages/${pageId}`, { method: 'PUT', body: JSON.stringify({ id: pageId, status: 'current', title, body: { representation: 'storage', value: storage }, version: { number: fromVersion + 1, message: 'SmartSnagFix: approved procedure change' } }) });
    if (r.status === 409) throw new PageMovedError(`Someone saved ${pageId} first`);
    if (!r.ok) throw new Error(`Confluence page update failed (${r.status})`);
  }

  /** Content state (the status lozenge): PUT /wiki/rest/api/content/{id}/state (write:confluence-content). */
  async setContentState(pageId: string, name: string, color: string) {
    const r = await this.call(route`/wiki/rest/api/content/${pageId}/state?status=current`, { method: 'PUT', body: JSON.stringify({ name, color }) });
    if (!r.ok) throw new Error(`Confluence status write failed (${r.status}) ${(await r.text().catch(() => '')).slice(0, 200)}`.trim());
  }

  /** Footer comment: POST /wiki/rest/api/content as a comment on the page (write:confluence-content). */
  async addFooterComment(pageId: string, text: string) {
    const value = `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
    const r = await this.call(route`/wiki/rest/api/content`, { method: 'POST', body: JSON.stringify({ type: 'comment', container: { id: pageId, type: 'page' }, body: { storage: { value, representation: 'storage' } } }) });
    if (!r.ok) throw new Error(`Confluence comment failed (${r.status}) ${(await r.text().catch(() => '')).slice(0, 200)}`.trim());
  }

  async setPageProperty(pageId: string, key: string, value: unknown) {
    const cur = await this.getPageProperty(pageId, key);
    const r = cur
      ? await this.call(route`/wiki/api/v2/pages/${pageId}/properties/${cur.id}`, { method: 'PUT', body: JSON.stringify({ key, value, version: { number: cur.version + 1 } }) })
      : await this.call(route`/wiki/api/v2/pages/${pageId}/properties`, { method: 'POST', body: JSON.stringify({ key, value }) });
    if (!r.ok) throw new Error(`Confluence property write failed (${r.status})`);
  }

  async createPage(spaceKey: string, title: string, storage: string, label: string, parentId?: string) {
    const spaceId = await this.spaceId(spaceKey);
    if (!spaceId) throw new Error(`Confluence space ${spaceKey} not found or not readable`);
    const r = await this.call(route`/wiki/api/v2/pages`, { method: 'POST', body: JSON.stringify({ spaceId, status: 'current', title, ...(parentId ? { parentId } : {}), body: { representation: 'storage', value: storage } }) });
    if (r.status === 400 || r.status === 409) {
      const text = await r.text();
      if (/already exists/i.test(text)) return { conflict: true as const };
      throw new Error(`Confluence create failed (${r.status}): ${text.slice(0, 200)}`);
    }
    if (!r.ok) throw new Error(`Confluence create failed (${r.status})`);
    const p = (await r.json()) as V2Page;
    await this.call(route`/wiki/rest/api/content/${p.id}/label`, { method: 'POST', body: JSON.stringify([{ prefix: 'global', name: label }]) });
    return { pageId: p.id, url: await pageUrl(p), title: p.title };
  }

  async createSpace(spaceKey: string, name: string) {
    const r = await this.call(route`/wiki/rest/api/space`, { method: 'POST', body: JSON.stringify({ key: spaceKey, name, description: { plain: { value: 'Repair procedures and handover records (SmartSnagFix).', representation: 'plain' } } }) });
    if (!r.ok) throw new Error(`Confluence space create failed (${r.status})`);
  }

  async renameSpace(spaceKey: string, from: string, to: string) {
    const cur = await this.call(route`/wiki/rest/api/space/${spaceKey}`);
    if (!cur.ok || ((await cur.json()) as { name?: string }).name !== from) return false;
    const r = await this.call(route`/wiki/rest/api/space/${spaceKey}`, { method: 'PUT', body: JSON.stringify({ name: to }) });
    if (!r.ok) throw new Error(`Confluence space rename failed (${r.status})`);
    return true;
  }

  async updatePage(pageId: string, title: string, storage: string) {
    const cur = await this.call(route`/wiki/api/v2/pages/${pageId}`);
    if (!cur.ok) throw new Error(`Confluence page read failed (${cur.status})`);
    const v = ((await cur.json()) as V2Page).version?.number ?? 1;
    const r = await this.call(route`/wiki/api/v2/pages/${pageId}`, { method: 'PUT', body: JSON.stringify({ id: pageId, status: 'current', title, body: { representation: 'storage', value: storage }, version: { number: v + 1 } }) });
    if (!r.ok) throw new Error(`Confluence page update failed (${r.status})`);
  }

  async findPageByTitle(spaceKey: string, title: string) {
    const spaceId = await this.spaceId(spaceKey);
    if (!spaceId) return undefined;
    const r = await this.call(route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&limit=1`);
    if (!r.ok) return undefined;
    const body = (await r.json()) as { results: V2Page[] };
    const p = body.results[0];
    return p ? { pageId: p.id, url: await pageUrl(p) } : undefined;
  }
}
