# Forge remote agent (rovo:agentConnector) formats, 8 Dec 2026

From atlassian-labs/explore-forge-remote-agent (read over HTTP) and developer.atlassian.com remote-agents-in-jira + module reference. Raw copies: scratchpad `fra/`.

**Manifest:** `rovo:agentConnector` { key, name (≤30), icon?, description?, productContexts: [jira], protocols.agent2Agent { version: "1.0", jsonRpcTransport { endpoint: <endpoint key>, streaming: false|true } }, conversationStarters? } + `endpoint` { key, remote: <remote key>, route.path: /a2a/json-rpc, auth { appSystemToken.enabled, appUserToken.enabled } } + `remotes` { key, baseUrl } + scopes read:jira-work, read:app-user-token, read:app-system-token. Sample uses env var REMOTE_BASE_URL in baseUrl.

**Requests:** JSON-RPC 2.0 POST, methods `SendMessage` (or `SendStreamingMessage` if streaming), `GetTask` (required), `CancelTask`, `SubscribeToTask`. Assignment: `params.message.parts` = [{text: prompt}, {data: {userAccountId, agentAccountId, invocationType: ISSUE_ASSIGNMENT | ISSUE_COMMENT_MENTION (+comment) | ISSUE_WORKFLOW_ASSIGNMENT | ISSUE_MANUAL_TRIGGER | AUTOMATION, issue: {id, fields: {key, summary, description}}}}]. Rovo chat: one text part, no data.

**Response (SendMessage):** `{jsonrpc, id, result: {task: {id, contextId, status: {state: TASK_STATE_COMPLETED|WORKING|INPUT_REQUIRED|AUTH_REQUIRED|FAILED…, message: {role: ROLE_AGENT, parts: [{text}], messageId, taskId, contextId}, timestamp}}}}`. GetTask returns the task directly in `result`. Markdown rendered (no `<details open>`). Errors: -32001 TaskNotFound, -32004 UnsupportedOperation.

**Auth:** `Authorization: Bearer <FIT>`; verify with JWKS `https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json`, issuer `forge/invocation-token`, audience `ari:cloud:ecosystem::app/<appId>`. Call Jira back with `x-forge-oauth-user` (or `x-forge-oauth-system`) as Bearer against FIT claim `app.apiBaseUrl` (may include `/ex/jira/{cloudId}`); cloudId in `context.cloudId`.

**Limits/gotchas:** sync 55 s; non-production app fails for users who aren't app contributors; adding the connector makes the app system user un-mentionable (deploy approval); polling responses need a task; new contextId when none; AUTH_REQUIRED before setup. No agent-card route needed.
