import { useState } from 'react';
import type { PinView } from '@app/core/legalTypes';
import { Icon } from './icons';
import { Notice, type Msg } from './ui';
import { LEGAL_LABEL } from './legalMath';
import './styles/legal.css';

type Kind = PinView['kind'];
const KINDS: { id: Kind; label: string }[] = [{ id: 'hoa', label: 'HOA rules' }, { id: 'subcontract', label: 'A subcontract' }, { id: 'owner', label: "The owner's rules" }];

/** What a page's row says under its title: the problems, the version in force, or what changed in Confluence. */
function state(p: PinView) {
  if (p.problems.length) return 'Fix these rows on the page, then pin it.';
  if (!p.at) return `${p.rules} rules read. A second person pins the page.`;
  if (p.stale && p.stale.version === undefined) return `The page is gone from Confluence. Version ${p.version} stays in force.`;
  if (p.stale) return `Changed since pinned. Version ${p.version} stays in force until someone pins version ${p.stale.version}.`;
  return `Version ${p.version} is in force, pinned by ${p.byName}.`;
}

/**
 * Settings: the site's own rule pages (HOA, subcontract, owner) in Confluence. Draft a page, read its problems, pin it
 * as a second person, see "changed since pinned". The server refuses a pin by the drafter whatever this shows.
 */
export default function SiteRules({ pins, onDraft, onPin }: { pins: PinView[]; onDraft: (kind: Kind) => Promise<void>; onPin: (pageId: string) => Promise<void> }) {
  const [kind, setKind] = useState<Kind>('hoa');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (key: string, fn: () => Promise<void>, done: string) => {
    setBusy(key);
    setMsg(null);
    try { await fn(); setMsg({ kind: 'success', text: done }); } catch (e) { setMsg({ kind: 'error', text: e instanceof Error ? e.message : 'That did not save. Try again.' }); } finally { setBusy(null); }
  };
  return (
    <section data-testid="site-rules" className="hl-set-sec first" aria-labelledby="site-rules-h">
      <h3 id="site-rules-h">Site rules</h3>
      <p className="hl-field-help">Each step and money setting is checked against the pages pinned here.</p>
      {pins.length > 0 && (
        <ul className="hl-legal-pins">
          {pins.map((p) => {
            const canPin = !p.problems.length && (!p.at || p.stale?.version !== undefined);
            const tone = p.problems.length || (p.stale && p.stale.version === undefined) ? 'many' : p.stale || !p.at ? 'some' : 'fixed';
            return (
              <li key={p.pageId} className={`hl-legal-pin tone-${tone}`}>
                <Icon name="doc" size={16} />
                <div>
                  <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a>
                  <p>{state(p)}</p>
                  {p.problems.length > 0 && <ul className="hl-legal-problems">{p.problems.map((x) => <li key={x}>{x}</li>)}</ul>}
                </div>
                {canPin && <button type="button" className="hl-btn" data-testid="site-rules-pin" disabled={busy !== null} onClick={() => void run(p.pageId, () => onPin(p.pageId), `${p.title} is pinned.`)}>{busy === p.pageId ? 'Pinning' : p.at ? 'Pin the new version' : 'Pin this page'}</button>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="hl-set-actions hl-legal-draft">
        <div className="hl-field"><label htmlFor="sr-kind">Draft a rules page for</label>
          <select id="sr-kind" className="hl-select" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        </div>
        <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy !== null} onClick={() => void run('draft', () => onDraft(kind), 'The page is drafted in Confluence. Fill in its table.')}>{busy === 'draft' ? 'Drafting' : 'Draft the page'}</button>
      </div>
      <p className="hl-field-help">{LEGAL_LABEL}</p>
      <Notice msg={msg} />
    </section>
  );
}
