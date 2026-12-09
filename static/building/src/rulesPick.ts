// The rules packs a person can pick on screen. The product is US-only on screen: other markets' packs stay in the
// repo (a rules agent writes a cited Confluence page for them) but are never offered in a picker.
import { RULES, type RulesPack } from '../../../src/core/rules';

export const PICK_RULES: RulesPack[] = Object.values(RULES).filter((r) => r.id.startsWith('US-'));

/** The pack to preselect: the saved one when it is offered, else Texas (the demo's own). */
export const pickable = (id?: string): string => (PICK_RULES.some((r) => r.id === id) ? (id as string) : 'US-TX');
