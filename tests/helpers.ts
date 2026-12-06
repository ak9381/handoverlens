import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES } from '../src/seed/demodev';
import type { Procedure } from '../src/core/types';

export function procedure(id: 'MS-WP-03' | 'MS-EL-02'): Procedure {
  const def = PROCEDURES.find((p) => p.procedureId === id)!;
  const r = parseProcedurePage(renderProcedurePage(def), { pageId: `p-${id}`, title: def.title, version: 3, url: `https://x/wiki/${id}` });
  if (!r.ok) throw new Error(r.error);
  return r.procedure;
}

export function makeService() {
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  let n = 0;
  const svc = new HandoverService({ store, jira, confluence, now: () => new Date((t += 60_000)).toISOString(), rand: () => String(++n) });
  jira.validator = (key) => svc.validateClose(key);
  return { svc, store, jira, confluence };
}

export const sha = (c: string) => c.repeat(64).slice(0, 64);
