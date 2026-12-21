// Live 17 Dec (f05e856 on one-atlas-armd): what the production check found, checked on the preview, on a fresh seed and
// on the live site's shape (?oldseed&demogone=2). towerTags: on the VP's Rework lens and the Money lens (before and after
// a held piece zooms it), every unit tag stands clear of every lit unit (its screen box and the canvas pixels under it),
// has a leader from its edge to its unit, and no lit unit in the frame goes untagged. ownerSteps: the owner reads one
// step count, the one the bars show, and the slider labels stay clear of the handle; Unit 0504 asks "Is it fixed?".
// rings: every red ring on a seeded photo sits inside the defect measured on that photo. eyebrows: no short all-caps
// label or small heading over a section, and honesty labels are plain words, not pills. askRovo: the button says it
// asks now. Run: k6 run e2e/k6/live10.js (HL_ONLY=<name> runs one). HL_URL points at the preview.
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, ok, until, runGroups } from './lib.js';

export const options = { scenarios: { live10: browserScenario({ maxDuration: '12m' }) }, thresholds: thresholds([]) };

const go = (page, q) => page.goto(BASE + q, { waitUntil: 'load' });

/**
 * The tag layout as drawn: each shown tag, its leader, its unit's screen box, and the lit pixels under the tag (canvas
 * pixels in the red of a came-back unit). Boxes are page px.
 */
const tagState = (page, board) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  const layer = root?.querySelector('[data-testid="money-tags"]');
  const canvas = root?.querySelector('canvas');
  if (!layer || !layer.dataset.boxes || !canvas) return null;
  const { shown, boxes } = JSON.parse(layer.dataset.boxes);
  const L = layer.getBoundingClientRect();
  const C = canvas.getBoundingClientRect();
  // The canvas pixels (preserveDrawingBuffer is on), read through a 2D copy.
  const c2 = document.createElement('canvas');
  c2.width = canvas.width;
  c2.height = canvas.height;
  const g = c2.getContext('2d');
  g.drawImage(canvas, 0, 0);
  const k = canvas.width / C.width;
  const redIn = (r) => {
    const x0 = Math.max(0, Math.floor((r.left - C.left) * k));
    const y0 = Math.max(0, Math.floor((r.top - C.top) * k));
    const w = Math.min(c2.width - x0, Math.ceil(r.width * k));
    const h = Math.min(c2.height - y0, Math.ceil(r.height * k));
    if (w <= 0 || h <= 0) return 0;
    const d = g.getImageData(x0, y0, w, h).data;
    let n = 0;
    // Brick by hue, not by brightness: the sheet's Rework lens colors units in place on the Items camera, so a came-back
    // unit's visible face is often the shaded one (about 138, 65, 69 in light).
    for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i] > 1.8 * d[i + 1] && d[i] > 1.8 * d[i + 2]) n++;
    return n;
  };
  const tags = [...layer.querySelectorAll('[data-testid^="money-tag-"]')].filter((e) => e.style.display !== 'none').map((e) => {
    const flat = e.dataset.testid.slice('money-tag-'.length);
    const r = e.getBoundingClientRect();
    const line = layer.querySelector(`[data-testid="money-leader-${flat}"]`);
    const ln = line && line.getAttribute('visibility') === 'visible' ? ['x1', 'y1', 'x2', 'y2'].map((a) => Number(line.getAttribute(a))) : null;
    return { flat, r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }, ln: ln && [ln[0] + L.left, ln[1] + L.top, ln[2] + L.left, ln[3] + L.top], red: redIn(r) };
  });
  const unit = Object.fromEntries(Object.entries(boxes).map(([id, b]) => [id.slice(-4), { left: b[0] + L.left, top: b[1] + L.top, right: b[2] + L.left, bottom: b[3] + L.top, id }]));
  // The detector's own check: the red it looks for is there on the came-back units.
  const unitRed = Math.max(0, ...Object.values(unit).map((u) => redIn({ left: u.left, top: u.top, width: u.right - u.left, height: u.bottom - u.top })));
  return { shown: shown.map((id) => id.slice(-4)), unit, tags, unitRed, frame: { left: L.left, top: L.top, right: L.right, bottom: L.bottom } };
}, board);

const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const near = (x, y, r, pad) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;

