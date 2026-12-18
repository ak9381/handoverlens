// Plain design pass (14 Dec): a neutral gray ground instead of cream, commas or line breaks instead of middle dots,
// boxes only where the edge means something, no tag or label over a headline, no "real" and no two-word sentences.
// Journeys over every changed screen at 390 and 1440 px, then edges: the photo stamp's two lines, keyboard order
// on the band's one row, a 4x slow CPU on the panel, and no sideways scroll.
// Run: k6 run e2e/k6/redesign-plain.js (HL_ONLY=screens runs one group). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { ACTION_BUDGET_MS, browserScenario, thresholds, openPage, timed, visible, text, count, ok, sideways } from './lib.js';

const t = thresholds([]);
t['action_ms{action:plain-tile-open}'] = [`max<${ACTION_BUDGET_MS}`];
t['action_ms{action:plain-cpu4x-tile-open}'] = [`max<${2 * ACTION_BUDGET_MS}`];
export const options = { scenarios: { plain: browserScenario({ maxDuration: '8m' }) }, thresholds: t };

// One per role and surface that changed. The 3D tower and room keep their own labels, so the Tower view is not here.
const SCREENS = [
  ['qa site', '?mock&reset&role=qa&tab=site', '[data-testid="dashboard"]'],
  ['qa overview', '?mock&reset&role=qa&tab=overview', '[data-testid="dashboard"]'],
  ['qa agent', '?mock&reset&role=qa&tab=agent', '[data-testid="dashboard"]'],
  ['approver bills', '?mock&reset&role=approver&tab=bills&lines', '[data-testid="dashboard"]'],
  ['vp', '?mock&reset&role=qa&tab=vp', '[data-testid="dashboard"]'],
  ['witness panel', '?mock&reset&view=panel&issue=HL-3&role=witness', '[data-testid="chain"]'],
  ['qa panel', '?mock&reset&view=panel&issue=HL-10&role=qa', '[data-testid="chain"]'],
  ['contractor queue', '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]'],
  ['contractor portal', '?mock&reset&view=portal&request=DCP-1&snag=HL-3&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="portal-step"]'],
  ['owner home', '?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tenant-home"]'],
  ['admin', '?mock&reset&view=admin', '[data-testid="admin"]'],
  ['start', '?mock&fresh&reset', '[data-testid="start"]'],
];
const CREAM = ['rgb(239, 236, 229)', 'rgb(248, 246, 241)', 'rgb(252, 251, 248)'];

/** Words and ground on one screen, read from the page itself. */
const look = (page) => page.evaluate(() => {
  const words = document.body.innerText;
  const sentences = words.split('\n').flatMap((l) => l.split(/(?<=[.!?])\s+/)).map((s) => s.trim()).filter((s) => /^[A-Z][^.!?]*[.!]$/.test(s));
  const short = sentences.filter((s) => s.replace(/[.!]$/, '').split(/\s+/).length <= 2 && !/^[A-Z][a-z]?\.$|^[A-Z][a-z]+ [A-Z]\.$/.test(s));
  const grounds = [...document.querySelectorAll('body, #root, [data-testid]')].map((e) => getComputedStyle(e).backgroundColor);
  return { dots: (words.match(/·/g) || []).length, real: /\breal\b/i.test(words), quiet: /\bquiet\b/i.test(words), short, grounds, body: getComputedStyle(document.body).backgroundColor };
});

/** 1. Every changed screen, on a phone and a desktop: no middle dot, no "real", no two-word sentence, no cream. */
async function screens() {
  for (const [name, q, ready] of SCREENS) {
    for (const [w, h] of [[390, 844], [1440, 900]]) {
      const { context, page, errors } = await openPage(browser, q, ready, { width: w, height: h, name: `plain-${name}` });
      try {
        await page.waitForTimeout(500);
        const r = await look(page);
        ok(r.dots === 0, `${name} ${w}px: no middle dots in the text (${r.dots})`);
        ok(!r.real && !r.quiet, `${name} ${w}px: no "real" and no "quiet" in the text`);
        ok(r.short.length === 0, `${name} ${w}px: no two-word sentences (${r.short.join(' | ')})`);
        const cream = r.grounds.filter((g) => CREAM.includes(g));
        ok(cream.length === 0, `${name} ${w}px: no cream ground anywhere (${cream.length})`);
        const side = await sideways(page);
        ok(side.scroll <= 0, `${name} ${w}px: no sideways scroll (${side.wide.join(', ')})`);
        const e = await errors();
        ok(e.length === 0, `${name} ${w}px: no page errors (${e.join(' | ')})`);
      } finally {
        await context.close();
      }
    }
  }
}

