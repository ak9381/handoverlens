import { Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
// One partial per surface, after the foundation so their rules win. Each is owned by one redesign slice.
import './styles/panel.css';
import './styles/global.css';
import './styles/dash.css';
import './styles/bills.css';
import './styles/phone.css';
import './styles/home.css';
import './styles/nearby.css';
import './styles/admin.css';
import './styles/procedure.css';
import './styles/vp.css';
import './styles/tower.css';
import { moduleContext, type ModuleKind } from './api';
import VpGadget from './VpGadget';
// Lazy: the Jira dashboard gadget must not load the building, the 3D tower or the dashboard code behind it.
const PersonaApp = lazy(() => import('./PersonaApp'));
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
  if (ctx.kind === 'gadget') return <VpGadget />;
  if (ctx.kind === 'panel') {
    return ctx.issueKey ? (
      <div className="hl-panel">
        <Chain issueKey={ctx.issueKey} inJira />
      </div>
    ) : (
      <ErrorMsg message="Open this panel from a Jira issue." />
    );
  }
  return (
    <Suspense fallback={<Spinner />}>
      <PersonaApp />
    </Suspense>
  );
}

// No StrictMode: drei's <Html> labels lose their inner root under React 19's dev double-mount.
createRoot(document.getElementById('root')!).render(<App />);