/** The tag rules on one drawn tower; where: the check's name. */
function tagRules(st, where, expectFlats) {
  if (!ok(!!st, `${where}: the tower draws its tags`)) return;
  ok(st.unitRed > 20, `${where}: the red-pixel check sees the came-back red on the lit units (${st.unitRed} px)`);
  const bad = [];
  for (const t of st.tags) {
    for (const u of Object.values(st.unit)) if (hits(t.r, u)) bad.push(`${t.flat} over ${u.id.slice(-4)}`);
    if (t.red > 4) bad.push(`${t.flat} has ${t.red} red px under it`);
    if (!t.ln) bad.push(`${t.flat} has no leader`);
    else {
      const [x1, y1, x2, y2] = t.ln;
      if (!near(x1, y1, t.r, 2)) bad.push(`${t.flat}'s leader does not start at the tag`);
      if (!st.unit[t.flat] || !near(x2, y2, st.unit[t.flat], 3)) bad.push(`${t.flat}'s leader does not end at its unit`);
    }
    if (t.r.left < st.frame.left - 1 || t.r.right > st.frame.right + 1 || t.r.top < st.frame.top - 1 || t.r.bottom > st.frame.bottom + 1) bad.push(`${t.flat} leaves the frame`);
  }
  for (let i = 0; i < st.tags.length; i++) for (let j = i + 1; j < st.tags.length; j++) if (hits(st.tags[i].r, st.tags[j].r)) bad.push(`${st.tags[i].flat} on ${st.tags[j].flat}`);
  ok(bad.length === 0, `${where}: no tag over a lit unit, a red pixel or another tag; every tag has a leader to its unit (${bad.join(', ') || 'ok'})`);
  // A lit unit whose box is wholly in the frame has its tag: none left unnamed.
  const inFrame = Object.entries(st.unit).filter(([, u]) => u.left >= st.frame.left && u.right <= st.frame.right && u.top >= st.frame.top && u.bottom <= st.frame.bottom).map(([f]) => f);
  const missing = inFrame.filter((f) => !st.tags.some((t) => t.flat === f));
  ok(missing.length === 0, `${where}: every lit unit in the frame has its tag (${missing.join(', ') || 'ok'})`);
  if (expectFlats) ok(expectFlats.every((f) => st.tags.some((t) => t.flat === f)), `${where}: tags shown for ${expectFlats.join(', ')} (${st.tags.map((t) => t.flat).join(', ')})`);
}

/** The tower's state once its tags are placed and still. */
async function settled(page, board) {
  await until(page, (s) => !!document.querySelector(s)?.querySelector('[data-testid="money-tags"]')?.dataset.boxes, board, 20000);
  await page.waitForTimeout(1500);
  return tagState(page, board);
}

async function towerTags() {
  const VP = ['1302', '1003', '0903', '0602', '0402'];
  for (const [q, w, h] of [['?mock&reset&role=vp&tab=vp', 1440, 900], ['?mock&reset&oldseed&demogone=2&role=vp&tab=vp', 1478, 779], ['?mock&reset&role=vp&tab=vp', 1140, 780], ['?mock&reset&role=vp&tab=vp', 390, 844]]) {
    const where = `vp ${w}${/oldseed/.test(q) ? ' live site' : ''}`;
    const { context, page } = await openPage(browser, q, '[data-testid="vp-tower"]', { width: w, height: h, name: 'vp' });
    try {
      await page.evaluate(() => document.querySelector('[data-testid="vp-tower"]').scrollIntoView({ block: 'center' }));
      const st = await settled(page, '[data-testid="vp-tower"]');
      tagRules(st, where, VP);
      // Fitted to the lit units: each unit's box is wholly inside the frame.
      const cut = st ? Object.values(st.unit).filter((u) => u.left < st.frame.left || u.right > st.frame.right || u.top < st.frame.top || u.bottom > st.frame.bottom).map((u) => u.id.slice(-4)) : ['no tower'];
      ok(cut.length === 0, `${where}: the camera fits every lit unit inside the frame (${cut.join(', ') || 'ok'})`);
    } finally {
      await context.close();
    }
  }
  for (const q of ['?mock&reset&role=approver&tab=bills', '?mock&reset&oldseed&demogone=2&role=approver&tab=bills']) {
    const where = `money${/oldseed/.test(q) ? ' live site' : ''}`;
    const { context, page } = await openPage(browser, q, '[data-testid="money-tower"]', { width: 1478, height: 779, name: 'bills' });
    try {
      const board = '[data-testid="money-board"]';
      tagRules(await settled(page, board), `${where} overview`, ['1302', '1401']);
      await page.getByTestId('money-reason-proof_missing').click();
      await page.getByTestId('money-detail').waitFor();
      // The camera eases to the floor; then the rules hold on the zoomed view, and 1302 is wholly in the frame.
      await page.waitForTimeout(3000);
      const st = await tagState(page, board);
      tagRules(st, `${where} zoomed`, ['1302']);
      const u = st && st.unit['1302'];
      ok(!!u && u.left >= st.frame.left && u.right <= st.frame.right, `${where} zoomed: the red unit 1302 is not cut at the frame's edge (${u ? `${Math.round(u.left)}..${Math.round(u.right)} in ${Math.round(st.frame.left)}..${Math.round(st.frame.right)}` : 'none'})`);
    } finally {
      await context.close();
    }
  }
}

