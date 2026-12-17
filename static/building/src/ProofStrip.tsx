// The proof strip along the sheet's bottom band (DESIGN_SPEC 8): the picked item's step photos in step order, each at
// the band's height with a square mark and one word under it. A missing step is an empty frame with its number. With
// no item picked, one frame per punch item in the unit. It reads nothing itself: the unit model's one read feeds it.
import type { PlanSnag, RailCell } from '@app/service/service';
import type { Dashboard } from '@app/service/service';
import type { ReplayEvent } from '@app/core/replay';
import { StatusGlyph } from './ui';
import RowThumb from './Rows';
import { usePhoto, type Timeline } from './Replay';

const SHAPE = { open: 'open', fixing: 'fixing', verified: 'verified', proven: 'verified' } as const;
const ITEM_WORD = { open: 'Open', fixing: 'Check', verified: 'Proven' } as const;

/** One step's frame: its photo at its own aspect, or the empty outlined frame with the step's number. */
/**
 * A step's own proof state from the whole timeline: Proven once a later event witnesses that step or signs the item,
 * Sent back when a later event rejects it, Missing with no photo, else Check (it waits on a person).
 */
export function stepProof(events: ReplayEvent[], k: number, rail?: RailCell[]): 'Proven' | 'Sent back' | 'Missing' | 'Check' {
  const ev = events[k];
  const later = events.slice(k + 1);
  if (ev.kind !== 'step_recorded') return ev.photoKey ? (ev.state === 'proven' ? 'Proven' : 'Check') : 'Missing';
  // A step recorded again later: this record was sent back.
  if (later.some((e) => e.kind === 'step_recorded' && e.stepNo === ev.stepNo)) return 'Sent back';
  // The panel's own step state (the plan's rail) when the page has it: the strip and the panel say the same.
  const cell = rail && ev.stepNo ? rail[ev.stepNo - 1] : undefined;
  if (cell) return cell === 'done' ? 'Proven' : cell === 'rejected' ? 'Sent back' : !ev.photoKey ? 'Missing' : 'Check';
  const last = [...later].reverse().find((e) => (e.stepNo === ev.stepNo && (e.kind === 'witnessed' || e.kind === 'rejected' || e.kind === 'step_recorded')) || e.kind === 'signed');
  if (last?.kind === 'rejected') return 'Sent back';
  if (last?.kind === 'step_recorded') return 'Check';
  if (last) return 'Proven';
  return ev.photoKey ? 'Check' : 'Missing';
}
const PROOF_SHAPE = { Proven: 'verified', 'Sent back': 'open', Missing: 'open', Check: 'fixing' } as const;

function StepFrame({ ev, word, on, onGo }: { ev: ReplayEvent; word: ReturnType<typeof stepProof>; on: boolean; onGo: () => void }) {
  const p = usePhoto(ev);
  const shape = PROOF_SHAPE[word];
  const name = ev.stepNo ? `Step ${ev.stepNo}` : ev.kind === 'came_back' ? 'Came back' : ev.kind === 'rechecked' ? 'Re-check' : 'Reported';
  return (
    <li>
      <button type="button" className={`hl-shot${on ? ' on' : ''}${ev.photoKey ? '' : ' none'}`} aria-current={on ? 'step' : undefined} onClick={onGo} data-testid={`proof-${ev.stepNo ?? ev.kind}`}>
        {p ? <img src={p.src} alt={p.alt} height={112} loading="lazy" decoding="async" /> : <span className="hl-shot-empty" aria-hidden="true">{ev.stepNo ?? ''}</span>}
        <span className="hl-shot-word"><StatusGlyph shape={shape} />{name}, {word}</span>
      </button>
    </li>
  );
}

export default function ProofStrip({ items, pick, onPick, photos, timeline }: { unitId: string; items: PlanSnag[]; pick?: string; onPick: (k: string) => void; photos: Dashboard['approvals']; timeline?: Timeline | null }) {
  const rail = items.find((s) => s.issueKey === pick)?.rail;
  if (pick && timeline) {
    const shown = timeline.events.map((e, k) => [e, k] as const).filter(([e]) => e.photoKey || e.kind === 'step_recorded');
    return (
      <ol className="hl-photostrip" aria-label={`Proof for ${pick}`} data-testid="proof-strip" data-scroll-x>
        {shown.map(([e, k]) => <StepFrame key={k} ev={e} word={stepProof(timeline.events, k, rail)} on={k === timeline.i} onGo={() => timeline.go(k)} />)}
        {!shown.length && <li className="hl-shot-note">No step is recorded on {pick} yet.</li>}
      </ol>
    );
  }
  return (
    <ol className="hl-photostrip" aria-label="Punch items in this unit" data-testid="proof-strip" data-scroll-x>
      {items.map((s) => (
        <li key={s.issueKey}>
          <button type="button" className={`hl-shot${pick === s.issueKey ? ' on' : ''}`} aria-pressed={pick === s.issueKey} onClick={() => onPick(s.issueKey)}>
            {/* No photo yet: an empty frame in outline with the key, as a missing step is (spec 8). */}
            {(() => { const ph = photos.find((a) => a.issueKey === s.issueKey)?.photo; return ph ? <RowThumb photo={ph} size={64} /> : <span className="hl-shot-empty" aria-hidden="true">{s.issueKey}</span>; })()}
            <span className="hl-shot-word"><StatusGlyph shape={SHAPE[s.bucket]} />{s.issueKey}, {ITEM_WORD[s.bucket]}</span>
          </button>
        </li>
      ))}
      {!items.length && <li className="hl-shot-note">No punch items in this unit yet.</li>}
    </ol>
  );
}
