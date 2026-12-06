// Fictional DemoDev demo data. No real developer, contractor or project data.
// Method statements draw on public Indian Standards and CPWD specifications for wording; values are illustrative.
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
});

export const PROCEDURES: ProcedureDef[] = [
  {
    procedureId: 'MS-WP-03',
    title: 'DemoDev MS-WP-03 Bathroom waterproofing repair',
    discipline: 'plumbing',
    defectTypes: ['wet-area leak', 'bathroom seepage', 'ceiling damp below bathroom', 'shower leak', 'water stain'],
    version: '3.2',
    intro:
      'Method statement for repairing a leak in a wet area (bathroom, shower, balcony drain) in DemoDev towers. Find and fix the source before any tile goes back. Hold points need a QA witness.',
    references: [
      'IS 3067:1988 Code of practice for general design details and preparatory work for damp-proofing and water-proofing of buildings',
      'IS 2065:1983 Code of practice for water supply in buildings (pressure testing of lines)',
      'CPWD General Specifications for Civil Works, waterproofing chapter (membrane laps and upturns)',
    ],
    steps: [
      s(1, 'Photograph stain and record moisture reading', 'Waterproofing', 'inspect', {}, 'Photo of the stain with a moisture meter reading in the frame'),
      s(2, 'Hack out tiles and screed over the area', 'Waterproofing', 'work', {}, 'Photo of the opened area'),
      s(3, 'Open up and photograph the leak source', 'Plumbing', 'inspect', { beforeClosing: true }, 'Photo of the source: joint, trap or pipe'),
      s(4, 'Repair the source: joint, trap or pipe', 'Plumbing', 'work', {}, 'Photo of the repaired joint before covering'),
      s(5, 'Pressure test the repaired line', 'Plumbing', 'test', { beforeClosing: true, witness: true }, 'Gauge photo at start and end of the test', { op: '<=', value: 0.1, unit: 'bar', period: '2 h' }),
      s(6, 'Apply membrane, two coats, 100 mm up the wall', 'Waterproofing', 'work', { beforeClosing: true }, 'Photo of both coats with the upturn visible'),
      s(7, 'Ponding test', 'Waterproofing', 'test', { beforeClosing: true, witness: true }, 'Photo of the marked water level at start and after 24 h', { op: '<=', value: 2, unit: 'mm', period: '24 h' }),
      s(8, 'Screed, re-tile, grout, photograph the finished area', 'Tiling', 'work', {}, 'Photo of the finished area'),
    ],
  },
  {
    procedureId: 'MS-EL-02',
    title: 'DemoDev MS-EL-02 Electrical point relocation',
    discipline: 'electrical',
    defectTypes: ['socket position', 'point relocation', 'switch position', 'socket wrong wall', 'light point'],
    version: '1.4',
    intro:
      'Method statement for moving a socket, switch or light point to match the current drawing revision in DemoDev towers. Work dead, test before plaster, blank the old point.',
    references: [
      'IS 732:2019 Code of practice for electrical wiring installations (insulation resistance)',
      'IS 3043:2018 Code of practice for earthing (continuity of protective conductors)',
      'CPWD General Specifications for Electrical Works, Part I Internal',
    ],
    steps: [
      s(1, 'Isolate, lock out, prove dead, photograph tag', 'Electrical', 'inspect', {}, 'Photo of the lockout tag on the breaker'),
      s(2, 'Mark new position per current drawing revision', 'Electrical', 'inspect', {}, 'Photo of the marked position with the drawing revision visible'),
      s(3, 'Chase wall, lay conduit and box, photograph before plaster', 'Electrical', 'work', { beforeClosing: true }, 'Photo of the conduit and box before plaster'),
      s(4, 'Insulation resistance test', 'Electrical', 'test', { beforeClosing: true, witness: true }, 'Tester display photo', { op: '>=', value: 1, unit: 'MOhm' }),
      s(5, 'Make good plaster', 'Civil', 'work', {}, 'Photo of the plastered wall'),
      s(6, 'Fit socket, earth continuity test', 'Electrical', 'test', { witness: true }, 'Tester display photo', { op: '<=', value: 1, unit: 'Ohm' }),
      s(7, 'Blank the old point, photograph', 'Electrical', 'work', {}, 'Photo of the blanked old point'),
    ],
  },
];

export const WORK_ORDERS: WorkOrder[] = [
  { woId: 'WO-101', contractorName: 'Bedrock Structures', trade: 'Structure', discipline: 'structural', tower: 'A', floorFrom: 1, floorTo: 20 },
  { woId: 'WO-111', contractorName: 'Finecraft Interiors', trade: 'Finishes', discipline: 'architectural', tower: 'A', floorFrom: 1, floorTo: 10 },
  { woId: 'WO-112', contractorName: 'Finecraft Interiors', trade: 'Finishes', discipline: 'architectural', tower: 'A', floorFrom: 11, floorTo: 20 },
  { woId: 'WO-114', contractorName: 'AquaSeal Contractors', trade: 'Plumbing and waterproofing', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 10 },
  { woId: 'WO-113', contractorName: 'AquaSeal Contractors', trade: 'Plumbing and waterproofing', discipline: 'plumbing', tower: 'A', floorFrom: 11, floorTo: 20 },
  { woId: 'WO-121', contractorName: 'VoltLine Electricals', trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 1, floorTo: 10 },
  { woId: 'WO-122', contractorName: 'VoltLine Electricals', trade: 'Electrical', discipline: 'electrical', tower: 'A', floorFrom: 11, floorTo: 20 },
  { woId: 'WO-131', contractorName: 'AirFlow MEP', trade: 'Mechanical', discipline: 'mechanical', tower: 'A', floorFrom: 1, floorTo: 20 },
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
  agent: 'HandoverLens agent',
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
};

