// Photo read (docs/photo-look-contract.md): a phone capture is read, the panel shows the read under the photo, the
// triage box prefills the trade and the urgent box from it, the phone's answer runs round 2, and Rovo's photo-read
// action returns it. Then the edges: still reading (pending, then ready), a failed read, no photo, a narrow screen, and
// an item with no read. The mock's reader is a fixed sample (no model runs in the preview) and says so on the card.
// Run: k6 run e2e/k6/photo-look.js (HL_ONLY=lookEdges runs one).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, text, count, ok, until, call, seedPhoto, sideways } from './lib.js';

const ACTIONS = ['look-panel-open', 'look-accept'];
const t = thresholds(ACTIONS);
// The edge pages open narrow and reload on purpose: their vitals are not the budget here.
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { photoLook: browserScenario({ maxDuration: '6m' }) }, thresholds: t };

const DAMP = seedPhoto(open, 'damp');
const photo = `data:image/jpeg;base64,${DAMP.buffer}`;
const CAPTURE = { unitId: 'A-12-1204', room: 'Master bath', text: 'Stain on the ceiling by the window', pointX: 0.4, pointY: 0.3, dataUrl: photo };
const SEEN = 'A brown stain on the ceiling where it meets the wall, with paint lifting.';

const capture = async (page, extra = {}) => {
  const r = await call(page, 'phoneCapture', { ...CAPTURE, ...extra });
  return r.ok ? r.data.issueKey : `error: ${r.error.message}`;
};
const panelUrl = (key) => BASE + `?mock&role=qa&view=panel&issue=${key}`;
const prefill = (page) => page.evaluate(() => ({ trade: document.getElementById('tri-d')?.value, urgent: document.querySelector('[data-testid="triage-urgent"] input')?.checked ?? null }));

