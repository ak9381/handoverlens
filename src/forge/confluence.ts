// Confluence adapter. Needs HandoverLens installed in Confluence on the same site (app.compatibility).
import api, { route } from '@forge/api';
import type { Confluence, ConfluencePage } from '../service/ports';

type V2Page = { id: string; spaceId?: string; title: string; version?: { number: number }; body?: { storage?: { value: string } }; _links?: { webui?: string; base?: string } };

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
    return { pageId: p.id, title: p.title, version: p.version?.number ?? 1, url: await pageUrl(p), body: p.body?.storage?.value ?? '', spaceId: p.spaceId };
  }

  async spaceId(spaceKey: string) {
    const r = await this.call(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
    if (!r.ok) return undefined;
    const body = (await r.json()) as { results: { id: string }[] };
    return body.results[0]?.id;
  }

  async createPage(spaceKey: string, title: string, storage: string, label: string) {
    const spaceId = await this.spaceId(spaceKey);
    if (!spaceId) throw new Error(`Confluence space ${spaceKey} not found or not readable`);
    const r = await this.call(route`/wiki/api/v2/pages`, { method: 'POST', body: JSON.stringify({ spaceId, status: 'current', title, body: { representation: 'storage', value: storage } }) });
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
    const r = await this.call(route`/wiki/rest/api/space`, { method: 'POST', body: JSON.stringify({ key: spaceKey, name, description: { plain: { value: 'Fictional DemoDev procedures and handover records (HandoverLens).', representation: 'plain' } } }) });
    if (!r.ok) throw new Error(`Confluence space create failed (${r.status})`);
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
