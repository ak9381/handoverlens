import { useState } from 'react';
import { FLAT_TYPES, parseUnitId, FLAT_SLOTS, TOWER } from '@app/core/layout';
import { DISCIPLINES, type Discipline } from '@app/core/types';
import { guessDiscipline } from '@app/core/scope';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call } from './api';
import { BUCKET_LABEL, type Bucket } from './colors';

type Props = { unit: PlanUnit; view: PlanView; role?: string; selectedSnag: string | null; onPickSnag: (k: string) => void; onClose: () => void; onCreated: (key: string) => void };

export default function FlatPlan({ unit, view, role, selectedSnag, onPickSnag, onClose, onCreated }: Props) {
  const p = parseUnitId(unit.unitId)!;
  const slot = FLAT_SLOTS.find((s) => s.suffix === p.suffix)!;
  const t = FLAT_TYPES[slot.typeId];
  const [draft, setDraft] = useState<{ room: string; x: number; y: number } | null>(null);
  const [text, setText] = useState('');
  const [disc, setDisc] = useState<Discipline>('plumbing');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const wos = [...new Set(unit.snags.map((s) => s.woId))];
  const contractor = (woId: string) => view.workorders.find((w) => w.woId === woId)?.contractorName;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div className="hl-plan" role="dialog" aria-label={`Unit plan ${unit.unitId}`} data-testid="flat-plan" onClick={(e) => e.stopPropagation()}>
      <button className="close" onClick={onClose} aria-label="Close plan">×</button>
      <div className="kicker"><i />{t.label} · {t.bhk} · {t.carpetSqm} sqm carpet</div>
      <h1>{unit.unitId}</h1>
      <div className="meta">
        {TOWER.name} · Floor {unit.floor} · {unit.openSnags + unit.fixingSnags} open snags{wos.length ? ` · ${wos.join(', ')}` : ''}
      </div>
      <div className="hl-planbox" style={{ aspectRatio: `${t.w} / ${t.d}`, width: `min(100%, calc(52vh * ${t.w / t.d}))` }}>
        {t.rooms.map((r) => (
          <div
            key={r.room}
            className={`hl-room ${r.room === 'Balcony' ? 'balcony' : /bath|kitchen/i.test(r.room) ? 'wet' : 'dry'}`}
            style={{ left: pct(r.x, t.w), top: pct(r.y, t.d), width: pct(r.w, t.w), height: pct(r.h, t.d) }}
            data-room={r.room}
            onClick={(e) => {
              const box = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              if (role !== 'qa') {
                setHint('Switch to QA in the sidebar to raise a punch item here.');
                return;
              }
              setHint(null);
              setDraft({ room: r.room, x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
            }}
          >
            <span className="name">
              {r.room}
              <span className="dim">{r.w.toFixed(1)} × {r.h.toFixed(1)} m</span>
            </span>
          </div>
        ))}
        {unit.snags.map((s, i) => {
          const r = t.rooms.find((x) => x.room === s.room);
          if (!r) return null;
          return (
            <button
              key={s.issueKey}
              className={`hl-pin ${s.bucket}`}
              aria-pressed={selectedSnag === s.issueKey}
              aria-label={`${s.issueKey} ${s.stateLabel}`}
              title={`${s.issueKey}: ${s.rawText}`}
              data-testid={`pin-${s.issueKey}`}
              style={{ left: pct(r.x + r.w * (s.pinX ?? 0.5), t.w), top: pct(r.y + r.h * (s.pinY ?? 0.5), t.d) }}
              onClick={(e) => {
                e.stopPropagation();
                onPickSnag(s.issueKey);
              }}
            >
              <span>{i + 1}</span>
            </button>
          );
        })}
        {draft && (() => {
          const r = t.rooms.find((x) => x.room === draft.room)!;
          return <span className="hl-pin draft" style={{ left: pct(r.x + r.w * draft.x, t.w), top: pct(r.y + r.h * draft.y, t.d) }}><span>+</span></span>;
        })()}
      </div>
      <div className="foot"><span>Plan to scale, rooms in metres</span><span>Click a room to raise a punch item · click a pin to open its fix chain</span></div>
      {hint && <div className="hl-msg info">{hint}</div>}
      {draft && (
        <div className="hl-card-box" style={{ marginTop: 14 }} data-testid="new-snag">
          <b>New punch item in {draft.room}</b>
          <div className="hl-field" style={{ marginTop: 8 }}>
            <label htmlFor="st">What is wrong</label>
            <textarea id="st" className="hl-textarea" value={text} onChange={(e) => { setText(e.target.value); setDisc(guessDiscipline(e.target.value)); }} placeholder="Water stain on wall below shower, damp to touch" />
          </div>
          <div className="hl-field">
            <label htmlFor="sd">Discipline</label>
            <select id="sd" className="hl-select" value={disc} onChange={(e) => setDisc(e.target.value as Discipline)}>
              {DISCIPLINES.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          {err && <div className="hl-msg error">{err}</div>}
          <div className="hl-row">
            <button
              className="hl-btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErr(null);
                const r = await call<{ issueKey: string; woId: string }>('createSnag', { unitId: unit.unitId, room: draft.room, discipline: disc, rawText: text, pinX: draft.x, pinY: draft.y });
                setBusy(false);
                if (!r.ok) return setErr(r.error.message);
                setDraft(null);
                setText('');
                onCreated(r.data.issueKey);
              }}
            >
              Raise snag
            </button>
            <button className="hl-btn" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="hl-plan-snags">
        {unit.snags.map((s, i) => (
          <button key={s.issueKey} className="hl-plan-snag" onClick={() => onPickSnag(s.issueKey)} aria-pressed={selectedSnag === s.issueKey}>
            <b>{i + 1}. {s.issueKey}</b>
            <span>
              {s.room}: {s.rawText}
              <span style={{ display: 'block', fontSize: 12, color: 'var(--hl-subtle)' }}>
                {s.woId} {contractor(s.woId)} · {s.bucket === 'verified' ? 'verified' : `waiting on ${s.waitingOn}`}
              </span>
            </span>
            <span className={`hl-tag ${s.bucket}`}>{s.stateLabel}</span>
          </button>
        ))}
        {unit.snags.length === 0 && <div className="hl-empty">No punch items in this unit. {role === 'qa' ? 'Click a room to raise one.' : ''}</div>}
      </div>
      <div style={{ marginTop: 10, fontSize: 12, color: 'var(--hl-subtle)' }}>
        Status: <span className={`hl-tag ${unit.worst}`}>{BUCKET_LABEL[unit.worst as Bucket]}</span>
      </div>
    </div>
  );
}
