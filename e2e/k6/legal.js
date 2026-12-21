// The legal agent per persona (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 7), clicked as a person
// would, each group at 1440 px then 390 px in its own page (its changes stay in that page's in-memory site).
// costing: WO-113 retainage 0 against the pinned subcontract, a reason, the certify hold, a second person's
// acknowledgment, restore. siteQa: the step lines, then a procedure page loosened in Confluence (?legaledit).
// contractor, vp, resident, public: who sees what. edges: double tap, reload, a stale pin, no jump while typing.
// Run: k6 run e2e/k6/legal.js (HL_ONLY=costing|siteQa|contractor|vp|resident|public|edges).
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, chk, go, screenOk, runGroups, snap, shiftSoFar } from './lib.js';

const ACTIONS = ['legal-type', 'legal-save', 'legal-ack', 'legal-line', 'legal-lens'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { legal: browserScenario({ maxDuration: '15m' }) }, thresholds: t };

const WIDTHS = [[1440, 900], [390, 844]];
const ROW = (wo) => `[data-testid="rates-${wo}"]`;
const flagsOn = async (page, woId) => {
  const r = await call(page, 'getLegal');
  return r.ok ? r.data.flags.filter((f) => f.scope.kind === 'wo' && f.scope.woId === woId) : [];
};
/** Settings, then one contractor's rates fold opened. */
async function openRates(page, wo) {
  // The approver lands on the Money lens (lane F8); on a phone the tools sit on the Items lens.
  if (!(await page.locator('[data-testid="open-settings"]').first().isVisible().catch(() => false))) await page.locator('[data-testid="lens-items"]').first().click().catch(() => undefined);
  await page.locator('[data-testid="open-settings"]').first().click();
  await page.locator(`[data-testid="rates-fold-${wo}"] > summary`).waitFor();
  await page.locator(`[data-testid="rates-fold-${wo}"] > summary`).click();
}
const certify113 = async (page) => {
  const s = await call(page, 'runningBillSheet', { woId: 'WO-113', billNo: 'RA-1' });
  return call(page, 'certifyRunningBill', { woId: 'WO-113', billNo: 'RA-1', overrides: [], importedAt: s.ok ? s.data.importedAt : undefined });
};

