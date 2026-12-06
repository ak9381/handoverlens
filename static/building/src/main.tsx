import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { moduleContext, type ModuleKind } from './api';
import PersonaApp from './PersonaApp';
import Chain from './Chain';
import Admin from './Admin';
import PortalStep from './PortalStep';
import { ErrorMsg, Spinner } from './ui';

function App() {
  const [ctx, setCtx] = useState<{ kind: ModuleKind; issueKey?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    moduleContext().then(setCtx).catch((e) => setErr(String(e)));
  }, []);
  if (err) return <ErrorMsg message={err} />;
  if (!ctx) return <Spinner />;
  if (ctx.kind === 'admin') return <Admin />;
  if (ctx.kind === 'portal') return <PortalStep />;
  if (ctx.kind === 'panel') {
    return ctx.issueKey ? (
      <div className="hl-panel">
        <Chain issueKey={ctx.issueKey} compact />
      </div>
    ) : (
      <ErrorMsg message="Open this panel from a Jira issue." />
    );
  }
  return <PersonaApp />;
}

// No StrictMode: drei's <Html> labels lose their inner root under React 19's dev double-mount.
createRoot(document.getElementById('root')!).render(<App />);