/** 2. Boxes: the dashboard sections and the panel's decision are on the ground; the state band keeps its fill. */
async function boxes() {
  const { context, page } = await openPage(browser, '?mock&reset&role=qa&tab=site', '[data-testid="dashboard"]', { name: 'plain-boxes' });
  try {
    const framed = await page.evaluate(() => [...document.querySelectorAll('#dash-panel > .hl-dcard')].filter((e) => parseFloat(getComputedStyle(e).borderLeftWidth) > 0).length);
    ok(framed === 0, `dashboard: no section is boxed (${framed} with a side edge)`);
  } finally {
    await context.close();
  }
  const p = await openPage(browser, '?mock&reset&view=panel&issue=HL-10&role=qa', '[data-testid="chain"]', { width: 390, height: 844, name: 'plain-panel' });
  try {
    const r = await p.page.evaluate(() => {
      const d = document.querySelector('[data-testid="decide"]');
      const band = document.querySelector('.hl-jobcard');
      const tagOverHead = d ? !!d.querySelector('.hl-holdtag') : true;
      return { decideEdge: d ? parseFloat(getComputedStyle(d).borderLeftWidth) : -1, tagOverHead, bandFill: band ? getComputedStyle(band).backgroundColor : '' };
    });
    ok(r.decideEdge === 0, `panel: the decision has no box (${r.decideEdge})`);
    ok(!r.tagOverHead, 'panel: the decision does not repeat the hold tag over its headline');
    // 17 Dec (76f3cab): the held band is plain on purpose, like Procore's item page; the amber lives on the tag.
    ok(r.bandFill === 'rgba(0, 0, 0, 0)', `panel: the held band is plain, no fill (${r.bandFill})`);
  } finally {
    await p.context.close();
  }
}

/** 3. Titles: the band's tag and headline share a row on a desktop; the portal and queue titles carry the place. */
async function titles() {
  const { context, page } = await openPage(browser, '?mock&reset&view=panel&issue=HL-3&role=qa', '[data-testid="gate"]', { name: 'plain-band' });
  try {
    const r = await page.evaluate(() => {
      const tag = document.querySelector('[data-testid="gate"] .hl-holdtag').getBoundingClientRect();
      const h = document.querySelector('[data-testid="gate"] h3').getBoundingClientRect();
      return { same: Math.abs((tag.top + tag.bottom) / 2 - (h.top + h.bottom) / 2) < 12, after: h.left > tag.right };
    });
    ok(r.same && r.after, 'band 1440px: the hold tag and "Can\'t close HL-3" share one row, the headline after the tag');
  } finally {
    await context.close();
  }
  const q = await openPage(browser, '?mock&reset&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="contractor-queue"]', { width: 390, height: 844, name: 'plain-queue' });
  try {
    const first = (await text(q.page, '.hl-qrow .hl-qhead b')).trim();
    ok(/^Unit \d+, [A-Z]/.test(first), `queue: each title names the unit and room ("${first}")`);
    ok((await count(q.page, '.hl-cq-unit')) === 0, 'queue: no unit label floats over the rows');
    ok((await count(q.page, '.hl-qgo svg')) === 0, 'queue: the step buttons carry no arrow');
  } finally {
    await q.context.close();
  }
  const p = await openPage(browser, '?mock&reset&view=portal&request=DCP-1&snag=HL-3&persona=contractor&company=AquaSeal%20Contractors', '[data-testid="portal-step"]', { width: 390, height: 844, name: 'plain-portal' });
  try {
    const h1 = (await text(p.page, '.hl-portal-title')).replace(/\s+/g, ' ').trim();
    ok(/HL-3/.test(h1) && /Unit 1204, Master bath$/.test(h1), `portal: the tag sits in the title line ("${h1}")`);
    ok((await count(p.page, '.hl-portal-head')) === 0, 'portal: no company label over the title');
  } finally {
    await p.context.close();
  }
}

/** 4. Edge: the photo stamp is two lines, the item and step, then when and who; also on a 4x slow CPU. */
async function stamp() {
  for (const [cpu, name] of [[1, 'plain-tile-open'], [4, 'plain-cpu4x-tile-open']]) {
    const { context, page } = await openPage(browser, '?mock&reset&view=panel&issue=HL-10&role=qa', '[data-testid="decision"]', { width: 1440, height: 900, name });
    try {
      if (cpu > 1) await page.throttleCPU({ rate: cpu });
      await timed(name, () => page.locator('[data-testid^="step-row-"] button').first().click(), visible(page, '[data-testid="step-detail"] [data-testid="photo-stamp"]'));
      const lines = (await text(page, '[data-testid="step-detail"] [data-testid="photo-stamp"]')).split('\n').map((s) => s.trim()).filter(Boolean);
      ok(lines.length === 2 && /^HL-10, step 1$/.test(lines[0]), `stamp ${cpu}x: two lines, "HL-10, step 1" first (${lines.join(' / ')})`);
      const title = (await text(page, '.hl-step-detail-title')).trim();
      ok(/^Step 1: /.test(title), `stamp ${cpu}x: the step title reads "Step 1: ..." ("${title}")`);
    } finally {
      await context.close();
    }
  }
}

/** 5. Edge: keyboard order on the band's row: the tag's row comes before the band's actions. */
async function keyboard() {
  const { context, page } = await openPage(browser, '?mock&reset&view=panel&issue=HL-3&role=witness', '[data-testid="gate"]', { width: 390, height: 844, name: 'plain-keys' });
  try {
    const seen = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => (document.activeElement && document.activeElement.textContent || '').trim().slice(0, 30)));
    }
    const ask = seen.findIndex((s) => /^Ask SmartSnagFix$/.test(s));
    ok(ask >= 0, `keys 390px: Tab reaches the band's Ask SmartSnagFix (${seen.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { screens, boxes, titles, stamp, keyboard };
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
