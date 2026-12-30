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

- Local: console `tsc --noEmit` 0, root `typecheck` 0, full test plan **157/157** commands, `i18n:gate`, `i18n-build --check`, `security:scan`, `check:facts` (`MCP_AIO_DIR=.`), `verify:docs`, `verify:generated`, `context-cost-check --check`, root build, `check:screenshots`, console build + `chunk-report --check-budget`, `build:server`, workflow lint, Python skill-catalog tests 129/129.
- Budgets: `call-health` <= 139,799 B; `reflections` <= 150,363 B; eager graph < 2.2 MB. No budget limit was raised.

## Commits

- `COMMIT_PLACEHOLDER`.

## CI and deploy

- Final code commit: `COMMIT_PLACEHOLDER_FULL`.
- CI run: `CI_PLACEHOLDER`; startup/memory gate: `GATE_PLACEHOLDER`.
- Site version: `SITE_VERSION_PLACEHOLDER`.
- Production deploy: `DEPLOY_PLACEHOLDER`; live check: `LIVE_PLACEHOLDER`.
