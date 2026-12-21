// The shower wall and floor corner in section, its layers pulled apart: what each waterproofing step builds, as a
// drawing a reader with no site background follows at once. Proven layers sit in place in ink, the layer of the step at
// hand is amber, later layers are outlines still pulled out. Inline SVG, no three.js: it runs on the crew's phone.
// Only MS-WP-03 has a drawing; every other procedure draws nothing.
import './styles/wall.css';
import { hasWall, layerStates, LAYERS as ORDER, wallWords, type Layer } from './wallLayers';

export { hasWall, layerOf } from './wallLayers';

// The drawing: x runs from the stud bay into the shower, y down to the slab. 6 px to the inch, so the 4 in upturn is 24 px.
type Box = [number, number, number, number];
const SHAPES: Record<Layer, Box[]> = {
  pipe: [[52, 36, 7, 132]],
  board: [[70, 20, 6, 150]],
  coat1: [[76, 143, 3, 27], [79, 167, 171, 3]],
  coat2: [[79, 143, 3, 24], [82, 164, 168, 3]],
  bed: [[82, 152, 168, 12]],
  tile: [[82, 20, 6, 123], [88, 147, 162, 5]],
};
/** How far each layer is pulled out of the wall while it is not proven: up and into the shower, the outer layers furthest. */
const PULL: Record<Layer, [number, number]> = { pipe: [0, -12], board: [10, -8], coat1: [20, -16], coat2: [30, -24], bed: [40, -32], tile: [52, -42] };
const D = 8;
const SHORT: Record<Layer, string> = { pipe: 'pipe', board: 'board', coat1: 'coat 1', coat2: 'coat 2', bed: 'mortar bed', tile: 'tile' };
/** The floor layers' names stand still in a column at the right, each on a leader to its layer, so thin layers never overlap their words. */
const LABEL: Partial<Record<Layer, number>> = { tile: 112, bed: 130, coat2: 148, coat1: 166 };

/** A box with its top and side faces, so the slab reads as a solid in a cutaway. */
function Solid({ b }: { b: Box }) {
  const [x, y, w, h] = b;
  const dy = D * 0.6;
  return (
    <>
      <polygon className="top" points={`${x},${y} ${x + D},${y - dy} ${x + w + D},${y - dy} ${x + w},${y}`} />
      <polygon className="side" points={`${x + w},${y} ${x + w + D},${y - dy} ${x + w + D},${y + h - dy} ${x + w},${y + h}`} />
      <rect className="face" x={x} y={y} width={w} height={h} />
    </>
  );
}

export default function WallSection({ procedureId, current, proven }: { procedureId: string; current: number; proven: number[] }) {
  if (!hasWall(procedureId)) return null;
  const st = layerStates(procedureId, current, proven);
  const words = wallWords(st);
  return (
    <figure className="hl-wall" data-testid="wall-section">
      <svg viewBox="0 -40 400 230" role="img" aria-label={`The shower wall in section. ${words}`}>
        {/* The stud and the slab are the building: always there, never a step. */}
        <g className="hl-wall-base" aria-hidden="true">
          <Solid b={[30, 20, 14, 150]} />
          <Solid b={[30, 170, 230, 14]} />
        </g>
        {ORDER.map((l) => {
          const [dx, dy] = st[l] === 'proven' ? [0, 0] : PULL[l];
          const [x, y, w] = SHAPES[l][SHAPES[l].length - 1];
          const ly = LABEL[l];
          return ly ? (
            <g key={`${l}-name`} className={`hl-wall-name ${st[l]}`} aria-hidden="true">
              <line className="lead" x1={x + w + D / 2 + dx} y1={y + 1 + dy} x2={326} y2={ly - 4} />
              <text className="name" x={330} y={ly}>{SHORT[l]}</text>
            </g>
          ) : null;
        })}
        {ORDER.map((l) => {
          const [dx, dy] = st[l] === 'proven' ? [0, 0] : PULL[l];
          return (
            <g key={l} data-layer={l} data-state={st[l]} style={{ transform: `translate(${dx}px, ${dy}px)` }} aria-hidden="true">
              {SHAPES[l].map((b, k) => <Solid key={k} b={b} />)}
              {l === 'pipe' && <rect className="joint" x={50} y={96} width={11} height={8} />}
              {/* The upturn is a dimension on the drawing, so nobody has to read it in the step name. */}
              {l === 'coat2' && (
                <g className="dim">
                  <line x1={108} y1={143} x2={108} y2={167} />
                  <line x1={104} y1={143} x2={112} y2={143} />
                  <line x1={104} y1={167} x2={112} y2={167} />
                  <text x={115} y={160}>4 in</text>
                </g>
              )}
              {/* The wall layers carry their names above them, pipe to the left and board to the right. */}
              {l === 'pipe' && <text className="name" x={48} y={6} textAnchor="end">{SHORT.pipe}</text>}
              {l === 'board' && <text className="name" x={78} y={6}>{SHORT.board}</text>}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
