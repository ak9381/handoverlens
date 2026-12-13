// ?snag=HL-n in the address bar while a punch item is open: Back closes it, Forward and a reload bring it back.
import { useEffect, useRef } from 'react';
import { isForge } from './api';

const urlSnag = () => new URLSearchParams(location.search).get('snag');

/**
 * Opening a punch item pushes one history entry; switching to another replaces it; closing it in the app steps back
 * over the entry it pushed. Off inside Jira: the app is an iframe there and the browser history belongs to Jira.
 */
export function useSnagUrl(snag: string | null, setSnag: (key: string | null) => void): void {
  // The first render runs before a deep link's ?snag= is applied: leave the URL as the page was opened.
  const first = useRef(true);
  useEffect(() => {
    if (isForge) return;
    const onPop = () => setSnag(urlSnag());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [setSnag]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (isForge) return;
    const now = urlSnag();
    if (now === snag) return;
    const url = new URL(location.href);
    if (snag) url.searchParams.set('snag', snag);
    else url.searchParams.delete('snag');
    try {
      if (snag && !now) history.pushState({ hlSnag: true }, '', url);
      else if (!snag && history.state?.hlSnag) history.back();
      else history.replaceState(history.state, '', url);
    } catch {
      /* history blocked (a sandboxed frame): the punch item still opens and closes, only Back and reload lose it */
    }
  }, [snag]);
}
