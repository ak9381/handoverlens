// How it runs (design-research/agents-page/v2/SPEC.md 2): one drawing of the video check. Wide, an isometric plan with
// three ground pads (Phone, Atlassian Forge, Cloudflare), a box per part and one route in three line weights; under
// 1100 px the same seven hops as a riser with three lanes. Static: it makes no call.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentId, HopUnit } from '@app/core/hops';
import { AGENTS, Glyph, Mark } from './agentMarks';
import { unitNo } from './AgentsLens';

const C = 0.866;
const S = 0.5;
type P = [number, number];
const pts = (a: P[]) => a.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
const ex = (p: P, n: number): P => [p[0] + n * C, p[1] + n * S];
const ey = (p: P, n: number): P => [p[0] - n * C, p[1] + n * S];
const up = (p: P, n: number): P => [p[0], p[1] - n];
/** A box standing on the ground: p its front corner, a back along one ground line, b along the other, h tall. */
function Prism({ p, a, b, h, people }: { p: P; a: number; b: number; h: number; people?: boolean }) {
  const r = ex(p, -a), l = ey(p, -b), k = ey(r, -b);
  return (
    <g className={`box${people ? ' people' : ''}`}>
      <polygon className="f-l" points={pts([l, p, up(p, h), up(l, h)])} />
      <polygon className="f-r" points={pts([p, r, up(r, h), up(p, h)])} />
      <polygon className="f-t" points={pts([up(l, h), up(p, h), up(r, h), up(k, h)])} />
    </g>
  );
}

const Num = ({ n }: { n: number }) => <span className="num">{n}</span>;
const Agent = ({ id, more }: { id: AgentId; more?: ReactNode }) => <><Mark id={id} size={20} /><span><b>{AGENTS[id].name}</b><span className="tag">{AGENTS[id].tag}</span>{more}</span></>;
const Person = ({ n, t }: { n: string; t: string }) => <><Glyph g="person" size={20} /><span><b>{n}</b><span className="tag">{t}</span></span></>;
const ALT = "Plan of the video check: the crew's phone, Carter, Iris on Cloudflare, Portia, a note to the site engineer, Penn when asked, and the site engineer decides.";
const KEY = <div className="key" aria-hidden="true"><span><i className="heavy" />frames and words</span><span><i />words only</span><span><i className="ask" />when asked</span></div>;

/** The plan, drawn in a 1000 by 800 box; the labels sit over it in the same box's percentages. */
function Plan() {
  const o: P = [215, 160];
  const G = (u: number, v: number): P => [o[0] + (u - v) * C, o[1] + (u + v) * S];
  const at: Record<'phone' | 'carter' | 'iris' | 'portia' | 'penn' | 'office', P> = { phone: [75, 100], carter: [280, 100], iris: [400, -160], portia: [520, 100], penn: [640, 200], office: [760, 100] };
  const A = (n: keyof typeof at) => G(...at[n]);
  const pads: [string, number, number, number, number][] = [['Phone', 0, 150, 0, 200], ['Atlassian Forge', 190, 860, 0, 250], ['Cloudflare', 300, 520, -260, -60]];
  const box = (n: keyof typeof at, a: number) => G(at[n][0] + a / 2, at[n][1] + a / 2);
  const L = (p: P, dx: number, dy: number) => ({ left: `${((p[0] + dx) / 10).toFixed(2)}%`, top: `${((p[1] + dy) / 8).toFixed(2)}%` });
  const ph = G(at.phone[0] + 15, at.phone[1] + 27);
  const lab = (p: P, n: number, inner: ReactNode, dx = -90, dy = 6) => <div className="pl" style={L(p, dx, dy)}><Num n={n} />{inner}</div>;
  return (
    <div className="hl-aplan">
      <svg viewBox="0 0 1000 800" role="img" aria-label={ALT}>
        {pads.map(([n, u0, u1, v0, v1]) => <polygon key={n} className="pad" points={pts([G(u0, v0), G(u1, v0), G(u1, v1), G(u0, v1)])} />)}
        <polyline className="run heavy" points={pts([A('phone'), A('carter')])} />
        <polyline className="run heavy" points={pts([A('carter'), G(at.iris[0], at.carter[1]), A('iris')])} />
        <polyline className="run" points={pts([A('iris'), G(at.portia[0], at.iris[1]), A('portia')])} />
        <polyline className="run" points={pts([A('portia'), A('office')])} />
        <polyline className="run ask" points={pts([A('penn'), G(at.office[0], at.penn[1]), A('office')])} />
        <Prism p={ph} a={30} b={54} h={6} />
        <Prism p={box('carter', 56)} a={56} b={56} h={40} />
        <Prism p={box('iris', 56)} a={56} b={56} h={40} />
        <Prism p={box('portia', 56)} a={56} b={56} h={40} />
        <Prism p={box('penn', 56)} a={56} b={56} h={40} />
        <Prism p={box('office', 70)} a={70} b={70} h={52} people />
      </svg>
      {pads.map(([n, u0, , v0]) => <span key={n} className="zone" style={L(G(u0, v0), 8, -24)}>{n}</span>)}
      {lab(ph, 1, <Person n="Crew" t="sends a video" />)}
      {lab(box('carter', 56), 2, <Agent id="carter" />)}
      {lab(A('iris'), 3, <Agent id="iris" more={<span className="mono">Gemma 4 26B</span>} />, 58, -54)}
      {lab(box('portia', 56), 4, <Agent id="portia" />, -190, -32)}
      <div className="pl leg" style={L(G(648, at.portia[1]), -24, -10)}><Num n={5} /><span className="tag">note</span></div>
      {lab(box('penn', 56), 6, <Agent id="penn" />)}
      {lab(box('office', 70), 7, <Person n="Site engineer" t="decides" />, -40)}
    </div>
  );
}

