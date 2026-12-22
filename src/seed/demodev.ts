// Fictional DemoDev demo data. No real developer, contractor or project data.
// DemoDev Skyline is a fictional condo tower in Austin, Texas. Procedures name public codes only (no text copied);
// steps, limits and crew or material allowances are illustrative, not engineering or estimating advice.
import type { Step, WorkOrder } from '../core/types';
import type { PhotoSet } from './illustrations';
import type { Property } from '../core/property';
import { FLAT_SLOTS, FLAT_TYPES, TOWER } from '../core/layout';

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
/** The membrane area a repair covers: the contractor enters it on step 6, the site engineer measures it at the ponding test. */
const AREA = { name: 'Membrane area', unit: 'sq ft' };
const gal = (name: string, max: number) => ({ name, max, unit: 'gal' });

export const PROCEDURES: ProcedureDef[] = [
  {
    procedureId: 'MS-WP-03',
    title: 'MS-WP-03 Bathroom waterproofing repair',
    discipline: 'plumbing',
    defectTypes: ['wet-area leak', 'bathroom seepage', 'ceiling stain below bathroom', 'shower leak', 'water stain'],
    version: '3.2',
    intro:
      'Procedure for repairing a leak in a wet area (bathroom, shower, balcony drain) in Skyline. Find and fix the source before any tile goes back. Critical steps need a video check by the site engineer.',
    references: [
      'ANSI A118.10, waterproof membranes for thin-set tile installations',
      'ASTM D5957, guide for flood testing horizontal waterproofing installations',
      'International Plumbing Code (as adopted locally), test and inspection requirements',
    ],
    steps: [
      s(1, 'Photograph stain and record moisture reading', 'Waterproofing', 'inspect', {}, 'Photo of the stain with a moisture meter reading in the frame'),
      s(2, 'Remove the tile around the water stain', 'Waterproofing', 'work', {}, 'Photo of the opened area', null, { crew: 2 }),
      s(3, 'Open up and photograph the leak source', 'Plumbing', 'inspect', { beforeClosing: true }, 'Photo of the source: joint, drain or pipe'),
      s(4, 'Repair the source: joint, drain or pipe', 'Plumbing', 'work', {}, 'Photo of the repaired joint before covering'),
      // A held test, not a reading of the line's pressure: pump to 100 psi, hold 15 min, the reading is how far it fell.
      s(5, 'Pressure test at 100 psi, held 15 min', 'Plumbing', 'test', { beforeClosing: true, witness: true }, 'Gauge photo at 100 psi at the start and again after 15 min; record the drop', { op: '<=', value: 1.5, unit: 'psi drop', period: '15 min' }),
      s(6, 'Apply membrane, two coats, 4 in up the wall', 'Waterproofing', 'work', { beforeClosing: true }, 'Photo of both coats with the upturn visible', null, { crew: 2, material: gal('Membrane', 1.5), qty: AREA }),
      s(7, 'Ponding test', 'Waterproofing', 'test', { beforeClosing: true, witness: true }, 'Photo of the marked water level at start and after 24 h', { op: '<=', value: 0.08, unit: 'in', period: '24 h' }, { qty: AREA }),
      s(8, 'Lay the mortar bed, retile, grout, photograph the finished area', 'Tiling', 'work', {}, 'Photo of the finished area', null, { crew: 2, material: { name: 'Thinset', max: 1, unit: 'bag' } }),
    ],
  },
  {
    procedureId: 'MS-EL-02',
    title: 'MS-EL-02 Electrical point relocation',
    discipline: 'electrical',
    defectTypes: ['outlet position', 'outlet relocation', 'switch position', 'outlet wrong wall', 'light box position'],
    version: '1.4',
    intro:
      'Procedure for moving an outlet, switch or light box to match the current drawing revision in Skyline. Work with the power off, test before patching, cover the old box.',
    references: [
      'NFPA 70, National Electrical Code (as adopted locally)',
    ],
    steps: [
      s(1, 'Shut off, lock out, verify dead, photograph tag', 'Electrical', 'inspect', {}, 'Photo of the lockout tag on the breaker'),
      s(2, 'Mark new position per current drawing revision', 'Electrical', 'inspect', {}, 'Photo of the marked position with the drawing revision visible'),
      s(3, 'Cut the wall, run conduit and set the box, photograph before patching', 'Electrical', 'work', { beforeClosing: true }, 'Photo of the conduit and box before patching', null, { crew: 2, material: { name: 'Conduit', max: 10, unit: 'ft' } }),
      s(4, 'Insulation resistance test', 'Electrical', 'test', { beforeClosing: true, witness: true }, 'Tester display photo', { op: '>=', value: 1, unit: 'MOhm' }),
      s(5, 'Patch the wall', 'Drywall', 'work', {}, 'Photo of the patched wall', null, { crew: 1, material: { name: 'Patching plaster', max: 5, unit: 'lb' } }),
      s(6, 'Install outlet, ground continuity test', 'Electrical', 'test', { witness: true }, 'Tester display photo', { op: '<=', value: 1, unit: 'Ohm' }),
      s(7, 'Cover the old box with a blank plate, photograph', 'Electrical', 'work', {}, 'Photo of the blank plate on the old box', null, { crew: 1 }),
    ],
  },
];

