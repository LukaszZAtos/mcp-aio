# R588 audit — SEP-2792 localized tool, prompt and resource titles and descriptions

**Date:** 2026-12-31
**Baseline:** `main` after R586 `8afffbb` and parallel R587 `5eaed93b` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool, route, store or dependency).
**Status:** proof placeholder; functional commit, CI, deploy and live check are appended in the proof commit.

## Delivered

1. **Server negotiation (`lib/tool-language.ts`, `runtime.ts`, `config.ts`)**:
   - `params._meta["io.modelcontextprotocol/acceptLanguage"]` canonical, HTTP `Accept-Language` fallback, then `en`; six languages `en`, `pl`, `de`, `es`, `fr`, `uk`; unknown/no match -> `en` with the existing warning log.
   - Results carry `_meta["io.modelcontextprotocol/contentLanguage"]`; `/mcp` responses carry `Content-Language` and `Vary: Accept-Language`. `MCP_USER_LANGUAGE` now defaults to on by owner approval (`off` keeps old behavior).
   - `installLocalizedListings` wraps `tools/list`, `prompts/list`, `resources/list`, `resources/templates/list`, `prompts/get`, `resources/read` after deterministic listings and before `tools/list` tracing. Only `title` and `description` change; names, URIs, argument names, schema keys, enums, annotations and icons stay untouched.
2. **Six-language catalogue (`lib/tool-language-catalog.json`)**:
   - 399 tools, 5 prompts (including argument descriptions), 41 resources, 8 resource templates; 914 source strings, 5,484 translated values, 0 gaps across six languages. Shared user-language/product-i18n texts reused; missing tool/prompt/resource texts filled briefly. Copied into `dist-server` by `build-server.mts`.
3. **Console preview (`components/ToolLanguagePreviewPanel.tsx`, `views/AccessSecretsView.tsx`, route `GET /api/tool-language`)**:
   - Access view panel shows detected browser language (`navigator.language`), six-language tool-description select, four sample tools and JSON agent view (`name`, `title`, `description`, `_meta.contentLanguage`); compact retro-terminal styling. Eight new keys in six languages (9,037 keys total after merging R587's 9,029, 0 gaps).
4. **Tests (`tests/r588-tool-language.test.ts`, updated `tests/user-language-http.test.ts`, plan 167 commands)**:
   - Completeness of the upload (399/5/41/8, every field in every language); default-on server boot; `acceptLanguage: pl, en;q=0.9` -> Polish `title`/`description` + `contentLanguage: pl`; unknown language `xx-YY` -> English + `contentLanguage: en`; prompts/resources/templates localized with unchanged names/URIs/args; identical schemas across languages; `Accept-Language` header fallback.
5. **Docs**: refreshed `console/CHANGELOG.md` (R588 above R586), `console/docs/user-language.md`, `console/docs/README.md`, `console/docs/release-notes-0.1.76.md`, `console/docs/research/round43-task-queue.md` (queue R589-R591) and `docs/architecture/SPEC-2027-03-30-READINESS.md`.

## Screenshots (real production console server on the chat preview origin, Chromium 750 px panel)

- `console/docs/proof/r588-tool-language-pl.png`: Polish console, `pl · Polski`, `memory_set` preview with Polish title/description and `contentLanguage: pl`; detected browser language `en-US`; counts `399 narzędzi · 5 promptów · 41 zasobów · 8 szablonów`.
- `console/docs/proof/r588-tool-language-en.png`: English console, `en · English`, English title/description and `contentLanguage: en`.
- `console/docs/proof/r588-tool-language-de.png`: German console, `de · Deutsch`, German title/description and `contentLanguage: de`.

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Console build + `chunk-report --check-budget`: PASS (53/53 routes; default overview 130,888 B, budget 333,587 B).
- `i18n-build --check`: PASS (9,037 keys, 0 gaps); `i18n:gate`: PASS.
- `security:scan`: PASS (high=0, medium=130, files=546, sourceLines=253,744, packages=391, poisoningTools=399, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh).
- `verify:docs`: PASS after this proof exists; `check:facts`: PASS (0.1.76, 399 tools in 53 groups, 88 suites, 7 profiles); `security:audit`: PASS (0 advisories); workflow lint: PASS.
- Python tests (`integrations/skill-catalog/.venv`, `python -m unittest discover`): PASS (129 tests, 14.7s).
- Console test plan (167 commands after merging R587+R588 tests): PENDING rerun on the merged tree.
- Root `bun run build`: PASS (image/JS budgets within budget, 37 page image files, 396 lazy gallery images).

## Commits, push, deploy, live check and CI

PENDING — appended after functional commit, CI, deploy and live check.
