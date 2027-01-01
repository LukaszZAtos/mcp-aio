# R584 audit — public site demo: dry-run and description/metadata gate

**Date:** 2026-12-31
**Baseline:** `main` after R583 `08b25c50` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool, route, backend or dependency).

## Delivered

1. **Demo data and pure logic (`src/demo-data.ts`)**:
   - Three representative tools (`memory_list`, `file_write`, `http_request`) with title, description, annotations and input/output schema; `memory_list` carries a changed candidate definition (description, annotations and an extra `includePreview` schema field) so the gate has a real pending change.
   - `validateDemoArguments` checks JSON syntax, object shape, required fields, types, string length bounds, number bounds, pattern, enum values and undeclared fields; errors carry a code and field, localized by the section.
   - `runDemoDryRun` returns a deterministic envelope (`dryRun: true`, `executed: false`, `network: false`, `sideEffects: false`, parsed arguments, validation result, gate result and an MCP-shaped `content` response) and executes no tool, file, secret or request. The HTTP sample uses the reserved `.test` host `docs.mcp-aio.test` (not `example.com`, which the root build's leftover-template check rejects).
   - `evaluateDescriptionGate` hashes the canonical definition (title, description, annotations, input/output schemas) with a browser FNV-1a 64-bit demo digest; a changed hash is `blocked` with `changedFields` until the candidate hash is in the approved set. Approving the baseline hash does not approve the change; unchanged tools are allowed.
   - `scanDefinitionMetadata` flags hidden characters and injection patterns as suspicious and annotation/description contradictions as advisory, matching the R582 advisory scan semantics. The `memory_list` candidate reports 1 suspicious injection finding and 1 advisory `readOnlyHint` contradiction.
2. **Demo section (`src/sections/Demo.tsx`)**:
   - Lazy `#demo` section (`layouts.ts`, `Home.tsx`) with tool selection, editable JSON arguments, restore sample, run dry-run, validation panel, dry-run response, gate panel with changed fields, metadata scan findings, definition hash and a simulated approval button.
   - Approval lives in component state only (this tab, nothing saved). No account, login, token or cookie is needed; no `fetch`, XHR, WebSocket, beacon, `localStorage` or `sessionStorage` writes.
3. **Six languages**:
   - `demo` copy in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`, `lazy-de.ts`, `lazy-es.ts`, `lazy-fr.ts` and `lazy-uk.ts`, added to `LazyCopy`.
   - Polish uses non-breaking spaces, Polish quotes (`„…”`), middle dots and Polish plural forms for changed fields (`1 zmienione pole`, `2 zmienione pola`, `5/12 zmienionych pól`, `22 zmienione pola`), scan findings (`1 podejrzany wpis`, `5 podejrzanych wpisów`) and character counts (`1 znak`, `5 znaków`).
4. **Tests/docs**:
   - `console/tests/r584-public-demo.test.ts` (4 checks: no-side-effect dry-run and validation; gate blocks unapproved change then allows only the approved candidate hash; render and interaction in six languages without account/network/storage; complete six-language copy shape plus Polish typography and plurals) added to `console/scripts/test-plan.mjs` (plan 163 commands).
   - Docs: [public-demo.md](../public-demo.md), README index, release note 0.1.76, CHANGELOG, queue R585-R586 and `docs/architecture/SPEC-2027-03-30-READINESS.md`.

## Screenshots (real local Vite server in Chromium)

Captured from `vite` on the preview origin (`/?lang=<lang>#demo`) with Playwright Chromium at viewport 1440x1100; the sticky header was hidden for the element capture. Each capture clicked `Run dry-run` with the default `memory_list` arguments; DE also clicked the simulated approval button.

- `console/docs/proof/r584-demo-pl.png` (1425x2002): Polish UI, title "Uruchom dry-run i zobacz, co przepuszcza bramka", gate badge "ZABLOKOWANO", "3 ZMIENIONE POLA" (`description`, `annotations`, `inputSchema`), scan "Wynik skanu: 1 podejrzany wpis · 1 ostrzeżenie" with injection and contradiction findings, definition hash `e9cf69a11fa10d71`, button "Zatwierdź zmianę (symulacja)", dry-run response with "Wykonano: Nie · Sieć: Nie · Efekty uboczne: Brak" and preview "Dry-run: tools/call memory_list would read up to 20 notes…".
- `console/docs/proof/r584-demo-en.png` (1425x2002): English UI, title "Try a dry-run and see what the gate allows", badge "BLOCKED", "3 CHANGED FIELDS", scan "1 suspicious finding · 1 advisory finding", approve button and the same dry-run preview.
- `console/docs/proof/r584-demo-de.png` (1425x2052): German UI, title "Dry-Run testen und sehen, was das Gate erlaubt", after simulated approval badge "ERLAUBT" and note "Änderung in dieser Simulation freigegeben (nur dieser Tab, nichts wird gespeichert).", scan "1 verdächtiger Fund · 1 Hinweis", approve button gone.

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Console test plan (163 commands): shard 1 passed (23 commands, 258s), shard 2 passed (26 commands, 170s), shard 3 passed (23 commands, 202s), shard 4 passed (91 commands: 27 passed before the cloud runner restarted, the remaining 64 were re-run with the same plan commands and all passed, including `tests/r584-public-demo.test.ts`). All 163 commands passed.
- Python tests (`integrations/skill-catalog`, `.venv` + `requirements.lock`, `python -m unittest discover`): PASS (129 tests).
- `i18n:gate`: PASS (140 UI files + server files, 110 allowlisted texts, 4 allowlisted paths).
- `i18n-build --check`: PASS (8,993 keys, 0 gaps).
- `security:scan`: PASS (high=0, medium=130, files=545, poisoningTools=399, poisoningExempted=3, poisoningBlocking=0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh, after refreshing site build id `9eb6fafa323bcae5`).
- `verify:docs`: PASS; `check:facts`: PASS (0.1.76, 400 tools in 53 groups, 20 hosts, 88 suites, 7 profiles).
- `security:audit`: PASS (0 advisories); workflow lint: PASS.
- Console build + `chunk-report --check-budget`: PASS (53/53 routes, default overview 130,912 B, budget 333,587 B).
- Root `bun run build`: PASS (build-id, screenshots, budgets and image budgets verified).

## Commits, push, deploy, live check and CI

- Functional commit `dbfc4855eb4bbb91b78f490a9a466e0c3f38e704` (`feat(R584): add public demo of dry-run and description/metadata gate`). Short hash `dbfc4855`.
- Fix commit `a2e85e324e2e434bd9fdf42b88b7d81b4451f84d` (`fix(R584): use a reserved test host in the HTTP demo sample`), also refreshing the site build id to `9eb6fafa323bcae5`. Short hash `a2e85e32`.
- Pushed `main` without force: `08b25c50..a2e85e32` (no tags, no publish, workflows unchanged).
- CI run `52944687053` on `dbfc4855`: 33/34 jobs success; **Root site** failed because the demo sample contained `example.com`, which the root build's leftover-template branding check rejects (`dist/client/assets/Demo-*.js`). Fixed in `a2e85e32`; local root build then reported `NO_TEMPLATE_BRANDING` and `ROOT_BUILD=0`.
- CI run `52946129764` on `a2e85e32`: **success** (34/34 jobs), including Root site, Operator console suites (4 shards), Console chunk budget, Documentation claims and Dependency and surface scan.
- Site version run `52946129792` on `a2e85e32`: **failure** in `Proof freshness and live build` only — the proof file from `dbfc4855` is older than functional commit `a2e85e32` (`FAIL proof freshness: proof R584-audit.md (dbfc4855) is older than functional commit a2e85e32`). `Page against the repository` succeeded; the deploy step was skipped as documented (no Freebuff Sites credential in GitHub Actions). This proof commit makes the proof newer than the functional commit.
- Freebuff Sites production deploy, site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment production:
  - request `r584-deploy-20261231-01`, operation `6852934c-def1-441b-9265-f30c315f8bfd`, state **succeeded**, created `2026-12-31T10:04:16.794Z`, completed `2026-12-31T10:04:20.064Z`, URL `https://mcp-aio.freebuff.site` (replaced the previous crash-chat deployment after the user asked to continue the same work).
  - request `r584-deploy-20261231-02`, operation `1ab2e3c0-c87e-47fc-ac00-09f438f99812`, state **succeeded**, created `2026-12-31T10:14:17.041Z`, completed `2026-12-31T10:14:20.966Z`, URL `https://mcp-aio.freebuff.site`.
- Live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live` after the second deploy: first attempt saw the edge cache still serve the previous `e5eefd944055171b` HTML on `/?lang=en` (root page already had the new id); after the 60 s edge cache window the re-check was **PASS** on build `9eb6fafa323bcae5` (asset `/assets/index-hm9GlVll.js`, head `a2e85e32`); en/pl/de/es/fr/uk pages all reported `9eb6fafa323bcae5`, 6 modulepreload JS links and 30 preload assets HTTP 200, 3 latin-ext fonts with unicode-range verified, HTML and hashed asset cache headers verified, localized meta present.
- Screenshots committed with this proof: `console/docs/proof/r584-demo-pl.png`, `console/docs/proof/r584-demo-en.png`, `console/docs/proof/r584-demo-de.png`.
- `.github/workflows` unchanged; no publish, no tags; version stays 0.1.76.
