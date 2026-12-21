// The door code sheet: one 6-character code per unit, printed and stuck inside each door. A contractor enters it on
// the first step of a visit, so a step photo is tied to being at that unit. The site team only; contractors never get it.
import { useEffect, useState } from 'react';
import { call } from './api';
import { Why } from './viz';
import { ErrorMsg, Spinner } from './ui';
import { doorQrText, qrModules, qrPath } from '@app/core/qr';

/** The door sign's QR code: the code with its prefix, read by Scan the code on the crew's step (DoorField.tsx). */
function DoorQr({ code, label }: { code: string; label: string }) {
  return (
    <svg className="hl-door-qr" viewBox="-2 -2 25 25" role="img" aria-label={`QR code for ${label}'s door code`} data-testid={`door-qr-${code}`} shapeRendering="crispEdges">
      <path d={qrPath(qrModules(doorQrText(code)))} />
    </svg>
  );
}

type Sheet = { on: boolean; codes: { unitId: string; label: string; code: string }[] };

export default function DoorCodes({ onClose, onUnit }: { onClose: () => void; /** A unit's number opens it on the tower. */ onUnit?: (unitId: string) => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await call<Sheet>('doorCodes', {});
    if (r.ok) setSheet(r.data);
    else setErr(r.error.message);
  };
  useEffect(() => {
    load();
  }, []);
  const toggle = async () => {
    if (!sheet) return;
    setBusy(true);
    setErr(null);
    const r = await call<{ on: boolean }>('setDoorCodes', { on: !sheet.on });
    setBusy(false);
    if (r.ok) setSheet({ ...sheet, on: r.data.on });
    else setErr(r.error.message);
  };
  return (
    <div className="hl-scrim" onClick={onClose}>
      <div className="hl-settings hl-doors" role="dialog" aria-label="Door codes" data-testid="door-codes" onClick={(e) => e.stopPropagation()}>
        <div className="hl-spread hl-noprint">
          <h2>Door codes</h2>
          <button className="hl-btn subtle" onClick={onClose}>Close</button>
        </div>
        <div className="hl-hint hl-noprint">
          Print it and put each sign inside its unit's door: the crew scans the QR code or types the code.{' '}<Why>When door codes are on, the contractor enters the code with each step, and the step shows "door checked". Off: steps need no code.</Why>
        </div>
        {err && <ErrorMsg message={err} />}
        {!sheet ? (
          !err && <Spinner />
        ) : (
          <>
            <div className="hl-row hl-noprint" style={{ margin: '10px 0 14px' }}>
              <label className="hl-row" style={{ gap: 6 }}>
                <input type="checkbox" data-testid="doors-on" checked={sheet.on} disabled={busy} onChange={toggle} /> Ask for the door code on each step
              </label>
              <button className="hl-btn" onClick={() => window.print()}>Print</button>
            </div>
            <div className="hl-door-grid">
              {sheet.codes.map((c) => (
                <div key={c.unitId} className="hl-door-card" data-testid={`door-${c.unitId}`}>
                  {onUnit ? <button type="button" className="hl-link" data-testid={`door-open-${c.unitId}`} onClick={() => onUnit(c.unitId)}>{c.label}</button> : <span>{c.label}</span>}
                  <DoorQr code={c.code} label={c.label} />
                  <b>{c.code}</b>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
