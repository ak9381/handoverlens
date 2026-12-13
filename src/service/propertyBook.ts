// The property book: a Confluence page tree people read and edit, with the same facts in a content property the Rovo
// agent reads. Writes run as the calling Jira admin (the resolver passes ForgeConfluence('user')).
import { BOOK_LABEL, BOOK_PROPERTY_KEY, bookEntries, renderBookPage, type BookEntry, type BookFacts, type BookPage } from '../core/propertyBook';
import { fail, ok, type Result } from '../core/types';
import type { Caller, Deps } from './ports';

export class PropertyBook {
  /** Publishes the units for the phone app (HandoverService.publishUnits), when the project exists. */
  publish?: () => Promise<unknown>;
  constructor(private deps: Deps) {}

  private get store() {
    return this.deps.store;
  }
  private get wiki() {
    return this.deps.confluence;
  }
  private now() {
    return this.deps.now?.() ?? new Date().toISOString();
  }

  private async admin(caller: Caller): Promise<Result<never> | null> {
    if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
    if (!(await this.deps.jira.isAdmin(caller.accountId))) return fail('FORBIDDEN_ROLE', 'Only a Jira admin can change the property book.');
    return null;
  }

  private async safe<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await fn();
    } catch (e) {
      return fail('INTERNAL', `Something went wrong: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Writes (or rewrites) the index, building and unit type pages, then each page's facts. Run twice: same pages. */
  async writeBook(caller: Caller): Promise<Result<{ pages: BookPage[]; created: number; updated: number }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (!s.property) return fail('VALIDATION', 'Set up a property first.');
      if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
      const space = s.spaceKey;
      const project = s.projectKey ? { key: s.projectKey, url: `${await this.deps.jira.siteUrl()}/browse/${s.projectKey}` } : undefined;
      const entries = bookEntries(s.property, await this.store.listUnits(), s.plans ?? {}, this.now(), project);
      const known = s.book?.pages ?? [];
      let created = 0;
      let updated = 0;
      // Finds this entry's page (ours from last time, or ours by title), else creates it. Returns the page and whether it is new.
      const place = async (e: BookEntry, body: string, parentId?: string): Promise<BookPage> => {
        const page = { kind: e.kind, key: e.key };
        const prev = known.find((p) => p.key === e.key && p.kind === e.kind);
        const kept = prev && (await this.wiki.getPage(prev.pageId));
        if (prev && kept) {
          const title = prev.title === `${e.title} (2)` ? prev.title : e.title;
          await this.wiki.updatePage(prev.pageId, title, body);
          updated++;
          return { ...page, pageId: prev.pageId, title, url: kept.url };
        }
        for (const title of [e.title, `${e.title} (2)`]) {
          const found = await this.wiki.findPageByTitle(space, title);
          if (found) {
            // A page with this title that is not ours (no book facts for this entry) is never overwritten.
            if (!(await this.ours(found.pageId, e))) continue;
            await this.wiki.updatePage(found.pageId, title, body);
            updated++;
            return { ...page, pageId: found.pageId, title, url: found.url };
          }
          const made = await this.wiki.createPage(space, title, body, BOOK_LABEL, parentId);
          if ('conflict' in made) continue;
          created++;
          return { ...page, pageId: made.pageId, title: made.title, url: made.url };
        }
        throw new Error(`the titles "${e.title}" and "${e.title} (2)" are taken in ${space}`);
      };
      const [indexEntry, ...rest] = entries;
      // The index goes first (the children need its id) and is rewritten last, once it can link to them.
      const index = await place(indexEntry, renderBookPage(indexEntry.facts, []));
      const children: BookPage[] = [];
      for (const e of rest) children.push(await place(e, renderBookPage(e.facts, []), index.pageId));
      await this.wiki.updatePage(index.pageId, index.title, renderBookPage(indexEntry.facts, children));
      const pages = [index, ...children];
      for (const [i, p] of pages.entries()) await this.wiki.setPageProperty(p.pageId, BOOK_PROPERTY_KEY, entries[i].facts);
      await this.store.putSettings({ ...(await this.store.getSettings()), book: { pages, writtenAt: this.now() } });
      return ok({ pages, created, updated });
    });
  }

  private async ours(pageId: string, e: BookEntry): Promise<boolean> {
    const prop = await this.wiki.getPageProperty<BookFacts>(pageId, BOOK_PROPERTY_KEY).catch(() => undefined);
    const f = prop?.value;
    if (!f || f.kind !== e.kind || f.property !== e.facts.property) return false;
    return f.kind === 'unitType' ? f.typeId === e.key : f.kind === 'building' ? f.buildingId === e.key : true;
  }
}
