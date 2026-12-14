// Reset rewrites each seeded item with 20 to 30 audit rows: clearing them one call each would eat Forge's 25 s.
import { describe, expect, it, vi } from 'vitest';

const txs: { key: string; entityName?: string }[][] = [];
const single: string[] = [];
vi.mock('@forge/kvs', () => ({
  kvs: {
    entity: (name: string) => ({ delete: async (k: string) => void single.push(`${name}:${k}`) }),
    transact: () => {
      const ops: { key: string; entityName?: string }[] = [];
      const tx = {
        delete: (key: string, e?: { entityName: string }) => (ops.push({ key, entityName: e?.entityName }), tx),
        execute: async () => void txs.push(ops),
      };
      return tx;
    },
  },
  WhereConditions: {},
}));

import { KvsStore } from '../src/forge/kvsStore';

describe('clearing a chain', () => {
  it('deletes its records and audit rows in transactions of at most 25, not one call per row', async () => {
    const store = new KvsStore();
    store.listRecords = async () => Array.from({ length: 10 }, (_, i) => ({ key: `HL-1#${i}#1` }) as never);
    store.listAudit = async () => Array.from({ length: 30 }, (_, i) => ({ key: `HL-1#t${i}#seed` }) as never);
    await store.clearChain('HL-1');
    expect(txs.every((t) => t.length <= 25)).toBe(true);
    expect(txs.flat()).toHaveLength(40);
    expect(txs.flat().filter((o) => o.entityName === 'audit')).toHaveLength(30);
    expect(txs.flat().filter((o) => o.entityName === 'stage_record')).toHaveLength(10);
    expect(single.filter((k) => k.startsWith('audit:') || k.startsWith('stage_record:'))).toEqual([]);
  });
});
