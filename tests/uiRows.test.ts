// List rows lead with a photo: the server's row photo (raise photo, else the latest step photo) and the scope it
// rides in (the dashboard is the developer's, a contractor's queue only its own work orders).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { rowPhoto } from '../src/service/service';
import { makeService } from './helpers';
import type { Persona } from '../src/core/types';

const me = { accountId: 'akash' };

describe('row photo', () => {
  it('is the raise photo when the item has one', () => {
    expect(rowPhoto({ photoKey: 'HL-1/abc', rawText: 'Leak under the sink' }, [{ record: { photoKey: 'HL-1/step' }, step: { name: 'Open up' } }])).toEqual({ photo: { key: 'HL-1/abc', hint: 'Leak under the sink' } });
  });
  it('falls back to the latest recorded step photo, named by its step', () => {
    const stages = [{ record: { photoKey: 'seed/HL-3/1' }, step: { name: 'Shut off' } }, { record: { photoKey: 'seed/HL-3/2' }, step: { name: 'Open up' } }, { step: { name: 'Membrane' } }];
    expect(rowPhoto({ rawText: 'Leak' }, stages)).toEqual({ photo: { key: 'seed/HL-3/2', hint: 'Open up' } });
  });
  it('is left out when there is no photo at all', () => {
    expect(rowPhoto({ rawText: 'Leak' }, [{ step: { name: 'Shut off' } }])).toEqual({});
    expect(rowPhoto({ rawText: 'Leak' })).toEqual({});
  });
});

describe('row photos in the lists', () => {
  async function seeded() {
    const ctx = makeService();
    const r = await ctx.svc.seedDemo(me, {});
    if (!r.ok) throw new Error(JSON.stringify(r));
    const persona = async (p: Persona, extra: { company?: string; unitId?: string } = {}) => expect((await ctx.svc.setPersonaView(me, { persona: p, ...extra })).ok).toBe(true);
    return { ...ctx, persona };
  }

  it('the waiting list carries a photo and the source for rows that have one', async () => {
    const { svc } = await seeded();
    const d = await svc.getDashboard(me);
    if (!d.ok) throw new Error(JSON.stringify(d));
    expect(d.data.approvals.some((a) => a.photo?.key)).toBe(true);
    for (const a of d.data.approvals) {
      expect(['qa', 'tenant', 'field']).toContain(a.source);
      if (a.photo) expect(a.photo.key.startsWith('seed/') || a.photo.key.startsWith(`${a.issueKey}/`)).toBe(true);
    }
  });

  it("a contractor's queue carries photos of its own work orders only", async () => {
    const { svc, store, persona } = await seeded();
    const wos = await store.listWorkOrders();
    const company = wos[0].contractorName;
    await persona('contractor', { company });
    const q = await svc.contractorQueue(me);
    if (!q.ok) throw new Error(JSON.stringify(q));
    const mine = new Set(wos.filter((w) => w.contractorName === company).map((w) => w.woId));
    expect(q.data.items.length).toBeGreaterThan(0);
    for (const i of q.data.items) {
      expect(mine.has(i.woId)).toBe(true);
      if (i.photo) expect(i.photo.key.includes(i.issueKey)).toBe(true);
    }
    // The dashboard with its photos stays the developer's.
    expect((await svc.getDashboard(me)).ok).toBe(false);
  });

  it('bill rows carry the step photo', async () => {
    const { svc } = await seeded();
    const b = await svc.billStatement(me, {});
    if (!b.ok) throw new Error(JSON.stringify(b));
    const rows = b.data.statements.flatMap((s) => s.rows);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((r) => r.photoKey?.includes(r.issueKey))).toBe(true);
  });
});

// ---------- the list rows in the UI (static/building/src/Rows.tsx, RunningBill.tsx), rendered without a browser ----------
vi.mock('@app/core/state', () => import('../src/core/state'));
vi.mock('@app/core/bill', () => import('../src/core/bill'));
vi.mock('@app/core/rera', () => import('../src/core/rera'));
vi.mock('@app/core/runningBill', () => import('../src/core/runningBill'));
vi.mock('@app/seed/illustrations', () => import('../src/seed/illustrations'));

const uiRequire = createRequire(resolve('static/building/package.json'));
const React = uiRequire('react') as { createElement: (...a: unknown[]) => unknown };
const { renderToStaticMarkup } = uiRequire('react-dom/server') as { renderToStaticMarkup: (el: unknown) => string };
// Paths in variables keep the root tsc (no JSX) from following the imports into the UI's TSX.
const ROWS = '../static/building/src/Rows.tsx';
const BILL = '../static/building/src/RunningBill.tsx';
type RowsMod = {
  default: (p: Record<string, unknown>) => unknown;
  decisionOf: (what: string) => string;
  byDecision: (a: { what: string }[]) => { word: string; items: { what: string }[] }[];
  fromPhone: (a: { what: string; source?: string }) => boolean;
  overdueWords: (n: number) => string;
  seedPicture: (p: { key: string; hint: string }) => { src: string; sample: boolean; alt: string } | null;
};
const rows = async () => (await import(/* @vite-ignore */ ROWS)) as RowsMod;
const html = (el: unknown) => renderToStaticMarkup(el);

