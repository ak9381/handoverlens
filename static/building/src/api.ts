// One call surface for the UI. Inside Jira it uses the Forge bridge; on localhost it runs the real
// service code in the browser with in-memory adapters (mock mode, for development and screenshots).
import { useEffect, useRef } from 'react';
import type { Result } from '@app/core/types';
import { vpTabPath } from './vpMath';
import { bringBack, loadDemo, resetInBatches, setupInParts } from './demoLoad';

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

/** The calls that only read (the mock saves its store after every other call). */
export const READS = new Set(['graphStatus', 'propertySummary', 'whoami', 'getPlanView', 'getUnit', 'getSnagChain', 'getPhoto', 'explainBlock', 'findProcedure', 'getProcedure', 'getSetup', 'tenantView', 'contractorQueue', 'getDashboard', 'billStatement', 'contractorScorecard', 'getRates', 'getLayoutDraft', 'getPlanImage', 'doorCodes', 'whatsappSetup', 'musterToday', 'runningBills', 'runningBillSheet', 'getRoomScan', 'getRoomScanModel', 'getRoomScanLayout', 'getMaterials', 'getMaterialsPolicy', 'getStock', 'explainMaterials', 'nearbyContractors', 'readPropertyBook', 'checkPropertyBook', 'agentActivity', 'residentBrief', 'getProcedureChanges', 'getItemTrail', 'getItemThread', 'getItemReplay', 'portalReplay', 'getVpSummary', 'searchJql', 'waitingFor', 'getUnitItems']);

/** Reads by name too, for the ones the mock still saves after (a save that writes nothing is harmless there). */
const isRead = (name: string) => READS.has(name) || /^(get|list|read|find|search|explain|check|suggest)[A-Z]|(View|Status|Options|Summary)$/.test(name);

export async function call<T = any>(name: string, payload: any = {}): Promise<Result<T>> {
  // The button that was pressed shows it is working at once, while the call runs (a write takes seconds on a site).
  const btn = isRead(name) ? null : pressedButton();
  btn?.setAttribute('data-pending', '');
  try {
    const r = isForge ? ((await (await import('@forge/bridge')).invoke(name, payload)) as Result<T>) : ((await (await mock()).call(name, payload)) as Result<T>);
    return r?.ok ? afterCall(name, payload, r) : r;
  } catch (e) {
    return { ok: false, error: { code: 'INTERNAL', message: e instanceof Error ? e.message : String(e) } };
  } finally {
    btn?.removeAttribute('data-pending');
  }
}

// ---------- the button a call came from ----------
let pressed: { el: HTMLButtonElement; at: number } | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.('button');
    pressed = el ? { el, at: performance.now() } : null;
  }, true);
}
/** The button clicked in the last moment (a call starts in the click's own handler, before any wait). */
const pressedButton = () => (pressed && performance.now() - pressed.at < 100 && pressed.el.isConnected ? pressed.el : null);

// ---------- reads after a write ----------
// Forge storage lists punch items through its indexes, which trail a write by a second or more: a list read right
// after a write can still show an item as it was (live 15 Dec: HL-37 stayed in "Waiting on you" after its close, a
// raised item had no pin). So every list screen reads again a few times after this page writes (useAfterWrite), and
// a waiting row the write just answered leaves the dashboard at once, until the server stops listing it too.
export const WROTE_EVENT = 'hl-wrote';
const NOT_ITEM_WRITES = new Set(['setActingRole', 'setPersonaView', 'uploadPhoto', 'previewWait', 'requestClose']);
const ANSWERS: Record<string, (p: { seq?: number }) => RegExp> = {
  signAndClose: () => /^Sign and close$/,
  triageSnag: () => /^Triage /,
  reviewPlan: () => /^Approve the fix plan$/,
  reviewRca: () => /^Confirm the root cause$/,
  reviewPayer: () => /^Confirm who pays$/,
  reviewClaim: (p) => new RegExp(`^Check the claim on step ${Number(p.seq)}$`),
  witnessStage: (p) => new RegExp(`^Witness stage ${Number(p.seq)}:`),
  confirmCrew: (p) => new RegExp(`^Confirm the crew on step ${Number(p.seq)}$`),
};
const ANSWER_MS = 60_000;
let answered: { issueKey: string; what: RegExp; until: number }[] = [];
/** The reads again after a write, in ms: past the index's usual trail, and once more for a slow one. */
export const AFTER_WRITE_MS = [1500, 5000];

function afterCall<T>(name: string, payload: any, r: Result<T> & { ok: true }): Result<T> {
  if (name === 'getDashboard') {
    const d = r.data as { approvals?: { issueKey: string; what: string }[] };
    const now = Date.now();
    // An answer the server shows too (its row is gone) needs no hiding any more.
    answered = answered.filter((a) => a.until > now && d.approvals?.some((x) => x.issueKey === a.issueKey && a.what.test(x.what)));
    if (answered.length && d.approvals) return { ...r, data: { ...d, approvals: d.approvals.filter((x) => !answered.some((a) => a.issueKey === x.issueKey && a.what.test(x.what))) } as T };
    return r;
  }
  if (isRead(name) || NOT_ITEM_WRITES.has(name)) return r;
  const issueKey = payload?.issueKey;
  if (issueKey && ANSWERS[name]) answered.push({ issueKey, what: ANSWERS[name](payload), until: Date.now() + ANSWER_MS });
  window.dispatchEvent(new CustomEvent(WROTE_EVENT, { detail: { name, issueKey } }));
  return r;
}

/** Reads a list again after any write made on this page, AFTER_WRITE_MS later (the server's lists catch up). */
export function useAfterWrite(read: () => void) {
  const fn = useRef(read);
  fn.current = read;
  useEffect(() => {
    let timers: number[] = [];
    const onWrite = () => {
      timers.forEach(clearTimeout);
      timers = AFTER_WRITE_MS.map((ms) => window.setTimeout(() => fn.current(), ms));
    };
    window.addEventListener(WROTE_EVENT, onWrite);
    return () => {
      window.removeEventListener(WROTE_EVENT, onWrite);
      timers.forEach(clearTimeout);
    };
  }, []);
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

/** Reset the demo, 5 items a call (demoLoad.ts). Returns an error message, or null when finished. */
export const resetDemoInBatches = (onProgress?: (done: number, total: number) => void, addFrom?: number) => resetInBatches(call, onProgress, addFrom);
/** Try the demo, one part a call, saying which part it is on (demoLoad.ts). */
export const loadDemoInParts = (onProgress: (text: string) => void, payload?: Record<string, unknown>) => loadDemo(call, onProgress, payload);
/** An own property's Jira project, Confluence space, gate and portal, one part a call. */
export const workspaceInParts = (onProgress: (text: string) => void) => setupInParts(call, 'setupWorkspace', onProgress);
/** Forgets the own property (its Jira issues stay) and loads the demo again on the same HL issues. Returns an error or null. */
export const bringDemoBack = (propertyName: string, onProgress: (text: string) => void = () => undefined) => bringBack(call, propertyName, onProgress);

