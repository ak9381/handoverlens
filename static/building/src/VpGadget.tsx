// The Jira dashboard gadget (hl-vp-gadget): the VP tab's strip, a small tower with the floors where a repair came back
// in red, what is out of line and each contractor's record bar, for the project in Settings. Ask with Rovo off (or not
// open in a gadget) opens the VP tab instead. It loads none of the building or 3D code (main.tsx lazy-loads those).
// Every part leads to the tower: a key opens its item there, the small tower opens the Rework lens, a contractor row
// opens the Contractors lens on it.
import { openTowerAt, openVpTab } from './api';
import { MiniTower } from './NextJob';
import { Skeleton } from './ui';
import { ContractorRows, Discrepancies, REFUSED, EMPTY, VpStrip, useVpSummary, type Summary } from './VpView';

/** The floors where a repair came back (unit ids are tower-floor-unit), each with its unit numbers. */
function backFloors(s: Summary): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const id of s.rework.units) {
    const [, floor, unit] = id.split('-');
    const f = Number(floor);
    if (f > 0) out.set(f, [...(out.get(f) ?? []), unit ?? id]);
  }
  return out;
}

export default function VpGadget() {
  const { s, err } = useVpSummary(undefined);
  const onKey = (k: string) => void openTowerAt(`snag=${encodeURIComponent(k)}`);
  const back = s ? backFloors(s) : new Map<number, string[]>();
  const floors = Math.max(s?.floors ?? 0, ...back.keys());
  return (
    <div className="hl-vp hl-vp-gadget" data-testid="vp-gadget">
      {err && !s ? (
        <p className="hl-empty" data-testid="vp-refused">{err.code === 'FORBIDDEN_ROLE' ? REFUSED : err.message}</p>
      ) : !s ? (
        <div aria-busy="true" role="status" aria-label="Loading"><Skeleton height={76} /><Skeleton height={20} lines={3} /></div>
      ) : s.numbers.open.n === 0 && !s.contractors.some((c) => c.items.n > 0) ? (
        <p className="hl-empty">{EMPTY}</p>
      ) : (
        <>
          <p className="hl-vp-gadget-head"><b>{s.projectName}</b> <button type="button" className="hl-link" data-testid="vp-gadget-tower" onClick={() => void openTowerAt('')}>Open the tower</button></p>
          <VpStrip s={s} onKey={onKey} />
          <div className="hl-vp-gadget-body">
            {back.size > 0 && floors > 0 && (
              <button type="button" className="hl-vp-gadget-pic" data-testid="vp-gadget-mini" onClick={() => void openTowerAt('tab=vp')}
                aria-label={`Repairs came back on ${[...back.entries()].sort((a, b) => b[0] - a[0]).map(([f, u]) => `floor ${f} (${u.join(', ')})`).join(', ')}. Show the rework on the tower`}>
                <MiniTower floors={floors} width={40} marks={Object.fromEntries([...back.keys()].map((f) => [f, 'back' as const]))} />
              </button>
            )}
            <ContractorRows list={s.contractors} onKey={onKey} onRow={(r) => void openTowerAt(`tab=contractors&pick=${encodeURIComponent(r.contractor)}`)} />
          </div>
          <Discrepancies list={s.discrepancies} onKey={onKey} onNoRovo={() => void openVpTab()} />
        </>
      )}
    </div>
  );
}
