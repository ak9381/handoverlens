# Codegeist 2026: rules intake

Read live in Chrome on Sun 6 Dec 2026 (IST) from the official Devpost pages. Checked against `handover-assets/rules-sources/` and `handover-assets/vault-notes/Codegeist 2026 rules.md`. Private planning doc: never on `main`.

Sources:
- Rules: https://codegeist2026.devpost.com/rules (R)
- Overview: https://codegeist2026.devpost.com/ (O)
- Resources: https://codegeist2026.devpost.com/resources (Res)
- Updates: https://codegeist2026.devpost.com/updates (U)
- Dates: https://codegeist2026.devpost.com/details/dates
- Forum: https://codegeist2026.devpost.com/forum_topics

## 1. Deadline and phases

| What | Pacific | IST |
| --- | --- | --- |
| Submissions close | Tue 22 Dec 2026, 12:00 PM PT | **Wed 23 Dec 2026, 1:30 AM** |
| Judging | Tue 5 Jan 2027, 1:00 PM PT to Wed 3 Feb 2027, 5:00 PM PT | Wed 6 Jan, 2:30 AM to Thu 4 Feb 2027, 6:30 AM |
| Winners | on or around Mon 15 Feb 2027, 9:00 AM PT | Mon 15 Feb, 10:30 PM |

Dates page agrees (shown in GMT-11: 22 Dec 9:00 AM GMT-11 is 12:00 PM PST). No changes to submissions after the deadline (R §5). The app, the install link and the video must keep working through 4 Feb 2027 IST.

## 2. Judging (R §6)

**Stage One, pass or fail:** "whether the ideas meet a baseline level of viability, in that the Project reasonably fits the theme and reasonably applies the required APIs/SDKs featured in the Hackathon."

**Stage Two, five criteria, equally weighted (20% each):**

| # | Criterion | Exact wording |
| --- | --- | --- |
| 1 | Technological Implementation | "Does the app feel like a genuine, working, non-trivial implementation when tested, not just a shallow wrapper or a single hardcoded demo path?" |
| 2 | Design | "Does the project deliver a complete, coherent product experience — not just a technical proof of concept?" |
| 3 | Potential Impact | "Does the project make a credible, specific case for solving a real problem for a real audience — and does the solution actually address that problem based on what's demonstrated?" |
| 4 | Innovation/Idea | "How creative and novel is the concept and does the project differ from existing concepts?" |
| 5 | Presentation | "Does the video clearly demonstrate the project working end-to-end? Does the pitch communicate what problem is solved, who it's for, and why it matters? Is the overall presentation easy to follow?" |

**Tie break:** criteria in the order above, so Technological Implementation decides first.

No hidden weights (no social post or community score in this event).

What this means for us:
- "when tested" and "not a single hardcoded demo path" in #1: judges install and click. Mock mode scores nothing here. A judge who only reaches HL-3 is a hardcoded path.
- "based on what's demonstrated" in #3: impact claims must show on screen.
- #5 is all video. Video must show the full loop end to end.

## 3. Required tech

- "build an app using Atlassian's Forge platform and integrate with at least one Atlassian product or platform capability (Jira, Confluence, Jira Service Management, Bitbucket, Teamwork Graph, Rovo)" (R §4).
- Existing projects must be rebuilt on Forge after 27 Oct 2026 and "must have a Forge manifest file and include at least one Forge module".
- Forge LLMs: "completely optional ... Codegeist does not provide credits for Forge LLM usage. Many AI-powered use cases can be built with Rovo instead." (O). We don't use them.
- The rules name no AI model. The AI on our judge path is the Rovo agent.

## 4. Category and bonus

- **Category: Apps for Specialized Industries.** "Give experts in healthcare, finance, manufacturing, automotive, or other fields the context to do their best work. Turn insider knowledge into solutions built for your world."
- **Bonus: Best Agents, Rovo/Assignable agents.** "a Forge app including the rovo:agent module, the rovo:agentConnector module, or apps with reusable rovo:skill and rovo:action modules that other agents can invoke as tools." 6 prizes of $1,500.
- One submission wins at most one Grand Prize and one Bonus Prize.
- Prizes per category: $15,000, $8,000, $5,000. 300 swag packs, first come.

## 5. Deliverables (R §4, O)

1. **Installation link** for judges: https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app (production deploy, Distribution set to Sharing).
2. App "must be capable of being successfully installed in a judge's test environment via an installation link ... run consistently ... and must function as depicted in the video and/or expressed in the text description."
3. **Video:** under 5 minutes ("Judges are not required to watch beyond five minutes"), footage of the app working, public on YouTube, no third party trademarks or copyrighted music without permission. Overview adds: show "any relevant bonus prize specifics".
4. **Setup instructions:** "Detailed instructions must be provided for all configuration steps that must be taken, and any integrations that must be installed and configured."
5. **Text description** of features, **how it meets the main technology requirement**, **category and bonus** with the bonus write up.
6. English.
7. No repo link or source code is required anywhere in the rules.

### Devpost form (read 7 Dec 2026 from a private draft "Codegeist draft", id 1338193, not submitted)

Draft URL: https://devpost.com/submit-to/31572-codegeist-2026-build-with-context-ship-with-confidence/manage/submissions/1338193-codegeist-draft/project_details/edit . Step 1 saved with a placeholder name and pitch (Akash approved). Steps 2 to 5 empty. Five steps: Manage team, Project overview, Project details, Additional info, Submit.

**Project overview (public):** Project name (60 chars), Elevator pitch (200 chars), thumbnail (JPG/PNG/GIF, 5 MB, 3:2).

