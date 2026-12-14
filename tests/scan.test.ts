// Room scan: Rovo reads the photo and calls find-contractors; a person raises the punch item.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService } from './helpers';

const me = { accountId: 'judge' };

async function seeded() {
  const ctx = makeService();
  await ctx.svc.seedDemo(me, {});
  return ctx;
}

describe('find-contractors', () => {
  it('matches a damp patch to the cited plumbing procedure and the plumbing contractors, labelled fictional, and keeps a draft', async () => {
    const { svc } = await seeded();
    const r = await svc.findContractors(me, { trade: 'plumbing', defect: 'damp patch on bathroom wall, water stain', room: 'Bath' });
    expect(r.ok && r.data.matched).toBe(true);
    if (!r.ok) return;
    expect(r.data.procedure?.title).toContain('MS-WP-03');
    expect(r.data.procedure?.firstStep?.citation).toMatch(/^\[DemoDev MS-WP-03 .*, step 1\]\(.+\)$/);
    expect(r.data.contractors.map((c) => c.name)).toEqual(['AquaSeal Contractors']);
    expect(r.data.fictional).toContain('fictional');
    expect(r.data.suggestion).toContain('not a diagnosis');
    const draft = await svc.getScanDraft(me);
    expect(draft.ok && draft.data).toMatchObject({ trade: 'plumbing', room: 'Bath' });
  });

  it('ranks who can fix it near the demo tower: work order first by proof, others by miles, out-of-area left out', async () => {
    const { svc } = await seeded();
    const r = await svc.findContractors(me, { trade: 'plumbing', defect: 'damp patch on bathroom wall' });
    if (!r.ok) throw new Error('expected ok');
    const names = r.data.nearby?.map((n) => n.name) ?? [];
    expect(r.data.homeZip).toBe('78701');
    expect(names).toContain('AquaSeal Contractors');
    expect(names).toContain('Bluebonnet Pipeworks');
    expect(names).not.toContain('Brushline Plumbing');
    expect(names).not.toContain('Cedar Spark Electric');
    const aqua = r.data.nearby!.find((n) => n.name === 'AquaSeal Contractors')!;
    expect(aqua.onWorkOrder).toBe(true);
    expect(aqua.miles).toBeGreaterThan(1);
    expect(aqua.miles).toBeLessThan(5);
    // AquaSeal's base (78741) is south-east of the demo tower (78701): the drawn map places its dot by this bearing.
    expect(aqua.bearing).toBeGreaterThan(90);
    expect(aqua.bearing).toBeLessThan(180);
    for (const n of r.data.nearby!) expect(n.bearing === undefined).toBe(n.miles === undefined);
    for (const n of r.data.nearby!) if (!n.closed) expect(n.proofLine).toBe('No closed work here yet');
  });

  it('a contractor sees who else could do it, but not their records', async () => {
    const { svc } = await seeded();
    await svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const r = await svc.findContractors(me, { trade: 'plumbing', defect: 'damp patch on bathroom wall' });
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.nearby!.length).toBeGreaterThan(1);
    for (const n of r.data.nearby!) expect(n).toMatchObject({ closed: 0, proofLine: '' });
  });

  it('with no matching procedure it lists no contractors and says so', async () => {
    const { svc } = await seeded();
    const crack = await svc.findContractors(me, { trade: 'architectural', defect: 'hairline crack in plaster' });
    expect(crack.ok && crack.data).toMatchObject({ matched: false, contractors: [] });
    expect(crack.ok && crack.data.message).toBe('No company repair procedure matches this yet.');
    const junk = await svc.findContractors(me, { trade: 'astrology', defect: 'something odd' });
    expect(junk.ok && junk.data).toMatchObject({ matched: false, contractors: [] });
  });

  // G1 (live retest 15 Dec A10): a warranty home needs no ZIP, so a stranger gets the trade name and nothing from the site.
  it('needs a SmartSnagFix role for site data: a stranger with no ZIP gets the trade name only', async () => {
    const { svc, store } = await seeded();
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: {} });
    const r = await svc.findContractors(me, { trade: 'plumbing', defect: 'leak' });
    expect(r.ok && r.data).toMatchObject({ publicOnly: true, contractors: [], tradeLabel: 'plumber', licensed: true });
    expect(r.ok && (r.data.publicSearch ?? r.data.nearby ?? r.data.procedure ?? r.data.ownerPortalUrl)).toBeUndefined();
  });
});

