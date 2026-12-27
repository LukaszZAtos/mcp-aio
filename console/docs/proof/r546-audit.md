# R546 proof — import-time skill limits, durable webhook queue, built-in auto-download opt-in and PR rebases

Base: `aead885a` on `main` (R545 `285b79b2` plus PR #23 merged). Date: 27 December 2026.

## Scope delivered

1. **Skills over MCP import limits and sync counters (`console/agent-env-mcp-server/src/store/skills.ts`, `sources/import.ts`, `sources/repo.ts`, `sources/sync.ts`)**
   - The SEP-2640 limits are enforced at import time as well as at publication: at most 512 files including `SKILL.md` and at most 16 MiB (16,777,216 bytes) total. `SkillStore.save`, `importSkillEntry` and repository skill import reject an over-limit skill with a clear message (`... over the 512-file limit ... Nothing was saved.` / `... over the 16 MiB limit. Nothing was saved.`) before any live file or version snapshot is written.
   - A repository import (`importRepository` single skill) raises the error before saving; `all: true` records that skill as rejected with the same reason and continues with the others. `prefetch` skips over-limit skills. The limit checks count `SKILL.md` in the 512-file total and return `overLimit` from repository selection.
   - `SkillSyncRun` and each `SkillSyncSourceResult` persist `downloaded`, `rejected` and bounded `rejectedSkills` (`source`, `name`, `reason`: local skill exists, local edit protected, bad download/import error). Counters and reasons survive state reload (`parseRun`).
   - The Sources panel (`WorkspaceTasksView.tsx`) adds a `data-skill-sync-downloads` block with downloaded/rejected counters and every omission reason; new keys `catalog.sync.downloads` and `catalog.sync.rejectedReason` are translated in pl/en/de/es/fr/uk.

2. **Events webhook durable retry queue and dead letters (`console/agent-env-mcp-server/src/store/webhooks.ts`, `console/src/server/event-deliveries.ts`, `console/server.ts`)**
   - Pending attempts and dead letters are stored in `$AGENT_ENV_HOME/events/webhook-queue.json` (`version: 1`, `nextSeq`, `pending`, `deadLetters`; bounded at 500 pending and 500 dead letters), written atomically under the `webhook-queue` lock.
   - A pending entry stores ids, attempts, `createdAt`, `nextAttemptAt`, `lastAttemptAt`, `lastOutcome`, `lastHttpStatus`, `lastDurationMs` and `lastError`. The worker processes due entries one at a time, persists each attempt and its next attempt time, and a new `WebhookService`/`EventStore` after restart continues from the stored attempt count and due time instead of starting over.
   - After the final failed attempt the event moves to dead letters with `reason: "max_attempts"`; an event no longer retained moves with `reason: "event_gone"`. Dead letters keep the last outcome, HTTP status, duration, error and time and are never retried automatically. Unsubscribing or expiry drops that subscription's pending entries.
   - Delivery history stays the light attempt log (`timestamp`, `durationMs`, `attempt`, `outcome`, `httpStatus`) and both `events/deliveries` and `GET /api/events/deliveries` add a sanitized `queue` object (`pending`, `deadLetters`, `counts: { pending, due, deadLetters }`), filtered per caller/operator and free of owner ids, URLs, headers, bodies and error text.
   - `events/unsubscribe` is tested after a draft subscription's TTL refresh: the repeat subscribe keeps one record with a later `expiresAt`/`refreshBefore`, and unsubscribe by selector removes it from memory and from `webhooks.json`.

3. **R527 built-in auto-download opt-in (`config.ts`, `sources/sync.ts`)**
   - `AGENT_ENV_SKILL_SYNC_AUTO_DOWNLOAD_BUILTINS=1` (`skillSyncAutoDownloadBuiltins`, default false) enables baseline auto-download for built-in sources. With the default, a built-in baseline is skipped and only new/changed entries download; with the opt-in, the full built-in baseline downloads and is published by `skills/list`.
   - The E2E test covers the opt-in download, `skills/list` publication, a bad catalog entry rejected with its reason, and `downloaded`/`rejected` counts.

4. **PR rebases (`main` base as above)**
   - #23 `fix/vibe/site-version-gate-converges`: rebased on `main`, CI green, merged to `main` as `aead885a`; the `Site version` workflow is checked on `main` (see evidence).
   - #26 `fix/vibe/bench-regression-comparable`: rebased on `main` twice (`1be5f6a4`, then `b02fb487` after #23 merged), local `bench-regression-gate.test.ts` 9/9 PASS, `build-id --check` PASS (`51b574c9af506524`); first CI (`52126081696`) failed only in `Console container image` because the arm64 QEMU smoke hit a 3 s health-check timeout (console startup slow under QEMU, unrelated to the benchmark gate), and a rerun was refused by the first-attempt gate; after the second rebase the fresh CI run `52130823684` passed 25/25.
   - #29 `feat/compact-results`: rebased on `main` (`d5887cea`), CI green.
   - #30 `fix/vibe/ci-shard-long-jobs`: rebased on `main` (`429646f2`), CI green.
   - #34 `fix/vibe/ci-superseded-main-runs`: rebased on `main` (`5abb1ea9`), CI green.
   - #20 and #22 left unchanged. No force push to `main`; PR branches were updated with `--force-with-lease` only.

## Verification evidence

- `npx tsx scripts/i18n-build.mts` (console) — PASS (8477 keys, 0 gaps; pl split core 530, 51 view chunks, rest 378).
- `npx tsc --noEmit` (console) — PASS.
- `npx tsx tests/external-catalog.test.ts` — PASS (R546 sync counts/rejected reasons, built-in opt-in default and opt-in, `skills/list` publication of the opt-in download, bad entry rejection, plus `skill-repo-import: ok`).
- `npx tsx tests/skill-repo-import.test.ts` (via external-catalog) — PASS (512 files accepted, 513 rejected with no partial save, over-16-MiB rejected with no partial save, store save limits).
- `npx tsx tests/events-extension.test.ts` — PASS (restart resumes queue from attempt 2 and dead-letters an event with non-2xx answers; TTL refresh and selector unsubscribe remove the draft subscription; existing events/SSRF tests stay green).
- `npx tsx tests/deliveries.test.ts` — PASS (delivery history, queue/dead-letter counts filtered per caller, sanitized queue view, disabled state, admin view, no owner id/error/URL leaks).
- `npm run i18n:gate` (console) — PASS (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths).
- `npm run security:scan` (console) — PASS: high=0, medium=123, files=507, sourceLines=268776, packages=391, poisoningTools=397, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match.
- `npm run check:facts` (site) — PASS (0.1.75, 397 tools, 53 groups, 20 hosts, 88 suites, 7 profiles).
- `npm run verify:docs` (root `agent-env-mcp-server`) — PASS (29 files, 171 links, 397 tools in 53 groups; this proof file is linked from `console/docs/README.md`).
- Console build (`npm run build`) — PASS. `node scripts/chunk-report.mjs --check-budget` — PASS 53/53 route budgets; `call-health` JS gzip 138,101 B ≤ 139,799 B (default route overview 130,700 B, budget 333,587 B).
- Site typecheck (`npm run typecheck`) and site build (`npm run build`) — PASS. `node scripts/build-id.mjs --write` / `--check` — PASS (`a52a33c9a72c556f` before hero refresh, `4481c1b6afc7a3cb` after it, matches `src/build-id.ts`); `src/new-features.generated.json` refreshed (512-file repo skills summary; `repoMaxFiles` 512).
- Hero refresh after the console UI change: `capture-hero.mjs` (headless Chromium 141, local libraries and fontconfig) captured all six languages from commit `9b71e0c61dcf` into `public/images/hero/` and `src/hero.generated.json` (en 779 kB, pl 802 kB, de 809 kB, es 820 kB, fr 817 kB, uk 787 kB; 2880×1800); `node scripts/build-id.mjs --write` then wrote `4481c1b6afc7a3cb`; `node scripts/check-screenshots.mjs --check` — PASS (six shots from `9b71e0c61dcf`, last console UI change `9b71e0c6`); second `npm run build` — PASS.
- `memory-load.mts --calls=300 --sessions=50 --step=50 --samples=5 --no-write --json` — PASS. Median start 118.12 MB, rssAfter100 154.34 MB, final 160.39 MB (growth 3.96%, limit 15%), sessions 160.45 MB, post-GC 137.52 MB, `rssAfterGcVsStartPct` 16.24% (limit 20%); spread across 5 processes: max post-GC 137.59 MB / max 16.85%. Baseline not raised.
- `Site version` on `main` after merging PR #23 — PASS (run `52129042021` on `aead885a`): `Deploy production site` detected no Freebuff Sites credential and skipped the deploy step; `Page against the repository` ran `node scripts/check-site-build.mjs --allow-stale` and passed with `STALE: live build f0bd623f4bb703f2 does not match main build 4fa8f4caa3a7ad2e (head aead885a…, asset /assets/index-hGXA_7dw.js)`, so a stale production site is now reported instead of failing every push. The `Site version` workflow also passed on the R546 push `54da96b6` (run `52130835955`).
- CI on `main` at `54da96b6` (R546 code, tests, docs, proof, hero captures; base `aead885a` with #23 merged) — PASS 25/25 jobs, run `52130835992` (first attempt; no rerun). `Site version`, `Site images`, `Distribution`, `Lighthouse`, `Server startup and memory gate` also passed on the same push.
- PR #26 CI on `b02fb487` — PASS 25/25 jobs, run `52130823684`. PR #29 CI run `52126160432`, PR #30 run `52126471916`, PR #34 run `52126508261` — all green after rebase; #23 merged as `aead885a`. #20 and #22 untouched.
