// Re-check (docs/planning SCENARIOS-DEEPDIVE-15DEC.md sections 1 to 3): QA or a witness says, with a new photo, that an
// item marked Proven or Ready to sign is not fixed. Journeys clicked as a person would, one decision per screen, then the
// edges: who may not re-check, the re-checker may not sign the comeback, a double tap, 390 px and layout shift.
// Run: k6 run e2e/k6/recheck.js (HL_ONLY=proven runs one group).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, asRole, pickPhoto, seedPhoto, shiftSoFar, sideways, previewNow } from './lib.js';

const ACTIONS = ['recheck-send', 'recheck-reopen', 'same-send', 'move-send', 'clip-play'];
const t = thresholds(ACTIONS);
// Reloads and the demo's role switches are part of the run on purpose; the vitals budget belongs to the journey suites.
delete t.browser_web_vital_lcp;
export const options = { scenarios: { recheck: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const SHOT = seedPhoto(open, 'damp');
const SHOT2 = seedPhoto(open, 'opened');
const errs = (page) => page.evaluate(() => window.__errs);
const chain = async (page, key) => {
  const r = await call(page, 'getSnagChain', { issueKey: key });
  return r.ok ? r.data : undefined;
};
const panel = async (page, key, role, width) => {
  await page.goto(BASE + `?mock&role=${role}&view=panel&issue=${key}`, { waitUntil: 'load' });
  await page.getByTestId('chain').waitFor();
  void width;
};
const firstTime = async (page) => {
  const r = await call(page, 'getVpSummary', {});
  return r.ok ? r.data.numbers.provenFirstTime.sources : [];
};

/**
 * Walks the four screens: the photo (old proof beside it), Not fixed, the words and the step, then Dangerous now: No.
 * name: the timed action, from the tap on Send to result() (the screens before it are a person's own pace).
 */
async function notFixed(page, { step, shot = SHOT, double = false, name, result } = {}) {
  await page.getByTestId('recheck-open').click();
  await page.locator('[data-testid="recheck"][data-screen="photo"]').waitFor();
  ok((await count(page, '[data-testid="recheck-before"] img')) === 1, 'the photo screen shows the old proof photo small beside the new one');
  await pickPhoto(page, '[data-testid="recheck-file"]', shot);
  await page.getByTestId('recheck-new').waitFor();
  await page.getByTestId('recheck-next').click();
  await page.locator('[data-testid="recheck"][data-screen="verdict"]').waitFor();
  ok((await count(page, '[data-testid="recheck"] button.hl-btn')) === 2, 'the verdict screen is one decision: Not fixed or Still fixed');
  await page.getByTestId('recheck-notfixed').click();
  await page.locator('[data-testid="recheck"][data-screen="words"]').waitFor();
  await page.getByTestId('recheck-words').fill('Half the joint by the shower is still open');
  if (step !== undefined) await page.locator('[data-testid="recheck-step"]').selectOption(String(step));
  await page.getByTestId('recheck-words-next').click();
  await page.locator('[data-testid="recheck"][data-screen="danger"]').waitFor();
  const send = page.getByTestId('recheck-danger-no');
  const tap = () => (double ? send.dblclick() : send.click());
  if (name) await timed(name, tap, result);
  else await tap();
}

/** 1. A Proven item: the comeback is linked, the trail shows both photos, VP's proven first time drops. */
async function proven() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-8', '[data-testid="chain"]', { name: 'panel' });
  try {
    const before = await firstTime(page);
    ok(before.includes('HL-8'), `proven: HL-8 counts as proven first time before the re-check (${before.join(', ')})`);
    await notFixed(page, { step: 4, name: 'recheck-send', result: () => until(page, () => /came back as HL-\d+/.test(document.body.innerText)) });
    const msg = await text(page, '.hl-msg.success');
    ok(/^HL-8 came back as HL-\d+\. Someone else signs the fix\.$/.test(msg), `proven: the sent line names the comeback and who signs, and claims no notice nobody got ("${msg}")`);
    const c = await chain(page, 'HL-8');
    const back = c && c.cameBackAs;
    ok(!!back && c.snag.state === 'closed', `proven: HL-8 stays closed and links its comeback (${back})`);
    const bc = await chain(page, back);
    ok(bc && bc.snag.comebackOf === 'HL-8' && bc.snag.triage === 'accepted', `proven: the comeback is routed with step 4 marked (${bc ? bc.snag.triage : '?'})`);
    ok((await count(page, '[data-testid="came-back"]')) === 1 && /Came back as HL-\d+/.test(await text(page, '[data-testid="came-back"]')), 'proven: the Proven card says Came back as HL-x');
    // Compete review B 17 Dec: a closed item that came back is never the proven green; the card takes the comeback colour.
    const tone = await page.evaluate(() => { const j = document.querySelector('.hl-jobcard'); const c = document.querySelector('[data-testid="came-back"]'); return j && c ? `${j.dataset.state} ${getComputedStyle(c).color}` : ''; });
    ok(/^back rgb\((1[2-9]\d|2\d\d), \d{1,2}, \d{1,2}\)$/.test(tone), `proven: the closed card that came back is in the comeback colour, not green (${tone})`);
    ok((await count(page, '[data-testid="recheck-open"]')) === 0, 'proven: no second Re-check on an item that came back');
    // The trail: the re-check row shows the proof and the new photo side by side.
    await page.getByTestId('more').locator('summary').first().click();
    await page.getByTestId('more-trail').locator('summary').click();
    await page.getByTestId('trail-view-thread').click();
    const pair = await until(page, () => document.querySelectorAll('[data-testid="thread-recheck-pair"] img').length === 2, null, 8000);
    ok(pair, 'proven: the trail row shows both photos side by side');
    const after = await firstTime(page);
    ok(!after.includes('HL-8'), `proven: HL-8 leaves proven first time (${after.join(', ')})`);
    const s = await call(page, 'searchJql', { jql: 'project = "HL" AND ssfRaisedBy = currentUser() ORDER BY updated DESC' });
    const hl8 = s.ok ? s.data.issues.find((i) => i.key === 'HL-8') : undefined;
    ok(hl8 && hl8.properties['handoverlens.status'].word === 'came_back', `proven: My reports reads came_back for HL-8 (${s.ok ? JSON.stringify(hl8 ? hl8.properties : s.data.issues.length) : s.error.message})`);
    const e = await errors();
    ok(e.length === 0, `proven: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. Ready to sign: the step goes back, Done is refused until a new photo, an old photo is refused. */
async function readyToSign() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const acc = await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry tiles' });
    ok(acc.ok, `ready: QA accepts HL-10's claim (${acc.ok ? 'ok' : acc.error.message})`);
    ok((await chain(page, 'HL-10')).snag.state === 'chain_complete', 'ready: HL-10 is Ready to sign');
    await panel(page, 'HL-10', 'qa');
    await notFixed(page, { step: 8, name: 'recheck-reopen', result: () => until(page, () => /back to Being fixed/.test(document.body.innerText)) });
    const msg = await text(page, '.hl-msg.success');
    ok(/HL-10 is back to Being fixed\. Step 8 needs a new photo\./.test(msg), `ready: the sent line names the step ("${msg}")`);
    const c = await chain(page, 'HL-10');
    ok(c.snag.state === 'in_progress' && c.stages.find((s) => s.seq === 8).status === 'open', `ready: step 8 is open again (${c.snag.state}, ${c.stages.find((s) => s.seq === 8).status})`);
    ok(!c.gate.allowed, 'ready: the gate refuses Done by itself');
    await call(page, 'setActingRole', { role: 'qa', issueKey: 'HL-10' });
    const sign = await call(page, 'signAndClose', { issueKey: 'HL-10' });
    ok(!sign.ok, `ready: Sign and close is refused (${sign.ok ? 'signed' : sign.error.code})`);
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-10' });
    const up = await call(page, 'uploadPhoto', { issueKey: 'HL-10', dataUrl: `data:image/jpeg;base64,${SHOT2.buffer}` });
    const old = await call(page, 'recordStage', { issueKey: 'HL-10', seq: 8, photoKey: up.data.photoKey, capturedAt: new Date(Date.parse(c.snag.recheckAt) - 3600000).toISOString(), crew: 2, materialQty: 1 });
    ok(!old.ok && /before the re-check/.test(old.error.message), `ready: a redo photo taken before the re-check is refused (${old.ok ? 'recorded' : old.error.message})`);
    const e = await errors();
    ok(e.length === 0, `ready: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 3. A phone capture that is the same as HL-3: closed as a duplicate, merged onto HL-3's trail, never No defect. */
async function duplicate() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Master bath', text: 'Water under the shower screen again', dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    ok(cap.ok, `dup: the phone capture lands (${cap.ok ? cap.data.issueKey : cap.error.message})`);
    const key = cap.data.issueKey;
    await panel(page, key, 'qa');
    await page.getByTestId('same-open').click();
    await page.getByTestId('same-of').fill('HL-3');
    await timed('same-send', () => page.getByTestId('same-send').click(), () => until(page, () => /Closed as the same as HL-3/.test(document.body.innerText)));
    const c = await chain(page, key);
    ok(c.snag.duplicateOf === 'HL-3' && c.snag.state === 'no_defect' && c.snag.triageNote === 'Same as HL-3', `dup: ${key} closes as the same as HL-3`);
    const t = await call(page, 'getItemThread', { issueKey: 'HL-3' });
    ok(t.ok && t.data.rows.some((r) => r.words === `Reported again as ${key}` && r.evidence.photoKey), 'dup: HL-3\'s trail carries the report and its photo');
    const s = await call(page, 'searchJql', { jql: 'project = "HL" AND ssfRaisedBy = currentUser() ORDER BY updated DESC' });
    const row = s.ok ? s.data.issues.find((i) => i.key === key) : undefined;
    ok(row && row.properties['handoverlens.status'].sameAs === 'HL-3' && row.properties['handoverlens.status'].word === 'fixing', `dup: My reports shows it as HL-3's word, same as HL-3 (${row ? JSON.stringify(row.properties['handoverlens.status']) : 'missing'})`);
    const e = await errors();
    ok(e.length === 0, `dup: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 4. Wrong unit: QA moves a capture before the first step; HL-3 (steps recorded) cannot move. Plus the phone's clip. */
async function wrongUnit() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Master bath', text: 'Cracked tile by the tub', pointFound: true, clip: true, dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    const key = cap.data.issueKey;
    await panel(page, key, 'qa');
    // The clip plays in place (wave 2B): Play under the photo, by keyboard, then the video itself; Close puts Play back.
    ok((await count(page, `[data-testid="clip-play-${key}"]`)) === 1 && (await count(page, 'video')) === 0, 'clip: Play the clip sits under the photo, and nothing is loaded before the tap');
    await page.evaluate((k) => document.querySelector(`[data-testid="clip-play-${k}"]`).focus(), key);
    await timed('clip-play', () => page.keyboard.press('Enter'), visible(page, `[data-testid="clip-video-${key}"] video`));
    const vid = await page.evaluate((k) => { const v = document.querySelector(`[data-testid="clip-video-${k}"] video`); return { src: v.src.slice(0, 5), controls: v.controls, inline: v.playsInline }; }, key);
    ok(vid.src === 'blob:' && vid.controls && vid.inline, `clip: the clip plays in the panel, with controls (${JSON.stringify(vid)})`);
    ok(await until(page, (k) => document.querySelector(`[data-testid="clip-video-${k}"] video`).readyState >= 2, key, 8000), 'clip: the preview clip decodes (a picture shows)');
    await page.getByTestId(`clip-close-${key}`).click();
    ok((await count(page, 'video')) === 0 && (await count(page, `[data-testid="clip-play-${key}"]`)) === 1, 'clip: Close the clip puts Play back');
    const cu = await chain(page, key);
    ok(/\/secure\/attachment\/\d+\/clip\.mp4$/.test(cu.clipUrl ?? ''), 'clip: the Jira attachment link is kept as the fallback');
    // On the list rows (a phone): the row keeps its own tap, Play sits beside it and opens the clip under the row.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + '?mock&role=qa&tab=site', { waitUntil: 'load' });
    await page.getByTestId(`approval-${key}`).waitFor();
    const rowPlay = await page.evaluate((k) => { const p = document.querySelector(`[data-testid="clip-play-${k}"]`); const r = document.querySelector(`[data-testid="approval-${k}"]`); const b = p?.getBoundingClientRect(); return { there: !!p && !r.contains(p), size: b ? Math.round(Math.min(b.width, b.height)) : 0, others: document.querySelectorAll('[data-testid^="clip-play-"]').length }; }, key);
    ok(rowPlay.there && rowPlay.size >= 44 && rowPlay.others === 1, `clip: the phone capture's row has Play beside it, 44 px, and no other row has one (${JSON.stringify(rowPlay)})`);
    await page.getByTestId(`clip-play-${key}`).click();
    ok(await until(page, (k) => !!document.querySelector(`[data-testid="clip-video-${k}"] video`), key, 8000) && (await count(page, '[data-testid="chain"]')) === 0, 'clip: Play on the row opens the clip under the row, not the item');
    ok((await sideways(page)).scroll <= 0, 'clip: the row with its clip open does not scroll sideways at 390 px');
    await page.getByTestId(`clip-close-${key}`).click();
    await page.getByTestId(`approval-${key}`).click();
    ok(await until(page, () => !!document.querySelector('[data-testid="chain"]'), null, 8000), 'clip: the row itself still opens the item');
    // The contractor's queue after triage: the same Play on its row.
    await call(page, 'triageSnag', { issueKey: key, decision: 'accept', discipline: 'plumbing', room: 'Master bath' });
    await page.goto(BASE + '?mock&persona=contractor&company=AquaSeal%20Contractors', { waitUntil: 'load' });
    // Accepted and waiting on the site team for its plan: that part of the queue is folded, so open it as a person would.
    await page.getByTestId('queue-waiting-show').click();
    const inQueue = await until(page, (k) => !!document.querySelector(`[data-testid="qcard-${k}"]`), key, 10000);
    ok(inQueue && (await count(page, `[data-testid="clip-play-${key}"]`)) === 1, `clip: the contractor's queue row has Play too (${inQueue})`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '?mock&persona=developer&role=qa', { waitUntil: 'load' });
    await page.locator('[data-testid="dashboard"]').waitFor();
    await panel(page, key, 'qa');
    await page.getByTestId('move-open').click();
    await page.locator('[data-testid="move-unit"] option[value="A-12-1202"]').waitFor({ state: 'attached' });
    await page.locator('[data-testid="move-unit"]').selectOption('A-12-1202');
    await page.locator('[data-testid="move-room"]').selectOption('Living');
    await timed('move-send', () => page.getByTestId('move-send').click(), () => until(page, () => /Moved to Unit/.test(document.body.innerText)));
    const c = await chain(page, key);
    ok(c.snag.unitId === 'A-12-1202' && c.snag.room === 'Living' && c.snag.rawText === 'Cracked tile by the tub', `move: moved with the words kept (${c.snag.unitId} ${c.snag.room})`);
    const late = await call(page, 'moveItem', { issueKey: 'HL-3', unitId: 'A-12-1202', room: 'Living' });
    ok(!late.ok && /Steps were recorded/.test(late.error.message), `move: an item with a step recorded cannot move (${late.ok ? 'moved' : late.error.message})`);
    await panel(page, 'HL-3', 'qa');
    ok((await count(page, '[data-testid="move-open"]')) === 0, 'move: no Wrong place link once a step is recorded');
    const th = await call(page, 'getItemThread', { issueKey: key });
    ok(th.ok && th.data.rows[0].words === 'Captured on the phone, pointed at the spot', `clip: the trail notes pointed at the spot (${th.ok ? th.data.rows[0].words : ''})`);
    const e = await errors();
    ok(e.length === 0, `move: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 5. No access: one tap on Couldn't get in, a fact on the trail; and an item moved out of Done in Jira asks QA. */
async function noAccess() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-1', '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.getByTestId('recheck-open').click();
    await page.getByTestId('recheck-noaccess').click();
    await until(page, () => /could not get in|asked for a time/.test(document.body.innerText));
    const t = await call(page, 'getItemThread', { issueKey: 'HL-1' });
    ok(t.ok && t.data.rows.some((r) => r.words === 'Tried to re-check: no access'), 'access: the trail says Tried to re-check: no access');
    ok((await chain(page, 'HL-1')).snag.state === 'closed', 'access: nothing else changes');
    const moved = await call(page, 'jiraMove', { issueKey: 'HL-18', to: 'new' });
    ok(moved.ok && moved.data.seen === 'reopened', `jira: moving HL-18 out of Done in Jira is noticed (${moved.ok ? moved.data.seen : moved.error.message})`);
    await panel(page, 'HL-18', 'qa');
    ok(/Jira says HL-18 is open again/.test(await text(page, '[data-testid="recheck-ask"]')), 'jira: QA sees Re-check it?');
    const e = await errors();
    ok(e.length === 0, `access: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edges: the contractor and the owner cannot re-check; the re-checker cannot sign; a double tap; 390 px; no shift. */
async function edges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=contractor&view=panel&issue=HL-8', '[data-testid="chain"]', { width: 390, name: 'panel' });
  try {
    ok((await count(page, '[data-testid="recheck-open"]')) === 0, 'edge: the contractor sees no Re-check');
    await call(page, 'setActingRole', { role: 'contractor', issueKey: 'HL-8' });
    const up = await call(page, 'uploadPhoto', { issueKey: 'HL-8', dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    const crew = await call(page, 'recheckItem', { issueKey: 'HL-8', verdict: 'not_fixed', photoKey: up.data.photoKey, capturedAt: new Date().toISOString(), note: 'Still loose at the box' });
    ok(!crew.ok, `edge: the contractor's re-check is refused (${crew.ok ? 'accepted' : crew.error.code})`);
    await call(page, 'setPersonaView', { persona: 'tenant', unitId: 'A-05-0504' });
    const owner = await call(page, 'recheckItem', { issueKey: 'HL-8', verdict: 'not_fixed', photoKey: up.data.photoKey, capturedAt: new Date().toISOString(), note: 'Still loose at the box' });
    ok(!owner.ok && owner.error.code === 'FORBIDDEN_ROLE', `edge: the owner's re-check is refused (${owner.ok ? 'accepted' : owner.error.code})`);
    await call(page, 'setPersonaView', { persona: 'developer' });

    // The witness re-checks at 390 px with a double tap on Send: one comeback, no sideways scroll, no layout shift.
    await panel(page, 'HL-8', 'qa');
    await notFixed(page, { double: true, step: 4 });
    await until(page, () => /came back as HL-\d+/.test(document.body.innerText));
    await page.waitForTimeout(600);
    const c = await chain(page, 'HL-8');
    const all = [];
    for (let i = 28; i <= 32; i++) {
      const x = await chain(page, `HL-${i}`);
      if (x && x.snag.comebackOf === 'HL-8') all.push(x.snag.issueKey);
    }
    ok(all.length === 1 && all[0] === c.cameBackAs, `edge: a double tap on Send makes one comeback (${all.join(', ')})`);
    const side = await sideways(page);
    ok(side.scroll <= 0, `edge: 390 px, no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    const shift = await shiftSoFar(page);
    ok(shift.total === 0, `edge: layout shift 0 through the re-check (${shift.total.toFixed(3)} ${shift.big})`);
    // The re-checker cannot sign the comeback before it is fixed: raising it is not fix work, so the gate holds it.
    await call(page, 'setActingRole', { role: 'qa', issueKey: c.cameBackAs });
    const sign = await call(page, 'signAndClose', { issueKey: c.cameBackAs, demoOverride: true });
    ok(!sign.ok && sign.error.code === 'GATE_BLOCKED', `edge: the re-checker cannot sign the comeback before it is fixed (${sign.ok ? 'signed' : sign.error.message})`);
    const e = await errors();
    ok(e.length === 0, `edge: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 390 px: each re-check screen fits with no sideways scroll and no layout shift. */
async function narrow() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-1', '[data-testid="chain"]', { width: 390, name: 'panel' });
  try {
    await page.getByTestId('recheck-open').click();
    await pickPhoto(page, '[data-testid="recheck-file"]', SHOT);
    await page.getByTestId('recheck-new').waitFor();
    for (const [btn, screen] of [['recheck-next', 'verdict'], ['recheck-notfixed', 'words']]) {
      await page.getByTestId(btn).click();
      await page.locator(`[data-testid="recheck"][data-screen="${screen}"]`).waitFor();
      const side = await sideways(page);
      ok(side.scroll <= 0, `390: the ${screen} screen has no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    }
    const shift = await shiftSoFar(page);
    ok(shift.total === 0, `390: layout shift 0 (${shift.total.toFixed(3)} ${shift.big})`);
    const e = await errors();
    ok(e.length === 0, `390: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * Marked fixed, still visible: a closed item whose re-check photo the AI still sees the defect on gets one amber line
 * on its before and after. It changes nothing: the item stays as QA left it. An item still being fixed gets no line.
 */
async function stillVisible() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'panel' });
  try {
    // A quick fix on site photos (no demo samples, so the AI check runs): raised, accepted, after photo, signed.
    const shot = (s) => `data:image/jpeg;base64,${s.buffer}`;
    const cap = await call(page, 'phoneCapture', { unitId: 'A-12-1204', room: 'Kitchen', text: 'Paint scuffed on the hallway wall by the door', dataUrl: shot(SHOT) });
    const k = cap.ok ? cap.data.issueKey : '';
    await asRole(page, k, 'qa', 'setSeverity', { severity: 'cosmetic' });
    await asRole(page, k, 'qa', 'triageSnag', { decision: 'accept', discipline: 'architectural', room: 'Kitchen' });
    const up = await asRole(page, k, 'contractor', 'uploadPhoto', { dataUrl: shot(SHOT2) });
    const rec = up.ok ? await asRole(page, k, 'contractor', 'recordStage', { seq: 1, photoKey: up.data.photoKey, capturedAt: await previewNow(page), doorCode: (await chain(page, k)).demoDoorCode }) : up;
    const sg = await asRole(page, k, 'qa', 'signAndClose', {});
    ok(rec.ok && sg.ok, `still visible: ${k} was signed and closed (${sg.ok ? sg.data.state : sg.error.message})`);
    await call(page, 'setActingRole', { role: 'qa' });
    // ?compare=still_there: the preview's AI check answers that the defect still shows.
    await page.goto(BASE + `?mock&role=qa&compare=still_there&view=panel&issue=${k}`, { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    const shown = await until(page, () => !!document.querySelector('[data-testid="ba-still-visible"]'), null, 10000);
    const line = shown ? (await text(page, '[data-testid="ba-still-visible"]')).trim() : '';
    ok(line === 'Marked fixed, still visible.', `still visible: the closed ${k} says "Marked fixed, still visible." ("${line}")`);
    const tone = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="ba-still-visible"]');
      if (!el) return { same: false };
      const probe = document.createElement('span');
      probe.style.color = 'var(--hl-fixing-text)';
      el.parentElement.appendChild(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return { same: getComputedStyle(el).color === want, got: getComputedStyle(el).color };
    });
    ok(tone.same, `still visible: the line is in the Suspicious tone (${tone.got})`);
    const c = await chain(page, k);
    ok(c && c.snag.state === 'closed', `still visible: the flag changes nothing, ${k} stays closed (${c && c.snag.state})`);
    await page.goto(BASE + '?mock&role=qa&compare=still_there&view=panel&issue=HL-19', { waitUntil: 'load' });
    await page.locator('[data-testid="ba-card"]').waitFor();
    ok((await count(page, '[data-testid="ba-still-visible"]')) === 0, 'still visible: an item still being fixed has no flag');
    const e = await errors();
    ok(e.length === 0, `still visible: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { proven, readyToSign, duplicate, wrongUnit, noAccess, edges, narrow, stillVisible };
export default async function () {
  for (const [name, fn] of Object.entries(GROUPS)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}
