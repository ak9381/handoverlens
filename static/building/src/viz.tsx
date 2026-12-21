// Pictures for money and quantities, in plain CSS: big numbers, a stacked bar, progress bars and reason chips.
// Every picture has a text alternative: either one sentence for screen readers (hl-sr) next to an aria-hidden
// picture, or the full reason on the chip itself. Nothing here works anything out; the numbers come from the server.
import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { reasonShort } from './reasons';
import { openTowerAt } from './api';

/** The leading quantity of a reason ("2 not seen on site" gives "2"), shown on the chip. */
const leadNumber = (text: string) => /^(\d+(?:\.\d+)?)\s/.exec(text)?.[1];

/** One reason as a small chip: icon, number, 1 to 3 words. Hover shows the full reason; a tap opens it under the chip. */
export function ReasonChip({ text, tone = 'hold' }: { text: string; tone?: 'hold' | 'wait' | 'ok' | 'none' }) {
  const [open, setOpen] = useState(false);
  const { label, icon } = reasonShort(text);
  const n = leadNumber(text);
  return (
    <span className={`hl-rchip ${tone}`}>
      <button type="button" title={text} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={icon} size={13} />
        {n && <b aria-hidden="true">{n}</b>}
        <span aria-hidden="true">{label}</span>{' '}
        <span className="hl-sr" data-sr>({text})</span>
      </button>
      {open && <span className="hl-rchip-pop" aria-hidden="true">{text}</span>}
    </span>
  );
}

export function ReasonChips({ reasons, tone, testid }: { reasons: string[]; tone?: 'hold' | 'wait' | 'ok' | 'none'; testid?: string }) {
  if (!reasons.length) return null;
  return <span className="hl-rchips" data-testid={testid}>{reasons.map((r) => <ReasonChip key={r} text={r} tone={tone} />)}</span>;
}

export type Big = { label: string; value: string; tone?: 'ok' | 'hold' | 'none' | 'plain'; testid?: string };

/** Big numbers with small labels. The sentence is for screen readers and tests; the tiles are the picture. */
export function BigNums({ items, sentence, testid, small }: { items: Big[]; sentence: string; testid?: string; small?: boolean }) {
  return (
    <div className={`hl-bignums${small ? ' small' : ''}`} data-testid={testid}>
      <span className="hl-sr" data-sr>{sentence}</span>
      {items.map((b) => (
        <div key={b.label} className={`hl-bignum ${b.tone ?? 'plain'}`} aria-hidden="true" data-testid={b.testid}>
          <b>{b.value}</b>
          <span>{b.label}</span>
        </div>
      ))}
    </div>
  );
}

export type Seg = { value: number; tone: 'ok' | 'hold' | 'none' | 'prev' | 'wait' | 'cut'; label: string };

/** One bar split into parts by value (certifiable green, hold red hatched, no rate grey). Hover a part for its label. */
export function StackBar({ segs, label, testid, total }: { segs: Seg[]; label: string; testid?: string; total?: number }) {
  const sum = total ?? segs.reduce((n, s) => n + Math.max(0, s.value), 0);
  return (
    <div className="hl-stack" role="img" aria-label={label} data-testid={testid}>
      {sum > 0 &&
        segs
          .filter((s) => s.value > 0)
          .map((s) => <i key={s.label} className={s.tone} title={s.label} style={{ width: `${(s.value / sum) * 100}%` }} />)}
    </div>
  );
}

/**
 * A progress bar on one scale: an outline to `outline` (what was billed), filled to `fill` (what was proven),
 * with the part of the outline past the fill hatched when it is held. Values over the scale are clipped.
 */
