import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES } from '../src/seed/demodev';
import type { Procedure } from '../src/core/types';
import { doorCode } from '../src/core/proof';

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
  const jiraAdmin = new FakeJiraAdmin();
  let n = 0;
  const svc = new HandoverService({ store, jira, confluence, jiraAdmin, now: () => new Date((t += 60_000)).toISOString(), rand: () => String(++n) });
  jira.validator = (key) => svc.validateClose(key);
  // The app stamps every step photo with the moment it was taken, and a contractor at the door enters its code.
  // Tests get both unless they pass the field themselves (capturedAt: undefined counts as passed: "missing").
  const stamp = async (issueKey: string | undefined, p: object) => {
    const extra: { capturedAt?: string; doorCode?: string } = {};
    if (!('capturedAt' in p)) extra.capturedAt = new Date(t).toISOString();
    const secret = await store.getMeta<string>('doorSecret');
    const sn = issueKey ? await store.getSnag(issueKey) : undefined;
    if (!('doorCode' in p) && secret && sn) extra.doorCode = await doorCode(secret, (await store.getSettings()).projectKey ?? '', sn.unitId);
    return extra;
  };
  const record = svc.recordStage.bind(svc);
  svc.recordStage = async (c, p) => record(c, { ...(await stamp(String(p?.issueKey ?? '').toUpperCase(), p)), ...p });
  const portal = svc.portalRecordStep.bind(svc);
  svc.portalRecordStep = async (c, p) => portal(c, { ...(await stamp(jira.links.get(String(p?.requestKey ?? '').toUpperCase()), p)), ...p });
  return { svc, store, jira, confluence, jiraAdmin };
}

export const sha = (c: string) => c.repeat(64).slice(0, 64);

/** A small, distinct fake JPEG per seed; the service fingerprints its bytes on the server. */
export const jpeg = (seed: string) => `data:image/jpeg;base64,${btoa(`fake-jpeg-${seed}`)}`;

/** Uploads a photo for one punch item and returns its photoKey, as the UI does before recording. */
export async function photo(svc: HandoverService, caller: { accountId: string }, issueKey: string, seed: string): Promise<string> {
  const r = await svc.uploadPhoto(caller, { issueKey, dataUrl: jpeg(seed) });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data.photoKey;
}

/** The owner of the unit says "not fixed" on a closed item; returns the comeback key. */
export async function cameBack(ctx: { svc: HandoverService }, unitId: string, ref: string, note: string, caller = { accountId: 'akash' }) {
  if (!(await ctx.svc.setPersonaView(caller, { persona: 'tenant', unitId })).ok) throw new Error('persona');
  const no = await ctx.svc.tenantConfirmFixed(caller, { ref, fixed: false, note });
  if (!no.ok) throw new Error(JSON.stringify(no));
  if (!(await ctx.svc.setPersonaView(caller, { persona: 'developer' })).ok) throw new Error('persona');
  return no.data.comeback!;
}
