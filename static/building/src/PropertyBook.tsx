// The property book: the building on Confluence pages people read and edit. A person accepts or rejects each page
// edit before it changes anything, and Rovo answers about the building from the same pages, citing page and version.
import { useEffect, useState } from 'react';
import type { BookAnswer, BookChange, BookPage, BookPageChanges } from '@app/core/propertyBook';
import type { PlanView } from '@app/service/service';
import { askAgent, call } from './api';
import { Icon } from './icons';
import { Mark } from './agentMarks';

type Msg = { kind: 'success' | 'error' | 'warning' | 'info'; text: string } | null;
const words = (c: BookChange) => `${c.kind === 'add' ? 'Added' : 'Removed'} ${c.room}`;
const idOf = (pageId: string, c: BookChange) => `${pageId}|${c.kind}|${c.room}`;

/**
 * manage: Settings, where the admin sees every page and checks people's page edits. Elsewhere (the done screen) the
 * card is one link to the book (its children stay in Confluence) and the Rovo question.
 */
export function PropertyBookCard({ manage }: { manage?: boolean } = {}) {
  const [pages, setPages] = useState<BookPage[] | null>(null);
  const [unit, setUnit] = useState<string>();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [changes, setChanges] = useState<BookPageChanges[] | null>(null);
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [applied, setApplied] = useState<Record<string, Msg>>({});
  const [answer, setAnswer] = useState<BookAnswer | null>(null);
  const [askMsg, setAskMsg] = useState<string | null>(null);

  const load = async () => {
    const [s, v] = await Promise.all([call<{ book?: BookPage[] }>('propertySummary'), call<PlanView>('getPlanView')]);
    setPages(s.ok ? (s.data.book ?? []) : []);
    if (!s.ok) setMsg({ kind: 'error', text: s.error.message });
    // The plan view lists units by floor, then number: the first one that is not a common area.
    if (v.ok) setUnit(v.data.units.find((u) => u.typeId !== 'common')?.flat);
  };
  useEffect(() => { load(); }, []);

  const write = async () => {
    setBusy('write');
    const r = await call<{ pages: BookPage[] }>('writePropertyBook').finally(() => setBusy(''));
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setPages(r.data.pages);
    setMsg({ kind: 'success', text: `${r.data.pages.length} pages in Confluence.` });
  };
  const check = async () => {
    setBusy('check');
    setMsg(null);
    const r = await call<{ pages: BookPageChanges[] }>('checkPropertyBook').finally(() => setBusy(''));
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setChanges(r.data.pages);
    setChoice({});
    setApplied({});
  };
  const apply = async (p: BookPageChanges) => {
    setBusy(p.pageId);
    const decisions = p.changes.map((c) => ({ ...c, accept: choice[idOf(p.pageId, c)] }));
    const r = await call<{ rooms: string[] }>('applyBookChanges', { pageId: p.pageId, version: p.version, decisions }).finally(() => setBusy(''));
    if (!r.ok) return setApplied({ ...applied, [p.pageId]: { kind: 'error', text: r.error.message } });
    setChanges((cs) => cs?.filter((x) => x.pageId !== p.pageId) ?? null);
    setMsg({ kind: 'success', text: `${p.title} applied. Rooms now: ${r.data.rooms.join(', ')}.` });
  };
  const ask = async () => {
    if (!unit) return;
    setAnswer(null);
    setAskMsg(null);
    const r = await askAgent(`What rooms does unit ${unit} have? Cite the property book page.`);
    if (r === 'opened') return setAskMsg(`Rovo is open with the question about unit ${unit}.`);
    if (r === 'unavailable') return setAskMsg('Rovo is not on for this site.');
    // Local preview: the same read the Rovo action makes.
    setBusy('ask');
    const a = await call<BookAnswer>('readPropertyBook', { unit }).finally(() => setBusy(''));
    if (!a.ok) return setAskMsg(a.error.message);
    setAnswer(a.data);
  };

  if (!pages) return null;
  return (
    <section className="hl-book" data-testid="property-book" aria-labelledby="book-h">
      <h3 id="book-h"><Icon name="doc" size={16} />Property book</h3>
      {manage && <p className="hl-book-lead">Your building as Confluence pages. People edit them; you accept each change.</p>}
      {pages.length && !manage ? (
        <p className="hl-book-one">
          <a data-testid="book-page" href={(pages.find((p) => /property book$/i.test(p.title)) ?? pages[0]).url} target="_blank" rel="noreferrer">Open the property book ({pages.length} {pages.length === 1 ? 'page' : 'pages'})</a>
        </p>
      ) : pages.length ? (
        <ul className="hl-book-pages">
          {pages.map((p) => (
            <li key={p.pageId}>
              <a data-testid="book-page" href={p.url} target="_blank" rel="noreferrer">{p.title}</a>
            </li>
          ))}
        </ul>
      ) : (
        <div className="hl-row">
          <span className="hl-book-none">No pages yet.</span>
          <button type="button" className="hl-btn" data-testid="book-write" disabled={busy === 'write'} onClick={write}>{busy === 'write' ? 'Writing…' : 'Write the property book'}</button>
        </div>
      )}
      {pages.length > 0 && (
        <div className="hl-row hl-book-actions">
          {manage && <button type="button" className="hl-btn" data-testid="book-check" disabled={busy === 'check'} onClick={check}>{busy === 'check' ? 'Checking…' : 'Check page changes'}</button>}
          <button type="button" className="hl-btn" data-testid="book-ask" disabled={!unit || busy === 'ask'} onClick={ask}><Mark id="penn" size={16} />Ask Penn about a room</button>
        </div>
      )}
      {msg && <div className={`hl-msg ${msg.kind}`} role={msg.kind === 'error' ? 'alert' : 'status'}>{msg.text}</div>}
      {changes && !changes.length && <p className="hl-book-none" data-testid="book-nochange" role="status">No changes on the pages.</p>}
      {changes?.map((p) => {
        const ready = !p.problems.length && p.changes.every((c) => choice[idOf(p.pageId, c)] !== undefined);
        return (
          <div key={p.pageId} className="hl-book-diff" data-testid="book-diff">
            <p className="hl-book-diff-head"><a href={p.url} target="_blank" rel="noreferrer">{p.title}</a><span>version {p.version}</span></p>
            {p.problems.map((t) => <div key={t} className="hl-msg warning" role="status"><Icon name="warning" size={14} />{t}</div>)}
            <ul className="hl-book-changes">
              {p.changes.map((c) => {
                const id = idOf(p.pageId, c);
                return (
                  <li key={id} data-testid="book-change">
                    <span>{words(c)}</span>
                    <div className="hl-pick" role="group" aria-label={words(c)}>
                      <button type="button" aria-pressed={choice[id] === true} onClick={() => setChoice({ ...choice, [id]: true })}>Accept</button>
                      <button type="button" aria-pressed={choice[id] === false} onClick={() => setChoice({ ...choice, [id]: false })}>Reject</button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="hl-row">
              <button type="button" className="hl-btn" data-testid="book-apply" disabled={!ready || busy === p.pageId} aria-describedby={ready ? undefined : `why-${p.pageId}`} onClick={() => apply(p)}>{busy === p.pageId ? 'Applying…' : 'Apply'}</button>
              {!ready && <span className="hl-wiz-sum" id={`why-${p.pageId}`}>{p.problems.length ? 'Fix the page first.' : 'Accept or reject each change.'}</span>}
            </div>
            {applied[p.pageId] && <div className={`hl-msg ${applied[p.pageId]!.kind}`} role="alert">{applied[p.pageId]!.text}</div>}
          </div>
        );
      })}
      {askMsg && <div className="hl-msg info" role="status"><Icon name="info" size={14} />{askMsg}</div>}
      {answer && (
        <div className="hl-book-answer" data-testid="book-answer" role="status">
          <span className="hl-agent-label rovo"><Mark id="penn" size={16} />Penn, Rovo action</span>
          <p>{answer.answer}</p>
          {answer.pendingEdits.map((e) => <p key={e.title} className="hl-book-pending">People changed {e.title}: {e.changes.map(words).join(', ')}. Not accepted yet.</p>)}
          {answer.citations.length > 0 && (
            <p className="hl-book-cites">
              {answer.citations.map((c) => <a key={c.url + c.version} className="hl-cite-tag" href={c.url} target="_blank" rel="noreferrer">{`${c.title}, version ${c.version}`}</a>)}
            </p>
          )}
          {answer.hidden > 0 && <p className="hl-book-pending">{answer.hidden} {answer.hidden === 1 ? 'page' : 'pages'} you cannot read left out.</p>}
        </div>
      )}
    </section>
  );
}
