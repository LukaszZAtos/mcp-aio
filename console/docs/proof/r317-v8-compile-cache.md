# R317 — V8 compile cache for the server start (proof)

Date: 2026-12-19. Base: `main` at `f1cbbe51` (after R320; includes R310 to
R320). The measured bundle was built at `dfe8479f` just before the rebase;
between `dfe8479f` and `f1cbbe51` only `schema-tokens.generated.ts` changed in
server sources (10 lines), so the startup structure is the same. Product
version unchanged: `0.1.72`, 384 tools in 52 groups, 88 suites, 7 client
profiles. The 675 ms startup limit, p95 limits,
`console/scripts/context-cost-check.mts`, conformance baseline, past proofs
and workflows are unchanged.

## 1. Question and method

R306 / T86 measured the cold start and estimated that a persistent V8 compile
cache could save 100 to 180 ms per cold start. This task measures that claim
with Node's own compile cache, on the same machine and with the same run count
for both states.

The measurement uses `console/scripts/coldstart-profile.mts`, the R306 phase
profiler, with one new optional flag:

```
--compile-cache=<dir>
```

The flag sets `NODE_COMPILE_CACHE` for the fresh server child only. Without the
flag, the child environment has `NODE_COMPILE_CACHE` removed, so the cache is
off. The default script behaviour, phases, 20-run count and report format stay
the same; the report also records `compileCacheDir` (`null` when off).

The measured server is the bundle built by `npm run build:server` from
`console/server.ts` at this commit. The new server code flushes the cache at
the listening step only when `NODE_COMPILE_CACHE` is set (section 3).

Commands from `console/`:

```
npm run build:server
npx tsx scripts/coldstart-profile.mts --runs=20 --report=/tmp/r317-r2-nocache.json
npx tsx scripts/coldstart-profile.mts --runs=20 --compile-cache=/tmp/r317-r2-cache --report=/tmp/r317-r2-cache.json
npx tsx scripts/coldstart-profile.mts --runs=20 --report=/tmp/r317-r2-nocache2.json
npx tsx scripts/coldstart-profile.mts --runs=20 --compile-cache=/tmp/r317-r2-cache --report=/tmp/r317-r2-cache2.json
```

Before the recorded cache runs, one unrecorded run with the same cache
directory populated the cache. This separates the steady-state cached start
from the first-start write cost (section 3).