// Planned days per step (22 Dec), typical durations for a repair in an occupied unit: the time estimate the VP's
// dashboard holds each item to. MS-WP-03 comes to 7.5 days (the membrane and its cure take 2, the ponding test 1);
// MS-EL-02 to 1.3 days. Written to the Planned days column of each procedure page.
const PLANNED_DAYS: Record<string, number[]> = { 'MS-WP-03': [0.5, 1, 0.5, 0.5, 0.5, 2, 1, 1.5], 'MS-EL-02': [0.1, 0.1, 0.5, 0.1, 0.3, 0.1, 0.1] };
for (const p of PROCEDURES) p.steps.forEach((st, i) => { const d = PLANNED_DAYS[p.procedureId]?.[i]; if (d !== undefined) st.plannedDays = d; });

// Fictional demo rates (USD) at typical US loaded levels (22 Dec: a trade crew day near $90 an hour), labelled as
// such wherever an amount shows: labor per
// person-day, material per unit. Thinset has no rate on purpose, so the bill check shows "no rate" instead of guessing.
// The AquaSeal crew's WhatsApp number is fictional (US 555-01xx, reserved for fiction) so tests and e2e can use it.
// On AquaSeal's two work orders the builder supplies the materials (free issue) and AquaSeal bills labor only, so a
// materials request for their repairs goes to the builder's purchasing. Every other contractor supplies its own.
const AQUA = { labourRate: 720, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 68 }], crew: [{ name: 'Crew A', phone: '15555550100' }], materialsBy: 'builder' as const };
// WO-113's schedule of values (fictional): the membrane in sq ft at a made-up rate, proven by MS-WP-03, with a made-up
// norm of 60 sq ft per person-day ("your norm"). The labor tolerance is the default 1.2.
const WO113_BOQ = [{ code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 120, rate: 6.5, procedureId: 'MS-WP-03', norm: { qty: 60, unit: 'sq ft', perPersonDay: 1 } }];
const VOLT = { labourRate: 760, materialRates: [{ name: 'Conduit', unit: 'ft', rate: 3.2 }, { name: 'Patching plaster', unit: 'lb', rate: 2.5 }] };
// Each work order's subcontract schedule of values (fictional, typical US rates for a 20-floor, 80-unit tower): the VP
// gadget's project estimate is their sum and the defect allowance a share of it. No procedure or norm on these lines.
const L = (code: string, description: string, unit: string, contractQty: number, rate: number) => ({ code, description, unit, contractQty, rate });
const STRUCTURE_BOQ = [L('ST-01', 'Cast-in-place concrete', 'cu yd', 9000, 310), L('ST-02', 'Reinforcing steel', 'ton', 1050, 1650), L('ST-03', 'Slab and wall formwork', 'sq ft', 160000, 9.5), L('ST-04', 'Post-tension slab cabling', 'sq ft', 120000, 4.25)];
const FINISH_BOQ = [L('FN-01', 'Gypsum board partitions', 'sq ft', 90000, 3.2), L('FN-02', 'Porcelain floor and wall tile', 'sq ft', 24000, 14), L('FN-03', 'Interior paint', 'sq ft', 180000, 1.35), L('FN-04', 'Kitchen cabinets and tops', 'no.', 40, 9500)];
const PLUMB_BOQ = [L('PL-01', 'Domestic water piping', 'ft', 9000, 38), L('PL-02', 'Drain, waste and vent piping', 'ft', 7000, 42), L('PL-03', 'Fixtures set', 'no.', 200, 650)];
const ELEC_BOQ = [L('EL-01', 'Branch circuit wiring', 'ft', 60000, 4.1), L('EL-02', 'Unit load centers', 'no.', 40, 1450), L('EL-03', 'Light fixtures', 'no.', 600, 185), L('EL-04', 'Feeders and risers', 'ft', 3000, 48)];
const HVAC_BOQ = [L('HV-01', 'Split heat pump systems', 'no.', 80, 7800), L('HV-02', 'Ductwork', 'lb', 60000, 11), L('HV-03', 'Bathroom exhaust fans', 'no.', 160, 420), L('HV-04', 'Corridor makeup air units', 'no.', 2, 95000)];