async function costing() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver', '[data-testid="building"]', { width: w, height: h, name: `legal-costing-${w}` });
    try {
      // WO-121: the seeded acknowledged flag; the acknowledgment's reason on the card, the change's reason behind a tap.
      await openRates(page, 'WO-121');
      const seeded = page.locator(`${ROW('WO-121')} [data-testid="legal-flag"]`);
      await seeded.waitFor();
      await seeded.locator('summary').click();
      const why = (await seeded.innerText()).replace(/\s+/g, ' ');
      await chk(page, /Acknowledged by [^:]+: Read the owner letter\./.test(why) && (why.match(/ wrote: /g) ?? []).length === 1, `${w}px costing: WO-121 shows its acknowledged flag with both reasons ("${why.slice(0, 160)}")`);
      await chk(page, (await count(page, `${ROW('WO-121')} [data-testid="legal-ack"]`)) === 0, `${w}px costing: an acknowledged flag has no Acknowledge`);

      // WO-113 at 0%: the subcontract clause on the line, Save asks for a reason.
      await page.locator('[data-testid="rates-fold-WO-113"] > summary').click();
      await page.getByTestId('rates-edit-WO-113').click();
      await timed('legal-type', () => page.getByTestId('rate-retention').fill('0'), () => until(page, () => /clause 7\.2/.test(document.querySelector('[data-testid="rates-WO-113"] [data-testid="legal-line"]')?.textContent ?? '')));
      const line = (await text(page, `${ROW('WO-113')} [data-testid="legal-line"]`)).trim();
      await chk(page, /^Below Skyline subcontract terms, clause 7\.2: at least 10%\. This is 0%\./.test(line), `${w}px costing: typing 0 shows the clause 7.2 line ("${line}")`);
      const refused = await call(page, 'saveRates', { woId: 'WO-113', retentionPct: 0 });
      const cites = refused.ok ? [] : (refused.error.details?.legal ?? []).map((f) => f.cite);
      await chk(page, !refused.ok && refused.error.code === 'VALIDATION' && refused.error.details?.needsReason && cites.some((c) => /clause 7\.2/.test(c)) && cites.some((c) => /§53\.101/.test(c)), `${w}px costing: the server refuses 0% without a reason, citing clause 7.2 and §53.101 (${cites.join(', ')})`);
      await chk(page, (await text(page, '[data-testid="rate-save"]')).trim() === 'Save with a reason', `${w}px costing: Save becomes Save with a reason`);
      await page.getByTestId('legal-reason').fill('short');
      const short = await call(page, 'saveRates', { woId: 'WO-113', retentionPct: 0, reason: 'short' });
      await chk(page, (await page.getByTestId('rate-save').isDisabled()) && /Write at least 10 characters/.test(await text(page, ROW('WO-113'))) && !short.ok && short.error.code === 'VALIDATION', `${w}px costing: a 5 character reason is refused, on screen and by the server`);
      await page.getByTestId('legal-reason').fill('Trade posted a bond instead');
      await timed('legal-save', () => page.getByTestId('rate-save').click(), visible(page, `${ROW('WO-113')} [data-testid="legal-flag"]`));
      const open = (await flagsOn(page, 'WO-113')).filter((f) => !f.closed);
      await chk(page, open.length === 1 && !open[0].ack && open[0].gate && open[0].reason === 'Trade posted a bond instead', `${w}px costing: saved with the reason, one open flag on WO-113`);
      await chk(page, (await count(page, `${ROW('WO-113')} [data-testid="legal-ack"]`)) === 0, `${w}px costing: the person who changed it gets no Acknowledge`);
      const held = await certify113(page);
      await chk(page, !held.ok && held.error.code === 'GATE_BLOCKED' && /clause 7\.2/.test(held.error.message), `${w}px costing: Certify for WO-113 is refused with the cite (${held.ok ? 'ok' : held.error.message.slice(0, 140)})`);
      await screenOk(page, errors, `${w}px costing flag`);

      // A second person (the same demo account as QA, a Jira admin) acknowledges; the demo path is labelled.
      await go(page, '?mock&role=qa');
      await page.getByTestId('building').waitFor();
      await openRates(page, 'WO-113');
      const card = page.locator(`${ROW('WO-113')} [data-testid="legal-flag"]`);
      await card.getByTestId('legal-ack').click();
      await card.getByTestId('legal-reason').fill('The bond covers the gap, checked');
      await card.getByTestId('legal-save-reason').click();
      if (await until(page, () => !!document.querySelector('[data-testid="legal-ack-demo"]'), null, 4000)) {
        await timed('legal-ack', () => page.getByTestId('legal-ack-demo').click(), () => until(page, () => /Acknowledged by/.test(document.querySelector('[data-testid="rates-WO-113"] [data-testid="legal-flag"]')?.textContent ?? '')));
      }
      await chk(page, /Acknowledged by/.test(await text(page, `${ROW('WO-113')} [data-testid="legal-flag"]`)), `${w}px costing: a second person acknowledges, the flag stays as acknowledged`);
      await call(page, 'setActingRole', { role: 'approver' });
      const freed = await certify113(page);
      await chk(page, freed.ok || !/clause 7\.2/.test(freed.error.message), `${w}px costing: Certify proceeds once acknowledged (${freed.ok ? 'certified' : freed.error.message.slice(0, 120)})`);

      // Restoring 10% closes the flag as restored.
      await go(page, '?mock&role=approver');
      await page.getByTestId('building').waitFor();
      await openRates(page, 'WO-113');
      await page.getByTestId('rates-edit-WO-113').click();
      await page.getByTestId('rate-retention').fill('10');
      await chk(page, (await text(page, '[data-testid="rate-save"]')).trim() === 'Save rates', `${w}px costing: 10% meets the clause, plain Save`);
      await page.getByTestId('rate-save').click();
      await until(page, () => !document.querySelector('[data-testid="rate-retention"]'));
      const after = await flagsOn(page, 'WO-113');
      await chk(page, after.length === 1 && after[0].closed?.why === 'restored', `${w}px costing: restoring 10% closes the flag as restored (${JSON.stringify(after.map((f) => f.closed))})`);
      await screenOk(page, errors, `${w}px costing restored`);
    } finally {
      await snap(page, `legal-costing-${w}`);
      await context.close();
    }
  }
}

