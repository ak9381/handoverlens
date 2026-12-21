// One call surface for the UI. Inside Jira it uses the Forge bridge; on localhost it runs the real
// service code in the browser with in-memory adapters (mock mode, for development and screenshots).
import { screenChannel } from '../../../src/core/screens';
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
  // Without ?theme= the system setting picks, through the same attribute, so tokens.css holds one dark block.
  else if (typeof matchMedia === 'function') {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => { document.documentElement.dataset.colorMode = mq.matches ? 'dark' : 'light'; };
    follow();
    mq.addEventListener('change', follow);
  }
}

type Mock = { call: (name: string, payload: any) => Promise<any> };
let mockPromise: Promise<Mock> | null = null;

async function mock(): Promise<Mock> {
  if (!mockPromise) mockPromise = import('./mock').then((m) => m.createMock());
  return mockPromise;
}

/** The calls that only read (the mock saves its store after every other call). */
export const READS = new Set(['getHome', 'getIssuePanel', 'graphStatus', 'propertySummary', 'whoami', 'getPlanView', 'getUnit', 'getSnagChain', 'getPhoto', 'explainBlock', 'findProcedure', 'getProcedure', 'getSetup', 'tenantView', 'contractorQueue', 'getDashboard', 'billStatement', 'contractorScorecard', 'getRates', 'getLayoutDraft', 'getPlanImage', 'doorCodes', 'whatsappSetup', 'musterToday', 'runningBills', 'runningBillSheet', 'getRoomScan', 'getRoomScanModel', 'getRoomScanLayout', 'getMaterials', 'getMaterialsPolicy', 'getStock', 'explainMaterials', 'nearbyContractors', 'readPropertyBook', 'checkPropertyBook', 'agentActivity', 'residentBrief', 'getProcedureChanges', 'getItemTrail', 'getItemThread', 'getItemReplay', 'portalReplay', 'getVpSummary', 'searchJql', 'waitingFor', 'getUnitItems', 'laborEvidence', 'crewMoney', 'portalMoney', 'retainage', 'getLegal', 'getPhotoRead', 'getAgentsLens', 'getAgentCard', 'procedurePage', 'tenantNext', 'fixersNear', 'ownerNextForUnit', 'ownerFixersNear', 'ownerFixerReplies']);

/** A legal part of a one-call answer (getHome().legal, getIssuePanel().legal): plain, or wrapped as its own result. */
export const legalPart = <T>(x: unknown): T | undefined => {
  const r = x as { ok?: boolean; data?: T } | undefined;
  return r && typeof r === 'object' && 'ok' in r ? (r.ok ? r.data : undefined) : (x as T | undefined);
};

/** Reads by name too, for the ones the mock still saves after (a save that writes nothing is harmless there). */
// checkFixerWork writes QA's look (named like a read): its answer rereads the rows, so the Sign tile follows.
const WRITES_LIKE_READS = new Set(['checkFixerWork']);
const isRead = (name: string) => READS.has(name) || (!WRITES_LIKE_READS.has(name) && /^(get|list|read|find|search|explain|check|suggest)[A-Z]|(View|Status|Options|Summary)$/.test(name));

export async function call<T = any>(name: string, payload: any = {}): Promise<Result<T>> {
  if (ONE_CALL[name]) return oneCall(name, payload) as Promise<Result<T>>;
  return ((await fromOneCall(name, payload)) as Result<T> | null) ?? sendCall<T>(name, payload);
}

async function sendCall<T>(name: string, payload: any): Promise<Result<T>> {
  // The button that was pressed shows it is working at once, while the call runs (a write takes seconds on a site).
  const btn = isRead(name) ? null : pressedButton();
  btn?.setAttribute('data-pending', '');
  // Only the listed reads keep a one-call answer: setPersonaView reads like a read by its name but changes whoami.
  const keeps = READS.has(name);
  if (!keeps) writes++;
  // Mock only: every resolver call by name, so the k6 suites can count them (window.__hlCalls).
  if (!isForge && typeof window !== 'undefined') ((window as any).__hlCalls ??= []).push(name);
  try {
    const st = isForge ? null : previewState(name);
    if (st === 'loading') return await new Promise<never>(() => {});
    if (st === 'error') return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong: this preview was opened with state=error.' } };
    let r = isForge ? ((await (await import('@forge/bridge')).invoke(name, payload)) as Result<T>) : ((await (await mock()).call(name, payload)) as Result<T>);
    if (st === 'empty' && r?.ok) r = { ok: true, data: emptied(r.data) as T };
    return r?.ok ? afterCall(name, payload, r) : r;
  } catch (e) {
    // transport: the call never got an answer (fetch or the Forge bridge rejected, or it timed out), so the outbox may send it again.
    return { ok: false, error: { code: 'INTERNAL', message: e instanceof Error ? e.message : String(e), details: { transport: true } } };
  } finally {
    btn?.removeAttribute('data-pending');
    if (!keeps) writes++;
  }
}

