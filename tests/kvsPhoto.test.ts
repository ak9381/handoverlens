// A KVS value holds at most 240 KiB; a WhatsApp photo can be about 3.6 MB. Large photos are stored in parts.
import { describe, expect, it, vi } from 'vitest';

const data = new Map<string, unknown>();
const secrets = new Map<string, unknown>();
vi.mock('@forge/kvs', () => ({
  kvs: {
    set: async (k: string, v: unknown, o?: { keyPolicy?: string }) => {
      if (o?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(k)) throw new Error('Key already exists');
      data.set(k, v);
    },
    get: async (k: string) => data.get(k),
    delete: async (k: string) => void data.delete(k),
    setSecret: async (k: string, v: unknown) => void secrets.set(k, v),
    getSecret: async (k: string) => secrets.get(k),
    // Pages of 3, newest key first, to show listMeta neither relies on the order nor stops at one page.
    query: () => {
      let prefix = '';
      let from = 0;
      const q = {
        where: (_p: string, c: { value: string }) => ((prefix = c.value), q),
        limit: () => q,
        cursor: (c: string) => ((from = Number(c)), q),
        getMany: async () => {
          const keys = [...data.keys()].filter((k) => k.startsWith(prefix)).sort().reverse();
          const page = keys.slice(from, from + 3);
          return { results: page.map((key) => ({ key, value: data.get(key) })), ...(from + 3 < keys.length ? { nextCursor: String(from + 3) } : {}) };
        },
      };
      return q;
    },
  },
  WhereConditions: { beginsWith: (value: string) => ({ condition: 'BEGINS_WITH', value }) },
}));

import { KvsStore } from '../src/forge/kvsStore';

describe('photo storage', () => {
  it('keeps small photos in one value and splits large ones into parts under 240 KiB', async () => {
    const store = new KvsStore();
    await store.putPhoto('HL-3/small', 'data:image/jpeg;base64,AAAA');
    expect(await store.getPhoto('HL-3/small')).toBe('data:image/jpeg;base64,AAAA');
    const big = `data:image/jpeg;base64,${'A'.repeat(4_800_000)}`;
    await store.putPhoto('HL-3/big', big);
    expect(await store.getPhoto('HL-3/big')).toBe(big);
    for (const v of data.values()) expect(String(v).length).toBeLessThanOrEqual(200_000);
    expect(await store.getPhoto('HL-3/none')).toBeUndefined();
    // A refused record's photo is removed with all its parts.
    const n = data.size;
    await store.deletePhoto('HL-3/big');
    expect(await store.getPhoto('HL-3/big')).toBeUndefined();
    expect(data.size).toBe(n - 1 - Math.ceil(big.length / 200_000));
    expect(await store.getPhoto('HL-3/small')).toBe('data:image/jpeg;base64,AAAA');
  });

  it('secrets go to the encrypted secret store, not plain storage', async () => {
    const store = new KvsStore();
    await store.putSecret('whatsapp', 'abc');
    expect(await store.getSecret('whatsapp')).toBe('abc');
    expect([...data.values()]).not.toContain('abc');
  });
});

describe('meta values', () => {
  it('claimMeta takes a free key once and never overwrites a taken one', async () => {
    const store = new KvsStore();
    expect(await store.claimMeta('import:f:2', { at: 'a' })).toBe(true);
    expect(await store.claimMeta('import:f:2', { at: 'b' })).toBe(false);
    expect(await store.getMeta('import:f:2')).toEqual({ at: 'a' });
    await store.deleteMeta('import:f:2');
    expect(await store.claimMeta('import:f:2', { at: 'c' })).toBe(true);
  });

  it('listMeta reads every page of a prefix, sorted by key', async () => {
    const store = new KvsStore();
    for (const k of ['activity:3', 'activity:1', 'activity:7', 'activity:2', 'activity:5', 'other:1']) await store.putMeta(k, k);
    expect((await store.listMeta('activity:')).map((r) => r.key)).toEqual(['activity:1', 'activity:2', 'activity:3', 'activity:5', 'activity:7']);
  });
});

// Every call reads the settings; the pinned Materials policy was most of that value, so it has its own key.
describe('settings and the Materials policy', () => {
  const policy = { pageId: 'p1', url: '', title: 'Materials policy', version: 3, policy: { supply: [] }, by: 'meera', at: '2026-12-15' } as never;
  it('moves a policy stored inside an older settings value to its own key, once, on read', async () => {
    data.clear();
    data.set('settings', { demoMode: true, projectKey: 'HL', materialsPolicy: policy });
    const store = new KvsStore();
    expect(await store.getMaterialsPolicy()).toEqual(policy);
    expect(await store.getSettings()).toEqual({ demoMode: true, projectKey: 'HL' });
    expect(data.get('settings')).toEqual({ demoMode: true, projectKey: 'HL' });
    expect(await store.getMaterialsPolicy()).toEqual(policy);
  });
  it('a settings write without the key keeps the policy; with the key set or cleared it changes', async () => {
    data.clear();
    const store = new KvsStore();
    await store.putSettings({ demoMode: true, projectKey: 'HL', materialsPolicy: policy } as never);
    expect(data.get('settings')).toEqual({ demoMode: true, projectKey: 'HL' });
    await store.putSettings({ ...(await store.getSettings()), spaceKey: 'DD' });
    expect(await store.getMaterialsPolicy()).toEqual(policy);
    await store.putSettings({ ...(await store.getSettings()), materialsPolicy: undefined });
    expect(await store.getMaterialsPolicy()).toBeUndefined();
  });
});
