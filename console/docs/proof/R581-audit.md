# R581 proof: tool definition approval gate v2 and default per-key budget policy

Date: 2026-12-30. Base commit: `a8029424` (R580 proof final). Version unchanged: `0.1.76` (prepared, not published; no `npm publish`, no tag). Site build id: `0518cec1fe6db020`.

## R581-001: definition metadata in the approval gate

- `console/agent-env-mcp-server/src/lib/tool-description-guard.ts`: canonical metadata parts (`description`, `title`, `annotations`, `inputSchema`, `outputSchema`), `toolDefinitionMetadataHash` and `changedToolDefinitionFields`.
- `console/agent-env-mcp-server/src/store/tool-description-gate.ts`: flag `MCP_TOOL_GATE_METADATA` (`on`/`1`/`true`/`yes`; alias `AGENT_ENV_TOOL_DESCRIPTION_METADATA`), metadata hash for tools when on, `changedFields`/`metadataParts`/`descriptionHash` on approved and pending records, one-time legacy migration with `metadataMigrations` counter, and description-hash trust when the flag is off.
- `runtime.ts`: registration and every call pass the registered definition metadata; resources, prompts and skills keep description-only hashing.

## R581-002: default per-key budget policy

- `token-period-budget.ts`: `BUILTIN_DEFAULT_TOKEN_BUDGET` (day, 1000 calls, 1,000,000 tokens, USD 10, warning 80, enforce).
- `store/tokens.ts`: `getDefaultBudgetPolicy`, `setDefaultBudgetPolicy`, `resetDefaultBudgetPolicy` in `token-budget-policy.json`; `create` applies the policy unless `budget` is explicit or `useDefaultBudget: false`.
- Routes: `GET/PUT/DELETE /api/token-budgets/defaults` with config audit; `POST /api/tokens` accepts `useDefaultBudget` and returns the applied `budget`; `GET /api/token-budgets` and `keyCostLimits` expose the policy.
- Console: `TokenBudgetEditor` default policy panel (save/disable) and Costs view plumbing; 6 new keys in six languages (8,949 keys, 0 gaps).

## Tests and docs

- New: `console/tests/r581-gate-metadata.test.ts`, `console/tests/r581-default-budget-policy.test.ts`, both added to `console/scripts/test-plan.mjs` (shard 4).
- Updated: `console/tests/token-budget.test.ts` and `console/tests/config-audit.test.ts` (explicit `useDefaultBudget: false` for their unbudgeted fixtures; the default-budget behavior is covered by the new R581 suite).
- Existing gate suites re-run: `tool-description-gate.test.ts`, `r551-subject-gate.test.ts`, `r552-gate-approve-all.test.ts`, `console-views.test.ts` — PASS.
- Docs: `console/docs/tool-description-gate.md`, `console/docs/key-cost-limits.md`, `console/docs/research/round43-task-queue.md` (R582-R586), CHANGELOG, release note, docs index, readiness plan. Site key-count copy and structured data updated to 8,949.

## Local gates

- `console` `npm run typecheck`: **PASS**; root `npm run typecheck`: **PASS**.
- Full console plan (159 commands; `NGINX_BIN=/tmp/proxybins/usr/sbin/nginx CADDY_BIN=/tmp/proxybins/usr/bin/caddy`): **PASS**. The runner restarted in the middle of two local invocations; the plan was completed in segments on the same tree: steps 1-65 passed in `/tmp/r581-test2.log`; continuation passed steps 66-120 and 122-159 in `/tmp/r581-test-rest.log` and `/tmp/r581-test-rest2.log`; step 121 `tests/r555-budget-forecast-compare-alert.test.ts` failed once on the stale built client after moving the default-policy panel outside the key-budget section, then passed after rebuilding the console client; `r551-budget-editor` and `r552-budget-preview` re-passed on the rebuilt client. CI runs the whole plan in shards.
- Python skill-catalog tests: **129/129 OK**.
- `npm run i18n:gate`: **PASS**; `i18n-build --check`: **8,949 keys / 0 gaps** (six languages).
- `npm run security:scan`: **PASS** (high=0, 400 tools, surfacePin=match, surfaceManifest=match, poisoningWarnings=0).
- `verify:generated`: **PASS 22/22 artifacts fresh**; `agent-env-mcp-server` `npm run verify:docs`: **PASS**.
- `MCP_AIO_DIR=. npm run check:facts`: **PASS** (0.1.76, 400 tools in 53 groups, 88 suites, 20 hosts, 7 profiles); `npm run security:audit`: **PASS** (0 advisories); `node console/scripts/workflow-lint.mjs`: **PASS**.
- Console `npm run build` + `chunk-report --check-budget`: **PASS** (53/53 routes, overview 130,898 B); root `bun run build`: **PASS** (budgets and screenshot check verified).

## Commits, CI, deploy and live checks

- Functional commit `c1bb17afd383bfe9dc53a8b7748c74bc3aff69fb`: `feat(R581): add definition metadata gate, default key budget and R582-R586 queue`.
- Hero manifest and build-id commit `4715cfe2e0a7ca13af6321c2f83e90f057960236`: `chore(R581): record hero capture manifest and refresh site build id` (six localized hero captures recaptured from the R581 console, pixel-identical because the overview screen did not change; manifest updated to `c1bb17af`; site build id `53e9bece26661f76`).
- CI run `52851317915` on `c1bb17af`: failed only on the screenshot gate (hero manifest still named `3dbbf97a`, fixed by `4715cfe2`) and on documentation links to this proof file (it was not yet committed); no test failure in the changed gate or budget code.
- CI run `52853143775` on `4715cfe2`: at first poll the screenshot/root-site jobs were fixed; remaining failures were Documentation claims / Node 20, Node 22, Node 24 citing the same missing R581 proof file; the next proof commit adds the file.
- Security override commit `4ea3f2330b3c0408b4d74f38909f87e2c5c58502`: `fix(R581): override ws to 8.23.4 for the root audit and refresh build id`. A new high advisory GHSA-rx28-c24h-x234 (ws >=8.0.0 <8.23.2) appeared in the registry during CI; root `package.json` now has `"overrides": { "ws": "8.23.4" }`, `bun.lock` resolves ws 8.23.4, `bun install --frozen-lockfile` passes and `bun run security:audit` is 0 advisories. Build id refreshed to `0518cec1fe6db020`.
- Freebuff Sites production deploy (first): request `r581-deploy-20261230-01`, operation `4cc9e5e0-4abe-44c8-acde-8e5d6943b459`, state **succeeded**, created `2026-12-30T22:30:43.819Z`, completed `2026-12-30T22:30:47.266Z`; inspect reported `published: true`, URL `https://mcp-aio.freebuff.site`.
- Freebuff Sites production deploy (final after the ws override/build-id refresh): request `r581-deploy-20261230-02`, operation `be0fdb44-4af5-425f-a2f0-a44a45c2cf2f`, state **succeeded**, created `2026-12-30T22:57:22.405Z`, completed `2026-12-30T22:57:25.367Z`.
- Final live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`: **PASS** on build `0518cec1fe6db020`; live entry `/assets/index-Bv6QKfyW.js`; en/pl/de/es/fr/uk pages same id and localized meta/title; 6 modulepreload JS links, 30 preload/modulepreload assets HTTP 200 with correct content type; 3 latin-ext fonts and unicode-range rule verified; HTML cache headers and hashed asset cache headers verified.