/** Under 1100 px: the same seven hops as a riser, one lane per place it runs, in a 390 by 470 box. */
function Riser() {
  const N: Record<string, P> = { ray: [42, 96], carter: [122, 152], iris: [330, 204], portia: [122, 264], penn: [236, 346], paula: [122, 400] };
  const node = (n: string, r = 13, people = false) => <rect key={n} className={`node${people ? ' people' : ''}`} x={N[n][0] - r} y={N[n][1] - r} width={2 * r} height={2 * r} />;
  const L = (x: number, y: number) => ({ left: x, top: y });
  const lab = (x: number, y: number, n: number, inner: ReactNode) => <div className="pl" style={L(x, y)}><Num n={n} />{inner}</div>;
  // Drawn at 390 by 470 and zoomed to the width it has, labels and all, so nothing collides on a narrower phone.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el?.parentElement || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const p = el.parentElement!;
      const cs = getComputedStyle(p);
      el.style.zoom = String(Math.min(1, (p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / 390));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement);
    fit();
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="hl-ariser">
      <svg viewBox="0 0 390 470" role="img" aria-label={ALT}>
        <polyline className="pad" points="84,46 84,452" /><polyline className="pad" points="262,46 262,452" />
        <polyline className="run heavy" points="55,96 122,96 122,139" /><polyline className="run heavy" points="135,152 330,152 330,191" />
        <polyline className="run" points="317,204 130,204 130,251" /><polyline className="run" points="122,277 122,381" />
        <polyline className="run ask" points="236,359 236,400 141,400" />
        {node('ray')}{node('carter')}{node('iris')}{node('portia')}{node('penn')}{node('paula', 19, true)}
      </svg>
      <span className="zone" style={L(8, 30)}>Phone</span><span className="zone" style={L(92, 30)}>Atlassian Forge</span><span className="zone" style={L(270, 30)}>Cloudflare</span>
      {lab(0, 114, 1, <Person n="Crew" t="sends" />)}{lab(140, 128, 2, <Agent id="carter" />)}
      {lab(250, 222, 3, <Agent id="iris" more={<span className="mono">Gemma 4 26B</span>} />)}
      {lab(140, 250, 4, <Agent id="portia" />)}<div className="pl leg" style={L(109, 300)}><Num n={5} /><span className="tag">note</span></div>
      {lab(142, 326, 6, <Agent id="penn" />)}{lab(72, 424, 7, <Person n="Site engineer" t="decides" />)}
    </div>
  );
}

export default function HowItRuns({ open, onBack, onOpen, foot }: { open?: HopUnit; onBack: () => void; onOpen: (issueKey: string) => void; foot?: ReactNode }) {
  const back = useRef<HTMLButtonElement>(null);
  const [wide, setWide] = useState(() => typeof matchMedia !== 'function' || !matchMedia('(max-width: 1099px)').matches);
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 1099px)') : null;
    const on = () => setWide(!mq?.matches);
    mq?.addEventListener('change', on);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && (e.preventDefault(), onBack());
    window.addEventListener('keydown', esc);
    return () => {
      mq?.removeEventListener('change', on);
      window.removeEventListener('keydown', esc);
    };
  }, [onBack]);
  return (
    <>
      <div className="st how">
        <div className="top"><button ref={back} type="button" className="hl-link" data-testid="agents-how-back" onClick={onBack}>Tower</button></div>
        {wide ? <Plan /> : <Riser />}
        {KEY}
      </div>
      <aside className="tb" aria-label="How it runs">
        <h1 className="hl-sentence" data-testid="agents-how-sentence">Agents carry the proof, and a person decides.</h1>
        {open && <button type="button" className="hl-btn primary" data-variant="primary" data-testid="agents-how-open" onClick={() => onOpen(open.issueKey)}>Open Unit {unitNo(open.unitId)}</button>}
        {foot}
      </aside>
    </>
  );
}
