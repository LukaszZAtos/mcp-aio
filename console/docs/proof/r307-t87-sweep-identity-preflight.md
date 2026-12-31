# R307 / T87 — identity and hosted-sweep preflight (proof)

Date: **2026-12-19**. Dry run only: no publish, no registry write, no version
bump, no package or `server.json` value change, no auth change, no route
change, no threshold or conformance baseline change, no git tool change.
Product stays 0.1.72 (399 tools in 53 groups, 88 test suites, 7 client
profiles); standalone package stays 0.2.0.

## What changed

- `console/scripts/sweep-identity-preflight.mts` (new, run with
  `npx tsx scripts/sweep-identity-preflight.mts` from `console/`): reads every
  place the identity and version is declared, prints one table (field, value, source
  file, expected, agrees, fix), and exits 1 on any disagreement with the file
  to change and the value it should hold. It never writes a value and never
  publishes. When the npm registry or MCP registry is reachable it reports the
  published status without credentials; an unreachable registry is reported
  as unreachable and does not count as a disagreement. It starts the local
  build (`console/dist-server/server.mjs`) on a loopback port with a temporary
  home, reads `/server-card`, `/.well-known/ai-catalog.json`,
  `/.well-known/mcp-setup.json`, `/.well-known/mcp-server` and
  `/.well-known/mcp-registry-auth`, then runs the hosted-sweep simulation.
- `.github/workflows/ci.yml`: new `Identity and sweep preflight` job
  (`continue-on-error: true`, so non-blocking while the known open decisions
  stay open). It installs the lockfile, runs `npm run build:server`, then
  `npx tsx scripts/sweep-identity-preflight.mts`, and prints the exact
  disagreement list. Make it blocking once D29/D30 are decided and the
  preflight exits 0.
- `console/docs/discovery-readiness.md`: added registry v1.8.39 status
  (promoted 09:32 UTC, admin explicit approvals, automatic enforcement still
  disabled), added the R307 preflight section and reproduce command, and
  linked this proof.
- `console/CHANGELOG.md`: R307 entry under `## 0.1.72`.
- No change to `agent-env-mcp-server/server.json`, `agent-env-mcp-server/package.json`,
  `console/package.json` version/name, console routes, auth defaults, tests or
  conformance baseline.

## Canonical reference used by the preflight

- Identity: `SERVER_CARD_NAME = io.github.LukaszZAtos/agent-env` from
  `agent-env-mcp-server/src/lib/server-identity.ts`.
- Version: `0.1.72` from `console/package.json`.
- D29 (identity/version alignment) and D30 (sweep auth/remote) are open, so the
  preflight only reports their mismatches; it does not pick a winner.

## Identity table result (local run, 2026-12-19)

Values read from files and from the local build. `ABSENT` means not published
yet (D4/D10), not a field disagreement.

