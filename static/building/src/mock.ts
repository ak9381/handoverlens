// Local mock backend: the real HandoverService with in-memory Jira, Confluence and storage.
// State is saved to IndexedDB after every call, so a reload keeps your demo where you left it.
// ?reset starts again from the seed.
import { PhoneDesk } from '@app/service/phone';
import { formatBlock, frameName, photoName } from '@app/core/phoneBlock';
import { doorCode } from '@app/core/proof';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, FakePeople, MemoryStore } from '@app/service/memory';
import { CONNECTION_KEY } from '@app/service/graphSync';
import { makeOlderSite } from '@app/service/olderSite';
import { memoStore } from '@app/service/memoStore';
import { PropertySetup } from '@app/service/propertySetup';
import { PropertyBook } from '@app/service/propertyBook';
import { PREVIEW_JOIN_TYPE } from '@app/service/fixers';
import { RoomScanDesk, SAMPLE_LAYOUT_URL, SAMPLE_ROOM_BYTES, SAMPLE_ROOM_PIN, SAMPLE_ROOM_URL } from '@app/service/roomScan';
import type { CompareCall, CriticalCall, InspectCall, LookCall, PhotoLooker, RoomScanner, ScanPoll } from '@app/service/ports';
import { PhotoLookDesk } from '@app/service/photoLook';
import { ANSWER_PREFIX, LOOK_PROPERTY, type PhotoLook } from '@app/core/look';
import { previewAhead, previewNow, setPreviewAhead } from './previewClock';
import { PORTAL_CALLS, mayCall } from '@app/service/surfaces';
import { PROCEDURES } from '@app/seed/demodev';
import { samplePhotoUrl } from '@app/seed/illustrations';
import { activityEntry, activityKey, lookActivity, recordActivity } from '@app/core/activity';
import { READS } from './api';
import { OTHER_REQUEST, otherRequest } from '@app/service/surfaces';
import { mockLegal } from './mockLegal';

/**
 * Mock mode has no Worker and no model: "Scan the room" really reads the frames from the video, waits a few seconds,
 * then returns the generated sample room, labelled "3D room" (never "from your video"). Like a real site, where
 * the video route is off unless ROOM_SCAN_VIDEO is on, the button shows only with ?scanvideo.
 */
class SampleScanner implements RoomScanner {
  private started = new Map<string, number>();
  async start(frames: string[]) {
    const scanId = crypto.randomUUID();
    this.started.set(scanId, Date.now() + Math.min(6000, 2000 + frames.length * 100));
    return { scanId };
  }
  async poll(scanId: string): Promise<ScanPoll> {
    const ready = this.started.get(scanId);
    if (ready === undefined) return { state: 'failed', message: 'Unknown scan. Start it again.' };
    if (Date.now() < ready) return { state: 'running' };
    const r = await fetch(SAMPLE_ROOM_URL);
    return r.ok ? { state: 'done', glb: new Uint8Array(await r.arrayBuffer()), sample: true } : { state: 'failed', message: 'The sample room is missing.' };
  }
}

/**
 * Mock mode has no Worker and no model either for the photo read: a fixed sample answer, labelled as a sample (the
 * panel says no model ran). It answers after delayMs, or fails when fail is set, so the panel's states can be seen.
 */
class SampleLooker implements PhotoLooker {
  delayMs = 0;
  fail = false;
  async look(i: LookCall) {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.fail) return { error: 'The photo could not be read just now.', status: 502 };
    const wet = /\b(yes|wet|damp|drip)/i.test(i.history?.at(-1)?.a ?? '');
    return i.history?.length
      ? { seen: `${i.seen} The engineer says it is ${wet ? 'wet now' : 'dry'}.`, trade: 'mold-water', hazard: wet, question: null, confidence: 0.8, model: 'sample (preview, no model)' }
      : { seen: 'A brown stain on the ceiling where it meets the wall, with paint lifting.', trade: 'mold-water', hazard: false, question: 'Is it wet to the touch now?', confidence: 0.7, model: 'sample (preview, no model)' };
  }
  /** ?compare=still_there, cannot_tell or fail: the AI check's other answers, so each state can be seen. */
  compareAs = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('compare') ?? '';
  async compare(_i: CompareCall) {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.compareAs === 'fail') return { error: 'The photos could not be compared just now.', status: 502 };
    const model = 'sample (preview, no model)';
    if (this.compareAs === 'still_there') return { verdict: 'still_there' as const, sentence: 'The stain still shows at the same spot in the after photo.', confidence: 0.7, model };
    if (this.compareAs === 'cannot_tell') return { verdict: 'cannot_tell' as const, sentence: 'The after photo is too far from the spot to tell.', confidence: 0.3, model };
    return { verdict: 'looks_fixed' as const, sentence: 'The stain at the pointed spot is no longer visible.', confidence: 0.8, model };
  }
  /**
   * The video check: Green by default, ?inspect=suspicious for Suspicious, ?lookfail for a failed read (the engineer
   * then decides on the frames and the words alone). A sample: no model ran.
   */
  inspectAs = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('inspect') ?? '';
  inspectFail = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).has('lookfail');
  async inspect(i: InspectCall) {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.inspectFail) return { error: 'The video could not be checked just now.', status: 502 };
    const model = 'sample (preview, no model)';
    const last = i.frames.length;
    if (this.inspectAs === 'suspicious') return { mark: 'suspicious' as const, reasons: [{ frame: last, text: `The gauge cannot be read in frame ${last}.` }, { text: 'What he said does not name the reading at the end.' }], look: 'Read the gauge on site before the next step.', model };
    return { mark: 'green' as const, reasons: [{ frame: 1, text: 'The work the step asks for shows in frame 1.' }], model };
  }
  /** The plan's critical steps: a sample that marks work the next step covers (membrane, pipe, wiring before closing). */
  async critical(i: CriticalCall) {
    const covered = /membrane|waterproof|pipe|rough|wiring|conduit|insulation|flash/i;
    return { critical: i.steps.filter((x) => x.kind === 'work' && covered.test(x.name)).map((x) => ({ no: x.no, reason: `${x.name.split(',')[0]} is hidden once the next step covers it.` })), model: 'sample (preview, no model)' };
  }
}

