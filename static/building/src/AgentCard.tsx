// The job card on the Agents lens (design-research/agents-page/v2/SPEC.md 2): the frames, the crew's words and one stamp
// box per hand, the decider's box last. A stamp box opens the wiring view for that hop: what went in, how the harness ran
// it and what came out. Only logged values are drawn: a field with nothing logged is left out, never filled with a guess.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentId, Hop } from '@app/core/hops';
import { modelWords, tookWords } from '@app/core/hops';
import type { AgentCard as Card } from '@app/service/service';
import { call } from './api';
import { AGENTS, Glyph, Mark, said } from './agentMarks';
import { usePhotoUrl } from './BeforeAfter';
import { clockTime } from './clock';
import { REJECT_REASONS, rejectWhy } from './Decide';
import { unitNo } from './AgentsLens';
import { ErrorMsg } from './ui';
import { parseItemText, type ItemMemory } from '@app/core/graphMap';
import { memTicks } from './memoryLine';
import './styles/memory.css';

type Memory = { source: 'teamwork-graph' | 'smartsnagfix'; note?: string; mem: ItemMemory };
const shortDay = (d?: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
const SOURCE = { 'teamwork-graph': 'Teamwork Graph', smartsnagfix: 'SmartSnagFix' } as const;

/**
 * The Memory view (review 6, D6): what the team already decided on this item, read back from its Teamwork Graph record
 * (or built here when the graph is not connected; the stamp says which). The recalled steps as a rail, the decisions as
 * ticks on a date line with the person's initials; a tick opens its sentence, a comeback opens that item.
 */
function MemoryView({ m, unitId, onOpenItem }: { m: Memory; unitId: string; onOpenItem: (issueKey: string, unitId: string) => void }) {
  const [pick, setPick] = useState<number | null>(null);
  const { ticks, from, to } = memTicks(m.mem.decisions);
  const rows = Math.max(1, ...ticks.map((t) => t.row + 1));
  const t = pick === null ? undefined : ticks[pick];
  return (
    <div className="hl-amem" role="region" aria-label={`Memory, from ${SOURCE[m.source]}`} data-testid="agent-memory">
      <p className="src" data-testid="agent-memory-source"><Mark id="archie" size={18} /><b>{SOURCE[m.source]}</b>{m.note && <span className="tag">{m.note}</span>}</p>
      {m.mem.steps.length > 0 && (
        <div className="hl-arail" data-testid="agent-memory-rail">{m.mem.steps.map((x) => <span key={x.no} className={`hl-arail-step${x.proven ? '' : ' miss'}`} title={x.name} aria-label={`Step ${x.no}, ${x.name}, ${x.proven ? 'proven' : 'not proven'}`}>{x.no}{x.proven && <i className="hl-asq ok" />}</span>)}</div>
      )}
      {ticks.length > 0 && (
        <div className="line" role="group" aria-label={`${ticks.length} decisions`} style={{ ['--rows' as string]: rows }}>
          <i className="axis" />
          {ticks.map((k, i) => (
            <button key={i} type="button" className={`tick ${k.tone}`} style={{ left: `${k.x * 100}%`, ['--row' as string]: k.row }} aria-pressed={pick === i} aria-label={k.line} title={k.line} data-testid="agent-memory-tick" onClick={() => setPick(pick === i ? null : i)}>{k.who}</button>
          ))}
          <span className="d from">{shortDay(from)}</span>
          <span className="d to">{shortDay(to)}</span>
        </div>
      )}
      {t && (
        <p className="said" data-testid="agent-memory-line">
          <i className={`hl-asq ${t.tone === 'ink' ? 'none' : t.tone}`} />{t.line}
          {t.comeback && <button type="button" className="hl-link" onClick={() => onOpenItem(t.comeback!, unitId)}>Open {t.comeback}</button>}
        </p>
      )}
    </div>
  );
}

type Box = { key: string; hop?: Hop; you?: true };
const FIXED: AgentId[] = ['janus', 'portia', 'carter', 'belle'];
const RAN = { forge: 'Forge function', worker: 'Cloudflare Worker', validator: 'Jira workflow validator' } as const;
const MARK_WORD = { green: 'Green', suspicious: 'Suspicious', refused: 'Refused', ok: 'Met' } as const;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One box per hand, in the order they worked: an agent's latest hop, or a person's, then the decider. */
function boxesOf(hops: Hop[]): Box[] {
  const last = new Map<string, Hop>();
  for (const h of hops) last.set(h.agent === 'person' ? `person:${h.by ?? ''}` : h.agent, h);
  return [...[...last.entries()].sort((a, b) => (a[1].at < b[1].at ? -1 : a[1].at > b[1].at ? 1 : 0)).map(([key, hop]) => ({ key, hop })), { key: 'you', you: true }];
}
const personName = (h: Hop) => (h.by ?? '').split(', ');

function Photo({ k, hint, n, named, big, sel, onPick, testid }: { k: string; hint?: string; n: number; named?: boolean; big?: boolean; sel?: boolean; onPick?: () => void; testid?: string }) {
  const { url } = usePhotoUrl(k, hint);
  const img = url ? <img src={url} alt={big ? `Frame ${n} of the video` : ''} /> : <span className="hl-aph-wait" />;
  if (big || !onPick) return <span className={`hl-aph${named ? ' named' : ''}${big ? ' big' : ''}`} role={big ? undefined : 'img'} aria-label={big ? undefined : `Frame ${n}${named ? ', a reason names it' : ''}`} data-testid={testid}>{img}{named && <span className="no">{n}</span>}</span>;
  return <button type="button" className={`hl-aph${sel ? ' sel' : ''}`} aria-label={`Frame ${n}`} aria-pressed={sel} onClick={onPick} data-testid={testid}>{img}</button>;
}

/** The big frame's stamp: "Step 5, frame 6". */
function BigFrame({ k, hint, n, seq }: { k: string; hint?: string; n: number; seq?: number }) {
  return (
    <figure className="hl-abig">
      <Photo k={k} hint={hint} n={n} big />
      <figcaption className="hl-stamp">{seq ? `Step ${seq}, frame ${n}` : `Frame ${n}`}</figcaption>
    </figure>
  );
}

const Said = ({ text }: { text: string }) => <p className="hl-asaid" data-testid="agent-said"><Glyph g="speech" /><span>"{text}"</span></p>;

function Started({ h, hops }: { h: Hop; hops: Hop[] }) {
  const s = h.started;
  if (!s) return null;
  let v: ReactNode;
  if (s.kind === 'agent' && s.agent) {
    const ev = s.agent === 'carter' ? hops.find((x) => x.agent === 'carter')?.started?.ref : undefined;
    v = <><span className="name"><Mark id={s.agent} size={18} /><b>{AGENTS[s.agent].name}</b><span className="tag">{AGENTS[s.agent].tag}</span></span>{ev && <p className="mono">{ev}</p>}</>;
  } else if (s.kind === 'webtrigger') v = <span className="name"><Mark id="hermes" size={18} /><b>Hermes</b><span className="tag">WhatsApp</span></span>;
  else if (s.kind === 'trigger') v = <><p>A Jira event</p>{s.ref && <p className="mono">{s.ref}</p>}</>;
  else v = <p>{{ tap: "A person's tap", schedule: 'The daily schedule', transition: "Jira's Done transition", panel: 'Done in the panel' }[s.kind as 'tap'] ?? ''}</p>;
  return <div className="from" data-testid="agent-wire-started"><span className="lab">Started by</span>{v}</div>;
}

/** The wiring view of one hop: In, the box that ran it, Out. */
function Wiring({ h, card, hops }: { h: Hop; card: Card; hops: Hop[] }) {
  const id = h.agent === 'person' ? null : h.agent;
  const named = new Set((h.out?.reasons ?? []).flatMap((r) => (r.frame ? [r.frame] : [])));
  const hint = card.evidence;
  const sender = h.agent === 'person' && card.frames.length > 0;
  const model = modelWords(h.model) ?? (id && FIXED.includes(id) ? 'none, fixed rules' : undefined);
  const inside = (
    <>
      {!!h.in?.frames?.length && <div className="hl-athumbs three">{h.in.frames.map((k, i) => <Photo key={k} k={k} hint={hint} n={i + 1} named={named.has(i + 1)} testid={`agent-wire-frame-${i + 1}`} />)}</div>}
      {h.in?.said && <Said text={h.in.said} />}
      {!!h.in?.steps?.length && (
        <div className="hl-arail">{h.in.steps.map((x) => <span key={x.no} className={`hl-arail-step${x.proven ? '' : ' miss'}`} aria-label={`Step ${x.no}, ${x.proven ? 'proven' : 'unproven'}`}>{x.no}{x.proven && <i className="hl-asq ok" />}</span>)}</div>
      )}
      {(h.in?.step || h.in?.procedure) && <p className="mono">{[h.in.step, h.in.limit, h.in.procedure].filter(Boolean).join(', ')}</p>}
      {h.in?.params && <p className="mono">{h.in.params}</p>}
    </>
  );
  const hasIn = !!(h.in && (h.in.frames?.length || h.in.said || h.in.steps?.length || h.in.step || h.in.procedure || h.in.params));
  const tally = h.agent === 'tally';
  return (
    <div className="hl-awire" role="region" aria-label={`How ${id ? AGENTS[id].name : personName(h)[0]} ran`} data-testid="agent-wire">
      {hasIn && !tally && <><div className="col col-in" data-testid="agent-wire-in"><span className="lab">In</span>{inside}</div><i className="seg" /></>}
      <div className="col col-unit">
        <span className="name">{id ? <Mark id={id} /> : <Glyph g="person" />}<b>{id ? AGENTS[id].name : personName(h)[0]}</b><span className="tag">{id ? AGENTS[id].tag : personName(h)[1]}</span></span>
        {tally ? <p className="is">{AGENTS.tally.is}</p> : <Started h={h} hops={hops} />}
        {!tally && h.ranOn && <div data-testid="agent-wire-ran"><span className="lab">Ran on</span><p>{RAN[h.ranOn]}</p></div>}
        {!tally && model && <div data-testid="agent-wire-model"><span className="lab">Model</span><p>{model}</p></div>}
        {!tally && h.ms !== undefined && <div data-testid="agent-wire-took"><span className="lab">Took</span><p className="dim"><i /><span className="mono">{tookWords(h.ms)}</span><i /></p></div>}
        {id && <div className="never" data-testid="agent-wire-never"><span className="lab">May never</span><p>{AGENTS[id].never}</p></div>}
      </div>
      {!tally && (h.out || sender) && (
        <>
          <i className="seg" />
          <div className="col col-out" data-testid="agent-wire-out">
            <span className="lab">Out</span>
            {sender && <><div className="hl-athumbs three">{card.frames.map((k, i) => <Photo key={k} k={k} hint={hint} n={i + 1} />)}</div>{card.transcript && <Said text={card.transcript} />}</>}
            {h.out?.mark && (h.agent === 'iris' || h.agent === 'janus') && <p className="verdict"><i className={`hl-asq ${h.out.mark === 'refused' ? 'open' : `out ${h.out.mark}`}`} />{MARK_WORD[h.out.mark]}</p>}
            {h.out?.text && <p>{h.out.text}</p>}
            {(h.out?.reasons ?? []).map((r, i) => <p key={i} className="rs">{r.frame ? <span className="fn">{r.frame}</span> : <span className="fn none" />}<span>{r.text}</span></p>)}
          </div>
        </>
      )}
    </div>
  );
}

export default function AgentCard({ issueKey, onBack, onOpenItem, foot, demo }: { issueKey: string; onBack: () => void; onOpenItem: (issueKey: string, unitId: string) => void; foot?: ReactNode; demo: boolean }) {
  const [card, setCard] = useState<Card | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [frame, setFrame] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string; retry?: () => void } | null>(null);
  const [memory, setMemory] = useState<Memory | null>(null);
  const top = useRef<HTMLButtonElement>(null);
  const load = async () => {
    // The memory is a second, optional read beside the card: no box when it is refused or fails.
    const [r, m] = await Promise.all([call<Card>('getAgentCard', { issueKey }), call<{ source: Memory['source']; lines: string[]; note?: string }>('graphMemory', { issueKey })]);
    if (r.ok) {
      setCard(r.data);
      setErr(null);
    } else setErr(r.error.message);
    setMemory(m.ok ? { source: m.data.source, ...(m.data.note ? { note: m.data.note } : {}), mem: parseItemText(m.data.lines.join('\n')) } : null);
  };
  useEffect(() => {
    void load();
    top.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueKey]);
  // Escape closes the wiring view (focus back on its box), then the card.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      if (open) closeWire();
      else if (more || rejecting) closeMore(false);
      else onBack();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });
  // Visit or reject: focus moves into the choices (or the reasons) when they open; Escape or Cancel closes them and
  // focus goes back to the link that opened them.
  const moreLink = useRef<HTMLButtonElement>(null);
  const moreBox = useRef<HTMLDivElement>(null);
  const rejectBox = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (more || rejecting) (rejecting ? rejectBox : moreBox).current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [more, rejecting]);
  /** clear: Cancel throws the typed reason away; Escape keeps it for the next open. */
  const closeMore = (clear = true) => {
    setMore(false);
    setRejecting(false);
    if (clear) {
      setReason('');
      setNote('');
    }
    setTimeout(() => moreLink.current?.focus(), 0);
  };
  const closeWire = () => {
    const k = open;
    setOpen(null);
    setTimeout(() => document.querySelector<HTMLElement>(`[data-box="${k}"]`)?.focus(), 0);
  };
  if (err && !card) return <div className="hl-acard-err"><ErrorMsg message={err} /><button type="button" className="hl-btn" onClick={() => void load()}>Try again</button><button type="button" className="hl-link" onClick={onBack}>Tower</button></div>;
  if (!card) return <div className="hl-asheet-wait" role="status">Reading the job card.</div>;

  const boxes = boxesOf(card.hops);
  const seq = card.step?.seq;
  const sel = frame ?? card.frames.length;
  const irisAt = boxes.findIndex((b) => b.hop?.agent === 'iris' && b.hop.in?.frames?.length);
  const fresh = !reduced() && card.hops.length > 0 && Date.now() - Date.parse(card.hops[card.hops.length - 1].at) < 120_000;
  // No photo to show: the stage opens on the first stamp's wiring, so it is never empty (shot 08).
  const cur = open ?? (card.frames.length ? null : boxes.find((b) => b.hop)?.key ?? null);
  const wire = cur ? boxes.find((b) => b.key === cur)?.hop : undefined;

  const act = async (name: string, payload: object, done: string) => {
    setBusy(true);
    setMsg(null);
    const r = await call<unknown>(name, { issueKey, ...payload });
    setBusy(false);
    if (!r.ok) {
      // The demo: the real duty refusal first, then a labelled way to continue as one person (as the item panel offers).
      const demo = (r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride;
      setMsg({ kind: 'error', text: r.error.message, ...(demo ? { retry: () => void act(name, { ...payload, demoOverride: true }, done) } : {}) });
      return;
    }
    setMsg({ kind: 'success', text: done });
    setMore(false);
    setRejecting(false);
    await load();
  };
  const notYet = rejectWhy(reason, note);
  const approve = card.action.resolver === 'witnessStage' && seq;

  return (
    <>
      <div className={`st${cur && !open ? ' auto' : ''}`}>
        <div className="top">
          <button ref={top} type="button" className="hl-link" data-testid={open ? 'agent-wire-close' : 'agent-card-back'} onClick={open ? closeWire : onBack}>{open ? 'Close' : 'Tower'}</button>
          <span className="mono">{card.issueKey}</span>
        </div>
        {cur === 'memory' && memory ? <MemoryView m={memory} unitId={card.unitId} onOpenItem={onOpenItem} /> : wire ? <Wiring h={wire} card={card} hops={card.hops} /> : (
          <div className="view">
            {card.frames.length > 0 ? <BigFrame k={card.frames[sel - 1]} hint={card.evidence} n={sel} seq={seq} /> : <div className="hl-abig none" />}
            <div className="side">
              {card.frames.length > 0 && <div className="hl-athumbs" data-testid="agent-frames">{card.frames.map((k, i) => <Photo key={k} k={k} hint={card.evidence} n={i + 1} sel={sel === i + 1} onPick={() => setFrame(i + 1)} testid={`agent-frames-${i + 1}`} />)}</div>}
              {card.transcript && <Said text={card.transcript} />}
            </div>
          </div>
        )}
        <div className={`hl-astamps${fresh ? ' fresh' : ''}`} role="group" aria-label="Who handled this, in order" data-testid="agent-stamps">
          {memory && (
            <span className="hl-acontents">
              <button type="button" className="box mem" data-box="memory" aria-pressed={cur === 'memory'} aria-label={`Memory from ${SOURCE[memory.source]}: ${memory.mem.decisions.length} decisions`} data-testid="agent-stamp-memory" onClick={() => (open === 'memory' ? closeWire() : setOpen('memory'))}>
                <Mark id="archie" /><b>Memory</b><span className="tag">{SOURCE[memory.source]}</span><span className="mono">{memory.mem.decisions.length} decisions</span>
              </button>
              <i className="seg" />
            </span>
          )}
          {boxes.map((b, i) => {
            const seg = i ? <i className={`seg${i <= irisAt ? ' heavy' : ''}`} /> : null;
            const style = { ['--i' as string]: i };
            if (b.you) {
              const d = card.decider;
              return <span key="you" className="hl-acontents">{seg}<div className={`box you${d.decided ? ` ${d.decided}` : ''}`} style={style} data-testid="agent-stamp-you"><Glyph g="person" /><b>{d.name}</b><span className="tag">{d.role}</span><span className="mono"><i className={`hl-asq ${d.decided === 'approved' ? 'ok' : d.decided === 'rejected' ? 'open' : 'none'}`} />{d.at ? clockTime(d.at) : ''}</span></div></span>;
            }
            const h = b.hop!;
            const person = h.agent === 'person';
            const [name, role] = person ? personName(h) : [AGENTS[h.agent as AgentId].name, AGENTS[h.agent as AgentId].tag];
            return (
              <span key={b.key} className="hl-acontents">
                {seg}
                <button type="button" className="box" style={style} data-box={b.key} aria-pressed={cur === b.key} aria-label={`${person ? `${name}, ${role}` : said(h.agent as AgentId)}, ${clockTime(h.at)}`}
                  data-testid={person ? 'agent-stamp-person' : `agent-stamp-${h.agent}`} onClick={() => (open === b.key ? closeWire() : setOpen(b.key))}>
                  {person ? <Glyph g="person" /> : <Mark id={h.agent as AgentId} />}<b>{name}</b><span className="tag">{role}</span>
                  <span className="mono">{h.agent === 'iris' && (h.out?.mark === 'green' || h.out?.mark === 'suspicious') && <i className={`hl-asq out ${h.out.mark}`} />}{h.agent === 'janus' && h.out?.mark === 'refused' && <i className="hl-asq open" />}{clockTime(h.at)}</span>
                </button>
              </span>
            );
          })}
        </div>
      </div>
      <aside className="tb" aria-label="Decision">
        <h1 className="hl-sentence" data-testid="agent-card-sentence">{card.sentence}</h1>
        {approve ? (
          <>
            {!rejecting && <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="decide-witness" onClick={() => void act('witnessStage', { seq, decision: 'witnessed' }, `Step ${seq} approved.`)}>{card.action.label}</button>}
            {!more && !rejecting && <button ref={moreLink} type="button" className="hl-link" data-testid="agent-more" aria-expanded={false} onClick={() => setMore(true)}>Visit or reject</button>}
            {more && !rejecting && (
              <div ref={moreBox} className="hl-amore" role="group" aria-label="Visit or reject">
                <button type="button" className="hl-btn" disabled={busy} data-testid="decide-visit" onClick={() => void act('inspectVisit', { seq }, `You visit step ${seq} within 24 hours.`)}>Visit within 24 hours</button>
                <button type="button" className="hl-btn" disabled={busy} data-testid="decide-reject" onClick={() => setRejecting(true)}>Reject</button>
              </div>
            )}
            {rejecting && (
              <form ref={rejectBox} className="hl-decide-reject" data-testid="decide-reject-form" onSubmit={(e) => { e.preventDefault(); if (!notYet && !busy) void act('witnessStage', { seq, decision: 'rejected', reason: reason === 'Other' ? note.trim() : note.trim() ? `${reason}. ${note.trim()}` : reason }, `Step ${seq} rejected.`); }}>
                <fieldset>
                  <legend>Reject: why?</legend>
                  {REJECT_REASONS.map((r, i) => <label key={r} className="hl-decide-reason"><input type="radio" name="agent-reason" value={r} checked={reason === r} onChange={() => setReason(r)} data-testid={`decide-reject-reason-${i}`} /><span>{r}</span></label>)}
                </fieldset>
                <label className="hl-decide-notelabel" htmlFor="agent-note">Note{reason === 'Other' ? '' : ' (optional)'}</label>
                <textarea id="agent-note" className="hl-textarea" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="decide-reject-note" />
                <div className="hl-decide-actions">
                  <button type="submit" className="hl-btn primary" data-variant="primary" aria-disabled={notYet || busy ? true : undefined} data-testid="decide-reject-send">Reject</button>
                  <button type="button" className="hl-btn subtle" onClick={() => closeMore()}>Cancel</button>
                  {notYet && <span className="hl-decide-why">{notYet}</span>}
                </div>
              </form>
            )}
          </>
        ) : (
          <button type="button" className="hl-btn primary" data-variant="primary" data-testid="agent-open-item" onClick={() => onOpenItem(card.issueKey, card.unitId)}>{card.action.label}</button>
        )}
        {msg && (
          <div className={`hl-msg ${msg.kind}`} role="status">
            {msg.text}
            {msg.retry && <div className="hl-msg-override"><button type="button" className="hl-btn" data-testid="demo-override" disabled={busy} onClick={msg.retry}>Continue as the site engineer (you hold both roles)</button><div className="hl-msg-note">Logged as a one-person override. With one-person mode off this needs a different person.</div></div>}
          </div>
        )}
        {foot ?? <footer className="hl-sheet-foot"><span>Unit {unitNo(card.unitId)}</span></footer>}
      </aside>
    </>
  );
}
