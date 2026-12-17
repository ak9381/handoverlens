import { useId, useState } from 'react';
import type { Finding, LegalRule } from '@app/core/legalTypes';
import { Icon } from './icons';
import { LEGAL_LABEL, lineOf, toneOf, worst } from './legalMath';
import './styles/legal.css';

const FOR: Record<LegalRule['binds'], string> = { owner: 'the owner', builder: 'the builder', contractor: 'the contractor', all: 'everyone' };

/** The rule behind a finding: one line in our words, who it is written for, the cite as a link, edition, checked date. */
export function LegalDetail({ finding, id }: { finding: Finding; id?: string }) {
  const r = finding.rule;
  const href = r.url ?? r.page?.url;
  return (
    <div className="hl-legal-detail" id={id} data-testid="legal-detail">
      <p className="hl-legal-sum">{r.summary}</p>
      {r.note && <p>{r.note}</p>}
      <p>Written for {FOR[r.binds]}. {href ? <a href={href} target="_blank" rel="noreferrer">{finding.cite}</a> : finding.cite}</p>
      {r.edition && <p>{r.edition}</p>}
      <p>{r.checked && r.checkedOn ? `Last checked ${r.checkedOn}.` : 'No person has checked this source yet.'}</p>
      <p className="hl-legal-label">{LEGAL_LABEL}</p>
    </div>
  );
}

/** One line under a step or a field: the worst finding first. A tap opens the rule behind it. */
export default function LegalLine({ findings, ack, open: start = false }: { findings: Finding[]; ack?: string; /** Opens the detail on first render. */ open?: boolean }) {
  const [open, setOpen] = useState(start);
  const id = useId();
  const w = worst(findings);
  const text = lineOf(findings, ack);
  return (
    <div className={`hl-legal tone-${toneOf(findings, ack)}`} data-testid="legal-line">
      {w ? (
        <button type="button" className="hl-legal-row" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <Icon name="scale" size={16} />
          <span>{text}</span>
          <Icon name="chevron" size={16} className="hl-legal-chev" />
        </button>
      ) : (
        <p className="hl-legal-row"><Icon name="scale" size={16} /><span>{text}</span></p>
      )}
      {w && open && <LegalDetail finding={w} id={id} />}
    </div>
  );
}
