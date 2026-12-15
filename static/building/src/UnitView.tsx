// The whole unit as a model, for any screen that opens a unit: the tower (no item picked, the whole unit with a
// marker for every item) and the item panel (focusIssueKey: the unit first, then the camera flies to that item and
// its repair plays). Tapping a marker replays that item. Load it lazily: const UnitView = lazy(() => import('./UnitView')).
// role is the caller's acting role, for the screen's own reasons; the server decides what that role may read.
import Replay, { type ReplayExtras } from './Replay';

export type UnitViewProps = { unitId: string; focusIssueKey?: string; role?: string; onClose: () => void } & ReplayExtras;

export default function UnitView({ unitId, focusIssueKey, onClose, role: _role, ...extras }: UnitViewProps) {
  return <Replay unitId={unitId} issueKey={focusIssueKey} onClose={onClose} {...extras} />;
}
