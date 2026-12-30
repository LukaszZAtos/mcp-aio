# R575 proof: repo-wide bug hunt, deterministic security job, unified site version and strict inputs/cache bounds

Date: 2026-12-30. Base commit: `9b5a42fa` (R574 proof final). Version unchanged: `0.1.75` (no release, publish or tag). Site build id: `efea8d543c53a630`.

## R575-001: `Dependency and surface scan` job made deterministic

CI history and job logs show the job was red in earlier runs (including the `08111b2d` era and recent Dec 26-27 runs) for two separate reasons:

- old scan reports included volatile live source line counts/evidence for every scanned server file, so a source-only commit left `dependency-scan.md` stale (`08111b2d` changed `rag.ts` without refreshing it); the report now keeps stable review evidence and is reproducible;
- the job also ran `npm run verify:generated`, which failed on unrelated `site-screenshots` and `site-build-id` artifacts whenever a prior root/UI change had not refreshed them.

R575 removes the `verify:generated` step from the `security-scan` job. The job runs `npm run security:scan`, checks the committed scan report with `git diff --exit-code -- docs/proof-security/dependency-scan.md`, and keeps the existing PR-only upstream probe. Generated site artifacts remain covered by Root site/build gates and their dedicated checks. `tests/r575-regressions.test.ts` pins the job scope.

## R575-002: root site version unified

Root site `package.json` declared `0.1.0` while `console/package.json`, `src/facts.ts` and `src/product.ts` are `0.1.75`. Root `package.json` is now `0.1.75` without a version bump. `scripts/check-facts.mjs` reads the root package and prints/fails `site pkg root=<v> repo=<v>`; `tests/site-structured-data.test.ts` asserts root and console package versions match.

## R575-003: skill-catalog Python input hardening

`integrations/skill-catalog/catalog.py`:

- `valid_ref` now requires an ASCII alphanumeric start, rejects `..`, `//`, trailing `/`, `.lock` and `@{`;
- `download` validates its limit and accepts only HTTPS `api.github.com` / `raw.githubusercontent.com` URLs with no credentials, port or fragment (`file://`, other hosts and plain HTTP are rejected);
- `skill_from_url` catches malformed URLs with `ValueError` and rejects fragments, credentials, explicit ports and non-printable/overlong URLs.

`integrations/skill-catalog/eval_harness.py`:

- `make_live_client` validates the endpoint URL (HTTPS, or HTTP only for loopback; no credentials/query/fragment; length cap), requires an API key and model name, and reads at most 4 MiB of model response;
- `_validate_skill_path` rejects `:` and control characters and caps path length; `load_skill_file` rejects files over 2 MiB. `guidance.py` now returns an empty ledger when the configured home does not exist and creates a private home on the first update (instead of raising `FileNotFoundError`).

Python regression tests were added to `test_catalog.py` and `test_eval_harness.py`; the full Python suite passes **129/129** tests with `requirements.lock`.

## R575-004: bounded in-process caches

- `agent-env-mcp-server/src/tools/tool-search.ts`: fuzzy cache clears at 4096 entries.
- `agent-env-mcp-server/src/lib/regex-safety.ts`: atom probe cache clears at 1024 entries.
- `agent-env-mcp-server/src/lib/docs-lookup.ts`: docs cache evicts expired entries and oldest entries at 256.
- `agent-env-mcp-server/src/lib/package-verify.ts`: package/OSV cache evicts expired and oldest entries at 1024.
- `agent-env-mcp-server/src/lib/capabilities.ts`: category cache clears at 1024 entries.
- `agent-env-mcp-server/src/irreversible/mrtr.ts`: key and codec caches clear at 64 homes.

`tests/r575-regressions.test.ts` checks every bound.

## R575-005: proof scripts, site checks and path/cache fixes

