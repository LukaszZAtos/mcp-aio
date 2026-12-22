# R297: server cold-start headroom

**Date:** 2026-12-19
**Base commit:** `c02f83b6` (`main` after `git pull --rebase origin main`; includes R294 and R292)
**Console version:** 0.1.72 (no version bump)
**Limit:** 675 ms (`console/scripts/startup-gate-config.json`, unchanged)
**Scope:** cut the cold-start path of the real server entry
`console/dist-server/server.mjs` with the default full profile; no tool,
description or schema change. No change to thresholds, `bench-server-config.json`,
the gate sample policy, the conformance baseline, git tools, console routes or
`context-cost-check.mts`.

## 1. Profile before the change

The gate command was run first on the unmodified worktree. The machine was
otherwise idle; the report is `/tmp/r297-before.json` (runId `local`, 5 cold
samples, 4 vCPU, Node v24.22.1, Linux 7.0.0-38-generic).

```sh
cd console
npx tsx scripts/bench-server.mts --startup-gate --no-write --report=/tmp/r297-before.json
```

Before gate cold start: samples `441.85, 433.55, 452.16, 430.44, 453.19` ms,
**median 441.85 ms**, spread **22.75 ms** (limit 675 ms). The cold-start gate
metrics passed; the separate p95 regression check failed locally in this run
(9.29% from the older `startup-baseline.json`), unrelated to cold start.

The same server process was profiled with the V8 inspector (`Profiler.start`
before `Runtime.runIfWaitingForDebugger`, 100 us sample interval, HTTP
`initialize` on `/mcp?profile=full`, fresh `AGENT_ENV_HOME`, production flags
`--enable-source-maps --max-old-space-size=192 --max-semi-space-size=4`).
Cold start was 412.00 ms; 2,572 samples (420.7 ms sampled). Source positions
were mapped through `dist-server/server.mjs.map`.

Top costs (self time unless marked inclusive):

| Cost | ms | % | Category |
| --- | ---: | ---: | --- |
| `compileSourceTextModule` | 79.0 | 18.8 | module loading/imports |
| `scryptSync` (`SnapshotStore.ensureSigningKeyPair`) | 59.4 | 14.1 | store/file setup |
| `sanitizeUntrustedText` (first call, regex compile) | 52.2 | 12.4 | schema/tool/resource registration |
| ESM `syncLink` / `link` (inclusive) | 45.6 | 10.8 | module loading/imports |
| `compileForInternalLoader` (inclusive) | 30.3 | 7.2 | module loading/imports |
| garbage collector | 19.1 | 4.5 | runtime |
| top-level bundle evaluation (`server.mjs`) | 10.8 | 2.6 | module loading/imports |
| bundled zod chunk execution | 10.1 | 2.4 | schema/tool registration |
| `compileForInternalLoader` (self) | 9.7 | 2.3 | module loading/imports |
| `zod` core `init` | 7.5 | 1.8 | schema/tool registration |
| `startServer` | 7.1 | 1.7 | HTTP listen / start |
| `undici` `__require` | 5.6 | 1.3 | module loading/imports |
| `createUnifiedStores` (self) | 3.3 | 0.8 | store/file setup |
| `normalizeText` in tool search | 3.3 | 0.8 | schema/tool registration |

Config and provider resolution did not appear in the top costs. The two
largest avoidable costs were at clear call sites:

- `scryptSync` at `console/agent-env-mcp-server/src/store/snapshots.ts` was called from `snapshots.init()`
  inside `createUnifiedStores`; it blocked the main thread for ~59 ms while
  other store setup waited behind it.
- `sanitizeUntrustedText` was called from `resources.ts` through
  `sanitizeResourceMetadataFields` on static resource metadata during
  `buildMcpServerInstance`; the first call compiled the multilingual regexes.

Startup phase diagnostics (`AGENT_ENV_STARTUP_DIAGNOSTICS=1`) for the before
server: modules-loaded 207.7-278.3 ms, app-enter to stores-ready 88-95 ms,
app-ready to listening ~4-7 ms, listening to successful initialize ~59-95 ms.

## 2. Changes

- `console/agent-env-mcp-server/src/store/snapshots.ts`: replaced `scryptSync`
  with a promisified `crypto.scrypt` in `ensureSigningKeyPair` (both decrypt
  and generate paths). Same password, salt, key length and output bytes; the
  work now runs on the libuv thread pool during store init.
- `console/agent-env-mcp-server/src/lib/untrusted.ts`: added a lazy trigger
  prefilter to `sanitizeUntrustedText`. Patterns with a literal word of four
  or more letters run only when that lowercased text contains one of the
  words; split-word phrases use the longest word's letters in order. Patterns
  with no such trigger always run. The trigger table is built on the first
  sanitize call, not at module load. Matching and replacements are unchanged;
  a 45-case comparison against the old implementation (English, PL, DE, ES,
  FR, UK, split-word, mixed-case, base64, fake tags, clean metadata) had
  **0 differences**.
