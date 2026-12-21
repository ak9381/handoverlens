// Lane E5: the owner points on their own photo in the report form. The point is a spot on the photo (the ring the
// lists, the strip and the owner card draw), never a plan pin; a report with no point keeps the old behaviour.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService } from './helpers';
import { raiseSpot } from '../src/core/compare';

const OWNER = { accountId: 'owner-1' };

async function owner() {
  const m = makeService();
  await m.svc.seedDemo({ accountId: 'akash' });
  await m.svc.setPersonaView(OWNER, { persona: 'tenant', unitId: 'A-13-1302' });
  return m;
}

describe('the owner points on the photo', () => {
  it('stores the point as a spot on the photo, not a plan pin', async () => {
    const m = await owner();
    const r = await m.svc.tenantRaiseSnag(OWNER, { room: 'Kitchen', description: 'Water drips under the kitchen sink', dataUrl: jpeg('defect'), photoPin: { x: 0.25, y: 1.4 } });
    expect(r.ok).toBe(true);
    const sn = await m.store.getSnag(r.ok ? r.data.ref : '');
    expect(sn).toMatchObject({ pinX: 0.25, pinY: 0.95, pinOnPlan: false });
    expect(raiseSpot(sn!)).toEqual({ x: 0.25, y: 0.95 });
    const home = await m.svc.tenantView(OWNER);
    const card = home.ok ? home.data.snags.find((s) => s.ref === sn!.issueKey) : undefined;
    expect(card?.pinX).toBeUndefined();
    expect(card?.photo?.spot).toEqual({ x: 0.25, y: 0.95 });
  });

  it('no photo, no point; and a plan pin or an older owner report is never a photo spot', async () => {
    const m = await owner();
    const r = await m.svc.tenantRaiseSnag(OWNER, { room: 'Kitchen', description: 'Water drips under the kitchen sink', photoPin: { x: 0.5, y: 0.5 } });
    const sn = await m.store.getSnag(r.ok ? r.data.ref : '');
    expect(sn?.pinX).toBeUndefined();
    expect(raiseSpot({ source: 'tenant', pinX: 0.3, pinY: 0.4 })).toBeUndefined();
    expect(raiseSpot({ source: 'tenant', pinOnPlan: true, pinX: 0.3, pinY: 0.4 })).toBeUndefined();
  });
});
