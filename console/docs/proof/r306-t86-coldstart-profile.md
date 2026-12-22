# R306 / T86: post-R297 cold-start phase profile (measure only)

**Date:** 2026-12-19
**Base commit:** `3d4fe4e9` (`main` after `git pull --rebase origin main`; includes R297 `c2f09ea0` and R304)
**Console version:** 0.1.72 (no version bump)
**Scope:** measure the built server's cold start, warm start and first
`tools/list` for `--profile=gateway` and `--profile=full`. No startup code,
675 ms gate, p95 limit, Lighthouse threshold, `context-cost-check.mts`, tool
definition or proof recording past numbers changed. A follow-up task owns any
optimisation.

## 1. Method and machine

Script: `console/scripts/coldstart-profile.mts` (short usage comment at the
top; run from `console/`):

```sh
npx tsx scripts/coldstart-profile.mts --runs=20 --report=/tmp/r306.json
```

- **Cold:** fresh child process per run with the production flags
  `--enable-source-maps --max-old-space-size=192 --max-semi-space-size=4`,
  `NODE_ENV=production`, a fresh temporary `AGENT_ENV_HOME`, the repo as
  `AGENT_ENV_WORKSPACE_DIR`, and `AGENT_ENV_STARTUP_DIAGNOSTICS=1`. The V8
  inspector starts profiling before `Runtime.runIfWaitingForDebugger`, and
  samples the startup window (spawn to successful legacy `initialize`,
  protocol `2025-11-25`) and the first `tools/list` window separately.
  Source positions are mapped through `dist-server/server.mjs.map` to
  original functions and files.
- **Warm:** the bundle is imported once in the profiler process (one-time
  import 1,377.1 ms in run 2), then each run calls `createMcpAioApp()`, listens
  on a loopback port, sends `initialize` and `tools/list` using the same warm
  home. One unrecorded warm-up run precedes the 20 recorded runs per profile.
- **Phases:** module load = child `modules-loaded` timestamp; storage open =
  `stores-ready - app-enter`; seed = `seed-done - stores-ready`; app
  routes/setup = `app-ready - seed-done`; HTTP listen = `listening - app-ready`;
  first initialize = client round trip of the successful request. Config/env
  parsing is a separate fresh-process probe that imports a minified bundle of
  `dotenv/config` + `agent-env-mcp-server/src/config.ts` (same 20-run count;
  includes the small probe module compile), because V8 samples of top-level
  bundle evaluation map to `server.mjs`. Tool registry build and schema build
  are CPU sample sums (Zod files, registry functions) and can overlap wall
  phases; legacy `initialize` defers the catalogue parse (R14), so registry and
  schema costs are also reported on the first `tools/list` per profile.
- **Percentiles:** median and nearest-rank p95 over 20 runs per case.
  Inspector self-time (`node:inspector`) and idle/GC frames are excluded from
  the top CPU cost lists; warm profiler stop work is also excluded.
- **Machine:** shared cloud VM, Node v24.22.1, Linux 4.19.0-gvisor x64,
  4 vCPU, 8,192 MB RAM. The VM is slower and noisier than the CI runner:
  repeat medians moved by about 10% and single cold samples varied widely.
  No workload we started was running during the two profiled runs. Two full
  20-run runs were made back to back on 2026-12-19 (14:46 and 14:47 UTC,
  `/tmp/r306-run1b.json` and `/tmp/r306-run2.json`). Detailed tables use run 2;
  section 5 compares the two runs for the "runs twice" gate. The script exits 0
  both times.

## 2. Cold-start phases (20 runs each, run 2)

Times are ms: **median / p95**.

| Phase | gateway (5 entries) | full (388 tools) |
| --- | ---: | ---: |
| **module load** (spawn → modules-loaded) | **588.30 / 783.80** | **618.90 / 740.80** |
| ↳ config and env parsing (isolated probe, inside load) | 33.42 / 40.32 | 33.42 / 40.32 |
| ↳ schema build (Zod, CPU attributed) | 72.49 / 91.02 | 69.53 / 81.87 |
| ↳ tool registry build (CPU attributed) | 3.80 / 5.30 | 2.73 / 5.95 |
| **storage open** (app-enter → stores-ready) | **175.70 / 207.10** | **178.05 / 210.60** |
| seed workspace (stores-ready → seed-done) | 0.65 / 1.00 | 0.60 / 0.90 |
| app routes/setup (seed-done → app-ready) | 17.15 / 29.10 | 17.75 / 23.10 |
| HTTP listen (app-ready → listening) | 7.60 / 16.50 | 7.65 / 12.30 |
| **first initialize** (client round trip) | **71.84 / 98.78** | **75.04 / 94.92** |
| spawn/exec + profiler attach + transport | 4.53 / 8.27 | 4.72 / 8.08 |
| **total cold start** (spawn → initialize) | **893.50 / 1,175.66** | **897.80 / 1,046.09** |

