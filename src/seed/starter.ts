// Starter repair procedures a new property gets in its Confluence space, one per "proven repair" type. The builder
// edits them in Confluence; SmartSnagFix reads whatever the page says. Public codes are named, never quoted; steps and
// limits are illustrative starting points, not engineering advice.
import type { Step } from '../core/types';
import type { Allowance, ProcedureDef } from './demodev';

// Crew and material allowances on work steps are illustrative starting points too; the builder sets its own.
const s = (stepNo: number, name: string, trade: string, kind: Step['kind'], flags: { beforeClosing?: boolean; witness?: boolean }, evidence: string, limit: Step['limit'] = null, allow: Allowance = {}): Omit<Step, 'stepId'> => ({
  stepNo,
  name,
  trade,
  kind,
  required: true,
  beforeClosing: !!flags.beforeClosing,
  witness: !!flags.witness,
  evidence,
  limit,
  ...(allow.crew !== undefined ? { crewMax: allow.crew } : {}),
  ...(allow.material ? { material: allow.material } : {}),
});

const NOTE = 'Starter procedure from SmartSnagFix. Edit it to match how your company works; SmartSnagFix follows this page.';

export const STARTER_PROCEDURES: ProcedureDef[] = [
  {
    procedureId: 'SP-WP-01',
    title: 'Starter SP-WP-01 Wet-area leak repair',
    discipline: 'plumbing',
    defectTypes: ['leak', 'water stain', 'wet wall', 'shower leak', 'ceiling stain below bathroom', 'water at baseboard'],
    version: '1.0',
    intro: `${NOTE} Find and fix the source before anything is covered. Critical steps need a video check.`,
    references: ['ANSI A118.10, waterproof membranes for thin-set tile', 'ASTM D5957, flood testing of horizontal waterproofing', 'International Plumbing Code (as adopted locally)'],
    steps: [
      s(1, 'Photograph the damage and record a moisture reading', 'Plumbing', 'inspect', {}, 'Photo with the moisture meter in frame'),
      s(2, 'Open up and photograph the leak source', 'Plumbing', 'inspect', { beforeClosing: true }, 'Photo of the joint, drain or pipe'),
      s(3, 'Repair the source', 'Plumbing', 'work', {}, 'Photo of the repair before covering', null, { crew: 1 }),
      s(4, 'Pressure test the repaired line', 'Plumbing', 'test', { beforeClosing: true, witness: true }, 'Gauge photo at start and end', { op: '<=', value: 1.5, unit: 'psi', period: '2 h' }),
      s(5, 'Re-waterproof the area, two coats', 'Waterproofing', 'work', { beforeClosing: true }, 'Photo of both coats', null, { crew: 2, material: { name: 'Membrane', max: 1.5, unit: 'gal' } }),
      s(6, 'Flood test', 'Waterproofing', 'test', { beforeClosing: true, witness: true }, 'Photo of the marked water level at start and after 24 h', { op: '<=', value: 0.08, unit: 'in', period: '24 h' }),
      s(7, 'Repair the finishes and photograph the finished area', 'Finishes', 'work', {}, 'Photo of the finished area', null, { crew: 2 }),
    ],
  },
  {
    procedureId: 'SP-EL-01',
    title: 'Starter SP-EL-01 Electrical fault repair',
    discipline: 'electrical',
    defectTypes: ['outlet not working', 'breaker trips', 'sparks', 'switch fault', 'light not working', 'outlet position', 'gfci trips'],
    version: '1.0',
    intro: `${NOTE} Work with the power off. Test before closing walls.`,
    references: ['NFPA 70, National Electrical Code (as adopted locally)', 'NFPA 70E, electrical safety in the workplace'],
    steps: [
      s(1, 'Shut off, lock out, verify dead', 'Electrical', 'inspect', {}, 'Photo of the lockout tag on the breaker'),
      s(2, 'Find and photograph the fault', 'Electrical', 'inspect', { beforeClosing: true }, 'Photo of the fault'),
      s(3, 'Repair or replace the faulty part', 'Electrical', 'work', {}, 'Photo of the repair before covering', null, { crew: 1 }),
      s(4, 'Insulation resistance test', 'Electrical', 'test', { beforeClosing: true, witness: true }, 'Tester display photo', { op: '>=', value: 1, unit: 'MOhm' }),
      s(5, 'Ground continuity test', 'Electrical', 'test', { witness: true }, 'Tester display photo', { op: '<=', value: 1, unit: 'Ohm' }),
      s(6, 'Re-energize and test the circuit and GFCI', 'Electrical', 'inspect', {}, 'Photo of the tester on the outlet'),
    ],
  },
  {
    procedureId: 'SP-ST-01',
    title: 'Starter SP-ST-01 Structural crack assessment and repair',
    discipline: 'structural',
    defectTypes: ['crack', 'structural crack', 'slab crack', 'beam crack', 'foundation crack', 'spalling'],
    version: '1.0',
    intro: `${NOTE} An engineer decides the repair. Monitor before closing.`,
    references: ['ACI 224.1R, causes, evaluation and repair of cracks in concrete structures', 'International Building Code (as adopted locally)'],
    steps: [
      s(1, 'Photograph the crack with a crack gauge', 'Structure', 'inspect', {}, 'Photo with the crack-width gauge in frame', { op: '<=', value: 0.04, unit: 'in' }),
      s(2, 'Engineer assessment recorded', 'Structure', 'inspect', { beforeClosing: true, witness: true }, 'Photo of the signed assessment'),
      s(3, 'Repair as the engineer specified', 'Structure', 'work', { beforeClosing: true }, 'Photo of the repair', null, { crew: 3 }),
      s(4, 'Re-measure after the monitoring period', 'Structure', 'test', { beforeClosing: true, witness: true }, 'Photo with the gauge after monitoring', { op: '<=', value: 0, unit: 'in', period: '14 d' }),
      s(5, 'Repair the finishes', 'Finishes', 'work', {}, 'Photo of the finished area'),
    ],
  },
  {
    procedureId: 'SP-ME-01',
    title: 'Starter SP-ME-01 HVAC fault repair',
    discipline: 'mechanical',
    defectTypes: ['no cooling', 'no heat', 'ac leak', 'condensate leak', 'noisy fan', 'duct', 'thermostat'],
    version: '1.0',
    intro: `${NOTE} Check the system, fix the cause, prove it performs.`,
    references: ['International Mechanical Code (as adopted locally)', 'ACCA Manual D, residential duct systems'],
    steps: [
      s(1, 'Record the fault and supply-air temperature', 'HVAC', 'inspect', {}, 'Photo of the thermometer at the supply register'),
      s(2, 'Find and photograph the cause', 'HVAC', 'inspect', { beforeClosing: true }, 'Photo of the cause'),
      s(3, 'Repair', 'HVAC', 'work', {}, 'Photo of the repair', null, { crew: 2 }),
      s(4, 'Temperature split test', 'HVAC', 'test', { witness: true }, 'Photos of return and supply readings', { op: '>=', value: 15, unit: 'F' }),
      s(5, 'Check the condensate drain runs clear', 'HVAC', 'inspect', { beforeClosing: true }, 'Photo of the drain outlet running'),
    ],
  },
  {
    procedureId: 'SP-EN-01',
    title: 'Starter SP-EN-01 Window or door water ingress',
    discipline: 'architectural',
    defectTypes: ['window leak', 'door leak', 'water at window', 'sill leak', 'water ingress'],
    version: '1.0',
    intro: `${NOTE} Test the opening, fix the seal or flashing, test again.`,
    references: ['AAMA 501.2, field water test of installed windows and doors', 'ASTM E1105, field water penetration test'],
    steps: [
      s(1, 'Photograph the damage and the opening', 'Envelope', 'inspect', {}, 'Photo of the window or door and the stain'),
      s(2, 'Water test to find the entry point', 'Envelope', 'inspect', { beforeClosing: true }, 'Photo or video of the test'),
      s(3, 'Repair the seal, flashing or frame', 'Envelope', 'work', { beforeClosing: true }, 'Photo of the repair before trim goes back', null, { crew: 2, material: { name: 'Sealant', max: 2, unit: 'tube' } }),
      s(4, 'Water test after the repair', 'Envelope', 'inspect', { beforeClosing: true, witness: true }, 'Photo of the dry interior after the test'),
      s(5, 'Repair the finishes', 'Finishes', 'work', {}, 'Photo of the finished area'),
    ],
  },
];
