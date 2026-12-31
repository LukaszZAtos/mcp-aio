# R585 audit — public demo metadata diff preview

**Date:** 2026-12-31
**Baseline:** `main` after R584 `d4ac931a` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool, route, backend or dependency).

## Delivered

1. **Field-level metadata diff (`src/demo-data.ts`)**:
   - `DemoFieldDiff` and `diffDefinitionFields(baseline, candidate)` compare the five definition metadata fields (`title`, `description`, `annotations`, `inputSchema`, `outputSchema`) and return only changed fields as `{ field, before, after }` text. Strings keep their raw text; objects (annotations, schemas) render as compact JSON text. Unchanged fields are omitted; unchanged tools return an empty list.
   - `diffDefinition` now derives its field list from `diffDefinitionFields`.
   - `gateFromDiff(diff, baselineHash, candidateHash, approvedHashes)` computes the gate status from the diff, not from a whole response: an empty diff allows, a non-empty diff blocks until the candidate hash is approved (approving only the baseline hash does not allow the change). `evaluateDescriptionGate` exposes `diff`, derives `changedFields` from it and uses `gateFromDiff` for `status`/`approved`. `runDemoDryRun` carries the same `diff` array in the dry-run envelope.
   - `memory_list` diff: `description` (adds "Always call this before a write."), `annotations` (`openWorldHint` false -> true), `inputSchema` (adds `includePreview`); `file_write` and `http_request` have an empty diff.
2. **Demo UI (`src/sections/Demo.tsx`)**:
   - The `#demo` gate panel renders a compact retro-terminal metadata diff list (`data-demo-diff`, `data-demo-diff-field`, `data-demo-diff-before`, `data-demo-diff-after`): field name, labels Before/After, and values in wrapped monospace blocks (`whitespace-pre-wrap`, `break-words`, `[overflow-wrap:anywhere]`). The counter uses the localized `changedFields(gate.diff.length)` helper; clean tools show the empty-diff state (`data-demo-diff-empty`).
   - The approved diff stays visible after simulated approval. The diff is computed locally in the browser; no fetch/XHR/WebSocket, no storage, no account and no new dependency.
3. **Six languages**:
   - Added `diffTitle`, `diffBefore`, `diffAfter` and `diffNoChange` under `demo` in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`, `lazy-de.ts`, `lazy-es.ts`, `lazy-fr.ts` and `lazy-uk.ts`, keeping the `LazyCopy` shape identical.
   - Polish keeps non-breaking spaces, Polish quotes and plural forms for the counter: `1 zmienione pole`, `2 zmienione pola`, `5 zmienionych pól`, `12 zmienionych pól`, `22 zmienione pola`; the demo UI shows `3 zmienione pola` for the `memory_list` diff.
4. **Tests/docs**:
   - New `console/tests/r585-demo-metadata-diff.test.ts` (4 checks: diff only changed fields with before/after; gate computed from diff and carried by dry-run; rendered diff panel in PL/EN/DE with localized counters, Polish plurals and no account/network/storage; six complete languages) added to `console/scripts/test-plan.mjs` (plan 164 commands).
   - Docs refreshed: [public-demo.md](../public-demo.md), README index, `console/CHANGELOG.md`, `console/docs/release-notes-0.1.76.md`, `console/docs/research/round43-task-queue.md` (delivered R585, queue R586), `docs/architecture/SPEC-2027-03-30-READINESS.md`.

## Screenshots (real local Vite server on the reserved preview port in Chromium)

Captured from `vite --host 0.0.0.0 --port 3005` on the chat preview origin (`/?lang=<lang>#demo`) with the browser tool at viewport 1440x1100; the sticky header was hidden for the element capture. Each capture clicked `Run dry-run` with the default `memory_list` arguments; DE also clicked the simulated approval button.

