// The Jira dashboard gadget (hl-vp-gadget): the VP tab's strip, what is out of line and the contractor rows, for the
// project in Settings. Ask with Rovo off (or not open in a gadget) opens the VP tab instead. It loads none of the building or 3D code (main.tsx lazy-loads those).
// Every row leads to the tower: a key opens its item there, a contractor row opens the Contractors lens on it.
import { openTowerAt, openVpTab } from './api';
import { Skeleton } from './ui';
import { ContractorRows, Discrepancies, REFUSED, EMPTY, VpStrip, useVpSummary } from './VpView';

export default function VpGadget() {
  const { s, err } = useVpSummary(undefined);
  const onKey = (k: string) => void openTowerAt(`snag=${encodeURIComponent(k)}`);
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
          <Discrepancies list={s.discrepancies} onKey={onKey} onNoRovo={() => void openVpTab()} />
          <ContractorRows list={s.contractors} onKey={onKey} onRow={(r) => void openTowerAt(`tab=contractors&pick=${encodeURIComponent(r.contractor)}`)} />
        </>
      )}
    </div>
  );
}