- `console/scripts/check-proof-freshness.mjs`: `integrations`, `console/package.json` and root `package.json` are functional paths, so a skill-catalog or manifest change requires a fresh proof. `tests/r573-proof-freshness.test.ts` proves an `integrations` commit makes the old proof fail.
- `scripts/responsive-images.mjs`: cleanup compares against the exact set of expected `webp`/`avif` files, removing stale widths and languages instead of keeping any file that starts with a known base. `tests/r575-regressions.test.ts` runs the script on a fixture and proves stale files are deleted.
- `scripts/check-site-build.mjs`: HTML cache validation rejects `s-maxage > 300`; `tests/r571-site-check.test.ts` adds the bad-shared-cache fixture.
- `console/src/server/task-observability-helpers.ts`: tools snapshot path uses `consoleRoot()` instead of `process.cwd()`.
- Secret scan: `security:scan` reports `high=0`, `surfacePin=match`, `surfaceManifest=match`; manual review of tracked files and recent commits found only synthetic test fixtures (`support-cli.test.mjs`, smoke tests, redaction tests), no real token or private key.

## Gates and tests

- Local results: console `tsc --noEmit` 0; root `typecheck` 0; full test plan **157/157** PASS; `i18n:gate` OK; `i18n-build --check` 8899 keys/0 gaps; `security:scan` high=0/surfacePin=match/surfaceManifest=match; `check:facts` 0.1.75/398 tools (`MCP_AIO_DIR=.`); `verify:docs` PASS; `verify:generated` 22/22 fresh; `context-cost-check --check` 116 USD figures; root build PASS; `check:screenshots` PASS; console build + `chunk-report --check-budget` 53/53 PASS; `build:server` PASS (eager 20,256 B); `workflow-lint.mjs` PASS; Python skill-catalog tests **129/129** PASS.
- Local: console `tsc --noEmit` 0, root `typecheck` 0, full test plan **157/157** commands, `i18n:gate`, `i18n-build --check`, `security:scan`, `check:facts` (`MCP_AIO_DIR=.`), `verify:docs`, `verify:generated`, `context-cost-check --check`, root build, `check:screenshots`, console build + `chunk-report --check-budget`, `build:server`, workflow lint, Python skill-catalog tests 129/129.
- Budgets: `call-health` 139,270 B <= 139,799 B; `reflections` 144,823 B <= 150,363 B; eager graph 20,256 B < 2.2 MB. No budget limit was raised.

## Commits

- `c0381987` `feat(R575): harden repo checks, inputs and caches, fix root site version and security-scan job scope` (code commit `c0381987197bb22c81ca9853b8b5dc579ac13d0b`).
- Final `docs(R575)` proof commit records the CI run, gate, deploy and live checks below.

## CI and deploy

- Final code commit: `c0381987197bb22c81ca9853b8b5dc579ac13d0b`.
- CI run `52679472565`: **success, 34/34 jobs green**, including `Dependency and surface scan` **success**, `Root site` **success**, all four `Operator console suites` shards **success** and `Workflow lint` **success**.
- Skill catalog adapter workflow `52679472477`: **success** (Python 129-test suite in the workflow environment).
- Startup/memory gate push run `52679472299`: **success**, 8/8 tool-latency thresholds passed with unchanged data-derived limits (including `environmentP95Ms=49.71` vs limit `305 ms`); history report `TOOL_GROUP_LATENCY_HISTORY runs=4 stored=4 maxEntries=50 windowSpikes=34 windowRetries=33 lastRun=52679472299`.
- Site version push run `52679472373`: Deploy production site **success** and Page against the repository **success**; its Proof freshness job failed only because the initial proof had CI/deploy result placeholders. The final `docs(R575)` proof commit records the results below, so the next Site version run passes Proof freshness and live build.
- Freebuff Sites production deploy: operating request `r575-production-20261230-01`, operation `03204a72-6ce0-4850-8422-62ffad2f9d38`, state **succeeded**, created `2026-12-30T04:31:26.888Z`, completed `2026-12-30T04:31:31.000Z`, `replaceChat` `cd509e79-23b1-47eb-bbe6-60baf55afb75`.
- Live check six languages: **PASS** for build id `efea8d543c53a630`, entry `/assets/index-DNBbZkti.js`; en/pl/de/es/fr/uk pages same id, matching `<html lang>`, localized meta, preload font `/fonts/jost-latin.woff2` 26,576 B `font/woff2`, 6 modulepreload JS links `text/javascript`, 30 preload/modulepreload assets verified, HTML `max-age=0/no-cache` and hashed `/assets` `immutable` long max-age; 3 latin-ext fonts and `unicode-range U+100-2BA` rules verified.
