# R349 / T109 — Per-user access to upstream MCP servers

**D36 is open.** This brief proposes a pilot for one organization, one
remote server and one read operation. No upstream is enabled. No endpoint,
secret, registration, tool or dependency has been added.

## Decision for Lukasz

Approve a named upstream and its authorization server, a confidential
client registration per environment, and an operator responsible for
rotating credentials. Identify the tenant administrator and the internal
identity source for tenant and subject. Confirm the secret manager, the
encryption key owner and the initial read scope. Record only nonsecret
identifiers in the decision. Until these are known, defer the pilot.

| Option | Operational consequence |
| --- | --- |
| Per-user broker with a fixed client registration | Recommended for a pilot. The operator owns registration and rotation. Each user consents separately. |
| Public or operator-only upstream | Useful for public reference data. Cannot establish user-specific access. |
| Defer | Current default. No upstream calls, account linking or additional data processing. |

## Proposed trust boundaries

The console authenticates the incoming MCP client. The broker derives the
tenant and user from that authenticated identity. Tool arguments cannot
choose a different identity. The broker separately requests authorization
from the chosen upstream issuer. The incoming bearer token never leaves
MCP-AIO. See the [MCP guidance on proxy consent and token passthrough](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices).

| Threat | Proposed control | Required test evidence |
| --- | --- | --- |
| A tool supplies an unapproved destination | Admin-maintained HTTPS origin and path allowlist for server, discovery and OAuth endpoints. Validate each redirect and resolved destination. | A local fake upstream records no request to a disallowed destination. |
| An untrusted client reuses prior consent | Show client identity, upstream and scopes before linking. Bind the callback to one user, tenant, client and issuer with single-use state, PKCE and an exact redirect URI. | A cancelled grant, repeated callback and wrong issuer each leave no usable connection. |
| Two users share credentials through a cache | Partition tokens, discovery, results and refresh locks by tenant, subject, upstream and grant. Require an authenticated tenant even in a one-tenant pilot. | Run concurrent reads for two tenants with identical display names. Verify each fake server receives only its own account. |
| A worker reads a long-lived secret | Keep the registration secret and encryption key in operator-managed storage. Encrypt refresh tokens at rest with a versioned key. Decrypt only inside the broker. | Rotate the key, revoke the grant and inspect logs, traces and backups for synthetic canaries. |
| Upstream metadata changes permissions | Namespace imported names, treat all descriptions and responses as untrusted data and require fresh approval on scope expansion. | A renamed or expanded tool remains unavailable until reviewed. |

## Operations and stop conditions

Audit the pseudonymous tenant, grant ID, upstream alias, operation, status,
latency and correlation ID. Exclude credentials, arguments and response
bodies. Limit retries to one bounded retry for an idempotent read on a
transient error. Stop on revocation, expired consent or an unknown identity.
A per-upstream switch must stop new requests and refresh jobs, invalidate
cached results and leave local tools available. Test outage, reconnect,
revocation and disablement before admitting a second upstream. A failed
isolation check ends the pilot.
