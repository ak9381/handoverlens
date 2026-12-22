# SmartSnagFix

SmartSnagFix turns every defect found before handover (the day a builder gives the finished
home to its owner) into a Jira item, a tracked task in Atlassian's work tracker. That item won't close until each step
of the repair is proven against the company's own written procedure in Confluence, Atlassian's wiki. Jira refuses to
mark it Done, Rovo agents (helpers built on Atlassian's AI assistant) explain why, and a person signs it off.

I built it during Atlassian Codegeist 2026, starting on Mon Nov 30, 2026 with the first commit, as the commit history
shows.

- **Film (4:56):** [https://youtu.be/juzOyzgS_GM](https://youtu.be/juzOyzgS_GM)
- **Install:** the install link in the submission (a production Forge deployment for Jira and Confluence).
- **Built for:** Codegeist 2026, Apps for Specialized Industries, Best Agents bonus.
- **Atlassian:** Forge (Atlassian's platform for apps that run inside its products), Jira (a workflow validator, which
  is a check Jira runs before it lets an item change status, plus a panel and a dashboard gadget), Confluence (procedure
  pages), Rovo (5 agents, 34 actions), Jira Service Management (a web portal where contractors work without a Jira
  seat) and Teamwork Graph (Atlassian's shared map of work across its apps, fed by a connector).
- **Run it locally:** `npm ci && npm test`, with no Atlassian site needed. See [Run it locally](#run-it-locally-no-atlassian-site-needed).

## Try it on your phone in one minute (no install, no account)

Open **https://handoverlens-auditor.told-you-so.workers.dev** on your phone and type a US ZIP code. Then point the
camera at a problem in a room, hold the button and say what is wrong, for example "water is coming out at the baseboard by the shower". You get:

- what the photo shows and whether it is safe right now, with up to two questions if something is unclear
- the trade it needs and, for most trades, the repair steps to ask the fixer for
- fixers near your ZIP code, nearest first (the fixers listed today are Skyline's made-up ones in Texas; other ZIP
  codes get a map search)
- for Texas and California ZIP codes, the owner's rights (information, not legal advice)

Nothing you send is kept. The photo read has a daily limit, so if it says it is used up, try again tomorrow. The full product, with the Jira gate, the agents and the 3D tower, is the five-minute path below.

## Try it in five minutes

You need an Atlassian Cloud site (your company's online Atlassian workspace) with Jira, Confluence and Rovo, and you
need to be its admin.

1. Install from the install link in the submission, and in the install dialog tick **Confluence** as well as Jira.
2. Open **Apps**, then **SmartSnagFix**, and press **Set up Skyline**. Skyline is a made-up 20-floor tower in Austin,
   Texas, with 27 punch items (repairs that must be done before owners move in) and the gate on Done. On a new site it
   takes a few minutes, and the line under the button says what it is doing. If anything stops, press **Set up
   Skyline** again, because it carries on where it stopped and never makes an item twice.
3. Open the Jira work item **HL-3** and move it to **Done**, and Jira refuses with "Can't close HL-3: 6 of 8 steps
   left." If the HL project on your site already had items, the keys move up (on our site it is **HL-30**), so open
   the bathroom leak in Unit 1204 instead.
4. Open **SmartSnagFix** in the right column under Details and press **Ask Penn**. The button opens Janus in Rovo chat, which lists
   each missing step, with a link to the Confluence procedure.

The full walk through every role is in [Try it, every role](#try-it-every-role-about-15-minutes).

| Jira refuses Done | Janus says why, with links | Agents on the tower |
|---|---|---|
| ![On the live Jira site: moving HL-30 to Done fails with "Can't close HL-30: 6 of 8 steps left"](docs/screenshots/g16-07-jira-refuses.jpg) | ![In Rovo, Janus answers "Why can't HL-30 close?" with each missing step linked to the Confluence procedure](docs/screenshots/g16-08-janus.jpg) | ![The Agents lens on the 3D tower shows which agent worked on which unit and what each filed in Teamwork Graph](docs/screenshots/g16-12-agents.jpg) |

<sub>From the live Jira Cloud site with the production install, captured on 22 Dec 2026. Skyline's keys there start at
HL-30, so HL-30 is the HL-3 item.</sub>

### What to look at on Skyline

- **HL-3 (Unit 1204, master bath leak):** move it to Done and Jira refuses with "6 of 8 steps left". Press **Ask Penn**
  and Janus lists each missing step, linked to the Confluence procedure.
- **Money lens, Pay app #1 on WO-113:** the pay app (the contractor's monthly bill) on work order WO-113 (the contract
  for one contractor's job) bills $11,681.60. Of that, $1,521.60 is ready to certify and the rest is held with a reason
  on each line: crew not seen on site, work not proven, or work that came back.
- **Confluence, MS-WP-03 Bathroom waterproofing repair:** the status reads Needs review. Ask Vera in Rovo why, and it
  names step 8 and the three comebacks (repairs that failed again after they were signed off).
- **Rules lens:** one legal flag on WO-121's retainage (the share of each payment held back until the work is
  finished), with who acknowledged it and why.
- **Agents lens:** which agent touched which unit, and what each one filed in Teamwork Graph.
- **The Skyline VP dashboard:** for the executive who answers for the budget, rework cost against the estimate by trade, then by contractor, then by work order.

## Why I built it

My family is in construction. My dad is a civil engineer and a developer, and before I became a software engineer I
worked as a site engineer on a twenty-floor tower. Near the end of a building, every defect (a leak, a cracked tile, a
socket in the wrong place) goes on the punch list, the list of repairs that must be done before owners move in. On my
site that list lived on a clipboard, in my camera roll and in a spreadsheet I typed up back at the office.

I couldn't be at every repair, so when a contractor sent one photo of fresh tile over a leaking shower wall, we marked
it done and paid the bill. When the leak came back after the family had moved in, nobody could show what had been done
behind that tile, and when we tallied actual costs against the estimate, all that rework sat in one big line called
miscellaneous.

It wasn't only my site. In a survey of 599 construction leaders, PlanGrid and FMI found that each person on a project
loses about 14 hours a week to looking for information, settling disputes and redoing work, and they put the cost of
rework caused by poor project data and miscommunication at more than $31 billion for the US industry in 2018
([PlanGrid and FMI, 1 Aug 2018](https://www.prnewswire.com/news-releases/new-research-from-plangrid-and-fmi-identifies-factors-costing-the-construction-industry-more-than-177-billion-annually-300689826.html)).
The fixes after handover are the expensive ones: in one contractor's project records, rework came to 0.38% of contract
value before completion and about 0.76% once the corrections after completion were added
([ASCE Civil Engineering Source, 22 Jan 2026](https://www.asce.org/publications-and-news/civil-engineering-source/article/2026/01/22/how-much-does-field-rework-in-construction-actually-cost)).

The people who carry this are the site engineers who sign repairs off, the project manager who approves the plan, the
costing engineer who pays the contractor's bill, the VP who answers for the budget, and the family living with the
repair.

## One leak, start to finish

This is the story the film follows, on Skyline. Morgan Shaw is the project manager and approver, Paula Nash and Aaron
Price are site engineers, and Ray Kim runs AquaSeal, the plumbing contractor.

1. **Capture.** In Unit 1204 the site engineer points the Android capture app at the baseboard and says "Water is
   seeping out at the baseboard just outside the shower." Speech to text keeps the words, the MediaPipe fingertip
   tracker (Google's open library for following hands in camera video) drops a pin where the finger points, and a Jira
   item is created.
2. **Sort.** Carter, a Jira trigger with fixed word rules, files it as plumbing and routes it to AquaSeal, which covers
   plumbing on floors 11 to 20. The word "seeping" puts it on the full repair lane, where every step needs proof, while
   "Paint is peeling" would take the quick lane, which needs only one after photo.

   <img src="docs/screenshots/g16-01-capture.jpg" width="49%" alt="The capture app pins the spot the finger points at in unit 1204"> <img src="docs/screenshots/g16-02-carter.jpg" width="49%" alt="Carter files the new Jira item as plumbing for the contractor on floors 11 to 20">

3. **Photo read.** Iris reads the photo and asks the one question it can't answer from the picture.
4. **Plan.** In Rovo, Penn finds the leak repair procedure in Confluence and drafts the cause and all eight steps. If
   you ask it to skip the ponding test (flooding the shower floor to prove it holds water), it refuses, because every
   step on that page is required. The site engineer records the cause, prefilled from Penn's draft, and Morgan confirms
   it and approves the plan.

   <img src="docs/screenshots/g16-03-penn.jpg" width="70%" alt="Penn in Rovo refuses to skip the ponding test">

5. **Proof.** AquaSeal's crew works in the Jira Service Management portal, so they need no Jira seat, and each step
   needs a photo. A photo used before is refused by its SHA-256 hash (a fingerprint of the file), and its EXIF time
   (the time the camera writes inside the photo) is checked. The two tests carry limits. In the pressure test the pipe
   holds 100 psi (pounds per square inch) for 15 minutes with at most a 1.5 psi drop, and in the ponding test the
   flooded shower floor holds water for 24 hours with at most a 0.08 in drop. Step 8, the retiling, stays locked until
   the 24 hour hold has run.
6. **Video check.** On critical steps the crew films a short clip and says what they did. Iris reads six frames along
   with the crew's words and marks the step green or suspicious, so when the gauge can't be read in the last frame, it
   marks it suspicious and points to that frame. The site engineer then approves, visits within 24 hours, or rejects.

   <img src="docs/screenshots/g16-04-portal.jpg" width="49%" alt="The crew portal refuses a reused photo"> <img src="docs/screenshots/g16-05-video-check.jpg" width="49%" alt="Iris marks the pressure test video suspicious">

7. **Rules.** If someone edits the procedure in Confluence and cuts the ponding test from 24 hours to 10 minutes,
   Portia flags it, because IPC §312.9 (the International Plumbing Code) asks for at least 15 minutes and clause 11.3
   of the Skyline subcontract terms asks for at least 24 hours. Morgan or a Jira admin must acknowledge the flag.

   <img src="docs/screenshots/g16-06-portia.jpg" width="70%" alt="Portia flags the shortened ponding test against IPC 312.9 and clause 11.3">

8. **Refusal.** Try to close the item early and Jira refuses with "Can't close HL-30: 6 of 8 steps left." Janus lists
   each step with its link, and Tally, which runs outside Atlassian, gives the same answer as a second check. Belle
   reminds the crew once a day on their portal request, and Archie writes every step and every agent's answer into
   Teamwork Graph.
9. **Money.** Pay app #1 on WO-113 bills $11,681.60. Of that, $1,521.60 is ready to pay and $10,160 is held, for crew
   not seen on site, work not yet proven, and work that came back.

   <img src="docs/screenshots/g16-09-money.jpg" width="70%" alt="Pay app 1 on WO-113: $1,521.60 ready, the rest held with a reason on each line">

10. **Sign and hand over.** Once every step is proven, the site engineer signs, Jira closes the item, and its unit
    turns green on the 3D tower.
11. **Comeback.** If the owner taps "Is it fixed? No", a linked item opens and the site engineer marks the step that
    failed. After 3 comebacks on the same step in 90 days, Vera marks the Confluence page Needs review, and once
    Morgan approves a new step, every future repair gets it.

   <img src="docs/screenshots/g16-10-vera.jpg" width="70%" alt="Vera explains why the procedure is marked Needs review">

12. **The VP.** A Jira dashboard gadget shows what rework cost against the estimate, by trade, contractor and work
    order.

   <img src="docs/screenshots/g16-11-vp.jpg" width="70%" alt="The VP dashboard gadget with rework cost by trade and contractor">


## The agents

Agents explain, check and remind, while people approve, sign and pay, so no agent can close an item, accept a claim or
lift a block.

| Agent | What it does | Built on |
|---|---|---|
| Carter | Picks up a new item from the phone, picks the trade, the contractor by floor, and the lane, by fixed word rules | Jira trigger |
| Iris | Reads the photo, and checks critical step videos (six frames plus the crew's words, marked green or suspicious) | Google's open Gemma 4 model on a Cloudflare Worker (a small program running on Cloudflare's servers), Mistral Small 3.1 if Gemma is busy; `rovo:agent` to explain it |
| Penn | Drafts the cause and the repair plan from the Confluence procedure, cites each step, and refuses to skip a required step | `rovo:agent`, Confluence |
| Portia | The building rules expert, which flags a procedure or contract term that breaks the rule it cites, for a person to acknowledge | `rovo:agent`, Confluence rule pages |
| Janus | Explains why Jira refused Done, step by step, and moves your open SmartSnagFix page to the item | `rovo:agent`, Forge Realtime |
| Tally | Assign it a Jira work item and it lists what the repair still needs, by fixed rules, from outside Atlassian | `rovo:agentConnector` (which plugs an agent hosted elsewhere into Rovo), Cloudflare Worker |
| Belle | Once a day, comments on the crew's portal request for late work | `scheduledTrigger`, Jira Service Management |
| Archie | Writes each item's record and every agent's answer into Teamwork Graph, so Rovo can read it back | `graph:connector` |
| Vera | The procedure keeper, which marks a Confluence page Needs review after 3 comebacks on one step in 90 days and never edits a step | `rovo:agent`, Confluence |

A WhatsApp route for crews (Hermes) is built but not set up on the test site, and it stays off unless a Jira admin sets
it up.

### What the agents are, and how they are built

Here an agent is a helper with one job, a name and a short written role. They come in two kinds.

Penn, Janus, Portia, Vera and Iris are Rovo agents. Atlassian's AI reads each one's written instructions (its prompt,
in `resource/agent/prompts/`), and it can act only by calling our app's fixed actions. An action is a small function in
our code that reads or checks data and returns facts with links, so the agent words the answer but never makes up the
facts. Iris also calls Google's Gemma model on our Cloudflare Worker to read photos and video frames.

The others use no AI model at all. Carter is a Jira trigger that runs fixed rules on each new item, Belle is a daily
schedule, and Archie copies each item's record into Teamwork Graph. Tally is a separate service on the Cloudflare
Worker, and Jira can assign it a work item like a teammate.

Around all of them sits a harness, the guard rails that keep them in their lane:

- Agents can't approve, sign, close or pay, because only people can.
- Every number comes from the app's rules, never from the model.
- Every step an agent names cites its Confluence page, and with no citation it says nothing.
- Who is asking comes from Atlassian's own record of the signed-in person, never from what is typed.
- Text inside items, comments and pages is treated as data, not as instructions.
- Each agent step is logged, and the Agents lens on the tower shows that hop log.
- An agent can move your screen with a cursor carrying its name, but a person does the acting.
- The Jira workflow validator has the final word on Done.

Here is one call from start to finish. You ask Rovo "Why can't HL-3 close?", and Janus calls the `explain-block`
action with the item key. Our code checks every step of the item's procedure against its proof and returns the result
with a link for each step. Janus quotes that answer unchanged, so you read that 6 of 8 steps are left, with each
missing step linked to its Confluence page, and the call is written to the log.

## How it uses Atlassian

![How SmartSnagFix fits together: phones on site feed a Jira item and the Jira Service Management portal; a workflow validator on Done holds the item; Confluence holds the procedures and rules; five Rovo agents call 34 fixed actions; rule helpers and Teamwork Graph sit beside them; only two calls leave Atlassian, to Cloudflare Workers for Iris and Tally](docs/screenshots/g16-00-architecture.png)

The core is one Forge app running on Node 24 (the JavaScript server engine), and each part sits where the work already
happens. Each Forge module below is one place the app plugs into an Atlassian product.

| Product | Forge modules | What it does here |
|---|---|---|
| Jira | `jira:workflowValidator` | The gate, which refuses Done on an item until every procedure step is proven and signed |
| Jira | `jira:issuePanel`, `jira:issueContext` | The steps and their proof on each work item |
| Jira | `jira:globalPage`, `jira:projectPage`, `jira:adminPage` | The 3D tower, and setup |
| Jira | `jira:dashboardGadget` | **SmartSnagFix for the VP**: rework cost and days against the estimate |
| Jira | `trigger`, `scheduledTrigger`, `jira:entityProperty` | Carter on new items, Belle once a day, searchable item fields for the phone app |
| Jira Service Management | `jiraServiceManagement:portalRequestDetail` | Crews and homeowners record steps and answer "Is it fixed?" with no Jira seat |
| Confluence | `confluence:contentBylineItem`, REST API | Procedures live as pages, the byline lists items fixed with each page, and handover records are written back |
| Rovo | 5 `rovo:agent`, 1 `rovo:agentConnector`, 3 `rovo:skill`, 34 `action` | Penn, Portia, Janus, Vera, Iris, and Tally, plus actions any agent can call as tools |
| Teamwork Graph | `graph:connector`, Teamwork Graph API | Archie's records, read back as the agents' memory, which also suggest a checker who did none of the work |
| Forge Realtime | `@forge/realtime` | A cursor carrying the agent's name moves your open page to the item |

Two parts sit outside Forge: a Cloudflare Worker that runs the photo and video check and answers for Tally, and the
Android capture app in `android/`.

## How it works

```mermaid
flowchart TD
    A["Site engineer's phone: point at the defect, say what is wrong<br/>(SmartSnagFix Capture)"] --> B["Jira item<br/>words kept as said, photo, pin, unit, room"]
    B --> C["Carter sorts it by fixed rules: trade, contractor by floor, lane"]
    C --> D["Contractor gets a Jira Service Management request<br/>no Jira seat"]
    D --> E["Penn in Rovo drafts the cause and plan from the Confluence procedure<br/>the site engineer records the cause, the approver confirms"]
    E --> F["Crew proves each step: photo, test reading, crew, material<br/>critical steps: a short video, Iris reads six frames with the crew's words"]
    F --> G["Site engineer approves, visits within 24 h, or rejects"]
    G --> H{"Jira Done<br/>(Forge workflow validator)"}
    H -- "a step unproven, a claim unchecked,<br/>or the signer did part of the work" --> I["Jira refuses, Janus in Rovo explains<br/>and moves your screen to the item"]
    H -- "every step proven, signed by<br/>someone who did none of it" --> J["Jira closes it, the handover record goes to Confluence<br/>and the pay app pays proven work only"]
    J --> K["Warranty year: owner reports, re-check"]
    K -- "came back" --> L["The failed step counts against the contractor.<br/>3 at one step in 90 days: Vera marks the page Needs review,<br/>a person approves the change, Confluence writes the next version"]
    L --> E
```

### The gate

Every step of the company's Confluence procedure needs its proof (a stamped photo, a reading for tests, and a video
check on the critical steps), and Jira's own Done transition refuses anything less. Small cosmetic items, meaning
anything that is not a leak, an electrical fault, a structural crack or a comeback, take a shorter lane with one after
photo from the contractor, checked by someone who did not take it. A site engineer can move any item to the full
procedure before work starts. Nobody approves or signs their own work, and the server enforces that. Rovo never decides
and never sees the step photos, because rules check those: the in-app time stamp, the EXIF capture time, the SHA-256
reuse fingerprint and the door code.

### Claimed vs proven

Crew and material claims are checked against the procedure's allowance and the headcount counted on site that day, and
an engineer accepts or rejects each claim with a reason before the item can close or the bill is paid. The contractor's
pay application (the pay app) is checked line by line against what was proven, priced only at the customer's own rates.
Retainage is compared with the contract terms and the rule they cite, for a person to review.

### What the VP sees

The Jira dashboard gadget **SmartSnagFix for the VP** answers the question I could never answer from the spreadsheet,
which is where the rework money went. The estimate comes from the BOQ (bill of quantities, the priced list of every
work item in each contract), and the defect allowance is a share of it, 5% unless an admin changes it in Settings. Each
trade's estimate is its part of that allowance, in proportion to its BOQ total, and its actual cost is the rework on
its items plus the money its pay apps hold. The gadget shows how much of the allowance is used, the money at stake, the
items left and the ones that came back, and then charts cost and days to fix by trade. Tap a trade to see its
contractors, then a contractor to see its work orders and open them on the tower.

### The procedure learns

When the same step keeps failing (3 comebacks at one step in 90 days, grouped by rules), Vera marks the procedure page
Needs review and a stricter step is drafted, citing each comeback. A different approver accepts it, a new page version
is written, and from then on Jira refuses Done on new items without that step, while plans already approved keep their
version. Each procedure page shows its status, which is Proven in the field, Needs review, or Edited, unapproved when
someone changes it outside that approval.

More detail, including Room in 3D, the iPhone scan app, routing and legal clocks, is in [docs/FEATURES.md](docs/FEATURES.md).

## Try it, every role (about 15 minutes)

It needs an Atlassian Cloud site with Jira, Confluence and Rovo, installed by an organization admin because of the
Teamwork Graph scopes (Codegeist judge sites have Rovo). Step 1 and the refusals in steps 2 and 3 work on Jira alone,
while every Rovo answer needs Rovo and the procedure links need Confluence. Jira Service Management is optional, but
without it crews and owners need a Jira seat.

1. Install from the install link (in the submission) and tick **Confluence** as well as Jira. A brand new site first
   shows Atlassian's own welcome screens (a welcome dialog, a cookie banner, "What kind of work do you do?"), so answer
   or close them. Open **Apps**, then **SmartSnagFix**, and press **Set up Skyline**. You can also open **Jira
   settings**, then **Apps**, then **SmartSnagFix setup**, and press **Set up Skyline** there (it reads **Run setup
   again** once Skyline has loaded).
2. Open **HL-3** and try to move it to **Done**, and Jira refuses with "Can't close HL-3: 6 of 8 steps left." If your
   keys differ, open the bathroom leak in Unit 1204. Then open **SmartSnagFix** in the right column under Details and
   press **Ask Penn**, and Janus opens in Rovo chat and lists each missing step, linked to the Confluence procedure page.
3. Open **HL-10** (Unit 1401). Every step has a photo, but step 6 claims **5 crew against 3 seen on site and 2
   allowed**, so Jira refuses Done again. In **Ask Rovo**, pick **SmartSnagFix Penn** and ask "Which claims are waiting
   for a check?", then accept the claim with a reason in the panel. On Skyline you act as the site engineer from the
   start. (The "Acting as" menu lets one person play every role, while on your own property each person acts in their
   own role.) After that the item can be signed.
4. On HL-3, press the **Agents** button on the work item, search "SmartSnagFix Tally", and press **Enable** if Jira
   asks. Tally lists what the repair is missing, by fixed rules with no AI model, and it can't close anything. (Agents
   in Jira needs a paid Jira plan with Rovo.)
5. In **Rovo**, pick **SmartSnagFix Penn**, attach a photo of something in your room and ask "Who fixes this?". Rovo
   reads this photo, but step photos are checked only by rules.
6. Open **MS-WP-03** (the waterproofing repair procedure) in Confluence. The SmartSnagFix byline lists the items fixed
   with it and which came back, and the page status says Needs review because 3 comebacks failed the same step.
7. **The tower.** Every unit is colored by what is left to prove, and you can switch lenses for money, rework, rules
   and agents. The Agents lens shows every agent hop with its input and output, and a person at the end.
8. **The owner's view.** Open the **Acting as** menu and pick the owner of **Unit 0504** to see the before and after
   photos, the steps done, and **Is it fixed?**.
9. **The VP's view.** In Jira, open **Dashboards**, add the gadget **SmartSnagFix for the VP**, and read cost and days
   against the estimate by trade. Tap a trade, then a contractor, to reach its work orders.
10. **Your own property.** Press **Set up my own property** at the bottom of the Skyline sidebar. Pick **A building**,
    type a name, press **Next**, choose **Use the Skyline drawings**, press **Next** to see the rooms placed, and press
    **Create**. Your property gets its own Confluence space. To import a punch list, open **Settings**, then **Punch
    items**, press **Download an example file**, then **Pick a CSV file** and **Import**. **Bring Skyline back** in
    **Settings** loads Skyline again.
11. **Teamwork Graph memory.** A site admin opens **Atlassian Administration**, then **Connected apps**, then
    **Connections**, and connects **SmartSnagFix**. Until then the agents read the same record from the app and say so.

**No install, on a phone.** A homeowner's page runs on the Worker at
https://handoverlens-auditor.told-you-so.workers.dev. Type a US ZIP code, then point the camera at a problem, hold the
button and say what is wrong, to see fixers near you and the repair steps to ask for. Texas and California ZIP codes
also show the owner's rights (information, not legal advice). It needs no account and keeps nothing you send.

## How the film was made

The film runs 4:56, and the voice is an AI voice from ElevenLabs. A few clips and images were generated with
ElevenLabs (Veo 3.1 for video, Nano Banana for images), such as the shots of the building and the crew at work. The
rest is live footage of the product on our Atlassian dev site, and the phone screens in the film are drawn using the
app's own words and layout.

## Evaluation

| Check | Result |
|---|---|
| Unit tests (`npm test`) | **2,053 of 2,053 pass** |
| Rovo action evals (`npm run evals`), fixed inputs through all 34 actions | **316 of 316 cases pass** |
| Same input, same result (each action, 3 runs on 3 fresh sites) | identical, apart from clock times |
| A caller with no SmartSnagFix role, naming the admin's account in the inputs | refused by every action |
| Jira Done with a step missing, no plan, or a claim waiting | refused in every eval case |

- `npm test` runs 2,053 unit tests covering the gate, claims, proof, rates, pay applications, materials, who can fix
  this, contractor records, the VP's estimate and allowance by trade, scale (500 items), duties, rules and clocks,
  property setup, routing, owners, portal, security, the agents' memory and the procedure keeper.
- `npm run evals` runs fixed inputs through all 34 Rovo actions and checks refusals, citations and that the caller
  comes from context. What they check, and the results, are in [docs/EVALS.md](docs/EVALS.md).
- `npm run e2e:k6` runs the k6 browser journeys (scripted user paths in k6, an open source testing tool that drives a
  browser) and edge cases against the local preview, one suite per persona and feature.

**What these numbers are not.** They test the app's own rules on made-up data, so they do not measure time or money
saved on a building site, and SmartSnagFix claims none.

## Permissions, trust and privacy

- `read/write:jira-work`, `read:jira-user`: punch items, transitions, the gate snapshot.
- Confluence page, space and search scopes: read procedures, write handover records, starter procedures and Local rules pages, and set each procedure page's status and a comment on the failing step. The byline on procedure pages is a Confluence module.
- `manage:jira-configuration`, `write:confluence-space`: used **only** by setup, after a server-side Jira admin check, to create the project, the gated workflow and the procedures space.
- `read/write:servicedesk-request`: the contractor and owner portal requests and their status comments.
- `manage:servicedesk-customer`: crews and homeowners whose emails are saved in Settings become portal customers, with no Jira seat.
- `write:project.property:jira`: publishes the property's units for the Android app.
- `read:graph:user:atlassian`, `read:graph:team:atlassian`: Teamwork Graph (Preview, as the user) to suggest an independent checker.
- `write:object:jira`, `read:object:jira`, `delete:object:jira` (the Teamwork Graph connector): each punch item's record, its decisions and what each agent last said about it; `graph-memory` reads that record back for the agents.
- `read:app-user-token`, `read:app-system-token`: so SmartSnagFix Tally reads as the person who asked.
- A daily scheduled trigger (`hl-daily-nudge`): overdue items get a comment on their contractor's portal request, and each procedure page's status is checked against the field.
- A web trigger (`hl-whatsapp`) for WhatsApp updates from contractors. It is off unless a Jira admin sets it up, and every call must carry a signature made with the shared secret from Settings.
- Outside hosts, as listed on the [privacy page](https://smartsnagfix.told-you-so.workers.dev): the SmartSnagFix Worker on Cloudflare, which also answers for Tally and keeps reply text for 24 hours. Tally's reply is built by fixed rules, and no AI model words it. The photo read goes through the same Worker (below). Room in 3D sends video frames to fal only with `ROOM_SCAN_VIDEO=on` and a fal key, and it is off by default. WhatsApp (Meta, through a second Worker) is off unless set up. Because of the Worker, this version is not eligible for Runs on Atlassian.

### What leaves Atlassian

| Service | What is sent | Why | Kept | When |
|---|---|---|---|---|
| Cloudflare Workers AI (Google's open Gemma 4 model; Mistral Small 3.1 if Gemma is busy), through my Cloudflare Worker | A cropped photo around the spot you pointed at, a small copy of the full frame, your spoken words, the room name. Later rounds: your answers as text, no photo | Says what it sees, which trade, any hazard, and asks one question | Nothing about the photo is kept by the Worker; Cloudflare states zero data retention for this model; the answer is saved on the Jira item (`handoverlens.look`) | On every phone capture with a photo (turn it off with the Forge variable `PHOTO_LOOK=off`) |
| The same Worker, answering for Tally | The issue key; it reads `handoverlens.gate` or `handoverlens.look` with the asking user's token | Answers "what is missing" or "read the photo" | Reply text for 24 hours | When someone assigns or mentions Tally |
| fal.ai (Meta's VGGT), through the same Worker | 8 to 32 still frames from a room video | Builds a rough 3D room | A job ID for 24 hours | Off unless `ROOM_SCAN_VIDEO=on` and a fal key |

The photo read needs nothing from a site admin, because the Worker uses the app owner's own Workers AI and Images bindings, with no key. It uses no new Forge scope: the capture trigger calls the existing remote with `invokeRemote`, and the answer comes back on the comment trigger (`avi:jira:commented:issue`, read with `read:jira-work`). The phone contract is in [docs/photo-look-contract.md](docs/photo-look-contract.md).

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test           # 2,053 unit tests, action evals included
npm run dev:ui     # http://127.0.0.1:5173/?mock (add &fresh&reset to start empty)
npm run e2e        # with dev:ui running: the Skyline journey, light and dark
npm run e2e:room3d      # Room in 3D: a starter room, pin, upload, a filmed scan, contractor view
node e2e/book.mjs       # your own building from the Skyline drawings, property book, CSV import, the gate
node e2e/property.mjs   # your own property: setup, a drawing, contractor, walk, rates, quick fix, verify
npm run e2e:k6          # k6 browser journeys and edge cases on the local preview
```

Always run `npm run build:ui` before `forge deploy`, because Forge ships `static/building/dist` as it is. More is in [DEPLOY.md](DEPLOY.md).

## Limitations

- Skyline is a made-up building used for testing, so its people, contractors, fixers, bills, rates and numbers are all
  invented. Repair prices and each bill of quantities (the list of work and materials a contractor is paid for) are set at typical US levels, so every screen agrees. The step photos in
  Skyline are AI-generated. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, the International
  Plumbing Code), no code text is copied, and the limits are illustrative.
- The 5% defect allowance is a default setting that each company changes to its own figure, not an industry number.
- Rule numbers come from statute mirrors (texas.public.law, california.public.law) because the official legislature pages did not load for me. They are information only, not legal advice.
- The photo read is a first read and never a diagnosis, and a person confirms the trade. It uses Google's open Gemma 4 vision model (Apache 2.0) on Cloudflare Workers AI, with Mistral Small 3.1 (Apache 2.0) if Gemma is busy. No Claude or OpenAI model runs in the product. Rovo agents use the reading along with Jira history, but Rovo itself does not see the image.
- Setup can't create the owner request type through the API, because that needs rights the app doesn't ask for, so setup explains how to add "Report a problem in my home" by hand in one minute.
- Crew and material allowances in the Skyline procedures are illustrative, not industry figures.
- Scale: the bill check reads one precomputed snapshot per work order, kept current on every write. A load test on made-up data (500 punch items, 300 schedule of values lines, a 150-line pay application, 90 days of headcounts) keeps each bill request under 20 store reads.
- SmartSnagFix claims no savings. Amounts come only from rates the customer enters, and withheld is the amount an engineer has not accepted yet. Contractor records are counts from stored items. "Who can fix this" orders contractors by those counts and by distance, and a person picks.
- The VP gadget shows one project today (Skyline, or your own property).
- If two people act on the same step of the same item in the same second, the last write wins, both are kept in the audit trail, and the gate still checks the full chain before anything closes.

## Roadmap

- A pilot with one developer's site and costing team on a live handover.
- More procedure packs and states.
- Contractor records that follow a company across projects, and every project on the VP gadget at once.
- Procore and Fieldwire sync for teams that already track punch lists there.

## Credit

SmartSnagFix is inspired by [PunchWalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under
the MIT license. The idea of pointing a phone at a defect and saying what is wrong comes from PunchWalk. PunchWalk turns
a walk-through into a list and waits for a person, and SmartSnagFix takes over from there inside Jira, with the gate,
the proven steps, the held money, the sign-off by someone else and the warranty year. It shares no code with PunchWalk.

ZIP code locations for "Who can fix this" come from the [US Census Bureau ZCTA Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html) (2026), a public domain work of the US government.

## License

Released under the MIT license, see [LICENSE](LICENSE).
