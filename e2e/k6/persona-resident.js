// The resident's (home owner's) day in SmartSnagFix, clicked as a person would: their home, a problem reported with a
// photo, its status and what happened; "Is it fixed?" on a repair with its simple slider (what they reported against
// the last repair photo, the AI line a suggestion) and Yes; Not fixed on another home's repair reopens it as a
// comeback; Watch the repair with roles and never names; the door code never reaches them. Then 390 px.
// The site team's part (QA accepts HL-10's claim, another site engineer signs it) is service calls as those people, said so.
// Run: k6 run e2e/k6/persona-resident.js (HL_ONLY=day|phone). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, asRole, pickPhoto, seedPhoto, chk, go, chainOf, screenOk, runGroups, snap, callsMade, surfaceRule } from './lib.js';

const ACTIONS = ['owner-ask-price', 'owner-pick', 'owner-reopen-next', 'owner-report-open', 'owner-photo', 'owner-report-send', 'owner-ba-drag', 'owner-yes', 'owner-not-fixed', 'owner-replay-open'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
t['action_ms{action:owner-replay-open}'] = ['max<1500'];
export const options = { scenarios: { resident: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const PHOTO = { report: seedPhoto(open, 'resident-wall-stain'), phone: seedPhoto(open, 'resident-tile-crack') };
const NAMES = /Paula|Ray Kim|Morgan|Aaron|Nash|Shaw|Price|Meera|Priya/;
const HOME = '?mock&persona=tenant&unit=A-14-1401';

/** The site team closes HL-10 (Unit 1401) before the owner's day: QA accepts the claim, another site engineer signs. */
async function siteCloses(page) {
  await asRole(page, 'HL-10', 'qa', 'reviewClaim', { seq: 6, decision: 'accept', reason: 'Extra hand needed to carry the tiles up' });
  const sg = await asRole(page, 'HL-10', 'qa', 'signAndClose', {});
  const codes = await call(page, 'doorCodes', {});
  return { signed: sg.ok, code: codes.ok ? (codes.data.codes.find((c) => c.unitId === 'A-14-1401') || {}).code : undefined };
}

async function day() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { name: 'owner-setup' });
  try {
    const site = await siteCloses(page);
    await chk(page, site.signed && !!site.code, `owner setup: the site team closed HL-10 and Unit 1401 has a door code (${site.signed}, ${site.code ? 'code' : 'none'})`);
    // 1. Home: their unit, their problems, the warranty in one line.
    await go(page, HOME);
    await page.getByTestId('tenant-home').waitFor();
    await chk(page, (await count(page, '[data-testid="tsnag-HL-10"]')) === 1 && (await count(page, '[data-testid^="tsnag-"]')) === 1, 'owner home: their one repair, HL-10, is listed, and no one else\'s');
    await chk(page, /Warranty/.test(await text(page, '[data-testid="tenant-cover"]')), 'owner home: the warranty is one line');
    await screenOk(page, errors, 'owner home', { shift: true });

    // 2. Report a problem with a photo.
    await timed('owner-report-open', () => page.getByTestId('tenant-report-open').click(), visible(page, '#t-desc'));
    await chk(page, (await page.getByTestId('tenant-report-submit').isDisabled()) && /Pick a room first/.test(await text(page, '#t-report-why')), 'owner report: Send waits for a room, and says so');
    await page.locator('[data-testid="tenant-report"] .hl-chips button').first().click();
    await page.locator('#t-desc').fill('A dark stain spreads on the wall behind the toilet');
    await page.getByTestId('tenant-danger-no').click();
    await timed('owner-photo', () => pickPhoto(page, '#t-photo', PHOTO.report), visible(page, 'img[alt="Your photo"]'));
    await timed('owner-report-send', () => page.getByTestId('tenant-report-submit').click(), visible(page, '.hl-msg.success'));
    const ref = ((await text(page, '.hl-msg.success')).match(/HL-\d+/) || [])[0];
    // 2b. What happens next (Lane E): rules, not a model. No danger said, so no safety band; the Texas days and years
    // as marks with a citation behind a tap; who comes; the procedure's steps to ask for; the Jira item for staff.
    await page.getByTestId('owner-next').waitFor();
    const nx = '[data-testid="owner-next"]';
    await chk(page, (await count(page, `${nx} [data-testid="next-safe"]`)) === 0, 'owner next: no danger said, no safety band');
    await chk(page, (await count(page, `${nx} [data-testid="rights-days"] .hl-rl-mark`)) >= 2 && (await count(page, `${nx} [data-testid="rights-years"] .hl-rl-mark`)) >= 1, 'owner next: the rights are a line of days and a line of years');
    await page.locator(`${nx} [data-testid="rights-d35-claim"]`).click();
    await chk(page, /§27\.004/.test(await text(page, `${nx} [data-testid="rights-cite"]`)), 'owner next: a day mark opens its citation');
    await chk(page, /Information only, not legal advice\./.test(await text(page, `${nx} [data-testid="rights"]`)), 'owner next: the rights say information only, not legal advice');
    await chk(page, /AquaSeal|Covered|Outside/.test(await text(page, `${nx} [data-testid="who-comes"]`)), 'owner next: who comes is named');
    const steps = await count(page, `${nx} [data-testid^="ask-step-"]`);
    await chk(page, steps >= 3, `owner next: the procedure's steps to ask for are a rail of icons (${steps})`);
    await page.locator(`${nx} [data-testid^="ask-step-"]`).first().click();
    await chk(page, /step \d/.test(await text(page, `${nx} [data-testid="ask-proof"]`)), 'owner next: a step opens what counts as proof, with the procedure step');
    // The owner has no Jira seat: no Jira link here (staff see it on the Owners lens).
    await chk(page, (await count(page, `${nx} [data-testid="next-jira"]`)) === 0, 'owner next: no Jira link for the owner');
    await screenOk(page, errors, 'owner next');
    // 2c. Lane I: the fixers the job goes to, numbered on the rings; Ask for a price; a reply; the pick; the fixer tile.
    if (await count(page, `${nx} [data-testid="who-more"]`)) await page.locator(`${nx} [data-testid="who-more"]`).click();
    await page.locator(`${nx} [data-testid="nearby-map"]`).waitFor({ timeout: 10000 });
    await page.locator(`${nx} .hl-proofmap-dot`).first().waitFor({ timeout: 10000 });
    const ringDots = await count(page, `${nx} .hl-proofmap-dot`);
    await chk(page, ringDots >= 1 && /^Plumber/.test(await text(page, `${nx} .hl-nearby-head .meta`)), `owner fixers: the fixers the job goes to sit on the rings, one trade word (${ringDots}, ${await text(page, `${nx} .hl-nearby-head .meta`)})`);
    await timed('owner-ask-price', () => page.locator(`${nx} [data-testid="ask-price-send"]`).click(), visible(page, `${nx} [data-testid="offers"]`));
    const asked = await call(page, 'fixerReplies', {});
    await chk(page, asked.ok && asked.data.rows.length === ringDots, `owner fixers: one face per dot on the rings (${asked.ok ? asked.data.rows.length : asked.error.message})`);
    // The first fixer replies in their portal (a fictional fixer: a service call, said so).
    const replied = asked.ok && (await call(page, 'fixerJobReply', { requestKey: `${asked.data.jobId}-1`, price: 240, earliest: '2030-01-07' }));
    await chk(page, !!replied && replied.ok, 'owner fixers: the first fixer sends $240 and Jan 7');
    await page.locator(`${nx} [data-testid="offers-refresh"]`).click();
    await page.locator(`${nx} [data-testid="offer-quoted"] button`).waitFor({ timeout: 10000 });
    await timed('owner-pick', () => page.locator(`${nx} [data-testid="offer-quoted"] button`).click(), visible(page, `${nx} [data-testid="fixer-tile"]`));
    const tileNo = (await text(page, `${nx} [data-testid="fixer-tile"] .no`)).trim();
    const pickedDot = (await text(page, `${nx} .hl-proofmap-dot.picked`)).trim();
    await chk(page, tileNo === '1' && pickedDot === tileNo, `owner pick: the tile carries its number on the rings, and that dot is the picked one (${tileNo}, ${pickedDot})`);
    const telHref = await page.locator(`${nx} [data-testid="fixer-call"]`).getAttribute('href');
    const mailHref = await page.locator(`${nx} [data-testid="fixer-email"]`).getAttribute('href');
    await chk(page, /^tel:\d{10}$/.test(telHref ?? '') && /^mailto:\S+@\S+$/.test(mailHref ?? ''), `owner pick: Call and Email open the phone and the mail app (${telHref}, ${mailHref})`);
    await chk(page, /TX/.test(await text(page, `${nx} [data-testid="fixer-licence"]`)) && /From Jan 7/.test(await text(page, `${nx} [data-testid="fixer-earliest"]`)), 'owner pick: the license mark and the earliest day');
    await screenOk(page, errors, 'owner pick');
    await snap(page, 'I-owner-pick');
    // The card keeps the way back: its offers row reopens What happens next with the pick.
    await page.locator(`${nx} [data-testid="next-close"]`).click();
    await page.locator(`[data-testid="tnext-${ref}"]`).waitFor({ timeout: 10000 });
    await chk(page, await until(page, ([r, n]) => document.querySelectorAll(`[data-testid="tfixer-${r}"] .hl-fx-face`).length === n, [ref, ringDots]), `owner card: the offers row has a face per fixer asked (${await count(page, `[data-testid="tfixer-${ref}"] .hl-fx-face`)})`);
    await timed('owner-reopen-next', () => page.locator(`[data-testid="tnext-${ref}"]`).click(), visible(page, `${nx} [data-testid="fixer-tile"]`));
    await chk(page, true, 'owner card: the offers row reopens What happens next with the picked fixer');
    await page.locator(`${nx} [data-testid="next-close"]`).click();
    await chk(page, !!ref && (await until(page, (r) => !!document.querySelector(`[data-testid="tsnag-${r}"]`), ref)), `owner report: logged with a reference and listed (${ref})`);
    const rc = ref && (await call(page, 'tenantView', {}));
    const mine = rc && rc.ok ? rc.data.snags.find((s) => s.ref === ref) : undefined;
    await chk(page, mine && mine.reportedBy === 'you' && !!mine.status.label, `owner report: its status says where it is (${mine ? mine.status.label : '?'})`);

    // 3. Its status and what happened.
    const card = `[data-testid="tsnag-${ref}"]`;
    await page.locator(`${card} .hl-ps-more`).click();
    await chk(page, /You reported this/.test(await text(page, card)), 'owner status: What happened says they reported it, with the date');
    await screenOk(page, errors, 'owner report');

    // 4. Is it fixed? on HL-10: what they reported against the last repair photo, one drag; then Yes.
    // 16 Dec: the photos lead the card (tproof); the AI line about them stays with the question (tfixed-ba).
    const ba = '[data-testid="tfixed-ba-HL-10"]';
    const proof = '[data-testid="tproof-HL-10"]';
    await page.locator(ba).waitFor();
    const tags = await page.evaluate((s) => [...document.querySelectorAll(`${s} .hl-ba-tag`)].map((x) => x.innerText.trim()), proof);
    await chk(page, tags.join('|') === 'Reported|After the repair', `owner fixed: the slider is what they reported against the repair (${tags.join(', ')})`);
    await chk(page, (await count(page, `${proof} .hl-ba-stop`)) === 0, 'owner fixed: a simple slider, no strip of repair steps (an owner reads no step names)');
    const aiOwner = (await text(page, `${ba} [data-testid="ba-ai"]`)).replace(/\s+/g, ' ');
    await chk(page, /^Photo check/.test(aiOwner), `owner fixed: the AI line is labelled a suggestion ("${aiOwner.slice(0, 120)}")`);
    const frame = `${proof} [data-testid="tfixed-slider-HL-10"]`;
    await page.evaluate((f) => document.querySelector(f).scrollIntoView({ block: 'center' }), frame);
    const box = await page.locator(frame).boundingBox();
    const y = box.y + box.height / 2;
    await timed('owner-ba-drag', async () => {
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.85, y, { steps: 5 });
      await page.mouse.up();
    }, () => until(page, (s) => Number(document.querySelector(s).getAttribute('data-split')) >= 80, frame));
    const split = Number(await page.locator(frame).getAttribute('data-split'));
    await chk(page, split >= 80 && split <= 90, `owner fixed: a drag shows more of what they reported (split ${split})`);
    await timed('owner-yes', () => page.getByTestId('tfixed-yes-HL-10').click(), visible(page, '[data-testid="tfixed-done-HL-10"]'));
    await chk(page, /You said it is fixed on/.test(await text(page, '[data-testid="tfixed-done-HL-10"]')), 'owner fixed: Yes is kept with its date');

    // 5. Door code: printed inside their door for the crew; the owner's screens and data never carry it.
    await chk(page, !(await text(page, 'body')).includes(site.code), 'owner door code: not on the owner\'s screen');
    const tv = await call(page, 'tenantView', {});
    await chk(page, tv.ok && !JSON.stringify(tv.data).includes(site.code), 'owner door code: not in the owner\'s data');
    const sheet = await call(page, 'doorCodes', {});
    await chk(page, !sheet.ok && /site team/.test(sheet.error.message), `owner door code: the sheet is refused ("${sheet.ok ? 'given' : sheet.error.message}")`);
    await screenOk(page, errors, 'owner fixed');

    // 6. Another owner (Unit 0504): HL-8 is not fixed. Their words reopen it as a comeback.
    await go(page, '?mock&persona=tenant&unit=A-05-0504');
    await page.getByTestId('tfixed-no-HL-8').click();
    await page.locator('[data-testid="tfixed-HL-8"] textarea').fill('The outlet still sparks when the TV is plugged in');
    await timed('owner-not-fixed', () => page.getByTestId('tfixed-no-send-HL-8').click(), visible(page, '[data-testid="tfixed-back-HL-8"]'));
    await chk(page, /back on the list/.test(await text(page, '[data-testid="tfixed-back-HL-8"]')) && (await text(page, '[data-testid="tsnag-HL-8"] .hl-ps-head .hl-tag')).trim() === 'Came back', 'owner not fixed: HL-8 reads Reopened, and every step is checked again');
    const c8 = await asRole(page, 'HL-8', 'qa', 'getSnagChain', {});
    await chk(page, c8.ok && !!c8.data.cameBackAs, `owner not fixed: the site team sees HL-8 came back as ${c8.ok ? c8.data.cameBackAs : '?'}`);
    await go(page, '?mock&persona=tenant&unit=A-05-0504');
    await page.getByTestId('tenant-home').waitFor();

    // 7. Watch the repair of HL-8: roles, never names.
    await page.locator('[data-testid="tsnag-HL-8"] .hl-ps-more').click();
    await timed('owner-replay-open', () => page.locator('[data-testid="tsnag-HL-8"] [data-testid="replay-open"]').first().click(), () => until(page, () => !!document.querySelector('[data-testid="replay-room"] canvas, [data-testid="replay-list"]'), null, 15000));
    const rp = await call(page, 'getItemReplay', { issueKey: 'HL-8' });
    await chk(page, rp.ok && rp.data.events.length > 3 && !NAMES.test(JSON.stringify(rp.data)), `owner replay: HL-8's repair plays with no person named (${rp.ok ? `${rp.data.events.length} events` : rp.error.message})`);
    await until(page, () => Number(document.querySelector('[data-testid="replay-slider"]')?.max) > 1);
    await page.locator('[data-testid="replay-slider"]').focus();
    const caps = [];
    for (let k = 0; k < 4; k++) {
      await page.keyboard.press('ArrowRight');
      caps.push(await text(page, '[data-testid="replay-caption"] .text'));
    }
    await chk(page, caps.every((x) => x && !NAMES.test(x)), `owner replay: captions use roles (${caps.join(' | ').slice(0, 200)})`);
    const other = await call(page, 'getItemReplay', { issueKey: 'HL-10' });
    await chk(page, !other.ok, 'owner replay: another home\'s repair is refused');
    await screenOk(page, errors, 'owner replay');
  } finally {
    await snap(page, 'resident-day-end');
    await context.close();
  }
}

