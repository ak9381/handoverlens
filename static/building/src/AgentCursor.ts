// The agent cursor: when an agent moves the screen (open-screen, explain-block), a pointer with its mark and name
// glides from the Rovo side to the control it uses, types into "Find a unit" or clicks a lens, and the screen changes
// under it. It only shows what the agent did; the person still acts. Reduced motion: the screen just changes.
import type { AgentId } from '@app/core/hops';
import { AGENTS, markSvg } from './agentMarks';
import { repeatGuard } from './cursorRepeat';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAB_ID: Record<string, string> = { bills: 'dash-tab-bills', vp: 'dash-tab-vp' };
const byTest = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
// Only a control the person can see: below the fold (a narrow page beside the Rovo panel) the cursor goes to the tower.
const shown = (el: HTMLElement | null) => {
  const r = el?.getBoundingClientRect();
  return el && r && r.width && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth ? el : null;
};

/** The control the agent aims at, and what it types there. */
function aim(q: URLSearchParams): { el: HTMLElement | null; type?: string } {
  const flat = q.get('flat');
  if (flat) return { el: shown(byTest('find-unit')), type: flat.split('-').pop() };
  // A change opens over the Rework lens; the Site list's move aims at its procedure change card.
  if (q.get('change')) return { el: shown(byTest(TAB_ID.vp)) };
  const tab = q.get('tab');
  if (tab === 'site') {
    byTest('procedure-changes')?.scrollIntoView({ block: 'center' });
    return { el: shown(byTest('procedure-changes')) };
  }
  if (tab) return { el: shown(byTest(TAB_ID[tab] ?? `lens-${tab}`)) };
  if (q.has('doors')) return { el: shown(byTest('open-doors')) };
  if (q.has('settings')) return { el: shown(byTest('open-settings')) };
  return { el: null };
}

/** Where the cursor points when it cannot reach the control: the tower it is about to move. */
function fallback(q: URLSearchParams): { el: HTMLElement | null; type?: string } {
  const found = aim(q);
  return found.el ? found : { el: shown(byTest('tower-canvas')) };
}

/** React keeps the input's value: set it the way typing does, so the matches list follows each key. */
function typeInto(el: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

let busy: Promise<void> = Promise.resolve();
const fresh = repeatGuard();

/** Plays the agent's move, then changes the screen. Moves arriving together play one after another; a repeat plays once. */
export function drive(agent: string, q: URLSearchParams, apply: () => void): Promise<void> {
  if (!fresh(q.toString(), Date.now())) return busy;
  busy = busy.then(() => play(agent, q, apply)).catch((e) => { console.error('[ssf-cursor]', e); apply(); });
  return busy;
}

async function play(agent: string, q: URLSearchParams, apply: () => void) {
  const id = (agent in AGENTS ? agent : 'penn') as AgentId;
  if (reduced()) return apply();
  const { el, type } = fallback(q);
  const c = document.createElement('div');
  c.className = 'hl-acursor';
  c.setAttribute('aria-hidden', 'true');
  c.innerHTML = `<svg class="arrow" width="26" height="26" viewBox="0 0 20 20"><path d="M2 2l6 16 2.5-6.5L17 9z"/></svg><span class="tag">${markSvg(id)}${AGENTS[id].name}</span>`;
  document.body.appendChild(c);
  const at = (x: number, y: number) => { c.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; };
  at(window.innerWidth - 24, 96);
  await wait(30);
  c.classList.add('on');
  const r = (el ?? document.body).getBoundingClientRect();
  const tx = el instanceof HTMLInputElement ? r.left + Math.min(r.width / 2, 40) : el ? r.left + r.width / 2 : window.innerWidth / 2;
  const ty = el ? r.top + r.height / 2 : window.innerHeight / 2;
  await wait(250);
  at(tx, ty);
  await wait(750);
  if (el instanceof HTMLInputElement && type) {
    el.focus({ preventScroll: true });
    for (let i = 1; i <= type.length; i++) {
      typeInto(el, type.slice(0, i));
      await wait(110);
    }
    await wait(350);
  }
  c.classList.add('press');
  await wait(220);
  if (el instanceof HTMLInputElement) {
    typeInto(el, '');
    el.blur();
  }
  apply();
  await wait(1800);
  c.classList.remove('on');
  await wait(300);
  c.remove();
}
