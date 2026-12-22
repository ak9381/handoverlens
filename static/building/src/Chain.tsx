import { Suspense, createContext, lazy, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { GateResult, Result, Role, Missing, CauseClass } from '@app/core/types';
import { CAUSE_CLASSES, DISCIPLINES, ROLES } from '@app/core/types';
import { lookDiscipline, lookRegion, lookTradeWords, type Region } from '@app/core/look';
import { dueWords, fmtDate } from '@app/core/rera';
import { holdBefore, laneReason } from '@app/core/gate';
import { SeverityPick } from './Severity';
import { suggestsQuickFix } from '@app/core/severity';
import { LedgerLine } from './Ledger';
import { statusBucket } from '@app/core/state';
import { formatLimit, readingWords } from '@app/core/limit';
import { claimLabels, numbersOnlyRedo } from '@app/core/claim';
import { money } from '@app/core/bill';
import { crewLine, proofFacts } from '@app/core/proof';
import { measuresQty } from '@app/core/boq';
import type { SnagChain } from '@app/service/service';
import { askAgent, call, isForge, legalPart, openAgentTab, openItem } from './api';
import type { Finding, FlagView } from '@app/core/legalTypes';
import LegalLine from './LegalLine';
import { AckFlag } from './Rates';

/** getIssuePanel's legal part: each step's findings by seq, and the open flags on the item's procedure. */
type PanelLegal = { steps: Record<number, Finding[]>; flags: FlagView[] };
import { preparePhoto } from './photo';
import { NextStep, RestToggle, keepRest, restWasOpen } from './NextStep';
import { ErrorMsg, HoldTag, Skeleton, StageLozenge, StateLozenge, Stepper, WhyDisabled, waitingFixture, type WaitingFor } from './ui';
import { clockTime, dayTime, shortTime, zoneOf } from './clock';
import { previewNow } from './previewClock';
import { DemoPill, ROLE_LABEL, actAs, useDemoRole } from './DemoPill';
import { DoorField, useDoorCode } from './DoorField';
import { StepMoney, useCrewMoney } from './CrewMoney';
import { MoneyRow, SeeOnTower } from './viz';
import WallSection from './WallSection';
import PlanRail from './PlanRail';
import ContractorActions from './ContractorActions';
import VisitClock from './VisitClock';
import { illustrationUrl, isSeedPhoto, seedSampleUrl } from '@app/seed/illustrations';
import { PlanThumb, pinOnImage } from './PlanImage';
import { cardFor, useScorecards } from './Scorecards';
import { Icon } from './icons';
import { Mark } from './agentMarks';
import { CheckVideo, FrameStrip, RecordVideo, panelVideo } from './Inspection';
const ItemFixerJob = lazy(() => import('./ItemFixerJob'));
import { markLine, rejectReason } from '@app/core/inspection';
import { provenTitle, signedLine, tidyName } from './words';
// The room scan sits in the fold: its code arrives beside the panel's, not inside it (the panel chunk's size budget).
// Once the chunk is in, render it directly: lazy() suspends for a tick on every first mount and the fold below it jumps.
let RoomScanReady: typeof import('./RoomScan').default | null = null;
const loadRoomScan = () => import('./RoomScan').then((m) => { RoomScanReady = m.default; return m; });
const RoomScanLazy = lazy(loadRoomScan);
void loadRoomScan();
import { TrailBlock, hasThreadRequest, takeThreadRequest } from './Trail';
import { itemThread } from '@app/core/thread';
import { isHazard } from '@app/core/hazard';
import { ReplayButton } from './Replay';
import MaterialsCard from './MaterialsCard';
import WhoCanFix, { offerRing } from './WhoCanFix';
import type { JobOfferRow } from '@app/service/fixers';
import AskWalk from './AskWalk';
import ResidentBriefCard, { preloadBrief } from './ResidentBrief';
import Decide, { ReadingBar, REJECT_REASONS, rejectWhy, type DecideProps } from './Decide';
import type { NearbyContractor } from '@app/core/nearby';
import { findWorkOrder, TRADE_NAMES } from '@app/core/scope';
import { FieldFixes, RecheckCard } from './Recheck';
import { ClipPlay, Ringed } from './Clip';
import type { Spot } from './spot';
import { ItemBeforeAfter } from './BeforeAfter';
import { DamageCard, DamageLinks } from './Damage';
import { DisputeDecide, DisputeLine } from './Dispute';

/** The property's time zone (from the rules), so every clock time on the punch item is site time. */
const ZoneCtx = createContext<string | undefined>(undefined);

/** What sits under "More": everything that isn't the next action. */
type Section = 'cause' | 'plan' | 'history';
// The one trade name per discipline, shared with the server (HVAC, never Mechanical).
const TRADE = TRADE_NAMES;

function Cite({ m }: { m?: Missing['citation'] }) {
  if (!m) return null;
  const text = `${(m.pageTitle.replace('DemoDev ', '').match(/^[A-Z]{2}-[A-Z]{2}-\d+/) ?? [m.pageTitle])[0]}, step ${m.stepNo}`;
  return m.url ? (
    <a className="hl-cite-tag" href={m.url} target="_blank" rel="noreferrer">
      <Icon name="doc" size={12} />
      {text}
    </a>
  ) : (
    <span className="hl-cite-tag" title="The procedure page is not linked: Confluence is not connected on this site, so SmartSnagFix uses its own copy.">
      <Icon name="doc" size={12} />
      {text}, not linked
    </span>
  );
}

/**
 * A stored photo, or for seeded demo evidence a drawn illustration labelled as one (never passed off as a photo).
 * hint is the step name or defect text that picks the drawing.
 */
function PhotoThumb({ photoKey, hint, big, mini, tile, spot, region }: { photoKey?: string; hint?: string; big?: boolean; mini?: boolean; tile?: boolean; /** Where the person pointed on this photo: the ring is drawn there. */ spot?: Spot; /** The photo read's checked outline (lookRegion). */ region?: Region }) {
  // undefined while it loads; null when the store has no picture for the key (or the read failed).
  const [src, setSrc] = useState<string | null | undefined>();
  useEffect(() => {
    setSrc(undefined);
    if (!photoKey || isSeedPhoto(photoKey)) return;
    call<{ dataUrl?: string }>('getPhoto', { photoKey }).then((r) => setSrc(r.ok && r.data.dataUrl ? r.data.dataUrl : null));
  }, [photoKey]);
  const size = big ? ' big' : mini ? ' mini' : tile ? ' tile' : '';
  const cls = `hl-photo${size}`;
  // No picture: say so plainly, with the camera mark, never a grey box of dots that reads as broken.
  const none = <span className={`${cls} hl-photo-none`} data-testid="no-photo"><Icon name="camera" size={mini ? 12 : 16} /><span>No photo attached</span></span>;
  if (!photoKey) return none;
  if (isSeedPhoto(photoKey)) {
    // Demo evidence: its photo where we have one, else the drawing (which carries its own "Illustration" label).
    // The item's own photo set rides in the key; an item without one shows drawings.
    const sample = seedSampleUrl(photoKey, hint);
    return (
      <span className={`hl-illus${size}${sample ? ' ai' : ''}`} data-testid="illustration">
        <Ringed spot={sample ? spot : undefined} region={sample ? region : undefined}><img className={cls} src={sample ?? illustrationUrl(hint)} alt={`${sample ? 'Photo' : 'Drawing'}${hint ? `: ${hint}` : ''}`} /></Ringed>
      </span>
    );
  }
  if (src) return <Ringed spot={spot} region={region}><img className={cls} src={src} alt="Step evidence" /></Ringed>;
  if (src === null) return none;
  return <span className={`${cls} hl-photo-wait`} role="img" aria-label="Loading photo" />;
}

/** Seeded demo evidence with no sample photo: it shows as a drawing. */
const isDrawn = (photoKey?: string, hint?: string) => isSeedPhoto(photoKey) && !seedSampleUrl(photoKey, hint);

type Who = 'contractor' | 'QA' | 'approver' | string;
type GateGo = { label: string; to: Section | 'step' | 'claim' | 'crew' };

/**
 * What the gate box asks of the person looking at it: one verb when it's their turn, otherwise who it's waiting on.
 * The site engineer's sign-off button lives here too, so there is one close control, not two.
 */
function gateFor(data: SnagChain, role: Role | undefined) {
  const { gate, waitingOn, stages, snag } = data;
  const first = gate.missing[0];
  const who: Who = waitingOn.replace(/:.*/, '');
  const rest = waitingOn.includes(':') ? waitingOn.replace(/^[^:]*:\s*/, '').replace(/;.*/, '') : '';
  const whoName = who === 'contractor' ? data.workorder?.contractorName ?? 'the contractor' : who === 'QA' ? 'the site engineer' : who === 'approver' ? 'the approver' : who;
  const claimSeq = first?.code === 'CLAIM_NOT_REVIEWED' ? first.seq : undefined;
  const openSeq = stages.find((s) => s.status === 'open' || s.status === 'rejected')?.seq;
  const witnessSeq = stages.find((s) => s.status === 'witness_pending')?.seq;
  const crewSeq = first?.code === 'HEADCOUNT_PENDING' ? first.seq : stages.find((s) => s.status === 'headcount_pending')?.seq;
  let what = rest;
  if (!gate.allowed && first) {
    if (claimSeq) what = `check the claim on step ${claimSeq}`;
    else if (first.code === 'HEADCOUNT_PENDING' && first.seq) what = `confirm the crew on step ${first.seq}`;
    // The step's name is the stage title right below the band: the band says the number only.
    else if (first.seq && first.stepId !== 'QUICK#1') what = `step ${first.seq}`;
    else if (first.code === 'RCA_NOT_CONFIRMED') what = /no root cause/.test(first.why) ? 'record the cause' : 'confirm the cause';
    else if (first.code === 'PLAN_NOT_APPROVED') what = 'approve the fix plan';
  }
  // Triage first, and a cause the contractor has not recorded while the server names someone else's turn (a comeback
  // waiting on its fix plan): the band says the server's words, never a step that belongs to a later turn.
  if (rest && (snag.triage === 'pending' || (who !== 'contractor' && first?.code === 'RCA_NOT_CONFIRMED' && /no root cause/.test(first.why)))) what = rest;
  let go: GateGo | undefined;
  if (role === 'contractor' && who === 'contractor') {
    if (openSeq && snag.lane !== 'quick') go = { label: `Record step ${openSeq}`, to: 'step' };
    else if (snag.state === 'raised' && data.plan) go = { label: 'Record the cause', to: 'cause' };
  }
  if ((role === 'qa' || role === 'approver') && claimSeq) go = { label: `Check the claim on step ${claimSeq}`, to: 'claim' };
  else if (role === 'qa' && snag.state === 'raised' && data.plan) go = { label: 'Record the cause', to: 'cause' };
  else if (role === 'approver' && snag.state === 'rca_recorded') go = { label: 'Check the cause', to: 'cause' };
  else if (role === 'approver' && snag.state === 'rca_confirmed' && data.plan?.status === 'proposed') go = { label: 'Review the fix plan', to: 'plan' };
  if (role === 'qa' && crewSeq && !claimSeq) go = { label: `Confirm the crew on step ${crewSeq}`, to: 'crew' };
  if (role === 'qa' && witnessSeq && stages.find((s) => s.seq === witnessSeq)?.record?.inspection?.frames?.length) go = { label: `Check step ${witnessSeq}`, to: 'step' };
  if (role === 'contractor' && witnessSeq && !stages.find((s) => s.seq === witnessSeq)?.record?.inspection?.frames?.length) go = { label: `Record the video of step ${witnessSeq}`, to: 'step' };
  // With a button, the Next line and its citation name the button's own step, never an earlier one someone else owes.
  const goSeq = !go || claimSeq ? undefined : go.to === 'crew' ? crewSeq : go.to === 'step' ? (witnessSeq && /video|Check step/.test(go.label) ? witnessSeq : openSeq) : undefined;
  const goStep = goSeq !== undefined ? stages.find((s) => s.seq === goSeq) : undefined;
  const goName = goStep?.step?.name && goStep.stepId !== 'QUICK#1' ? goStep.step.name.toLowerCase() : '';
  // Your turn: the button says what. Someone else's turn: say who, in words.
  const mine = role && ({ contractor: 'contractor', qa: 'QA', approver: 'approver', vp: 'VP' } as Record<Role, Who>)[role] === who;
  const next = go ? (goName ? `Next: ${goName}` : '') : mine ? (what ? `Next: ${what}` : '') : what ? `Waiting on ${whoName}: ${what}` : `Waiting on ${whoName}`;
  const goCite = goSeq !== undefined ? gate.missing.find((m) => m.seq === goSeq && m.citation)?.citation : undefined;
  return { go, next, cite: !gate.allowed ? goCite ?? (goSeq === undefined ? first?.citation : undefined) : undefined };
}

/**
 * What the signer reads before signing: one line of facts from the chain (photos, witnessed hold points,
 * confirmed crews, the procedure, and that the signer recorded none of the steps when that is true).
 */
function ProofStrip({ data }: { data: SnagChain }) {
  const f = proofFacts(data.stages, data.viewer?.actorId);
  const facts = [
    `${f.photos} of ${f.steps} step photos`,
    f.witnessed > 0 && `${f.witnessed} video ${f.witnessed === 1 ? 'check' : 'checks'} approved`,
    f.crewConfirmed > 0 && `crew confirmed on ${f.crewConfirmed} ${f.crewConfirmed === 1 ? 'step' : 'steps'}`,
    data.procedure && `procedure ${data.procedure.procedureId}`,
    f.signerRecordedNone && 'you recorded none of them',
  ].filter(Boolean) as string[];
  return (
    <ul className="hl-proofstrip" data-testid="proof-strip" aria-label="What this repair proves">
      {facts.map((t) => <li key={t}>{t[0].toUpperCase() + t.slice(1)}</li>)}
    </ul>
  );
}

/** One unmet rule of the gate, who has to act on it, and the procedure step it comes from. */
type GateRule = { text: string; who: string; cite?: Missing['citation'] };
const sentence = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}`;

/**
 * The refusal's list: one row per rule the close broke, each naming who acts and citing its procedure step. Counted
 * from the gate's own missing list, so it can never say more than the gate does.
 */
function gateRules(data: SnagChain, railed: boolean): GateRule[] {
  const { gate, workorder } = data;
  // No work order yet: nobody can record a step until QA assigns a contractor, so the refusal names that.
  const contractor = workorder?.contractorName ?? 'The site engineer assigns a contractor';
  // One row per step, in step order, with the first citation the gate gives for that step.
  const bySeq = (codes: Missing['code'][]) => {
    const rows = new Map<number | string, Missing['citation']>();
    for (const m of gate.missing) if (codes.includes(m.code) && (m.seq || m.stepId)) { const k = m.seq ?? m.stepId!; if (!rows.has(k) || (!rows.get(k) && m.citation)) rows.set(k, m.citation); }
    return [...rows];
  };
  const rows: GateRule[] = [];
  const known: Missing['code'][] = ['STEP_NOT_RECORDED', 'PHOTO_MISSING', 'CLAIM_NOT_REVIEWED', 'WITNESS_PENDING', 'HEADCOUNT_PENDING'];
  for (const m of gate.missing) {
    if (known.includes(m.code)) continue;
    const who = m.code === 'PLAN_NOT_APPROVED' ? 'Approver' : m.code === 'RCA_NOT_CONFIRMED' ? (/no root cause/.test(m.why) ? contractor : 'QA') : m.code === 'SIGNER_CONFLICT' || /_CONFLICT$/.test(m.code) ? 'A different person' : contractor;
    rows.push({ text: sentence(m.seq ? `Step ${m.seq}: ${m.why}` : m.why), who, cite: m.citation });
  }
  // With the step rail on screen, the missing photos are its empty frames and one line under it, not a row each.
  if (!railed) for (const [seq, cite] of bySeq(['STEP_NOT_RECORDED', 'PHOTO_MISSING'])) rows.push({ text: `Step ${seq} needs a photo.`, who: contractor, cite });
  for (const [seq, cite] of bySeq(['WITNESS_PENDING'])) rows.push({ text: `Step ${seq} waits on its video check.`, who: 'Site engineer', cite });
  for (const [seq, cite] of bySeq(['HEADCOUNT_PENDING'])) rows.push({ text: `Step ${seq} waits on a crew count.`, who: 'Site engineer', cite });
  for (const [seq, cite] of bySeq(['CLAIM_NOT_REVIEWED'])) rows.push({ text: `Step ${seq} waits on a claim check.`, who: 'Site engineer or approver', cite });
  if (!gate.missing.some((m) => m.code === 'SIGNER_CONFLICT')) rows.push({ text: 'Sign-off by someone who recorded no step.', who: 'Site engineer' });
  return rows;
}

/** The steps with no photo yet, by the gate's own missing list, in step order. */
const photoSeqs = (gate: SnagChain['gate']) => [...new Set(gate.missing.filter((m) => (m.code === 'STEP_NOT_RECORDED' || m.code === 'PHOTO_MISSING') && typeof m.seq === 'number').map((m) => m.seq as number))].sort((a, b) => a - b);

/** "Steps 3 to 8", "Step 5", "Steps 3, 5 and 7": the step numbers as words. */
function stepsWords(seqs: number[]): string {
  if (seqs.length === 1) return `Step ${seqs[0]}`;
  const last = seqs[seqs.length - 1];
  const run = seqs.every((n, i) => i === 0 || n === seqs[i - 1] + 1);
  return run ? `Steps ${seqs[0]} to ${last}` : `Steps ${seqs.slice(0, -1).join(', ')} and ${last}`;
}

/**
 * Every step as a small frame: a step with its photo shows it, a step the gate still needs a photo for is an empty
 * outlined frame. One line under it names the steps and who owes the photos. Nothing when no photo is missing.
 */
function GateRail({ data, refused, closed, closing }: { data: SnagChain; refused?: boolean; closed?: boolean; closing?: boolean }) {
  const missing = closed ? [] : photoSeqs(data.gate);
  if (!missing.length && !closed) return null;
  const who = data.workorder?.contractorName ?? 'the contractor';
  // Refused: the empty cells stamp red one after another. Closed: a line runs through every cell (drawn only when
  // signed on screen). Each is the end state at once with reduced motion (styles/wall.css).
  const motion = refused ? ' hl-rail--refused' : closed ? ` hl-rail--closed${closing ? ' hl-rail--closing' : ''}` : '';
  return (
    <div className={`hl-gate-rail${motion}`} data-testid="gate-rail">
      <ol className="hl-gate-frames" aria-hidden="true">
        {data.stages.map((s) => {
          const key = !missing.includes(s.seq) ? s.record?.photoKey : undefined;
          const at = missing.indexOf(s.seq);
          return (
            <li key={s.seq} className={key ? 'has' : at >= 0 ? 'missing' : ''} data-stamp={refused && at >= 0 ? 'refused' : undefined} style={refused && at >= 0 ? ({ '--i': at } as React.CSSProperties) : undefined}>
              {key ? <PhotoThumb photoKey={key} hint={s.step?.name} tile /> : <span>{s.seq}</span>}
            </li>
          );
        })}
      </ol>
      {/* Refused, the headline says it and the red cells show it: this line stays for screen readers only. */}
      {!closed && <p className={refused ? 'hl-gate-photos hl-sr' : 'hl-gate-photos'} data-sr={refused || undefined} data-testid="gate-photos">{stepsWords(missing)} {missing.length === 1 ? 'needs' : 'need'} a photo from {who}.</p>}
      {closed && <p className="hl-sr" data-sr>Every step is proven.</p>}
    </div>
  );
}

/**
 * The band: the top block of the job card. Its first line is the head (hold tag, status and due chips), then the gate
 * sentence, who it waits on with the citation, the one action, and last the caps that sit on the rail. `refused` is
 * the moment after a close was tried and refused: the band lists each unmet rule and who acts on it.
 */
function GateBox({ data, role, busy, onGo, onAsk, onSign, onRefused, refused, closed, closing, head, children, carded, cardKind }: { closing?: boolean; carded?: boolean; cardKind?: string; data: SnagChain; role?: Role; busy: boolean; onGo: (to: GateGo['to']) => void; onAsk: () => void; onSign: () => void; onRefused: () => void; refused: boolean; closed?: string; head: React.ReactNode; children?: React.ReactNode }) {
  const { gate, snag } = data;
  const full = snag.lane !== 'quick' && data.plan?.status === 'approved' && data.stages.length > 0;
  // A closed item says who signed and, for a full repair, what was proven; "who did none of the work" only when true.
  const sealed = closed && full ? proofFacts(data.stages, snag.signedBy) : null;
  const title = closed ?? gate.explanationText.split('\n')[0];
  const { go, next, cite } = gateFor(data, role);
  const signs = role === 'qa' && !closed;
  const held = !gate.allowed && !closed;
  const isRefused = refused && held;
  const whyId = `gate-why-${snag.issueKey}`;
  // Under a decision card the band is the state only: the card holds the action, so no second button, Ask or proof
  // list. The site engineer keeps the locked close (pressing it is the refused close) unless the card itself offers the close.
  const quiet = !!carded && !isRefused;
  // The site engineer signs and also takes most cards: under any card the card holds his one action, so no locked close here.
  const closeHere = signs && !quiet;
  // Under a card with no close to offer, the band says nothing the card and the Mono line do not: it is not drawn.
  if (quiet && !closeHere) return null;
  // The steps as frames: on the refused close, and at rest for the site staff, on a full repair with photos missing.
  const railed = full && held && (isRefused || (!quiet && (role === 'qa' || role === 'approver')));
  // "Every step needs proof first" only while a step has no proof; with every step in, the band's title says what is left.
  const stepsLeft = !gate.allowed && !isRefused && data.stages.some((s) => s.status === 'locked' || s.status === 'open' || s.status === 'rejected');
  return (
    <section className={`hl-gate ${held ? (isRefused ? 'refused' : 'held') : closed && data.cameBackAs ? 'back' : 'ok'}`} aria-live="polite" data-testid="gate">
      <div className="hl-gate-top">
        {head}
        {!(quiet && snag.triage === 'pending') && <h3>{title}</h3>}
      </div>
      {closed && (
        <p className="hl-gate-sealed" data-testid="closed-sentence">
          {signedLine(data.names[snag.signedBy ?? ''] ?? 'the signer', !!sealed?.signerRecordedNone, sealed ? { proven: sealed.proven, of: sealed.steps } : undefined)}
        </p>
      )}
      {closed && data.cameBackAs && <p className="hl-cameback" data-testid="came-back"><Icon name="repeat" size={14} />Came back as {data.cameBackAs}</p>}
      {railed && <GateRail data={data} refused={isRefused} />}
      {closed && full && !data.cameBackAs && <GateRail data={data} closed closing={closing} />}
      {isRefused && (
        <ul className="hl-gate-rules" data-testid="gate-rules" aria-label="What the close needs">
          {gateRules(data, railed && photoSeqs(gate).length > 0).map((r, i) => (
            <li key={r.text} style={{ '--i': i } as React.CSSProperties}>
              <span className="hl-gate-mark" aria-hidden="true" />
              <span className="hl-gate-text">{r.text} <span className="hl-gate-who">{r.who}</span></span>
              {r.cite && <span className="hl-gate-rulecite"><Cite m={r.cite} /></span>}
            </li>
          ))}
        </ul>
      )}
      {!closed && !quiet && ((next && !isRefused && !/^Waiting on /.test(next)) || (cite && !isRefused)) && (
        <div className="hl-gate-wait">
          {/* "Waiting on ..." is the panel's first line already (NextStep): the band does not say it twice. */}
          {next && !isRefused && !/^Waiting on /.test(next) && <p className="hl-gate-next">{next}</p>}
          {/* Refused, each rule above carries its own citation. */}
          {cite && !isRefused && <span className="hl-gate-cite"><Cite m={cite} /></span>}
        </div>
      )}
      {!closed && !quiet && full && gate.allowed && role === 'qa' && <ProofStrip data={data} />}
      {!closed && (quiet ? closeHere : go || signs || role !== 'contractor') && (
        <div className="hl-row hl-gate-actions">
          {/* With the decision card above, the card's button is the one primary; the band's stays as a plain way to the step. */}
          {go && !quiet && <button className={`hl-btn${carded ? '' : ' primary'}`} data-variant={(carded) ? undefined : 'primary'} data-testid="gate-go" onClick={() => onGo(go.to)}>{go.label}</button>}
          {closeHere && (
            // While held the button stays reachable (aria-disabled, not disabled): pressing it is the refused close.
            <button
              className={`hl-btn ${gate.allowed && !go && !carded ? 'primary' : ''}`} data-variant={(gate.allowed && !go && !carded) ? 'primary' : undefined}
              disabled={gate.allowed && busy}
              aria-disabled={!gate.allowed || undefined}
              aria-describedby={stepsLeft ? whyId : undefined}
              data-testid="close-snag"
              title={!gate.allowed ? title : undefined}
              onClick={gate.allowed ? onSign : onRefused}
            >
              {!gate.allowed && <Icon name="lock" size={14} />}
              {snag.lane === 'quick' ? 'Verify and close' : 'Sign and close'}
            </button>
          )}
          {/* The same outlined button on every punch item, always last in the action row under the headline, so it
              never moves between roles or states. */}
          {/* With no plan, Ask would propose one: the box under the band already offers that, once. */}
          {role !== 'contractor' && !quiet && !(!data.plan && snag.lane !== 'quick' && !closed) && <button className="hl-btn" data-testid="gate-ask" onClick={onAsk}><Mark id="penn" size={16} />Ask Penn</button>}
          {/* The reason a locked close gives sits on its own line under the buttons. Once refused, the rule list above says it. */}
          {/* The locked close's reason is the band's own line above it: it names the steps left. */}
          {closeHere && stepsLeft && <span className="hl-sr" data-sr id={whyId}>Every step needs proof first.</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A reply drawn in the panel when Rovo chat is not used. `from` says honestly where it came from: the gate, the
 * procedure match or the who-pays rules, never "the agent" (with Rovo on, the button opens Rovo chat). */
type AgentReply = { title: string; from: string; kind?: 'rovo' | 'rules'; body: React.ReactNode } | null;

/**
 * One punch item, one view: the gate box says the next action, the steps list opens that step inline (record,
 * witness, crew, claim), and "More" holds the cause, the plan and the history.
 */
/** `inJira`: the Jira issue panel, where Jira's own status sits next to it; the hold tag and the gate say the rest. */
const REFUSED_KEY = 'hl-refused:';
/** The refused close of this item, kept for this browser tab so a remount of the panel shows it again. */
function refusedBefore(issueKey: string): number {
  try {
    return sessionStorage.getItem(REFUSED_KEY + issueKey) ? 1 : 0;
  } catch {
    return 0;
  }
}
function keepRefused(issueKey: string, n: number) {
  try {
    if (n) sessionStorage.setItem(REFUSED_KEY + issueKey, '1');
    else sessionStorage.removeItem(REFUSED_KEY + issueKey);
  } catch {
    // Storage off: the refusal still shows until the panel remounts.
  }
}

export default function Chain({ issueKey, onChanged, roles = ROLES, hideRoles, inJira }: { issueKey: string; onChanged?: () => void; roles?: Role[]; hideRoles?: boolean; inJira?: boolean }) {
  const [data, setData] = useState<SnagChain | null>(null);
  // Picked once per mount: switching from the lazy wrapper to the loaded one mid-life would remount the scan.
  const [RoomScan] = useState(() => RoomScanReady ?? RoomScanLazy);
  // Comes with the chain in the one panel call, so the rule line and a flag card paint with the band.
  const [legal, setLegal] = useState<PanelLegal | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const [notIn, setNotIn] = useState(false);
  const [parked, setParked] = useState(false);
  type Override = { name: string; payload: any; success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string }) };
  // claimNote: the step whose claim was just accepted in one tap; the optional reason is asked under the message.
  const [msg, setMsg] = useState<{ kind: 'error' | 'success' | 'info' | 'warning'; text: string; override?: Override; claimNote?: number } | null>(null);
  // Opened from the VP view on its thread: More and the Trail open, on the Thread view.
  // Read on the first render, taken once the panel is on screen (a suspended first render runs this again).
  const [threadFirst] = useState(() => hasThreadRequest(issueKey));
  useEffect(() => void takeThreadRequest(issueKey), [issueKey]);
  const [trailOpen, setTrailOpen] = useState(threadFirst);
  // Who was told this item waits on them (the reviewer loop), shown under the band.
  const [notified, setNotified] = useState<{ names: string[]; at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // The last message answers the card: it stays at the top, where the card was, after the card moves on.
  const [msgAtTop, setMsgAtTop] = useState(false);
  // The server's waitingFor (who decides next, and why this person may not); undefined when the call failed.
  const [waiting, setWaiting] = useState<WaitingFor | undefined>();
  const [agent, setAgent] = useState<AgentReply>(null);
  // A refused close: counts the attempts, 0 when the band is back to held. It stays until a click elsewhere in the
  // panel: not on a timer, and not lost when the page lays out again (Rovo chat opening) or the panel remounts.
  const [refusal, setRefusal] = useState(() => refusedBefore(issueKey));
  // Materials sit in More until they wait on the viewer ("Needs you"); then above it, and they stay there for this item.
  const [matTop, setMatTop] = useState(false);
  // The panel leads with the next step and the one action; the rest is one tap away (open from the start on the VP's thread link).
  const [rest, setRest] = useState(() => threadFirst || restWasOpen());
  const showRest = (open: boolean) => { keepRest(open); setRest(open); };
  useEffect(() => keepRefused(issueKey, refusal), [issueKey, refusal]);
  // Signed while on screen: the rail draws its closing line once. An item that opens already signed just shows it closed.
  const signedNow = !!data && (data.snag.state === 'closed' || data.snag.state === 'signed');
  const wasSigned = useRef<boolean | null>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (!data) return;
    if (wasSigned.current === false && signedNow) setClosing(true);
    wasSigned.current = signedNow;
  }, [signedNow, !!data]);

  const load = useCallback(async () => {
    // The thread is read with the chain, so the notified line arrives with the band and never pushes it down.
    // The decision waiting on the viewer comes with the chain, so the card paints with the band and nothing moves.
    // One call for the panel (KVS reads are billed by size): the trail, materials and room cards take their parts from it.
    const [p, t] = await Promise.all([call<{ chain: Result<SnagChain>; waiting: Result<WaitingFor>; legal?: unknown }>('getIssuePanel', { issueKey }), call<{ notified?: { names: string[]; at: string } }>('getItemThread', { issueKey })]);
    const [r, w] = p.ok ? [p.data.chain, p.data.waiting] : [p, p];
    setNotified(t.ok && t.data.notified?.names.length ? t.data.notified : null);
    setWaiting(w.ok ? w.data ?? null : undefined);
    setNotIn(!r.ok && !!(r.error.details as { notInHoldpoint?: boolean } | undefined)?.notInHoldpoint);
    setParked(!r.ok && !!(r.error.details as { parked?: boolean } | undefined)?.parked);
    if (r.ok) {
      // Names read the same everywhere on the item: a useless id tail ("Teammate …user") becomes "Teammate (QA)".
      const d = r.data;
      // QA's triage box shows the resident brief: read it before the panel paints, so the facts below don't move.
      if (d.snag.source === 'tenant' && d.snag.triage === 'pending' && d.viewer?.role === 'qa') await preloadBrief(issueKey);
      setLegal(p.ok ? legalPart<PanelLegal>(p.data.legal) : undefined);
      setData({ ...d, names: Object.fromEntries(Object.entries(d.names).map(([k, n]) => [k, tidyName(n)])), stages: d.stages.map((s) => ({ ...s, recordedByName: tidyName(s.recordedByName), witnessByName: tidyName(s.witnessByName) })) });
      setErr(null);
    } else setErr(r.error.message);
  }, [issueKey]);
  useEffect(() => {
    setData(null);
    setAgent(null);
    setMsg(null);
    setRefusal(refusedBefore(issueKey));
    setMatTop(false);
    load();
  }, [load]);

  const act = async (name: string, payload: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string; claimNote?: number })) => {
    setBusy(true);
    setMsg(null);
    setMsgAtTop(false);
    const r = await call<any>(name, { issueKey, ...payload });
    setBusy(false);
    if (!r.ok) {
      // The demo: the real duty refusal first, then a labelled, logged way to continue as one person. Never on a real property.
      const demo = (r.error.details as { demoOverride?: boolean } | undefined)?.demoOverride && !data?.viewer?.ownProperty;
      setMsg({ kind: 'error', text: r.error.message, ...(demo ? { override: { name, payload, success } } : {}) });
      if ((r.error.details as GateResult | undefined)?.missing) setRefusal((n) => n + 1);
      await load();
      return null;
    }
    if (typeof success === 'function') setMsg(success(r.data));
    else if (success) setMsg({ kind: 'success', text: success });
    setRefusal(0);
    await load();
    onChanged?.();
    return r.data;
  };

  const setRole = async (role: Role) => {
    await actAs(role, issueKey);
    setMsg(null);
    onChanged?.();
  };
  // A role switch anywhere (the pill here or in the app) reloads this punch item as that role.
  useDemoRole(() => {
    load();
  });

  if (notIn) return <BringIn issueKey={issueKey} onDone={load} />;
  if (err && parked)
    return (
      <section className="hl-card-box hl-chain-error" data-testid="chain-error">
        <div className="hl-msg info" role="status"><Icon name="info" size={14} />{err}</div>
        {inJira && <SeeOnTower query="" />}
      </section>
    );
  if (err)
    return (
      <section className="hl-card-box hl-chain-error" data-testid="chain-error">
        <ErrorMsg message={err} />
        <button className="hl-btn" onClick={load}>Try again</button>
        {inJira && <SeeOnTower query="" />}
      </section>
    );
  if (!data) return <ChainSkeleton />;
  const { snag, gate, viewer, plan, rca, stages, procedure, workorder } = data;
  const role = viewer?.role === 'tenant' ? undefined : viewer?.role;
  const done = snag.state === 'closed' || snag.state === 'signed' || snag.state === 'no_defect';

  const runAgent = async (job: 'propose' | 'explain' | 'payer' | 'report') => {
    const prompts = { propose: 'Propose a fix plan for this punch item', explain: "Why can't this punch item close?", payer: 'Who pays for this punch item?', report: 'Create the handover record for this punch item' };
    const res = await askAgent(`${prompts[job]} (${issueKey})`, job === 'explain' ? 'janus' : 'penn');
    if (res === 'opened') {
      setMsg({ kind: 'info', text: `Opened ${job === 'explain' ? 'Janus' : 'Penn'} in Rovo chat. Refresh this panel after it saves a proposal.` });
      return;
    }
    if (res === 'unavailable' && job === 'propose') {
      setMsg({ kind: 'warning', text: 'Rovo is not available on this site. Use "Load steps from the procedure" instead.' });
      return;
    }
    // Mock mode (or Rovo off for explain): the same actions the agent calls, rendered as its reply.
    if (job === 'explain') {
      const r = await call<GateResult>(isForge ? 'requestClose' : 'explainBlock', { issueKey });
      if (r.ok)
        setAgent({
          title: "Why can't this punch item close?",
          from: res === 'unavailable' ? 'From the procedure rules. Rovo is not on this site.' : 'From the procedure rules',
          body: (
            <>
              <p style={{ whiteSpace: 'pre-wrap' }}>{r.data.explanationText.split('\n')[0]}</p>
              <ul className="hl-checklist" data-testid="why-list">
                {r.data.missing.filter((m) => m.seq).slice(0, 8).map((m, i) => (
                  <li key={i}>
                    <span className="ring" aria-hidden="true" />
                    <span><b>{m.seq}</b> {m.name}<small>{m.why}</small></span>
                    <span className="cite"><Cite m={m.citation} /></span>
                  </li>
                ))}
              </ul>
              <p>Next: the contractor records the next open step. Critical steps need a video check.</p>
            </>
          ),
        });
      return;
    }
    if (job === 'propose') {
      setBusy(true);
      const found = await call<any>('findProcedure', { query: `${snag.rawText} ${snag.room}`, discipline: snag.discipline });
      const best = found.ok ? found.data.candidates[0] : undefined;
      if (!best) {
        setBusy(false);
        setAgent({ title: 'Propose a fix plan', from: 'From the procedures', body: <p>No repair procedure matches this defect. Ask the approver to add a procedure page labelled punchwalk-procedure.</p> });
        return;
      }
      const proc = await call<any>('getProcedure', { pageId: best.pageId });
      const steps = proc.ok ? proc.data.procedure.steps : [];
      const cause: CauseClass = snag.discipline === 'electrical' ? 'design' : 'workmanship';
      const saved = await call<any>('saveProposal', { issueKey, pageId: best.pageId, stepIds: steps.filter((s: any) => s.required).map((s: any) => s.stepId).join(','), causeClass: cause, causeNote: `"${snag.rawText.slice(0, 80)}" matches ${best.procedureId} defect types (${best.defectTypes.slice(0, 2).join(', ')}).` });
      setBusy(false);
      setAgent({
        title: 'Propose a fix plan',
        from: 'From the procedure',
        body: (
          <>
            <p><b>Fit:</b> the punch item matches {best.title} defect types: {best.defectTypes.slice(0, 3).join('; ')}.</p>
            <p><b>Proposed cause:</b> {cause.replace('_', ' ')}. Collect first: {steps[0]?.evidence?.toLowerCase()}.</p>
            <p><b>Steps:</b></p>
            <ol>
              {steps.map((s: any) => (
                <li key={s.stepId}>
                  {s.name}{s.limit ? `, ${limitWords(s.limit)}` : ''}{' '}
                  <Cite m={{ pageId: best.pageId, pageTitle: best.title, pageVersion: best.version, url: best.url, stepNo: s.stepNo, quote: s.name }} />
                </li>
              ))}
            </ol>
            <p>{saved.ok ? 'Saved as a proposal. The approver must approve it.' : `Not saved: ${saved.error.message}`}</p>
          </>
        ),
      });
      await load();
      onChanged?.();
      return;
    }
    if (job === 'payer') {
      const r = await call<any>('draftPayer', { issueKey });
      setAgent({ title: 'Who pays?', from: 'From the who-pays rules', body: r.ok ? <p>Basis: {r.data.basis}. Payer: {r.data.payer}. Rule: {r.data.explanation} This is a draft the approver confirms. Indicative, not legal advice.</p> : <p>{r.error.message}</p> });
      await load();
    }
  };

  const nextStage = stages.find((s) => s.status === 'open' || s.status === 'rejected');
  const pending = stages.filter((s) => s.status === 'witness_pending');
  const conf = rca && rca.status === 'recorded' && viewer && rca.recordedBy === viewer.actorId;
  const proposedByMe = plan && viewer && plan.proposedBy === viewer.actorId;
  const contractor = role === 'contractor';
  // The contractor's record form is the screen's one job: no gate box repeated above it, the step card first.
  const recording = contractor && !!nextStage && !done && snag.lane !== 'quick';
  // A contractor with nothing left to do sees the status lozenge, not a second "waiting" box.
  const showGate = !recording && !(contractor && gate.allowed && !done);
  const unitLabel = data.unit?.flat ? (/^\d/.test(data.unit.flat) ? `Unit ${data.unit.flat}` : data.unit.flat) : snag.unitId;
  const hintFor = (photoKey?: string) => stages.find((x) => x.record?.photoKey === photoKey)?.step?.name ?? snag.rawText;
  const goTo = (to: GateGo['to']) => {
    setRest(true);
    // After React has opened the section: bring it into view and put the cursor in its first field.
    requestAnimationFrame(() => {
      const sel = to === 'claim' ? '.hl-claim' : to === 'crew' ? '[data-testid^="crew-"]' : to === 'step' ? '.hl-step-detail .hl-step-inline' : `[data-testid="more-${to}"]`;
      const el = document.querySelector<HTMLElement>(sel);
      // A part of the fold's link row (cause, plan, history) opens as it comes into view.
      if (el instanceof HTMLDetailsElement) el.open = true;
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el?.querySelector<HTMLElement>('input:not([type=file]):not([hidden]), button.primary')?.focus({ preventScroll: true });
    });
  };
  const sign = () => act('signAndClose', {}, (d: { jiraMoved?: boolean; reportUrl?: string }) => ({ kind: 'success', text: `Signed and closed.${d.jiraMoved ? ' Jira moved to Done.' : ''}${d.reportUrl ? ' Handover record written to Confluence.' : ''}` }));
  const laneWhy = snag.lane !== 'quick' ? laneReason(String(snag.discipline), snag.rawText) : null;

  const noticeDone = [snag.noticeAt && `Notice received ${fmtDate(snag.noticeAt, data.rules)}`, snag.offerAt && `offer ${fmtDate(snag.offerAt, data.rules)}`, snag.acceptedAt && `accepted ${fmtDate(snag.acceptedAt, data.rules)}`].filter(Boolean).join(', ');
  const details = [
    // Cosmetic picked: the lane stays as it is (never switched for QA), and the line says so instead of arguing for it.
    <div key="lane" data-testid="lane">{suggestsQuickFix(snag) ? 'Full procedure for now. The site engineer may switch to a quick fix.' : <>{snag.lane === 'quick' ? 'Quick fix' : 'Full procedure'}{laneWhy ? ` because: “${laneWhy}”` : ''}</>}</div>,
    data.due.stage === 'warranty' && data.cover.inside !== null && !done && (
      <div key="cover" className={data.cover.inside ? '' : 'hl-overdue'} data-testid="cover">
        {data.cover.inside ? `Inside ${data.cover.kind} cover (${data.cover.years} yr, to ${fmtDate(data.cover.ends, data.rules)})` : `Outside ${data.cover.kind} cover: it ended ${fmtDate(data.cover.ends, data.rules)}`}
      </div>
    ),
    !done && (
      <div key="due" className={data.due.overdue ? 'hl-overdue' : ''} data-testid="due">
        {data.due.next
          ? `${data.due.next.label.replace(/ \(.*\)/, '')} by ${fmtDate(data.due.next.at, data.rules)}, ${data.due.next.source}`
          : `${dueWords(data.due, data.rules)} ${fmtDate(data.due.dueAt, data.rules)}`}
      </div>
    ),
    snag.source === 'tenant' && <div key="owner"><span className="hl-loz information">Reported by owner</span></div>,
    noticeDone && <div key="notice">{noticeDone}</div>,
    (role === 'qa' || role === 'approver') && snag.triage !== 'pending' && !done && <SeverityPick key="severity" snag={snag} busy={busy} act={act} recorded={data.stages.some((st) => !!st.record) || !!data.quickRecord} />,
    (role === 'qa' || role === 'approver') && snag.state === 'raised' && !data.quickRecord && <div key="switch"><LaneSwitch to={snag.lane === 'quick' ? 'proven' : 'quick'} busy={busy} act={act} /></div>,
    // A rare admin action: it sits with the dates it records, behind the Details tap.
    data.due.stage === 'warranty' && !done && (snag.source === 'tenant' || snag.noticeAt) && (role === 'qa' || role === 'approver') && <NoticeBox key="notice-box" data={data} role={role} busy={busy} act={act} />,
  ].filter(Boolean);
  const detailRow = (
    <div className="hl-detail-row">
      <details className="hl-details" data-testid="details">
        <summary>Details</summary>
        <div className="hl-details-body">{details}</div>
      </details>
    </div>
  );
  // With the step strip on screen, the latest step photo is already there: the after photo shows once the item is done.
  const strip = snag.lane !== 'quick' && plan?.status === 'approved';
  const after = data.quickRecord?.photoKey ?? (strip && !done ? undefined : [...stages].reverse().find((x) => x.record?.photoKey)?.record?.photoKey);
  // Once the plan is approved the steps are the proof: they come right under the gate, and the description, the
  // photos and the room in 3D follow them. Before that, the description is the work, so it stays on top.
  const proofFirst = !contractor && snag.lane !== 'quick' && plan?.status === 'approved';
  // A proven repair leads with a matched pair. The after photo is the latest step photo that is a photo (stored, or
  // an AI sample in the demo), so a drawing is never the hero; its caption names the step when it is not the last one.
  // With no reported photo, the first step's photo stands as the before, named as that step.
  const shots = stages.filter((x) => x.record?.photoKey);
  const lastShot = shots[shots.length - 1];
  const heroShot = done && !data.quickRecord ? [...shots].reverse().find((x) => !isDrawn(x.record?.photoKey, x.step?.name)) ?? lastShot : undefined;
  const afterKey = heroShot?.record?.photoKey ?? after;
  const afterDrawn = isDrawn(afterKey, hintFor(afterKey));
  const firstShot = done && !snag.photoKey && shots[0] && shots[0] !== (heroShot ?? lastShot) ? shots[0] : undefined;
  const beforeKey = snag.photoKey ?? firstShot?.record?.photoKey;
  const beforeAfter = (beforeKey || afterKey) && (
    <div className={`hl-beforeafter${done ? ' big' : ''}${done && afterDrawn ? ' drawn' : ''}`} data-testid="before-after">
      {beforeKey && <figure><PhotoThumb photoKey={beforeKey} hint={firstShot ? firstShot.step?.name : snag.rawText} spot={beforeKey === snag.photoKey ? raiseSpotOf(data) : undefined} region={beforeKey === snag.photoKey ? lookRegion(data.look) : undefined} /><figcaption>{firstShot ? `Before, step ${firstShot.seq}` : 'Before'}</figcaption></figure>}
      {afterKey && <figure><PhotoThumb photoKey={afterKey} hint={hintFor(afterKey)} /><figcaption>{!done ? 'Latest' : heroShot && heroShot !== lastShot ? `After, step ${heroShot.seq}` : 'After'}</figcaption></figure>}
    </div>
  );
  // Demo mode, one person in several roles: say so, in small type under the band, so the card never seems to break its own rule.
  const sameSigner = done && strip && stages.length > 0 && !!viewer?.demoMode && !proofFacts(stages, snag.signedBy).signerRecordedNone;
  const context = (
    <>
      <section className="hl-facts" aria-label="What was reported">
        {data.drawing && <PlanThumb typeId={data.drawing.typeId} plan={data.drawing} pin={pinOnImage(snag, data.drawing.illustration, data.drawing.typeId)} label={`${snag.room}`} tone={statusBucket(snag.state)} />}
        {/* The raw text is the frozen original, so it reads as a quote. */}
        <div className="hl-reported">
          <span className="hl-reported-label">Reported</span>
          <blockquote className="raw">{snag.rawText}</blockquote>
          {snag.reviewedText && <><span className="hl-reported-label">Edited in the walk review</span><blockquote className="raw" data-testid="reviewed-words">{snag.reviewedText}</blockquote></>}
        </div>
        <div className="sub hl-facts-line" data-testid="meta">
          <span>{unitLabel}, {snag.room}</span>
        </div>
      </section>
      {/* With two or more photos the before-and-after slider above shows them: the small pair here would repeat it. */}
      {!(done && proofFirst) && (data.phases ?? []).filter((p) => p.photoKey).length < 2 && beforeAfter}
      {/* The photo read sits under the photo; while triage waits, the triage box shows it instead. */}
      {data.look && snag.triage !== 'pending' && <LookThread look={data.look} />}
      {data.look && snag.triage !== 'pending' && <LookCard look={data.look} />}
      {data.clipUrl && <ClipPlay issueKey={snag.issueKey} url={data.clipUrl} />}
    </>
  );

  const refused = refusal > 0 && !gate.allowed && !done;
  const cardAct: typeof act = (...a) => {
    const r = act(...a);
    setMsgAtTop(true);
    return r;
  };
  // The one decision that waits on this person goes first, above the band. The contractor's record form already is.
  // The server decides; the chain-read fixture stands in only when the call failed (an older app version).
  const waits: WaitingFor = waiting !== undefined ? waiting : waitingFixture(data, role);
  const card = waits?.mine && !recording && waits.decision !== 'record' ? <DecisionCard key={`${waits.decision}|${sigOf(stages)}`} data={data} role={role} w={waits} act={cardAct} goTo={goTo} legal={legal} sign={() => { const r = sign(); setMsgAtTop(true); return r; }} /> : null;
  // The step the card is about: its photo and its claim sit on the card, so the step below does not repeat them.
  const cardSt = waits?.decision === 'claim' ? 'claim_pending' : waits?.decision === 'witness' ? 'witness_pending' : waits?.decision === 'headcount' ? 'headcount_pending' : '';
  const cardSeq = card && cardSt ? (stages.find((s) => s.seq === waits?.step && s.status === cardSt) ?? stages.find((s) => s.status === cardSt))?.seq : undefined;
  // The job card's colour: red for the moment a close is refused, green once proven, calm blue when every step is in
  // and only the signature is left (still held: the tag keeps its lock), amber until then. No defect has no colour.
  // Closed, then came back: the comeback colour, never the proven green (compete review B 17 Dec).
  const jobState = done ? (snag.cameBackAs ? 'back' : 'ok') : refused ? 'refused' : snag.state === 'chain_complete' && gate.missing.every((m) => m.code === 'SIGNER_CONFLICT') ? 'ready' : 'held';
  // The gate decides: the refused band shows only once the server's requestClose says no (and logs the refusal).
  const tryClose = async () => {
    const r = await call<GateResult>('requestClose', { issueKey });
    if (r.ok && !r.data.allowed) setRefusal((n) => n + 1);
    else await load();
  };
  const head = (
    <div className="hl-job-head">
      <h2><HoldTag issueKey={snag.issueKey} proven={done} big refused={refused && showGate} jira={!inJira} /></h2>
      {!inJira && !recording && <StateLozenge state={snag.state} />}
      {snag.urgent && !done && <span className="hl-loz danger">Urgent</span>}
      {data.due.overdue && !done && <span className="hl-loz danger" data-testid="overdue">Late {-data.due.daysLeft} {-data.due.daysLeft === 1 ? 'day' : 'days'}</span>}
    </div>
  );
  const band = showGate ? (
    <GateBox
      data={data}
      role={role}
      busy={busy}
      refused={refused}
      head={head}
      closed={done ? provenTitle(snag.signedAt, undefined, zoneOf(data.rules)) : undefined}
      onAsk={() => runAgent(gate.allowed || done ? 'payer' : plan ? 'explain' : 'propose')}
      onGo={goTo}
      onSign={sign}
      onRefused={tryClose}
      carded={!!card}
      cardKind={card ? waits?.decision : undefined}
      closing={closing}
    >
      {done && proofFirst && beforeAfter}
    </GateBox>
  ) : (
    head
  );
  // An action's answer sits beside the control that made it: under the card while the card is on screen.
  const msgBlock = msg && (
        <div className={`hl-msg ${msg.kind}`} role="status">
          {msg.text}
          {msg.claimNote !== undefined && <ClaimNote issueKey={snag.issueKey} seq={msg.claimNote} onDone={(text) => setMsg({ kind: 'success', text })} />}
          {msg.override && (
            <div className="hl-msg-override">
              <button className="hl-btn" data-testid="demo-override" disabled={busy} onClick={() => (msgAtTop ? cardAct : act)(msg.override!.name, { ...msg.override!.payload, demoOverride: true }, msg.override!.success)}>
                Continue as the {role ? ROLE_LABEL[role].toLowerCase() : 'next role'} (one-person mode)
              </button>
              <div className="hl-msg-note">Logged as a one-person override. With one-person mode off this needs a different person.</div>
            </div>
          )}
        </div>
      );
  const neutral = snag.state === 'no_defect';
  const materials = snag.lane !== 'quick' && plan?.status === 'approved' && (
    <MaterialsCard key={`${snag.issueKey}-${role ?? 'owner'}`} issueKey={snag.issueKey} onWaiting={(w) => { if (w) setMatTop(true); }} />
  );
  const stepProps = { data, role, busy, act, nextStage };
  // More's folds that open by themselves: the cause or the plan when it waits on this person and no card holds it.
  const causeOpen = !card && ((contractor && snag.state === 'raised' && (!rca || rca.status === 'returned')) || (role === 'qa' && rca?.status === 'recorded'));
  // No plan yet: the block offers Propose a fix plan, so the plan fold stays closed.
  const planOpen = !card && !!plan && (plan.status === 'returned' || (plan.status === 'proposed' && role === 'approver'));
  const stepList = strip ? <StepList {...stepProps} legal={legal} done={done} gateShown={showGate} cardSeq={cardSeq} cardClaim={!!card && waits?.decision === 'claim'} /> : null;
  // Without a card, the block's rule line is the step at hand: the next one to record, else the first not yet proven.
  const ruleStage = !card && !recording && !done && strip ? nextStage ?? stages.find((x) => x.status !== 'verified' && x.status !== 'locked') : undefined;
  const proven = stages.filter((x) => x.status === 'verified').length;
  const place = [unitLabel, snag.room].filter(Boolean).join(', ');
  return (
    // Any click in the panel, other than another try at closing, takes the refusal back to held.
    <ZoneCtx.Provider value={zoneOf(data.rules)}>
    <div className="hl-chain" data-testid="chain" data-rest={rest ? 'open' : 'closed'} data-card={card ? '' : undefined} onClickCapture={(e) => { if (refusal && !(e.target as Element).closest('[data-testid="close-snag"], [data-testid="gate-ask"]')) setRefusal(0); if (!rest && (e.target as Element).closest('[data-testid="steps"]')) setRest(true); }}>
      {viewer?.demoMode && !viewer.ownProperty && roles.length > 1 && !hideRoles && <DemoPill corner="inline" label={`Acting as ${role ? ROLE_LABEL[role] : 'owner'}`} roles={roles} role={role} onRole={setRole} />}
      <NextStep done={done} noDefect={snag.state === 'no_defect'} waits={waits} waitingOn={data.waitingOn} role={role} contractor={workorder?.contractorName} carded={!!card} />
      {/* Under a card the band is not drawn, so the item's key rides here. */}
      {/* Refused, the headline says the count once: the line keeps only where. */}
      <p className="hl-item-meta" data-testid="item-meta">
        {card && showGate ? `${snag.issueKey}, ` : ''}{place}.{strip && stages.length && !done && !refused ? ` ${proven} of ${stages.length} steps proven.` : ''}
        {/* In Jira the panel links back to the item's unit on the tower; the drawer over the tower needs no link to it. */}
        {inJira && <> <SeeOnTower query={`flat=${snag.unitId}&snag=${snag.issueKey}`} /></>}
      </p>
      {/* The decision block: the decision and its evidence, the money held, the rule line, the one action. */}
      <section className={`hl-jobcard hl-decision${neutral ? ' neutral' : ''}`} data-state={jobState} data-testid="decision" aria-label="The next decision">
        {card}
        {band}
        {!strip && snag.lane !== 'quick' && !card && snag.triage !== 'pending' && (
          <div className="hl-empty hl-no-steps" data-testid="no-steps">
            <p>{plan ? 'The steps unlock once an engineer approves the fix plan.' : 'No fix plan yet.'}</p>
            {plan
              ? <button type="button" className="hl-btn" onClick={() => goTo('plan')} data-testid="no-steps-plan">See the fix plan</button>
              : <button type="button" className="hl-btn" disabled={busy} onClick={() => runAgent('propose')} data-testid="no-steps-propose">Propose a fix plan</button>}
          </div>
        )}
        {ruleStage && <StepRule legal={legal} stage={ruleStage} />}
        {/* A procedure page loosened past a rule: its flag sits in the block, where the hold shows. */}
        {legal?.flags.filter((f) => !f.closed).map((f) => <AckFlag key={f.id} flag={f} onDone={load} />)}
        {notified && !done && <p className="hl-notified" data-testid="notified"><Icon name="witness" size={16} />{notified.names.join(' and ')} {notified.names.length > 1 || /^You\b/.test(notified.names[0]) ? 'were' : 'was'} notified {clockTime(notified.at, zoneOf(data.rules))}</p>}
        {sameSigner && <p className="hl-demo-caveat" data-testid="demo-caveat">One Jira user played both people here. With one-person mode off Jira refuses that.</p>}
        {snag.state === 'closed' && <div className="hl-row hl-handover"><HandoverLink issueKey={issueKey} /></div>}
        {msgBlock}
        {agent && (
          <div className={`hl-agent ${agent.kind === 'rovo' ? 'rovo' : 'rules'}`} data-testid="agent-reply">
            <div className="who">
              {/* Says honestly where the reply came from: Rovo drafted it, or the gate and the rule tables did. */}
              {agent.kind === 'rovo' ? <span className="hl-agent-label rovo"><Mark id="penn" size={16} />Penn's draft</span> : <span className="hl-agent-label"><Mark id="janus" size={16} />Janus, rule check, no AI</span>}
              <b>{agent.title}</b>
              <span className="hl-agent-from">{agent.from}</span>
            </div>
            {agent.body}
          </div>
        )}
        {data.comeback?.marked && <ComebackMark data={data} role={role} busy={busy} act={act} />}
        {!snag.woId && !done && <AssignBox data={data} role={role} busy={busy} act={act} />}
        {snag.lane === 'quick' && !done && <QuickFix data={data} role={role} busy={busy} act={act} />}
        {/* The crew's record form is their one action: the step list sits in the block, its strip folded. */}
        {recording && stepList}
        {contractor && !nextStage && !done && strip && !data.stages.some((s) => s.status === 'witness_pending') && <p className="hl-empty" data-testid="all-recorded">Every step is recorded.</p>}
      </section>
      <RestToggle open={rest} onToggle={() => showRest(!rest)} />
      {/* One tap to what the agent and the photo reader did, with their time and cost (site staff only). */}
      {!contractor && role && <button type="button" className="hl-link hl-activity-link" data-testid="panel-activity" onClick={() => void openAgentTab()}>Agent activity</button>}
      {/* The fold: mounted only when open, so its reads (photos, crew money, the clip, the room scan) wait for the tap. */}
      {rest && (
        <div className="hl-fold" data-testid="fold">
          {/* The item's photos in order on one slider (raise, each step, re-checks), and the AI check as a suggestion. */}
          <ItemBeforeAfter data={data} role={role} />
          {/* Re-check a Proven or Ready to sign item (the site engineer), and QA's triage cases: same as, wrong place. */}
          {!contractor && <RecheckCard data={data} role={role} busy={busy} act={act} />}
          {!contractor && <FieldFixes data={data} role={role} busy={busy} act={act} />}
          {/* Both ends of a "damaged during the repair" link (R4); raising one sits in More and on the re-check. */}
          <DamageLinks data={data} />
          {/* The site walk: Rovo reads the raise photo and asks the follow-ups. QA only (walk-answers saves as QA). */}
          {/* One job at a time: while a decision card is up (other than triage, which the walk feeds), Ask waits its turn. */}
          {role === 'qa' && !done && snag.photoKey && !data.walk && (!card || waits?.decision === 'triage') && <div className="hl-row"><AskWalk issueKey={snag.issueKey} /></div>}
          {snag.triage === 'pending' && <TriageBox key={`${snag.room}|${snag.discipline}|${!!snag.urgent}|${data.look?.status ?? ''}${data.look?.round ?? ''}`} data={data} role={role} busy={busy} act={act} />}
          {!contractor && !proofFirst && detailRow}
          {!contractor && !proofFirst && context}
          {/* The crew's proposed visit on a clock face against the work hours, and the owner's answer as a cell. */}
          {data.visit && !done && <div className="hl-notice" data-testid="visit-notice"><VisitClock at={data.visit.at} when={`Access requested: ${data.visit.when}`} hours={data.workHours} reply={data.visit.reply} showReply /></div>}
          {data.pageChanged && <div className="hl-msg warning">The procedure page changed since this plan was approved.</div>}
          {!done && (snag.state === 'chain_complete' || pending.length > 0) && <Checkers issueKey={snag.issueKey} />}
          {!recording && stepList}
          <ReplayButton key={snag.issueKey} issueKey={snag.issueKey} />
          {materials && matTop && materials}
          {contractor && !done && snag.woId && snag.state !== 'chain_complete' && (
            <ContractorActions busy={busy} onDispute={(reason) => act('disputeItem', { reason }, 'Sent back to the site team to re-route.')} onAccess={(when, at) => act('needAccess', { when, at }, 'Your access request is sent.')} hours={data.workHours} />
          )}
          {(contractor || proofFirst) && context}
          {(contractor || proofFirst) && detailRow}

          {snag.lane !== 'quick' && (snag.state === 'closed' || data.payer) && (
            <section className="hl-card-box hl-payer" data-testid="payer">
              <h4 className="hl-payer-title">Who pays</h4>
              {data.payer ? (
                <p className="hl-payer-line">
                  <span className={`hl-payer-mark ${data.payer.status === 'confirmed' ? 'proven' : 'held'}`} aria-hidden="true" />
                  {data.payer.payer}, {data.payer.payerKind.replace(/_/g, ' ')}. {data.payer.explanation} The payer is {data.payer.status}. <span className="hl-subtle">Indicative, not legal advice.</span>
                </p>
              ) : (
                <p className="hl-payer-line">No draft yet.</p>
              )}
              {data.ledger && <LedgerLine row={data.ledger} role={role} busy={busy} act={act} />}
              <DisputeLine data={data} role={role} busy={busy} act={act} />
              {data.payer?.status === 'draft' && role === 'approver' && !(data.payer.dispute && !data.payer.dispute.decision) && (
                <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => act('reviewPayer', { decision: 'confirm' }, 'Who pays confirmed.')}>Confirm who pays</button>
              )}
            </section>
          )}

          {/* The rest as plain links in one row, each opening one part: two levels at most under the fold. */}
          <div className="hl-more" data-testid="more">
            {snag.lane !== 'quick' && (
              <>
                {/* Each part its own fold, open by itself only when it waits on this person and no card above holds it. */}
                <Fold id="more-cause" title="Cause" want={causeOpen}>
                  <CauseTab data={data} role={role} busy={busy} act={act} conf={!!conf} />
                </Fold>
                <Fold id="more-plan" title="Plan" want={planOpen}>
                  <PlanTab data={data} role={role} busy={busy} act={act} proposedByMe={!!proposedByMe} onAgent={() => runAgent('propose')} />
                </Fold>
              </>
            )}
            {/* A walk saved after triage stays on the trail; the site team sees it here (the server sends it to them only). */}
            {data.walk && snag.triage !== 'pending' && !contractor && (
              <Fold id="more-walk" title="Site walk">
                <WalkCard walk={data.walk} />
              </Fold>
            )}
            {/* QA saw new damage this repair caused (R4): a linked item, charged as a draft to this work order. */}
            {!contractor && <DamageCard key={snag.issueKey} data={data} role={role} busy={busy} act={act} />}
            <Fold id="more-history" title="History">
              <History data={data} />
            </Fold>
            {data.viewer?.role !== 'tenant' && (
              <details className="hl-more-section hl-more-fold hl-trail-box" data-testid="more-trail" open={trailOpen} onToggle={(e) => setTrailOpen((e.currentTarget as HTMLDetailsElement).open)}>
                <summary><h4>Trail</h4></summary>
                {trailOpen && <TrailBlock issueKey={snag.issueKey} timeZone={zoneOf(data.rules)} start={threadFirst ? 'thread' : 'graph'} refreshKey={data.audit.length} />}
              </details>
            )}
            <Fold id="more-room3d" title="Room in 3D">
              <Suspense fallback={null}><RoomScan key={`${snag.issueKey}-${role ?? 'owner'}`} issueKey={snag.issueKey} /></Suspense>
            </Fold>
            {/* The materials card is its own fold: it sits under the link row, not inside a link. */}
            {materials && !matTop && <section className="hl-more-section" data-testid="more-materials">{materials}</section>}
          </div>
        </div>
      )}
    </div>
    </ZoneCtx.Provider>
  );
}


/**
 * One part of More as its own fold. `want`: it waits on this person, so it opens by itself; once open it stays open
 * (the answer to an action shows where the action was), and the person can always close it.
 */
function Fold({ id, title, want, children }: { id: string; title: string; want?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!!want);
  useEffect(() => {
    if (want) setOpen(true);
  }, [want]);
  return (
    <details className="hl-more-section hl-more-fold" data-testid={id} open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><h4>{title}</h4></summary>
      {children}
    </details>
  );
}

/**
 * The item's history in the thread's words ("Recorded cause: workmanship", not "rca recorded"), newest last: the last
 * three rows, and the rest one tap away.
 */
function History({ data }: { data: SnagChain }) {
  const [all, setAll] = useState(false);
  const nameOf = (a: string) => (data.names[a] ?? a).replace(/ \((\w+)\)$/, (_m, r) => ` as ${r === 'qa' ? 'Site engineer' : r[0].toUpperCase() + r.slice(1)}`);
  const rows = itemThread(data.audit, [], nameOf, () => undefined);
  const shown = all ? rows : rows.slice(-3);
  return (
    <>
      <div className="hl-audit">
        {shown.map((a) => (
          <div key={a.key}>
            <time>{dayTime(a.at, zoneOf(data.rules))}</time>
            <span>{a.words}, {a.actor}{a.reason ? `: ${a.reason}` : ''}</span>
          </div>
        ))}
      </div>
      {rows.length > 3 && !all && <button type="button" className="hl-btn subtle hl-audit-all" data-testid="history-all" onClick={() => setAll(true)}>Show all {rows.length}</button>}
    </>
  );
}

/** A limit in words: "at most 1.5 psi drop within 15 min", never "<=". */
const limitWords = (l: Parameters<typeof formatLimit>[0]) => formatLimit(l).replace(/^<=\s*/, 'at most ').replace(/^>=\s*/, 'at least ').replace(' / ', ' within ');

const sigOf = (stages: StageRow[]) => stages.map((s) => s.status).join(',');

/** A photo as a src for the card: a stored photo read from the store, or the labelled sample or drawing of the demo. */
function usePhotoSrc(photoKey: string | undefined, hint: string | undefined): { src: string; sample: boolean; alt: string } | undefined {
  // undefined while it loads, null when the store has none (then the card shows no photo).
  const [stored, setStored] = useState<string | null | undefined>();
  useEffect(() => {
    setStored(undefined);
    if (!photoKey || isSeedPhoto(photoKey)) return;
    let live = true;
    call<{ dataUrl?: string }>('getPhoto', { photoKey }).then((r) => { if (live) setStored(r.ok && r.data.dataUrl ? r.data.dataUrl : null); });
    return () => { live = false; };
  }, [photoKey]);
  if (!photoKey) return undefined;
  if (isSeedPhoto(photoKey)) {
    const sample = seedSampleUrl(photoKey, hint);
    return { src: sample ?? illustrationUrl(hint), sample: true, alt: `${sample ? 'Photo' : 'Drawing'}${hint ? `: ${hint}` : ''}` };
  }
  // Still loading: an empty src keeps the card's photo frame in place (Decide draws the empty 4:3 frame).
  if (stored === null) return undefined;
  return { src: stored ?? '', sample: false, alt: hint ? `Photo: ${hint}` : 'Photo' };
}

const TRIAGE_REASONS = ['Homeowner maintenance, not a defect in the work.', 'Outside the warranty period for this kind of work.', 'Damage after handover, not covered.', 'Checked on site: no defect found.', 'Other'];
/** The reason the server stores: the picked reason, the note after it; "Other" is the note alone. */
const reasonText = (reason: string, note: string) => (reason === 'Other' ? note : note ? `${reason}. ${note}` : reason);
const procCode = (title: string) => (title.replace('DemoDev ', '').match(/^[A-Z]{2}-[A-Z]{2}-\d+/) ?? [title])[0];

/**
 * The decision card for the one decision waiting on the viewer. It acts through the same resolvers as the forms in
 * the stage; anything needing a typed number (a crew count, a claim reason) takes the viewer to that form instead.
 */
function DecisionCard({ data, role, w, act, goTo, sign, legal }: { data: SnagChain; role?: Role; w: NonNullable<WaitingFor>; act: TabProps['act']; goTo: (to: GateGo['to']) => void; sign: () => Promise<unknown>; legal?: PanelLegal }) {
  const { snag, stages, viewer } = data;
  const tz = zoneOf(data.rules);
  const key = snag.issueKey;
  const st = w.decision === 'witness' ? 'witness_pending' : w.decision === 'claim' ? 'claim_pending' : w.decision === 'headcount' ? 'headcount_pending' : '';
  const cur = st ? (w.step !== undefined ? stages.find((s) => s.seq === w.step && s.status === st) : undefined) ?? stages.find((s) => s.status === st) : undefined;
  const lastShot = w.decision === 'sign' ? [...stages].reverse().find((s) => s.record?.photoKey) : undefined;
  const shotOf = w.decision === 'triage' ? undefined : cur ?? lastShot;
  const photoKey = w.decision === 'triage' ? snag.photoKey : shotOf?.record?.photoKey;
  const p = usePhotoSrc(photoKey, w.decision === 'triage' ? snag.rawText : shotOf?.step?.name);
  // A role that may not take this decision never sees its button (a contractor never sees Approve).
  if (role === 'contractor' || viewer?.role === 'tenant') return null;
  const stamp = shotOf?.record
    ? `${key}, step ${shotOf.seq}${shotOf.record.capturedAt ? `\n${shortTime(shotOf.record.capturedAt, tz)}` : ''}${shotOf.recordedByName ? `${shotOf.record.capturedAt ? ', ' : '\n'}${shotOf.recordedByName}` : ''}`
    : `${key}, ${snag.room || 'room not given'}\n${shortTime(snag.raisedAt, tz)}`;
  const spot = w.decision === 'triage' ? raiseSpotOf(data) : undefined;
  const photo = p ? { ...p, stamp, ...(spot ? { spot } : {}) } : undefined;
  const cite = cur?.step && data.procedure ? { code: procCode(data.procedure.title), step: cur.step.stepNo, href: data.procedure.url, name: cur.step.name } : undefined;
  // Between the evidence and the buttons: the dollars this decision moves or keeps held, then the step's rule line.
  const extra = cur ? <>{cur.claimRelease && <MoneyLine rel={cur.claimRelease} stages={data.stages} seq={cur.seq} />}<StepRule legal={legal} stage={cur} /></> : null;
  const limit = cur?.step?.limit;
  const reading = cur?.record?.reading !== undefined && limit ? { value: cur.record.reading, unit: limit.unit, limit: limit.value, op: limit.op } : undefined;
  const raiser = data.names[snag.raisedBy] ?? '';
  const stepName = (cur?.step?.name ?? '').toLowerCase();
  let props: Omit<DecideProps, 'issueKey'>;

  if (w.decision === 'triage') {
    const lookTrade = data.look?.status === 'ready' ? lookDiscipline(data.look.trade) : undefined;
    const trade = String(data.walk?.trade ?? lookTrade ?? snag.discipline);
    const urgentPick = data.walk ? { urgent: !!data.walk.urgent } : lookTrade ? { urgent: !!data.look?.hazard } : {};
    const needStep = !!data.comeback?.steps.length;
    props = {
      sentence: `Review ${key}: check the trade and room.`,
      // The photo read's questions and the person's answers sit under the raise photo.
      ...(data.look ? { body: <LookThread look={data.look} /> } : {}),
      hazard: !!snag.urgent || isHazard(snag.rawText),
      who: snag.source === 'tenant' ? 'Reported by the owner' : snag.source === 'field' ? `Raised on the phone${raiser ? ` by ${raiser}` : ''}` : raiser ? `Raised by ${raiser}` : undefined,
      primary: {
        label: `Accept as ${TRADE[trade] ?? trade}`,
        testid: 'decide-triage-accept',
        disabledWhy: w.why ?? (!snag.room ? 'Pick the room in the first check box first.' : needStep ? 'Mark the step that failed in the first check box first.' : undefined),
        onClick: async () => { await act('triageSnag', { decision: 'accept', discipline: trade, room: snag.room, ...urgentPick }, 'Accepted as a punch item and sent to the contractor.'); },
      },
      secondary: {
        label: 'Not a defect',
        testid: 'decide-triage-reject',
        reasons: TRIAGE_REASONS,
        onSubmit: async (reason, note) => { await act('triageSnag', { decision: 'reject', reason: reasonText(reason, note) }, 'Marked as not a defect. The owner sees your reason.'); },
      },
      details: (
        <>
          <span className="hl-reported-label">Reported</span>
          <blockquote className="raw">{snag.rawText}</blockquote>
          {snag.reviewedText && <><span className="hl-reported-label">Edited in the walk review</span><blockquote className="raw" data-testid="reviewed-words">{snag.reviewedText}</blockquote></>}
        </>
      ),
    };
  } else if (w.decision === 'witness' && cur) {
    // The card holds the check: the AI check's line, the 6 frames in place of the step photo, and the three ways
    // (Approve, Visit within 24 hours, Reject). What he said and the reasons sit in the step below, one tap away.
    // A crew count, or a visit still to record, takes him to the step first.
    const ins = cur.record?.inspection;
    const needsStep = (cur.step?.crewMax !== undefined && cur.record?.crew !== undefined) || (!!ins?.visit && !ins.findings);
    return (
      <Decide
        issueKey={key}
        sentence={`Check the video of step ${cur.seq}.`}
        body={<><p className="hl-inspect-mark" data-mark={ins?.report?.status === 'ready' ? ins.report.mark : 'none'} data-testid="decide-mark">{markLine(ins)}</p><FrameStrip frames={ins?.frames ?? []} named={ins?.report?.reasons} testid="decide-frames" /></>}
        primary={needsStep
          ? { label: `Check step ${cur.seq}`, testid: 'decide-witness', disabledWhy: w.why, onClick: async () => goTo('step') }
          : { label: `Approve step ${cur.seq}`, testid: 'decide-witness', disabledWhy: w.why, onClick: async () => { await act('witnessStage', { seq: cur.seq, decision: 'witnessed' }, (d: { status: string }) => (d.status === 'claim_pending' ? { kind: 'warning', text: `Step ${cur.seq} approved. An engineer checks the claim next.` } : { kind: 'success', text: `Step ${cur.seq} approved.` })); } }}
        secondary={{ label: 'Reject', testid: 'decide-reject', reasons: REJECT_REASONS, onSubmit: async (reason, note) => { await act('witnessStage', { seq: cur.seq, decision: 'rejected', reason: reasonText(reason, note) }, `Step ${cur.seq} rejected.`); } }}
        {...(ins?.visit ? {} : { tertiary: { label: 'Visit within 24 hours', testid: 'decide-visit', onClick: async () => { await act('inspectVisit', { seq: cur.seq }, `You visit step ${cur.seq} within 24 hours.`); } } })}
      />
    );
  } else if (w.decision === 'claim' && cur) {
    const r = cur.record;
    const s = cur.step;
    const crew = r?.crew !== undefined && s?.crewMax !== undefined && r.crew > s.crewMax;
    const mat = !crew && r?.materialQty !== undefined && !!s?.material && r.materialQty > s.material.max;
    props = {
      sentence: `Check the claim on step ${cur.seq}: ${crew ? 'crew over the allowance' : mat ? `${s!.material!.name.toLowerCase()} over the allowance` : 'over the allowance'}.`,
      // The claim once, on the card: claimed, seen and allowed as bars, a reason, then accept or send back.
      body: <ClaimCard stage={cur} busy={false} act={act} onCard why={w.why} extra={extra} />,
    };
  } else if (w.decision === 'headcount' && cur) {
    props = {
      sentence: `Count the crew on step ${cur.seq}: ${stepName}.`,
      who: cur.recordedByName ? `${cur.recordedByName} recorded it` : undefined,
      primary: { label: 'Count the crew', testid: 'decide-crew', disabledWhy: w.why, onClick: async () => goTo('crew') },
    };
  } else if (w.decision === 'sign') {
    props = {
      sentence: `Every step is proven. Sign and close ${key}.`,
      who: stages.length ? `${stages.length} of ${stages.length} steps proven` : undefined,
      primary: { label: snag.lane === 'quick' ? 'Verify and close' : 'Sign and close', testid: 'decide-sign', disabledWhy: w.why, onClick: async () => { await sign(); } },
      // What the signer reads before signing, one tap away under the card (the band no longer repeats it).
      ...(snag.lane !== 'quick' && data.plan?.status === 'approved' && stages.length ? { details: <ProofStrip data={data} /> } : {}),
    };
  } else if (w.decision === 'plan' && data.plan) {
    const plan = data.plan;
    props = {
      sentence: `Approve the fix plan${data.procedure ? ` from ${procCode(data.procedure.title)}` : ''}.`,
      who: plan.proposalSource === 'agent' ? 'Rovo drafted it' : data.names[plan.proposedBy] ? `${data.names[plan.proposedBy]} proposed it` : undefined,
      // What is signed is on screen: the step names, nothing more (limits and tags sit in the plan under More).
      body: <DecidePlanSteps data={data} findings={legal?.steps} />,
      primary: { label: 'Approve the plan', testid: 'decide-plan', disabledWhy: w.why, onClick: async () => { await act('reviewPlan', { decision: 'approve', removals: [] }, 'The plan is approved, and step 1 is open for the contractor.'); } },
      secondary: { label: 'Send back', testid: 'decide-plan-back', reasons: ['Wrong procedure', 'Other'], onSubmit: async (reason, note) => { await act('reviewPlan', { decision: 'return', reason: reasonText(reason, note) }, 'The plan went back to the person who proposed it.'); } },
      details: <button type="button" className="hl-btn subtle" onClick={() => goTo('plan')}>See the steps, remove one, or return it</button>,
    };
  } else if (w.decision === 'confirm' && data.rca) {
    const rca = data.rca;
    props = {
      sentence: `Confirm the cause: ${String(rca.causeClass).replace(/_/g, ' ')}.`,
      who: data.names[rca.recordedBy] ? `${data.names[rca.recordedBy]} recorded it` : undefined,
      primary: { label: 'Confirm the cause', testid: 'decide-cause', disabledWhy: w.why, onClick: async () => { await act('reviewRca', { decision: 'confirm' }, 'The cause is confirmed.'); } },
      secondary: { label: 'Return', testid: 'decide-cause-return', reasons: ['Photo does not show it', 'Wrong place', 'Other'], onSubmit: async (reason, note) => { await act('reviewRca', { decision: 'return', reason: reasonText(reason, note) }, 'The cause is returned.'); } },
    };
  } else if (w.decision === 'dispute' && data.payer?.dispute) {
    const d = data.payer.dispute;
    props = {
      sentence: `${d.company ?? 'The contractor'} disputes who pays. Uphold the draft or change the cause.`,
      who: data.names[d.by] ? `${data.names[d.by]} disputed it` : undefined,
      body: <DisputeDecide data={data} act={act} why={w.why} />,
    };
    return <Decide issueKey={key} {...props} />;
  } else return null;
  return <Decide issueKey={key} photo={photo} reading={reading} cite={cite} {...(w.decision === 'claim' ? {} : { extra })} {...props} />;
}

/**
 * The dollars a claim decision moves or keeps held, on the rail: the claim's step hatched with its dollars, the sentence
 * with the pay app as the baseline behind a tap. Nothing when no money waits.
 */
function MoneyLine({ rel, stages, seq }: { rel: NonNullable<StageRow['claimRelease']>; stages: StageRow[]; seq: number }) {
  const held = rel.amount + (rel.held ?? 0);
  if (held <= 0) return null;
  const parts = [rel.amount > 0 && `${money(rel.amount, rel.currency)} over the allowance`, rel.held && `${money(rel.held, rel.currency)} for crew not seen`].filter(Boolean).join(', ');
  const sentence = `${money(held, rel.currency)} held on ${rel.label}: ${parts}.`;
  const cells = stages.map((s) => ({ kind: tileKind(s, false), ...(s.seq === seq ? { tag: money(held, rel.currency), title: sentence } : {}) }));
  return <MoneyRow cells={cells} total={money(held, rel.currency)} sentence={sentence} testid="money-line" />;
}

/** A step's rule line: the server's checked finding for it, or "No checked rule here." Nothing without the legal part. */
function StepRule({ legal, stage }: { legal?: PanelLegal; stage?: StageRow }) {
  if (!legal || !stage?.step) return null;
  const ack = legal.flags.find((f) => f.ack && f.scope.kind === 'procedure' && f.scope.stepNo === stage.step?.stepNo)?.ackName;
  return <LegalLine key={`legal-${stage.seq}`} findings={legal.steps[stage.seq] ?? []} ack={ack} />;
}

/** The panel while it loads, in the shape of what comes: the band, the rail of eight cells, the stage photo. */
function ChainSkeleton() {
  return (
    <div className="hl-chain hl-chain-loading" data-testid="chain-loading" aria-busy="true">
      <span className="hl-sr" data-sr role="status">Loading the punch item</span>
      <div className="hl-skel-card">
        <Skeleton height={120} />
        <div className="hl-skel-rail">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height="auto" />)}</div>
      </div>
      <Skeleton className="hl-skel-stage" height="auto" />
    </div>
  );
}

function HandoverLink({ issueKey }: { issueKey: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [m, setM] = useState<string | null>(null);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="hl-btn">Open handover record</a>
  ) : (
    <>
      <button
        className="hl-btn"
        onClick={async () => {
          const r = await call<any>('createHandoverReport', { issueKey });
          if (r.ok) setUrl(r.data.url);
          else setM(r.error.message);
        }}
      >
        Handover record
      </button>
      {m && <span style={{ color: 'var(--hl-open-text)' }}>{m}</span>}
    </>
  );
}

/**
 * The failed step QA marked on a comeback, its earlier marks (corrected, kept), and for QA after triage a way to
 * correct it with a reason. Correcting changes what the grouping rules read; the contractor is not told again.
 */
function ComebackMark({ data, role, busy, act }: TabProps) {
  const back = data.comeback!;
  const marked = back.marked!;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState('');
  const [why, setWhy] = useState('');
  const canCorrect = role === 'qa' && data.snag.triage !== 'pending' && back.steps.length > 0;
  const save = async () => {
    const r = await act('correctComebackStep', { failedStep: step, reason: why }, (d: { stepNo: number }) => ({ kind: 'success', text: `Marked step ${d.stepNo} instead. The old mark stays in the history; the contractor is not told again.` }));
    if (r) { setOpen(false); setStep(''); setWhy(''); }
  };
  return (
    <div className="hl-cb-mark" data-testid="comeback-mark-box">
      <p className="hl-pc-line" data-testid="comeback-mark" title={marked.note}>
        <Icon name="repeat" size={16} />
        {/* The sentence ends with a full stop, so the button's words never run on from it ("failedCorrect"). */}
        <span>Came back after {back.of}: <b>step {marked.stepNo} failed</b>.</span>{' '}
        {canCorrect && !open && <button type="button" className="hl-btn subtle" data-testid="comeback-correct" disabled={busy} onClick={() => setOpen(true)}>Correct the step</button>}
      </p>
      {back.was?.length ? (
        <ul className="hl-cb-was" data-testid="comeback-was" aria-label="Earlier marks">
          {back.was.map((w, i) => <li key={i}><s>Step {w.stepNo}</s> <span>changed by {w.changedBy || 'the site engineer'}: {w.reason}</span></li>)}
        </ul>
      ) : null}
      {open && (
        <div className="hl-picker" data-testid="comeback-correct-form">
          <div className="hl-field">
            <label htmlFor="cb-step">Step that failed ({back.procedureId})</label>
            <select id="cb-step" className="hl-select" value={step} onChange={(e) => setStep(e.target.value)} data-testid="comeback-correct-pick">
              <option value="">Pick a step</option>
              {back.steps.filter((x) => x.stepId !== marked.stepId).map((x) => <option key={x.stepId} value={x.stepId}>{x.stepNo}. {x.name}</option>)}
            </select>
          </div>
          <div className="hl-field">
            <label htmlFor="cb-why">Why the change</label>
            <input id="cb-why" className="hl-input" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="What you found" data-testid="comeback-correct-why" />
          </div>
          <div className="hl-row">
            <button type="button" className="hl-btn primary" data-variant="primary" data-testid="comeback-correct-save" disabled={busy || !step || why.trim().length < 5} onClick={save}>Save the new step</button>
            <button type="button" className="hl-btn subtle" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** An issue made straight in Jira: the gate refuses Done until it is a punch item. QA brings it in (then triages it). */
function BringIn({ issueKey, onDone }: { issueKey: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    const r = await call('bringIntoHoldpoint', { issueKey });
    setBusy(false);
    if (r.ok) onDone();
    else setErr(r.error.message);
  };
  return (
    <section className="hl-card-box" data-testid="bring-in">
      <b>{issueKey} is not in SmartSnagFix yet</b>
      <p style={{ color: 'var(--hl-subtle)', margin: '6px 0 10px' }}>It can't be closed until it is. SmartSnagFix reads the unit and room from its words, then the site engineer checks the trade and room.</p>
      <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={go} data-testid="bring-in-go">Bring into SmartSnagFix</button>
      {err && <div style={{ marginTop: 8 }}><ErrorMsg message={err} /></div>}
    </section>
  );
}

/** The site walk's answers as Rovo passed them: suggestions only, labelled, applied by QA at triage. */
function WalkCard({ walk }: { walk: NonNullable<SnagChain['walk']> }) {
  return (
    <div className="hl-agent rovo" data-testid="walk-card">
      <div className="who">
        <span className="hl-agent-label rovo"><Mark id="penn" size={16} />Penn's suggestion</span>
        <b>Site walk</b>
      </div>
      <p>{walk.photoRead}</p>
      <ul className="hl-walk-qa">
        {walk.qa.map((x, i) => <li key={i}><span>{x.q}</span> <b>{x.a}</b></li>)}
      </ul>
      <p className="sub" data-testid="walk-suggests">
        Suggests {walk.trade ? TRADE[walk.trade] : 'no trade'}{walk.urgent ? ', urgent' : ''}{walk.sameAs ? `, same as ${walk.sameAs}?` : ''}
      </p>
    </div>
  );
}

/** Where the person pointed on the raise photo, when the phone sent it (the raised phase carries it). */
const raiseSpotOf = (data: SnagChain): Spot | undefined => data.phases?.find((p) => p.kind === 'raised')?.spot;

/** One question and its answer on one line, cut short when long; a tap (or Enter) shows all of it, another folds it. */
// Full words, wrapped: an answer is never cut mid-sentence (live 16 Dec: "The AC closet ...").
function QaLine({ q, a, testid }: { q: string; a: string; testid: string }) {
  return (
    <p className="hl-qa-line" data-testid={testid}>
      <span className="q">{q}</span> <b className="a">{a}</b>
    </p>
  );
}

/**
 * The follow-up thread under the raise photo: each question the photo read asked and the person's answer, one line
 * each, in full. A question still open is the last line.
 */
function LookThread({ look }: { look: NonNullable<SnagChain['look']> }) {
  const open = look.question && look.status === 'ready' ? look.question : null;
  if (!look.answers.length && !open) return null;
  return (
    <ul className="hl-qa" data-testid="look-thread" aria-label="Questions at the photo">
      {look.answers.map((x, i) => (
        <li key={i}><QaLine q={x.q} a={x.a} testid={`look-qa-${i}`} /></li>
      ))}
      {open && <li className="asked" data-testid="look-question">Asked on the phone: {open}</li>}
    </ul>
  );
}

/** The phone capture's photo read (Gemma 4 on Workers AI): labelled a suggestion; QA confirms the trade at triage. */
function LookCard({ look }: { look: NonNullable<SnagChain['look']> }) {
  const trade = lookTradeWords(look.trade);
  const waiting = look.status === 'pending' && !look.seen;
  const failed = look.status === 'error' && !look.seen;
  return (
    <div className="hl-agent hl-look" data-testid="look-card" data-status={look.status} aria-live="polite">
      <div className="who">
        <span className="hl-agent-label"><Mark id="iris" size={16} />Iris, photo read (a suggestion)</span>
        {look.hazard && !waiting && <span className="hl-loz danger">Hazard now</span>}
      </div>
      {waiting ? <p data-testid="look-pending">Reading the photo</p> : failed ? <p data-testid="look-error">The photo could not be read. Review it from the words.</p> : (
        <>
          <p data-testid="look-seen">{look.seen}</p>
          {trade && <p className="sub" data-testid="look-trade">Suggests {trade}{look.hazard ? ', urgent' : ''}</p>}
          {look.status === 'pending' && <p className="sub">Reading the answer</p>}
        </>
      )}
      {!look.model.startsWith('sample') && <p className="sub hl-look-src">Read by Google's Gemma 4 at the spot the engineer pointed at. Rovo does not see the photo.</p>}
    </div>
  );
}

function TriageBox({ data, role, busy, act }: TabProps) {
  const { snag, unit } = data;
  const walk = data.walk;
  const look = data.look;
  const lookTrade = look?.status === 'ready' ? lookDiscipline(look.trade) : undefined;
  // The walk's (else the photo read's) trade and urgent flag come prefilled, so accepting is one tap; QA can change either first.
  const [discipline, setDiscipline] = useState(String(walk?.trade ?? lookTrade ?? snag.discipline));
  const [urgent, setUrgent] = useState(walk ? !!walk.urgent : !!(lookTrade && look?.hazard));
  const suggested = !!walk || !!lookTrade;
  const [room, setRoom] = useState(snag.room);
  const [reason, setReason] = useState('');
  // A comeback: QA marks which step of the original item's procedure failed, with a short reason, before routing it.
  const back = data.comeback;
  const [failedStep, setFailedStep] = useState('');
  const [failedReason, setFailedReason] = useState('');
  const needStep = !!back?.steps.length;
  const stepReady = !needStep || (!!failedStep && failedReason.trim().length >= 5);
  return (
    <section className="hl-card-box hl-triage" data-testid="triage">
      <div className="hl-spread">
        <b>{back ? <><Icon name="repeat" size={14} /> Came back after {back.of}</> : snag.source === 'tenant' ? 'Owner report' : 'Raised in Jira'}: check it</b>
      </div>
      {snag.photoKey && <div style={{ margin: '8px 0' }}><PhotoThumb photoKey={snag.photoKey} spot={raiseSpotOf(data)} region={lookRegion(look)} /></div>}
      {role === 'qa' ? (
        <>
          {/* A comeback's one job comes first: which step failed. Then the brief, then trade and room. */}
          {needStep && (
            <div className="hl-picker" data-testid="failed-step">
              <div className="hl-field">
                <label htmlFor="tri-s">Step that failed ({back!.procedureId})</label>
                <select id="tri-s" className="hl-select" value={failedStep} onChange={(e) => setFailedStep(e.target.value)} data-testid="failed-step-pick">
                  <option value="">Pick a step</option>
                  {back!.steps.map((s) => <option key={s.stepId} value={s.stepId}>{s.stepNo}. {s.name}</option>)}
                </select>
              </div>
              <div className="hl-field">
                <label htmlFor="tri-w">Why</label>
                <input id="tri-w" className="hl-input" maxLength={200} value={failedReason} onChange={(e) => setFailedReason(e.target.value)} placeholder="What you found" data-testid="failed-step-why" />
              </div>
            </div>
          )}
          {snag.source === 'tenant' && <ResidentBriefCard issueKey={snag.issueKey} busy={busy} act={act} />}
          {walk && <WalkCard walk={walk} />}
          {look && <LookCard look={look} />}
          <div className="hl-picker">
            <div className="hl-field">
              <label htmlFor="tri-d">Trade</label>
              <select id="tri-d" className="hl-select" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
                {DISCIPLINES.map((d) => <option key={d} value={d}>{TRADE[d]}</option>)}
              </select>
            </div>
            <div className="hl-field">
              <label htmlFor="tri-r">Room</label>
              <select id="tri-r" className="hl-select" value={room} onChange={(e) => setRoom(e.target.value)}>
                {!room && <option value="">{snag.source === 'tenant' ? "Owner didn't say" : 'Pick a room'}</option>}
                {(unit?.rooms ?? [snag.room]).map((r) => <option key={r}>{r}</option>)}
              </select>
            </div>
          </div>
          {suggested && (
            <label className="hl-urgent" data-testid="triage-urgent">
              <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent{walk?.urgent ? ' (the walk said wet or a live hazard)' : !walk && look?.hazard ? ' (the photo read saw a hazard)' : ''}
            </label>
          )}
          <SeverityPick snag={snag} busy={busy} act={act} />
          {/* Accept on its own; "Not a defect" sits with the reason it needs, so the reason never reads as Accept's. */}
          <div className="hl-tri-actions">
            <button className="hl-btn primary" data-variant="primary" data-testid="triage-accept" disabled={busy || !room || !stepReady} onClick={() => act('triageSnag', { decision: 'accept', discipline, room, ...(suggested ? { urgent } : {}), ...(needStep ? { failedStep, failedReason } : {}) }, 'Accepted as a punch item and sent to the contractor.')}>Accept</button>
            <span className="hl-tri-reject">
              <input className="hl-input" placeholder={snag.source === 'tenant' ? 'Reason (the owner sees it)' : 'Reason'} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for rejecting" list="hl-reject-reasons" />
              <datalist id="hl-reject-reasons">
                <option value="Homeowner maintenance, not a defect in the work." />
                <option value="Outside the warranty period for this kind of work." />
                <option value="Damage after handover, not covered." />
                <option value="Checked on site: no defect found." />
              </datalist>
              <button className="hl-btn" disabled={busy} onClick={() => act('triageSnag', { decision: 'reject', reason }, 'Marked as not a defect. The owner sees your reason.')}>Not a defect</button>
            </span>
          </div>
        </>
      ) : (
        <div className="hl-empty" style={{ padding: 8 }}>The site engineer checks this first. Switch to Site engineer.</div>
      )}
    </section>
  );
}

type TabProps = { data: SnagChain; role?: Role; busy: boolean; act: (name: string, p: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string; claimNote?: number })) => Promise<any> };

function usePhoto(issueKey: string) {
  const [photo, setPhoto] = useState<{ photoKey: string; sha: string; preview: string; capturedAt: string } | null>(null);
  const [perr, setPerr] = useState<string | null>(null);
  const onFile = async (f?: File | null) => {
    setPerr(null);
    if (!f) return;
    try {
      const p = await preparePhoto(f);
      const r = await call<{ photoKey: string; sha: string }>('uploadPhoto', { issueKey, dataUrl: p.dataUrl, sha: p.sha });
      if (r.ok) setPhoto({ photoKey: r.data.photoKey, sha: r.data.sha, preview: p.dataUrl, capturedAt: p.capturedAt });
      else setPerr(r.error.message);
    } catch (e) {
      setPerr('That file could not be read as a photo.');
    }
  };
  return { photo, setPhoto, perr, onFile };
}

function CauseTab({ data, role, busy, act, conf }: TabProps & { conf: boolean }) {
  const { snag, rca } = data;
  const [method, setMethod] = useState('moisture reading');
  // Damaged during another repair (R4): the draft is other trade against the repairing work order; the engineer may change it.
  // Penn's draft fills the form, so the engineer checks it rather than types it.
  const [cause, setCause] = useState<CauseClass>(snag.causedBy ? 'other_trade' : data.plan?.proposedCause ?? 'workmanship');
  const [wo, setWo] = useState(snag.causedBy?.woId ?? '');
  const [note, setNote] = useState(data.plan?.agentNote ?? '');
  const [reason, setReason] = useState('');
  const { photo, perr, onFile } = usePhoto(snag.issueKey);
  const canRecord = (role === 'qa' || role === 'contractor') && snag.state === 'raised';
  return (
    <div>
      {rca && rca.status !== 'returned' && (
        <div className="hl-card-box">
          <div className="hl-spread"><b>Root cause: {rca.causeClass.replace('_', ' ')}</b><span className={`hl-loz ${rca.status === 'confirmed' ? 'success' : 'default'}`}>{rca.status}</span></div>
          <p style={{ margin: '6px 0' }}>{rca.note}</p>
          <div style={{ color: 'var(--hl-subtle)' }}>
            Method: {rca.method}, recorded by {data.names[rca.recordedBy]}{rca.confirmedBy ? `, confirmed by ${data.names[rca.confirmedBy]}` : ''}
          </div>
          {rca.status === 'recorded' && (
            <div className="hl-row" style={{ marginTop: 10 }}>
              {(role === 'qa' || role === 'approver') && !conf && (
                <>
                  <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => act('reviewRca', { decision: 'confirm' }, 'The cause is confirmed.')}>Confirm cause</button>
                  <input className="hl-input" style={{ maxWidth: 220 }} placeholder="Reason to return" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <button className="hl-btn" disabled={busy} onClick={() => act('reviewRca', { decision: 'return', reason }, 'The cause is returned.')}>Return</button>
                </>
              )}
              {conf && (
                <>
                  <button className="hl-btn" disabled onClick={() => act('reviewRca', { decision: 'confirm' })}>Confirm cause</button>
                  <span style={{ color: 'var(--hl-open-text)' }}>You recorded this cause, so someone else has to confirm it.</span>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {rca?.status === 'returned' && <div className="hl-msg warning">Cause returned: {rca.returnReason}</div>}
      {canRecord ? (
        <div className="hl-card-box">
          <b>Record root cause</b>
          <div className="hl-field" style={{ marginTop: 8 }}>
            <label htmlFor="m">How you found it</label>
            <input id="m" className="hl-input" value={method} onChange={(e) => setMethod(e.target.value)} />
          </div>
          <div className="hl-field">
            <label htmlFor="c">Cause class</label>
            <select id="c" className="hl-select" value={cause} onChange={(e) => setCause(e.target.value as CauseClass)}>
              {CAUSE_CLASSES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
            </select>
          </div>
          {cause === 'other_trade' && (
            <div className="hl-field">
              <label htmlFor="wo">Work order that caused it</label>
              <select id="wo" className="hl-select" value={wo} onChange={(e) => setWo(e.target.value)}>
                <option value="">Pick a work order</option>
                {data.workorders.map((w) => <option key={w.woId} value={w.woId}>{w.woId} {w.contractorName} ({w.trade})</option>)}
              </select>
            </div>
          )}
          <div className="hl-field">
            <label htmlFor="n">Note</label>
            <textarea id="n" className="hl-textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you found and where" />
          </div>
          <div className="hl-field">
            <label className="hl-btn" style={{ justifySelf: 'start' }}>
              {photo ? 'Retake photo' : snag.photoKey ? 'Use a new photo' : 'Take photo'}
              <input id="ph" type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {photo ? <img className="hl-photo" src={photo.preview} alt="Evidence" /> : snag.photoKey && <span style={{ color: 'var(--hl-subtle)' }}>The capture photo is the evidence.</span>}
            {perr && <ErrorMsg message={perr} />}
          </div>
          <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => act('recordRca', { method, causeClass: cause, causedByWo: wo || undefined, note, photoKey: photo?.photoKey, photoSha: photo?.sha }, 'The cause is recorded, and the site engineer confirms it next.')}>Record cause</button>
        </div>
      ) : (
        !rca && <div className="hl-empty">{role === 'contractor' ? 'The cause can be recorded while the punch item is raised.' : "The site engineer records the root cause here."}</div>
      )}
    </div>
  );
}

/**
 * Where the plan is approved, the procedure's comebacks by the step they failed (the byline's read, procedurePage): a red
 * cell on that step, so the approver sees the pattern before signing. Read only while a plan waits on a decision.
 */
function useCameBack(pageId: string | undefined): Record<number, number> {
  const [cameBack, setCameBack] = useState<Record<number, number>>({});
  useEffect(() => {
    if (!pageId) return;
    void call<{ steps: { n: number; cameBack: number }[] }>('procedurePage', { pageId }).then((r) => r.ok && setCameBack(Object.fromEntries(r.data.steps.filter((x) => x.cameBack > 0).map((x) => [x.n, x.cameBack]))));
  }, [pageId]);
  return cameBack;
}
const backWords = (n: number) => `Came back ${n} ${n === 1 ? 'time' : 'times'} after this step`;
const BackCell = ({ n, testid }: { n?: number; testid: string }) => (n ? <span className="hl-plan-back" data-testid={testid} title={backWords(n)} aria-label={backWords(n)}><Icon name="repeat" size={12} />x{n}</span> : null);

/** The steps the approver signs, each with its comeback cell. */
function DecidePlanSteps({ data, findings }: { data: SnagChain; findings?: Record<number, Finding[]> }) {
  const plan = data.plan!;
  const cameBack = useCameBack(plan.status === 'proposed' ? plan.pageId : undefined);
  const steps = plan.stages.filter((st) => !st.removed).map((st) => { const step = data.procedure?.steps.find((x) => x.stepId === st.stepId); return { seq: st.seq, step, name: step?.name ?? st.stepId }; });
  return <PlanRail procedureId={data.procedure?.procedureId} findings={findings} steps={steps} after={(seq, step) => <BackCell n={step ? cameBack[step.stepNo] : undefined} testid={`decide-back-${seq}`} />} />;
}

function PlanTab({ data, role, busy, act, proposedByMe, onAgent }: TabProps & { proposedByMe: boolean; onAgent: () => void }) {
  const { plan, procedure } = data;
  const [removals, setRemovals] = useState<Record<number, string>>({});
  const cameBack = useCameBack(plan?.status === 'proposed' ? plan.pageId : undefined);
  if (!plan || plan.status === 'returned') {
    return (
      <div className="hl-empty">
        <p>{plan?.status === 'returned' ? 'The plan was returned. Propose a new one.' : 'No fix plan yet.'}</p>
        <div className="hl-row" style={{ justifyContent: 'center' }}>
          <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={onAgent}><Mark id="penn" size={16} />Ask Penn to propose</button>
          <button className="hl-btn" disabled={busy} onClick={() => act('proposeFromProcedure', {}, 'Plan loaded from the procedure as a proposal.')}>Load steps from the procedure</button>
        </div>
      </div>
    );
  }
  const steps = new Map((procedure?.steps ?? []).map((s) => [s.stepId, s]));
  return (
    <div>
      <div className="hl-card-box">
        <div className="hl-spread">
          <b>
            {procedure?.url ? <a href={procedure.url} target="_blank" rel="noreferrer">{procedure.title}</a> : procedure?.title ?? plan.procedureId}
          </b>
          <span className="hl-row hl-plan-marks">
            {/* Only where Rovo really drafted it: in mock mode the same proposal comes from the rule match, with no AI. */}
            {isForge && plan.proposalSource === 'agent' && plan.status === 'proposed' && <span className="hl-agent-label rovo"><Mark id="penn" size={16} />Penn's draft</span>}
            <span className={`hl-loz ${plan.status === 'approved' ? 'success' : 'information'}`}>{plan.status === 'approved' ? 'Approved' : 'Proposed'}</span>
          </span>
        </div>
        <div style={{ color: 'var(--hl-subtle)', marginTop: 4 }}>
          Page version {plan.pageVersion}, proposed by {data.names[plan.proposedBy]}
          {plan.proposalSource === 'agent' ? ' via SmartSnagFix agent' : ''}
          {plan.approvedBy ? `, approved by ${data.names[plan.approvedBy]}` : ''}
          {plan.proposedCause ? `, proposed cause ${plan.proposedCause.replace('_', ' ')}` : ''}
        </div>
        {plan.agentNote && <p style={{ margin: '6px 0 0' }}>{plan.agentNote}</p>}
      </div>
      {/* One row per step: its name and state; the procedure's tags, limit and the approver's remove box one tap away. */}
      <ol className="hl-steps hl-plan-list" aria-label="Steps">
        {plan.stages.map((st) => {
          const s = steps.get(st.stepId);
          const stage = data.stages.find((x) => x.seq === st.seq);
          return (
            // One flat row per step: its number, name, limit and state; the approver's remove box beside it.
            <li key={st.seq} className="hl-plan-row" data-testid={`plan-row-${st.seq}`} style={st.removed ? { opacity: 0.5 } : undefined}>
              <b>{st.seq}</b>
              <span className="hl-plan-name">
                {s?.name ?? st.stepId}
                {/* A critical step: the page's Video check, or the AI's mark with its reason, seen when the plan is approved. */}
                {(s?.witness || st.critical) && <small className="hl-plan-critical" data-testid={`plan-critical-${st.seq}`}><Icon name="camera" size={12} /> {st.critical ?? 'Video check'}</small>}
              </span>
              {s?.limit && <span className="hl-plan-limit">{limitWords(s.limit)}</span>}
              <BackCell n={s ? cameBack[s.stepNo] : undefined} testid={`plan-back-${st.seq}`} />
              {stage && <StageLozenge status={stage.status} />}
              {plan.status === 'proposed' && role === 'approver' && (
                <input type="checkbox" aria-label={`Remove step ${st.seq}`} checked={removals[st.seq] !== undefined} onChange={(e) => setRemovals((r) => { const n = { ...r }; if (e.target.checked) n[st.seq] = 'not needed for this punch item'; else delete n[st.seq]; return n; })} />
              )}
            </li>
          );
        })}
      </ol>
      {plan.status === 'proposed' && (
        <div className="hl-row" style={{ marginTop: 12 }}>
          {role === 'approver' && !proposedByMe && (
            <>
              <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => act('reviewPlan', { decision: 'approve', removals: Object.entries(removals).map(([seq, reason]) => ({ seq: Number(seq), reason })) }, 'The plan is approved, and step 1 is open for the contractor.')}>
                {Object.keys(removals).length ? `Approve without ${Object.keys(removals).length} step(s)` : 'Approve plan'}
              </button>
              <button className="hl-btn" disabled={busy} onClick={() => act('reviewPlan', { decision: 'return' }, 'The plan went back to the person who proposed it.')}>Return</button>
            </>
          )}
          {proposedByMe && (
            <>
              <button className="hl-btn" disabled>Approve plan</button>
              <span style={{ color: 'var(--hl-open-text)' }}>You proposed this plan, so a different engineer has to approve it.</span>
            </>
          )}
          {data.snag.state !== 'rca_confirmed' && <span style={{ color: 'var(--hl-subtle)' }}>Approval needs a confirmed root cause first.</span>}
        </div>
      )}
    </div>
  );
}

/** "Claimed 5 crew, allowance 2", as the server words it. */
const claimLine = (reason?: string) => reason ?? '';

const num = (n: number) => String(Number(n.toFixed(2)));


/** Claimed against allowed, one row per quantity over the procedure's allowance. Plain arithmetic, nothing read from the photo. */
function claimRows(stage: SnagChain['stages'][number]) {
  const r = stage.record;
  const s = stage.step;
  const rows: { claimed: number; allowed: number; unit: string; seen?: number }[] = [];
  // Seen on site: the day's headcount, else the count of the person who confirmed the crew.
  if (r?.crew !== undefined && s?.crewMax !== undefined && r.crew > s.crewMax) rows.push({ claimed: r.crew, allowed: s.crewMax, unit: 'crew', seen: typeof stage.crew?.muster === 'number' ? stage.crew.muster : r.witnessCrew });
  if (r?.materialQty !== undefined && s?.material && r.materialQty > s.material.max) rows.push({ claimed: r.materialQty, allowed: s.material.max, unit: `${s.material.unit} ${s.material.name.toLowerCase()}` });
  return rows;
}

/**
 * The claim as three bars on one scale, in the bill check's bar language: claimed (the part past what was seen or
 * allowed hatched), seen on site, allowed. The number sits beside each bar, so the colour is never the only signal.
 */
function ClaimBars({ row, stage }: { row: ReturnType<typeof claimRows>[number]; stage: StageRow }) {
  const max = Math.max(row.claimed, row.allowed, row.seen ?? 0, 1);
  const w = (n: number) => ({ width: `${(n / max) * 100}%` });
  const proven = Math.min(row.claimed, row.allowed, row.seen ?? row.claimed);
  const confirmed = stage.crew?.confirmed;
  const by = stage.crew?.confirmedBy ?? 'an engineer';
  const bar = (k: string, v: number, parts: { n: number; cls: string }[], note?: React.ReactNode, testId?: string) => (
    <div className="hl-hb" data-testid={testId} data-bar={k}>
      <span className="k">{k}</span>
      <span className="track" data-track aria-hidden="true">{parts.filter((p) => p.n > 0).map((p) => <i key={p.cls} className={p.cls} data-kind={p.cls} style={w(p.n)} />)}</span>
      <span className="v">{num(v)} {row.unit}</span>
      <span className="n">{note}</span>
    </div>
  );
  return (
    <div className="hl-hbars hl-claim-bars">
      {bar('Claimed', row.claimed, [{ n: proven, cls: 'ok' }, { n: row.claimed - proven, cls: 'held' }], <span className="over">{num(row.claimed - row.allowed)} over</span>)}
      {row.seen !== undefined &&
        bar('Seen on site', row.seen, [{ n: row.seen, cls: 'seen' }], confirmed !== undefined && <span data-testid={`witness-count-${stage.seq}`}>{confirmed === row.seen ? `confirmed by ${by}` : `${by} counted ${confirmed}`}</span>, typeof stage.crew?.muster === 'number' ? `muster-count-${stage.seq}` : undefined)}
      {bar('Allowed', row.allowed, [{ n: row.allowed, cls: 'allow' }])}
    </div>
  );
}

/** Accepted: the reason may follow the tap (src/service/service.ts reviewClaim). Sent back: the reason is asked first. */
const ACCEPT_REASONS = ['Extra area opened', 'Access delay'];
const SEND_BACK_REASONS = ['Not justified', 'Count does not match', 'Photo does not show it'];

/**
 * One flagged claim for the engineer: the bars (claimed, seen, allowed), the money and rule lines, then one tap. Accept
 * is named for what it pays; above the allowance the reason is asked after the tap, in the same block (DESIGN_SPEC 3).
 * Send back asks for its reason first. The server decides who may check it (never the recorder).
 */
function ClaimCard({ stage, busy: chainBusy, act: chainAct, onCard, why: blockedWhy, extra }: { stage: SnagChain['stages'][number]; busy: boolean; act: TabProps['act']; onCard?: boolean; why?: string; /** The money line and the rule line, between the bars and the buttons. */ extra?: React.ReactNode }) {
  const [reason, setReason] = useState('');
  const [back, setBack] = useState(false);
  // On the decision card the claim keeps its own busy flag, so a double tap sends one decision.
  const [sending, setSending] = useState(false);
  const busy = chainBusy || sending || !!blockedWhy;
  const act: TabProps['act'] = async (...a) => {
    setSending(true);
    try {
      return await chainAct(...a);
    } finally {
      setSending(false);
    }
  };
  const short = reason.trim().length < 3;
  const rows = claimRows(stage);
  const reasonId = `claim-reason-${stage.seq}`;
  // Above the allowance the server refuses an accept without a reason: a tap on Accept asks for it, here.
  const over = rows.some((r) => r.claimed > r.allowed);
  const [why, setWhy] = useState('');
  const [asking, setAsking] = useState(false);
  const whyBox = useRef<HTMLDivElement>(null);
  const needWhy = over && why.trim().length < 3;
  const rel = stage.claimRelease;
  const labels = claimLabels(rows[0], rel, (n) => money(n, rel?.currency));
  // The button says what it pays; what stays held is the money line above it, said once.
  const [payWords] = labels.accept.split('; ');
  const accept = () => (over
    ? act('reviewClaim', { seq: stage.seq, decision: 'accept', reason: why.trim() }, `Claim on step ${stage.seq} accepted: ${why.trim()}.${rel && rel.amount > 0 ? ` ${money(rel.amount, rel.currency)} moves to proven on ${rel.label}.` : ''}${rel?.held ? ` ${money(rel.held, rel.currency)} stays held until crew evidence.` : ''}`)
    : act('reviewClaim', { seq: stage.seq, decision: 'accept', reason: '' }, () => ({ kind: 'success', text: `Claim on step ${stage.seq} accepted.`, claimNote: stage.seq })));
  const onAccept = () => {
    if (busy) return;
    if (!needWhy) return void accept();
    setAsking(true);
    requestAnimationFrame(() => whyBox.current?.querySelector<HTMLElement>('button')?.focus());
  };
  return (
    <section className="hl-card-box hl-claim" data-testid={`claim-${stage.seq}`} aria-label={`Step ${stage.seq} claim`}>
      {rows.length ? rows.map((row) => <ClaimBars key={row.unit} row={row} stage={stage} />) : <b>{claimLine(stage.record?.claimReason)}</b>}
      {extra}
      {back ? (
        <form className="hl-claim-back" onSubmit={(e) => { e.preventDefault(); if (!short && !busy) void act('reviewClaim', { seq: stage.seq, decision: 'send_back', reason }, `Step ${stage.seq} sent back to the contractor.`); }}>
          <div className="hl-claim-reasons" role="group" aria-label="Why send it back">
            {SEND_BACK_REASONS.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>
            ))}
          </div>
          <label className="hl-sr" data-sr htmlFor={reasonId}>Reason</label>
          <input id={reasonId} className="hl-input" placeholder="Reason the contractor reads" value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={short ? `${reasonId}-why` : undefined} autoFocus />
          <div className="hl-claim-actions">
            <button type="submit" className="hl-btn primary" data-variant="primary" data-testid={onCard ? 'decide-claim-back-send' : `claim-back-send-${stage.seq}`} disabled={busy || short}>Send back</button>
            <button type="button" className="hl-btn subtle" onClick={() => { setBack(false); setReason(''); }}>Cancel</button>
            {short && <span className="hl-why" id={`${reasonId}-why`}>Pick or type a reason</span>}
          </div>
        </form>
      ) : (
        <div className="hl-claim-actions">
          {/* The reason sits in the action bar, above Accept, so a pinned bar never covers it. */}
          {over && asking && (
            <div className="hl-claim-why" ref={whyBox} data-testid={onCard ? 'decide-claim-why' : `claim-why-${stage.seq}`}>
              <p className="hl-claim-ask" id={`${reasonId}-okwhy`}>It is above the allowance. Pick a reason, then Accept.</p>
              <div className="hl-claim-reasons" role="group" aria-label="Why accept above the allowance">
                {ACCEPT_REASONS.map((r) => <button key={r} type="button" aria-pressed={why === r} disabled={busy} onClick={() => setWhy(why === r ? '' : r)}>{r}</button>)}
              </div>
              <label className="hl-sr" data-sr htmlFor={`${reasonId}-ok`}>Other reason</label>
              <input id={`${reasonId}-ok`} className="hl-input" placeholder="Or type a reason" maxLength={300} value={ACCEPT_REASONS.includes(why) ? '' : why} onChange={(e) => setWhy(e.target.value)} />
            </div>
          )}
          <button className="hl-btn primary" data-variant="primary" data-testid={onCard ? 'decide-claim' : `claim-accept-${stage.seq}`} disabled={busy} aria-describedby={asking && needWhy ? `${reasonId}-okwhy` : undefined} onClick={onAccept}>{payWords}</button>
          <button className="hl-btn subtle" data-testid={onCard ? 'decide-claim-back' : `claim-back-${stage.seq}`} disabled={busy} onClick={() => setBack(true)}>{labels.sendBack}</button>
          {blockedWhy && <WhyDisabled why={blockedWhy} />}
        </div>
      )}
    </section>
  );
}

/** After a one-tap accept: the reason, if the engineer wants one on the record. Saved once; skipping it is fine. */
function ClaimNote({ issueKey, seq, onDone }: { issueKey: string; seq: number; onDone: (text: string) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = `claim-note-${seq}`;
  const save = async (text: string) => {
    if (busy || text.trim().length < 3) return;
    setBusy(true);
    const r = await call<{ status: string }>('reviewClaim', { issueKey, seq, decision: 'accept', reason: text.trim() });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onDone(`Claim on step ${seq} accepted: ${text.trim()}.`);
  };
  return (
    <form className="hl-claim-note" data-testid="claim-note" onSubmit={(e) => { e.preventDefault(); void save(note); }}>
      <label htmlFor={id}>Reason (optional)</label>
      <div className="hl-chips hl-claim-reasons" role="group" aria-label="Quick reasons">
        {ACCEPT_REASONS.map((r) => <button key={r} type="button" disabled={busy} onClick={() => save(r)}>{r}</button>)}
      </div>
      <input id={id} className="hl-input" value={note} maxLength={300} onChange={(e) => { setNote(e.target.value); setErr(null); }} />
      <button type="submit" className="hl-btn" data-testid="claim-note-save" disabled={busy || note.trim().length < 3}>Save reason</button>
      {err && <ErrorMsg message={err} />}
    </form>
  );
}

type StageRow = SnagChain['stages'][number];
type StepProps = TabProps & { nextStage?: StageRow };


/** The proof on one recorded step, compact: "photo in app, time from the phone, 2:14 PM, door checked, claimed 5, headcount 3, confirmed by QA 3". */
function ProofMarks({ stage }: { stage: StageRow }) {
  const tz = useContext(ZoneCtx);
  const r = stage.record;
  if (!r) return null;
  return (
    <small className="hl-proof" data-testid={`proof-${stage.seq}`}>
      <Icon name={r.channel === 'whatsapp' ? 'chat' : 'camera'} size={13} />
      {r.capturedSource === 'exif' && r.capturedAt ? (
        <span title="Read on the server from the photo's own data (EXIF). It can be edited, so it raises the bar rather than proves the time">{r.channel === 'whatsapp' ? 'WhatsApp' : 'photo in app'}, time from the photo, {shortTime(r.capturedAt, tz)}</span>
      ) : r.channel === 'whatsapp' && r.capturedAt ? (
        <span title="Sent on WhatsApp at this time. WhatsApp removes the photo's own time, so this is a weaker mark than a photo taken in the app">WhatsApp {shortTime(r.capturedAt, tz)}</span>
      ) : (
        <span title="When the photo was taken in SmartSnagFix, by the phone's clock">{r.capturedAt ? `${r.channel === 'phone' ? 'recorded on the phone' : 'photo in app'}, time from the phone, ${shortTime(r.capturedAt, tz)}` : 'capture time unknown'}</span>
      )}
      {r.hours !== undefined && <span title="Hours the crew said on the phone. For the record only: labor on the pay app is the crew and the daily crew count">{r.hours} h said</span>}
      {r.doorCheck === 'ok' && <span title="Door code checked: the code on this unit's door was entered with the step">door checked</span>}
      {stage.crew && <span title="Crew by source: what the contractor claimed, what the daily crew count counted, and what someone who did not record the step confirmed" data-testid={`crew-line-${stage.seq}`}>{crewLine(stage.crew)}</span>}
      {r.measuredQty !== undefined && stage.step?.quantity && <span title="Measured by the site engineer">measured {r.measuredQty} {stage.step.quantity.unit}{r.areaTag ? `, ${r.areaTag}` : ''}</span>}
    </small>
  );
}

/** Who recorded or who checked a step: initials in a small circle, then the words. No name means nobody has yet. */
function NameChip({ label, name }: { label: string; name?: string }) {
  const initials = (name ?? '').replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <span className={`hl-who${name ? '' : ' none'}`}>
      <span className="hl-who-dot" aria-hidden="true">{initials}</span>
      {name ? `${label} ${name}` : label}
    </span>
  );
}

/** A tile's look: verified, waiting on someone, rejected, the next one to record, or locked behind earlier steps. */
function tileKind(s: StageRow, isNext: boolean): 'done' | 'wait' | 'rejected' | 'next' | 'locked' {
  if (s.status === 'verified') return 'done';
  if (s.status === 'rejected') return 'rejected';
  if (s.status === 'open') return isNext ? 'next' : 'locked';
  if (s.status === 'locked') return 'locked';
  return 'wait';
}
const TILE_ICON = { done: 'check', wait: 'clock', rejected: 'x', next: 'camera', locked: 'lock' } as const;

/**
 * Every step of the approved plan as a strip of photo tiles: recorded steps show their photo, the next step a camera,
 * later steps a lock. Tapping a tile opens its detail under the strip (photo, reading, crew, proof, citation), and the
 * step that needs the viewer opens there by itself: record, witness, confirm the crew or check the claim.
 */
function StepList({ data, role, busy, act, nextStage, done, gateShown, cardSeq, cardClaim, legal }: StepProps & { legal?: PanelLegal; done: boolean; gateShown: boolean; cardSeq?: number; cardClaim?: boolean }) {
  const { stages } = data;
  const inline = (s: StageRow) => {
    if (done) return null;
    if (role === 'contractor' && nextStage?.seq === s.seq) return <RecordForm data={data} role={role} busy={busy} act={act} nextStage={nextStage} />;
    if (role === 'contractor' && s.status === 'claim_pending') return <div className="hl-notice" data-testid={`my-claim-${s.seq}`}>{claimLine(s.record?.claimReason)}. Waiting on the engineer to check your claim.</div>;
    if (role === 'contractor' && s.status === 'witness_pending') return <RecordVideo seq={s.seq} why={s.step?.criticalWhy} sent={!!s.record?.inspection?.frames?.length} send={panelVideo(data.snag.issueKey, s.seq, act)} />;
    if (role === 'qa' && s.status === 'witness_pending') return <CheckVideo data={data} stage={s} act={act} busy={busy} decide={(visit) => <WitnessForm stage={s} busy={busy} act={act} visit={visit} />} />;
    if (role === 'qa' && s.status === 'headcount_pending') return <CrewForm stage={s} busy={busy} act={act} />;
    // The decision card above already holds this claim: the step shows it once, there.
    if ((role === 'qa' || role === 'approver') && s.status === 'claim_pending') return cardClaim && s.seq === cardSeq ? null : <ClaimCard stage={s} busy={busy} act={act} />;
    if (role === 'qa' && s.status === 'verified' && s.record && measuresQty(s.step) && s.record.recordedBy !== data.viewer?.actorId) return <MeasureForm stage={s} busy={busy} act={act} />;
    return null;
  };
  // The step that opens by itself: the first that needs the viewer (not just a measure), else the next to record, else the last recorded.
  const needs = stages.find((s) => (inline(s) || s.seq === cardSeq) && !(s.status === 'verified'));
  // On a proven item the stage opens on the latest step that has a photo, the same one as the "After" above it, not on a drawing.
  const recorded = [...stages].reverse().filter((s) => s.record);
  const auto = (needs ?? (done ? recorded.find((s) => !isDrawn(s.record?.photoKey, s.step?.name)) : nextStage) ?? recorded[0] ?? stages[0])?.seq;
  // A tap picks a step until the steps change (something was recorded or checked), then the screen follows the work again.
  const sig = stages.map((s) => s.status).join(',');
  // An agent's open-screen link can name a step (?step=4): that step opens until the steps change.
  const [picked, setPicked] = useState<{ seq: number; sig: string } | null>(() => {
    const n = Number(new URLSearchParams(location.search).get('step'));
    const s = n > 0 ? stages.find((x) => (x.step?.stepNo ?? x.seq) === n) : undefined;
    return s ? { seq: s.seq, sig } : null;
  });
  const sel = picked && picked.sig === sig ? picked.seq : auto;
  const cur = stages.find((s) => s.seq === sel);
  const open = cur ? inline(cur) : null;
  const cite = cur && data.procedure && cur.step ? { pageId: data.procedure.pageId, pageTitle: data.procedure.title, pageVersion: data.procedure.version, url: data.procedure.url, stepNo: cur.step.stepNo, quote: cur.step.name } : undefined;
  // The record form holds the camera frame, so the stage shows no second photo there. Everywhere else the stage's
  // stamped photo is the one photo, and the card under it (witness, crew, claim) carries none.
  // The decision card above shows this step's photo already; a tap on the tile brings it back here.
  const ownPhoto = (!!open && role === 'contractor' && nextStage?.seq === cur?.seq) || (cur?.seq === cardSeq && !(picked && picked.sig === sig && picked.seq === cur?.seq));
  // Who checked it: the site engineer who approved it, else the engineer who accepted the claim. A step still waiting on a person says so.
  const rec = cur?.record;
  const checkedBy = rec?.witnessDecision === 'witnessed' && cur?.witnessByName ? cur.witnessByName : rec?.claimDecision === 'accepted' ? data.names[rec.claimReviewedBy ?? ''] : undefined;
  const crewRecords = role === 'contractor' && nextStage?.seq === cur?.seq && !done;
  const ruleLine = legal && cur?.step ? <LegalLine key={`legal-${cur.seq}`} findings={legal.steps[cur.seq] ?? []} ack={legal.flags.find((f) => f.ack && f.scope.kind === 'procedure' && f.scope.stepNo === cur.step?.stepNo)?.ackName} /> : null;
  const waitsOnCheck = !!rec && !checkedBy && (cur?.status === 'witness_pending' || cur?.status === 'headcount_pending' || cur?.status === 'claim_pending');
  // A step that became proven while this item was open: its check badge scales in once. Nothing animates on load.
  const seen = useRef<Map<number, string> | null>(null);
  const [fresh, setFresh] = useState<number[]>([]);
  useEffect(() => {
    const before = seen.current;
    if (before) setFresh(stages.filter((s) => s.status === 'verified' && before.get(s.seq) !== 'verified').map((s) => s.seq));
    seen.current = new Map(stages.map((s) => [s.seq, s.status]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return (
    <>
      <div className="hl-rail">
      <ol className="hl-step-list hl-strip" data-testid="steps" aria-label="Steps" data-scroll-x>
        {stages.map((s) => {
          const kind = tileKind(s, nextStage?.seq === s.seq && !done);
          const name = s.step?.name ?? s.stepId;
          return (
            <li key={s.seq} className={`hl-step-row hl-tile ${kind}${nextStage?.seq === s.seq && !done ? ' current' : ''}${sel === s.seq ? ' sel' : ''}${fresh.includes(s.seq) ? ' fresh' : ''}`} data-testid={`step-row-${s.seq}`}>
              <button type="button" aria-pressed={sel === s.seq} aria-controls="step-detail" onClick={() => setPicked({ seq: s.seq, sig })} title={name}>
                <span className="hl-tile-pic">
                  {s.record?.photoKey ? (
                    <PhotoThumb photoKey={s.record.photoKey} hint={s.step?.name} tile />
                  ) : (
                    <span className="hl-tile-ph"><Icon name={TILE_ICON[kind]} size={20} /><small className="hl-sr" data-sr>{kind === 'next' ? (role === 'contractor' ? 'Take photo' : 'Next') : kind === 'wait' ? 'Needs a check' : s.step?.witness ? 'Needs photo and video' : 'Needs photo'}</small></span>
                  )}
                  <span className={`hl-tile-badge ${kind}`} aria-hidden="true" />
                  {s.step?.witness && <span className="hl-tile-hold" title="Video check: hard to verify once covered" aria-hidden="true"><Icon name="camera" size={10} /></span>}
                  {s.addedAfter && <span className="hl-tile-new" title={`Added after ${s.addedAfter} items came back`} data-testid={`added-after-${s.seq}`}><Icon name="repeat" size={12} /><span className="hl-sr" data-sr>Added after {s.addedAfter} comebacks</span></span>}
                  {s.tightened && <span className="hl-tile-new" title={`Tightened from ${s.tightened.from} to ${s.tightened.to} after ${s.tightened.after} items came back`} data-testid={`tightened-${s.seq}`}><Icon name="sliders" size={12} /><span className="hl-sr" data-sr>Tightened after {s.tightened.after} comebacks</span></span>}
                </span>
                <span className="hl-tile-name"><b>{s.seq}</b> <span className="hl-sr" data-sr>{name}</span></span>
                <span className="hl-sr" data-sr><StageLozenge status={s.status} /></span>
              </button>
              {sel !== s.seq && <span className="hl-sr" data-sr><ProofMarks stage={s} /></span>}
            </li>
          );
        })}
      </ol>
      </div>
      {cur && (
        <section className={`hl-step-detail ${tileKind(cur, nextStage?.seq === cur.seq && !done)}${picked ? ' picked' : ''}`} id="step-detail" data-testid="step-detail" aria-label={`Step ${cur.seq}`}>
          <div className="hl-step-detail-head">
            <div>
              <div className="hl-step-detail-title">Step {cur.seq}: {cur.step?.name ?? cur.stepId}</div>
              <div className="hl-step-meta">
                {cur.step?.witness && <span className="hl-step-critical" title={cur.step.criticalWhy}>Video check</span>}
                {cur.addedAfter && <span className="hl-flag" data-testid="added-after">Added after {cur.addedAfter} comebacks</span>}
                {cur.tightened && <span className="hl-flag" data-testid="tightened">{cur.tightened.from} to {cur.tightened.to} after {cur.tightened.after} comebacks</span>}
                {/* With no limit the reading stays a number in words; with one it is the bar below. */}
                {cur.record?.reading !== undefined ? (!cur.step?.limit && <b>{readingWords(null, cur.record.reading)}</b>) : cur.step?.limit ? <span>{limitWords(cur.step.limit)}</span> : null}
                {cite && !gateShown && <Cite m={cite} />}
              </div>
              {cur.record?.reading !== undefined && cur.step?.limit && (
                <div className="hl-step-reading" title={readingWords(cur.step.limit, cur.record.reading)}>
                  <ReadingBar value={cur.record.reading} unit={cur.step.limit.unit} limit={cur.step.limit.value} op={cur.step.limit.op} />
                  {cur.step.limit.period && <span className="hl-step-period">{/drop/i.test(cur.step.limit.unit) ? 'held' : 'after'} {cur.step.limit.period}</span>}
                </div>
              )}
            </div>
            {/* Who recorded it is on the photo stamp; who checked it is the one fact the stamp does not carry. */}
            {cur.record && (checkedBy || waitsOnCheck) && (
              <div className="hl-who-row">
                {checkedBy ? <NameChip label="Checked by" name={checkedBy} /> : <NameChip label="Not checked yet" />}
              </div>
            )}
          </div>
          {/* The step's rule line: meets, off, or no checked rule. A recorded step keeps it in its proof fold. */}
          {!cur.record && !crewRecords && ruleLine}
          {!cur.record?.photoKey && !ownPhoto && (
            <div className="hl-stage-empty">
              <Icon name="camera" size={16} />
              <p><b>{cur.step?.witness ? 'Needs a photo and a video.' : 'Needs a photo.'}</b></p>
            </div>
          )}
          {cur.record?.photoKey && !ownPhoto && (
            <figure className={`hl-stamped${isDrawn(cur.record.photoKey, cur.step?.name) ? ' drawn' : ''}`} key={cur.seq}>
              <PhotoThumb photoKey={cur.record.photoKey} hint={cur.step?.name} big />
              {/* The proof stamp: only facts already stored with the record. */}
              <figcaption className="hl-stamp" data-testid="photo-stamp">
                {data.snag.issueKey}, step {cur.seq}{cur.record.capturedAt ? `\n${shortTime(cur.record.capturedAt, zoneOf(data.rules))}` : ''}{cur.recordedByName ? `${cur.record.capturedAt ? ', ' : '\n'}${cur.recordedByName}` : ''}
              </figcaption>
            </figure>
          )}
          {cur.record && (
            <details className="hl-proof-more">
              <summary>How this photo is proven</summary>
              <ProofMarks stage={cur} />
              {ruleLine}
            </details>
          )}
          {open && <div className="hl-step-inline">{open}</div>}
          {/* The crew's record form keeps its save bar on the first screen: the rule line follows the form. */}
          {!cur.record && crewRecords && ruleLine}
          {/* The wall in section, under the photo and the form so the one action stays first: the layer this step builds, and what is back in place. */}
          {data.procedure && <WallSection procedureId={data.procedure.procedureId} current={cur.seq} proven={stages.filter((s) => s.status === 'verified').map((s) => s.seq)} />}
        </section>
      )}
    </>
  );
}


function RecordForm({ data, busy, act, nextStage }: StepProps & { nextStage: StageRow }) {
  const { snag } = data;
  const [reading, setReading] = useState('');
  const [room, setRoom] = useState(snag.room);
  const [note, setNote] = useState('');
  const { photo, setPhoto, perr, onFile } = usePhoto(snag.issueKey);
  const file = useRef<HTMLInputElement>(null);
  const [crew, setCrew] = useState('');
  const [mat, setMat] = useState('');
  const door = useDoorCode(snag.unitId);
  // What this step releases on the open pay app (the bill rules' own amount), read once the form is on screen.
  const jobs = useCrewMoney(nextStage.seq);
  const rooms = data.unit?.rooms ?? [snag.room];
  const allow = nextStage.step;
  // The crew starts at the allowance, so the usual case is one tap less. Still editable.
  useEffect(() => {
    setCrew(allow?.crewMax !== undefined ? String(allow.crewMax) : '');
  }, [nextStage.seq, allow?.crewMax]);
  // A claim sent back keeps its photo, room and reading: the contractor enters the numbers only.
  const redo = nextStage.status === 'rejected' ? numbersOnlyRedo(nextStage.record, nextStage.step, snag.room) : undefined;
  const needsDoor = !!data.doorCodes && !data.doorToday && !redo && door.code.trim().length < 6;
  const needs = (allow?.crewMax !== undefined && crew === '') || (!!allow?.material && mat === '');
  const over = (allow?.crewMax !== undefined && crew !== '' && Number(crew) > allow.crewMax) || (!!allow?.material && mat !== '' && Number(Number(mat).toFixed(2)) > allow.material.max);
  // The server refuses a step until the hold or cure time before it has run; say so up front, with the clock time.
  const now = isForge ? new Date().toISOString() : previewNow();
  const hold = holdBefore({ snag, plan: data.plan, procedure: data.procedure, records: data.stages.flatMap((s) => (s.record ? [s.record] : [])) }, nextStage.seq, now);
  const why = needs ? `Add the ${allow?.material && mat === '' ? `${allow.material.name.toLowerCase()} used` : 'crew'}` : needsDoor ? 'Enter the door code' : undefined;
  return (
    <div className="hl-step-card" data-testid="record-form">
      {nextStage.status === 'rejected' && <div className="hl-step-count">{redo ? 'Enter the numbers again' : 'Record it again'}</div>}
      <div className="hl-helper hl-evidence">
        <Icon name="camera" size={14} />
        <span>
          {/* One clause: the limit and the hold point are in the step's line above. */}
          {sentence((nextStage.step?.evidence ?? '').split(';')[0].trim() || 'A photo of the step')}
        </span>
      </div>
      {hold && (
        <p className="hl-hold-wait" data-testid="hold-wait" role="status">
          <Icon name="clock" size={16} />
          <span><b>Opens at {clockTime(new Date(Date.parse(now) + hold.leftMs).toISOString(), zoneOf(data.rules))}.</b> Step {hold.seq}'s {hold.period} hold runs first.</span>
        </p>
      )}
      {/* Money on this step: said once loaded; a step with none says nothing. */}
      {(!jobs || jobs[snag.issueKey]?.pieces.some((p) => p.reason === 'proof_missing' && p.seq === nextStage.seq)) && <StepMoney job={jobs ? jobs[snag.issueKey] ?? null : undefined} seq={nextStage.seq} kinds={data.stages.map((s) => tileKind(s, s.seq === nextStage.seq))} />}
      {nextStage.record?.claimDecision === 'sent_back' && <div className="hl-msg warning">Claim sent back: {nextStage.record.claimNote}</div>}
      {rejectReason(nextStage.record) && <div className="hl-msg warning" data-testid="rejected-why">Site engineer: {rejectReason(nextStage.record)}</div>}
      {redo ? (
        <div className="hl-kept" data-testid="kept-photo">
          <PhotoThumb photoKey={redo.photoKey} hint={nextStage.step?.name} big />
          <div className="hl-helper">The photo stays. The engineer sent back the numbers only.</div>
        </div>
      ) : (
        <>
          {/* The camera frame is where the photo will appear. The camera only: the app stamps when the photo was
              taken, so an old photo can't be passed off as new. */}
          <input ref={file} id="sp" type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          {photo && (
            <div className="hl-camframe has">
              <img className="hl-photo big" src={photo.preview} alt="Step photo" />
              <button type="button" className="hl-btn big hl-camera-btn" onClick={() => file.current?.click()}><Icon name="camera" size={20} /> Retake photo</button>
              <div className="hl-cam-stamp" data-testid="photo-stamp">Taken {shortTime(photo.capturedAt, zoneOf(data.rules))}</div>
            </div>
          )}
          {perr && <ErrorMsg message={perr} />}
        </>
      )}
      <div className="hl-record-fields">
        {!redo && data.doorCodes && <DoorField door={door} demoCode={data.demoDoorCode} today={data.doorToday} />}
        {!redo && photo && (
          <div className="hl-field">
            <label htmlFor="pr">Photo taken in</label>
            <select id="pr" className="hl-select" value={room} onChange={(e) => setRoom(e.target.value)}>
              {rooms.map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
        )}
        {nextStage.step?.kind === 'test' && !redo && (
          <div className="hl-field">
            <label htmlFor="rd">Reading ({nextStage.step.limit?.unit})</label>
            <input id="rd" className="hl-input" inputMode="decimal" value={reading} onChange={(e) => setReading(e.target.value)} placeholder={nextStage.step.limit ? limitWords(nextStage.step.limit) : ''} />
          </div>
        )}
        {allow?.crewMax !== undefined && (
          <div className="hl-field">
            <label htmlFor="crew">Crew on this step</label>
            <Stepper id="crew" label="crew" value={crew} onChange={setCrew} min={1} describedBy="crew-h" />
            <span id="crew-h" className="hl-helper">Procedure allows {allow.crewMax}</span>
          </div>
        )}
        {allow?.material && (
          <div className="hl-field">
            <label htmlFor="mat">{allow.material.name} used ({allow.material.unit})</label>
            <input id="mat" className="hl-input" inputMode="decimal" value={mat} onChange={(e) => setMat(e.target.value)} aria-describedby="mat-h" />
            <span id="mat-h" className="hl-helper">Procedure allows {allow.material.max} {allow.material.unit}</span>
          </div>
        )}
        {over && <div className="hl-msg warning" data-testid="over-allowance">Over the allowance: someone on site confirms the crew, then an engineer checks this step.</div>}
        {!redo && (
          <div className="hl-field">
            <label htmlFor="nt">Note (optional)</label>
            <input id="nt" className="hl-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
      </div>
      {redo && !over && <div className="hl-msg info">A corrected claim goes back to the engineer to check.</div>}
      {/* The pinned bar holds the one live action: Take photo until there is a photo, then Record step. On a phone it
          sticks to the bottom; a reason Record waits on sits directly above it. */}
      <div className="hl-savebar">
      {!photo && !redo ? (
        <button type="button" className="hl-btn big primary hl-camera-btn" data-variant="primary" data-testid="record-photo" onClick={() => file.current?.click()}><Icon name="camera" size={20} /> Take photo</button>
      ) : (
      <>
      <span id="record-why" className="hl-savebar-why"><WhyDisabled why={busy ? undefined : why} /></span>
      <button
        className="hl-btn big primary" data-variant="primary"
        disabled={busy || needs || needsDoor}
        aria-describedby="record-why"
        onClick={async () => {
          const seq = nextStage.seq;
          const lim = nextStage.step?.limit ? limitWords(nextStage.step.limit) : '';
          const claim = { ...(crew !== '' ? { crew: Number(crew) } : {}), ...(mat !== '' ? { materialQty: Number(mat) } : {}) };
          const body = redo ? { seq, ...claim } : { seq, photoKey: photo?.photoKey, capturedAt: photo?.capturedAt, pinRoom: room, reading: reading === '' ? undefined : Number(reading), note: note || undefined, ...(data.doorCodes ? { doorCode: door.code } : {}), ...claim };
          // A rejection (wrong room, reading out of limit) comes first: a claim on a rejected step is not what holds it.
          const r = await act('recordStage', body, (d: { status: string; claim?: string }) =>
            d.status === 'rejected'
              ? { kind: 'error', text: room !== snag.room ? `Step ${seq} rejected: the photo was taken in ${room}, not ${snag.room}. Record it again.` : `Step ${seq} rejected: reading ${reading} is outside the limit ${lim}. Fix it and record again.` }
              : d.status === 'headcount_pending'
                ? { kind: 'warning', text: `Step ${seq} recorded. Someone on site confirms the crew next${d.claim ? ', then an engineer checks your claim' : ''}.` }
                : d.claim
                  ? { kind: 'warning', text: `Step ${seq} recorded. ${claimLine(d.claim)}: waiting on the engineer to check your claim.` }
                  : d.status === 'witness_pending'
                    ? { kind: 'success', text: `Step ${seq} recorded. Now record its video.` }
                    : { kind: 'success', text: `Step ${seq} recorded and checked.` },
          );
          if (r) {
            if (data.doorCodes && !redo) door.keep(door.code);
            setPhoto(null);
            setReading('');
            setNote('');
            setMat('');
          }
        }}
      >
        Record step {nextStage.seq}
      </button>
      </>
      )}
      </div>
    </div>
  );
}

/** The site engineer's decision on a critical step: who recorded it, the reading, the crew he saw, then Approve, Visit (when given) or Reject. */
function WitnessForm({ stage: s, busy, act, visit }: { stage: StageRow; busy: boolean; act: TabProps['act']; visit?: React.ReactNode }) {
  const [seen, setSeen] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [measured, setMeasured] = useState('');
  const [area, setArea] = useState('');
  const q = s.step?.quantity;
  return (
    <div className="hl-card-box" data-testid={`witness-${s.seq}`}>
      <p className="hl-witness-line">
        Recorded by {s.recordedByName}{s.record?.reading !== undefined ? `, reading ${readingWords(s.step?.limit ?? null, s.record.reading)}` : ''}
      </p>
      {/* He counts the crew without seeing the contractor's number; a different count goes to an engineer. */}
      {s.step?.crewMax !== undefined && s.record?.crew !== undefined && (
        <div className="hl-field" style={{ maxWidth: 220, marginBottom: 8 }}>
          <label htmlFor={`seen-${s.seq}`}>Crew you saw</label>
          <input id={`seen-${s.seq}`} className="hl-input" inputMode="numeric" value={seen} onChange={(e) => setSeen(e.target.value)} />
        </div>
      )}
      {q && measuresQty(s.step) && <MeasureFields seq={s.seq} unit={q.unit} name={q.name} measured={measured} setMeasured={setMeasured} area={area} setArea={setArea} />}
      <div className="hl-row">
        <button className="hl-btn primary" data-variant="primary" disabled={busy} onClick={() => act('witnessStage', { seq: s.seq, decision: 'witnessed', ...(seen ? { crewSeen: Number(seen) } : {}), ...(measured.trim() ? { measuredQty: measured, areaTag: area } : {}) }, (d: { status: string }) => (d.status === 'claim_pending' ? { kind: 'warning', text: `Step ${s.seq} approved. Your crew count differs from the claim, so an engineer checks it.` } : { kind: 'success', text: `Step ${s.seq} approved.` }))}>Approve step {s.seq}</button>
        {visit}
        <select className="hl-select" style={{ maxWidth: 220 }} aria-label="Reason to reject" value={reason} onChange={(e) => setReason(e.target.value)} data-testid={`reject-reason-${s.seq}`}>
          <option value="">Reason to reject</option>
          {REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}
        </select>
        {reason === 'Other' && <input className="hl-input" style={{ maxWidth: 200 }} placeholder="What is wrong" aria-label="Note for Other" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}
        <button className="hl-btn" disabled={busy || !!rejectWhy(reason, note)} onClick={() => act('witnessStage', { seq: s.seq, decision: 'rejected', reason: reasonText(reason, note.trim()) }, `Step ${s.seq} rejected.`)}>Reject</button>
      </div>
    </div>
  );
}

/** The engineer's measure and the plan area it covers, so the same area is never billed twice. */
function MeasureFields({ seq, unit, name, measured, setMeasured, area, setArea }: { seq: number; unit: string; name: string; measured: string; setMeasured: (v: string) => void; area: string; setArea: (v: string) => void }) {
  return (
    <div className="hl-row hl-measure" style={{ marginBottom: 8 }}>
      <div className="hl-field" style={{ maxWidth: 160 }}>
        <label htmlFor={`measure-${seq}`}>{name} ({unit})</label>
        <input id={`measure-${seq}`} className="hl-input" inputMode="decimal" value={measured} data-testid={`measure-qty-${seq}`} onChange={(e) => setMeasured(e.target.value)} />
      </div>
      <div className="hl-field" style={{ maxWidth: 200 }}>
        <label htmlFor={`area-${seq}`}>Area on the plan (optional)</label>
        <input id={`area-${seq}`} className="hl-input" placeholder="bath floor" value={area} data-testid={`measure-area-${seq}`} onChange={(e) => setArea(e.target.value)} />
      </div>
    </div>
  );
}

/** QA measures a recorded inspection or test step that carries a quantity; the measure wins over the contractor's. */
function MeasureForm({ stage: s, busy, act }: { stage: StageRow; busy: boolean; act: TabProps['act'] }) {
  const r = s.record;
  const [measured, setMeasured] = useState(r?.measuredQty !== undefined ? String(r.measuredQty) : '');
  const [area, setArea] = useState(r?.areaTag ?? '');
  const q = s.step?.quantity;
  if (!q || !r) return null;
  return (
    <details className="hl-card-box hl-measure-box" data-testid={`measure-${s.seq}`}>
      <summary>{r.measuredQty !== undefined ? 'Measure again' : 'Measure'} the {q.name.toLowerCase()}</summary>
      <MeasureFields seq={s.seq} unit={q.unit} name={q.name} measured={measured} setMeasured={setMeasured} area={area} setArea={setArea} />
      <button className="hl-btn primary" data-variant="primary" disabled={busy || measured.trim() === ''} data-testid={`measure-save-${s.seq}`} onClick={() => act('measureStep', { seq: s.seq, measuredQty: measured, areaTag: area }, `Step ${s.seq} measured.`)}>Save measure</button>
    </details>
  );
}

/** Crew seen on site: the site engineer counts the crew on an over-allowance or sampled claim, without seeing the claim. */
function CrewForm({ stage: s, busy, act }: { stage: StageRow; busy: boolean; act: TabProps['act'] }) {
  const [seen, setSeen] = useState('');
  const id = `crew-seen-${s.seq}`;
  return (
    <div className="hl-card-box hl-crew" data-testid={`crew-${s.seq}`}>
      <b>Confirm the crew on step {s.seq}</b>
      <p className="hl-field-help" style={{ margin: '4px 0 8px' }}>Over the allowance, or picked at random (1 step in 5): someone who did not record it counts the crew on site.</p>
      <div className="hl-row">
        <label className="hl-sr" data-sr htmlFor={id}>Crew you saw</label>
        <input id={id} className="hl-input" style={{ width: 120 }} inputMode="numeric" placeholder="Crew you saw" value={seen} onChange={(e) => setSeen(e.target.value)} />
        <button className="hl-btn primary" data-variant="primary" disabled={busy || seen.trim() === ''} onClick={() => act('confirmCrew', { seq: s.seq, crewSeen: Number(seen) }, (d: { status: string }) => (d.status === 'claim_pending' ? { kind: 'warning', text: `Crew on step ${s.seq} confirmed. An engineer checks the claim next.` } : { kind: 'success', text: `Crew on step ${s.seq} confirmed.` }))}>Confirm crew</button>
      </div>
    </div>
  );
}

/** Quick fix: the contractor's after photo; then someone who didn't take it verifies (Sign) or sends it back. */
function QuickFix({ data, role, busy, act }: TabProps) {
  const { snag } = data;
  const { photo, setPhoto, perr, onFile } = usePhoto(snag.issueKey);
  const file = useRef<HTMLInputElement>(null);
  const [reason, setReason] = useState('');
  const door = useDoorCode(snag.unitId);
  const needsDoor = !!data.doorCodes && !data.doorToday && door.code.trim().length < 6;
  const r = data.quickRecord;
  if (snag.state === 'chain_complete') {
    // The contractor already sees the photo and the status; a third "waiting" box adds nothing.
    if (role === 'contractor') return null;
    return (
      <div className="hl-card-box" data-testid="quick-check">
        <b>After photo</b>
        <div style={{ margin: '8px 0' }}><PhotoThumb photoKey={r?.photoKey} hint={snag.rawText} big /></div>
        {role === 'qa' ? (
          <>
            <p className="hl-field-help">If it is not fixed, say why and send it back.</p>
            <div className="hl-row">
              <input className="hl-input" style={{ flex: 1 }} placeholder="Why it's not fixed" aria-label="Why it's not fixed" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="hl-btn" data-testid="quick-reject" disabled={busy || reason.trim().length < 3} onClick={() => act('rejectQuickFix', { reason }, (d: { lane: string }) => ({ kind: 'warning', text: d.lane === 'proven' ? 'Sent back for the full procedure: every step of your procedure applies now.' : 'Sent back to the contractor with your reason.' }))}>Send back</button>
            </div>
          </>
        ) : null}
      </div>
    );
  }
  return (
    <div className="hl-card-box hl-step-card" data-testid="quick-fix">
      <b className="hl-step-title">After photo</b>
      {r?.witnessDecision === 'rejected' && <div className="hl-msg warning">Sent back: {r.note}</div>}
      {role === 'contractor' ? (
        <>
          {data.doorCodes && <DoorField door={door} demoCode={data.demoDoorCode} idPrefix="quick-" today={data.doorToday} />}
          <input ref={file} type="file" accept="image/*" capture="environment" hidden data-testid="quick-file" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className={`hl-btn big hl-camera-btn ${photo ? '' : 'primary'}`} data-variant={(photo) ? undefined : 'primary'} onClick={() => file.current?.click()}><Icon name="camera" size={20} /> {photo ? 'Retake photo' : 'Take photo'}</button>
          {photo && <img className="hl-photo big" src={photo.preview} alt="After" />}
          {perr && <div className="hl-msg error">{perr}</div>}
          <button className={`hl-btn big ${photo ? 'primary' : ''}`} data-variant={(photo) ? 'primary' : undefined} data-testid="quick-save" disabled={busy || !photo || needsDoor} onClick={async () => { const d = await act('recordStage', { seq: 1, photoKey: photo!.photoKey, capturedAt: photo!.capturedAt, ...(data.doorCodes ? { doorCode: door.code } : {}) }, 'After photo sent. The site engineer checks it next.'); if (d) { setPhoto(null); if (data.doorCodes) door.keep(door.code); } }}>Save after photo</button>
          <WhyDisabled why={busy ? undefined : !photo ? 'Take a photo first' : needsDoor ? 'Enter the door code' : undefined} />
        </>
      ) : (
        <p className="hl-field-help">The contractor takes an after photo when it's fixed.</p>
      )}
    </div>
  );
}

type Nearby = { nearby: NearbyContractor[]; homeZip?: string; fictional?: string; scopeContractor?: string };

/**
 * No contractor on the item: QA picks one from "Who can fix this" (ranked by the service for this trade and home), with
 * one Assign button. The work order list is the control only when the ranked list is empty or fails to load, or folded
 * under it for a work order contractor the ranked list leaves out. With neither, one sentence says so.
 * The server decides who may assign and what is valid; this card only sends the pick.
 */
function AssignBox({ data, role, busy, act }: TabProps) {
  const staff = role === 'qa' || role === 'approver';
  const trade = String(data.snag.discipline);
  const { issueKey, unitId } = data.snag;
  const [wo, setWo] = useState('');
  // Only this trade's work orders: the server refuses another trade's (Texas licenses plumbing, electrical and HVAC).
  const list = data.workorders.filter((w) => w.discipline === data.snag.discipline);
  // Each contractor's record, counted from stored items, so QA picks with the history in view (staff only).
  const scores = useScorecards(staff ? issueKey : null);
  const picked = cardFor(scores, wo);

  const [near, setNear] = useState<{ data?: Nearby; error?: string } | null>(null);
  const [pick, setPick] = useState('');
  // Once a fixer job is out, the rings are its fixers, numbered as the owner sees them (round 3, K3).
  const [offers, setOffers] = useState<JobOfferRow[] | null>(null);
  const [why, setWhy] = useState('');
  const findNearby = useCallback(async () => {
    setNear(null);
    // The item's key lets the server rank a contractor who handed it back last.
    const r = await call<Nearby>('nearbyContractors', { trade, unitId, issueKey });
    setNear(r.ok ? { data: r.data } : { error: r.error.message });
  }, [trade, unitId, issueKey]);
  useEffect(() => {
    setPick('');
    setWhy('');
    if (staff) findNearby();
  }, [staff, findNearby]);

  const ranked = near?.data?.nearby ?? [];
  // The picked contractor's work order for this trade: the one that covers this floor when they hold several.
  const theirs = data.workorders.filter((w) => w.contractorName === pick && w.discipline === trade);
  const pickWo = pick ? (data.unit && findWorkOrder(theirs, data.unit, trade)) ?? theirs[0] : undefined;
  const scope = near?.data?.scopeContractor;
  // The floor's contractor handed this item back ("not our work"): picking someone else needs no second reason.
  const disputed = [...data.audit].reverse().find((a) => a.action === 'contractor_disputed')?.detail as { from?: string } | undefined;
  const handedBack = !!scope && data.workorders.some((w) => w.woId === disputed?.from && w.contractorName === scope);
  const needsWhy = !!pickWo && !!scope && pick !== scope && !handedBack;
  const whyNot = busy ? undefined : !pick ? 'Pick a contractor.' : !pickWo ? undefined : needsWhy && why.trim().length < 3 ? 'Say why in a few words.' : undefined;
  // The ranked list is the control once it has rows; until then, and on an error, the work order list is.
  const listOnly = !!near && !ranked.length;
  // Nothing to pick from at all: one sentence, not three.
  const none = listOnly && !near?.error && !list.length;
  // A work order contractor the ranked list leaves out (no base ZIP, say) keeps a way in; else one Assign button only.
  const unranked = list.filter((w) => !ranked.some((r) => r.name === w.contractorName));

  const fallback = list.length ? (
    <>
      <div className="hl-row hl-assign-row">
        <select className="hl-select" aria-label="Work order" value={wo} onChange={(e) => setWo(e.target.value)}>
          <option value="">Pick a contractor</option>
          {/* The record is said once, under the list, for the one picked. */}
          {list.map((w) => <option key={w.woId} value={w.woId}>{w.contractorName}, {w.trade}</option>)}
        </select>
        <button className={`hl-btn${listOnly ? ' primary' : ''}`} data-variant={(listOnly) ? 'primary' : undefined} disabled={busy || !wo} onClick={() => act('assignContractor', { woId: wo }, 'The contractor is assigned.')}>Assign</button>
      </div>
      {picked && <p className="hl-assign-record" data-testid="assign-record">{picked.contractor}: {picked.line}, {picked.detail}</p>}
    </>
  ) : (
    <p className="hl-field-help" data-testid="assign-none">No work order covers {TRADE[trade] ?? trade} yet. Add a {TRADE[trade] ?? trade} contractor in Settings.</p>
  );

  return (
    <div className="hl-card-box hl-assign" data-testid="assign">
      {/* The title follows the list under it: "no contractor" only when there is truly none to pick. */}
      <b data-testid="assign-title">{!staff ? 'No contractor assigned yet' : 'Assign a contractor'}</b>
      {staff && handedBack && <p className="hl-assign-why" data-testid="assign-handed-back">{scope} handed this punch item back. Pick who fixes it.</p>}
      {staff && none ? (
        <p className="hl-field-help" data-testid="assign-none">No {TRADE[trade] ?? trade} contractor covers this yet. Add one in Settings.</p>
      ) : staff ? (
        <>
          <WhoCanFix
            trade={TRADE[trade] ?? trade}
            homeZip={near?.data?.homeZip}
            items={offers?.length ? offers.map(offerRing) : near?.data?.nearby ?? null}
            rule={offers?.length ? 'The fixers this job went to, numbered as the owner sees them.' : undefined}
            value={pick}
            onPick={(name) => { setPick(name); setWhy(''); }}
            error={near?.error}
            onRetry={findNearby}
          >
            {ranked.length > 0 && (
              <div className="hl-assign-act">
                {pick && !pickWo && <p className="hl-nearby-pick" role="status" data-testid="nearby-no-wo"><b>No work order with them yet.</b> {pick} cannot be assigned from here.</p>}
                {needsWhy && (
                  <div className="hl-field">
                    <label htmlFor={`assign-why-${issueKey}`}>{scope} has this floor's work order. Why {pick} instead?</label>
                    <input id={`assign-why-${issueKey}`} className="hl-input" data-testid="nearby-reason" aria-required="true" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder="Closer, and free this week" />
                  </div>
                )}
                <div className="hl-row">
                  <button className="hl-btn primary" data-variant="primary" data-testid="nearby-assign" disabled={busy || !pickWo || (needsWhy && why.trim().length < 3)} onClick={() => pickWo && act('assignContractor', { woId: pickWo.woId, ...(needsWhy ? { reason: why.trim() } : {}) }, 'The contractor is assigned.')}>
                    {pick && pickWo ? `Assign ${pick}` : 'Assign'}
                  </button>
                  <WhyDisabled why={whyNot} />
                </div>
              </div>
            )}
          </WhoCanFix>
          {/* The fixer job for this item: send it to a pick with no work order; the replies and the pick, as the owner sees them. */}
          <Suspense fallback={null}><ItemFixerJob key={offers?.length ? 'job' : pick} issueKey={issueKey} pick={pick && !pickWo ? pick : undefined} fixer={ranked.find((r) => r.name === pick)?.fixer} onJob={setOffers} /></Suspense>
          {listOnly ? fallback : unranked.length > 0 && (
            <details className="hl-assign-other">
              <summary>Not listed above? Pick from the work order list</summary>
              {fallback}
            </details>
          )}
        </>
      ) : (
        <p className="hl-field-help">The site engineer picks one.</p>
      )}
    </div>
  );
}

/**
 * An owner's report is not a statutory notice. QA records the formal notice, the offer and the acceptance.
 * One plain link until it's needed; the dates already recorded sit under Details.
 */
function NoticeBox({ data, busy, act }: TabProps) {
  const { snag } = data;
  const [date, setDate] = useState('');
  const [open, setOpen] = useState(false);
  // One link label at every stage; the date field's own label says which date it is.
  const step: { field: 'notice' | 'offer' | 'accepted'; label: string } | null = !snag.noticeAt
    ? { field: 'notice', label: 'Formal notice received on' }
    : !snag.offerAt
      ? { field: 'offer', label: 'Written offer sent on' }
      : !snag.acceptedAt
        ? { field: 'accepted', label: 'Owner accepted on' }
        : null;
  if (!step) return null;
  if (!open) return <button className="hl-btn subtle" data-testid="notice-open" onClick={() => setOpen(true)}>Record a notice date</button>;
  return (
    <div className="hl-row hl-notice" data-testid="notice">
      <label htmlFor="notice-date">{step.label}</label>
      <input id="notice-date" type="date" className="hl-input" autoFocus value={date} onChange={(e) => setDate(e.target.value)} />
      <button className="hl-btn" disabled={busy || !date} onClick={async () => { await act('setNotice', { date, field: step.field }, 'Saved.'); setDate(''); setOpen(false); }}>Save</button>
      <button className="hl-btn subtle" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}

/** People with a checking role (QA or approver) who did none of the work, teammates first. A suggestion only. */
function Checkers({ issueKey }: { issueKey: string }) {
  const [list, setList] = useState<{ accountId: string; name: string; why: string }[]>([]);
  useEffect(() => {
    call<{ people: { accountId: string; name: string; why: string }[] }>('suggestChecker', { issueKey }).then((r) => r.ok && setList(r.data.people));
  }, [issueKey]);
  if (!list.length) return null;
  return <div className="hl-notice" data-testid="checkers">Who can check it: {list.map((p) => `${p.name} (${p.why})`).join(', ')}. Not anyone who worked on it.</div>;
}

function LaneSwitch({ to, busy, act }: { to: 'quick' | 'proven'; busy: boolean; act: TabProps['act'] }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  if (!open) return <button className="hl-btn subtle" data-testid="lane-switch" onClick={() => setOpen(true)}>{to === 'quick' ? 'Make it a quick fix' : 'Use the full procedure'}</button>;
  return (
    <span className="hl-row" style={{ display: 'inline-flex', marginLeft: 6 }}>
      <input className="hl-input" style={{ width: 180 }} autoFocus placeholder="Why?" value={why} onChange={(e) => setWhy(e.target.value)} />
      <button className="hl-btn" disabled={busy || why.trim().length < 3} onClick={async () => { await act('setLane', { lane: to, reason: why }, to === 'quick' ? 'Switched to quick fix.' : 'Switched to full procedure.'); setOpen(false); }}>Save</button>
    </span>
  );
}
