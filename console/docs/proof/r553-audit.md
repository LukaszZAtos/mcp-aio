# R553 audit proof

Round R553 on `main` after R552 (`1ce78fa8`), version stays 0.1.75.

## Scope

1. Budget scope history: sample series for group/model/tool/base counters,
   sparkline in Costs view, one scope threshold alert per period with scope,
   percent and limit in the log; no new route.
2. Description gate: approve-all preview modal with old/new diff and reviewed
   checkbox; unapprove endpoint restores the block and writes config audit;
   unknown unapprove is rejected without audit.
3. Config audit: HMAC key rotation with `keyId` header, old key accepted for
   verification during transition, signing-key metadata and verify endpoint,
   plus signed XLSX export beside CSV/JSONL without heavy dependencies.
4. Headers: console settings panel for `error`/`log-only` persisted mode,
   validation, clear error and config audit per change; default stays `error`.

## Changed files

- `agent-env-mcp-server/src/store/token-budgets.ts`: bounded sample series in
  counters, sample interval env, `readSamples`.
- `agent-env-mcp-server/src/runtime.ts`: scope alert log helper once per
  threshold per period (warning/exceeded and preflight claim), `UnifiedStores`
  runtime settings wiring.
- `server.ts`: `samples` in existing budget rows and scoped snapshots; unapprove
  route and audit; audit keyring/signing/verify/metadata routes; signed XLSX
  export; persisted header mismatch mode and GET/PUT config routes.
- `agent-env-mcp-server/src/store/tool-description-gate.ts`: `unapprove`, updated
  pending kind decision, `unapproved` alert.
- `agent-env-mcp-server/src/lib/config-audit-signing.ts`: keyring env parsing,
  active signing, verify with old-key transition and expiry errors.
- `agent-env-mcp-server/src/store/runtime-settings.ts`: persisted header mode.
- `src/components/ScopeUsageSparkline.tsx`, `TokenBudgetEditor.tsx`,
  `CostsView.tsx`: SVG sparkline and sample data.
- `src/components/ConfigAuditPanel.tsx`: approve-all preview modal, reviewed
  checkbox gating confirm.
- `src/components/HeaderMismatchSettingsPanel.tsx`, `ApprovalsPoliciesView.tsx`:
  lazy header mismatch settings panel.
- i18n: `scripts/i18n-base.json`,
  `scripts/i18n-{de,es,fr,uk}/part-r553-sparkline-gate-headers.json`, generated
  locales; R553 release note in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`.
- Tests: `tests/r553-budget-history-alerts.test.ts`,
  `tests/r553-gate-unapprove-preview.test.ts`,
  `tests/r553-audit-rotation-xlsx.test.ts`,
  `tests/r553-headers-panel.test.ts`; plan updated to 112 commands.
- Docs: `key-cost-limits.md`, `tool-description-gate.md`, `config-audit.md`,
  `mcp-headers.md`, `docs/README.md`, `CHANGELOG.md`.

## Regression evidence

| Check | Result |
| --- | --- |
| `npx tsx tests/r553-budget-history-alerts.test.ts` | PASS: 3-point sample series (calls/tokens), sparkline markup with 3 bars and 75%, one scope alert log at 50% with `scope=group:memory`, `pct=50`, `limit=4`, no alert below threshold and no repeat at 75%, samples exposed by existing budget route |
| `npx tsx tests/r553-gate-unapprove-preview.test.ts` | PASS: unapprove blocks with `TOOL_DESCRIPTION_APPROVAL_REQUIRED`, audit before/after, unknown unapprove 404 without audit, re-approve unblocks, approve-all preview modal in Chromium kept confirm disabled until reviewed checkbox then approved and audited |
| `npx tsx tests/r553-audit-rotation-xlsx.test.ts` | PASS: active key signature plus `X-Config-Audit-Signature-Key-Id`, verify endpoint accepts active key, accepts old key during transition (`usedOldKey/acceptedOldKey`), rejects bad keyId and bad signature, old key expired after deadline; XLSX is signed valid ZIP workbook opened with Python `zipfile` containing the fixture row |
| `npx tsx tests/r553-headers-panel.test.ts` | PASS: default error 400, validation 400 `invalid-header-mismatch-mode` with readable message, persisted log-only passes mismatch, back to error restores 400, audit rows before/after, Chromium panel switch error<->log-only persists through API |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` | pending final re-check |
| `npx tsx scripts/i18n-build.mts --check` | pending |
| `npm run i18n:gate`, `npm run security:scan`, chunk budgets | pending |
| Full `npm test` (112 commands) | pending |
| Root `verify:docs`, `check:facts`, `verify:generated`, `build-id`, `check:screenshots`, `build` | pending |
| CI on `main` | pending |

## UI browser note

Chromium headless shell was available locally and both new panels were tested
in a real headless browser against the built console client: the approve-all
preview modal (Approvals view) and the header mismatch settings panel (switch
error <-> log-only). Without Chromium or the built client the tests print an
explicit fallback line and check panel markup/API instead; this is not a silent
skip.
