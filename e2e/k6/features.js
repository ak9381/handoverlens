// The features built after the first k6 suite (13 Dec), each as a journey clicked as a person would, with the time from
// each click to its visible result. Run: k6 run e2e/k6/features.js (HL_ONLY=book runs one; see e2e/k6/README.md).
import { browser } from 'k6/browser';
import encoding from 'k6/encoding';
import { BASE, browserScenario, thresholds, openPage, timed, visible, text, count, ok, until, call, asRole, sendVideo, previewWait, shiftSoFar, seedPhoto, pickPhoto, sideways, bannedMarks } from './lib.js';

const OPENED = seedPhoto(open, 'opened-e');
export const CSV_GOOD = 'unit,room,trade,description\n101,Bath,plumbing,"Grout cracked, two tiles loose by the tub"\n102,Kitchen,electrical,Outlet by the sink is dead\n201,Living,HVAC,No air from the vent\n999,Bath,plumbing,Leak under the sink\n';
export const csvFile = (body, name = 'punch.csv') => ({ name, mimeType: 'text/csv', buffer: encoding.b64encode(body) });

const ACTIONS = [
  'wizard-sample-drawings', 'wizard-place-rooms', 'room-drag', 'room-nudge', 'book-run', 'book-ask', 'book-check', 'book-apply',
  'csv-import', 'csv-retry',
  'triage-open', 'brief-ask', 'brief-accept-refused', 'brief-accept-override',
  'procedure-approve-refused', 'procedure-approve', 'tighten-approve', 'comeback-mark', 'comeback-correct',
  'hold-refused', 'hold-record',
  'tab-agent',
  'claim-open', 'override-open',
  'loop-trail-open', 'loop-thread', 'loop-witness',
  'vp-tab', 'vp-list', 'vp-num-open', 'vp-key-thread', 'vp-ask', 'vp-rollup', 'trail-open', 'trail-pick', 'vp-gadget', 'vp-report',
  'walk-ask', 'walk-accept',
  'demo-progress-first', 'settings-import',
  'fixer-join', 'fixer-tab', 'fixer-approve', 'fixer-reply',
  'ba-drag', 'ba-key', 'ba-stop', 'ba-ends', 'ba-replay-open',
];
// Bringing the demo back reloads 27 seeded punch items behind a progress line: a batch job a person watches, held to
// the 3 s first-screen budget rather than the 1 s tap budget.
const BATCH = ['demo-back'];
// The gadget's Ask with Rovo off loads the whole SmartSnagFix page on its VP tab: a first screen, not a tap.
const PAGE = ['vp-gadget-ask'];
const t = thresholds(ACTIONS);
for (const a of [...BATCH, ...PAGE]) t[`action_ms{action:${a}}`] = ['max<3000'];
export const options = { scenarios: { features: browserScenario({ maxDuration: '6m' }) }, thresholds: t };

/** A box's place on the plan, in percent of the image, read from its style. */
export const boxAt = (page, room) =>
  page.evaluate((r) => {
    const el = document.querySelector(`[data-testid="room-box-${r}"]`);
    return el ? Object.fromEntries(['left', 'top', 'width', 'height'].map((k) => [k, parseFloat(el.style[k])])) : null;
  }, room);
const inside = (b) => !!b && b.left >= 0 && b.top >= 0 && b.left + b.width <= 100.01 && b.top + b.height <= 100.01;

/** Setup wizard, own building, up to the units step with the sample drawings in. */
export async function toUnits(page, name = 'Maple Court') {
  await page.getByTestId('setup-own').click();
  await page.getByTestId('kind-building').click();
  await page.getByTestId('prop-name').fill(name);
  await page.getByTestId('next').click();
  await page.getByTestId('floors').fill('3');
  await page.getByTestId('per-floor').fill('2');
}
/** Setup to the done screen with the sample drawings: the book is written. */
export async function toDone(page) {
  await toUnits(page);
  await page.getByTestId('sample-drawings').click();
  await page.getByTestId('next-rooms').click();
  await page.getByTestId('room-boxes').waitFor();
  await page.getByTestId('create').click();
  await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
}

/**
 * A person edits a unit type page's Rooms table in Confluence (the mock's Confluence lives in IndexedDB between
 * loads): adds one room, takes one off. The page reloads after, so the app reads the edited page.
 */
export async function editTypePage(page, title, add, remove) {
  return page.evaluate(([title, add, remove]) => new Promise((resolve) => {
    const req = indexedDB.open('handoverlens-mock', 1);
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction('kv').objectStore('kv').get('state-v3');
      get.onsuccess = () => {
        const v = get.result;
        const entry = v.confluence.pages.find(([, p]) => p.title === title);
        if (!entry) return resolve(`no page "${title}"`);
        const p = entry[1];
        p.body = p.body.replace(new RegExp(`<tr><td>${remove}</td><td>[^<]*</td></tr>`), '').replace(/<\/tbody><\/table>$/, `<tr><td>${add}</td><td>No</td></tr></tbody></table>`);
        p.version += 1;
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, 'state-v3');
        tx.oncomplete = () => resolve('ok');
      };
    };
    req.onerror = () => resolve('no database');
  }), [title, add, remove]);
}