/** The owner's step line and the slider labels on one unit. */
async function ownerSteps() {
  for (const seed of ['', '&oldseed&demogone=2']) {
    for (const [unit, key] of [['A-12-1204', 'HL-3'], ['A-14-1401', 'HL-10']]) {
      const where = `owner ${unit.slice(-4)}${seed ? ' live site' : ''}`;
      const { context, page } = await openPage(browser, `?mock&reset${seed}&persona=tenant&unit=${unit}`, `[data-testid="tstep-${key}"]`, { width: 1478, height: 779, name: 'owner' });
      try {
        const r = await page.evaluate((k) => {
          const line = document.querySelector(`[data-testid="tstep-${k}"]`);
          const done = line.querySelectorAll('.hl-progress i.done').length;
          const all = line.querySelectorAll('.hl-progress i').length;
          return { text: line.innerText.replace(/\s+/g, ' ').trim(), done, all, page: document.body.innerText };
        }, key);
        ok(r.text === `${r.done} of ${r.all} steps done`, `${where}: the step line says what the bars show ("${r.text}", ${r.done} of ${r.all} bars)`);
        ok(!/\bstep \d+ of \d+\b/i.test(r.page), `${where}: no other step count on the page (${(r.page.match(/[^\n]*\bstep \d+ of \d+[^\n]*/i) ?? ['none'])[0]})`);
        // The slider labels stay on their own side of the handle wherever it is dragged.
        const s = `[data-testid="tfixed-slider-${key}"]`;
        if (await page.locator(s).count()) {
          for (const at of [null, 0.3, 0.5, 0.7, 0.85]) {
            if (at !== null) {
              const b = await page.locator(s).boundingBox();
              await page.mouse.click(b.x + b.width * at, b.y + b.height / 2);
              await page.waitForTimeout(200);
            }
            // Since 17 Dec (live 12) the two names are plain text under the frame, so the divider cannot cross them.
            const clash = await page.evaluate((x) => {
              const f = document.querySelector(`${x} .hl-ba-frame`).getBoundingClientRect();
              return [...document.querySelectorAll(`${x} .hl-ba-tag`)].filter((t) => t.getBoundingClientRect().top < f.bottom - 0.5).map((t) => t.textContent).concat(document.querySelectorAll(`${x} .hl-ba-tag`).length === 2 ? [] : ['two names expected']);
            }, s);
            ok(clash.length === 0, `${where}: slider labels clear of the handle at ${at ?? 'open'} (${clash.join(', ') || 'ok'})`);
          }
        }
      } finally {
        await context.close();
      }
    }
    const { context, page } = await openPage(browser, `?mock&reset${seed}&persona=tenant&unit=A-05-0504`, '.hl-ps-head', { width: 1478, height: 779, name: 'owner' });
    try {
      ok(await until(page, () => [...document.querySelectorAll('[data-testid^="tfixed-yes-"]')].some((e) => e.offsetParent), null, 10000), `owner 0504${seed ? ' live site' : ''}: "Is it fixed?" is there to answer`);
    } finally {
      await context.close();
    }
  }
  // The setup tip names the unit after a reset.
  const { context, page } = await openPage(browser, '?mock&view=admin', '[data-testid="reset-btn"]', { name: 'admin' });
  try {
    await page.getByTestId('reset-btn').click();
    await page.getByTestId('reset-yes').click();
    ok(await until(page, () => /owner of Unit 0504/.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? ''), null, 30000), 'setup: the reset message names Unit 0504 for "Is it fixed?"');
  } finally {
    await context.close();
  }
}