**Project details (public):** About the project (Markdown, LaTeX; "what inspired you, what you learned, how you built your project, and the challenges you faced"; no limit shown), Built with (required, up to 25 tags), "Try it out" links (optional), image gallery (up to 15, 5 MB each, 3:2), Demo video URL (required, YouTube only, public; "Only the first 5 minutes will be reviewed").

**Additional info (judges and organisers only, all required unless noted):**
1. Submitter Type (Individual / Team / Organization)
2. Country of residence (shows in gallery)
3. Canada province ("N/A")
4. Organization name ("N/A")
5. Date the project started
6. New or existing before 27 Oct 2026; if existing, what was built during the period
7. **Installation link URL**
8. Testing instructions or credentials (optional field, but the rules require full setup steps)
9. **App ID** from the Developer Console
10. **"Explain how your project meets the main technology requirement. Name each product you used and what it does in your project."**
11. Category (one of three) and **"Please explain why you chose the above track."**
12. Bonus Prize: **single select** (Best Agents / TWG / Marketplace / MCP), optional
13. Marketplace URL (only for that bonus)
14. "Please tell us about your experience building with Forge. What worked well, what did you struggle with, and what would you improve?"
15. **"Which AI tools have you leveraged while working on this project?"** Needs an honest answer (Grok, Claude Code). Akash words it.
16. Skills gained (5 point scale), likelihood to use Forge again (5 point scale)
17. Three eligibility boxes (age, jurisdiction, not a Promotion Entity). **Akash ticks these himself.**

**Submit:** one terms box plus "Submit project". The project can be edited until the deadline after submitting. Akash presses Submit.

Character limits beyond name and pitch: none shown in the page text.

## 6. Eligibility, ownership, IP

- Solo individuals allowed. India not excluded.
- Must be "original work product" and "solely owned". Third party technical help allowed only if the components are "solely the Entrant's work product and the result of the Entrant's ideas and creativity". Open source use allowed if licences are followed and the entry "enhances and builds upon" it.
- **Verification:** prizes subject to verification of "identity, qualifications and role of the potential winner in the creation of the Submission". Akash must be able to explain the design. How AI tools were used needs an honest line in the write up (Akash's wording).
- IP stays with the entrant. Sponsor gets a non exclusive licence for judging, plus a 3 year publicity licence over name, likeness and voice (R §7, §10).
- No support from Atlassian or Devpost in building it.

## 7. Organiser hints (outrank our own taste)

- **Forum, Devpost manager:** judges' sites have Rovo, Teamwork Graph API and Forge LLMs on. "list what the app needs (for example, 'Requires Atlassian Cloud site with Rovo enabled') and any setup steps." (`rules-sources/45901-*`)
- **Forum:** an app listed or submitted to Marketplace can't be shared by link; give an unlicensed copy. (`45952-*`)
- **Forum:** "Swap a 10-minute install test" thread, 8 replies. Cold install testing by other entrants. Posting there is public, so only with Akash's go.
- **Build session, 17 Nov** (`forge-build-session-transcript.txt`, `vault-notes/Codegeist build session notes.md`): gates beat chat, start from a real problem.
- **Resources:** free dev site via `forge site provision`, with Jira, Confluence, JSM, **Rovo Enterprise**, Studio and seeded demo data, valid **90 days**, one site per person ("If you already have one, the command will display your existing site"). Install with `forge install --demo-site`. Node 20 or later.
- **NEW, update 48039 (about 1 Dec):** webinar on 3 Dec on **Forge Remote Agents / Assignable Agents** (rovo:agentConnector, A2A protocol, a starter repo `explore-forge-remote-agent`). Shows Atlassian is pushing assignable agents for the Best Agents bonus.

## 8. Differences from our saved copies

| Item | Saved copy | Live, 6 Dec | Impact |
| --- | --- | --- | --- |
| Official Rules text | `rules-clean.txt` | Same text, read through section by section. No change to criteria, weights, dates, deliverables or prizes | None |
| Updates page | `updates.html` ends at update 47933 (24 bonus prizes) | New update **48039**: Assignable Agents webinar (3 Dec, already past), Forge Remote Agents, A2A, `rovo:agentConnector` | Optional. Our `rovo:agent` already qualifies. An assignable agent working on a Jira issue would be a stronger bonus story. Worth a look in the review, not a must |
| Forum | 3 threads | Same 3 threads | None |
| Resources | not saved | Dev site comes with Rovo Enterprise, 90 day life, `forge site provision` shows an existing site instead of making a new one | Answers the "did the 6 Dec provisioning finish?" question: run `forge site provision` again in Step 9 |
| Vault rules checklist | Repo `ak9381/handoverlens` **private**, recommends staying private | Repo is now **public**, MIT | Rules don't need a repo. Already on the open questions list for Akash |
| Vault rules checklist | Plans Teamwork Graph and JSM in required products | PUNCHWALK-HANDOVER.md §5 cut both | Internal drift only. Install link should require Jira only (Confluence optional), as built |
| `CLAUDE.md` in repo | Judging "6 Jan to 4 Feb" | Matches, in IST | None |
| `CLAUDE.md` in repo | Non production environments deleted from 1 Feb 2027 | Not on Devpost pages; from Forge docs | Not checked today. Production install link is needed anyway |

## 9. Not verified

- Whether the Best Agents judges weigh `rovo:agent` and `rovo:agentConnector` differently (rules treat them the same).
- Forge environment time to live from 1 Feb 2027 (Forge docs, not read today).
