// Demo mode only: one small dashed label in a corner says who you are acting as and lets you switch.
// It is not product chrome: a real site never shows it, and the server refuses role switching outside demo mode.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Role } from '@app/core/types';
import { call } from './api';
import { Icon } from './icons';

export const ROLE_LABEL: Record<Role, string> = { qa: 'QA', contractor: 'Contractor', approver: 'Approver', witness: 'Witness', vp: 'VP' };
const EVENT = 'hl-demo-role';
const NOTE_EVENT = 'hl-demo-role-note';

/** One short line beside the role switcher, after the app itself switched the role (the demo tip). */
export const sayRole = (note: string) => window.dispatchEvent(new CustomEvent<string>(NOTE_EVENT, { detail: note }));

/** The line beside the switcher: set by sayRole, gone at the next role switch from anywhere. */
export function useRoleNote(): string | null {
  const [note, setNote] = useState<string | null>(null);
  useDemoRole(() => setNote(null));
  useEffect(() => {
    const h = (e: Event) => setNote((e as CustomEvent<string>).detail);
    window.addEventListener(NOTE_EVENT, h);
    return () => window.removeEventListener(NOTE_EVENT, h);
  }, []);
  return note;
}

/** Switches the demo role on the server, then tells every open view (the label, the building, the punch item). */
export async function actAs(role: Role, issueKey?: string): Promise<boolean> {
  const r = await call('setActingRole', { role, ...(issueKey ? { issueKey } : {}) });
  if (r.ok) window.dispatchEvent(new CustomEvent<Role>(EVENT, { detail: role }));
  return r.ok;
}

/** Calls back when the demo role changes anywhere on the page. */
export function useDemoRole(onRole: (r: Role) => void) {
  const cb = useRef(onRole);
  cb.current = onRole;
  useEffect(() => {
    const h = (e: Event) => cb.current((e as CustomEvent<Role>).detail);
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, []);
}

/**
 * The label: "Demo: acting as QA" with a caret. The menu holds the role buttons, plus anything the host adds (the persona views,
 * the contractor company, the owner's unit).
 */
export function DemoPill({ label, roles, role, onRole, children, corner = 'top', note }: { label: string; roles?: Role[]; role?: Role | null; onRole?: (r: Role) => void; children?: ReactNode; corner?: 'top' | 'bottom' | 'inline'; note?: string | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Escape closes the menu and hands focus back to the label.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      box.current?.querySelector<HTMLButtonElement>('.hl-demo-toggle')?.focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className={`hl-demo-pill ${corner}`} ref={box} data-testid="demo-pill">
      {open && (
        <div className="hl-demo-menu" role="dialog" aria-label="Demo mode" onClick={(e) => (e.target as HTMLElement).closest('button') && setOpen(false)}>
          <p className="hl-demo-note">Demo: one person plays every role. Outside demo mode these are different people, and the same person is refused.</p>
          {children}
          {roles && roles.length > 1 && (
            <div className="hl-demo-group" role="group" aria-label="Demo role">
              <span>Role</span>
              {roles.map((r) => (
                <button key={r} type="button" data-testid={`demo-role-${r}`} aria-pressed={role === r} onClick={() => onRole?.(r)}>{ROLE_LABEL[r]}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {note && <span className="hl-demo-why" role="status" data-testid="demo-role-note">{note}</span>}
      <button type="button" className="hl-demo-toggle" aria-expanded={open} data-testid="demo-pill-open" onClick={() => setOpen(!open)}>
        <span>Demo: {label}</span> <Icon name="caretDown" size={14} />
      </button>
    </div>
  );
}
