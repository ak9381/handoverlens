// The drawer and the bottom sheet, the page's two ways to show more without leaving it. In the app page's chunk,
// not the entry, so the panel, the portal and the gadget do not carry them.
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The one drawer: a column at the right edge (the whole screen on a phone) with its name, one way out, and a body that
 * scrolls inside itself. Disclosure stops here: nothing inside it opens another drawer, dialog or tab row.
 */
export function Drawer({ label, close, onClose, children }: { label: string; close: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="hl-drawer" aria-label={label} data-testid="drawer">
      {/* The drawer is named for assistive tech only: its content's first sentence names what it holds. */}
      <div className="hl-drawer-head">
        <button type="button" className="hl-btn subtle" data-testid="drawer-close" onClick={onClose}>{close}</button>
      </div>
      <div className="hl-drawer-body">{children}</div>
    </aside>
  );
}

/**
 * A sheet along the bottom edge of a phone screen (the narrow Filter): its name, its one group, and Done. It sits on the
 * page itself (a portal), over everything; focus moves into it and Escape closes it from anywhere.
 */
export function BottomSheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('button, select')?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && box.current) {
        // Focus stays in the sheet until it closes.
        const all = [...box.current.querySelectorAll<HTMLElement>('button, select')];
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey ? at <= 0 : at === all.length - 1) {
          e.preventDefault();
          (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
        }
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return createPortal(
    <div ref={box} className="hl-bottomsheet" role="region" aria-label={label} data-testid="bottom-sheet">
      <div className="hl-spread"><b>{label}</b><button type="button" className="hl-link hl-sheet-done" onClick={onClose}>Done</button></div>
      {children}
    </div>,
    document.body,
  );
}