| Field | Value | Source | Expected | Agrees |
| --- | --- | --- | --- | --- |
| console package version | 0.1.72 | `console/package.json` version | 0.1.72 | yes |
| server card name (constant) | `io.github.LukaszZAtos/agent-env` | `agent-env-mcp-server/src/lib/server-identity.ts` `SERVER_CARD_NAME` | `io.github.LukaszZAtos/agent-env` | yes |
| server card version (source) | 0.1.72 | `console/package.json` version -> server card version | 0.1.72 | yes |
| site meta product version | 0.1.72 | `src/product.ts` `PRODUCT.version` | 0.1.72 | yes |
| site facts version | 0.1.72 | `src/facts.ts` `FACTS.version` | 0.1.72 | yes |
| site JSON-LD `softwareVersion` | 0.1.72 (6 entries) | `src/i18n/structured-data.generated.ts` | 0.1.72 | yes |
| README version badge | 0.1.72 | `README.md` version badge | 0.1.72 | yes |
| README standalone package version | 0.2.0 | `README.md` standalone line | 0.2.0 | yes |
| npm package name | `agent-env-mcp-server` | `agent-env-mcp-server/package.json` `name` | `agent-env-mcp-server` | yes |
| standalone package version | 0.2.0 | `agent-env-mcp-server/package.json` `version` | 0.1.72 (or D29-A: move card/console to 0.2.0) | **NO** |
| standalone package `mcpName` | `io.github.LukaszZAtos/agent-env-mcp-server` | `agent-env-mcp-server/package.json` `mcpName` | `io.github.LukaszZAtos/agent-env` | **NO** |
| `server.json` name | `io.github.LukaszZAtos/agent-env-mcp-server` | `agent-env-mcp-server/server.json` `name` | `io.github.LukaszZAtos/agent-env` | **NO** |
| `server.json` version | 0.2.0 | `agent-env-mcp-server/server.json` `version` | 0.1.72 (or D29-A: move card/console to 0.2.0) | **NO** |
| `server.json` `packages[0].identifier` | `agent-env-mcp-server` | `agent-env-mcp-server/server.json` | `agent-env-mcp-server` | yes |
| `server.json` `packages[0].version` | 0.2.0 | `agent-env-mcp-server/server.json` | 0.1.72 (or D29-A: move card/console to 0.2.0) | **NO** |
| local server card name | `io.github.LukaszZAtos/agent-env` | local `GET /server-card` `name` | `io.github.LukaszZAtos/agent-env` | yes |
| local server card version | 0.1.72 | local `GET /server-card` `version` | 0.1.72 | yes |
| local AI Catalog entry identifier | `urn:air:github.com:LukaszZAtos/agent-env:mcp` | local `GET /.well-known/ai-catalog.json` | `urn:air:github.com:LukaszZAtos/agent-env:mcp` | yes |
| local AI Catalog entry version | 0.1.72 | local `GET /.well-known/ai-catalog.json` | 0.1.72 | yes |
| local setup server name | `io.github.LukaszZAtos/agent-env` | local `GET /.well-known/mcp-setup.json` | `io.github.LukaszZAtos/agent-env` | yes |
| local setup server version | 0.1.72 | local `GET /.well-known/mcp-setup.json` | 0.1.72 | yes |
| local legacy `mcp-server` name | `agent-env` | local `GET /.well-known/mcp-server` | `agent-env` (legacy short name) | yes |
| local legacy `mcp-server` version | 0.1.72 | local `GET /.well-known/mcp-server` | 0.1.72 | yes |
| local legacy `mcp-registry-auth` serverName | `io.github/LukaszZAtos/agent-env-mcp-server` | local `GET /.well-known/mcp-registry-auth` | `io.github.LukaszZAtos/agent-env` | **NO** |
| local legacy `mcp-registry-auth` version | 0.1.72 | local `GET /.well-known/mcp-registry-auth` | 0.1.72 | yes |
| npm published version | not published (404) | `https://registry.npmjs.org/agent-env-mcp-server` | publish 0.2.0 after D4/D10 | ABSENT |
| MCP registry entry | no entry | `https://registry.modelcontextprotocol.io/v0.1/servers?search=agent-env-mcp-server` | publish after D4/D10/D29/D30 | ABSENT |

Result: **6 disagreements, exit code 1**. The preflight prints these exact
fixes (and changes none of them):

1. `agent-env-mcp-server/package.json` `version` holds `0.2.0`; expected
   `0.1.72` (or adopt D29-A and move the card/console to `0.2.0`).
2. `agent-env-mcp-server/package.json` `mcpName` holds
   `io.github.LukaszZAtos/agent-env-mcp-server`; expected
   `io.github.LukaszZAtos/agent-env`.
3. `agent-env-mcp-server/server.json` `name` holds
   `io.github.LukaszZAtos/agent-env-mcp-server`; expected
   `io.github.LukaszZAtos/agent-env` (open decision D29).
4. `agent-env-mcp-server/server.json` `version` holds `0.2.0`; expected
   `0.1.72` (or adopt D29-A and move the card/console to `0.2.0`).
5. `agent-env-mcp-server/server.json` `packages[0].version` holds `0.2.0`;
   expected `0.1.72` (or adopt D29-A and move the card/console to `0.2.0`).
6. local `GET /.well-known/mcp-registry-auth` `serverName` holds
   `io.github/LukaszZAtos/agent-env-mcp-server` (legacy `MCP_REGISTRY_NAME`
   in `agent-env-mcp-server/src/lib/server-identity.ts`); expected
   `io.github.LukaszZAtos/agent-env` (legacy spelling; change only after D29).

