// A person outside the builder (no Jira seat): an independent fixer, in the help center (the JSM portal), clicked as
// they would: "Join as a fixer", then a homeowner's job with the photo of the problem, a price and a date, the pick,
// a photo of the finished work and Done, which hands the item to QA (the fixer never closes it). Every call the fixer's
// screens make is a portal call. The homeowner's report, Rovo's send-fixer-request and pick-fixer, and QA's license
// check are service calls as those people, said so where they happen.
// Not here: the no sign-in "Get help with a problem at home" public mode (photo, read, fixers near the ZIP). It lives in
// the phone app and the Worker's /public/ routes, so the web preview cannot walk it (README, Found by k6, item 8).
// Run: k6 run e2e/k6/persona-public.js (HL_ONLY=fixer|phone). HL_SHOTS=<folder> keeps screenshots.
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, pickPhoto, seedPhoto, chk, go, chainOf, screenOk, callsMade, surfaceRule, runGroups, snap, dataUrl } from './lib.js';

const ACTIONS = ['public-qa-check', 'public-join', 'public-job-open', 'public-price', 'public-finished-photo', 'public-done'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { public: browserScenario({ maxDuration: '8m' }) }, thresholds: t };

const PHOTO = { problem: seedPhoto(open, 'resident-wall-stain'), finished: seedPhoto(open, 'tiles-e'), again: seedPhoto(open, 'damp-b') };
const JOIN = { name: 'Northgate Roof Care', zip: '78727', miles: '30', licence: 'RC-20931', state: 'TX', contact: '512-555-0142' };
const PEOPLE = /Paula|Ray Kim|Morgan|Aaron|Nash|Shaw|Price|resident|Unit \d{4}/;

