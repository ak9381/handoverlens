// Tenant (flat owner) view: one flat, plain words, no internal notes, names or who-pays.
// Demo-mode persona inside the app; a real tenant portal (JSM or external) is post-hackathon.
import { useCallback, useEffect, useState } from 'react';
import type { TenantView, TenantSnag } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { preparePhoto } from './photo';
import { ErrorMsg, Spinner } from './ui';

export default function TenantHome() {
  const [v, setV] = useState<TenantView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reporting, setReporting] = useState(() => new URLSearchParams(location.search).has('report'));
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await call<TenantView>('tenantView');
    if (r.ok) setV(r.data);
    else setErr(r.error.message);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!v) return <Spinner />;
  const open = v.snags.filter((s) => s.status.tone === 'open' || s.status.tone === 'fixing');
  const fixed = v.snags.filter((s) => s.status.tone === 'verified');
  return (
    <div className="hl-tenant" data-testid="tenant-home">
      <div className="hl-tenant-col">
        <div className="hl-kicker">Your home</div>
        <h1 className="hl-serif-title big">{v.unit.unitId}</h1>
        <div className="hl-tenant-meta">DemoDev Skyline · Tower A · Floor {v.unit.floor} · Type {v.unit.typeId}</div>

        <section className="hl-tcard cover" data-testid="tenant-cover">
          <b>Your defect cover</b>
          <p>
            {v.possessionDate ? <>Your {v.rules.handoverWord} date was {fmtDate(v.possessionDate, v.rules)}. Problems you report until <b>{fmtDate(v.liabilityEnds, v.rules)}</b> are covered ({v.rules.coverLabel}).</> : `Your ${v.rules.handoverWord} date is not set yet.`}{' '}
            The clocks that apply ({v.rules.label}): {v.rules.clocks.map((c) => `${c.label.toLowerCase()} within ${c.days} days (${c.source})`).join('; ')}.
          </p>
          <small>Information, not legal advice.</small>
        </section>

        <div className="hl-kpis small">
          <div className="hl-kpi fixing"><b>{open.length}</b><span>Being fixed</span></div>
          <div className="hl-kpi verified"><b>{fixed.length}</b><span>Fixed</span></div>
          <div className="hl-kpi"><b>{v.snags.length}</b><span>Total</span></div>
        </div>

        {msg && <div className={`hl-msg ${msg.kind}`} role="status">{msg.text}</div>}
        {reporting ? (
          <ReportForm
            rooms={v.unit.rooms}
            onCancel={() => setReporting(false)}
            onDone={async (ref) => {
              setReporting(false);
              setMsg({ kind: 'success', text: `Thanks. We logged it as ${ref}. The site team will inspect it, and the clock under ${v.rules.label} rules has started.` });
              await load();
            }}
          />
        ) : (
          <button className="hl-btn primary hl-tenant-cta" data-testid="tenant-report-open" onClick={() => { setMsg(null); setReporting(true); }}>Report a problem</button>
        )}

        <h2 className="hl-tenant-h">Your reported problems</h2>
        {v.snags.length === 0 && <div className="hl-cq-empty">No problems reported for this unit.</div>}
        {v.snags.map((s) => <TenantSnagCard key={s.ref} s={s} />)}

        <SignOff v={v} onDone={load} />
        <p className="hl-tenant-foot">You only see your own unit. Internal notes, people's names and costs stay with the site team.</p>
      </div>
    </div>
  );
}

function TenantSnagCard({ s }: { s: TenantSnag }) {
  const [openHist, setOpenHist] = useState(false);
  return (
    <article className={`hl-tcard snag ${s.status.tone}`} data-testid={`tsnag-${s.ref}`}>
      <div className="hl-spread">
        <span className={`hl-tstatus ${s.status.tone}`}>{s.status.label}</span>
        <span className="hl-tdate">{s.fixedAt ? `Fixed ${fmtDate(s.fixedAt)}` : s.overdue ? 'Overdue' : ''}</span>
      </div>
      <b className="room">{s.room}</b>
      <p className="desc">{s.description}</p>
      <p className="detail">{s.status.detail}</p>
      <div className="hl-spread">
        <small>{s.reportedBy === 'you' ? 'You reported this' : 'Found at inspection'} · {fmtDate(s.reportedAt)} · ref {s.ref}</small>
        <button className="hl-btn subtle" style={{ whiteSpace: 'nowrap' }} onClick={() => setOpenHist(!openHist)} aria-expanded={openHist}>{openHist ? 'Hide history' : 'What happened'}</button>
      </div>
      {openHist && (
        <ol className="hl-timeline">
          {s.history.map((h, i) => (
            <li key={i}><time>{fmtDate(h.at)}</time><span>{h.text}</span></li>
          ))}
        </ol>
      )}
    </article>
  );
}

