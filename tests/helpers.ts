import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES } from '../src/seed/demodev';
import type { Procedure } from '../src/core/types';
import { doorCode } from '../src/core/proof';
import { holdBefore } from '../src/core/gate';
import type { PhotoLooker, PublicDirectory } from '../src/service/ports';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

/** The snag entity's attributes in manifest.yml: the test store refuses any other field, as Forge does. */
export const SNAG_FIELDS = new Set(Object.keys(parse(readFileSync('manifest.yml', 'utf8')).app.storage.entities.find((e: { name: string }) => e.name === 'snag').attributes));

export function procedure(id: 'MS-WP-03' | 'MS-EL-02'): Procedure {
  const def = PROCEDURES.find((p) => p.procedureId === id)!;
  const r = parseProcedurePage(renderProcedurePage(def), { pageId: `p-${id}`, title: def.title, version: 3, url: `https://x/wiki/${id}` });
  if (!r.ok) throw new Error(r.error);
  return r.procedure;
}

/** opts.waitHolds false: a step recorded inside the hold before it is refused, as on site, instead of the clock moving on. */
export function makeService(opts: { waitHolds?: boolean; publicDirectory?: PublicDirectory; looker?: PhotoLooker } = {}) {
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  const store = new MemoryStore();
  store.snagFields = SNAG_FIELDS;
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  const jiraAdmin = new FakeJiraAdmin();
  let n = 0;
  const svc = new HandoverService({ store, jira, confluence, jiraAdmin, now: () => new Date((t += 60_000)).toISOString(), rand: () => String(++n), ...(opts.publicDirectory ? { publicDirectory: opts.publicDirectory } : {}), ...(opts.looker ? { looker: opts.looker } : {}) });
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
  // A contractor waits out the hold or cure time before the next step (the record path refuses it sooner): the test
  // clock jumps past it, so tests about other rules record steps in a row.
  const waitHold = async (issueKey: string | undefined, seq: unknown) => {
    if (opts.waitHolds === false || !issueKey) return;
    const plan = await store.getPlan(issueKey);
    if (!plan) return;
    const proc = await store.getProcedureCache(plan.pageId);
    const hold = proc && holdBefore({ snag: (await store.getSnag(issueKey))!, plan, records: await store.listRecords(issueKey), procedure: proc }, Number(seq), new Date(t).toISOString());
    if (hold) t += hold.leftMs + 60_000;
  };
  const record = svc.recordStage.bind(svc);
  svc.recordStage = async (c, p) => {
    const key = String(p?.issueKey ?? '').toUpperCase();
    await waitHold(key, p?.seq);
    return record(c, { ...(await stamp(key, p)), ...p });
  };
  const portal = svc.portalRecordStep.bind(svc);
  svc.portalRecordStep = async (c, p) => {
    const key = jira.links.get(String(p?.requestKey ?? '').toUpperCase());
    await waitHold(key, (p as { seq?: unknown })?.seq);
    return portal(c, { ...(await stamp(key, p)), ...p });
  };
  return { svc, store, jira, confluence, jiraAdmin, wait: (ms: number) => void (t += ms) };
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

/**
 * A critical step's video check, passed the way the app does it: the contractor sends the video (one frame and his
 * words), then another person, as the site engineer, approves. engineer: a caller with the qa role already (outside
 * demo mode); left out, a second demo account plays the site engineer. extra: the approval's crew count or measure.
 */
export async function passVideoCheck(svc: HandoverService, contractor: { accountId: string }, issueKey: string, seq: number, extra: { crewSeen?: number; measuredQty?: number | string; areaTag?: string } = {}, engineer?: { accountId: string }) {
  await sendVideo(svc, contractor, issueKey, seq);
  const eng = engineer ?? { accountId: 'site-engineer-2' };
  if (!engineer) await svc.setActingRole(eng, { role: 'qa' });
  const r = await svc.witnessStage(eng, { issueKey, seq, decision: 'witnessed', ...extra });
  if (!r.ok) throw new Error(`approve step ${seq}: ${r.error.message}`);
  return r.data;
}

/** The contractor's video of a critical step: 6 frames and what he said. */
export async function sendVideo(svc: HandoverService, contractor: { accountId: string }, issueKey: string, seq: number) {
  const frames = await videoFrames(svc, contractor, issueKey, seq);
  const v = await svc.inspectVideo(contractor, { issueKey, seq, frames, transcript: 'I did this step as the procedure says.' });
  if (!v.ok) throw new Error(`video of step ${seq}: ${v.error.message}`);
  return v.data;
}

/** The 6 frames a phone keeps of a video, uploaded as the panel does: distinct JPEGs, new to the item. */
export async function videoFrames(svc: HandoverService, caller: { accountId: string }, issueKey: string, seq: number): Promise<string[]> {
  const tag = Math.random().toString(36).slice(2);
  return Promise.all(Array.from({ length: 6 }, (_, i) => photo(svc, caller, issueKey, `video-${issueKey}-${seq}-${tag}-${i}`)));
}

/** The crew's video of a critical step from the portal: 6 frames one by one, then what he said. */
export async function portalVideo(svc: HandoverService, crew: { accountId: string }, requestKey: string, seq: number) {
  const tag = Math.random().toString(36).slice(2);
  const frames: string[] = [];
  for (let i = 0; i < 6; i++) {
    const f = await svc.portalInspectFrame(crew, { requestKey, dataUrl: jpeg(`pv-${seq}-${tag}-${i}`) });
    if (!f.ok) throw new Error(f.error.message);
    frames.push(f.data.photoKey);
  }
  return svc.portalInspectVideo(crew, { requestKey, seq, frames, transcript: 'Gauge held at 100 psi for 15 minutes.' });
}
