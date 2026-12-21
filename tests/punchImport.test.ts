// Punch items from a CSV go through the normal raise path: same role rule, scope map routing, frozen raw text, and
// the close gate. Pinned to the room's box on the plan when the type has one. Imported in batches of 5.
import { describe, expect, it } from 'vitest';
import { boxCenter } from '../src/core/property';
import { FLAT_TYPES } from '../src/core/layout';
import { demoPlanBoxes } from '../src/seed/demoPlan';
import { PropertySetup } from '../src/service/propertySetup';
import { makeService } from './helpers';
import { sha256Hex } from '../src/core/photo';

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
    expect(!r.ok && r.error).toMatchObject({ code: 'FORBIDDEN_ROLE', message: 'Only the site engineer raises punch items. Switch to Site engineer.' });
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

  it('running the same file again raises nothing twice: every row comes back as already added', async () => {
    const { svc, jira } = await mapleCourt();
    const first = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    const again = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    expect(jira.issues.size).toBe(3);
    expect(again.ok && again.data.created).toEqual([]);
    expect(again.ok && again.data.already).toEqual(first.ok ? first.data.created.map((c) => ({ row: c.row, issueKey: c.issueKey })) : []);
  });

  it('a batch that fails part way can be tried again: the rows it raised are not raised twice', async () => {
    const { svc, jira } = await mapleCourt();
    const create = jira.createIssues.bind(jira);
    let calls = 0;
    jira.createIssues = async (...a) => { if (++calls === 3) throw new Error('Jira timed out'); return create(...a); };
    const failed = await svc.importPunchItems(qa, { csv: rows(7), from: 0 });
    expect(!failed.ok && failed.error.code).toBe('INTERNAL');
    expect(jira.issues.size).toBe(2);
    const retry = await svc.importPunchItems(qa, { csv: rows(7), from: 0 });
    expect(retry.ok && retry.data.already?.map((c) => c.row)).toEqual([2, 3]);
    expect(retry.ok && retry.data.created.map((c) => c.row)).toEqual([4, 5, 6]);
    const rest = await svc.importPunchItems(qa, { csv: rows(7), from: 5 });
    expect(rest.ok && rest.data.created.map((c) => c.row)).toEqual([7, 8]);
    expect(jira.issues.size).toBe(7);
  });

  it('a row that reached Jira but failed to save is finished on retry with the same issue, not a new one', async () => {
    const { svc, store, jira } = await mapleCourt();
    const atomically = store.atomically.bind(store);
    let fails = 1;
    store.atomically = async (ops) => { if (fails-- > 0) throw new Error('storage busy'); return atomically(ops); };
    expect((await svc.importPunchItems(qa, { csv: THREE_ROWS })).ok).toBe(false);
    expect(jira.issues.size).toBe(1);
    const retry = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    expect(retry.ok && retry.data.created.map((c) => [c.row, c.issueKey])).toEqual([[2, 'HL-1'], [3, 'HL-2'], [4, 'HL-3']]);
    expect(jira.issues.size).toBe(3);
    expect(await store.getSnag('HL-1')).toMatchObject({ unitId: 'A-03-301', room: 'Bath' });
  });

  it('two calls for the same batch at once raise each row once', async () => {
    const { svc, jira } = await mapleCourt();
    const [a, b] = await Promise.all([svc.importPunchItems(qa, { csv: THREE_ROWS }), svc.importPunchItems(qa, { csv: THREE_ROWS })]);
    expect(jira.issues.size).toBe(3);
    const made = [a, b].flatMap((r) => (r.ok ? r.data.created.map((c) => c.row) : []));
    expect(made.sort()).toEqual([2, 3, 4]);
  });

  it('a row refused for its role is not held: after switching to the site engineer the same file raises it', async () => {
    const { svc, jira } = await mapleCourt();
    await svc.setActingRole(qa, { role: 'contractor' });
    expect((await svc.importPunchItems(qa, { csv: THREE_ROWS })).ok).toBe(false);
    await svc.setActingRole(qa, { role: 'qa' });
    const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    expect(r.ok && r.data.created.length).toBe(3);
    expect(jira.issues.size).toBe(3);
  });

  it('a row whose earlier try stopped without saving an issue is never guessed at: it is held with what to check', async () => {
    const { svc, store, jira } = await mapleCourt();
    const fileId = (await sha256Hex(new TextEncoder().encode(THREE_ROWS))).slice(0, 32);
    await store.putMeta(`import:${fileId}:3`, { at: '2026-12-01T00:00:00.000Z' });
    await store.putMeta(`import:${fileId}:4`, { at: '2099-01-01T00:00:00.000Z' });
    const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
    expect(r.ok && r.data.created.map((c) => c.row)).toEqual([2]);
    expect(r.ok && r.data.held).toEqual([
      { row: 3, reason: 'An earlier import stopped while adding this row. Check Jira for it before adding it by hand.' },
      { row: 4, reason: 'Being added by another import right now. Try again in a minute.' },
    ]);
    expect(jira.issues.size).toBe(1);
  });
});
