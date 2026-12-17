// Sends that wait for signal, as the Android app's Outbox does: a crew step or a walk raise is kept in this browser
// (IndexedDB) until the server has answered it, and sent again on the next page load and when the phone is back
// online. Each send carries its own id (clientId), which the server records once, so sending again is safe.
import { useEffect, useRef, useState } from 'react';
import type { Result } from '@app/core/types';
import { call, isForge } from './api';
import { backoffMs, flush, retryable, sendable, type Box, type Pending } from './phoneMath';

export type { Pending, Box } from './phoneMath';
export { keptWords, newSendId, stoppedLine, waitingLine } from './phoneMath';
/** False only when the device says it is offline. */
export const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

// ---------- the browser's box: IndexedDB, one object store keyed by the send id ----------
const DB = 'ssf-outbox';
function db(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('sends', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then((d) => new Promise((resolve) => {
    if (!d) return resolve(undefined);
    const tx = d.transaction('sends', mode);
    const req = f(tx.objectStore('sends'));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => resolve(undefined);
  }));
}
// shortcut: with no IndexedDB (a private window that blocks it), sends wait in memory for this page only.
const memory = new Map<string, Pending>();
export const browserBox: Box = {
  all: async () => (await run<Pending[]>('readonly', (s) => s.getAll())) ?? [...memory.values()],
  put: async (p) => { memory.set(p.id, p); await run('readwrite', (s) => void s.put(p)); },
  del: async (id) => { memory.delete(id); await run('readwrite', (s) => void s.delete(id)); },
};

/** Whose sends this page may see and send: the signed-in account (Forge's context), or the preview's person. */
let me: Promise<string> | null = null;
const account = () => (me ??= (async () => {
  if (!isForge) return new URLSearchParams(location.search).get('as') ?? 'local-demo-user';
  const { view } = await import('@forge/bridge');
  return String(((await view.getContext()) as { accountId?: string }).accountId ?? '');
})());
/** The scopes of the screens open now (each mounted useOutbox), with how many hold each. */
const open = new Map<string, number>();
/** The box as this page may send it: this account's sends, for a screen open now. Never another person's or request's. */
const mine: Box = { all: async () => { const a = await account(); const o = new Set(open.keys()); return (await browserBox.all()).filter((p) => sendable(p, a, o)); }, put: (p) => browserBox.put(p), del: (id) => browserBox.del(id) };

// ---------- the page's side: send now or keep, and a hook for the waiting line ----------
const listeners = new Set<() => void>();
const doneListeners = new Set<(p: Pending, r: Result<unknown>) => void>();
const changed = () => listeners.forEach((f) => f());
let flushing: Promise<number> | null = null;
let woke = false;

/**
 * Sends everything due once (one run at a time), then wakes for the next send's backoff. wake: the page opened, the
 * phone is back online, or Try again: stopped sends go again.
 */
let timer: ReturnType<typeof setTimeout> | undefined;
export function flushNow(wake = false): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(-1);
  if (wake && flushing) return flushing.then(() => flushNow(true));
  flushing ??= flush(mine, (n, p) => call(n, p), Date.now(), (p, r) => doneListeners.forEach((f) => f(p, r)), wake).then((x) => {
    clearTimeout(timer);
    if (x.nextAt !== undefined) timer = setTimeout(() => void flushNow(), Math.max(500, x.nextAt - Date.now()));
    return x.left;
  }).finally(() => {
    flushing = null;
    changed();
  });
  return flushing;
}

/**
 * Sends now when there is signal; otherwise, or when the answer never came, keeps it to send later. The send is kept
 * before it goes, so a page closed mid-send still has it. kept: the screen says it waits instead of showing an answer.
 */
export async function sendOrKeep<T>(scope: string, name: string, payload: Record<string, unknown> & { clientId: string }, label: string): Promise<{ kept: true } | { kept: false; r: Result<T> }> {
  const p: Pending = { id: payload.clientId, account: await account(), scope, name, payload, label, at: Date.now() };
  await browserBox.put(p);
  changed();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kept: true };
  const r = await call<T>(name, payload);
  if (retryable(r)) {
    // The first of MAX_TRIES sends: the rest go on their backoff.
    await browserBox.put({ ...p, tries: 1, nextAt: Date.now() + backoffMs(1) });
    changed();
    clearTimeout(timer);
    timer = setTimeout(() => void flushNow(), backoffMs(1));
    return { kept: true };
  }
  await browserBox.del(p.id);
  changed();
  return { kept: false, r };
}

if (typeof window !== 'undefined') {
  // Steps an older page kept under the bare "portal:" scope (it could not tell the request in Jira's portal) cannot be
  // matched to their page any more: they are dropped quietly, and the server refuses such a send too (no request).
  void browserBox.all().then((all) => Promise.all(all.filter((p) => p.scope === 'portal:').map((p) => browserBox.del(p.id)))).catch(() => undefined);
  window.addEventListener('online', () => void flushNow(true));
  // The line says signal or retry as the device goes on and off line.
  window.addEventListener('offline', changed);
}

/**
 * The sends waiting in this exact scope ("walk-plan", "portal:DCP-1"), sent again on the first use in a page load
 * and on the online event. onSent: one of them was answered (a refresh may be due).
 */
export function useOutbox(scope: string, onSent?: (p: Pending, r: Result<unknown>) => void): Pending[] {
  const [items, setItems] = useState<Pending[]>([]);
  const sent = useRef(onSent);
  sent.current = onSent;
  useEffect(() => {
    let live = true;
    open.set(scope, (open.get(scope) ?? 0) + 1);
    const read = () => void mine.all().then((all) => live && setItems(all.filter((p) => p.scope === scope).sort((a, b) => a.at - b.at)));
    const done = (p: Pending, r: Result<unknown>) => { if (p.scope === scope) sent.current?.(p, r); };
    listeners.add(read);
    doneListeners.add(done);
    read();
    // The first screen of a page load wakes stopped sends; later screens do not.
    void flushNow(!woke);
    woke = true;
    return () => {
      live = false;
      const n = (open.get(scope) ?? 1) - 1;
      if (n > 0) open.set(scope, n);
      else open.delete(scope);
      listeners.delete(read);
      doneListeners.delete(done);
    };
  }, [scope]);
  return items;
}
