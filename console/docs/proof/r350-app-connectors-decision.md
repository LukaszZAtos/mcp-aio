# R350 / T110 — App connectors for individual users

**D37 is open.** No provider is selected, no credentials have been
requested and no connection has been provisioned. The comparison covers
one read-only pilot. It makes no claim about total catalog size or prices.

## Options for Lukasz

| Candidate | Documented integration model | Question to settle before a pilot |
| --- | --- | --- |
| [Pipedream Connect](https://pipedream.com/docs/connect/api-reference/introduction) | Uses an external user identifier to link and retrieve accounts. | Can the chosen app use an opaque tenant-specific identifier and a single read scope? |
| [Composio](https://docs.composio.dev/docs/auth-configuration/connected-accounts) | A connected account represents the user connection to an integration. | Which auth configuration owns the chosen scopes, and can two accounts be distinguished and revoked independently? |
| [Arcade](https://docs.arcade.dev/en/build/tool-calling/custom-apps/auth-tool-calling) | Authorization and tool calls use a user identifier. | Can authorization be limited to the required operation for the chosen app? |
| [Zapier MCP](https://docs.zapier.com/mcp/overview/how-connections-work.md) | OAuth links the client to a server on the user's account. | Can a pilot server expose only the approved action and support the intended account lifecycle? |

Choose the app and read operation first. For an embedded account-linking
pilot, assess Pipedream Connect first because its external identifier maps
directly to the proposed opaque identity. For an existing Zapier deployment,
assess the dedicated MCP server first. Require a written answer on scopes,
retention, deletion, costs and revocation for the chosen app. Defer if a
required control is missing. Avoid a multi-provider abstraction until the
first integration has measured demand.

## Proposed pilot limits, subject to approval

- One app, one read action, one test tenant and two consenting users.
  Show account, scopes, provider and data destination before authorization.
  Deny writes, background sync and new scopes. Require fresh consent after
  any scope change.
- The deployment operator owns the project key, OAuth client credentials
  and rotation. Keep them in the approved secret manager. Derive a distinct
  provider-side identity for each tenant and user. Check the grant and
  account binding on every request.
- Store no response content, request payloads or credentials in logs, shared
  memory or RAG. Proposed audit retention is seven days for opaque IDs,
  event time, action, result and metered units. Disconnect revokes the grant,
  purges local credentials and requests provider deletion. Confirm the
  provider's own deletion timeline separately.
- Start with zero paid usage. Require an explicit tenant spending cap before
  a paid trial. Proposed test caps are ten reads per user per minute and
  100 per tenant per day, counting retries. Reserve quota before dispatch.
  Unknown cost or exhausted quota stops the call.
- Fail closed on a missing grant, wrong account or revoked credential.
  Respect retry delays on rate limits, permit at most one retry for a
  transient read and stop on timeout if billing is uncertain. Disable the
  connector without blocking local tools.

## Acceptance and approval

Before a live trial, use test accounts and a local provider double to check
consent refusal, account swaps, revocation during refresh, rate limits,
timeouts, duplicate delivery, concurrent budget reservations and deletion.
Verify zero cross-user results, zero unapproved writes, zero duplicate
charges and no synthetic secret in stored traces. A failed check disables
the connector.

Lukasz must choose the provider, app, exact operation, scopes, credential
owner, retention policy and cost ceiling. Approval of this document alone
does not authorize an integration or purchase.
