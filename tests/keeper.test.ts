// The procedure keeper's rules: proven, needs review (3 comebacks on one step), unused; the comment names the keys.
import { describe, expect, it } from 'vitest';
import { keeperVerdict, KEEPER_STATE } from '../src/core/keeper';

const base = { procedureId: 'MS-WP-03', version: 8, items: 14, done: 4, groups: [], pendingChange: false };

describe('keeperVerdict', () => {
  it('a used procedure with no common failure is proven, with no comment', () => {
    expect(keeperVerdict(base)).toMatchObject({ status: 'proven', comment: null, property: { failingSteps: [], checkedVersion: 8 } });
  });
  it('three comebacks on one step make it need review, and the comment names the step and keys', () => {
    const v = keeperVerdict({ ...base, groups: [{ stepNo: 8, stepName: 'Lay the mortar bed', common: true, keys: ['HL-61', 'HL-62', 'HL-63'] }, { stepNo: 3, stepName: 'Open up', common: false, keys: ['HL-70'] }], pendingChange: true });
    expect(v.status).toBe('review');
    expect(v.comment).toBe('Step 8 Lay the mortar bed failed on HL-61, HL-62, HL-63: 3 comebacks in 90 days, the rule is 3. A change is proposed and waits on the approver in SmartSnagFix.');
    expect(v.property.failingSteps).toEqual([8]);
  });
  it('an unused procedure is left alone', () => {
    expect(keeperVerdict({ ...base, items: 0, done: 0 }).status).toBe('unused');
  });
  it('lozenge names fit Confluence content states and carry no dashes', () => {
    for (const s of Object.values(KEEPER_STATE)) expect(s.name.length).toBeLessThanOrEqual(20), expect(s.name).not.toMatch(/[–—]/);
  });
});

import { makeService } from './helpers';

describe('keepProcedures', () => {
  it('marks MS-WP-03 Needs review from the demo comebacks, comments once, and records the verdict', async () => {
    const m = makeService();
    const me = { accountId: 'akash' };
    await m.svc.seedDemo(me, {});
    const r = await m.svc.keepProceduresNow(me);
    expect(r.ok && r.data.review).toContain('MS-WP-03');
    const wp = (await m.store.listProcedureCache()).find((p) => p.procedureId === 'MS-WP-03')!;
    expect(m.confluence.states.get(wp.pageId)).toEqual({ name: 'Needs review', color: '#B3261E' });
    expect(m.confluence.comments.filter((c) => c.pageId === wp.pageId)).toHaveLength(1);
    expect(m.confluence.comments[0].text).toMatch(/^Step \d+ .* failed on HL-\d+/);
    await m.svc.keepProceduresNow(me);
    expect(m.confluence.comments.filter((c) => c.pageId === wp.pageId)).toHaveLength(1);
    expect((await m.confluence.getPageProperty<{ status: string }>(wp.pageId, 'smartsnagfix-keeper'))?.value.status).toBe('review');
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect(await m.svc.keepProceduresNow(me)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  });
});

describe('keeper drift', () => {
  it('a procedure page saved in Confluence outside the approval is marked Edited, unapproved, and says so once', async () => {
    const m = makeService();
    const me = { accountId: 'akash' };
    await m.svc.seedDemo(me, {});
    await m.svc.keepProceduresNow(me);
    const el = (await m.store.listProcedureCache()).find((p) => p.procedureId === 'MS-EL-02')!;
    const page = (await m.confluence.getPage(el.pageId))!;
    await m.confluence.updatePage(el.pageId, page.title, page.body + '<p>tweak</p>', 'someone');
    const r = await m.svc.keepProceduresNow(me);
    expect(r.ok && r.data.review).toContain('MS-EL-02');
    expect(m.confluence.states.get(el.pageId)).toEqual({ name: 'Edited, unapproved', color: '#8F6207' });
    expect(m.confluence.comments.filter((c) => c.pageId === el.pageId).map((c) => c.text)).toEqual([expect.stringMatching(/^Version \d+ was saved in Confluence by .+ outside the approval in SmartSnagFix\./)]);
  });
});
