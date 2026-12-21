// The AI before and after check, the Forge side: phases in order (an empty stop for a step with no photo), the seed's
// labelled samples, a re-check photo checked once and stored, QA's own check, who may run it, and the rule that it is
// a suggestion only: the item, its records, its audit, its gate and its Jira status never change.
import { describe, expect, it } from 'vitest';
import { makeService, photo } from './helpers';
import { ALIGN_ZOOM, alignTarget, COMPARE_PROPERTY, compareLine, phasesOf, placement, raiseAndFinal, type PhotoCompare } from '../src/core/compare';
import type { CompareCall, PhotoLooker } from '../src/service/ports';
import type { Role } from '../src/core/types';

const me = { accountId: 'akash' };

class FakeLooker implements PhotoLooker {
  calls: CompareCall[] = [];
  fail = false;
  async look() {
    return { error: 'not used' };
  }
  async compare(i: CompareCall) {
    this.calls.push(i);
    if (this.fail) return { error: 'The photos could not be compared just now.', status: 502 };
    return { verdict: 'looks_fixed' as const, sentence: 'The stain is no longer visible.', confidence: 0.8, model: '@cf/google/gemma-4-26b-a4b-it', ms: 2100 };
  }
}

async function setup() {
  const looker = new FakeLooker();
  const ctx = makeService({ looker });
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role) => expect((await ctx.svc.setActingRole(me, { role })).ok).toBe(true);
  const prop = (key: string) => ctx.jira.properties.get(`${key}/${COMPARE_PROPERTY}`) as PhotoCompare | undefined;
  /** HL-8 (closed) with a stored raise photo, then a re-check photo that says it is still fixed. */
  const recheckedHl8 = async () => {
    const raise = await photo(ctx.svc, me, 'HL-8', 'raise-hl8');
    await ctx.store.putSnag({ ...(await ctx.store.getSnag('HL-8'))!, photoKey: raise });
    await as('qa');
    const again = await photo(ctx.svc, me, 'HL-8', 'recheck-hl8');
    const r = await ctx.svc.recheckItem(me, { issueKey: 'HL-8', verdict: 'still_fixed', photoKey: again, capturedAt: ctx.svc['now']() });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return { raise, again };
  };
  return { ...ctx, looker, as, prop, recheckedHl8 };
}

describe('phases', () => {
  it('puts the raise photo first, then each step (an empty stop with no photo), then re-checks in time order', () => {
    const phases = phasesOf({
      snag: { photoKey: 'HL-1/a', raisedAt: '2026-12-01T10:00:00Z', rawText: 'Stain', source: 'field', pinX: 0.3, pinY: 0.7 },
      stages: [{ seq: 2, step: { name: 'Repair' } }, { seq: 1, step: { name: 'Open up' }, record: { photoKey: 'HL-1/b', recordedAt: '2026-12-02T10:00:00Z' } }],
      audit: [{ action: 'recheck_not_fixed', at: '2026-12-05T10:00:00Z', detail: { photoKey: 'HL-1/d' } }, { action: 'recheck_passed', at: '2026-12-04T10:00:00Z', detail: { photoKey: 'HL-1/c' } }, { action: 'signed', at: '2026-12-03T10:00:00Z' }],
    });
    expect(phases.map((p) => p.label)).toEqual(['Raised', 'Step 1: Open up', 'No photo for step 2', 'Re-check: still fixed', 'Re-check: not fixed']);
    expect(phases[0].spot).toEqual({ x: 0.3, y: 0.7 });
    expect(phases[2].photoKey).toBeUndefined();
    expect(raiseAndFinal(phases)).toMatchObject({ before: { id: 'raised' }, after: { photoKey: 'HL-1/d' } });
  });

  it('a pin on the plan is never a spot on the photo, and with no raise photo there is no raise and final pair', () => {
    const phases = phasesOf({ snag: { photoKey: undefined, raisedAt: 'x', rawText: 'y', source: 'qa', pinX: 0.3, pinY: 0.7 }, stages: [{ seq: 1, record: { photoKey: 'k', recordedAt: 'x' } }, { seq: 2, record: { photoKey: 'l', recordedAt: 'y' } }], audit: [] });
    expect(phases[0].spot).toBeUndefined();
    expect(raiseAndFinal(phases)).toBeUndefined();
  });
});

describe('lining two photos up by their spots', () => {
  it('both spots land on the same point of the frame, with no bare edge, as near the middle as they can', () => {
    for (const [a, b] of [[0.6, 0.6], [0.86, 0.66], [0.1, 0.9], [0.5, 0.2], [0, 1]]) {
      const t = alignTarget(a, b);
      const pa = placement({ x: a, y: a }, { x: t, y: t });
      const pb = placement({ x: b, y: b }, { x: t, y: t });
      for (const p of [pa, pb]) {
        expect(p.scale).toBe(ALIGN_ZOOM);
        expect(p.tx).toBeLessThanOrEqual(0);
        expect(p.tx + ALIGN_ZOOM).toBeGreaterThanOrEqual(1);
      }
      // Reachable by both: the same point. Otherwise each gets as near as its edge allows.
      if (Math.abs(a - b) * ALIGN_ZOOM <= ALIGN_ZOOM - 1) expect(pa.ring!.x).toBeCloseTo(pb.ring!.x, 6);
    }
    expect(alignTarget(0.5, 0.5)).toBe(0.5);
    expect(placement({ x: 0.3, y: 0.4 })).toEqual({ scale: 1, tx: 0, ty: 0, ring: { x: 0.3, y: 0.4 } });
    expect(placement(undefined, { x: 0.5, y: 0.5 })).toEqual({ scale: 1, tx: 0, ty: 0 });
  });
});