Phase medians do not add exactly to the total median (medians of per-run
values). Cold total includes the V8 inspector attach before module
evaluation; compare with the CI-shaped startup gate in section 6. Config/env
parsing is a subset of module load, not an extra row to add.

### Cold first `tools/list` per profile (run 2)

The tool registry cost is visible per profile. Legacy `initialize` returns
metadata only; the first `tools/list` builds/returns the catalogue.

| First `tools/list` | gateway (5 entries, 9,106 bytes) | full (388 tools, 669,702 bytes) |
| --- | ---: | ---: |
| wall client round trip | 95.36 / 136.00 | 309.38 / 400.36 |
| tool registry build (CPU attributed) | 11.24 / 15.14 | 12.82 / 17.83 |
| schema build (Zod, CPU attributed) | 1.98 / 3.49 | 16.18 / 24.59 |

Registry build CPU is about 11–13 ms for both profiles. The extra full-profile
first `tools/list` wall time comes mostly from the lazy gpt-tokenizer load and
token counting of the large response, response serialization and SSE write
(`gpt-tokenizer` functions and `compileSourceTextModule` for its lazy chunk
are the top CPU costs at 18–27 ms each; `parseLazyCatalogPayload` is 8–9 ms).
These costs are in first `tools/list`, not in startup. The 669,702 bytes are
the wire/SSE response; the measured context prefix for full is 669,625 bytes
and 190,610 r50k tokens (unchanged; section 7).

## 3. Warm-start phases (20 runs each, run 2)

Warm = bundle imported once, config already parsed, new app on a warm home.

| Phase | gateway | full |
| --- | ---: | ---: |
| module load | 0.00 / 0.00 | 0.00 / 0.00 |
| ↳ config and env parsing | 0.00 / 0.00 (parsed once at import; isolated probe 33 ms) | 0.00 / 0.00 (same) |
| ↳ schema build (Zod, CPU attributed) | 1.50 / 3.01 | 0.82 / 2.31 |
| ↳ tool registry build (CPU attributed) | 0.00 / 0.54 | 0.00 / 0.40 |
| **storage open** | **102.75 / 159.70** | **96.55 / 103.80** |
| seed workspace | 0.10 / 0.10 | 0.10 / 0.10 |
| app routes/setup | 5.15 / 6.67 | 3.35 / 4.49 |
| HTTP listen | 0.24 / 0.43 | 0.23 / 0.34 |
| first initialize | 6.28 / 18.20 | 4.83 / 17.76 |
| **total warm start** | **123.92 / 176.91** | **107.28 / 125.62** |

Warm first `tools/list`:

| First `tools/list` | gateway | full |
| --- | ---: | ---: |
| wall client round trip | 8.01 / 18.05 | 74.46 / 117.82 |
| tool registry build (CPU attributed) | 1.23 / 2.40 | 0.83 / 2.40 |
| schema build (Zod, CPU attributed) | 0.29 / 0.95 | 3.33 / 9.01 |

After module load, warm start is dominated by storage open (about 96–103 ms
median) on a warm home. Warm first `tools/list` for full still costs about
74 ms because of response serialization, SSE write, redaction and token/cost
tracing on the 669 KB payload; gateway stays around 8 ms.

## 4. Top cold-start CPU costs and the three largest remaining costs

Run 2 full cold start, total median **897.80 ms**. Top self CPU costs from
the startup profile (inspector/idle/GC excluded):