/** The fixer's whole run, at the given width. */
async function run(width) {
  const w = width === 390 ? '390' : '1440';
  const { context, page, errors } = await openPage(browser, '?mock&reset&view=portal&request=DCP-901&fixerjoin', '[data-testid="fixer-join"]', { width, height: width === 390 ? 844 : 900, name: `public-join-${w}` });
  try {
    // 1. Join as a fixer: business, trade, ZIP, miles, license, contact, and the consent to be shown to people nearby.
    await page.getByTestId('fx-name').fill(JOIN.name);
    await page.getByTestId('fx-trade-roofer').check();
    await page.getByTestId('fx-zip').fill(JOIN.zip);
    await page.getByTestId('fx-miles').fill(JOIN.miles);
    await page.getByTestId('fx-licence').fill(JOIN.licence);
    await page.getByTestId('fx-state').fill(JOIN.state);
    await page.getByTestId('fx-contact').fill(JOIN.contact);
    await page.getByTestId('fx-publish').check();
    await timed('public-join', () => page.getByTestId('fx-save').click(), () => until(page, () => /Waiting for the builder/.test(document.querySelector('[data-testid="fixer-join-status"]')?.textContent ?? '')));
    await chk(page, /Waiting for the builder to check your license/.test(await text(page, '[data-testid="fixer-join-status"]')), `public ${w} join: sent, waiting for the license check`);
    await screenOk(page, errors, `public ${w} join`, { shift: true });
    // QA (a different person) looks the license up and approves: a service call as that person.
    await go(page, '?mock&as=checker');
    const ap = await call(page, 'decideFixer', { fixerId: 'f-DCP-901', decision: 'approve' });
    await chk(page, ap.ok, `public ${w} join: QA approves the fixer (${ap.ok ? ap.data.fixer.status : ap.error.message})`);

    // 2. A homeowner reports a leak with a photo and asks Rovo for a roofer: the job reaches the 3 nearest, this one too.
    await go(page, '?mock&persona=tenant&unit=A-12-1204');
    const own = await call(page, 'tenantRaiseSnag', { room: 'Master bedroom', description: 'Damp patch on the bedroom ceiling after rain', dataUrl: dataUrl(PHOTO.problem) });
    const item = own.ok ? own.data.ref : '';
    // What happens next for that homeowner (Lane E): from rules and the procedure library, never a model.
    const nx = own.ok ? own.data.next : undefined;
    await chk(page, !!nx && nx.ref === item && nx.rights && nx.rights.days.every((d) => !!d.cite) && /not legal advice/.test(nx.rights.footer), `public ${w} next: the report returns the state's rules, each cited, information only`);
    await chk(page, !!nx && typeof nx.trade === 'string' && Array.isArray(nx.procedure ? nx.procedure.steps : []), `public ${w} next: the trade and the steps to ask for come with it (${nx && nx.trade}, ${nx && nx.procedure ? nx.procedure.steps.length : 0} steps)`);
    const sent = await call(page, 'sendFixerRequest', { trade: 'roofer', zip: '78701', defect: 'Damp patch on the bedroom ceiling after rain', area: 'Upstairs bedroom ceiling', photoRead: 'A brown damp stain on a ceiling near the wall.', issueKey: item });
    const names = sent.ok && sent.data.sent ? sent.data.sentTo.map((x) => x.fixer) : [];
    await chk(page, !!item && names.includes(JOIN.name), `public ${w} job: the homeowner's job reaches ${JOIN.name} among the nearest roofers (${names.join(', ') || (sent.ok ? sent.data.message : sent.error.message)})`);
    const key = `${sent.data.jobId}-${names.indexOf(JOIN.name) + 1}`;

    // 3. The fixer's job: what the homeowner sees, the photo of it, never who sent it.
    await timed('public-job-open', () => go(page, `?mock&view=portal&request=${key}`), visible(page, '[data-testid="fixer-job"]'));
    await chk(page, /Damp patch on the bedroom ceiling/.test(await text(page, '[data-testid="job-defect"]')), `public ${w} job: it says what the homeowner sees`);
    await chk(page, await until(page, () => (document.querySelector('[data-testid="job-photo"]')?.naturalWidth ?? 0) > 0), `public ${w} job: the photo of the problem shows`);
    await chk(page, !PEOPLE.test(await text(page, '[data-testid="fixer-job"]')), `public ${w} job: no name, no unit number, only the area ("${(await text(page, '[data-testid="job-area"]')).trim()}")`);
    await page.getByTestId('job-price').fill('450');
    await page.getByTestId('job-date').fill('2030-01-05');
    await timed('public-price', () => page.getByTestId('job-send').click(), visible(page, '[data-testid="job-status"]'));
    await chk(page, /\$450, from 2030-01-05/.test(await text(page, '[data-testid="job-status"]')) && (await count(page, '[data-testid="job-done"]')) === 0, `public ${w} price: sent; no Done before the pick ("${await text(page, '[data-testid="job-status"]')}")`);
    await screenOk(page, errors, `public ${w} job`, { shift: true });

    // 4. The homeowner picks this fixer (Rovo's pick-fixer); the fixer finishes the work and says Done with a photo.
    await go(page, '?mock&persona=tenant&unit=A-12-1204');
    const pick = await call(page, 'pickFixer', { jobId: sent.data.jobId, fixer: JOIN.name });
    await chk(page, pick.ok && pick.data.contact === JOIN.contact, `public ${w} pick: the homeowner picks ${JOIN.name} and gets the contact`);
    await go(page, `?mock&view=portal&request=${key}`);
    await page.getByTestId('job-finish').waitFor();
    await chk(page, /You were chosen/.test(await text(page, '[data-testid="job-status"]')), `public ${w} pick: the fixer sees they were chosen`);
    await chk(page, (await page.locator('[data-testid="job-finished-file"]').getAttribute('capture')) === 'environment', `public ${w} finish: the finished photo opens the camera`);
    await page.getByTestId('job-done').click();
    await chk(page, await until(page, () => /Add a photo of the finished work first\./.test(document.querySelector('[data-testid="job-finish"]')?.innerText ?? '')), `public ${w} finish: Done with no photo is refused in words`);
    await timed('public-finished-photo', () => pickPhoto(page, '[data-testid="job-finished-file"]', PHOTO.finished), visible(page, '[data-testid="job-finished-preview"]'));
    await timed('public-done', () => page.getByTestId('job-done').click(), visible(page, '[data-testid="job-finished-photo"]'));
    const status = await text(page, '[data-testid="job-status"]');
    await chk(page, status.startsWith(`Done. The site engineer checks ${item} and signs.`) && (await count(page, '[data-testid="job-done"]')) === 0, `public ${w} done: Done hands ${item} to QA, once ("${status}")`);
    const made = await callsMade(page);
    const rule = await surfaceRule(page, 'fixerPortalView', { moduleKey: 'hl-portal-step' });
    const off = made.filter((n) => !rule.portalCalls.includes(n));
    await chk(page, made.length > 0 && off.length === 0, `public ${w} done: the fixer's screens made portal calls only (${[...new Set(made)].join(', ')})`);
    await screenOk(page, errors, `public ${w} done`);

    // 5. QA's side (the site team, a service call): the thread says the fixer finished, and the item is still open for QA.
    await call(page, 'setPersonaView', { persona: 'developer' });
    const thread = await call(page, 'getItemThread', { issueKey: item });
    const dones = thread.ok ? thread.data.rows.filter((r) => r.action === 'fixer_done').length : -1;
    const c = await chainOf(page, item);
    await chk(page, dones === 1 && c && !['signed', 'closed'].includes(c.snag.state), `public ${w} done: ${item}'s thread has the fixer's Done once, and only QA can close it (${dones}, ${c && c.snag.state})`);

    // 6. Lane I: QA's Check tile, the fixer's done photo beside the owner's report photo; QA looks; the owner sees it.
    await go(page, '?mock&role=qa');
    await page.getByTestId('waiting-open').click();
    await page.locator(`[data-testid="wait-done-${item}"]`).waitFor({ timeout: 10000 });
    await chk(page, await until(page, (k) => [...document.querySelectorAll(`[data-testid="wait-done-${k}"] img`)].some((i) => i.naturalWidth > 0), item), `public ${w} check: the Check tile shows the fixer's photo beside the report photo`);
    // By the keyboard: focus shows the tile's words (the strip grows), then Enter opens the Check.
    await page.locator(`button:has([data-testid="wait-done-${item}"])`).focus();
    await until(page, () => !!document.querySelector('#hl-wtile-what'));
    await page.keyboard.press('Enter');
    await page.locator(`[data-testid="fixer-check-${item}"]`).waitFor({ timeout: 10000 });
    await chk(page, (await count(page, `[data-testid="fixer-check-${item}"] [data-testid="ba-before"]`)) === 1 && (await count(page, `[data-testid="fixer-check-${item}"] [data-testid="ba-after"]`)) === 1, `public ${w} check: one slider, the report before, the fixer's photo after`);
    await screenOk(page, errors, `public ${w} check`);
    await snap(page, `I-qa-check-${w}`);
    // Round 3, K2: Not done first. It goes back to the fixer: both photos, theirs marked, and Done open again.
    await page.getByTestId('fixer-check-no').click();
    await until(page, (k) => !document.querySelector(`[data-testid="wait-done-${k}"]`), item);
    await go(page, `?mock&view=portal&request=${key}`);
    await page.locator('[data-testid="job-not-done"]').waitFor({ timeout: 10000 });
    await chk(page, (await count(page, '[data-testid="job-not-done"] [data-testid="job-photo"]')) === 1 && (await count(page, '[data-testid="job-not-mark"]')) === 1 && (await count(page, '[data-testid="job-done"]')) === 1, `public ${w} not done: the fixer sees the report and their photo, marked, and Done again`);
    await chk(page, /not done/.test(await text(page, '[data-testid="job-status"]')), `public ${w} not done: the line says the site team says it is not done`);
    await snap(page, `K-fixer-not-done-${w}`);
    await pickPhoto(page, '[data-testid="job-finished-file"]', PHOTO.again);
    await page.getByTestId('job-done').click();
    await chk(page, await until(page, () => !document.querySelector('[data-testid="job-not-done"]') && !!document.querySelector('[data-testid="job-finished-photo"]')), `public ${w} not done: a new photo and Done send it back to QA`);
    await go(page, '?mock&role=qa');
    await page.getByTestId('waiting-open').click();
    await page.locator(`[data-testid="wait-done-${item}"]`).waitFor({ timeout: 10000 });
    await page.locator(`button:has([data-testid="wait-done-${item}"])`).click();
    await page.locator(`[data-testid="fixer-check-${item}"]`).waitFor({ timeout: 10000 });
    await timed('public-qa-check', () => page.getByTestId('fixer-check-yes').click(), () => until(page, (k) => !document.querySelector(`[data-testid="wait-done-${k}"]`), item));
    const after = await chainOf(page, item);
    await chk(page, after && after.snag.state === c.snag.state, `public ${w} check: QA's look closes nothing (${after && after.snag.state})`);
    // Looks done leads to the normal sign step: the Check tile becomes a Sign tile for the item; the gate still decides.
    await chk(page, await until(page, (k) => [...document.querySelectorAll('.hl-wgroup')].some((g) => /Sign/.test(g.getAttribute('aria-label') ?? '') && !!g.querySelector(`[data-testid="wait-tile-${k}"]`)), item), `public ${w} check: Looks done turns the tile into a Sign tile`);
    await snap(page, `K-sign-tile-${w}`);
    await go(page, '?mock&persona=tenant&unit=A-12-1204');
    await page.locator(`[data-testid="tfixer-done-${item}"]`).waitFor({ timeout: 10000 });
    await chk(page, /looks done/.test(await text(page, `[data-testid="tfixer-done-${item}"]`)), `public ${w} check: the owner's card shows the fixer's photo and the site team's look`);
    await chk(page, /Ready to sign/.test(await text(page, `[data-testid="tsnag-${item}"] .hl-ps-head .hl-tag`)), `public ${w} check: the owner's chip says the one state, Ready to sign`);
    await snap(page, `I-owner-card-${w}`);
    // Round 3, K4: staff on the Owners lens see the same faces row, the picked fixer and the price as quoted.
    await go(page, '?mock&role=qa&tab=owners&flat=A-12-1204');
    const faces = await until(page, (k) => /\$450/.test(document.querySelector(`[data-testid="owner-unit-fixer-${k}"]`)?.textContent ?? ''), item, 15000);
    await chk(page, faces && /Northgate Roof Care/.test(await text(page, `[data-testid="owner-unit-fixer-${item}"]`)), `public ${w} owners lens: the faces row with the pick and the $450 quote`);
    await snap(page, `K-owners-lens-faces-${w}`);
  } finally {
    await snap(page, `public-${w}-end`);
    await context.close();
  }
}

export default async function () {
  await runGroups({ fixer: () => run(1440), phone: () => run(390) });
}
