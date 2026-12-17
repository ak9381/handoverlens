import type { PlanUnit } from '@app/service/service';
import { Icon } from './icons';
import './styles/legal.css';

type Tone = 'open' | 'acknowledged';
const TONE: Record<Tone, 'many' | 'some'> = { open: 'many', acknowledged: 'some' };

export type LegalLensProps = {
  /** The building's units, to draw the floors (the tower page already has them). */
  plan: Pick<PlanUnit, 'unitId' | 'floor' | 'flat'>[];
  /** A unit with a flag on one of its items: red open, yellow acknowledged. */
  units: Record<string, Tone>;
  /** The flag a unit's tap opens. */
  unitFlags?: Record<string, string>;
  /** A work order's flag shades the floors it covers. */
  floors: { from: number; to: number; tone: Tone; flagId: string }[];
  sentence: string;
  onPick: (flagId: string) => void;
};

/** The Rules lens button, beside Items, Money and Rework (the joined .hl-lenses row). */
export function RulesLensButton({ pressed, onClick }: { pressed: boolean; onClick: () => void }) {
  return <button type="button" className="hl-viewtoggle" data-testid="lens-rules" aria-pressed={pressed} onClick={onClick}><Icon name="scale" size={16} />Rules</button>;
}

/**
 * The Rules lens drawn flat: a floor a row, each unit a block in its tone, white where every checked rule is met; one
 * sentence under it. A tap on a colored unit or on the sentence opens the one flag card. No list. Also the reduced
 * motion and slow tower view; the 3D tower takes the same tones.
 */
export default function LegalLens({ plan, units, unitFlags = {}, floors, sentence, onPick }: LegalLensProps) {
  const band = (floor: number) => floors.find((b) => b.tone === 'open' && floor >= b.from && floor <= b.to) ?? floors.find((b) => floor >= b.from && floor <= b.to);
  const levels = [...new Set(plan.map((u) => u.floor))].sort((a, b) => b - a);
  const cols = Math.max(1, ...levels.map((f) => plan.filter((u) => u.floor === f).length));
  // The sentence opens the first open flag, else the first acknowledged one.
  const all = [...floors.map((b) => ({ tone: b.tone, id: b.flagId })), ...Object.entries(units).flatMap(([u, tone]) => (unitFlags[u] ? [{ tone, id: unitFlags[u] }] : []))];
  const first = (all.find((x) => x.tone === 'open') ?? all[0])?.id;
  return (
    <div className="hl-legal-lens">
      {levels.length > 0 && (
        <div className="hl-legal-grid" role="group" aria-label="Units by floor in the Rules lens" style={{ gridTemplateColumns: `24px repeat(${cols}, minmax(0, 1fr))` }}>
          {levels.map((f) => (
            <div key={f} style={{ display: 'contents' }}>
              <span className="hl-legal-floor" aria-hidden="true">{f}</span>
              {plan.filter((u) => u.floor === f).sort((a, b) => a.flat.localeCompare(b.flat)).map((u) => {
                const b = band(f);
                const tone = units[u.unitId] ?? b?.tone;
                const flagId = units[u.unitId] ? unitFlags[u.unitId] : b?.flagId;
                const label = `Unit ${u.flat}: ${tone === 'open' ? 'a rule is off' : tone === 'acknowledged' ? 'a flag is acknowledged' : 'every checked rule is met'}.`;
                return flagId
                  ? <button key={u.unitId} type="button" className={`hl-legal-cell tone-${TONE[tone!]}`} aria-label={label} title={label} onClick={() => onPick(flagId)}>{u.flat}</button>
                  : <span key={u.unitId} className="hl-legal-cell tone-clear" title={label}>{u.flat}</span>;
              })}
            </div>
          ))}
        </div>
      )}
      {first
        ? <button type="button" className="hl-legal-sentence" data-testid="legal-sentence" onClick={() => onPick(first)}><Icon name="scale" size={16} /><span>{sentence}</span></button>
        : <p className="hl-legal-sentence" data-testid="legal-sentence"><Icon name="scale" size={16} /><span>{sentence}</span></p>}
    </div>
  );
}
