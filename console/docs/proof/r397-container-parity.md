# R397: container image parity — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.74` (no version bump in R397). No publish, tag or force push. The npm
publish rows, release workflow, `release-public-keys.json`, site, RAG code,
auto-update code and console chunk work were not touched.

## 1. Docker rows now run for real

Changed: `.github/workflows/ci.yml`. The `Host install matrix` job builds the
console image itself with `docker build --tag mcp-aio-console:ci --file
console/Dockerfile .` when a Docker daemon is available, then runs
`node console/scripts/install-matrix.mjs`. When the daemon is missing, the
build step and the matrix print `SKIP` with the reason `no Docker daemon on
this runner` and exit 0. When Docker is present, a missing image or a broken
row fails the job; there is no skip for a missing image.

Changed: `console/scripts/install-matrix.mjs`. With Docker present and the
image built, the Docker rows are now:

- `docker run --rm mcp-aio-console:ci --help`
- a real container start (`docker run -d --read-only --tmpfs /tmp` with test
  data/cache volumes and a test token), waiting for `/api/health`
- `/mcp` `tools/list` for all 7 profiles, plus the image/local build parity
  check from `console/scripts/docker-parity.sh`
- tool/group count and 7-prefix-hash parity with the local console build; any
  difference fails the job

Changed: `console/bin/entrypoint.mjs`. `--help` and `-h` now select the
bundled stdio CLI path (`dist-server/stdio.mjs --help`), so `docker run --rm
<image> --help` prints the CLI help and exits 0 instead of starting the server.

## 2. Shell parity check and local dry run

New: `console/scripts/docker-parity.sh`. It starts the local console build and
the container from the image, calls `/api/overview` for the tool/group counts
and `/mcp?profile=<profile>` `tools/list` for all 7 profiles, and compares the
counts and ordered-prefix hashes (`sha256(JSON.stringify(tools))`). Options:
`--dry` (local build only, print the Docker plan), `--build`, `--no-build`,
`--image <tag>`. A runner without a Docker daemon prints `SKIP docker parity:
no Docker daemon on this runner; Docker rows cannot run` and exits 0.

Local dry run command and output:

```sh
bash console/scripts/docker-parity.sh --dry
```

```text
DRY docker parity: local build measured; no Docker daemon or image was used
LOCAL tools=382 groups=52
LOCAL tools/list full tools=382
LOCAL hash gateway=41e0a0a4dc4879cb5d172586c91e904d72c8bddfeed0701f43e6e1a8bd458ba8
LOCAL hash minimal=cd54b065c788a041f4a809a7490ccc58d1e732006c18791ba19fb4fdc7f1992d
LOCAL hash coding=ac9a4fd7e286e2d7044c8fbdf192dbbc1b08208c16aec7cc0d6a5680a964487f
LOCAL hash orchestrator=6838e61194dede72bdfc304ce9cfa5d93067db74d495cb1bbf9ab461a4f4f130
LOCAL hash research=5ab0e9ca901d214e4b1a81d248fd4c14cd1a5368337d1751db2b3038b201d961
LOCAL hash ops=a6a582346ddaf0aed7182570aa21a96deeb084a07878be0129cd3dc96048091e
LOCAL hash full=952afbf278a93dca9fbeccd05e3d415aca7f672d7f90c79088f0966cbc4eaa96
DRY plan: docker build -t mcp-aio-console:ci -f console/Dockerfile .
DRY plan: docker run --rm mcp-aio-console:ci --help
DRY plan: docker run -d --read-only --tmpfs /tmp -e AGENT_ENV_UI_TOKEN=<test> -p 127.0.0.1:<port>:3000 mcp-aio-console:ci
DRY plan: compare /api/overview tools/groups and 7 tools/list prefix hashes with the local values above
DRY PASS docker parity: local tools=382 groups=52, 7 prefix hashes recorded; no Docker calls made
```

Local `node console/bin/entrypoint.mjs --help` printed the CLI usage and exited
0; the dry run exited 0.

## 3. Image and local build numbers

Manual dispatch of `ci.yml` on `main` at `6ebe50c8bfb44704b9f0dd3b116131d737438e7d`
(run [50633781124](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50633781124),
job `Host install matrix` [156241807137](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50633781124/job/156241807137)):
the job built the image in the same job with `docker build --tag
mcp-aio-console:ci --file console/Dockerfile .`:

```text
image sha256:d09862737de0d1c5f6da9dfdb1bec2715b6f9925ce74e760b6d6632696971bf0 76995130 bytes
```

The image and the local build both measured the same numbers and all 7 prefix
hashes matched:

| Build | Tools | Groups | Full-profile `tools/list` | Prefix hashes matching |
| --- | --- | --- | --- | --- |
| Image (`mcp-aio-console:ci`) | 382 | 52 | 390 tools | 7/7 |
| Local build (`console/dist-server`) | 382 | 52 | 390 tools | 7/7 |

Job log lines (timestamps removed):