export const WORK_ORDERS: WorkOrder[] = [
  { woId: 'WO-101', contractorName: 'Bedrock Structures', trade: 'Structure', discipline: 'structural', tower: 'A', floorFrom: 1, floorTo: 20, labourRate: 680, boq: STRUCTURE_BOQ },
  { woId: 'WO-111', contractorName: 'Finecraft Interiors', trade: 'Finishes', discipline: 'architectural', tower: 'A', floorFrom: 1, floorTo: 10, labourRate: 520, boq: FINISH_BOQ },
  { woId: 'WO-112', contractorName: 'Finecraft Interiors', trade: 'Finishes', discipline: 'architectural', tower: 'A', floorFrom: 11, floorTo: 20, labourRate: 520, boq: FINISH_BOQ },
  { woId: 'WO-114', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', scope: 'Plumbing and waterproofing repairs', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 10, ...AQUA, boq: [L('WP-01', 'Wet-area waterproofing membrane', 'sq ft', 6000, 6.5), ...PLUMB_BOQ] },
  // WP-02 stays the first line: the bill check, materials and tests read it.
  { woId: 'WO-113', contractorName: 'AquaSeal Contractors', trade: 'Plumbing', scope: 'Plumbing and waterproofing repairs', discipline: 'plumbing', tower: 'A', floorFrom: 11, floorTo: 20, ...AQUA, boq: [...WO113_BOQ, ...PLUMB_BOQ] },
  // 5% retainage, below the DemoDev subcontract's clause 7.2: the demo's one acknowledged legal flag (DEMO_LEGAL_FLAG).
  { woId: 'WO-121', contractorName: 'VoltLine Electric', trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 1, floorTo: 10, ...VOLT, retentionPct: 5, boq: ELEC_BOQ },
  { woId: 'WO-122', contractorName: 'VoltLine Electric', trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 11, floorTo: 20, ...VOLT, boq: ELEC_BOQ },
  { woId: 'WO-131', contractorName: 'AirFlow MEP', trade: 'HVAC', discipline: 'mechanical', tower: 'A', floorFrom: 1, floorTo: 20, labourRate: 760, boq: HVAC_BOQ },
];

/** The demo tower's ZIP (a real downtown Austin ZIP; the building and its street are fictional). */
export const DEMO_HOME_ZIP = '78701';

/**
 * Fictional contractor directory for "Who can fix this": the work order contractors with a base. The ones not hired
 * here are fixers in the fixer network (src/seed/fixers.ts), so the staff rings and the owner's rings are one source.
 */
export const DEMO_DIRECTORY: import('../core/nearby').DirectoryEntry[] = [
  { name: 'AquaSeal Contractors', trades: ['plumbing'], baseZip: '78741', radiusMiles: 25, licence: 'License P-0114' },
  { name: 'VoltLine Electric', trades: ['electrical'], baseZip: '78723', radiusMiles: 25, licence: 'License E-0121' },
  { name: 'Finecraft Interiors', trades: ['architectural'], baseZip: '78704', radiusMiles: 20 },
  { name: 'Bedrock Structures', trades: ['structural'], baseZip: '78744', radiusMiles: 40 },
  { name: 'AirFlow MEP', trades: ['mechanical'], baseZip: '78758', radiusMiles: 30 },
];

/** Fictional seed people. Actor ids start with "demo:" so they never match a real account. */
export const SEED_ACTORS = {
  qa: 'demo:priya:qa',
  contractor: 'demo:ravi:contractor',
  approver: 'demo:meera:approver',
  witness: 'demo:arun:witness',
};
export const SEED_NAMES: Record<string, string> = {
  'demo:priya:qa': 'Paula Nash (site engineer)',
  'demo:ravi:contractor': 'Ray Kim (contractor)',
  'demo:meera:approver': 'Morgan Shaw (approver)',
  'demo:arun:witness': 'Aaron Price (site engineer)',
  agent: 'SmartSnagFix agent',
};
/** Which site engineer is in charge of which floors (Settings engineerAreas): Paula the lower half, Aaron the upper. */
export const SEED_ENGINEER_AREAS = [
  { accountId: SEED_ACTORS.qa, floorFrom: 1, floorTo: 10 },
  { accountId: SEED_ACTORS.witness, floorFrom: 11, floorTo: 20 },
];

/**
 * The demo's one legal flag (fictional): WO-121's retainage lowered to 5% below the pinned DemoDev subcontract clause
 * 7.2, changed by the seeded QA lead with a reason and acknowledged by the seeded approver. It holds nothing.
 */
export const DEMO_LEGAL_FLAG = { woId: 'WO-121', clause: '7.2', from: 10, to: 5, by: SEED_ACTORS.qa, reason: 'Short job, owner agreed in writing', ackBy: SEED_ACTORS.approver, ackReason: 'Read the owner letter. 5% is fine for this short job.' };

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
  /** A safety or spreading defect: due the day after it was raised, so the demo has overdue work without stale dates. */
  urgent?: boolean;
  /** The owner's formal written notice arrived the day it was reported: the state's claim clocks run. */
  notice?: boolean;
  /**
   * One recorded step whose crew or material claim is over the allowance, so the demo has a variance to check.
   * seen: the crew the site engineer counted at that day's headcount, when fewer people were on site than claimed.
   */
  claim?: { seq: number; crew?: number; materialQty?: number; seen?: number };
  /** Quantities on steps: the contractor's on a work step (qty), the engineer's measure on a test or witnessed step. */
  qty?: { seq: number; qty?: number; measuredQty?: number }[];
  /** Index (in SEED_SNAGS) of the closed item this one came back after: the owner said it was not fixed. */
  comebackOf?: number;
  /**
   * This item's own AI sample photo set (static/building/public/seed), so no photo proves two items. Every item with
   * seeded step photos has one; without one, its seeded evidence would show labelled drawings.
   */
  photoSet?: PhotoSet;
  /** A comeback: the step of the original item's procedure that QA marked as failed, QA's note, and its AI sample photo. */
  failedStep?: { stepNo: number; note: string; sample: string };
  /**
   * An owner's report from their own home in SmartSnagFix (the owner app flow), waiting for QA triage, with the owner's
   * AI sample photo (static/building/public/seed/<photo>.jpg). Fictional, and labelled so on the Jira issue.
   */
  ownerReport?: { photo: OwnerPhoto };
  /**
   * A stored AI before and after check, labelled a sample (no model ran), so the demo shows one without a live call.
   * The item gets its set's raise photo; spots are where the defect sits on the raise photo and the latest photo.
   */
  sampleCompare?: { verdict: 'looks_fixed' | 'still_there' | 'cannot_tell'; sentence: string; confidence: number; spots: { before?: { x: number; y: number }; after?: { x: number; y: number } } };
  /**
   * The back-charge example (who pays, step 8): another trade's work order caused it. The builder recorded a notice to
   * cure to that contractor when the cause was confirmed; it never cured, so once the 5 working days passed the
   * approver drafted the charge, priced from the repair's step claims. It waits for the billing engineer to issue.
   */
  causedBy?: { woId: string; note: string };
  /**
   * Closes someone asked for and the gate refused, as the app records them (close_refused with the missing steps):
   * after: how many steps were recorded then; steps: the step numbers that were missing. Seeded history, so the
   * approvals answer (which steps get refused most) has data after a reset.
   */
  refusedCloses?: { after: number; steps: number[] }[];
  /**
   * Captured on the phone: the photo read's questions and answers at the spot (handoverlens.look, a stored sample, no
   * model ran) and the short point-and-speak clip (the UI's sample clip, no Jira attachment). Labelled sample.
   */
  phone?: { seen: string; trade: string; answers: { q: string; a: string }[] };
};
/** A seeded item's point-and-speak clip: the UI's own sample file, not a Jira attachment. */
export const SAMPLE_CLIP = { attachmentId: 'sample', fileName: 'clip-sample.mp4' } as const;
export const SAMPLE_CLIP_URL = './seed/clip-sample.mp4';
/** The owner's AI sample photos that ship with the UI, for seeded owner reports. */
export const OWNER_PHOTOS = ['resident-vanity', 'resident-baseboard'] as const;
export type OwnerPhoto = (typeof OWNER_PHOTOS)[number];

