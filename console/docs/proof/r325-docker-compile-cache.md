# R325 — start-up compile cache in the console image (proof)

Date: 2026-12-19. Base: `main` at `b5aa31db` (after R324; measured runtime built
at `6086a2e3`; between them no server, entrypoint, Dockerfile or runtime source
changed). Product version unchanged:
`0.1.72`, 386 tools in 52 groups, 88 suites, 7 client profiles. No threshold,
startup gate, conformance baseline, server code or past proof changed.

## 1. What changed

- `console/Dockerfile`: sets `NODE_COMPILE_CACHE=/cache/node` in the runtime
  stage. Creates `/cache/node`, starts the built server once at build time with
  a temporary home and no token, then hands `/cache` to the `node` user. A
  failed pre-warm removes `/cache/node` and does not fail the build.
- `console/bin/prewarm-cache.sh`: the build-time pre-warm step. It starts the
  real entrypoint with a temporary home, waits for the health endpoint (the
  server flushes the compile cache at listening, R317), stops the server,
  removes the temporary home, writes an empty `.prewarmed` marker, and checks
  the cache directory exists and holds files. On failure it removes the cache
  directory and exits 0.
- `console/docker-compose.yml`: sets `NODE_COMPILE_CACHE=/cache/node`, keeps
  the root filesystem read-only, and mounts a named volume `mcp-aio-cache` at
  `/cache`. A new empty volume is seeded from the image `/cache` directory, so
  a fresh deploy starts with the pre-warmed cache for that image's Node
  version. `/data` is separate, so the cache never mixes with tokens or state.
- `console/bin/entrypoint.mjs`: when `NODE_COMPILE_CACHE` is set, checks that
  the cache directory exists, has the `.prewarmed` marker and is writable before
  the server starts. If a check fails, it logs one line, removes
  `NODE_COMPILE_CACHE` from the child environment and starts the server without
  the cache. It also removes cache subdirectories that do not match the running
  Node version (`v<version>-<arch>-`). When `NODE_COMPILE_CACHE` is unset, the
  function returns before any file access, so the default startup path is
  unchanged.

The cache holds compiled JavaScript code only. The pre-warm uses a temporary
home, sets no UI token or other secret, and removes the temporary home after
the stop. No token, state, response or tool definition goes into `/cache`.

## 2. Container cold-start measurement

Machine: the shared cloud VM, Linux x64, 2 vCPU, 3,911 MB RAM. Image runtime
Node: v24.24.0 x64 from `node:24-alpine`.

This VM has no Docker daemon and no subordinate ID mapping for rootless Docker
(recorded in `console/docs/operator-runbook.md`). The real image build and
container smoke test are the CI job `Console container image` (reported with
the check-runs in the chat). For local timing, I built the same runtime file
set as `console/Dockerfile` into a `node:24-alpine` root filesystem and ran the
pre-warm script inside it with the image Node. Each run started the entrypoint
from a fresh data directory and temporary directory under `unshare` with
`chroot`. The same wrapper ran both states, so the comparison is between the
two states; the wrapper adds a fixed start cost to both.

Time is from process spawn to the first HTTP 200 `initialize` answer on `/mcp`
with `protocolVersion: 2025-11-25`. Cache state sets `NODE_COMPILE_CACHE` to
`/cache/node`; no-cache state leaves it unset. Ten runs per state, one after
the other, same root filesystem and same server bundle.

| State | Runs | Median | p95 | Min | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| No cache | 10 | 533.38 ms | 618.99 ms | 467.54 ms | 618.99 ms |
| Pre-warmed cache | 10 | 431.40 ms | 454.46 ms | 388.08 ms | 454.46 ms |
| **Saving** | | **101.98 ms (19.1%)** | **164.53 ms (26.6%)** | | |

Raw samples, cache (ms): 444.80, 454.46, 445.82, 406.02, 396.88, 424.48,
451.36, 420.71, 388.08, 438.32.
Raw samples, no cache (ms): 493.20, 467.54, 509.53, 539.56, 512.17, 527.19,
539.74, 539.94, 570.20, 618.99.