describe('the seed shows a stored sample, labelled, with no live call', () => {
  it('HL-10 and the comeback HL-19 carry a sample check on their raise and latest photo; the panel and Rovo show it', async () => {
    const { svc, as, prop, looker } = await setup();
    expect(prop('HL-10')).toMatchObject({ status: 'ready', verdict: 'looks_fixed', sample: true, before: 'seed/HL-10/raised/a', after: 'seed/HL-10/8/a' });
    expect(prop('HL-19')).toMatchObject({ status: 'ready', verdict: 'still_there', sample: true, spots: { before: { x: 0.6, y: 0.86 }, after: { x: 0.6, y: 0.66 } } });
    await as('qa');
    const c = await svc.getSnagChain(me, { issueKey: 'HL-10' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    expect(c.data.compare).toMatchObject({ verdict: 'looks_fixed', sample: true });
    expect(c.data.phases[0]).toMatchObject({ kind: 'raised', photoKey: 'seed/HL-10/raised/a' });
    expect(c.data.phases).toHaveLength(9);
    const read = await svc.photoRead(me, { issueKey: 'HL-10' });
    expect(read.ok && read.data.compareLine).toMatch(/^Photo check \(no model ran\) on HL-10, raise photo against the latest repair photo: Looks fixed. The wall beside the tub is dry/);
    // The demo's sample photos are never sent to the model; a press on the stored pair gets the stored sample back.
    const again = await svc.compareRepair(me, { issueKey: 'HL-10', trigger: 'qa' });
    expect(again.ok && again.data.sample).toBe(true);
    expect(looker.calls).toHaveLength(0);
  });
});

describe('a repair photo runs the check once; it is a suggestion only', () => {
  it('stores the check of the raise photo against the re-check photo, once per pair, and changes nothing else', async () => {
    const ctx = await setup();
    const { svc, store, jira, looker, prop } = ctx;
    const { raise, again } = await ctx.recheckedHl8();
    const snag0 = await store.getSnag('HL-8');
    const audit0 = await store.listAudit('HL-8');
    const records0 = await store.listRecords('HL-8');
    const issue0 = JSON.stringify(jira.issues.get('HL-8'));
    const gate0 = jira.properties.get('HL-8/handoverlens.gate');
    const r = await svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toMatchObject({ status: 'ready', verdict: 'looks_fixed', before: raise, after: again, trigger: 'recheck' });
    expect(looker.calls).toHaveLength(1);
    expect(looker.calls[0]).toMatchObject({ before: expect.stringMatching(/^data:image\/jpeg/), after: expect.stringMatching(/^data:image\/jpeg/), words: (snag0!).rawText });
    expect(prop('HL-8')).toMatchObject({ status: 'ready', verdict: 'looks_fixed' });
    // A second page open, or a second panel: the stored answer, no second call.
    expect((await svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'final_step' })).ok).toBe(true);
    expect(looker.calls).toHaveLength(1);
    // Never a decision: the item, its records, its audit, its gate and its Jira issue are as they were.
    expect(await store.getSnag('HL-8')).toEqual(snag0);
    expect(await store.listAudit('HL-8')).toEqual(audit0);
    expect(await store.listRecords('HL-8')).toEqual(records0);
    expect(JSON.stringify(jira.issues.get('HL-8'))).toBe(issue0);
    expect(jira.properties.get('HL-8/handoverlens.gate')).toEqual(gate0);
    const chain = await svc.getSnagChain(me, { issueKey: 'HL-8' });
    expect(chain.ok && chain.data.compare).toMatchObject({ verdict: 'looks_fixed' });
    expect(compareLine('HL-8', prop('HL-8')!)).toBe('Photo check on HL-8, raise photo against the latest repair photo: Looks fixed. The stain is no longer visible. A person decides; the Done check and sign-off do not change.');
  });

  it('a failed call is stored as an error; a page open does not retry it, the site engineer pressing Check with AI does', async () => {
    const ctx = await setup();
    await ctx.recheckedHl8();
    ctx.looker.fail = true;
    expect((await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' })).ok).toBe(true);
    expect(ctx.prop('HL-8')).toMatchObject({ status: 'error', error: 'The photos could not be compared just now.' });
    await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'final_step' });
    expect(ctx.looker.calls).toHaveLength(1);
    ctx.looker.fail = false;
    const r = await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'qa' });
    expect(r.ok && r.data.verdict).toBe('looks_fixed');
    expect(ctx.looker.calls).toHaveLength(2);
  });

  it("The site engineer's check on another pair of phases is answered and never stored; contractors and owners cannot run it", async () => {
    const ctx = await setup();
    await ctx.recheckedHl8();
    await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' });
    const chain = await ctx.svc.getSnagChain(me, { issueKey: 'HL-8' });
    if (!chain.ok) throw new Error('chain');
    const stepShot = chain.data.phases.find((p) => p.kind === 'step' && p.photoKey && !p.photoKey.startsWith('seed/'));
    // HL-8's steps are seeded samples: a pair with a sample photo is refused in plain words, before any call.
    const sample = chain.data.phases.find((p) => p.kind === 'step' && p.photoKey?.startsWith('seed/'))!;
    const r = await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'qa', before: 'raised', after: sample.id });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.message).toMatch(/not sent to the model/);
    expect(stepShot).toBeUndefined();
    const own = await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'qa', before: 'raised', after: 'raised' });
    expect(!own.ok && own.error.code).toBe('VALIDATION');
    expect(ctx.prop('HL-8')).toMatchObject({ trigger: 'recheck' });
    await ctx.as('contractor');
    expect((await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'qa' })).ok).toBe(false);
    expect((await ctx.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-05-0504' })).ok).toBe(true);
    const owner = await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' });
    expect(!owner.ok && owner.error.code).toBe('FORBIDDEN_ROLE');
  });

  it("the owner's Is it fixed? gets the raise and the last photo, plain labels, no step names, and the check", async () => {
    const ctx = await setup();
    const { raise, again } = await ctx.recheckedHl8();
    await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' });
    expect((await ctx.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-05-0504' })).ok).toBe(true);
    const v = await ctx.svc.tenantView(me);
    if (!v.ok) throw new Error(JSON.stringify(v));
    const s = v.data.snags.find((x) => x.ref === 'HL-8')!;
    expect(s.canConfirm).toBe(true);
    expect(s.beforeAfter).toMatchObject({ before: { label: 'Reported', photoKey: raise }, after: { label: 'After the repair', photoKey: again }, compare: { verdict: 'looks_fixed' } });
    expect(s.beforeAfter!.after.hint).toBeUndefined();
  });

  it('the handover record of a phone capture carries the questions asked at the photo and the answers; another item has no such section', async () => {
    const ctx = await setup();
    await ctx.as('qa');
    // HL-8 as a phone capture with a photo read on it (handoverlens.look), as the capture trigger leaves it.
    await ctx.store.putSnag({ ...(await ctx.store.getSnag('HL-8'))!, source: 'field' });
    await ctx.jira.setIssueProperty('HL-8', 'handoverlens.look', { round: 2, seen: 'A brown stain on the ceiling.', trade: 'mold-water', hazard: true, question: null, answers: [{ q: 'Is it wet to the touch now?', a: 'yes, damp to the touch' }], status: 'ready', model: 'sample', at: '2026-12-15T10:00:00Z' });
    const r = await ctx.svc.createHandoverReport(me, { issueKey: 'HL-8' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const body = ctx.confluence.pages.get(r.data.pageId)!.body;
    expect(body).toContain('<h2>Questions at the photo</h2>');
    expect(body).toContain('<tr><th>Is it wet to the touch now?</th><td>yes, damp to the touch</td></tr>');
    const other = await ctx.svc.createHandoverReport(me, { issueKey: 'HL-1' });
    if (!other.ok) throw new Error(JSON.stringify(other));
    expect(ctx.confluence.pages.get(other.data.pageId)!.body).not.toContain('Questions at the photo');
  });

  it('the handover record shows both photos side by side with the AI line', async () => {
    const ctx = await setup();
    const { raise } = await ctx.recheckedHl8();
    await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' });
    await ctx.as('qa');
    const r = await ctx.svc.createHandoverReport(me, { issueKey: 'HL-8' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const page = ctx.confluence.pages.get(r.data.pageId)!;
    expect(page.body).toContain('<h2>Before and after</h2>');
    const files = [...ctx.jira.attachments.entries()].filter(([, f]) => f.issueKey === 'HL-8').map(([id, f]) => ({ id, name: f.fileName }));
    expect(files.map((f) => f.name)).toEqual(['HL-8-before.jpg', 'HL-8-after.jpg']);
    for (const f of files) expect(page.body).toContain(`/secure/attachment/${f.id}/${f.name}`);
    expect(page.body).toContain('Photo check on HL-8');
    expect(raise).toMatch(/^HL-8\//);
  });

  it('a site that refuses the files keeps the page with the AI line only', async () => {
    const ctx = await setup();
    await ctx.recheckedHl8();
    await ctx.svc.compareRepair(me, { issueKey: 'HL-8', trigger: 'recheck' });
    ctx.jira.addAttachment = async () => {
      throw new Error('Jira attachment failed (403)');
    };
    await ctx.as('qa');
    const r = await ctx.svc.createHandoverReport(me, { issueKey: 'HL-8' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const body = ctx.confluence.pages.get(r.data.pageId)!.body;
    expect(body).toContain('Photo check on HL-8');
    expect(body).not.toContain('ri:url');
  });
});
