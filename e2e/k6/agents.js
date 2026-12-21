// The Agents lens (design-research/agents-page/v2/SPEC.md): lit units on the tower with their chain of agent marks, the
// job card (frames, the crew's words, one stamp box per hand), the wiring view of a hop (what went in, how the harness ran
// it, what came out) and How it runs. Who sees what per persona, one resolver call per screen, and Janus refusing HL-3.
// The crew's earlier record of step 5 and the video itself are service calls as the contractor, said so where they happen.
// Run: k6 run e2e/k6/agents.js (HL_ONLY=engineer|refusal|how|phone|personas). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { actionMs, browserScenario, thresholds, openPage, timed, visible, text, count, until, call, asRole, sendVideo, previewNow, seedPhoto, dataUrl, chk, go, chainOf, screenOk, runGroups, snap, callsMade, surfaceRule } from './lib.js';

const ACTIONS = ['lens-arrive', 'card-open', 'wire-open', 'wire-close', 'card-approve', 'how-open', 'how-back'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
// The lens reads again every 5 s: a video sent from a phone lights its unit within one read.
t['action_ms{action:lens-arrive}'] = ['max<7000'];
export const options = { scenarios: { agents: browserScenario({ maxDuration: '12m' }) }, thresholds: t };

const STEP = seedPhoto(open, 'gauge-c');
const LENS = '?mock&reset&role=qa&tab=agents';
const ROVO = /\bRovo\b/;
const n = async (page, name) => (await callsMade(page)).filter((c) => c === name).length;

/** The crew records step 5 of HL-2, the pressure test that waits on a video check (the contractor, as a service call). */
async function recordStep5(page) {
  const c = await chainOf(page, 'HL-2');
  const up = await asRole(page, 'HL-2', 'contractor', 'uploadPhoto', { dataUrl: dataUrl(STEP) });
  return up.ok ? asRole(page, 'HL-2', 'contractor', 'recordStage', { seq: 5, photoKey: up.data.photoKey, capturedAt: await previewNow(page), reading: 0.4, doorCode: c && c.demoDoorCode }) : up;
}

/** 1. Site engineer: the lens at rest, a video arrives and lights 0701, the job card, Iris's wiring, then he approves. */
async function engineer() {
  const { context, page, errors } = await openPage(browser, LENS, '[data-testid="agents-lens"]', { name: 'lens' });
  try {
    await page.getByTestId('agents-chain-A-12-1204').waitFor();
    await chk(page, (await page.getByTestId('lens-agents').getAttribute('aria-pressed')) === 'true', 'engineer: the Agents lens is pressed in the lens row');
    const s0 = await text(page, '[data-testid="agents-sentence"]');
    await chk(page, s0 === 'Agents handed 2 units to a person today.', `engineer: the sentence counts the units ("${s0}")`);
    await chk(page, (await count(page, '[data-testid^="agents-chain-"]')) === 2, 'engineer: two chains, 1204 and 1401');
    const label = await page.getByTestId('agents-chain-A-12-1204').getAttribute('aria-label');
    await chk(page, /^Unit 1204, HL-3: Janus, Done check; Penn, Rovo agent; then AquaSeal Contractors crew, next is step 3$/.test(label), `engineer: a chain at rest is marks only, its accessible name reads it ("${label}")`);
    await chk(page, (await text(page, '[data-testid="agents-chain-A-12-1204"]')).trim() === '1204', 'engineer: at rest no agent name shows beside the tower');
    await chk(page, (await n(page, 'getAgentsLens')) === 1, `engineer: the lens makes one read on open (${await n(page, 'getAgentsLens')})`);
    await until(page, () => !!document.querySelector('[data-testid="tower-canvas"]')?.getAttribute('data-solid'), null, 10000);
    const solid = await page.evaluate(() => document.querySelector('[data-testid="tower-canvas"]')?.getAttribute('data-solid') ?? '');
    await chk(page, solid === 'A-12-1204 A-14-1401', `engineer: only the units agents touched are solid ("${solid}")`);
    await screenOk(page, errors, 'engineer lens', { shift: true });
    await snap(page, 'lens-rest');

    // The crew sends the video of step 5 (as the contractor, a service call); the lens reads again and 0701 lights.
    const r5 = await recordStep5(page);
    await chk(page, r5.ok && r5.data.status === 'witness_pending', `engineer: step 5 waits on its video (${r5.ok ? r5.data.status : r5.error.message})`);
    const v = await sendVideo(page, 'HL-2', 5);
    await chk(page, v && v.ok, `engineer: the crew's video is in (${v && v.ok ? 'sent' : v ? v.error.message : 'not waiting'})`);
    await call(page, 'setActingRole', { role: 'qa' });
    await timed('lens-arrive', async () => {}, visible(page, '[data-testid="agents-chain-A-07-0701"][data-lit]', 7000));
    const s1 = await text(page, '[data-testid="agents-sentence"]');
    await chk(page, s1 === 'Step 5 in Unit 0701 waits on Paula Nash.', `engineer: the lit chain's sentence names the step and the person ("${s1}")`);
    const lit = await text(page, '[data-testid="agents-chain-A-07-0701"]');
    await chk(page, /Iris\s+photo check/.test(lit) && /Portia\s+legal check/.test(lit) && /Paula Nash\s+site engineer/.test(lit) && !ROVO.test(lit), `engineer: lit, the chain names Iris and Portia with their tags and ends in Paula Nash, and never says Rovo ("${lit.replace(/\s+/g, ' ')}")`);
    await chk(page, (await page.getByTestId('agents-chain-A-07-0701').getAttribute('data-arrived')) !== null, 'engineer: the chain that just arrived draws in');
    await snap(page, 'lens-lit');

    // The job card: one call, the frames, his words, one box per hand and the decider last.
    const before = await n(page, 'getAgentCard');
    await timed('card-open', () => page.getByTestId('agents-open').click(), visible(page, '[data-testid="agent-stamp-you"]'));
    await chk(page, (await n(page, 'getAgentCard')) - before === 1, 'engineer: the job card is one call');
    const cs = await text(page, '[data-testid="agent-card-sentence"]');
    await chk(page, cs === 'Check the step 5 video in Unit 0701.', `engineer: the card's one sentence ("${cs}")`);
    await chk(page, (await count(page, '[data-testid^="agent-frames-"]')) === 6, 'engineer: 6 frames to pick from');
    await chk(page, /^"Done as the procedure says\."$/.test((await text(page, '[data-testid="agent-said"]')).trim()), "engineer: the crew's words, quoted");
    const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="agent-stamps"] [data-testid^="agent-stamp-"]')].map((b) => b.getAttribute('data-testid')));
    // Archie files the item in Teamwork Graph on each chain write (one box, wherever his newest push fell).
    await chk(page, boxes.filter((b) => b !== 'agent-stamp-archie').join(' ') === 'agent-stamp-memory agent-stamp-person agent-stamp-iris agent-stamp-portia agent-stamp-you' && boxes.filter((b) => b === 'agent-stamp-archie').length === 1, `engineer: the memory first, then one box per hand in order with Archie once, the decider last (${boxes.join(' ')})`);
    await chk(page, (await page.evaluate(() => document.querySelector('[data-testid="agent-stamp-you"]').tagName)) !== 'BUTTON', "engineer: the decider's box is not a button");
    await chk(page, (await text(page, '[data-testid="agent-stamp-you"]')).includes('Paula Nash'), 'engineer: the decider is Paula Nash');
    await chk(page, (await count(page, '[data-testid="decide-witness"]')) === 1 && (await text(page, '[data-testid="decide-witness"]')).trim() === 'Approve step 5', 'engineer: one filled button, Approve step 5');
    await chk(page, (await count(page, '[data-testid="decide-visit"]')) === 0, 'engineer: Visit and Reject wait behind one link');
    await page.getByTestId('agent-more').click();
    await chk(page, (await count(page, '[data-testid="decide-visit"]')) === 1 && (await count(page, '[data-testid="decide-reject"]')) === 1, 'engineer: Visit or reject opens the two other choices');
    await screenOk(page, errors, 'engineer card');
    await snap(page, 'card');

    // Iris's wiring view: no call; frames and words in, Green and the reason out; no Took, as the sample sent none.
    const calls = (await callsMade(page)).length;
    await timed('wire-open', () => page.getByTestId('agent-stamp-iris').click(), visible(page, '[data-testid="agent-wire"]'));
    await chk(page, (await page.getByTestId('agent-stamp-iris').getAttribute('aria-pressed')) === 'true', 'engineer: the box inverts (aria-pressed)');
    await chk(page, (await text(page, '[data-testid="agent-wire-close"]')).trim() === 'Close', 'engineer: the top button reads Close');
    const wire = await text(page, '[data-testid="agent-wire"]');
    await chk(page, (await count(page, '[data-testid^="agent-wire-frame-"]')) === 6 && /Done as the procedure says/.test(wire), 'engineer: In holds the 6 frames and his words');
    await chk(page, /Started by\s+A person's tap/.test(wire) && !/Ran on/.test(wire) && /Model\s+No model ran for this one/.test(wire) && /May never\s+approve, sign or close/.test(wire), `engineer: the harness, as logged; the preview's sample reader ran nowhere, so no Ran on ("${wire.replace(/\s+/g, ' ').slice(0, 300)}")`);
    await chk(page, (await count(page, '[data-testid="agent-wire-took"]')) === 0, 'engineer: no time was logged, so no Took is drawn');
    await chk(page, /Green/.test(await text(page, '[data-testid="agent-wire-out"]')), 'engineer: Out is Green with its reason');
    await chk(page, !ROVO.test(wire), 'engineer: the AI check is never called Rovo');
    // Frame pictures load through the photo path the strip uses; the view itself reads nothing.
    const after = (await callsMade(page)).slice(calls).filter((c) => c !== 'getPhoto');
    await chk(page, after.length === 0, `engineer: the wiring view makes no call (${after.join(' ')})`);
    await snap(page, 'wire-iris');
    await timed('wire-close', () => page.keyboard.press('Escape'), () => until(page, () => !document.querySelector('[data-testid="agent-wire"]') && document.activeElement?.getAttribute('data-testid') === 'agent-stamp-iris'));
    await chk(page, (await count(page, '[data-testid="agent-wire"]')) === 0, 'engineer: Escape closes the wiring view, focus back on its box');

    // He approves: the demo's duty refusal first (he sent the video as the crew), then the labelled override.
    await page.getByTestId('agent-card-back').focus();
    await page.getByTestId('decide-witness').click();
    if (await until(page, () => !!document.querySelector('[data-testid="demo-override"]'), null, 3000)) await page.getByTestId('demo-override').click();
    await timed('card-approve', async () => {}, () => until(page, () => /approved/.test(document.querySelector('[data-testid="agent-stamp-you"]')?.className ?? '')));
    const s5 = (await chainOf(page, 'HL-2'))?.stages.find((s) => s.seq === 5);
    await chk(page, s5 && s5.status === 'verified', `engineer: step 5 is proven (${s5 && s5.status})`);
    await chk(page, /approved/.test((await page.getByTestId('agent-stamp-you').getAttribute('class')) ?? ''), "engineer: the decider's box fills");
    await screenOk(page, errors, 'engineer approved');
    await page.keyboard.press('Escape');
    await chk(page, await until(page, () => document.activeElement?.getAttribute('data-chain') === 'HL-2', null, 3000), 'engineer: back on the tower, focus on the chain that opened the card');
  } finally {
    await snap(page, 'engineer-end');
    await context.close();
  }
}

/** 2. Janus refuses HL-3 at Jira's Done: a logged hop with the validator, its steps and its time. */
async function refusal() {
  const { context, page, errors } = await openPage(browser, LENS, '[data-testid="agents-lens"]', { name: 'refusal' });
  try {
    const done = await call(page, 'jiraDone', { issueKey: 'HL-3' });
    await chk(page, done.ok && !done.data.moved, `refusal: Jira's Done on HL-3 is refused (${done.ok ? done.data.message : done.error.message})`);
    await go(page, LENS.replace('&reset', ''));
    await page.getByTestId('agents-chain-A-12-1204').click();
    await page.getByTestId('agent-stamp-janus').waitFor();
    // No photo on this card: the stage opens on its first stamp (21 Dec, shot 08), the top button still says Tower.
    const stage = await page.evaluate(() => ({ wire: !!document.querySelector('[data-testid="agent-wire"]'), frames: document.querySelectorAll('[data-testid^="agent-frames-"]').length, first: document.querySelector('[data-testid="agent-stamps"] button.box:not(.mem)')?.getAttribute('aria-pressed'), back: !!document.querySelector('[data-testid="agent-card-back"]') }));
    await chk(page, stage.frames > 0 || (stage.wire && stage.first === 'true' && stage.back), `refusal: a card with no photo opens on its first stamp, never an empty stage (${JSON.stringify(stage)})`);
    const cs = await text(page, '[data-testid="agent-card-sentence"]');
    await chk(page, cs === 'Jira will not close HL-3.', `refusal: the card says it ("${cs}")`);
    await chk(page, (await text(page, '[data-testid="agent-open-item"]')).trim() === 'Open punch item', 'refusal: the one button opens the punch item');
    // Lane D (D6): the Memory box comes first and opens the item's record read back, as a rail and a date line; no call.
    const memCalls = (await callsMade(page)).length;
    await page.getByTestId('agent-stamp-memory').click();
    await page.locator('[data-testid="agent-memory"]').waitFor();
    const mem = await page.evaluate(() => ({ src: document.querySelector('[data-testid="agent-memory-source"]')?.textContent ?? '', rail: document.querySelectorAll('[data-testid="agent-memory-rail"] .hl-arail-step').length, ticks: document.querySelectorAll('[data-testid="agent-memory-tick"]').length, line: !!document.querySelector('[data-testid="agent-memory-line"]') }));
    await chk(page, /^(Teamwork Graph|SmartSnagFix)/.test(mem.src) && mem.rail === 8 && mem.ticks > 0 && !mem.line, `refusal: Memory names its source and draws the rail and the decisions, words on tap only (${JSON.stringify(mem)})`);
    await page.locator('[data-testid="agent-memory-tick"]').first().click();
    await chk(page, (await text(page, '[data-testid="agent-memory-line"]')).length > 10, 'refusal: a tick shows its one sentence');
    await chk(page, (await callsMade(page)).slice(memCalls).filter((c) => c !== 'getPhoto').length === 0, 'refusal: the Memory view makes no call');
    await snap(page, 'memory');
    await page.getByTestId('agent-wire-close').click();
    await page.getByTestId('agent-stamp-janus').click();
    const wire = await text(page, '[data-testid="agent-wire"]');
    await chk(page, /Started by\s+Jira's Done transition/.test(wire) && /Ran on\s+Jira workflow validator/.test(wire) && /Model\s+none, fixed rules/.test(wire) && /May never\s+open without proof/.test(wire), `refusal: Janus's harness ("${wire.replace(/\s+/g, ' ').slice(0, 260)}")`);
    await chk(page, /Refused\s+6 of 8 steps unproven/.test(await text(page, '[data-testid="agent-wire-out"]')), 'refusal: Out is Refused, 6 of 8 steps unproven');
    await chk(page, (await count(page, '.hl-arail-step.miss')) === 6, 'refusal: In marks the 6 unproven steps');
    await chk(page, /s$/.test((await text(page, '[data-testid="agent-wire-took"]')).trim()), 'refusal: the validator was timed, so Took shows');
    await screenOk(page, errors, 'refusal');
    await snap(page, 'wire-janus');
    await page.getByTestId('agent-open-item').click();
    await chk(page, await until(page, () => !!document.querySelector('.hl-drawer'), null, 5000), 'refusal: Open punch item opens HL-3 in the drawer');
  } finally {
    await context.close();
  }
}

/** 3. How it runs: one drawing, no call, Tower goes back with focus on the button. */
async function how() {
  const { context, page, errors } = await openPage(browser, LENS, '[data-testid="agents-lens"]', { name: 'how' });
  try {
    await page.getByTestId('agents-chain-A-12-1204').waitFor();
    const calls = (await callsMade(page)).length;
    await timed('how-open', () => page.getByTestId('agents-how').click(), visible(page, '[data-testid="agents-how-view"] .hl-aplan'));
    await chk(page, (await text(page, '[data-testid="agents-how-sentence"]')) === 'Agents carry the proof, and a person decides.', 'how: its one sentence');
    await chk(page, (await count(page, '[data-testid="agents-how-view"] .num')) === 7, 'how: seven numbered hops');
    const words = await text(page, '[data-testid="agents-how-view"]');
    await chk(page, ['Phone', 'Atlassian Forge', 'Cloudflare', 'Gemma 4 26B', 'frames and words', 'words only', 'when asked'].every((w) => words.includes(w)), 'how: the three pads, the model and the line key');
    await chk(page, (await callsMade(page)).length === calls, 'how: How it runs makes no call');
    await screenOk(page, errors, 'how');
    await snap(page, 'how');
    await timed('how-back', () => page.getByTestId('agents-how-back').click(), () => until(page, () => document.activeElement?.getAttribute('data-testid') === 'agents-how'));
  } finally {
    await context.close();
  }
}

/** 4. Phone widths: the card stacks, the wiring view hides the stamp row, the action bar sits on the bottom edge. */
async function phone() {
  for (const [w, h] of [[390, 844], [360, 573]]) {
    const { context, page, errors } = await openPage(browser, LENS, '[data-testid="agents-lens"]', { width: w, height: h, name: `phone-${w}` });
    try {
      await page.getByTestId('agents-chain-A-12-1204').waitFor();
      await screenOk(page, errors, `phone ${w} lens`);
      await recordStep5(page);
      await sendVideo(page, 'HL-2', 5);
      await call(page, 'setActingRole', { role: 'qa' });
      await go(page, LENS.replace('&reset', ''));
      await page.getByTestId('agents-chain-A-07-0701').click();
      await page.getByTestId('agent-stamp-iris').waitFor();
      const bar = await page.evaluate(() => { const b = document.querySelector('[data-testid="agent-card"] .tb').getBoundingClientRect(); return { bottom: Math.round(b.bottom), vh: innerHeight }; });
      await chk(page, Math.abs(bar.bottom - bar.vh) <= 1, `phone ${w}: the action bar is pinned to the bottom edge (${JSON.stringify(bar)})`);
      await chk(page, !(await text(page, '[data-testid="agent-card"] .top')).includes('Fictional'), `phone ${w}: the card's top row has no fictional label`);
      await screenOk(page, errors, `phone ${w} card`);
      await page.getByTestId('agent-stamp-iris').click();
      await page.getByTestId('agent-wire').waitFor();
      await chk(page, await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="agent-stamps"]')).display === 'none'), `phone ${w}: the wiring view hides the stamp row`);
      const col = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="agent-wire"]')).flexDirection);
      await chk(page, col === 'column', `phone ${w}: In, the box and Out stack (${col})`);
      await screenOk(page, errors, `phone ${w} wire`);
      await snap(page, `phone-${w}-wire`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.getByTestId('agents-how').click();
      await page.locator('[data-testid="agents-how-view"] .hl-ariser').waitFor();
      await chk(page, (await count(page, '[data-testid="agents-how-view"] .hl-aplan')) === 0, `phone ${w}: How it runs is the riser, its own drawing`);
      await screenOk(page, errors, `phone ${w} how`);
    } finally {
      await context.close();
    }
  }
}

/** 5. Who sees what: the site team gets the lens; the crew, an owner and the public never do, on screen or by call. */
async function personas() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&tab=agents', '[data-testid="agents-lens"]', { name: 'costing' });
  try {
    await chk(page, (await count(page, '[data-testid="lens-agents"]')) === 1, 'personas: costing (approver) has the Agents lens');
    await page.getByTestId('agents-chain-A-12-1204').waitFor();
    await go(page, '?mock&role=vp');
    await page.getByTestId('lenses').waitFor();
    await chk(page, (await count(page, '[data-testid="lens-agents"]')) === 1, 'personas: the VP has the Agents lens');
    await go(page, '?mock&role=contractor');
    await page.waitForTimeout(1500);
    await chk(page, (await count(page, '[data-testid="lens-agents"]')) === 0, 'personas: the contractor has no Agents lens');
    const lens = await call(page, 'getAgentsLens', {});
    const card = await call(page, 'getAgentCard', { issueKey: 'HL-3' });
    await chk(page, !lens.ok && lens.error.code === 'FORBIDDEN_ROLE' && !card.ok && card.error.code === 'FORBIDDEN_ROLE', "personas: the contractor's calls are refused, so Iris's mark never reaches him");
    await go(page, '?mock&persona=tenant&unit=A-12-1204');
    await page.getByTestId('tdue-HL-3').waitFor();
    await chk(page, (await count(page, '[data-testid="lens-agents"]')) === 0, 'personas: the resident has no Agents lens');
    const owner = await call(page, 'getAgentsLens', {});
    await chk(page, !owner.ok, 'personas: the resident cannot read the lens');
    const rule = await surfaceRule(page, 'getAgentsLens', { moduleKey: 'hl-portal-step' });
    const ruleCard = await surfaceRule(page, 'getAgentCard', { moduleKey: 'hl-portal-step' });
    await chk(page, !rule.may && !ruleCard.may, 'personas: the public portal may not call the lens or the card');
    await screenOk(page, errors, 'personas');
  } finally {
    await context.close();
  }
}