// ---------- ?state= (mock mode only) ----------
// &state=loading holds the screen's opening call (the page's first call, and any part of it read on its own) for good,
// &state=error answers it with an error Result, &state=empty with every list emptied. default and success change nothing.
const STATE = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('state');
let opening: string | null = null;
function previewState(name: string): 'loading' | 'error' | 'empty' | null {
  if (STATE !== 'loading' && STATE !== 'error' && STATE !== 'empty') return null;
  opening ??= name;
  return name === opening || ONE_CALL[opening]?.[name] ? STATE : null;
}
/** The answer with every list empty; a list of numbers is a point or a size, not a list, and stays. */
const emptied = (v: unknown): unknown =>
  Array.isArray(v) ? (v.every((x) => typeof x === 'number') && v.length ? v : [])
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, emptied(x)]))
  : v;

// ---------- one call per screen ----------
// Forge bills KVS reads by size, so the tower page and the issue panel each read through one resolver (getHome,
// getIssuePanel) that runs the parts on one cached store. A part a component asks for is answered from that call while
// it is fresh: still running, or done less than ONE_CALL_FRESH_MS ago, with no write from this page since it started.
// A part asked for again (a tab opened twice) is read on its own, as before.
const ONE_CALL: Record<string, Record<string, string>> = {
  getHome: { whoami: 'whoami', getPlanView: 'plan', getDashboard: 'dashboard', getProcedureChanges: 'procedureChanges', musterToday: 'muster', agentActivity: 'activity', contractorScorecard: 'scorecards', graphStatus: 'graph' },
  // Not the scorecards: the panel's are its own work order's only, and the assign box shows every work order's.
  getIssuePanel: { whoami: 'whoami', getSnagChain: 'chain', getItemTrail: 'trail', waitingFor: 'waiting', getMaterials: 'materials', getRoomScan: 'roomScan' },
  // The setup page's own call, kept only so it can start with the page's code (no parts).
  getSetup: {},
};
const ONE_CALL_FRESH_MS = 2000;
/** Counts write starts and ends: a one-call result read before or during a write answers no part after it. */
let writes = 0;
/** used: the parts already handed out. Each goes out once (whoami any number of times): asking again reads again. */
type Kept = { name: string; key: string; writes: number; done?: number; keepMs: number; used: Set<string>; value: Promise<Result<any>> };
const kept = new Map<string, Kept>();
const fresh = (k: Kept) => k.writes === writes && (k.done === undefined || Date.now() - k.done < k.keepMs);
/** The last getHome answer, to tell whether a reread after a write already shows it. */
let lastHome: any;

/**
 * force: read again even when a fresh answer is kept (a reread after a write, past the index's trail).
 * keepMs: how long a finished answer stays fresh; the first screen that takes it brings that back to ONE_CALL_FRESH_MS.
 */
function oneCall(name: string, payload: any, force = false, keepMs = ONE_CALL_FRESH_MS): Promise<Result<any>> {
  const key = name === 'getIssuePanel' ? String(payload?.issueKey ?? '').toUpperCase() : '';
  const had = kept.get(name + key);
  if (had && fresh(had) && !force) {
    had.keepMs = ONE_CALL_FRESH_MS;
    return had.value;
  }
  const k: Kept = { name, key, writes, keepMs, used: new Set(), value: sendCall(name, payload) };
  kept.set(name + key, k);
  void k.value.then((r) => {
    k.done = Date.now();
    if (!r.ok) kept.get(name + key) === k && kept.delete(name + key);
    else if (name === 'getHome') lastHome = r.data;
  });
  return k.value;
}

/**
 * The first screen's one call, sent as soon as the page knows which screen it is, while that screen's code still loads.
 * Kept up to 20 s for the screen to take (then the usual 2 s); a write in between drops it, as for any kept answer.
 */
export function prefetch(name: 'getHome' | 'getIssuePanel' | 'getSetup', payload: Record<string, unknown> = {}) {
  void oneCall(name, payload, false, 20_000);
}

