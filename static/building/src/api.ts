// One call surface for the UI. Inside Jira it uses the Forge bridge; on localhost it runs the real
// service code in the browser with in-memory adapters (mock mode, for development and screenshots).
import type { Result } from '@app/core/types';
import { vpTabPath } from './vpMath';

export const isForge = typeof window !== 'undefined' && window.self !== window.top && !new URLSearchParams(location.search).has('mock');

// Mock mode only: ?theme=dark or ?theme=light sets the colour mode the CSS fallbacks key off, so dark can be checked
// without Jira. Inside Jira, view.theme.enable() below sets it and the --ds-* tokens win.
if (typeof document !== 'undefined' && !isForge) {
  const theme = new URLSearchParams(location.search).get('theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.colorMode = theme;
}

type Mock = { call: (name: string, payload: any) => Promise<any> };
let mockPromise: Promise<Mock> | null = null;

async function mock(): Promise<Mock> {
  if (!mockPromise) mockPromise = import('./mock').then((m) => m.createMock());
  return mockPromise;
}

export async function call<T = any>(name: string, payload: any = {}): Promise<Result<T>> {
  try {
    if (isForge) {
      const { invoke } = await import('@forge/bridge');
      return (await invoke(name, payload)) as Result<T>;
    }
    return (await (await mock()).call(name, payload)) as Result<T>;
  } catch (e) {
    return { ok: false, error: { code: 'INTERNAL', message: e instanceof Error ? e.message : String(e) } };
  }
}

export type ModuleKind = 'building' | 'panel' | 'admin' | 'portal' | 'gadget';

export async function moduleContext(): Promise<{ kind: ModuleKind; issueKey?: string; siteUrl?: string }> {
  if (isForge) {
    const { view } = await import('@forge/bridge');
    const ctx: any = await view.getContext();
    try {
      await view.theme.enable();
    } catch {
      /* theme optional */
    }
    // The VP tab opened from the gadget arrives as ?tab=vp on the host page; the dashboard reads the tab from this frame.
    const hostTab = new URLSearchParams(String(ctx?.extension?.location ?? '').split('?')[1] ?? '').get('tab');
    if (hostTab && !new URLSearchParams(location.search).has('tab')) history.replaceState(history.state, '', `${location.pathname}${location.search ? `${location.search}&` : '?'}tab=${encodeURIComponent(hostTab)}`);
    const key: string = ctx?.moduleKey ?? '';
    const issueKey = ctx?.extension?.issue?.key;
    return { kind: key === 'hl-chain' || key === 'hl-context' ? 'panel' : key === 'hl-admin' ? 'admin' : key === 'hl-portal-step' ? 'portal' : key === 'hl-vp-gadget' ? 'gadget' : 'building', issueKey, siteUrl: ctx?.siteUrl };
  }
  const q = new URLSearchParams(location.search);
  const v = q.get('view');
  return { kind: v === 'panel' ? 'panel' : v === 'admin' ? 'admin' : v === 'portal' ? 'portal' : v === 'gadget' ? 'gadget' : 'building', issueKey: q.get('issue') ?? undefined };
}

/** Opens the SmartSnagFix Rovo agent in Jira; in mock mode the UI shows a simulated agent reply instead. */
export async function askAgent(prompt: string): Promise<'opened' | 'mock' | 'unavailable'> {
  // Mock: ?rovo=off plays a site with Rovo off.
  if (!isForge) return new URLSearchParams(location.search).get('rovo') === 'off' ? 'unavailable' : 'mock';
  try {
    const { rovo } = await import('@forge/bridge');
    if (!(await rovo.isEnabled())) return 'unavailable';
    await rovo.open({ type: 'forge', agentName: 'SmartSnagFix', agentKey: 'hl-agent', prompt });
    return 'opened';
  } catch {
    return 'unavailable';
  }
}

/** The VP tab of the SmartSnagFix page (the gadget's Ask when Rovo is off). Mock: the same preview on the VP tab. */
export async function openVpTab() {
  if (!isForge) {
    const q = new URLSearchParams(location.search);
    for (const k of ['view', 'rovo', 'issue']) q.delete(k);
    q.set('tab', 'vp');
    location.search = q.toString().replace(/=(&|$)/g, '$1');
    return;
  }
  const { router, view } = await import('@forge/bridge');
  const path = vpTabPath(((await view.getContext()) as { localId?: string })?.localId);
  if (path) await router.open(path);
}

export async function openIssue(issueKey: string, siteUrl?: string) {
  if (isForge) {
    const { router } = await import('@forge/bridge');
    await router.open(`/browse/${issueKey}`);
  } else if (siteUrl) window.open(`${siteUrl}/browse/${issueKey}`, '_blank');
}

/**
 * Builds or resets the demo's punch items in batches of 5, so no single call hits Forge's 25-second limit.
 * Calls onProgress with (done, total) after each batch. Returns an error message, or null when finished.
 */
/** addFrom: setup added seed items past this index; build only those, so the items already here keep their state. */
export async function resetDemoInBatches(onProgress?: (done: number, total: number) => void, addFrom?: number): Promise<string | null> {
  let from = addFrom ?? 0;
  for (let guard = 0; guard < 10; guard++) {
    const r = await call<{ reset: number; next?: number; total?: number }>('resetDemo', { from, count: 5, ...(addFrom !== undefined ? { add: true } : {}) });
    if (!r.ok) return r.error.message;
    const total = r.data.total ?? 27;
    onProgress?.(Math.min(total, (r.data.next ?? total)), total);
    if (r.data.next === undefined) return null;
    from = r.data.next;
  }
  return 'Reset did not finish. Press it again.';
}

/** Forgets the own property (its Jira issues stay) and loads the demo again on the same HL issues. Returns an error or null. */
export async function bringDemoBack(propertyName: string): Promise<string | null> {
  const c = await call('clearProperty', { confirmName: propertyName });
  if (!c.ok) return c.error.message;
  const r = await call<{ chainsPending?: boolean; addFrom?: number; steps?: { ok: boolean; label: string; detail: string }[] }>('setupDemoDev', { deferChains: true });
  if (!r.ok) return r.error.message;
  const bad = r.data.steps?.find((x) => !x.ok && x.label === 'Demo data');
  if (bad) return bad.detail;
  return r.data.chainsPending ? resetDemoInBatches(undefined, r.data.addFrom) : null;
}