async function siteQa() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&view=panel&issue=HL-3&role=qa', '[data-testid="chain"]', { width: w, height: h, name: `legal-qa-${w}` });
    try {
      // Step 7 meets IPC §312.9 on the server, and a checked meets outranks the unchecked edition note on screen.
      const panel = await call(page, 'getIssuePanel', { issueKey: 'HL-3' });
      const f7 = panel.ok ? (panel.data.legal?.steps?.[7] ?? []).map((f) => f.line) : [];
      await chk(page, f7.some((l) => /^Meets IPC §312\.9 \(shower liners\): hold at least 15 min\. This step holds 24 h\.$/.test(l)), `${w}px qa: step 7 meets IPC §312.9 (shower liners) (${f7.length} findings)`);
      await page.locator('[data-testid="step-row-7"] button').click();
      const l7 = (await text(page, '[data-testid="step-detail"] [data-testid="legal-line"]')).trim();
      await chk(page, /^Meets IPC §312\.9 \(shower liners\)/.test(l7), `${w}px qa: step 7's line on screen is the meets line ("${l7}")`);
      // Step 2 (recorded): the silica rule, linked to its source, in the step's proof fold.
      await page.locator('[data-testid="step-row-2"] button').click();
      await page.locator('[data-testid="step-detail"] details.hl-proof-more > summary').click();
      await timed('legal-line', () => page.locator('[data-testid="step-detail"] [data-testid="legal-line"] button').click(), visible(page, '[data-testid="legal-detail"]'));
      const det = await text(page, '[data-testid="legal-detail"]');
      await chk(page, (await count(page, '[data-testid="legal-detail"] a[href^="http"]')) === 1 && /Indicative, not legal advice\./.test(det), `${w}px qa: the detail has the source link and Indicative, not legal advice.`);
      await page.locator('[data-testid="step-row-8"] button').click();
      const l8 = (await text(page, '[data-testid="step-detail"] [data-testid="legal-line"]')).trim();
      await chk(page, l8 === 'No checked rule here.', `${w}px qa: step 8 reads No checked rule here. ("${l8}")`);
      await screenOk(page, errors, `${w}px qa lines`);

      // The procedure page loosened in Confluence: step 7 holds 10 min. HL-17 is planned after it, HL-3 before.
      await go(page, '?mock&reset&legaledit=MS-WP-03:7:10%20min&role=qa');
      await page.getByTestId('building').waitFor();
      const planned = await call(page, 'proposeFromProcedure', { issueKey: 'HL-17' });
      await chk(page, planned.ok && planned.data.procedureVer > 1, `${w}px qa: HL-17 is planned on the edited page version (${planned.ok ? planned.data.procedureVer : planned.error.message})`);
      // A site where QA is not a Jira admin: QA reads the flag and cannot acknowledge it.
      await go(page, '?mock&view=panel&issue=HL-17&role=qa&notadmin');
      await page.getByTestId('chain').waitFor();
      await chk(page, await until(page, () => [...document.querySelectorAll('[data-testid="legal-flag"]')].some((e) => /clause 11\.3/.test(e.textContent))), `${w}px qa: the newly planned item shows the flag card citing clause 11.3`);
      await chk(page, (await count(page, '[data-testid="legal-ack"]')) === 0, `${w}px qa: QA has no Acknowledge button`);
      const done = await call(page, 'jiraDone', { issueKey: 'HL-17' });
      await chk(page, done.ok && !done.data.moved && /clause 11\.3/.test(done.data.message), `${w}px qa: Done on HL-17 is refused with the cite ("${done.ok ? done.data.message.slice(0, 140) : ''}")`);
      const before = await call(page, 'jiraDone', { issueKey: 'HL-3' });
      await chk(page, before.ok && !/clause/.test(before.data.message), `${w}px qa: HL-3, planned before the edit, is held only by its own steps ("${before.ok ? before.data.message : ''}")`);
      await screenOk(page, errors, `${w}px qa loosened page`);
    } finally {
      await snap(page, `legal-qa-${w}`);
      await context.close();
    }
  }
}

