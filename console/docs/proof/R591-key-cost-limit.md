# R591 audit — per-key hard cost limit

Date: 2026-12-31. Status: delivered — local gates PASS, CI run `52995864878` PASS (34/34 jobs, attempt 1), production deploy succeeded, live check PASS. Functional commits `62860f25`, `9a1bf53b` and `79153eef`; hero `d412023c` + manifest refresh `c3150004` and `8774e8f7`.

## What changed

- **Server enforcement (R591-001)**: every `tools/call` checks the key budget (calls, tokens, USD) in the current policy period before execution. `enforce` mode blocks at 100% with HTTP 429, `Retry-After` and code `TOKEN_BUDGET_EXCEEDED`; the refusal message names the limiting dimension and values (`exceeded by calls limit (2 / 2 calls)`), states the renewal timestamp (`Limit renews at <ISO>`), keeps `was not run` and `hard cutoff at 100%`, and carries `_meta.tokenBudget`. Keys without a budget pass unchanged and other keys keep working.
- **Real metrics and once-per-call charging (R591-002)**: each tools/call request gets one `callId` passed to both success and error charge paths; `TokenBudgetStore` keeps a bounded `chargedCallIds` list and ignores a duplicate charge in the same period, so failed or partially measured calls consume the budget once. Usage uses measured trace tokens or the fallback estimate; renewal follows the UTC policy period start (`tokenBudgetWindow`) and does not depend on key creation date; the new period starts at zero and unblocks the key.
- **Costs and Access UI (R591-003)**: shared retro-terminal `KeyBudgetUsagePanel` renders per-key bars for tokens/USD/calls with limit, used/limit/percent, remaining amount, renewal date, warning threshold marker and state, plus recent rejections from config audit. Costs uses admin `/api/costs` token budgets and admin rejected audit rows; Access lazy-loads `/api/token-budgets` and rejected audit rows for admins, hides the panel without an error on 403; non-admin API calls return 403. 32 new keys `r591.budget.*` in six languages (9,082 keys total, 0 gaps) with Polish plural forms (`1 klucz`, `2 klucze`, `5 kluczy`) and NBSP typography.
- **Audit (R591-004)**: budget create/update/delete rows (`category: limit`, action `create`/`update`/`delete`) already carried actor, date and before/after policy; every hard-limit rejection now records `category: limit`, `action: rejected` with actor, timestamp, target token/scope, tool, limiting dimension, renewal time and resulting policy/snapshot, and appearances in the Costs/Access panel.
- **Tests (R591-005)**: new `console/tests/r591-key-cost-limit.test.ts` added to plan/shard 4 (169 commands total, 97 in shard 4) covers callId dedup/partial once, period-start renewal, hard block + readable message, unbudgeted and other key pass, failed-call once, budget change/rejection audit with author/date/policy, 403 for non-admin, admin panel rendering and hidden panel on 403, six languages and Polish plurals.

## Screenshots (real console, production build, phosphor theme, 1440x900 at dpr 2 = 2880x1800)

- `console/docs/proof/r591-cost-pl.png`: Polish Costs view with `> LIMITY KOSZTU KLUCZY`, `1 klucz z budżetem`, unlimited key (`BRAK BUDŻETU`), `r591-prod-agent` STOP with tokens/USD/calls bars, remaining amounts (`pozostało: 199 844`, `pozostało: $5.00`, `pozostało: 0`), warning threshold `80%`, renewal date `31.12.2026, 19:00:00`, and `ODRZUCENIA BUDŻETU` `1 odrzucenie` with `memory_list · limit: calls (2 / 2 calls)` and the resulting policy.
- `console/docs/proof/r591-cost-en.png`: English Costs view with `> KEY COST LIMITS`, `1 budgeted key`, `NO BUDGET`, `STOP`, three bars, remaining amount, warning threshold, renewal and `BUDGET REJECTIONS` `1 rejection` with the `memory_list` rejection and policy.
- `console/docs/proof/r591-cost-de.png`: German Costs view with `> KOSTENGRENZEN JE SCHLÜSSEL`, `1 Schlüssel mit Budget`, `KEIN BUDGET`, `STOP`, bars, warning threshold, renewal and `BUDGET-ABLEHNUNGEN` with the rejection and policy.

## Gates (run one at a time)