/** Sample words for the mock-only ?scan= flag, in the words the DemoDev procedures list. */
const SCAN_WORDS: Record<string, string> = { plumbing: 'Damp patch on the bathroom wall, water stain', electrical: 'Outlet position is on the wrong wall' };

/**
 * The crew's phone photo for a step of HL-3: its AI sample from set d with "AI sample" written into the picture, as an
 * uploaded photo gets no label from the UI. A plain grey JPEG if the sample cannot load. Each shade differs, so each
 * photo has its own fingerprint.
 */
async function sampleJpeg(shade: number, step: number): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 480;
  const g = c.getContext('2d')!;
  g.fillStyle = `rgb(${shade},${shade},${shade - 8})`;
  g.fillRect(0, 0, c.width, c.height);
  const file = samplePhotoUrl(PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')?.steps[step - 1]?.name, 'd');
  try {
    if (!file) throw new Error('no sample');
    g.drawImage(await createImageBitmap(await (await fetch(file)).blob()), 0, 0, c.width, c.height);
    const w = 100;
    g.fillStyle = `rgb(${shade - 120},${shade - 120},${shade - 120})`;
    g.fillRect((c.width - w) / 2, 28, 8, 2); // the shade keeps each photo's fingerprint its own
  } catch {
    // the grey frame stays
  }
  const bin = atob(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

/** The contractor portal (DCP) as Set up DemoDev makes it on a site with Jira Service Management. */
const PREVIEW_PORTAL = { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'https://demodev.example.atlassian.net/servicedesk/customer/portal/14' };

/** The phone app's part, played in the preview: attach and comment as the crew, then the comment trigger runs. */
async function phoneSteps(svc: PhoneDesk, store: MemoryStore, jira: FakeJira) {
  const crew = 'aquaseal-crew-phone';
  const s = await store.getSettings();
  const sn = await store.getSnag('HL-3');
  if (!sn) return;
  await store.putSettings({ ...s, portal: s.portal ?? PREVIEW_PORTAL, portalCompanyMap: { ...(s.portalCompanyMap ?? {}), [crew]: 'AquaSeal Contractors' } });
  const key = sn.portalRequestKey ?? 'DCP-1';
  await jira.linkIssues(key, 'HL-3');
  await store.putSnag({ ...sn, portalRequestKey: key });
  const secret = await store.getMeta<string>('doorSecret');
  const door = secret ? await doorCode(secret, s.projectKey ?? 'HL', sn.unitId) : undefined;
  const steps: { step: number; reading?: number; crew?: number; hours?: number; materialQty?: number; qty?: number; said?: string }[] = [
    { step: 3 }, { step: 4 }, { step: 5, reading: 0.5 },
    { step: 6, crew: 3, hours: 3, materialQty: 2, qty: 40, said: 'three guys three hours two gallons forty square feet' },
  ];
  for (const [i, st] of steps.entries()) {
    if (st.step === 6) setPreviewAhead(previewAhead() + 20 * 60_000); // the 15 min pressure hold runs first
    const id = `mockphone${st.step}${Date.now().toString(36)}`.slice(0, 32).toLowerCase();
    const taken = new Date(Date.parse(previewNow()) - 30_000).toISOString();
    const body = formatBlock({ kind: 'step', id, photo: photoName(id), taken, ...(door ? { door } : {}), ...st, ...(st.materialQty !== undefined ? { materialUnit: 'gal' } : {}) });
    const commentId = jira.phonePost(crew, key, body, { fileName: photoName(id), bytes: await sampleJpeg(150 + i * 12, st.step) });
    await svc.phoneComment({ issueKey: key, commentId, atlassianId: crew });
    if (st.step === 5) {
      // Step 5 is critical: the phone sends its video's frames and the crew's words, then a site engineer (another
      // person) approves it, so step 6 opens.
      const vid = `mockvideo${Date.now().toString(36)}`.slice(0, 32).toLowerCase();
      for (let n = 1; n <= 6; n++) {
        const bytes = await sampleJpeg(140 + n * 9, 5);
        jira.attachments.set(String(60_000 + jira.attachments.size + 1), { issueKey: key, fileName: frameName(vid, n), mimeType: 'image/jpeg', base64: btoa(String.fromCharCode(...bytes)), author: crew });
      }
      const said = jira.phonePost(crew, key, formatBlock({ kind: 'video', id: vid, step: 5, frames: [1, 2, 3, 4, 5, 6].map((n) => frameName(vid, n)), said: 'Gauge held at 100 psi for 15 minutes' }));
      await svc.phoneComment({ issueKey: key, commentId: said, atlassianId: crew });
      const eng = { accountId: 'mock-site-engineer' };
      await svc.setActingRole(eng, { role: 'qa' });
      await svc.witnessStage(eng, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' });
    }
  }
}

const DB = 'handoverlens-mock';
// v3: drops a demo saved before the seed renamed HL-10's room to Hall bath, so the preview matches Jira.
const KEY = 'state-v3';

function idb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
async function load(): Promise<any> {
  const db = await idb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    const r = db.transaction('kv').objectStore('kv').get(KEY);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(undefined);
  });
}
async function save(v: unknown): Promise<void> {
  const db = await idb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(v, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
async function clear(): Promise<void> {
  await save(undefined);
}


// shortcut: a page call made while a test call runs also skips the portal check; fine for the e2e suites, which wait on each call.
let testCalls = 0;

/** Mock mode only: what the e2e helpers read from the page, so they run on a production preview as on the dev server. */
function testHook() {
  if (typeof window === 'undefined') return;
  (window as unknown as { __hlTest?: unknown }).__hlTest = {
    // A test's own call is not the portal page's: it may set up state with staff calls (the portal check in createMock).
    call: async (name: string, payload?: unknown) => {
      testCalls++;
      try {
        return await (await import('./api')).call(name, payload);
      } finally {
        testCalls--;
      }
    },
    previewNow,
    mayCall,
    portalCalls: [...PORTAL_CALLS],
  };
}

export async function createMock() {
  testHook();
  const store = new MemoryStore();
  // As on Forge, a snag field the manifest's snag entity does not declare is refused (live 16 Dec: severity was not saved).
  const manifest = (await import('../../../manifest.yml?raw')).default;
  store.snagFields = new Set([...manifest.split('- name: snag\n')[1].split('indexes:')[0].matchAll(/^ {10}(\w+):$/gm)].map((m) => m[1]));
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  // ?noconfluence: a Jira-only site (no Confluence, or SmartSnagFix not connected to it).
  confluence.down = new URLSearchParams(location.search).has('noconfluence');
  // The preview's Confluence has the demo's space only; a property's setup makes its own.
  confluence.spaces = new Set(['DD']);
  // The demo property is in Texas: the preview's clock is site time there, pressed into working hours, so a run late
  // at night anywhere still records daytime work (never a 10 PM step photo).
  const now = previewNow;
  // PhoneDesk is the service plus the WhatsApp methods (Settings > Connect WhatsApp) and the phone app's comment trigger.
  const q = new URLSearchParams(location.search);
  // ?demotools: a site whose admin turned on Demo tools in Setup (the video story buttons).
  // Setup runs the real parts against a fake Jira configuration (the HL project is already there, as on the dev site).
  // Fictional people on the site, a bot among them as on Codegeist sites: only someone given a checking role is offered.
  const people = new FakePeople();
  people.project = [{ accountId: 'site-config-bot', name: 'site-config-bot' }, { accountId: 'dana-lee', name: 'Dana Lee' }, { accountId: 'omar-diaz', name: 'Omar Diaz' }];
  // Teamwork Graph: the preview is connected (?nograph: as a site before an admin connects it); pushes stay in memory.
  const graph = new FakeGraph();
  // As on a site, each call reads through its own read cache (src/service/memoStore.ts), so the preview and its k6 suites
  // run the cache. The seeding below runs uncached, as before. shortcut: calls that overlap share the newest cache, as the browser has no per-call context; fine for
  // one person's preview.
  let perCall: MemoryStore = store;
  const cached = new Proxy(store, { get: (_t, prop) => Reflect.get(perCall, prop) }) as MemoryStore;
  const looker = new SampleLooker();
  // ?lookoff: a site with the photo read off (PHOTO_LOOK=off): no read starts, and the walk shows none.
  const jiraAdmin = new FakeJiraAdmin();
  // ?novalidator: a fresh site where Jira does not list the Done check yet, so setup cannot attach it.
  if (q.has('novalidator')) jiraAdmin.validatorRuleId = async () => undefined;
  // The tower page's links point back at this preview, and an agent's open-screen moves this page (no Realtime here:
  // Building.tsx registers window.__hlScreen), so the links and moves agents make are tested end to end.
  const towerUrl = async (query: string) => `${location.origin}${location.pathname}?mock&${query}`;
  const pushScreen = async (_id: string, query: string, agent: string) => void (window as unknown as { __hlScreen?: (a: string, q: string) => void }).__hlScreen?.(agent, query);
  const svc = new PhoneDesk({ store: cached, jira, confluence, jiraAdmin, people, now, graph, towerUrl, pushScreen, ...(q.has('lookoff') ? {} : { looker }) });
  jira.validator = (k) => svc.validateClose(k);
  const rooms = new RoomScanDesk({ store: cached, jira, confluence, now, scanner: q.has('scanvideo') ? new SampleScanner() : undefined });
  const looks = new PhotoLookDesk({ jira, looker, now, log: () => undefined, claim: (k, v) => store.claimMeta(k, v, 30), release: (k) => store.deleteMeta(k), done: (k, l) => store.putMeta(activityKey(l.at), lookActivity(k, l)) });
  // ?as=sam plays a second person in the browser (tests of a real property, where no demo override exists).
  // ?notadmin (mock only): nobody is a Jira admin, as on a site where QA is not one (who may acknowledge a legal flag).
  if (q.has('notadmin')) jira.admins = new Set();
  const as = q.get('as');
  const me = { accountId: as && /^[a-z][a-z0-9-]{1,30}$/.test(as) ? as : 'local-demo-user' };
  const legal = mockLegal({ svc: svc as any, confluence });
  if (q.has('reset')) await clear();
  const saved = await load();
  setPreviewAhead(saved?.ahead ?? 0);
  if (saved?.store) {
    store.restore(saved.store);
    jira.restore(saved.jira);
    confluence.restore(saved.confluence);
  } else if (!q.has('fresh')) {
    if (!q.has('nograph')) await store.putMeta(CONNECTION_KEY, { connectionId: 'preview', at: now() });
    await svc.seedDemo(me, {});
    // The demo's pinned site rules pages and its one acknowledged flag, as Reset the demo's last batch writes them.
    await svc.seedDemoLegal(await store.getSettings());
    // Agent activity: the demo's sample Rovo calls and the seeded photo read, as Reset the demo writes them on a site.
    await svc.seedActivity(me, (await store.getSettings()).seedKeys ?? []);
    // Vera's verdicts on the procedure pages, as Reset the demo's last call runs the keeper on a site.
    await svc.keepProcedures();
    // HL-10 (the leak the video films) shows the generated sample room, pinned at its damp patch.
    if (await store.getSnag('HL-10')) await rooms.seedSampleScan('HL-10', SAMPLE_ROOM_URL, SAMPLE_ROOM_BYTES, SAMPLE_ROOM_PIN, SAMPLE_LAYOUT_URL);
    // ?oldseed: the demo as older seeds left a site (one-atlas-armd), for Reset the demo to bring back.
    // &demogone=2: and as one-atlas-armd is now (17 Dec), with its first 2 demo items deleted in Jira and forgotten.
    if (q.has('oldseed')) await makeOlderSite(svc, store, jira, me, { demoGone: Number(q.get('demogone') ?? 0) });
  } else {
    // ?fresh: an empty site, as a judge or builder first sees it.
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL', spaceKey: 'DD', demoMode: true });
  }
  // ?legaledit=MS-WP-03:7:10 min (mock only): that step's hold is edited on its Confluence page before the app loads.
  if (q.get('legaledit')) await legal.edit(q.get('legaledit')!);
  if (q.has('legalstale')) await legal.stale();
  const ps = new PropertySetup({ store: cached, jira, confluence, now });
  const book = new PropertyBook({ store: cached, jira, confluence, now });
  const persist = () => save({ store: store.snapshot(), jira: jira.snapshot(), confluence: confluence.snapshot(), ahead: previewAhead() });

  // Deep links for demos and tests
  const role = q.get('role');
  const persona = q.get('persona');
  if (persona) await svc.setPersonaView(me, { persona: persona as any, company: q.get('company') ?? undefined, unitId: q.get('unit') ?? undefined });
  // Portal preview: ?view=portal&request=DCP-1&snag=HL-3 links a fake portal request to a punch item.
  // ?ctxrequest=DCP-2 plays Jira's portal, where the open request comes from Forge's context and the URL has none.
  const opened = (q.get('ctxrequest') ?? q.get('request'))?.toUpperCase();
  if (q.get('view') === 'portal' && opened && q.get('snag')) await jira.linkIssues(opened, q.get('snag')!);
  // ?view=portal&request=DCP-901&fixerjoin: a "Join as a fixer" request this preview user raised in the help center.
  if (q.get('view') === 'portal' && q.get('request') && q.has('fixerjoin')) jira.ownerRequests.set(q.get('request')!.toUpperCase(), { requestTypeId: PREVIEW_JOIN_TYPE, reporterAccountId: me.accountId, summary: 'Join as a fixer', description: '' });
  // ?view=portal&request=DCP-950&ownerreport (mock only): a resident's "Report a problem in my home" request with a
  // photo, raised by this preview user, as the help center sends it; the trigger makes it a punch item once.
  if (q.get('view') === 'portal' && opened && q.has('ownerreport')) {
    const key = opened;
    const s = await store.getSettings();
    if (!s.portal) await store.putSettings({ ...s, portal: PREVIEW_PORTAL });
    const blob = await fetch('./seed/resident-wall-stain.jpg').then((r) => r.blob());
    const photoDataUrl = await new Promise<string>((res) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.readAsDataURL(blob); });
    jira.ownerRequests.set(key, { requestTypeId: PREVIEW_PORTAL.ownerRequestTypeId, reporterAccountId: me.accountId, summary: 'Unit 1401 stain on the hall bath ceiling', description: 'A brown stain on the hall bath ceiling in Unit 1401. It gets bigger after a shower upstairs.', photoDataUrl });
    if (!(await store.listSnags()).some((x) => x.ownerRequestKey === key)) await svc.ingestOwnerReport(key);
  }
  // ?view=portal&request=DCP-960&ownerof=HL-14 (mock only): this preview user reported HL-14 in the help center, so the
  // portal draws it as the owner sees it (HL-14 came back as HL-19: the reopened card and the comeback's own card).
  if (q.get('view') === 'portal' && opened && q.get('ownerof')) {
    const sn = await store.getSnag(q.get('ownerof')!.toUpperCase());
    const s = await store.getSettings();
    if (!s.portal) await store.putSettings({ ...s, portal: PREVIEW_PORTAL });
    jira.ownerRequests.set(opened, { requestTypeId: PREVIEW_PORTAL.ownerRequestTypeId, reporterAccountId: me.accountId, summary: sn?.rawText ?? '', description: '' });
    if (sn && sn.ownerRequestKey !== opened) await store.putSnag({ ...sn, ownerRequestKey: opened, source: 'tenant' });
  }
  if (role) await svc.setActingRole(me, { role: role as any, issueKey: q.get('snag') ?? q.get('issue') ?? undefined, company: q.get('company') ?? undefined });
  // ?scan=plumbing (mock only): as if Rovo had just read a photo and called find-contractors, so the raise card shows
  // the scan draft and "Who can fix this". &scanzip=78999 sets the property ZIP first, to see the list without miles.
  const scan = q.get('scan');
  if (scan) {
    const zip = q.get('scanzip');
    if (zip && /^\d{5}$/.test(zip)) await store.putSettings({ ...(await store.getSettings()), homeZip: zip });
    await svc.findContractors(me, { trade: scan, defect: SCAN_WORDS[scan] ?? 'Problem seen in the photo', room: scan === 'plumbing' ? 'Bath' : undefined });
  }
  // ?phonestep (mock only): the AquaSeal crew sends HL-3 steps 3 to 6 from the phone app, as comments on its repair
  // request, through the same trigger the site runs. The panel's proof line and the bill check then show phone steps.
  if (q.has('phonestep') && !(await store.listRecords('HL-3')).some((r) => r.channel === 'phone')) await phoneSteps(svc, store, jira);
  // ?portal (mock only): the site has the contractor portal, so a contractor's list can be sent and opened there.
  if (q.has('portal') && !(await store.getSettings()).portal) await store.putSettings({ ...(await store.getSettings()), portal: PREVIEW_PORTAL });
  // A seeded preview plays the site that setup made: HL on the gated scheme (the validator on Done), so Setup's check
  // reads it. ?novalidator keeps the site without it.
  if ((await store.getSettings()).seededAt && !q.has('novalidator')) jiraAdmin.projects.get('HL')!.scheme = 'HL: SmartSnagFix gated';
  // ?demotools: Demo tools turned on in Setup for this load only (a later load without it shows none).
  const st = await store.getSettings();
  if (!!st.demoTools !== q.has('demotools')) await store.putSettings({ ...st, demoTools: q.has('demotools') || undefined });
  await persist();
  // ?indexlag=ms: list reads see a punch item's change only that long after it, as Forge storage's indexes do on a site
  // (a read by key is current). The lists on screen must catch up without a reload.
  const lag = Math.min(10_000, Math.max(0, Number(q.get('indexlag')) || 0));
  if (lag) {
    type Snag = NonNullable<Awaited<ReturnType<typeof store.getSnag>>>;
    const seen = new Map<string, { at: number; s: Snag | undefined }[]>();
    const [get, put, list] = [store.getSnag.bind(store), store.putSnag.bind(store), store.listSnags.bind(store)];
    store.putSnag = async (s) => {
      if (!seen.has(s.issueKey)) seen.set(s.issueKey, [{ at: 0, s: await get(s.issueKey) }]);
      seen.get(s.issueKey)!.push({ at: Date.now(), s: structuredClone(s) });
      await put(s);
    };
    store.listSnags = async () => {
      const by = Date.now() - lag;
      return (await list()).flatMap((x) => {
        const h = seen.get(x.issueKey);
        const s = h ? h.filter((e) => e.at <= by).at(-1)?.s : x;
        return s ? [structuredClone(s)] : [];
      });
    };
  }

  const S = svc as any;
  const slowSetup = Math.min(5000, Math.max(40, Number(q.get('slowsetup')) || 40));
  const SETUP_CALLS = new Set(['setupDemoDev', 'setupWorkspace', 'resetDemo', 'clearProperty']);
  // ?slowsetupread=ms: the setup page's getSetup takes that long, as a cold Forge call on a site does (live: 10 to 13 s).
  const slowSetupRead = Math.min(15_000, Math.max(40, Number(q.get('slowsetupread')) || 40));
  const logged = async (action: string, issueKey: string | undefined, pending: Promise<any>) => {
    const t0 = performance.now();
    const r = await pending;
    const e = activityEntry(action, issueKey ? String(issueKey).toUpperCase() : undefined, me.accountId, r, now(), performance.now() - t0, issueKey ? `issueKey: ${String(issueKey).toUpperCase()}` : undefined);
    // As src/index.ts out(): the row, and Penn's hop on the Agents lens when the call names an item.
    await Promise.all([recordActivity(cached, e), svc.notePenn(e)]);
    // The row is a write even when the action only reads (READS skips the save after the call): keep it over a reload.
    await persist();
    return r;
  };
  const map: Record<string, (p: any) => Promise<any>> = {
    draftPayer: (p) => svc.draftPayerFor(me, p),
    // agent simulation (mock only): the same action calls the Rovo agent makes
    findProcedure: (p) => svc.findProcedure(p),
    getProcedure: (p) => svc.getProcedure(p),
    saveProposal: (p) => logged('save-proposal', p?.issueKey, svc.saveProposal(me, p, 'agent')),
    explainBlock: (p) => logged('explain-block', p?.issueKey, svc.explainBlock(me, p)),
    // agent simulation (mock only): the walk-answers action Rovo calls after the site walk's questions
    walkAnswers: (p) => logged('walk-answers', p?.issueKey, svc.walkAnswers(me, p ?? {})),
    // agent simulation (mock only): the photo-read action Rovo calls to explain a phone capture's photo read
    photoRead: (p) => logged('photo-read', p?.issueKey, svc.photoRead(me, p ?? {})),
    // agent simulation (mock only): the find-contractors action Rovo calls after reading a photo of a defect
    findContractors: (p) => logged('find-contractors', undefined, svc.findContractors(me, p ?? {})),
    // Fixer network: the Rovo actions (simulated), the fixer's portal screens and QA's Fixers tab.
    sendFixerRequest: (p) => logged('send-fixer-request', undefined, svc.sendFixerRequest(me, p ?? {})),
    fixerReplies: (p) => logged('fixer-replies', undefined, svc.fixerReplies(me, p ?? {})),
    pickFixer: (p) => logged('pick-fixer', undefined, svc.pickFixer(me, p ?? {})),
    fixerPortalView: (p) => svc.fixerPortalView(me, p ?? {}),
    fixerJoinSave: (p) => svc.fixerJoinSave(me, p ?? {}),
    fixerJobReply: (p) => svc.fixerJobReply(me, p ?? {}),
    listFixers: () => svc.listFixers(me),
    decideFixer: (p) => svc.decideFixer(me, p ?? {}),
    propertySummary: () => ps.summary(me),
    createProperty: (p) => ps.createProperty(me, p),
    setupWorkspace: (p) => svc.setupDemoDev(me, { ...(p ?? {}), withDemo: false }),
    createStarterProcedures: () => ps.createStarterProcedures(me),
    saveContractor: (p) => ps.saveContractor(me, p?.contractor, p?.previousCompany),
    deleteContractor: (p) => ps.deleteContractor(me, p),
    saveOwners: (p) => ps.saveOwners(me, p),
    clearProperty: (p) => ps.clearProperty(me, p),
    // agent simulation (mock only): the propose-layouts action Rovo calls after reading a drawing
    proposeLayouts: (p) => logged('propose-layouts', undefined, ps.proposeLayouts(me, p)),
    writePropertyBook: () => book.writeBook(me),
    checkPropertyBook: () => book.checkBook(me),
    applyBookChanges: (p) => book.applyBookChanges(me, p ?? {}),
    // agent simulation (mock only): the read-property-book action Rovo calls
    readPropertyBook: (p) => logged('read-property-book', undefined, book.readBook(me, p ?? {})),
    getLayoutDraft: () => ps.getLayoutDraft(me),
    clearLayoutDraft: () => ps.clearLayoutDraft(me),
    savePlanImage: (p) => ps.savePlanImage(me, p),
    removePlanImage: (p) => ps.removePlanImage(me, p),
    setupDemoDev: (p) => svc.setupDemoDev(me, p ?? {}),
    seedDemo: async (p) => {
      const r = await svc.seedDemo(me, p);
      return r;
    },
    getRoomScan: (p) => rooms.getRoomScan(me, p),
    // As the resolver in src/index.ts: the panel in one call, with the room scan beside it.
    getIssuePanel: async (p) => {
      const [panel, roomScan] = await Promise.all([svc.getIssuePanel(me, p ?? {}), rooms.getRoomScan(me, p ?? {})]);
      return panel.ok ? { ...panel, data: { ...panel.data, roomScan } } : panel;
    },
    roomScanPart: (p) => rooms.roomScanPart(me, p),
    startRoomScan: (p) => rooms.startRoomScan(me, p),
    roomScanStatus: (p) => rooms.roomScanStatus(me, p),
    saveRoomScanFile: (p) => rooms.saveRoomScanFile(me, p),
    getRoomScanModel: (p) => rooms.getRoomScanModel(me, p),
    getRoomScanLayout: (p) => rooms.getRoomScanLayout(me, p),
    setRoomScanPin: (p) => rooms.setRoomScanPin(me, p),
    // Mock only: let a step's hold or cure time run (the e2e waits out the 15 min pressure test and the 24 h ponding test).
    previewWait: async (p) => {
      const ms = Number(p?.ms);
      if (!Number.isFinite(ms) || ms <= 0 || ms > 7 * 86_400_000) return { ok: false, error: { code: 'VALIDATION', message: 'ms must be a time up to 7 days' } };
      setPreviewAhead(previewAhead() + ms);
      return { ok: true, data: { now: previewNow() } };
    },
    resetDemo: (p) => svc.resetDemo(me, p ?? {}),
    // Mock only: the Capture app's "Waiting on me" JQL as Jira answers it for p.as (default the signed-in person).
    searchJql: async (p) => {
      try {
        return { ok: true, data: { issues: await jira.searchJql(String(p?.jql ?? ''), String(p?.as ?? me.accountId)) } };
      } catch (e) {
        return { ok: false, error: { code: 'VALIDATION', message: (e as Error).message } };
      }
    },
    // Mock only: what the Capture app does on a real site. It creates a labelled Jira issue with the capture property
    // and photo, and the issue-created trigger brings it in. No trade sent, as the phone sends none now.
    // A re-check from My reports adds recheckOf and verdict (and failedStep, urgent); pointFound and a clip ride along
    // as the phones send them. p.as: the event's user (default the signed-in person).
    phoneCapture: async (p) => {
      const [key] = await jira.createIssues('HL', 'Task', [{ summary: String(p?.text ?? '').slice(0, 80) || 'Phone capture', description: String(p?.text ?? '') }]);
      const extra = Object.fromEntries(['recheckOf', 'verdict', 'failedStep', 'urgent', 'hazard', 'pointFound', 'severity', 'walk'].filter((k) => p?.[k] !== undefined).map((k) => [k, p[k]]));
      // The preview's clip is a two second sample made from the AI sample photo (public/seed/clip-sample.mp4), so Play shows a picture.
      const sampleClip = () => fetch('./seed/clip-sample.mp4').then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined)).catch(() => undefined);
      const clip = p?.clip ? (await jira.addAttachment(key, 'clip.mp4', (await sampleClip()) ?? new TextEncoder().encode('mock clip'), 'video/mp4')) : undefined;
      jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: p?.unitId, room: p?.room, trade: p?.trade ?? '', text: p?.text, pointX: p?.pointX, pointY: p?.pointY, ...extra }, ...(p?.dataUrl ? { photoDataUrl: p.dataUrl } : {}), ...(p?.cropDataUrl ? { cropDataUrl: p.cropDataUrl } : {}), ...(clip ? { clip: { id: clip.id, fileName: 'clip.mp4' } } : {}) });
      const made = await svc.ingestCapture(key, String(p?.as ?? me.accountId));
      // The photo read, as the capture trigger runs it once the picture lands (p.lookDelayMs, p.lookFail: its states).
      looker.delayMs = Math.min(10_000, Math.max(0, Number(p?.lookDelayMs) || 0));
      looker.fail = !!p?.lookFail;
      const read = looks.onCapture(key);
      if (!looker.delayMs) await read;
      return made;
    },
    // The web walk's raise, then the capture trigger as the site runs it once crop.jpg lands (?lookdelay=ms: its wait).
    raiseCapture: async (p) => {
      const r = await svc.raiseCapture(me, p ?? {});
      if (r.ok && r.data.look) {
        looker.delayMs = Math.min(10_000, Math.max(0, Number(q.get('lookdelay')) || 0));
        looker.fail = q.has('lookfail');
        const read = looks.onCapture(r.data.issueKey).then(persist);
        if (!looker.delayMs) await read;
      }
      return r;
    },
    getPhotoRead: (p) => svc.photoRead(me, p ?? {}),
    // As the resolver in src/index.ts: the open request comes from the context; a kept step from another is CONFLICT.
    portalRecordStep: async (p) => (otherRequest(opened, p?.requestKey) ? { ok: false, error: { code: 'CONFLICT', message: OTHER_REQUEST } } : svc.portalRecordStep(me, { ...(p ?? {}), requestKey: opened ?? p?.requestKey })),
    // ?lookfail: the resident's read fails, so the retry can be seen.
    ownerPinLook: (p) => {
      looker.fail = q.has('lookfail');
      return svc.ownerPinLook(me, p ?? {});
    },
    // Mock only: the phone walk's Send or a row taken out in its review (docs/photo-look-contract.md 9.5): the capture
    // property is written again (walk.state, the final words and severity) and a label edit fires the issue event.
    phoneWalk: async (p) => {
      const key = String(p?.issueKey ?? '');
      const cap = jira.captures.get(key);
      const prev = cap?.capture as { walk?: Record<string, unknown> } | undefined;
      if (!cap || !prev?.walk) return { ok: false, error: { code: 'NOT_FOUND', message: `${key} is not a walk row` } };
      const state = p?.state === 'withdrawn' ? 'withdrawn' : 'sent';
      const extra = Object.fromEntries(['text', 'severity', 'urgent'].filter((k) => p?.[k] !== undefined).map((k) => [k, p[k]]));
      cap.capture = { ...prev, ...extra, walk: { ...prev.walk, state } };
      cap.labels = [...new Set([...cap.labels, state === 'withdrawn' ? 'handoverlens-withdrawn' : 'handoverlens-sent'])];
      return svc.ingestCapture(key, String(p?.as ?? me.accountId));
    },
    // Mock only: a stored photo read gains a region, as a reader that returns one would write it (no reader does today).
    lookRegion: async (p) => {
      const key = String(p?.issueKey ?? '');
      const l = (await jira.getIssueProperty(key, LOOK_PROPERTY)) as PhotoLook | undefined;
      if (!l) return { ok: false, error: { code: 'NOT_FOUND', message: `${key} has no photo read` } };
      await jira.setIssueProperty(key, LOOK_PROPERTY, { ...l, region: p?.region });
      return { ok: true, data: {} };
    },
    // Mock only: the phone posts "SmartSnagFix answer: ..." as a comment, and the comment trigger runs the next round.
    lookAnswer: async (p) => {
      const key = String(p?.issueKey ?? '');
      const id = String(90_000 + jira.peopleComments.size + 1);
      jira.peopleComments.set(id, { issueKey: key, text: `${ANSWER_PREFIX} ${String(p?.answer ?? '')}`, author: me.accountId });
      return { ok: true, data: { look: (await looks.onComment(key, id)) ?? null } };
    },
    // Mock only: Jira's Done transition on an item, through the workflow validator (validate-close) as on a site.
    jiraDone: async (p) => {
      const key = String(p?.issueKey ?? '');
      const v = await svc.validateClose(key);
      return { ok: true, data: { moved: v.result && (await jira.transition(key, 'done')), message: v.errorMessage ?? '' } };
    },
    // Mock only: someone moves an item in plain Jira (outside the app), and the issue update event runs.
    jiraMove: async (p) => {
      const key = String(p?.issueKey ?? '');
      const to = p?.to === 'done' ? 'done' : p?.to === 'indeterminate' ? 'indeterminate' : 'new';
      const issue = jira.issues.get(key);
      if (!issue) return { ok: false, error: { code: 'NOT_FOUND', message: `No issue ${key}` } };
      issue.status = to === 'done' ? 'Done' : to === 'new' ? 'To Do' : 'In Progress';
      return { ok: true, data: { seen: await svc.jiraUpdated(key, { category: to, by: me.accountId, fields: ['status'] }) } };
    },
  };
  return {
    call: async (name: string, payload: any) => {
      // ?slowsetup=ms: each setup or reset call takes that long, as on a slow new site (the progress lines can be seen).
      await new Promise((r) => setTimeout(r, SETUP_CALLS.has(name) ? slowSetup : name === 'getSetup' ? slowSetupRead : 40));
      // As src/index.ts: the portal page reaches only the portal's own calls (a staff call there is refused on a site).
      if (q.get('view') === 'portal' && !testCalls && !mayCall(name, { moduleKey: 'hl-portal-step' })) return { ok: false, error: { code: 'FORBIDDEN_ROLE', message: 'This is not available in the portal.' } };
      perCall = memoStore(store);
      const fn = map[name] ?? (typeof S[name] === 'function' ? (p: any) => S[name](me, p) : null);
      if (!fn) return { ok: false, error: { code: 'NOT_FOUND', message: `No mock for ${name}` } };
      const out = await fn(payload);
      if (!READS.has(name)) await persist();
      return out;
    },
  };
}
