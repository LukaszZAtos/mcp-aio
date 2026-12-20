# R386 — next round-35 task (upstream auth URL binding migration and guard)

**Task number:** **T124** (research row T124 / R371; requested delivery number R386).

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main`
**Task shipped:** **T124** (research row `T124 / R371`; delivered as R386 per this request) — URL-bound auth env-var migration note and offline binding guard.
**Why this task:** T124 is the next task in the round-35 recommended order after T123; it documents the stricter auth URL binding and proves bound, unbound, mismatched-host and malformed cases offline, and it needs no owner decision.

## 1. What was done

- `console/agent-env-mcp-server/src/federation/store.ts`: fixed stored-record validation for the sanitized `env_var_missing:<VAR>` failure code. The earlier validation pattern accepted only lowercase failure text, so the uppercase env-var name made the next store read quarantine `upstreams.json` as corrupt (`UPSTREAM_STORE_ERROR` 500). The validator now accepts the exact env-var name pattern after the `env_var_missing:` prefix. This is a real persistence defect fix found while adding the offline cases.
- `console/tests/resilience.test.ts`: extended `testFederationUpstreamProbeHttp()` in the existing suite. It checks:
  - the `env_var_missing:<VAR>` failure survives the next validated read;
  - a record with auth succeeds when its env var is bound to the exact URL;
  - unbound variable, mismatched host and malformed JSON binding each return `auth_unavailable`, make zero network requests, and leave no canary secret in the response, disk file or captured stderr;
  - restoring the exact URL binding makes the next probe `ready`.
- `console/docs/upstream-probes.md`: added the migration note from the single-URL binding to the JSON object of env-var name to exact normalized URL. It states that a plain URL string, missing key, different host/path or stale trailing slash is refused with `auth_unavailable`; the old `auth_not_bound` name is no longer emitted; there is no fallback to an unbound process variable and no secret field on the record.
- Auth stays env-only, with no secret fields and no fallback. The 10-record cap and validation rules are unchanged.

**Research entry:** added `console/docs/research/r386-auth-url-binding.md`.

**Unchanged:** version `0.1.73`, tool names and count `382/52`, thresholds, prefix hashes, workflow files, gates and all 88 suites. No new suite file, no new MCP tool, route or dependency. No new UI string or catalogue key was added. Untracked local directories were left untouched.

## 2. Gates and test evidence

All commands were run locally on the tree based on `4f1e45b7`. Before commit, `main` advanced to `2e127b58`; our commit rebased cleanly except for the generated security scan report, which was regenerated on the rebased tree. On the final rebased tree, lint, the targeted resilience suite, `verify:generated`, `verify:docs` and `check:facts` were rerun and passed; the full `npm test` below ran on `4f1e45b7`, and CI runs it on the final tree.

| Gate | Result | Evidence |
| --- | --- | --- |
| `npx tsx tests/resilience.test.ts` | PASS | `PASS federation upstream probe HTTP: auth URL binding (bound, unbound, mismatch, malformed), CSRF, disabling, good probe, drift + approveDigest, 409 in-flight, missing env, local tools in every state`; `ALL RESILIENCE TESTS PASSED`; exit 0 |
| `npm test` | PASS | exit 0; 88 suites (no suite added) |
| `npm run lint` | PASS | `tsc --noEmit`; exit 0 |
| `npm run build` | PASS | client and server build; exit 0 |
| `npm run i18n:gate` | PASS | hardcoded gate OK; no new UI string or catalogue key added |
| `npm run security:scan` | PASS | `high=0 medium=106 files=369 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`; exit 0 |
| `npm run verify:generated` | PASS | `PASS verify:generated: 7/7 artifacts fresh`; exit 0 (ran after `security:scan`) |
| `npx tsx scripts/context-cost-ci.mts --recorded` | PASS | `PASS context-cost CI (recorded)`; exit 0 |
| `npm run check:facts` | PASS | `facts match: 0.1.73 with 382 tools in 52 groups, 88 test suites, 7 client profiles`; exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS | exit 0; every link, anchor and number matches the registry |
| `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | PASS | rssAfter100Mb=132.68 (limit 450), growthFinalVs100Pct=4.37 (limit 15), rssAfterGcVsStartPct=17.11 (limit 20); exit 0 |
| `npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | PASS | coldStartMs=310.73 (limit 675), rssAfterStartMb=103.22 (limit 218), rssAfter100CallsMb=132.32 (limit 270); exit 0 |

Note: `security:scan` updated the tracked `console/docs/proof-security/dependency-scan.md` line count (188099 → 188106, source files 369). No threshold or limit changed. The known local `rag-lexicon.ts` Polish diacritic failure from another chat did not reproduce in this run; that file was not edited.

## 3. Proposal / left open

No owner-decision task was encountered, so no owner-decision item was skipped or left as a proposal. T125–T128 remain the later round-35 tasks.

## 4. Final CI after push

Pending.