```text
OK docker run --rm mcp-aio-console:ci --help: container printed help
OK docker start: image answered /api/health and /mcp tools/list for 7 profiles
LOCAL tools=382 groups=52
LOCAL tools/list full tools=382
LOCAL hash gateway=41e0a0a4dc4879cb5d172586c91e904d72c8bddfeed0701f43e6e1a8bd458ba8
LOCAL hash minimal=cd54b065c788a041f4a809a7490ccc58d1e732006c18791ba19fb4fdc7f1992d
LOCAL hash coding=ac9a4fd7e286e2d7044c8fbdf192dbbc1b08208c16aec7cc0d6a5680a964487f
LOCAL hash orchestrator=6838e61194dede72bdfc304ce9cfa5d93067db74d495cb1bbf9ab461a4f4f130
LOCAL hash research=5ab0e9ca901d214e4b1a81d248fd4c14cd1a5368337d1751db2b3038b201d961
LOCAL hash ops=a6a582346ddaf0aed7182570aa21a96deeb084a07878be0129cd3dc96048091e
LOCAL hash full=952afbf278a93dca9fbeccd05e3d415aca7f672d7f90c79088f0966cbc4eaa96
IMAGE tools=382 groups=52
IMAGE tools/list full tools=382
HASH gateway image=41e0a0a4dc4879cb5d172586c91e904d72c8bddfeed0701f43e6e1a8bd458ba8 local=41e0a0a4dc4879cb5d172586c91e904d72c8bddfeed0701f43e6e1a8bd458ba8 MATCH
HASH minimal image=cd54b065c788a041f4a809a7490ccc58d1e732006c18791ba19fb4fdc7f1992d local=cd54b065c788a041f4a809a7490ccc58d1e732006c18791ba19fb4fdc7f1992d MATCH
HASH coding image=ac9a4fd7e286e2d7044c8fbdf192dbbc1b08208c16aec7cc0d6a5680a964487f local=ac9a4fd7e286e2d7044c8fbdf192dbbc1b08208c16aec7cc0d6a5680a964487f MATCH
HASH orchestrator image=6838e61194dede72bdfc304ce9cfa5d93067db74d495cb1bbf9ab461a4f4f130 local=6838e61194dede72bdfc304ce9cfa5d93067db74d495cb1bbf9ab461a4f4f130 MATCH
HASH research image=5ab0e9ca901d214e4b1a81d248fd4c14cd1a5368337d1751db2b3038b201d961 local=5ab0e9ca901d214e4b1a81d248fd4c14cd1a5368337d1751db2b3038b201d961 MATCH
HASH ops image=a6a582346ddaf0aed7182570aa21a96deeb084a07878be0129cd3dc96048091e local=a6a582346ddaf0aed7182570aa21a96deeb084a07878be0129cd3dc96048091e MATCH
HASH full image=952afbf278a93dca9fbeccd05e3d415aca7f672d7f90c79088f0966cbc4eaa96 local=952afbf278a93dca9fbeccd05e3d415aca7f672d7f90c79088f0966cbc4eaa96 MATCH
PASS docker parity: image tools=382 groups=52 match local tools=382 groups=52; 7/7 prefix hashes match
OK docker parity: PASS docker parity: image tools=382 groups=52 match local tools=382 groups=52; 7/7 prefix hashes match
SUMMARY passed=24 failed=0 temp=removed
```

The push run for the same head ([50633748632](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50633748632),
job 156238192352) also built the image and passed `Host install matrix`
with the same values. The `Host install matrix` step count went from 22 rows
in R388 to 24 rows: `--help` plus the real container start/parity row.

The manual dispatch run completed with conclusion `success`: 22 of 22 jobs
succeeded, including `Host install matrix`. Check-runs for head `6ebe50c8`:
51 total, 49 success, 2 failure. The two failures are the known site checks
that stay red on the deploy credential: `Page against the repository` and
`Deploy production site`.

## 4. Docs

Extended the `Install matrix` section in `console/docs/hosts/README.md`: the
container is built and run in the `Host install matrix` job; the check compares
390 tools in 52 groups and all 7 prefix hashes between the image and the local
build; a skip happens only on a runner without a Docker daemon and says so.

## 5. Gates

Local gates for R397:

- `npm test` (console, 88 suites): exit 0
- `npm run lint` (console): exit 0 (`tsc --noEmit`)
- `npm run build` (console): exit 0
- `npm run verify:docs` (`agent-env-mcp-server`): exit 0
- `MCP_AIO_DIR=. npm run check:facts` (root): exit 0, 0.1.74 with 390 tools in
  52 groups, 20 hosts, 88 suites, 7 profiles
- `npm run verify:generated` (console): exit 0, 9/9 artifacts fresh
- `npm run security:scan` (console, after rebase on origin): exit 0, high=0
  medium=111 files=373 packages=393 surfacePin=match
  surfaceManifest=match
- `npm run i18n:gate` (console): exit 0

The two known site checks (`Page against the repository`, `Deploy production
site`) stay red on the missing deploy credential; they were left alone.
