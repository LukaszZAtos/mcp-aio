# R255 / T57 — supply-chain incident playbook proof

Date: 2026-12-19. Requirements: one operator page for a suspected malicious MCP
server, package or release (gap G21 in
`console/docs/research/round26-2026-12.md`). Version stays 0.1.72; 386 tools,
52 groups, 88 suites, 7 client profiles and 20 hosts are unchanged.

## What changed

- Added `console/docs/incident-response.md` (Polish operator page):
  - identify: surface digests (`npm run security:scan`, `doctor --json`,
    `server/discover` `toolsDigest`, `console/surface-pin.json`), poisoning
    scanner (`poisoning-scanner` classes, focused test,
    `mcp_booster_scan_injection`, audit bundle summary, bridge pins), signed
    audit bundle verification (`audit_bundle` / `audit_verify`, error codes),
    trace review (`trace_query`, `trace_analyze`, `GET /api/audit`,
    `GET /api/audit/export.csv`, `GET /api/traces`);
  - contain: token revocation (`token_revoke`, `DELETE /api/tokens/:id`,
    `POST /oauth/revoke`, `agent_revoke_token`, `agent_rotate_token`), webhook
    shutdown (`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0`, `events/unsubscribe`,
    `GET /api/events/subscriptions`, `GET /api/events/deliveries`,
    `webhook_list` / `webhook_delete`), host/bridge shutdown
    (`mcp_bridge_list`, `mcp_bridge_toggle`, `mcp_bridge_remove`, host config
    in `console/docs/hosts/README.md`, `AGENT_ENV_READONLY=1`,
    `AGENT_ENV_ACCESS=read`, `AGENT_ENV_MCP_APPS=off`), snapshot restore
    (`snapshot_list`, `snapshot_verify`, `snapshot_restore`, state CLI);
  - verify: release manifest signature (`release-manifest.mjs`,
    `require-release-artifacts.mjs`, verification codes, explicit note that
    enforcement waits for D3 and the public-key trust anchor is not in the
    repo yet), CycloneDX SBOM and attestation (`sbom.mjs --validate`,
    `gh attestation verify`), npm provenance (OIDC trusted publishing,
    `npm view`, first-release token removal) and the Zotero lesson that
    provenance alone is not enough;
  - report and rotate: audit pack as evidence, private reporting, credential
    rotation (`token_create` / `token_revoke`, OAuth revoke and re-register,
    `secret_set` / `secret_remove`, release signing key rotation, CI/npm
    secrets);
  - December 2026 worked exercises: Zotero (0.18.1 / 0.18.2), `mcp-atlassian`
    (CVE-2026-152979 CVSS 10.0, CVE-2026-152952; 0.23.1 / 0.24.1), Okta
    `okta-mcp-server` (CVE-2026-135413; 1.1.9), CopilotKit MCP Apps renderer
    (GHSA-5j2v-2w22-xrm3; 1.93.0).
- Linked the playbook from `console/docs/operator-runbook.md` (section 61) and
  `console/docs/poisoning-scanner.md` (Incident response).
- No secret value, no code, tool, gateway, endpoint, threshold, gate, ranking,
  frozen set, host, version or published artifact changed. No CHANGELOG entry
  because nothing was fixed. No R248/R251/R252/R253/R254 file is touched.

## Command and endpoint check

Every command and endpoint named in the playbook exists in the repository:

- `npm run security:scan`, `npm run surface:pin`,
  `npx tsx tests/poisoning-scanner.test.ts`,
  `console/tests/release-manifest.test.ts`, `console/tests/mcp-apps.test.ts`:
  `console/package.json` and the cited files.
- `npx agent-env-mcp-server doctor --json`: `console/docs/doctor.md`.
- `node scripts/sbom.mjs`, `node scripts/release-manifest.mjs`,
  `node scripts/require-release-artifacts.mjs`: `agent-env-mcp-server/scripts/`.
- Tools in the registry (`console/agent-env-mcp-server/src/tools/env.ts`):
  `mcp_booster_scan_injection`, `mcp_bridge_list`, `mcp_bridge_toggle`,
  `mcp_bridge_remove`, `trace_query`, `trace_analyze`, `audit_bundle`,
  `audit_verify`, `token_create`, `token_list`, `token_revoke`,
  `agent_revoke_token`, `agent_rotate_token`, `webhook_list`, `webhook_delete`,
  `snapshot_list`, `snapshot_verify`, `snapshot_restore`, `outcome_record`,
  `secret_set`, `secret_list`, `secret_remove`.
- Endpoints and methods: `DELETE /api/tokens/:id`, `POST /oauth/revoke`,
  `/api/auth/logout`, `GET /api/audit`, `GET /api/audit/export.csv`,
  `GET /api/traces`, `GET /api/events/subscriptions`,
  `GET /api/events/deliveries`, `GET /api/system/auto-update`,
  `events/unsubscribe`, `events/subscriptions`, `events/deliveries`,
  `server/discover`.

## Gates

Both gates passed on the final tree:

- `cd agent-env-mcp-server && npm run verify:docs` — exit 0; 29 files, 171
  relative and repository links, 59 anchors, every link resolves, every anchor
  exists and every number matches the registry (88 tools / 22 groups packaged,
  386 tools / 52 groups console, 88 suites, 7 profiles, version 0.1.72).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0; `facts match: 0.1.72
  with 386 tools in 52 groups, 88 test suites, 7 client profiles (local
  checkout)`. No counts changed.

No runtime or test code changed; no test suite or build was needed for this
documentation-only task.

## CI

Check runs read for commit `695aeb1e` on `main` (2026-12-19): 5 success
(`Composite action`, `Container image`, `Scores against the budget`,
`Page against the repository`, `npm tarball`), 1 failure
(`Server startup and memory gate`):
`startup-gate coldStartMs=688.21 (limit 675)`. The change is documentation
only (4 Markdown files); no code, startup path or threshold changed and the
previous commit passed the same gate. A rerun was attempted and refused by the
workflow policy: `A gate cannot pass by rerunning: fix the first error in a new
commit instead.` The gate threshold is not touched here; this proof update is
a new commit so the gate runs fresh as attempt 1.