// Third entry is the wow snag, so on a fresh project it becomes HL-3.
export const SEED_SNAGS: SeedSnag[] = [
  { unitId: 'A-03-0302', room: 'Bath', discipline: 'plumbing', rawText: 'Shower drain leaking, water stain at the bath door threshold', target: 'closed', daysAgo: 21, pinX: 0.3, pinY: 0.6, photoSet: 'f' },
  { unitId: 'A-07-0701', room: 'Master bath', discipline: 'plumbing', rawText: 'Water stain on the ceiling below the bathroom of unit 0801', target: 'in_progress', recorded: 4, urgent: true, daysAgo: 12, pinX: 0.5, pinY: 0.4, photoSet: 'g' },
  // HL-3's pin sits low in the master bath, so it never covers the room's name on the Type B drawing.
  { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Water seeping at the baseboard outside the shower. The tile in this corner looks recently reset.', target: 'in_progress', recorded: 2, wow: true, notice: true, daysAgo: 9, pinX: 0.35, pinY: 0.65, photoSet: 'd' },
  { unitId: 'A-12-1201', room: 'Master bedroom', discipline: 'electrical', rawText: 'Outlet in master bedroom is on the wrong wall, drawing rev C moved it', target: 'raised', daysAgo: 3, pinX: 0.8, pinY: 0.5 },
  { unitId: 'A-12-1202', room: 'Living', discipline: 'architectural', rawText: 'Hairline crack in the drywall above the entry door', target: 'raised', daysAgo: 2, pinX: 0.6, pinY: 0.85 },
  { unitId: 'A-15-1503', room: 'Bath', discipline: 'plumbing', rawText: 'Shower pan leaking at the drain, water stain on the floor tile outside the shower', target: 'rca_recorded', daysAgo: 6, pinX: 0.4, pinY: 0.6 },
  { unitId: 'A-18-1804', room: 'Bedroom 2', discipline: 'electrical', rawText: 'Switch box fixed at the wrong height, drawing says 48 in', target: 'plan_approved', daysAgo: 5, pinX: 0.2, pinY: 0.3 },
  { unitId: 'A-05-0504', room: 'Living', discipline: 'electrical', rawText: 'TV outlet on the wrong wall, drawing rev B moved it', target: 'closed', daysAgo: 25, pinX: 0.1, pinY: 0.5, photoSet: 'k' },
  { unitId: 'A-09-0903', room: 'Kitchen', discipline: 'electrical', rawText: 'Cooktop outlet needs relocation per kitchen drawing rev D', target: 'closed', daysAgo: 19, pinX: 0.7, pinY: 0.3, photoSet: 'l' },
  // Every step recorded, but step 6 claims 5 crew against an allowance of 2 and the headcount was 3 on site that day:
  // it waits on an engineer's check, and the bill check certifies at most what was seen. The membrane covers 40 sq ft,
  // and the site engineer measured 40 sq ft at the ponding test (WO-113's SOV line WP-02).
  { unitId: 'A-14-1401', room: 'Hall bath', discipline: 'plumbing', rawText: 'Leak at the shower valve inside the wall, wall wet outside the bath', target: 'chain_complete', claim: { seq: 6, crew: 5, seen: 3 },
    // The story's two refused closes: early, with 6 of 8 steps left, then on the claim waiting at step 6.
    refusedCloses: [{ after: 2, steps: [3, 4, 5, 6, 7, 8] }, { after: 8, steps: [6] }], qty: [{ seq: 6, qty: 40 }, { seq: 7, measuredQty: 40 }], daysAgo: 13, pinX: 0.5, pinY: 0.5, photoSet: 'a',
    // The last photo (step 8, the finished area) is the same tub wall, dry and repainted: the sample reads it so.
    sampleCompare: { verdict: 'looks_fixed', sentence: 'The wall beside the tub is dry and evenly painted where the stain was, and the tub edge is sealed.', confidence: 0.8, spots: { before: { x: 0.33, y: 0.55 }, after: { x: 0.3, y: 0.55 } } } },
  { unitId: 'A-16-1602', room: 'Living', discipline: 'mechanical', rawText: 'AC drain line sweating where it enters the wall', target: 'raised', daysAgo: 1, pinX: 0.9, pinY: 0.2 },
  { unitId: 'A-02-0201', room: 'Living', discipline: 'structural', rawText: 'Honeycombing visible at the column base near the balcony door', target: 'raised', urgent: true, daysAgo: 10, pinX: 0.15, pinY: 0.15 },
  { unitId: 'A-19-1901', room: 'Master bath', discipline: 'plumbing', rawText: 'Water stain on the ceiling below the bathroom, growing', target: 'raised', daysAgo: 2, pinX: 0.5, pinY: 0.5 },
  // Closed a month ago; the same seepage came back in the same bathroom (the comeback below).
  { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath', target: 'closed', daysAgo: 30, pinX: 0.4, pinY: 0.4, photoSet: 'b' },
  { unitId: 'A-11-1103', room: 'Bedroom 1', discipline: 'electrical', rawText: 'Light box not per the drawing, off center by 24 in', target: 'in_progress', recorded: 3, daysAgo: 8, pinX: 0.5, pinY: 0.5, photoSet: 'n' },
  { unitId: 'A-06-0602', room: 'Bath', discipline: 'plumbing', rawText: 'Bathroom leak at the floor drain', target: 'closed', daysAgo: 28, pinX: 0.6, pinY: 0.7, photoSet: 'h' },
  // Every plumbing item here gets MS-WP-03, a leak repair, so its words name a leak (live 15 Dec: "Balcony drain slow"
  // got "Remove the tile around the water stain"). A slow drain with no leak has no matching procedure in the demo.
  { unitId: 'A-17-1701', room: 'Balcony', discipline: 'plumbing', rawText: 'Balcony drain leaking where it meets the slab, water stain on the tile by the door threshold', target: 'rca_confirmed', daysAgo: 7, pinX: 0.3, pinY: 0.5 },
  { unitId: 'A-20-2004', room: 'Master bedroom', discipline: 'electrical', rawText: 'Bedside switch on the wrong side of the bed per drawing', target: 'closed', daysAgo: 22, pinX: 0.7, pinY: 0.6, photoSet: 'm' },
  { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint again, baseboard outside the bath swelling', target: 'in_progress', recorded: 5, daysAgo: 10, pinX: 0.5, pinY: 0.6, comebackOf: 13, photoSet: 'c', failedStep: { stepNo: 8, note: 'Grout at the shower wall joint cracked again; water behind the tile', sample: 'comeback-joint-1' },
    refusedCloses: [{ after: 5, steps: [6, 7, 8] }],
    sampleCompare: { verdict: 'still_there', sentence: 'The wall at the stain is cut open and not closed yet, so the repair is not finished.', confidence: 0.75, spots: { before: { x: 0.6, y: 0.86 }, after: { x: 0.6, y: 0.66 } } } },
  { unitId: 'A-08-0801', room: 'Living', discipline: 'electrical', rawText: 'Outlet position clashes with the closet on the drawing', target: 'raised', daysAgo: 1, pinX: 0.85, pinY: 0.7 },
  // After the first 20 (fictional): two closed repairs, then four comebacks. With HL-19, three came back at the shower
  // wall joint (failed at step 8), and two decoys failed at other steps. The procedure change from comebacks reads these.
  // The back-charge example (fictional): Finecraft's tile setter left the tub edge open; AquaSeal repaired the leak.
  // Captured on the phone (fictional): the photo read asked twice at the spot, and the engineer's clip. A wet-area wall
  // stain, so its words, its photos (set i), MS-WP-03's steps (open the wall, membrane, ponding, retile) and the clip of
  // a stained wall by a tub all agree (live 16 Dec: a ceiling stain got "Lay the mortar bed, retile" and a tub-wall clip).
  // A phone capture's pin is where the finger pointed on its raise photo (damp-i.jpg): the stain on the wall right of the
  // tub, by the meter (live 17 Dec: 0.3, 0.5 ringed the inside of the tub). tests/seedFit.test.ts holds it to the stain.
  { unitId: 'A-10-1003', room: 'Bath', discipline: 'plumbing', rawText: 'Water stain on the wall beside the tub, the grout line at the tub edge is open', target: 'closed', daysAgo: 35, pinX: 0.63, pinY: 0.57, photoSet: 'i', causedBy: { woId: 'WO-111', note: 'The tile setter left the grout open at the tub edge; water got behind the tile.' },
    phone: { seen: 'A dark stain low on the wall beside the tub, damp by the grout line at the tub edge.', trade: 'plumber', answers: [
      { q: 'Is the stain wet to the touch now?', a: 'Yes, damp low by the tub and dry higher up.' },
      { q: 'Is the grout or caulk along the tub edge open anywhere?', a: 'Yes, there is a gap in the grout at the corner where the tub meets the wall.' },
    ] } },
  { unitId: 'A-04-0402', room: 'Bath', discipline: 'plumbing', rawText: 'Ceiling stain in the bath, damp to the touch', target: 'closed', daysAgo: 33, pinX: 0.5, pinY: 0.3, photoSet: 'j' },
  { unitId: 'A-10-1003', room: 'Bath', discipline: 'plumbing', rawText: 'Water behind the tub again, the grout along the tub edge has cracked and the wall outside is stained', target: 'raised', daysAgo: 6, pinX: 0.35, pinY: 0.55, comebackOf: 20, failedStep: { stepNo: 8, note: 'Grout at the tub to wall joint cracked; water got behind the tile', sample: 'comeback-joint-2' } },
  { unitId: 'A-06-0602', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, paint peeling at the baseboard outside the shower', target: 'raised', daysAgo: 4, pinX: 0.55, pinY: 0.45, comebackOf: 15, failedStep: { stepNo: 8, note: 'Grout at the shower wall joint opened up; the membrane below it was dry', sample: 'comeback-joint-3' } },
  { unitId: 'A-04-0402', room: 'Bath', discipline: 'plumbing', rawText: 'The ceiling stain in the bath came back, now around the AC vent', target: 'raised', daysAgo: 5, pinX: 0.5, pinY: 0.2, comebackOf: 21, failedStep: { stepNo: 3, note: 'The wrong source was opened: the stain comes from the AC drain pan above, not the plumbing', sample: 'comeback-decoy-1' } },
  { unitId: 'A-09-0903', room: 'Kitchen', discipline: 'electrical', rawText: 'Backsplash tile cracked next to the moved cooktop outlet', target: 'raised', daysAgo: 3, pinX: 0.7, pinY: 0.35, comebackOf: 8, failedStep: { stepNo: 5, note: 'The patch behind the backsplash was not cured before the tile went back', sample: 'comeback-decoy-2' } },
  // After the first 26 (fictional): the owner of unit 0704 reported water at the hall bath vanity from their own home,
  // with a photo. It waits for QA triage, so the resident brief has a request to read.
  { unitId: 'A-07-0704', room: 'Hall bath', discipline: 'plumbing', rawText: 'Water on the floor in front of the vanity in the hall bath every morning. The bottom of the cabinet is swollen and peeling.', target: 'raised', daysAgo: 1, pinX: 0.62, pinY: 0.78, ownerReport: { photo: 'resident-vanity' } },
];

/**
 * The owner unit whose closed repair waits for the owner's "Is it fixed?" on a fresh site and on an older one (the TV
 * outlet moved per drawing rev B, proven, no comeback). The setup tip and the README name it for the video.
 */
export const OWNER_CONFIRM_UNIT = 'A-05-0504';

/** The video's punch item (HL-10 on a fresh site): the one with a crew claim the daily headcount does not back. */
export const STORY_SEED_INDEX = SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined);

/** DemoDev Skyline as a property, for its property book: Tower A, 20 floors of 4 units, Types A and B with their rooms. */
export function demoProperty(): Property {
  const types = Object.values(FLAT_TYPES).sort((a, b) => a.label.localeCompare(b.label));
  return {
    name: TOWER.project,
    kind: 'building',
    buildings: [{ id: TOWER.id, name: TOWER.name, floors: TOWER.floors, unitsPerFloor: FLAT_SLOTS.length }],
    layouts: types.map((t) => ({ id: t.typeId, label: t.label, rooms: t.rooms.map((r) => r.room) })),
    demo: true,
  };
}
