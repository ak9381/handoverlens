// Place the rooms: a box per room on the plan image. Drag to move, the corner square to resize; with the keyboard,
// arrows move and Shift with arrows resizes. A tap on the plan later picks the room whose box is under it.
import { useRef, useState } from 'react';
import type { RoomBox } from '@app/core/property';
import { moveBox, newBox, resizeBox } from './roomBoxMath';
import { Icon } from './icons';

type Props = { src: string; alt: string; rooms: string[]; boxes: RoomBox[]; onChange: (boxes: RoomBox[], rooms: string[]) => void };
type Drag = { room: string; mode: 'move' | 'size'; x: number; y: number; start: RoomBox; id: number };

const STEP = 0.01;
const NAME_TAKEN = 'Use a name no other room has.';
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function RoomBoxEditor({ src, alt, rooms, boxes, onChange }: Props) {
  const img = useRef<HTMLImageElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState('');
  const [names, setNames] = useState<Record<number, string>>({});
  const [bad, setBad] = useState<number | null>(null);
  const [extra, setExtra] = useState('');
  const [extraBad, setExtraBad] = useState(false);

  const put = (b: RoomBox) => onChange(boxes.map((x) => (x.room === b.room ? b : x)), rooms);
  const focusLater = (sel: string) => requestAnimationFrame(() => wrap.current?.querySelector<HTMLElement>(sel)?.focus());
  const taken = (name: string, except?: string) => !name || rooms.some((r) => r !== except && r.toLowerCase() === name.toLowerCase());

  const down = (e: React.PointerEvent, b: RoomBox, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault(); // no text selection or image drag while moving a box
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { room: b.room, mode, x: e.clientX, y: e.clientY, start: b, id: e.pointerId };
    setDragging(b.room);
    (wrap.current?.querySelector<HTMLElement>(`[data-testid="room-box-${CSS.escape(b.room)}"]`))?.focus({ preventScroll: true });
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = img.current;
    if (!d || !el || d.id !== e.pointerId) return;
    const dx = (e.clientX - d.x) / el.clientWidth;
    const dy = (e.clientY - d.y) / el.clientHeight;
    put(d.mode === 'move' ? moveBox(d.start, dx, dy) : resizeBox(d.start, dx, dy));
  };
  const up = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    setDragging('');
  };
  const key = (e: React.KeyboardEvent, b: RoomBox) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onChange(boxes.filter((x) => x.room !== b.room), rooms);
      return focusLater(`[data-testid="room-place-${CSS.escape(b.room)}"]`);
    }
    const k = KEYS[e.key];
    if (!k) return;
    e.preventDefault();
    put(e.shiftKey ? resizeBox(b, k[0] * STEP, k[1] * STEP) : moveBox(b, k[0] * STEP, k[1] * STEP));
  };

  const place = (room: string) => {
    onChange([...boxes, newBox(room, boxes)], rooms);
    focusLater(`[data-testid="room-box-${CSS.escape(room)}"]`);
  };
  const rename = (i: number) => {
    const from = rooms[i];
    const to = (names[i] ?? from).trim();
    if (to === from) return setBad(null);
    if (taken(to, from)) return setBad(i);
    setBad(null);
    setNames(({ [i]: _, ...rest }) => rest);
    onChange(boxes.map((b) => (b.room === from ? { ...b, room: to } : b)), rooms.map((r) => (r === from ? to : r)));
  };
  const add = () => {
    const name = extra.trim();
    if (taken(name)) return setExtraBad(true);
    setExtra('');
    setExtraBad(false);
    onChange([...boxes, newBox(name, boxes)], [...rooms, name]);
  };

  return (
    <div className="hl-boxed" data-testid="room-boxes" ref={wrap}>
      <div className="hl-boxed-plan">
        <span className="hl-planimg">
          <img ref={img} src={src} alt={alt} draggable={false} />
          {boxes.map((b) => (
            <button
              key={b.room}
              type="button"
              className={`hl-rbox${dragging === b.room ? ' dragging' : ''}`}
              data-testid={`room-box-${b.room}`}
              aria-label={`${b.room} box`}
              aria-describedby="rbox-keys"
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              onPointerDown={(e) => down(e, b, 'move')}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onKeyDown={(e) => key(e, b)}
            >
              <span className="hl-rbox-name">{b.room}</span>
              <span className="hl-rbox-size" aria-hidden="true" onPointerDown={(e) => down(e, b, 'size')} />
            </button>
          ))}
        </span>
        <p className="hl-field-help" id="rbox-keys">Drag a box, or its corner square to resize. Keys: arrows move, Shift and arrows resize, Delete takes a box off.</p>
      </div>
      <div className="hl-boxed-side">
        <span className="hl-field-label" id="rbox-rooms">Rooms</span>
        <ul className="hl-boxed-rooms" aria-labelledby="rbox-rooms">
          {rooms.map((r, i) => {
            const placed = boxes.some((b) => b.room === r);
            return (
              <li key={i}>
                <input
                  className="hl-input"
                  value={names[i] ?? r}
                  maxLength={40}
                  aria-label={`Name of ${r}`}
                  aria-invalid={bad === i}
                  aria-describedby={bad === i ? `rbox-err-${i}` : undefined}
                  onChange={(e) => setNames({ ...names, [i]: e.target.value })}
                  onBlur={() => rename(i)}
                  onKeyDown={(e) => { if (e.key === 'Enter') rename(i); }}
                />
                {placed ? <span className="hl-boxed-placed"><Icon name="check" size={12} />Placed</span> : <button type="button" className="hl-btn" data-testid={`room-place-${r}`} onClick={() => place(r)}>Place</button>}
                {bad === i && <span className="hl-field-err" id={`rbox-err-${i}`} role="alert">{NAME_TAKEN}</span>}
              </li>
            );
          })}
        </ul>
        <div className="hl-row hl-addroom">
          <input
            className="hl-input"
            value={extra}
            maxLength={40}
            aria-label="Add a room"
            placeholder="Add a room, like Study"
            aria-invalid={extraBad}
            aria-describedby={extraBad ? 'rbox-add-err' : undefined}
            onChange={(e) => { setExtra(e.target.value); setExtraBad(false); }}
            onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
          />
          <button type="button" className="hl-btn" disabled={!extra.trim()} onClick={add}>Add</button>
        </div>
        {extraBad && <span className="hl-field-err" id="rbox-add-err" role="alert">{NAME_TAKEN}</span>}
      </div>
    </div>
  );
}