function ReportForm({ rooms, onCancel, onDone }: { rooms: string[]; onCancel: () => void; onDone: (ref: string) => void }) {
  const [room, setRoom] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ dataUrl: string; sha: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="hl-tcard form" data-testid="tenant-report">
      <b>Report a problem</b>
      <span className="hl-label">Where is it?</span>
      <div className="hl-chips" role="group" aria-label="Room">
        {rooms.map((r) => (
          <button key={r} aria-pressed={room === r} onClick={() => setRoom(r)}>{r}</button>
        ))}
      </div>
      <label className="hl-label" htmlFor="t-desc">What do you see?</label>
      <textarea id="t-desc" className="hl-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: water drips under the kitchen sink when the tap runs" />
      <label className="hl-label" htmlFor="t-photo">Photo (helps the site team)</label>
      <input id="t-photo" type="file" accept="image/*" capture="environment" onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        try {
          setPhoto(await preparePhoto(f));
        } catch {
          setErr('That file could not be read as a photo.');
        }
      }} />
      {photo && <img className="hl-photo big" src={photo.dataUrl} alt="Your photo" />}
      {err && <ErrorMsg message={err} />}
      <div className="hl-row" style={{ marginTop: 12 }}>
        <button className="hl-btn primary" data-testid="tenant-report-submit" disabled={busy || !room || text.trim().length < 10} onClick={async () => {
          setBusy(true);
          setErr(null);
          const r = await call<{ ref: string }>('tenantRaiseSnag', { room, description: text, ...(photo ?? {}) });
          setBusy(false);
          if (r.ok) onDone(r.data.ref);
          else setErr(r.error.message);
        }}>Send report</button>
        <button className="hl-btn subtle" onClick={onCancel}>Cancel</button>
        {!room && <small style={{ color: 'var(--hl-subtle)' }}>Pick a room first.</small>}
      </div>
    </section>
  );
}

function SignOff({ v, onDone }: { v: TenantView; onDone: () => void }) {
  const [name, setName] = useState('');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = v.snags.filter((s) => s.status.tone === 'open' || s.status.tone === 'fixing').length;
  return (
    <section className="hl-tcard signoff" data-testid="tenant-signoff">
      <b>Handover sign-off</b>
      {v.ack ? (
        <p data-testid="signoff-done">Signed by <b>{v.ack.name}</b> on {fmtDate(v.ack.at)}. {v.ack.openAtSignOff ? `${v.ack.openAtSignOff} item${v.ack.openAtSignOff > 1 ? 's were' : ' was'} still open and stay${v.ack.openAtSignOff > 1 ? '' : 's'} on the developer's list.` : 'Nothing was open.'}</p>
      ) : (
        <>
          <p>Signing confirms you received the keys to {v.unit.unitId}. {open ? `The ${open} open item${open > 1 ? 's' : ''} above stay${open > 1 ? '' : 's'} on the developer's list and are still covered.` : 'Every reported item is fixed.'}</p>
          <input className="hl-input" placeholder="Your full name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Your full name" />
          <label className="hl-row" style={{ margin: '8px 0', fontSize: 13 }}>
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I confirm the handover of {v.unit.unitId}.
          </label>
          {err && <ErrorMsg message={err} />}
          <button className="hl-btn primary" data-testid="signoff-submit" disabled={!ok || name.trim().length < 2} onClick={async () => {
            const r = await call('tenantAcknowledge', { name, accept: ok });
            if (r.ok) onDone();
            else setErr(r.error.message);
          }}>Sign handover</button>
        </>
      )}
    </section>
  );
}
