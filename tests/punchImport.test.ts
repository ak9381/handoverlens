// Punch items from a CSV go through the normal raise path: same role rule, scope map routing, frozen raw text, and
// the close gate. Pinned to the room's box on the plan when the type has one. Imported in batches of 5.
import { describe, expect, it } from 'vitest';
import { boxCenter } from '../src/core/property';
import { FLAT_TYPES } from '../src/core/layout';
import { demoPlanBoxes } from '../src/seed/demoPlan';
import { PropertySetup } from '../src/service/propertySetup';
import { makeService } from './helpers';

const qa = { accountId: 'akash' };
const png = `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) + 'x'.repeat(40))}`;
const HEAD = 'unit,room,trade,description\n';
const THREE_ROWS = `${HEAD}301,Bath,plumbing,"Grout cracked, two tiles loose"\n302,Kitchen,electrical,Outlet dead by the sink\n301,Living,HVAC,No air from the vent`;

// Maple Court: 3 floors x 2 units, Type A (sample boxes, plan saved) at position 1, Type B at position 2.
async function mapleCourt(opts: { plan?: boolean; boxes?: boolean } = {}) {
  const m = makeService();
  const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
  const roomsA = FLAT_TYPES.A.rooms.map((r) => r.room);
  const roomsB = FLAT_TYPES.B.rooms.map((r) => r.room);
  const made = await ps.createProperty(qa, { spec: { name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: roomsA, typeOrder: [0, 1], layouts: [{ label: 'Type A', rooms: roomsA, ...(opts.boxes === false ? {} : { boxes: demoPlanBoxes('A') }) }, { label: 'Type B', rooms: roomsB }] } });
  if (!made.ok) throw new Error(JSON.stringify(made));
  if (opts.plan !== false) await ps.savePlanImage(qa, { typeId: 'typea', dataUrl: png });
  await ps.saveContractor(qa, { company: 'Maple Plumbing Co', trades: ['plumbing'] } as Parameters<typeof ps.saveContractor>[1]);
  await m.svc.saveSetup(qa, { projectKey: 'HL' });
  return { ...m, ps };
}

const rows = (n: number) => HEAD + Array.from({ length: n }, (_, i) => `30${(i % 2) + 1},Living,plumbing,Leak number ${i + 1} here`).join('\n');

describe('importPunchItems', () => {
  it('three good rows become three punch items, routed by the scope map, pinned to their room on the plan', async () => {
    const { svc, store } = await mapleCourt();
    const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.created.length).toBe(3);
    expect(r.data.total).toBe(3);
    expect(r.data.next).toBeUndefined();
    const sn = await store.getSnag(r.data.created[0].issueKey);
    expect(sn).toMatchObject({ unitId: 'A-03-301', room: 'Bath', rawText: 'Grout cracked, two tiles loose', pinOnPlan: true, state: 'raised' });
    const bath = demoPlanBoxes('A').find((b) => b.room === 'Bath')!;
    expect(sn!.pinX).toBeCloseTo(boxCenter(bath).x, 9);
    expect(sn!.pinY).toBeCloseTo(boxCenter(bath).y, 9);
    expect(r.data.created[0]).toMatchObject({ row: 2, contractor: 'Maple Plumbing Co' });
    expect(r.data.created[1].contractor).toBeUndefined();
  });

  it('an imported item is refused at Done until its fix chain is proven', async () => {
    const { svc, jira } = await mapleCourt();
    const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    const key = r.ok ? r.data.created[0].issueKey : '';
    expect(await svc.validateClose(key)).toMatchObject({ result: false });
    expect(await jira.transition(key, 'done')).toBe(false);
  });

  it('bad rows are listed and good rows still import; a file with no good rows creates nothing', async () => {
    const { svc, jira } = await mapleCourt();
    const r = await svc.importPunchItems(qa, { csv: `${HEAD}301,Bath,plumbing,Leak under sink\n999,Bath,plumbing,Leak under sink\n302,Kitchen,electrical,Outlet dead` });
    expect(r.ok && r.data.created.map((c) => c.row)).toEqual([2, 4]);
    expect(r.ok && r.data.bad).toEqual([{ row: 3, reason: 'Unit 999 is not in this property.' }]);
    let calls = 0;
    const create = jira.createIssues.bind(jira);
    jira.createIssues = async (...a) => { calls++; return create(...a); };
    const none = await svc.importPunchItems(qa, { csv: `${HEAD}999,Bath,plumbing,Leak under sink` });
    expect(none.ok && none.data).toEqual({ created: [], bad: [{ row: 2, reason: 'Unit 999 is not in this property.' }], total: 0 });
    expect(calls).toBe(0);
    const err = await svc.importPunchItems(qa, { csv: 'unit,room\n301,Bath' });
    expect(!err.ok && err.error).toMatchObject({ code: 'VALIDATION', message: 'The header needs these columns: unit, room, trade, description. Missing: trade, description.' });
  });

  it('large files import in batches of 5 so no call nears the 25-second limit', async () => {
    const { svc } = await mapleCourt();
    const csv = rows(12);
    const a = await svc.importPunchItems(qa, { csv, from: 0 });
    expect(a.ok && [a.data.created.length, a.data.next, a.data.total]).toEqual([5, 5, 12]);
    const b = await svc.importPunchItems(qa, { csv, from: 5 });
    expect(b.ok && [b.data.created.length, b.data.next]).toEqual([5, 10]);
    const c = await svc.importPunchItems(qa, { csv, from: 10 });
    expect(c.ok && [c.data.created.map((x) => x.row), c.data.next, c.data.total]).toEqual([[12, 13], undefined, 12]);
  });

  it('only someone who may raise punch items can import, and the first refusal stops the batch', async () => {
    const { svc, jira } = await mapleCourt();
    await svc.setActingRole(qa, { role: 'contractor' });
    const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    expect(!r.ok && r.error).toMatchObject({ code: 'FORBIDDEN_ROLE', message: 'Only QA raises punch items. Switch to QA.' });
    expect(jira.issues.size).toBe(0);
  });

  it('a room without a box, or a unit type without a plan, gets the room pin (no plan pin)', async () => {
    for (const opts of [{ boxes: false }, { plan: false }]) {
      const { svc, store } = await mapleCourt(opts);
      const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
      const sn = await store.getSnag(r.ok ? r.data.created[0].issueKey : '');
      expect(sn?.pinOnPlan).toBeUndefined();
      expect(sn?.pinX).toBe(0.5);
    }
    // Type B has no boxes and no plan: Kitchen still gets the room pin.
    const { svc, store } = await mapleCourt();
    const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    expect((await store.getSnag(r.ok ? r.data.created[1].issueKey : ''))).toMatchObject({ room: 'Kitchen', pinX: 0.5, pinY: 0.5 });
  });
});
