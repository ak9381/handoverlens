// Fictional DemoDev demo data. No real developer, contractor or project data.
// DemoDev Skyline is a fictional condo tower in Austin, Texas. Procedures name public codes only (no text copied);
// steps, limits and crew or material allowances are illustrative, not engineering or estimating advice.
import type { Step, WorkOrder } from '../core/types';

export type ProcedureDef = {
  procedureId: string;
  title: string;
  discipline: string;
  defectTypes: string[];
  version: string;
  intro: string;
  references: string[];
  steps: Omit<Step, 'stepId'>[];
};

const s = (
  stepNo: number,
  name: string,
  trade: string,
  kind: Step['kind'],
  flags: { required?: boolean; beforeClosing?: boolean; witness?: boolean },
  evidence: string,
  limit: Step['limit'] = null,
  allow: Allowance = {},
): Omit<Step, 'stepId'> => ({
  stepNo,
  name,
  trade,
  kind,
  required: flags.required ?? true,
  beforeClosing: !!flags.beforeClosing,
  witness: !!flags.witness,
  evidence,
  limit,
  ...(allow.crew !== undefined ? { crewMax: allow.crew } : {}),
  ...(allow.material ? { material: allow.material } : {}),
  ...(allow.qty ? { quantity: allow.qty } : {}),
});

/** Crew and material allowance for a work step. Illustrative numbers for the fictional demo, not estimating advice. */
export type Allowance = { crew?: number; material?: Step['material']; qty?: Step['quantity'] };
/** The membrane area a repair covers: the contractor enters it on step 6, the witness measures it at the ponding test. */
const AREA = { name: 'Membrane area', unit: 'sq ft' };
const gal = (name: string, max: number) => ({ name, max, unit: 'gal' });

export const PROCEDURES: ProcedureDef[] = [
  {
    procedureId: 'MS-WP-03',
    title: 'DemoDev MS-WP-03 Bathroom waterproofing repair',
    discipline: 'plumbing',
    defectTypes: ['wet-area leak', 'bathroom seepage', 'ceiling damp below bathroom', 'shower leak', 'water stain'],
    version: '3.2',
    intro:
      'Method statement for repairing a leak in a wet area (bathroom, shower, balcony drain) in DemoDev Skyline. Find and fix the source before any tile goes back. Hold points need a QA witness.',
    references: [
      'ANSI A118.10, waterproof membranes for thin-set tile installations',
      'ASTM D5957, guide for flood testing horizontal waterproofing installations',
      'International Plumbing Code (as adopted locally), test and inspection requirements',
    ],
    steps: [
      s(1, 'Photograph stain and record moisture reading', 'Waterproofing', 'inspect', {}, 'Photo of the stain with a moisture meter reading in the frame'),
      s(2, 'Hack out the tiles around the damp area', 'Waterproofing', 'work', {}, 'Photo of the opened area', null, { crew: 2 }),
      s(3, 'Open up and photograph the leak source', 'Plumbing', 'inspect', { beforeClosing: true }, 'Photo of the source: joint, trap or pipe'),
      s(4, 'Repair the source: joint, trap or pipe', 'Plumbing', 'work', {}, 'Photo of the repaired joint before covering'),
      // A held test, not a reading of the line's pressure: pump to 100 psi, hold 15 min, the reading is how far it fell.
      s(5, 'Pressure test the repaired line: hold 100 psi for 15 min', 'Plumbing', 'test', { beforeClosing: true, witness: true }, 'Gauge photo at 100 psi at the start and again after 15 min; record the drop', { op: '<=', value: 1.5, unit: 'psi drop', period: '15 min' }),
      s(6, 'Apply membrane, two coats, 4 in up the wall', 'Waterproofing', 'work', { beforeClosing: true }, 'Photo of both coats with the upturn visible', null, { crew: 2, material: gal('Membrane', 1.5), qty: AREA }),
      s(7, 'Ponding test', 'Waterproofing', 'test', { beforeClosing: true, witness: true }, 'Photo of the marked water level at start and after 24 h', { op: '<=', value: 0.08, unit: 'in', period: '24 h' }, { qty: AREA }),
      s(8, 'Screed, re-tile, grout, photograph the finished area', 'Tiling', 'work', {}, 'Photo of the finished area', null, { crew: 2, material: { name: 'Thinset', max: 1, unit: 'bag' } }),
    ],
  },
  {
    procedureId: 'MS-EL-02',
    title: 'DemoDev MS-EL-02 Electrical point relocation',
    discipline: 'electrical',
    defectTypes: ['outlet position', 'socket position', 'point relocation', 'switch position', 'outlet wrong wall', 'light point'],
    version: '1.4',
    intro:
      'Method statement for moving an outlet, switch or light point to match the current drawing revision in DemoDev Skyline. Work dead, test before plaster, blank the old point.',
    references: [
      'NFPA 70, National Electrical Code (as adopted locally)',
    ],
    steps: [
      s(1, 'Isolate, lock out, prove dead, photograph tag', 'Electrical', 'inspect', {}, 'Photo of the lockout tag on the breaker'),
      s(2, 'Mark new position per current drawing revision', 'Electrical', 'inspect', {}, 'Photo of the marked position with the drawing revision visible'),
      s(3, 'Chase wall, lay conduit and box, photograph before plaster', 'Electrical', 'work', { beforeClosing: true }, 'Photo of the conduit and box before plaster', null, { crew: 2, material: { name: 'Conduit', max: 10, unit: 'ft' } }),
      s(4, 'Insulation resistance test', 'Electrical', 'test', { beforeClosing: true, witness: true }, 'Tester display photo', { op: '>=', value: 1, unit: 'MOhm' }),
      s(5, 'Make good plaster', 'Civil', 'work', {}, 'Photo of the plastered wall', null, { crew: 1, material: { name: 'Patching plaster', max: 5, unit: 'lb' } }),
      s(6, 'Fit outlet, ground continuity test', 'Electrical', 'test', { witness: true }, 'Tester display photo', { op: '<=', value: 1, unit: 'Ohm' }),
      s(7, 'Blank the old point, photograph', 'Electrical', 'work', {}, 'Photo of the blanked old point', null, { crew: 1 }),
    ],
  },
];

