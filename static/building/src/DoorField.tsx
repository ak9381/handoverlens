// The door code for a visit: the contractor enters the code from the sheet inside the unit's door on the first step;
// it is kept for the session and sent with each step, and the server checks it against the unit. Once a code is right,
// the server keeps it for that person and unit until the site day ends (today), so a later step does not ask at all.
import { useRef, useState } from 'react';
import { doorFromQr } from '@app/core/qr';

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

type Detector = { detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;
/** The browser's own QR reader (BarcodeDetector), where it has one; otherwise typing is the way. */
const detectorCtor = (): DetectorCtor | undefined => (typeof window !== 'undefined' ? (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector : undefined);

/** The door code in a photo of the door sign's QR code, read on the phone. Nothing leaves the phone; the server still checks the code. */
export async function scanDoorPhoto(file: Blob): Promise<string | undefined> {
  const Ctor = detectorCtor();
  if (!Ctor) return undefined;
  const found = await new Ctor({ formats: ['qr_code'] }).detect(await createImageBitmap(file));
  return found.map((f) => doorFromQr(f.rawValue)).find(Boolean);
}

/** Scan the code: the phone camera takes a photo of the door sign and the browser reads its QR code into the field. */
function ScanDoor({ onCode, idPrefix }: { onCode: (code: string) => void; idPrefix: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  if (!detectorCtor()) return null;
  return (
    <>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden data-testid={`${idPrefix}door-scan-file`} onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        const code = await scanDoorPhoto(f).catch(() => undefined);
        if (code) onCode(code);
        setNote(code ? '' : 'No door code in that photo. Type it instead.');
      }} />
      <button type="button" className="hl-btn" data-testid={`${idPrefix}door-scan`} onClick={() => input.current?.click()}>Scan the code</button>
      {note && <span className="hl-why" role="status" data-testid={`${idPrefix}door-scan-note`}>{note}</span>}
    </>
  );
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
      <div className="hl-door-row">
        <input id={`${idPrefix}door`} data-testid={`${idPrefix}door-code`} className="hl-input hl-door-input" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={8} value={door.code} onChange={(e) => door.setCode(e.target.value.toUpperCase())} placeholder="6 characters" aria-describedby={`${idPrefix}door-h`} />
        <ScanDoor idPrefix={idPrefix} onCode={door.setCode} />
      </div>
      <span id={`${idPrefix}door-h`} className="hl-helper">
        On the sign inside the door.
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
