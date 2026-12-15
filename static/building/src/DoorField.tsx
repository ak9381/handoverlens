// The door code for a visit: the contractor enters the code from the sheet inside the unit's door on the first step;
// it is kept for the session and sent with each step, and the server checks it against the unit. Once a code is right,
// the server keeps it for that person and unit until the site day ends (today), so a later step does not ask at all.
import { useState } from 'react';

/** The door code for this visit: entered once, kept for the session, sent with each step. */
const doorCache = new Map<string, string>();
export function useDoorCode(unitId: string) {
  const read = () => {
    try {
      return doorCache.get(unitId) ?? sessionStorage.getItem(`hl-door-${unitId}`) ?? '';
    } catch {
      return doorCache.get(unitId) ?? '';
    }
  };
  const [code, setCode] = useState(read);
  const [kept, setKept] = useState(() => read() !== '');
  const keep = (v: string) => {
    // Nothing typed (the server kept today's code): nothing to keep here.
    if (!v.trim()) return;
    doorCache.set(unitId, v);
    try {
      sessionStorage.setItem(`hl-door-${unitId}`, v);
    } catch {
      /* private mode: the code is kept for this page only */
    }
    setKept(true);
  };
  const forget = () => {
    doorCache.delete(unitId);
    try {
      sessionStorage.removeItem(`hl-door-${unitId}`);
    } catch {
      /* nothing kept */
    }
    setKept(false);
  };
  return { code, setCode, kept, keep, forget };
}

/** The door code field: shown on the first step of a visit; afterwards one line with a Change link. */
export function DoorField({ door, demoCode, idPrefix = '', today }: { door: ReturnType<typeof useDoorCode>; demoCode?: string; idPrefix?: string; today?: boolean }) {
  if (today) return <div className="hl-helper" data-testid={`${idPrefix}door-today`}>Door code checked today for this unit.</div>;
  if (door.kept) {
    return (
      <div className="hl-helper" data-testid={`${idPrefix}door-kept`}>
        Door code entered for this visit. <button type="button" className="hl-btn subtle" onClick={door.forget}>Change</button>
      </div>
    );
  }
  return (
    <div className="hl-field">
      <label htmlFor={`${idPrefix}door`}>Door code</label>
      <input id={`${idPrefix}door`} data-testid={`${idPrefix}door-code`} className="hl-input hl-door-input" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={8} value={door.code} onChange={(e) => door.setCode(e.target.value.toUpperCase())} placeholder="6 characters" aria-describedby={`${idPrefix}door-h`} />
      <span id={`${idPrefix}door-h`} className="hl-helper">
        On the sheet inside the door.
        {demoCode && (
          <>
            {' '}
            <span className="hl-door-demo">
              Demo code <b>{demoCode}</b> <button type="button" className="hl-btn subtle" data-testid={`${idPrefix}door-demo-use`} onClick={() => door.setCode(demoCode)}>Use it</button>
            </span>
          </>
        )}
      </span>
    </div>
  );
}
