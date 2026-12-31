# R588 audit — SEP-2792 localized tool, prompt and resource titles and descriptions

**Date:** 2026-12-31
**Baseline:** `main` after R586 `8afffbb` and parallel R587 `5eaed93b` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool, route, store or dependency).
**Status:** final proof; CI, deploy and live check are recorded below.

## Delivered

1. **Server negotiation (`lib/tool-language.ts`, `runtime.ts`, `config.ts`)**:
   - `params._meta["io.modelcontextprotocol/acceptLanguage"]` canonical, HTTP `Accept-Language` fallback, then `en`; six languages `en`, `pl`, `de`, `es`, `fr`, `uk`; unknown/no match -> `en` with the existing warning log.
   - Results carry `_meta["io.modelcontextprotocol/contentLanguage"]`; `/mcp` responses carry `Content-Language` and `Vary: Accept-Language`. `MCP_USER_LANGUAGE` now defaults to on by owner approval (`off` keeps old behavior).
   - `installLocalizedListings` wraps `tools/list`, `prompts/list`, `resources/list`, `resources/templates/list`, `prompts/get`, `resources/read` after deterministic listings and before `tools/list` tracing. Only `title` and `description` change; names, URIs, argument names, schema keys, enums, annotations and icons stay untouched.
2. **Six-language catalogue (`lib/tool-language-catalog.json`)**:
   - 399 tools, 5 prompts (including argument descriptions), 41 resources, 8 resource templates; 914 source strings, 5,484 translated values, 0 gaps across six languages. Shared user-language/product-i18n texts reused; missing tool/prompt/resource texts filled briefly. Copied into `dist-server` by `build-server.mts`.