/**
 * Live 17 Dec, a short desktop screen (a 1470 x 703 window; 647 px is the app's frame under Jira's bar): the step
 * count and the target date are on the first screen, the photo beside them still 4:3 with its ring (beats Buildertrend's
 * owner portal, where the schedule is a page away). A tall screen keeps the photo full width.
 */
async function shortScreen() {
  const at = (page, key) => page.evaluate((k) => {
    const b = (s) => document.querySelector(s)?.getBoundingClientRect();
    const frame = b(`[data-testid="tfixed-slider-${k}"] .hl-ba-frame`);
    const step = b(`[data-testid="tstep-${k}"]`);
    const due = b(`[data-testid="tdue-${k}"]`);
    const head = b(`[data-testid="tsnag-${k}"] .hl-ps-head`);
    return {
      vh: innerHeight, y: scrollY, step: Math.round(step?.bottom ?? 9999), due: Math.round(due?.bottom ?? 9999), ratio: frame ? +(frame.width / frame.height).toFixed(2) : 0, photoW: Math.round(frame?.width ?? 0),
      beside: !!frame && !!head && head.left >= frame.right, ring: document.querySelectorAll(`[data-testid="tfixed-slider-${k}"] .hl-ba-ring`).length, sideways: document.scrollingElement.scrollWidth - innerWidth,
    };
  }, key);
  for (const [w, h] of [[1470, 647], [1200, 573], [1024, 700]]) {
    const { context, page, errors } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tdue-HL-3"]', { width: w, height: h, name: 'owner-short' });
    try {
      await page.waitForTimeout(800);
      const m = await at(page, 'HL-3');
      await chk(page, m.y === 0 && m.step <= m.vh && m.due <= m.vh, `owner ${w} x ${h}: "2 of 8 steps done" and the target date are on the first screen (step ${m.step}, date ${m.due} of ${m.vh})`);
      await chk(page, m.beside && Math.abs(m.ratio - 1.33) <= 0.02 && m.photoW >= 200 && m.ring === 1 && m.sideways <= 0, `owner ${w} x ${h}: the photo sits beside the words, still 4:3 with the ring (${JSON.stringify(m)})`);
      await chk(page, /^(We aim to fix it by|Due by|Late: ).*\d{4}/.test((await text(page, '[data-testid="tdue-HL-3"]')).replace(/\s+/g, ' ').trim()), `owner ${w} x ${h}: the date line reads as before`);
      // What happened opens under the photo and the words, full width.
      await page.getByTestId('tmore-HL-3').click();
      const hist = await page.evaluate(() => { const t = document.querySelector('[data-testid="tsnag-HL-3"] .hl-timeline').getBoundingClientRect(); const f = document.querySelector('[data-testid="tfixed-slider-HL-3"] .hl-ba-frame').getBoundingClientRect(); return t.top >= f.bottom && t.width > f.width * 1.5; });
      await chk(page, hist, `owner ${w} x ${h}: What happened opens full width under the photo`);
      await screenOk(page, errors, `owner ${w} x ${h}`);
    } finally {
      await snap(page, `resident-short-${w}`);
      await context.close();
    }
  }
  const { context, page } = await openPage(browser, '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tdue-HL-3"]', { width: 1440, height: 900, name: 'owner-tall' });
  try {
    await page.waitForTimeout(800);
    const m = await at(page, 'HL-3');
    await chk(page, !m.beside && m.photoW >= 480 && Math.abs(m.ratio - 1.33) <= 0.02, `owner 1440 x 900: a tall screen keeps the photo full width over the words (${JSON.stringify(m)})`);
  } finally {
    await context.close();
  }
}