// Fictional demo rates (USD), made up for the demo and labelled as such wherever an amount shows: labour per
// person-day, material per unit. Thinset has no rate on purpose, so the bill check shows "no rate" instead of guessing.
// The AquaSeal crew's WhatsApp number is fictional (US 555-01xx, reserved for fiction) so tests and e2e can use it.
// On AquaSeal's two work orders the builder supplies the materials (free issue) and AquaSeal bills labour only, so a
// materials request for their repairs goes to the builder's purchasing. Every other contractor supplies its own.
const AQUA = { labourRate: 320, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 45 }], crew: [{ name: 'Sample Crew A', phone: '15555550100' }], materialsBy: 'builder' as const };
// WO-113's bill of quantities (fictional): the membrane in sq ft at a made-up rate, proven by MS-WP-03, with a made-up
// norm of 60 sq ft per person-day ("your norm"). The labour tolerance is the default 1.2.
const WO113_BOQ = [{ code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 120, rate: 6.5, procedureId: 'MS-WP-03', norm: { qty: 60, unit: 'sq ft', perPersonDay: 1 } }];
const VOLT = { labourRate: 360, materialRates: [{ name: 'Conduit', unit: 'ft', rate: 1.5 }, { name: 'Patching plaster', unit: 'lb', rate: 2 }] };

