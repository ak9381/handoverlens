// One name per thing: people read "Unit 1204" (never the stored id A-12-1204) and one name per trade ("HVAC").
import { describe, expect, it } from 'vitest';
import { unitWords } from '../src/core/property';
import { TRADE_NAMES, tradeName } from '../src/core/scope';
import { WORK_ORDERS } from '../src/seed/demodev';
import { STARTER_PROCEDURES } from '../src/seed/starter';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };

describe('unit words', () => {
  it('a stored id reads as "Unit 1204"; several buildings add the building; a common area keeps its name', () => {
    expect(unitWords(undefined, 'A-12-1204')).toBe('Unit 1204');
    expect(unitWords({ flat: '1204', tower: 'A', typeId: 'B' }, 'A-12-1204')).toBe('Unit 1204');
    expect(unitWords({ flat: '304', tower: 'B', typeId: 't1' }, 'B-03-304', { kind: 'building', buildings: [{ id: 'A', name: 'Tower A' }, { id: 'B', name: 'Tower B' }] } as never)).toBe('Tower B · Unit 304');
    expect(unitWords({ flat: 'Common areas', tower: 'A', typeId: 'common' }, 'A-00-common')).toBe('Common areas');
    expect(unitWords(undefined, 'A-00-common')).toBe('A-00-common');
  });
  it('Jira titles, the chain Rovo reads, and the handover record name the unit in words', async () => {
    const m = makeService();
    await m.svc.seedDemo(admin, {});
    const titles = [...m.jira.issues.values()].map((i) => i.summary);
    expect(titles.some((t) => t.startsWith('[Unit 1204 · Master bath]'))).toBe(true);
    expect(titles.filter((t) => /[A-Z]-\d{2}-\d{3,4}/.test(t))).toEqual([]);
    const chain = await m.svc.getSnagChain(admin, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.unitLabel).toBe('Unit 1204');
    expect(chain.ok && chain.data.snag.unitId).toBe('A-12-1204');
  });
});

describe('trade names', () => {
  it('one name per trade: HVAC, never Mechanical; the plumbing work order is Plumbing, its scope may say more', () => {
    expect(tradeName('mechanical')).toBe('HVAC');
    for (const w of WORK_ORDERS) expect(w.trade).toBe(TRADE_NAMES[w.discipline]);
    expect(WORK_ORDERS.find((w) => w.woId === 'WO-113')?.scope).toBe('Plumbing and waterproofing repairs');
    expect(STARTER_PROCEDURES.flatMap((p) => p.steps.map((s) => s.trade))).not.toContain('Mechanical');
  });
});
