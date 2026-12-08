// Settings > Contractors > WhatsApp: connect the holdpoint-whatsapp Worker. A Jira admin makes the shared secret here;
// it shows once, to paste into the Worker. The webtrigger URL is this site's own (Forge webTrigger.getUrl).
import { useEffect, useState } from 'react';
import { call } from './api';
import { Why } from './viz';

type Status = { connected: boolean; since?: string; url?: string };

function Copy({ text, label, testId }: { text: string; label: string; testId: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="hl-btn subtle" data-testid={testId} onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); } catch { setDone(false); } }}>
      {done ? 'Copied' : label}
    </button>
  );
}

export default function WhatsAppConnect({ setMsg }: { setMsg: (m: { kind: string; text: string } | null) => void }) {
  const [s, setS] = useState<Status | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  useEffect(() => {
    call<Status>('whatsappSetup').then((r) => r.ok && setS(r.data));
  }, []);
  // Only Jira admins get a status back; everyone else sees nothing here.
  if (!s) return null;
  const generate = async () => {
    const r = await call<{ secret: string; url?: string }>('whatsappGenerateSecret');
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setSecret(r.data.secret);
    setS({ connected: true, url: r.data.url ?? s.url });
  };
  return (
    <div className="hl-rates" data-testid="whatsapp">
      <h3>WhatsApp</h3>
      <div className="hl-onboard-note"><span data-testid="whatsapp-summary">Contractors can record steps by WhatsApp: <b>{s.connected ? 'connected' : 'not connected'}</b>.</span> <Why>The same checks apply as in the portal; contractors can't close, sign or approve anything by WhatsApp.</Why></div>
      <details className="hl-dev-details" data-testid="whatsapp-dev" open={!!secret}>
        <summary>For your developer</summary>
        <ol className="hl-onboard-note">
          <li>
            Webtrigger URL:{' '}
            {s.url ? (
              <>
                <code data-testid="whatsapp-url" style={{ wordBreak: 'break-all' }}>{s.url}</code> <Copy text={s.url} label="Copy URL" testId="whatsapp-copy-url" />
              </>
            ) : (
              'shown on the live site.'
            )}
            <br />In the Worker folder run <code>npx wrangler secret put HOLDPOINT_WEBTRIGGER_URL</code> and paste it.
          </li>
          <li>
            {secret ? (
              <>
                Shared secret (shown once): <code data-testid="whatsapp-secret" style={{ wordBreak: 'break-all' }}>{secret}</code> <Copy text={secret} label="Copy secret" testId="whatsapp-copy-secret" />
              </>
            ) : (
              <button className="hl-btn" data-testid="whatsapp-generate" onClick={generate}>{s.connected ? 'Make a new secret' : 'Make the shared secret'}</button>
            )}
            <br />Then run <code>npx wrangler secret put HOLDPOINT_HMAC_SECRET</code> and paste it.{s.connected && !secret ? ' A new secret stops the old one at once.' : ''}
          </li>
        </ol>
      </details>
    </div>
  );
}
