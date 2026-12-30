# R545 proof — Skills over MCP limits/auto-download and SEP-3415 webhook hardening

Base: `fde29889` (R544 on `main`, CI 25/25). Date: 27 December 2026.

## Scope delivered

1. **Skills over MCP (`console/agent-env-mcp-server/src/lib/skills-extension.ts`, `console/agent-env-mcp-server/src/store/skills.ts`)**
   - `server/discover` declares `io.modelcontextprotocol/skills` with `directoryRead: true` together with `resources`; `skills/list`, `skills/get`, `resources/read`, `resources/directory/read` and the `skill://{+path}` template stay registered (no new tools).
   - Per-skill limits match SEP-2640 `SKILL_LIMITS`: 512 resources including `SKILL.md` and 16 MiB (16,777,216 bytes) total, with no 512 KiB per-file cap (`SKILLS_MAX_FILES`, `SKILLS_MAX_TOTAL_BYTES`). A skill over either limit is omitted as a whole, never published with a partial manifest. The skill store walks up to 2048 entries so a 512-file manifest is not truncated.
   - Manifests carry `sha256:<64 hex>` and byte size for every served file, computed from the served bytes. Each `skills/list` entry is atomic (complete manifest, not split across pages); pagination only pages complete skill entries. `skills/get` returns the same entry directly. A changed file answers `SKILL_DIGEST_MISMATCH` until `skills/get` refreshes the manifest. Directory reads return direct children with `inode/directory`, built only from published manifests.

2. **R527 automatic skill download (sources/sync.ts, sources/import.ts, server.ts)**
   - The server passes the skill store to `SkillSyncService`. On a baseline or on added/changed catalog entries the sync downloads entries with a URL or inline instructions through `importSkillEntry` (bounded read, existing SSRF guards) and records the version reason `Auto-downloaded by skill sync from <source>`.
   - `buildPublishedSkills` publishes skills whose latest version has that reason, with the same secret scan, path validation and 512/16 MiB limits as promoted skills. A source-managed skill is refreshed when the catalog changes; a local edit changes the latest version reason, stops automatic publication and is never overwritten by the next sync. Existing catalog-only sync (no skill store supplied), diff events and state stay unchanged.

3. **SEP-3415 Events webhook hardening (`console/agent-env-mcp-server/src/store/webhooks.ts`)**
   - Client-supplied HMAC secret via the draft `events/subscribe { name, arguments?, cursor?, ttlMs?, delivery: { mode: "webhook", url, secret: "whsec_<base64>" } }` contract; malformed secrets answer `-32602` without echoing the value. Repeat subscribe with the same owner, name, canonical arguments and URL refreshes the TTL and keeps one record; `events/unsubscribe` accepts `{ id }` or the selector `{ name, arguments?, delivery: { mode: "webhook", url } }`. Legacy Events methods and results are unchanged.
   - Retry queue is exactly 5 s, 30 s, 2 min and 5 min after the first try (`WEBHOOK_RETRY_DELAYS_MS`, 5 attempts total); the legacy backoff env override stays for tests and a `AGENT_ENV_EVENTS_WEBHOOK_RETRY_DELAYS_MS` list can shorten tests. Every attempt re-signs Standard Webhooks `webhook-id`, `webhook-timestamp`, `webhook-signature`.
   - Only `https://` is accepted. Private, loopback, link-local, metadata, multicast and reserved addresses are refused before every attempt with DNS pinning and redirect refusal.
   - `trustedOrigins` (`AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS`, exact origins) relaxes https/private rules only when `NODE_ENV` is not `production`. In production `trustedOrigins` and the local `ALLOW_HTTP`/`ALLOW_PRIVATE` test switches are ignored.

## Bugs found and fixed during R545

