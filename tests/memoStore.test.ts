import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/service/memory';
import { memoStore } from '../src/service/memoStore';
import type { Store } from '../src/service/ports';

/** Counts the reads that reach the store under the cache. */
function counted() {
  const inner = new MemoryStore();
  const reads: string[] = [];
  const spy = new Proxy(inner, {
    get(t, p, r) {
      const v = Reflect.get(t, p, r);
      if (typeof v !== 'function' || typeof p !== 'string') return v;
      return (...a: unknown[]) => { if (/^(get|list|find)/.test(p)) reads.push(p); return v.apply(t, a); };
    },
  });
  return { inner, reads, store: memoStore(spy) };
}

describe('memoStore', () => {
  it('reads once per arguments, and each caller gets its own copy', async () => {
    const { store, reads } = counted();
    const [a, b] = await Promise.all([store.getSettings(), store.getSettings()]);
    (a as { projectKey?: string }).projectKey = 'CHANGED';
    expect((await store.getSettings()).projectKey).toBe('HL');
    expect(b.projectKey).toBe('HL');
    expect(reads).toEqual(['getSettings']);
  });

  it('a write forgets the reads it can change, and only those', async () => {
    const { store, reads } = counted();
    await store.getSettings();
    await store.getMeta('x');
    await store.putMeta('x', 1);
    expect(await store.getMeta('x')).toBe(1);
    await store.getSettings();
    expect(reads).toEqual(['getSettings', 'getMeta', 'getMeta']);
    // Units and work orders are listed by the settings' buildings: a settings write forgets them too.
    await store.listUnits();
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'XY' });
    await store.listUnits();
    expect(reads.filter((r) => r === 'listUnits')).toHaveLength(2);
    expect((await store.getSettings()).projectKey).toBe('XY');
  });

  it('a missing item is read again (another invocation may write it); another missing value is read once', async () => {
    const { store, inner, reads } = counted();
    expect(await store.getSnag('HL-1')).toBeUndefined();
    inner.snags.set('HL-1', { issueKey: 'HL-1' } as never);
    expect(await store.getSnag('HL-1')).toMatchObject({ issueKey: 'HL-1' });
    expect(reads).toEqual(['getSnag', 'getSnag']);
    await store.getPlan('HL-9');
    await store.getPlan('HL-9');
    expect(reads.filter((r) => r === 'getPlan')).toHaveLength(1);
  });

  it('a chain write forgets the item reads; secrets are never cached', async () => {
    const { store, reads } = counted();
    await store.listSnags();
    await store.atomically([{ kind: 'snag', value: { issueKey: 'HL-2' } as never }]);
    expect(await store.listSnags()).toHaveLength(1);
    await store.putSecret('k', 'v');
    await store.getSecret('k');
    await store.getSecret('k');
    expect(reads).toEqual(['listSnags', 'listSnags', 'getSecret', 'getSecret']);
  });

  it('a list answers the single reads of its items until a write', async () => {
    const { store, inner, reads } = counted();
    inner.snags.set('HL-1', { issueKey: 'HL-1', state: 'raised' } as never);
    await store.listSnags();
    expect(await store.getSnag('HL-1')).toMatchObject({ state: 'raised' });
    expect(reads).toEqual(['listSnags']);
    await store.putSnag({ issueKey: 'HL-1', state: 'closed' } as never);
    expect(await store.getSnag('HL-1')).toMatchObject({ state: 'closed' });
    expect(reads).toEqual(['listSnags', 'getSnag']);
  });

  it('fresh() forgets every cached read (a wait for another invocation)', async () => {
    const { store, inner, reads } = counted();
    await store.listSnags();
    inner.snags.set('HL-5', { issueKey: 'HL-5' } as never);
    expect(await store.listSnags()).toHaveLength(0);
    (store as Store).fresh?.();
    expect(await store.listSnags()).toHaveLength(1);
    expect(reads).toEqual(['listSnags', 'listSnags']);
  });
});
