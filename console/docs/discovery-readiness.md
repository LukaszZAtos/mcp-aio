# Discovery readiness against registry v1.8.41 (R348 / T108, R293 / T78, R307 / T87, R324 / T93)

Checked: **2026-12-19**. Scope: dry run only. No publish, no tag, no secret,
no version bump, no registry entry and no tool/suite count change. The product
stays **0.1.72** (399 tools in 53 groups, 88 test suites, 7 client profiles);
the standalone npm package stays **0.2.0**.

## What the registry published now

- **MCP registry v1.8.41** (2026-12-19 17:58 UTC). The
  [round 33 snapshot](research/round33-2026-12.md) records the
  [release](https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.41)
  and [PR #2038](https://github.com/modelcontextprotocol/registry/pull/2038).
  Literal package references in website installation instructions matching
  active OSV malware records require manual review. A pin requires explicit
  evidence for that version. An unpinned command implies no release.
  Website evidence alone cannot authorize an automated action or approval.
  D30 and D33 remain open. U1 remains unverified.

- **MCP registry v1.8.38** was released on 2026-12-18 and promoted to the
  production preview on 2026-12-19 00:03 UTC (PR #2030, commit
  `27ee0429826fa1e6d4940aaa20836bff29f7cce8`, release target
  `17cb1eb5a1b0685a65161cc32ed01033fe975716`). It carries two changes:
  - **Hosted MCP discovery preview (PR #2029):** the signed malware sweep now
    checks hosted Streamable HTTP alternatives when the ecosystem preview
    finds a missing package or release on an active listing. It probes only
    the first four remotes per listing, only `/mcp`-style **HTTPS URLs with a
    DNS name on port 443**, and only without query strings, fragments, percent
    escapes, templates, redirects or credentials. Each probe is an
    `initialize` (protocol `2025-11-25`, plus `2025-06-18` and `2025-03-26`),
    an accepted `notifications/initialized` and a non-empty `tools/list` with
    object input schemas; it never calls a tool. An authentication challenge,
    a missing/incomplete handshake or an ineligible URL leaves the endpoint
    **unverified**. Enforcement is disabled in preview mode; no hostname or
    URL setting is required.
  - **MCP registry v1.8.39** was released on 2026-12-19 09:20 UTC and promoted
    at 09:32 UTC (PR #2032). It adds admin explicit approval of verified
    findings through sweep enforcement; only the production image changes and
    automatic enforcement stays disabled ([v1.8.39](https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.39),
    [PR #2032](https://github.com/modelcontextprotocol/registry/pull/2032)).
    An explicit approval is accepted only for verified holds, removals and
    dismissals; it expires after ten minutes, needs the latest complete signed
    unpaused run within eight hours, and a hosted edit (reference removal)
    also needs signed discovery within ten minutes of observation. Changed
    evidence or live listing revisions are refused on recheck. Coverage-only
    checks and decisions that need individual review stay excluded.
  - **MCP registry v1.8.40** was released on 2026-12-19 14:07 UTC (PR #2035)
    and promotes v1.8.39's explicit sweep approvals plus the `websiteUrl`
    website-setup review path ([v1.8.40](https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.40),
    [PR #2035](https://github.com/modelcontextprotocol/registry/pull/2035)).
    A listing can give manual setup instructions through `websiteUrl`; a
    website-only listing is left alone, and a missing package with a website
    alternative goes to `review` from its first observation, including when
    the page is unavailable or checks are skipped. Generic homepage, login,
    failed or unvisited pages stay uncertain and never authorize a hold or
    removal. Confirmed malware keeps its existing hold handling. The signed
    sweep reads pages anonymously over HTTPS only (30 s total, 4 s per page,
    1 request/s, 4 per host, 16 per run; no links, redirects, scripts or
    credentials; a connection failure, 429 or 5xx stops that host).
  - **Registry-hosted AI Catalog v0.9**: the registry serves its own
    `/.well-known/ai-catalog.json` (media type `application/ai-catalog+json`)
    with inline MCP Server Cards for active servers that have remotes. The
    live production document on 2026-12-19 answered 200 with
    `specVersion: "0.9"` and inline `data` cards whose `$schema` is
    `https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`.
    Our listing appears there only after the registry entry is published.
- **Current schema versions (2026-12-19):**
  - Server Card: `https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`
    (schema v1; the local fixture is byte-identical to upstream
    `ext-server-card` `schema.json`).
  - AI Catalog: **v0.9** (release candidate for v1.0),
    `https://github.com/Agent-Card/ai-catalog/blob/v0.9.0/specification/ai-catalog.md`.
  - Registry `server.json`: the published schema is still **2025-12-11**,
    `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`.
    The unreleased draft on `main` only widens the remote URL pattern to allow
    a leading `{template}` variable; our remote URL is valid under both. No
    `server.json` change is needed.

## What hosts and registries expect, and what we serve

Live checks on 2026-12-19 against `https://your-server.example` (prod still serves
0.1.72):

| Host / registry expectation | Current rule | What we serve | Result |
| --- | --- | --- | --- |
| Domain-level discovery: `/.well-known/ai-catalog.json` | AI Catalog v0.9, `application/ai-catalog+json`; `specVersion` Major.Minor; `entries` array; every entry has `identifier`, `type` and **exactly one** of `url` or `data`; optional `publisher` has `identifier` + `displayName`; `digest` is `algorithm:hex` (SHA-256 or stronger) over the exact bytes of the `url` artifact; unknown members (including top-level `_meta`) are allowed | 200, `application/ai-catalog+json; charset=utf-8`, `specVersion: "0.9"`, entry `urn:air:github.com:LukaszZAtos/agent-env:mcp`, type `application/mcp-server-card+json`, `url: https://your-server.example/server-card`, publisher, version and digest | Valid. Digest equals SHA-256 of the exact live `/server-card` bytes (`1fed9a38…b229d68d`). No field change needed. |
| Server Card: `GET /server-card` (or `<base>/server-card`) | Server Card schema v1; required `$schema` (must be the v1 URL above), `name` (reverse DNS, one slash, 3–200 chars), `version`, `description` (1–100 chars); optional `title` (1–100), `websiteUrl`, `repository`, `icons`, `remotes` (`type` `sse`/`streamable-http` + `url`), `_meta`; media type `application/mcp-server-card+json`; CORS headers | 200, `application/mcp-server-card+json; charset=utf-8`, schema v1, `name: io.github.LukaszZAtos/agent-env`, version 0.1.72, repository, icons, streamable-http remote at `https://your-server.example/mcp`, extensions info, connection/setup `_meta` | Valid against the schema fixture; CORS, ETag/304 and 406 checks pass. No field change needed. |
| Registry listing: `agent-env-mcp-server/server.json` | Registry schema 2025-12-11: required `name`, `description`, `version`; `packages[0]` is npm `agent-env-mcp-server` with stdio transport; `remotes[0]` is `streamable-http` with an HTTPS URL | Parsed offline; `$schema` is the 2025-12-11 URL; version 0.2.0; remote `https://your-server.example/mcp?profile=gateway` | Valid against the official schema fixture. Schema-drift fixes: none. Sweep eligibility is a separate preview limitation (see below). |
| OAuth protected resource: `/.well-known/oauth-protected-resource` (RFC 9728) | `application/json`; required `resource` URI; `authorization_servers` are issuer URLs; `bearer_methods_supported`, `scopes_supported` listed | 200, `application/json; charset=utf-8`; `resource: https://your-server.example/mcp`; `authorization_servers: ["https://your-server.example"]`; bearer header; scopes `mcp:call`, `mcp:write`, `admin` | Valid. |
| OAuth authorization server: `/.well-known/oauth-authorization-server` (RFC 8414) | `application/json`; required `issuer`, `authorization_endpoint`, `token_endpoint`, `response_types_supported`, `grant_types_supported`; PKCE methods, auth methods, scopes | 200, `application/json; charset=utf-8`; issuer `https://your-server.example`; `/authorize`, `/token`, `/oauth/revoke`, `/oauth/register`; code + authorization_code; S256; `none`; CIMD supported; same three scopes | Valid; issuer matches the protected-resource `authorization_servers[0]`. |
| Legacy registry metadata: `/.well-known/mcp-server` and `/.well-known/mcp-registry-auth` | Not required by registry v1.8.38 or the current Server Card/AI Catalog specs; kept for older clients | 200 `application/json; charset=utf-8`; legacy `{name, version, transport, endpoint, auth}` and `{serverName, version}` | Shape unchanged and version matches 0.1.72. The legacy `serverName` keeps its historical `io.github/…` spelling; current `server.json` uses the reverse-DNS `io.github.…` name. Not used by v1.8.38. |
| Custom setup recipe: `/.well-known/mcp-setup.json` | No upstream schema; our documented v1 contract (server, headers, OAuth metadata links, profile, resources, next steps) | 200 `application/json; charset=utf-8`; cross-links point to the two OAuth documents above and the gateway `/mcp?profile=gateway` endpoint | Valid; no tool names, host names or secrets. |
| `/.well-known/mcp.json` | **No current MCP registry, Server Card, AI Catalog or SEP-2127 document defines this path.** Domain-level MCP discovery uses `/.well-known/ai-catalog.json` (and the catalog points at `/server-card`). | 404 `{"error":"not_found"}` | Correctly absent; no unbacked document was added. |
| Site JSON-LD: `https://mcp-aio.freebuff.site/` | schema.org `SoftwareApplication`, `FAQPage`, `BreadcrumbList`, `WebSite` built from copy/version data; no invented `offers`, FAQ matches visible questions; `/en/` and `/pl/` answer 200 | Four JSON-LD blocks in the root page (checked live) and committed snapshots for six languages (`en`, `de`, `es`, `fr`, `uk`, `pl`) | Valid against the field rules; version equals 0.1.72. |
| Registry hosted sweep (v1.8.40) | Eligible remote: HTTPS, DNS host, port 443, no query string/fragment/percent escapes/template/redirect; no credentials sent; initialize + initialized + non-empty tools list with object input schemas. Explicit approvals need a fresh (under 10 min) review, latest complete signed run (under 8 h) and fresh signed discovery for hosted edits; coverage-only and individual-review findings are excluded. A `websiteUrl` gives a manual setup path: missing package goes to review from first observation, website-only listings are left alone, confirmed malware stays held; page reads are anonymous HTTPS only (30 s total, 4 s/page, 1/s, 4/host, 16/run; no links, redirects, scripts or credentials) | Remote is `https://your-server.example/mcp?profile=gateway`; an unauthenticated `initialize` probe returns **401** with `WWW-Authenticate: Bearer resource_metadata="https://your-server.example/.well-known/oauth-protected-resource", scope="mcp:call"` | **Not verifiable by the sweep**: the query string makes the remote ineligible and the OAuth challenge gives no verified handshake. This affects only the hosted-breakage fallback check; it does not invalidate the card, catalog or `server.json`. |

## Findings: no served field was wrong or missing

- The Server Card schema fixture is byte-identical to upstream; the served
  card (local and live) validates with no field changes.
- The AI Catalog v0.9 entry validates; the digest covers the exact served card
  bytes. AI Catalog v0.9 says an entry `displayName`, `description` and
  `version` *SHOULD* be omitted when the referenced card already carries them,
  but allows them; we keep them at the documented **Discoverable** level with
  tests that keep them equal to the card. Advisory only, not a schema failure;
  revisit at publish time (D10) if the catalog is trimmed to Minimal.
- `server.json` validates against 2025-12-11; no schema drift and version 0.2.0
  is unchanged.
- OAuth metadata, the custom setup recipe, legacy well-known documents and the
  site JSON-LD pass their confirmed field rules. No application code or runtime
  change was needed.
- `/.well-known/mcp.json` does not exist and is not defined by current
  schemas; it stays 404.

## What is still missing for publishing (dry run only)

1. **npm package is not published.** `npm view agent-env-mcp-server version`
   returns 404, so the registry cannot verify the package and the `packages[]`
   install path does not resolve. Publishing needs an npm account/token with
   publish rights (Lukasz) and D4/D10 approval. Non-secret preflight:
   `cd agent-env-mcp-server && npm run build && npm test && npm pack --dry-run`.
   The actual publish command (`npm publish`) was **not** run and no token is
   stored or needed for this round.
2. **Registry entry is not published.** The registry API search for
   `agent-env-mcp-server` returns no entry. Publishing needs a browser GitHub
   login for the `io.github.LukaszZAtos` namespace (`mcp-publisher login github`
   then `mcp-publisher publish agent-env-mcp-server/server.json`), which only
   Lukasz can authorize. There is no DNS verification secret for `io.github.*`.
   The GitHub OAuth login replaces any registry token; keep all credentials in
   the operator's shell, never in the repo. Publish the npm package first so the
   registry's `mcpName` tarball check succeeds.
3. **Identity/version split before a listing is live.** The registry entry and
   npm package are `io.github.LukaszZAtos/agent-env-mcp-server` version 0.2.0,
   while the live remote and `/server-card` report
   `io.github.LukaszZAtos/agent-env` version 0.1.72. The registry projects its
   own inline card from the listing; clients that connect to our remote see the
   runtime card/`server/discover` identity. The hosted sweep only checks the
   handshake and tool list, not equality, but Server Card consistency guidance
   says they SHOULD agree. Decide how to align names/versions at D4/D10 (a
   version or name change now is explicitly out of scope for R293).
4. **Hosted sweep cannot confirm our remote as written.** The gateway query
   string (`?profile=gateway`) is rejected by the v1.8.40 sweep before DNS, and
   the sweep sends no credentials so the auth-protected `/mcp` answers 401. A
   query-free default profile or a deliberately credential-free probe endpoint
   would be a product/security decision, not a schema fix; none was changed in
   R293. Preview enforcement is disabled, so this does not block a listing; it
   means the "hosted alternative" fallback proof will be absent if the npm
   package is ever missing. Before an npm publish, a missing package with a
   `websiteUrl` goes to review instead of a broken-package hold; after publish
   the package exists, so `websiteUrl` matters only again if the package goes
   missing or checks are skipped. D33 (`websiteUrl` policy) stays open with
   Lukasz; no listing was published and `server.json` was not changed.
5. **Registry AI Catalog refresh window.** After publishing, the registry's
   `/.well-known/ai-catalog.json` is a shared snapshot that can lag by up to an
   hour (the registry serves 503 if its snapshot is over an hour old). Verify
   the registry API and catalog after that window; our own domain catalog is
   already live and valid.

## R307 / T87 identity and hosted-sweep preflight

`console/scripts/sweep-identity-preflight.mts` reads every identity and
version declaration and prints one table (value, source file, expected,
agrees). It exits 1 on a disagreement and names the file to change and the
value it should hold; it never edits a value, publishes or writes the
registry. Reproduce from `console/` after `npm run build:server`:

```sh
npx tsx scripts/sweep-identity-preflight.mts
```

The job `Identity and sweep preflight` in `.github/workflows/ci.yml` runs the
same command on every push to `main` and every pull request. Since R318 / T91
(D32-A) it is **blocking again**: it exits 0 with a dated WARN list only when
the disagreement set equals the exact six-entry allowlist in
`console/scripts/sweep-identity-allowlist.mts`. A new field, a changed value
or a fixed gap still left in the allowlist exits 1 and names the decision.
The six allowlisted disagreements, all owned by D29:

| Disagreement | Current value | Canonical target | Decision |
| --- | --- | --- | --- |
| `agent-env-mcp-server/package.json` version | 0.2.0 | 0.1.72 (or move the card/console to 0.2.0) | D29-A/B |
| `agent-env-mcp-server/package.json` `mcpName` | `io.github.LukaszZAtos/agent-env-mcp-server` | `io.github.LukaszZAtos/agent-env` | D29 |
| `agent-env-mcp-server/server.json` `name` | `io.github.LukaszZAtos/agent-env-mcp-server` | `io.github.LukaszZAtos/agent-env` | D29 |
| `agent-env-mcp-server/server.json` `version` | 0.2.0 | 0.1.72 (or move the card/console to 0.2.0) | D29-A/B |
| `agent-env-mcp-server/server.json` `packages[0].version` | 0.2.0 | 0.1.72 (or move the card/console to 0.2.0) | D29-A/B |
| legacy `/.well-known/mcp-registry-auth` `serverName` | `io.github/LukaszZAtos/agent-env-mcp-server` | `io.github.LukaszZAtos/agent-env` | D29 |

D30 (sweep auth and the remote query string) is not a disagreement row; the
preflight records the 401 sweep answers and the ineligible remote in its
output, and the allowlist is empty on D29 settlement only.

The npm package `agent-env-mcp-server` answers 404 and the MCP registry
search returns no entry; these are recorded as absent, not as field
disagreements, and wait on D4/D10 publish approval. Everything else agrees:
console package, server card, AI Catalog identifier and version, setup recipe,
legacy `mcp-server` document version and name, `src/product.ts`,
`src/facts.ts`, all six JSON-LD `softwareVersion` entries and the README
version badge.

The local build sweep simulation sends `initialize` (2025-11-25),
`notifications/initialized`, `tools/list` and `server/discover`
(2026-07-28) to `/mcp` and `/mcp?profile=gateway`, with no credentials and
with an invalid bearer token. Every call answers **401** with a Bearer
challenge, so no handshake completes and the endpoint stays unverified. The
`server.json` remote `https://your-server.example/mcp?profile=gateway` is also
**ineligible** for the v1.8.40 sweep because of its query string, and `/mcp`
without the query is still auth-protected, so a credential-less sweep cannot
verify either route (D30). Exact table and output:
[console/docs/proof/r307-t87-sweep-identity-preflight.md](proof/r307-t87-sweep-identity-preflight.md).

## Test coverage (offline, existing suite)

`console/tests/server-card.test.ts` gains an R293 block (suite count stays 88)
that validates, without network:

- Server Card against the byte-identical v1 schema fixture plus name/description/
  title/remote/extension-key rules (existing checks remain);
- AI Catalog v0.9 field rules: Major.Minor `specVersion`, non-empty entries,
  identifier/type, exactly one of `url`/`data`, publisher shape, digest format
  `sha256:<64 lowercase hex>`, digest over the exact fetched card bytes and the
  catalog URL serving those bytes;
- legacy `/.well-known/mcp-server` and `/.well-known/mcp-registry-auth` shapes,
  the 404 for `/.well-known/mcp.json`, and the setup recipe cross-links/types;
- RFC 9728 protected-resource and RFC 8414 authorization-server metadata fields
  and their cross-links;
- `agent-env-mcp-server/server.json` against an offline copy of the official
  2025-12-11 schema fixture (`console/tests/fixtures/server-json.schema.json`,
  SHA-256 `3fba09590c99f61735d234822279f4223fab9e300c0a81e81c91ab62a4114de0`);
- all six languages of the site JSON-LD snapshot (`SoftwareApplication`,
  `FAQPage`, `BreadcrumbList`, `WebSite`), version, no invented offers, FAQ
  count/shape and script-safe JSON.

The separate existing `console/tests/site-structured-data.test.ts` remains the
deeper check that the snapshots match the visible copy. Live HTTP checks are
recorded in `console/docs/proof/r293-t78-discovery.md`, not in the test.

R324 / T93 adds 10 named offline cases to the same suite (suite count stays
88) that check the v1.8.40 rules: explicit approval accepted (and refused when
older than ten minutes, conflict-changed, stale or ineligible run, or missing/
stale signed discovery for a hosted edit); coverage-only and individual-review
findings excluded; remote entry without the required setup refused; the
`websiteUrl` setup path accepted once set and refused before it is set; and
bounded anonymous HTTPS page reads, including confirmed malware staying held.
Proof: `console/docs/proof/r324-t93-registry-rules.md`.

## References (accessed 2026-12-19)

- Registry release v1.8.38: <https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.38>
- Registry release v1.8.39: <https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.39>
- Registry release v1.8.40: <https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.40>
- Promotion PR #2032 (admin explicit sweep approvals): <https://github.com/modelcontextprotocol/registry/pull/2032>
- Website setup review PR #2035: <https://github.com/modelcontextprotocol/registry/pull/2035>
- Promotion PR #2030 (hosted MCP discovery in preview mode): <https://github.com/modelcontextprotocol/registry/pull/2030>
- Hosted sweep PR #2029: <https://github.com/modelcontextprotocol/registry/pull/2029>
- Registry deploy notes (hosted sweep rules): <https://github.com/modelcontextprotocol/registry/blob/main/deploy/README.md>
- Registry `server.json` schema 2025-12-11: <https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json>
- Server Card schema v1: <https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json>
- Server Card discovery docs: <https://github.com/modelcontextprotocol/ext-server-card/blob/main/docs/discovery.md>
- AI Catalog v0.9 specification: <https://github.com/Agent-Card/ai-catalog/blob/v0.9.0/specification/ai-catalog.md>
- Live documents: <https://your-server.example/api/health>, <https://your-server.example/server-card>, <https://your-server.example/.well-known/ai-catalog.json>, <https://your-server.example/.well-known/mcp-setup.json>, <https://your-server.example/.well-known/oauth-protected-resource>, <https://your-server.example/.well-known/oauth-authorization-server>, <https://mcp-aio.freebuff.site/>
