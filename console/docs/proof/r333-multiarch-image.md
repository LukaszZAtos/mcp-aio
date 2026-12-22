# R333 — the container on arm64 too, with a size budget (proof)

Date: 2026-12-19. Base: `main` at `ae22630f` (R333 code commit; baseline
measurement commit `21282a6e` kept the R330 image unchanged). Product version
unchanged: `0.1.72`, 390 tools in 52 groups, 20 hosts, 6 languages, 88 suites,
7 client profiles. No tool, group, host, language, threshold, startup gate,
conformance baseline or past proof changed; no new workflow file and no new
dependency. No tag was pushed and no image was published to a public registry:
all builds, manifest-list publishing to a local registry and smoke runs happen
in CI only.

## 1. What changed

- `console/Dockerfile` (R333 size cut):
  - The build stage removes `dist-server` source maps after `npm run build`
    (`RUN find dist-server -name '*.map' -delete`); the runtime image carries
    no source maps.
  - The runtime step that ran `chmod -R a-w /app` after the cache pre-warm is
    gone. That `chmod` created a copy-up layer with a second copy of `/app` and
    was the largest avoidable layer. `/app` stays root-owned and `node` runs as
    UID 1000, so `node` cannot write it without the copy-up; the read-only root
    filesystem in `docker-compose.yml` is unchanged.
  - `mkdir -p /data /data/workspace /cache/node` and the first `chown` are
    merged into the pre-warm step. The warm compile cache path `/cache/node`
    and the `.prewarmed` marker are kept; the cache is still pre-warmed in the
    image and seeded into the writable `/cache` volume at run time.
- `.github/workflows/ci.yml` (`Console container image` job only, no new
  workflow):
  - Enables arm64 emulation with `tonistiigi/binfmt --install arm64`, starts a
    local registry on `localhost:5000` inside the job, and creates a
    `docker-container` buildx builder with host networking and HTTP allowed for
    that local registry.
  - Builds `console/Dockerfile` with `docker buildx build` for
    `linux/amd64` and `linux/arm64`, pushes both under one manifest list tag
    `localhost:5000/mcp-aio-console:ci` (local registry only, never public),
    and checks that the manifest list contains exactly `linux/amd64` and
    `linux/arm64`. `--provenance=false` keeps attestation manifests out of the
    two-entry list.
  - Loads each platform into the daemon from the same build cache for the
    existing amd64 smoke checks and for the arm64 smoke checks.
  - Prints image size, layer count and top layers for amd64, checks the size of
    both platform images against the budget, and fails the job when either
    image exceeds `IMAGE_SIZE_BUDGET_BYTES = 85,000,000` bytes (85.0 MB).
  - Runs the same smoke checks on the arm64 variant under QEMU: Docker health
    `healthy`, `GET /api/health` -> 200, `POST /mcp` without a token -> 401
    with auth on, and `doctor --container` counts matching `src/facts.ts`
    (version `0.1.72`, 390 tools, 52 groups, 20 hosts, 6 languages, cache on).
  - Removes the local registry and buildx builder at the end of the job.
- `console/docs/doctor.md`: records the 85,000,000-byte (85.0 MB) image size
  budget per platform and describes the manifest list and arm64 smoke.

## 2. Measurements before and after

All image measurements are from real CI runs on Ubuntu runners (`ubuntu-latest`)
with `console/Dockerfile`; this VM has no Docker daemon. The baseline was
measured first on unchanged image code (commit `21282a6e`, job `155915379800`);
the final measurements are from job `155924371501` on commit `ae22630f`.

| Metric | Before (baseline) | After (amd64) | After (arm64) |
| --- | ---: | ---: | ---: |
| Image size (bytes) | 89,828,367 | 76,846,836 | 76,551,090 |
| Image size (MB, decimal) | 89.83 MB | 76.85 MB | 76.55 MB |
| Layer count | 12 | 11 | 11 |
| Local start-to-healthy | 6,456 ms | 7,745 ms | 10,840 ms (QEMU) |
| Budget | — | 85,000,000 bytes (85.0 MB) | 85,000,000 bytes (85.0 MB) |
| Budget result | — | pass (8,153,164 bytes under) | pass (8,448,910 bytes under) |

