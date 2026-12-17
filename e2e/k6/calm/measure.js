// What a screen asks of a person at first sight: visible interactive controls and visible text blocks. Shared by
// e2e/k6/redesign-calm.js and scripts in the scratchpad that took the "before" numbers on 9dbd012 (production 5.16.0).
// A control: button, link, field, select, summary or role=button that is drawn (has a box, not hidden, not inside a
// closed <details>, not screen-reader only). A text block: a drawn element with its own words that is not inside a control.

/** Runs in the page. rootSel scopes the count (the whole body when it matches nothing). */
export function calmCounts(rootSel) {
  const root = (rootSel && document.querySelector(rootSel)) || document.body;
  const drawn = (el) => {
    if (el.closest('[data-sr]')) return false;
    // Inside a closed <details> (other than its summary) Chrome keeps a box but draws nothing.
    for (let d = el.parentElement && el.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
      const sum = d.querySelector(':scope > summary');
      if (!d.open && !(sum && sum.contains(el))) return false;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.opacity !== '0';
  };
  const CTL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button]';
  const controls = [...root.querySelectorAll(CTL)].filter(drawn).length;
  let texts = 0;
  for (const el of root.querySelectorAll('*')) {
    if (el.closest(CTL) || el.matches('script, style, svg, svg *')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.textContent));
    if (own && drawn(el)) texts++;
  }
  return { controls, texts };
}

/**
 * The screens of the calm pass, each in the state a person lands in. `open` (one selector or a list) is clicked after load (the panel's More, Settings).
 * Budgets are the most each may show after the pass, per width; "before" is what 9dbd012 showed (see redesign-calm.js).
 */
export const SCREENS = [
  { name: 'panel-hl10-qa', q: '?mock&reset&view=panel&issue=HL-10&role=qa', ready: '[data-testid="chain"]' },
  { name: 'panel-more', q: '?mock&reset&view=panel&issue=HL-10&role=qa', ready: '[data-testid="chain"]', open: '[data-testid="more"] > summary' },
  // The dashboard opens on the tower; the calm checks are of its lists, opened with List as a person does.
  { name: 'dashboard', q: '?mock&reset&role=qa', ready: '[data-testid="dashboard"]', open: '[data-testid="view-list"]' },
  { name: 'site', q: '?mock&reset&role=qa&tab=site', ready: '[data-testid="dashboard"]' },
  { name: 'vp', q: '?mock&reset&role=qa&tab=vp', ready: '[data-testid="dashboard"]' },
  { name: 'bills', q: '?mock&reset&role=approver&tab=bills&lines', ready: '[data-testid="dashboard"]' },
  { name: 'agent', q: '?mock&reset&tab=agent', ready: '[data-testid="dashboard"]' },
  { name: 'settings-contractors', q: '?mock&reset&role=qa', ready: '[data-testid="dashboard"]', open: ['[data-testid="view-list"]', '[data-testid="open-settings"]', '[data-testid="tab-contractors"]'] },
  { name: 'witness-home', q: '?mock&reset&role=witness', ready: '[data-testid="dashboard"]', open: '[data-testid="view-list"]' },
  { name: 'approver-plan', q: '?mock&reset&view=panel&issue=HL-17&role=approver', ready: '[data-testid="chain"]' },
  { name: 'triage-hl25', q: '?mock&reset&view=panel&issue=HL-25&role=qa', ready: '[data-testid="chain"]' },
  { name: 'witness-sign', q: '?mock&reset&view=panel&issue=HL-10&role=witness', ready: '[data-testid="chain"]' },
];
