// A read cache for one invocation (one resolver call, action, trigger or job): Forge bills KVS reads by size, and one
// call reads the same settings, work orders and items many times. A write forgets every cached read it can change.
import type { Store } from './ports';

/** What each cached read depends on. A read not listed here is never cached (secrets among them). */
const READS: Record<string, string[]> = {
  getSettings: ['settings'], getMaterialsPolicy: ['settings'],
  getPersona: ['persona'],
  getSnag: ['chain'], listSnags: ['chain'], getRca: ['chain'], getPlan: ['chain'], listRecords: ['chain'], findRecordByPhotoSha: ['chain'], getPayer: ['chain'], listAudit: ['chain'],
  getProcedureCache: ['proc'], listProcedureCache: ['proc'],
  // The Forge store lists units and work orders by the buildings in the settings.
  getUnit: ['units'], listUnits: ['units', 'settings'], listWorkOrders: ['wos', 'settings'],
  getMuster: ['muster'], listMusters: ['muster'],
  getRunningBill: ['bills'], listRunningBills: ['bills'],
  getBillPart: ['parts'], listBillParts: ['parts'],
  // A bill snapshot is stored as a photo value in the Forge store.
  getBillSnapshot: ['photo'], getPhoto: ['photo'],
  getMeta: ['meta'], listMeta: ['meta'],
  getLegal: ['legal'],
};
/** A list read also answers the single reads of what it listed (the same values, from the same store). */
const PRIMES: Record<string, [string, string]> = { listSnags: ['getSnag', 'issueKey'], listUnits: ['getUnit', 'unitId'], listBillParts: ['getBillPart', 'issueKey'] };
/** What each write changes. A write not listed here forgets everything. */
const WRITES: Record<string, string[]> = {
  putSettings: ['settings'],
  setPersona: ['persona'],
  putSnag: ['chain'], putRca: ['chain'], putPlan: ['chain'], putRecord: ['chain'], putPayer: ['chain'], addAudit: ['chain'], atomically: ['chain'], clearChain: ['chain'], removeSnag: ['chain'],
  putProcedureCache: ['proc'],
  putUnits: ['units'], deleteUnits: ['units'],
  putWorkOrders: ['wos'], deleteWorkOrders: ['wos'],
  putMuster: ['muster'], deleteMuster: ['muster'],
  putRunningBill: ['bills'],
  putBillPart: ['parts'], deleteBillPart: ['parts'],
  putBillSnapshot: ['photo'], putPhoto: ['photo'], deletePhoto: ['photo'],
  putMeta: ['meta'], claimMeta: ['meta'], deleteMeta: ['meta'],
  putSecret: [],
  putLegal: ['legal'],
};

/**
 * Wraps a store for one invocation. Reads are shared (the same call with the same arguments reads once) and every
 * caller gets its own copy. A missing item (getSnag) is never cached, so a wait for another invocation's write sees it.
 * Create one per invocation: the cache never sees writes made elsewhere.
 */
export function memoStore<S extends Store>(store: S): S {
  const cache = new Map<string, { deps: string[]; value: Promise<unknown> }>();
  const forget = (changed?: string[]) => {
    for (const [k, e] of cache) if (!changed || e.deps.some((d) => changed.includes(d))) cache.delete(k);
  };
  return new Proxy(store, {
    get(target, prop, recv) {
      if (prop === 'fresh') return () => forget();
      const fn = Reflect.get(target, prop, recv);
      if (typeof fn !== 'function' || typeof prop !== 'string') return fn;
      const deps = READS[prop];
      if (deps) {
        return async (...args: unknown[]) => {
          const key = `${prop}\u0000${JSON.stringify(args)}`;
          let hit = cache.get(key);
          if (!hit) {
            hit = { deps, value: fn.apply(target, args) };
            cache.set(key, hit);
            hit.value.then(
              (v) => {
                // A missing item is read again: a capture run waits for the other run's item to appear (ingestCapture).
                if ((v === undefined || v === null) && prop === 'getSnag') return void cache.delete(key);
                const prime = PRIMES[prop];
                // Only while this list is still current (no write since it started).
                if (prime && cache.get(key) === hit && Array.isArray(v)) {
                  for (const x of v as Record<string, unknown>[]) {
                    const one = `${prime[0]}\u0000${JSON.stringify([x[prime[1]]])}`;
                    if (!cache.has(one)) cache.set(one, { deps, value: Promise.resolve(x) });
                  }
                }
              },
              () => cache.delete(key),
            );
          }
          const v = await hit.value;
          return v === undefined || v === null || typeof v !== 'object' ? v : structuredClone(v);
        };
      }
      const changes = Object.prototype.hasOwnProperty.call(WRITES, prop) ? WRITES[prop] : undefined;
      return async (...args: unknown[]) => {
        // Forgotten before and after: a read that starts while the write runs is not kept past it.
        forget(changes);
        try {
          return await fn.apply(target, args);
        } finally {
          forget(changes);
        }
      };
    },
  });
}