// The defect on each seeded photo, measured by eye (fractions of the photo: x0, x1, y0, y1); tests/seedFit.test.ts has
// the same table for the seed's own spots.
const DEFECT = {
  'damp.jpg': [0.12, 0.5, 0.25, 0.85],
  'tiles.jpg': [0.05, 0.5, 0.2, 0.9],
  'damp-c.jpg': [0.47, 0.75, 0.72, 0.93],
  'gauge-c.jpg': [0.48, 0.77, 0.4, 0.88],
  'damp-d.jpg': [0.48, 0.68, 0.38, 0.6],
  'damp-i.jpg': [0.55, 0.72, 0.4, 0.77],
};

/** Every visible red ring on the page, as the point it marks on its photo (object-fit cover and any zoom undone). */
const ringsOn = (page) => page.evaluate(() => [...document.querySelectorAll('.hl-ring, .hl-ba-ring')].filter((r) => r.getBoundingClientRect().width > 0).map((r) => {
  const img = r.parentElement.querySelector('img') ?? r.closest('.hl-ba-layer, [class*="illus"], figure')?.querySelector('img');
  if (!img || !img.naturalWidth) return { file: '?', x: -1, y: -1 };
  const b = img.getBoundingClientRect();
  const q = r.getBoundingClientRect();
  const s = Math.max(b.width / img.naturalWidth, b.height / img.naturalHeight);
  const ox = (b.width - img.naturalWidth * s) / 2;
  const oy = (b.height - img.naturalHeight * s) / 2;
  return { file: img.getAttribute('src').split('/').pop(), x: (q.left + q.width / 2 - b.left - ox) / (img.naturalWidth * s), y: (q.top + q.height / 2 - b.top - oy) / (img.naturalHeight * s) };
}));

async function rings() {
  const pages = [
    ['?mock&reset&role=qa&view=panel&issue=HL-21', 'HL-21 closed card'],
    ['?mock&reset&role=qa&view=panel&issue=HL-10', 'HL-10 panel'],
    ['?mock&reset&role=qa&view=panel&issue=HL-19', 'HL-19 panel'],
    ['?mock&reset&persona=tenant&unit=A-12-1204', 'owner 1204'],
    ['?mock&reset&persona=tenant&unit=A-14-1401', 'owner 1401'],
  ];
  let seen = 0;
  for (const [q, where] of pages) {
    const { context, page } = await openPage(browser, q, 'body', { width: 1440, height: 900, name: 'rings' });
    try {
      await page.waitForTimeout(3500);
      const rs = await ringsOn(page);
      seen += rs.length;
      for (const r of rs) {
        const box = DEFECT[r.file];
        ok(!!box && r.x >= box[0] && r.x <= box[1] && r.y >= box[2] && r.y <= box[3], `${where}: the ring sits on the defect in ${r.file} (${r.x.toFixed(2)}, ${r.y.toFixed(2)})`);
      }
    } finally {
      await context.close();
    }
  }
  ok(seen >= 3, `rings: the seeded rings were found on the pages (${seen})`);
  // The live site's shape: an older seed with 2 demo items deleted, then Reset the demo, as on one-atlas-armd. The phone
  // capture comes back under a new key (HL-48 there): look for the closed item whose Before photo is set i's stain.
  const { context, page } = await openPage(browser, '?mock&reset&oldseed&demogone=2&view=admin', '[data-testid="reset-btn"]', { name: 'admin' });
  try {
    await page.getByTestId('reset-btn').click();
    await page.getByTestId('reset-yes').click();
    await until(page, () => /Skyline is back to its start/.test(document.querySelector('[data-testid="setup-demodev"]')?.innerText ?? ''), null, 30000);
    let found = null;
    for (let n = 21; n <= 40 && !found; n++) {
      await go(page, `?mock&role=qa&view=panel&issue=HL-${n}`);
      await until(page, () => !!document.querySelector('.hl-ring, .hl-ba-ring, [data-testid="look-card"]') || /not in SmartSnagFix/.test(document.body.innerText), null, 4000);
      await page.waitForTimeout(600);
      const rs = await ringsOn(page);
      if (rs.some((r) => r.file === 'damp-i.jpg')) found = [`HL-${n}`, rs];
    }
    ok(!!found && found[1].every((r) => r.file === 'damp-i.jpg' && r.x >= 0.55 && r.x <= 0.72 && r.y >= 0.4 && r.y <= 0.77), `live site ${found ? found[0] : '(no item)'}: the Before ring sits on the stain by the tub (${found ? found[1].map((r) => `${r.x.toFixed(2)}, ${r.y.toFixed(2)}`).join(' | ') : 'no ring on set i'})`);
  } finally {
    await context.close();
  }
}

