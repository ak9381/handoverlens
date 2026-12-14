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
    ok(/Photo read \(a suggestion\)/.test(card) && card.includes(SEEN), `look: the triage box shows the photo read, labelled a suggestion (${card.slice(0, 160)})`);
    ok(/Suggests mold and water damage/.test(await text(page, '[data-testid="look-trade"]')), `look: the trade is named in words (${await text(page, '[data-testid="look-trade"]')})`);
    ok(/Asked on the phone: Is it wet to the touch now\?/.test(await text(page, '[data-testid="look-question"]')), 'look: the open question shows');
    ok(/Sample photo read in the preview: no model ran\./.test(card), 'look: the preview says its read is a sample');
    ok(!/[\u2013\u2014\u00b7]/.test(card), 'look: no dashes or middle dots on the card');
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
    ok(card2.includes('Is it wet to the touch now?') && card2.includes('yes, damp to the touch') && (await count(page, '[data-testid="look-question"]')) === 0, 'look: the card shows the question and answer, and nothing left to ask');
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
    const errs = await errors();
    ok(errs.length === 0, `edges: no console errors (${errs.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { look, lookEdges };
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
