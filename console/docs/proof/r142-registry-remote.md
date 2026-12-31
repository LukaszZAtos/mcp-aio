# R142 — registry remote and AI Catalog visibility

Date: 2026-12-17. Scope: `agent-env-mcp-server/server.json`, the offline registry
check and the manual registry publish wrapper, plus docs. No server runtime
code, no tools, no version bump, no npm publish, no tag and no MCP Registry
publish or login were run.

## Change

`agent-env-mcp-server/server.json` now declares:

```json
"remotes": [
  {
    "type": "streamable-http",
    "url": "https://your-server.example/mcp?profile=gateway"
  }
]
```

The URL is the public gateway endpoint used by the host docs and the start
data. The `2025-12-11` schema's `StreamableHttpTransport.url` pattern is
`^https?://[^\s]+$`, so the `?profile=gateway` query is valid; `verify:registry`
checks that the URL is public HTTPS with no credentials, local/private address
or secret query parameter. There is no `localhost` and no secret in the entry.

The `2025-12-11` schema has no field for a Server Card or AI Catalog URL.
`RemoteTransport` accepts `type`, `url`, optional `headers` and `variables`;
`ServerDetail` has `websiteUrl`, `repository`, `title`, `icons` and `_meta`,
but no discovery-document link. The registry derives the Server Card from an
entry with `remotes`. Operators who need a local entry can copy `server.json`
to their local registry and set their own public HTTPS `/mcp` URL, or add the
remote URL to their host configuration; these steps are in
`agent-env-mcp-server/docs/releasing.md` and `console/docs/discovery.md`.

Only one `server.json` exists in the repository (`agent-env-mcp-server/server.json`).
The `console/agent-env-mcp-server/` mirror has no `server.json`, so there is no
second copy to keep in sync.

## Validation

Official registry validator, downloaded from `modelcontextprotocol/registry`
release v1.8.34 and run against the live registry:

```text
$ mcp-publisher --version
mcp-publisher 1.8.34 (commit: 073d40af5260e9f308d9e5a6c8db9b7e25848e52, built: 2026-12-16T16:14:45Z)

$ cd agent-env-mcp-server && mcp-publisher validate server.json
Validating against https://registry.modelcontextprotocol.io...
✅ server.json is valid
```

The entry keeps `"$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json"`.
CI's `MCP Registry entry` job runs the same `mcp-publisher validate server.json`
with no login and no publish.

Offline existing suite (`verify:registry`, still 88 test suites, no new suite):

```text
$ node scripts/verify-registry.mjs
verify:registry  server.json vs package.json (offline)
ok   package.json declares an mcpName
ok   mcpName is the name of the registry entry
ok   the entry names the npm package this repository is
ok   the entry resolves the package through npm
ok   the entry version is the package version
ok   the packaged version is the package version
ok   the entry publishes a remote endpoint
ok   the remote endpoint uses streamable-http
ok   the remote endpoint is a public HTTPS URL without localhost, credentials or secret parameters
ok   the remote endpoint is the documented gateway URL
ok   the entry has only public HTTPS remotes

Both files describe io.github.LukaszZAtos/agent-env-mcp-server as agent-env-mcp-server@0.2.0 on npm.
```

Manual publish wrapper, dry run (no network, no login, no publish):

```text
$ MCP_PUBLISHER=/tmp/r142-bin/mcp-publisher npm run publish:registry -- --dry-run
mcp-publisher 1.8.34 (structured publish errors v1.8.27+)
validate: /tmp/r142-bin/mcp-publisher validate .../agent-env-mcp-server/server.json
publish:  /tmp/r142-bin/mcp-publisher publish --skip-existing --retry-timeout=4m .../agent-env-mcp-server/server.json
dry run: no network call, no login, no publish
```

The wrapper requires `mcp-publisher` v1.8.27 or newer, runs `validate` first, and
passes `--skip-existing` plus a bounded `--retry-timeout=4m`. v1.8.27's stable
`package_version_not_found` publish failure (called `missing_package_release` in
the R142 notes) is the only retryable code; the CLI retries only that code with
`retryable: true`. `--skip-existing` succeeds only when the active stored
version is identical to `server.json`; changed content still fails and needs a
new version.

Other gates:

```text
$ cd agent-env-mcp-server && npm test
555 passed, 0 failed

$ npm run verify:docs
verify:docs  29 files
  links      170 relative and repository links, 59 with an anchor
  claims     25 numbers (88 tools, 22 groups)
  reference  88 documented tools for 88 registered
  console    399 tools in 53 groups in console/README.md, 88 suites in the suite name, the root README, ci.yml and the console README
  meta       399 tools in 53 groups in index.html meta description
  status     2 sections claim an unpublished version (0.2.0, 0.1.0), judged against the 0 tags on origin and the npm registry

$ npm run check:facts
facts match: 0.1.72 with 399 tools in 53 groups, 88 test suites, 7 client profiles (github main)

$ cd console && npm run security:scan
security:scan high=0 medium=73 files=280 packages=394 report=docs/proof-security/dependency-scan.md
```

The regenerated `console/docs/proof-security/dependency-scan.md` has the same
content as the committed report (no new high findings).

## Public endpoint and registry visibility

The endpoint exists and requires its normal authentication:

```text
POST https://your-server.example/mcp?profile=gateway  -> HTTP 401 application/json
  {"jsonrpc":"2.0","error":{"code":-32001,"message":"Unauthorized: Provide Authorization: Bearer <aenv_token>"},"id":null}
GET  https://your-server.example/server-card          -> HTTP 200 application/mcp-server-card+json; version 0.1.72
GET  https://your-server.example/.well-known/ai-catalog.json -> HTTP 200 application/ai-catalog+json; entry url https://your-server.example/server-card
```

The registry's experimental AI Catalog is at
`https://registry.modelcontextprotocol.io/.well-known/ai-catalog.json` (HTTP 200,
`application/ai-catalog+json`). At validation time the registry search for
`io.github.LukaszZAtos/agent-env-mcp-server` returned zero servers and the
registry catalog did not contain our identifier, so this repository cannot yet
show our Server Card there. Publishing the npm package and then the registry
entry with this `server.json` (Lukasz's manual login and publish) is required;
the committed change is ready for that publish.

## CI

CI run `50141486277` on `267837c` passed 21 of 22 completed checks, including
`MCP Registry entry` (the live `mcp-publisher validate server.json`), `Node
20/22/24`, `Real Chromium`, `Packed tarball`, `Operator console` and `Console
container image`. `Server memory load` failed at
`memory growthFinalVs100Pct=17.17 (limit 15)`; the same command on the same tree
locally passed at `2.23`, and no server runtime code changed in R142. This
follow-up commit refreshes the proof and starts a fresh CI run (attempt 1).
