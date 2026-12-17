// The proof strip along the sheet's bottom band (DESIGN_SPEC 8): the picked item's step photos in step order, each at
// the band's height with a square mark and one word under it. A missing step is an empty frame with its number. With
// no item picked, one frame per punch item in the unit. It reads nothing itself: the unit model's one read feeds it.
import type { PlanSnag } from '@app/service/service';
import type { Dashboard } from '@app/service/service';
import type { ReplayEvent } from '@app/core/replay';
import { StatusGlyph } from './ui';
import RowThumb from './Rows';
import { usePhoto, type Timeline } from './Replay';

const SHAPE = { open: 'open', fixing: 'fixing', verified: 'verified', proven: 'verified' } as const;
const ITEM_WORD = { open: 'Open', fixing: 'Check', verified: 'Proven' } as const;

/** One step's frame: its photo at its own aspect, or the empty outlined frame with the step's number. */
function StepFrame({ ev, on, onGo }: { ev: ReplayEvent; on: boolean; onGo: () => void }) {
  const p = usePhoto(ev);
  const word = !ev.photoKey ? 'Missing' : ev.state === 'proven' ? 'Proven' : 'Check';
  const shape = !ev.photoKey ? 'open' : ev.state === 'proven' ? 'verified' : 'fixing';
  const name = ev.stepNo ? `Step ${ev.stepNo}` : ev.kind === 'came_back' ? 'Came back' : ev.kind === 'rechecked' ? 'Re-check' : 'Reported';
  return (
    <li>
      <button type="button" className={`hl-proof${on ? ' on' : ''}${ev.photoKey ? '' : ' none'}`} aria-current={on ? 'step' : undefined} onClick={onGo} data-testid={`proof-${ev.stepNo ?? ev.kind}`}>
        {p ? <img src={p.src} alt={p.alt} height={112} loading="lazy" decoding="async" /> : <span className="hl-proof-empty" aria-hidden="true">{ev.stepNo ?? ''}</span>}
        <span className="hl-proof-word"><StatusGlyph shape={shape} />{name}, {word}</span>
      </button>
    </li>
  );
}

export default function ProofStrip({ items, pick, onPick, photos, timeline }: { unitId: string; items: PlanSnag[]; pick?: string; onPick: (k: string) => void; photos: Dashboard['approvals']; timeline?: Timeline | null }) {
  if (pick && timeline) {
    const shown = timeline.events.map((e, k) => [e, k] as const).filter(([e]) => e.photoKey || e.kind === 'step_recorded');
    return (
      <ol className="hl-photostrip" aria-label={`Proof for ${pick}`} data-testid="proof-strip" data-scroll-x>
        {shown.map(([e, k]) => <StepFrame key={k} ev={e} on={k === timeline.i} onGo={() => timeline.go(k)} />)}
        {!shown.length && <li className="hl-proof-note">No step is recorded on {pick} yet.</li>}
      </ol>
    );
  }
  return (
    <ol className="hl-photostrip" aria-label="Punch items in this unit" data-testid="proof-strip" data-scroll-x>
      {items.map((s) => (
        <li key={s.issueKey}>
          <button type="button" className={`hl-proof${pick === s.issueKey ? ' on' : ''}`} aria-pressed={pick === s.issueKey} onClick={() => onPick(s.issueKey)}>
            <RowThumb photo={photos.find((a) => a.issueKey === s.issueKey)?.photo} size={64} />
            <span className="hl-proof-word"><StatusGlyph shape={SHAPE[s.bucket]} />{s.issueKey}, {ITEM_WORD[s.bucket]}</span>
          </button>
        </li>
      ))}
      {!items.length && <li className="hl-proof-note">No punch items in this unit yet.</li>}
    </ol>
  );
}