| Cost | Median self ms | Share of total | Kind |
| --- | ---: | ---: | --- |
| `compileSourceTextModule` (ESM source compile) | 250.48 | 27.9% | module load |
| `compileForInternalLoader` | 23.86 | 2.7% | Node bootstrap / module load |
| top-level bundle evaluation `(anon) [server.mjs]` | 21.08 | 2.3% | module load |
| `(anon) [chunk-MOJDVFJC.mjs]` (unmapped chunk) | 16.15 | 1.8% | module load |
| Zod `init` (core) | 12.49 | 1.4% | schema build |
| undici `__require` | 12.12 | 1.3% | module load |
| `startServer` | 11.67 | 1.3% | HTTP listen / start |
| `(anon) [chunk-2Q46BKG6.mjs]` (Zod chunk) | 8.04 | 0.9% | schema build |
| `normalizeText` (tool search) | 6.55 | 0.7% | module load |
| `decodeUTF8` | 6.41 | 0.7% | module load |

CPU categories for the same run (medians, overlapping wall phases):
module compile/load **276.94 ms** (30.8%), other bundle evaluation/Node
bootstrap 281.05 ms (31.3%), idle waiting on async store/crypto I/O
155.15 ms (17.3%), schema build 69.53 ms (7.7%), GC 44.48 ms (5.0%),
storage-open CPU 18.81 ms (2.1%), tool registry 2.73 ms (0.3%).

The **three largest remaining costs** by wall phase (shares of the 897.80 ms
full cold total; gateway has the same order of costs):

| Rank | Cost | Median ms | Share | Class | Why |
| --- | --- | ---: | ---: | --- | --- |
| 1 | **Module load / ESM compile + link** | 618.90 | **68.9%** | **cacheable** | `compileSourceTextModule` alone is 250.48 ms (27.9%); Node module compile cache / V8 code cache can target repeat starts without changing bytes. |
| 2 | **Storage open** | 178.05 | **19.8%** | **fixed** | Mostly async store init and snapshot signing-key derivation wait (~155 ms idle); stores are needed before serving and skipping key derivation would change security semantics. |
| 3 | **First `initialize` round trip** | 75.04 | **8.4%** | **fixed** | Session creation, validation and response; the legacy catalogue parse is already deferred (R14), so little of this is tool work. |

The three phases account for **97.1%** of the total median (phase medians are
not strictly additive).

**Gain estimate for the top cost only:** enabling a persistent V8 compile
cache for the built entry could avoid most of the 250.48 ms
`compileSourceTextModule` self time on starts after the cache is warm. Rough
estimate: **100–180 ms saved per cold start (about 11–20% of the 898 ms
local total)**, at best; this is an estimate, not a measurement, and nothing
was built. It would **not** change a published number: no tool definition,
catalogue order, prefix hash, token total or USD figure changes because only
code compilation is cached. (It would need a fresh check that the byte-identical
`tools/list` output and the CI gate stay unchanged.)

No gain estimate is given for costs 2 and 3, as requested.

## 5. Repeat run (script runs twice, comparable output)

Run 1b and run 2, both 20 runs per case, same command and machine class:

| Case | Run 1b total median / p95 | Run 2 total median / p95 |
| --- | ---: | ---: |
| cold gateway | 980.89 / 1,185.93 | 893.50 / 1,175.66 |
| cold full | 995.73 / 1,319.35 | 897.80 / 1,046.09 |
| warm gateway | 112.04 / 170.14 | 123.92 / 176.91 |
| warm full | 112.77 / 157.87 | 107.28 / 125.62 |

Key medians, run 1b → run 2: cold module load 662.85 → 588.30 ms (gateway),
665.30 → 618.90 ms (full); storage open 178.20 → 175.70 and 184.35 → 178.05 ms;
first initialize 75.34 → 71.84 and 85.56 → 75.04 ms; config probe 34.87 →
33.42 ms; cold first `tools/list` gateway 119.63 → 95.36 ms, full 308.98 →
309.38 ms (registry 11.65 → 11.24 ms and 12.55 → 12.82 ms; full schema
15.25 → 16.18 ms). The same costs and ordering appear in both runs; the
roughly 10% cold total drift is VM noise.

## 6. Startup gate (5 runs) and 675 ms headroom

Local run on this VM:

```sh
cd console
npx tsx scripts/bench-server.mts --startup-gate --no-write --report=/tmp/r306-gate.json
```

- Cold samples: `1379.09, 1217.97, 1213.98, 1065.06, 1138.41` ms; **median
  1,213.98 ms**, spread 314.03 ms. Local gate exit **1**: only `coldStartMs`
  failed the unchanged 675 ms limit on this slower/noisier VM.
