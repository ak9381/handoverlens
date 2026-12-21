// "Send AquaSeal their list" (17 Dec): PunchWalk sends each trade one list; Procore and Buildertrend reviewers say subs
// never open the software. QA opens AquaSeal's record on the Overview, reads the one message exactly as it goes out (each
// open item with its unit, room, words, next step, due date and held money), sends it as one comment on AquaSeal's list
// in the portal, and the crew open that list and each item's own portal request with no Jira seat. Then the edges: the
// same list twice the same day is blocked, a changed list goes again, a stale preview is refused, 390 px.
// Run: k6 run e2e/k6/sendlist.js (HL_ONLY=send|edges|phone). The preview runs with ?portal (the site has the DCP portal).
import { browser } from 'k6/browser';
import { browserScenario, thresholds, openPage, timed, visible, text, count, until, call, chk, go, screenOk, runGroups, snap } from './lib.js';

const ACTIONS = ['list-open', 'list-send', 'crew-list-open'];
const t = thresholds(ACTIONS);
// Reloads and role switches are part of the run on purpose; the vitals budgets belong to journeys.js.
delete t.browser_web_vital_lcp;
delete t.browser_web_vital_cls;
export const options = { scenarios: { sendlist: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const CO = 'AquaSeal Contractors';
const OVERVIEW = '?mock&reset&portal&role=qa&tab=overview';
const ITEMS = ['HL-2', 'HL-10', 'HL-19', 'HL-3'];

/** Opens AquaSeal's record under its bar on the Overview (By contractor). */
async function openRecord(page) {
  await page.getByTestId('by-contractor').waitFor();
  await page.evaluate((co) => [...document.querySelectorAll('.hl-bar-pick > button')].find((b) => b.innerText.includes(co)).click(), CO);
  await page.getByTestId('sendlist-open').waitFor();
}
const preview = async (page) => {
  const r = await call(page, 'getContractorList', { company: CO });
  return r.ok ? r.data : undefined;
};
const threadSays = async (page, key) => {
  const r = await call(page, 'getItemThread', { issueKey: key });
  return r.ok ? r.data.rows.filter((x) => x.action === 'list_sent').map((x) => x.words) : [];
};

/** The journey: record, preview, send, the item threads, the crew's list in the portal and one item's link. */
async function send() {
  const { context, page, errors } = await openPage(browser, OVERVIEW, '[data-testid="breakdown"]', { name: 'overview' });
  try {
    await openRecord(page);
    const label = await text(page, '[data-testid="sendlist-open"]');
    await chk(page, label === 'Send AquaSeal their list (4 items)', `send: the record ends with one button naming the count ("${label}")`);
    await timed('list-open', () => page.getByTestId('sendlist-open').click(), visible(page, '[data-testid="sendlist-message"]'));
    const shown = await text(page, '[data-testid="sendlist-message"]');
    const server = await preview(page);
    await chk(page, server && shown === server.message, 'send: the preview is the exact message the server sends');
    const lines = shown.split('\n').filter((l) => /^\d+\. /.test(l));
    await chk(page, lines.length === 4 && ITEMS.every((k, n) => lines[n].startsWith(`${n + 1}. ${k}, `)), `send: one line per open item, soonest due first (${lines.map((l) => l.split(',')[0]).join(' ')})`);
    await chk(page, /HL-19, Unit 1302, Bath: .+ Next: Step 6 of 8, .+, due .+\. \$4,200 waits for the step 6 photo(, late, was due [A-Z][a-z]{2} \d{1,2})?\./.test(shown), 'send: HL-19 carries its unit, room, words, next step, due date and the $650 held');
    await chk(page, /HL-10, .+\$1,440 waits for the site engineer to check your crew photos, and \$720 more\./.test(shown), 'send: HL-10 carries the $2,160 held, said as the crew read it');
    await chk(page, !/HL-17|HL-6\b/.test(shown), 'send: items waiting on the builder with no money held are not on the crew\'s list');
    await chk(page, /late since/.test(lines[0]), `send: the overdue item says so ("${lines[0].slice(0, 120)}")`);
    await chk(page, /get their own portal link when you send/.test(await text(page, '[data-testid="sendlist-nolink"]')), 'send: items with no portal request yet are named before the send');
    const csv = server ? server.csv.split('\r\n') : [];
    await chk(page, csv[0] === 'Punch item,Unit,Room,What is wrong,Next,Due,Held,Currency,Link' && csv.filter(Boolean).length === 5 && csv.some((r) => r.startsWith('HL-19,') && r.includes(',650,USD,')), 'send: the CSV has a row per item with the held money');
    await page.getByTestId('sendlist-csv').click();
    await screenOk(page, errors, 'send preview', { shift: true });
    await snap(page, 'sendlist-preview');

    await timed('list-send', () => page.getByTestId('sendlist-send').click(), visible(page, '[data-testid="sendlist-done"], .hl-msg.error'));
    await chk(page, (await text(page, '[data-testid="sendlist-done"]')) === 'Sent to AquaSeal.', `send: one tap sends it (${await text(page, '.hl-msg.error')})`);
    const sent = await text(page, '[data-testid="sendlist-sent"]');
    await chk(page, /^Sent Dec \d+ by \S.+, 4 items$/.test(sent), `send: the list says who sent it and when ("${sent}")`);
    const after = await preview(page);
    await chk(page, after && after.items.every((i) => i.requestKey && i.link && after.message.includes(i.link)) && !!after.listUrl, 'send: every item now has its own portal link, and the list one');
    for (const k of ITEMS) await chk(page, (await threadSays(page, k)).join() === 'Sent to AquaSeal Contractors on their list of 4 items', `send: ${k}'s thread records the send once`);
    await snap(page, 'sendlist-sent');

    // The crew open their list in the portal (no Jira seat), then one item's link.
    const listKey = after.listUrl.split('/').pop();
    await timed('crew-list-open', () => go(page, `?mock&view=portal&request=${listKey}`), visible(page, '[data-testid="crew-list"]'));
    await chk(page, (await text(page, '.hl-portal-title')) === 'AquaSeal Contractors: 4 open items', 'send: the crew see their list in the portal');
    await chk(page, /^Sent Dec \d+ by /.test(await text(page, '[data-testid="crew-list-sent"]')), 'send: the crew see when it was sent');
    await chk(page, (await count(page, '[data-testid^="crew-list-HL-"]')) === 4 && /\$4,200 waits for the step 6 photo/.test(await text(page, '[data-testid="crew-list-HL-19"]')), 'send: each item is a row, held money on HL-19');
    const hl19 = after.items.find((i) => i.issueKey === 'HL-19');
    const href = await page.locator('[data-testid="crew-list-HL-19"] a').getAttribute('href');
    await chk(page, href === `?mock&view=portal&request=${hl19.requestKey}`, `send: HL-19's row opens its own portal request (${href})`);
    await screenOk(page, errors, 'crew list', { shift: true });
    await snap(page, 'sendlist-crew-list');
    await page.locator('[data-testid="crew-list-HL-19"] a').click();
    await page.getByTestId('portal-step').waitFor({ timeout: 15000 });
    await chk(page, /HL-19/.test(await text(page, '[data-testid="portal-step"]')), 'send: the link resolves to HL-19\'s step screen in the portal');
    for (const i of after.items) {
      await go(page, `?mock&view=portal&request=${i.requestKey}`);
      const ok = await page.getByTestId('portal-step').waitFor({ timeout: 15000 }).then(() => true, () => false);
      await chk(page, ok && (await text(page, '[data-testid="portal-step"]')).includes(i.issueKey), `send: ${i.issueKey}'s link resolves to its own portal request`);
    }
    await screenOk(page, errors, 'crew item');
  } finally {
    await context.close();
  }
}

/** Same day, same list: blocked on screen and on the server. A changed list goes again; a stale preview is refused. */
async function edges() {
  const { context, page, errors } = await openPage(browser, OVERVIEW, '[data-testid="breakdown"]', { name: 'overview' });
  try {
    const first = await preview(page);
    const sent = await call(page, 'sendContractorList', { company: CO, sig: first.sig });
    await chk(page, sent.ok, `edges: the first send goes (${sent.ok ? '' : sent.error.message})`);
    await go(page, '?mock&portal&role=qa&tab=overview');
    await openRecord(page);
    await page.getByTestId('sendlist-open').click();
    await page.getByTestId('sendlist-message').waitFor();
    await chk(page, await page.getByTestId('sendlist-send').isDisabled(), 'edges: Send is off once the same list went today');
    await chk(page, /Already sent today/.test(await text(page, '[data-testid="sendlist-blocked"]')), 'edges: the screen says it already went');
    const again = await call(page, 'sendContractorList', { company: CO, sig: first.sig });
    await chk(page, !again.ok && /^Already sent today by .+\. Nothing changed since\.$/.test(again.error.message), `edges: the server refuses the same list twice a day (${again.ok ? 'sent' : again.error.message})`);
    await chk(page, (await threadSays(page, 'HL-19')).length === 1, 'edges: HL-19\'s thread still has one send');
    // QA moves HL-13 to a quick fix: it is now the crew's to do, so the list changed.
    const lane = await call(page, 'setLane', { issueKey: 'HL-13', lane: 'quick', reason: 'Small ceiling patch' });
    await chk(page, lane.ok, 'edges: HL-13 moves to a quick fix');
    const stale = await call(page, 'sendContractorList', { company: CO, sig: first.sig });
    await chk(page, !stale.ok && stale.error.code === 'CONFLICT', 'edges: a preview read before the change is refused, to be read again');
    await go(page, '?mock&portal&role=qa&tab=overview');
    await openRecord(page);
    await chk(page, (await text(page, '[data-testid="sendlist-open"]')) === 'Send AquaSeal their list (5 items)', 'edges: the button counts the new item');
    await page.getByTestId('sendlist-open').click();
    await page.getByTestId('sendlist-message').waitFor();
    await chk(page, /HL-13, .+Next: Fix it and send the after photo/.test(await text(page, '[data-testid="sendlist-message"]')), 'edges: the changed list shows HL-13 with its next step');
    await page.getByTestId('sendlist-send').click();
    await page.getByTestId('sendlist-done').waitFor();
    await chk(page, /5 items\. Sent 1 time before$/.test(await text(page, '[data-testid="sendlist-sent"]')), 'edges: the changed list goes the same day, and the history counts it');
    await screenOk(page, errors, 'edges');
  } finally {
    await context.close();
  }
}

/** 390 px: the preview and its buttons fit a phone; the crew's list rows are 44 px targets. */
async function phone() {
  const { context, page, errors } = await openPage(browser, OVERVIEW, '[data-testid="breakdown"]', { width: 390, height: 844, name: 'overview-390' });
  try {
    await openRecord(page);
    await page.getByTestId('sendlist-open').click();
    await page.getByTestId('sendlist-message').waitFor();
    const tall = await page.evaluate(() => [...document.querySelectorAll('.hl-sendlist-acts button')].map((b) => Math.round(b.getBoundingClientRect().height)));
    await chk(page, tall.length === 3 && tall.every((h) => h >= 44), `phone: Send, CSV and Close are 44 px targets (${tall.join(', ')})`);
    await screenOk(page, errors, 'phone preview');
    await snap(page, 'sendlist-preview-390');
    await page.getByTestId('sendlist-send').click();
    await page.getByTestId('sendlist-done').waitFor();
    const r = await preview(page);
    await go(page, `?mock&view=portal&request=${r.listUrl.split('/').pop()}`);
    await page.getByTestId('crew-list').waitFor();
    const rows = await page.evaluate(() => [...document.querySelectorAll('.hl-plist a')].map((a) => Math.round(a.getBoundingClientRect().height)));
    await chk(page, rows.length === 4 && rows.every((h) => h >= 44), `phone: every list row is a 44 px target (${rows.join(', ')})`);
    await chk(page, await until(page, () => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth), 'phone: the crew list does not scroll sideways');
    await screenOk(page, errors, 'phone crew list', { shift: true });
    await snap(page, 'sendlist-crew-list-390');
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ send, edges, phone });
}