describe('waiting rows: decision words and groups', () => {
  it('each job reads as one decision word', async () => {
    const { decisionOf } = await rows();
    expect(decisionOf('Triage the owner report')).toBe('Triage');
    expect(decisionOf('Triage the phone capture')).toBe('Triage');
    expect(decisionOf('Check the video of step 5: Pressure test')).toBe('Video check');
    expect(decisionOf('Check the claim on step 6')).toBe('Check');
    expect(decisionOf('Confirm the crew on step 2')).toBe('Check');
    expect(decisionOf('Confirm the root cause')).toBe('Check');
    expect(decisionOf('Sign and close')).toBe('Sign');
    expect(decisionOf('Approve the fix plan')).toBe('Approve plan');
    expect(decisionOf('Confirm who pays')).toBe('Who pays');
    expect(decisionOf('Ask SmartSnagFix for a fix plan')).toBe('Fix plan');
  });
  it('groups keep the decision order, drop empty ones and keep each item once', async () => {
    const { byDecision } = await rows();
    const a = [{ what: 'Sign and close' }, { what: 'Ask SmartSnagFix for a fix plan' }, { what: 'Triage the owner report' }, { what: 'Check the claim on step 6' }, { what: 'Triage the phone capture' }];
    const g = byDecision(a);
    expect(g.map((x) => x.word)).toEqual(['Triage', 'Check', 'Sign', 'Fix plan']);
    expect(g.reduce((n, x) => n + x.items.length, 0)).toBe(a.length);
    expect(g[0].items).toHaveLength(2);
  });
  it('a phone capture is labelled from the source, or from the words before the server sends it', async () => {
    const { fromPhone } = await rows();
    expect(fromPhone({ what: 'Triage the owner report', source: 'field' })).toBe(true);
    expect(fromPhone({ what: 'Triage the phone capture' })).toBe(true);
    expect(fromPhone({ what: 'Triage the owner report', source: 'tenant' })).toBe(false);
  });
  it('overdue reads in days, singular for one', async () => {
    const { overdueWords } = await rows();
    expect(overdueWords(1)).toBe('1 day overdue');
    expect(overdueWords(12)).toBe('12 days overdue');
  });
});

describe('row photo slot', () => {
  it('no photo: the camera mark and the words, at a reserved size', async () => {
    const m = await rows();
    const out = html(React.createElement(m.default, {}));
    expect(out).toContain('hl-rowthumb none');
    expect(out).toContain('No photo');
    expect(out).toContain('aria-label="No photo"');
  });
  it('a seeded photo is labelled as a sample or an illustration, never passed off as a site photo', async () => {
    const m = await rows();
    const p = m.seedPicture({ key: 'seed/HL-3/2', hint: 'Open up' });
    expect(p && /^(AI-generated sample photo|Illustration): Open up$/.test(p.alt)).toBe(true);
    const out = html(React.createElement(m.default, { photo: { key: 'seed/HL-3/raised/resident-vanity', hint: 'Water by the vanity' } }));
    expect(out).toContain('AI sample');
    expect(out).toContain('alt="AI-generated sample photo: Water by the vanity"');
    expect(m.seedPicture({ key: 'HL-3/abcdef', hint: 'x' })).toBeNull();
  });
  it('a stored photo holds its square while it loads (no layout shift)', async () => {
    const m = await rows();
    const out = html(React.createElement(m.default, { photo: { key: 'HL-3/abcdef', hint: 'Leak' } }));
    expect(out).toContain('hl-rowthumb wait');
    expect(out).toContain('aria-label="Loading photo"');
  });
});

describe('held claim on a bill line', () => {
  const row = { issueKey: 'HL-10', unitId: 'A-14-1401', room: 'Hall bath', seq: 6, stepName: 'Membrane', recordedAt: '2026-12-01T10:00:00Z', crewClaimed: 4, crewAllowed: 3, crewAccepted: 3, crewOver: 1, photoKey: 'seed/HL-10/6', status: 'waiting' };
  const held = async (r: Record<string, unknown>) => {
    const m = (await import(/* @vite-ignore */ BILL)) as { HeldClaim: (p: Record<string, unknown>) => unknown };
    return html(React.createElement(m.HeldClaim, { row: r, onDecided: () => undefined }));
  };
  it('waiting: the photo, the claim against the allowance (over), Accept and Send back as outlined buttons', async () => {
    const out = await held(row);
    expect(out).toContain('data-testid="held-claim-HL-10-6"');
    expect(out).toContain('data-testid="reading-bar"');
    expect(out).toContain('Over limit');
    expect(out).toContain('data-testid="claim-accept-HL-10-6"');
    expect(out).toContain('data-testid="claim-sendback-HL-10-6"');
    expect(out).not.toContain('hl-btn primary');
  });
  it('decided: the photo and the bar stay, the buttons go', async () => {
    const out = await held({ ...row, status: 'accepted' });
    expect(out).toContain('data-testid="reading-bar"');
    expect(out).not.toContain('claim-accept-');
  });
});

describe('J2 styles keep the bans', () => {
  // Each partial's new rules start at its "Redesign (16 Dec)" marker and run to the end of the file.
  const added = ['static/building/src/styles/dash.css', 'static/building/src/styles/bills.css'].map((f) => { const c = readFileSync(f, 'utf8'); expect(c).toContain('Redesign (16 Dec)'); return c.slice(c.indexOf('Redesign (16 Dec)')); }).join('\n');
  it('no pure white, no shadow, no rounded corners in the new rules', () => {
    expect(added).not.toMatch(/#fff\b|#ffffff|[:\s]white\s*[;}]/i);
    expect(added).not.toMatch(/box-shadow:\s*(?!none)/);
    expect(added).not.toMatch(/border-radius/);
  });
});
