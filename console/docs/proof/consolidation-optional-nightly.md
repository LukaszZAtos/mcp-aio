# Optional nightly capabilities consolidated into main

All capabilities ported from `nightly` are opt-in and leave the default console UI, views, themes, languages, version and tool surface unchanged (0.1.72, 397 tools, 53 groups, 7 profiles, 88 suites).

## Flags

- `AGENT_ENV_EXTENDED_BROWSER=1`: browser visual baselines, visual diff, DevTools snapshots, extended browser actions and 12 additional browser MCP tools.
- `AGENT_ENV_EXTENDED_VERIFY=1`: verification gate and REST routes for HTTP contracts, Chromium E2E, accessibility, static security, repository hygiene, test runner, build and typecheck.
- `AGENT_ENV_EXTENDED_WORKFLOWS=1`: professional workflow catalog list/match/install routes and workflow MCP tools.
- `AGENT_ENV_EXTENDED_REPORTS=1`: Cloudflare Pages statistics export (PDF/CSV/both), optimization journal CSV export and agent efficiency audit CSV export.

## Safety

- Workspace target paths are resolved inside the configured workspace root.
- Test runners and HTTP methods are allowlisted by request schemas; timeouts and payload sizes are bounded.
- Response payloads are redacted by the existing sender; API errors are JSON and not UI copy.
- The dependency security scan reports zero high findings.

## QA mode tool list

- Dated note (2026-12-22, **R466 / T191**): the current opt-in QA switch, the 11 `verify_*` tools, their side effects and the `verify_accessibility` DOM-only limit are documented in [../qa-mode.md](../qa-mode.md). The default surface stays 397 tools in 53 groups.

## Local checks before push

- `npx tsc --noEmit`
- `npm run i18n:gate`
- `npm run build`
- `npm run security:scan`
- `npm run check:facts`
- `npm test` (all 88 suites passed)
