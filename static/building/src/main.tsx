import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
// One partial per surface, after the foundation so their rules win. Each is owned by one redesign slice.
import './styles/item.css';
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
import './styles/sheet.css';
// The one source of color, type scale and corners, last so its values win.
import './styles/tokens.css';
import { moduleContext, prefetch, type ModuleKind } from './api';
import { ErrorMsg, Spinner } from './ui';
import { SeeOnTower } from './viz';
// One chunk per surface: the issue panel, the setup page, the portal and the gadget each load only their own code, and
// the app page loads the building without the panel's. Each starts loading the moment the page knows which it is.
const load = {
  building: () => import('./PersonaApp'),
  panel: () => import('./Chain'),
  admin: () => import('./Admin'),
  portal: () => import('./PortalStep'),
  gadget: () => import('./VpGadget'),
  procedure: () => import('./ProcedureByline'),
};
const PersonaApp = lazy(load.building);
const Chain = lazy(load.panel);
const Admin = lazy(load.admin);
const PortalStep = lazy(load.portal);
const VpGadget = lazy(load.gadget);
const ProcedureByline = lazy(load.procedure);

/**
 * A screen that throws while it draws, or a chunk that fails to load (a redeploy mid-session, a flaky network), shows
 * this instead of a blank frame. The error goes to the console only.
 */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error('[ssf] screen failed', e);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="hl-page hl-loaderr" data-testid="screen-failed">
        <ErrorMsg message="This screen could not load. Reload to try again." />
        <button type="button" className="hl-btn" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

function App() {
  const [ctx, setCtx] = useState<{ kind: ModuleKind; issueKey?: string; pageId?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    moduleContext()
      .then((c) => {
        void load[c.kind]();
        // The screen's data starts with its code, not after it (one resolver call each).
        if (c.kind === 'building') prefetch('getHome');
        if (c.kind === 'panel' && c.issueKey) prefetch('getIssuePanel', { issueKey: c.issueKey });
        if (c.kind === 'admin') prefetch('getSetup');
        setCtx(c);
      })
      .catch((e) => setErr(String(e)));
  }, []);
  if (err) return <ErrorMsg message={err} />;
  if (!ctx) return <Spinner />;
  // No issue: the error says so, and the one way on is back to the tower.
  if (ctx.kind === 'panel' && !ctx.issueKey) return <div className="hl-panel-error"><ErrorMsg message="Open this panel from a Jira issue." /><SeeOnTower query="" /></div>;
  return (
    <Suspense fallback={<Spinner />}>
      {ctx.kind === 'admin' ? <Admin /> : ctx.kind === 'portal' ? <PortalStep /> : ctx.kind === 'gadget' ? <VpGadget /> : ctx.kind === 'procedure' ? <ProcedureByline pageId={ctx.pageId} /> : ctx.kind === 'panel' ? (
        <div className="hl-panel">
          <Chain issueKey={ctx.issueKey!} inJira />
        </div>
      ) : <PersonaApp />}
    </Suspense>
  );
}

// No StrictMode: drei's <Html> labels lose their inner root under React 19's dev double-mount.
createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);