- Other gate metrics passed: RSS after start 197.00 MB (limit 218), RSS after
  100 calls 239.77 MB (limit 270), p95 at 50 clients 211.15 ms (limit 1,000),
  p95 regression −14.59% (limit 5%). Thresholds and samples are unchanged.
- **CI headroom check (T86):** the recorded CI startup-gate medians are
  **342.05 ms** on R297 (`c2f09ea0`) and **477.86 ms** on `62373b89` (round 30
  report). Against the unchanged 675 ms limit that is **332.95 ms** and
  **197.14 ms** of headroom, so **yes, the limit still has at least 150 ms of
  CI headroom**.
- **CI on the R306 commit `402aee66`:** `Server startup and memory gate`
  **success**, job 155831513084: cold samples
  `477.09, 460.20, 476.47, 459.60, 458.82` ms; **median 460.20 ms**, spread
  18.27, stdev 9.46, Node v22.24.0, limit 675 -> **214.80 ms headroom** (also at
  least 150 ms). RSS after start 126.10 MB (limit 218), RSS after 100 calls
  180.30 MB (limit 270), p95 at 50 clients 150.7 ms. This task changes no
  startup code.

Local gate cold time is omitted from the phase tables because it uses the
benchmark's own polling and machine variance; the phase tables use the
profiler's spawn-to-initialize definition.

## 7. Published numbers unchanged

`npx tsx scripts/context-cost-check.mts --live` from `console/`: exit **0**.
All 7 profiles are byte-identical across repeat calls and restart; tokens
match the README table; prefix hashes match
`console/scripts/context-cost-prefix-hashes.json`; full profile 388 tools,
669,625 prefix bytes, 190,610 r50k tokens. No startup source, bundle output,
tool definition or USD figure changed. The top-cost recommendation (compile
cache) would not change these numbers; it is not implemented here.

## 8. Gates and files

- `npx tsx scripts/coldstart-profile.mts --runs=20` twice: exit **0** both
  times; outputs in sections 2–5 are comparable.
- `npx tsx scripts/bench-server.mts --startup-gate --no-write`: exit 1 locally
  only because `coldStartMs` 1,213.98 ms > 675 ms on this VM; memory and p95
  checks pass (section 6).
- `npm test` (console): exit **0** (88 suites).
- `npm run lint` (console): exit **0**.
- `verify:docs` (`agent-env-mcp-server`): exit **0**.
- `check:facts` (`MCP_AIO_DIR=. npm run check:facts`): exit **0**; 0.1.72,
  388 tools in 52 groups, 88 test suites, 7 client profiles.
- `npm run security:scan` (console): exit **0**; high 0, medium 90, source files
  325, `surfacePin=match` (after rebasing on the other round 30 commits; the
  generated report was refreshed once more for the new `catalog-cache.ts` file
  from another chat). The
  generated `console/docs/proof-security/dependency-scan.md` is updated and
  committed: it records the new script's reviewed `child-process-use`
  (`scripts/coldstart-profile.mts:43`, argv arrays, shell off) and
  localhost-only `plain-http-url` entries (`:401,:580`).
- `npx tsx scripts/context-cost-check.mts --live`: exit **0** (section 7).

Files changed:

- `console/scripts/coldstart-profile.mts` (new; measure-only profiler)
- `console/docs/proof/r306-t86-coldstart-profile.md` (this proof, `git add -f`)
- `console/CHANGELOG.md` (entry under `## 0.1.72`, no version bump)
- `console/docs/proof-security/dependency-scan.md` (generated scan report)

CI check-runs on the R306 code+proof commit `402aee66` (read at
2026-12-19 15:17 UTC, 26 check-runs): **22 success**, 2 still running
(`Console widths`, `Operator console`), and 2 failures unrelated to R306:
`Identity and sweep preflight` (the pre-existing R307 identity/version
mismatch: standalone 0.2.0 / `agent-env-mcp-server` vs card 0.1.72 /
`agent-env`, open decision D29) and `Page against the repository` (live site
build `dc2da647...` did not yet match main build `1b72d5d2...`; deploy lag
while other chats pushed). All R306-relevant jobs passed: `Documentation
claims`, `Dependency and surface scan`, `Server startup and memory gate`,
`Context cost claims` and `Context cost live measurement`. This proof update
is a docs-only follow-up commit.
