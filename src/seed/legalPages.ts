// Fictional DemoDev site rules pages, seeded and pinned for the demo. No real HOA, builder or contract text.
import type { SiteRulesDraft } from '../core/legalPage';

export const DEMO_HOA_TITLE = 'DemoDev Skyline HOA rules';
export const DEMO_SUBCONTRACT_TITLE = 'DemoDev subcontract terms';

export const DEMO_HOA: SiteRulesDraft = {
  kind: 'hoa',
  rows: [
    { clause: '4.2', rule: 'Work on site only between 8 am and 6 pm on weekdays.', appliesTo: 'all steps', limit: 'hours 08:00 to 18:00 Mon to Fri', force: 'must' },
    { clause: '6.1', rule: 'Wet work on balconies needs the HOA approval letter first.', appliesTo: 'trade: Waterproofing', limit: 'needs: HOA approval letter', force: 'must' },
  ],
};

export const DEMO_SUBCONTRACT: SiteRulesDraft = {
  kind: 'subcontract',
  rows: [
    { clause: '7.2', rule: 'The builder holds at least 10% retainage on each pay application.', appliesTo: 'setting: retainage', limit: '>= 10 %', force: 'must' },
    { clause: '9.1', rule: 'The trade gets at least 5 working days after written notice to start a repair.', appliesTo: 'setting: cure days', limit: '>= 5 working days', force: 'must' },
    { clause: '9.4', rule: 'The trade sends a missing step photo within 2 working days of the ask.', appliesTo: 'setting: proof ask days', limit: '<= 2 working days', force: 'should' },
    { clause: '11.3', rule: 'The balcony ponding test is held at least 24 hours.', appliesTo: 'step: MS-WP-03 step 7', limit: '>= 24 h', force: 'must' },
  ],
};
