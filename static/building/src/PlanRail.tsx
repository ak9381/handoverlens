import type { ReactNode } from 'react';
// Plan approval drawn as the rail at large size (review 6, D4): one cell per step with its number, a glyph for the proof
// the step will need (a video check, a reading, a photo) and a scale where a checked rule applies. The step's name shows
// under its cell on hover or a tap (calm budget: eight names were eight text blocks at first sight). For MS-WP-03 the wall in section sits beside it, every layer still hollow: what will be built.
import type { Finding } from '@app/core/legalTypes';
import type { Step } from '@app/core/types';
import { Icon, type IconName } from './icons';
import WallSection from './WallSection';
import './styles/planrail.css';

/** The proof a step will need, from the procedure's own columns: a video check, a reading against a limit, else a photo. */
export const proofOf = (s: Pick<Step, 'witness' | 'limit'>): { icon: IconName; word: string } =>
  s.witness ? { icon: 'play', word: 'video check' } : s.limit ? { icon: 'ruler', word: 'reading' } : { icon: 'camera', word: 'photo' };

export default function PlanRail({ steps, findings, procedureId, after, back }: { steps: { seq: number; step?: Step; name: string }[]; findings?: Record<number, Finding[]>; procedureId?: string; /** Drawn under a step's name, e.g. its comeback cell. */ after?: (seq: number, step?: Step) => ReactNode; /** Comebacks per failed step: that cell is red with its count. */ back?: Record<number, number> }) {
  return (
    <div className="hl-planrail">
      <ol className={`hl-planrail-cells${after ? ' after' : ''}`} data-testid="decide-plan-steps" aria-label="Steps">
        {steps.map(({ seq, step, name }) => {
          const proof = step ? proofOf(step) : { icon: 'camera' as const, word: 'photo' };
          const rule = (findings?.[seq] ?? []).some((f) => f.status !== 'info' && f.status !== 'not_checked');
          const came = back?.[seq] ?? 0;
          return (
            <li key={seq} tabIndex={0} className={came ? 'back' : undefined} data-back={came || undefined} aria-label={`Step ${seq}: ${name}. Proof: ${proof.word}${rule ? ', a checked rule applies' : ''}${came ? `. ${came} came back failing this step` : ''}.`}>
              <span className="cell" aria-hidden="true">
                {/* The comeback pattern (back given) numbers only the failed step; its line already names it. */}
                {(!back || came > 0) && <b>{seq}</b>}
                <Icon name={proof.icon} size={22} />
                {rule && <span className="rule"><Icon name="scale" size={14} /></span>}
                {came > 0 && <span className="came">x{came}</span>}
              </span>
              <span className="name" aria-hidden="true">{name}</span>
              {after?.(seq, step)}
            </li>
          );
        })}
      </ol>
      {procedureId && <WallSection procedureId={procedureId} current={0} proven={[]} />}
    </div>
  );
}
