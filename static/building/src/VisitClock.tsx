// The crew's proposed visit as a clock face (lane H: F14, F15): a 24-hour dial with the site's work hours as the lit
// arc and a hand at the time picked, amber when the time falls outside the hours or on a day off. Beside it the owner's
// answer as one cell: green when it suits them, amber when they ask for another time. From the checked work-hours rule.
import type { Hours } from '@app/core/legalTypes';
import { inHours, type VisitAnswer } from '@app/core/visitTime';
import './styles/visit.css';

const R = 26;
const C = 32;
const pt = (h: number, r = R) => {
  const a = ((h / 24) * 360 - 90) * (Math.PI / 180);
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
};
const hourOf = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;
const REPLY: Record<VisitAnswer | 'none', { tone: string; word: string }> = {
  suits: { tone: 'yes', word: 'Suits the owner' },
  another: { tone: 'no', word: 'Owner asks for another time' },
  none: { tone: 'wait', word: 'Owner has not answered' },
};

/** at: the picked "2026-12-22T09:30"; when: the words, for a time typed before the picker came. reply: shown when given. */
export default function VisitClock({ at, when, hours, reply, showReply = false }: { at?: string; when: string; hours?: Hours & { cite?: string }; reply?: VisitAnswer; showReply?: boolean }) {
  const inside = inHours(at, hours);
  const t = at ? hourOf(at.slice(11, 16)) : undefined;
  const from = hours ? hourOf(hours.from) : 0;
  const to = hours ? hourOf(hours.to) : 0;
  const [x1, y1] = pt(from);
  const [x2, y2] = pt(to);
  const out = inside === false;
  const r = REPLY[reply ?? 'none'];
  const words = `Visit ${when}${out ? `, outside the work hours ${hours!.from} to ${hours!.to}` : inside ? ', inside the work hours' : ''}`;
  return (
    <div className={`hl-visit${out ? ' out' : ''}`} data-testid="visit-clock" data-inside={inside === undefined ? 'unknown' : String(inside)}>
      <svg className="hl-visit-face" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label={words}>
        <circle cx={C} cy={C} r={R} className="rim" />
        {hours && <path className="win" d={`M${x1} ${y1} A${R} ${R} 0 ${to - from > 12 ? 1 : 0} 1 ${x2} ${y2}`} />}
        {[0, 6, 12, 18].map((h) => {
          const [a, b] = pt(h, R - 4);
          const [c, d] = pt(h, R);
          return <line key={h} x1={a} y1={b} x2={c} y2={d} className="tick" />;
        })}
        {t !== undefined && <line className="hand" x1={C} y1={C} x2={C} y2={C - R + 6} style={{ transform: `rotate(${(t / 24) * 360}deg)` }} />}
        <circle cx={C} cy={C} r={2.5} className="hub" />
      </svg>
      <span className="hl-visit-words">
        <b>{when}</b>
        {out && <span className="hl-visit-out" data-testid="visit-outside">Outside the work hours, {hours!.from} to {hours!.to}</span>}
      </span>
      {showReply && <span className={`hl-visit-reply ${r.tone}`} data-testid={`visit-reply-${reply ?? 'none'}`}>{r.word}</span>}
    </div>
  );
}
