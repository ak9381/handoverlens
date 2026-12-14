// A Rovo photo scan made on the demo belongs to the demo: an own property set up afterwards never offers it.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { PropertySetup } from '../src/service/propertySetup';

const me = { accountId: 'judge' };

describe('the photo scan card stays with the place it was made for', () => {
  it('a demo scan is not offered on an own property, and comes back with the demo', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    expect((await m.svc.findContractors(me, { trade: 'plumbing', defect: 'water stain on wall next to bathtub', room: 'Bath' })).ok).toBe(true);
    expect((await m.svc.getScanDraft(me)).ok && (await m.svc.getScanDraft(me))).toMatchObject({ data: { trade: 'plumbing' } });
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    expect((await ps.createProperty(me, { spec: { name: 'Cedar Row Lofts', kind: 'home', rooms: ['Bath'] } })).ok).toBe(true);
    expect(await m.svc.getScanDraft(me)).toEqual({ ok: true, data: null });
    // A scan made on the property is offered there.
    await m.svc.findContractors(me, { trade: 'plumbing', defect: 'grout cracked by the tub', room: 'Bath' });
    expect((await m.svc.getScanDraft(me)).ok && (await m.svc.getScanDraft(me))).toMatchObject({ data: { defect: 'grout cracked by the tub' } });
  });
});