/**
 * Lane G (linkage, 21 Dec): Vera's Needs review is a red mark on the Rework lens and on the waiting tiles, and the mark
 * opens the procedure changes; a phone capture carries the phone mark; an agent's link to a step opens that step.
 */
async function linkage() {
  for (const width of [1440, 390]) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa&tab=vp', '[data-testid="vp-review-MS-WP-03"]', { width, height: width < 500 ? 844 : 900, name: 'vp' });
    try {
      const chip = (await text(page, '[data-testid="vp-review-MS-WP-03"]')).replace(/\s+/g, ' ').trim();
      await chk(page, chip === 'MS-WP-03 needs review, Vera says', `${width}px linkage: Vera's verdict on the Rework lens ("${chip}")`);
      await chk(page, (await count(page, '[data-testid="vp-review-MS-WP-03"] svg.hl-ag')) === 1, `${width}px linkage: with Vera's own mark`);
      const inside = await page.evaluate(() => { const r = document.querySelector('[data-testid="vp-review-MS-WP-03"]').getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; });
      await chk(page, inside, `${width}px linkage: the mark fits the screen`);
      await screenOk(page, errors, `${width}px linkage vp`);
      await snap(page, `G-vera-vp-${width}`);
      await page.getByTestId('vp-review-MS-WP-03').click();
      await page.locator('[data-testid="procedure-change-MS-WP-03"]').waitFor({ timeout: 10000 });
      await chk(page, true, `${width}px linkage: the mark opens the procedure changes for MS-WP-03`);
      // Round 3, K8: every agent-written line names its agent; none says only Rovo or SmartSnagFix.
      const dash = await call(page, 'getDashboard', {});
      const plans = dash.ok ? dash.data.approvals.filter((a) => /^Ask .* fix plan/i.test(a.what)).map((a) => a.what) : [];
      await chk(page, plans.length > 0 && plans.every((w) => w === 'Ask Penn for a fix plan'), `${width}px linkage: the fix plan asks name Penn (${[...new Set(plans)].join(', ')})`);
      const card = await text(page, '[data-testid="procedure-changes"]');
      await chk(page, !/Rovo's reading|Rovo picked|Rovo wrote/.test(card), `${width}px linkage: the change card's reading is Vera's`);

      await go(page, '?mock&role=qa');
      await page.getByTestId('waiting-open').click();
      await page.locator('[data-testid="waiting-strip"]').waitFor({ timeout: 10000 });
      const d = await call(page, 'getDashboard', {});
      const want = d.ok ? d.data.approvals.filter((a) => a.role === 'qa') : [];
      const marks = await page.evaluate(() => ({ review: [...document.querySelectorAll('[data-testid^="wait-review-"]')].map((e) => e.dataset.testid.slice(12)), phone: [...document.querySelectorAll('[data-testid^="wait-phone-"]')].map((e) => e.dataset.testid.slice(11)) }));
      const shown = new Set(await page.evaluate(() => [...document.querySelectorAll('[data-testid^="wait-tile-"]')].map((e) => e.dataset.testid.slice(10))));
      const wantReview = [...new Set(want.filter((a) => a.review && shown.has(a.issueKey)).map((a) => a.issueKey))].sort();
      const wantPhone = [...new Set(want.filter((a) => a.phone && shown.has(a.issueKey)).map((a) => a.issueKey))].sort();
      await chk(page, wantReview.length > 0 && [...new Set(marks.review)].sort().join() === wantReview.join(), `${width}px linkage: Vera's mark on the tiles of items on MS-WP-03 (${marks.review.join(' ')} vs ${wantReview.join(' ')})`);
      await chk(page, [...new Set(marks.phone)].sort().join() === wantPhone.join(), `${width}px linkage: the phone mark on phone captures only (${marks.phone.join(' ')} vs ${wantPhone.join(' ')})`);
      await snap(page, `G-wait-marks-${width}`);

      const h3 = await chainOf(page, 'HL-3');
      await go(page, `?mock&role=qa&flat=${h3.snag.unitId}&snag=HL-3&step=2`);
      await page.locator('[data-testid="step-row-2"]').waitFor({ timeout: 10000 });
      await until(page, () => document.querySelector('[data-testid="step-row-2"]')?.classList.contains('sel'), null, 5000);
      await chk(page, await page.evaluate(() => document.querySelector('[data-testid="step-row-2"]').classList.contains('sel')), `${width}px linkage: ?step=2 from an agent's link opens step 2 of HL-3`);
      await screenOk(page, errors, `${width}px linkage step`);
    } finally {
      await context.close();
    }
  }
}