// Third entry is the wow snag, so on a fresh project it becomes HL-3.
export const SEED_SNAGS: SeedSnag[] = [
  { unitId: 'A-03-0302', room: 'Kitchen', discipline: 'plumbing', rawText: 'Sink waste trap dripping under the counter', target: 'closed', daysAgo: 21, pinX: 0.3, pinY: 0.6 },
  { unitId: 'A-07-0701', room: 'Master bath', discipline: 'plumbing', rawText: 'Damp patch on the ceiling below the bathroom of 0801', target: 'in_progress', recorded: 4, daysAgo: 34, pinX: 0.5, pinY: 0.4 },
  { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Water seeping at the skirting outside the shower. Tiles in this corner look recently re-laid.', target: 'in_progress', recorded: 2, wow: true, daysAgo: 9, pinX: 0.35, pinY: 0.3 },
  { unitId: 'A-12-1201', room: 'Master bedroom', discipline: 'electrical', rawText: 'Socket in master bedroom is on the wrong wall, drawing rev C moved it', target: 'raised', daysAgo: 3, pinX: 0.8, pinY: 0.5 },
  { unitId: 'A-12-1202', room: 'Living', discipline: 'architectural', rawText: 'Hairline crack in plaster above the entrance door', target: 'raised', daysAgo: 2, pinX: 0.6, pinY: 0.85 },
  { unitId: 'A-15-1503', room: 'Bath', discipline: 'plumbing', rawText: 'Shower floor ponding near the drain, water stands after use', target: 'rca_recorded', daysAgo: 6, pinX: 0.4, pinY: 0.6 },
  { unitId: 'A-18-1804', room: 'Bedroom 2', discipline: 'electrical', rawText: 'Switch board fixed at the wrong height, drawing says 1200 mm', target: 'plan_approved', daysAgo: 5, pinX: 0.2, pinY: 0.3 },
  { unitId: 'A-05-0504', room: 'Living', discipline: 'electrical', rawText: 'TV point on the wrong wall, drawing rev B moved it', target: 'closed', daysAgo: 25, pinX: 0.1, pinY: 0.5 },
  { unitId: 'A-09-0903', room: 'Kitchen', discipline: 'electrical', rawText: 'Hob socket needs relocation per kitchen drawing rev D', target: 'closed', daysAgo: 19, pinX: 0.7, pinY: 0.3 },
  { unitId: 'A-14-1401', room: 'Common bath', discipline: 'plumbing', rawText: 'Leak at the concealed diverter, wall damp outside the bath', target: 'chain_complete', daysAgo: 10, pinX: 0.5, pinY: 0.5 },
  { unitId: 'A-16-1602', room: 'Living', discipline: 'mechanical', rawText: 'AC drain line sweating where it enters the wall', target: 'raised', daysAgo: 1, pinX: 0.9, pinY: 0.2 },
  { unitId: 'A-02-0201', room: 'Living', discipline: 'structural', rawText: 'Honeycombing visible at the column base near the balcony door', target: 'raised', daysAgo: 38, pinX: 0.15, pinY: 0.15 },
  { unitId: 'A-19-1901', room: 'Master bath', discipline: 'plumbing', rawText: 'Ceiling damp below bathroom, stain growing', target: 'raised', daysAgo: 2, pinX: 0.5, pinY: 0.5 },
  { unitId: 'A-10-1004', room: 'Kitchen', discipline: 'plumbing', rawText: 'Seepage behind the kitchen sink at the wall joint', target: 'closed', daysAgo: 30, pinX: 0.4, pinY: 0.4 },
  { unitId: 'A-11-1103', room: 'Bedroom 1', discipline: 'electrical', rawText: 'Light point not as per drawing, off centre by 600 mm', target: 'in_progress', recorded: 3, daysAgo: 8, pinX: 0.5, pinY: 0.5 },
  { unitId: 'A-06-0602', room: 'Bath', discipline: 'plumbing', rawText: 'Wet-area leak at the floor trap', target: 'closed', daysAgo: 28, pinX: 0.6, pinY: 0.7 },
  { unitId: 'A-17-1701', room: 'Balcony', discipline: 'plumbing', rawText: 'Balcony drain slow, water stands near the door sill', target: 'rca_confirmed', daysAgo: 7, pinX: 0.3, pinY: 0.5 },
  { unitId: 'A-20-2004', room: 'Master bedroom', discipline: 'electrical', rawText: 'Bedside switch on the wrong side of the bed per drawing', target: 'closed', daysAgo: 22, pinX: 0.7, pinY: 0.6 },
  { unitId: 'A-13-1302', room: 'Kitchen', discipline: 'plumbing', rawText: 'Seepage behind the kitchen sink, skirting swelling', target: 'in_progress', recorded: 5, daysAgo: 11, pinX: 0.5, pinY: 0.6 },
  { unitId: 'A-08-0801', room: 'Living', discipline: 'electrical', rawText: 'Socket position clashes with the wardrobe on the drawing', target: 'raised', daysAgo: 1, pinX: 0.85, pinY: 0.7 },
];