/** 390 px: home, the report form, Is it fixed with its slider. */
async function phone() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=qa', '[data-testid="building"]', { width: 390, height: 844, name: 'owner-390-setup' });
  try {
    await siteCloses(page);
    await go(page, HOME);
    await page.getByTestId('tenant-home').waitFor();
    await screenOk(page, errors, 'owner 390 home', { shift: true });
    // Compete review 17 Dec (beats the Buildertrend portal on a phone): "Is it fixed?" and both answers are on the first
    // screen, above the Report bar, with no scroll.
    const fold = await page.evaluate(() => {
      const q = document.querySelector('[data-testid="tfixed-HL-10"]')?.getBoundingClientRect();
      const bar = document.querySelector('.hl-home-bar')?.getBoundingClientRect();
      return { y: scrollY, bottom: Math.round(q?.bottom ?? 9999), bar: Math.round(bar?.top ?? innerHeight), vh: innerHeight };
    });
    await chk(page, fold.y === 0 && fold.bottom <= fold.bar && fold.bottom <= fold.vh, `owner 390: "Is it fixed?" with Yes and No ends above the Report bar on the first screen (bottom ${fold.bottom}, bar ${fold.bar}, ${fold.vh} high)`);
    await page.getByTestId('tenant-report-open').click();
    await page.locator('[data-testid="tenant-report"] .hl-chips button').first().click();
    await page.locator('#t-desc').fill('Paint is peeling off the ceiling above the bed');
    await page.getByTestId('tenant-danger-no').click();
    await pickPhoto(page, '#t-photo', PHOTO.phone);
    await page.locator('img[alt="Your photo"]').waitFor();
    await page.getByTestId('tenant-report-submit').click();
    await chk(page, await until(page, () => /HL-\d+/.test(document.querySelector('.hl-msg.success')?.innerText ?? '')), 'owner 390: the report is logged on a phone');
    await screenOk(page, errors, 'owner 390 report');
    const fb = await page.locator('[data-testid="tfixed-slider-HL-10"]').boundingBox();
    const cb = await page.locator('[data-testid="tfixed-ba-HL-10"]').boundingBox();
    await chk(page, fb && cb && fb.width >= cb.width - 4 && fb.width >= 280, `owner 390: the slider fills its box, at least 280 px (${fb && Math.round(fb.width)} of ${cb && Math.round(cb.width)})`);
    const tall = await page.evaluate(() => ['tfixed-yes-HL-10', 'tfixed-no-HL-10', 'tenant-report-open'].map((id) => Math.round(document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().height ?? 0)));
    await chk(page, tall.every((h) => h >= 44), `owner 390: Yes, No and Report a problem are 44 px targets (${tall.join(', ')})`);
    await screenOk(page, errors, 'owner 390 fixed');
    // A repair in progress says so, with its step: the torn-open wall is work under way, not worse than before.
    await go(page, '?mock&persona=tenant&unit=A-12-1204');
    await page.getByTestId('tsnag-HL-3').waitFor();
    const wip = (await text(page, '[data-testid="tstep-HL-3"]')).replace(/\s+/g, ' ').trim();
    await chk(page, /^2 of 8 steps done$/.test(wip.trim()), `owner 390: the open repair reads "2 of 8 steps done", as its bars show ("${wip}")`);
    const top = await page.evaluate(() => Math.round(document.querySelector('[data-testid="tstep-HL-3"]').getBoundingClientRect().bottom));
    await chk(page, top < 844 - 80, `owner 390: the step line is on the first screen, above the Report bar (${top})`);
    // Compete review B 17 Dec (beats Buildertrend's owner portal): the target date sits under the step bar on the first
    // screen, and the slider opens near the middle so both the reported photo and the work in progress show.
    const due = (await text(page, '[data-testid="tdue-HL-3"]')).replace(/\s+/g, ' ').trim();
    const dueAt = await page.evaluate(() => { const d = document.querySelector('[data-testid="tdue-HL-3"]').getBoundingClientRect(); const st = document.querySelector('[data-testid="tstep-HL-3"]').getBoundingClientRect(); return { top: Math.round(d.top), bottom: Math.round(d.bottom), under: d.top >= st.bottom - 1 }; });
    await chk(page, /^(We aim to fix it by|Due by|Late: ).*\d{4}/.test(due) && dueAt.under && dueAt.bottom < 844 - 64, `owner 390: the date is under the step bar on the first screen ("${due}", ${JSON.stringify(dueAt)})`);
    // Near the middle, only as far right as the ringed defect needs (at most 70), so work in progress keeps 30% or more.
    const mid = Number(await page.locator('[data-testid="tfixed-slider-HL-3"]').getAttribute('data-split'));
    await chk(page, mid >= 50 && mid <= 70 && (await count(page, '[data-testid="tfixed-slider-HL-3"] .hl-ba-ring')) === 1, `owner 390: the slider opens near the middle with the defect ringed (${mid})`);
  } finally {
    await snap(page, 'resident-phone-end');
    await context.close();
  }
}

