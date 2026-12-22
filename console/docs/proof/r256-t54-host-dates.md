# R256 / T54 — per-row host dates and unknown reasons

Date: 2026-12-19. Version stays 0.1.72; 384 tools in 52 groups, 88 test suites,
7 profiles, 20 hosts. No threshold, tool, ranking, setup default or host count
change.

## What was done

- Both copies of `host-matrix.ts`
  (`agent-env-mcp-server/src/lib/host-matrix.ts` and
  `console/agent-env-mcp-server/src/lib/host-matrix.ts`) are byte-identical
  (`cmp` exit 0).
- `HostMatrixEntry` gains optional per-row fields `checkedAt` (ISO date) and
  `unknownReason`. The global `HOST_MATRIX_CHECKED = 2026-12-18` stays as the
  fallback. `hostMatrixCheckedAt(entry)` returns the row date when present;
  `formatHostSupport`, `hostMatrixReport` and `hostMatrixSetupNotes` use it.
  `hostMatrixReport` also carries `unknownReason` when the row defines it.
- Claude Code row: `checkedAt: '2026-12-19'`, Events `partial (beta)`
  (`eventsDelivery: 'beta'`), protocol note and sources updated for 2.1.349
  (2026-12-16, opt-in beta MCP event subscriptions) and 2.1.352 (2026-12-17,
  per-parameter deny/ask MCP rules and `pluginRedirects`).
- Microsoft 365 Copilot row stores its protocol-era reason in
  `unknownReason`; its capability cells are unchanged.
- `console/tests/host-smoke.test.ts` validates the global date and each row's
  optional `checkedAt` (format, real calendar date, not in the future), uses
  the row date when present and the global date otherwise, requires a concrete
  reason for every `unknown` cell or era in `unknownReason` or `protocolNote`,
  warns per row after 45 days with the effective date, and accepts the host
  page heading with the effective date.
- `agent-env-mcp-server/scripts/doctor-config.test.mjs`: the claude-code
  report expects `checkedAt = 2026-12-19` and Events `partial`; other hosts
  still expect the fallback `2026-12-18`.
- Docs: `console/docs/host-matrix.md` and `console/docs/hosts/README.md`
  describe per-row dates, the fallback and the reason rules; the table shows
  Claude Code Events `partial (beta)`. `console/docs/hosts/claude-code.md`
  documents the 2.1.349 and 2.1.352 notes under `Host support (2026-12-19)`.
  `console/docs/hosts/claude.md` adds Claude Enterprise MCP tunnels GA
  (2026-12-16) as a connection note. `console/docs/hosts/microsoft-365-copilot.md`
  points to `unknownReason`.
- Missing 16–18 December notes added: Claude Code event subscriptions (beta)
  and per-parameter rules (row + host page), Claude Enterprise MCP tunnels GA
  (connection note), Google Workspace Studio approvals and Cloudflare MCP
  server portals Events (connection notes outside the matrix; host count
  stays 20, D9b unchanged).
- No CHANGELOG entry: no product fix and no version bump.

## Local results

From `console/` unless stated:

- `npx tsx tests/host-smoke.test.ts` → exit 0,
  `PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces,
  sources and webhooks, 6096 ms`.
- `npm test` → exit 0 (all console suites passed; suite count stays 88).
- `npm run lint` (`tsc --noEmit`) → exit 0.
- `cd ../agent-env-mcp-server && npm run verify:docs` → exit 0 (29 files,
  171 links, 27 numbers, 88 documented tools for 88 registered).
- `npm run check:facts` at the repository root → exit 0,
  `facts match: 0.1.72 with 384 tools in 52 groups, 88 test suites, 7 client
  profiles (github main)`.
- `cd agent-env-mcp-server && npm run build && node --test
  scripts/doctor-config.test.mjs` → 17 pass, 0 fail (the build refreshes the
  ignored `dist/` used by the CLI tests).
- `cmp console/agent-env-mcp-server/src/lib/host-matrix.ts
  agent-env-mcp-server/src/lib/host-matrix.ts` → exit 0.