/** Short all-caps labels, small headings over a section, and honesty labels drawn as pills, on one page. */
const slop = (page) => page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; };
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e) || e.closest('svg, button, select, option, input, textarea, [role="slider"]')) continue;
    const t = own(e);
    if (!t) continue;
    const st = getComputedStyle(e);
    const shown = st.textTransform === 'uppercase' ? t.toUpperCase() : t;
    // All caps in words of letters only (keys, units and codes such as HL-21, 1302, MS-WP-03, QA, AI are not words).
    if (/^[A-Z][A-Z ]{3,}$/.test(shown) && /[A-Z]{4}/.test(shown)) out.push(`all caps "${shown}"`);
    // A small bold heading of one or two words over a section, as an eyebrow ("Rework" above the Project row).
    if (/^H[1-6]$/.test(e.tagName) && /^(Rework|Money)$/.test(t)) out.push(`lens heading "${t}"`);
    if (/^[A-Z][a-z]+( [a-z]+)?$/.test(t) && parseFloat(st.fontSize) <= 12 && parseFloat(st.letterSpacing) > 0.5) out.push(`spaced small label "${t}"`);
    // An honesty or source label is plain words: no fill behind it unless it sits on a photo, as the photo's stamp
    // (spec 3: "AI sample" as plain text in the stamp, which is a square ink plate on the photo's edge).
    if (/sample|suggestion|draft|no AI|illustration/i.test(t) && t.length < 40) {
      const bg = st.backgroundColor;
      const filled = bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg);
      const onPhoto = !!e.closest('.hl-illus, .hl-stamped') && parseFloat(st.borderRadius) === 0;
      if (filled && !onPhoto && parseFloat(st.borderRadius) >= 0 && parseFloat(st.paddingLeft) > 0) out.push(`pill "${t}"`);
    }
  }
  // The plan drawing is an image: its caption has no all-caps label either.
  for (const img of document.querySelectorAll('img[src^="data:image/svg"]')) if (/>[A-Z]{2,}[A-Z ]*</.test(decodeURIComponent(img.getAttribute('src')))) out.push('all-caps label in a drawing');
  return [...new Set(out)];
});

async function eyebrows() {
  for (const [q, sel, where] of [
    ['?mock&reset&role=vp&tab=vp', '[data-testid="vp-headline"]', 'vp'],
    ['?mock&reset&role=approver&tab=bills', '[data-testid="money-headline"]', 'money'],
    ['?mock&reset&persona=tenant&unit=A-12-1204', '[data-testid="tstep-HL-3"]', 'owner 1204'],
    ['?mock&reset&role=qa&view=panel&issue=HL-21', '[data-testid="look-card"]', 'HL-21 panel'],
    ['?mock&reset&role=qa&view=panel&issue=HL-10', 'body', 'HL-10 panel'],
  ]) {
    const { context, page } = await openPage(browser, q, sel, { width: 1440, height: 900, name: 'slop' });
    try {
      await page.waitForTimeout(2500);
      const found = await slop(page);
      ok(found.length === 0, `${where}: no eyebrow, all-caps label or honesty pill (${found.join(' | ') || 'ok'})`);
    } finally {
      await context.close();
    }
  }
}

async function askRovo() {
  const { context, page } = await openPage(browser, '?mock&reset&role=vp&tab=vp', '[data-testid="vp-cause-ask"]', { name: 'vp' });
  try {
    const t = (await page.getByTestId('vp-cause-ask').textContent()).trim();
    ok(t === 'Ask Vera now: why does step 8 come back?', `vp: the Rovo button says it asks now ("${t}")`);
    await page.getByTestId('vp-cause-ask').click();
    const said = await page.getByTestId('vp-cause-reply').textContent();
    ok(/asks this question at once/.test(said), `vp: the preview says Jira sends the question at once ("${said.slice(0, 80)}")`);
  } finally {
    await context.close();
  }
}

export default async function () {
  await runGroups({ towerTags, ownerSteps, rings, eyebrows, askRovo });
}