- `cd console && npx tsc --noEmit`: PASS.
- root `npx tsc --noEmit`: PASS.
- `cd console && npm run i18n:gate`: PASS — OK (143 UI files + server files, 110 allowlisted texts, 4 allowlisted paths).
- `cd console && npx tsx scripts/i18n-build.mts --check`: PASS — 9,082 keys, de/es/uk/fr 9,082/9,082, 0 gaps.
- `cd console && npx tsx scripts/verify-generated.mts`: PASS — 22/22 artifacts fresh (after hero refresh).
- `cd console && npm run security:scan`: PASS.
- `node console/scripts/workflow-lint.mjs`: PASS.
- `cd agent-env-mcp-server && npm run verify:docs`: PASS — every link, anchor and number matches (after this proof file exists).
- root `npm run check:facts`: PASS — 400 tools, 53 groups, 20 hosts, 88 suites, 7 profiles, version 0.1.76.
- root `npm run security:audit`: PASS — 0 advisories.
- `cd integrations/skill-catalog && .venv/bin/python -m unittest discover`: PASS — 129 tests OK.
- Focused suites: `r591-key-cost-limit.test.ts` PASS; `key-cost-limits.test.ts` PASS; `r551-budget-editor.test.ts` PASS; `r586-access-default-budget.test.ts` PASS; `self-improvement.test.ts` PASS (ALL 88 suites, including the unused-catalog-key scan).
- Console test plan (169 commands): shards 1–3 local PASS (23 + 26 + 23 commands; 158s, 87s, 124s). Local shard 4 first run failed `tests/self-improvement.test.ts` on 7 unused legacy `costs.tokenBudgets.*` keys after Costs switched to the shared panel; fixed in `9a1bf53b`, then `self-improvement.test.ts` (88 suites) and `tests/r591-key-cost-limit.test.ts` PASS. CI run `52995864878` passed Operator console suites 1/4–4/4 (all 169 commands, real Chromium in CI; browser-only sections of older suites skip locally because this VM lacks libglib).
- `cd console && npm run build`: PASS; `node scripts/chunk-report.mjs --check-budget`: PASS 53/53, default overview 130917 B of 333587 B (Access panel lazy-loaded to stay within route budget).
- root `bun run build`: PASS — site build, screenshots check and image budgets within limit.
- `node scripts/check-screenshots.mjs --check`: PASS — 6 localized screenshots match languages, disk SHA-256 hashes and console UI history (shots from `79153eef1250`, last console UI change `79153eef`).

## Commits, CI, deploy and live check

- Functional commits: `62860f25` — `feat(R591): enforce per-key hard cost limits with usage panels and rejection audit`; `9a1bf53b` — `fix(R591): keep legacy budget labels referenced in key cost panel` (fixes the unused-catalog-key gate caught by CI run `52993411729` on `a775adf6`); `79153eef` — `fix(R591): regenerate Polish locale split after budget tooltips` (fixes the stale-catalog gate caught by CI run `52995210259` on `e7dbf130`).
- Hero refresh commits: `d412023c` — `fix(R591): refresh console overview hero screenshots` (six 2880x1800 PNGs, new manifest hashes/bytes); `c3150004` — `fix(R591): refresh hero manifest after panel fix`; `8774e8f7` — `fix(R591): refresh hero manifest after locale split` (manifest commit reference and build id `7079b2398ef8538d`).
- CI: success — GitHub Actions run `52995864878` on `42822725` (attempt 1) passed 34/34 jobs: Operator console suites 1/4–4/4, Real Chromium, Docker, Node 20/22/24, packed tarball, root site and console container image; 0 failures, 0 cancelled. Earlier attempts on `a775adf6` (run `52993411729`) and `e7dbf130` (run `52995210259`) failed console shard gates; root causes were fixed in `9a1bf53b` and `79153eef`. Site version workflow run `52995864911` on `42822725`: success.
- Production deploy: succeeded — requestId `r591-cost-limit-deploy-20261231-01`, operation `694c2878-186c-4aae-9eb8-67d97c45e8ee`, completed 2026-12-31T16:16:40.155Z; site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63` production published=true, deployed_at 2026-12-31T16:16:40.134Z, URL https://mcp-aio.freebuff.site.
- Live check: PASS — `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live` reported expected/live build `7079b2398ef8538d` matching main `42822725e46decc4fd849aedc4f22fab3aafc5f4`, entry asset `/assets/index-jF6C4omS.js`, 3 latin-ext fonts and CSS unicode-range rules, 6 modulepreloads, 30 preload assets and cache headers verified. All six language pages `?lang=en/pl/de/es/fr/uk` returned HTTP 200 with matching `<html lang>`, build id `7079b2398ef8538d`, localized title and meta description (pl/de/es/fr/uk differ from English). Live assets verified R588 (`contentLanguage`, `acceptLanguage`), R589 (`tool-description-gate`, `TOOL_DESCRIPTION_APPROVAL_REQUIRED`) and R591 (`token-budgets`, `config-audit`) strings.
