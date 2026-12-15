# Deploying SmartSnagFix to a development site

This gets the app onto your own Atlassian development site. It does not touch production or the Marketplace.

## What you need first

1. **Node 24** (or 22 LTS) and the Forge CLI: `npm install -g @forge/cli@latest` (tested with 16.0.0).
2. **Forge login.** `forge login` with your Atlassian email and an API token from id.atlassian.com. Non-interactive alternative: export `FORGE_EMAIL` and `FORGE_API_TOKEN` in the shell (never commit or echo them).
3. **An Atlassian Developer Space.** New Forge accounts need one before `forge register` works. The CLI asks for a space name and for you to accept the developer terms the first time; do this once, interactively.
4. **A development site** (`<site>.atlassian.net`) with Jira, Confluence and Rovo turned on, where you are an admin.

## One-time registration

The `app.id` in `manifest.yml` is a placeholder. Register the app under your account to get your own id:

```bash
forge register --name "SmartSnagFix"     # rewrites app.id in manifest.yml; commit that change
```

## Build, lint, deploy

```bash
npm install
npm --prefix static/building install
npm test
npm run build:ui           # writes static/building/dist, which the manifest's "ui" resource points at
forge lint                 # needs the registered app id
forge deploy --non-interactive -e development
forge storage entities indexes list -e development    # wait until every index is ACTIVE
forge install --non-interactive --site <site>.atlassian.net --product jira --environment development
forge install --non-interactive --site <site>.atlassian.net --product confluence --environment development
```

Before `forge lint` works you can check the manifest offline with `node scripts/validate-manifest.cjs` (uses the CLI's own validator).

## Set up the site

1. Create a **company-managed** Jira project with key **HL**.
2. Create (or pick) a Confluence space for method statements, for example key **DD**.
3. Project settings › Workflows › edit the workflow. On the transition to **Done**, add the validator **"Fix chain complete and signed"** and publish.
4. Apps › **SmartSnagFix setup**. Enter the project key and space key, keep demo mode on, save, and press **Load demo data**. All checks should be green. The seed creates the two method statement pages in Confluence, 20 snags in Jira, and makes the third snag (HL-3 on a fresh project) the demo snag with steps 1 and 2 recorded.
5. Open HL-3 and try to move it to Done. The validator refuses with the exact steps missing.
6. Recording the demo video only: on that site, a Jira admin opens SmartSnagFix setup, Advanced settings, ticks **Demo tools on this site** and saves. The setup page then shows **Demo tools** (the video story buttons that put HL-10 into each filmed state). It is off on every other site, judges' sites included. Untick it after recording. `forge variables set HL_DEMO_TOOLS off -e <env>` (and a redeploy) hides it on every site of that environment, as a kill switch.

## Photo read (the Worker)

The phone capture's photo is read by Google's open Gemma 4 on Cloudflare Workers AI, in the Worker in `remote-agent/` (route `/look`), with Mistral Small 3.1 as the fallback. Nothing to set up on the Jira site.

- Deploy the Worker: `cd remote-agent && npx wrangler deploy`. `wrangler.toml` has the `[ai]` and `[images]` bindings (the account's own; no key) and the daily caps `DAILY_LOOKS_CAP` (per site, 200) and `DAILY_LOOKS_TOTAL_CAP` (all sites, 2000). Past a cap the item is saved with the photo read in error.
- Turn it off on a site: `forge variables set PHOTO_LOOK off -e <env>` and redeploy.
- The phone side: [docs/photo-look-contract.md](docs/photo-look-contract.md).

### What leaves Atlassian

A cropped photo around the spot the engineer pointed at, a small copy of the frame, the spoken words and the room name go to the Worker and Workers AI; later rounds send the answers as text only. The Worker keeps nothing about the photo (only a count of reads per site per day). Cloudflare states zero data retention for Gemma 4. The answer is saved on the Jira item as `handoverlens.look`. The same row is on the privacy page.

## Personas on a site in use

- Staff pick their role in the admin page (or the role chips in demo mode). The contractor view needs each contractor's company: fill in "Contractor companies" on the admin page (one line per person: Atlassian accountId = company name exactly as on the work order). It is saved as `companyMap`.
- "Possession date" on the admin page (`possessionDate`) sets the RERA cover window (five years) and is used for due dates (30 days per snag).
- The flat owner view only works in demo mode. Owners are not Jira users; an owner portal is planned after the hackathon.

## When something goes wrong

- Panel spins forever: a resolver threw. `forge logs -e development`.
- `NEEDS_AUTHENTICATION_ERR`: a scope is missing. Run `forge lint`, then redeploy and run `forge install --upgrade`.
- Install blocked: KVS indexes are still building. Wait and retry.
- Confluence 403: you don't have access to the space. The setup page names the space it checked.
- Rovo agent missing: Rovo isn't on for the site, or the Confluence side isn't installed.

## Live development

```bash
npm run dev:ui &            # optional: mock UI at http://127.0.0.1:5173
forge tunnel                # live function changes against the dev site
```

Custom UI changes need `npm run build:ui` before `forge deploy` (the tunnel serves the built bundle).