One validation pair before the recorded runs (not in the table) gave 451.65 ms
with the cache and 534.81 ms without the cache. The container saving is in the
same range as the R317 host measurement: a cold-total median saving of about
102 ms and a p95 saving of about 165 ms on this VM. The no-cache p95 includes
the slowest sample (618.99 ms); the cached samples stay tight (388 to 455 ms).

## 3. Cache size, marker and version directory

Measured in the image rootfs after the pre-warm step:

| Item | Value |
| --- | --- |
| Cache path | `/cache/node` |
| Node version | v24.24.0 x64 |
| Version subdirectory | `v24.24.0-x64-964aae3f-0` |
| Cache files (without marker) | 9 |
| Cache bytes (files) | 2,026,900 bytes (1.93 MiB) |
| Marker | `.prewarmed`, 0 bytes |
| Total files with marker | 10 |
| Directory size on disk | 2.0 MB |

The 9 files are the server cache entries (8 files, as in R317) plus one entry
for the container entrypoint module. The version subdirectory name includes
the Node version, architecture and platform hash. A new image with a new Node
version has its own pre-warmed subdirectory. A named volume from an older image
is pruned at container start: cache subdirectories that do not match the
running Node version are removed. In a test run, a planted
`v22.1.0-x64-dead` subdirectory was removed with the log line
`[compile-cache] pruned v22.1.0-x64-dead (running Node v24.24.0 x64)`; the
matching `v24.24.0-x64-964aae3f-0` subdirectory and all 10 files stayed.

Build-time pre-warm cost: the build starts the server once through the real
entrypoint, waits for health, and stops it. The R317 first-start write cost is
about 1.2 ms for the server flush at listening. The pre-warm uses a temporary
home and writes no state into the image. The cache layer adds about 2.0 MB to
the image; the compose volume has the same size after seeding.

## 4. Read-only mount and pre-warm failure

Read-only cache mount: I bind-mounted the pre-warmed cache read-only at
`/cache` inside the namespace and started the entrypoint with
`NODE_COMPILE_CACHE=/cache/node`. The entrypoint logged
`[compile-cache] cache directory /cache/node is not writable; starting without
the compile cache`, the server started normally, and the first `initialize`
answer was HTTP 200 with `protocolVersion`. The cache directory was unchanged
(10 files before and after, byte-identical comparison). The container starts
normally and does not save cache files.

Pre-warm failure: I removed the `.prewarmed` marker from the writable cache
directory and started with `NODE_COMPILE_CACHE=/cache/node`. The entrypoint
logged `[compile-cache] cache directory /cache/node has no pre-warmed cache
marker; starting without the compile cache`; the server started and answered
`initialize` with HTTP 200 in 526.80 ms, and the cache files were unchanged.
The build script also removes `/cache/node` on any pre-warm failure, so a
failed pre-warm gives the same result: the server starts without the cache.

Default path without `NODE_COMPILE_CACHE`: the ten no-cache runs had no
`[compile-cache]` log line and left the cache directory at 10 files and
2,026,900 bytes. The entrypoint makes no file access when the variable is
unset.

## 5. Files and gates

- `console/Dockerfile`
- `console/docker-compose.yml`
- `console/bin/entrypoint.mjs`
- `console/bin/prewarm-cache.sh`
- `console/docs/proof/r325-docker-compile-cache.md`
- `console/CHANGELOG.md`

| Gate | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`, exit 0) |
| `cd console && npm test` | pass (exit 0; all suites) |
| `cd agent-env-mcp-server && npm run verify:docs` | pass: links, numbers and versions match |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | pass: 0.1.72, 386 tools / 52 groups, 88 suites, 7 profiles |
| `cd console && npm run security:scan` | pass: `high=0 medium=91 files=329 packages=391`; no new finding from this change; report unchanged |
| Image build and container smoke | CI `Console container image` job; result reported in chat |
| Container starts and answers `initialize` | pass locally in the namespace runs above (HTTP 200) and in the CI smoke test |

## 6. Risk to watch

A named volume keeps cache files from older builds with the same Node version
until they are removed; Node validates sources and does not use stale bytecode,
but old entries can grow the volume. Prune the cache volume on deploy if its
size matters. A read-only cache mount gives no saving, as shown above.