The amd64 image shrank by 12,981,531 bytes (12.98 MB, 14.45%).
The arm64 image is 295,746 bytes smaller than the final amd64 image.
The dominant layer is the base `node:24-alpine` layer in both images
(57,669,609 bytes, 57.67 MB); it is the Node base runtime and is not an
avoidable layer in this change.

"Local start-to-healthy" is the CI timer from `docker run -d` to Docker health
status `healthy`. The image is built locally in CI and is not pulled from a
public registry (publishing is forbidden by the task), so a remote registry
pull is not included; the arm64 value includes QEMU emulation. The arm64
container health status was `healthy` after 10,840 ms.

### 2.1 Baseline layer list (12 layers, top five by stored layer bytes)

Baseline job `155915379800` lines:

```text
image size bytes: 89828367 (89.83 MB)
layer count: 12
rootfs layers: 12 sum layer bytes: 89815032
top layer 2: 57669609 bytes (57.67 MB) RUN /bin/sh -c addgroup -g 1000 node     && adduser -u 1000 -G node -s /bin/sh -D node     && apk add --no-cache         libatomic         l
top layer 12: 10588826 bytes (10.59 MB) RUN /bin/sh -c sh bin/prewarm-cache.sh && chown -R node:node /cache && chmod -R a-w /app # buildkit
top layer 10: 7867738 bytes (7.87 MB) COPY /src/console/dist-server ./dist-server # buildkit
top layer 6: 6576849 bytes (6.58 MB) RUN /bin/sh -c apk add --no-cache git # buildkit
top layer 1: 3873817 bytes (3.87 MB) ADD alpine-minirootfs-3.25.1-x86_64.tar.gz / # buildkit
pull-to-healthy (local start to healthy; image built locally): 6456 ms
```

| Layer | Bytes | Size | What it is |
| ---: | ---: | ---: | --- |
| 2 | 57,669,609 | 57.67 MB | Base `node:24-alpine` layer (Node runtime and base packages) |
| 12 | 10,588,826 | 10.59 MB | `prewarm-cache.sh` + `chown /cache` + `chmod -R a-w /app` copy-up |
| 10 | 7,867,738 | 7.87 MB | `COPY dist-server` (with source maps) |
| 6 | 6,576,849 | 6.58 MB | `apk add --no-cache git` |
| 1 | 3,873,817 | 3.87 MB | `alpine-minirootfs` base |

### 2.2 After layer list (11 layers, amd64, top five)

Final job `155924371501` lines:

```text
image size budget: 85000000 bytes
image size (amd64): 76846836 bytes (76.85 MB)
layer count (amd64): 11
image size (arm64): 76551090 bytes (76.55 MB)
layer count (arm64): 11
rootfs layers: 11 sum layer bytes: 76834743
top layer 2: 57669609 bytes (57.67 MB) RUN /bin/sh -c addgroup -g 1000 node     && adduser -u 1000 -G node -s /bin/sh -D node     && apk add --no-cache         libatomic         l
top layer 6: 6576858 bytes (6.58 MB) RUN /bin/sh -c apk add --no-cache git # buildkit
top layer 10: 4729113 bytes (4.73 MB) COPY /src/console/dist-server ./dist-server # buildkit
top layer 1: 3873817 bytes (3.87 MB) ADD alpine-minirootfs-3.25.1-x86_64.tar.gz / # buildkit
top layer 9: 1969077 bytes (1.97 MB) COPY /src/console/dist ./dist # buildkit
pull-to-healthy (local start to healthy; image built locally): 7745 ms
```

| Layer | Bytes | Size | What it is |
| ---: | ---: | ---: | --- |
| 2 | 57,669,609 | 57.67 MB | Base `node:24-alpine` layer (dominant; unchanged) |
| 6 | 6,576,858 | 6.58 MB | `apk add --no-cache git` |
| 10 | 4,729,113 | 4.73 MB | `COPY dist-server` (source maps removed; 3.14 MB smaller) |
| 1 | 3,873,817 | 3.87 MB | `alpine-minirootfs` base |
| 9 | 1,969,077 | 1.97 MB | `COPY dist ./dist` (client bundle) |