## Hosted-sweep simulation result (local build)

`console/dist-server/server.mjs`, loopback, temporary home. Each step was sent
with **no credentials** and with an **invalid bearer token** (`aenv_` + 64
zeros) to both documented routes.

| Route | Credentials | Sweep step | Status | Challenge |
| --- | --- | --- | --- | --- |
| `/mcp` | none | `initialize` (2025-11-25) | 401 | Bearer challenge |
| `/mcp` | none | `notifications/initialized` | 401 | Bearer challenge |
| `/mcp` | none | `tools/list` (2025-11-25) | 401 | Bearer challenge |
| `/mcp` | none | `server/discover` (2026-07-28) | 401 | Bearer challenge |
| `/mcp` | bad token | `initialize` (2025-11-25) | 401 | Bearer challenge |
| `/mcp` | bad token | `notifications/initialized` | 401 | Bearer challenge |
| `/mcp` | bad token | `tools/list` (2025-11-25) | 401 | Bearer challenge |
| `/mcp` | bad token | `server/discover` (2026-07-28) | 401 | Bearer challenge |
| `/mcp?profile=gateway` | none | `initialize` (2025-11-25) | 401 | Bearer challenge |
| `/mcp?profile=gateway` | none | `notifications/initialized` | 401 | Bearer challenge |
| `/mcp?profile=gateway` | none | `tools/list` (2025-11-25) | 401 | Bearer challenge |
| `/mcp?profile=gateway` | none | `server/discover` (2026-07-28) | 401 | Bearer challenge |
| `/mcp?profile=gateway` | bad token | `initialize` (2025-11-25) | 401 | Bearer challenge |
| `/mcp?profile=gateway` | bad token | `notifications/initialized` | 401 | Bearer challenge |
| `/mcp?profile=gateway` | bad token | `tools/list` (2025-11-25) | 401 | Bearer challenge |
| `/mcp?profile=gateway` | bad token | `server/discover` (2026-07-28) | 401 | Bearer challenge |

**What a credential-less sweep gets today:** every step answers **401** with a
Bearer challenge, so no `initialize` handshake or `tools/list` completes and
the endpoint stays unverified.

**Query route reachability:** `server.json` `remotes[0].url` is
`https://your-server.example/mcp?profile=gateway`. The v1.8.38/v1.8.39 hosted sweep
rule refuses any remote with a query string before DNS, so the route is
**ineligible** and never called by a credential-less sweep. The card remote
`https://your-server.example/mcp` (no query) is URL-eligible, but it still returns
401 without a token, so a credential-less sweep cannot verify either route.
D30 keeps `/mcp` auth-protected and accepts the unverified marker while
enforcement is disabled.

## CI job status

`Identity and sweep preflight` in `.github/workflows/ci.yml` is added with
`continue-on-error: true` (non-blocking) because the preflight exits 1 on the
six known disagreements above. The job prints the full identity table, the
sweep statuses and the exact disagreement list, so the known D29/D30 gaps do
not block `main`. Once D29/D30 are decided and the preflight is green, remove
`continue-on-error: true` to make it blocking.

## Gates

Commands run on 2026-12-19 from the repository root unless noted:

| Gate | Command | Result |
| --- | --- | --- |
| Preflight | `cd console && npm run build:server && npx tsx scripts/sweep-identity-preflight.mts` | exits 1 with the 6 known disagreements above (reproduced) |
| Tests | `cd console && npm test` | pass (exit 0, full 88-suite chain; first run showed the site build-id test fail after an unused `console/package.json` script edit, so that edit was removed and `src/build-id.ts` stayed at `1b72d5d21863fb2e`) |
| Lint | `cd console && npm run lint` | pass (`tsc --noEmit`, exit 0) |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | pass (29 files, 171 links, all numbers match, unpublished versions still unpublished) |
| Facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | pass (0.1.72, 399 tools / 53 groups, 88 suites, 7 profiles) |
| Security scan | `cd console && npm run security:scan` | pass (`high=0 medium=88 files=323 packages=394 poisoningBlocking=0 surfacePin=match surfaceManifest=match` after rebase on R308; only `console/docs/proof-security/dependency-scan.md` refreshed) |