describe('raise with a photo', () => {
  it('stores the photo under the server fingerprint, and clears the scan draft on request', async () => {
    const { svc, store } = await seeded();
    await svc.findContractors(me, { trade: 'plumbing', defect: 'damp patch' });
    const r = await svc.createSnag(me, { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Damp patch on the wall by the shower', dataUrl: jpeg('scan') });
    expect(r.ok).toBe(true);
    const snag = r.ok ? await store.getSnag(r.data.issueKey) : undefined;
    expect(snag?.photoKey).toMatch(new RegExp(`^${r.ok ? r.data.issueKey : ''}/[a-f0-9]{16}$`));
    expect((await svc.createSnag(me, { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Not an image here', dataUrl: 'data:text/plain;base64,aGk=' })).ok).toBe(false);
    await svc.clearScanDraft(me);
    const d = await svc.getScanDraft(me);
    expect(d.ok && d.data).toBeNull();
  });
});

describe('who can fix this: the read-only list and a pick on raise', () => {
  const raise = { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Damp patch on the wall by the shower' };

  it('lists the ranked contractors for a trade without touching the scan draft, with the floor contractor', async () => {
    const { svc } = await seeded();
    const r = await svc.nearbyContractors(me, { trade: 'plumbing', unitId: 'A-12-1204' });
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.nearby.map((n) => n.name)).toContain('Bluebonnet Pipeworks');
    expect(r.data.scopeContractor).toBe('AquaSeal Contractors');
    expect(r.data.fictional).toContain('fictional');
    const d = await svc.getScanDraft(me);
    expect(d.ok && d.data).toBeNull();
    expect((await svc.nearbyContractors(me, { trade: 'astrology' })).ok).toBe(false);
  });

  it('returns the contractor who handed this punch item back apart from the ranking (a "Handed back" row)', async () => {
    const { svc } = await seeded();
    const before = await svc.nearbyContractors(me, { trade: 'plumbing', unitId: 'A-12-1204', issueKey: 'HL-3' });
    if (!before.ok) throw new Error('expected ok');
    expect(before.data.nearby[0].name).toBe('AquaSeal Contractors');
    await svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await svc.disputeItem(me, { issueKey: 'HL-3', reason: 'The window installer left this' })).ok).toBe(true);
    await svc.setActingRole(me, { role: 'qa' });
    const r = await svc.nearbyContractors(me, { trade: 'plumbing', unitId: 'A-12-1204', issueKey: 'HL-3' });
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.handedBack).toEqual([expect.objectContaining({ name: 'AquaSeal Contractors', handedBack: true, onWorkOrder: true })]);
    // Still in the list, flagged and last, so a screen can show it in its own row; the ranking is the unflagged rest.
    expect(r.data.nearby.at(-1)).toMatchObject({ name: 'AquaSeal Contractors', handedBack: true });
    const ranked = r.data.nearby.filter((n) => !n.handedBack);
    expect(ranked.map((n) => n.name)).not.toContain('AquaSeal Contractors');
    expect(ranked.every((n, i, a) => i === 0 || (a[i - 1].closed ? 1 : 0) >= (n.closed ? 1 : 0))).toBe(true);
    // Without the item, the list ranks as before.
    const plain = await svc.nearbyContractors(me, { trade: 'plumbing', unitId: 'A-12-1204' });
    expect(plain.ok && plain.data.nearby[0].name).toBe('AquaSeal Contractors');
    expect(plain.ok && plain.data.handedBack).toEqual([]);
  });

  it('keeps routing by the work order when the pick is the floor contractor, no reason needed', async () => {
    const { svc, store } = await seeded();
    const r = await svc.createSnag(me, { ...raise, picked: 'AquaSeal Contractors' });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.contractor).toBe('AquaSeal Contractors');
    expect((await store.getSnag(r.data.issueKey))?.pick).toBeUndefined();
  });

  it('needs a reason to pass over the floor contractor, then records the pick and waits for a work order', async () => {
    const { svc, store } = await seeded();
    const no = await svc.createSnag(me, { ...raise, picked: 'Bluebonnet Pipeworks' });
    expect(!no.ok && no.error.message).toMatch(/AquaSeal Contractors has the work order.*why Bluebonnet Pipeworks/i);
    const r = await svc.createSnag(me, { ...raise, picked: 'Bluebonnet Pipeworks', pickReason: 'Free this week' });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.woId).toBe('');
    const snag = await store.getSnag(r.data.issueKey);
    expect(snag?.pick).toMatchObject({ contractor: 'Bluebonnet Pipeworks', reason: 'Free this week', scopeContractor: 'AquaSeal Contractors' });
  });

  it('refuses a name that is not on the ranked list for that trade and home', async () => {
    const { svc } = await seeded();
    for (const picked of ['Brushline Plumbing', 'Cedar Spark Electric', 'Anyone Ltd']) {
      const r = await svc.createSnag(me, { ...raise, picked, pickReason: 'Because' });
      expect(!r.ok && r.error.message).toMatch(/does not cover this home/);
    }
  });
});