export function ProgressBar({ fill, outline, scale, held, label, testid }: { fill: number; outline?: number; scale: number; held?: boolean; label: string; testid?: string }) {
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / Math.max(scale, 1e-9)) * 100))}%`;
  const out = outline ?? 0;
  return (
    <span className="hl-pbar" role="img" aria-label={label} data-testid={testid}>
      {out > 0 && <i className={`outline${held && out > fill ? ' held' : ''}`} style={{ width: pct(out) }} />}
      <i className="fill" style={{ width: pct(Math.min(fill, Math.max(out, fill))) }} />
    </span>
  );
}

export type RailKind = 'done' | 'wait' | 'rejected' | 'next' | 'locked';

/** For a list that only knows a done count and a total: the first `done` segments are proven, the rest are empty. */
export const railKinds = (done: number, total: number): RailKind[] => Array.from({ length: Math.max(0, total) }, (_, i) => (i < done ? 'done' : 'locked'));

/**
 * The proof rail at list size: one small segment per step, in the same colors as the rail cells. Without a label
 * it is decoration and the caller's text ("4/8 steps") carries the meaning; with one it is a picture with that name.
 */
export function MiniRail({ kinds, label, testid }: { kinds: RailKind[]; label?: string; testid?: string }) {
  return (
    <span className="hl-progress cells" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} data-testid={testid}>
      {kinds.map((k, i) => <i key={i} className={k} />)}
    </span>
  );
}

/** One money cell under a rail cell: the rail's own state, or held when a held piece names this step. */
export type MoneyCell = { kind: RailKind; tag?: string; title?: string };
const MONEY_STATE = { done: 'proven', rejected: 'refused', wait: 'open', next: 'open', locked: 'open' } as const;

/**
 * Held money on the proof rail: one cell per step, the same count as the rail, a held cell hatched amber with its own
 * dollars as a tag, the held total at the right end. Amounts come from the server's held pieces; nothing is added up
 * here. The sentence opens on a tap; inside a row that is already a button (`still`) it is screen reader text only.
 */
export function MoneyRow({ cells, total, sentence, testid, still }: { cells: MoneyCell[]; total: string; sentence: string; testid: string; still?: boolean }) {
  const [open, setOpen] = useState(false);
  const row = (
    <>
      <span className="hl-mrow-cells" style={{ ['--n' as string]: cells.length }} aria-hidden="true">
        {cells.map((c, i) => <i key={i} data-state={c.tag ? 'held' : MONEY_STATE[c.kind]} title={c.title}>{c.tag}</i>)}
      </span>
      <b className="hl-mrow-total" aria-hidden="true">{total}</b>
    </>
  );
  if (still) return <span className="hl-mrow still" data-testid="money-row">{row}<span className="hl-sr" data-sr data-testid={testid}>{sentence}</span></span>;
  return (
    <div className="hl-mrow" data-testid="money-row">
      <button type="button" aria-expanded={open} aria-label={`${total} held. ${open ? 'Hide' : 'Show'} what it waits for`} onClick={() => setOpen(!open)}>{row}</button>
      <p className={open ? 'hl-mrow-why' : 'hl-sr'} data-testid={testid}>{sentence}</p>
    </div>
  );
}

/** "See it on the tower": a surface that is not the tower links back to the item's unit on it. */
export function SeeOnTower({ query }: { query: string }) {
  return (
    <button type="button" className="hl-link hl-see-tower" data-testid="see-on-tower" onClick={() => void openTowerAt(query)}>
      <Icon name="cube" size={14} />See it on the tower
    </button>
  );
}

/** A small icon count: "✓ 3". The title and screen reader text say what it counts. */
export function IconCount({ icon, n, what, tone }: { icon: IconName; n: number | string; what: string; tone?: 'ok' | 'hold' | 'wait' | 'plain' }) {
  return (
    <span className={`hl-icount ${tone ?? 'plain'}`} title={`${n} ${what}`}>
      <Icon name={icon} size={14} />
      <b>{n}</b>
      <span className="hl-sr" data-sr> {what}</span>
    </span>
  );
}

/** "Why?": the longer explanation, one tap away. */
export function Why({ children, label = 'Why?' }: { children: ReactNode; label?: string }) {
  return (
    <details className="hl-whymore">
      <summary>{label}</summary>
      <div>{children}</div>
    </details>
  );
}
