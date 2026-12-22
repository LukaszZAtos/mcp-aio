# R231 / R33 — site quality section: honest MCP measurement (T27 metric, T28 rule)

## Summary

The root website now shows the R231 / T27 real-model task-success harness and
the T28 frozen-set rule in the existing quality section (`#quality`, with the
`#accuracy` anchor preserved) of `src/sections/Accuracy.tsx`. The new block is
titled **Real-model task success** (`data-quality-eval`) and is translated in
all six site languages: EN, PL, DE, ES, FR, UK. The English copy has no Polish
text. No version, tool/group/suite/profile/host/language/theme count, ranking,
threshold, existing evaluation set or structured-data snapshot changed. No
publish, tag or force push.

## What the page shows (real R231 data, no invented score)

- **Frozen set:** 17 tasks from `console/scripts/real-model-eval-tasks.json`
  (`R231 / G7 T27 (round 33)`, frozen 2026-12-18). The chart shows the split:
  3 search, 3 selection, 4 arguments, 3 read result, 4 chains (2–4 steps).
- **Hash:** `77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600`
  from `console/scripts/real-model-eval-tasks.json.sha256`. The card shows the
  shortened hash (`77befb3a52bc…205264e5600`) with the full SHA-256 inside a
  `details` block and in the element `title`.
- **Model and settings:** provider `openai-compatible`, model `gpt-4o-mini`,
  temperature `0`, max tokens `1600`, max turns `8`, modes `gateway` / `direct`,
  plus the note that the API key and endpoint come only from environment
  variables.
- **First real-model result:** **pending key** (`data-quality-eval-status`).
  No model key is present in the environment; the card says the first blind
  run has not happened and the harness writes no result. No score is shown.
- **Fake fixture:** the `--fake` 17/17 run (`data-quality-eval-fixture`) is
  shown separately with the badge **Fixture · not a model measurement** and
  the explanation that it proves the harness, scoring and validation, not
  model quality. It is never presented as a real score.
- **T28 rules:** new blind set per stage, hash committed before the first run
  and not refreshed after edits, existing sets read-only, first result
  published unchanged (reruns are regression values), failures listed beside
  averages with reason, tokens and time.
- **Sources:** links to the task JSON, `.sha256` sidecar, R231 proof
  (`console/docs/proof/r231-r33-real-model-eval.md`) and the data module
  `src/quality-eval-data.ts`.
- **Chart and motion:** new `src/components/charts/TaskSetChart.tsx` uses page
  palette tokens (`--color-brand`, `--color-proof`, `--color-amber`,
  `--color-warn`, `--color-soft`) and `useDraw`. `useDraw` returns drawn bars
  immediately under `prefers-reduced-motion: reduce`, so nothing moves. All
  six category labels are localized.

## Data and consistency

- New `src/quality-eval-data.ts` holds the 17-task counts, hash, settings,
  `firstResult.status = 'pending_key'` with `passed/failed/average = null`,
  and `fixture.status = 'fixture_not_model'` with 17/17. It is not generated;
  the test checks it against the source files.
- `console/tests/site-accuracy-data.test.ts` (existing suite, so the suite
  count stays 88) now checks: the task JSON has 17 unique tasks; category
  counts are 3/3/4/3/4; the `.sha256` sidecar equals the SHA-256 of the JSON
  bytes and equals the site data hash; model/settings match the JSON config;
  the first result is `pending key` with null scores; the fixture is separate
  and labelled 17/17; the R231 proof keeps `pending key` and `FAKE fixture`;
  the section renders `QUALITY_EVAL.firstResult.label` and the full hash in
  `<details>`; the chart uses `useDraw` and palette tokens; all six lazy copy
  files have the `eval` block, use the R231 task count, name `pending key`,
  label the fixture and state the rules; English has no Polish fallback.
- `console/docs/tool-search-quality.md` has a short English link to the public
  site section. `console/CHANGELOG.md` has an entry under 0.1.72.
- `structured-data.generated.ts` needs no refresh: the lazy copy `eval` block
  is not part of the FAQ/meta JSON-LD. `site-structured-data.test.ts` passes
  with the existing snapshot (6 languages, 4 types, version 0.1.72).

## Commits

- R233 commit: `feat(site): show real-model task quality and frozen-set rule (R233/R33)`
  (final `main` hash in the round report).

## Gates

| Gate | Result |
| --- | --- |
| `console/`: `npm run lint` | PASS |
| `console/`: `npm run build` | PASS (client and server bundles) |
| `console/`: `npm run i18n:gate` | PASS |
| `console/`: full `npm test` | PASS, exit 0 on the merged tree (all suites, 69 `PASS` lines) |
| `agent-env-mcp-server/`: `npm test` | PASS, 557 passed / 0 failed |
| `console/`: `npm run security:scan` | PASS, `high=0 medium=80 files=310`, `surfacePin=match surfaceManifest=match` |
| root: `npm run check:facts` | PASS (0.1.72, 392 tools in 52 groups, 88 test suites, 7 profiles; upstream R226 moved the tool count to 381, this round changed no counts) |
| `agent-env-mcp-server/`: `npm run verify:docs` | PASS |
| root site: `npm run build` | PASS (vite build, postbuild, image checks, budget: `within budget`) |

Focused checks: `npx tsx tests/site-accuracy-data.test.ts`,
`npx tsx tests/site-structured-data.test.ts` and
`npx tsx tests/site-start-data.test.ts` PASS. `structured-data.generated.ts`
was not modified; the existing snapshot still matches the six language copies.