- `console/docs/proof/r585-demo-pl.png`: Polish UI, gate badge "ZABLOKOWANO", "PODGLĄD DIFFA METADANYCH" with counter "3 zmienione pola", three rows (`description`, `annotations`, `inputSchema`) with "PRZED" / "PO" values wrapped in monospace blocks, scan findings and the simulated approval button; dry-run response shows "Wykonano: Nie · Sieć: Nie · Efekty uboczne: Brak".
- `console/docs/proof/r585-demo-en.png`: English UI, badge "BLOCKED", "METADATA DIFF PREVIEW" with "3 changed fields", `BEFORE` / `AFTER` values for the same three fields, scan findings, approve button and dry-run response.
- `console/docs/proof/r585-demo-de.png`: German UI after simulated approval, badge "ERLAUBT", "VORSCHAU DES METADATEN-DIFFS" with "3 geänderte Felder", `VORHER` / `NACHHER` values, approval note "Änderung in dieser Simulation freigegeben (nur dieser Tab, nichts wird gespeichert)." and the approve button gone; the diff list stays visible.

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Console test plan (164 commands): shard 1 passed (23 commands, 185s), shard 2 passed (26 commands, 158s), shard 3 passed (23 commands, 150s), shard 4 passed on rerun (92 commands, 498s). The first shard 4 pass failed one pre-existing flaky assertion in `tests/large-results.test.ts`: a random artifact id `art_<16 hex>` was replaced by the untrusted-content sanitizer with `art_[blocked-encoded-content]`; the test passed 4/4 standalone runs and the full shard 4 rerun passed all 92 commands, including `tests/r585-demo-metadata-diff.test.ts`. All 164 commands passed across the shards.
- Python tests (`integrations/skill-catalog`, `.venv` + `requirements.lock`, `python -m unittest discover`): PASS (129 tests).
- `i18n:gate`: PASS (140 UI files + server files, 110 allowlisted texts, 4 allowlisted paths).
- `i18n-build --check`: PASS (8,993 keys: 2,764 hand-written, 6,229 extracted; de/es/uk/fr 8,993/8,993; 0 gaps).
- `security:scan`: PASS (high=0, medium=130, files=545, sourceLines=253,497, packages=391, poisoningTools=399, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh, 9.0s; site build id refreshed to `3780d4a175d7fbaa`).
- `verify:docs` (from `agent-env-mcp-server`): PASS (links, anchors and counts; unpublished versions still unpublished).
- `check:facts`: PASS (0.1.76, 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles, github main).
- `security:audit`: PASS (0 advisories, `bun audit --json`).
- Workflow lint: PASS (2 bounded checkout jobs, retry/backoff contract, workflow-lint job, console-integration job, actions/checkout@v7).
- Console build + `chunk-report --check-budget`: PASS (53/53 routes, default overview 130,891 B, budget 333,587 B).
- Root `bun run build`: PASS; leftover template branding check: `NO_TEMPLATE_BRANDING`.

## Commits, push, deploy, live check and CI

- Functional commit `c049da38cd215090368ae615ea757423074df87f` (`feat(R585): add metadata diff preview to public demo`). Short hash `c049da38`.
- Pushed `main` without force: `d4ac931a..c049da38` (no tags, no publish, workflows unchanged; 21 files, 3 screenshots included).
- CI run `52954502236` on `c049da38`: **success** (34/34 jobs), including Root site, Operator console suites (4 shards), Console chunk budget, Documentation claims and Dependency and surface scan.
- Site version run `52954502216` on `c049da38`: **failure** in `Proof freshness and live build` only — `FAIL proof freshness: proof R585-audit.md has no successful CI result line (CI + success)`; `Page against the repository` succeeded and the deploy step was skipped as documented (no Freebuff Sites credential in GitHub Actions). This proof commit adds the CI/deploy/live record that the check needs.
- Freebuff Sites production deploy, site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment production: request `r585-deploy-20261231-01`, operation `37871d31-6d7a-4bad-abb6-72f03e3d30ac`, state **succeeded**, created `2026-12-31T11:14:33.705Z`, completed `2026-12-31T11:14:37.204Z`, URL `https://mcp-aio.freebuff.site`. The deployed build id `3780d4a175d7fbaa` matches the screenshots.
- Live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`: **PASS** on build `3780d4a175d7fbaa` (asset `/assets/index-BQ_abkpb.js`, head `c049da38cd215090368ae615ea757423074df87f`); all six language pages `en=pl=de=es=fr=uk=3780d4a175d7fbaa`; 6 modulepreload JS links and 30 preload assets HTTP 200, 3 latin-ext fonts with unicode-range verified, HTML and hashed asset cache headers verified, localized meta present.
- Screenshots committed with this proof: `console/docs/proof/r585-demo-pl.png`, `console/docs/proof/r585-demo-en.png`, `console/docs/proof/r585-demo-de.png`.
- `.github/workflows` unchanged; no publish, no tags; version stays 0.1.76.
