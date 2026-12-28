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
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` | PASS (0 errors, console and root) |
| `npx tsx scripts/i18n-build.mts --check` | PASS: 8674 keys, 0 gaps |
| `npm run i18n:gate` | PASS: 133 UI files + server files, 109 allowlisted texts |
| `npm run security:scan` | PASS: high=0, surface pin and manifest match |
| `node scripts/chunk-report.mjs --check-budget` | PASS: 53/53 route budgets, default route 130889 B / 333587 B |
| Full `npm test` | PASS: `console shard passed: 112 command(s) in 616s`; both R553 browser lines ran in Chromium inside the full run |
| `npm run verify:generated` (console) | PASS: 22/22 artifacts fresh |
| `node scripts/verify-docs.mjs` | PASS: all links, anchors and numbers match |
| `npm run check:facts` | PASS: 0.1.75, 397 tools in 53 groups, 20 hosts, 88 suites, 7 profiles |
| `node scripts/build-id.mjs --check` | PASS: `12d9cd71cc490211` matches `src/build-id.ts` |
| `npm run check:screenshots` | PASS: 6 localized screenshots match page languages, disk hashes and console UI history (`280b4fd913db`) |
| `npm run build` (root) | PASS: page and gallery budgets within limits |
| CI on `main` | pushed; result reported in the round summary |

## Commits

- `543958bb` feat(console): R553 features, docs, changelog, release notes in six
  languages, tests and plan (112 commands).
- `2ad1a2d9` chore(site): hero screenshots and build id for R553.
- `280b4fd9` fix(console): use theme surface token for the preview modal backdrop.
- `78ede86d` chore(site): hero screenshots and build id after the modal fix.
- `90bc5d16` fix(console): require operator role for config audit verification route.

## UI browser note

Chromium headless shell was available locally and both new panels were tested
in a real headless browser against the built console client: the approve-all
preview modal (Approvals view) and the header mismatch settings panel (switch
error <-> log-only). Without Chromium or the built client the tests print an
explicit fallback line and check panel markup/API instead; this is not a silent
skip.
