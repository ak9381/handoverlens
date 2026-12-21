// The DemoDev starter Materials policy (fictional). The demo seed writes it as a Confluence page next to the procedure
// pages, so the approval limits, wastage and recovery rules in the demo come from a page, like a real company's would.
// Every name, limit, percentage and rate here is made up for the demo; none is estimating or legal advice.
import type { PolicyDraft } from '../core/materialsPolicy';

export const DEMO_POLICY_TITLE = 'Skyline Materials policy';

export const DEMO_POLICY: PolicyDraft = {
  header: { Company: 'Skyline', Version: '1', 'Effective date': '2026-12-01', 'Owner role': 'Costing engineer (approver)', Currency: 'USD', 'Contract type for tax': 'lump sum' },
  supply: [
    ['Membrane', 'builder', 'approved vendor', 'Site engineer (qa)'],
    ['Thinset', 'builder', 'own yard or factory', 'Site engineer (qa)'],
    ['Conduit', 'contractor', "contractor's choice", 'Contractor'],
    ['Patching plaster', 'contractor', "contractor's choice", 'Contractor'],
  ],
  vendors: [
    ['Membrane', 'Approved supplier', 'Site Std WP-M2 liquid membrane', 'no'],
    ['Thinset', 'Site yard', 'Site Std TS-1 thinset', 'yes'],
  ],
  approvals: [
    ['material request', '500', 'Costing engineer (approver)', 'none'],
    ['material request', 'no limit', 'Costing engineer (approver)', 'Site engineer (qa)'],
    ['extra PO', '200', 'Costing engineer (approver)', 'none'],
    ['extra PO', 'no limit', 'Costing engineer (approver)', 'Site engineer (qa)'],
    ['back-charge', '250', 'Costing engineer (approver)', 'none'],
    ['back-charge', 'no limit', 'Costing engineer (approver)', 'Site engineer (qa)'],
  ],
  wastage: [
    ['Membrane', '10', '20'],
    ['Thinset', '5', 'none'],
  ],
  issue: [
    ['Membrane', 'yes', 'none'],
    ['Thinset', 'no', 'none'],
  ],
  recovery: [
    ['Membrane', '45 per gal', '1', 'pay application', '7'],
    ['Thinset', 'none', '1', 'pay application', '7'],
  ],
};
