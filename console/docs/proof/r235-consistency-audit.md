# R235 — consistency and drift audit after R223–R233

Date: 2026-12-19. Base: `main` after R225/R244/R245/R247/R249 updates; current facts are 387 tools in 52 groups, 88 suites, 7 profiles, 20 hosts, 6 languages, version 0.1.72.

## Scope

Checked counters and stale values (`378`, `381`, `2,443`, `14 hosts`) in code, tests, docs, site data, generated JSON, `surface-pin.json`, `capability-map.md`, `structured-data.generated.ts`, `console/docs/proof-agent-ux/tasks.json` and `tasks.md`, runbook/proof numbering, duplicate `console/CHANGELOG.md` entries under 0.1.72, Polish fragments in non-Polish site copy, i18n gate, contradictions around forecast/alerts/budget, R230 Prometheus/runbook section 58, R242 Grafana pack, and skipped or weakened tests. No version, tool, profile, threshold, ranking, limit, publish, tag or force-push change.

## Findings fixed

1. **Duplicate runbook section `## 20.`** — `console/docs/operator-runbook.md` had a second `## 20. Tryb read-only, podnoszenie zakresu i hash definicji (R5 część 2)` between sections 41 and 42. Moved that block to the end as `## 60.` with unchanged content; sections now run uniquely from 1 to 60.
2. **Stale `378` in docs and comments** — `docs/assets/readme-banner.svg:32` now says `387 tools`; `console/server.ts` comments now use 382; `console/docs/operator-runbook.md` (`toolsCount` for `full`) now uses 382; `scripts/capture-hero.mjs` comment now says 385 group entries for 382 distinct tools (three tools appear in more than one group).
3. **Stale `378` in tool-discovery test marker** — `console/tests/site-calculator-data.test.ts` marker and `console/docs/tool-discovery.md` cost table now say `5 | 382`. The control12 paragraph and `console/scripts/lib/tool-discovery-eval.mts` no longer hardcode a wrong count for commit `6f7ac87`; they say the catalogue was before R225/R226 growth. `verify:docs` passes.
4. **Stale measured gateway schema tokens `2,443`** — updated to `2,533` in `console/README.md`, `console/docs/host-smoke.md`, `console/docs/paid-tools.md`, `console/docs/skills-over-mcp.md`, `console/docs/large-results.md`, `console/docs/doctor.md`, `console/docs/hosts/README.md`, `console/docs/usage-learning.md`, `console/docs/agent-ux.md` and `console/docs/events.md`. This matches the R225 measurement in `src/facts.ts` and `console/docs/proof-agent-ux/tasks.json`.
5. **Host list in runbook section 56** — it said 20 hosts but listed 14 ids; added `openclaw`, `opencode`, `antigravity`, `grok-build`, `postman` and `microsoft-365-copilot`.
6. **Host README table incomplete** — `console/docs/hosts/README.md` claimed 20 hosts while its table had 14 rows; added rows for OpenClaw, OpenCode, Google Antigravity, Grok Build, Postman and Microsoft 365 Copilot, derived from their host pages.
7. **Retry-safety counts in `console/docs/agent-ux.md`** — updated `172 of 378` / `108` / `98` to `174 of 382` / `108` / `100`, counted from `console/docs/proof-agent-ux/tools-snapshot.json`. The scale table's `x1 = 378` row is now labelled as a frozen earlier measurement instead of being silently presented as the current 387-tool catalogue.
8. **Events test-count bullet** — `console/docs/events.md` `(378/52)` changed to `(382/52)`.
9. **Runbook section 58 formatting** — added the missing blank line before the R242 Grafana/PromQL subsection; Prometheus `/metrics` details, admin-only auth, 401/403, short token label, six metric families, labels, R223 forecast/OTel names and R242 Grafana pack were checked against source and tests and found consistent.
10. **Release manifest test fixture** — `console/tests/release-manifest.test.ts` synthetic fixture `toolCount` changed from `381` to `382` to avoid a stale-looking number; the test still checks that the generator copies the input surface value.
11. **Verified facts and generated data** — `npm run check:facts` passes with 387 tools, 52 groups, 88 suites, 7 profiles, version 0.1.72; `console/surface-pin.json` has `toolCount: 382`; `console/docs/capability-map.md` has 387 tools in 52 groups and 382 distinct tools covered; `src/i18n/structured-data.generated.ts` has 382 and no 378; `console/docs/proof-agent-ux/tasks.json` has measured profiles 5/21/40/57/180/227/382; `console/CHANGELOG.md` headings under 0.1.72 are unique (no duplicate entries found).
12. **i18n** — no Polish diacritics were found in non-Polish site lazy copies (`lazy-en.ts`, `lazy-de.ts`, `lazy-es.ts`, `lazy-fr.ts`, `lazy-uk.ts`); `npm run i18n:gate` passes; six-language site data suites pass. No dead key was found in the checked site copy and tests; a full console catalogue dead-key audit was not added because there is no existing gate for it and it would be a larger separate change.

## Findings left untouched (historical or frozen)

- `console/docs/research/round24-2026-12.md`, `console/docs/roadmap-2026-12-next.md` and `docs/roadmap-mcp-aio-pl.md` contain 14-host or 378-name statements from earlier research/plan snapshots. They are dated historical records, not current product claims, so they were not rewritten.
- Frozen measurement and proof artifacts under `console/docs/proof-agent-ux/` (including `eval.json`, `control.json`, `scale.md`, `hard.md`), `console/docs/proof-protocol/README.md`, and historical round proofs/changelog entries keep their measured `378` values. `console/docs/proof-protocol/README.md` still has a historical `378 names` line next to a `382` line; it is a frozen proof snapshot and was reported rather than edited.
- `console/docs/agent-ux.md` scale table x1 row keeps the measured 378 value, with the added note that it is a frozen earlier measurement.
- `console/tests/` skip/todo search found no disabled test; the only skip found is the legitimate root-user skip in `agent-env-mcp-server/scripts/doctor-config.test.mjs:167`. No assertion or threshold was weakened and no ranking rule was changed.
- No `src/` file was changed in this round; a root build side effect changed `src/product.ts` `checked` date and was restored.

## Gates

- `npm run lint` (root; console lint `tsc --noEmit`): pass.
- `npm run build` in `console/`: pass.
- `npm run build` at root: pass; within budget (main JS 100 kB gzip limit; EN 111.7 kB of 120 kB; locales 125.4–128.1 kB of 155 kB).
- `npm run i18n:gate`: pass (`OK`, 108 UI files + server files, 98 allowlisted texts, 4 allowlisted paths).
- Full console `npm test`: pass, executed in chunks because one combined run exceeded the 5-minute command limit; every test file in the chain passed, including site-calculator, release-manifest, host-smoke, observability-dashboard, token-budget, oauth-discovery, self-improvement, context-optimizer and poisoning-scanner. Also ran the new upstream `site-oauth-conformance-data.test.ts` after the rebase.
- `npm test` in `agent-env-mcp-server/`: pass, 42/42 gate tests and 557 passed, 0 failed smoke checks.
- `npm run security:scan`: pass, `high=0 medium=80 files=315 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`.
- `npm run check:facts`: pass (`0.1.72 with 387 tools in 52 groups, 88 test suites, 7 client profiles`).
- `npm run verify:docs`: pass.
- Targeted checks: `site-calculator-data.test.ts`, `release-manifest.test.ts`, `site-observability-data.test.ts`, `observability-dashboard.test.ts` passed; runbook heading check found sections 1–60 with no duplicate or missing number.