async function contractor() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors&view=portal&request=DCP-1&snag=HL-19', '[data-testid="portal-step"]', { width: w, height: h, name: `legal-crew-${w}` });
    try {
      await chk(page, (await count(page, '[data-testid="portal-step"] [data-testid="legal-line"]')) === 1, `${w}px crew: the step shows its rule line`);
      const v = await call(page, 'portalView', { requestKey: 'DCP-1' });
      const lines = v.ok ? (v.data.next?.legal ?? []).map((f) => f.line) : [];
      await chk(page, lines.some((l) => /clause 4\.2: Work on site only between 8 am and 6 pm/.test(l)), `${w}px crew: the step carries the HOA work hours (${lines.length} lines)`);
      const words = await text(page, 'body');
      await chk(page, !/retainage|clause 7\.2|clause 9\./i.test(words) && !lines.some((l) => /retainage|clause 7\.2/i.test(l)), `${w}px crew: no retainage and no money clause on the crew's screen`);
      const take = await page.getByTestId('portal-photo').boundingBox();
      await chk(page, !!take && take.y + take.height <= h, `${w}px crew: Take photo stays on the first screen`);
      const g = await call(page, 'getLegal');
      const a = await call(page, 'legalAcknowledge', { flagId: 'LF-demo-wo121', reason: 'trying this anyway' });
      await chk(page, !g.ok && g.error.code === 'FORBIDDEN_ROLE' && !a.ok && a.error.code === 'FORBIDDEN_ROLE', `${w}px crew: getLegal and legalAcknowledge are refused`);
      await screenOk(page, errors, `${w}px crew portal`);
    } finally {
      await snap(page, `legal-crew-${w}`);
      await context.close();
    }
  }
}

async function vp() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=vp&tab=rules', '[data-testid="rules-lens"]', { width: w, height: h, name: `legal-vp-${w}` });
    try {
      const s = (await text(page, '[data-testid="legal-sentence"]')).trim();
      await chk(page, s === '1 of 1 legal flag is acknowledged.', `${w}px vp: the sentence ("${s}")`);
      await chk(page, await until(page, () => !!document.querySelector('[data-testid="rules-lens"] canvas, [data-testid="rules-lens"] .hl-legal-grid'), null, 20000), `${w}px vp: the building is drawn in the Rules lens`);
      await timed('legal-lens', () => page.getByTestId('legal-sentence').click(), visible(page, '[data-testid="legal-flag"]'));
      await chk(page, (await count(page, '[data-testid="legal-ack"]')) === 0, `${w}px vp: the flag card has no Acknowledge`);
      // Lane G (G7): the same items in Jira's own search, by the app's search aliases.
      await page.getByTestId('legal-jql').click();
      const opened = await page.evaluate(() => document.documentElement.dataset.opened ?? '');
      await chk(page, opened === `/issues/?jql=${encodeURIComponent('ssfLegalOpen > 0 OR ssfLegalAck > 0 ORDER BY ssfLegalOpen DESC')}`, `${w}px vp: Open these in Jira searches by the legal aliases ("${opened}")`);
      await snap(page, `G-rules-jql-${w}`);
      // Lane D (D5): two bars on one scale (terms 10%, WO-121 5%), the floors column 1 to 10, and the signed stamp.
      const pic = await page.evaluate(() => {
        const c = document.querySelector('[data-testid="legal-flag"]');
        const w = (sel) => c.querySelector(sel)?.getBoundingClientRect().width ?? 0;
        return { nums: [...c.querySelectorAll('.hl-legal-pic .bar b')].map((b) => b.textContent), half: Math.round((w('.bar.is .track > i:first-child') / w('.bar.ask .track > i')) * 100), floors: c.querySelectorAll('.hl-legal-pic .floors i.on').length, stamp: !!c.querySelector('.hl-legal-signed .hl-ag') };
      });
      await chk(page, pic.nums.join(' ') === '10% 5%' && Math.abs(pic.half - 50) <= 3 && pic.floors === 10 && pic.stamp, `${w}px vp: the card draws the bars, the floors and the signed stamp (${JSON.stringify(pic)})`);
      await screenOk(page, errors, `${w}px vp rules lens`);
    } finally {
      await snap(page, `legal-vp-${w}`);
      await context.close();
    }
  }
}

