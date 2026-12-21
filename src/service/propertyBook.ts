// The property book: a Confluence page tree people read and edit, with the same facts in a content property the Rovo
// agent reads. Writes run as the calling Jira admin (the resolver passes ForgeConfluence('user')).
import { BOOK_LABEL, BOOK_PROPERTY_KEY, bookAnswer, bookEntries, diffRooms, renderBookPage, roomsOnPage, type BookAnswer, type BookChange, type BookEntry, type BookFacts, type BookPage, type BookPageChanges, type BookRead, type UnitTypeFacts } from '../core/propertyBook';
import { parseLayoutTypes, type Property } from '../core/property';
import { demoProperty } from '../seed/demodev';
import { fail, internalFail, ok, type Result } from '../core/types';
import type { Caller, Deps, Settings } from './ports';
import { esc } from '../core/html';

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
      return internalFail(e);
    }
  }

  /** Writes (or rewrites) the index, building and unit type pages, then each page's facts. Run twice: same pages. */
  async writeBook(caller: Caller): Promise<Result<{ pages: BookPage[]; created: number; updated: number }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (!s.property) return fail('VALIDATION', 'Set up a property first.');
      return this.write(s, s.property);
    });
  }

  /**
   * The DemoDev Skyline book (Tower A, Types A and B and their rooms), written by the demo's setup, Run setup again and
   * Reset. Never while a property the user set up is here, and never over pages of another property.
   */
  async writeDemoBook(caller: Caller): Promise<Result<{ pages: BookPage[]; created: number; updated: number }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (s.property) return fail('CONFLICT', `${s.property.name} is set up here, so the Skyline property book is not written.`);
      if (!s.seededAt) return fail('VALIDATION', 'Set up Skyline first.');
      return this.write(s, demoProperty());
    });
  }

  private async write(s: Settings, property: Property): Promise<Result<{ pages: BookPage[]; created: number; updated: number }>> {
    if (!s.spaceKey) return fail('VALIDATION', 'Set the Confluence space first.');
    const space = s.spaceKey;
    const project = s.projectKey ? { key: s.projectKey, url: `${await this.deps.jira.siteUrl()}/browse/${s.projectKey}` } : undefined;
    const entries = bookEntries(property, await this.store.listUnits(), s.plans ?? {}, this.now(), project);
    // The last book's pages, only when it was the same kind of book: the demo's book never rewrites the pages of a
    // property the user set up, nor the other way round (their pages are found by title and checked as ours instead).
    const known = !!s.book?.demo === !!property.demo ? (s.book?.pages ?? []) : [];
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
    // The index page links back to the tower in Jira (none where the app page is not known: tests, the preview).
    const towerUrl = await this.deps.towerUrl?.('').catch(() => undefined);
    const link = towerUrl ? `<p><a href="${esc(towerUrl)}">Open the tower in Jira</a></p>` : '';
    // The index goes first (the children need its id) and is rewritten last, once it can link to them.
    const index = await place(indexEntry, renderBookPage(indexEntry.facts, []) + link);
    // Side by side: the pages do not depend on each other, and one at a time a book can pass Forge's 25 s on a slow site.
    const children = await Promise.all(rest.map((e) => place(e, renderBookPage(e.facts, []), index.pageId)));
    await this.wiki.updatePage(index.pageId, index.title, renderBookPage(indexEntry.facts, children) + link);
    const pages = [index, ...children];
    await Promise.all(pages.map((p, i) => this.wiki.setPageProperty(p.pageId, BOOK_PROPERTY_KEY, entries[i].facts)));
    await this.store.putSettings({ ...(await this.store.getSettings()), book: { pages, writtenAt: this.now(), ...(property.demo ? { demo: true } : {}) } });
    return ok({ pages, created, updated });
  }

  /** The property the book describes: the user's own, or the demo tower while the demo's book is the one written. */
  private propertyOf(s: Settings): Property | undefined {
    return s.property ?? (s.book?.demo && s.seededAt ? demoProperty() : undefined);
  }

  /** What people changed in the Rooms tables of the unit type pages. Changes nothing. */
  async checkBook(caller: Caller): Promise<Result<{ pages: BookPageChanges[] }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const s = await this.store.getSettings();
      if (!this.propertyOf(s) || !s.book) return fail('VALIDATION', 'Write the property book first.');
      return ok({ pages: await this.changes(s) });
    });
  }

  private async changes(s: Settings): Promise<BookPageChanges[]> {
    const out: BookPageChanges[] = [];
    for (const p of s.book?.pages ?? []) {
      if (p.kind !== 'unitType') continue;
      const c = await this.pageChanges(s, p);
      if (c && (c.changes.length || c.problems.length)) out.push(c);
    }
    return out;
  }

  // The accepted rooms are the stored layout (the truth), never the content property a person could also edit.
  private async pageChanges(s: Settings, p: BookPage): Promise<BookPageChanges | undefined> {
    const layout = this.propertyOf(s)?.layouts.find((l) => l.id === p.key);
    const page = await this.wiki.getPage(p.pageId);
    if (!layout || !page) return undefined;
    const read = roomsOnPage(page.body);
    const d = 'error' in read ? { changes: [], problems: [read.error] } : diffRooms(layout.rooms, read.rooms);
    return { pageId: p.pageId, title: page.title, url: page.url, version: page.version, typeId: layout.id, ...d };
  }

  /**
   * A person's decision on each change on one page. Refused unless the page is still the version they checked and
   * the decisions match its changes exactly. Accepted changes update the unit type; the page is rewritten either way,
   * so a rejected edit leaves the page (Confluence history keeps both).
   */
  async applyBookChanges(caller: Caller, p: { pageId: unknown; version: unknown; decisions: unknown }): Promise<Result<{ rooms: string[]; pages: BookPageChanges[] }>> {
    return this.safe(async () => {
      const denied = await this.admin(caller);
      if (denied) return denied;
      const decisions = cleanDecisions(p?.decisions);
      if (typeof p?.pageId !== 'string' || !Number.isInteger(p?.version) || !decisions) return fail('VALIDATION', 'Give the page, its version and a decision for each change.');
      const s = await this.store.getSettings();
      // The demo's rooms come from its drawing (the 3D tower and the plans read them); Reset puts its pages back.
      if (!s.property && s.book?.demo) return fail('VALIDATION', "Skyline's rooms come from its drawing and can't change. Press Start over to put its pages back.");
      const known = s.book?.pages.find((x) => x.pageId === p.pageId && x.kind === 'unitType');
      const layout = s.property?.layouts.find((l) => l.id === known?.key);
      if (!s.property || !known || !layout) return fail('NOT_FOUND', 'That page is not a unit type page of the property book.');
      const now = await this.pageChanges(s, known);
      if (!now) return fail('NOT_FOUND', 'The page is gone. Write the property book again.');
      if (now.version !== p.version) return fail('CONFLICT', 'The page changed, so check it again.');
      if (now.problems.length) return fail('VALIDATION', now.problems.join(' '));
      const sig = (c: BookChange) => `${c.kind}/${c.room}`;
      const want = now.changes.map(sig).sort();
      const got = decisions.map(sig).sort();
      if (!want.length || want.join('|') !== got.join('|')) return fail('CONFLICT', 'The page changed, so check it again.');
      const accepted = decisions.filter((d) => d.accept);
      const removed = new Set(accepted.filter((d) => d.kind === 'remove').map((d) => d.room));
      const units = (await this.store.listUnits()).filter((u) => u.typeId === layout.id);
      const ids = new Set(units.map((u) => u.unitId));
      const snags = await this.store.listSnags();
      for (const room of removed) {
        const keys = snags.filter((x) => ids.has(x.unitId) && x.room === room).map((x) => x.issueKey);
        if (keys.length) return fail('CONFLICT', `${room} has ${keys.length} punch item${keys.length === 1 ? '' : 's'}: ${keys.join(', ')}. Keep the room, or move them first.`);
      }
      const rooms = [...layout.rooms.filter((r) => !removed.has(r)), ...accepted.filter((d) => d.kind === 'add').map((d) => d.room)];
      const { boxes: had, ...rest } = layout;
      const boxes = had?.filter((b) => !removed.has(b.room));
      const next = { ...rest, rooms, ...(boxes?.length ? { boxes } : {}) };
      const property = { ...s.property, layouts: s.property.layouts.map((l) => (l.id === layout.id ? next : l)) };
      if (accepted.length) {
        await this.store.putSettings({ ...(await this.store.getSettings()), property });
        await this.store.putUnits(units.map((u) => ({ ...u, rooms })));
      }
      const entry = bookEntries(property, await this.store.listUnits(), s.plans ?? {}, this.now()).find((e) => e.kind === 'unitType' && e.key === layout.id)!;
      const facts = { ...(entry.facts as UnitTypeFacts), updatedBy: caller.accountId };
      await this.wiki.updatePage(known.pageId, now.title, renderBookPage(facts, []));
      await this.wiki.setPageProperty(known.pageId, BOOK_PROPERTY_KEY, facts);
      if (accepted.length && s.projectKey) await this.publish?.().catch(() => undefined);
      return ok({ rooms, pages: await this.changes(await this.store.getSettings()) });
    });
  }

  /**
   * The Rovo action's read. Every page is read as the caller (the action passes ForgeConfluence('user')), so a page they
   * cannot read is left out and counted. The caller comes from the action context; no input decides access.
   */
  async readBook(caller: Caller, q: { unit?: unknown; room?: unknown }): Promise<Result<BookAnswer>> {
    return this.safe(async () => {
      if (!caller?.accountId) return fail('FORBIDDEN_ROLE', 'Unknown caller');
      const unit = plainInput(q?.unit, 'unit');
      const room = plainInput(q?.room, 'room');
      if (unit && 'error' in unit) return fail('VALIDATION', unit.error);
      if (room && 'error' in room) return fail('VALIDATION', room.error);
      const s = await this.store.getSettings();
      if (!s.book?.pages.length) return ok({ found: false, answer: 'No property book yet. A Jira admin writes it in SmartSnagFix setup.', citations: [], pendingEdits: [], hidden: 0 });
      const reads: BookRead[] = [];
      let hidden = 0;
      for (const p of s.book.pages) {
        const [prop, page] = await Promise.all([this.wiki.getPageProperty<BookFacts>(p.pageId, BOOK_PROPERTY_KEY), this.wiki.getPage(p.pageId)]).catch(() => [undefined, undefined]);
        if (!prop || !page) {
          hidden++;
          continue;
        }
        const onPage = roomsOnPage(page.body);
        const pending = prop.value.kind === 'unitType' && 'rooms' in onPage ? diffRooms(prop.value.rooms, onPage.rooms).changes : [];
        reads.push({ page: { ...p, title: page.title, url: page.url }, version: page.version, facts: prop.value, pending });
      }
      const units = await this.store.listUnits();
      return ok(bookAnswer(reads, { unit: unit?.value, room: room?.value }, units, hidden));
    });
  }

  private async ours(pageId: string, e: BookEntry): Promise<boolean> {
    const prop = await this.wiki.getPageProperty<BookFacts>(pageId, BOOK_PROPERTY_KEY).catch(() => undefined);
    const f = prop?.value;
    if (!f || f.kind !== e.kind || f.property !== e.facts.property) return false;
    return f.kind === 'unitType' ? f.typeId === e.key : f.kind === 'building' ? f.buildingId === e.key : true;
  }
}