- `console/agent-env-mcp-server/src/resources.ts`: `registerGuardedResource`
  accepts `trustedMetadata`; the internal `registerResource` passes it for the
  repository-owned static metadata. All 339 string literals in
  `console/agent-env-mcp-server/src/resources.ts`,
  `console/agent-env-mcp-server/src/mcp-apps/resources.ts` and
  `console/agent-env-mcp-server/src/prompts.ts` are unchanged by sanitize (verified),
  so listing output is byte-identical. Dynamic template listings
  (`wrapTemplateList`) and every other caller still sanitize.
- `console/tests/execution-security.test.ts`: focused R297 assertions for the
  trigger prefilter (split-word, mixed-case, multilingual, symbol pattern,
  clean metadata unchanged). No new suite: 88 stays 88.

## 3. Measurements after the change

Rebuilt `dist-server` with `npm run build:server`. Same gate command and
machine class, 5 fresh processes (`/tmp/r297-after.json`, runId `local`):

```sh
cd console
npx tsx scripts/bench-server.mts --startup-gate --no-write --report=/tmp/r297-after.json
```

| Metric | Before | After |
| --- | ---: | ---: |
| Cold start samples (ms) | 441.85, 433.55, 452.16, 430.44, 453.19 | 441.23, 570.53, 423.29, 424.25, 422.8 |
| Cold start median | **441.85 ms** | **424.25 ms** |
| Cold start spread (max - min) | 22.75 ms | 147.73 ms |
| Cold start min / max | 430.44 / 453.19 ms | 422.8 / 570.53 ms |
| RSS after start median | 132.19 MB | 125.30 MB |
| RSS after 100 calls | 180.55 MB | 174.36 MB |
| Gate exit | cold metrics passed (p95 regression failed) | **0** (all metrics passed, p95 179.4 ms) |

The after run has one 570.53 ms outlier; the other four samples are
422.8-441.23 ms (spread 18.43 ms). Direct cold-start diagnostics on the same
build (`AGENT_ENV_STARTUP_DIAGNOSTICS=1`, 5 runs) measured **326.40, 336.55,
337.43, 350.51, 359.79 ms**; median **337.43 ms**, spread **33.39 ms**.
Phase diagnostics after: modules-loaded 184.4-205.5 ms, app-enter to
stores-ready ~88-90 ms, listening ~287-314 ms, successful initialize
~326-360 ms.

The local median is 250.75 ms under the unchanged 675 ms limit (direct
initialize median is 337.57 ms under). R289/T77 recorded 630.87-651.87 ms local
medians on its runner class; this runner measured a lower baseline, so both
same-command numbers are reported above.

## 4. Unchanged surface and hashes

`npx tsx scripts/context-cost-check.mts --live` from `console/`: exit **0**.
All 7 profiles are byte-identical across repeat calls and restart; tokens match
the profile table exactly; prefix hashes match
`console/scripts/context-cost-prefix-hashes.json`: gateway
`405cf328b4faf311`, minimal `79d39769844f613c`, coding `357ccfe989dbf7dd`,
orchestrator `aded917e6d6df408`, research `7b2726e73c20d58b`, ops
`6c81bc205ebe62f5`, full `d75fae293f7ec99b`. Full profile: 392 tools,
669,625 bytes.

392 tools / 52 groups / 7 profiles / 88 suites unchanged. No version bump.

## 5. Gates

- `npx tsx scripts/bench-server.mts --startup-gate --no-write --report=/tmp/r297-after.json`: exit 0; coldStartMs median 424.25 (limit 675), samples shown above.
- `npx tsx scripts/context-cost-check.mts --live`: exit 0; all hashes match.
- `npm test` (console): exit 0.
- `npm run lint` (console): exit 0.
- `verify:docs` (`agent-env-mcp-server`): exit 0.
- `check:facts` (`MCP_AIO_DIR=. node scripts/check-facts.mjs`): exit 0; 0.1.72, 392 tools / 52 groups / 88 suites / 7 profiles.
- `npm run security:scan` (console): exit 0; high=0, poisoningTools=382, surfacePin=match; `docs/proof-security/dependency-scan.md` source-line count updated for the new lines.
- Host test run: `execution-security.test.ts` and `lazy-tools.test.ts` passed; `npm test` covers all 88 suites.

## Files changed

- `console/agent-env-mcp-server/src/store/snapshots.ts`
- `console/agent-env-mcp-server/src/lib/untrusted.ts`
- `console/agent-env-mcp-server/src/resources.ts`
- `console/tests/execution-security.test.ts`
- `console/docs/proof-security/dependency-scan.md` (generated scan report)
- `console/CHANGELOG.md`
- `console/docs/proof/r297-cold-start-headroom.md` (this proof, `git add -f`)