export const WORK_ORDERS: WorkOrder[] = [
  { woId: 'WO-101', contractorName: 'Bedrock Structures', trade: 'Structure', discipline: 'structural', tower: 'A', floorFrom: 1, floorTo: 20, labourRate: 340 },
  { woId: 'WO-111', contractorName: 'Finecraft Interiors', trade: 'Finishes', discipline: 'architectural', tower: 'A', floorFrom: 1, floorTo: 10, labourRate: 280 },
  { woId: 'WO-112', contractorName: 'Finecraft Interiors', trade: 'Finishes', discipline: 'architectural', tower: 'A', floorFrom: 11, floorTo: 20, labourRate: 280 },
  { woId: 'WO-114', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', scope: 'Plumbing and waterproofing repairs', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 10, ...AQUA },
  { woId: 'WO-113', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', scope: 'Plumbing and waterproofing repairs', discipline: 'plumbing', tower: 'A', floorFrom: 11, floorTo: 20, ...AQUA, boq: WO113_BOQ },
  { woId: 'WO-121', contractorName: 'VoltLine Electricals', trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 1, floorTo: 10, ...VOLT },
  { woId: 'WO-122', contractorName: 'VoltLine Electricals', trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 11, floorTo: 20, ...VOLT },
  { woId: 'WO-131', contractorName: 'AirFlow MEP', trade: 'HVAC', discipline: 'mechanical', tower: 'A', floorFrom: 1, floorTo: 20, labourRate: 350 },
];

/** The demo tower's ZIP (a real downtown Austin ZIP; the building and its street are fictional). */
export const DEMO_HOME_ZIP = '78701';

/**
 * Fictional contractor directory for "Who can fix this": the work order contractors with a base, plus a few that are
 * not hired here yet (no closed work in SmartSnagFix), and one whose area does not reach the tower.
 */
export const DEMO_DIRECTORY: import('../core/nearby').DirectoryEntry[] = [
  { name: 'AquaSeal Contractors', trades: ['plumbing'], baseZip: '78741', radiusMiles: 25, licence: 'Sample licence P-0114' },
  { name: 'VoltLine Electricals', trades: ['electrical'], baseZip: '78723', radiusMiles: 25, licence: 'Sample licence E-0121' },
  { name: 'Finecraft Interiors', trades: ['architectural'], baseZip: '78704', radiusMiles: 20 },
  { name: 'Bedrock Structures', trades: ['structural'], baseZip: '78744', radiusMiles: 40 },
  { name: 'AirFlow MEP', trades: ['mechanical'], baseZip: '78758', radiusMiles: 30 },
  { name: 'Bluebonnet Pipeworks', trades: ['plumbing'], baseZip: '78704', radiusMiles: 15, licence: 'Sample licence P-0207' },
  { name: 'Pecan Street Drain Co', trades: ['plumbing'], baseZip: '78745', radiusMiles: 20 },
  { name: 'Brushline Plumbing', trades: ['plumbing'], baseZip: '78613', radiusMiles: 8 },
  { name: 'Cedar Spark Electric', trades: ['electrical'], baseZip: '78702', radiusMiles: 20, licence: 'Sample licence E-0318' },
  { name: 'Northline Wiring', trades: ['electrical'], baseZip: '78758', radiusMiles: 25 },
];

/** Fictional seed people. Actor ids start with "demo:" so they never match a real account. */
export const SEED_ACTORS = {
  qa: 'demo:priya:qa',
  contractor: 'demo:ravi:contractor',
  approver: 'demo:meera:approver',
  witness: 'demo:arun:witness',
};
export const SEED_NAMES: Record<string, string> = {
  'demo:priya:qa': 'Priya N. (QA)',
  'demo:ravi:contractor': 'Ravi K. (contractor)',
  'demo:meera:approver': 'Meera S. (approver)',
  'demo:arun:witness': 'Arun P. (witness)',
  agent: 'SmartSnagFix agent',
};

export type SeedTarget = 'raised' | 'rca_recorded' | 'rca_confirmed' | 'plan_approved' | 'in_progress' | 'chain_complete' | 'closed';

export type SeedSnag = {
  unitId: string;
  room: string;
  discipline: string;
  rawText: string;
  target: SeedTarget;
  /** For in_progress: how many stages are recorded. */
  recorded?: number;
  /** The wow snag (HL-3 on a fresh project). */
  wow?: boolean;
  pinX?: number;
  pinY?: number;
  daysAgo: number;
  /** The owner's formal written notice arrived the day it was reported: the state's claim clocks run. */
  notice?: boolean;
  /**
   * One recorded step whose crew or material claim is over the allowance, so the demo has a variance to check.
   * seen: the crew the site engineer counted at that day's muster, when fewer people were on site than claimed.
   */
  claim?: { seq: number; crew?: number; materialQty?: number; seen?: number };
  /** Quantities on steps: the contractor's on a work step (qty), the engineer's measure on a test or witnessed step. */
  qty?: { seq: number; qty?: number; measuredQty?: number }[];
  /** Index (in SEED_SNAGS) of the closed item this one came back after: the owner said it was not fixed. */
  comebackOf?: number;
};

// Third entry is the wow snag, so on a fresh project it becomes HL-3.
export const SEED_SNAGS: SeedSnag[] = [
  { unitId: 'A-03-0302', room: 'Bath', discipline: 'plumbing', rawText: 'Shower floor trap leaking, damp patch at the bath door sill', target: 'closed', daysAgo: 21, pinX: 0.3, pinY: 0.6 },
  { unitId: 'A-07-0701', room: 'Master bath', discipline: 'plumbing', rawText: 'Damp patch on the ceiling below the bathroom of unit 0801', target: 'in_progress', recorded: 4, daysAgo: 64, pinX: 0.5, pinY: 0.4 },
  { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Water seeping at the skirting outside the shower. Tiles in this corner look recently re-laid.', target: 'in_progress', recorded: 2, wow: true, notice: true, daysAgo: 9, pinX: 0.35, pinY: 0.3 },
  { unitId: 'A-12-1201', room: 'Master bedroom', discipline: 'electrical', rawText: 'Outlet in master bedroom is on the wrong wall, drawing rev C moved it', target: 'raised', daysAgo: 3, pinX: 0.8, pinY: 0.5 },
  { unitId: 'A-12-1202', room: 'Living', discipline: 'architectural', rawText: 'Hairline crack in plaster above the entrance door', target: 'raised', daysAgo: 2, pinX: 0.6, pinY: 0.85 },
  { unitId: 'A-15-1503', room: 'Bath', discipline: 'plumbing', rawText: 'Shower floor ponding near the drain, water stands after use', target: 'rca_recorded', daysAgo: 6, pinX: 0.4, pinY: 0.6 },
  { unitId: 'A-18-1804', room: 'Bedroom 2', discipline: 'electrical', rawText: 'Switch box fixed at the wrong height, drawing says 48 in', target: 'plan_approved', daysAgo: 5, pinX: 0.2, pinY: 0.3 },
  { unitId: 'A-05-0504', room: 'Living', discipline: 'electrical', rawText: 'TV outlet on the wrong wall, drawing rev B moved it', target: 'closed', daysAgo: 25, pinX: 0.1, pinY: 0.5 },
  { unitId: 'A-09-0903', room: 'Kitchen', discipline: 'electrical', rawText: 'Cooktop outlet needs relocation per kitchen drawing rev D', target: 'closed', daysAgo: 19, pinX: 0.7, pinY: 0.3 },
  // Every step recorded, but step 6 claims 5 crew against an allowance of 2 and the muster counted 3 on site that day:
  // it waits on an engineer's check, and the bill check certifies at most what was seen. The membrane covers 40 sq ft,
  // and the witness measured 40 sq ft at the ponding test (WO-113's BOQ item WP-02).
  { unitId: 'A-14-1401', room: 'Common bath', discipline: 'plumbing', rawText: 'Leak at the concealed diverter, wall damp outside the bath', target: 'chain_complete', claim: { seq: 6, crew: 5, seen: 3 }, qty: [{ seq: 6, qty: 40 }, { seq: 7, measuredQty: 40 }], daysAgo: 13, pinX: 0.5, pinY: 0.5 },
  { unitId: 'A-16-1602', room: 'Living', discipline: 'mechanical', rawText: 'AC drain line sweating where it enters the wall', target: 'raised', daysAgo: 1, pinX: 0.9, pinY: 0.2 },
  { unitId: 'A-02-0201', room: 'Living', discipline: 'structural', rawText: 'Honeycombing visible at the column base near the balcony door', target: 'raised', daysAgo: 70, pinX: 0.15, pinY: 0.15 },
  { unitId: 'A-19-1901', room: 'Master bath', discipline: 'plumbing', rawText: 'Ceiling damp below bathroom, stain growing', target: 'raised', daysAgo: 2, pinX: 0.5, pinY: 0.5 },
  // Closed a month ago; the same seepage came back in the same bathroom (the comeback below).
  { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall damp outside the bath', target: 'closed', daysAgo: 30, pinX: 0.4, pinY: 0.4 },
  { unitId: 'A-11-1103', room: 'Bedroom 1', discipline: 'electrical', rawText: 'Light box not as per drawing, off center by 24 in', target: 'in_progress', recorded: 3, daysAgo: 8, pinX: 0.5, pinY: 0.5 },
  { unitId: 'A-06-0602', room: 'Bath', discipline: 'plumbing', rawText: 'Wet-area leak at the floor trap', target: 'closed', daysAgo: 28, pinX: 0.6, pinY: 0.7 },
  { unitId: 'A-17-1701', room: 'Balcony', discipline: 'plumbing', rawText: 'Balcony drain slow, water stands near the door sill', target: 'rca_confirmed', daysAgo: 7, pinX: 0.3, pinY: 0.5 },
  { unitId: 'A-20-2004', room: 'Master bedroom', discipline: 'electrical', rawText: 'Bedside switch on the wrong side of the bed per drawing', target: 'closed', daysAgo: 22, pinX: 0.7, pinY: 0.6 },
  { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint again, skirting outside the bath swelling', target: 'in_progress', recorded: 5, daysAgo: 11, pinX: 0.5, pinY: 0.6, comebackOf: 13 },
  { unitId: 'A-08-0801', room: 'Living', discipline: 'electrical', rawText: 'Socket position clashes with the wardrobe on the drawing', target: 'raised', daysAgo: 1, pinX: 0.85, pinY: 0.7 },
];

/** The video's punch item (HL-10 on a fresh site): the one with a crew claim the muster does not back. */
export const STORY_SEED_INDEX = SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined);
