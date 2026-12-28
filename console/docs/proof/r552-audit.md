# R552 audit proof

Round R552 on `main` after R551 (`6d909fc1`), version stays 0.1.75.

## Scope

1. Budget editor preview: live group/model/tool counters beside limits, percent
   and status; optional per-tool limits enabled one by one and inheriting from
   the group/key budget; browser UI test with explicit fallback rule.
2. Description gate: approve-all with kind filter, audit row with approved count
   and filters, old/new description diff with visible hidden characters,
   empty-filter and reject-after-approve behaviour.
3. Config audit: streaming CSV and JSONL export with time filter and HMAC
   signature, verification docs, retention panel with count/oldest/newest/TTL
   and confirmed cleanup.
4. SEP-2243 headers: configurable log-only mode for `Mcp-Method`/`Mcp-Name`
   mismatch; default stays HTTP 400 `HEADER_MISMATCH`.

## Changed files

- `agent-env-mcp-server/src/lib/token-period-budget.ts`,
  `store/token-budgets.ts`, `runtime.ts`, `server.ts`: `toolLimits` with
  `enabled`, inheritance resolver, tool-scope counters and refusals, live
  `scopedSnapshots` in `GET /api/token-budgets`.
- `src/components/TokenBudgetEditor.tsx`, `src/views/CostsView.tsx`: live
  percent/status preview per group/model/tool row, tool enable toggle, add-tool
  button, SSR-safe initial state for `renderToStaticMarkup`.
- `agent-env-mcp-server/src/store/tool-description-gate.ts`, `server.ts`:
  `approveAll`, `POST /api/tool-description-gate/approve-all`, audit row with
  approved count, filters and types.
- `src/lib/description-diff.ts`, `src/components/DescriptionDiff.tsx`,
  `src/components/ConfigAuditPanel.tsx`: kind filter, approve-all UI, word diff
  and visible hidden-character labels; retention panel with stats and confirmed
  cleanup.
- `agent-env-mcp-server/src/store/config-audit.ts`, `server.ts`: streaming
  JSONL/CSV, `from`/`to` time filters, HMAC-SHA256 signature headers, two-pass
  signing, empty export signing, stats and confirmed prune route.
- `agent-env-mcp-server/src/config.ts`, `server.ts`:
  `MCP_HEADER_MISMATCH_MODE=log-only`, warning with both original values and
  body-aligned downstream headers.
- i18n: `scripts/i18n-base.json`,
  `scripts/i18n-{de,es,fr,uk}/part-r552-guard-budget-audit.json`, generated
  locales; R552 release note in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`.
- Tests: `tests/r552-budget-preview.test.ts`,
  `tests/r552-gate-approve-all.test.ts`,
  `tests/r552-audit-export.test.ts`,
  `tests/r552-header-log-only.test.ts`; `scripts/test-plan.mjs` and
  `tests/test-plan.test.ts` updated to 108 commands.
- Docs: `docs/tool-description-gate.md`, `docs/key-cost-limits.md`,
  `docs/config-audit.md` (signature verification example), `docs/mcp-headers.md`,
  `docs/README.md`, `CHANGELOG.md`.

## Regression evidence

| Check | Result |
| --- | --- |
| `npx tsx tests/r552-budget-preview.test.ts` | PASS with real Chromium: live group/tool counters, percent, status and tool toggles rendered in the built Costs view; `renderToStaticMarkup` and API scoped snapshots also checked; tool limit blocks second `memory_list` with `scopeType: tool`, disabled `memory_get` limit is not enforced |
| `npx tsx tests/r552-gate-approve-all.test.ts` | PASS: resource-filtered approve-all count 1, audit count/filters, reject-after-approve 404, zero-match filter count 0, unfiltered approve-all clears rest, hidden-char diff labels ZWSP/RLO/TAG |
| `npx tsx tests/r552-audit-export.test.ts` | PASS: JSONL/CSV signatures valid, wrong key/tampered body mismatch, `from`/`to` filter, invalid filter 400, empty exports signed, retention stats, rejected unconfirmed prune, confirmed prune removes expired and audits |
| `npx tsx tests/r552-header-log-only.test.ts` | PASS: default 400 `-32020` `HEADER_MISMATCH`, log-only request 200 with warning containing both values and `(log-only: allowed)` |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` | PASS (0 errors) |
| `npx tsx scripts/i18n-build.mts --check` | pending re-check after final edits |
| `npm run i18n:gate`, `npm run security:scan`, chunk budgets | pending |
| Full `npm test` (108 commands) | pending |
| Root `verify:docs`, `check:facts`, `verify:generated`, `build-id`, `check:screenshots`, `build` | pending |
| CI on `main` | pending |

## UI browser note

Chromium headless shell was found in the local Playwright cache and launched
headlessly after `npm run build` produced the console client bundle. The test
opens `/?lang=en&view=costs`, signs in, and asserts live text from the group and
tool scope previews. In environments without Chromium or the built client the
test prints an explicit fallback line and relies on `renderToStaticMarkup` plus
the API assertions; this is not a silent skip.
