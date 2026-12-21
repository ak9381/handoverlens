// Something else got damaged (R4) and the who pays dispute (C1), docs/planning SCENARIOS-DEEPDIVE-15DEC.md. R4: QA
// raises a linked item from a re-check or any repaired item; its cause draft charges the repairing work order; the link
// shows on both items. C1: the contractor disputes the draft with a reason; it waits on the approver as the decision
// card; uphold or change the cause, reason required; a trail row; the contractor is told. Then the edges.
// Run: k6 run e2e/k6/damage-dispute.js (HL_ONLY=damage runs one group).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, text, count, ok, until, call, asRole, pickPhoto, seedPhoto, shiftSoFar, sideways } from './lib.js';

const ACTIONS = ['damage-send', 'dispute-send', 'dispute-decide'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
export const options = { scenarios: { damage: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const SHOT = seedPhoto(open, 'damp');
const chain = async (page, key) => {
  const r = await call(page, 'getSnagChain', { issueKey: key });
  return r.ok ? r.data : undefined;
};
const panel = async (page, query) => {
  await page.goto(BASE + query, { waitUntil: 'load' });
  await page.getByTestId('chain').waitFor();
};

/** The two damage screens: the room, then the photo, the words and the trade. */
async function damageScreens(page, { room, words, trade, double = false, name }) {
  await page.locator('[data-testid="damage"][data-screen="room"]').waitFor();
  await page.locator('[data-testid="damage-rooms"] button', { hasText: room }).first().click();
  await page.getByTestId('damage-room-next').click();
  await page.locator('[data-testid="damage"][data-screen="what"]').waitFor();
  ok((await page.getByTestId('damage-send').getAttribute('disabled')) !== null, 'damage: Raise waits for the photo and the words');
  await pickPhoto(page, '[data-testid="damage-file"]', SHOT);
  await page.locator('[data-testid="damage"] img.hl-walkfail-shot').waitFor();
  await page.getByTestId('damage-words').fill(words);
  await page.getByTestId(`damage-trade-${trade}`).click();
  const send = page.getByTestId('damage-send');
  const tap = () => (double ? send.dblclick() : send.click());
  if (name) await timed(name, tap, () => until(page, () => /raised and linked to/.test(document.body.innerText)));
  else await tap();
}

/** 1. From the re-check verdict screen on HL-8 (closed, VoltLine): a plumbing item linked and charged to WO-121. */
async function damage() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&view=panel&issue=HL-8', '[data-testid="chain"]', { name: 'panel' });
  try {
    await page.getByTestId('recheck-open').click();
    await pickPhoto(page, '[data-testid="recheck-file"]', SHOT);
    await page.getByTestId('recheck-new').waitFor();
    await page.getByTestId('recheck-next').click();
    await page.locator('[data-testid="recheck"][data-screen="verdict"]').waitFor();
    ok((await count(page, '[data-testid="recheck"] button.hl-btn')) === 2, 'damage: the verdict stays one decision; the damage link is a small third choice');
    await page.getByTestId('recheck-damage').click();
    await damageScreens(page, { room: 'Living', words: 'Drilled into the pipe behind the new outlet, water leak at the baseboard', trade: 'plumbing', name: 'damage-send' });
    const msg = await text(page, '.hl-msg.success');
    ok(/^HL-\d+ raised and linked to HL-8\. The cause draft charges WO-121 \(VoltLine Electric\)\.$/.test(msg), `damage: the line names the new item and the charged work order ("${msg}")`);
    const key = /HL-\d+/.exec(msg)[0];
    const orig = await chain(page, 'HL-8');
    ok(orig.snag.state === 'closed' && (orig.snag.damaged || []).includes(key) && !orig.cameBackAs, 'damage: HL-8 stays Proven (it was fixed) and links the new item');
    // The key tag is a pair (tower button, small Jira icon): innerText breaks the line before it, the screen does not.
    ok(/Its repair damaged something else: HL-\d+/.test((await text(page, '[data-testid="damage-to"]')).replace(/\s+/g, ' ')), 'damage: HL-8\'s panel shows the link');
    ok((await count(page, `[data-testid="damage-to"] [data-testid="tag-open-${key}"]`)) === 1 && (await count(page, `[data-testid="damage-to"] [data-testid="jira-link-${key}"]`)) === 1, 'damage: the link opens the tower, with a small Jira link beside it');
    const c = await chain(page, key);
    ok(c.snag.causedBy && c.snag.causedBy.issueKey === 'HL-8' && c.snag.causedBy.woId === 'WO-121' && c.snag.lane === 'proven' && c.snag.room === 'Living', `damage: ${key} carries the link and the full procedure`);
    ok(c.plan && c.plan.proposedCause === 'other_trade', `damage: the plan's cause draft is other trade (${c.plan ? c.plan.proposedCause : 'no plan'})`);
    await panel(page, `?mock&role=qa&view=panel&issue=${key}`);
    ok(/Damaged during the repair of HL-8/.test((await text(page, '[data-testid="damage-from"]')).replace(/\s+/g, ' ')), 'damage: the new item\'s panel shows the link back');
    const th = await call(page, 'getItemThread', { issueKey: key });
    ok(th.ok && th.data.rows.some((r) => r.words === 'Damaged during the repair of HL-8'), 'damage: the trail row on the new item');
    // The plumber records other trade without picking a work order: the repairing one is the draft; QA confirms; who pays is a back charge.
    const rec = await call(page, 'setPersonaView', { persona: 'contractor', company: 'AquaSeal Contractors' });
    const up = await call(page, 'uploadPhoto', { issueKey: key, dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    const rca = await call(page, 'recordRca', { issueKey: key, method: 'looked behind the plate', causeClass: 'other_trade', note: 'Drill went through the supply pipe', photoKey: up.data.photoKey });
    ok(rec.ok && rca.ok, `damage: the plumber records other trade (${rca.ok ? 'ok' : rca.error.message})`);
    await call(page, 'setPersonaView', { persona: 'developer' });
    const conf = await asRole(page, key, 'qa', 'reviewRca', { decision: 'confirm' });
    const pay = await asRole(page, key, 'approver', 'draftPayer', {});
    ok(conf.ok && pay.ok && pay.data.payerKind === 'back_charge' && pay.data.payerWoId === 'WO-121', `damage: who pays drafts a back charge to WO-121 (${pay.ok ? `${pay.data.payerKind} ${pay.data.payerWoId}` : pay.error.message})`);
    const e = await errors();
    ok(e.length === 0, `damage: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. The contractor disputes on the panel; the approver's decision card; change the cause; the trail and the portal. */
async function dispute() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors&role=contractor&view=panel&issue=HL-1', '[data-testid="chain"]', { width: 390, name: 'panel' });
  try {
    ok((await count(page, '[data-testid="decide"]')) === 0, 'dispute: the contractor sees no decision card');
    await page.getByTestId('dispute-open').click();
    ok((await page.getByTestId('dispute-send').getAttribute('aria-disabled')) === 'true', 'dispute: Send waits for a reason');
    await page.getByTestId('dispute-reason').fill('The builder supplied the grout and it failed');
    await timed('dispute-send', () => page.getByTestId('dispute-send').click(), () => page.getByTestId('dispute-waiting').waitFor());
    ok((await count(page, '[data-testid="dispute-open"]')) === 0, 'dispute: one dispute only');
    // The portal shows the draft and where the dispute stands.
    await page.goto(BASE + '?mock&view=portal&request=DCP-1&snag=HL-1', { waitUntil: 'load' });
    const portal = await until(page, () => !!document.querySelector('[data-testid="portal-payer"]'), null, 8000);
    ok(portal && /You disputed it/.test(await text(page, '[data-testid="portal-payer"]')), 'dispute: the portal shows the draft and the dispute');

    await panel(page, '?mock&persona=developer&role=approver&view=panel&issue=HL-1');
    await page.getByTestId('dispute-decide').waitFor();
    ok(/AquaSeal Contractors disputes who pays/.test(await text(page, '[data-testid="decide"] h3')), 'dispute: the approver sees the dispute first, as the decision card');
    ok((await count(page, '[data-testid="payer"] button.primary')) === 0, 'dispute: no Confirm who pays while the dispute is open');
    const confirm = await call(page, 'reviewPayer', { issueKey: 'HL-1', decision: 'confirm' });
    ok(!confirm.ok, 'dispute: the server refuses a plain confirm while it is open');
    await page.getByTestId('dispute-change').click();
    await page.getByTestId('dispute-cause-material').click();
    ok((await page.getByTestId('dispute-decide-send').getAttribute('aria-disabled')) === 'true', 'dispute: the decision waits for a reason');
    await page.getByTestId('dispute-decide-reason').fill('The builder supplied the grout');
    await timed('dispute-decide', () => page.getByTestId('dispute-decide-send').click(), () => page.getByTestId('dispute-decided').waitFor());
    ok(/changed the cause from workmanship to material/.test(await text(page, '[data-testid="dispute-decided"]')), 'dispute: the who pays box says what was decided and why');
    const c = await chain(page, 'HL-1');
    ok(c.payer.status === 'confirmed' && c.payer.payerKind === 'supplier_claim' && c.rca.causeClass === 'material', 'dispute: the rule table worked out who pays from the new cause');
    ok((await count(page, '[data-testid="decide"]')) === 0, 'dispute: the card is gone once decided');
    const th = await call(page, 'getItemThread', { issueKey: 'HL-1' });
    ok(th.ok && th.data.rows.some((r) => r.words === 'Disputed who pays') && th.data.rows.some((r) => r.words === 'Decided the dispute: changed the cause from workmanship to material' && r.reason === 'The builder supplied the grout'), 'dispute: both trail rows, with the reason');
    const side = await sideways(page);
    ok(side.scroll <= 0, `dispute: 390 px, no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    const e = await errors();
    ok(e.length === 0, `dispute: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edges: who may not raise damage or decide; a second dispute; uphold on the card; a double tap decides once. */
async function edges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&view=panel&issue=HL-8', '[data-testid="chain"]', { name: 'panel' });
  try {
    // Slice 2 fix: More is a row of links in the fold; open the fold.
    if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').click();
    await page.getByTestId('more').waitFor();
    ok((await count(page, '[data-testid="damage-open"]')) === 0, 'edge: the approver sees no damage link');
    const wit = await call(page, 'raiseDamage', { issueKey: 'HL-8', room: 'Living', discipline: 'plumbing', words: 'Cracked tile', dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    ok(!wit.ok && wit.error.code === 'FORBIDDEN_ROLE', 'edge: the server refuses the approver');
    await panel(page, '?mock&role=qa&view=panel&issue=HL-4');
    // Slice 2 fix: More is a row of links in the fold; open the fold.
    if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').click();
    await page.getByTestId('more').waitFor();
    ok((await count(page, '[data-testid="damage-open"]')) === 0, 'edge: no damage link before any repair work');
    const early = await call(page, 'raiseDamage', { issueKey: 'HL-4', room: 'Master bedroom', discipline: 'architectural', words: 'Scuffed wall', dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    ok(!early.ok, 'edge: the server refuses damage before any repair work');
    // Any repaired item, double tap on Raise: one linked item.
    await panel(page, '?mock&role=qa&view=panel&issue=HL-14');
    // On any repaired item the link sits in More, so the panel stays calm at first sight.
    // Slice 2 fix: More is a row of links in the fold; open the fold.
    if (await page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count()) await page.getByTestId('rest-toggle').click();
    await page.getByTestId('more').waitFor();
    await page.getByTestId('damage-open').click();
    await damageScreens(page, { room: 'Bath', words: 'Cracked the floor tile next to the drain', trade: 'architectural', double: true });
    await until(page, () => /raised and linked to HL-14/.test(document.body.innerText));
    await page.waitForTimeout(600);
    const c = await chain(page, 'HL-14');
    ok((c.snag.damaged || []).length === 1, `edge: a double tap on Raise makes one linked item (${(c.snag.damaged || []).join(', ')})`);

    // Uphold, decided on the card.
    await call(page, 'setPersonaView', { persona: 'contractor', company: 'AquaSeal Contractors' });
    const d = await call(page, 'disputePayer', { issueKey: 'HL-16', reason: 'The tile setter cut the membrane' });
    ok(d.ok, 'edge: the contractor disputes HL-16');
    const twice = await call(page, 'disputePayer', { issueKey: 'HL-16', reason: 'Again, the tile setter' });
    ok(!twice.ok, 'edge: a second dispute is refused');
    await call(page, 'setPersonaView', { persona: 'developer' });
    const qa = await asRole(page, 'HL-16', 'qa', 'decideDispute', { decision: 'uphold', reason: 'Photos show the joint' });
    ok(!qa.ok && qa.error.code === 'FORBIDDEN_ROLE', 'edge: QA cannot decide a dispute');
    await panel(page, '?mock&role=approver&view=panel&issue=HL-16');
    await page.getByTestId('dispute-uphold').click();
    await page.getByTestId('dispute-decide-reason').fill('The step 8 photo shows the open joint');
    await page.getByTestId('dispute-decide-send').dblclick();
    await page.getByTestId('dispute-decided').waitFor();
    const th = await call(page, 'getItemThread', { issueKey: 'HL-16' });
    ok(th.ok && th.data.rows.filter((r) => r.action === 'dispute_decided').length === 1 && th.data.rows.some((r) => r.words === 'Decided the dispute: the draft stands'), 'edge: a double tap decides once, and the draft stands');
    const shift = await shiftSoFar(page);
    ok(shift.total < 0.1, `edge: layout shift stays small (${shift.total.toFixed(3)} ${shift.big})`);
    const e = await errors();
    ok(e.length === 0, `edge: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { damage, dispute, edges };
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
