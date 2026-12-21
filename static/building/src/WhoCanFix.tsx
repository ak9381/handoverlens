// "Who can fix this": the ranked contractors for one trade as a one-choice list, beside distance rings around the home
// (straight line miles from the service, no map tiles).
// The list arrives ranked from the service (src/core/nearby.ts); this component never ranks, counts or measures.
// A person picks. Self-contained: it takes props only, so the raise card and the panel's assign card can both mount it.
// A contractor who handed this item back is not ranked: it sits in its own "Handed back" row under the ranking, so the
// rule the header states (proven first time, then distance) stays true for every numbered row.
import { Fragment, useId, useState, type ReactNode } from 'react';
import type { NearbyContractor } from '@app/core/nearby';
import { RING_MILES, placeDots } from '@app/core/proofmap';
import { Icon } from './icons';
import { Skeleton } from './ui';
import { RecordBar } from './CrewRecord';

/** A fixer's offer on a job as a dot on the rings: the owner's What happens next and the staff item draw the same. */
export const offerRing = (o: { fixer: string; miles?: number; bearing?: number; licence?: string; licenceState?: string }): NearbyContractor => ({ name: o.fixer, ...(o.miles !== undefined ? { miles: o.miles } : {}), ...(o.bearing !== undefined ? { bearing: o.bearing } : {}), onWorkOrder: false, closed: 0, provenFirstTime: 0, proofLine: '', ...(o.licence ? { licence: `License ${o.licenceState} ${o.licence}` } : {}) });

export type WhoCanFixProps = {
  /** The trade as the person reads it, for example "Plumbing". */
  trade: string;
  /** The home's ZIP from the service. Absent when the property has no address yet. */
  homeZip?: string;
  /** Ranked by the service. `null` while loading. */
  items: NearbyContractor[] | null;
  /** The picked contractor's name. */
  value?: string;
  onPick: (name: string) => void;
  /** 'rovo' when the trade came from Rovo reading a photo. The ranking itself is always rules. */
  readFrom?: 'rovo' | 'rules';
  /** A failed load, in plain words. */
  error?: string;
  onRetry?: () => void;
  /** The service's own line about the data, for example "DemoDev contractors are fictional." */
  note?: string;
  /** Shown as "Add one in Settings" in the empty state when given. */
  onOpenSettings?: () => void;
  /** Whatever the host does with the pick: an assign button, a line saying what happens next. */
  children?: ReactNode;
  /** The ranking rule in words, when the host's list is ranked another way (the owner's fixers: nearest first). */
  rule?: string;
};

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fmtMiles = (m: number) => `${m.toFixed(1)} mi`;
/** The server's flag; an older server only says so at the start of the proof line. */
const isBack = (it: NearbyContractor) => it.handedBack ?? /^handed this punch item back/i.test(it.proofLine ?? '');
/** The proof line without the hand-back words: the row's group already says them. */
const proofOf = (it: NearbyContractor) => (it.proofLine ?? '').replace(/^Handed this punch item back, /i, '');

// The drawing: a 220 square, home in the middle, the 25 mile ring at 88.
const SIZE = 220;
const C = SIZE / 2;
const R = 88;
const pct = (v: number) => `${(v / SIZE) * 100}%`;

/** The contractor's record bar, the one look it has everywhere (CrewRecord.tsx): green proven first time, red came back. */
function ProofBar({ closed, proven }: { closed: number; proven: number; share: number }) {
  return <RecordBar proven={proven} back={Math.max(0, closed - proven)} label={`${proven} of ${closed} proven the first time`} />;
}

function Rings() {
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
      {RING_MILES.map((m, i) => <circle key={m} className="ring" cx={C} cy={C} r={(R * (i + 1)) / RING_MILES.length} />)}
      <path className="north" d={`M${C} ${C - R - 2}v-7`} />
      <text className="north-label" x={C} y={C - R - 12} textAnchor="middle">N</text>
      {RING_MILES.map((m, i) => {
        // Labels sit on the rings to the north-east, with a gap cut in the line behind them.
        const r = (R * (i + 1)) / RING_MILES.length;
        const x = C + r * Math.SQRT1_2;
        const y = C - r * Math.SQRT1_2;
        return <text key={m} className="ring-label" x={x} y={y} textAnchor="middle" dominantBaseline="central">{i === RING_MILES.length - 1 ? `${m} mi` : m}</text>;
      })}
    </svg>
  );
}

