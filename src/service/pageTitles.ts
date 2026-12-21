// Pages an older version of the app wrote under a "DemoDev ..." title (owner, 21 Dec: the property's own name only).
// A lookup finds the page by id first, then by today's title, then by the old one, and gives an old page today's title,
// so no lookup depends on the old title and no second page is made beside it.
import type { Confluence } from './ports';

/** The space's name before 21 Dec (its key DD stays). */
export const OLD_SPACE_NAME = 'DemoDev Skyline';

/** The titles the app used before 21 Dec for a page titled `title` today. */
export const oldTitles = (title: string): string[] => [...new Set([`DemoDev ${title}`, title.replace(/^Skyline /, 'DemoDev ')])].filter((t) => t !== title);

/** The page under today's title (renamed to it when found by id or by an old title), or undefined. */
export async function findPage(c: Confluence, space: string, title: string, id?: string): Promise<{ pageId: string; url: string } | undefined> {
  const byId = id && !id.startsWith('local-') ? await c.getPage(id).catch(() => undefined) : undefined;
  if (byId && (!byId.spaceId || byId.spaceId === (await c.spaceId(space)))) return rename(c, byId, title);
  const now = await c.findPageByTitle(space, title);
  if (now) return now;
  for (const old of oldTitles(title)) {
    const hit = await c.findPageByTitle(space, old);
    const page = hit && (await c.getPage(hit.pageId));
    if (page) return rename(c, page, title);
  }
  return undefined;
}

async function rename(c: Confluence, page: { pageId: string; url: string; title: string; body: string }, title: string) {
  if (page.title !== title) await c.updatePage(page.pageId, title, page.body);
  return { pageId: page.pageId, url: page.url };
}