/** 1 and 2. The property book wizard, the book card, Ask Rovo, the CSV import, then Check page changes in Settings. */
export async function book() {
  const { context, page, errors } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  try {
    await toUnits(page);
    await timed('wizard-sample-drawings', () => page.getByTestId('sample-drawings').click(), () => until(page, () => /Type A[\s\S]*Type B/.test(document.querySelector('[data-testid="unit-types"]')?.innerText ?? '')));
    ok(/Type A[\s\S]*Type B/.test(await text(page, '[data-testid="unit-types"]')), 'book: sample drawings give Type A and Type B');
    await timed('wizard-place-rooms', () => page.getByTestId('next-rooms').click(), visible(page, '[data-testid^="room-box-"]'));
    ok((await count(page, '[data-testid^="room-box-"]')) === 6, `book: 6 room boxes on the Type A drawing (${await count(page, '[data-testid^="room-box-"]')})`);

    // Drag a box with the mouse; the move is drawn on the next frame.
    const b0 = await boxAt(page, 'Balcony');
    const bb = await page.getByTestId('room-box-Balcony').boundingBox();
    await timed('room-drag', async () => {
      await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
      await page.mouse.down();
      await page.mouse.move(bb.x + bb.width / 2 + 30, bb.y + bb.height / 2 + 20, { steps: 5 });
      await page.mouse.up();
    }, () => page.waitForFunction((l) => parseFloat(document.querySelector('[data-testid="room-box-Balcony"]').style.left) > l, { timeout: 3000 }, b0.left));
    const b1 = await boxAt(page, 'Balcony');
    ok(b1.left > b0.left && b1.top > b0.top && inside(b1), `book: a box drags and stays on the drawing (${JSON.stringify(b0)} to ${JSON.stringify(b1)})`);
    // Keyboard: an arrow nudges the box 1%.
    await page.getByTestId('room-box-Balcony').focus();
    await timed('room-nudge', () => page.keyboard.press('ArrowDown'), () => page.waitForFunction((t) => Math.abs(parseFloat(document.querySelector('[data-testid="room-box-Balcony"]').style.top) - t - 1) < 0.01, { timeout: 3000 }, b1.top));
    ok(true, 'book: an arrow key nudges the focused box 1%');

    await timed('book-run', () => page.getByTestId('create').click(), visible(page, '[data-testid="setup-done"]', 20000));
    const bookLine = await page.evaluate(() => [...document.querySelectorAll('.hl-runlist li')].map((l) => `${l.className}: ${l.innerText}`).find((x) => /Property book/.test(x)) ?? '');
    ok(/\bok\b/.test(bookLine) && /4 pages in Confluence/.test(bookLine) && (await count(page, '.hl-runlist li.fail')) === 0, `book: Run writes the property book, 4 pages, no line failed (${bookLine.replace(/\s+/g, ' ')})`);
    ok((await text(page, '[data-testid="book-page"]')) === 'Open the property book (4 pages)', 'book: the card is one link to the book (4 pages)');
    await timed('book-ask', () => page.getByTestId('book-ask').click(), visible(page, '[data-testid="book-answer"]'));
    const answer = await text(page, '[data-testid="book-answer"]');
    const cite = await page.evaluate(() => [...document.querySelectorAll('[data-testid="book-answer"] a.hl-cite-tag')].map((a) => `${a.textContent}|${a.getAttribute('href')}`));
    ok(/Unit 101 is Type A/.test(answer) && /Rovo action/.test(answer), `book: Ask Rovo answers with the unit type, labelled local preview (${answer.slice(0, 120)})`);
    ok(cite.length === 1 && /^Maple Court: Type A, version 1\|https:\/\//.test(cite[0]), `book: the answer cites the Type A page and its version (${cite.join(', ')})`);

    // 2. Punch items from a CSV: three good rows, one unknown unit listed with its reason.
    await page.getByTestId('punch-import-open').click();
    await page.setInputFiles('[data-testid="punch-csv"]', csvFile(CSV_GOOD));
    await timed('csv-import', () => page.getByTestId('punch-import-go').click(), visible(page, '[data-testid="punch-result"]', 20000));
    ok((await text(page, '[data-testid="punch-result"]')).trim() === '3 punch items added.', `csv: 3 punch items added (${await text(page, '[data-testid="punch-result"]')})`);
    const bad = await page.evaluate(() => [...document.querySelectorAll('[data-testid="punch-bad"] li')].map((l) => l.innerText));
    ok(bad.length === 1 && /Row 5: Unit 999 is not in this property\./.test(bad[0]), `csv: the bad row is listed with its reason (${bad.join(' | ')})`);
    ok(await page.getByTestId('punch-import-go').isDisabled(), 'csv: Import is off once the items are in');
    // The same file again, the way the screen's own call sends it: nothing new is raised.
    const again = await call(page, 'importPunchItems', { csv: CSV_GOOD, from: 0 });
    ok(again.ok && again.data.created.length === 0 && (again.data.already ?? []).length === 3, `csv: the same file twice raises nothing new (${again.ok ? `${again.data.created.length} new, ${(again.data.already ?? []).length} already` : again.error.message})`);

    // Check page changes: a person added Study and took Balcony off the Type A page in Confluence.
    const edited = await editTypePage(page, 'Maple Court: Type A', 'Study', 'Balcony');
    ok(edited === 'ok', `book: the Type A page is edited in the preview's Confluence (${edited})`);
    await page.goto(BASE + '?mock', { waitUntil: 'load' });
    await page.getByTestId('open-settings').waitFor();
    await page.getByTestId('open-settings').click();
    await page.getByTestId('tab-layouts').click();
    await page.getByTestId('book-check').waitFor();
    await timed('book-check', () => page.getByTestId('book-check').click(), visible(page, '[data-testid="book-diff"]'));
    const changes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="book-change"] > span')].map((s) => s.textContent));
    ok(changes.join(',') === 'Added Study,Removed Balcony' || changes.join(',') === 'Removed Balcony,Added Study', `book: Check page changes lists both edits (${changes.join(', ')})`);
    ok(await page.getByTestId('book-apply').isDisabled(), 'book: Apply waits until each change is accepted or rejected');
    await page.locator('[data-testid="book-change"]', { hasText: 'Added Study' }).getByRole('button', { name: 'Accept' }).click();
    await page.locator('[data-testid="book-change"]', { hasText: 'Removed Balcony' }).getByRole('button', { name: 'Reject' }).click();
    await timed('book-apply', () => page.getByTestId('book-apply').click(), () => until(page, () => /applied\. Rooms now:/.test(document.querySelector('[data-testid="property-book"]')?.innerText ?? '')));
    const rooms = ((await text(page, '[data-testid="property-book"]')).match(/Rooms now: ([^.]*)\./) || [])[1] || '';
    ok(/Study/.test(rooms) && /Balcony/.test(rooms), `book: accepted Study is added, rejected Balcony stays (${rooms})`);
    ok((await count(page, '[data-testid="book-diff"]')) === 0, 'book: the applied page leaves the list');
    const errs = await errors();
    ok(errs.length === 0, `book: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. The CSV import's "Try the rest again": the service refuses the first try (the person is not QA), then the retry adds the rows. */
export async function csvRetry() {
  const { context, page, errors } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  try {
    await toDone(page);
    await page.getByTestId('punch-import-open').click();
    await page.setInputFiles('[data-testid="punch-csv"]', csvFile(CSV_GOOD));
    // The failure is the service's own refusal: only QA raises punch items, and the preview acts as the approver now.
    const swap = await call(page, 'setActingRole', { role: 'approver' });
    ok(swap.ok, `csv retry: the preview can act as the approver (${swap.ok ? 'ok' : swap.error.message})`);
    await page.getByTestId('punch-import-go').click();
    const stopped = await page.getByTestId('punch-import-retry').waitFor({ timeout: 5000 }).then(() => true, () => false);
    ok(stopped && /Only the site engineer raises punch items/.test(await text(page, '[data-testid="punch-import"] .hl-msg.error')), `csv retry: a failed batch says why and offers Try the rest again ("${await text(page, '[data-testid="punch-import"] .hl-msg.error')}")`);
    await call(page, 'setActingRole', { role: 'qa' });
    if (stopped) await timed('csv-retry', () => page.getByTestId('punch-import-retry').click(), visible(page, '[data-testid="punch-result"]', 20000));
    ok((await text(page, '[data-testid="punch-result"]')).trim() === '3 punch items added.', `csv retry: the rest go in after the retry (${await text(page, '[data-testid="punch-result"]')})`);
    ok((await count(page, '[data-testid="punch-import"] .hl-msg.error')) === 0, 'csv retry: the error line clears once the retry works');
    const errs = await errors();
    ok(errs.length === 0, `csv retry: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

export const BRIEF_WORDS = 'Water drips from the ceiling light by the shower, baseboard outside damp';
/** The owner of A-12-1204 reports a problem in the Hall bath (the service call the owner's Send makes); returns its key. */
export async function ownerReports(page, words = BRIEF_WORDS) {
  await call(page, 'setPersonaView', { persona: 'tenant', unitId: 'A-12-1204' });
  const r = await call(page, 'tenantRaiseSnag', { room: 'Hall bath', description: words });
  await call(page, 'setPersonaView', { persona: 'developer' });
  return r.ok ? r.data.ref : `none (${r.error.message})`;
}
/** Site tab: open every folded group of "waiting on your team", so each item's own row is there to click. */
export async function showWaiting(page) {
  await page.getByTestId('approvals').waitFor();
  for (let i = 0; i < 6; i++) {
    const g = page.locator('[data-testid="approval-group"][aria-expanded="false"]');
    if (!(await g.count())) break;
    await g.first().click();
  }
}

/** 3. QA triages an owner's report: the resident brief, Rovo's proposed change, accept refused for the proposer, then accepted. */
export async function brief() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const ref = await ownerReports(page);
    ok(/^HL-\d+$/.test(ref), `brief: the owner's report is logged (${ref})`);
    await page.goto(BASE + '?mock&tab=site', { waitUntil: 'load' });
    await showWaiting(page);
    const row = await text(page, `[data-testid="approval-${ref}"]`);
    ok(/triage|owner|report/i.test(row) && /Hall bath/.test(row), `brief: the triage queue lists the report with its room (${row.replace(/\s+/g, ' ')})`);
    await timed('triage-open', () => page.getByTestId(`approval-${ref}`).first().click(), visible(page, '[data-testid="resident-brief"]'));
    ok((await text(page, '[data-testid="brief-words"]')).includes(BRIEF_WORDS), "brief: the owner's words are quoted unchanged");
    ok(/The owner picked Hall bath/.test(await text(page, '[data-testid="brief-room"]')) && /"water"/.test(await text(page, '[data-testid="brief-trade"]')), 'brief: each row says where it came from');
    ok(/MS-WP-03, step 1/.test(await text(page, '[data-testid="brief-procedure"]')), 'brief: the procedure row cites page and step');
    ok(/^Urgent\s*No/.test(await text(page, '[data-testid="brief-urgent"]')), 'brief: the rules did not mark it urgent');
    await timed('brief-ask', () => page.getByTestId('ask-resident').click(), visible(page, '[data-testid="draft-urgent"]'));
    ok(/Urgent: Yes/.test(await text(page, '[data-testid="draft-urgent"]')) && /^Urgent\s*No/.test(await text(page, '[data-testid="brief-urgent"]')), 'brief: the proposed change waits; nothing changes until a person accepts');
    await timed('brief-accept-refused', () => page.getByTestId('draft-accept-urgent').click(), () => until(page, () => /a different site engineer has to accept it/.test(document.querySelector('.hl-drawer')?.innerText ?? '')));
    ok(/a different site engineer has to accept it/.test(await text(page, '.hl-drawer')), 'brief: the person who asked Rovo cannot accept its proposal');
    // Mock mode is one person: the labelled demo override plays the second QA, as e2e/shots.mjs does.
    await timed('brief-accept-override', () => page.getByTestId('demo-override').click(), () => until(page, () => /^Urgent\s*Yes/.test(document.querySelector('[data-testid="brief-urgent"]')?.innerText ?? '')));
    ok(/^Urgent\s*Yes[\s\S]*The site engineer accepted a proposed change/.test(await text(page, '[data-testid="brief-urgent"]')) && /accepted/.test(await text(page, '[data-testid="draft-urgent"]')), `brief: another QA accepts; the row says why it changed (${(await text(page, '[data-testid="brief-urgent"]')).replace(/\s+/g, ' ')})`);
    await page.locator('.hl-drawer').getByRole('button', { name: 'Accept', exact: true }).click();
    ok(await until(page, () => !document.querySelector('[data-testid="triage"]'), null, 5000), 'brief: QA accepts the report and the triage box goes');
    const errs = await errors();
    ok(errs.length === 0, `brief: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Mock mode: the owner of a unit answers "Is it fixed? No" on a closed item; returns the comeback's key. */
export async function ownerSaysNotFixed(page, unitId, ref, note) {
  await call(page, 'setPersonaView', { persona: 'tenant', unitId });
  const r = await call(page, 'tenantConfirmFixed', { ref, fixed: false, note });
  await call(page, 'setPersonaView', { persona: 'developer' });
  return r.ok ? r.data.comeback : JSON.stringify(r);
}
/**
 * Mock mode: the contractor records steps through the service as the app does (a distinct photo each, the preview's
 * capture time, the unit's door code). Returns a spare photo for a root cause and each step's result. approve: a
 * critical step's video is sent and the site engineer approves it (service calls as those people), so the next opens.
 */
export function recordSteps(page, issueKey, steps, { approve = false } = {}) {
  return page.evaluate(async ([issueKey, steps, approve]) => {
    for (let t = 0; !window.__hlTest && t < 200; t++) await new Promise((r) => setTimeout(r, 100));
    const { call, previewNow } = window.__hlTest;
    await call('setActingRole', { role: 'contractor', issueKey });
    const upload = async (n) => {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const g = c.getContext('2d');
      g.fillStyle = `rgb(${(n * 37) % 255},${(n * 91) % 255},${Date.now() % 255})`;
      g.fillRect(0, 0, 3 + (n % 12), 4);
      // A corner pixel from the clock and a page counter: the same step on two items is never the same photo (the
      // color alone repeats every 255 ms, and the server refuses a reused photo).
      const t = Date.now();
      window.__hlShot = (window.__hlShot ?? 0) + 1;
      g.fillStyle = `rgb(${(t >> 8) % 256},${(t >> 16) % 256},${window.__hlShot % 256})`;
      g.fillRect(15, 15, 1, 1);
      const up = await call('uploadPhoto', { issueKey, dataUrl: c.toDataURL('image/png') });
      return up.ok ? up.data.photoKey : '';
    };
    const rcaPhoto = await upload(99);
    const door = (await call('getSnagChain', { issueKey })).data?.demoDoorCode;
    const results = [];
    for (const s of steps) {
      const r = await call('recordStage', { issueKey, ...s, photoKey: await upload(s.seq), capturedAt: previewNow(), ...(door ? { doorCode: door } : {}) });
      results.push(r.ok ? 'ok' : `${s.seq}: ${r.error.message}`);
      if (approve && r.ok && r.data.status === 'witness_pending') {
        const frames = [];
        for (let i = 0; i < 6; i++) {
          const c = document.createElement('canvas');
          c.width = c.height = 32;
          const g = c.getContext('2d');
          g.fillStyle = `rgb(${(s.seq * 40 + i * 30) % 255},${(Date.now() + i * 17) % 255},${(i * 61) % 255})`;
          g.fillRect(0, 0, 32, 32);
          const up = await call('uploadPhoto', { issueKey, dataUrl: c.toDataURL('image/jpeg', 0.9) });
          if (up.ok) frames.push(up.data.photoKey);
        }
        await call('inspectVideo', { issueKey, seq: s.seq, frames, transcript: 'Done as the procedure says.' });
        await call('setActingRole', { role: 'qa', issueKey });
        await call('witnessStage', { issueKey, seq: s.seq, decision: 'witnessed', ...(s.crew !== undefined ? { crewSeen: s.crew } : {}), demoOverride: true });
        await call('setActingRole', { role: 'contractor', issueKey });
      }
    }
    return { rcaPhoto, results };
  }, [issueKey, steps, approve]);
}
const stepRows = (page) => count(page, '[data-testid^="step-row-"]');

/**
 * 4a. Procedure learns a step: Rovo's draft, the proposer refused, a different approver approves; a new item cannot
 * leave out the new step, an older item keeps its version. Then QA corrects a comeback's failed step.
 */
export async function procedureStep() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const words = { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19,HL-23,HL-24', reading: 'All three came back where the tile meets the tub or shower: the grout at that joint cracked.' };
    const draft = await asRole(page, undefined, 'qa', 'proposeProcedureChange', words);
    ok(draft.ok && draft.data.status === 'draft' && draft.data.stepNo === 9, `procedure: Rovo's new step is saved as a draft only (${draft.ok ? draft.data.status : draft.error.message})`);
    await page.goto(BASE + '?mock&role=approver&tab=site', { waitUntil: 'load' });
    const card = '[data-testid="procedure-change-MS-WP-03"]';
    ok(await page.locator(card).waitFor().then(() => true, () => false), 'procedure: the approver sees the Procedure changes card on the Site tab');
    ok(/Seal the shower wall joint/.test(await text(page, `${card} [data-testid="proposed-step"]`)) && /HL-19[\s\S]*HL-23[\s\S]*HL-24/.test(await text(page, `${card} .hl-pc-cites`)), 'procedure: the card shows the proposed step and the comebacks it cites');
    await timed('procedure-approve-refused', () => page.locator(card).getByTestId('approve-procedure-change').click(), () => until(page, (s) => /proposed this change/.test(document.querySelector(s)?.innerText ?? ''), card));
    ok(/proposed this change/.test(await text(page, card)), 'procedure: the proposer cannot approve their own change');
    // A different person, the approver, approves (?as= plays a second account in the preview).
    await page.goto(BASE + '?mock&as=sam-approver&role=approver&tab=site', { waitUntil: 'load' });
    await page.locator(card).waitFor();
    await timed('procedure-approve', () => page.locator(card).getByTestId('approve-procedure-change').click(), visible(page, `${card} [data-testid="procedure-version"]`));
    ok(/^Version \d+$/.test(await text(page, `${card} [data-testid="procedure-version"]`)) && (await count(page, `${card} [data-testid="demo-override"]`)) === 0, `procedure: a different approver approves with no override; the card links the new version (${await text(page, `${card} [data-testid="procedure-version"]`)})`);
    // Compete review B: the VP headline now says the MS-WP-03 comebacks closed before the procedure was tightened.
    await page.goto(BASE + '?mock&role=vp&tab=vp', { waitUntil: 'load' });
    const split = await page.locator('[data-testid="vp-gate-split"]').waitFor().then(() => text(page, '[data-testid="vp-gate-split"]'), () => '');
    ok(/^4 signed off before MS-WP-03 was tightened on \w{3} \d+, \d{4} and 1 with every step proven\.$/.test(split), `procedure: the VP headline splits the comebacks at the change (${split})`);

    // A new item's plan must carry the new step; an older item keeps the 8 steps of the version it pinned.
    await page.goto(BASE + '?mock&role=qa', { waitUntil: 'load' });
    await page.getByTestId('dashboard').waitFor();
    const made = await asRole(page, undefined, 'qa', 'createSnag', { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath' });
    const key = made.ok ? made.data.issueKey : 'HL-0';
    const pageId = (await asRole(page, key, 'qa', 'getSnagChain')).data?.plan?.pageId;
    const skip = await asRole(page, key, 'qa', 'saveProposal', { pageId, stepIds: '1,2,3,4,5,6,7,8', causeClass: 'workmanship', causeNote: 'Grout at the joint.' });
    ok(!skip.ok && /MS-WP-03#9/.test(skip.error.message), `procedure: a new item's plan without the new step is refused (${skip.ok ? 'saved' : skip.error.message})`);
    // The cause confirmed and the plan approved, each by its own role, so the plan's steps show.
    const ev = await recordSteps(page, key, []);
    const rca = await asRole(page, key, 'contractor', 'recordRca', { method: 'opened the joint', causeClass: 'workmanship', note: 'Grout cracked at the shower wall joint', photoKey: ev.rcaPhoto });
    const conf = await asRole(page, key, 'qa', 'reviewRca', { decision: 'confirm' });
    const appr = await asRole(page, key, 'approver', 'reviewPlan', { decision: 'approve' });
    ok(rca.ok && conf.ok && appr.ok, `procedure: the new item's cause is confirmed and its plan approved (${[rca, conf, appr].map((r) => r.ok || r.error.message).join(' / ')})`);
    const close = await asRole(page, key, 'qa', 'requestClose');
    const missing = (await asRole(page, key, 'qa', 'getSnagChain')).data?.gate?.missing ?? [];
    ok(close.ok && !close.data.allowed && missing.some((m) => m.stepId === 'MS-WP-03#9'), 'procedure: Done is refused on the new item until the new step has its proof');
    await page.setViewportSize({ width: 760, height: 900 });
    await page.goto(BASE + `?mock&view=panel&issue=${key}&role=qa`, { waitUntil: 'load' });
    await page.getByTestId('steps').waitFor().catch(() => null);
    ok((await stepRows(page)) === 9 && (await count(page, '[data-testid="added-after-9"]')) === 1, `procedure: the new item has 9 steps, step 9 marked added after the comebacks (${await stepRows(page)})`);
    await page.goto(BASE + '?mock&view=panel&issue=HL-3&role=qa', { waitUntil: 'load' });
    await page.getByTestId('steps').waitFor().catch(() => null);
    await page.waitForTimeout(500);
    ok((await stepRows(page)) === 8, `procedure: HL-3 keeps the 8 steps of its version (${await stepRows(page)})`);

    // QA corrects the decoy comeback HL-25 from step 3 to step 8, with a reason; the old mark stays in its history.
    await page.goto(BASE + '?mock&view=panel&issue=HL-25&role=qa', { waitUntil: 'load' });
    await page.getByTestId('comeback-correct').waitFor();
    ok(/step 3 failed/.test(await text(page, '[data-testid="comeback-mark"]')), 'comeback: HL-25 is marked step 3');
    await page.getByTestId('comeback-correct').click();
    ok(await page.getByTestId('comeback-correct-save').isDisabled(), 'comeback: Save waits for a step and a reason');
    await page.getByTestId('comeback-correct-pick').selectOption('MS-WP-03#8');
    await page.getByTestId('comeback-correct-why').fill('Opened again: the grout at the joint had cracked; the AC pan above was dry');
    await timed('comeback-correct', () => page.getByTestId('comeback-correct-save').click(), visible(page, '[data-testid="comeback-was"]'));
    ok(/step 8 failed/.test(await text(page, '[data-testid="comeback-mark"]')) && /Step 3/.test(await text(page, '[data-testid="comeback-was"]')), 'comeback: the mark says step 8; the history keeps step 3');
    const errs = await errors();
    ok(errs.length === 0, `procedure: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 4b. Tighten a limit: QA marks the failed step on a comeback, Rovo drafts 5 lb to 3 lb, a different approver approves; old and new items. */
export async function procedureTighten() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    // HL-8's owner says "not fixed"; QA marks step 5 (the patch) on the comeback in the panel.
    const cb = await ownerSaysNotFixed(page, 'A-05-0504', 'HL-8', 'The patch around the outlet cracked again');
    ok(/^HL-\d+$/.test(cb), `tighten: the owner's "not fixed" on HL-8 opens a comeback (${cb})`);
    await page.setViewportSize({ width: 760, height: 900 });
    await page.goto(BASE + `?mock&view=panel&issue=${cb}&role=qa`, { waitUntil: 'load' });
    await page.getByTestId('failed-step').waitFor();
    ok((await page.getByTestId('triage-accept').isDisabled()), 'comeback: Accept waits until QA picks the failed step and says why');
    await page.getByTestId('failed-step-pick').selectOption('MS-EL-02#5');
    await page.getByTestId('failed-step-why').fill('Patch laid thick in one coat; it cracked as it dried');
    await timed('comeback-mark', () => page.getByTestId('triage-accept').click(), visible(page, '[data-testid="comeback-mark"]'));
    ok(/step 5 failed/.test(await text(page, '[data-testid="comeback-mark"]')), 'comeback: the mark names step 5');
    const cb2 = await ownerSaysNotFixed(page, 'A-20-2004', 'HL-18', 'The patch around the outlet cracked again');
    const tri = await asRole(page, cb2, 'qa', 'triageSnag', { decision: 'accept', discipline: 'electrical', failedStep: '5', failedReason: 'Patch laid thick in one coat; it cracked as it dried' });
    ok(tri.ok, `tighten: a second comeback marked at step 5 (${cb2})`);
    const pat = await asRole(page, undefined, 'qa', 'comebackPatterns', { procedure: 'MS-EL-02' });
    const group = pat.ok ? pat.data.procedures[0].groups.find((g) => g.common) : undefined;
    ok(group && group.stepNo === 5, `tighten: three comebacks make a common group at step 5 (${group ? group.comebacks.map((c) => c.issueKey).join(',') : 'none'})`);
    const words = { kind: 'tighten-limit', procedureId: 'MS-EL-02', limit: 'material', comebackKeys: (group ? group.comebacks : []).map((c) => c.issueKey).join(','), reading: 'All three patches went on thick in one coat and cracked as they dried.' };
    const loose = await asRole(page, undefined, 'qa', 'proposeProcedureChange', { ...words, to: '6' });
    ok(!loose.ok && /loosen/.test(loose.error.message), 'tighten: a looser allowance is refused');
    const draft = await asRole(page, undefined, 'qa', 'proposeProcedureChange', { ...words, to: '3' });
    ok(draft.ok && draft.data.kind === 'tighten-limit', `tighten: Rovo's stricter allowance is a draft (${draft.ok ? draft.data.status : draft.error.message})`);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '?mock&as=sam-approver&role=approver&tab=site', { waitUntil: 'load' });
    const card = '[data-testid="procedure-change-MS-EL-02"]';
    await page.locator(card).waitFor();
    ok((await text(page, `${card} [data-testid="limit-from"]`)) === 'Patching plaster 5 lb' && (await text(page, `${card} [data-testid="limit-to"]`)) === 'Patching plaster 3 lb', 'tighten: the card shows 5 lb going to 3 lb');
    await timed('tighten-approve', () => page.locator(card).getByTestId('approve-procedure-change').click(), visible(page, `${card} [data-testid="procedure-version"]`));
    ok(true, 'tighten: a different approver approves the stricter limit');

    // A new item pins the new version (3 lb: 4 lb waits on the engineer); HL-7 keeps the old one (5 lb: 4 lb is fine).
    await page.goto(BASE + '?mock&role=qa', { waitUntil: 'load' });
    await page.getByTestId('dashboard').waitFor();
    const made = await asRole(page, undefined, 'qa', 'createSnag', { unitId: 'A-12-1201', room: 'Master bedroom', discipline: 'electrical', rawText: 'Dead outlet in the master bedroom after it was moved to the new wall' });
    const key = made.ok ? made.data.issueKey : 'HL-0';
    const ev = await recordSteps(page, key, []);
    const rca = await asRole(page, key, 'contractor', 'recordRca', { method: 'opened the box', causeClass: 'workmanship', note: 'Loose neutral at the moved outlet', photoKey: ev.rcaPhoto });
    const conf = await asRole(page, key, 'qa', 'reviewRca', { decision: 'confirm' });
    const appr = await asRole(page, key, 'approver', 'reviewPlan', { decision: 'approve' });
    ok(rca.ok && conf.ok && appr.ok, `tighten: the new item's plan is approved on the new version (${[rca, conf, appr].map((r) => r.ok || r.error.message).join(' / ')})`);
    const steps = [1, 2, 3, 4, 5].map((seq) => ({ seq, reading: seq === 4 ? 5 : undefined, crew: 1, materialQty: seq === 5 ? 4 : 1 }));
    const fresh = await recordSteps(page, key, steps, { approve: true });
    const old = await recordSteps(page, 'HL-7', steps, { approve: true });
    ok(fresh.results.every((r) => r === 'ok') && old.results.every((r) => r === 'ok'), `tighten: steps 1 to 5 recorded on both items (${[...fresh.results, ...old.results].join(',')})`);
    const nc = (await asRole(page, key, 'qa', 'getSnagChain')).data;
    const oc = (await asRole(page, 'HL-7', 'qa', 'getSnagChain')).data;
    ok(nc && nc.gate.missing.some((m) => m.code === 'CLAIM_NOT_REVIEWED' && m.stepId === 'MS-EL-02#5'), 'tighten: the new item holds 4 lb against the new 3 lb');
    ok(oc && !oc.gate.missing.some((m) => m.code === 'CLAIM_NOT_REVIEWED'), 'tighten: HL-7 keeps its version, 4 lb within 5 lb');
    const errs = await errors();
    ok(errs.length === 0, `tighten: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** The contractor's record form on HL-3 opened in the queue, door code in. */
export async function stepForm(page) {
  await page.getByTestId('qcard-HL-3').click();
  await page.getByTestId('record-form').waitFor();
  if (await page.getByTestId('door-demo-use').count()) await page.getByTestId('door-demo-use').click();
}
export const HOLD_RE = /opens when step \d+'s .+ hold has run: (\d+(?:\.\d+)?) (min|h) left/;
/** HL-3 steps 3 to 5 recorded through the service and step 5's video sent, so step 5 waits for the site engineer. */
export const toHold = async (page) => {
  const r = await recordSteps(page, 'HL-3', [{ seq: 3, crew: 1, materialQty: 0.5 }, { seq: 4, crew: 1, materialQty: 0.5 }, { seq: 5, reading: 0.5, crew: 1, materialQty: 0.5 }]);
  await sendVideo(page, 'HL-3', 5);
  return r;
};

/** 5. Hold and cure times: step 6 recorded before step 5's pressure test has run is refused with the time left. */
export async function hold() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { name: 'contractor' });
  try {
    const pre = await toHold(page);
    ok(pre.results.every((r) => r === 'ok'), `hold: HL-3 steps 3 to 5 recorded (${pre.results.join(', ')})`);
    // Step 6 stays locked until the site engineer (another person, a service call) approves step 5's video.
    const ap = await asRole(page, 'HL-3', 'qa', 'witnessStage', { seq: 5, decision: 'witnessed', crewSeen: 1 });
    ok(ap.ok, `hold: the site engineer approves step 5 (${ap.ok ? 'ok' : ap.error.message})`);
    // Reload without ?reset, which would wipe the steps just recorded.
    await page.goto(BASE + '?mock&persona=contractor&role=contractor&company=AquaSeal%20Contractors', { waitUntil: 'load' });
    await page.getByTestId('contractor-queue').waitFor();
    await stepForm(page);
    await pickPhoto(page, '#sp', OPENED);
    await page.getByTestId('photo-stamp').waitFor();
    if (await page.locator('#crew').count()) await page.locator('#crew').fill('1');
    if (await page.locator('#mat').count()) await page.locator('#mat').fill('0.5');
    const rec = () => page.getByTestId('record-form').getByRole('button', { name: /^Record step/ }).click();
    await timed('hold-refused', rec, () => until(page, (re) => new RegExp(re).test(document.querySelector('.hl-drawer')?.innerText ?? ''), HOLD_RE.source));
    const said = ((await text(page, '.hl-drawer')).match(HOLD_RE) || [''])[0];
    const left = Number((said.match(HOLD_RE) || [])[1]);
    ok(said && left > 0 && left <= 15, `hold: recording step 6 too early is refused with the time left ("${said || `msg: ${await text(page, '.hl-drawer .hl-msg')} / button: ${await text(page, '#record-why')} / ${(await text(page, '.hl-drawer')).replace(/\s+/g, ' ').slice(400, 1400)}`}")`);
    if (!said) return;
    // The preview's clock runs on past the hold; the same step now records.
    await previewWait(page, (left + 1) * 60000);
    if (!(await page.getByTestId('photo-stamp').count())) {
      await pickPhoto(page, '#sp', OPENED);
      await page.getByTestId('photo-stamp').waitFor();
    }
    await timed('hold-record', rec, () => until(page, () => /Step 6 recorded/.test(document.body.innerText)));
    ok(/Step 6 recorded/.test(await page.evaluate(() => document.body.innerText)), 'hold: once the hold has run, step 6 records');
    const errs = await errors();
    ok(errs.length === 0, `hold: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const rowsNow = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="activity-row"]')].map((r) => `${r.getAttribute('data-kind')}|${r.querySelector('.did')?.textContent}|${r.querySelector('.item')?.innerText.replace(/\s+/g, ' ').trim()}`));
/** 6. Agent activity: the calls the agent made, newest first, with citation and checkpoint chips; a new call lands on top. */
export async function activity() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    await timed('tab-agent', () => page.getByTestId('dash-tab-agent').click(), visible(page, '[data-testid="activity-row"]'));
    // A row's summary, item, page and checkpoint sit behind a tap on the row (calm pass): open them, as a person would.
    await page.evaluate(() => document.querySelectorAll('[data-testid="activity-row"] details:not([open]) > summary').forEach((x) => x.click()));
    const before = await rowsNow(page);
    ok(before.length >= 5 && before.some((r) => r.startsWith('refused|')), `activity: the sample calls are listed, a refusal among them (${before.length})`);
    ok((await count(page, '[data-testid="agent-activity"] a.hl-cite-tag[href^="https://"]')) > 0, 'activity: rows carry a citation chip that links the page');
    ok(/^Confirmed by/.test(await text(page, '[data-testid="activity-checkpoint"]')), `activity: a draft row shows the human checkpoint chip (${await text(page, '[data-testid="activity-checkpoint"]')})`);
    // The agent explains why HL-3 cannot close (the same action Rovo calls), then reads the property book.
    await call(page, 'explainBlock', { issueKey: 'HL-3' });
    // Lane J: the agent's call moves the page to HL-3 on the tower with its named cursor; back to the list after it plays.
    await page.waitForFunction(() => document.querySelector('[data-testid="dashboard"][data-leader="A-12-1204"]') && !document.querySelector('.hl-acursor'), { timeout: 10000 });
    await page.goto(BASE + '?mock&tab=agent', { waitUntil: 'load' });
    await page.getByTestId('activity-row').first().waitFor();
    await page.evaluate(() => document.querySelectorAll('[data-testid="activity-row"] details:not([open]) > summary').forEach((x) => x.click()));
    const after = await rowsNow(page);
    ok(after.length === before.length + 1 && /^ok\|Checked if it can close\.\|HL-3/.test(after[0]) && after[1] === before[0], `activity: the new call is the first row, the rest move down (now ${after.slice(0, 3).join(' ; ')}, before ${before.slice(0, 3).join(' ; ')})`);
    // Compete review B 17 Dec: Agent activity is one tap from the item panel (the VP read it three taps deep).
    await page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-21', { waitUntil: 'load' });
    await page.getByTestId('panel-activity').waitFor();
    await timed('panel-activity', () => page.getByTestId('panel-activity').click(), visible(page, '[data-testid="activity-total"]'));
    ok(/calls since/.test(await text(page, '[data-testid="activity-total"]')) && (await count(page, '[data-testid="activity-row"]')) >= 5, `activity: one tap from the item panel opens Agent activity with its top line (${(await text(page, '[data-testid="activity-total"]')).trim()})`);
    const crew = await page.goto(BASE + '?mock&role=contractor&company=AquaSeal%20Contractors&view=panel&issue=HL-3', { waitUntil: 'load' }).then(() => page.locator('[data-testid="chain"]').waitFor()).then(() => count(page, '[data-testid="panel-activity"]'));
    ok(crew === 0, 'activity: the crew has no Agent activity link');
    const errs = await errors();
    ok(errs.length === 0, `activity: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 7. Own property after the demo, then Bring the demo back: demo items refuse Done with their step count again. */
export async function demoBack() {
  // "Set up my own property" sits at the foot of the tower's title block, beside the property line.
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { name: 'site' });
  try {
    await page.getByTestId('own-from-demo').click();
    await page.getByTestId('kind-home').click();
    await page.getByTestId('prop-name').fill('Judge Home');
    await page.getByTestId('next').click();
    await page.getByTestId('create').click();
    await page.getByTestId('setup-done').waitFor({ timeout: 20000 });
    await page.goto(BASE + '?mock&view=panel&issue=HL-3', { waitUntil: 'load' });
    ok(await until(page, () => /HL-3 is a Skyline item/.test(document.body.innerText) && /Bring Skyline back/.test(document.body.innerText)), 'demo back: with the own property, HL-3 says it is a demo item and how to bring the demo back');
    await page.goto(BASE + '?mock', { waitUntil: 'load' });
    await page.locator('[data-testid="dashboard"]').waitFor();
    // A single home opens on its rooms over a scrim: Escape closes them, then Settings in the title block.
    // The rooms open a moment after the home bar shows: wait for them, then close them (a bare count raced on a busy machine).
    if (await page.locator('.hl-scrim').waitFor({ timeout: 3000 }).then(() => true, () => false)) await page.keyboard.press('Escape');
    await page.getByTestId('open-settings').click();
    await page.getByTestId('demo-back-open').click();
    // The tower stays under Settings now, so the bring back is done when the page has reloaded onto it (Settings gone).
    await timed('demo-back', () => page.getByTestId('demo-back-go').click(), async () => { await page.locator('[data-testid="demo-back"]').waitFor({ state: 'detached', timeout: 20000 }); await page.locator('[data-testid="dashboard"]').waitFor({ timeout: 20000 }); });
    await page.goto(BASE + '?mock&view=panel&issue=HL-3', { waitUntil: 'load' });
    ok(await until(page, () => /Can't close HL-3: 6 of 8 steps left/.test(document.body.innerText)), `demo back: HL-3 is a punch item again, held by its steps ("${((await page.evaluate(() => document.body.innerText)).match(/Can't close[^\n]*/) || [''])[0]}")`);
    const errs = await errors();
    ok(errs.length === 0, `demo back: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Width of each bar part as a percent of its track: [[class, %], ...] per bar row. */
const barParts = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(`${s} [data-bar]`)].map((row) => {
  const track = row.querySelector('[data-track]').getBoundingClientRect().width;
  return [row.dataset.bar, [...row.querySelectorAll('[data-kind]')].map((i) => [i.dataset.kind, Math.round((i.getBoundingClientRect().width / track) * 100)])];
}), sel);

/** 8. The distilled screens: the three claim bars, the Bills money headline with Override on a tap, and no layout shift. */
export async function distilled() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    await page.waitForTimeout(1500);
    const dash = await shiftSoFar(page);
    ok(dash.total < 0.001, `distilled: the dashboard does not move while it loads (layout shift ${dash.total.toFixed(4)}${dash.big ? `: ${dash.big}` : ''})`);
    await showWaiting(page);
    await timed('claim-open', () => page.locator('[data-testid="approvals"] [data-testid="approval-HL-10"]', { hasText: /claim/i }).click(), visible(page, '[data-testid="claim-6"]'));
    const bars = await barParts(page, '[data-testid="claim-6"]');
    // HL-10 step 6: claimed 5 (2 proven, 3 held), seen on site 3, allowed 2, all on one scale of 5.
    const want = JSON.stringify([['Claimed', [['ok', 40], ['held', 60]]], ['Seen on site', [['seen', 60]]], ['Allowed', [['allow', 40]]]]);
    ok(JSON.stringify(bars) === want, `distilled: three claim bars on one scale, 2 of 5 proven, 3 held, 3 seen, 2 allowed (${JSON.stringify(bars)})`);
    await context.close();

    const b = await openPage(browser, '?mock&reset&role=approver&tab=bills&lines', '[data-testid="drawer"] [data-testid="bill-check"]', { name: 'bills' });
    const bp = b.page;
    if ((await bp.getByTestId('bill-WO-113').getAttribute('aria-expanded')) !== 'true') await bp.getByTestId('bill-WO-113').click();
    await bp.getByTestId('ra-sheet').waitFor();
    await bp.waitForTimeout(1500);
    const bills = await shiftSoFar(bp);
    ok(bills.total < 0.001, `distilled: the Bills tab does not move while it loads (layout shift ${bills.total.toFixed(4)}${bills.big ? `: ${bills.big}` : ''})`);
    const bigs = await bp.evaluate(() => ['ra-big-billed', 'ra-big-ok', 'ra-big-hold'].map((id) => document.querySelector(`[data-testid="ra-sheet"] [data-testid="${id}"]`)).filter(Boolean).map((n) => n.innerText.replace(/\s+/g, ' ')));
    ok((await count(bp, '[data-testid="ra-totals"]')) === 1 && bigs.length === 3 && /Billed/.test(bigs[0]) && /Ready to certify/.test(bigs[1]) && /Held/.test(bigs[2]), `distilled: Bills has one money headline, Billed, Certifiable, Withheld (${bigs.join(' | ')})`);
    ok((await count(bp, '[data-testid^="ra-ov-"]:not([data-testid^="ra-ov-open"])')) === 0 && (await count(bp, '[data-testid="ra-ov-open-1"]')) === 1, 'distilled: the override boxes are folded behind Override');
    // Override sits behind a tap on its line (calm pass): the line opens first, then Override.
    await bp.locator('[data-testid="ra-fold-1"] > summary').click();
    await timed('override-open', () => bp.getByTestId('ra-ov-open-1').click(), visible(bp, '[data-testid="ra-ov-1"]'));
    ok(true, 'distilled: a tap on Override opens the line\'s box');
    const after = await shiftSoFar(bp);
    ok(after.total < 0.001, `distilled: opening Override moves nothing without a tap behind it (layout shift ${after.total.toFixed(4)})`);
    const errs = await b.errors();
    ok(errs.length === 0, `distilled: no console errors (${errs.join(' | ')})`);
    await b.context.close();
  } finally {
    await context.close().catch(() => null);
  }
}

/** The More section's Trail block on the open panel: opens More when it is folded, then the Trail. */
export async function openTrail(page, name) {
  if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').click();
  await page.getByTestId('more').waitFor();
  return timed(name, () => page.locator('[data-testid="more-trail"] > summary').click(), visible(page, '[data-testid="trail-block"]'));
}
/** The thread's rows as "item|action|words" in order, from the open Trail block. */
export const threadRows = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="thread"] > li')].map((l) => `${l.dataset.item}|${l.dataset.action}|${l.innerText.replace(/\s+/g, ' ')}`));
/** 3D code the dashboard gadget must never load: three.js, the tower, the room viewer. */
export const loaded3d = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/three\/|three\.module|react-three|Tower3D|RoomViewer|Dollhouse/.test(n)));

/**
 * 9. The review loop: the contractor records HL-3's steps on the phone; step 5 (pressure test, a critical step) and
 * its video tell the site engineer. He sees who was notified under the band and the video and the notice as the
 * thread's last rows, approves it, and the thread gains the decision. An owner's report notifies QA too.
 */
export async function loop() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const rec = await toHold(page);
    ok(rec.results.every((r) => r === 'ok'), `loop: the contractor records HL-3 steps 3 to 5 with photos (${rec.results.join(', ')})`);
    await page.goto(BASE + '?mock&as=aaron-witness&role=qa&view=panel&issue=HL-3', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    const told = await until(page, () => /\b(was|were) notified \d{1,2}:\d{2} (AM|PM)$/.test(document.querySelector('[data-testid="notified"]')?.innerText.trim() ?? ''));
    ok(told, `loop: under the band, who was notified and when ("${await text(page, '[data-testid="notified"]')}")`);
    await openTrail(page, 'loop-trail-open');
    await timed('loop-thread', () => page.getByTestId('trail-view-thread').click(), visible(page, '[data-testid="thread"]'));
    let rows = await threadRows(page);
    const tail = rows.slice(-2).map((r) => r.split('|')[1]);
    ok(tail[0] === 'inspect_video_sent' && tail[1] === 'reviewer_notified' && /Notified/.test(rows[rows.length - 1]), `loop: the thread's last rows are step 5's video and the notice (${rows.slice(-2).join(' ; ')})`);
    const before = rows.length;
    await timed('loop-witness', () => page.locator('.hl-step-detail button.hl-btn.primary', { hasText: /^Approve step 5$/ }).first().click(), () => until(page, (n) => document.querySelectorAll('[data-testid="thread"] > li').length > n, before));
    rows = await threadRows(page);
    ok(rows.some((r) => /\|stage_witnessed\|/.test(r) && /Approved step 5/.test(r)), `loop: the thread gains "Approved step 5" (${rows.slice(-2).join(' ; ')})`);
    ok(rows.filter((r) => /\|reviewer_notified\|/.test(r)).length === 1, "loop: one notice for the one event, none for the site engineer's own decision");

    const ref = await ownerReports(page);
    await page.goto(BASE + `?mock&role=qa&view=panel&issue=${ref}`, { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    await openTrail(page, 'trail-open');
    await page.getByTestId('trail-view-thread').click();
    await page.getByTestId('thread').waitFor();
    rows = await threadRows(page);
    ok(rows.some((r) => /\|reviewer_notified\|.*\bNotified\b/.test(r)), `loop: the owner's report on the triage queue shows "Notified" in its thread (${rows.map((r) => r.split('|')[1]).join(', ')})`);
    const errs = await errors();
    ok(errs.length === 0, `loop: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 10b. Try the demo where the Done check cannot be attached: Start stays up and says so, and the tower does not open. */
export async function demoNoValidator() {
  const { context, page, errors } = await openPage(browser, '?mock&fresh&reset&novalidator', '[data-testid="start"]', { name: 'setup' });
  try {
    await page.getByTestId('try-demo').click();
    await page.waitForSelector('[data-testid="demo-failed"]', { timeout: 60000 });
    const t = await text(page, '[data-testid="demo-failed"]');
    ok(/Jira does not check the proof on Done yet/.test(t) && /Validator on Done/.test(t), `no validator: Start names the Done check (${t.slice(0, 120)})`);
    ok((await count(page, '.hl-runlist li.fail')) >= 1, 'no validator: the failed step is listed');
    ok((await count(page, '[data-testid="open-demo"]')) === 0, 'no validator: no way to open the demo past it');
    ok((await count(page, '[data-testid="dashboard"]')) === 0, 'no validator: the tower does not open');
    const errs = await errors();
    ok(errs.length === 0, `no validator: no page errors (${errs.join(' | ').slice(0, 200)})`);
  } finally {
    await context.close();
  }
}

/**
 * 10. Try the demo on a slow new site (?slowsetup: each setup call takes 600 ms): the screen names each part as it runs,
 * counts the punch items and the fix chains, and lands on the dashboard with HL-3 held by its steps.
 */
export async function demoLoad() {
  const { context, page, errors } = await openPage(browser, '?mock&fresh&reset&slowsetup=600', '[data-testid="start"]', { name: 'setup' });
  try {
    await timed('demo-progress-first', () => page.getByTestId('try-demo').click(), () => page.waitForFunction(() => /\S/.test(document.querySelector('[data-testid="demo-progress"]')?.textContent ?? ''), { timeout: 5000 }));
    const seen = new Set();
    for (let i = 0; i < 900 && !(await count(page, '[data-testid="dashboard"]')); i++) {
      const t = await text(page, '[data-testid="demo-progress"]').catch(() => '');
      if (t.trim()) seen.add(t.trim());
      await page.waitForTimeout(50);
    }
    const lines = [...seen];
    ok(lines[0] === 'Creating the Jira project', `demo load: the first line names the first part ("${lines[0]}")`);
    ok(lines.includes('Creating 27 punch items: 10 of 27') && lines.includes('Creating 27 punch items: 20 of 27'), `demo load: the punch items are counted as they are made (${lines.filter((l) => /punch items/.test(l)).join(' | ')})`);
    ok(lines.some((l) => /^Building the repair steps: \d+ of 27$/.test(l)), `demo load: the fix chains are counted (${lines.filter((l) => /chains/.test(l)).join(' | ')})`);
    ok((await count(page, '[data-testid="dashboard"]')) === 1, 'demo load: it lands on the dashboard');
    const chain = await call(page, 'getSnagChain', { issueKey: 'HL-3' });
    ok(chain.ok && /^Can't close HL-3: 6 of 8 steps left\./.test(chain.data.gate.explanationText), `demo load: HL-3 is held by its steps (${chain.ok ? chain.data.gate.explanationText.split('\n')[0] : chain.error.message})`);
    const setup = await call(page, 'getSetup');
    ok(setup.ok && setup.data.checks.find((c) => c.id === 'seed').ok, 'demo load: setup says the demo data is ready only now, with every chain built');
    const errs = await errors();
    ok(errs.length === 0, `demo load: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 11. Who can check it: only people given a checking role, never a site bot or someone with no role. */
export async function checkers() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    // The preview's site has a bot, Dana Lee and Omar Diaz; only Dana is QA.
    const saved = await call(page, 'saveSetup', { roleMap: { 'dana-lee': 'qa' } });
    ok(saved.ok, `checkers: QA role saved for Dana Lee (${saved.ok ? 'ok' : saved.error.message})`);
    // As on the walked site: QA accepts HL-10's claim, the item waits for its check, and the panel says who can check it.
    const accepted = await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Counted on site' });
    ok(accepted.ok, `checkers: the claim on HL-10 is accepted (${accepted.ok ? accepted.data.state : accepted.error.message})`);
    await page.goto(BASE + '?mock&view=panel&issue=HL-10', { waitUntil: 'load' });
    const shown = await page.getByTestId('checkers').waitFor({ timeout: 10000 }).then(() => true, () => false);
    const said = shown ? await text(page, '[data-testid="checkers"]') : '';
    ok(/Dana Lee \(Site engineer/.test(said) && !/bot|Omar/i.test(said), `checkers: only the QA is offered, no bot and no one without a role ("${said}")`);
    const errs = await errors();
    ok(errs.length === 0, `checkers: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * 10. The VP tab: the project select (one project set up), the strip, the three discrepancies the rules find on the
 * seed, Ask the agent with the question written, a key opening its drawer on the thread, AquaSeal's roll-up, the weekly
 * report written once a week, HL-19's trail graph, and the gadget without the 3D code.
 */
export async function vp() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=site', '[data-testid="dashboard"]', { name: 'site' });
  try {
    await timed('vp-tab', () => page.getByTestId('dash-tab-vp').click(), visible(page, '[data-testid="vp-headline"]'));
    // 16 Dec: the lens is the sentence and the tower. The numbers, the rules and the rows open with Rework list.
    ok((await count(page, '[data-testid="vp-strip"], [data-testid="vp-discrepancies"]')) === 0, 'vp: the lens opens without the stat cells or the rules list');
    await timed('vp-list', () => page.getByTestId('vp-list').click(), visible(page, '[data-testid="vp-strip"]'));
    const opts = await page.evaluate(() => [...document.querySelectorAll('[data-testid="vp-project"] option')].map((o) => o.textContent));
    ok(opts.length === 1 && /^Skyline/.test(opts[0]) && /1 project set up/.test(await page.evaluate(() => document.querySelector('.hl-vp-how .hl-score-note').textContent)), `vp: the project select shows DemoDev Skyline, and "1 project set up" is behind How this is counted (${opts.join(', ')})`);
    // The headline (wave 2B): the reopen rate with its n and the rework dollars per trade, one sentence, the first thing on the page.
    const head = (await text(page, '[data-testid="vp-headline"]')).replace(/\s+/g, ' ').trim();
    const api = await call(page, 'getVpSummary', {});
    ok(head === '5 of 8 proven items came back so far. All 5 were signed off with every step proven. Rework cost $1,100 in Plumbing.', `vp headline: under 30 closed the reopen rate is a count, said "so far", the gate at close from the items' history, the rework dollars by trade (${head})`);
    ok(api.ok && api.data.rework.gate.full.join() === 'HL-9,HL-14,HL-16,HL-21,HL-22' && !api.data.rework.gate.weak.length, `vp headline: the five that came back all closed with every step proven, from their own history (${api.ok ? JSON.stringify(api.data.rework.gate) : ''})`);
    // One demo clock: "as of" is today in the site's zone, the same day the asks, the headcount and the bills use.
    const asOf = (await text(page, '.hl-vp .asof, [data-testid="vp-view"] .asof')).trim();
    const siteToday = api.ok ? await page.evaluate(([at, timeZone]) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }), [api.data.asOf, api.data.timeZone]) : '?';
    ok(api.ok && !!api.data.timeZone && asOf === `as of ${siteToday}`, `vp: "as of" is the site's today (${asOf}; site ${siteToday}, ${api.ok ? api.data.timeZone : ''})`);
    const proof = await text(page, '[data-testid="vp-cause-proof"]');
    ok(proof === 'Its only proof is a photo of the finished area.', `vp cause: the step 8 proof is said plainly, one photo and no witness or test (${proof})`);
    ok(api.ok && api.data.rework.rate === '5 of 8' && api.data.rework.reopened.text === '5 of 8' && api.data.rework.byTrade.map((t) => `${t.text} ${t.trade}`).join() === '$1,100 Plumbing', `vp headline: the numbers are the service's own (${api.ok ? JSON.stringify([api.data.rework.rate, api.data.rework.reopened.text, api.data.rework.total.text]) : api.error.message})`);
    // The rework tower's code arrives after the numbers (the gadget never loads it); its frame holds the place.
    await page.locator('[data-testid="vp-tower"]').waitFor({ timeout: 15000 });
    const order = await page.evaluate(() => { const h = document.querySelector('[data-testid="vp-headline"]').getBoundingClientRect(); const t = document.querySelector('[data-testid="vp-tower"]').getBoundingClientRect(); const s = document.querySelector('[data-testid="vp-strip"]').getBoundingClientRect(); return h.bottom <= s.top + 1 && (t.right <= h.left + 1 || t.bottom <= h.top + 1) && h.top < innerHeight; });
    // The sheet (slice 1): the building on the stage, the top line and the numbers in the title block beside it.
    ok(order, 'vp headline: the building, the top line beside it, then the numbers');
    // Rework on the building: the five units where a repair came back are lit, 1302 with its dollars; a tap opens the item.
    const lit = await page.getByTestId('vp-tower').getAttribute('data-units');
    ok(lit === '5' && (await until(page, () => /\$1,100/.test(document.querySelector('[data-testid="vp-tower"] [data-testid="money-tag-1302"], [data-testid="vp-tower"] [data-testid="money-cell-1302"]')?.textContent ?? ''), null, 15000)), `vp tower: 5 units lit, unit 1302 tagged $1,100 (${lit})`);
    // Live 16 Dec: 1003's tag sat on 0903's (lit units on floors one above the other). They share one row now: no tag
    // covers another, and both units keep their own tag.
    const tags = await page.evaluate(() => [...document.querySelectorAll('[data-testid="vp-tower"] .hl-mtag')].map((b) => { const r = b.getBoundingClientRect(); return { f: b.dataset.testid.slice(10), l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
    const over = tags.flatMap((a, i) => tags.slice(i + 1).filter((b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t).map((b) => `${a.f}/${b.f}`));
    ok(['1003', '0903'].every((f) => tags.some((x) => x.f === f)) && over.length === 0, `vp tower: 1003 and 0903 each tagged and no tag covers another (${tags.map((x) => x.f).join(' ')}; overlaps ${over.join(' ') || 'none'})`);
    ok((await count(page, '[data-testid="vp-view"] .hl-kpis.strip')) === 1 && (await count(page, '[data-testid="vp-view"] svg.chart, [data-testid="vp-view"] canvas.chart')) === 0, 'vp headline: no chart card was added');
    ok(/Rework dollars are the pay app lines billed/.test(await page.evaluate(() => document.querySelector('.hl-vp-how .hl-score-note').textContent)), 'vp headline: the basis of the dollars is behind How this is counted');
    await page.locator('[data-testid="vp-tower"] [data-testid="money-tag-1302"], [data-testid="vp-tower"] [data-testid="money-cell-1302"]').first().click();
    ok(await until(page, () => /HL-19/.test(document.querySelector('.hl-drawer [data-testid="chain"]')?.textContent ?? ''), null, 10000), 'vp tower: a tap on unit 1302 opens HL-19, the return visit its dollars sit on');
    await page.getByTestId('drawer-close').click();
    const first = await text(page, '[data-testid="vp-num-provenFirstTime"]');
    const held = await text(page, '[data-testid="vp-num-held"]');
    ok(/3 of 8/.test(first) && /\$4,340/.test(held) && /not yet certified/.test(held), `vp: the strip reads "3 of 8" proven first time and $4,340 held, recommended (${first.replace(/\s+/g, ' ')} | ${held.replace(/\s+/g, ' ')})`);
    const rules = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="vp-disc-"]')].map((l) => l.dataset.testid.slice(8)));
    ok(rules.filter((r) => r !== 'waiting_review').join(',') === 'comebacks_at_step,held_grew,crew_above_headcount', `vp: the rules find comebacks at one step, held money grew and crew above headcount, in rule order (${rules.join(', ')})`);
    await timed('vp-num-open', () => page.getByTestId('vp-num-provenFirstTime').click(), visible(page, '[data-testid="vp-num-items"] [data-testid="vp-key-HL-18"]'));
    ok(/HL-1[\s\S]*HL-8[\s\S]*HL-18/.test(await text(page, '[data-testid="vp-num-items"]')), 'vp: a number opens the punch items behind it');

    await timed('vp-ask', () => page.getByTestId('vp-ask-comebacks_at_step').click(), visible(page, '[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-agent-reply"]'));
    ok(/Why did MS-WP-03 step 8 come back on HL-19, HL-23 and HL-24/.test(await text(page, '[data-testid="vp-agent-reply"]')), `vp: Ask the agent shows the preview reply with the question written (${(await text(page, '[data-testid="vp-agent-reply"]')).replace(/\s+/g, ' ').slice(0, 140)})`);
    await timed('vp-key-thread', () => page.locator('[data-testid="vp-disc-comebacks_at_step"] [data-testid="vp-key-HL-19"]').click(), visible(page, '.hl-drawer [data-testid="thread"]'));
    ok(/HL-19/.test(await text(page, '.hl-drawer .hl-holdtag')) && (await count(page, '.hl-drawer [data-testid="thread"] > li')) > 0, 'vp: a discrepancy key opens its punch item on the decision thread');
    await page.locator('.hl-drawer-head button').click();
    ok(await until(page, () => !document.querySelector('.hl-drawer') && !!document.querySelector('[data-testid="vp-strip"]')), 'vp: closing the drawer is back on the VP tab');

    await timed('vp-rollup', () => page.locator('[data-testid^="vp-row-"]', { hasText: 'AquaSeal' }).click(), visible(page, '[data-testid^="rollup-WO-"]'));
    const step8 = await text(page, '[data-testid="rollup-step-MS-WP-03-8"]');
    ok(/HL-19[\s\S]*HL-23[\s\S]*HL-24/.test(step8), `vp: AquaSeal's roll-up lists HL-19, HL-23 and HL-24 at step 8 (${step8.replace(/\s+/g, ' ')})`);

    // The weekly page: a link, and a second press keeps the same title (one page a week).
    await timed('vp-report', () => page.getByTestId('vp-write-report').click(), visible(page, '[data-testid="vp-report-link"]'));
    const t1 = await text(page, '[data-testid="vp-report-link"]');
    await page.getByTestId('vp-write-report').click();
    await page.waitForTimeout(400);
    const t2 = await text(page, '[data-testid="vp-report-link"]');
    ok(/^SmartSnagFix weekly report, week of /.test(t1) && t1 === t2 && (await count(page, '[data-testid="vp-report-link"]')) === 1, `vp: Write this week's report links the page; pressing again keeps the same title (${t1} / ${t2})`);
    const shift = await shiftSoFar(page);
    const all = await page.evaluate(() => window.__shifts.map((x) => `${x.value.toFixed(4)} ${x.node} at ${x.at} ms`).join(', '));
    ok(shift.total < 0.001, `vp: the VP tab does not move as its parts load (layout shift ${shift.total.toFixed(4)}${all ? `: ${all}` : ''})`);
    let errs = await errors();
    ok(errs.length === 0, `vp: no console errors (${errs.join(' | ')})`);

    // HL-19's trail: both visits, the money held, the comeback edge; tapping HL-14 shows its rows in the thread.
    await page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-19', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    await openTrail(page, 'trail-open');
    const graph = await text(page, '[data-testid="trail"]');
    ok((await count(page, '[data-testid="trail-node-HL-14"]')) === 1 && (await count(page, '[data-testid="trail-node-HL-19"]')) === 1 && /\$650 held/.test(graph) && (await count(page, '.hl-trail-svg .edge.dashed')) === 1, 'vp: HL-19\'s trail graph has HL-14 and HL-19, "$650 held" and one dashed comeback edge');
    await timed('trail-pick', () => page.getByTestId('trail-node-HL-14').click(), () => until(page, () => {
      const b = document.querySelector('[data-testid="thread"] > li.picked[data-item="HL-14"]')?.getBoundingClientRect();
      return !!b && b.top >= 0 && b.bottom <= innerHeight;
    }));
    ok(await page.evaluate(() => !!document.querySelector('[data-testid="thread"] > li.picked[data-item="HL-14"]')), 'vp: tapping HL-14 on the graph shows its rows in the thread');
    errs = await errors();
    ok(errs.length === 0, `vp: no console errors on the trail (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }

  // The gadget: the strip and the discrepancies, and none of the 3D code.
  const g = await openPage(browser, '?mock&role=qa&view=gadget', '[data-testid="vp-gadget"]', { name: 'gadget' });
  try {
    await timed('vp-gadget', async () => undefined, visible(g.page, '[data-testid="vp-gadget"] [data-testid="vp-strip"]'));
    ok((await count(g.page, '[data-testid="vp-gadget"] [data-testid^="vp-disc-"]')) >= 3 && /3 of 8/.test(await text(g.page, '[data-testid="vp-num-provenFirstTime"]')), 'vp: the gadget shows the strip and the discrepancies');
    const three = await loaded3d(g.page);
    ok(three.length === 0, `vp: the gadget loads no 3D code (${three.slice(0, 3).join(', ')})`);
    const errs = await g.errors();
    ok(errs.length === 0, `vp: no console errors on the gadget (${errs.join(' | ')})`);
  } finally {
    await g.context.close();
  }

  // Rovo off (or not open in a gadget): Ask opens the VP tab instead.
  const off = await openPage(browser, '?mock&role=qa&view=gadget&rovo=off', '[data-testid="vp-gadget"]', { name: 'gadget' });
  try {
    await off.page.getByTestId('vp-ask-comebacks_at_step').waitFor();
    await timed('vp-gadget-ask', () => off.page.getByTestId('vp-ask-comebacks_at_step').click(), visible(off.page, '[data-testid="dashboard"][data-tab="vp"] [data-testid="vp-strip"]'));
    ok((await count(off.page, '[data-testid="vp-gadget"]')) === 0 && (await count(off.page, '[data-testid="dashboard"][data-tab="vp"]')) === 1, 'vp: with Rovo off the gadget\'s Ask opens the VP tab');
    const errs = await off.errors();
    ok(errs.length === 0, `vp: no console errors on the gadget fallback (${errs.join(' | ')})`);
  } finally {
    await off.context.close();
  }
}

/** What Rovo passes to walk-answers after walking the seeded owner report HL-27 with the person (fictional). */
export const WALK = { issueKey: 'HL-27', spot: 'behind the toilet, low on the wall', extent: 'about 2 feet wide', wetOrHazard: 'yes, water on the floor', trade: 'architectural', photoRead: 'A dark stain low on the wall behind the toilet, with peeling paint.', qa: 'Q: Where in the room is it?\nA: behind the toilet, low on the wall\nQ: Is it wet now, or a live hazard?\nA: yes, water on the floor' };
export const walkRows = async (page) => {
  const r = await call(page, 'getItemThread', { issueKey: 'HL-27' });
  return r.ok ? r.data.rows : [];
};

/** Site walk: Ask SmartSnagFix opens Rovo with "Walk HL-27 with me", Rovo's answers land as suggestions, QA accepts in one tap. */
export async function walk() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=panel&issue=HL-27&role=qa', '[data-testid="ask-walk"]', { width: 760, height: 900, name: 'panel' });
  try {
    await timed('walk-ask', () => page.getByTestId('ask-walk').click(), visible(page, '[data-testid="ask-walk-note"]'));
    ok(/"Walk HL-27 with me"/.test(await text(page, '[data-testid="ask-walk-note"]')), `walk: Ask opens SmartSnagFix in Rovo with the prompt (local preview says so: ${await text(page, '[data-testid="ask-walk-note"]')})`);
    // Rovo's walk-answers call after the questions (the mock runs the same action), then a second confirm.
    const first = await call(page, 'walkAnswers', WALK);
    const n = (await walkRows(page)).length;
    const again = await call(page, 'walkAnswers', WALK);
    ok(first.ok && first.data.status === 'saved' && /^Make it safe first\./.test(first.data.message), `walk: the answers are saved and the hazard says make it safe first (${first.ok ? first.data.message : first.error.message})`);
    ok(again.ok && again.data.status === 'already-saved' && (await walkRows(page)).length === n, `walk: a double confirm saves once (${again.ok ? again.data.status : again.error.message}, ${n} rows)`);
    await page.goto(BASE + '?mock&view=panel&issue=HL-27&role=qa', { waitUntil: 'load' });
    await page.getByTestId('walk-card').waitFor();
    const card = await text(page, '[data-testid="walk-card"]');
    ok(/Penn's suggestion/.test(card) && card.includes(WALK.photoRead) && /Is it wet now, or a live hazard\?\s*yes, water on the floor/.test(card), 'walk: triage shows the photo read and each question and answer, labelled as a Rovo suggestion');
    ok(/Suggests Finishes, urgent/.test(await text(page, '[data-testid="walk-suggests"]')), `walk: the suggested trade and urgent flag are named (${await text(page, '[data-testid="walk-suggests"]')})`);
    const pre = await page.evaluate(() => ({ trade: document.getElementById('tri-d')?.value, urgent: document.querySelector('[data-testid="triage-urgent"] input')?.checked }));
    ok(pre.trade === 'architectural' && pre.urgent === true, `walk: trade and urgent come prefilled (${JSON.stringify(pre)})`);
    ok((await count(page, '[data-testid="ask-walk"]')) === 0, 'walk: once the walk is saved the Ask button goes');
    await timed('walk-accept', () => page.getByTestId('triage-accept').click(), () => until(page, () => !document.querySelector('[data-testid="triage"]')));
    const c = await call(page, 'getSnagChain', { issueKey: 'HL-27' });
    ok(c.ok && c.data.snag.triage === 'accepted' && c.data.snag.discipline === 'architectural' && c.data.snag.urgent === true, `walk: one tap accepts the suggested trade and urgent flag (${c.ok ? `${c.data.snag.triage} ${c.data.snag.discipline} ${c.data.snag.urgent}` : c.error.message})`);
    const rows = (await walkRows(page)).map((x) => x.action);
    ok(['walk_photo_read', 'walk_answer', 'walk_confirmed', 'triage_accepted'].every((a) => rows.includes(a)) && rows.indexOf('walk_confirmed') < rows.indexOf('triage_accepted'), `walk: the thread shows the photo read, the answers, the confirm, then triage (${rows.join(', ')})`);
    const errs = await errors();
    ok(errs.length === 0, `walk: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Site walk on an item QA already accepted (a QA-raised capture skips triage): saved to the trail, its card in More. */
export async function walkAccepted() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=panel&issue=HL-27&role=qa', '[data-testid="ask-walk"]', { width: 760, height: 900, name: 'panel' });
  try {
    const t = await call(page, 'triageSnag', { issueKey: 'HL-27', decision: 'accept', discipline: 'plumbing', room: 'Hall bath' });
    ok(t.ok, `walk accepted: QA accepts HL-27 first (${t.ok ? 'ok' : t.error.message})`);
    await page.goto(BASE + '?mock&view=panel&issue=HL-27&role=qa', { waitUntil: 'load' });
    await page.getByTestId('ask-walk').waitFor();
    ok((await count(page, '[data-testid="ask-walk"]')) === 1, 'walk accepted: Ask still shows on an accepted item with a photo and no walk');
    const first = await call(page, 'walkAnswers', WALK);
    const n = (await walkRows(page)).length;
    const again = await call(page, 'walkAnswers', WALK);
    ok(first.ok && first.data.status === 'saved' && first.data.message === "Make it safe first. Saved to HL-27's trail. The site engineer already accepted it, so the trade and urgency stay as the site engineer set them.", `walk accepted: saved to the trail, hazard line first (${first.ok ? first.data.message : first.error.message})`);
    ok(again.ok && again.data.status === 'already-saved' && (await walkRows(page)).length === n, `walk accepted: a double confirm saves once (${again.ok ? again.data.status : again.error.message}, ${n} rows)`);
    const rows = (await walkRows(page)).map((x) => x.action);
    ok(['walk_photo_read', 'walk_answer', 'walk_confirmed'].every((a) => rows.includes(a)), `walk accepted: the thread has the walk rows (${rows.join(', ')})`);
    const c = await call(page, 'getSnagChain', { issueKey: 'HL-27' });
    ok(c.ok && c.data.snag.discipline === 'plumbing' && !c.data.snag.urgent, `walk accepted: trade and urgency stay as QA set them (${c.ok ? `${c.data.snag.discipline} ${c.data.snag.urgent}` : c.error.message})`);
    await page.goto(BASE + '?mock&view=panel&issue=HL-27&role=qa', { waitUntil: 'load' });
    // The walk card sits in its own fold under More (calm pass): open More, then Site walk, as a person would.
    await page.locator('[data-testid="more-walk"]').waitFor({ state: 'attached' });
    if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').click();
    if ((await page.getByTestId('more-walk').getAttribute('open')) === null) await page.locator('[data-testid="more-walk"] > summary').click();
    await page.locator('[data-testid="more-walk"] [data-testid="walk-card"]').waitFor();
    ok((await text(page, '[data-testid="more-walk"] [data-testid="walk-card"]')).includes(WALK.photoRead), 'walk accepted: the saved walk card shows in More');
    ok((await count(page, '[data-testid="ask-walk"]')) === 0 && (await count(page, '[data-testid="triage"]')) === 0, 'walk accepted: no Ask and no triage box once saved');
    const errs = await errors();
    ok(errs.length === 0, `walk accepted: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 12. The CSV import any time: Settings, Punch items, Import a CSV (not only on the one-time ready screen). */
export async function settingsImport() {
  const { context, page, errors } = await openPage(browser, '?mock&fresh&reset', '[data-testid="start"]', { name: 'setup' });
  try {
    await toDone(page);
    await page.goto(BASE + '?mock', { waitUntil: 'load' });
    await page.getByTestId('open-settings').first().waitFor();
    await page.getByTestId('open-settings').first().click();
    await page.getByTestId('tab-items').click();
    await page.getByTestId('punch-import').waitFor();
    ok(/Import a CSV/.test(await text(page, '[data-testid="punch-import"] h3')), 'settings import: Settings, Punch items opens Import a CSV');
    await page.setInputFiles('[data-testid="punch-csv"]', csvFile(CSV_GOOD));
    await timed('settings-import', () => page.getByTestId('punch-import-go').click(), visible(page, '[data-testid="punch-result"]', 20000));
    ok((await text(page, '[data-testid="punch-result"]')).trim() === '3 punch items added.', `settings import: the good rows go in (${await text(page, '[data-testid="punch-result"]')})`);
    ok((await count(page, '[data-testid="punch-bad"] li')) === 1, 'settings import: the bad row is listed with its reason');
    const errs = await errors();
    ok(errs.length === 0, `settings import: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Find a fixer: the DemoDev list near the property, and a Google Maps search link for any known ZIP (live eval 14 Dec, F1 F3 F5 F6 F10). */
export async function fixer() {
  const { context, page, errors } = await openPage(browser, '?mock&reset', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const defect = 'water stain on the ceiling below a bath';
    const near = await call(page, 'findContractors', { trade: 'plumbing', defect, zip: '78741' });
    ok(near.ok && near.data.matched && near.data.nearby.length > 0 && near.data.fictional === undefined && near.data.publicSearch?.zip === '78741', `fixer: near the property, the DemoDev list and the Maps link for that ZIP (${near.ok ? near.data.nearby.length : near.error.message})`);
    const home = await call(page, 'findContractors', { trade: 'electrical', defect: 'loose switches hanging out, bare wires' });
    ok(home.ok && home.data.publicSearch?.mapsLine === '[Search for electricians near 78701 on Google Maps](https://www.google.com/maps/search/?api=1&query=electrician+near+78701)' && home.data.publicSearch.licenceLine === '[Check the license](https://www.tdlr.texas.gov/verify.htm)', `fixer: no ZIP given, the home ZIP's ready-made link lines (${home.ok ? home.data.publicSearch?.mapsLine : home.error.message})`);
    ok(home.ok && home.data.message === 'No company repair procedure matches this yet.' && home.data.tradeLabel === 'electrician' && home.data.licensed === true, `fixer: no match says so plainly, with the plain trade name (${home.ok ? home.data.message : ''})`);
    const tiles = await call(page, 'findContractors', { trade: 'architectural', defect: 'cracked floor tiles in the bathroom' });
    ok(tiles.ok && !tiles.data.matched, `fixer: cracked bathroom tiles match no waterproofing procedure (${tiles.ok ? tiles.data.procedure?.title : tiles.error.message})`);
    const paint = await call(page, 'findContractors', { trade: 'drywall-painter', defect: 'peeling paint', zip: '78701' });
    ok(paint.ok && paint.data.tradeLabel === 'drywall and painting' && paint.data.licensed === false && !/drywall-painter/.test(paint.data.publicSearch.mapsLine), 'fixer: drywall gets its plain name, not licensed, no key in the link');
    const far = await call(page, 'findContractors', { trade: 'roofer', defect: 'damp patch under the roof', zip: '10001' });
    const ps = far.ok ? far.data.publicSearch : undefined;
    ok(!!ps && ps.mapsUrl === 'https://www.google.com/maps/search/?api=1&query=roofer+near+10001' && ps.note === 'Results come from Google, not SmartSnagFix. We have not checked them.', `fixer: a ZIP beyond the property gets the Maps search link and the note (${ps ? ps.mapsUrl : far.ok ? 'none' : far.error.message})`);
    const tx = await call(page, 'findContractors', { trade: 'electrician', defect: 'dead outlet', zip: '75201' });
    ok(tx.ok && tx.data.publicSearch.licenceUrl === 'https://www.tdlr.texas.gov/verify.htm', 'fixer: a Texas ZIP gets the TDLR license lookup');
    // G1 (live retest 15 Dec A10): a builder warranty needs no ZIP; the call still answers with the trade name.
    const warranty = await call(page, 'findContractors', { trade: 'architectural', defect: 'cracked floor tiles in the bathroom' });
    ok(warranty.ok && warranty.data.tradeLabel === 'general contractor' && !warranty.data.publicSearch?.licenceLine, `fixer: no ZIP on a warranty home still answers, with no license line for a general contractor (${warranty.ok ? warranty.data.tradeLabel : warranty.error.message})`);
    const errs = await errors();
    ok(errs.length === 0, `fixer: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

export const JOIN = { name: 'Northgate Roof Care', zip: '78727', miles: '30', licence: 'RC-20931', state: 'TX', contact: '512-555-0142' };
export const ROOF_JOB = { trade: 'roofer', zip: '78701', defect: 'damp patch on the bedroom ceiling', area: 'Upstairs bedroom ceiling', answers: 'Q: Wet now?\nA: Damp, no drips', photoRead: 'A brown damp stain on a ceiling near the wall.' };
/** Fills the "Join as a fixer" form the way a fixer would on a phone. */
export async function fillJoin(page, j = JOIN) {
  await page.getByTestId('fx-name').fill(j.name);
  await page.getByTestId('fx-trade-roofer').check();
  await page.getByTestId('fx-zip').fill(j.zip);
  await page.getByTestId('fx-miles').fill(j.miles);
  await page.getByTestId('fx-licence').fill(j.licence);
  await page.getByTestId('fx-state').fill(j.state);
  await page.getByTestId('fx-contact').fill(j.contact);
}

/**
 * The fixer network: a fixer joins in the help center, a different QA person approves them in Settings, a resident's
 * job (the Rovo action, simulated) reaches them, they reply with a price in the portal, the resident picks them.
 */
export async function fixerNetwork() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=portal&request=DCP-901&fixerjoin', '[data-testid="fixer-join"]', { width: 390, height: 844, name: 'portal' });
  try {
    await fillJoin(page);
    await page.getByTestId('fx-publish').check();
    await timed('fixer-join', () => page.getByTestId('fx-save').click(), () => until(page, () => /Waiting for the builder/.test(document.querySelector('[data-testid="fixer-join-status"]')?.textContent ?? '')));
    ok(/Waiting for the builder to check your license/.test(await text(page, '[data-testid="fixer-join-status"]')), 'fixer network: the join form is sent and waits for the check');
    // 15 Dec: the consent box for the public phone mode, ticked here and kept on the saved application.
    ok(/^Show my business to people nearby who ask SmartSnagFix$/.test((await text(page, '[data-testid="fx-publish-row"]')).trim()) && (await page.getByTestId('fx-publish').isChecked()), 'fixer network: the consent box is ticked and kept after sending');
    ok(((await call(page, 'listFixers')).data?.fixers ?? []).some((f) => f.id === 'f-DCP-901' && f.publish === true), 'fixer network: the saved application carries the consent');
    // A different person, playing QA, checks the license and approves.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE + '?mock&as=checker', { waitUntil: 'load' });
    await page.getByTestId('open-settings').first().click();
    await timed('fixer-tab', () => page.getByTestId('tab-fixers').click(), visible(page, '[data-testid="fixer-f-DCP-901"]'));
    const row = '[data-testid="fixer-f-DCP-901"]';
    ok((await text(page, `${row} [data-testid="fixer-licence"]`)) === 'License RC-20931 (TX)' && (await page.locator(`${row} [data-testid="fixer-lookup"]`).getAttribute('href')) === 'https://www.tdlr.texas.gov/verify.htm', 'fixer network: the row shows the license number beside the Texas lookup');
    ok((await count(page, '[data-testid="fixers-fictional"]')) === 0, 'fixer network: no fictional label on the fixers');
    await timed('fixer-approve', () => page.locator(`${row} [data-testid="fixer-approve"]`).click(), () => until(page, () => document.querySelectorAll('[data-testid="fixers-waiting"] li').length === 0));
    ok((await text(page, `${row} [data-testid="fixer-status"]`)) === 'Approved', 'fixer network: approved, and moved into the network');
    // A resident with no tie to the builder sends the job (the Rovo action), then the fixer replies in the portal.
    await page.goto(BASE + '?mock&as=resident', { waitUntil: 'load' });
    const sent = await call(page, 'sendFixerRequest', ROOF_JOB);
    const names = sent.ok && sent.data.sent ? sent.data.sentTo.map((x) => x.fixer) : [];
    ok(names.length === 3 && names.includes('Northgate Roof Care'), `fixer network: the job goes to the 3 nearest roofers, the new one included (${names.join(', ') || (sent.ok ? sent.data.message : sent.error.message)})`);
    const key = `${sent.data.jobId}-${names.indexOf('Northgate Roof Care') + 1}`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE + `?mock&view=portal&request=${key}`, { waitUntil: 'load' });
    await page.getByTestId('fixer-job').waitFor();
    ok((await text(page, '[data-testid="job-area"]')) === ROOF_JOB.area && !/resident/.test(await text(page, '[data-testid="fixer-job"]')), 'fixer network: the fixer sees the area and the words, never who sent it');
    await page.getByTestId('job-price').fill('450');
    await page.getByTestId('job-date').fill('2030-01-05');
    await timed('fixer-reply', () => page.getByTestId('job-send').click(), visible(page, '[data-testid="job-status"], .hl-msg.error'));
    ok(/You sent your price\. \$450, from 2030-01-05\./.test(await text(page, '[data-testid="job-status"]')), `fixer network: the price and date are sent (${await text(page, '[data-testid="job-status"], .hl-msg.error')})`);
    // The resident reads the replies and picks; the fixer's screen says so.
    await page.goto(BASE + '?mock&as=resident', { waitUntil: 'load' });
    const replies = await call(page, 'fixerReplies', {});
    const mine = replies.ok ? replies.data.rows.find((r) => r.fixer === 'Northgate Roof Care') : undefined;
    ok(mine && mine.status === 'quoted' && mine.price === 450 && !/recommend|best/i.test(JSON.stringify(replies.data)), 'fixer network: the reply is listed with its price, no ranking words');
    const pick = await call(page, 'pickFixer', { fixer: 'Northgate Roof Care' });
    ok(pick.ok && pick.data.contact === JOIN.contact, `fixer network: the resident picks and gets the fixer's contact (${pick.ok ? pick.data.picked : pick.error.message})`);
    await page.goto(BASE + `?mock&view=portal&request=${key}`, { waitUntil: 'load' });
    await page.getByTestId('job-status').waitFor();
    ok(/You were chosen/.test(await text(page, '[data-testid="job-status"]')), 'fixer network: the fixer sees they were chosen');
    const errs = await errors();
    ok(errs.length === 0, `fixer network: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * Before and after (owner's ask, 15 Dec): on a phone, the slider follows a drag (mouse and touch) and the arrow keys,
 * the handle moves the visible split, the phase strip steps through every photo (an empty dashed stop for a step with
 * no photo), Raise and final jumps to the ends, the AI line says "Photo check" (and "Cannot tell" when it cannot),
 * Watch the repair opens it at the end, and QA still presses Sign: the suggestion never signs. No sideways scroll and
 * no layout shift at 390 px.
 */
async function beforeAfter() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-10', '[data-testid="ba-card"]', { width: 390, height: 844, name: 'panel' });
  try {
    const card = '[data-testid="ba-card"]';
    const frame = `${card} [data-testid="ba-slider"]`;
    const handle = `${card} [data-testid="ba-slider-handle"]`;
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "start" }), card);
    // The AI line: labelled a suggestion, and honest when it cannot tell.
    ok(/Photo check/.test(await text(page, `${card} [data-testid="ba-ai"]`)), 'the AI line says Photo check');
    // Live 17 Dec: the story item's sample pair is the same tub wall, so the line fits the story (labelled a sample).
    ok((await page.locator(`${card} [data-testid="ba-ai-line"]`).getAttribute('data-verdict')) === 'looks_fixed' && /^Looks fixed:.*wall beside the tub/.test(await text(page, `${card} [data-testid="ba-ai-line"]`)), `HL-10 sample says Looks fixed about the wall it shows ("${await text(page, `${card} [data-testid="ba-ai-line"]`)}")`);
    ok((await count(page, `${card} [data-testid="ba-ai-check"]`)) === 0, 'no Check with AI on the AI sample photos (never sent to the model)');
    ok((await page.locator(handle).getAttribute('role')) === 'slider' && (await page.locator(handle).getAttribute('aria-valuenow')) === '50', 'the handle is a slider at 50 to start');
    // A mouse drag from the middle to a quarter: the split and the clip follow.
    const box = await page.locator(frame).boundingBox();
    const y = box.y + box.height / 2;
    await timed('ba-drag', async () => {
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.35, y, { steps: 4 });
      await page.mouse.move(box.x + box.width * 0.25, y, { steps: 4 });
      await page.mouse.up();
    }, () => until(page, (s) => Number(document.querySelector(s).getAttribute('data-split')) <= 27, frame));
    const split = Number(await page.locator(frame).getAttribute('data-split'));
    ok(split >= 23 && split <= 27, `a drag to a quarter moves the split there (${split})`);
    const clip = await page.evaluate((s) => getComputedStyle(document.querySelector(`${s} .hl-ba-clip`)).clipPath, frame);
    ok(new RegExp(`${100 - split}%`).test(clip), `the before photo shows only left of the handle (${clip})`);
    const hb = await page.locator(handle).boundingBox();
    ok(Math.abs(hb.x + hb.width / 2 - (box.x + (box.width * split) / 100)) < 3, 'the handle sits on the split line');
    // A touch drag (a finger is a pointer of type touch): pointer events, as a phone sends them.
    await page.evaluate(([s, x0, x1, yy]) => {
      const el = document.querySelector(s);
      const ev = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: yy, isPrimary: true }));
      ev('pointerdown', x0);
      ev('pointermove', (x0 + x1) / 2);
      ev('pointermove', x1);
      ev('pointerup', x1);
    }, [frame, box.x + box.width * 0.25, box.x + box.width * 0.8, y]);
    const touched = Number(await page.locator(frame).getAttribute('data-split'));
    ok(touched >= 78 && touched <= 82, `a finger drag to four fifths moves the split (${touched})`);
    // Keyboard: arrows move by 5, Home and End go to the ends, aria-valuenow follows.
    await page.locator(handle).focus();
    await timed('ba-key', () => page.keyboard.press('ArrowLeft'), () => until(page, (s) => document.querySelector(s).getAttribute('aria-valuenow') === String(Number(document.querySelector(s).closest('[data-split]').getAttribute('data-split'))), handle));
    const afterLeft = Number(await page.locator(handle).getAttribute('aria-valuenow'));
    ok(afterLeft === touched - 5, `ArrowLeft moves the handle 5 (${touched} to ${afterLeft})`);
    await page.keyboard.press('Home');
    ok((await page.locator(handle).getAttribute('aria-valuenow')) === '0' && /inset\(0(px)? 100%/.test(await page.evaluate((s) => document.querySelector(`${s} .hl-ba-clip`).style.clipPath, frame)), 'Home shows all after');
    await page.keyboard.press('End');
    ok((await page.locator(handle).getAttribute('aria-valuenow')) === '100', 'End shows all before');
    ok(/100 percent before/.test(await page.locator(handle).getAttribute('aria-valuetext')), 'the handle says what it shows in words');
    // Phases: it opens on raise and final; every stop steps through, both sides one phase at a time.
    const journey = `${card} [data-testid="ba-journey"]`;
    ok((await page.locator(journey).getAttribute('data-end')) === 'ends', 'the panel opens on raise and final, the pair the AI line is about');
    // Calm (wave 2B): the slider alone at first sight; every photo in order is one tap away, by keyboard too.
    const allSum = `${card} [data-testid="ba-all"] > summary`;
    ok((await page.evaluate((s) => document.querySelector(s).closest('details').open, allSum)) === false && /^All 9 photos$/.test((await text(page, allSum)).trim()), `the strip of every photo is folded at first sight (${(await text(page, allSum)).trim()})`);
    await page.evaluate((s) => document.querySelector(s).focus(), allSum);
    await page.keyboard.press('Enter');
    ok(await until(page, (s) => document.querySelector(s).closest('details').open, allSum, 3000), 'Enter on All 9 photos opens the strip');
    const stops = await count(page, `${card} .hl-ba-stop`);
    ok(stops === 9, `HL-10 has 9 stops: the raise photo and 8 steps (${stops})`);
    await timed('ba-stop', () => page.locator(`${card} [data-testid="ba-stop-1"]`).click(), () => until(page, (s) => document.querySelector(s).getAttribute('data-end') === '1', journey));
    ok(/^1 of 8: Step 1/.test(await text(page, `${card} [data-testid="ba-pair"]`)), 'the first stop pairs the raise photo with step 1');
    ok(/^Raised$/.test(await text(page, `${card} .hl-ba-tag.before`)), 'the before side is the raise photo');
    ok((await count(page, `${card} [data-testid="ba-ai-line"]`)) === 0, 'the AI line about raise and final hides on another pair');
    let seen = 1;
    for (let k = 2; k <= 8; k++) {
      await page.keyboard.press('ArrowRight');
      if (await until(page, ([s, n]) => document.querySelector(s).getAttribute('data-end') === String(n), [journey, k], 3000)) seen = k;
    }
    ok(seen === 8, `ArrowRight on the strip steps through every phase (${seen} of 8)`);
    await page.keyboard.press('ArrowRight');
    ok((await page.locator(journey).getAttribute('data-end')) === '8', 'past the last phase it stays there');
    await page.keyboard.press('ArrowLeft');
    ok((await page.locator(journey).getAttribute('data-end')) === '7', 'ArrowLeft steps back one phase');
    ok(/^Step 6/.test(await text(page, `${card} .hl-ba-tag.before`)) && /^Step 7/.test(await text(page, `${card} .hl-ba-tag.after`)), 'both sides moved together');
    await timed('ba-ends', () => page.locator(`${card} [data-testid="ba-ends"]`).click(), () => until(page, (s) => document.querySelector(s).getAttribute('data-end') === 'ends', journey));
    ok(/Raise and final photo/.test(await text(page, `${card} [data-testid="ba-pair"]`)) && (await count(page, `${card} [data-testid="ba-ai-line"]`)) === 1, 'Raise and final jumps to the ends and the AI line comes back');
    // 390 px: no sideways scroll, the slider full width, nothing shifted.
    const side = await sideways(page);
    ok(side.scroll <= 0, `no sideways scroll at 390 px (${side.scroll} ${side.wide.join(', ')})`);
    const fb = await page.locator(frame).boundingBox();
    const cb = await page.locator(card).boundingBox();
    ok(fb.width >= cb.width - 40, `the slider is the card's full width (${Math.round(fb.width)} of ${Math.round(cb.width)})`);
    const shift = await shiftSoFar(page);
    ok(shift.total < 0.1, `no layout shift from the slider (${shift.total.toFixed(3)} ${shift.big})`);
    ok((await bannedMarks(page)).length === 0, 'no dashes or middle dots on the screen');
    // The suggestion never signs: the item waits on QA's own decisions (the claim, then Sign and close).
    const before = await call(page, 'getSnagChain', { issueKey: 'HL-10' });
    ok(before.ok && !['signed', 'closed'].includes(before.data.snag.state) && !before.data.snag.signedAt, 'with the AI line on screen HL-10 is still waiting, not signed');
    await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry tiles' });
    // QA accepted the claim, so a different person (another site engineer) signs.
    await page.goto(BASE + '?mock&as=aaron-witness&role=qa&view=panel&issue=HL-10', { waitUntil: 'load' });
    await page.locator('[data-testid="decide-sign"]').waitFor({ timeout: 10000 });
    const still = await call(page, 'getSnagChain', { issueKey: 'HL-10' });
    ok(still.ok && !still.data.snag.signedAt && (await count(page, '[data-testid="ba-ai-line"]')) === 1, 'Sign and close is still QA\'s press; the AI line did not sign');
    await page.locator('[data-testid="decide-sign"]').click();
    const after = await until(page, () => !document.querySelector('[data-testid="decide-sign"]'), null, 10000);
    const done = await call(page, 'getSnagChain', { issueKey: 'HL-10' });
    ok(after && done.ok && !!done.data.snag.signedAt, 'signed only after QA pressed Sign and close');
    // Watch the repair: the last event offers the photos, the journey opens on the pair that ends there.
    await page.locator('[data-testid="replay-open"]').first().click();
    await page.locator('[data-testid="replay"]').waitFor();
    // The replay reads its timeline first; then End goes to the last event (the sign-off).
    await until(page, () => Number(document.querySelector('[data-testid="replay-slider"]')?.max) > 1);
    await page.locator('[data-testid="replay-slider"]').focus();
    await page.keyboard.press('End');
    ok(await until(page, () => { const r = document.querySelector('[data-testid="replay-slider"]'); return r && r.value === r.max; }), 'End goes to the last event of the replay');
    await timed('ba-replay-open', () => page.locator('[data-testid="replay-ba-open"]').click(), visible(page, '[data-testid="replay-ba"] [data-testid="ba-journey"]'));
    ok((await count(page, '[data-testid="replay-ba"] .hl-ba-stop')) >= 2, 'Watch the repair: the journey over the replay has its stops');
    ok((await errors()).length === 0, `no page errors (${(await errors()).join(' | ').slice(0, 200)})`);
  } finally {
    await context.close();
  }
}

/** A comeback with steps still to record: each step with no photo is an empty dashed stop, named, never skipped. */
async function beforeAfterGaps() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-19', '[data-testid="ba-card"]', { width: 390, height: 844, name: 'panel' });
  try {
    const card = '[data-testid="ba-card"]';
    ok((await page.locator(`${card} [data-testid="ba-ai-line"]`).getAttribute('data-verdict')) === 'still_there', 'the comeback sample says Still there');
    ok((await page.locator(`${card} [data-testid="ba-slider"]`).getAttribute('data-aligned')) === 'true', 'both photos have a spot, so they are lined up by it');
    const gaps = await page.evaluate((s) => [...document.querySelectorAll(`${s} .hl-ba-stop.gap`)].map((b) => b.getAttribute('aria-label')), card);
    ok(gaps.length === 3 && gaps[0] === '7. No photo for step 6', `steps 6 to 8 are empty stops named for the step (${gaps.join(', ')})`);
    ok((await page.evaluate((s) => getComputedStyle(document.querySelector(`${s} .hl-ba-stop.gap`)).borderStyle, card)) === 'dashed', 'an empty stop is dashed');
    await page.locator(`${card} [data-testid="ba-all"] > summary`).click();
    await page.locator(`${card} [data-testid="ba-stop-6"]`).click();
    ok(/No photo for step 6/.test(await text(page, `${card} [data-testid="ba-after"] .hl-ba-none.gap`)), 'the empty stop shows its gap in the after half');
    ok((await errors()).length === 0, 'no page errors');
  } finally {
    await context.close();
  }
}

const GROUPS = { beforeAfter, beforeAfterGaps, book, csvRetry, brief, procedureStep, procedureTighten, hold, activity, demoBack, distilled, demoLoad, demoNoValidator, checkers, settingsImport, loop, vp, walk, walkAccepted, fixer, fixerNetwork };
/**
 * Live 17 Dec. Photo labels: the slider's two names are plain text under the frame (on the photo, white on a dark chip,
 * they read as pills), on the panel and on the owner's card. Honesty labels ("AI sample", "Sample") never touch the
 * "pointed here" ring: the label goes to the corner across from it.
 */
async function photoLabels() {
  const tagsOf = (page, s) => page.evaluate((x) => {
    const frame = document.querySelector(`${x} .hl-ba-frame`).getBoundingClientRect();
    return [...document.querySelectorAll(`${x} .hl-ba-tag`)].map((t) => {
      const cs = getComputedStyle(t);
      const r = t.getBoundingClientRect();
      return { text: t.textContent, under: r.top >= frame.bottom - 0.5, inside: r.left >= frame.left - 0.5 && r.right <= frame.right + 0.5, plain: /rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) && cs.borderTopWidth === '0px' && cs.borderRadius === '0px' && cs.textTransform === 'none', white: cs.color === 'rgb(255, 255, 255)' };
    });
  }, s);
  for (const [q, s, where, w, h] of [
    ['?mock&reset&role=qa&view=panel&issue=HL-10', '[data-testid="ba-card"]', 'panel HL-10', 1440, 900],
    ['?mock&reset&role=qa&view=panel&issue=HL-10', '[data-testid="ba-card"]', 'panel HL-10 390', 390, 844],
    ['?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tproof-HL-3"]', 'owner 1204', 1440, 900],
    ['?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tproof-HL-3"]', 'owner 1204 390', 390, 844],
  ]) {
    const { context, page, errors } = await openPage(browser, q, `${s} .hl-ba-tag`, { width: w, height: h, name: 'labels' });
    try {
      await page.waitForTimeout(800);
      const tags = await tagsOf(page, s);
      ok(tags.length === 2 && tags.every((t) => t.under && t.inside && t.plain && !t.white), `${where}: the two photo names are plain text under the photo, no chip (${JSON.stringify(tags)})`);
      ok(tags.every((t) => /^[A-Z]/.test(t.text) && t.text !== t.text.toUpperCase()), `${where}: the names are sentence case (${tags.map((t) => t.text).join(' / ')})`);
      ok((await page.evaluate((x) => document.querySelectorAll(`${x} .hl-ba-frame .hl-ba-tag`).length, s)) === 0, `${where}: no label sits on the photo`);
      ok((await errors()).length === 0, `${where}: no console errors`);
    } finally {
      await context.close();
    }
  }
  // Every ringed photo: the label on it is clear of the ring. HL-21 is the closed card of the live check (HL-48 there).
  let ringed = 0;
  for (const [q, where, w] of [
    ['?mock&reset&role=qa&view=panel&issue=HL-21', 'HL-21 closed card', 1440], ['?mock&reset&role=qa&view=panel&issue=HL-21&entry=context', 'HL-21 closed card, Jira column', 360], ['?mock&reset&role=qa&view=panel&issue=HL-21&entry=context', 'HL-21 closed card, Jira column as live (262 px)', 262],
    ['?mock&reset&role=qa&view=panel&issue=HL-10', 'HL-10 panel', 1440], ['?mock&reset&role=qa&view=panel&issue=HL-19', 'HL-19 panel', 390], ['?mock&reset&role=qa&tab=site', 'Site list', 1440],
  ]) {
    const { context, page } = await openPage(browser, q, 'body', { width: w, height: 900, name: 'ring-labels', list: /tab=site/.test(q) });
    try {
      await page.waitForTimeout(3000);
      const r = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const hit = (a, b) => a.width > 0 && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const rings = [...document.querySelectorAll('.hl-ring')].filter((x) => box(x).width > 0);
        const clash = [];
        for (const ring of rings) {
          const host = ring.closest('.hl-illus, .hl-rowthumb, .hl-decide-photo');
          for (const l of host ? host.querySelectorAll('.hl-illus-tag, .hl-rowthumb-tag, .hl-decide-sample') : []) if (hit(box(ring), box(l))) clash.push(`${l.textContent} at ${Math.round(box(l).left)},${Math.round(box(l).top)}`);
        }
        return { rings: rings.length, clash, labels: [...document.querySelectorAll('.hl-illus-tag, .hl-rowthumb-tag, .hl-decide-sample')].filter((x) => box(x).width > 0).length };
      });
      ringed += r.rings;
      ok(r.clash.length === 0, `${where}: no honesty label touches a ring (${r.rings} rings, ${r.labels} labels; ${r.clash.join(' | ') || 'clear'})`);
    } finally {
      await context.close();
    }
  }
  ok(ringed >= 3, `ring labels: the seeded rings were on the pages checked (${ringed})`);
}

/**
 * Live 17 Dec: the door code sheet at 1200 px was cut under the side panel with Close off screen, and its cards were
 * out of order. It is centred in the app frame at every width, Close stays in sight (also after scrolling the signs),
 * and the cards read in unit order.
 */
async function doorSheet() {
  for (const [w, h] of [[1470, 703], [1200, 679], [900, 679], [700, 679], [390, 844]]) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { width: w, height: h, name: 'door-sheet' });
    try {
      await page.evaluate(() => document.querySelector('[data-testid="open-doors"]').click());
      await page.locator('[data-testid="door-codes"] .hl-door-card').first().waitFor();
      const at = () => page.evaluate(() => {
        const d = document.querySelector('[data-testid="door-codes"]').getBoundingClientRect();
        const c = [...document.querySelectorAll('[data-testid="door-codes"] button')].find((b) => b.textContent.trim() === 'Close');
        const r = c.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { left: Math.round(d.left), right: Math.round(d.right), vw: innerWidth, vh: innerHeight, closeSeen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && (top === c || c.contains(top)), title: document.elementFromPoint(d.left + 30, d.top + 30)?.closest('[data-testid="door-codes"]') !== null };
      });
      const a = await at();
      ok(a.left >= 0 && a.right <= a.vw && Math.abs(a.left - (a.vw - a.right)) <= 2 && a.title, `${w}px door sheet: whole and centred in the app frame, nothing under the side panel (${a.left} to ${a.right} of ${a.vw})`);
      ok(a.closeSeen, `${w}px door sheet: Close is on screen and on top`);
      await page.evaluate(() => { document.querySelector('[data-testid="door-codes"]').scrollTop = 900; });
      await page.waitForTimeout(200);
      ok((await at()).closeSeen, `${w}px door sheet: Close stays in sight after scrolling the signs`);
      const ids = await page.evaluate(() => [...document.querySelectorAll('.hl-door-card')].map((c) => c.getAttribute('data-testid').slice(5)));
      const sorted = [...ids].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
      ok(ids.length > 8 && ids.join() === sorted.join() && /0101$/.test(ids[0]) && /0102$/.test(ids[1]) && /0103$/.test(ids[2]), `${w}px door sheet: the cards are in unit order (${ids.slice(0, 5).join(', ')})`);
      await page.evaluate(() => [...document.querySelectorAll('[data-testid="door-codes"] button')].find((b) => b.textContent.trim() === 'Close').click());
      ok(await until(page, () => !document.querySelector('[data-testid="door-codes"]')), `${w}px door sheet: Close closes it`);
      ok((await errors()).length === 0, `${w}px door sheet: no console errors`);
    } finally {
      await context.close();
    }
  }
}
/**
 * The procedure byline as a rail (21 Dec): MS-WP-03's eight steps in one row, open items counted at their step, the
 * comeback cell red with x3 and opening the Rework lens; the item keys fold behind See items. A contractor gets nothing,
 * no error box.
 */
async function bylineRail() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { list: true, name: 'site' });
  try {
    const pat = await call(page, 'comebackPatterns', { procedure: 'MS-WP-03' });
    const pageId = pat.ok ? pat.data.procedures[0].pageId : '';
    ok(!!pageId, `byline: MS-WP-03 has a page (${pageId})`);
    await page.goto(BASE + `?mock&role=qa&view=procedure&page=${pageId}`, { waitUntil: 'load' });
    ok(await page.locator('[data-testid="procedure-rail"]').waitFor().then(() => true, () => false), 'byline: the step rail shows');
    ok((await count(page, '[data-testid="procedure-rail"] li')) === 8, 'byline: one cell per step, eight');
    const back = await page.evaluate(() => { const li = document.querySelector('[data-testid="rail-step-8"]'); return { cls: li?.className, text: li?.innerText.replace(/\s+/g, ' ') }; });
    ok(back.cls === 'back' && /x3/.test(back.text ?? ''), `byline: step 8 is the red comeback cell with x3 (${back.cls}, "${back.text}")`);
    ok(await page.evaluate(() => !document.querySelector('.hl-proc-more').open), 'byline: the item keys fold behind See items');
    // The preview has no Jira page to link to, so the cell shows its count; procedurePage.test.ts checks the link.
    ok(await page.evaluate(() => [...document.querySelectorAll('[data-testid="procedure-rail"] li.open .count')].some((e) => Number(e.textContent) > 0)), 'byline: a step with open items shows how many wait there');
    ok((await errors()).length === 0, 'byline: no console errors');
    await page.goto(BASE + `?mock&persona=contractor&company=AquaSeal%20Contractors&view=procedure&page=${pageId}`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    ok((await count(page, '[data-testid="procedure-byline"], .hl-msg.error')) === 0, 'byline: a contractor gets nothing, no error box');
  } finally {
    await context.close();
  }
}
GROUPS.bylineRail = bylineRail;
GROUPS.photoLabels = photoLabels;
GROUPS.doorSheet = doorSheet;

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