export default function WhoCanFix({ trade, homeZip, items, value, onPick, readFrom, error, onRetry, note, onOpenSettings, children, rule = 'Ranked by work proven first time, then distance.' }: WhoCanFixProps) {
  const group = useId();
  const [hot, setHot] = useState<string | null>(null);
  const loading = items === null && !error;
  // The ranking, then whoever handed the item back (unnumbered). The service already sorts them last.
  const all = items ?? [];
  const ranked = all.filter((it) => !isBack(it));
  const back = all.filter(isBack);
  const list = [...ranked, ...back];
  const rankOf = (i: number) => (i < ranked.length ? i + 1 : undefined);
  const mapped = list.map((it, i) => ({ it, rank: rankOf(i) })).filter((x) => x.it.miles !== undefined && x.it.bearing !== undefined);
  // 40 of 220: two numbered dots with their rings never touch, even when both sit inside the 5 mile ring.
  const dots = placeDots(mapped.map((x) => ({ miles: x.it.miles as number, bearing: x.it.bearing as number })), { centre: C, radius: R, minRadius: 23, gap: 40 });
  const showMap = loading || mapped.length > 0;
  const within = mapped.filter((_, i) => !dots[i].beyond).length;
  const offMap = list.length - mapped.length;
  const mapLabel = `Distance rings: ${within} ${within === 1 ? 'contractor' : 'contractors'} within 25 miles of the home${mapped.length > within ? `, ${mapped.length - within} farther away` : ''}`;

  return (
    <section className={`hl-nearby${showMap ? '' : ' nomap'}`} data-testid="who-can-fix" aria-busy={loading || undefined}>
      <header className="hl-nearby-head">
        <h3>Who can fix this</h3>
        {/* Rovo only names the trade; SmartSnagFix ranks. So the credit sits on the trade, not on the ranking. */}
        <span className="meta">{trade}{readFrom === 'rovo' ? ' (trade named by Rovo)' : ''}{homeZip ? `, ZIP ${homeZip}` : ''}</span>
        <p>{rule}</p>
      </header>

      {error ? (
        <div className="hl-msg error hl-nearby-error" role="alert">
          <span><Icon name="warning" size={14} />{error}</span>
          {onRetry && <button type="button" className="hl-btn" onClick={onRetry}>Try again</button>}
        </div>
      ) : !loading && !list.length ? (
        <p className="hl-nearby-empty" data-testid="nearby-empty">
          No contractor covers this ZIP for {trade.toLowerCase()}.{' '}
          {onOpenSettings && <button type="button" className="hl-nearby-link" onClick={onOpenSettings}>Add one in Settings</button>}
        </p>
      ) : (
        <div className="hl-nearby-body">
          {showMap && (
            <figure className="hl-proofmap">
              <div className="hl-proofmap-draw">
              <div className="ground" data-testid="nearby-map" role="img" aria-label={loading ? 'Distance rings, loading' : mapLabel}>
                <Rings />
                <span className="home" aria-hidden="true"><Icon name="home" size={18} /></span>
              </div>
              {/* The dots are real buttons over the drawing. The list is the keyboard path, so they stay out of the tab order. */}
              {mapped.map(({ it, rank }, i) => {
                const d = dots[i];
                const away = Math.atan2(d.y - C, d.x - C);
                return (
                  <button
                    key={it.name}
                    type="button"
                    tabIndex={-1}
                    className={`hl-proofmap-dot${value === it.name ? ' picked' : ''}${hot === it.name ? ' hot' : ''}${it.onWorkOrder ? ' wo' : ''}${rank ? '' : ' back'}`}
                    style={{ left: pct(d.x), top: pct(d.y) }}
                    data-testid={`nearby-dot-${slug(it.name)}`}
                    aria-label={`${rank ? `${rank}. ` : 'Handed back: '}${it.name}, ${it.miles} miles`}
                    aria-pressed={value === it.name}
                    onClick={() => onPick(it.name)}
                    onMouseEnter={() => setHot(it.name)}
                    onMouseLeave={() => setHot(null)}
                  >
                    {rank ?? <Icon name="repeat" size={11} />}
                    {d.beyond && <span className="far" style={{ transform: `rotate(${away}rad) translateX(16px)` }} aria-hidden="true" />}
                  </button>
                );
              })}
              </div>
              <figcaption>
                Distance rings, straight line from the home.
                {offMap > 0 && !loading && ` ${offMap} not shown: no base ZIP on file.`}
              </figcaption>
            </figure>
          )}

          <div className="hl-nearby-list">
            {!loading && !showMap && (
              <p className="hl-nearby-nozip">{homeZip ? `Distances are not known for ZIP ${homeZip} yet.` : 'Add the property address to see distances.'}</p>
            )}
            {loading ? (
              <div className="hl-nearby-rows" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="hl-nearby-row skel">
                    <Skeleton width={24} height={24} />
                    <Skeleton lines={2} height={12} width="70%" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="hl-nearby-rows" role="radiogroup" aria-label="Who can fix this">
                {list.map((it, i) => (
                  <Fragment key={it.name}>
                  {i === ranked.length && <div className="hl-nearby-group" data-testid="nearby-handed-back"><Icon name="repeat" size={12} />Handed back</div>}
                  <label
                    className={`hl-nearby-row${value === it.name ? ' picked' : ''}${rankOf(i) ? '' : ' back'}`}
                    data-testid={`nearby-row-${slug(it.name)}`}
                    onMouseEnter={() => setHot(it.name)}
                    onMouseLeave={() => setHot(null)}
                  >
                    <input
                      type="radio"
                      className="hl-sr" data-sr
                      name={group}
                      checked={value === it.name}
                      onChange={() => onPick(it.name)}
                      onFocus={() => setHot(it.name)}
                      onBlur={() => setHot(null)}
                    />
                    <span className="rank" aria-hidden="true">{rankOf(i) ?? <Icon name="repeat" size={12} />}</span>
                    {!rankOf(i) && <span className="hl-sr" data-sr>Handed this punch item back: </span>}
                    <span className="who">
                      <span className="name">{it.name}</span>
                      {it.onWorkOrder && <span className="hl-nearby-chip"><Icon name="doc" size={12} />On your work order</span>}
                    </span>
                    {it.miles !== undefined && <span className="miles">{fmtMiles(it.miles)}</span>}
                    {proofOf(it) && (
                      <span className="proof">
                        {it.proofShare !== undefined && <ProofBar closed={it.closed} proven={it.provenFirstTime} share={it.proofShare} />}
                        {proofOf(it)}
                      </span>
                    )}
                    {it.licence && <span className="licence">{it.licence}</span>}
                  </label>
                  </Fragment>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {children}
      {note && !loading && list.length > 0 && <p className="hl-nearby-note">{note}</p>}
    </section>
  );
}