/**
 * Lane J (B1, B8): every open-screen an agent can make moves the open page, from the tower and from the list. The
 * service's openScreen pushes the move (the preview's pushScreen plays window.__hlScreen), so the link words, the push
 * and the page's handler run end to end. A lens goes back to the tower first; tab=site opens the list on the change card;
 * change=<procedure> opens that card over the Rework lens with the failed step's red cell.
 */
const SCREEN_MOVES = [
  ['tower', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="items"]'],
  ['unit', { unit: '1401' }, '.hl-sheet.is-unit'],
  ['floor', { floor: '12' }, '.hl-sheet.is-floor'],
  ['item', { issueKey: 'HL-3' }, '[data-testid="drawer"] [data-testid="chain"], [data-testid="drawer"] .hl-chain'],
  ['replay', { issueKey: 'HL-3' }, '.hl-sheet.is-unit'],
  ['money', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="money"]'],
  ['money-lines', {}, '[data-testid="bills-lines"]'],
  ['rules', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="rules"]'],
  ['rework', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="vp"]'],
  ['agents', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="agents"]'],
  ['schedule', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="schedule"]'],
  ['crew', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="crew"]'],
  ['contractors', { contractor: 'AquaSeal' }, '[data-testid="dashboard"][data-view="tower"][data-lens="contractors"]'],
  ['owners', {}, '[data-testid="dashboard"][data-view="tower"][data-lens="owners"]'],
  ['door-codes', {}, '[data-testid="door-codes"]'],
  ['settings', {}, '[data-testid="settings"]'],
  ['procedure-changes', {}, '.hl-dash[data-tab="site"] [data-testid="procedure-changes"]'],
  ['owner-next', { issueKey: 'HL-3' }, null],
];

