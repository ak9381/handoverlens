// Sends that wait for signal, as the Android app's Outbox does: a crew step or a walk raise is kept in this browser
// (IndexedDB) until the server has answered it, and sent again on the next page load and when the phone is back
// online. Each send carries its own id (clientId), which the server records once, so sending again is safe.
import { useEffect, useRef, useState } from 'react';
import type { Result } from '@app/core/types';
import { call } from './api';

export type Pending = { id: string; scope: string; name: string; payload: Record<string, unknown>; label: string; at: number };
export type Box = { all(): Promise<Pending[]>; put(p: Pending): Promise<void>; del(id: string): Promise<void> };
export type Send = (name: string, payload: Record<string, unknown>) => Promise<Result<unknown>>;

/** A send's id: 32 lower-case letters and digits, as the server checks it (and as the phone's block id). */
export const newSendId = () => (crypto.randomUUID?.() ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`).replace(/[^a-z0-9]/g, '').slice(0, 32).padEnd(8, '0');

/** No answer worth keeping: the call never arrived, the server failed, or the first send is still being saved. */
export const retryable = (r: Result<unknown>) => !r.ok && (r.error.code === 'INTERNAL' || r.error.code === 'UNAVAILABLE' || r.error.code === 'CONFLICT');

/** The quiet line under the screen: empty when nothing waits. */
export const waitingLine = (n: number) => (n > 0 ? `Waiting for signal, ${n} to send` : '');

/**
 * Sends what waits, oldest first. A send that needs to go again stops the run (the signal is gone: the rest waits too);
 * every other answer, yes or a refusal, takes the send out and is handed to onDone. Returns how many still wait.
 */
export async function flush(box: Box, send: Send, onDone?: (p: Pending, r: Result<unknown>) => void): Promise<number> {
  const all = (await box.all()).sort((a, b) => a.at - b.at);
  for (let i = 0; i < all.length; i++) {
    const r = await send(all[i].name, all[i].payload).catch((e): Result<unknown> => ({ ok: false, error: { code: 'INTERNAL', message: String(e) } }));
    if (retryable(r)) return all.length - i;
    await box.del(all[i].id);
    onDone?.(all[i], r);
  }
  return 0;
}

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

// ---------- the page's side: send now or keep, and a hook for the waiting line ----------
const listeners = new Set<() => void>();
const doneListeners = new Set<(p: Pending, r: Result<unknown>) => void>();
const changed = () => listeners.forEach((f) => f());
let flushing: Promise<number> | null = null;

/** Sends everything waiting once (one run at a time). */
export function flushNow(): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(-1);
  flushing ??= flush(browserBox, (n, p) => call(n, p), (p, r) => doneListeners.forEach((f) => f(p, r))).finally(() => {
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
  const p: Pending = { id: payload.clientId, scope, name, payload, label, at: Date.now() };
  await browserBox.put(p);
  changed();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kept: true };
  const r = await call<T>(name, payload);
  if (retryable(r)) return { kept: true };
  await browserBox.del(p.id);
  changed();
  return { kept: false, r };
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void flushNow());

/**
 * The sends waiting in this scope (a scope prefix: "walk", "portal:DCP-1"), sent again on the first use in a page load
 * and on the online event. onSent: one of them was answered (a refresh may be due).
 */
export function useOutbox(scope: string, onSent?: (p: Pending, r: Result<unknown>) => void): Pending[] {
  const [items, setItems] = useState<Pending[]>([]);
  const sent = useRef(onSent);
  sent.current = onSent;
  useEffect(() => {
    let live = true;
    const read = () => void browserBox.all().then((all) => live && setItems(all.filter((p) => p.scope.startsWith(scope)).sort((a, b) => a.at - b.at)));
    const done = (p: Pending, r: Result<unknown>) => { if (p.scope.startsWith(scope)) sent.current?.(p, r); };
    listeners.add(read);
    doneListeners.add(done);
    read();
    void flushNow();
    return () => {
      live = false;
      listeners.delete(read);
      doneListeners.delete(done);
    };
  }, [scope]);
  return items;
}
