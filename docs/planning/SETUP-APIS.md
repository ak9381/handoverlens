# Setup APIs research (8 Dec 2026, subagent, from Atlassian OpenAPI specs)

## Workflow with our validator (for "Set up DemoDev")
- HL was created with `gh-simplified-kanban-classic` → "Software Simplified Workflow" (don't edit it; switch the project to a new scheme).
- Validate: `POST /rest/api/3/workflows/create/validation` `{payload, validationOptions:{levels:["ERROR","WARNING"]}}`. Create: `POST /rest/api/3/workflows/create` `{scope:{type:"GLOBAL"}, statuses:[{id?, name, statusCategory, statusReference}], workflows:[{name, transitions:[{id, name, type, toStatusReference, links, actions, validators, triggers, properties}]}]}`.
- Forge validator entry: `{"ruleKey":"forge:expression-validator","parameters":{"key":"ari:cloud:ecosystem::extension/{appId}/{envId}/static/hl-chain-signed","config":"{}","id":"<uuid>","disabled":"false","tag":""}}` (all strings). Get the exact ARI from `GET /rest/api/3/workflows/capabilities?projectId=…&issueTypeId=…` → `forgeRules[].id`. Put it on every transition into Done (including GLOBAL).
- Scheme: `POST /rest/api/3/workflowscheme` then, since HL has issues, `POST /rest/api/3/workflowscheme/project/switch` (async, 303 + task; poll `/rest/api/3/task/{id}`). Reuse status ids to avoid mappings.
- Scope `manage:jira-configuration`; needs Administer Jira. Prefer `asUser()` as the admin (asApp reported 403 "Not admin" in community).
- Risks: community report of "Invalid Request Payload" with this shape on `/workflows/update`; ECO-957 (validator config not passed; we don't use config).

## JSM
- Create service project: `POST /rest/api/3/project` `projectTypeKey:"service_desk"`, template e.g. `com.atlassian.servicedesk:simplified-it-service-management`.
- Request type: `POST /rest/servicedeskapi/servicedesk/{id}/requesttype` (experimental; needs a group to show on portal).
- Customers: `POST /rest/servicedeskapi/customer` needs Jira Administrator; reported to fail with asApp. Prefer asUser as the admin in setup.
- Raise on behalf: `POST /rest/servicedeskapi/request` with `raiseOnBehalfOf` (caller must be an agent).
- Link: `POST /rest/api/3/issueLink` (Relates).
- Portal photo save: `asUser()` as a portal customer fails (ECO-838); use `asApp()` `POST /rest/api/3/issue/{key}/attachments` (multipart, `X-Atlassian-Token: no-check`) or servicedeskapi temporary attachment. The attachment is authored by the app; record the portal customer's accountId in our audit.

## Atlassian Teams
- "Forge and OAuth2 apps cannot access this REST resource." Teams can't be created from Forge. Teamwork Graph seeding: use what the site already has (judges' sites have teams); our feature must work with an empty graph.
