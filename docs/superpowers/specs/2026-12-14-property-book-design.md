# Property book: set up your own building, one memory for people and the agent

Date: 14 Dec 2026. Status: draft for Akash's approval.

## Why
Both judges (K and L, 14 Dec) feared "a single hardcoded demo path": everything starts from the DemoDev loader. A judge who sets up a building in minutes and sees the gate, Rovo and the bill check work on it cannot think that. It also gives SmartSnagFix a real first day (onboarding), and an idea judges have not seen: the agent's memory of the building is the same Confluence pages people read and correct.

## Goals
- A judge goes from a fresh install to their own building with punch items in about 3 minutes.
- A builder can bring their own floor plan images and a spreadsheet of punch items already reported.
- One memory: the facts the Rovo agent uses about the building (units, unit types, rooms, drawings) live on Confluence pages that people read and edit; the agent cites those pages.

## Non-goals
- No Neo4j or any outside database. No reading drawings automatically (no OCR, no AI on drawings).
- No real builders' drawings. Plans are our own drawn set or an openly licensed set whose license we have checked.
- No change to how the 3D building looks: an onboarded building renders with the same Tower3D look and colors as today.

## Anti-goals
- A second path that only works for the demo building.
- Two copies of the truth that drift: if a person edits the page and the agent does not see it, the idea fails.

## Approaches considered
1. **Neo4j graph plus Confluence pages.** Rich queries, but a second outside service judges must trust, more setup, 4+ days. Rejected.
2. **Teamwork Graph connector as the memory.** Native, but Preview, ingestion is slow to show up, and people cannot read or edit it as a page. Rejected.
3. **Confluence pages as the memory (picked).** The app writes a page tree; each page has a readable table and the same facts in page content properties; the agent reads the properties and cites the page; people edit the table and press "Check page changes" in the app, which shows the differences and a person accepts them. Native, readable, citable.

## Design
**Setup wizard** (Setup.tsx today: start, what, units, run, done) gains:
- "Use sample drawings" (our drawn Type A and Type B plans, prefilled, the judge path) or "Upload your drawings" (one image per unit type).
- Place rooms: the plan image sits under the room grid; drag and resize room boxes onto it, name each room. Reuses PlanImage and the room pin code.
- Import punch items (optional): a CSV with unit, room, trade, description (parseCsv exists). Each row becomes a Jira work item pinned to its room, routed by the existing scope map. Bad rows are listed with the reason, never silently dropped.

**Property book in Confluence** (written on "Run"):
- One page per building (floors, unit count, unit types, link to the Jira project), one per unit type (drawing, rooms table), and an index.
- Each page stores its facts in a content property (`smartsnagfix.property`). The Rovo agent gets a read action for it and cites the page.
- "Check page changes": the app reads the pages, shows what people changed in the rooms tables, and a person accepts or rejects each change. Raw input stays frozen; accepted changes update storage.

**Unchanged:** the gate, procedures, fix chain, bill check, and the 3D building look.

## Size and dates
About 2 days, 14 and 15 Dec. Production freeze moves to 16 Dec; filming 17 to 19 Dec. The demo loader stays as a second path.

## Left to the builder
Exact CSV columns and error copy, the room drag interaction details, page layout, the action name, tests (unit for the CSV parser and the page diff; e2e for the wizard path).