3. **Console preview (`components/ToolLanguagePreviewPanel.tsx`, `views/AccessSecretsView.tsx`, route `GET /api/tool-language`)**:
   - Access view panel shows detected browser language (`navigator.language`), six-language tool-description select, four sample tools and JSON agent view (`name`, `title`, `description`, `_meta.contentLanguage`); compact retro-terminal styling. Eight new keys in six languages (9,037 keys total after merging R587's 9,029, 0 gaps). The panel validates the API shape before rendering counts, so a mocked or malformed response shows the localized error instead of crashing the Access view.
4. **Tests (`tests/r588-tool-language.test.ts`, updated `tests/user-language-http.test.ts`, plan 167 commands)**:
   - Completeness of the catalogue (399/5/41/8, every field in every language); default-on server boot; `acceptLanguage: pl, en;q=0.9` -> Polish `title`/`description` + `contentLanguage: pl`; unknown language `xx-YY` -> English + `contentLanguage: en`; prompts/resources/templates localized with unchanged names/URIs/args; identical schemas across languages; `Accept-Language` header fallback.
5. **Docs**: refreshed `console/CHANGELOG.md` (R588 above R586, R587 entry preserved), `console/docs/user-language.md`, `console/docs/README.md`, `console/docs/release-notes-0.1.76.md`, `console/docs/research/round43-task-queue.md` (queue R589-R591) and `docs/architecture/SPEC-2027-03-30-READINESS.md`.

## Screenshots (real production console server on the chat preview origin, Chromium 750 px panel)

- `console/docs/proof/r588-tool-language-pl.png`: Polish console, `pl · Polski`, `memory_set` preview with Polish title/description and `contentLanguage: pl`; detected browser language `en-US`; counts `399 narzędzi · 5 promptów · 41 zasobów · 8 szablonów`.
- `console/docs/proof/r588-tool-language-en.png`: English console, `en · English`, English title/description and `contentLanguage: en`.
- `console/docs/proof/r588-tool-language-de.png`: German console, `de · Deutsch`, German title/description and `contentLanguage: de`.

## Local gates (run 2026-12-31 on the merged tree)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Console build + `chunk-report.mjs --check-budget`: PASS (53/53 routes; default overview 130,887 B, budget 333,587 B; baseline 317,702 B + 5%).
- `i18n-build --check`: PASS (9,037 keys: 2,808 hand-written, 6,229 extracted; de/es/uk/fr 9,037/9,037, 0 gaps; PL split core 530, 51 view chunks, rest 378); `i18n:gate`: PASS (141 UI files + server files, 110 allowlisted texts, 4 allowlisted paths).
- `security:scan`: PASS (high=0, medium=130, files=546, sourceLines=253,746, packages=391, poisoningTools=399, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh, 7.6s; site build id `02e2b5ae3c5019c7`, hero manifest shot commit `fd30b8580762`); `verify:docs`: PASS (29 files); `check:facts`: PASS (0.1.76, 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles); `security:audit`: PASS (0 advisories); workflow lint: PASS.
- Python tests (`integrations/skill-catalog/.venv`, `python -m unittest discover`): PASS (129 tests, 14.7s).
- Console test plan (167 commands after merging R587+R588 tests): shard 1 passed (23 commands, 239s), shard 2 passed (26 commands, 87s after the structured-data refresh), shard 3 passed (23 commands, 225s), shard 4 passed (95 commands, 438s after removing the unusable downloaded Chromium cache). All 167 commands passed; focused reruns of `tests/r586-access-default-budget.test.ts`, `tests/r588-tool-language.test.ts`, `tests/r552-budget-preview.test.ts`, `tests/site-structured-data.test.ts` and `tests/test-plan.test.ts` passed.
- Root `bun run build`: PASS (UK gallery start 80 kB of 150 kB, PL 79.2 kB of 150 kB, theme switch max 76.4 kB of 250 kB, lazy set 66 files 1,721.7 kB of 1,800 kB; within budget).
- `check-proof-freshness.mjs`: this proof is committed at/after the newest functional commit `42100980` and records CI and deploy results.

## Commits, push, deploy, live check and CI

- Functional commit on `main`: `098046e7` (`feat(R588): SEP-2792 localized tool, prompt and resource descriptions`, rebased on `5eaed93b` with R587 entries preserved in CHANGELOG, README, release notes, queue and SPEC).
- Follow-up commits on `main`: `92140fc2` and `b425816f` (`fix(R588): refresh console overview hero screenshots`; six 2880x1800 phosphor shots recaptured from the merged console, manifest records `fd30b858`), `fd30b858` (`fix(R588): guard the tool language preview against malformed responses`), `42100980` (`fix(R588): refresh site structured data for 9,037 translation keys`, final build id `02e2b5ae3c5019c7`). Push `5eaed93b..42100980` to `main` without force; version stays 0.1.76.
- CI: run `52981674410` on `42100980` completed 34 of 35 jobs success; `Operator console suites (4/4)` was cancelled on the first attempt and the retry was blocked by the first-attempt gate. All other CI jobs passed, including `Console chunk budget`, `Root site`, `Root site browser E2E`, `Operator console (typecheck and gates)`, `Operator console suites (1/4..3/4)`, `Documentation claims`, `Dependency and surface scan` and `Packed tarball`. The `CI` workflow on this proof commit is a clean first-attempt run.
- Separate `Site version` workflow `52981674164` on `42100980` passed all jobs except `Proof freshness and live build`, which failed only because the functional proof still said Pending; this proof commit updates it.
- Deploy: production deploy succeeded on `https://mcp-aio.freebuff.site` (request `r588-deploy-20261231-02`, operation `8f41c470-a16a-41dd-bb70-8f0032e9b509`, build id `02e2b5ae3c5019c7`).
- Live check (`SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`): PASS with expected/live build `02e2b5ae3c5019c7` and entry asset `/assets/index-BEesBO4F.js`; all six language pages report the same build id (`en=pl=de=es=fr=uk=02e2b5ae3c5019c7`), three latin-ext fonts and CSS unicode-range rules verified, preload font 200, 6 modulepreloads and 30 preload assets verified, cache headers verified, localized meta titles present for en/pl/de/es/fr/uk.
- Version stays 0.1.76; no `npm publish`, no tag, no workflow change. Push to `main` without force.
