// Fictional DemoDev fixers around the demo home (78701, Austin, Texas): approved, no accounts, labelled fictional.
// Read alongside a site's own fixers while the demo is loaded (as DEMO_DIRECTORY is); never written to storage.
import type { Fixer } from '../core/fixerNetwork';

const f = (n: number, name: string, trades: string[], baseZip: string, radiusMiles: number): Fixer => ({
  id: `demo-fixer-${n}`, name, trades, baseZip, radiusMiles, licence: `SAMPLE-${trades[0].slice(0, 3).toUpperCase()}-0${300 + n}`, licenceState: 'TX',
  contact: `Sample contact ${n} (fictional)`, status: 'approved', fictional: true,
});

export const DEMO_FIXERS: Fixer[] = [
  f(1, 'Leakwise Plumbing', ['plumber'], '78704', 25),
  f(2, 'Pipewren Plumbing', ['plumber', 'mold-water'], '78745', 20),
  f(3, 'Shinglecrest Roofing', ['roofer'], '78731', 30),
  f(4, 'Raftmark Roofing', ['roofer'], '78758', 25),
  f(5, 'Sparkfield Electric', ['electrician'], '78702', 25),
  f(6, 'Coolhaven Air', ['hvac'], '78613', 30),
  f(7, 'Dryline Restoration', ['mold-water', 'drywall-painter'], '78741', 25),
  f(8, 'Wallmend Drywall and Paint', ['drywall-painter', 'general-contractor'], '78723', 20),
];
