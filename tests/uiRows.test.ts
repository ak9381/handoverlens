// List rows lead with a photo: the server's row photo (raise photo, else the latest step photo) and the scope it
// rides in (the dashboard is the developer's, a contractor's queue only its own work orders).
import { describe, expect, it } from 'vitest';
import { rowPhoto } from '../src/service/service';
import { makeService } from './helpers';
import type { Persona } from '../src/core/types';

const me = { accountId: 'akash' };

describe('row photo', () => {
  it('is the raise photo when the item has one', () => {
    expect(rowPhoto({ photoKey: 'HL-1/abc', rawText: 'Leak under the sink' }, [{ record: { photoKey: 'HL-1/step' }, step: { name: 'Open up' } }])).toEqual({ photo: { key: 'HL-1/abc', hint: 'Leak under the sink' } });
  });
  it('falls back to the latest recorded step photo, named by its step', () => {
    const stages = [{ record: { photoKey: 'seed/HL-3/1' }, step: { name: 'Shut off' } }, { record: { photoKey: 'seed/HL-3/2' }, step: { name: 'Open up' } }, { step: { name: 'Membrane' } }];
    expect(rowPhoto({ rawText: 'Leak' }, stages)).toEqual({ photo: { key: 'seed/HL-3/2', hint: 'Open up' } });
  });
  it('is left out when there is no photo at all', () => {
    expect(rowPhoto({ rawText: 'Leak' }, [{ step: { name: 'Shut off' } }])).toEqual({});
    expect(rowPhoto({ rawText: 'Leak' })).toEqual({});
  });
});

describe('row photos in the lists', () => {
  async function seeded() {
    const ctx = makeService();
    const r = await ctx.svc.seedDemo(me, {});
    if (!r.ok) throw new Error(JSON.stringify(r));
    const persona = async (p: Persona, extra: { company?: string; unitId?: string } = {}) => expect((await ctx.svc.setPersonaView(me, { persona: p, ...extra })).ok).toBe(true);
    return { ...ctx, persona };
  }

  it('the waiting list carries a photo and the source for rows that have one', async () => {
    const { svc } = await seeded();
    const d = await svc.getDashboard(me);
    if (!d.ok) throw new Error(JSON.stringify(d));
    expect(d.data.approvals.some((a) => a.photo?.key)).toBe(true);
    for (const a of d.data.approvals) {
      expect(['qa', 'tenant', 'field']).toContain(a.source);
      if (a.photo) expect(a.photo.key.startsWith('seed/') || a.photo.key.startsWith(`${a.issueKey}/`)).toBe(true);
    }
  });

  it("a contractor's queue carries photos of its own work orders only", async () => {
    const { svc, store, persona } = await seeded();
    const wos = await store.listWorkOrders();
    const company = wos[0].contractorName;
    await persona('contractor', { company });
    const q = await svc.contractorQueue(me);
    if (!q.ok) throw new Error(JSON.stringify(q));
    const mine = new Set(wos.filter((w) => w.contractorName === company).map((w) => w.woId));
    expect(q.data.items.length).toBeGreaterThan(0);
    for (const i of q.data.items) {
      expect(mine.has(i.woId)).toBe(true);
      if (i.photo) expect(i.photo.key.includes(i.issueKey)).toBe(true);
    }
    // The dashboard with its photos stays the developer's.
    expect((await svc.getDashboard(me)).ok).toBe(false);
  });

  it('bill rows carry the step photo', async () => {
    const { svc } = await seeded();
    const b = await svc.billStatement(me, {});
    if (!b.ok) throw new Error(JSON.stringify(b));
    const rows = b.data.statements.flatMap((s) => s.rows);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((r) => r.photoKey?.includes(r.issueKey))).toBe(true);
  });
});
