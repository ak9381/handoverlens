# Contractor and resident modes on the phone (15 Dec)

Owner, 15 Dec: "We need 2 versions of the app: QA/site engineer and contractor. Contractors get assigned a ticket, then
the procedure and at which milestone they take a photo and upload according to the SOP; for each step record materials
used via spoken English and labor; then the monthly or biweekly bill is checked and verified against what the contractor
billed." Later the same day: "We need a resident version as well."

This hangs off core flow step 5 (the contractor records each step) and step 7's owner check ("Is it fixed?"). Nothing
new decides anything: every step goes through the same server path, gates and claim rules as the portal.

## Problem

Crews and residents have no Jira seat. Today a crew records steps in the JSM portal in a browser (or on WhatsApp, which
strips photo times and cannot take a reading). On site that means a small web form, typed numbers and no voice. The
bill check then compares what they claimed with the allowance, but only for what was typed.

## Identity and transport

Verdict (sources in the contract doc, section 1):

- A portal-only customer cannot use the REST API. Atlassian: "users will need to have an Atlassian Account to
  authenticate against the REST API"; portal-only customers are converted in Site administration, then make an API
  token at id.atlassian.com and use email plus token as basic auth
  (support.atlassian.com/atlassian-cloud/kb/jira-service-desk-cloud-rest-api-changes-to-atlassian-account/).
- A customer with an Atlassian account and no Jira licence can call the JSM customer API: list their own requests
  (`GET /rest/servicedeskapi/request`, "For customers, the list returned will include request they created ... or are
  participating in only"), comment, attach (`attachTemporaryFile` then `request/{key}/attachment`), and raise a request.
- Honest fallback, built in: a crew member whose account is still portal-only signs in and gets a refusal that says
  so and opens the portal in the phone's browser (the portal step screen already records steps). A crew lead with a
  Jira seat can use the same phone flow.
- Policy note: Atlassian's basic-auth page says apps that collect API tokens do not meet its cloud app security
  requirements. The phone app is the person's own tool on their own phone (token encrypted in the Android Keystore,
  sent only to their site), the same model the QA capture app already uses. A distributable product would move to
  OAuth 2.0 (3LO); that is roadmap, not this build.

Transport: the phone never calls SmartSnagFix directly. It writes to the crew's own job request:

1. `attachTemporaryFile` (the photo, `ssf-<id>.jpg`, at most 160 KB), then `request/{key}/attachment` with
   `public: true` and an `additionalComment` that carries one structured block (`SSF1 step; id ...; step 5; ...`).
2. A Forge trigger on `avi:jira:commented:issue` reads the comment as the app, takes the author from Jira (never from
   the block), and only acts on a block. It checks the author is mapped to the work order's company (Settings portal
   customers, `portalCompanyMap`, or `companyMap`), with no demo-mode shortcut and no staff role. Then it records the
   step through the portal's own record path (`portalRecordFor`): every gate, the photo time and reuse fingerprint, the
   door code, the claim rules, the notify loop. The record carries `channel: 'phone'`; the trail says "on the phone".
3. The app replies on the request in plain words with the block's short reference. The same id twice records once.

The phone reads its jobs from the request description: SmartSnagFix keeps a "phone job card" there (one `SSF1` line
for the job and one per step: name, what the photo must show, crew and material allowance, reading, state). It is
rewritten after every chain write that changes it, so the portal and the phone read the same plan.

Residents use the same transport on the owner portal: a "Report a problem in my home" request (the existing owner
ingest makes the punch item), the photo as an attachment with an `SSF1 photo` block, and "Is it fixed?" as an
`SSF1 answer` block checked against the request's reporter (the existing `confirmFixed`, comeback on No, with the photo).

Scopes: none new. The trigger uses `read:jira-work`; comments and description use `write:jira-work` and
`write:servicedesk-request`, already granted. The new trigger module is a minor version (no re-consent).

## Phone

Sign-in decides the mode: staff who can read the SmartSnagFix project's units property get the QA capture app as
today. Anyone else is a portal customer: a crew if any of their requests carries a job card, else a resident.

Contractor: My jobs, then the job (steps with the current one), then one step per screen: what the photo must show,
Take photo, a reading stepper only on a test step, hold to talk "Say materials and labor". A fixed-rule parser (no AI)
reads crew, hours, the step's material and quantity from the words; each line shows against its allowance, over is
said in words. Confirm, Send, "Step 5 sent. The witness will check it." Steps wait in an outbox until sent; the photo
is a file on the phone until the server has it.

Resident: Report a problem (point and speak, "Is it dangerous right now?", room chips), My requests (photo, room,
status word), "Is it fixed?" Yes or No (No takes a new photo and words).

## Bill check

Phone steps are ordinary stage records with crew and material claims, so they are already in the claims, the bill
rows and the pay app check. A bill row now carries the record's channel and shows "recorded on the phone" with the
step photo.

## Tests

Vitest: the spoken parser on shared cases (the same file the phone's SelfCheck runs), the block parser, ingest,
identity refusals (another company's crew, staff posing as crew, a portal comment without a photo), idempotency,
resident report photo and answer. Android SelfCheck: the parser cases, the block, the card. k6: the panel and the bill
show a phone-recorded step.
