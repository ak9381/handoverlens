// A KVS value holds at most 240 KiB; a WhatsApp photo can be about 3.6 MB. Large photos are stored in parts.
import { describe, expect, it, vi } from 'vitest';

const data = new Map<string, unknown>();
const secrets = new Map<string, unknown>();
vi.mock('@forge/kvs', () => ({
  kvs: {
    set: async (k: string, v: unknown) => void data.set(k, v),
    get: async (k: string) => data.get(k),
    delete: async (k: string) => void data.delete(k),
    setSecret: async (k: string, v: unknown) => void secrets.set(k, v),
    getSecret: async (k: string) => secrets.get(k),
  },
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