/**
 * An optional action input: absent or blank is no question; else up to 20 names, each plain words of 40 characters or
 * fewer (the room-name rule), separated by commas, semicolons or "and".
 */
function plainInput(v: unknown, name: string): { value: string } | { error: string } | undefined {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return undefined;
  if (typeof v !== 'string') return { error: `${name} must be text.` };
  const parts = v.split(/\s*(?:,|;|&|\band\b)\s*/i).filter((x) => x.trim());
  const bad = { error: `${name} must be up to 20 names, each plain words of 40 characters or fewer.` };
  if (v.length > 1000 || parts.length > 20 || !parts.every((x) => parseLayoutTypes([{ name: x, rooms: ['x'] }]).ok)) return bad;
  return { value: v.replace(/[\u0000-\u001f]/g, ' ').trim() };
}

type Decision = BookChange & { accept: boolean };
/** The person's decisions from the screen, or undefined when any of them is malformed. */
function cleanDecisions(input: unknown): Decision[] | undefined {
  if (!Array.isArray(input) || input.length > 60) return undefined;
  const out: Decision[] = [];
  for (const d of input as Record<string, unknown>[]) {
    if ((d?.kind !== 'add' && d?.kind !== 'remove') || typeof d.room !== 'string' || d.room.length > 40 || typeof d.accept !== 'boolean') return undefined;
    out.push({ kind: d.kind, room: d.room, accept: d.accept });
  }
  return out;
}
