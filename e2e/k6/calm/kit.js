// Shared checks for the calm pass (e2e/k6/redesign-calm.js): first-sight counts against a budget, folds that open
// with the keyboard and show what they hold, and no layout shift.
import { browser } from 'k6/browser';
import { openPage, ok, shiftSoFar } from '../lib.js';
import { calmCounts, SCREENS } from './measure.js';

export const WIDTHS = [390, 1440];
export const screen = (name) => SCREENS.find((s) => s.name === name);

/** Opens a calm screen at one width, waits for it to settle, and returns the page plus its first-sight counts. */
export async function openScreen(name, width) {
  const s = screen(name);
  // The item panel is counted as a first visit shows it: folded to the next step, the one action and the job card.
  const panel = /view=panel/.test(s.q);
  const a = await openPage(browser, s.q, s.ready, { width, height: width === 390 ? 844 : 900, name, folded: panel });
  await a.page.waitForTimeout(1500);
  const openRest = async () => {
    if (!panel || !(await a.page.locator('[data-testid="rest-toggle"][aria-expanded="false"]').count())) return;
    await a.page.getByTestId('rest-toggle').click();
    await a.page.waitForTimeout(600);
  };
  // A screen that opens a part of the panel (More) reaches it through the fold, as a person does.
  if (s.open) await openRest();
  for (const sel of [].concat(s.open || [])) {
    await a.page.locator(sel).first().click();
    await a.page.waitForTimeout(600);
  }
  // k6 keeps the module's `export` in a function's source: send it as a plain expression.
  // A screen in a drawer (the pay app lines) is counted inside the drawer: the sheet under it is not on show.
  a.counts = await a.page.evaluate(([src, root]) => (0, eval)(`(${src})`)(root), [calmCounts.toString().replace(/^export\s+/, ''), s.root ?? '']);
  // The checks after the count look at the whole panel.
  await openRest();
  return a;
}

/**
 * The budget check: controls and text blocks at first sight are at most the budget. budget = { 390: [controls, texts],
 * 1440: [controls, texts] }; before = the same shape, from 9dbd012, printed in the message so the drop is on record.
 */
export function withinBudget(name, width, counts, budget, before) {
  const [bc, bt] = budget[width];
  const [pc, pt] = before[width];
  ok(counts.controls <= bc && counts.texts <= bt, `${width}px ${name}: ${counts.controls} controls and ${counts.texts} text blocks at first sight, budget ${bc} and ${bt} (before ${pc} and ${pt})`);
}

/**
 * A fold: reached with the keyboard (focus, then Enter), it opens and shows what it holds. summarySel is the summary
 * or toggle button; factSel is an element that must be drawn only once the fold is open.
 */
export async function foldOpens(page, label, summarySel, factSel) {
  // Drawn: has a box and no closed <details> above it hides it (Chrome keeps a box for what a closed fold hides).
  const drawn = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => {
    for (let d = e.parentElement && e.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
      const sum = d.querySelector(':scope > summary');
      if (!d.open && !(sum && sum.contains(e))) return false;
    }
    return e.getClientRects().length > 0 && e.getBoundingClientRect().height > 1;
  }), sel);
  const hiddenFirst = !(await drawn(factSel));
  const focusable = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    el.focus();
    return document.activeElement === el && el.tabIndex >= 0;
  }, summarySel);
  if (focusable) await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const shown = await drawn(factSel);
  ok(hiddenFirst && focusable && shown, `${label}: closed at first (${hiddenFirst}), reached by the keyboard (${focusable}), Enter opens it and shows what it holds (${shown})`);
  return shown;
}

/** No layout shift on the screen so far (the owner's CLS 0, with a hair of float noise). */
export async function noShift(page, label) {
  const sh = await shiftSoFar(page);
  ok(sh.total < 0.001, `${label}: layout shift ${sh.total.toFixed(4)}${sh.big ? ` (${sh.big})` : ''}`);
}

/** The one primary action: at most one drawn filled button (data-variant="primary") on the screen. */
export async function onePrimary(page, label, root = 'body') {
  const n = await page.evaluate((r) => [...(document.querySelector(r) ?? document.body).querySelectorAll('[data-variant="primary"]')].filter((e) => {
    for (let d = e.parentElement && e.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
      const sum = d.querySelector(':scope > summary');
      if (!d.open && !(sum && sum.contains(e))) return false;
    }
    return e.getClientRects().length > 0;
  }).length, root);
  ok(n <= 1, `${label}: ${n} primary buttons on screen, at most one`);
}
