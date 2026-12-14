# Glossary (plain words)

US words first, India/UK words in brackets.

- **Punch item (snag):** one defect found at a walkthrough or reported by a buyer. One Jira issue in the HL project.
- **Fix chain:** the proof behind one punch item: a confirmed root cause, an approved repair plan, every step recorded with evidence, witnessed where required, and a final sign-off by someone who did none of the work.
- **Gate:** the single check (`src/core/gate.ts`) that says whether a punch item may close. The issue panel, the Jira workflow validator on Done, and the Rovo agent all use it, so they can't disagree.
- **Step:** one numbered line of the repair procedure, with a kind (inspect, work, test), an optional limit (for example "≤ 0.1 bar drop"), and whether it needs a witness (a hold point).
- **Hold point:** a step that a witness must see and sign before the next step counts.
- **Repair procedure (method statement):** the company's own installation or repair steps, stored as a Confluence page labelled `punchwalk-procedure` in the space set in admin. The agent cites its title, version and step number.
- **Root cause:** why the defect happened (workmanship, material, design, other trade, user damage). Recorded by the contractor, confirmed by a different person.
- **Scope map:** the work-order table that routes a punch item to a contractor by tower, floor range and trade.
- **Cure clock:** the deadline on a punch item, set by the active rules pack (for example California's claim response times, or India's 30 days under RERA).
- **Rules pack / Local rules page:** cited local defect rules (cover periods, deadlines, words). Shipped for the US/California and India; for other countries the local-rules agent drafts a Confluence page that a person approves.
- **Handover record:** the Confluence page written when a punch item closes, and the per-unit record with the buyer's sign-off.
- **Demo mode:** one account plays all four roles. The duty check still refuses; a labelled, logged "Demo only" override lets a single judge continue.
- **Demo override:** an audited exception, available only in demo mode, after a real refusal.
- **Portal customer:** a JSM customer account, not a licensed Jira user. Contractors and buyers use the portal.
- **DemoDev:** the fictional builder. **DemoDev Skyline** is its fictional 20-floor condo tower in California.
