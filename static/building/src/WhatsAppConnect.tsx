// Settings > Contractors > WhatsApp: connect the holdpoint-whatsapp Worker. A Jira admin makes the shared secret here;
// it shows once, to paste into the Worker. The webtrigger URL is this site's own (Forge webTrigger.getUrl).
import { useEffect, useState, type ReactNode } from 'react';
import { call } from './api';
import { Icon } from './icons';
import { Why } from './viz';

type Status = { connected: boolean; since?: string; url?: string };

export type Msg = { kind: string; text: string } | null;

/**
 * A message that belongs to one action: said to a screen reader when it appears, and placed beside that action.
 * It lives here because this file has no imports from the other setup screens, and all of them use it.
 */
export function Notice({ msg, testId, children }: { msg: Msg; testId?: string; children?: ReactNode }) {
  if (!msg) return null;
  return (
    <div className={`hl-msg hl-said ${msg.kind}`} role={msg.kind === 'error' ? 'alert' : 'status'} data-testid={testId}>
      <Icon name={msg.kind === 'success' ? 'check' : msg.kind === 'info' ? 'info' : 'warning'} size={14} />
      <span>{msg.text}{children}</span>
    </div>
  );
}

function Copy({ text, label, testId }: { text: string; label: string; testId: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  return (
    <button type="button" className="hl-btn" data-testid={testId} onClick={async () => { try { await navigator.clipboard.writeText(text); setState('done'); } catch { setState('failed'); } }}>
      <span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Select it and copy' : label}</span>
    </button>
  );
}

/** A value to paste somewhere else: the code face in a read-only box, one press selects it all, Copy beside it. */
function CopyField({ label, value, valueTestId, copyLabel, copyTestId }: { label: string; value: string; valueTestId: string; copyLabel: string; copyTestId: string }) {
  return (
    <div className="hl-copyfield">
      <span className="hl-field-label" id={`${valueTestId}-label`}>{label}</span>
      <div className="hl-copyfield-row">
        <code data-testid={valueTestId} tabIndex={0} aria-labelledby={`${valueTestId}-label`}>{value}</code>
        <Copy text={value} label={copyLabel} testId={copyTestId} />
      </div>
    </div>
  );
}

export default function WhatsAppConnect({ setMsg, title = 'WhatsApp', level = 3 }: { setMsg: (m: Msg) => void; title?: string; level?: 2 | 3 }) {
  const [s, setS] = useState<Status | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    call<Status>('whatsappSetup').then((r) => r.ok && setS(r.data));
  }, []);
  // Only Jira admins get a status back; everyone else sees nothing here.
  if (!s) return null;
  const generate = async () => {
    const r = await call<{ secret: string; url?: string }>('whatsappGenerateSecret');
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setAsking(false);
    setSecret(r.data.secret);
    setS({ connected: true, url: r.data.url ?? s.url });
  };
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <section className="hl-set-sec hl-wa" data-testid="whatsapp" aria-labelledby="wa-h">
      <H id="wa-h">{title}</H>
      <div className="hl-wa-status">
        <span className={`hl-wa-dot ${s.connected ? 'on' : 'off'}`} aria-hidden="true">{s.connected && <Icon name="check" size={12} />}</span>
        <span data-testid="whatsapp-summary">Contractors can record steps by WhatsApp: <b>{s.connected ? 'connected' : 'not connected'}</b>.</span> <Why>The same checks apply as in the portal; contractors can't close, sign or approve anything by WhatsApp.</Why>
      </div>
      <details className="hl-dev-details" data-testid="whatsapp-dev" open={!!secret}>
        <summary>For your developer</summary>
        <ol className="hl-wa-steps">
          <li>
            {s.url ? (
              <CopyField label="Webtrigger URL" value={s.url} valueTestId="whatsapp-url" copyLabel="Copy URL" copyTestId="whatsapp-copy-url" />
            ) : (
              <p><span className="hl-field-label">Webtrigger URL</span> Shown on the live site.</p>
            )}
            <p>In the Worker folder run <code>npx wrangler secret put HOLDPOINT_WEBTRIGGER_URL</code> and paste it.</p>
          </li>
          <li>
            {secret ? (
              <CopyField label="Shared secret (shown once)" value={secret} valueTestId="whatsapp-secret" copyLabel="Copy secret" copyTestId="whatsapp-copy-secret" />
            ) : asking ? (
              <div className="hl-set-confirm" role="group" aria-label="Make a new secret">
                <p>Make a new secret? WhatsApp stops recording until the Worker has the new one.</p>
                <div className="hl-row">
                  <button type="button" className="hl-btn danger" data-testid="whatsapp-generate" autoFocus onClick={generate}>Make a new secret</button>
                  <button type="button" className="hl-btn" onClick={() => setAsking(false)}>Keep the old one</button>
                </div>
              </div>
            ) : (
              <button type="button" className="hl-btn" data-testid={s.connected ? 'whatsapp-new-secret' : 'whatsapp-generate'} onClick={s.connected ? () => setAsking(true) : generate}>{s.connected ? 'Make a new secret…' : 'Make the shared secret'}</button>
            )}
            <p>Then run <code>npx wrangler secret put HOLDPOINT_HMAC_SECRET</code> and paste it.{s.connected && !secret ? ' A new secret stops the old one at once.' : ''}</p>
          </li>
        </ol>
      </details>
    </section>
  );
}