/**
 * Round 3, K1: the owner's card in the JSM portal draws its own stored photo (the portal refuses getPhoto, so the card
 * reads through the owner's request), and every call the portal page makes is a portal call.
 */
async function portal() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=portal&request=DCP-950&ownerreport', '[data-testid="owner-portal"]', { width: 1440, height: 900, name: 'owner-portal' });
  try {
    await page.locator('.hl-portal-card [data-testid^="tproof-"]').waitFor({ timeout: 15000 });
    await chk(page, await until(page, () => [...document.querySelectorAll('.hl-portal-card [data-testid^="tproof-"] img')].some((i) => i.naturalWidth > 0)), 'owner portal: the card shows the stored report photo');
    const made = await callsMade(page);
    const rule = await surfaceRule(page, 'ownerView', { moduleKey: 'hl-portal-step' });
    const off = made.filter((n) => !rule.portalCalls.includes(n));
    await chk(page, made.includes('ownerCardPhoto') && off.length === 0, `owner portal: the card reads its photo by a portal call, and nothing else runs (${[...new Set(made)].join(', ')})`);
    await snap(page, 'K-owner-portal-photo');
    await screenOk(page, errors, 'owner portal');
    // Round 3, K6: HL-14 came back as HL-19. "We reopened it as HL-19" goes to HL-19's own card, with its rail.
    await go(page, '?mock&view=portal&request=DCP-960&ownerof=HL-14');
    await page.locator('[data-testid="owner-comeback-link"]').waitFor({ timeout: 15000 });
    await chk(page, (await text(page, '[data-testid="owner-comeback-link"]')).trim() === 'HL-19' && (await count(page, '[data-testid="owner-comeback-card"] [data-testid="tsnag-HL-19"]')) === 1, 'owner portal: the comeback has its own card under the reopened one');
    await page.getByTestId('owner-comeback-link').click();
    await chk(page, await until(page, () => { const r = document.querySelector('[data-testid="tsnag-HL-19"]')?.getBoundingClientRect(); return !!r && r.top >= -2 && r.top < innerHeight / 2; }), 'owner portal: the link brings the comeback card into view');
    await snap(page, 'K-owner-comeback-card');
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ day, phone, shortScreen, portal });
}