async function screens() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="dashboard"][data-view="tower"]', { name: 'screens' });
  try {
    for (const from of ['tower', 'list']) {
      for (const [screen, target, sel] of SCREEN_MOVES) {
        // Start each move from a clean page on the view under test: no drawer, no dialog.
        await go(page, `?mock&role=qa${from === 'list' ? '&tab=overview' : ''}`);
        await page.locator(from === 'list' ? '.hl-dash' : '[data-testid="dashboard"][data-view="tower"]').first().waitFor({ timeout: 10000 });
        const r = await call(page, 'openScreen', { screen, agent: 'vera', ...target });
        if (!sel) {
          // owner-next is the owner's own portal page: a link, never a move of this page.
          await chk(page, r.ok || /owner's report|portal/i.test(r.error && r.error.message), `screens from ${from}: ${screen} answers with a link or says why (${r.ok ? r.data.link : r.error.message})`);
          continue;
        }
        await chk(page, r.ok, `screens from ${from}: ${screen} gives a link (${r.ok ? r.data.link : r.error.message})`);
        const moved = await page.locator(sel).first().waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
        await chk(page, moved, `screens from ${from}: the ${screen} move lands (${sel})`);
      }
    }
    // B9: the Agents lens shows Archie's Teamwork Graph picture beside the chains (an admin, as the preview user is).
    await go(page, '?mock&role=qa&tab=agents');
    const graph = await page.locator('[data-testid="agents-graph"] [data-testid="graph-picture"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
    await chk(page, graph && (await text(page, '[data-testid="agents-graph"] figcaption')).includes('Archie'), 'screens: the Agents lens draws the Teamwork Graph picture under Archie\'s mark');
    await snap(page, 'J-agents-graph');
    // A change link: its card over the Rework lens, the failed step a red cell on the procedure's rail.
    await go(page, '?mock&role=qa&tab=site&change=MS-WP-03');
    await page.locator('[data-testid="drawer"] [data-testid="procedure-change-MS-WP-03"]').waitFor({ timeout: 10000 });
    await chk(page, (await count(page, '[data-testid="dashboard"][data-view="tower"][data-lens="vp"]')) === 1, 'screens: change=MS-WP-03 opens over the Rework lens');
    await chk(page, (await count(page, '[data-testid="drawer"] [data-testid="pc-rail"] li.back')) === 1, 'screens: the change card draws the failed step as one red cell');
    await chk(page, (await count(page, '[data-testid="drawer"] [data-testid^="procedure-change-"]')) === 1, 'screens: only that procedure is in the card');
    await screenOk(page, errors, 'screens change');
    await snap(page, 'J-change-card');
    // The same change as a move, from the list.
    await go(page, '?mock&role=qa&tab=overview');
    await page.locator('.hl-dash').first().waitFor({ timeout: 10000 });
    await page.evaluate(() => window.__hlScreen('vera', 'tab=site&change=MS-WP-03'));
    const over = await page.locator('[data-testid="drawer"] [data-testid="procedure-change-MS-WP-03"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
    await chk(page, over, 'screens: a change move from the list goes back to the tower and opens the card');
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ engineer, refusal, how, phone, personas, linkage, screens });
}