- The skills extension had 200-file / 2 MiB / 512 KiB limits instead of SEP-2640's 512 resources / 16 MiB per skill, and `SkillStore` walked only 200 entries, truncating larger manifests. Limits now match `SKILL_LIMITS` and the walk cap is 2048.
- `SkillStore.listVersions()` returns newest first; the auto-download guard initially read the oldest version and overwrote a local edit on the next sync. The guard now checks `versions[0]`, so local edits are preserved and stop automatic publication.
- Baseline auto-download initially downloaded every entry of the built-in default sources at every fresh-home boot. That background work raised post-GC RSS in the `Server memory load` CI gate over its 20% limit (20.53%). Baseline auto-download is now limited to non-built-in user sources; built-in sources still auto-download newly added or changed entries. Local `memory-load.mts --calls=300 --sessions=50 --step=50 --samples=5` is back to 137.98 MB post-GC / 17.02% (limit 20%), final growth 3.93% (limit 15%); a second run after the sync status fix measured 137.49 MB / 16.65% and growth 4.52%.
- `scripts/new-features-data.mjs` extracts literal skill limits from `skills-extension.ts`; the constants are kept in the expected literal form so the site generated data stays fresh (512 files, 16 MiB, 16384 KiB file cap).
- `verify:docs` requires the proof link `console/docs/proof/r545-audit.md`; this file is tracked with `git add -f`.
- `SkillSyncService` updated `lastRun` before `saveState()` and scheduled the interval only after it, so a status poll could observe a startup run without the persisted state file or `nextRunAt` (the R527 interval test raced after the faster built-in baseline). `saveState(run)` now writes the run as a pending snapshot and publishes it to `this.runs` only after the write, then `start()` schedules the next run.

## Verification evidence

- `npx tsc --noEmit` (console) — PASS.
- `npx tsx tests/skills-extension.test.ts` — PASS (R545 over 512 files, over 16 MiB, atomic 52-file manifest, changed-file `SKILL_DIGEST_MISMATCH`, directory reads included).
- `npx tsx tests/external-catalog.test.ts` — PASS (R545 R527 auto-download into the store, publication through Skills over MCP, changed-entry refresh, local-edit protection included, plus built-in baseline skip and new built-in entry download).
- `npx tsx tests/events-extension.test.ts` — PASS (R545 exact retry schedule, dev-only trustedOrigins and production gate checks, bad webhook signature, malformed client secret; existing expired TTL, retry after error and rejected private address checks stay green).
- `npx tsx scripts/i18n-build.mts --check` — PASS (8475 keys, 0 gaps).
- `npm run i18n:gate` — PASS (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths).
- `npm run security:scan` — high=0, medium=123, files=505, sourceLines=267395, packages=391, poisoningTools=397, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match.
- `npm run check:facts` — PASS (0.1.75, 399 tools, 53 groups, 20 hosts, 88 suites, 7 profiles).
- Console build — PASS; chunk budget `call-health` 138099 B ≤ 139799 B.
- Site build — PASS; `node scripts/build-id.mjs --write` / `--check` PASS (`2d3d527c0048a70e` matches `src/build-id.ts`); `check-screenshots --check` PASS (shots from `baa68bb88781`, last console UI change `f4c2282d`; no UI change in R545, so existing R544 hero captures remain newer than the last UI change). `src/new-features.generated.json` refreshed with the 512-file/16 MiB/16384 KiB skill limits.
- `memory-load.mts --calls=300 --sessions=50 --step=50 --samples=5` — PASS after the built-in baseline fix: median start 117.83 MB, rssAfter100 155.14 MB, final 161.44 MB (growth 3.93%), sessions 161.63 MB, post-GC 137.98 MB, `rssAfterGcVsStartPct` 17.02% (limit 20%).
- CI on commit `62d34d74`: 24/25; `Server memory load` failed with `rssAfterGcVsStartPct=20.53` (limit 20). Fixed in follow-up commit `8cb8c144` with the built-in baseline auto-download guard and covered by `external-catalog.test.ts`.
- CI on commit `8cb8c144` (run `52121253750`): 25/25 jobs passed, including `Server memory load`, all Node versions, root site browser E2E, Operator console, Console widths and Console container image.
- `npm run verify:docs` (root `agent-env-mcp-server`) — PASS (29 files, 399 tools in 53 groups).