const noLegal = async (page, who) => chk(page, (await count(page, '[data-testid^="legal-"], [data-testid="lens-rules"], [data-testid="site-rules"]')) === 0, `${who}: nothing legal on screen`);

async function resident() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tdue-HL-3"]', { width: w, height: h, name: `legal-owner-${w}` });
    try {
      await noLegal(page, `${w}px resident home`);
      const g = await call(page, 'getLegal');
      await chk(page, !g.ok && g.error.code === 'FORBIDDEN_ROLE', `${w}px resident: getLegal is refused`);
      await go(page, '?mock&persona=tenant&unit=A-12-1204&view=panel&issue=HL-3');
      await page.locator('body').waitFor();
      await page.waitForTimeout(1500);
      await noLegal(page, `${w}px resident item`);
      await screenOk(page, errors, `${w}px resident`);
    } finally {
      await snap(page, `legal-owner-${w}`);
      await context.close();
    }
  }
}

async function publicView() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&view=portal&request=DCP-901&fixerjoin', '[data-testid="fixer-join"]', { width: w, height: h, name: `legal-public-${w}` });
    try {
      await noLegal(page, `${w}px public fixer join`);
      await screenOk(page, errors, `${w}px public`);
    } finally {
      await context.close();
    }
  }
}

async function edges() {
  for (const [w, h] of WIDTHS) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver', '[data-testid="building"]', { width: w, height: h, name: `legal-edges-${w}` });
    try {
      // Typing changes the line in place: no jump.
      await openRates(page, 'WO-113');
      await page.getByTestId('rates-edit-WO-113').click();
      const s0 = (await shiftSoFar(page)).total;
      for (const v of ['1', '12', '5', '0']) await page.getByTestId('rate-retention').fill(v);
      await page.waitForTimeout(400);
      const s1 = (await shiftSoFar(page)).total - s0;
      await chk(page, s1 < 0.1, `${w}px edges: the line changes while typing with layout shift ${s1.toFixed(3)} under 0.1`);
      // A double tap on Save with a reason raises one flag.
      await page.getByTestId('legal-reason').fill('Trade posted a bond instead');
      await page.getByTestId('rate-save').dblclick();
      await page.locator(`${ROW('WO-113')} [data-testid="legal-flag"]`).waitFor();
      await page.waitForTimeout(800);
      const once = (await flagsOn(page, 'WO-113')).filter((f) => !f.closed);
      await chk(page, once.length === 1, `${w}px edges: a double tap on Save with a reason raises one flag (${once.length})`);
      // A reload in the middle of a reason: the field comes back with the server's value, nothing half saved.
      await page.getByTestId('rates-edit-WO-113').click();
      await page.getByTestId('rate-retention').fill('3');
      await page.getByTestId('legal-reason').fill('Half typed and then the page');
      await go(page, '?mock&role=approver');
      await page.getByTestId('building').waitFor();
      await openRates(page, 'WO-113');
      await page.getByTestId('rates-edit-WO-113').click();
      const kept = await page.getByTestId('rate-retention').inputValue();
      const flags = (await flagsOn(page, 'WO-113')).filter((f) => !f.closed);
      await chk(page, kept === '0' && flags.length === 1 && flags[0].to === 0, `${w}px edges: after a reload mid-reason the field shows the server's 0, one flag (${kept})`);
      await screenOk(page, errors, `${w}px edges rates`);
      // A pinned page edited in Confluence: changed since pinned, the pinned version stays in force.
      await go(page, '?mock&reset&legalstale&role=approver&tab=site');
      await page.getByTestId('building').waitFor();
      await page.locator('[data-testid="open-settings"]').first().click();
      await page.getByTestId('tab-rules').click();
      await page.getByTestId('site-rules').waitFor();
      await chk(page, /Changed since pinned\. Version 1 stays in force/.test(await text(page, '[data-testid="site-rules"]')), `${w}px edges: a stale pin shows changed since pinned`);
      await screenOk(page, errors, `${w}px edges stale pin`);
    } finally {
      await snap(page, `legal-edges-${w}`);
      await context.close();
    }
  }
}

export default async function () {
  await runGroups({ costing, siteQa, contractor, vp, resident, public: publicView, edges });
}