/** A part from a fresh one-call result (a copy), or null when there is none and the part is read on its own. */
async function fromOneCall(name: string, payload: any): Promise<Result<unknown> | null> {
  const keys = Object.keys(payload ?? {});
  const ask = keys.length === 0 ? '' : keys.length === 1 && keys[0] === 'issueKey' ? String(payload.issueKey).toUpperCase() : null;
  if (ask === null) return null;
  const k = [...kept.values()].find((x) => fresh(x) && ONE_CALL[x.name][name] && (name === 'whoami' || (x.key === ask && !x.used.has(name))));
  if (!k) return null;
  if (name !== 'whoami') k.used.add(name);
  const r = await k.value;
  const part = r.ok ? (r.data as Record<string, Result<unknown> | undefined>)[ONE_CALL[k.name][name]] : undefined;
  if (!part) return null;
  return part.ok ? afterCall(name, payload, structuredClone(part)) : structuredClone(part);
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
// compareRepair stores only the AI suggestion: the item itself does not change, so the page does not read again.
const NOT_ITEM_WRITES = new Set(['setActingRole', 'setPersonaView', 'uploadPhoto', 'previewWait', 'requestClose', 'compareRepair']);
const ANSWERS: Record<string, (p: { seq?: number }) => RegExp> = {
  signAndClose: () => /^Sign and close/,
  checkFixerWork: () => /^Check the fixer's work/,
  triageSnag: () => /^(Triage|Review) /,
  reviewPlan: () => /^Approve the fix plan$/,
  reviewRca: () => /^Confirm the root cause$/,
  reviewPayer: () => /^Confirm who pays$/,
  reviewClaim: (p) => new RegExp(`^Check the claim on step ${Number(p.seq)}$`),
  witnessStage: (p) => new RegExp(`^Check the video of step ${Number(p.seq)}:`),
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

type Reader = { read: () => void; home: boolean };
const readers = new Set<Reader>();
let rereads: number[] = [];
if (typeof window !== 'undefined') {
  window.addEventListener(WROTE_EVENT, (e) => {
    const { issueKey } = (e as CustomEvent<{ issueKey?: string }>).detail ?? {};
    const before = lastHome;
    rereads.forEach(clearTimeout);
    rereads = AFTER_WRITE_MS.map((ms, i) => window.setTimeout(async () => {
      // The tower page reads again as one getHome: started first, so every list's parts come from it.
      const home = [...readers].some((r) => r.home) ? oneCall('getHome', {}, true) : null;
      readers.forEach((r) => r.read());
      const r = home && i === 0 ? await home : null;
      if (r?.ok && homeShows(before, r.data, issueKey)) rereads.forEach(clearTimeout);
    }, ms));
  });
}

/**
 * Whether a getHome answer after a write shows it: the written item reads differently on the plan than before (as
 * listed, so through the trailing index), and no waiting row the write answered is still listed. Unknown (no item, no
 * earlier answer) counts as not shown, so the 5 s reread still runs.
 */
function homeShows(before: any, after: any, issueKey?: string): boolean {
  if (!before || !issueKey) return false;
  // The item's own stored fields only: waitingOn and rail come from reads by key, which do not trail the write.
  const item = (d: any) => {
    const s = d?.plan?.ok ? d.plan.data.units.flatMap((u: any) => u.snags ?? []).find((x: any) => x.issueKey === issueKey) : undefined;
    return JSON.stringify(s ? { ...s, waitingOn: undefined, rail: undefined } : null);
  };
  if (item(before) === item(after)) return false;
  const rows: { issueKey: string; what: string }[] = after?.dashboard?.ok ? after.dashboard.data.approvals ?? [] : [];
  return !answered.some((a) => a.issueKey === issueKey && rows.some((x) => x.issueKey === issueKey && a.what.test(x.what)));
}

/**
 * Reads a list again after any write made on this page, AFTER_WRITE_MS later (the server's lists catch up). The tower
 * page passes 'getHome': each reread is then one getHome, and the last is skipped when the first already shows the write.
 */
export function useAfterWrite(read: () => void, oneCallName?: 'getHome') {
  const me = useRef<Reader>({ read, home: !!oneCallName });
  me.current.read = read;
  useEffect(() => {
    const r = me.current;
    readers.add(r);
    return () => void readers.delete(r);
  }, []);
}

export type ModuleKind = 'building' | 'panel' | 'admin' | 'portal' | 'gadget' | 'procedure';

/** An agent's open-screen arrives on the person's own channel; the page moves to that screen. */
export async function onScreen(go: (q: URLSearchParams, agent: string) => void): Promise<() => void> {
  // The preview has no Realtime: e2e checks and rehearsals play a move with window.__hlScreen('janus', 'flat=...').
  if (!isForge) {
    (window as unknown as { __hlScreen?: (agent: string, query: string) => void }).__hlScreen = (agent, query) => go(new URLSearchParams(query), agent);
    return () => undefined;
  }
  const { view, realtime } = await import('@forge/bridge');
  const ctx: any = await view.getContext();
  if (!ctx?.accountId) return () => undefined;
  const sub = await realtime.subscribeGlobal(screenChannel(String(ctx.accountId)), (p) => {
    const m = (typeof p === 'string' ? JSON.parse(p) : p) as { query?: string; agent?: string };
    go(new URLSearchParams(String(m.query ?? '')), String(m.agent ?? 'penn'));
  });
  return () => void sub.unsubscribe();
}

export async function moduleContext(): Promise<{ kind: ModuleKind; issueKey?: string; siteUrl?: string; pageId?: string }> {
  if (isForge) {
    const { view } = await import('@forge/bridge');
    const ctx: any = await view.getContext();
    try {
      await view.theme.enable();
    } catch {
      /* theme optional */
    }
    // The VP tab opened from the gadget arrives as ?tab=vp on the host page; the dashboard reads the tab from this frame.
    // list rides with it: the gadget's Ask lands on the Rework lens with its rules list open. flat and snag come from
    // an agent's open-screen link (src/core/screens.ts): the app opens on that screen. change: a procedure change's card.
    const host = new URLSearchParams(String(ctx?.extension?.location ?? '').split('?')[1] ?? '');
    for (const k of ['tab', 'list', 'flat', 'snag', 'floor', 'lines', 'replay', 'doors', 'settings', 'pick', 'step', 'change']) {
      const v = host.get(k);
      if (v && !new URLSearchParams(location.search).has(k)) history.replaceState(history.state, '', `${location.pathname}${location.search ? `${location.search}&` : '?'}${k}=${encodeURIComponent(v)}`);
    }
    const key: string = ctx?.moduleKey ?? '';
    // Jira's narrow right column: the stylesheet folds the card's photo there (styles/item.css, data-entry).
    if (key === 'hl-context') document.documentElement.dataset.entry = 'context';
    const issueKey = ctx?.extension?.issue?.key;
    return { kind: key === 'hl-chain' || key === 'hl-context' ? 'panel' : key === 'hl-admin' ? 'admin' : key === 'hl-portal-step' ? 'portal' : key === 'hl-vp-gadget' ? 'gadget' : key === 'hl-procedure' ? 'procedure' : 'building', issueKey, siteUrl: ctx?.siteUrl, pageId: ctx?.extension?.content?.id ? String(ctx.extension.content.id) : undefined };
  }
  const q = new URLSearchParams(location.search);
  const v = q.get('view');
  // The preview plays Jira's narrow right column with &entry=context.
  if (q.get('entry') === 'context') document.documentElement.dataset.entry = 'context';
  return { kind: v === 'panel' ? 'panel' : v === 'admin' ? 'admin' : v === 'portal' ? 'portal' : v === 'gadget' ? 'gadget' : v === 'procedure' ? 'procedure' : 'building', issueKey: q.get('issue') ?? undefined, pageId: q.get('page') ?? undefined };
}

/**
 * The portal request this page is on. In Jira's portal the frame's URL has no ?request=: Forge's context says which
 * request is open (extension.request.key). The preview takes ?ctxrequest= (playing that context, no ?request= in the
 * URL) or ?request=.
 */
export async function portalRequestKey(): Promise<string | undefined> {
  if (isForge) {
    const { view } = await import('@forge/bridge');
    const key = ((await view.getContext()) as { extension?: { request?: { key?: string } } })?.extension?.request?.key;
    return key ? String(key) : undefined;
  }
  const q = new URLSearchParams(location.search);
  return q.get('ctxrequest') ?? q.get('request') ?? undefined;
}

/** Opens the SmartSnagFix Rovo agent in Jira; in mock mode the UI shows a simulated agent reply instead. */
/** The Rovo agents by their manifest key and display name, so each Ask opens the agent whose job it is. */
export const AGENTS = {
  penn: { agentKey: 'hl-agent', agentName: 'SmartSnagFix Penn' },
  janus: { agentKey: 'hl-janus', agentName: 'SmartSnagFix Janus' },
  portia: { agentKey: 'hl-portia', agentName: 'SmartSnagFix Portia' },
  iris: { agentKey: 'hl-iris', agentName: 'SmartSnagFix Iris' },
  vera: { agentKey: 'hl-vera', agentName: 'SmartSnagFix Vera' },
} as const;
export type AgentName = keyof typeof AGENTS;

export async function askAgent(prompt: string, agent: AgentName = 'penn'): Promise<'opened' | 'mock' | 'unavailable'> {
  // Mock: ?rovo=off plays a site with Rovo off.
  if (!isForge) return new URLSearchParams(location.search).get('rovo') === 'off' ? 'unavailable' : 'mock';
  try {
    const { rovo } = await import('@forge/bridge');
    if (!(await rovo.isEnabled())) return 'unavailable';
    await rovo.open({ type: 'forge', ...AGENTS[agent], prompt });
    return 'opened';
  } catch {
    return 'unavailable';
  }
}

/** The VP tab of the SmartSnagFix page (the gadget's Ask when Rovo is off). Mock: the same preview on the VP tab. */
export const openVpTab = () => openAppTab('vp', true);
/** Agent activity on the SmartSnagFix page, one tap from the item panel. */
export const openAgentTab = () => openAppTab('agent', false);

async function openAppTab(tab: 'vp' | 'agent', list: boolean) {
  return openTowerAt(`tab=${tab}${list ? '&list=1' : ''}`);
}

/**
 * The SmartSnagFix tower page at a query the tower reads: `flat=<unitId>&snag=<key>`, `tab=<lens>` (plus
 * `pick=<name>` for Contractors), or '' for the tower at rest. Every surface that is not the tower links back with this.
 */
export async function openTowerAt(query: string) {
  if (!isForge) {
    const q = new URLSearchParams(location.search);
    for (const k of ['view', 'rovo', 'issue', 'snag', 'list', 'tab', 'flat', 'pick', 'change']) q.delete(k);
    for (const [k, v] of new URLSearchParams(query)) q.set(k, v);
    location.search = q.toString().replace(/=(&|$)/g, '$1');
    return;
  }
  const { router, view } = await import('@forge/bridge');
  const path = vpTabPath(((await view.getContext()) as { localId?: string })?.localId, query);
  if (path) await router.open(path);
}

/** Jira's issue search on a JQL query (the app's search aliases, manifest jira:entityProperty). Mock: noted on the page. */
export async function openJql(jql: string) {
  const path = `/issues/?jql=${encodeURIComponent(jql)}`;
  if (!isForge) return void (document.documentElement.dataset.opened = path);
  const { router } = await import('@forge/bridge');
  await router.open(path);
}

/** A full URL from inside Jira or the portal (Forge's router opens it). */
export async function openUrl(url: string) {
  const { router } = await import('@forge/bridge');
  await router.open(url);
}

export async function openIssue(issueKey: string, siteUrl?: string) {
  if (isForge) {
    const { router } = await import('@forge/bridge');
    await router.open(`/browse/${issueKey}`);
  } else if (siteUrl) window.open(`${siteUrl}/browse/${issueKey}`, '_blank');
}

/** In Jira the key opens the work item (Jira's own Done is the gate); in the mock it opens the punch item's panel. */
export const openItem = (issueKey: string) => (isForge ? openIssue(issueKey) : void window.open(`${location.pathname}?mock&view=panel&issue=${issueKey}`, '_blank'));

/** Reset the demo, 5 items a call (demoLoad.ts). Returns an error message, or null when finished. */
export const resetDemoInBatches = (onProgress?: (done: number, total: number) => void, addFrom?: number, onRemoved?: (n: number) => void) => resetInBatches(call, onProgress, addFrom, onRemoved);
/** Try the demo, one part a call, saying which part it is on (demoLoad.ts). */
export const loadDemoInParts = (onProgress: (text: string) => void, payload?: Record<string, unknown>) => loadDemo(call, onProgress, payload);
/** An own property's Jira project, Confluence space, gate and portal, one part a call. */
export const workspaceInParts = (onProgress: (text: string) => void) => setupInParts(call, 'setupWorkspace', onProgress);
/** Forgets the own property (its Jira issues stay) and loads the demo again on the same HL issues. Returns an error or null. */
export const bringDemoBack = (propertyName: string, onProgress: (text: string) => void = () => undefined) => bringBack(call, propertyName, onProgress);