Machine: shared cloud VM, Node v24.22.1, Linux 7.0.0-38-generic x64, 2 vCPU,
3,911 MB RAM. This is a smaller VM than R306's 4 vCPU / 8,192 MB machine, and
its absolute no-cache module load is lower (about 300 to 335 ms here vs
R306's 588 to 619 ms). Compare the two states inside this proof, not across
R306's absolute numbers. As in R306, single cold samples vary; the machine is
shared and noisy. The two paired runs below check repeatability.

Cold is a fresh child process with the production flags
`--enable-source-maps --max-old-space-size=192 --max-semi-space-size=4`,
`NODE_ENV=production`, a fresh temporary `AGENT_ENV_HOME`, the V8 inspector
attached before module evaluation, and spawn-to-first-successful-`initialize`
as the total. Module load is the child's `modules-loaded` startup diagnostic.
Warm runs reuse the profiler process and are not part of this question.

## 2. Cold start and module load, 20 runs per case

Times are ms: **median / p95**. Delta is cached minus no-cache; a negative
delta is a saving.

### Run 1

| Case | Phase | No cache | Cache | Delta | Saving |
| --- | --- | ---: | ---: | ---: | ---: |
| gateway | module load | 335.30 / 360.00 | 223.75 / 251.30 | −111.55 / −108.70 | −33.3% / −30.2% |
| gateway | cold total | 556.98 / 584.04 | 441.08 / 499.69 | −115.90 / −84.35 | −20.8% / −14.4% |
| full | module load | 324.25 / 359.00 | 232.00 / 270.30 | −92.25 / −88.70 | −28.5% / −24.7% |
| full | cold total | 542.83 / 577.83 | 452.47 / 498.93 | −90.36 / −78.90 | −16.6% / −13.7% |

### Run 2 (repeat, same machine, same 20 runs per case)

| Case | Phase | No cache | Cache | Delta | Saving |
| --- | --- | ---: | ---: | ---: | ---: |
| gateway | module load | 308.60 / 368.10 | 256.75 / 295.90 | −51.85 / −72.20 | −16.8% / −19.6% |
| gateway | cold total | 531.87 / 641.02 | 492.73 / 562.37 | −39.14 / −78.65 | −7.4% / −12.3% |
| full | module load | 312.15 / 419.90 | 256.70 / 290.20 | −55.45 / −129.70 | −17.8% / −30.9% |
| full | cold total | 538.36 / 702.87 | 516.28 / 553.91 | −22.08 / −148.96 | −4.1% / −21.2% |

Every one of the eight case/phase comparisons in the two pairs shows a
saving. The observed saving is:

- **Cold total median:** gateway 39 to 116 ms (average about 78 ms); full 22
  to 90 ms (average about 56 ms). Overall range 22 to 116 ms, average about 56
  to 78 ms (about 8 to 17% of cold total).
- **Module load median:** gateway 52 to 112 ms (average about 82 ms); full 55
  to 92 ms (average about 74 ms).
- **p95:** cold total saving 79 to 149 ms; module load saving 72 to 130 ms.

Run 2 was noisier (its full p95 no-cache sample was 702.87 ms), so its median
cold-total saving is smaller than run 1 even though its p95 saving is larger.
The direction is the same in both pairs: the cache helps module load and cold
total in both profiles. Other phases did not show a consistent change, as
expected: in run 1 storage open median was 118.80 ms (no cache) vs 115.15 ms
(cache) for gateway and 115.20 vs 122.85 ms for full; first initialize was
57.00 vs 55.22 ms and 55.76 vs 58.86 ms. The cache affects module
compile/load, not storage or the initialize round trip.

**Verdict on the R306 estimate:** the cache does help, but the measured cold
total saving at the median is about 22 to 116 ms across the two pairs (average
about 56 to 78 ms; p95 savings reach 149 ms), not a steady 100 to 180 ms. The
top of the R306 estimate is not proven here; this smaller VM also starts with
lower absolute module load. A reasonable expected saving is tens of
milliseconds, not a guaranteed 100 ms.

## 3. What the cache costs

### Where it is stored and how big it is

Node stores the cache under the directory named by `NODE_COMPILE_CACHE` in a
version/architecture subdirectory. For this measurement the path is
`/tmp/r317-r2-cache/v24.22.1-x64-964aae3f-83388303/` with hash-named files.
A direct server start (not the profiler) with an empty cache directory wrote
**8 files, 2,022,336 bytes (1.93 MiB)** for the Node v24.22.1 x64 server:
the main bundle entry is 1,590,964 bytes, the largest startup chunk is
403,868 bytes, and six smaller chunks make up the rest. The directory block
size reported by `du` is 2.0 MB. The profiling script adds two small entries
for its config/env probe (36,164 and 884 bytes), so its directory has 10 files
and is still 2.0 MB.

The cache contains V8 compiled-code data, not response data, tools, prefix
hashes or token totals. No tool definition, catalogue, token count or cost
figure changed.

### First start and steady state

A first start with an empty cache compiles the modules normally, then writes
the cache. Server cache files are written at the listening step by
`flushCompileCache()` in `console/server.ts`; without that call a long-running
server does not write them on SIGTERM (measured: before the call, the server
child left no server cache file after the profiler's SIGTERM; after the call,
the 8 server files appear). `flushCompileCache()` is synchronous and runs
before the server answers `initialize`.

Measured cost on first start:

- Fresh cache direct start: `listening` at 594.2 ms, `compile-cache-flush` at
  595.4 ms, so the write paid **about 1.2 ms** (gateway-shaped startup on this
  VM). A warm-cache start's flush was 0.3 ms and changed nothing.
- One fresh-cache profiler start (`--runs=1`) recorded gateway cold total
  594.50 ms, and the full run after that cache was warm recorded 496.70 ms.
  The single gateway sample is inside the no-cache spread; the first start
  pays the normal compile plus the cache write, not a second compile.
- If the cache directory is on slow storage, the write time grows; it is still
  paid once per deployed build (the first start), not on every start.

### Node version change and file changes

The cache subdirectory name includes the Node version, architecture and
platform hash: `v24.22.1-x64-964aae3f-83388303`. A Node upgrade or a different
architecture uses a different subdirectory; the old subdirectory is not read
and stays on disk until an operator removes it. The first start on the new
Node version misses the cache, compiles and writes a new set of entries.
Changed chunk names or bundle content similarly miss and write new entries;
cache hits are validated against the source, so stale bytecode is not used.
Old files from previous builds are not deleted automatically; prune the cache
directory on deploy if it matters.

### Read-only home or a container with no writable home

The cache location comes only from `NODE_COMPILE_CACHE`; it does not use
`HOME`. A read-only home does not block the cache if the cache directory is a
writable path. If the cache path itself is missing or not writable (tested
with a read-only cache directory and `NODE_DEBUG_NATIVE=COMPILE_CACHE`), Node
prints `Cannot create cache directory: permission denied` only with that debug
flag, skips the cache, writes no files, and the server starts normally.
`getCompileCacheDir()` is then undefined, so the server skips the flush call.
The same holds for a container with no writable home: keep
`NODE_COMPILE_CACHE` unset (cache off, the default) or mount a writable cache
directory; a read-only mount turns the cache off with no server failure. The
flush call is wrapped in a `try/catch`, so a full or read-only cache directory
does not stop startup.

## 4. Decision

**Adopt it, opt-in, with the cache off by default.**

- Enable with Node's standard environment variable, for example
  `NODE_COMPILE_CACHE=/var/cache/mcp-aio-v8 npm start`. When the variable is
  unset, Node does not create a cache and the new server code skips the flush
  after one environment check; the startup path is otherwise identical.
- `console/scripts/coldstart-profile.mts` has the optional
  `--compile-cache=<dir>` flag for measuring both states with the same script.
- `console/server.ts` flushes the cache only when `NODE_COMPILE_CACHE` is set
  and Node reports a cache directory. The helper is loaded through
  `createRequire` and checked at runtime, so Node versions without these
  helpers still import and start the server; on such a version the check finds
  no helper and the server runs without a cache.
- The cache is not enabled in CI, in the startup gate, in the Docker image, in
  `console/package.json` or in any workflow. No threshold or baseline changed.

The measured cold-total saving is **about 22 to 116 ms at the median** across
the two pairs (average about 56 to 78 ms; p95 savings 79 to 149 ms), and the
module-load saving is **about 52 to 112 ms** at the median. The first start
pays about 1.2 ms to write about 2.0 MB, and a read-only cache path turns the
cache off safely.

## 5. Files and gates

Changed files:

- `console/server.ts`: opt-in `flushCompileCache()` at listening when
  `NODE_COMPILE_CACHE` is set and Node exposes a cache directory; diagnostic
  label `compile-cache-flush` when startup diagnostics are on.
- `console/scripts/coldstart-profile.mts`: optional `--compile-cache=<dir>`
  flag, off by default; removes `NODE_COMPILE_CACHE` from child environments
  when the flag is absent; records `compileCacheDir` in the report.
- `console/docs/proof/r317-v8-compile-cache.md`: this proof.
- `console/CHANGELOG.md`: R317 entry under `## 0.1.72`.
- `console/docs/proof-security/dependency-scan.md`: regenerated because source
  lines and line numbers moved; counts are `high=0 medium=90 files=328
  packages=391` (the two `coldstart-profile.mts` medium groups stay accepted).

Local gates after the change:

| Gate | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`, exit 0) |
| `cd console && npm test` | pass (exit 0; all suites, including context-cost and site build identity tests) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass: links, numbers and versions match |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | pass: 0.1.72, 384 tools / 52 groups, 88 suites, 7 profiles |
| `cd console && npm run security:scan` | pass: `high=0 medium=90 files=328 packages=391`; surface pin and manifest match; report regenerated |

The startup gate (`Server startup and memory gate`) runs in CI with the cache
off, as before. Its result on this commit is reported with the check-runs in
the chat; the local gate is the same command and thresholds, unchanged.

## 6. Risk to watch

Watch the cache directory after each deploy: old chunk entries from previous
builds stay until removed and make the directory grow. Prune the cache on
deploy or use a fresh cache directory per release. A read-only cache mount
does not fail the server, but it silently gives no saving, so check that the
directory is writable.
