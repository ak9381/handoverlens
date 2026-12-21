// open-screen: the screens an agent can take a person to. Agents only navigate: the link opens a screen, a person acts.
// Each screen is a query on the SmartSnagFix page that the app reads on open (Building.tsx, forwarded by api.ts).

export const SCREENS = ['tower', 'unit', 'floor', 'item', 'replay', 'money', 'money-lines', 'rules', 'rework', 'agents', 'schedule', 'crew', 'contractors', 'owners', 'door-codes', 'settings', 'procedure-changes', 'owner-next'] as const;
export type Screen = (typeof SCREENS)[number];

/** What a screen needs: a unit (unit), a floor (floor), an item (item, replay); a step (item) and a contractor (contractors) narrow it. */
export type ScreenTarget = { unitId?: string; flat?: string; floor?: number; issueKey?: string; step?: number; contractor?: string; /** A procedure id, for procedure-changes: that change's card. */ change?: string };

const LENS: Partial<Record<Screen, string>> = { tower: 'items', money: 'bills', rules: 'rules', rework: 'vp', agents: 'agents', schedule: 'schedule', crew: 'crew', contractors: 'contractors', owners: 'owners' };

/** The query and the link words for a screen, or what is missing. */
export function screenLink(screen: Screen, t: ScreenTarget): { query: string; words: string } | { missing: string } {
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  if (screen === 'contractors' && t.contractor) return { query: q({ tab: 'contractors', pick: t.contractor }), words: `Show ${t.contractor} on the tower` };
  if (LENS[screen]) return { query: q({ tab: LENS[screen]! }), words: screen === 'tower' ? 'Open the tower' : `Show the ${screen} on the tower` };
  switch (screen) {
    case 'money-lines':
      return { query: q({ tab: 'bills', lines: '1' }), words: 'Show the pay app lines' };
    case 'unit':
      return t.unitId ? { query: q({ flat: t.unitId }), words: `Show Unit ${t.flat ?? t.unitId} on the tower` } : { missing: 'a unit, for example 1401' };
    case 'floor':
      return t.floor && t.floor > 0 ? { query: q({ floor: String(t.floor) }), words: `Show floor ${t.floor} on the tower` } : { missing: 'a floor number' };
    case 'item':
    case 'replay':
      if (!t.issueKey || !t.unitId) return { missing: 'a punch item key, for example HL-30' };
      if (screen === 'item' && t.step) return { query: q({ flat: t.unitId, snag: t.issueKey, step: String(t.step) }), words: `See step ${t.step} of ${t.issueKey} on the tower` };
      return screen === 'item'
        ? { query: q({ flat: t.unitId, snag: t.issueKey }), words: `See ${t.issueKey} on the tower` }
        : { query: q({ flat: t.unitId, snag: t.issueKey, replay: '1' }), words: `Watch the repair of ${t.issueKey}` };
    case 'door-codes':
      return { query: q({ doors: '1' }), words: 'Open the door codes' };
    case 'settings':
      return { query: q({ settings: '1' }), words: 'Open Settings' };
    case 'procedure-changes':
      return t.change ? { query: q({ tab: 'site', change: t.change }), words: `Open the change to ${t.change}` } : { query: q({ tab: 'site' }), words: 'Open the procedure changes' };
  }
  return { missing: 'a screen' };
}

const LIST_TABS = ['site', 'overview', 'agent'];
/**
 * What a move (an agent's open-screen or a link) does to the tower page: a list tab opens that list; a change opens its
 * card over the Rework lens; anything else (a lens, a unit, an item) is on the tower, so the page goes back to it first.
 */
export function screenMove(query: string): { view: 'list' | 'tower'; tab?: string; change?: string } {
  const q = new URLSearchParams(query);
  const change = q.get('change');
  if (change) return { view: 'tower', tab: 'vp', change };
  const tab = q.get('tab');
  if (tab && LIST_TABS.includes(tab)) return { view: 'list', tab };
  return tab ? { view: 'tower', tab } : { view: 'tower' };
}

/** The person's own channel: an agent's open-screen moves the SmartSnagFix page they have open (Forge Realtime). */
export const screenChannel = (accountId: string) => `ssf-screen-${accountId.replace(/[^A-Za-z0-9_-]/g, '-')}`;

/** The agents that can drive the screen; the name only labels the cursor the person sees, it grants nothing. */
export const DRIVERS = ['penn', 'janus', 'portia', 'iris', 'vera'] as const;
export type Driver = (typeof DRIVERS)[number];
export const driverOf = (v: unknown): Driver => (DRIVERS.includes(String(v ?? '').toLowerCase() as Driver) ? (String(v).toLowerCase() as Driver) : 'penn');