/** Journey: capture with the phone's crop, the read shows under the photo, prefill, the answer, Rovo, one-tap accept. */
async function look() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { name: 'site' });
  try {
    const key = await capture(page, { cropDataUrl: photo });
    ok(/^HL-\d+$/.test(key), `look: the phone capture is saved (${key})`);
    await timed('look-panel-open', () => page.goto(panelUrl(key), { waitUntil: 'load' }), () => page.getByTestId('look-card').waitFor());
    const card = await text(page, '[data-testid="look-card"]');
    ok(/Iris, photo read \(a suggestion\)/.test(card) && card.includes(SEEN), `look: the triage box shows the photo read, labelled a suggestion (${card.slice(0, 160)})`);
    ok(/Suggests mold and water damage/.test(await text(page, '[data-testid="look-trade"]')), `look: the trade is named in words (${await text(page, '[data-testid="look-trade"]')})`);
    ok(/Asked on the phone: Is it wet to the touch now\?/.test(await text(page, '[data-testid="look-question"]')), 'look: the open question shows');
    ok((await count(page, '[data-testid="look-thread"] [data-testid="look-question"]')) === 1 && (await count(page, '[data-testid^="look-qa-"]')) === 0, 'thread: before an answer the thread under the raise photo holds the open question only');
    // The pointed-here ring (wave 2B): on every copy of the raise photo in the panel, at the spot the phone sent (0.4, 0.3).
    await until(page, () => document.querySelectorAll('[data-testid="chain"] [data-testid="spot-ring"]').length >= 2, null, 5000);
    const rings = await page.evaluate(() => [...document.querySelectorAll('[data-testid="chain"] [data-testid="spot-ring"]')].map((r) => {
      const img = r.parentElement.querySelector('img').getBoundingClientRect();
      const c = r.getBoundingClientRect();
      return { x: Math.round(((c.left + c.width / 2 - img.left) / img.width) * 100), y: Math.round(((c.top + c.height / 2 - img.top) / img.height) * 100), inDecide: !!r.closest('[data-testid="decide"]') };
    }));
    ok(rings.length >= 2 && rings.some((r) => r.inDecide) && rings.every((r) => r.x >= 25 && r.x <= 55 && r.y >= 15 && r.y <= 45), `ring: the pointed-here ring sits on the raise photo where the engineer pointed, on the card and in the triage box (${JSON.stringify(rings)})`);
    ok(!/sample|no model ran/i.test(card), 'look: no sample label on the read');
    ok(!/[\u2013\u2014\u00b7]/.test(card), 'look: no dashes or middle dots on the card');
    // The outline: no reader returns a region today, so none is drawn; one stored with the read is drawn where it says,
    // and a box off the photo is not drawn at all.
    ok((await count(page, '[data-testid="look-region"]')) === 0, 'outline: a read with no region draws no outline');
    const setRegion = async (region) => {
      await call(page, 'lookRegion', { issueKey: key, region });
      await page.goto(panelUrl(key), { waitUntil: 'load' });
      await page.getByTestId('look-card').waitFor();
    };
    await setRegion({ x: 0.3, y: 0.2, w: 0.2, h: 0.2 });
    await until(page, () => !!document.querySelector('[data-testid="triage"] [data-testid="look-region"]'), null, 5000);
    const box = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="triage"] [data-testid="look-region"]');
      if (!r) return null;
      const img = r.parentElement.querySelector('img').getBoundingClientRect();
      const c = r.getBoundingClientRect();
      return { x: Math.round(((c.left - img.left) / img.width) * 100), y: Math.round(((c.top - img.top) / img.height) * 100), w: Math.round((c.width / img.width) * 100) };
    });
    ok(!!box && box.x >= 20 && box.x <= 40 && box.y >= 10 && box.y <= 30 && box.w >= 10 && box.w <= 30, `outline: the stored region is drawn on the raise photo where it says (${JSON.stringify(box)})`);
    await setRegion({ x: 0.9, y: 0.2, w: 0.3, h: 0.2 });
    await page.waitForTimeout(500);
    ok((await count(page, '[data-testid="look-region"]')) === 0, 'outline: a region off the photo is not drawn');
    await setRegion(undefined);
    const pre = await prefill(page);
    ok(pre.trade === 'plumbing' && pre.urgent === false, `look: triage prefills the trade from the read, water first, and no urgent (${JSON.stringify(pre)})`);
    // The phone's voice answer (a "SmartSnagFix answer:" comment), and the comment trigger's round 2.
    const a = await call(page, 'lookAnswer', { issueKey: key, answer: 'yes, damp to the touch' });
    ok(a.ok && a.data.look && a.data.look.round === 2 && a.data.look.question === null && a.data.look.hazard === true, `look: the answer runs round 2 (${JSON.stringify(a.ok ? a.data.look : a.error)})`);
    const again = await call(page, 'lookAnswer', { issueKey: key, answer: 'again' });
    ok(again.ok && again.data.look === null, 'look: an answer with no open question does nothing');
    await page.goto(panelUrl(key), { waitUntil: 'load' });
    await page.getByTestId('look-card').waitFor();
    const card2 = await text(page, '[data-testid="look-card"]');
    const thread = await text(page, '[data-testid="look-thread"]');
    ok(thread.includes('Is it wet to the touch now?') && thread.includes('yes, damp to the touch') && (await count(page, '[data-testid="look-question"]')) === 0, `thread: the question and the answer show, and nothing is left to ask (${thread.replace(/\s+/g, ' ')})`);
    ok(!card2.includes('yes, damp to the touch'), 'thread: the photo read card does not repeat the answer');
    const line = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="look-qa-0"]');
      const d = document.querySelector('[data-testid="decide"]');
      const img = d?.querySelector('figure img');
      // Slice 2: on a wide card the photo is the left column and the thread sits beside it; on a narrow card, under it.
      const bb = b.getBoundingClientRect(), ib = img?.getBoundingClientRect();
      return { h: Math.round(bb.height), under: !!img && d.contains(b) && (bb.top >= ib.bottom || bb.left >= ib.right), n: document.querySelectorAll('[data-testid^="look-qa-"]').length };
    });
    ok(line.n === 1 && line.h <= 48 && line.under, `thread: one line for the question and answer, beside or under the raise photo on the card (${JSON.stringify(line)})`);
    // Live 16 Dec: an answer showed cut with an ellipsis. Each line is its full words, with nothing to open.
    ok((await page.getByTestId('look-qa-0').getAttribute('aria-expanded')) === null && !thread.includes('...') && !thread.includes('\u2026'), 'thread: the line is the whole question and answer, no ellipsis and nothing to open');
    ok(!/[\u2013\u2014\u00b7]/.test(thread), 'thread: no dashes or middle dots');
    const pre2 = await prefill(page);
    ok(pre2.trade === 'plumbing' && pre2.urgent === true, `look: the hazard the answer gave prefills urgent (${JSON.stringify(pre2)})`);
    const r = await call(page, 'photoRead', { issueKey: key });
    ok(r.ok && r.data.status === 'ready' && r.data.look.discipline === 'plumbing' && /Rovo did not see the image/.test(r.data.note), `look: Rovo's photo-read returns the stored read (${r.ok ? r.data.line : r.error.message})`);
    await timed('look-accept', () => page.getByTestId('triage-accept').click(), () => until(page, () => !document.querySelector('[data-testid="triage"]')));
    const c = await call(page, 'getSnagChain', { issueKey: key });
    ok(c.ok && c.data.snag.triage === 'accepted' && c.data.snag.discipline === 'plumbing' && c.data.snag.urgent === true, `look: one tap accepts the read's trade and urgent flag (${c.ok ? `${c.data.snag.discipline} ${c.data.snag.urgent}` : c.error.message})`);
    ok(c.ok && c.data.snag.rawText === CAPTURE.text, 'look: the raw words stay frozen');
    await page.getByTestId('look-card').waitFor();
    ok((await count(page, '[data-testid="look-card"]')) === 1, 'look: after triage the read sits under the photo');
    ok((await count(page, '[data-testid="look-thread"] [data-testid="look-qa-0"]')) === 1, 'thread: after triage the question and answer stay on the item');
    const errs = await errors();
    ok(errs.length === 0, `look: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edges: pending then ready (honest "Reading the photo"), a failed read, no photo, 390 px, no read for Rovo. */
async function lookEdges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"]', { name: 'site' });
  try {
    // Still reading: the first page keeps the slow read running; a second page shows what is saved so far.
    const slow = await capture(page, { lookDelayMs: 3000 });
    await call(page, 'previewWait', { ms: 1 });
    const view = await context.newPage();
    await view.goto(panelUrl(slow), { waitUntil: 'load' });
    await view.getByTestId('look-card').waitFor();
    ok(/^Reading the photo$/.test((await text(view, '[data-testid="look-pending"]')).trim()), 'edges: while the model works the card says "Reading the photo", with no answer made up');
    ok((await count(view, '[data-testid="look-seen"]')) === 0 && (await count(view, '[data-testid="triage-urgent"]')) === 0, 'edges: no reading and no urgent prefill while pending');
    await page.waitForTimeout(3500);
    await call(page, 'previewWait', { ms: 1 });
    await view.reload({ waitUntil: 'load' });
    ok(await until(view, () => !!document.querySelector('[data-testid="look-seen"]')), 'edges: once read, the reading replaces "Reading the photo"');
    await view.close();
    // A failed read: said plainly, the capture is saved, and triage falls back to the words.
    const bad = await capture(page, { lookFail: true });
    await page.goto(panelUrl(bad), { waitUntil: 'load' });
    await page.getByTestId('look-card').waitFor();
    ok(/The photo could not be read\. Triage it from the words\./.test(await text(page, '[data-testid="look-error"]')), 'edges: a failed read says so');
    const c = await call(page, 'getSnagChain', { issueKey: bad });
    ok(c.ok && c.data.snag.triage === 'pending' && c.data.look.status === 'error', 'edges: the capture is saved and waits for triage');
    ok((await count(page, '[data-testid="triage-urgent"]')) === 0, 'edges: no urgent prefill from a failed read');
    // No photo: nothing is read and no card shows.
    const none = await capture(page, { dataUrl: undefined });
    await page.goto(panelUrl(none), { waitUntil: 'load' });
    await page.getByTestId('triage').waitFor();
    ok((await count(page, '[data-testid="look-card"]')) === 0, 'edges: a capture with no photo has no photo read');
    const r = await call(page, 'photoRead', { issueKey: none });
    ok(r.ok && r.data.status === 'none' && !r.data.look, `edges: Rovo is told there is no photo read (${r.ok ? r.data.line : r.error.message})`);
    // A phone width panel: the card fits (one browser context at a time in k6, so the same page, made narrow).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(panelUrl(slow), { waitUntil: 'load' });
    await page.getByTestId('look-card').waitFor();
    const s = await sideways(page);
    ok(s.scroll <= 0, `edges: at 390 px the panel with the read does not scroll sideways (${s.scroll} ${s.wide.join(', ')})`);
    // A long answer at 390 px: wrapped in full, never cut, and still no sideways scroll.
    const LONG = 'yes it is damp to the touch and the patch has spread about two feet along the wall since this morning';
    await call(page, 'lookAnswer', { issueKey: slow, answer: LONG });
    await page.goto(panelUrl(slow), { waitUntil: 'load' });
    await page.getByTestId('look-qa-0').waitFor();
    const whole = await page.evaluate(() => { const b = document.querySelector('[data-testid="look-qa-0"]'); const st = getComputedStyle(b); return { cut: b.scrollWidth > b.clientWidth + 1 || st.textOverflow === 'ellipsis', h: Math.round(b.getBoundingClientRect().height) }; });
    ok(!whole.cut && whole.h > 30 && (await text(page, '[data-testid="look-qa-0"]')).includes(LONG), `thread: at 390 px a long answer wraps in full (${whole.h} px), not cut`);
    ok((await sideways(page)).scroll <= 0, 'thread: the wrapped line does not scroll the panel sideways');
    // An item with no photo read has no thread.
    await page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-10', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    ok((await count(page, '[data-testid="look-thread"]')) === 0 && (await count(page, '[data-testid="chain"] [data-testid="spot-ring"]')) === 0, 'thread: an item raised on the plan has no thread and no ring');
    const errs = await errors();
    ok(errs.length === 0, `edges: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/**
 * Live 16 Dec: the demo had no photo-read thread or clip to show. HL-21 is seeded as a phone capture: its two questions
 * and answers under the photo, the read labelled a sample, and Play for the sample clip, which plays in the panel. Its
 * words, photo, steps and clip are one wet-area wall stain (live 16 Dec: a ceiling stain had a tub-wall clip and
 * "retile" steps), and each answer shows in full (live: "The AC closet ...").
 */
async function seededThread() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-21', '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.locator('[data-testid="look-thread"]').waitFor();
    const lines = await page.evaluate(() => [...document.querySelectorAll('[data-testid="look-thread"] li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
    ok(lines.length === 2 && /wet to the touch/.test(lines[0]) && /where the tub meets the wall\.$/.test(lines[1]), `seeded: HL-21 shows its two questions and full answers under the photo (${lines.join(' | ')})`);
    const cut = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="look-qa-"]')].some((b) => b.scrollWidth > b.clientWidth + 1));
    ok(!cut, 'seeded: no answer is cut short');
    const card = await text(page, '[data-testid="look-card"]');
    ok(/wall beside the tub/.test(card) && !/ceiling/i.test(card + lines.join(' ')), `seeded: the photo read names the wall stain by the tub, no ceiling (${card.replace(/\s+/g, ' ').slice(0, 160)})`);
    const steps = await page.evaluate(() => document.body.innerText);
    ok(/retile/i.test(steps) && /tub/i.test(steps), 'seeded: the wet-area steps (retile) sit on a tub-wall item');
    ok(!/sample|no model ran/i.test(await text(page, '[data-testid="look-card"]')), 'seeded: no sample label on the read');
    const play = page.locator('[data-testid="clip-play-HL-21"]');
    ok((await play.count()) === 1 && /^Play the clip$/.test((await play.innerText()).trim()), 'seeded: Play the clip sits in the panel');
    await play.click();
    ok(await until(page, () => { const v = document.querySelector('[data-testid="clip-video-HL-21"] video'); return !!v && v.src.startsWith('blob:') && v.readyState >= 2; }, null, 8000), 'seeded: the sample clip plays in the panel');
    const e = await errors();
    ok(e.length === 0, `seeded: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { look, lookEdges, seededThread };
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