The old 10.59 MB `prewarm-cache.sh`/`chmod` layer is gone. The merged
`mkdir`/`chown`/pre-warm layer now falls below the top five (under 1.97 MB),
while `/cache/node` and its pre-warmed cache remain in the image. The
`dist-server` layer fell from 7.87 MB to 4.73 MB after source maps moved out of
the runtime stage. The base Node layer (57.67 MB) still dominates.

## 3. CI job log lines: manifest list, budget and both platforms

Final job `155924371501` on commit `ae22630f` (timestamp prefix omitted):

```text
installing: arm64 OK
local manifest list tag: localhost:5000/mcp-aio-console:ci
manifest list mediaType: application/vnd.oci.image.index.v1+json
manifest platform: linux/amd64 digest: sha256:27bc1583d0ee9 mediaType: application/vnd.oci.image.manifest.v1+json
manifest platform: linux/arm64 digest: sha256:4733bb627a873 mediaType: application/vnd.oci.image.manifest.v1+json
image size budget: 85000000 bytes
image size (amd64): 76846836 bytes (76.85 MB)
layer count (amd64): 11
image size (arm64): 76551090 bytes (76.55 MB)
layer count (arm64): 11
```

Amd64 smoke in the same job:

```text
container health: healthy
auth check: GET /api/health -> 200, POST /mcp without token -> 401
ok   health: http://127.0.0.1:3000/api/health answered HTTP 200 in 27 ms
ok   version: 0.1.72 (health and /server-card agree)
ok   tools: 390 tools
ok   groups: 52 groups
ok   hosts: 20 hosts
ok   languages: 6 languages (pl, en, de, es, fr, uk)
ok   cache: on (/cache/node, pre-warmed and writable)
container doctor counts match src/facts.ts: version=0.1.72 tools=382 groups=52 hosts=20 languages=6 cache=on
runtime assets: eval scenarios=20, stdio=/app/dist-server/stdio.mjs
gateway tools: code_mode_exec, submit_feedback, tool_describe, tool_dispatch, tool_search
tool_search matches: memory_set, memory_cross_pollinate, ephemeral_memory_sweeper_scan
tool_search result: ok
image bytes: 76846836
```

Arm64 smoke under QEMU in the same job:

```text
arm64 container health: healthy after 10840 ms
architecture: arm64
{"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72","geminiConfigured":false,"aiConfigured":false,"defaultProviderId":"gemini"}
arm64 auth check: GET /api/health -> 200, POST /mcp without token -> 401
ok   health: http://127.0.0.1:3000/api/health answered HTTP 200 in 490 ms
ok   version: 0.1.72 (health and /server-card agree)
ok   tools: 390 tools
ok   groups: 52 groups
ok   hosts: 20 hosts
ok   languages: 6 languages (pl, en, de, es, fr, uk)
ok   cache: on (/cache/node, pre-warmed and writable)
arm64 container doctor counts match src/facts.ts: version=0.1.72 tools=382 groups=52 hosts=20 languages=6 cache=on
```

The arm64 smoke checked `/app/dist-server/stdio.mjs` exists and
`/app/dist-server/stdio.mjs.map` does not exist. The job passed
(`Console container image`: success, job `155924371501`).

## 4. Gates and scope

- Local: `npm run lint`, `verify:docs`, `check:facts`, `verify:generated` and
  `npm test` on the final tree.
- CI: `Console container image` job builds and publishes the local manifest
  list, checks both image sizes against the 85,000,000-byte budget, and passes
  the amd64 and arm64 smoke checks. The job log is the source of the numbers
  above.
- No public registry push, no new tag, no second workflow file. No new
  dependency. No change to the 390 tools, 52 groups, 20 hosts, 6 languages,
  thresholds, startup gate, conformance baseline or past proofs.
